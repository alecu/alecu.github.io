import { check, DeltaUploads, equal, hostU32, UploadMemory, view, wordSwap, } from "./binary.js";
import { decodeBuffer, decodePalette, RegistryCache } from "./geometry.js";
import { ConsumerSource, PROGRAM_SHA256, sourceConstants } from "./source.js";
import { decodeScene } from "./pipeline.js";
export class Board {
    streaming;
    #uploads = new DeltaUploads();
    #busy = false;
    #programBlocks = null;
    #palette;
    constructor(streaming = false) {
        this.streaming = streaming;
    }
    registry = new RegistryCache();
    source = null;
    ordinal = 0;
    async process(request, compact = true, phases) {
        // Worker requests are serialized, including all async hashes. Prevent
        // another caller from replacing our backing bytes during an await.
        check(!this.#busy, "overlapping board requests");
        this.#busy = true;
        try {
            return await this.submit(request, compact, phases);
        }
        finally {
            this.#busy = false;
        }
    }
    async submit(request, compact, phases) {
        let start = phases ? performance.now() : 0;
        function mark() {
            const now = performance.now();
            phases.push(now - start);
            start = now;
        }
        check(request.length >= 24 &&
            new TextDecoder().decode(request.subarray(0, 8)) === "VTHLE002", "invalid browser board request");
        const dv = view(request), operation = dv.getUint32(8, true), board = dv.getUint32(12, true), go = dv.getUint32(16, true), extent = dv.getUint32(20, true);
        check(board === 0 && request.length === extent + 24, "invalid browser board request extent/board");
        if (operation === 1) {
            this.#uploads = new DeltaUploads();
            this.#programBlocks = null;
            this.#palette = undefined;
            this.registry = new RegistryCache();
            this.source = null;
            this.ordinal = 0;
        }
        const memory = new UploadMemory(this.#uploads.apply(request.subarray(24), this.streaming), this.#uploads.blockTokens);
        const unchanged = (d) => this.#uploads.blockTokens[d.index] === d.token;
        if (operation === 1) {
            this.source = await ConsumerSource.create(wordSwap(memory.read(0xfe000000, 36772)));
            if (this.streaming)
                this.#programBlocks = memory.dependenciesFor([[0xfe000000, 36772]]);
            sourceConstants(this.source);
            return { operation: 1, ready: 0, program_sha256: PROGRAM_SHA256 };
        }
        check(operation === 2 && this.source &&
            (this.#programBlocks?.every(unchanged) ||
                equal(wordSwap(memory.read(0xfe000000, 36772)), this.source.data)), "unsupported browser board lifecycle/program");
        const ordinal = this.ordinal + 1;
        check(go === (ordinal % 2 ? 65535 : 0), "GO does not alternate FB/FD buffers");
        const address = ordinal % 2 ? 0xfffb0000 : 0xfffd0000, count = hostU32(memory.read(address, 0xa8), 0xa4), bytes = 0xa8 + 56 * count;
        check(bytes <= 0x4000, "submitted scene exceeds actual buffer");
        if (phases)
            mark();
        const scene = await decodeBuffer(memory.read(address, bytes));
        if (phases)
            mark();
        const catalog = await this.registry.get(memory, !compact);
        if (phases)
            mark();
        const reuse = this.streaming && compact;
        const palette = await decodePalette(memory, !compact, reuse ? this.#palette : undefined);
        if (reuse)
            this.#palette = palette;
        if (phases)
            mark();
        const native = await decodeScene(scene, catalog, palette, this.source, ordinal, memory);
        if (phases)
            mark();
        if (compact)
            delete native.objects;
        this.ordinal = ordinal;
        return {
            operation: 2,
            ready: go,
            ordinal,
            packet_sha256: scene.packet_sha256,
            scene,
            native,
        };
    }
}
