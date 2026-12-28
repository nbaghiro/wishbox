import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Recipe } from "@wishbox/spec";
import { describe, expect, it } from "vitest";
import * as engine from "../src/index.ts";
import {
    EnginePool,
    loadRender,
    loadReview,
    loadSim,
    Stage,
    type Game,
    type Renderer,
} from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

function recipe(name: string): Recipe {
    return JSON.parse(
        readFileSync(join(root, "harness/corpus/recipes", `${name}.json`), "utf8"),
    ) as Recipe;
}

const SEED = 7n;

// spec/abi-v1.md 5.1: a Status keeps its code in bits 0 to 15.
const Status = {
    Ok: 0x0000,
    BadSeat: 0x0201,
    BadKind: 0x0202,
    BadEventArg: 0x0203,
    AlreadyJoined: 0x0206,
    JoinLeaveQueued: 0x0209,
    SnapshotBadMagic: 0x0302,
    SnapshotRecipe: 0x0305,
} as const;

// spec/abi-v1.md 5.2: StepResult's stop field.
const Stop = { Completed: 0, Outcome: 1, Ended: 2, Fault: 3, Refused: 4 } as const;

// spec/abi-v1.md 6.2: seat event kinds and the join controller.
const Join = 1;
const Pad = 0;

function code(status: number): number {
    return status & 0xffff;
}

function stepsRun(result: number): number {
    return result & 0xffff;
}

function stop(result: number): number {
    return (result >>> 16) & 0xff;
}

async function joined(name: string, seed = SEED): Promise<Game> {
    const game = await loadSim(recipe(name), seed);
    expect(code(game.seatEvent(0, Join, Pad))).toBe(Status.Ok);
    return game;
}

function run(game: Game, steps: number): bigint[] {
    const hashes: bigint[] = [];
    for (let n = 0; n < steps; n += 1) {
        const result = game.step(1);
        expect(stepsRun(result)).toBe(1);
        hashes.push(game.hash64());
    }
    return hashes;
}

function u16(bytes: Uint8Array, offset: number): number {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);
}

function u32(bytes: Uint8Array, offset: number): number {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
}

