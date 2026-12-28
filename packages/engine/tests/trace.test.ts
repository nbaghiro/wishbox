import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Recipe } from "@wishbox/spec";
import { describe, expect, it } from "vitest";
import { loadSim, Schema } from "../src/index.ts";

// Game.trace over spec/abi-v1.md 11.6: a Tape v1 in, the Status and the TraceOut it wrote out.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

function recipe(name: string): Recipe {
    return JSON.parse(
        readFileSync(join(root, "harness/corpus/recipes", `${name}.json`), "utf8"),
    ) as Recipe;
}

const SEED = 7n;

// spec/abi-v1.md 5.1.
const Status = {
    Ok: 0x0000,
    TapeBadMagic: 0x0501,
    TapeHeader: 0x0503,
    TapeNotCanonical: 0x0505,
    TapeTrailing: 0x0507,
    TraceNotFresh: 0x0508,
    TapeFinalHash: 0x0509,
} as const;

function pad(buttons: number, x: number): Uint8Array {
    const bytes = new Uint8Array(16);
    bytes[0] = 1;
    bytes[2] = buttons;
    bytes[4] = x;
    return bytes;
}

// A one-seat Tape v1 (spec/abi-v1.md 11.1): a pad join at step 0 and the given Pad records.
function tape(
    simHash: string,
    seed: bigint,
    steps: number,
    pads: readonly [number, Uint8Array][],
    finalHash?: Uint8Array,
): Uint8Array {
    const out = new Uint8Array(
        55 + 4 + 9 + 4 + 20 * pads.length + 1 + (finalHash === undefined ? 0 : 32),
    );
    const view = new DataView(out.buffer);
    out.set([0x57, 0x42, 0x54, 0x50], 0);
    view.setUint16(4, 1, true);
    view.setUint32(6, 1, true);
    out.set(
        Uint8Array.from(simHash.match(/../g) ?? [], (h) => parseInt(h, 16)),
        10,
    );
    view.setBigUint64(42, seed, true);
    view.setUint8(50, 1);
    view.setUint32(51, steps, true);
    view.setUint32(55, 1, true);
    view.setUint8(63, 1);
    view.setUint32(68, pads.length, true);
    pads.forEach(([step, bytes], n) => {
        view.setUint32(72 + 20 * n, step, true);
        out.set(bytes, 76 + 20 * n);
    });
    const end = 72 + 20 * pads.length;
    if (finalHash !== undefined) {
        view.setUint8(end, 1);
        out.set(finalHash, end + 1);
    }
    return out;
}

const PADS: [number, Uint8Array][] = [
    [0, pad(1, 9)],
    [2, pad(2, 200)],
];

async function skeletonTape(finalHash?: Uint8Array): Promise<Uint8Array> {
    const hashes = await Schema.hash(recipe("skeleton"));
    return tape(hashes.sim, SEED, 4, PADS, finalHash);
}

function word(bytes: Uint8Array, at: number): number {
    return new DataView(bytes.buffer, bytes.byteOffset).getUint32(at, true);
}

function hashes(out: Uint8Array): bigint[] {
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    return Array.from({ length: word(out, 4) }, (_, n) => view.getBigUint64(56 + 8 * n, true));
}

