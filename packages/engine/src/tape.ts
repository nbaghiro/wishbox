// Records a session's seat events and pads, step by step, as a WBTP tape `trace` replays.

export interface TapeEvent {
    readonly seat: number;
    readonly kind: number;
    readonly arg: number;
}

interface TapeStep {
    readonly events: readonly TapeEvent[];
    readonly pads: Uint8Array;
}

export class TapeRecorder {
    readonly #seed: bigint;
    readonly #simHash: Uint8Array;
    readonly #steps: TapeStep[] = [];
    #pending: TapeEvent[] = [];

    // `simHash` is the recipe's sim hash as 64 hex digits (`Schema.hash`).
    constructor(seed: bigint, simHash: string) {
        if (!/^[0-9a-f]{64}$/.test(simHash)) {
            throw new Error("the sim hash must be 64 hex digits");
        }
        this.#seed = seed;
        this.#simHash = Uint8Array.from(simHash.match(/../g) ?? [], (h) => parseInt(h, 16));
    }

    event(seat: number, kind: number, arg: number): void {
        this.#pending.push({ seat, kind, arg });
    }

    // Closes a step with the pads the sim read for it.
    step(pads: Uint8Array): void {
        this.#steps.push({ events: this.#pending, pads: pads.slice() });
        this.#pending = [];
    }

    get steps(): number {
        return this.#steps.length;
    }

    bytes(): Uint8Array {
        let length = 4 + 2 + 8 + 32 + 4;
        for (const s of this.#steps) {
            length += 4 + 12 * s.events.length + s.pads.length;
        }
        const out = new Uint8Array(length);
        const view = new DataView(out.buffer);
        out.set([0x57, 0x42, 0x54, 0x50], 0);
        view.setUint16(4, 1, true);
        view.setBigUint64(6, BigInt.asUintN(64, this.#seed), true);
        out.set(this.#simHash, 14);
        view.setUint32(46, this.#steps.length, true);
        let at = 50;
        for (const s of this.#steps) {
            view.setUint16(at, s.events.length, true);
            view.setUint16(at + 2, s.pads.length, true);
            at += 4;
            for (const e of s.events) {
                view.setUint32(at, e.seat, true);
                view.setUint32(at + 4, e.kind, true);
                view.setUint32(at + 8, e.arg, true);
                at += 12;
            }
            out.set(s.pads, at);
            at += s.pads.length;
        }
        return out;
    }
}
