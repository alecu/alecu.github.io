const emptyNative = () => ({ started: false, ended: false, done: false, scores: null, deaths: null });
const colors = ["red", "yellow", "blue", "orange"];
export class Room {
    now;
    token;
    minimumPlayers;
    admissionWaitMs;
    random;
    sessions = new Map();
    pods = colors.map((color, i) => ({ node: i + 1, color, label: color[0].toUpperCase() + color.slice(1) + " pod",
        state: "available", session: null, token: null, deadline: null, acceptedAt: null, native: emptyNative() }));
    queue = [];
    phase = "admitting";
    generation = 1;
    startAt = null;
    lastRound = null;
    sequence = 0;
    events = [];
    constructor(now, token, minimumPlayers = 2, admissionWaitMs = 90000, random = Math.random) {
        this.now = now;
        this.token = token;
        this.minimumPlayers = minimumPlayers;
        this.admissionWaitMs = admissionWaitMs;
        this.random = random;
        if (!Number.isInteger(minimumPlayers) || minimumPlayers < 2 || minimumPlayers > 4 ||
            !Number.isFinite(admissionWaitMs) || admissionWaitMs < 90000 || admissionWaitMs > 1800000)
            throw Error("Invalid round admission policy");
    }
    session(id) { const s = this.sessions.get(id); if (!s)
        throw Error("Session expired"); return s; }
    pod(id) { return this.pods.find(p => p.session === id); }
    event(type, details = {}) { this.events.push({ target: null, type, generation: this.generation, ...details }); }
    drainEvents() { return this.events.splice(0); }
    connect(connection, resume) {
        this.tick();
        let s = resume ? [...this.sessions.values()].find(s => s.token === resume) : undefined;
        if (resume && !s)
            throw Error("Reconnect token expired; join again");
        if (!s) {
            if (this.sessions.size >= 128)
                throw Error("Room visitor limit reached");
            s = { id: this.token(), token: this.token(), name: "", connection: null, disconnectedAt: null, ticket: null };
            this.sessions.set(s.id, s);
        }
        const active = this.pod(s.id);
        if (active && active.state !== "offered")
            this.abort(s.name + " reconnected during a round");
        const replaced = s.connection;
        s.connection = connection;
        s.disconnectedAt = null;
        this.fill();
        return { id: s.id, token: s.token, replaced };
    }
    join(id, name) {
        const s = this.session(id), clean = typeof name === "string" ? name.trim() : "";
        if (!clean || [...clean].length > 24 || /[\p{Cc}\p{Cf}]/u.test(clean))
            throw Error("Use a display name of 1–24 characters");
        if (!s.connection)
            throw Error("Connection is offline");
        if (this.pod(id))
            throw Error("A pod is already assigned");
        s.name = clean;
        if (!this.queue.includes(id)) {
            s.ticket = ++this.sequence;
            this.queue.push(id);
        }
        this.fill();
    }
    fill() {
        if (this.phase !== "admitting")
            return;
        for (const pod of this.pods) {
            if (pod.session)
                continue;
            const id = this.queue[0];
            if (!id)
                break;
            const s = this.session(id);
            if (!s.connection)
                break; // bounded reconnect grace preserves FIFO
            // Draw without replacement. Keep FIFO, wire addresses and score indices
            // intact, and never move a colour already on offer or in play.
            const free = this.pods.filter(p => !p.session);
            const pick = free[Math.floor(this.random() * free.length)];
            [pod.color, pick.color] = [pick.color, pod.color];
            [pod.label, pick.label] = [pick.label, pod.label];
            this.queue.shift();
            pod.session = id;
            pod.token = this.token();
            pod.state = "offered";
            pod.deadline = this.now() + 30000;
        }
    }
    owned(id, token, generation) {
        const pod = this.pod(id);
        if (!pod || generation !== this.generation || pod.token !== token)
            throw Error("Pod lease expired");
        return pod;
    }
    ready(id, token, generation) {
        this.tick();
        const pod = this.owned(id, token, generation);
        if (pod.state !== "offered")
            return;
        pod.state = "loading";
        pod.acceptedAt = this.now();
        pod.deadline = this.now() + 180000;
        this.freeze();
    }
    freeze() {
        const accepted = this.pods.filter(p => p.session && p.state !== "offered");
        // Players now accept on the same tap as joining. Leave spare pods open
        // during loading, or two quick taps would lock out the rest of a group.
        const loaded = accepted.every(p => p.state === "ready");
        if (this.phase === "admitting" && accepted.length >= this.minimumPlayers &&
            (loaded || accepted.length === this.pods.length) && !this.pods.some(p => p.state === "offered"))
            this.phase = "booting";
        if (this.phase === "booting" && loaded) {
            this.phase = "countdown";
            this.startAt = this.now() + 2000;
            for (const p of accepted)
                this.event("start", { target: p.session, at: this.startAt });
        }
    }
    loaded(id, token, generation) {
        const pod = this.owned(id, token, generation);
        if (pod.state !== "loading" && pod.state !== "ready")
            throw Error("Pod has not been admitted");
        pod.state = "ready";
        pod.deadline = null;
        this.freeze();
    }
    canRelay(id, token, generation) {
        const p = this.owned(id, token, generation);
        if (p.state === "offered" || p.state === "available")
            throw Error("Pod is not admitted");
        return p.node;
    }
    native(id, token, generation, update) {
        const pod = this.owned(id, token, generation);
        if (!["countdown", "playing", "ending"].includes(this.phase))
            throw Error("Round has not started");
        if (!update || typeof update !== "object" || Array.isArray(update))
            throw Error("Invalid native report");
        const native = { ...pod.native, scores: pod.native.scores?.slice() ?? null };
        for (const key of ["started", "ended", "done"])
            if (update[key] !== undefined && typeof update[key] !== "boolean")
                throw Error("Invalid native transition");
        if (update.scores !== undefined) {
            if (!Array.isArray(update.scores) || update.scores.length !== 4 || update.scores.some(n => !Number.isInteger(n) || n < 0 || n > 99))
                throw Error("Invalid native score report");
            native.scores = update.scores.slice();
        }
        if (update.deaths !== undefined) {
            if (!Number.isInteger(update.deaths) || update.deaths < 0 || update.deaths > 99)
                throw Error("Invalid native death report");
            native.deaths = update.deaths;
        }
        if (update.started)
            native.started = true;
        if (update.ended) {
            if (!native.started)
                throw Error("Native end precedes start");
            native.ended = true;
        }
        if (update.done) {
            if (!native.ended || !native.scores || native.deaths === null)
                throw Error("Round completion lacks native end/results");
            native.done = true;
        }
        pod.native = native;
        if (native.ended)
            pod.state = "ending";
        const players = this.pods.filter(p => p.session);
        if (players.every(p => p.native.ended))
            this.phase = "ending";
        if (players.every(p => p.native.done)) {
            const results = players.map(p => ({ node: p.node, name: this.session(p.session).name, scores: p.native.scores?.slice() ?? null, deaths: p.native.deaths }));
            this.lastRound = { generation: this.generation, reason: null, players: results, agree: results.every(p => JSON.stringify(p.scores) === JSON.stringify(results[0].scores)) };
            this.event("complete");
            this.reset();
        }
    }
    release(p) {
        if (p.session)
            this.session(p.session).ticket = null;
        p.session = null;
        p.token = null;
        p.state = "available";
        p.deadline = null;
        p.acceptedAt = null;
        p.native = emptyNative();
    }
    reset() {
        const offered = this.pods.filter(p => p.state === "offered").map(p => this.session(p.session))
            .sort((a, b) => (a.ticket ?? 0) - (b.ticket ?? 0));
        const tickets = offered.map(s => s.ticket);
        for (const p of this.pods)
            this.release(p);
        offered.forEach((s, i) => s.ticket = tickets[i]);
        this.queue.unshift(...offered.map(s => s.id));
        ++this.generation;
        this.phase = "admitting";
        this.startAt = null;
        this.fill();
    }
    abort(reason) {
        const participants = this.pods.filter(p => p.session);
        if (!participants.length)
            return;
        this.lastRound = { generation: this.generation, reason, players: participants.map(p => ({ node: p.node, name: this.session(p.session).name, scores: p.native.scores, deaths: p.native.deaths })), agree: null };
        for (const p of participants)
            if (p.state !== "offered")
                this.event("abort", { target: p.session, reason });
        this.reset();
    }
    leave(id) {
        const s = this.session(id), p = this.pod(id), at = this.queue.indexOf(id);
        if (at >= 0)
            this.queue.splice(at, 1);
        s.ticket = null;
        if (p) {
            if (p.state === "offered")
                this.release(p);
            else
                this.abort(s.name + " left the round");
        }
        this.fill();
        this.freeze();
    }
    disconnect(id, connection) {
        const s = this.session(id);
        if (s.connection !== connection)
            return;
        s.connection = null;
        s.disconnectedAt = this.now();
        const p = this.pod(id);
        if (p && p.state !== "offered")
            this.abort(s.name + " disconnected");
    }
    tick() {
        const now = this.now();
        for (const s of [...this.sessions.values()])
            if (s.disconnectedAt !== null && now - s.disconnectedAt >= 15000) {
                const p = this.pod(s.id);
                if (p)
                    this.release(p);
                const at = this.queue.indexOf(s.id);
                if (at >= 0)
                    this.queue.splice(at, 1);
                this.sessions.delete(s.id);
            }
        const awaitingPlayers = this.pods.filter(p => p.session && p.state !== "offered").length < this.minimumPlayers;
        for (const p of this.pods) {
            if (p.deadline !== null && now >= p.deadline) {
                if (p.state === "offered")
                    this.release(p);
                else {
                    this.abort("A pod did not finish loading");
                    break;
                }
            }
            if (this.phase === "admitting" && awaitingPlayers && p.state === "ready" && p.acceptedAt !== null && now - p.acceptedAt >= this.admissionWaitMs) {
                this.abort("A second player did not become ready");
                break;
            }
        }
        if (this.startAt !== null) {
            if (this.phase === "countdown" && now >= this.startAt) {
                this.phase = "playing";
                for (const p of this.pods)
                    if (p.session)
                        p.state = "playing";
            }
            if (now > this.startAt + 15000 && this.pods.some(p => p.session && !p.native.started))
                this.abort("A pod did not enter native multiplayer");
            else if (now > this.startAt + 270000)
                this.abort("The round exceeded its completion deadline");
        }
        this.fill();
        this.freeze();
    }
    own(id) {
        const s = this.session(id), p = this.pod(id);
        return { id: s.id, name: s.name, position: this.queue.includes(id) ? this.queue.indexOf(id) + 1 : null,
            pod: p ? { node: p.node, color: p.color, label: p.label, state: p.state, deadline: p.deadline, token: p.token, generation: this.generation } : null };
    }
    snapshot() {
        return { randomPodColors: true, phase: this.phase, generation: this.generation, now: this.now(), startAt: this.startAt, lastRound: this.lastRound,
            pods: this.pods.map(p => ({ node: p.node, color: p.color, label: p.label, state: p.state === "available" && this.phase !== "admitting" ? "next-round" : p.state,
                name: p.session ? this.session(p.session).name : null, deadline: p.deadline })),
            queue: this.queue.map((id, i) => ({ id, name: this.session(id).name, position: i + 1, reconnecting: !this.session(id).connection })) };
    }
}
