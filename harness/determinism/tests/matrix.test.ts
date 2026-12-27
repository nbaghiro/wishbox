import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSim, Schema } from "@wishbox/engine";
import type { Recipe } from "@wishbox/spec";
import { describe, expect, it } from "vitest";
import { trace, type Target, type TraceJob, type TraceRun } from "../src/index.ts";
import {
    Controller,
    encodeTape,
    firstDifference,
    hexBytes,
    Kind,
    padRun,
    readTraceOut,
    Stop,
    type Tape,
    type TraceOut,
} from "./tape.ts";

// The determinism matrix of P0-5 (build-plan.md 4.1, A1, A5, 6.7; spec/abi-v1.md 11.6, ABI-8;
// ADR 011): the P0-3 recipe, the spike's eight modules and a two-seat tape give equal per-step
// hashes on every target, and 100,000-step sessions stay equal. Node is the reference every
// other target is compared with, and Node itself is checked against stepping the same inputs.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

// build-plan.md 6.7 and live-play.md 6.3: the per-commit targets, and the nightly ones on top.
const COMMIT: readonly Target[] = [
    "native-x86_64",
    "native-aarch64",
    "node",
    "chromium",
    "firefox",
    "webkit",
    "workerd",
];
const NIGHTLY: readonly Target[] = [...COMMIT, "ios-wkwebview", "android-webview"];

function tierTargets(): readonly Target[] {
    const tier = process.env["WISHBOX_DETERMINISM_TIER"] ?? "commit";
    if (tier === "commit") {
        return COMMIT;
    }
    if (tier === "nightly") {
        return NIGHTLY;
    }
    throw new Error(`WISHBOX_DETERMINISM_TIER is commit or nightly, not ${tier}`);
}

const targets = tierTargets();
const others = targets.filter((target) => target !== "node");

// What each target's runtime string must look like, so a runner can't stand one target in for
// another.
const runtimes: Record<Target, (runtime: string) => boolean> = {
    "native-x86_64": (r) => /^x86_64-/.test(r),
    "native-aarch64": (r) => /^aarch64-/.test(r),
    node: (r) => /^node v\d+\./.test(r),
    chromium: (r) => /Chrome\/\d+/.test(r) && !/Firefox|Mobile|Android/.test(r),
    firefox: (r) => /Firefox\/\d+/.test(r),
    webkit: (r) => /AppleWebKit\/\d+/.test(r) && !/Chrome|Firefox|Mobile/.test(r),
    workerd: (r) => /Cloudflare-Workers|workerd/.test(r),
    "ios-wkwebview": (r) => /\((iPhone|iPad);.*AppleWebKit\/\d+/.test(r),
    "android-webview": (r) => /Android.*; wv\)/.test(r),
};

// spec/abi-v1.md 5.1, the 0x05xx rows.
const Status = {
    Ok: 0x0000,
    TapeBadMagic: 0x0501,
    TapeVersion: 0x0502,
    TapeHeader: 0x0503,
    TapeSimHash: 0x0504,
    TapeNotCanonical: 0x0505,
    TapeTruncated: 0x0506,
    TapeTrailing: 0x0507,
    TapeFinalHash: 0x0509,
} as const;

const SEED = 7n;
const MODULE_STEPS = 10_000;
const LONG_STEPS = 100_000;

const MODULES = [
    "harness/corpus/modules/ice-slide.mech",
    "harness/corpus/modules/owl-sleep-chase-bored.mech",
    "harness/corpus/modules/tower-support.mech",
    "spikes/P0-4/modules/conveyor.mech",
    "spikes/P0-4/modules/magnet.mech",
    "spikes/P0-4/modules/tower-shooter.mech",
    "spikes/P0-4/modules/hungry-pet.mech",
    "spikes/P0-4/modules/switch-door.mech",
] as const;

// The modules whose header declares state: abi-v1.md 9.2 section 18 puts their blocks in the
// state stream, so a game with one hashes differently from the same game without it.
const STATEFUL = [
    "harness/corpus/modules/tower-support.mech",
    "spikes/P0-4/modules/tower-shooter.mech",
    "spikes/P0-4/modules/switch-door.mech",
];

