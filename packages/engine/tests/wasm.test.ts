import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Recipe } from "@wishbox/spec";
import { describe, expect, it } from "vitest";
import { loadSim, provideBuild, type Game } from "../src/index.ts";

// provideBuild hands the loader a build's wasm in place of fetching it, as workerd needs
// (live-play.md 6.3). It replaces the build for the whole module, so it has a file to itself.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

function recipe(name: string): Recipe {
    return JSON.parse(
        readFileSync(join(root, "harness/corpus/recipes", `${name}.json`), "utf8"),
    ) as Recipe;
}

function dist(build: string): Uint8Array<ArrayBuffer> {
    return new Uint8Array(readFileSync(join(here, "../dist", `${build}.wasm`)));
}

const SEED = 7n;

function run(game: Game): bigint[] {
    expect(game.seatEvent(0, 1, 0) & 0xffff).toBe(0);
    return Array.from({ length: 30 }, () => {
        expect(game.step(1) & 0xffff).toBe(1);
        return game.hash64();
    });
}

describe("provideBuild (P0-5, workerd)", () => {
    it("loads the game from the bytes or module it was given, in place of dist", async () => {
        const fetched = run(await loadSim(recipe("skeleton"), SEED));

        provideBuild("sim", dist("render"));
        await expect(loadSim(recipe("skeleton"), SEED)).rejects.toThrow("prepare");

        provideBuild("sim", dist("sim"));
        expect(run(await loadSim(recipe("skeleton"), SEED))).toEqual(fetched);

        provideBuild("sim", dist("render"));
        provideBuild("sim", new WebAssembly.Module(dist("sim")));
        expect(run(await loadSim(recipe("skeleton"), SEED))).toEqual(fetched);
    });
});
