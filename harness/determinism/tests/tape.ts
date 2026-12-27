// The test side's own Tape v1 encoder and TraceOut reader, written from spec/abi-v1.md 11.1 and
// 11.6, so the matrix shares no code with the engine's decoder.

interface SeatEvent {
    readonly step: number;
    readonly kind: number;
    readonly arg: number;
}

export interface PadRecord {
    readonly step: number;
    readonly pad: Uint8Array;
}

interface SeatStream {
    readonly events: readonly SeatEvent[];
    readonly pads: readonly PadRecord[];
}

// A seat's result in the tape's outcome: 1 won, 2 lost, 3 draw, 4 left.
interface SeatOutcome {
    readonly result: number;
    readonly place: number;
    readonly side: number;
    readonly step: number;
}

export interface Tape {
    readonly simHash: Uint8Array;
    readonly seed: bigint;
    readonly steps: number;
    readonly seats: readonly SeatStream[];
    readonly finalHash?: Uint8Array;
    readonly outcome?: readonly SeatOutcome[];
}

// spec/abi-v1.md 6.2.
export const Kind = { Join: 1, Leave: 2, Choice: 3 } as const;
export const Controller = { Pad: 0, Cpu: 1 } as const;

const HEADER = 55;

export function encodeTape(tape: Tape): Uint8Array {
    let length = HEADER + 1 + (tape.finalHash === undefined ? 0 : 32);
    length += tape.outcome === undefined ? 0 : 8 * tape.outcome.length;
    for (const seat of tape.seats) {
        length += 4 + 9 * seat.events.length + 4 + 20 * seat.pads.length;
    }
    const out = new Uint8Array(length);
    const view = new DataView(out.buffer);
    out.set([0x57, 0x42, 0x54, 0x50], 0);
    view.setUint16(4, 1, true);
    view.setUint32(6, 1, true);
    out.set(tape.simHash, 10);
    view.setBigUint64(42, BigInt.asUintN(64, tape.seed), true);
    view.setUint8(50, tape.seats.length);
    view.setUint32(51, tape.steps, true);
    let at = HEADER;
    for (const seat of tape.seats) {
        view.setUint32(at, seat.events.length, true);
        at += 4;
        for (const event of seat.events) {
            view.setUint32(at, event.step, true);
            view.setUint8(at + 4, event.kind);
            view.setUint32(at + 5, event.arg, true);
            at += 9;
        }
        view.setUint32(at, seat.pads.length, true);
        at += 4;
        for (const record of seat.pads) {
            view.setUint32(at, record.step, true);
            out.set(record.pad, at + 4);
            at += 20;
        }
    }
    view.setUint8(
        at,
        (tape.finalHash === undefined ? 0 : 1) | (tape.outcome === undefined ? 0 : 2),
    );
    at += 1;
    if (tape.finalHash !== undefined) {
        out.set(tape.finalHash, at);
        at += 32;
    }
    for (const seat of tape.outcome ?? []) {
        view.setUint8(at, seat.result);
        view.setUint8(at + 1, seat.place);
        view.setUint8(at + 2, seat.side);
        view.setUint32(at + 4, seat.step, true);
        at += 8;
    }
    return out;
}

export function hexBytes(hex: string): Uint8Array {
    return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

// A Pad v1 (spec/abi-v1.md 6.1) on layout 1 with buttons and the first axis pair set.
function pad(buttons: number, x: number, y: number): Uint8Array {
    const bytes = new Uint8Array(16);
    const view = new DataView(bytes.buffer);
    view.setUint8(0, 1);
    view.setUint16(2, buttons, true);
    view.setInt8(4, x);
    view.setInt8(5, y);
    return bytes;
}

function same(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((byte, n) => byte === b[n]);
}

// A seeded run of Pad changes from `from` to `to` (exclusive), one chance every `every` steps,
// keeping only records that differ from the Pad in effect (spec/abi-v1.md 11.3 rule 6).
export function padRun(seed: number, from: number, to: number, every: number): PadRecord[] {
    let state = seed >>> 0;
    const next = (): number => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state >>> 8;
    };
    const records: PadRecord[] = [];
    let current: Uint8Array = new Uint8Array(16);
    for (let step = from; step < to; step += every) {
        const candidate = pad(next() & 0x0f, (next() % 255) - 127, (next() % 255) - 127);
        if (!same(candidate, current)) {
            records.push({ step, pad: candidate });
            current = candidate;
        }
    }
    return records;
}

// spec/abi-v1.md 5.2: StepResult's stop field, which TraceOut's `stop` repeats.
export const Stop = { Completed: 0, Outcome: 1, Ended: 2, Fault: 3, Refused: 4 } as const;

export interface TraceOut {
    readonly status: number;
    readonly stepsRun: number;
    readonly stop: number;
    readonly flags: number;
    readonly faultKind: number;
    readonly faultStep: number;
    readonly faultPhase: number;
    readonly reserved: Uint8Array;
    readonly finalHash: Uint8Array;
    readonly hashes: readonly bigint[];
}

export function readTraceOut(bytes: Uint8Array): TraceOut {
    if (bytes.length < 56) {
        throw new Error(`a TraceOut is at least 56 bytes, got ${String(bytes.length)}`);
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const stepsRun = view.getUint32(4, true);
    if (bytes.length !== 56 + 8 * stepsRun) {
        throw new Error(
            `a TraceOut of ${String(stepsRun)} steps is ${String(56 + 8 * stepsRun)} bytes, got ${String(bytes.length)}`,
        );
    }
    const hashes: bigint[] = [];
    for (let n = 0; n < stepsRun; n += 1) {
        hashes.push(view.getBigUint64(56 + 8 * n, true));
    }
    return {
        status: view.getUint32(0, true),
        stepsRun,
        stop: view.getUint8(8),
        flags: view.getUint8(9),
        faultKind: view.getUint16(10, true),
        faultStep: view.getUint32(12, true),
        faultPhase: view.getUint8(16),
        reserved: bytes.slice(17, 24),
        finalHash: bytes.slice(24, 56),
        hashes,
    };
}

// The steps the matrix compares (build-plan.md 6.7): every step for the first 600, then every
// 60th. Returns the first compared step whose hashes differ, or null.
export function firstDifference(a: readonly bigint[], b: readonly bigint[]): number | null {
    const steps = Math.max(a.length, b.length);
    for (let step = 0; step < steps; step += step < 600 ? 1 : 60) {
        if (a[step] !== b[step]) {
            return step;
        }
    }
    const last = steps - 1;
    return last >= 0 && a[last] !== b[last] ? last : null;
}
