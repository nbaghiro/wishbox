// The determinism matrix's pure runner logic (build-plan.md 6.7, spec/abi-v1.md 11.6): which
// targets a run covers, the jobs and results the runners exchange, and comparing their traces.
// The launchers that run each target stay in @wishbox/determinism.

import type { Recipe } from "@wishbox/spec";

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
export {
    fromBase64,
    fromPageRun,
    toBase64,
    toPageJobs,
    type PageJob,
    type PageRun,
} from "./jobs.ts";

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

// build-plan.md 6.7 and live-play.md 6.3: the commit and nightly tiers run every target but the
// WebView apps, which only the devices tier runs.
function tierTargets(tier: string, arch: string): readonly Target[] {
    if (tier === "commit" || tier === "nightly") {
        return [nativeTarget(arch), "node", "chromium", "firefox", "webkit", "workerd"];
    }
    if (tier === "devices") {
        return ["ios-wkwebview", "android-webview"];
    }
    throw new Error(
        `the determinism tier is commit, nightly or devices, not ${JSON.stringify(tier)}`,
    );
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
