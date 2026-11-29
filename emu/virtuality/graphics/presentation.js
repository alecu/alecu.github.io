import { aperture, check, concat, hex, sha256, } from "./binary.js";
import { f32, nearestInteger, signed16 } from "./numerics.js";
const xy = (word) => [signed16(word), signed16(word >>> 16)];
export function validateControls(c) {
    check(!(c[0] & 6) &&
        !(c[1] & 0xc000) &&
        !(c[2] & 0xffffff) &&
        c.slice(3).every((v) => v === 0), "required HUD/overlay/control field has not been recovered");
}
export function frameMode(scene, source, constants) {
    let offset = aperture(0xfe047b00);
    const settings = new Map();
    while (true) {
        check(offset + 4 <= source.data.length, "truncated clear initialization table");
        const a = source.dv.getUint32(offset, true);
        offset += 4;
        if ((a & 65535) === 65535)
            break;
        settings.set(a, source.dv.getUint16(offset, true));
        offset += 2;
    }
    const pixelBits = settings.get(0xc0000150), seed = source.immediate(0x2aa0), seedWidth = seed & 65535, seedRows = seed >>> 16, seedPitch = source.immediate(0x2a20, 2), copyPitch = source.immediate(0x2c10, 2), copies = source.immediate(0x3510) >>> 16, colors = [source.immediate(0x2a50, 2), source.immediate(0x2ae0, 2)];
    check(pixelBits === 16 &&
        seedWidth * pixelBits === seedPitch &&
        seedPitch * seedRows === copyPitch &&
        seedRows * copies === constants.height &&
        seedWidth >= constants.width &&
        colors.every((v) => v === 0), "original clear block differs from recovered viewport contract");
    const clear = {
        status: "source-software-zero-block-contract-not-hardware-VRAM-validation",
        packed_color: colors[0],
        rgba: [0, 0, 0, 1],
        pixel_bits: pixelBits,
        seed_width: seedWidth,
        seed_rows: seedRows,
        seed_pitch_bits: seedPitch,
        copy_step_bits: copyPitch,
        copies,
        covered_width: seedWidth,
        covered_height: seedRows * copies,
    };
    const c = scene.control_words, selector = (c[1] >>> 4) & 3;
    if (selector) {
        const address = selector === 1
            ? source.immediate(0x84b0)
            : selector === 2
                ? source.immediate(0x8510)
                : null, extent = source.immediate(0x85b0), width = extent & 65535, height = extent >>> 16, pitch = source.immediate(0x8580, 2);
        check(width === constants.width &&
            height === constants.height &&
            pitch === width * 16, "full-screen bitmap layout differs");
        return {
            kind: address ? "fullscreen-bitmap" : "source-clear-only-return",
            selector,
            source_bits: address,
            width,
            height,
            source_pitch_bits: pitch,
            clear,
            source_path: "GSP fc0..1070 -> 8420..8600 -> 18d0; objects bypassed",
        };
    }
    const ordinary = c[0] === 1 && c.slice(1).every((v) => v === 0);
    if (!ordinary)
        validateControls(c);
    return {
        kind: "geometry",
        clear,
        source_path: ordinary
            ? "GSP 1090..18d0; 8610 bit0 return and 9e70 no overlay flags"
            : "GSP 1090..18d0; 8610 HUD then 9e70 overlays",
    };
}
export async function bitmapCommand(mode, memory, c) {
    const raw = memory.read(mode.source_bits, mode.width * mode.height * 2);
    return {
        kind: "bitmap",
        source_bits: mode.source_bits,
        width: mode.width,
        height: mode.height,
        source_physical_sha256: await sha256(raw),
        source_physical_hex: hex(raw),
        channel_weights: c.channel_weights,
        channel_maxima: c.channel_maxima,
        pixel_count: mode.width * mode.height,
    };
}
export async function frontendCommands(scene, source, memory, constants) {
    const controls = scene.control_words;
    validateControls(controls);
    const [c0, c1, c2] = controls, commands = [];
    const imm = (site, size = 4) => source.immediate(site, size);
    async function rectangle(address, destination, extent, pitch, transparent, origin) {
        const width = extent & 65535, height = extent >>> 16;
        check(address >>> 24 === 0xfe && (address & 15) === 0 && width && height, "required HUD/overlay source is not a recovered rectangle");
        const raw = concat(Array.from({ length: height }, (_, row) => memory.read(address + row * pitch, width * 2)));
        commands.push({
            kind: "bitmap",
            origin,
            source_bits: address,
            destination,
            width,
            height,
            source_pitch_bits: pitch,
            transparent_zero: transparent,
            source_physical_sha256: await sha256(raw),
            source_physical_hex: hex(raw),
            pixel_count: width * height,
            channel_weights: constants.channel_weights,
            channel_maxima: constants.channel_maxima,
        });
    }
    const direct = async (a, b, c, p, t, o) => rectangle(imm(a), xy(imm(b)), imm(c), p, t, o);
    if (!(c0 & 1)) {
        const shift = signed16(nearestInteger(f32(f32(f32(scene.view.trailer) * f32(scene.projection.screen_distance)) / f32(imm(0x8670, 2))))), pitch = imm(0x88f0, 2);
        const glyph = async (table, value, destination, large = false) => rectangle(source.words(table + (value & 15) * 32, 1)[0], [signed16(destination[0] + shift), destination[1]], imm(large ? 0x9d70 : 0x9c80), pitch, true, large ? "hud-large-glyph" : "hud-small-glyph");
        async function score(player, destination) {
            const table = imm([0x8cd0, 0x8f50, 0x91e0, 0x9470][player]), word = player < 2 ? c0 : c1, lowShift = player % 2 === 0 ? 24 : 16;
            await glyph(table, word >>> lowShift, destination);
            let d = xy(imm([0x8d80, 0x9000, 0x9290, 0x9520][player]));
            await glyph(table, word >>> (lowShift + 4), destination.map((v, i) => v + d[i]));
            if (c1 & (1 << (8 + player))) {
                d = xy(imm([0x8e50, 0x90d0, 0x9360, 0x95f0][player]));
                await rectangle(imm([0x8e80, 0x9100, 0x9390, 0x9620][player]), destination.map((v, i) => v + d[i]), imm([0x8eb0, 0x9130, 0x93c0, 0x9650][player]), pitch, true, "hud-player-highlight");
            }
        }
        if (c1 & 0x40) {
            const sites = [0x98c0, 0x9910, 0x9960, 0x99b0];
            for (let p = 0; p < 4; p++)
                await score(p, xy(imm(sites[p])));
        }
        else {
            if (c0 & 8)
                await direct(0x9dc0, 0x9df0, 0x9e20, pitch, true, "hud-dead-banner");
            else {
                const table = imm(0x9d10);
                for (const [value, site] of [
                    [c0 >>> 12, 0x8ad0],
                    [imm(0x8b20, 2), 0x8b40],
                    [c0 >>> 8, 0x8bb0],
                    [c0 >>> 4, 0x8c20],
                ])
                    await glyph(table, value, xy(imm(site)), true);
            }
            await score((c1 >>> 12) & 3, xy(imm(0x9af0)));
            if (c1 & 0x80) {
                const table = imm(0x9700), destination = xy(imm(0x9ba0));
                await glyph(table, c2 >>> 24, destination);
                let d = xy(imm(0x97b0));
                await glyph(table, c2 >>> 28, destination.map((v, i) => v + d[i]));
                d = xy(imm(0x9810));
                await rectangle(imm(0x9840), destination.map((v, i) => v + d[i]), imm(0x9870), pitch, true, "hud-auxiliary-label");
            }
        }
    }
    const pitch = imm(0x9e70, 2);
    if (c1 & 8) {
        await direct(0x9f10, 0x9f40, 0x9f70, pitch, false, "overlay-panel");
        for (const [a, b, c] of [
            [0xa0a0, 0xa0d0, 0xa100],
            [0xa140, 0xa170, 0xa1a0],
            [0xa1e0, 0xa210, 0xa240],
            [0xa280, 0xa2b0, 0xa2e0],
        ])
            await direct(a, b, c, pitch, true, "overlay-panel-edge");
    }
    if (c1 & 4)
        await rectangle(source.words(imm(0xa3c0) + (c1 & 3) * 32, 1)[0], xy(imm(0xa440)), imm(0xa410), pitch, false, "overlay-selected-panel");
    return commands;
}
