// Grid Busters native board for the browser (HLE candidate, not a TMS interpreter).
// HLE research; not hardware reviewed. A port of tools/hle/gb_scene.py, gb_registry.py,
// gb_pipeline.py and the gb_live.py board lifecycle. Every rule, status and fidelity gap
// follows the Python reference; the shared camera, clipping, projection, octant and colour
// rules come from this runtime's existing ports of the Dactyl pipeline (numerics.ts,
// pipeline.ts), which the Grid Busters board program shares modulo relocation
// (docs/hle/research/gb-fpu-twins.md). Nothing is drawn or defaulted for an unknown source.
import { check, counts, floatBits, hostU32, sha256, view, wordSwap, hex } from "./binary.js";
import { decodeFrame, decodeResource } from "./geometry.js";
import { cameraNormal, cameraPoint, clipDistances, clipPolygon, dot, f32, nearestInteger, octant, signed16, } from "./numerics.js";
import { materialColor, packedChannels, painterKey } from "./pipeline.js";
export const GB_PROGRAM_SHA256 = "8c746c0b8b012abbd751c853334528eca704287d7de40550552107a77b396a8c";
export const GB_PROGRAM_BYTES = 51404;
// Work-buffer profile from the original board loop (docs/hle/research/gb-board-lifecycle.md):
// GO=FFFF consumes FFF90000, GO=0 consumes FFFC0000; the ready cell is set at the start of consumption.
export const GB_BLOCK_BITS = [0xfff90000, 0xfffc0000];
export const GB_BLOCK_BYTES = 0x6000;
export const GB_PUBLISH_AT_START = 1;
const byteOffset = (bits) => (bits & 0xffffff) / 8;
const CONSTANTS_BITS = 0xfe03f420;
const VIEWPORT_BITS = 0x760;
const GENERIC_POINT_SITES = [0x1b9d0, 0x1ba10, 0x1ba50, 0x1ba90];
const PALETTE_BITS = 0xfff80000, PEN_BITS = 0xfff89000, PALETTE_ENTRIES = 0x180, PEN_SLOTS = 8;
const ORDINARY_NIBBLES = new Set([0, 1, 2, 3, 4, 6, 8, 9, 0xc, 0xd, 0xe]);
const BITMAP_TABLE_BITS = 0xfe062980, BITMAP_WIDTH = 416, BITMAP_HEIGHT = 280;
const POINT_EFFECT_MAX = 0x96;
const RECORD_BYTES = 104, HEADER_BYTES = 0xec, TRAILER_WORDS = 3;
const EFFECT_TAGS = new Set([0xf000, 0xf001, 0xf002]);
class PipelineError extends Error {
}
const doubleScratch = new DataView(new ArrayBuffer(8));
function f64(high, low) {
    doubleScratch.setUint32(0, high >>> 0);
    doubleScratch.setUint32(4, low >>> 0);
    return doubleScratch.getFloat64(0);
}
const signed32 = (word) => (word & 0x80000000 ? word - 2 ** 32 : word) | 0;
export class GbProgram {
    data;
    sha256;
    dv;
    constructor(data, sha256) {
        this.data = data;
        this.sha256 = sha256;
        this.dv = view(data);
    }
    static async create(data) {
        const digest = await sha256(data);
        check(data.length === GB_PROGRAM_BYTES && digest === GB_PROGRAM_SHA256, "uploaded program is not the recognized Grid Busters board program");
        return new GbProgram(data, digest);
    }
    words(bitAddress, count) {
        const offset = (bitAddress & 0xffffff) / 8;
        return Array.from({ length: count }, (_, i) => this.dv.getUint32(offset + 4 * i, true));
    }
}
export function gbConstants(program) {
    const words = program.words(CONSTANTS_BITS, 121), viewport = program.dv.getUint32(VIEWPORT_BITS / 8 + 2, true);
    const offsets = [[0, 0]];
    for (const site of GENERIC_POINT_SITES) {
        const immediate = program.dv.getUint32((site + 16) / 8, true), last = offsets[offsets.length - 1];
        offsets.push([last[0] + signed16(immediate), last[1] + signed16(immediate >>> 16)]);
    }
    return {
        near: floatBits(words[0x0f]),
        unlit_offset_limit: words[0x70],
        channel_weights: [words[0x65], words[0x66]],
        channel_maxima: [words[0x0e], words[0x5f], words[0x0e]],
        generic_point_offsets: offsets,
        width: (viewport & 0xffff) + 1,
        height: (viewport >>> 16) + 1,
    };
}
// ---- Host frame block (gb_scene.py) ----
class Block {
    image;
    mask;
    consumed;
    constructor(image, mask) {
        this.image = image;
        this.mask = mask;
        check(image.length === mask.length, "image and mask lengths differ");
        this.consumed = new Uint8Array(image.length);
    }
    written(offset, length) {
        if (offset + length > this.image.length)
            return false;
        for (let i = offset; i < offset + length; i++)
            if (!this.mask[i])
                return false;
        return true;
    }
    unwritten(offset, length) {
        if (offset + length > this.image.length)
            return false;
        for (let i = offset; i < offset + length; i++)
            if (this.mask[i])
                return false;
        return true;
    }
    take(offset, length, what) {
        check(this.written(offset, length), `${what} at 0x${offset.toString(16)} was not written by the host in this frame`);
        for (let i = offset; i < offset + length; i++)
            check(!this.consumed[i], `${what} at 0x${offset.toString(16)} decoded twice`);
        this.consumed.fill(1, offset, offset + length);
    }
    u32(offset) {
        this.take(offset, 4, "word");
        return hostU32(this.image, offset);
    }
    u16(offset) {
        this.take(offset, 2, "half-word");
        return (this.image[offset] << 8) | this.image[offset + 1];
    }
    words(offset, count) {
        return Array.from({ length: count }, (_, i) => this.u32(offset + 4 * i));
    }
    floats(offset, count) {
        const words = this.words(offset, count);
        return { words, values: words.map(floatBits) };
    }
    doubles(offset, count) {
        const words = this.words(offset, 2 * count);
        return { words, values: Array.from({ length: count }, (_, i) => f64(words[2 * i], words[2 * i + 1])) };
    }
}
function decodeRecord(block, offset) {
    const tag = block.u32(offset), nibble = (tag >>> 12) & 15, ids = block.u32(offset + 4), record = { offset, tag_word: tag, ids_word: ids };
    if (nibble !== 15) {
        record.kind = "standard";
        record.position = block.doubles(offset + 8, 3);
        record.matrix_transposed = block.doubles(offset + 32, 9);
    }
    else if (EFFECT_TAGS.has(tag & 65535)) {
        record.kind = "effect";
        record.effect_tag = tag & 65535;
        record.position = block.doubles(offset + 8, 3);
        record.slots = Array.from({ length: 9 }, (_, i) => {
            const slot = offset + 32 + 8 * i, first = block.u32(slot);
            check(block.unwritten(slot + 4, 4), `effect slot ${i} second word at 0x${(slot + 4).toString(16)} is not a hole`);
            return { first_word: first };
        });
    }
    else
        throw new PipelineError(`unsupported record tag 0x${tag.toString(16)} at 0x${offset.toString(16)}`);
    return [record, offset + RECORD_BYTES];
}
export function decodeBlock(image, mask) {
    const block = new Block(image, mask);
    const out = {
        header_words: block.words(0, 7),
        header_halves: Array.from({ length: 8 }, (_, i) => block.u16(0x1c + 2 * i)),
        control_words: block.words(0x2c, 8),
        view_matrix: block.floats(0x4c, 9),
        view_position: block.floats(0x70, 3),
        view_scalar: block.floats(0x7c, 1),
        vector_a: block.floats(0x80, 3),
        vector_b: block.floats(0x8c, 6),
        screen_distance: block.floats(0xa4, 1),
        center_words: block.words(0xa8, 2),
        clip_values: block.floats(0xb0, 4),
        clip_reciprocals: block.floats(0xc0, 4),
        depth_far: block.floats(0xd0, 1),
        depth_scale: block.floats(0xd4, 1),
        counter_words: block.words(0xd8, 4),
    };
    const count = block.u32(0xe8);
    check(count <= 1000, `implausible object count ${count}`);
    const records = [];
    let offset = HEADER_BYTES;
    for (let i = 0; i < count; i++) {
        const [record, next] = decodeRecord(block, offset);
        records.push(record);
        offset = next;
    }
    const trailer = block.words(offset, TRAILER_WORDS), end = offset + 4 * TRAILER_WORDS;
    check(trailer.every((w) => w === 0), `trailer words are not all zero: ${trailer}`);
    let stray = -1, written = 0;
    for (let i = 0; i < image.length; i++) {
        if (mask[i])
            written++;
        if (mask[i] && !block.consumed[i] && stray < 0)
            stray = i;
    }
    check(stray < 0, `host-written bytes are not accounted for, first at 0x${stray.toString(16)}`);
    return { ...out, object_count: count, records, trailer_words: trailer, packet_bytes: end, written_bytes: written };
}
function sceneFromBlock(decoded, packet, mirrorX) {
    const objects = decoded.records.map((record, index) => record.kind !== "standard"
        ? {
            index,
            kind: record.kind,
            model_tag: record.tag_word,
            packed_parameters: record.ids_word,
            translation: record.position.values,
            slot_words: record.slots.map((s) => s.first_word),
            matrix_wire_order: [],
        }
        : {
            index,
            kind: "standard",
            model_tag: record.tag_word,
            packed_parameters: record.ids_word,
            translation: record.position.values,
            matrix_wire_order: record.matrix_transposed.values,
        });
    return {
        packet_sha256: packet,
        object_count: decoded.object_count,
        objects,
        control_words: decoded.control_words,
        view: {
            matrix_source_order: decoded.view_matrix.values,
            translation: decoded.view_position.values,
            trailer: decoded.view_scalar.values[0],
        },
        projection: {
            screen_distance: decoded.screen_distance.values[0],
            center_x: signed32(decoded.center_words[0]),
            center_y: signed32(decoded.center_words[1]),
            clip_bounds: decoded.clip_values.values,
            clip_reciprocals: decoded.clip_reciprocals.values,
            mirror_x: mirrorX,
        },
        lighting: {
            first_three_values: decoded.vector_a.values,
            direction: decoded.vector_b.values.slice(0, 3),
            half_rgb: decoded.vector_b.values.slice(3, 6),
        },
    };
}
// Dactyl projection with the board's x sign: cell 0040 non-zero mirrors projected x about the centre.
function project(point, p) {
    for (const v of point)
        check(Number.isFinite(v), "nonfinite required inputs cannot be replaced");
    const [x, y, z] = point;
    if (!(y > 0))
        throw new PipelineError("projection requires positive source camera-Y depth");
    const side = p.mirror_x ? -1 : 1;
    return [
        p.center_x + side * nearestInteger(f32(f32(f32(x) * p.screen_distance) / f32(y))),
        p.center_y + nearestInteger(f32(f32(f32(z) * -p.screen_distance) / f32(y))),
    ];
}
// ---- Registry (gb_registry.py) ----
async function classify(memory, pointer) {
    const entry = { pointer_bits: pointer };
    let resourceError = "";
    try {
        const resource = await decodeResource(memory, pointer);
        return { ...entry, status: "resource", frames: resource.frame_count, sha256: resource.sha256, resource };
    }
    catch (error) {
        resourceError = String(error.message);
    }
    try {
        const frame = await decodeFrame(memory, pointer);
        return { ...entry, status: "bare-frame", frames: 1, sha256: frame.sha256, resource: { frame_count: 1, frames: [frame] } };
    }
    catch {
        /* not a bare frame either */
    }
    return { ...entry, status: "undecoded", resource_error: resourceError };
}
export async function decodeGbRegistry(memory) {
    const count = memory.word(0xff000000);
    check(count <= 254, "registry exceeds the host allocator capacity");
    const slots = [], cache = new Map();
    for (let slot = 0; slot < count; slot++) {
        const base = 0xff000000 + slot * 0x200 + 0x20, pairs = [];
        for (let index = 0; index < 6; index++) {
            const address = base + index * 64, pointer = memory.word(address);
            if (!pointer)
                continue;
            let parameter;
            try {
                parameter = memory.word(address + 32);
            }
            catch {
                parameter = null;
            }
            if (!cache.has(pointer))
                cache.set(pointer, await classify(memory, pointer));
            pairs.push({ pair: index, parameter, ...cache.get(pointer) });
        }
        slots.push({ slot, pairs });
    }
    return { slot_count: count, slots };
}
function decodePointEffect(memory, pointer) {
    const count = memory.word(pointer);
    if (!(count > 0 && count <= 4096))
        throw new PipelineError("point-effect resource count is implausible");
    const records = Array.from({ length: count }, (_, i) => {
        const base = pointer + 32 * (1 + 9 * i), words = Array.from({ length: 9 }, (_, k) => memory.word(base + 32 * k)), floats = words.slice(2, 8).map(floatBits);
        if (!floats.every(Number.isFinite))
            throw new PipelineError("point-effect record contains nonfinite floats");
        return { index: i, delay: words[0], end: words[1], velocity: floats.slice(0, 3), start: floats.slice(3),
            colour: words[8] & 65535 };
    });
    return { kind: "point-effect", count_word: count, records };
}
function loadResources(registry, memory) {
    const resources = new Map();
    for (const slot of registry.slots)
        for (const pair of slot.pairs) {
            const pointer = pair.pointer_bits;
            if (pair.status === "undecoded" && pair.parameter === 256 && !resources.has(pointer)) {
                try {
                    resources.set(pointer, decodePointEffect(memory, pointer));
                }
                catch {
                    /* stays an explicit unresolved object */
                }
            }
            if ((pair.status === "resource" || pair.status === "bare-frame") && !resources.has(pointer))
                resources.set(pointer, pair.resource);
        }
    return resources;
}
function selectPair(slot, lod) {
    const pairs = new Map(slot.pairs.map((p) => [p.pair, p]));
    for (let candidate = lod; candidate >= 0; candidate--)
        if (pairs.has(candidate))
            return pairs.get(candidate);
    return null;
}
// ---- Palette, mirror cell, bitmaps ----
export function gbPalette(memory) {
    const raw = memory.read(PALETTE_BITS, PALETTE_ENTRIES * 12), pens = memory.read(PEN_BITS, PEN_SLOTS * 8);
    return {
        entries: Array.from({ length: PALETTE_ENTRIES }, (_, i) => {
            const words = [0, 1, 2].map((j) => hostU32(raw, i * 12 + 4 * j));
            return { index: i, component_words: words, components: words.map(floatBits) };
        }),
        pen_changes: Array.from({ length: PEN_SLOTS }, (_, slot) => ({
            slot,
            old_word_offset: hostU32(pens, slot * 8),
            new_word_offset: hostU32(pens, slot * 8 + 4),
        })),
    };
}
export function gbMirror(memory) {
    const low = memory.read(0xffff0040, 2), high = memory.read(0xffff0050, 2);
    return Boolean(((low[0] << 8) | low[1]) | ((high[0] << 8) | high[1]));
}
export class BitmapPage {
    image;
    mask;
    constructor(image, mask) {
        this.image = image;
        this.mask = mask;
    }
    read(offset, length) {
        let ok = offset >= 0 && offset + length <= this.image.length;
        for (let i = offset; ok && i < offset + length; i++)
            if (!this.mask[i])
                ok = false;
        if (!ok)
            throw new PipelineError(`bitmap bytes at 0x${offset.toString(16)} were not all written by the host`);
        return this.image.subarray(offset, offset + length);
    }
}
async function spriteCommand(words, program, bitmaps, consts, index) {
    const [bitmap, sx, sy, w, h, dx, dy, flag] = words, table = program.words(BITMAP_TABLE_BITS, 10);
    if (bitmap === 0 || bitmap >= table.length)
        throw new PipelineError(`sprite bitmap index ${bitmap} is not in the board table`);
    const base = Math.floor(table[bitmap] / 8);
    if (sx + w > BITMAP_WIDTH || sy + h > BITMAP_HEIGHT || w <= 0 || h <= 0)
        throw new PipelineError("sprite source rectangle is outside its 416 x 280 sheet");
    const raw = new Uint8Array(w * h * 2);
    for (let row = 0; row < h; row++)
        raw.set(bitmaps.read(base + (sy + row) * BITMAP_WIDTH * 2 + sx * 2, w * 2), row * w * 2);
    return {
        kind: "bitmap", object_index: index, width: w, height: h, destination: [dx, dy],
        source_physical_sha256: await sha256(raw), source_physical_hex: hex(raw),
        channel_weights: consts.channel_weights, channel_maxima: consts.channel_maxima,
        pixel_count: w * h, transparent_zero: Boolean(flag), sprite_words: [...words],
    };
}
const sourceNanBackface = (p) => p.vertex_indices.length >= 3 &&
    p.auxiliary_words.some((w) => (w & 0x7f800000) === 0x7f800000 && (w & 0x007fffff) !== 0);
