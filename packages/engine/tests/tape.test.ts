import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Recipe } from "@wishbox/spec";
import { describe, expect, it } from "vitest";
import { loadSim, Schema, TapeRecorder } from "../src/index.ts";

// TapeRecorder writes the canonical Tape v1 of spec/abi-v1.md 11.1 and 11.3, and what it records
// from a live session traces (11.6) to the hashes that session stepped through.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

function recipe(name: string): Recipe {
    return JSON.parse(
        readFileSync(join(root, "harness/corpus/recipes", `${name}.json`), "utf8"),
    ) as Recipe;
}

const SEED = 7n;
const SIM_HASH = "0123456789abcdef".repeat(4);

// spec/abi-v1.md 6.2.
const Kind = { Join: 1, Leave: 2, Choice: 3 } as const;
const Controller = { Pad: 0, Cpu: 1 } as const;

interface Seat {
    readonly events: readonly (readonly [number, number, number])[];
    readonly pads: readonly (readonly [number, Uint8Array])[];
}

// The Tape v1 bytes spec/abi-v1.md 11.1 lays out, with end_flags 0 and nothing after it.
function expected(simHash: string, seed: bigint, steps: number, seats: readonly Seat[]): number[] {
    const out: number[] = [];
    const u8 = (v: number): void => {
        out.push(v & 0xff);
    };
    const u16 = (v: number): void => {
        u8(v);
        u8(v >>> 8);
    };
    const u32 = (v: number): void => {
        u16(v & 0xffff);
        u16(v >>> 16);
    };
    out.push(0x57, 0x42, 0x54, 0x50);
    u16(1);
    u32(1);
    for (let n = 0; n < 64; n += 2) {
        u8(parseInt(simHash.slice(n, n + 2), 16));
    }
    for (let n = 0n; n < 8n; n += 1n) {
        u8(Number((seed >> (8n * n)) & 0xffn));
    }
    u8(seats.length);
    u32(steps);
    for (const seat of seats) {
        u32(seat.events.length);
        for (const [step, kind, arg] of seat.events) {
            u32(step);
            u8(kind);
            u32(arg);
        }
        u32(seat.pads.length);
        for (const [step, pad] of seat.pads) {
            u32(step);
            out.push(...pad);
        }
    }
    u8(0);
    return out;
}

function pad(buttons: number, x: number): Uint8Array {
    const bytes = new Uint8Array(16);
    bytes[0] = 1;
    bytes[2] = buttons;
    bytes[4] = x;
    return bytes;
}

function pads(...seats: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(16 * seats.length);
    seats.forEach((bytes, n) => {
        out.set(bytes, 16 * n);
    });
    return out;
}

const ZERO = new Uint8Array(16);
const A = pad(1, 9);
const B = pad(2, 200);
const C = pad(4, 77);

