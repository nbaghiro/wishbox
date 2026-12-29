import { fileURLToPath } from "node:url";
import { chunks } from "./mutation-chunks.ts";
import cli from "./stryker-cli.config.js";
import base from "./stryker.config.js";

// One chunk of the TypeScript mutation run (mutation-chunks.ts), named by WISHBOX_MUTATION_CHUNK
// and run from its package folder. Thresholds, reporters and runners are the shared configs'.
const root = fileURLToPath(new URL("../..", import.meta.url));
const id = process.env["WISHBOX_MUTATION_CHUNK"] ?? "";
const chunk = chunks(root).find((c) => c.id === id);
if (chunk === undefined) {
    throw new Error(`WISHBOX_MUTATION_CHUNK names no chunk in mutation-chunks.ts: "${id}"`);
}
const shared = chunk.runner === "command" ? cli : base;

export default {
    ...shared,
    mutate: chunk.mutate,
    jsonReporter: { fileName: `reports/mutation/${id}.mutation.json` },
    incrementalFile: `reports/mutation/${id}.incremental.json`,
};
