// Runs the bench inside headless Chrome over the DevTools protocol, optionally with the CPU
// throttled, which stands in for every tier until the devices arrive (build-plan.md 4.1). The
// spike's own files are served from a local server with their types stripped, so the page
// runs the same code Node runs.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const SRC = new URL("./", import.meta.url);

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function serve(): Promise<{ server: Server; port: number }> {
    const server = createServer((req, res) => {
        const url = req.url ?? "/";
        const name = /^\/src\/([a-z0-9]+)\.ts$/.exec(url)?.[1];
        if (name === undefined) {
            res.writeHead(200, { "content-type": "text/html" });
            res.end("<!doctype html><title>P0-9</title>");
            return;
        }
        try {
            const code = readFileSync(new URL(`${name}.ts`, SRC), "utf8");
            res.writeHead(200, { "content-type": "text/javascript" });
            res.end(stripTypeScriptTypes(code, { mode: "strip" }));
        } catch {
            res.writeHead(404);
            res.end();
        }
    });
    return new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            const a = server.address();
            resolve({ server, port: typeof a === "object" && a !== null ? a.port : 0 });
        });
    });
}

interface Reply {
    id?: number;
    result?: { result?: { value?: unknown }; exceptionDetails?: { text?: string } };
    error?: { message?: string };
}

class Session {
    private next = 1;
    private readonly waiting = new Map<number, (r: Reply) => void>();
    private readonly ws: WebSocket;

    constructor(ws: WebSocket) {
        this.ws = ws;
        ws.addEventListener("message", (ev: MessageEvent) => {
            const data: unknown = ev.data;
            if (typeof data !== "string") {
                return;
            }
            const msg = JSON.parse(data) as Reply;
            if (msg.id !== undefined) {
                this.waiting.get(msg.id)?.(msg);
                this.waiting.delete(msg.id);
            }
        });
    }

    send(method: string, params: Record<string, unknown> = {}): Promise<Reply> {
        const id = this.next;
        this.next += 1;
        return new Promise((resolve) => {
            this.waiting.set(id, resolve);
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }
}

async function pageSocket(port: number): Promise<string> {
    for (let i = 0; i < 100; i++) {
        try {
            const r = await fetch(`http://127.0.0.1:${String(port)}/json/list`);
            const list = (await r.json()) as { type?: string; webSocketDebuggerUrl?: string }[];
            const page = list.find((t) => t.type === "page");
            if (page?.webSocketDebuggerUrl !== undefined) {
                return page.webSocketDebuggerUrl;
            }
        } catch {
            await sleep(100);
            continue;
        }
        await sleep(100);
    }
    throw new Error("no page target");
}

async function debugPort(dir: string): Promise<number> {
    for (let i = 0; i < 100; i++) {
        try {
            const first = readFileSync(join(dir, "DevToolsActivePort"), "utf8").split("\n")[0];
            return Number(first);
        } catch {
            await sleep(100);
        }
    }
    throw new Error("Chrome did not start");
}

export interface ChromeRun {
    version: string;
    rate: number;
    json: string;
}

// `expression` must evaluate to a promise of a JSON string.
export async function inChrome(rate: number, expression: string): Promise<ChromeRun> {
    const { server, port } = await serve();
    const dir = mkdtempSync(join(tmpdir(), "p0-9-chrome-"));
    const chrome = spawn(
        CHROME,
        [
            "--headless",
            "--remote-debugging-port=0",
            `--user-data-dir=${dir}`,
            "--enable-precise-memory-info",
            "--no-first-run",
            "--no-default-browser-check",
            `http://127.0.0.1:${String(port)}/`,
        ],
        { stdio: "ignore" },
    );
    try {
        const ws = new WebSocket(await pageSocket(await debugPort(dir)));
        await new Promise((resolve) => {
            ws.addEventListener("open", resolve, { once: true });
        });
        const s = new Session(ws);
        const origin = `http://127.0.0.1:${String(port)}`;
        for (let i = 0; i < 100; i++) {
            const at = await s.send("Runtime.evaluate", {
                expression: "location.origin + ' ' + document.readyState",
                returnByValue: true,
            });
            if (at.result?.result?.value === `${origin} complete`) {
                break;
            }
            await sleep(100);
        }
        const v = await s.send("Runtime.evaluate", {
            expression: "navigator.userAgent",
            returnByValue: true,
        });
        await s.send("Emulation.setCPUThrottlingRate", { rate });
        const r = await s.send("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true,
        });
        ws.close();
        const value = r.result?.result?.value;
        if (typeof value !== "string") {
            throw new Error(r.result?.exceptionDetails?.text ?? r.error?.message ?? "no result");
        }
        const ua = v.result?.result?.value;
        return { version: typeof ua === "string" ? ua : "unknown", rate, json: value };
    } finally {
        chrome.kill();
        server.close();
        await sleep(300);
        rmSync(dir, { recursive: true, force: true });
    }
}
