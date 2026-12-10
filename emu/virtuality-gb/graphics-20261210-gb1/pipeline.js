import { check, counts, finite } from "./binary.js";
import { cameraNormal, cameraPoint, clipDistances, clipPolygon, dot, nearestInteger, octant, project, rotate, signed16, } from "./numerics.js";
import { selectObject, sourceConstants, PROGRAM_SHA256, } from "./source.js";
import { bitmapCommand, frameMode, frontendCommands } from "./presentation.js";
export function painterKey(obj, scene) {
    return [
        signed16(obj.packed_parameters),
        -dot(obj.translation.map((v, i) => v - scene.view.translation[i]), scene.view.matrix_source_order.slice(3, 6)),
    ];
}
export function packedChannels(word, weights) {
    const [g, b] = weights;
    return [word % g, Math.floor(word / g) % (b / g), Math.floor(word / b)];
}
export function materialColor(primitive, normal, scene, change, palette, c, wrapOverflow = false) {
    const offset = primitive.material_word & 65535;
    check(offset % 3 === 0 && offset / 3 < palette.entries.length, "material does not reference actual palette");
    const unlit = offset < c.unlit_offset_limit;
    let factors = [1, 1, 1], selected = offset;
    if (!unlit) {
        check(normal, "lit material requires actual normal");
        const intensity = 1 + dot(normal, scene.lighting.direction);
        factors = scene.lighting.first_three_values.map((v, i) => Math.min(1, v + intensity * scene.lighting.half_rgb[i]));
        if (offset === change.old_word_offset)
            selected = change.new_word_offset;
    }
    check(selected % 3 === 0 && selected / 3 < palette.entries.length, "pen change references no uploaded palette entry");
    const values = finite(factors.map((v, i) => v * palette.entries[selected / 3].components[i]));
    check(values.every((v) => v >= 0), "negative color conversion needs source-specific review");
    let integers = values.map(nearestInteger), overflow = null;
    const maxima = c.channel_maxima;
    if (!integers.every((v, i) => v <= maxima[i])) {
        // Grid Busters only (tools/hle/pipeline.py material_color): accept an overflow where the
        // wrapped low sixteen bits and per-channel saturation give the same pixel; Dactyl keeps failing.
        check(wrapOverflow, "color exceeds source channel widths");
        const w = c.channel_weights, packed = integers[0] + w[0] * integers[1] + w[1] * integers[2], wrapped = packedChannels(packed & 65535, w), saturated = integers.map((v, i) => Math.min(v, maxima[i]));
        check(wrapped.every((v, i) => v === saturated[i]), "palette/color result exceeds the source channel widths");
        overflow = { unclamped: values, wrap_equals_saturation: true };
        integers = saturated;
    }
    return {
        ...(wrapOverflow ? { overflow_candidate: overflow } : {}),
        unlit,
        source_pen_index: offset / 3,
        selected_pen_index: selected / 3,
        lighting_factors: factors,
        component_values: values,
        packed_candidate: integers[0] +
            c.channel_weights[0] * integers[1] +
            c.channel_weights[1] * integers[2],
        rgb: integers.map((v, i) => v / maxima[i]),
    };
}
export async function decodeScene(scene, catalog, palette, source, ordinal, memory) {
    check(ordinal >= 1, "positive submission ordinal required");
    const constants = sourceConstants(source), presentation = frameMode(scene, source, constants), commands = [], objects = [];
    const common = {
        source_program_sha256: PROGRAM_SHA256,
        scene_packet_sha256: scene.packet_sha256,
        constants,
        presentation,
        background: presentation.clear.rgba,
        submission_ordinal: ordinal,
        object_count: scene.object_count,
    };
    if (presentation.kind !== "geometry") {
        if (presentation.kind === "fullscreen-bitmap")
            commands.push(await bitmapCommand(presentation, memory, constants));
        return {
            ...common,
            status: "captured-presentation-native-candidate-not-complete-acceptance",
            command_count: commands.length,
            command_kinds: counts(commands.map((c) => c.kind)),
            disposition_counts: {
                "source-presentation-bypassed-object": scene.object_count,
            },
            fidelity_gaps: ["live acquisition/display scheduling is not integrated"],
            objects: scene.objects.map((obj) => ({
                object_index: obj.index,
                raw_tag: obj.model_tag,
                status: "source-presentation-bypassed-object",
                primitive_dispositions: [],
            })),
            commands,
        };
    }
    const resources = new Map(catalog.resources.map((r) => [r.address_bits, r]));
    const ordered = [...scene.objects].sort((a, b) => {
        const ak = painterKey(a, scene), bk = painterKey(b, scene);
        return ak[0] - bk[0] || ak[1] - bk[1];
    });
    for (const obj of ordered) {
        const selection = selectObject(obj, catalog, palette, source), record = {
            object_index: obj.index,
            raw_tag: obj.model_tag,
            painter_key: painterKey(obj, scene),
            selection,
            primitive_dispositions: [],
        };
        objects.push(record);
        if (selection.family === "point-family-6" ||
            selection.family === "point-family-7") {
            const kind = selection.dispatch_class, effect = await source.linearEffect(kind), age = selection.low_byte_parameter, base = rotate(obj.translation.map((v, i) => v - scene.view.translation[i]), scene.view.matrix_source_order), counter = (source.words(0xfe00c160, 1)[0] + ordinal) >>> 0, colors = (kind === 6 ? [0x5f60, 0x5f90] : [0x6d80, 0x6d80]).map((a) => source.immediate(a) & 65535);
            for (const point of effect.records) {
                const d = {
                    kind: "effect" + kind + "-point",
                    index: point.index,
                    age,
                    end_age: point.end_age,
                };
                record.primitive_dispositions.push(d);
                if (age > point.end_age) {
                    d.status = "source-age-past-end";
                    continue;
                }
                const position = finite(base.map((v, i) => v + age * point.velocity[i]));
                position[0] += scene.view.trailer;
                if (clipDistances(position, scene.projection, constants.near).some((v) => v < 0)) {
                    d.status = "source-frustum-outside";
                    continue;
                }
                const projected = project(position, scene.projection);
                if (projected.every((v) => (v & 65535) === 0)) {
                    d.status = "source-zero-packed-coordinate-return";
                    continue;
                }
                const parity = ((effect.record_count - point.index) ^ counter) & 1, rgb = packedChannels(colors[parity], constants.channel_weights);
                commands.push({
                    kind: "cross",
                    object_index: obj.index,
                    primitive_index: point.index,
                    points: [projected],
                    pixel_offsets: constants.generic_point_offsets,
                    origin: "effect" + kind,
                    rgb: rgb.map((v, i) => v / constants.channel_maxima[i]),
                });
                Object.assign(d, {
                    status: "draw-cross",
                    camera_position: position,
                    packed_color: colors[parity],
                    source_frame_counter: counter,
                });
            }
            continue;
        }
        if (selection.family === "point-family-8") {
            const effect = await source.effect8(), age = selection.low_byte_parameter;
            for (const point of effect.records) {
                const [delay, end] = point.last_two_words_uninterpreted, d = {
                    kind: "effect8-point",
                    index: point.index,
                    age,
                    delay_candidate: delay,
                    end_candidate: end,
                };
                record.primitive_dispositions.push(d);
                if (age > end) {
                    d.status = "source-age-past-end";
                    continue;
                }
                check(point.first_three_float_values, "point-effect velocity has unresolved nonfinite bits");
                const position = cameraPoint(point.first_three_float_values.map((v) => v * Math.max(age - delay, 0)), obj, scene);
                if (clipDistances(position, scene.projection, constants.near).some((v) => v < 0)) {
                    d.status = "source-frustum-outside";
                    continue;
                }
                const packed = constants.effect8_packed_colors[(effect.record_count - point.index) & 1], rgb = packedChannels(packed, constants.channel_weights);
                commands.push({
                    kind: "cross",
                    object_index: obj.index,
                    primitive_index: point.index,
                    points: [project(position, scene.projection)],
                    pixel_offsets: constants.effect8_point_offsets,
                    origin: "effect8",
                    rgb: rgb.map((v, i) => v / constants.channel_maxima[i]),
                });
                d.status = "draw-cross";
            }
            continue;
        }
        if (selection.family !== "registry-model") {
            check(selection.family === "source-dispatch-return-without-draw", "unimplemented required family");
            record.status = "source-return";
            continue;
        }
        if (selection.rendering_status === "source-model-slot-out-of-range-return") {
            record.status = selection.rendering_status;
            continue;
        }
        const variant = octant(scene, obj);
        record.octant = variant;
        const normals = new Map(), colors = new Map();
        for (const selected of selection.selected_resources) {
            if (selected.status === "source-format-out-of-range-return")
                continue;
            check(selected.format_entry_bits === source.formatEntries[0], "selected resource format has not been recovered");
            const resource = resources.get(selected.pointer_bits);
            check(resource && resource.frame_count === 8, "camera-octant path requires eight actual encoded blocks");
            const frame = resource.frames[variant.encoded_variant_index], vertices = frame.vertices.map((v) => cameraPoint(v, obj, scene));
            for (const primitive of frame.primitives) {
                const indices = primitive.vertex_indices, d = {
                    kind: "mesh-primitive",
                    resource_bits: resource.address_bits,
                    variant: variant.encoded_variant_index,
                    index: primitive.index,
                    vertex_count: indices.length,
                    material_word: primitive.material_word,
                };
                record.primitive_dispositions.push(d);
                if ((primitive.material_word >>> 16) & selection.parameter_high_half) {
                    d.status = "source-object-material-mask";
                    continue;
                }
                let normal = null;
                if (indices.length >= 3 ||
                    (primitive.material_word & 65535) >= constants.unlit_offset_limit) {
                    if (primitive.auxiliary_float_values === null) {
                        if (indices.length >= 3 &&
                            primitive.auxiliary_words.some((w) => (w & 0x7f800000) === 0x7f800000 && w & 0x007fffff)) {
                            Object.assign(d, {
                                status: "source-nan-backface",
                                auxiliary_words: primitive.auxiliary_words,
                                source_path: "external 009d..00a8 inverse-N discard before shading",
                            });
                            continue;
                        }
                        throw Error("unresolved nonfinite auxiliary vector; object " +
                            obj.index +
                            " primitive " +
                            primitive.index);
                    }
                    const key = primitive.auxiliary_words.join(",");
                    if (!normals.has(key))
                        normals.set(key, cameraNormal(primitive.auxiliary_float_values, obj, scene));
                    normal = normals.get(key);
                }
                if (indices.length >= 3 && dot(vertices[indices[0]], normal) >= 0) {
                    d.status = "source-backface";
                    continue;
                }
                const colorKey = primitive.material_word +
                    ":" +
                    (normal ? primitive.auxiliary_words.join(",") : "none");
                if (!colors.has(colorKey))
                    colors.set(colorKey, materialColor(primitive, normal, scene, selection.pen_change, palette, constants));
                const color = colors.get(colorKey);
                let points = indices.map((i) => vertices[i]), kind;
                if (points.length === 1) {
                    if (clipDistances(points[0], scene.projection, constants.near).some((v) => v < 0)) {
                        d.status = "source-frustum-outside";
                        continue;
                    }
                    kind = "cross";
                }
                else if (points.length === 3 || points.length === 4) {
                    points = clipPolygon(points, scene.projection, constants.near);
                    if (points.length < 3) {
                        d.status = "source-frustum-outside";
                        continue;
                    }
                    kind = "polygon";
                }
                else
                    throw Error("unsupported primitive topology cannot be silently omitted");
                const command = {
                    kind,
                    object_index: obj.index,
                    primitive_index: primitive.index,
                    points: points.map((v) => project(v, scene.projection)),
                    rgb: color.rgb,
                };
                if (kind === "cross")
                    Object.assign(command, {
                        pixel_offsets: constants.generic_point_offsets,
                        origin: "mesh-point",
                    });
                commands.push(command);
                Object.assign(d, { status: "draw-" + kind, color });
            }
        }
    }
    commands.push(...(await frontendCommands(scene, source, memory, constants)));
    return {
        ...common,
        status: "captured-scene-native-candidate-not-complete-acceptance",
        command_count: commands.length,
        command_kinds: counts(commands.map((c) => c.kind)),
        disposition_counts: counts(objects.flatMap((o) => o.primitive_dispositions.map((p) => p.status))),
        fidelity_gaps: [
            "OpenGL polygon edge coverage is not the original fixed-point rasterizer",
            "internal native arithmetic is not a bit-exact TMS pipeline",
        ],
        objects,
        commands,
    };
}
