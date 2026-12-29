// `pnpm dev`: the local stack on the O16 ports (build-plan.md O16). Compose runs Postgres 18 on
// 8473, object storage on 8474 and 8475, Mailpit on 8476 and 8477 and the fault proxy on 8478. The
// web app rebuilds on change and is served on 8470, which forwards /api to the server on 8472, and
// apps/live runs under `wrangler dev` (workerd) once LIV-3 has created it.

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const host = "127.0.0.1";
const WEB_PORT = 8470;
const SERVER_PORT = 8472;
const dist = join(root, "apps/web/dist");
const live = join(root, "apps/live");

const types: Readonly<Record<string, string>> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
    ".png": "image/png",
};

const children: ChildProcess[] = [];
let stopping = false;

function stop(code: number): void {
    if (stopping) {
        return;
    }
    stopping = true;
    for (const child of children) {
        if (child.exitCode === null) {
            child.kill("SIGTERM");
        }
    }
    front.close();
    process.exitCode = code;
}

function start(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): void {
    const child = spawn(command, args, {
        cwd,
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

function forward(req: IncomingMessage, res: ServerResponse): void {
    const upstream = request(
        {
            host,
            port: SERVER_PORT,
            method: req.method,
            path: req.url,
            headers: req.headers,
        },
        (answer) => {
            res.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.pipe(res);
        },
    );
    upstream.once("error", (error) => {
        res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
        res.end(`the server on ${String(SERVER_PORT)} didn't answer: ${error.message}`);
    });
    req.pipe(upstream);
}

async function serveFile(res: ServerResponse, url: string): Promise<void> {
    const path = url.split("?")[0] ?? "/";
    const file = normalize(join(dist, path === "/" ? "/index.html" : path));
    if (!file.startsWith(dist)) {
        res.writeHead(404).end();
        return;
    }
    try {
        const data = await readFile(file);
        res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
        res.end(data);
    } catch {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end(`no ${path} in apps/web/dist yet`);
    }
}

const front = createServer((req, res) => {
    const url = req.url ?? "/";
    if (url.startsWith("/api/")) {
        forward(req, res);
        return;
    }
    serveFile(res, url).catch((error: unknown) => {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end(String(error));
    });
});

process.once("SIGINT", () => {
    stop(0);
});
process.once("SIGTERM", () => {
    stop(0);
});

execFileSync("docker", ["compose", "-f", "infra/compose.yaml", "up", "-d", "--wait"], {
    cwd: root,
    stdio: "inherit",
});
execFileSync("pnpm", ["--dir", "packages/engine", "run", "build"], { cwd: root, stdio: "inherit" });
execFileSync("pnpm", ["--dir", "apps/web", "exec", "vite", "build"], {
    cwd: root,
    stdio: "inherit",
});

start(
    "pnpm",
    ["exec", "vite", "build", "--watch", "--emptyOutDir", "false"],
    join(root, "apps/web"),
);
start("node", ["apps/server/src/main.ts"], root, { PORT: String(SERVER_PORT) });
if (existsSync(join(live, "package.json"))) {
    start("pnpm", ["exec", "wrangler", "dev", "--ip", host], live);
} else {
    process.stdout.write("apps/live isn't there yet (LIV-3), so wrangler dev isn't running\n");
}
front.listen(WEB_PORT, host, () => {
    process.stdout.write(`wishbox web on http://${host}:${String(WEB_PORT)}\n`);
});
