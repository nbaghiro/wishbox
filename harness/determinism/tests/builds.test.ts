import { spawnSync } from "node:child_process";
import {
    copyFileSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadReview, loadSim, Schema } from "@wishbox/engine";
import type { Recipe } from "@wishbox/spec";
import { readTraceOut, type TraceOut } from "@wishbox/trace-compare";
import { afterAll, describe, expect, it } from "vitest";
import { traceNative, type Arch } from "../src/native.ts";
import { Controller, encodeTape, hexBytes, Kind, padRun } from "./tape.ts";

// A7 and E9 (build-plan.md section 2): schema types are never cfg-gated, so a recipe encoded in
// one build configuration decodes in every other with equal hashes. The configurations are the
// engine's four features (sim, review, render, schema), none and all of them, native and wasm.
// schema.wasm is the one wasm build that encodes, sim.wasm and review.wasm decode, and
// render.wasm takes frames, never recipes. Natively every configuration of `wbx` encodes and
// decodes through `wbx replay`, whose trace refuses a tape whose simHash isn't the one its own
// encoder wrote into the binary, so a passing replay means that configuration's simHash equals
// schema.wasm's.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const SEED = 7n;
const STEPS = 240;

const native: readonly (readonly string[])[] = [
    [],
    ["engine/sim"],
    ["engine/review"],
    ["engine/render"],
    ["engine/schema"],
    ["engine/sim", "engine/review", "engine/render", "engine/schema"],
];

const host: Arch = process.arch === "arm64" ? "aarch64" : "x86_64";
const scratch = mkdtempSync(join(tmpdir(), "wishbox-builds-"));

afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
});

function corpus(): { id: string; recipe: Recipe }[] {
    const dir = join(root, "harness/corpus/recipes");
    return readdirSync(dir)
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => ({
            id: name.slice(0, -".json".length),
            recipe: JSON.parse(readFileSync(join(dir, name), "utf8")) as Recipe,
        }));
}

// E9: "make it 3D" is ops on the space, the hero's body mode and the camera.
function madeThreeD(skeleton: Recipe): Promise<Recipe> {
    return Schema.apply(skeleton, [
        { op: "set", path: ["spaces", { id: "yard" }, "kind"], value: "heightfield" },
        { op: "set", path: ["things", { id: "box" }, "body", "mode"], value: "char3d" },
        { op: "set", path: ["view", "camera", "kind"], value: "follow3d" },
    ]);
}

async function tapeFor(recipe: Recipe): Promise<Uint8Array> {
    return encodeTape({
        simHash: hexBytes((await Schema.hash(recipe)).sim),
        seed: SEED,
        steps: STEPS,
        seats: [
            {
                events: [{ step: 0, kind: Kind.Join, arg: Controller.Pad }],
                pads: padRun(5, 0, STEPS, 7),
            },
        ],
    });
}

const built = new Map<string, string>();

// `wbx` built in the release profile with the engine features given.
function wbx(features: readonly string[]): string {
    const name = features.length === 0 ? "none" : features.join("+").replaceAll("engine/", "");
    const found = built.get(name);
    if (found !== undefined) {
        return found;
    }
    const target = join(root, "target", "builds");
    const cargo = spawnSync(
        "cargo",
        [
            "build",
            "--release",
            "--locked",
            "--manifest-path",
            join(root, "crates/cli/Cargo.toml"),
            "--target-dir",
            target,
            ...(features.length === 0 ? [] : ["--features", features.join(",")]),
        ],
        { cwd: root, encoding: "utf8", timeout: 1_800_000 },
    );
    expect(cargo.error).toBeUndefined();
    expect(cargo.status, `wbx with ${name}: ${cargo.stderr}`).toBe(0);
    const exe = join(scratch, `wbx-${name}`);
    copyFileSync(join(target, "release", "wbx"), exe);
    built.set(name, exe);
    return exe;
}

// The per-step hashes `wbx replay` prints, one `<step> <hex>` line each.
function replayed(exe: string, id: string, recipe: Recipe, tape: Uint8Array): bigint[] {
    const recipePath = join(scratch, `${id}.json`);
    const tapePath = join(scratch, `${id}.tape`);
    writeFileSync(recipePath, JSON.stringify(recipe));
    writeFileSync(tapePath, tape);
    const run = spawnSync(exe, ["replay", recipePath, tapePath], {
        cwd: root,
        encoding: "utf8",
        timeout: 600_000,
    });
    expect(run.error).toBeUndefined();
    expect(run.status, `${exe} replay ${id}: ${run.stderr}`).toBe(0);
    return run.stdout
        .split("\n")
        .filter((line) => line.length > 0)
        .map((line, n) => {
            const [step, hex] = line.split(" ");
            expect(step, `${id} line ${String(n)}`).toBe(String(n));
            return BigInt(`0x${hex ?? ""}`);
        });
}

function traced(label: string, status: number, out: Uint8Array): TraceOut {
    expect(status & 0xffff, `${label} traced`).toBe(0);
    return readTraceOut(out);
}

// Encodes the recipe in every configuration that encodes and decodes it in every one that
// decodes, and checks every per-step hash against sim.wasm's.
async function everyBuild(id: string, recipe: Recipe): Promise<void> {
    const tape = await tapeFor(recipe);
    const sim = await loadSim(recipe, SEED);
    const first = sim.trace(tape);
    const reference = traced(`${id} in sim.wasm`, first.status, first.out);
    expect(reference.hashes.length, `${id} ran no step`).toBeGreaterThan(0);

    const review = await loadReview(recipe, SEED);
    const second = review.trace(tape);
    expect(traced(`${id} in review.wasm`, second.status, second.out)).toEqual(reference);

    const run = await traceNative(host, [{ id, recipe, seed: SEED, tape }]);
    const result = run.results[0];
    expect(result, `the native host returned no result for ${id}`).toBeDefined();
    if (result !== undefined) {
        expect(traced(`${id} natively`, result.status, result.out)).toEqual(reference);
    }

    for (const features of native) {
        expect(
            replayed(wbx(features), id, recipe, tape),
            `${id} through wbx with [${features.join(", ")}]`,
        ).toEqual(reference.hashes);
    }
}

describe("every build configuration (A7, E9)", () => {
    it("encodes every corpus recipe in each build configuration and decodes it in every other with equal hashes", async () => {
        const recipes = corpus();
        expect(recipes.length).toBeGreaterThan(0);
        for (const { id, recipe } of recipes) {
            await everyBuild(id, recipe);
        }
    }, 3_600_000);

    it("gives a heightfield, char3d and follow3d recipe equal hashes in every build configuration", async () => {
        const skeleton = corpus().find((c) => c.id === "skeleton");
        if (skeleton === undefined) {
            throw new Error("the corpus has no skeleton recipe");
        }
        const threeD = await madeThreeD(skeleton.recipe);
        expect((await Schema.validate(threeD)).length, "the 3D recipe validates").toBe(0);
        expect((await Schema.hash(threeD)).sim).not.toBe((await Schema.hash(skeleton.recipe)).sim);
        await everyBuild("skeleton-3d", threeD);
    }, 3_600_000);
});