describe("Game.trace (spec/abi-v1.md 11.6)", () => {
    it("traces a tape to the hashes stepping the same inputs gives", async () => {
        const straight = await loadSim(recipe("skeleton"), SEED);
        expect(straight.seatEvent(0, 1, 0) & 0xffff).toBe(Status.Ok);
        const expected: bigint[] = [];
        for (let step = 0; step < 4; step += 1) {
            const record = PADS.find(([at]) => at === step);
            if (record !== undefined) {
                straight.setPad(0, record[1]);
            }
            expect(straight.step(1)).toBe(1);
            expected.push(straight.hash64());
        }

        const game = await loadSim(recipe("skeleton"), SEED);
        const { status, out } = game.trace(await skeletonTape());
        expect(status).toBe(Status.Ok);
        expect(out.length).toBe(56 + 8 * 4);
        expect(word(out, 0)).toBe(Status.Ok);
        expect(word(out, 4)).toBe(4);
        expect([out[8], out[9]]).toEqual([0, 0]);
        expect(hashes(out)).toEqual(expected);
        expect(game.hash64()).toBe(expected[3]);

        const again = game.trace(await skeletonTape());
        expect(again.status & 0xffff).toBe(Status.TraceNotFresh);
        expect(again.out.length).toBe(0);
    });

    it("writes every step's hash when the final hash differs", async () => {
        const game = await loadSim(recipe("skeleton"), SEED);
        const { status, out } = game.trace(await skeletonTape(new Uint8Array(32)));
        expect(status & 0xffff).toBe(Status.TapeFinalHash);
        expect(word(out, 0) & 0xffff).toBe(Status.TapeFinalHash);
        expect(out[9]).toBe(0);
        expect(hashes(out).length).toBe(4);
    });

    it("rejects a malformed tape and writes no TraceOut", async () => {
        const hash = (await Schema.hash(recipe("skeleton"))).sim;
        const good = await skeletonTape();
        const badMagic = good.slice();
        badMagic[0] = 0x58;
        const trailing = new Uint8Array(good.length + 1);
        trailing.set(good);
        const cases: [Uint8Array, number][] = [
            [badMagic, Status.TapeBadMagic],
            [tape(hash, SEED + 1n, 4, PADS), Status.TapeHeader],
            [
                tape(hash, SEED, 4, [
                    [0, pad(1, 9)],
                    [1, pad(1, 9)],
                ]),
                Status.TapeNotCanonical,
            ],
            [trailing, Status.TapeTrailing],
        ];
        for (const [bytes, expected] of cases) {
            const game = await loadSim(recipe("skeleton"), SEED);
            const { status, out } = game.trace(bytes);
            expect(status & 0xffff).toBe(expected);
            expect(out.length).toBe(0);
        }
    });

    it("replays a tape tens of kilobytes long and stops at the round's end", async () => {
        const hash = (await Schema.hash(recipe("skeleton"))).sim;
        const steps = 4000;
        const pads = Array.from({ length: steps }, (_, step): [number, Uint8Array] => [
            step,
            step % 2 === 0 ? pad(1, 9) : pad(2, 200),
        ]);
        const bytes = tape(hash, SEED, steps, pads);
        expect(bytes.length).toBe(73 + 20 * steps);

        const straight = await loadSim(recipe("skeleton"), SEED);
        expect(straight.seatEvent(0, 1, 0) & 0xffff).toBe(Status.Ok);
        const expected: bigint[] = [];
        for (const [, bytesAt] of pads.slice(0, 1000)) {
            straight.setPad(0, bytesAt);
            expect(straight.step(1) & 0xffff).toBe(1);
            expected.push(straight.hash64());
        }

        const game = await loadSim(recipe("skeleton"), SEED);
        const { status, out } = game.trace(bytes);
        expect(word(out, 0)).toBe(status);
        expect(word(out, 4)).toBe(1000);
        expect(out[8]).toBe(2);
        expect(out.length).toBe(56 + 8 * 1000);
        expect(hashes(out)).toEqual(expected);
    });

    // The TraceOut header starts at the first 16-byte boundary after the tape and has to fit in
    // the 1 MiB io buffer with it.
    it("refuses a tape that leaves no room in io for the TraceOut header", async () => {
        const io = 1 << 20;
        const fits = (await loadSim(recipe("skeleton"), SEED)).trace(new Uint8Array(io - 64));
        expect(fits.status & 0xffff).toBe(Status.TapeBadMagic);
        expect(fits.out.length).toBe(0);
        for (const length of [io - 63, io - 56, io]) {
            const game = await loadSim(recipe("skeleton"), SEED);
            expect(() => game.trace(new Uint8Array(length))).toThrow(RangeError);
        }
    });

    // A refused tape writes no TraceOut, so whatever io held where it would go isn't one, even
    // when it starts with the very status the refusal returns.
    it("reads no TraceOut from what io held before a refused trace", async () => {
        const short = new Uint8Array(40);
        const refused = (await loadSim(recipe("skeleton"), SEED)).trace(short).status;
        expect(refused & 0xffff).toBe(Status.TapeBadMagic);

        const game = await loadSim(recipe("skeleton"), SEED);
        const stale = new Uint8Array(4096);
        const view = new DataView(stale.buffer);
        view.setUint32(48, refused, true);
        view.setUint32(52, 4, true);
        expect(game.trace(stale).out.length).toBe(0);
        const { status, out } = game.trace(short);
        expect(status).toBe(refused);
        expect(out.length).toBe(0);
    });
});
