// The determinism matrix's trace runners (build-plan.md 6.7, spec/abi-v1.md 11.6, ABI-8).

import { loadSim } from "@wishbox/engine";
import type { Recipe } from "@wishbox/spec";
import { traceInBrowser } from "./browser.ts";
import { traceNative } from "./native.ts";

export type Target =
    | "native-x86_64"
    | "native-aarch64"
    | "node"
    | "chromium"
    | "firefox"
    | "webkit"
    | "workerd"
    | "ios-wkwebview"
    | "android-webview";

// One tape to trace: the runner loads `recipe` with `seed` on a fresh instance and calls `trace`
// on the tape.
export interface TraceJob {
    readonly id: string;
    readonly recipe: Recipe;
    readonly seed: bigint;
    readonly tape: Uint8Array;
}

// `status` is what `trace` returned; `out` is the TraceOut it wrote, 56 + 8 × steps_run bytes,
// and empty when it wrote none.
export interface TraceResult {
    readonly status: number;
    readonly out: Uint8Array;
}

// `runtime` names what ran the jobs: the target triple for the native host, `node v<version>`
// for Node, and the user agent for browsers, workerd and the WebView apps.
export interface TraceRun {
    readonly target: Target;
    readonly runtime: string;
    readonly results: readonly TraceResult[];
}

async function traceInNode(jobs: readonly TraceJob[]): Promise<TraceResult[]> {
    const results: TraceResult[] = [];
    for (const job of jobs) {
        const game = await loadSim(job.recipe, job.seed);
        results.push(game.trace(job.tape));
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
            throw new Error(
                "workerd refuses WebAssembly.compile on bytes, and @wishbox/engine has no way to take a compiled module yet",
            );
        case "ios-wkwebview":
        case "android-webview":
            throw new Error(`the ${target} app isn't built yet`);
    }
}

export async function trace(target: Target, jobs: readonly TraceJob[]): Promise<TraceRun> {
    const { runtime, results } = await run(target, jobs);
    return { target, runtime, results };
}
