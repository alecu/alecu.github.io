import { aperture, check, floatBits, sha256, view } from "./binary.js";
import { signed16 } from "./numerics.js";
export const PROGRAM_SHA256 = "ff5dbcfca753507aa6d3ba8864b73407918a53252beb494fab9eca12f079e610";
export class ConsumerSource {
    data;
    formatEntries;
    dv;
    constructor(data) {
        this.data = data;
        this.dv = view(data);
        this.formatEntries = this.words(0xfe031900, 4);
    }
    static async create(data) {
        check(data.length === 36772 && (await sha256(data)) === PROGRAM_SHA256, "consumer selection requires pinned original uploaded program");
        return new ConsumerSource(data);
    }
    words(address, count) {
        check(address >>> 24 === 0xfe &&
            (address & 31) === 0 &&
            count >= 0 &&
            aperture(address) + count * 4 <= this.data.length, "invalid original-program word range");
        return Array.from({ length: count }, (_, i) => this.dv.getUint32(aperture(address) + i * 4, true));
    }
    immediate(site, size = 4) {
        const offset = aperture(site + 16);
        return size === 2
            ? this.dv.getUint16(offset, true)
            : this.dv.getUint32(offset, true);
    }
    async effect8() {
        const address = 0xfe040040, count = this.words(address, 1)[0], words = this.words(address, 1 + count * 5);
        const records = Array.from({ length: count }, (_, i) => {
            const raw = words.slice(1 + i * 5, 6 + i * 5), xyz = raw.slice(0, 3).map(floatBits);
            return {
                index: i,
                raw_words: raw,
                first_three_float_values: xyz.every(Number.isFinite) ? xyz : null,
                last_two_words_uninterpreted: raw.slice(3),
            };
        });
        return {
            source_address_bits: address,
            record_count: count,
            record_words: 5,
            source_sha256: await sha256(this.data.subarray(aperture(address), aperture(address) + words.length * 4)),
            transform_and_lifetime_status: "unresolved",
            records,
        };
    }
    async linearEffect(kind) {
        check(kind === 6 || kind === 7, "unknown linear point effect");
        const address = this.immediate(kind === 6 ? 0x5bc0 : 0x69e0), count = this.words(address, 1)[0], words = this.words(address, 1 + count * 4);
        const records = Array.from({ length: count }, (_, i) => {
            const raw = words.slice(1 + i * 4, 5 + i * 4), velocity = raw.slice(0, 3).map(floatBits);
            check(velocity.every(Number.isFinite), "nonfinite required effect velocity");
            return { index: i, velocity, end_age: raw[3], raw_words: raw };
        });
        return {
            source_address_bits: address,
            record_count: count,
            records,
            source_sha256: await sha256(this.data.subarray(aperture(address), aperture(address) + words.length * 4)),
        };
    }
}
export function sourceConstants(source) {
    const words = source.words(0xfe028560, 121), viewport = source.words(0xfe000760, 1)[0], colors = [0xfe007390, 0xfe0073c0].map((a) => source.dv.getUint32(aperture(a), true));
    check(colors.every((v) => (v & 65535) === v >>> 16), "point effect source color replication differs");
    const cross = (sites) => {
        const offsets = [[0, 0]];
        for (const site of sites) {
            const v = source.immediate(site), last = offsets[offsets.length - 1];
            offsets.push([last[0] + signed16(v), last[1] + signed16(v >>> 16)]);
        }
        return offsets;
    };
    const point = source.words(0xfe047cc0, 3)[2];
    check(point === 0xfe00bd90, "generic point dispatch differs");
    return {
        near: floatBits(words[0x0f]),
        unlit_offset_limit: words[0x70],
        channel_weights: [words[0x65], words[0x66]],
        channel_maxima: [words[0x0e], words[0x5f], words[0x0e]],
        effect8_packed_colors: colors.map((v) => v & 65535),
        generic_point_entry_bits: point,
        generic_point_offsets: cross([0xbdd0, 0xbe10, 0xbe50, 0xbe90]),
        effect8_point_offsets: cross([0x74a0, 0x74e0, 0x7520, 0x7560]),
        width: (viewport & 65535) + 1,
        height: (viewport >>> 16) + 1,
    };
}
export function selectObject(obj, catalog, palette, source) {
    const tag = obj.model_tag, kind = (tag >>> 12) & 15, result = {
        object_index: obj.index,
        raw_tag: tag,
        dispatch_class: kind,
    };
    if ([0, 1, 2, 3, 4, 9, 10].includes(kind))
        Object.assign(result, {
            family: "registry-model",
            model_slot: (tag >>> 4) & 255,
            pen_change_slot: tag & 7,
            resource_variant: (tag >>> 16) & 3,
        });
    else if ([6, 7, 8].includes(kind))
        Object.assign(result, {
            family: "point-family-" + kind,
            low_byte_parameter: tag & 255,
        });
    else
        result.family = "source-dispatch-return-without-draw";
    if (result.family !== "registry-model") {
        result.rendering_status = [6, 7, 8].includes(kind)
            ? "point-transform-rule-unresolved"
            : "source-return";
        if (kind === 8)
            result.point_source_address_bits = 0xfe040040;
        return result;
    }
    if (result.model_slot >= catalog.model_count) {
        result.rendering_status = "source-model-slot-out-of-range-return";
        return result;
    }
    const change = palette.pen_changes.find((p) => p.slot === result.pen_change_slot);
    check(change, "selected pen-change slot lacks upload");
    Object.assign(result, {
        pen_change: change,
        parameter_high_half: obj.packed_parameters >>> 16,
        effective_material_status: "FPU-pen-application-unresolved",
    });
    const pairs = catalog.slots[result.model_slot].resource_pairs;
    check(pairs.length === 6, "model slot needs six resource pairs");
    const variant = result.resource_variant, selections = [];
    if (variant !== 3)
        for (const base of [0, 3]) {
            if (base === 3 && !pairs[3].pointer_bits)
                continue;
            let index = base + variant;
            while (index > base && !pairs[index].pointer_bits)
                index--;
            const pair = pairs[index], pointer = pair.pointer_bits, param = pair.parameter;
            check(pointer && param !== null, "selected resource/parameter lacks actual upload");
            const selected = {
                pair_index: index,
                pointer_bits: pointer,
                format_parameter: param,
            };
            if (param >= 4)
                selected.status = "source-format-out-of-range-return";
            else {
                const resource = catalog.resources.find((r) => r.address_bits === pointer);
                check(resource, "selected resource absent from catalog");
                Object.assign(selected, {
                    status: "resource-selected-view-variant-unresolved",
                    format_entry_bits: source.formatEntries[param],
                    encoded_variant_count: resource.frame_count,
                });
            }
            selections.push(selected);
        }
    result.selected_resources = selections;
    result.rendering_status =
        variant === 3
            ? "source-variant-three-return"
            : "resource-view-variant-rule-unresolved";
    return result;
}
