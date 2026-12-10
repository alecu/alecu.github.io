import { check, DeltaUploads, equal, hostU32, UploadMemory, view, wordSwap, } from "./binary.js";
import { decodeBuffer, decodePalette, RegistryCache } from "./geometry.js";
import { ConsumerSource, PROGRAM_SHA256, sourceConstants } from "./source.js";
import { decodeScene } from "./pipeline.js";
import { GbBoard } from "./gb.js";
export class Board {
    uploads = new DeltaUploads();
    registry = new RegistryCache();
    source = null;
    ordinal = 0;
    gb = null;
    async process(request, compact = true) {
        const magic = request.length >= 24 ? new TextDecoder().decode(request.subarray(0, 8)) : "";
        // VTHLE003: six pages (transport page 0x3F, Grid Busters' video memory). The C board fixes the
        // format at the first request; only a host that wrote page 0x3F before it uses six pages.
        if (magic === "VTHLE003") {
            check(view(request).getUint32(12, true) === 0, "invalid browser board request extent/board");
            if (view(request).getUint32(8, true) === 1)
                this.gb = new GbBoard(true);
            check(this.gb, "Grid Busters scene submitted before its bootstrap");
            const result = await this.gb.process(request, (pages) => new UploadMemory(pages.slice(0, 4)));
            if (compact && result.native)
                delete result.native.objects;
            return result;
        }
        check(magic === "VTHLE002", "invalid browser board request");
        const dv = view(request), operation = dv.getUint32(8, true), board = dv.getUint32(12, true), go = dv.getUint32(16, true), extent = dv.getUint32(20, true);
        check(board === 0 && request.length === extent + 24, "invalid browser board request extent/board");
        if (operation === 1) {
            this.uploads = new DeltaUploads();
            this.registry = new RegistryCache();
            this.source = null;
            this.ordinal = 0;
        }
        const memory = new UploadMemory(this.uploads.apply(request.subarray(24)), this.uploads.blockTokens), program = wordSwap(memory.read(0xfe000000, 36772));
        if (operation === 1) {
            this.source = await ConsumerSource.create(program);
            sourceConstants(this.source);
            return { operation: 1, ready: 0, program_sha256: PROGRAM_SHA256 };
        }
        check(operation === 2 && this.source && equal(program, this.source.data), "unsupported browser board lifecycle/program");
        const ordinal = this.ordinal + 1;
        check(go === (ordinal % 2 ? 65535 : 0), "GO does not alternate FB/FD buffers");
        const address = ordinal % 2 ? 0xfffb0000 : 0xfffd0000, count = hostU32(memory.read(address, 0xa8), 0xa4), bytes = 0xa8 + 56 * count;
        check(bytes <= 0x4000, "submitted scene exceeds actual buffer");
        const scene = await decodeBuffer(memory.read(address, bytes)), catalog = await this.registry.get(memory, !compact), palette = await decodePalette(memory, !compact), native = await decodeScene(scene, catalog, palette, this.source, ordinal, memory);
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