describe("TapeRecorder (spec/abi-v1.md 11.1, 11.3)", () => {
    it("writes the header, one stream per seat and an empty end", () => {
        const recorder = new TapeRecorder(SEED, SIM_HASH, 1);
        recorder.event(0, Kind.Join, Controller.Pad);
        recorder.step(pads(A));
        recorder.step(pads(B));
        expect(recorder.steps).toBe(2);
        expect([...recorder.bytes()]).toEqual(
            expected(SIM_HASH, SEED, 2, [
                {
                    events: [[0, Kind.Join, Controller.Pad]],
                    pads: [
                        [0, A],
                        [1, B],
                    ],
                },
            ]),
        );
    });

    it("writes a seed with its top bit set as the u64 it is", () => {
        const seed = (1n << 63n) + 5n;
        const recorder = new TapeRecorder(seed, SIM_HASH, 1);
        expect([...recorder.bytes()]).toEqual(
            expected(SIM_HASH, seed, 0, [{ events: [], pads: [] }]),
        );
    });

    it("writes one empty seat stream when nothing was recorded", () => {
        const bytes = new TapeRecorder(SEED, SIM_HASH, 1).bytes();
        expect(bytes.length).toBe(55 + 4 + 4 + 1);
        expect([...bytes]).toEqual(expected(SIM_HASH, SEED, 0, [{ events: [], pads: [] }]));
    });

    it("records events at the step being recorded, in the order they came", () => {
        const recorder = new TapeRecorder(SEED, SIM_HASH, 1);
        recorder.step(pads(ZERO));
        recorder.event(0, Kind.Join, Controller.Pad);
        recorder.step(pads(A));
        recorder.step(pads(A));
        const choice = (2 << 24) | (1 << 16) | 3;
        recorder.event(0, Kind.Choice, choice);
        recorder.event(0, Kind.Choice, choice + 1);
        recorder.step(pads(A));
        recorder.event(0, Kind.Leave, 1);
        recorder.step(pads(A));
        expect([...recorder.bytes()]).toEqual(
            expected(SIM_HASH, SEED, 5, [
                {
                    events: [
                        [1, Kind.Join, Controller.Pad],
                        [3, Kind.Choice, choice],
                        [3, Kind.Choice, choice + 1],
                        [4, Kind.Leave, 1],
                    ],
                    pads: [[1, A]],
                },
            ]),
        );
    });

    // Rule 6: strictly ascending steps, each Pad unlike the one in effect, the all-zero Pad first.
    it("never writes a repeated Pad, nor an all-zero Pad as the first one", () => {
        const recorder = new TapeRecorder(SEED, SIM_HASH, 1);
        recorder.event(0, Kind.Join, Controller.Pad);
        for (const bytes of [ZERO, ZERO, A, A, B, B, B, A, ZERO, ZERO]) {
            recorder.step(pads(bytes));
        }
        expect([...recorder.bytes()]).toEqual(
            expected(SIM_HASH, SEED, 10, [
                {
                    events: [[0, Kind.Join, Controller.Pad]],
                    pads: [
                        [2, A],
                        [4, B],
                        [7, A],
                        [8, ZERO],
                    ],
                },
            ]),
        );
    });

    // Rule 7: a Pad record lies at or after a pad join and before the seat's leave.
    it("writes Pads only inside a seat's Pad window", () => {
        const recorder = new TapeRecorder(SEED, SIM_HASH, 2);
        recorder.step(pads(A, A));
        recorder.event(0, Kind.Join, Controller.Pad);
        recorder.event(1, Kind.Join, Controller.Cpu);
        recorder.step(pads(B, B));
        recorder.step(pads(C, C));
        recorder.event(0, Kind.Leave, 0);
        recorder.step(pads(A, A));
        recorder.step(pads(B, C));
        expect([...recorder.bytes()]).toEqual(
            expected(SIM_HASH, SEED, 5, [
                {
                    events: [
                        [1, Kind.Join, Controller.Pad],
                        [3, Kind.Leave, 0],
                    ],
                    pads: [
                        [1, B],
                        [2, C],
                    ],
                },
                { events: [[1, Kind.Join, Controller.Cpu]], pads: [] },
            ]),
        );
    });

    it("keeps a Pad it recorded when the host later changes its buffer", () => {
        const recorder = new TapeRecorder(SEED, SIM_HASH, 1);
        recorder.event(0, Kind.Join, Controller.Pad);
        const live = pads(A);
        recorder.step(live);
        live.set(B);
        recorder.step(pads(A));
        expect([...recorder.bytes()]).toEqual(
            expected(SIM_HASH, SEED, 2, [
                { events: [[0, Kind.Join, Controller.Pad]], pads: [[0, A]] },
            ]),
        );
    });

    // The header's seat_capacity is the game's, 1 to 8, with one stream for every seat.
    it("writes one stream for every seat of the game, used or not", () => {
        const empty = new TapeRecorder(SEED, SIM_HASH, 3);
        expect([...empty.bytes()]).toEqual(
            expected(SIM_HASH, SEED, 0, [
                { events: [], pads: [] },
                { events: [], pads: [] },
                { events: [], pads: [] },
            ]),
        );
        const recorder = new TapeRecorder(SEED, SIM_HASH, 3);
        recorder.event(0, Kind.Join, Controller.Pad);
        recorder.step(pads(A, ZERO, ZERO));
        const bytes = recorder.bytes();
        expect(bytes[50]).toBe(3);
        expect([...bytes]).toEqual(
            expected(SIM_HASH, SEED, 1, [
                { events: [[0, Kind.Join, Controller.Pad]], pads: [[0, A]] },
                { events: [], pads: [] },
                { events: [], pads: [] },
            ]),
        );
        expect(new TapeRecorder(SEED, SIM_HASH, 8).bytes()[50]).toBe(8);
    });

    it("refuses a seat capacity outside 1 to 8", () => {
        for (const capacity of [0, 9, -1, 1.5, Number.NaN]) {
            expect(() => new TapeRecorder(SEED, SIM_HASH, capacity)).toThrow(RangeError);
        }
    });

    it("refuses a step whose Pads aren't 16 bytes for every seat, and records nothing", () => {
        const recorder = new TapeRecorder(SEED, SIM_HASH, 2);
        recorder.event(0, Kind.Join, Controller.Pad);
        const before = [...recorder.bytes()];
        for (const wrong of [
            pads(A),
            pads(A, B, C),
            new Uint8Array(0),
            new Uint8Array(31),
            new Uint8Array(33),
        ]) {
            expect(() => {
                recorder.step(wrong);
            }).toThrow(RangeError);
        }
        expect(recorder.steps).toBe(0);
        expect([...recorder.bytes()]).toEqual(before);
        recorder.step(pads(A, B));
        expect(recorder.steps).toBe(1);
        const one = new TapeRecorder(SEED, SIM_HASH, 1);
        expect(() => {
            one.step(pads(A, A));
        }).toThrow(RangeError);
        expect(one.steps).toBe(0);
    });

    // spec/abi-v1.md 5.1: an event for a seat at or past seat_capacity is BadSeat, so the sim
    // never accepts it and it never belongs on a tape.
    it("refuses an event for a seat the game doesn't have", () => {
        const recorder = new TapeRecorder(SEED, SIM_HASH, 2);
        for (const seat of [2, 8, -1]) {
            expect(() => {
                recorder.event(seat, Kind.Join, Controller.Pad);
            }).toThrow(RangeError);
        }
        recorder.event(1, Kind.Join, Controller.Pad);
        expect([...recorder.bytes()]).toEqual(
            expected(SIM_HASH, SEED, 0, [
                { events: [], pads: [] },
                { events: [[0, Kind.Join, Controller.Pad]], pads: [] },
            ]),
        );
    });

    it("refuses a sim hash that isn't 64 lowercase hex digits", () => {
        for (const hash of ["", SIM_HASH.slice(1), `${SIM_HASH}0`, SIM_HASH.toUpperCase()]) {
            expect(() => new TapeRecorder(SEED, hash, 1)).toThrow(/64 hex digits/);
        }
        expect(() => new TapeRecorder(SEED, `${SIM_HASH.slice(2)}zz`, 1)).toThrow(/64 hex digits/);
    });
});

