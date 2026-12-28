// The job and result format of the runners outside Node and the native host: the browsers,
// workerd and the WebView apps get the jobs as JSON, trace each on a fresh sim.wasm instance and
// send the results back.

import { loadSim } from "@wishbox/engine";
import type { Recipe } from "@wishbox/spec";
import type { TraceJob, TraceResult } from "./index.ts";

export interface PageJob {
    readonly recipe: Recipe;
    readonly seed: string;
    readonly tape: string;
}

export interface PageRun {
    readonly runtime: string;
    readonly results: readonly {
        readonly status: number;
        readonly out: string;
        readonly groups: string;
    }[];
    readonly error?: string;
}

function toBase64(bytes: Uint8Array): string {
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    }
    return btoa(text);
}

function fromBase64(text: string): Uint8Array {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

async function traceEach(jobs: readonly PageJob[], runtime: string): Promise<PageRun> {
    const results = [];
    for (const job of jobs) {
        const game = await loadSim(job.recipe, BigInt(job.seed));
        const { status, out } = game.trace(fromBase64(job.tape));
        results.push({ status, out: toBase64(out), groups: toBase64(game.hashGroups()) });
    }
    return { runtime, results };
}

// A failure comes back as the run's error rather than a throw, so the runner always gets an
// answer.
export function traceJobs(jobs: readonly PageJob[], runtime: string): Promise<PageRun> {
    return traceEach(jobs, runtime).catch((e: unknown): PageRun => ({
        runtime,
        results: [],
        error: String(e),
    }));
}

export function toPageJobs(jobs: readonly TraceJob[]): PageJob[] {
    return jobs.map((job) => ({
        recipe: job.recipe,
        seed: job.seed.toString(),
        tape: toBase64(job.tape),
    }));
}

export function fromPageRun(
    page: PageRun,
    where: string,
): { runtime: string; results: TraceResult[] } {
    if (page.error !== undefined) {
        throw new Error(`${where} failed: ${page.error}`);
    }
    return {
        runtime: page.runtime,
        results: page.results.map((r) => ({
            status: r.status,
            out: fromBase64(r.out),
            groups: fromBase64(r.groups),
        })),
    };
}
