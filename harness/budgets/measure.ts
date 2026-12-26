// Prints the P0-6 report's size rows: each line's measurement and its ceiling at plus 10%.
// Run after the @wishbox/engine build, with the first-load bytes the first-load flow annotates.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, "../../packages/engine/dist");
const carriedSimBuilds = 2;

function gzipped(build: string): number {
    const bytes = readFileSync(join(dist, `${build}.wasm`));
    return gzipSync(bytes, { level: constants.Z_BEST_COMPRESSION }).length;
}

const firstLoad = Number(process.argv[2]);
if (!Number.isInteger(firstLoad) || firstLoad <= 0) {
    throw new Error("pass the first-load bytes from the first-load flow's annotation");
}

const measured: [string, number][] = [
    ["sim_wasm", gzipped("sim")],
    ["review_wasm", gzipped("review")],
    ["render_wasm", gzipped("render")],
    ["schema_wasm", gzipped("schema")],
    ["first_load_tier3", firstLoad],
    ["live_worker_bundle", carriedSimBuilds * gzipped("sim")],
];

const format = (n: number): string => n.toLocaleString("en-US");
const rows = measured.map(
    ([name, bytes]) => `| \`${name}\` | ${format(bytes)} | ${format(Math.ceil(bytes * 1.1))} |`,
);
process.stdout.write(
    ["| Line | Measured | Ceiling |", "|---|---:|---:|", ...rows].join("\n") + "\n",
);
