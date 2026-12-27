export class FrameLink {
    delayMs;
    maxFrames;
    maxAgeMs;
    impairment;
    members;
    queue = [];
    lastDue = new Map();
    randomState;
    origin = null;
    sequence = 0;
    lastMs = 0;
    queuedBytes = 0;
    failed = false;
    constructor(nodes, delayMs = 0, maxFrames = 128, maxAgeMs = 500, impairment = {}) {
        this.delayMs = delayMs;
        this.maxFrames = maxFrames;
        this.maxAgeMs = maxAgeMs;
        this.impairment = impairment;
        if (nodes.length < 1 || nodes.length > 4 || new Set(nodes).size !== nodes.length ||
            nodes.some(n => !Number.isInteger(n) || n < 1 || n > 4))
            throw Error("Frame link requires one to four distinct pod identities");
        if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs >= maxAgeMs ||
            !Number.isInteger(maxFrames) || maxFrames < 1 || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0)
            throw Error("Invalid frame link bounds");
        const { jitterMs = 0, stallEveryMs = 0, stallMs = 0, seed = 1 } = impairment;
        if (!Number.isFinite(jitterMs) || jitterMs < 0 || jitterMs >= maxAgeMs ||
            !Number.isFinite(stallMs) || stallMs < 0 || stallMs >= maxAgeMs ||
            !Number.isFinite(stallEveryMs) || stallEveryMs < 0 ||
            (stallMs > 0 && stallEveryMs <= stallMs) || !Number.isInteger(seed) || seed < 1 || seed > 0xffffffff)
            throw Error("Invalid reliable-stream impairment");
        this.randomState = seed >>> 0;
        this.members = new Set(nodes);
    }
    time(now) {
        if (this.failed)
            throw Error("Frame link already failed");
        if (!Number.isFinite(now) || now < this.lastMs)
            this.fail("Frame link clock moved backwards");
        this.lastMs = now;
        if (this.queue.some(frame => now - frame.submittedMs > this.maxAgeMs))
            this.fail("Frame link backlog exceeded its age limit");
    }
    fail(why) { this.failed = true; throw Error(why); }
    due(destination, now) {
        this.origin ??= now;
        this.randomState ^= this.randomState << 13;
        this.randomState ^= this.randomState >>> 17;
        this.randomState ^= this.randomState << 5;
        const { jitterMs = 0, stallEveryMs = 0, stallMs = 0 } = this.impairment;
        let due = Math.max(now, now + this.delayMs + ((this.randomState >>> 0) / 0x100000000 * 2 - 1) * jitterMs, this.lastDue.get(destination) ?? now);
        // A recipient's one reliable outbound stream preserves all source order.
        // A recovery stall holds every later frame for that recipient, then bursts.
        // This is a defined impairment, not a TCP implementation or packet-loss model.
        if (stallMs > 0) {
            const phase = (due - this.origin) % stallEveryMs;
            if (phase >= stallEveryMs - stallMs)
                due += stallEveryMs - phase;
        }
        this.lastDue.set(destination, due);
        return due;
    }
    submit(source, bytes, now, target) {
        this.time(now);
        if (!this.members.has(source))
            this.fail("Unassigned frame source");
        if (!(bytes instanceof Uint8Array) || bytes.byteLength < 14 || bytes.byteLength > 1514)
            this.fail("Frame extent outside original driver limit");
        if (target !== undefined && (!this.members.has(target) || target === source))
            this.fail("Unassigned or self frame destination");
        const destinations = target === undefined ? [...this.members].filter(n => n !== source) : [target];
        if (this.queue.length + destinations.length > this.maxFrames)
            this.fail("Frame link backlog exceeded its frame limit");
        const sequence = ++this.sequence;
        for (const destination of destinations) {
            // Node Buffer is a Uint8Array subclass whose slice() aliases its input.
            this.queue.push({ source, destination, sequence, submittedMs: now, dueMs: this.due(destination, now), bytes: Uint8Array.from(bytes) });
            this.queuedBytes += bytes.length;
        }
        return sequence;
    }
    drain(now) {
        this.time(now);
        const result = [];
        const pending = [];
        for (const frame of this.queue) {
            if (now < frame.dueMs) {
                pending.push(frame);
                continue;
            }
            this.queuedBytes -= frame.bytes.length;
            const { dueMs, ...original } = frame;
            result.push({ ...original, deliveredMs: now });
        }
        this.queue = pending;
        return result;
    }
    get pending() { return { frames: this.queue.length, bytes: this.queuedBytes }; }
}