function u64(bytes: Uint8Array, offset: number): bigint {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(
        offset,
        true,
    );
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
    return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

describe("@wishbox/engine's frozen interface (G4, P0-3)", () => {
    it("exports the loaders, Schema and the pool monorepo.md names", () => {
        expect(typeof engine.loadSim).toBe("function");
        expect(typeof engine.loadReview).toBe("function");
        expect(typeof engine.loadRender).toBe("function");
        expect(typeof engine.EnginePool).toBe("function");
        expect(typeof engine.TapeRecorder).toBe("function");
        expect(typeof engine.Stage).toBe("function");
        expect(typeof engine.Schema.apply).toBe("function");
        expect(typeof engine.Schema.validate).toBe("function");
        expect(typeof engine.Schema.hash).toBe("function");
        expect(typeof engine.Schema.index).toBe("function");
    });
});

describe("the skeleton recipe through sim.wasm (P0-3)", () => {
    it("loads with ABI 1 and one seat", async () => {
        const game = await loadSim(recipe("skeleton"), SEED);
        expect(game.abiVersion()).toBe(1);
        expect(game.seatCapacity()).toBe(1);
    });

    it("rejects malformed seat events with their status codes", async () => {
        const game = await loadSim(recipe("skeleton"), SEED);
        const before = game.hash64();
        expect(code(game.seatEvent(1, Join, Pad))).toBe(Status.BadSeat);
        expect(code(game.seatEvent(0, 0, 0))).toBe(Status.BadKind);
        expect(code(game.seatEvent(0, 4, 0))).toBe(Status.BadKind);
        expect(code(game.seatEvent(0, Join, 2))).toBe(Status.BadEventArg);
        expect(code(game.seatEvent(0, Join, Pad))).toBe(Status.Ok);
        expect(code(game.seatEvent(0, Join, Pad))).toBe(Status.JoinLeaveQueued);
        expect(game.hash64()).toBe(before);
    });

    it("refuses a second join once the seat has joined", async () => {
        const game = await joined("skeleton");
        expect(stop(game.step(1))).toBe(Stop.Completed);
        expect(code(game.seatEvent(0, Join, Pad))).toBe(Status.AlreadyJoined);
    });

    it("steps and reports steps run in the StepResult", async () => {
        const game = await joined("skeleton");
        const none = game.step(0);
        expect(stepsRun(none)).toBe(0);
        expect(stop(none)).toBe(Stop.Completed);
        const ten = game.step(10);
        expect(stepsRun(ten)).toBe(10);
        expect(stop(ten)).toBe(Stop.Completed);
        expect(ten >>> 24).toBe(0);
        const refused = game.step(65_536);
        expect(stepsRun(refused)).toBe(0);
        expect(stop(refused)).toBe(Stop.Refused);
    });

    it("hashes the state as a u64 that changes as the stat runs down", async () => {
        const game = await joined("skeleton");
        const start = game.hash64();
        expect(start).toBeGreaterThanOrEqual(0n);
        expect(start).toBeLessThan(1n << 64n);
        const hashes = run(game, 5);
        expect(new Set([start, ...hashes]).size).toBe(6);
    });

    it("gives equal per-step hashes from equal recipes and seeds", async () => {
        const a = await joined("skeleton");
        const b = await joined("skeleton");
        expect(run(a, 600)).toEqual(run(b, 600));
    });

    it("keeps a rename out of the state hash", async () => {
        const renamed = recipe("skeleton");
        const text = JSON.stringify(renamed).replaceAll('"out-of-time"', '"clock-out"');
        const a = await joined("skeleton");
        const b = await loadSim(JSON.parse(text) as Recipe, SEED);
        expect(code(b.seatEvent(0, Join, Pad))).toBe(Status.Ok);
        expect(run(a, 60)).toEqual(run(b, 60));
    });

    it("ends the round when the one rule fires", async () => {
        const game = await joined("skeleton");
        const result = game.step(2000);
        expect(stop(result)).toBe(Stop.Ended);
        expect(stepsRun(result)).toBe(1000);
        const after = game.step(1);
        expect(stepsRun(after)).toBe(0);
        expect(stop(after)).toBe(Stop.Refused);
    });

    it("writes a snapshot with the header spec/abi-v1.md 10.1 fixes", async () => {
        const game = await joined("skeleton");
        run(game, 100);
        const snapshot = game.snapshot();
        expect(ascii(snapshot, 0, 4)).toBe("WBSN");
        expect(u32(snapshot, 8)).toBe(1);
        expect(u64(snapshot, 64)).toBe(SEED);
        expect(u32(snapshot, 72)).toBe(100);
        expect(u32(snapshot, 80) + 96).toBe(snapshot.length);
        expect(u64(snapshot, 88)).toBe(game.hash64());
    });

    it("restores a snapshot and then runs equal to the straight run", async () => {
        const straight = await joined("skeleton");
        run(straight, 100);
        const snapshot = straight.snapshot();
        const at = straight.hash64();
        const later = run(straight, 200);

        expect(code(straight.restore(snapshot))).toBe(Status.Ok);
        expect(straight.hash64()).toBe(at);
        expect(run(straight, 200)).toEqual(later);

        const fresh = await loadSim(recipe("skeleton"), SEED);
        expect(code(fresh.restore(snapshot))).toBe(Status.Ok);
        expect(fresh.hash64()).toBe(at);
        expect(run(fresh, 200)).toEqual(later);
    });

    it("rejects a damaged or foreign snapshot and changes nothing", async () => {
        const game = await joined("skeleton");
        run(game, 10);
        const snapshot = game.snapshot();
        run(game, 10);
        const now = game.hash64();

        const damaged = snapshot.slice();
        damaged[0] = 0;
        expect(code(game.restore(damaged))).toBe(Status.SnapshotBadMagic);
        expect(game.hash64()).toBe(now);

        const other = await joined("skeleton", SEED + 1n);
        expect(code(other.restore(snapshot))).toBe(Status.SnapshotRecipe);
    });

    it("reaches the one-step win rule's outcome at the first step", async () => {
        const game = await joined("skeleton-win");
        const result = game.step(10);
        expect(stepsRun(result)).toBe(1);
        expect(stop(result)).toBe(Stop.Ended);
    });
});

// spec/abi-v1.md 9.3: a u32 count, a reserved u32, then 16 bytes per section in id order.
type Group = { id: number; version: number; reserved: number; hash: bigint };

function groups(bytes: Uint8Array): Group[] {
    return Array.from({ length: u32(bytes, 0) }, (_, n) => ({
        id: u16(bytes, 8 + 16 * n),
        version: u16(bytes, 10 + 16 * n),
        reserved: u32(bytes, 12 + 16 * n),
        hash: u64(bytes, 16 + 16 * n),
    }));
}

// The section headers of a snapshot's body (spec/abi-v1.md 9.2, 10.1): id, version and len.
function sections(snapshot: Uint8Array): { id: number; version: number }[] {
    const found: { id: number; version: number }[] = [];
    let at = 96;
    for (let n = 0; n < u16(snapshot, 76); n += 1) {
        found.push({ id: u16(snapshot, at), version: u16(snapshot, at + 2) });
        at += 8 + u32(snapshot, at + 4);
    }
    return found;
}

function hashOf(bytes: Uint8Array, id: number): bigint | undefined {
    return groups(bytes).find((group) => group.id === id)?.hash;
}

describe("Game.hashGroups (spec/abi-v1.md 9.3)", () => {
    it("writes the count, a zero reserved word and one 16-byte record per section", async () => {
        const game = await joined("skeleton");
        const bytes = game.hashGroups();
        const count = u32(bytes, 0);
        expect(count).toBeGreaterThan(0);
        expect(u32(bytes, 4)).toBe(0);
        expect(bytes.length).toBe(8 + 16 * count);
        for (const group of groups(bytes)) {
            expect(group.reserved).toBe(0);
        }
    });

    it("names the sections of the state stream, in id order, as the snapshot body frames them", async () => {
        const game = await joined("skeleton");
        run(game, 3);
        const listed = groups(game.hashGroups()).map(({ id, version }) => ({ id, version }));
        expect(listed).toEqual(sections(game.snapshot()));
        const ids = listed.map(({ id }) => id);
        expect(ids).toEqual([...ids].sort((a, b) => a - b));
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) {
            expect(id).toBeGreaterThanOrEqual(1);
            expect(id).toBeLessThanOrEqual(19);
        }
    });

    it("gives equal groups from equal recipes and seeds, and a rename changes none", async () => {
        const a = await joined("skeleton");
        const b = await joined("skeleton");
        const text = JSON.stringify(recipe("skeleton")).replaceAll('"out-of-time"', '"clock-out"');
        const renamed = await loadSim(JSON.parse(text) as Recipe, SEED);
        expect(code(renamed.seatEvent(0, Join, Pad))).toBe(Status.Ok);
        for (let n = 0; n < 20; n += 1) {
            run(a, 1);
            run(b, 1);
            run(renamed, 1);
            expect(b.hashGroups()).toEqual(a.hashGroups());
            expect(renamed.hashGroups()).toEqual(a.hashGroups());
        }
    });

    it("changes the core and stats groups as a step runs the stat down", async () => {
        const game = await joined("skeleton");
        run(game, 1);
        const before = game.hashGroups();
        run(game, 1);
        const after = game.hashGroups();
        expect(hashOf(after, 1)).not.toBe(hashOf(before, 1));
        expect(hashOf(after, 8)).not.toBe(hashOf(before, 8));
        expect(new Set(groups(after).map(({ hash }) => hash)).size).toBeGreaterThan(1);
    });

    it("gives back the groups of the snapshotted step after a restore", async () => {
        const game = await joined("skeleton");
        run(game, 50);
        const snapshot = game.snapshot();
        const at = game.hashGroups();
        run(game, 50);
        expect(game.hashGroups()).not.toEqual(at);
        expect(code(game.restore(snapshot))).toBe(Status.Ok);
        expect(game.hashGroups()).toEqual(at);
    });
});

