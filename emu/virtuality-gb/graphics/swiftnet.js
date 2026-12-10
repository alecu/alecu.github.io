// Original host h71+06ae..0768 / 0798..08b6. Frame transport excludes FCS.
// This parser is for observation only; it never rewrites original frames.
import { check } from "./binary.js";
export function inspectSwiftFrame(frame) {
    check(frame.length >= 14 && frame.length <= 1514, "SwiftNet frame extent");
    const records = [];
    let offset = 14;
    while (offset < frame.length && frame[offset] !== 0) {
        check(offset + 2 <= frame.length, "SwiftNet record header extent");
        const end = offset + 2 + frame[offset + 1];
        check(end <= frame.length, "SwiftNet record payload extent");
        records.push({ type: frame[offset], offset, payload: frame.slice(offset + 2, end) });
        offset = end;
    }
    check(offset < frame.length, "SwiftNet frame has no zero terminator");
    return {
        destination: frame.slice(0, 6), source: frame.slice(6, 12),
        headerType: (frame[12] << 8) | frame[13], records,
        terminatorOffset: offset, tail: frame.slice(offset + 1),
    };
}