// ---- Scene processing (gb_pipeline.process) ----
async function processScene(scene, registry, resources, palette, consts, program, bitmaps, allowPartial) {
    const near = consts.near, commands = [], objects = [];
    const gaps = new Set([
        "internal native arithmetic is not a bit-exact TMS pipeline",
        "OpenGL polygon edge coverage is not the original fixed-point rasterizer",
        "projection routine differs from Dactyl in the Grid Busters blob; Dactyl form used as a Candidate",
        "object matrices and positions are doubles; Dactyl-recovered float algebra applied to them",
        "sprite blit field roles (effect tag 0xF001) are Candidate; blit transparency and raster edges not validated",
        "tag nibble D fills alternate rows (plane-mask toggling at 0x1B650 is read from the listing; which parity and the 16-bit plane-mask effect are Candidate)",
    ]);
    const changes = new Map(palette.pen_changes.map((p) => [p.slot, p]));
    const keyed = scene.objects.map((o) => ({ o, key: painterKey(o, scene) }));
    keyed.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    for (const { o: obj, key } of keyed) {
        const tag = obj.model_tag >>> 0;
        if (obj.kind === "effect") {
            const record = { object_index: obj.index, raw_tag: tag, painter_key: key, primitive_dispositions: [] };
            objects.push(record);
            if ((tag & 65535) === 0xf001) {
                record.sprite_words = obj.slot_words;
                try {
                    commands.push(await spriteCommand(obj.slot_words, program, bitmaps, consts, obj.index));
                    record.status = "draw-sprite-blit-candidate";
                }
                catch (error) {
                    if (!allowPartial || !(error instanceof PipelineError))
                        throw error;
                    record.status = "unresolved-sprite-source-not-uploaded";
                    record.problem = error.message;
                    gaps.add("a sprite source was never uploaded by the host (video memory contents unknown)");
                }
            }
            else {
                record.status = "unresolved-effect-record-not-rendered";
                record.effect_tag = tag & 65535;
                record.slot_words = obj.slot_words;
                gaps.add("effect tags other than 0xF001 are not rendered");
            }
            continue;
        }
        const nibble = (tag >>> 12) & 15, slotIndex = (tag >>> 4) & 255, lod = (tag >>> 16) & 3, pen = tag & 7;
        const record = { object_index: obj.index, raw_tag: tag, painter_key: key, nibble, slot: slotIndex, lod,
            pen_slot: pen, primitive_dispositions: [] };
        objects.push(record);
        if ((tag >>> 20) & 15) {
            let tunnel;
            if ((tag & 0xf0f000) === 0x100000 && slotIndex < registry.slot_count) {
                const pair0 = registry.slots[slotIndex].pairs.find((p) => p.pair === 0);
                if (pair0)
                    tunnel = resources.get(pair0.pointer_bits);
            }
            if (!tunnel || tunnel.kind !== "point-effect") {
                record.status = "unresolved-tag-bits-20-23-set";
                continue;
            }
            const age = tag >>> 24;
            record.status = "processed-point-effect-candidate";
            gaps.add("tunnel point effect (board routine 23) follows the Dactyl class-8 motion rule and shared projection as a Candidate");
            for (const point of tunnel.records.slice(0, POINT_EFFECT_MAX)) {
                const disposition = { kind: "point-effect", index: point.index, age, delay: point.delay, end: point.end };
                record.primitive_dispositions.push(disposition);
                if (age > point.end) {
                    disposition.status = "source-age-past-end";
                    continue;
                }
                const elapsed = Math.max(age - point.delay, 0), local = [0, 1, 2].map((i) => point.start[i] + point.velocity[i] * elapsed), position = cameraPoint(local, obj, scene);
                if (clipDistances(position, scene.projection, near).some((d) => d < 0)) {
                    disposition.status = "source-frustum-outside";
                    continue;
                }
                const rgb = packedChannels(point.colour, consts.channel_weights);
                commands.push({ kind: "cross", object_index: obj.index, primitive_index: point.index,
                    points: [project(position, scene.projection)], pixel_offsets: consts.generic_point_offsets,
                    origin: "point-effect-candidate", rgb: rgb.map((v, i) => v / consts.channel_maxima[i]) });
                disposition.status = "draw-cross";
            }
            continue;
        }
        if (!ORDINARY_NIBBLES.has(nibble)) {
            record.status = `unresolved-board-handler-for-nibble-${nibble.toString(16).toUpperCase()}`;
            continue;
        }
        if (slotIndex >= registry.slot_count) {
            record.status = "source-model-slot-out-of-range-return";
            continue;
        }
        const pair = selectPair(registry.slots[slotIndex], lod);
        if (!pair) {
            record.status = "source-no-resource-pair";
            continue;
        }
        record.pair = { pair: pair.pair, parameter: pair.parameter, status: pair.status };
        if (pair.status !== "resource" && pair.status !== "bare-frame") {
            record.status = "unresolved-host-generated-resource-not-decoded";
            continue;
        }
        if (pair.parameter === null || pair.parameter >= 4) {
            record.status = "source-return-parameter-not-below-4-candidate";
            continue;
        }
        if (pair.parameter !== 0) {
            record.status = "unresolved-draw-mode-parameter-" + pair.parameter;
            continue;
        }
        const resource = resources.get(pair.pointer_bits);
        if (resource.frame_count !== 8) {
            record.status = "unresolved-resource-without-eight-octant-frames";
            continue;
        }
        const oct = octant(scene, obj);
        record.octant = oct;
        const frame = resource.frames[oct.encoded_variant_index], penChange = changes.get(pen), parameterMask = (obj.packed_parameters >>> 16) & 65535, vertices = frame.vertices.map((v) => cameraPoint(v, obj, scene)), normals = new Map(), colors = new Map();
        for (const primitive of frame.primitives) {
            const indices = primitive.vertex_indices, disposition = { kind: "mesh-primitive", index: primitive.index, vertex_count: indices.length,
                material_word: primitive.material_word };
            record.primitive_dispositions.push(disposition);
            if (((primitive.material_word >>> 16) & parameterMask) !== 0) {
                disposition.status = "source-object-material-mask";
                continue;
            }
            let normal = null;
            if (indices.length >= 3 || (primitive.material_word & 65535) >= consts.unlit_offset_limit) {
                if (primitive.auxiliary_float_values === null) {
                    if (sourceNanBackface(primitive)) {
                        disposition.status = "source-nan-backface";
                        continue;
                    }
                    Object.assign(disposition, { status: "unresolved-not-rendered", auxiliary_words: primitive.auxiliary_words });
                    gaps.add("unresolved nonfinite auxiliary vector");
                    continue;
                }
                const nkey = primitive.auxiliary_words.join(",");
                if (!normals.has(nkey))
                    normals.set(nkey, cameraNormal(primitive.auxiliary_float_values, obj, scene));
                normal = normals.get(nkey);
            }
            if (indices.length >= 3 && dot(vertices[indices[0]], normal) >= 0) {
                disposition.status = "source-backface";
                continue;
            }
            if (indices.length === 2) {
                disposition.status = "unresolved-two-index-primitive-rule-not-recovered";
                gaps.add("two-index primitive rule not recovered");
                continue;
            }
            const ckey = primitive.material_word + "/" + (normal !== null ? primitive.auxiliary_words.join(",") : "-");
            if (!colors.has(ckey))
                colors.set(ckey, materialColor(primitive, normal, scene, penChange, palette, consts, true));
            const color = colors.get(ckey);
            let points = indices.map((i) => vertices[i]), kind;
            if (points.length === 1) {
                if (clipDistances(points[0], scene.projection, near).some((d) => d < 0)) {
                    disposition.status = "source-frustum-outside";
                    continue;
                }
                kind = "cross";
            }
            else if (points.length === 3 || points.length === 4) {
                points = clipPolygon(points, scene.projection, near);
                if (points.length < 3) {
                    disposition.status = "source-frustum-outside";
                    continue;
                }
                kind = "polygon";
            }
            else
                throw new PipelineError("unsupported primitive topology cannot be silently omitted");
            const command = { kind, object_index: obj.index, primitive_index: primitive.index,
                points: points.map((v) => project(v, scene.projection)), rgb: color.rgb };
            if (nibble === 0xd && kind === "polygon")
                command.row_stipple = "even-board-rows";
            if (kind === "cross")
                Object.assign(command, { pixel_offsets: consts.generic_point_offsets, origin: "mesh-point" });
            commands.push(command);
            Object.assign(disposition, { status: "draw-" + kind, color });
        }
        record.status = "processed";
    }
    return { commands, objects, gaps };
}
// ---- Six-page upload deltas (gb_transport.py, VTHLE003) ----
const PAGE = 0x200000, BLOCK = 4096, PAGES6 = 6, BLOCKS6 = (PAGES6 * PAGE) / BLOCK;
export class DeltaUploads6 {
    pages = null;
    changed = [];
    apply(data) {
        check(data.length >= 4, "truncated delta header");
        const dv = view(data), count = dv.getUint32(0, true);
        check(count <= BLOCKS6 && data.length === 4 + count * (4 + BLOCK), "invalid delta count/extent");
        check(this.pages !== null || count === BLOCKS6, "initial delta must supply every image and mask block");
        const pages = this.pages ? [...this.pages] : Array.from({ length: PAGES6 }, () => new Uint8Array(PAGE));
        const copied = new Set(), changed = [];
        let previous = -1;
        for (let i = 0; i < count; i++) {
            const offset = 4 + i * (4 + BLOCK), block = dv.getUint32(offset, true);
            check(block > previous && block < BLOCKS6, "delta blocks must be unique, ordered and in range");
            previous = block;
            changed.push(block);
            const page = Math.floor((block * BLOCK) / PAGE), start = (block * BLOCK) % PAGE;
            if (!copied.has(page)) {
                pages[page] = pages[page].slice();
                copied.add(page);
            }
            pages[page].set(data.subarray(offset + 4, offset + 4 + BLOCK), start);
        }
        this.pages = pages;
        this.changed = changed;
        return pages;
    }
}
// ---- Board lifecycle (gb_live.NativeGbBoard) ----
export class GbBoard {
    allowPartial;
    uploads = new DeltaUploads6();
    program = null;
    consts = null;
    registry = null;
    resources = null;
    modelFingerprint = null;
    palette = null;
    ordinal = 0;
    constructor(allowPartial = true) {
        this.allowPartial = allowPartial;
    }
    touched(pagesOfInterest, first, last) {
        const perPage = PAGE / BLOCK;
        return this.uploads.changed.some((b) => pagesOfInterest.includes(Math.floor(b / perPage)) && b % perPage >= first && b % perPage < last);
    }
    async process(request, memoryFor) {
        const dv = view(request), operation = dv.getUint32(8, true), go = dv.getUint32(16, true), extent = dv.getUint32(20, true);
        check(request.length === extent + 24, "invalid browser board request extent");
        if (operation === 1) {
            this.uploads = new DeltaUploads6();
            this.program = null;
            this.registry = this.resources = this.palette = null;
            this.modelFingerprint = null;
            this.ordinal = 0;
        }
        const pages = this.uploads.apply(request.subarray(24)), memory = memoryFor(pages);
        if (operation === 1) {
            check(this.program === null, "native board released twice without reset");
            this.program = await GbProgram.create(wordSwap(memory.read(0xfe000000, GB_PROGRAM_BYTES)));
            this.consts = gbConstants(this.program);
            return {
                operation: 1, ready: 0, program_sha256: this.program.sha256, game: "gb",
                profile: { first: byteOffset(GB_BLOCK_BITS[0]), second: byteOffset(GB_BLOCK_BITS[1]),
                    size: GB_BLOCK_BYTES, flags: GB_PUBLISH_AT_START },
            };
        }
        check(operation === 2 && this.program, "scene submitted before recognized native bootstrap");
        const ordinal = this.ordinal + 1, expectedGo = ordinal % 2 ? 0xffff : 0;
        check(go === expectedGo, "GO does not follow the original FFF90000/FFFC0000 acquisition order");
        const uploaded = wordSwap(memory.read(0xfe000000, GB_PROGRAM_BYTES));
        check(uploaded.every((v, i) => v === this.program.data[i]), "uploaded program profile changed after bootstrap");
        const base = GB_BLOCK_BITS[go ? 0 : 1], offset = byteOffset(base), image = pages[1].subarray(offset, offset + GB_BLOCK_BYTES), mask = pages[3].subarray(offset, offset + GB_BLOCK_BYTES);
        // Registry and resources, re-decoded only when the model region (FF page below 0x1F0000) changes.
        if (!this.registry || this.touched([1, 3], 0, Math.ceil(0x1f0000 / BLOCK))) {
            const fingerprint = (await sha256(pages[1].subarray(0, 0x1f0000))) + (await sha256(pages[3].subarray(0, 0x1f0000)));
            if (fingerprint !== this.modelFingerprint) {
                this.registry = await decodeGbRegistry(memory);
                this.resources = loadResources(this.registry, memory);
                this.modelFingerprint = fingerprint;
            }
        }
        if (!this.palette || this.touched([1, 3], 0x1f0000 / BLOCK, Math.ceil(0x1f2000 / BLOCK)))
            this.palette = gbPalette(memory);
        const decoded = decodeBlock(image, mask), packet = await sha256(image.subarray(0, decoded.packet_bytes)), scene = sceneFromBlock(decoded, packet, gbMirror(memory));
        const { commands, objects, gaps } = await processScene(scene, this.registry, this.resources, this.palette, this.consts, this.program, new BitmapPage(pages[4], pages[5]), this.allowPartial);
        this.ordinal = ordinal;
        const statuses = counts(objects.flatMap((o) => o.primitive_dispositions.map((p) => p.status)));
        const native = {
            status: "captured-scene-native-candidate-not-complete-acceptance", game: "gb",
            source_program_sha256: this.program.sha256, scene_packet_sha256: packet, constants: this.consts,
            background: [0, 0, 0, 0], frame: ordinal, board: 0, cell_0040_mirror_x: scene.projection.mirror_x,
            allow_partial: this.allowPartial,
            camera: { translation: scene.view.translation, basis: scene.view.matrix_source_order },
            object_count: scene.object_count, command_count: commands.length,
            command_kinds: counts(commands.map((c) => c.kind)), disposition_counts: statuses,
            object_status_counts: counts(objects.map((o) => o.status)), fidelity_gaps: [...gaps].sort(),
            objects, commands,
        };
        return { operation: 2, ready: go, ordinal, packet_sha256: packet, scene: {
                view: scene.view, control_words: scene.control_words, objects: []
            }, native };
    }
}