// A pixel hash, so two stills compare in one line.
function digest(pixels: Uint8Array): number {
    let hash = 0;
    for (const byte of pixels) {
        hash = (Math.imul(hash, 31) + byte) >>> 0;
    }
    return hash;
}

// The skeleton's frame at step 1, and its frame 10 steps later with the pad pushed right.
async function twoFrames(): Promise<[Uint8Array, Uint8Array]> {
    const game = await joined("skeleton");
    game.step(1);
    const first = game.frame();
    const right = new Uint8Array(16);
    right[0] = 1;
    right[4] = 127;
    game.setPad(0, right);
    game.step(10);
    return [first, game.frame()];
}

async function blended(from: Uint8Array, to: Uint8Array, alpha: number): Promise<number> {
    const renderer = await loadRender("cpu");
    expect(renderer.frame(from, 1)).toBe(Status.Ok);
    expect(renderer.frame(to, alpha)).toBe(Status.Ok);
    return digest(renderer.still(64, 64));
}

describe("a rectangle through render.wasm (P0-3)", () => {
    it("draws the skeleton's frame on the CPU backend", async () => {
        const game = await joined("skeleton");
        expect(stop(game.step(0))).toBe(Stop.Completed);
        const renderer = await loadRender("cpu");
        renderer.frame(game.frame(), 1);
        const pixels = renderer.still(64, 64);
        expect(pixels.length).toBe(64 * 64 * 4);
        const colours = new Set<number>();
        for (let i = 0; i < pixels.length; i += 4) {
            colours.add(u32(pixels, i));
        }
        expect(colours.size).toBeGreaterThan(1);
    });

    it("draws nothing before its first frame, and the frame once it has one", async () => {
        const [first] = await twoFrames();
        for (const backend of ["cpu", "webgl2"] as const) {
            const renderer = await loadRender(backend);
            const blank = renderer.still(64, 64);
            expect(blank.length).toBe(64 * 64 * 4);
            expect(renderer.pick(32, 32, 64, 64)).toBe(0xffffffff);
            expect(renderer.frame(first, 1)).toBe(Status.Ok);
            const drawn = renderer.still(64, 64);
            expect(drawn.length).toBe(64 * 64 * 4);
            expect(digest(drawn)).not.toBe(digest(blank));
            expect(renderer.still(16, 8).length).toBe(16 * 8 * 4);
        }
    });

    // spec/abi-v1.md 5.1: a frame render.wasm can't read is BadArg.
    it("refuses bytes that aren't a frame", async () => {
        const renderer = await loadRender("cpu");
        expect(renderer.frame(new Uint8Array(3), 1)).toBe(0x0002);
        expect(renderer.frame(new Uint8Array(0), 1)).toBe(0x0002);
    });

    it("picks the skeleton's box at the centre and nothing at the edges", async () => {
        const [first] = await twoFrames();
        const renderer = await loadRender("cpu");
        renderer.frame(first, 1);
        expect(renderer.pick(32, 32, 64, 64)).toBe(0);
        expect(renderer.pick(0, 0, 64, 64)).toBe(0xffffffff);
        expect(renderer.pick(63, 32, 64, 64)).toBe(0xffffffff);
        expect(renderer.pick(32, 32, 1 << 20, 64)).toBe(0xffffffff);
    });

    it("blends from the previous frame by alpha, held to 0 to 1", async () => {
        const [first, second] = await twoFrames();
        const zero = await blended(first, second, 0);
        const one = await blended(first, second, 1);
        expect(zero).not.toBe(one);
        expect(await blended(first, second, -3)).toBe(zero);
        expect(await blended(first, second, 4)).toBe(one);
        expect(await blended(first, second, 0.0001)).toBe(zero);
        expect(await blended(first, second, 0.9999)).toBe(one);
    });
});

