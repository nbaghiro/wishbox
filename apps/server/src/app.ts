// The HTTP handler: POST /api/review through the engine pool, and the web app's static files.

import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize } from "node:path";
import { EnginePool } from "@wishbox/engine";
import { isReviewRequest, type ApiError, type ReviewResponse } from "@wishbox/protocol";
import type { Recipe } from "@wishbox/spec";

interface AppDeps {
    readonly pool: EnginePool;
    readonly web: string;
}

const MAX_BODY = 1 << 20;
const CLAIM = 1;

const types: Readonly<Record<string, string>> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".wasm": "application/wasm",
    ".ts": "text/javascript",
};

// The review settings spec/abi-v1.md 12.2 fixes, with every seat a planner seat.
function reviewConfig(seed: bigint, seats: number): Uint8Array {
    const bytes = new Uint8Array(72 + 8);
    const view = new DataView(bytes.buffer);
    bytes.set([0x57, 0x42, 0x43, 0x46], 0);
    view.setUint16(4, 1, true);
    view.setUint8(6, seats);
    view.setBigUint64(8, 1_000_000n, true);
    view.setUint16(16, 1, true);
    view.setUint32(20, 1, true);
    view.setUint32(24, 1, true);
    view.setUint32(28, 4096, true);
    view.setUint32(32, 65_536, true);
    for (let seat = 0; seat < seats; seat += 1) {
        view.setUint16(42 + 4 * seat, 1, true);
    }
    view.setBigUint64(72, seed, true);
    return bytes;
}

// The class byte of each Claim record in a ReviewOut (spec/abi-v1.md 12.4).
function claims(out: Uint8Array): number[] {
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const count = view.getUint32(8, true);
    const found: number[] = [];
    let at = 32;
    for (let n = 0; n < count && at + 8 <= out.length; n += 1) {
        const length = view.getUint32(at + 4, true);
        if (view.getUint16(at, true) === CLAIM) {
            found.push(out[at + 11] ?? 0);
        }
        at += 8 + Math.ceil(length / 8) * 8;
    }
    return found;
}

function send(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
}

function fail(res: ServerResponse, status: number, code: string, message: string): void {
    const error: ApiError = { code, message };
    send(res, status, error);
}

async function body(req: IncomingMessage): Promise<string | undefined> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
        const buffer = Buffer.from(chunk as Uint8Array);
        size += buffer.length;
        if (size > MAX_BODY) {
            return undefined;
        }
        chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
}

async function review(req: IncomingMessage, res: ServerResponse, pool: EnginePool): Promise<void> {
    const text = await body(req);
    if (text === undefined) {
        fail(res, 413, "too-large", "the request body is over 1 MiB");
        return;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        fail(res, 400, "bad-json", "the request body isn't JSON");
        return;
    }
    if (!isReviewRequest(parsed)) {
        fail(res, 400, "bad-request", "a review takes a recipe and a decimal seed");
        return;
    }
    const recipe = parsed.recipe as Recipe;
    const seed = BigInt(parsed.seed);
    const players = recipe["players"] as { seats?: unknown[] } | undefined;
    const seats = Math.max(1, players?.seats?.length ?? 1);
    const out = await pool.review({ recipe, seed, config: reviewConfig(seed, seats) });
    const answer: ReviewResponse = { claims: claims(out) };
    send(res, 200, answer);
}

async function serveFile(res: ServerResponse, web: string, url: string): Promise<void> {
    const path = url === "/" ? "/index.html" : (url.split("?")[0] ?? "/");
    const file = normalize(join(web, path));
    if (!file.startsWith(web)) {
        fail(res, 404, "not-found", "no such file");
        return;
    }
    try {
        const data = await readFile(file);
        res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
        res.end(data);
    } catch {
        fail(res, 404, "not-found", "no such file");
    }
}

function handler(deps: AppDeps): (req: IncomingMessage, res: ServerResponse) => void {
    return (req, res) => {
        const url = req.url ?? "/";
        const work =
            req.method === "POST" && url === "/api/review"
                ? review(req, res, deps.pool)
                : serveFile(res, deps.web, url);
        work.catch((error: unknown) => {
            fail(res, 500, "internal", String(error));
        });
    };
}

export interface Running {
    readonly port: number;
    close(): Promise<void>;
}

// Starts the server with its own engine pool; port 0 picks a free one.
export async function serve(port: number, web: string, workers: number): Promise<Running> {
    const pool = new EnginePool(workers);
    const server: Server = createServer(handler({ pool, web }));
    await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
    return {
        port: (server.address() as AddressInfo).port,
        async close() {
            await new Promise((done) => server.close(done));
            await pool.close();
        },
    };
}
