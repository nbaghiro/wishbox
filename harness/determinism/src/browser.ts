// The browser runners: a Vite server hands src/page.ts the jobs and takes back the results, and
// Playwright opens it in Chromium, Firefox or WebKit.

import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit, type BrowserType } from "playwright";
import { createServer, type Plugin } from "vite";
import type { TraceJob, TraceResult } from "./index.ts";
import type { PageJob, PageRun } from "./page.ts";

const here = dirname(fileURLToPath(import.meta.url));

interface Served {
    readonly url: string;
    readonly run: Promise<{ runtime: string; results: TraceResult[] }>;
    fail(error: Error): void;
    close(): Promise<void>;
}

function body(request: IncomingMessage): Promise<string> {
    return new Promise((done, failed) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
            done(Buffer.concat(chunks).toString("utf8"));
        });
        request.on("error", failed);
    });
}

// Serves the page for `jobs` on 127.0.0.1, from the first free port at or after 8480.
async function serve(jobs: readonly TraceJob[]): Promise<Served> {
    const host = "127.0.0.1";
    const payload = JSON.stringify(
        jobs.map((job): PageJob => ({
            recipe: job.recipe,
            seed: job.seed.toString(),
            tape: Buffer.from(job.tape).toString("base64"),
        })),
    );
    let settle: { done: (run: PageRun) => void; fail: (error: Error) => void } | undefined;
    const posted = new Promise<PageRun>((done, fail) => {
        settle = { done, fail };
    });
    const plugin: Plugin = {
        name: "wishbox-trace-jobs",
        configureServer(server) {
            server.middlewares.use("/jobs", (_: IncomingMessage, response: ServerResponse) => {
                response.setHeader("content-type", "application/json");
                response.end(payload);
            });
            server.middlewares.use(
                "/results",
                (request: IncomingMessage, response: ServerResponse) => {
                    body(request)
                        .then((text) => {
                            settle?.done(JSON.parse(text) as PageRun);
                            response.end();
                        })
                        .catch((e: unknown) => {
                            settle?.fail(new Error(`reading the results failed: ${String(e)}`));
                        });
                },
            );
        },
    };
    const server = await createServer({
        root: resolve(here, ".."),
        configFile: false,
        clearScreen: false,
        logLevel: "error",
        server: { host, port: 8480 },
        plugins: [plugin],
    });
    await server.listen();
    const address = server.httpServer?.address();
    if (address === null || address === undefined || typeof address === "string") {
        await server.close();
        throw new Error("the page server has no port");
    }
    const run = posted.then((page) => {
        if (page.error !== undefined) {
            throw new Error(`the page failed: ${page.error}`);
        }
        return {
            runtime: page.runtime,
            results: page.results.map((r): TraceResult => ({
                status: r.status,
                out: new Uint8Array(Buffer.from(r.out, "base64")),
            })),
        };
    });
    return {
        url: `http://${host}:${String(address.port)}/`,
        run,
        fail: (error) => settle?.fail(error),
        close: () => server.close(),
    };
}

export type BrowserName = "chromium" | "firefox" | "webkit";

const engines: Record<BrowserName, BrowserType> = { chromium, firefox, webkit };

export async function traceInBrowser(
    name: BrowserName,
    jobs: readonly TraceJob[],
): Promise<{ runtime: string; results: TraceResult[] }> {
    const served = await serve(jobs);
    const browser = await engines[name].launch();
    try {
        const page = await browser.newPage();
        page.on("pageerror", (error) => {
            served.fail(error);
        });
        const [, run] = await Promise.all([page.goto(served.url), served.run]);
        return run;
    } finally {
        await browser.close();
        await served.close();
    }
}