// The play surface: steps the game and paints the frame it ends on.
describe("Stage (P0-3)", () => {
    interface Painted {
        readonly pixels: Uint8Array;
        readonly width: number;
        readonly height: number;
    }

    async function staged(): Promise<{ game: Game; stage: Stage; painted: Painted[] }> {
        const game = await joined("skeleton");
        const painted: Painted[] = [];
        const renderer: Renderer = await loadRender("cpu");
        const stage = new Stage(game, renderer, (pixels, width, height) => {
            painted.push({ pixels: pixels.slice(), width, height });
        });
        return { game, stage, painted };
    }

    async function still(frame: Uint8Array, width: number, height: number): Promise<number> {
        const renderer = await loadRender("cpu");
        renderer.frame(frame, 1);
        return digest(renderer.still(width, height));
    }

    it("steps the game, then paints the frame it ends on at the size asked for", async () => {
        const { game, stage, painted } = await staged();
        const result = stage.advance(5, 48, 32);
        expect(stepsRun(result)).toBe(5);
        expect(stop(result)).toBe(Stop.Completed);
        const straight = await joined("skeleton");
        run(straight, 5);
        expect(game.hash64()).toBe(straight.hash64());
        expect(painted.length).toBe(1);
        const [first] = painted;
        expect([first?.width, first?.height, first?.pixels.length]).toEqual([48, 32, 48 * 32 * 4]);
        expect(digest(first?.pixels ?? new Uint8Array(0))).toBe(await still(game.frame(), 48, 32));
    });

    it("gives the StepResult of a step that ends the round", async () => {
        const { stage, painted } = await staged();
        const result = stage.advance(2000, 8, 8);
        expect(stepsRun(result)).toBe(1000);
        expect(stop(result)).toBe(Stop.Ended);
        expect(painted.length).toBe(1);
    });

    it("draws without stepping", async () => {
        const { game, stage, painted } = await staged();
        stage.advance(0, 16, 16);
        const before = game.hash64();
        stage.draw(24, 24);
        expect(game.hash64()).toBe(before);
        expect(painted.length).toBe(2);
        const drawn = painted[1];
        expect([drawn?.width, drawn?.height, drawn?.pixels.length]).toEqual([24, 24, 24 * 24 * 4]);
        expect(digest(drawn?.pixels ?? new Uint8Array(0))).toBe(await still(game.frame(), 24, 24));
    });
});

