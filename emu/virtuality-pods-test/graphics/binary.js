// Original software's word-swapped bus format. Addresses here are bit addresses.
export const PAGE_SIZE = 0x200000, BLOCK_BYTES = 4096, BLOCKS = (4 * PAGE_SIZE) / BLOCK_BYTES;
export function check(ok, message) {
    if (!ok)
        throw Error(message);
}
export const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const aperture = (address) => (address & 0xffffff) / 8;
export function hostU32(bytes, offset) {
    check(Number.isInteger(offset) && offset >= 0 && offset + 4 <= bytes.length, "32-bit field outside supplied bytes");
    return ((bytes[offset] * 256 +
        bytes[offset + 1] +
        (bytes[offset + 2] * 256 + bytes[offset + 3]) * 65536) >>>
        0);
}
const scratch = new DataView(new ArrayBuffer(4));
export function floatBits(word) {
    scratch.setUint32(0, word, true);
    return scratch.getFloat32(0, true);
}
export function finite(values) {
    check(values.every(Number.isFinite), "nonfinite required inputs cannot be replaced");
    return values;
}
export const hostF32 = (bytes, offset) => finite([floatBits(hostU32(bytes, offset))])[0];
export const floats = (bytes, offset, count) => Array.from({ length: count }, (_, i) => hostF32(bytes, offset + i * 4));
export function wordSwap(data) {
    check(data.length % 2 === 0, "odd upload word extent");
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 2) {
        out[i] = data[i + 1];
        out[i + 1] = data[i];
    }
    return out;
}
export function equal(a, b) {
    if (a.length !== b.length)
        return false;
    for (let i = 0; i < a.length; i++)
        if (a[i] !== b[i])
            return false;
    return true;
}
export function concat(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const p of parts) {
        out.set(p, offset);
        offset += p.length;
    }
    return out;
}
export function hex(data) {
    let result = "";
    for (const value of data)
        result += value.toString(16).padStart(2, "0");
    return result;
}
export async function sha256(data) {
    return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}
