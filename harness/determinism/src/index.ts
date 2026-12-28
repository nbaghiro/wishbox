// The determinism matrix's trace runners (build-plan.md 6.7, spec/abi-v1.md 11.6, ABI-8).

import { loadSim } from "@wishbox/engine";
import type { Recipe } from "@wishbox/spec";
import { traceInBrowser } from "./browser.ts";
import { traceNative } from "./native.ts";
import { traceInWebView } from "./webview.ts";
import { traceInWorkerd } from "./workerd.ts";

export {
    compareTraces,
    describeDifference,
    firstDifference,
    groupName,
    matrixReport,
    readHashGroups,
    readTraceOut,
    type Compared,
    type Comparison,
    type Difference,
    type GroupsAt,
    type HashGroup,
    type TraceOut,
} from "./compare.ts";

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

function nativeTarget(arch: string): Target {
    if (arch === "x64") {
        return "native-x86_64";
    }
    if (arch === "arm64") {
        return "native-aarch64";
    }
    throw new Error(`no native host target for the ${arch} architecture`);
}

// build-plan.md 6.7 and live-play.md 6.3: the per-commit targets, and the nightly ones on top.
function tierTargets(tier: string, arch: string): readonly Target[] {
    const commit: Target[] = [
        nativeTarget(arch),
        "node",
        "chromium",
        "firefox",
        "webkit",
        "workerd",
    ];
    if (tier === "commit") {
        return commit;
    }
    if (tier === "nightly") {
        return [...commit, "ios-wkwebview", "android-webview"];
    }
    throw new Error(`the determinism tier is commit or nightly, not ${JSON.stringify(tier)}`);
}

// The tier's targets on a host of `arch`, or only those a comma-separated `list` names, which the
// CI job or local run passes; it never detects what the machine has.
export function matrixTargets(tier: string, list: string | undefined, arch: string): Target[] {
    const all = tierTargets(tier, arch);
    if (list === undefined) {
        return [...all];
    }
    const named = list
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0);
    if (named.length === 0) {
        throw new Error(`the target list ${JSON.stringify(list)} names no target`);
    }
    const unknown = named.filter((name) => !all.some((target) => target === name));
    if (unknown.length > 0) {
        throw new Error(
            `the ${tier} tier on ${arch} has no target ${unknown.join(", ")}; it has ${all.join(", ")}`,
        );
    }
    return all.filter((target) => named.includes(target));
}

// One tape to trace: the runner loads `recipe` with `seed` on a fresh instance and calls `trace`
// on the tape.
export interface TraceJob {
    readonly id: string;
    readonly recipe: Recipe;
    readonly seed: bigint;
    readonly tape: Uint8Array;
}

// `status` is what `trace` returned; `out` is the TraceOut it wrote, 56 + 8 × steps_run bytes,
// and empty when it wrote none. `groups` is what `hash_groups` wrote once the trace returned
// (spec/abi-v1.md 9.3), and empty when the recipe didn't load or the game faulted.
export interface TraceResult {
    readonly status: number;
    readonly out: Uint8Array;
    readonly groups: Uint8Array;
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