// spec/abi-v1.md 12.2.
function reviewConfig(seed: bigint): Uint8Array {
    const bytes = new Uint8Array(72 + 8);
    const view = new DataView(bytes.buffer);
    bytes.set([0x57, 0x42, 0x43, 0x46], 0);
    view.setUint16(4, 1, true);
    view.setUint8(6, 1);
    view.setUint8(7, 0);
    view.setBigUint64(8, 1_000_000n, true);
    view.setUint16(16, 1, true);
    view.setUint16(18, 0, true);
    view.setUint32(20, 1, true);
    view.setUint32(24, 1, true);
    view.setUint32(28, 4096, true);
    view.setUint32(32, 65_536, true);
    view.setUint16(40, 0, true);
    view.setUint16(42, 1, true);
    view.setBigUint64(72, seed, true);
    return bytes;
}

// spec/abi-v1.md 12.4: the class byte of each Claim record.
function claims(out: Uint8Array): number[] {
    expect(ascii(out, 0, 4)).toBe("WBRV");
    expect(u16(out, 4)).toBe(1);
    const count = u32(out, 8);
    const found: number[] = [];
    let at = 32;
    for (let n = 0; n < count; n += 1) {
        const kind = u16(out, at);
        const len = u32(out, at + 4);
        if (kind === 1) {
            found.push(out[at + 8 + 3] ?? 0);
        }
        at += 8 + Math.ceil(len / 8) * 8;
    }
    return found;
}

