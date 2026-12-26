// `wbx corpus --compare-wasm` runs this: the per-step hashes of a recipe through sim.wasm, one
// decimal u64 a line, with every seat joined, until the round stops or the step limit.

import { readFileSync } from "node:fs";
import type { Recipe } from "@wishbox/spec";
import { loadSim } from "./src/index.ts";

const [path, seed, limit] = process.argv.slice(2);
if (path === undefined || seed === undefined || limit === undefined) {
    throw new Error("usage: node compare.ts <recipe.json> <seed> <steps>");
}
const game = await loadSim(JSON.parse(readFileSync(path, "utf8")) as Recipe, BigInt(seed));
for (let seat = 0; seat < game.seatCapacity(); seat += 1) {
    game.seatEvent(seat, 1, 0);
}
const lines: string[] = [];
for (let n = 0; n < Number(limit); n += 1) {
    const result = game.step(1);
    if ((result & 0xffff) === 0) {
        break;
    }
    lines.push(game.hash64().toString());
    if (result >>> 16 !== 0) {
        break;
    }
}
process.stdout.write(lines.map((l) => `${l}\n`).join(""));
