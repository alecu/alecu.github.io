import { check, finite } from "./binary.js";
export function f32(value) {
    check(Number.isFinite(value), "native numeric input must be finite");
    const n = Math.fround(value);
    check(Number.isFinite(n), "native float32 overflow is unsupported");
    return n;
}
export function nearestInteger(value) {
    const v = f32(value), floor = Math.floor(v), fraction = v - floor, result = fraction < 0.5
        ? floor
        : fraction > 0.5
            ? floor + 1
            : floor % 2 === 0
                ? floor
                : floor + 1;
    return result === 0 ? 0 : result;
}
export const signed16 = (word) => (word & 65535) - (word & 32768 ? 65536 : 0);
export const negative = (v) => v < 0 || Object.is(v, -0);
// Match CPython 3.13's compensated float sum, including its integer-zero start.
// HLE numeric policy only; no TMS instruction or pipeline arithmetic claim.
export function sum3(a, b, c) {
    let sum = 0 + a, correction = 0;
    for (const x of [b, c]) {
        const t = sum + x;
        correction += Math.abs(sum) >= Math.abs(x) ? sum - t + x : x - t + sum;
        sum = t;
    }
    return correction && Number.isFinite(correction) ? sum + correction : sum;
}
export const dot = (a, b) => sum3(a[0] * b[0], a[1] * b[1], a[2] * b[2]);
export function rotate(v, m) {
    return finite([
        sum3(m[0] * v[0], m[1] * v[1], m[2] * v[2]),
        sum3(m[3] * v[0], m[4] * v[1], m[5] * v[2]),
        sum3(m[6] * v[0], m[7] * v[1], m[8] * v[2]),
    ]);
}
export function cameraPoint(v, obj, scene) {
    const w = rotate(v, obj.matrix_wire_order), delta = w.map((n, i) => n + obj.translation[i] - scene.view.translation[i]);
    const result = rotate(delta, scene.view.matrix_source_order);
    result[0] += scene.view.trailer;
    return finite(result);
}
export const cameraNormal = (n, obj, scene) => rotate(rotate(finite(n), obj.matrix_wire_order), scene.view.matrix_source_order);
export function octant(scene, obj) {
    const delta = scene.view.translation.map((v, i) => f32(v - obj.translation[i])), m = obj.matrix_wire_order;
    const local = [0, 1, 2].map((i) => f32(f32(f32(delta[0] * m[i]) + f32(delta[1] * m[3 + i])) +
        f32(delta[2] * m[6 + i])));
    return {
        status: "source-sign-rule-with-native-f32-algebra",
        camera_in_object_axes: local,
        encoded_variant_index: local.reduce((n, v, i) => n + (!negative(v) ? 1 << i : 0), 0),
        zero_axes: local.flatMap((v, i) => (v === 0 ? [i] : [])),
        sign_bits: local.map((v) => Number(negative(v))),
    };
}
export function clipDistances(p, projection, near) {
    const [x, y, z] = p, [l, r, b, t] = projection.clip_bounds;
    return [y - near, x - l * y, r * y - x, z - b * y, t * y - z];
}
export function clipPolygon(points, projection, near) {
    let result = points;
    for (let plane = 0; plane < 5; plane++) {
        const old = result;
        result = [];
        if (!old.length)
            break;
        let previous = old[old.length - 1], pd = clipDistances(previous, projection, near)[plane];
        for (const current of old) {
            const cd = clipDistances(current, projection, near)[plane];
            if (cd >= 0 !== pd >= 0) {
                const t = pd / (pd - cd);
                result.push(previous.map((v, i) => v + t * (current[i] - v)));
            }
            if (cd >= 0)
                result.push(current);
            previous = current;
            pd = cd;
        }
    }
    return result;
}
export function project(point, p) {
    const [x, y, z] = finite(point);
    check(y > 0, "projection requires positive source camera-Y depth");
    return [
        p.center_x + nearestInteger(f32(f32(f32(x) * p.screen_distance) / f32(y))),
        p.center_y + nearestInteger(f32(f32(f32(z) * -p.screen_distance) / f32(y))),
    ];
}