describe("review.wasm's trivial Proved (P0-3)", () => {
    it("proves the one-step win rule", async () => {
        const reviewer = await loadReview(recipe("skeleton-win"), SEED);
        expect(code(await reviewer.begin(reviewConfig(SEED)))).toBe(Status.Ok);
        let state = 1;
        for (let polls = 0; polls < 10_000 && state === 1; polls += 1) {
            state = (await reviewer.poll(1000)) & 0xff;
        }
        expect(state).toBe(2);
        const out = await reviewer.output();
        expect(u16(out, 6) & 1).toBe(1);
        expect(claims(out)).toEqual([1]);
    });
});

async function reviewed(name: string, seed: bigint): Promise<number[]> {
    const reviewer = await loadReview(recipe(name), seed);
    expect(code(await reviewer.begin(reviewConfig(seed)))).toBe(Status.Ok);
    let state = 1;
    while (state === 1) {
        state = (await reviewer.poll(10_000)) & 0xff;
    }
    return [...(await reviewer.output())];
}

function reviewJob(seed: bigint): engine.ReviewJob {
    return { recipe: recipe("skeleton-win"), seed, config: reviewConfig(seed) };
}

// The server's pool runs review.wasm in worker threads, and gives what a direct review gives.
describe("EnginePool (P0-3)", () => {
    it("needs a whole number of workers, at least one", () => {
        for (const size of [0, -1, 1.5, Number.NaN]) {
            expect(() => new EnginePool(size)).toThrow(/at least one worker/);
        }
    });

    it("reviews a recipe in a worker to the bytes a direct review gives", async () => {
        const pool = new EnginePool(1);
        const out = await pool.review(reviewJob(SEED));
        await pool.close();
        expect(claims(out)).toEqual([1]);
        expect([...out]).toEqual(await reviewed("skeleton-win", SEED));
    });

    it("gives each of many jobs across its workers its own output", async () => {
        const pool = new EnginePool(2);
        const seeds = [SEED, SEED + 1n, SEED + 2n, SEED + 3n, SEED + 4n];
        const outs = await Promise.all(seeds.map((seed) => pool.review(reviewJob(seed))));
        await pool.close();
        for (const [n, seed] of seeds.entries()) {
            expect([...(outs[n] ?? [])], `seed ${String(seed)}`).toEqual(
                await reviewed("skeleton-win", seed),
            );
        }
        expect([...(outs[0] ?? [])]).not.toEqual([...(outs[1] ?? [])]);
    });

    it("rejects a job whose review doesn't begin with its status, and keeps working", async () => {
        const pool = new EnginePool(1);
        const config = reviewConfig(SEED);
        config[0] = 0;
        const refused = pool.review({ ...reviewJob(SEED), config });
        await expect(refused).rejects.toThrow(/^review_begin gave status 0x[0-9a-f]{3,4}$/);
        const out = await pool.review(reviewJob(SEED));
        await pool.close();
        expect(claims(out)).toEqual([1]);
    });

    // The win rule names the `time` stat, so without it the recipe has a dangling reference.
    it("rejects a job whose recipe doesn't load, with the load error", async () => {
        const pool = new EnginePool(1);
        const broken: Recipe = { ...recipe("skeleton-win"), stats: [] };
        const refused = pool.review({ ...reviewJob(SEED), recipe: broken });
        await expect(refused).rejects.toThrow(/DanglingRef/);
        const out = await pool.review(reviewJob(SEED));
        await pool.close();
        expect(claims(out)).toEqual([1]);
    });

    it("closes before and after starting, and starts again on the next review", async () => {
        await new EnginePool(1).close();
        const pool = new EnginePool(1);
        const first = await pool.review(reviewJob(SEED));
        await pool.close();
        const again = await pool.review(reviewJob(SEED));
        await pool.close();
        expect([...again]).toEqual([...first]);
    });
});
