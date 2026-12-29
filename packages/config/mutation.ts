import { spawnSync } from "node:child_process";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { chunks, shardChunks, shardOf } from "./mutation-chunks.ts";

// `node packages/config/mutation.ts [--incremental]`: the TypeScript mutation run, chunk by chunk.
// With WISHBOX_SHARD=k/n it runs shard k's chunks only, as one of n parallel CI jobs; unset, it
// runs every chunk. Each chunk keeps its own incremental record, so the shards never share one.
const root = fileURLToPath(new URL("../..", import.meta.url));
const shard = shardOf(process.env["WISHBOX_SHARD"]);
const picked = shard === null ? chunks(root) : shardChunks(root, shard.k, shard.n);
const passed = process.argv.slice(2);
const config = (dir: string): string =>
    relative(join(root, dir), join(root, "packages/config/stryker-shard.config.js"));

function run(dir: string, command: string[], env: Record<string, string>): boolean {
    const [program = "", ...args] = command;
    const r = spawnSync(program, args, {
        cwd: join(root, dir),
        stdio: "inherit",
        env: { ...process.env, ...env },
    });
    return r.status === 0;
}

const built = new Set<string>();
const failed: string[] = [];
for (const chunk of picked) {
    const { dir, build, env = {} } = chunk.pkg;
    process.stderr.write(`mutation: ${chunk.id} (${dir}: ${chunk.mutate.join(" ")})\n`);
    if (build !== undefined && !built.has(dir)) {
        built.add(dir);
        if (!run(dir, build, {})) {
            failed.push(`${dir} build`);
            continue;
        }
    }
    const ok = run(dir, ["pnpm", "exec", "stryker", "run", config(dir), ...passed], {
        ...env,
        WISHBOX_MUTATION_CHUNK: chunk.id,
    });
    if (!ok) {
        failed.push(chunk.id);
    }
}
const scope = shard === null ? "every chunk" : `shard ${String(shard.k)} of ${String(shard.n)}`;
const ran = picked.map((c) => c.id).join(", ") || "no chunks";
process.stderr.write(
    failed.length === 0
        ? `mutation: ${scope} passed (${ran})\n`
        : `mutation: ${scope} failed in ${failed.join(", ")}\n`,
);
process.exitCode = failed.length === 0 ? 0 : 1;
