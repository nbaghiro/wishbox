import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EnginePool, loadSim, Schema, TapeRecorder } from "@wishbox/engine";
import type { Recipe } from "@wishbox/spec";
import { expect, test } from "../src/index.ts";

// HAR-10's engine-level flows (build-plan.md 5.2, 6.10): before the app exists, a corpus recipe
// is loaded, played to the end of its round with the tape recorded as the app records it, replayed
// from that tape to the same hashes in a fresh sim.wasm and in the native host, and reviewed,
// all through @wishbox/engine as the app and the server call it. Byte layouts come from
// spec/abi-v1.md and nothing here shares code with the engine.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

const SEED = 7n;
const LIMIT = 5000;

// spec/abi-v1.md 5.1, 5.2 and 6.2.
const Ok = 0;
const Stop = { Completed: 0, Outcome: 1, Ended: 2 } as const;
const Kind = { Join: 1 } as const;
const Controller = { Pad: 0 } as const;

const code = (status: number): number => status & 0xffff;
const stepsRun = (result: number): number => result & 0xffff;
const stop = (result: number): number => (result >>> 16) & 0xff;

function view(bytes: Uint8Array): DataView {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// Pad v1 (spec/abi-v1.md 6.1): layout 1, the stick's x in byte 4.
function pad(x: number): Uint8Array {
    const bytes = new Uint8Array(16);
    bytes[0] = 1;
    bytes[4] = x & 0xff;
    return bytes;
}

// A kid's input: right for a while, then left, then hands off.
function input(step: number): Uint8Array {
    if (step < 40) {
        return pad(127);
    }
    if (step < 70) {
        return pad(-127);
    }
    return new Uint8Array(16);
}

interface Played {
    readonly tape: Uint8Array;
    readonly hashes: readonly bigint[];
    readonly stop: number;
}

// One seat joins and plays until the round ends, each step's Pad recorded before it runs, as the
// play page does.
async function play(recipe: Recipe, seed: bigint): Promise<Played> {
    const { sim } = await Schema.hash(recipe);
    const game = await loadSim(recipe, seed);
    const recorder = new TapeRecorder(seed, sim, game.seatCapacity());
    expect(code(game.seatEvent(0, Kind.Join, Controller.Pad))).toBe(Ok);
    recorder.event(0, Kind.Join, Controller.Pad);
    const hashes: bigint[] = [];
    let last: number = Stop.Completed;
    for (let step = 0; step < LIMIT && last === Stop.Completed; step += 1) {
        const bytes = input(step);
        game.setPad(0, bytes);
        recorder.step(bytes);
        const result = game.step(1);
        expect(stepsRun(result), `step ${String(step)}`).toBe(1);
        hashes.push(game.hash64());
        last = stop(result);
    }
    expect(recorder.steps).toBe(hashes.length);
    return { tape: recorder.bytes(), hashes, stop: last };
}

// TraceOut (spec/abi-v1.md 11.6).
function traceOut(out: Uint8Array): {
    status: number;
    stepsRun: number;
    stop: number;
    hashes: bigint[];
} {
    const v = view(out);
    const steps = v.getUint32(4, true);
    return {
        status: v.getUint32(0, true),
        stepsRun: steps,
        stop: v.getUint8(8),
        hashes: Array.from({ length: steps }, (_, n) => v.getBigUint64(56 + 8 * n, true)),
    };
}

// The status byte of each side in a snapshot's outcome section, id 16 (spec/abi-v1.md 9.2, 10.1):
// 0 playing, 1 won, 2 lost, 3 out.
function sides(snapshot: Uint8Array): number[] {
    const v = view(snapshot);
    let at = 96;
    for (let n = 0; n < v.getUint16(76, true); n += 1) {
        const id = v.getUint16(at, true);
        const len = v.getUint32(at + 4, true);
        if (id === 16) {
            return Array.from({ length: len / 8 }, (_, side) => v.getUint8(at + 8 + 8 * side + 1));
        }
        at += 8 + len;
    }
    throw new Error("the snapshot has no outcome section");
}

const WON = 1;
const LOST = 2;

// The native host's replay of the same tape: one line per step, the step and its hash64 in hex.
function native(
    recipe: Recipe,
    tape: Uint8Array,
): { status: number | null; hashes: bigint[]; err: string } {
    const dir = mkdtempSync(join(tmpdir(), "wishbox-flow-"));
    const recipePath = join(dir, "recipe.json");
    const tapePath = join(dir, "game.tape");
    writeFileSync(recipePath, JSON.stringify(recipe));
    writeFileSync(tapePath, tape);
    const run = spawnSync(
        "cargo",
        [
            "run",
            "--release",
            "--locked",
            "--quiet",
            "--bin",
            "wbx",
            "--",
            "replay",
            recipePath,
            tapePath,
        ],
        { cwd: root, encoding: "utf8", timeout: 600_000 },
    );
    const hashes = run.stdout
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line, n) => {
            const [step, hash] = line.trim().split(/\s+/);
            expect(Number(step), line).toBe(n);
            expect(hash ?? "", line).toMatch(/^[0-9a-f]{16}$/);
            return BigInt(`0x${hash ?? ""}`);
        });
    return { status: run.status, hashes, err: run.stderr };
}

