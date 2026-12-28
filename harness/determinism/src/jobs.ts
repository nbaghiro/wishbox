// Tracing the jobs the browsers, workerd and the WebView apps are sent, each on a fresh sim.wasm
// instance; the format itself is @wishbox/trace-compare's.

import { loadSim } from "@wishbox/engine";
import { fromBase64, toBase64, type PageJob, type PageRun } from "@wishbox/trace-compare";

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
