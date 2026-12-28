// The determinism matrix's trace runners (build-plan.md 6.7, spec/abi-v1.md 11.6, ABI-8): one
// launcher per target, over the runner logic in @wishbox/trace-compare.

import { loadSim } from "@wishbox/engine";
import type { Target, TraceJob, TraceResult, TraceRun } from "@wishbox/trace-compare";
import { traceInBrowser } from "./browser.ts";
import { traceNative } from "./native.ts";
import { traceInWebView } from "./webview.ts";
import { traceInWorkerd } from "./workerd.ts";

async function traceInNode(jobs: readonly TraceJob[]): Promise<TraceResult[]> {
    const results: TraceResult[] = [];
    for (const job of jobs) {
        const game = await loadSim(job.recipe, job.seed);
        const { status, out } = game.trace(job.tape);
        results.push({ status, out, groups: game.hashGroups() });
    }
    return results;
}

async function run(
    target: Target,
    jobs: readonly TraceJob[],
): Promise<{ runtime: string; results: readonly TraceResult[] }> {
    switch (target) {
        case "node":
            return { runtime: `node v${process.versions.node}`, results: await traceInNode(jobs) };
        case "native-x86_64":
            return traceNative("x86_64", jobs);
        case "native-aarch64":
            return traceNative("aarch64", jobs);
        case "chromium":
        case "firefox":
        case "webkit":
            return traceInBrowser(target, jobs);
        case "workerd":
            return traceInWorkerd(jobs);
        case "ios-wkwebview":
        case "android-webview":
            return traceInWebView(target, jobs);
    }
}

export async function trace(target: Target, jobs: readonly TraceJob[]): Promise<TraceRun> {
    const { runtime, results } = await run(target, jobs);
    return { target, runtime, results };
}