// spec/abi-v1.md 12.2: one seed, one planner seat, a million work units.
function reviewConfig(seed: bigint): Uint8Array {
    const bytes = new Uint8Array(72 + 8);
    const v = view(bytes);
    bytes.set([0x57, 0x42, 0x43, 0x46], 0);
    v.setUint16(4, 1, true);
    v.setUint8(6, 1);
    v.setBigUint64(8, 1_000_000n, true);
    v.setUint16(16, 1, true);
    v.setUint32(20, 1, true);
    v.setUint32(24, 1, true);
    v.setUint32(28, 4096, true);
    v.setUint32(32, 65_536, true);
    v.setUint16(42, 1, true);
    v.setBigUint64(72, seed, true);
    return bytes;
}

// spec/abi-v1.md 12.4: the output's complete flag and each Claim record's class (1 Proved).
function verdict(out: Uint8Array): { complete: boolean; classes: number[] } {
    const v = view(out);
    expect(String.fromCharCode(...out.subarray(0, 4))).toBe("WBRV");
    const classes: number[] = [];
    let at = 32;
    for (let n = 0; n < v.getUint32(8, true); n += 1) {
        const kind = v.getUint16(at, true);
        const len = v.getUint32(at + 4, true);
        if (kind === 1) {
            classes.push(v.getUint8(at + 8 + 3));
        }
        at += 8 + Math.ceil(len / 8) * 8;
    }
    return { complete: (v.getUint16(6, true) & 1) === 1, classes };
}

const PROVED = 1;

test.describe("engine-level flows on the P0-3 skeleton (HAR-10)", () => {
    test("plays a corpus recipe to a win with a recorded tape in sim.wasm", async ({ corpus }) => {
        const recipe = corpus.recipe("skeleton-win");
        expect(await Schema.validate(recipe)).toEqual([]);
        const played = await play(recipe, SEED);
        expect([Stop.Outcome, Stop.Ended]).toContain(played.stop);

        const fresh = await loadSim(recipe, SEED);
        const { status, out } = fresh.trace(played.tape);
        expect(code(status)).toBe(Ok);
        const traced = traceOut(out);
        expect(code(traced.status)).toBe(Ok);
        expect(traced.stepsRun).toBe(played.hashes.length);
        expect([Stop.Outcome, Stop.Ended]).toContain(traced.stop);
        expect(traced.hashes).toEqual(played.hashes);
        expect(sides(fresh.snapshot())).toEqual([WON]);
    });

    test("plays every corpus recipe to the end of its round and replays it to the same hashes", async ({
        corpus,
    }) => {
        const names = corpus.names();
        expect(names).toEqual(expect.arrayContaining(["skeleton", "skeleton-win"]));
        for (const name of names) {
            const recipe = corpus.recipe(name);
            const played = await play(recipe, SEED);
            expect([Stop.Outcome, Stop.Ended], name).toContain(played.stop);
            const fresh = await loadSim(recipe, SEED);
            const traced = traceOut(fresh.trace(played.tape).out);
            expect(code(traced.status), name).toBe(Ok);
            expect(traced.hashes, name).toEqual(played.hashes);
        }
        const lost = await loadSim(corpus.recipe("skeleton"), SEED);
        lost.trace((await play(corpus.recipe("skeleton"), SEED)).tape);
        expect(sides(lost.snapshot())).toEqual([LOST]);
    });

    test("replays the recorded tapes in the native host to the hashes sim.wasm gives", async ({
        corpus,
    }) => {
        test.setTimeout(900_000);
        for (const name of ["skeleton-win", "skeleton"]) {
            const recipe = corpus.recipe(name);
            const played = await play(recipe, SEED);
            const run = native(recipe, played.tape);
            expect(run.status, `${name}: ${run.err}`).toBe(0);
            expect(run.hashes, name).toEqual(played.hashes);
        }
    });

    test("reviews the won recipe as Proved through the server's engine pool", async ({
        corpus,
    }) => {
        const recipe = corpus.recipe("skeleton-win");
        const pool = new EnginePool(1);
        const out = await pool.review({ recipe, seed: SEED, config: reviewConfig(SEED) });
        await pool.close();
        const result = verdict(out);
        expect(result.complete).toBe(true);
        expect(result.classes).toEqual([PROVED]);
    });
});