describe("a recorded session traces to the hashes it stepped through (spec/abi-v1.md 11.6)", () => {
    it("round trips a two-seat session with a leave mid-round", async () => {
        const stopped = await Schema.apply(recipe("skeleton"), [
            { op: "set", path: ["stats", { id: "time" }, "perSecond"], value: 0 },
        ]);
        const twoSeat = await Schema.apply(stopped, [
            { op: "add", path: ["players", "seats"], value: { id: "p2", hero: "box" } },
        ]);
        const { sim } = await Schema.hash(twoSeat);
        const live = await loadSim(twoSeat, SEED);
        expect(live.seatCapacity()).toBe(2);
        const recorder = new TapeRecorder(SEED, sim, live.seatCapacity());
        const join = (seat: number): void => {
            expect(live.seatEvent(seat, Kind.Join, Controller.Pad) & 0xffff).toBe(0);
            recorder.event(seat, Kind.Join, Controller.Pad);
        };
        join(0);
        join(1);
        const steps = 240;
        const cycle = [ZERO, A, A, B, C, C, C, ZERO, B];
        const hashes: bigint[] = [];
        for (let step = 0; step < steps; step += 1) {
            if (step === 150) {
                expect(live.seatEvent(1, Kind.Leave, 0) & 0xffff).toBe(0);
                recorder.event(1, Kind.Leave, 0);
            }
            const first = cycle[Math.floor(step / 7) % cycle.length] ?? ZERO;
            const second = cycle[Math.floor(step / 5) % cycle.length] ?? ZERO;
            live.setPad(0, first);
            live.setPad(1, second);
            recorder.step(pads(first, second));
            expect(live.step(1) & 0xffff).toBe(1);
            hashes.push(live.hash64());
        }
        expect(recorder.steps).toBe(steps);

        const bytes = recorder.bytes();
        const fresh = await loadSim(twoSeat, SEED);
        const { status, out } = fresh.trace(bytes);
        expect(status & 0xffff).toBe(0);
        const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
        expect(view.getUint32(0, true) & 0xffff).toBe(0);
        expect(view.getUint32(4, true)).toBe(steps);
        expect(out[8]).toBe(0);
        expect(out.length).toBe(56 + 8 * steps);
        const traced = Array.from({ length: steps }, (_, n) => view.getBigUint64(56 + 8 * n, true));
        expect(traced).toEqual(hashes);
        expect(fresh.hash64()).toBe(live.hash64());
    });
});