function text(path: string): string {
    return readFileSync(join(root, path), "utf8");
}

function corpus(name: string): Recipe {
    return JSON.parse(text(`harness/corpus/recipes/${name}.json`)) as Recipe;
}

function name(path: string): string {
    return path.replace(/^.*\//, "").replace(/\.mech$/, "");
}

interface Case {
    readonly job: TraceJob;
    readonly tape: Tape;
}

async function simHash(recipe: Recipe): Promise<Uint8Array> {
    return hexBytes((await Schema.hash(recipe)).sim);
}

// One seat joined as a pad at step 0, with a seeded run of Pad changes.
async function oneSeat(recipe: Recipe, steps: number, every: number, seed = 1): Promise<Tape> {
    return {
        simHash: await simHash(recipe),
        seed: SEED,
        steps,
        seats: [
            {
                events: [{ step: 0, kind: Kind.Join, arg: Controller.Pad }],
                pads: padRun(seed, 0, steps, every),
            },
        ],
    };
}

function job(id: string, recipe: Recipe, tape: Tape, modules: readonly string[] = []): Case {
    return { job: { id, recipe, seed: tape.seed, modules, tape: encodeTape(tape) }, tape };
}

interface Fixtures {
    readonly stopped: Recipe;
    readonly twoSeat: Recipe;
    readonly cases: readonly Case[];
}

let fixtures: Promise<Fixtures> | undefined;

// The trace set: the P0-3 recipes as committed, the skeleton with its clock stopped so a round
// lasts as long as the tape, a two-seat game, each spike module on the stopped skeleton, the
// libm table, and a 100,000-step session.
function build(): Promise<Fixtures> {
    fixtures ??= (async () => {
        const skeleton = corpus("skeleton");
        const stopped = await Schema.apply(skeleton, [
            { op: "set", path: ["stats", { id: "time" }, "perSecond"], value: 0 },
        ]);
        const twoSeat = await Schema.apply(stopped, [
            { op: "add", path: ["players", "seats"], value: { id: "p2", hero: "box" } },
        ]);
        const twoSeatTape: Tape = {
            simHash: await simHash(twoSeat),
            seed: SEED,
            steps: 3_000,
            seats: [
                {
                    events: [{ step: 0, kind: Kind.Join, arg: Controller.Pad }],
                    pads: padRun(11, 0, 3_000, 7),
                },
                {
                    events: [
                        { step: 45, kind: Kind.Join, arg: Controller.Pad },
                        { step: 2_400, kind: Kind.Leave, arg: 0 },
                    ],
                    pads: padRun(12, 45, 2_400, 5),
                },
            ],
        };
        const moduleTape = await oneSeat(stopped, MODULE_STEPS, 9, 21);
        const cases: Case[] = [
            job("skeleton", skeleton, await oneSeat(skeleton, 1_200, 13, 2)),
            job(
                "skeleton-win",
                corpus("skeleton-win"),
                await oneSeat(corpus("skeleton-win"), 60, 3),
            ),
            job("stopped", stopped, moduleTape),
            job("two-seat", twoSeat, twoSeatTape),
            ...MODULES.map((path) =>
                job(`module:${name(path)}`, stopped, moduleTape, [text(path)]),
            ),
            job("libm-table", stopped, await oneSeat(stopped, 8_800, 101, 31), [
                text("harness/determinism/tests/libm-table.mech"),
            ]),
            job("long", stopped, await oneSeat(stopped, LONG_STEPS, 97, 41)),
        ];
        return { stopped, twoSeat, cases };
    })();
    return fixtures;
}

const runs = new Map<Target, Promise<TraceRun>>();

function runOn(target: Target): Promise<TraceRun> {
    const found = runs.get(target);
    if (found !== undefined) {
        return found;
    }
    const run = build().then(({ cases }) =>
        trace(
            target,
            cases.map((c) => c.job),
        ),
    );
    runs.set(target, run);
    return run;
}

async function outputs(target: Target): Promise<Map<string, TraceOut>> {
    const { cases } = await build();
    const run = await runOn(target);
    expect(run.results.length, `${target} returned one result per job`).toBe(cases.length);
    const found = new Map<string, TraceOut>();
    cases.forEach((c, n) => {
        const result = run.results[n];
        expect(result, `${target} has a result for ${c.job.id}`).toBeDefined();
        if (result !== undefined) {
            expect(result.status & 0xffff, `${target} traced ${c.job.id}`).toBe(Status.Ok);
            found.set(c.job.id, readTraceOut(result.out));
        }
    });
    return found;
}

function traced(found: Map<string, TraceOut>, id: string): TraceOut {
    const out = found.get(id);
    if (out === undefined) {
        throw new Error(`no trace of ${id}`);
    }
    return out;
}

// Steps the same inputs through the plain exports: for each step, each seat's events for it in
// record order, then each seat's Pad in effect, then step(1) and hash64 (abi-v1.md 11.6).
async function stepped(recipe: Recipe, tape: Tape): Promise<{ hashes: bigint[]; stop: number }> {
    const game = await loadSim(recipe, tape.seed);
    const current = tape.seats.map((): Uint8Array => new Uint8Array(16));
    const hashes: bigint[] = [];
    for (let step = 0; step < tape.steps; step += 1) {
        tape.seats.forEach((seat, n) => {
            for (const event of seat.events.filter((e) => e.step === step)) {
                expect(game.seatEvent(n, event.kind, event.arg) & 0xffff).toBe(Status.Ok);
            }
            const record = seat.pads.find((p) => p.step === step);
            if (record !== undefined) {
                current[n] = record.pad;
            }
        });
        current.forEach((bytes, n) => {
            game.setPad(n, bytes);
        });
        const result = game.step(1);
        const stop = (result >>> 16) & 0xff;
        if ((result & 0xffff) === 1) {
            hashes.push(game.hash64());
        }
        if (stop !== Stop.Completed) {
            return { hashes, stop };
        }
    }
    return { hashes, stop: Stop.Completed };
}

function expectEqualTraces(target: Target, id: string, reference: TraceOut, out: TraceOut): void {
    const at = firstDifference(reference.hashes, out.hashes);
    expect(at, `${id} on ${target} first differs from Node at step ${String(at)}`).toBeNull();
    expect(out.stepsRun, `${id} on ${target}: steps run`).toBe(reference.stepsRun);
    expect(out.stop, `${id} on ${target}: stop`).toBe(reference.stop);
    expect(out.flags, `${id} on ${target}: flags`).toBe(reference.flags);
    expect(out.faultKind, `${id} on ${target}: fault kind`).toBe(reference.faultKind);
    expect(out.faultStep, `${id} on ${target}: fault step`).toBe(reference.faultStep);
    expect(out.faultPhase, `${id} on ${target}: fault phase`).toBe(reference.faultPhase);
    expect(Buffer.from(out.finalHash).toString("hex"), `${id} on ${target}: final hash`).toBe(
        Buffer.from(reference.finalHash).toString("hex"),
    );
}

async function expectEqualOnEveryTarget(ids: readonly string[]): Promise<void> {
    const reference = await outputs("node");
    for (const target of others) {
        const found = await outputs(target);
        for (const id of ids) {
            expectEqualTraces(target, id, traced(reference, id), traced(found, id));
        }
    }
}

const LONG = 1_800_000;

describe("the determinism matrix (P0-5, ABI-8, build-plan.md 6.7)", () => {
    it(
        "runs every target of its tier on the runtime it names",
        async () => {
            const { cases } = await build();
            for (const target of targets) {
                const run = await runOn(target);
                expect(run.target).toBe(target);
                expect(
                    runtimes[target](run.runtime),
                    `${target} ran on ${JSON.stringify(run.runtime)}`,
                ).toBe(true);
                expect(run.results.length).toBe(cases.length);
            }
        },
        LONG,
    );

    it(
        "traces a tape on Node to the hashes stepping the same inputs gives",
        async () => {
            const { cases } = await build();
            const found = await outputs("node");
            for (const id of ["skeleton", "skeleton-win", "stopped", "two-seat"]) {
                const c = cases.find((k) => k.job.id === id);
                if (c === undefined) {
                    throw new Error(`no case ${id}`);
                }
                const straight = await stepped(c.job.recipe, c.tape);
                const out = traced(found, id);
                expect(out.stepsRun, `${id}: steps run`).toBe(straight.hashes.length);
                expect(out.stop, `${id}: stop`).toBe(straight.stop);
                expect(firstDifference(straight.hashes, out.hashes), id).toBeNull();
            }
        },
        LONG,
    );

    it(
        "writes the TraceOut header spec/abi-v1.md 11.6 lays out",
        async () => {
            const found = await outputs("node");
            const skeleton = traced(found, "skeleton");
            expect(skeleton.status).toBe(Status.Ok);
            expect(skeleton.stepsRun).toBeGreaterThan(0);
            expect(skeleton.stepsRun).toBeLessThan(1_200);
            expect([Stop.Outcome, Stop.Ended]).toContain(skeleton.stop);
            const win = traced(found, "skeleton-win");
            expect(win.stepsRun).toBeLessThan(60);
            expect([Stop.Outcome, Stop.Ended]).toContain(win.stop);
            const stopped = traced(found, "stopped");
            expect(stopped.stepsRun).toBe(MODULE_STEPS);
            expect(stopped.stop).toBe(Stop.Completed);
            expect(stopped.flags).toBe(0);
            for (const out of [skeleton, win, stopped]) {
                expect([...out.reserved]).toEqual([0, 0, 0, 0, 0, 0, 0]);
                expect(out.faultKind).toBe(0);
                expect(out.finalHash.some((byte) => byte !== 0)).toBe(true);
            }
            expect(Buffer.from(stopped.finalHash).toString("hex")).not.toBe(
                Buffer.from(skeleton.finalHash).toString("hex"),
            );
        },
        LONG,
    );

    it(
        "gives the P0-3 recipes equal per-step hashes on every target",
        async () => {
            await expectEqualOnEveryTarget(["skeleton", "skeleton-win", "stopped"]);
        },
        LONG,
    );

    it(
        "gives a two-seat tape with a join and a leave mid-round equal hashes on every target",
        async () => {
            const found = await outputs("node");
            const two = traced(found, "two-seat");
            expect(two.stepsRun).toBe(3_000);
            expect(two.stop).toBe(Stop.Completed);
            await expectEqualOnEveryTarget(["two-seat"]);
        },
        LONG,
    );

    it(
        "runs the spike's eight modules without a fault and with equal hashes on every target",
        async () => {
            const found = await outputs("node");
            const plain = traced(found, "stopped");
            for (const path of MODULES) {
                const out = traced(found, `module:${name(path)}`);
                expect(out.stop, `${name(path)} stopped with ${String(out.stop)}`).not.toBe(
                    Stop.Fault,
                );
                expect(out.faultKind, `${name(path)} faulted`).toBe(0);
                expect(out.stepsRun, `${name(path)}: steps run`).toBe(MODULE_STEPS);
                if (STATEFUL.includes(path)) {
                    expect(
                        firstDifference(plain.hashes, out.hashes),
                        `${name(path)}'s state block is hashed`,
                    ).not.toBeNull();
                }
            }
            await expectEqualOnEveryTarget(MODULES.map((path) => `module:${name(path)}`));
        },
        LONG,
    );

    it(
        "gives the libm extreme-argument table equal hashes on every target",
        async () => {
            const found = await outputs("node");
            const table = traced(found, "libm-table");
            expect(table.stop).not.toBe(Stop.Fault);
            expect(table.stepsRun).toBe(8_800);
            await expectEqualOnEveryTarget(["libm-table"]);
        },
        LONG,
    );

    it(
        "keeps a 100,000-step session equal on every target",
        async () => {
            const found = await outputs("node");
            const long = traced(found, "long");
            expect(long.stepsRun).toBe(LONG_STEPS);
            expect(long.stop).toBe(Stop.Completed);
            await expectEqualOnEveryTarget(["long"]);
        },
        LONG,
    );
});

describe("trace's end checks and rejections, the same on every target (abi-v1.md 11, 11.6)", () => {
    it(
        "checks a tape's final hash, and on a wrong one still writes every step's hash",
        async () => {
            const { stopped } = await build();
            const base = await oneSeat(stopped, 600, 11, 51);
            const plain = await trace("node", [job("plain", stopped, base).job]);
            const reference = plain.results[0];
            if (reference === undefined) {
                throw new Error("no reference trace");
            }
            expect(reference.status & 0xffff).toBe(Status.Ok);
            const good = readTraceOut(reference.out);
            const wrong = good.finalHash.slice();
            wrong[0] = (wrong[0] ?? 0) ^ 0xff;
            const jobs = [
                job("final", stopped, { ...base, finalHash: good.finalHash }).job,
                job("wrong-final", stopped, { ...base, finalHash: wrong }).job,
            ];
            for (const target of targets) {
                const run = await trace(target, jobs);
                const [right, bad] = run.results;
                if (right === undefined || bad === undefined) {
                    throw new Error(`${target} returned too few results`);
                }
                expect(right.status & 0xffff, target).toBe(Status.Ok);
                const checked = readTraceOut(right.out);
                expect(checked.flags & 1, `${target}: final hash checked and equal`).toBe(1);
                expect(firstDifference(checked.hashes, good.hashes), target).toBeNull();
                expect(bad.status & 0xffff, target).toBe(Status.TapeFinalHash);
                const unequal = readTraceOut(bad.out);
                expect(unequal.status & 0xffff, target).toBe(Status.TapeFinalHash);
                expect(unequal.flags & 1, target).toBe(0);
                expect(unequal.stepsRun, target).toBe(600);
                expect(firstDifference(unequal.hashes, good.hashes), target).toBeNull();
            }
        },
        LONG,
    );

    it(
        "rejects a malformed tape with the same status on every target",
        async () => {
            const { stopped, twoSeat } = await build();
            const base = await oneSeat(stopped, 120, 7, 61);
            const bytes = encodeTape(base);
            const badMagic = bytes.slice();
            badMagic[0] = 0x58;
            const badVersion = bytes.slice();
            badVersion[4] = 9;
            const otherSeed = encodeTape({ ...base, seed: SEED + 1n });
            const otherRecipe = encodeTape({ ...base, simHash: await simHash(twoSeat) });
            const firstPad = base.seats[0]?.pads[0];
            if (firstPad === undefined) {
                throw new Error("the base tape has no Pad record");
            }
            const repeated = encodeTape({
                ...base,
                seats: [
                    {
                        events: [{ step: 0, kind: Kind.Join, arg: Controller.Pad }],
                        pads: [firstPad, { step: firstPad.step + 1, pad: firstPad.pad }],
                    },
                ],
            });
            const trailing = new Uint8Array(bytes.length + 1);
            trailing.set(bytes);
            const cases: [string, Uint8Array, number][] = [
                ["bad magic", badMagic, Status.TapeBadMagic],
                ["unknown version", badVersion, Status.TapeVersion],
                ["another seed", otherSeed, Status.TapeHeader],
                ["another recipe's sim hash", otherRecipe, Status.TapeSimHash],
                ["a repeated Pad", repeated, Status.TapeNotCanonical],
                ["truncated", bytes.slice(0, bytes.length - 5), Status.TapeTruncated],
                ["trailing bytes", trailing, Status.TapeTrailing],
            ];
            const jobs = cases.map(([id, tape]) => ({
                id,
                recipe: stopped,
                seed: SEED,
                modules: [],
                tape,
            }));
            for (const target of targets) {
                const run = await trace(target, jobs);
                cases.forEach(([id, , status], n) => {
                    expect((run.results[n]?.status ?? -1) & 0xffff, `${id} on ${target}`).toBe(
                        status,
                    );
                });
            }
        },
        LONG,
    );
});
