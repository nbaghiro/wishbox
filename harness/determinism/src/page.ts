/// <reference lib="dom" />
// The page every browser target opens: it fetches the runner's jobs, traces each
// through @wishbox/engine on a fresh sim.wasm instance and posts the results back.

import { loadSim } from "@wishbox/engine";
import type { Recipe } from "@wishbox/spec";

export interface PageJob {
    readonly recipe: Recipe;
    readonly seed: string;
    readonly tape: string;
}

export interface PageRun {
    readonly runtime: string;
    readonly results: readonly { readonly status: number; readonly out: string }[];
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

async function traceAll(jobs: readonly PageJob[]): Promise<PageRun> {
    const results = [];
    for (const job of jobs) {
        const game = await loadSim(job.recipe, BigInt(job.seed));
        const { status, out } = game.trace(fromBase64(job.tape));
        results.push({ status, out: toBase64(out) });
    }
    return { runtime: navigator.userAgent, results };
}

const jobs = (await (await fetch("/jobs")).json()) as PageJob[];
const run = await traceAll(jobs).catch((e: unknown): PageRun => ({
    runtime: navigator.userAgent,
    results: [],
    error: String(e),
}));
await fetch("/results", { method: "POST", body: JSON.stringify(run) });