export function counts(values) {
    const result = {};
    for (const v of values)
        result[v] = (result[v] ?? 0) + 1;
    return result;
}
export class DeltaUploads {
    pages = null;
    // Tokens change only when the exact validated 4 KiB block is replaced.
    // Install atomically with pages; old snapshots retain their own tokens.
    blockTokens = Array.from({ length: BLOCKS }, () => ({}));
    // Reuse is reserved for the serialized board. Its private pages never
    // escape a request. Other consumers retain immutable page snapshots.
    apply(data, reusePrivatePages = false) {
        check(data.length >= 4, "truncated delta header");
        const dv = view(data), count = dv.getUint32(0, true);
        check(count <= BLOCKS && data.length === 4 + count * (4 + BLOCK_BYTES), "invalid delta count/extent");
        check(this.pages !== null || count === BLOCKS, "initial delta must supply every image and mask block");
        let previous = -1;
        const blocks = [];
        for (let i = 0; i < count; i++) {
            const offset = 4 + i * (4 + BLOCK_BYTES), block = dv.getUint32(offset, true);
            check(block > previous && block < BLOCKS, "delta blocks must be unique, ordered and in range");
            previous = block;
            blocks.push(block);
            if (block >= BLOCKS / 2)
                for (let j = offset + 4; j < offset + 4 + BLOCK_BYTES; j++)
                    check(data[j] === 0 || data[j] === 1, "invalid host-write mask");
        }
        const pages = this.pages
            ? [...this.pages]
            : Array.from({ length: 4 }, () => new Uint8Array(PAGE_SIZE));
        const changed = new Set();
        const tokens = [...this.blockTokens];
        for (let i = 0; i < count; i++) {
            const byte = blocks[i] * BLOCK_BYTES, page = Math.floor(byte / PAGE_SIZE), start = byte % PAGE_SIZE;
            if (!changed.has(page)) {
                // Give changed pages a new identity for the diagnostic hash cache.
                // The whole delta (including every mask) was validated above.
                if (this.pages)
                    pages[page] = reusePrivatePages
                        ? pages[page].subarray()
                        : pages[page].slice();
                changed.add(page);
            }
            const offset = 4 + i * (4 + BLOCK_BYTES) + 4;
            pages[page].set(data.subarray(offset, offset + BLOCK_BYTES), start);
            tokens[blocks[i]] = {};
        }
        this.pages = pages;
        this.blockTokens = tokens;
        return pages;
    }
}
export class UnwrittenUploadError extends Error {
}
export class UploadMemory {
    pages;
    blockTokens;
    static pixelCache = new Map();
    static hashesByImmutablePage = new WeakMap();
    ranges = null;
    constructor(pages, blockTokens) {
        this.pages = pages;
        this.blockTokens = blockTokens;
        if (blockTokens)
            check(blockTokens.length === BLOCKS, "invalid immutable block tokens");
    }
    read(address, length) {
        check(Number.isInteger(address) &&
            address >= 0 &&
            address <= 0xffffffff &&
            (address & 7) === 0 &&
            Number.isInteger(length) &&
            length >= 0, "invalid byte-aligned bit address or length");
        const prefix = address >>> 24;
        check(prefix === 0xfe || prefix === 0xff, "no uploaded page for resource");
        const page = prefix - 0xfe, start = aperture(address), end = start + length;
        check(end <= PAGE_SIZE, "resource range crosses the supplied page");
        const mask = this.pages[page + 2];
        for (let i = start; i < end; i++)
            if (mask[i] !== 1)
                throw new UnwrittenUploadError("resource reads bytes not written by the host at " +
                    address.toString(16));
        this.ranges?.push([address, address + 8 * length]);
        return this.pages[page].subarray(start, end);
    }
    word(address) {
        return hostU32(this.read(address, 4), 0);
    }
    dependenciesFor(ranges) {
        if (!this.blockTokens)
            return null;
        const blocks = new Set(), perPage = PAGE_SIZE / BLOCK_BYTES;
        for (const [address, length] of ranges) {
            const page = (address >>> 24) - 0xfe, start = aperture(address);
            check(Number.isInteger(address) &&
                (address & 7) === 0 &&
                (page === 0 || page === 1) &&
                Number.isInteger(length) &&
                length >= 0 &&
                start + length <= PAGE_SIZE, "invalid dependency range");
            for (let block = Math.floor(start / BLOCK_BYTES); block < Math.ceil((start + length) / BLOCK_BYTES); block++) {
                blocks.add(page * perPage + block);
                blocks.add((page + 2) * perPage + block);
            }
        }
        return [...blocks].map((index) => ({
            index,
            token: this.blockTokens[index],
        }));
    }
    async pixelIdentity(address, width, height, pitchBits) {
        const key = [address, width, height, pitchBits].join("/");
        const previous = UploadMemory.pixelCache.get(key);
        if (this.blockTokens &&
            previous?.dependencies.every((d) => this.blockTokens[d.index] === d.token))
            return previous.value;
        const ranges = Array.from({ length: height }, (_, row) => [address + row * pitchBits, width * 2]);
        const raw = concat(ranges.map(([a, n]) => this.read(a, n)));
        const value = Object.freeze({
            source_physical_sha256: await sha256(raw),
            source_physical_hex: hex(raw),
        });
        const dependencies = this.dependenciesFor(ranges);
        if (dependencies) {
            if (UploadMemory.pixelCache.size >= 256 &&
                !UploadMemory.pixelCache.has(key))
                UploadMemory.pixelCache.delete(UploadMemory.pixelCache.keys().next().value);
            UploadMemory.pixelCache.set(key, { dependencies, value });
        }
        return value;
    }
    async hashes() {
        const d = await Promise.all(this.pages.map((page) => {
            let digest = UploadMemory.hashesByImmutablePage.get(page);
            if (!digest) {
                digest = sha256(page);
                UploadMemory.hashesByImmutablePage.set(page, digest);
            }
            return digest;
        }));
        return {
            page_sha256: { fe: d[0], ff: d[1] },
            mask_sha256: { fe: d[2], ff: d[3] },
        };
    }
}
