// The determinism matrix's trace runners (build-plan.md 6.7, spec/abi-v1.md 11.6, ABI-8).

import type { Recipe } from "@wishbox/spec";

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

// One tape to trace: the runner loads `recipe` with `seed` on a fresh instance, compiles and loads
// each mechanic source in `modules` in order, and calls `trace` on the tape.
export interface TraceJob {
    readonly id: string;
    readonly recipe: Recipe;
    readonly seed: bigint;
    readonly modules: readonly string[];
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

export function trace(target: Target, jobs: readonly TraceJob[]): Promise<TraceRun> {
    return Promise.reject(
        new Error(`no runner for ${target} yet, for ${String(jobs.length)} jobs (P0-5)`),
    );
}
