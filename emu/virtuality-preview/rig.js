export const wrap = value => ((value + 180) % 360 + 360) % 360 - 180;
const clamp = value => Math.max(-80, Math.min(80, value));
const radians = value => value * Math.PI / 180;

// The original character model, in millimetres: the neck is 281 below the head
// receiver and tilts with it; the gun arm's shoulder hangs 185 to the side of
// the neck and 60 below, and turns only with the body.
const NECK = 281, SHOULDER = [185, -60];
// Held at chest height, centred in front of the body: from the shoulder to the
// hand receiver, [side, forward, up], swinging up and down with the view.
const ARM = [-185, 450, -89];
// Hand receiver relative to the head receiver, in tracker centimetres.
export function handPosition(yaw, pitch) {
  const turn = radians(yaw), rise = radians(-pitch), c = Math.cos(rise), s = Math.sin(rise);
  const side = SHOULDER[0] + ARM[0];
  const forward = NECK * s + ARM[1] * c - ARM[2] * s;
  const up = -NECK * c + SHOULDER[1] + ARM[1] * s + ARM[2] * c;
  // The game reads x, y, z as -Y, -X, -Z of the tracker, at 10 units per cm.
  return [-(forward * Math.cos(turn) - side * Math.sin(turn)) / 10,
          -(forward * Math.sin(turn) + side * Math.cos(turn)) / 10, -up / 10];
}

export class Rig {
  constructor(sensitivity = .15) { this.sensitivity = sensitivity; this.yaw = 0; this.pitch = 0; }
  look(dx, dy) { this.yaw = wrap(this.yaw - dx * this.sensitivity); this.pitch = clamp(this.pitch + dy * this.sensitivity); }
  set(yaw, pitch) { this.yaw = wrap(yaw); this.pitch = clamp(pitch); }
  reset() { this.set(0, 0); }
  poses() {
    // Original game's different head/controller sensor mounting, as verified
    // by the native FPS control probe. No game camera/state is written here.
    return [[0, 0, 0, this.yaw, this.pitch, 0], [...handPosition(this.yaw, this.pitch), wrap(this.yaw + 180), -this.pitch, 0]];
  }
}

export function deviceDirection(alpha, beta, gamma) {
  // DeviceOrientation's intrinsic Z-X'-Y'' rotation, applied to the direction
  // through the back of the screen (-Z). That optical axis is invariant under
  // rolling the phone between portrait and either landscape orientation.
  const a = radians(alpha), b = radians(beta), g = radians(gamma);
  return [-Math.sin(g) * Math.cos(a) - Math.sin(b) * Math.cos(g) * Math.sin(a),
          -Math.sin(g) * Math.sin(a) + Math.sin(b) * Math.cos(g) * Math.cos(a),
          -Math.cos(b) * Math.cos(g)];
}

export class MotionAim {
  constructor(rig) { this.rig = rig; this.reference = null; this.latest = null; this.base = [0, 0]; }
  update(alpha, beta, gamma) {
    if (![alpha, beta, gamma].every(value => typeof value === 'number' && Number.isFinite(value))) return false;
    const [x, y, z] = deviceDirection(alpha, beta, gamma);
    // Heading is undefined near vertical; retain the previous heading there.
    const heading = Math.hypot(x, y) > .04 ? Math.atan2(x, y) * 180 / Math.PI : this.latest?.[0];
    if (heading === undefined) return false;
    const elevation = Math.asin(Math.max(-1, Math.min(1, z))) * 180 / Math.PI;
    this.latest = [heading, elevation];
    if (!this.reference) this.rebase();
    this.rig.set(this.base[0] - wrap(heading - this.reference[0]),
                 this.base[1] - (elevation - this.reference[1]));
    return true;
  }
  rebase() { this.reference = this.latest?.slice() ?? null; this.base = [this.rig.yaw, this.rig.pitch]; }
  recenter() { this.rig.reset(); this.rebase(); }
}
