// `pnpm dev`: the local stack on the O16 ports (build-plan.md O16). Compose runs Postgres 18 on
// 8473, object storage on 8474 and 8475, Mailpit on 8476 and 8477 and the fault proxy on 8478.
// The web app rebuilds on change, apps/server serves it with the api on 8472, and 8470 forwards
// every request there. apps/live runs under `wrangler dev` (workerd) once it exists, on the port
// local.yaml gives live.wishbox. The block has no port left for wrangler's devtools inspector, so
// it keeps wrangler's default port, bound to loopback only.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const host = "127.0.0.1";
const WEB_PORT = 8470;
const SERVER_PORT = 8472;
const live = join(root, "apps/live");

const children: ChildProcess[] = [];
let stopping = false;

function stop(code: number): void {
    if (stopping) {
        return;
    }
    stopping = true;
    for (const child of children) {
        if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
            try {
                process.kill(-child.pid, "SIGTERM");
            } catch (error) {
                // The group can empty between the exit check and the kill.
                if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) {
                    throw error;
                }
            }
        }
    }
    front.close();
    process.exitCode = code;
}

// Each child leads a process group of its own, so stopping it also stops what it started.
function start(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): void {
    const child = spawn(command, args, {
        cwd,
        detached: true,
        env: { ...process.env, ...env },
        stdio: "inherit",
    });
    child.once("exit", (code, signal) => {
        if (!stopping) {
            process.stderr.write(
                `${command} ${args.join(" ")} stopped (${String(code ?? signal)})\n`,
            );
            stop(code === 0 || code === null ? 1 : code);
        }
    });
    children.push(child);
}

// The live Worker's port, from its live.wishbox line in local.yaml.
function livePort(): string {
    const port = /^\s+live\.wishbox:\s*(\d+)/m.exec(
        readFileSync(join(root, "local.yaml"), "utf8"),
    )?.[1];
    if (port === undefined) {
        throw new Error("apps/live has no port: add live.wishbox to local.yaml from the O16 block");
    }
    return port;
}

const front = createServer((req, res) => {
    const upstream = request(
        { host, port: SERVER_PORT, method: req.method, path: req.url, headers: req.headers },
        (answer) => {
            res.writeHead(answer.statusCode ?? 502, answer.headers);
            pipeline(answer, res, (error) => {
                if (error instanceof Error) {
                    upstream.destroy();
                }
            });
        },
    );
    upstream.once("error", (error) => {
        if (res.headersSent) {
            res.destroy(error);
            return;
        }
        res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
        res.end(`the server on ${String(SERVER_PORT)} didn't answer: ${error.message}`);
    });
    req.once("error", () => {
        upstream.destroy();
    });
    req.pipe(upstream);
});

process.once("SIGINT", () => {
    stop(0);
});
process.once("SIGTERM", () => {
    stop(0);
});

const hasLive = existsSync(join(live, "package.json"));
const port = hasLive ? livePort() : undefined;

// A setup step, run to completion in a process group of its own so stop() can end it too.
function run(command: string, args: string[]): Promise<void> {
    return new Promise((done, fail) => {
        const child = spawn(command, args, { cwd: root, detached: true, stdio: "inherit" });
        children.push(child);
        child.once("error", fail);
        child.once("exit", (code, signal) => {
            if (code === 0) {
                done();
            } else {
                fail(new Error(`${command} ${args.join(" ")} stopped (${String(code ?? signal)})`));
            }
        });
    });
}

async function bringUp(): Promise<void> {
    await run("docker", ["compose", "-f", "infra/compose.yaml", "up", "-d", "--wait"]);
    await run("pnpm", ["--dir", "packages/engine", "run", "build"]);
    await run("pnpm", ["--dir", "apps/web", "run", "build"]);
    if (stopping) {
        return;
    }
    start("pnpm", ["run", "build", "--watch", "--emptyOutDir", "false"], join(root, "apps/web"));
    start("node", ["apps/server/src/main.ts"], root, { PORT: String(SERVER_PORT) });
    if (port === undefined) {
        process.stdout.write("apps/live isn't there yet, so wrangler dev isn't running\n");
    } else {
        start(
            "pnpm",
            ["exec", "wrangler", "dev", "--ip", host, "--port", port, "--inspector-ip", host],
            live,
        );
    }
    process.stdout.write(`wishbox web on http://${host}:${String(WEB_PORT)}\n`);
}

// 8470 is bound first, so a taken port is reported before the compose stack and the builds run.
front.once("error", (error) => {
    process.stderr.write(
        `wishbox web can't listen on ${host}:${String(WEB_PORT)}: ${error.message}\n`,
    );
    stop(1);
});
front.listen(WEB_PORT, host, () => {
    bringUp().catch((error: unknown) => {
        if (!stopping) {
            process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
            stop(1);
        }
    });
});
