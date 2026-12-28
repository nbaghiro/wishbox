// The job and result format of the runners outside Node and the native host: the browsers,
// workerd and the WebView apps get the jobs as JSON, with the seed as a decimal string and the
// bytes as base64, and send the results back the same way.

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

export function toBase64(bytes: Uint8Array): string {
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    }
    return btoa(text);
}

export function fromBase64(text: string): Uint8Array {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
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
