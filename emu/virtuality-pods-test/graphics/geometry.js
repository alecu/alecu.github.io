import { check, UnwrittenUploadError, hostU32, hostF32, floats, floatBits, finite, sha256, counts, concat, equal, } from "./binary.js";
export async function decodeBuffer(data) {
    check(data.length >= 0xa8 && data.length <= 0x4000, "invalid submission buffer extent");
    const count = hostU32(data, 0xa4), extent = 0xa8 + 56 * count;
    check(extent <= data.length, "object records exceed supplied submission");
    const objects = Array.from({ length: count }, (_, i) => {
        const start = 0xa8 + 56 * i, m = floats(data, start + 20, 9);
        return {
            index: i,
            packet_offset: start,
            model_tag: hostU32(data, start),
            packed_parameters: hostU32(data, start + 4),
            translation: floats(data, start + 8, 3),
            matrix_wire_order: m,
            matrix_source_order: [0, 3, 6, 1, 4, 7, 2, 5, 8].map((j) => m[j]),
        };
    });
    return {
        status: "host-packet-decoded-renderer-semantics-incomplete",
        object_count: count,
        packet_bytes: extent,
        packet_sha256: await sha256(data.subarray(0, extent)),
        control_words: Array.from({ length: 8 }, (_, i) => hostU32(data, 4 * i)),
        view: {
            matrix_source_order: floats(data, 0x20, 9),
            translation: floats(data, 0x44, 3),
            trailer: hostF32(data, 0x50),
        },
        lighting: {
            first_three_values: floats(data, 0x54, 3),
            direction: floats(data, 0x60, 3),
            half_rgb: floats(data, 0x6c, 3),
        },
        projection: {
            screen_distance: hostF32(data, 0x78),
            center_x: hostU32(data, 0x7c),
            center_y: hostU32(data, 0x80),
            clip_bounds: floats(data, 0x84, 4),
            clip_reciprocals: floats(data, 0x94, 4),
        },
        model_tag_counts: counts(objects.map((o) => o.model_tag)),
        objects,
    };
}
export async function decodeFrame(memory, address) {
    const wordCount = hostU32(memory.read(address, 16), 0) + 1;
    check(wordCount >= 7, "frame is too short");
    const raw = memory.read(address, wordCount * 4), words = Array.from({ length: wordCount }, (_, i) => hostU32(raw, i * 4));
    const [vp, pp, ap] = words.slice(1, 4).map((v) => v + 1);
    check(vp === 4 && vp < pp && pp < ap && ap < wordCount, "invalid frame block offsets");
    const vc = words[vp], pc = words[pp], ac = words[ap];
    check(vp + 1 + 3 * vc === pp &&
        pp + 1 + 3 * pc === ap &&
        ap + 1 + 3 * ac === wordCount &&
        ac === pc, "frame counts do not exactly cover blocks");
    const vertexWords = Array.from({ length: vc }, (_, i) => words.slice(vp + 1 + i * 3, vp + 4 + i * 3)), vertices = vertexWords.map((w) => finite(w.map(floatBits)));
    const primitives = Array.from({ length: pc }, (_, i) => {
        const packed = words.slice(pp + 1 + 3 * i, pp + 4 + 3 * i), slots = [
            packed[0] >>> 16,
            packed[0] & 65535,
            packed[1] >>> 16,
            packed[1] & 65535,
        ];
        let count = slots.indexOf(65535);
        if (count < 0)
            count = 4;
        check(count > 0 && slots.slice(count).every((v) => v === 65535), "unsupported index sentinel");
        const indices = slots.slice(0, count);
        check(indices.every((v) => v < vc), "primitive index outside uploaded vertex array");
        const aux = words.slice(ap + 1 + 3 * i, ap + 4 + 3 * i), values = aux.map(floatBits), valid = values.every(Number.isFinite);
        return {
            index: i,
            vertex_indices: indices,
            packed_index_words: packed.slice(0, 2),
            material_word: packed[2],
            auxiliary_words: aux,
            auxiliary_float_values: valid ? values : null,
            auxiliary_status: valid
                ? "finite-float-values"
                : "nonfinite-bits-preserved",
        };
    });
    return {
        address_bits: address,
        bytes: raw.length,
        sha256: await sha256(raw),
        header_words: words.slice(0, 4),
        vertex_count: vc,
        primitive_count: pc,
        vertices,
        vertex_words: vertexWords,
        primitives,
        index_count_histogram: counts(primitives.map((p) => p.vertex_indices.length)),
        nonfinite_auxiliary_records: primitives.filter((p) => p.auxiliary_float_values === null).length,
    };
}
async function decodeResource(memory, address) {
    const first = memory.word(address);
    check(first >= 32 && first % 32 === 0, "invalid resource offset-table extent");
    const table = memory.read(address, first / 8), offsets = Array.from({ length: table.length / 4 }, (_, i) => hostU32(table, i * 4));
    check(offsets.every((v, i) => v % 32 === 0 && (i === 0 || v > offsets[i - 1])), "invalid resource frame offsets");
    const frames = [];
    for (let i = 0; i < offsets.length; i++) {
        const frame = await decodeFrame(memory, address + offsets[i]);
        check(i + 1 === offsets.length ||
            offsets[i] + frame.bytes * 8 === offsets[i + 1], "frame length differs from next offset");
        frame.offset_bits = offsets[i];
        frames.push(frame);
    }
    const size = offsets[offsets.length - 1] / 8 + frames[frames.length - 1].bytes, raw = memory.read(address, size);
    return {
        address_bits: address,
        bytes: size,
        sha256: await sha256(raw),
        frame_offsets_bits: offsets,
        frame_count: frames.length,
        frames,
    };
}
async function decodeRegistry(memory) {
    const count = memory.word(0xff000000);
    check(count <= 254, "model registry exceeds original allocator capacity");
    const resources = new Map(), slots = [], unresolved = [];
    for (let slot = 0; slot < count; slot++) {
        const pairs = [];
        for (let i = 0; i < 6; i++) {
            const address = 0xff000000 + slot * 0x200 + 0x20 + i * 64, pointer = memory.word(address), pair = { pointer_bits: pointer };
            try {
                pair.parameter = memory.word(address + 32);
            }
            catch (e) {
                if (!(e instanceof UnwrittenUploadError))
                    throw e;
                pair.parameter = null;
                pair.parameter_status = "unwritten-in-observed-RAM";
                unresolved.push({
                    slot,
                    pair: i,
                    field: "parameter",
                    address_bits: address + 32,
                });
            }
            pairs.push(pair);
            if (pointer && !resources.has(pointer))
                resources.set(pointer, await decodeResource(memory, pointer));
        }
        slots.push({ slot, resource_pairs: pairs });
    }
    const totals = {}, arities = {};
    for (const r of resources.values())
        for (const f of r.frames) {
            for (const [key, value] of Object.entries({
                frames: 1,
                vertices: f.vertex_count,
                primitives: f.primitive_count,
                nonfinite_auxiliary_records: f.nonfinite_auxiliary_records,
            }))
                totals[key] = (totals[key] ?? 0) + value;
            for (const [k, v] of Object.entries(f.index_count_histogram))
                arities[k] = (arities[k] ?? 0) + v;
        }
    return {
        status: "uploaded-geometry-structure-decoded-renderer-semantics-incomplete",
        model_count: count,
        resource_count: resources.size,
        totals,
        unresolved_registry_fields: unresolved,
        index_count_histogram: arities,
        slots,
        resources: [...resources.values()],
    };
}
export class RegistryCache {
    catalog = null;
    ranges = [];
    fingerprint = null;
    dependencies = null;
    async get(memory, provenance = true) {
        if (this.catalog &&
            memory.blockTokens &&
            this.dependencies?.every((d) => memory.blockTokens[d.index] === d.token)) {
            return { ...this.catalog, ...(provenance ? await memory.hashes() : {}) };
        }
        const current = concat(this.ranges.map(([a, n]) => memory.read(a, n)));
        if (!this.catalog ||
            !this.fingerprint ||
            !equal(current, this.fingerprint)) {
            memory.ranges = [];
            try {
                this.catalog = await decodeRegistry(memory);
                const merged = [];
                for (const [start, end] of memory.ranges.sort((a, b) => a[0] - b[0])) {
                    const last = merged[merged.length - 1];
                    if (last && start <= last[1])
                        last[1] = Math.max(last[1], end);
                    else
                        merged.push([start, end]);
                }
                this.ranges = merged.map(([a, b]) => [a, (b - a) / 8]);
            }
            finally {
                memory.ranges = null;
            }
            this.fingerprint = concat(this.ranges.map(([a, n]) => memory.read(a, n)));
        }
        this.dependencies = memory.dependenciesFor(this.ranges);
        return { ...this.catalog, ...(provenance ? await memory.hashes() : {}) };
    }
}
export async function decodePalette(memory, provenance = true, previous) {
    const raw = memory.read(0xfffa0000, 384 * 12), changesRaw = memory.read(0xfffa9000, 64);
    // Even a single changing pen rewrites a whole upload block. Check both
    // masks above and compare each RGB triple as raw words, including -0.
    const entries = Array.from({ length: 384 }, (_, i) => {
        const offset = i * 12, r = hostU32(raw, offset), g = hostU32(raw, offset + 4), b = hostU32(raw, offset + 8);
        const old = previous?.entries[i], w = old?.component_words;
        if (w && w[0] === r && w[1] === g && w[2] === b)
            return old;
        const words = [r, g, b];
        return {
            index: i,
            component_words: words,
            components: finite(words.map(floatBits)),
        };
    });
    const changes = Array.from({ length: 8 }, (_, slot) => {
        const old = hostU32(changesRaw, slot * 8), next = hostU32(changesRaw, slot * 8 + 4);
        check(old % 3 === 0 && next % 3 === 0 && old / 3 < 384 && next / 3 < 384, "pen-change values differ from original host setter");
        return {
            slot,
            old_word_offset: old,
            new_word_offset: next,
            old_pen_index: old / 3,
            new_pen_index: next / 3,
        };
    });
    const hashes = provenance ? await memory.hashes() : null;
    return {
        status: "uploaded-palette-decoded-material-selection-unresolved",
        ...(hashes
            ? {
                source_page_sha256: hashes.page_sha256.ff,
                source_mask_sha256: hashes.mask_sha256.ff,
            }
            : {}),
        palette_address_bits: 0xfffa0000,
        palette_bytes: raw.length,
        ...(provenance ? { palette_sha256: await sha256(raw) } : {}),
        entries,
        pen_change_address_bits: 0xfffa9000,
        ...(provenance ? { pen_changes_sha256: await sha256(changesRaw) } : {}),
        pen_changes: changes,
        component_ranges: [0, 1, 2].map((i) => ({
            min: Math.min(...entries.map((p) => p.components[i])),
            max: Math.max(...entries.map((p) => p.components[i])),
        })),
    };
}
