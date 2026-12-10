// Read-only extraction of the same pinned RDB/Amiga filesystem as browser_media.py.
// Layout/reference: amitools 0.8.1, Christian Vogelgsang, GPL-2.0-or-later.
// No game file or replacement asset is bundled with this code.
import { check, concat, sha256, view } from "./binary.js";
import { PROGRAM_SHA256 } from "./source.js";
import { GB_PROGRAM_SHA256 } from "./gb.js";
export const HDF_SHA256 = "862caaad25188aeecb37368a45b9d0cde183e32b71821854aa3bb5dd0854cb38";
const HOST_SHA256 = "2815c068432eeddca215165bca51c7229e0452ed3cd0f439183eaef48a98f5b7";
// The HDF's original gb.exe, unmodified. Its disc security check is met by the placeholder CD
// (app/gb-disc.js, docs/COMPAT_SHIMS.md).
const GB_HOST_SHA256 = "0f06475d605d90d8dc2388bdd0e2ac2fdf8b75ec3283a973223c5c6a8197b70e";
// Original host executable and board program of each supported game (both are on the Work partition).
export const GAME_FILES = {
    nm: [
        ["nightmare/nm1.29/nm/nm", HOST_SHA256],
        ["nightmare/nm1.29/tms/main.bin", PROGRAM_SHA256],
    ],
    gb: [
        ["gridbusters/gb0.01/gb/gb.exe", GB_HOST_SHA256],
        ["gridbusters/gb0.01/tms/main.bin", GB_PROGRAM_SHA256],
    ],
};
const latin = (data) => Array.from(data, (v) => String.fromCharCode(v)).join("");
const word = (block, i) => view(block).getUint32((i < 0 ? block.length / 4 + i : i) * 4, false);
function bstr(block, offset, max) {
    const n = block[offset];
    check(n <= max && offset + n + 1 <= block.length, "invalid disk filename");
    return latin(block.subarray(offset + 1, offset + 1 + n));
}
function checksum(block, longs = block.length / 4) {
    check(longs > 0 && longs <= block.length / 4, "invalid block checksum extent");
    let sum = 0;
    for (let i = 0; i < longs; i++)
        sum = (sum + word(block, i)) >>> 0;
    check(sum === 0, "invalid disk block checksum");
}
export async function extractMedia(disk, startup, network = false, game = "nm") {
    check(game in GAME_FILES, "unsupported game");
    check((await sha256(disk)) === HDF_SHA256, "This build needs the supported virtuality.hdf disk image");
    const rawBlock = (index) => {
        check(Number.isInteger(index) && index >= 0 && (index + 1) * 512 <= disk.length, "disk block outside supplied image");
        return disk.subarray(index * 512, (index + 1) * 512);
    };
    const rdb = rawBlock(0);
    check(latin(rdb.subarray(0, 4)) === "RDSK" && word(rdb, 4) === 512, "invalid RDB disk image");
    checksum(rdb, word(rdb, 1));
    const partitions = new Map(), seenParts = new Set();
    let next = word(rdb, 7);
    while (next !== 0xffffffff) {
        check(!seenParts.has(next), "cyclic RDB partition list");
        seenParts.add(next);
        const p = rawBlock(next);
        check(latin(p.subarray(0, 4)) === "PART", "invalid RDB partition");
        checksum(p, word(p, 1));
        partitions.set(bstr(p, 36, 31), p);
        next = word(p, 4);
    }
    const files = new Map();
    for (const volume of ["Work", "WB_2.x"]) {
        const p = partitions.get(volume);
        check(p, "required disk partition is missing: " + volume);
        const heads = word(p, 35), sectors = word(p, 37), low = word(p, 41), high = word(p, 42), secPerBlock = word(p, 36), blockSize = word(p, 33) * 4 * secPerBlock;
        check(blockSize === 512 * secPerBlock && heads && sectors && high >= low, "unsupported partition geometry");
        const offset = heads * sectors * low * 512, numBlocks = ((high - low + 1) * heads * sectors) / secPerBlock +
            (volume === "WB_2.x" ? 1 : 0);
        const block = (n) => {
            const at = offset + n * blockSize;
            check(Number.isInteger(n) &&
                n >= 0 &&
                n < numBlocks &&
                at + blockSize <= disk.length, "filesystem block outside partition");
            return disk.subarray(at, at + blockSize);
        };
        const boot = block(0), dos = word(boot, 0);
        check(dos >>> 8 === 0x444f53 && (dos & 255) <= 5, "unsupported Amiga filesystem");
        const ffs = Boolean(dos & 1), longs = blockSize / 4, root = Math.floor(numBlocks / 2), visited = new Set();
        function fileData(header) {
            const size = word(header, -47), blocks = [], extensions = new Set();
            let entry = header;
            while (true) {
                const count = Math.min(word(entry, 2), longs - 56);
                for (let i = 0; i < count; i++)
                    blocks.push(word(entry, -51 - i));
                const ext = word(entry, -2);
                if (!ext)
                    break;
                check(!extensions.has(ext), "cyclic file extension list");
                extensions.add(ext);
                entry = block(ext);
                checksum(entry);
                check(word(entry, 0) === 16 &&
                    word(entry, 1) === ext &&
                    word(entry, -1) === 0xfffffffd, "invalid file extension block");
            }
            const data = new Uint8Array(size);
            let at = 0;
            for (let i = 0; i < blocks.length; i++) {
                const raw = block(blocks[i]);
                let bytes;
                if (ffs)
                    bytes = raw.subarray(0, Math.min(raw.length, size - at));
                else {
                    checksum(raw);
                    check(word(raw, 0) === 8 &&
                        word(raw, 2) === i + 1 &&
                        word(raw, 3) <= blockSize - 24, "invalid OFS file block");
                    bytes = raw.subarray(24, 24 + word(raw, 3));
                }
                check(at + bytes.length <= size, "file data exceeds declared size");
                data.set(bytes, at);
                at += bytes.length;
            }
            check(at === size, "file data differs from declared size");
            return data;
        }
        function walk(n, prefix = "", isRoot = false) {
            check(!visited.has(n), "cyclic filesystem directory");
            visited.add(n);
            const dir = block(n);
            checksum(dir);
            check(word(dir, 0) === 2 && word(dir, -1) === (isRoot ? 1 : 2), "invalid directory block");
            const hashSize = isRoot ? word(dir, 3) : longs - 56;
            check(hashSize <= longs - 56, "invalid directory hash size");
            const queue = [];
            for (let i = 0; i < hashSize; i++) {
                const b = word(dir, 6 + i);
                if (b)
                    queue.push(b);
            }
            const entries = new Set();
            for (let i = 0; i < queue.length; i++) {
                const key = queue[i];
                check(!entries.has(key), "cyclic directory hash chain");
                entries.add(key);
                const entry = block(key);
                checksum(entry);
                check(word(entry, 0) === 2 && word(entry, 1) === key, "invalid filesystem entry");
                const chain = word(entry, -4);
                if (chain)
                    queue.push(chain);
                const name = bstr(entry, blockSize - 80, 30);
                check(name && !name.includes("/") && name !== "." && name !== "..", "unsupported disk filename");
                const target = prefix + name, type = word(entry, -1);
                if (type === 2) {
                    if (volume === "Work" || !prefix || /^(c|libs)\//i.test(prefix))
                        walk(key, target + "/");
                }
                else {
                    check(type === 0xfffffffd, "unsupported filesystem entry type");
                    if (volume === "Work" || /^(c|libs)\//i.test(target) ||
                        (network && target.toLowerCase() === "devs/swiftnet.device")) {
                        const lower = target.toLowerCase();
                        if (!files.has(lower))
                            files.set(lower, { name: target, data: fileData(entry) });
                    }
                }
            }
        }
        walk(root, "", true);
    }
    if (network) {
        const driver = files.get("devs/swiftnet.device");
        check(driver && (await sha256(driver.data)) ===
            "aa4204982b8fe5bc04bc90eac941214473c22f404c1e3bb51770a912b11161a5", "original SwiftNet driver identity differs");
    }
    for (const [name, expected] of GAME_FILES[game]) {
        const f = files.get(name);
        check(f && (await sha256(f.data)) === expected, "original game identity differs: " + name);
    }
    files.set("s/startup-sequence", {
        name: "S/Startup-Sequence",
        data: new TextEncoder().encode(startup),
    });
    return [...files.values()];
}
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let j = 0; j < 8; j++)
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
export function crc32(data) {
    let c = 0xffffffff;
    for (const b of data)
        c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
export function storedZip(files) {
    const local = [], central = [];
    let offset = 0;
    for (const file of files) {
        const name = new TextEncoder().encode(file.name), crc = crc32(file.data), header = new Uint8Array(30), h = view(header);
        h.setUint32(0, 0x04034b50, true);
        h.setUint16(4, 20, true);
        h.setUint16(6, 2048, true);
        h.setUint32(14, crc, true);
        h.setUint32(18, file.data.length, true);
        h.setUint32(22, file.data.length, true);
        h.setUint16(26, name.length, true);
        local.push(header, name, file.data);
        const c = new Uint8Array(46), cv = view(c);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 2048, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, file.data.length, true);
        cv.setUint32(24, file.data.length, true);
        cv.setUint16(28, name.length, true);
        cv.setUint32(42, offset, true);
        central.push(c, name);
        offset += 30 + name.length + file.data.length;
    }
    const directory = concat(central), end = new Uint8Array(22), ev = view(end);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, directory.length, true);
    ev.setUint32(16, offset, true);
    return concat([...local, directory, end]);
}
