// Records a session's seat events and Pads, step by step, as the canonical Tape v1 that `trace`
// replays (spec/abi-v1.md 11.1 and 11.3).

export interface TapeEvent {
    readonly seat: number;
    readonly kind: number;
    readonly arg: number;
}

interface Stream {
    readonly events: { readonly step: number; readonly kind: number; readonly arg: number }[];
    readonly pads: { readonly step: number; readonly pad: Uint8Array }[];
    last: Uint8Array;
    open: boolean;
}

const HEADER = 55;
const PAD = 16;
const JOIN = 1;
const LEAVE = 2;

function same(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((byte, n) => byte === b[n]);
}

export class TapeRecorder {
    readonly #seed: bigint;
    readonly #simHash: Uint8Array;
    readonly #streams: Stream[] = [];
    #steps = 0;

    // `simHash` is the recipe's sim hash as 64 hex digits (`Schema.hash`).
    constructor(seed: bigint, simHash: string) {
        if (!/^[0-9a-f]{64}$/.test(simHash)) {
            throw new Error("the sim hash must be 64 hex digits");
        }
        this.#seed = seed;
        this.#simHash = Uint8Array.from(simHash.match(/../g) ?? [], (h) => parseInt(h, 16));
    }

    #seat(seat: number): Stream {
        while (this.#streams.length <= seat) {
            this.#streams.push({ events: [], pads: [], last: new Uint8Array(PAD), open: false });
        }
        const stream = this.#streams[seat];
        if (stream === undefined) {
            throw new RangeError(`no seat ${String(seat)}`);
        }
        return stream;
    }

    // An event the sim accepted for the step being recorded.
    event(seat: number, kind: number, arg: number): void {
        const stream = this.#seat(seat);
        stream.events.push({ step: this.#steps, kind, arg });
        if (kind === JOIN) {
            stream.open = arg === 0;
        } else if (kind === LEAVE) {
            stream.open = false;
        }
    }

    // Closes a step with the Pads the sim read for it, seat 0 first: the whole Pad region, 16
    // bytes for every seat of the game, since the header's seat capacity comes from it. A Pad is
    // kept only while its seat is a joined pad seat and when it changed.
    step(pads: Uint8Array): void {
        for (let seat = 0; seat * PAD < pads.length; seat += 1) {
            const stream = this.#seat(seat);
            const pad = pads.slice(seat * PAD, (seat + 1) * PAD);
            if (stream.open && !same(pad, stream.last)) {
                stream.pads.push({ step: this.#steps, pad });
                stream.last = pad;
            }
        }
        this.#steps += 1;
    }

    get steps(): number {
        return this.#steps;
    }

    bytes(): Uint8Array {
        const streams = this.#streams.length === 0 ? [this.#seat(0)] : this.#streams;
        let length = HEADER + 1;
        for (const s of streams) {
            length += 8 + 9 * s.events.length + 20 * s.pads.length;
        }
        const out = new Uint8Array(length);
        const view = new DataView(out.buffer);
        out.set([0x57, 0x42, 0x54, 0x50], 0);
        view.setUint16(4, 1, true);
        view.setUint32(6, 1, true);
        out.set(this.#simHash, 10);
        view.setBigUint64(42, BigInt.asUintN(64, this.#seed), true);
        view.setUint8(50, streams.length);
        view.setUint32(51, this.#steps, true);
        let at = HEADER;
        for (const s of streams) {
            view.setUint32(at, s.events.length, true);
            at += 4;
            for (const e of s.events) {
                view.setUint32(at, e.step, true);
                view.setUint8(at + 4, e.kind);
                view.setUint32(at + 5, e.arg, true);
                at += 9;
            }
            view.setUint32(at, s.pads.length, true);
            at += 4;
            for (const p of s.pads) {
                view.setUint32(at, p.step, true);
                out.set(p.pad, at + 4);
                at += 20;
            }
        }
        return out;
    }
}
