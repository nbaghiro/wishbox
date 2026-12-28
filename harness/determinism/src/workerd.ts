// The workerd runner (live-play.md 6.3): bundles src/worker.ts with the engine, starts workerd
// with sim.wasm and schema.wasm as wasm modules, and posts it the jobs. The pnpm script
// that runs the matrix puts workerd on PATH.

import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import {
    fromPageRun,
    toPageJobs,
    type PageRun,
    type TraceJob,
    type TraceResult,
} from "@wishbox/trace-compare";
import type { serve } from "./worker.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const builds: readonly (keyof Parameters<typeof serve>[1])[] = ["sim", "schema"];

// The Worker's main module: workerd hands over wasm only as imported modules, so this imports
// each build and passes them to `serve`.
const entry = `${builds.map((b) => `import ${b} from "./${b}.wasm";`).join("\n")}
import { serve } from "./worker.js";
export default { fetch: (request) => serve(request, { ${builds.join(", ")} }) };
`;

function config(port: number): string {
    const wasm = builds.map((b) => `(name = "${b}.wasm", wasm = embed "${b}.wasm")`).join(", ");
    return `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
    services = [(name = "main", worker = .trace)],
    sockets = [(name = "http", address = "127.0.0.1:${String(port)}", http = (), service = "main")],
);
const trace :Workerd.Worker = (
    modules = [
        (name = "entry.js", esModule = embed "entry.js"),
        (name = "worker.js", esModule = embed "worker.js"),
        ${wasm},
    ],
    compatibilityDate = "2026-12-01",
);
`;
}

async function bundle(dir: string): Promise<void> {
    await build({
        configFile: false,
        logLevel: "error",
        root: here,
        ssr: { noExternal: true, target: "webworker" },
        build: {
            ssr: join(here, "worker.ts"),
            outDir: dir,
            emptyOutDir: false,
            minify: false,
            target: "esnext",
            rolldownOptions: {
                output: { format: "es", entryFileNames: "worker.js", codeSplitting: false },
            },
        },
    });
    for (const b of builds) {
        copyFileSync(join(root, `packages/engine/dist/${b}.wasm`), join(dir, `${b}.wasm`));
    }
    writeFileSync(join(dir, "entry.js"), entry);
}

function freePort(): Promise<number> {
    return new Promise((done, failed) => {
        const probe = createServer();
        probe.on("error", failed);
        probe.listen(0, "127.0.0.1", () => {
            const address = probe.address();
            probe.close(() => {
                if (address === null || typeof address === "string") {
                    failed(new Error("the port probe has no port"));
                } else {
                    done(address.port);
                }
            });
        });
    });
}

// Posts the jobs once workerd listens, retrying the connection until it does.
async function post(url: string, body: string, exited: Promise<string>): Promise<PageRun> {
    const deadline = Date.now() + 60_000;
    let ended: string | undefined;
    for (;;) {
        if (ended !== undefined) {
            throw new Error(`workerd exited:\n${ended}`);
        }
        try {
            const response = await fetch(url, { method: "POST", body });
            if (!response.ok) {
                throw new Error(
                    `workerd answered ${String(response.status)}: ${await response.text()}`,
                );
            }
            return (await response.json()) as PageRun;
        } catch (e) {
            if (!(e instanceof TypeError) || Date.now() > deadline) {
                throw e;
            }
        }
        ended = await Promise.race([
            exited,
            new Promise<undefined>((done) => setTimeout(done, 200)),
        ]);
    }
}

export async function traceInWorkerd(
    jobs: readonly TraceJob[],
): Promise<{ runtime: string; results: TraceResult[] }> {
    const dir = mkdtempSync(join(tmpdir(), "wishbox-workerd-"));
    try {
        await bundle(dir);
        const port = await freePort();
        writeFileSync(join(dir, "config.capnp"), config(port));
        // workerd's bin is a Node launcher for the platform binary, so the runner starts it in its
        // own process group and stops the whole group.
        const child = spawn("workerd", ["serve", join(dir, "config.capnp")], {
            stdio: ["ignore", "pipe", "pipe"],
            detached: true,
        });
        let log = "";
        child.stdout.on("data", (chunk: Buffer) => (log += chunk.toString("utf8")));
        child.stderr.on("data", (chunk: Buffer) => (log += chunk.toString("utf8")));
        const exited = new Promise<string>((done) => {
            child.on("exit", () => {
                done(log);
            });
            child.on("error", (e) => {
                done(`${log}${String(e)}`);
            });
        });
        try {
            const page = await post(
                `http://127.0.0.1:${String(port)}/`,
                JSON.stringify(toPageJobs(jobs)),
                exited,
            );
            return fromPageRun(page, "the worker");
        } finally {
            if (child.pid !== undefined && child.exitCode === null) {
                process.kill(-child.pid, "SIGKILL");
            }
            await exited;
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
