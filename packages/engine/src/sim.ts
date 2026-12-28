// sim.wasm and review.wasm instances behind the spec/abi-v1.md exports.

import type { Recipe } from "@wishbox/spec";
import { Schema } from "./schema.ts";
import { Instance, type Build } from "./wasm.ts";

const IO_BYTES = 1 << 20;
const REVIEW_BYTES = 1 << 17;
const REPORT_REGION = 3;
const FRAME_REGION = 4;
const REVIEW_REGION = 7;
const TRACE_HEADER = 56;

// The report region's last_status (spec/abi-v1.md 3.3).
function lastStatus(wasm: Instance): number {
    const report = wasm.regions().get(REPORT_REGION);
    const bytes = wasm.read(report?.ptr ?? 0, 8);
    return new DataView(bytes.buffer).getUint32(4, true);
}

export class LoadError extends Error {
    readonly status: number;

    constructor(status: number) {
        super(`load failed with status 0x${status.toString(16).padStart(4, "0")}`);
        this.status = status;
    }
}

async function loaded(build: Build, recipe: Recipe, seed: bigint): Promise<[Instance, number]> {
    const binary = await Schema.toBinary(recipe);
    const wasm = await Instance.create(build);
    const io = wasm.call("prepare", binary.length, IO_BYTES, REVIEW_BYTES, 0);
    if (io === 0) {
        throw new LoadError(lastStatus(wasm));
    }
    wasm.write(io, binary);
    const status = wasm.call("load", io, binary.length, 0, 0, BigInt.asUintN(64, seed));
    if ((status & 0xffff) !== 0) {
        throw new LoadError(status);
    }
    return [wasm, io];
}

// One running game: a loaded sim instance and its io buffer.
export class Game {
    protected readonly wasm: Instance;
    protected readonly io: number;

    constructor(wasm: Instance, io: number) {
        this.wasm = wasm;
        this.io = io;
    }

    abiVersion(): number {
        return this.wasm.call("abi_version");
    }

    seatCapacity(): number {
        return this.wasm.call("seat_capacity");
    }

    seatEvent(seat: number, kind: number, arg: number): number {
        return this.wasm.call("seat_event", seat, kind, arg);
    }

    // Writes one seat's pad bytes for the next step.
    setPad(seat: number, pad: Uint8Array): void {
        this.wasm.write(this.wasm.call("pads_ptr") + seat * pad.length, pad);
    }

    step(n: number): number {
        return this.wasm.call("step", n);
    }

    hash64(): bigint {
        return this.wasm.callBig("hash64");
    }

    // One hash per state section (spec/abi-v1.md 9.3): a u32 count, a reserved u32, then 16
    // bytes per section in id order. Empty when the game has faulted, as a native host's runner
    // reports it.
    hashGroups(): Uint8Array {
        if ((this.wasm.call("hash_groups", this.io) & 0xffff) !== 0) {
            return new Uint8Array(0);
        }
        const count = new DataView(this.wasm.read(this.io, 4).buffer).getUint32(0, true);
        return this.wasm.read(this.io, 8 + 16 * count);
    }

    frame(): Uint8Array {
        const region = this.wasm.regions().get(FRAME_REGION);
        return this.wasm.read(this.wasm.call("frame_ptr"), region?.capacity ?? 0);
    }

    snapshot(): Uint8Array {
        const length = this.wasm.call("snapshot_len");
        const status = this.wasm.call("snapshot_into", this.io);
        if ((status & 0xffff) !== 0) {
            throw new Error(`snapshot failed with status 0x${status.toString(16)}`);
        }
        return this.wasm.read(this.io, length);
    }

    restore(snapshot: Uint8Array): number {
        this.wasm.write(this.io, snapshot);
        return this.wasm.call("restore_from", this.io, snapshot.length);
    }

    // Replays a Tape v1 on this freshly loaded game (spec/abi-v1.md 11.6). `out` is the
    // TraceOut it wrote, and empty when the tape was refused before replaying.
    trace(tape: Uint8Array): { readonly status: number; readonly out: Uint8Array } {
        const out = this.io + Math.ceil(tape.length / 16) * 16;
        if (out + TRACE_HEADER > this.io + IO_BYTES) {
            throw new RangeError(`a ${String(tape.length)}-byte tape doesn't fit in io`);
        }
        this.wasm.write(this.io, tape);
        this.wasm.write(out, new Uint8Array([0xff, 0xff, 0xff, 0xff]));
        const status = this.wasm.call("trace", this.io, tape.length, out);
        const header = new DataView(this.wasm.read(out, 8).buffer);
        if (header.getUint32(0, true) !== status) {
            return { status, out: new Uint8Array(0) };
        }
        return { status, out: this.wasm.read(out, TRACE_HEADER + 8 * header.getUint32(4, true)) };
    }
}

export async function loadSim(recipe: Recipe, seed: bigint): Promise<Game> {
    const [wasm, io] = await loaded("sim", recipe, seed);
    return new Game(wasm, io);
}

// A review.wasm instance: a game plus Lumen, driven by `begin` and `poll` (spec/abi-v1.md 12).
export class Reviewer extends Game {
    begin(config: Uint8Array): Promise<number> {
        this.wasm.write(this.io, config);
        return Promise.resolve(this.wasm.call("review_begin", this.io));
    }

    poll(units: number): Promise<number> {
        return Promise.resolve(this.wasm.call("review_poll", units));
    }

    output(): Promise<Uint8Array> {
        const region = this.wasm.regions().get(REVIEW_REGION);
        const ptr = this.wasm.call("review_out_ptr");
        return Promise.resolve(this.wasm.read(ptr, region?.capacity ?? 0));
    }
}

export async function loadReview(recipe: Recipe, seed: bigint): Promise<Reviewer> {
    const [wasm, io] = await loaded("review", recipe, seed);
    return new Reviewer(wasm, io);
}
