// The spike's entry. `node src/main.ts` from spikes/P0-9/ runs the review of every version in
// Node, in headless Chrome, and in headless Chrome with the CPU throttled 6x (the archive's
// stand-in for every device tier), then at 12x and 20x as a sensitivity run on the rate, then
// the trap-exhaustion and graph-reuse sensitivity runs in Node, and writes everything to
// results/runs.json. No network and no paid calls.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import {
    CLIENT_VERDICT_TIER2_MS,
    exhaustTraps,
    navReuse,
    runAll,
    unbudgeted,
    WORK_UNITS,
    type VersionResult,
} from "./bench.ts";
import { inChrome } from "./chrome.ts";

const RESULTS = new URL("../results/", import.meta.url);
const BUDGETS = new URL("../../../budgets.toml", import.meta.url);
const NODE_REPEATS = 5;
const CHROME_REPEATS = 3;
const THROTTLE = 6;
const STEEPER_THROTTLES = [12, 20] as const;
const EXHAUST_CAP = 100_000_000;

function budgetsMatch(): boolean {
    const text = readFileSync(BUDGETS, "utf8");
    const wu = /^work_units\s*=\s*(\d+)/m.exec(text)?.[1];
    const cv = /^client_verdict_tier2\s*=\s*\[(\d+),\s*(\d+)\]/m.exec(text);
    return (
        Number(wu) === WORK_UNITS &&
        Number(cv?.[1]) === CLIENT_VERDICT_TIER2_MS[0] &&
        Number(cv?.[2]) === CLIENT_VERDICT_TIER2_MS[1]
    );
}

function machine(): Record<string, string | number> {
    return {
        cpu: cpus()[0]?.model ?? "unknown",
        cores: cpus().length,
        memoryGb: Math.round(totalmem() / 2 ** 30),
        node: process.version,
        platform: `${process.platform} ${process.arch}`,
    };
}

function say(line: string): void {
    process.stdout.write(`${line}\n`);
}

const nodeDeps = {
    clock: () => performance.now(),
    heap: () => process.memoryUsage().heapUsed,
};

const PAGE = (repeats: number): string => `(async () => {
    const b = await import(location.origin + "/src/bench.ts");
    const heap = () => (performance.memory ? performance.memory.usedJSHeapSize : 0);
    const runs = [];
    for (let i = 0; i < ${String(repeats)}; i++) {
        runs.push(b.runAll({ clock: () => performance.now(), heap }));
    }
    return JSON.stringify(runs);
})()`;

function summary(label: string, runs: VersionResult[][]): void {
    const first = runs[0] ?? [];
    for (let i = 0; i < first.length; i++) {
        const ms = runs.map((r) => r[i]?.total.ms ?? 0).sort((a, b) => a - b);
        const v = first[i];
        if (v === undefined) {
            continue;
        }
        const med = ms[Math.floor(ms.length / 2)] ?? 0;
        say(
            `${label} ${v.id.padEnd(9)} ${v.verdict.padEnd(8)} trap ${v.trap.kind.padEnd(9)} ` +
                `median ${med.toFixed(1)} ms, max ${(ms[ms.length - 1] ?? 0).toFixed(1)} ms, ` +
                `work ${String(v.total.work)}`,
        );
    }
}

async function main(): Promise<void> {
    if (!budgetsMatch()) {
        say("budgets.toml no longer matches the values the spike copied; update bench.ts");
        process.exitCode = 1;
        return;
    }
    const started = new Date().toISOString();
    runAll(nodeDeps);
    const node: VersionResult[][] = [];
    for (let i = 0; i < NODE_REPEATS; i++) {
        node.push(runAll(nodeDeps));
    }
    summary("node    ", node);
    const plain = await inChrome(1, PAGE(CHROME_REPEATS));
    const chrome = JSON.parse(plain.json) as VersionResult[][];
    summary("chrome  ", chrome);
    const slow = await inChrome(THROTTLE, PAGE(CHROME_REPEATS));
    const throttled = JSON.parse(slow.json) as VersionResult[][];
    summary("chrome6x", throttled);
    const steeper: { throttle: number; runs: VersionResult[][] }[] = [];
    for (const rate of STEEPER_THROTTLES) {
        const r = await inChrome(rate, PAGE(CHROME_REPEATS));
        const runs = JSON.parse(r.json) as VersionResult[][];
        summary(`chrome${String(rate)}x`.padEnd(8), runs);
        steeper.push({ throttle: rate, runs });
    }
    const exhaustion = exhaustTraps(nodeDeps, EXHAUST_CAP);
    const reuse = navReuse();
    const planners = unbudgeted(nodeDeps, EXHAUST_CAP);
    mkdirSync(RESULTS, { recursive: true });
    writeFileSync(
        new URL("runs.json", RESULTS),
        `${JSON.stringify(
            {
                started,
                machine: machine(),
                chrome: plain.version,
                network: "none: every figure is a local, in-process measurement",
                budgets: { workUnits: WORK_UNITS, clientVerdictTier2Ms: CLIENT_VERDICT_TIER2_MS },
                profiles: {
                    node: { repeats: NODE_REPEATS, runs: node },
                    chrome: { repeats: CHROME_REPEATS, throttle: 1, runs: chrome },
                    chromeThrottled: {
                        repeats: CHROME_REPEATS,
                        throttle: THROTTLE,
                        runs: throttled,
                    },
                    chromeSteeper: { repeats: CHROME_REPEATS, rates: steeper },
                },
                exhaustion: { cap: EXHAUST_CAP, runs: exhaustion },
                unbudgeted: { cap: EXHAUST_CAP, runs: planners },
                reuse,
            },
            null,
            4,
        )}\n`,
    );
    say("wrote results/runs.json");
}

await main();
