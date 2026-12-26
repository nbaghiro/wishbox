// The spike's entry. `node src/main.ts offline` runs every measurement that needs no model call
// over the twenty hand-written demos; `node src/main.ts live` runs the two pipelines over the
// prompt set on the signed-in subscriptions, under the spend cap; `node src/main.ts tools <dir>`
// is the version 2 loop's MCP server, which the live run starts; `node src/main.ts resummarize`
// recomputes the earlier passes' summaries from their run records. Results go to results/.

import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import type { Recipe } from "./blocks.ts";
import { DEMOS } from "./demos.ts";
import { PROTOTYPE_FILES } from "./cores.ts";
import { botPolicy, nullPolicy, run } from "./interpret.ts";
import {
    LIVE_PASS,
    QUANTILE_METHOD,
    presetFit,
    quantile,
    resummarize,
    runLive,
    serveBuildTools,
    wordFallback,
} from "./pipelines.ts";
import { staticPass } from "./static-pass.ts";
import { errorClasses, validate } from "./validate.ts";

const RESULTS = new URL("../results/", import.meta.url);

function machine(): Record<string, string | number> {
    return {
        cpu: cpus()[0]?.model ?? "unknown",
        cores: cpus().length,
        memoryGb: Math.round(totalmem() / 2 ** 30),
        node: process.version,
        platform: `${process.platform} ${process.arch}`,
    };
}

function save(name: string, data: unknown): void {
    mkdirSync(RESULTS, { recursive: true });
    writeFileSync(new URL(name, RESULTS), `${JSON.stringify(data, null, 4)}\n`);
}

// Each demo is run on seeds 1 to 3: 60 s with the scripted bot for the fault check, then up to
// 300 s with no input and with the bot for the outcome checks.
function offline(): void {
    const demos = DEMOS.map((d) => {
        const findings = validate(d.recipe);
        const seeds = [1, 2, 3].map((seed) => {
            const sixty = run(d.recipe, seed, botPolicy(d.bot), 60);
            const idle = run(d.recipe, seed, nullPolicy, 300);
            const bot = run(d.recipe, seed, botPolicy(d.bot), 300);
            return {
                seed,
                sixtyFault: sixty.fault ?? null,
                idle: {
                    outcome: idle.outcome,
                    seconds: Math.round(idle.seconds),
                    fault: idle.fault ?? null,
                },
                bot: {
                    outcome: bot.outcome,
                    winner: bot.winner ?? null,
                    seconds: Math.round(bot.seconds),
                    fault: bot.fault ?? null,
                },
            };
        });
        const report = staticPass(d.recipe);
        const times: number[] = [];
        for (let i = 0; i < 25; i++) {
            staticPass(d.recipe);
        }
        for (let i = 0; i < 200; i++) {
            const t0 = performance.now();
            staticPass(d.recipe);
            times.push(performance.now() - t0);
        }
        return {
            id: d.id,
            valid: findings.length === 0,
            findings,
            classes: errorClasses(findings),
            seeds,
            static: {
                ...report,
                medianMs: quantile(times, 0.5),
                p95Ms: quantile(times, 0.95),
            },
        };
    });
    const fallback = wordFallback();
    save("offline.json", {
        machine: machine(),
        prototype: PROTOTYPE_FILES,
        when: new Date().toISOString(),
        percentiles: QUANTILE_METHOD,
        demos,
        fallback,
        presetFit: presetFit(),
        pressure: pressure(DEMOS.map((d) => d.recipe)),
    });
}

// Schema pressure over the demos: fields only one game uses, and atoms only one game uses.
function pressure(recipes: Recipe[]): {
    fieldsUsedOnce: Record<string, string>;
    atomsUsedOnce: Record<string, string>;
} {
    const fieldUse = new Map<string, Set<string>>();
    const atomUse = new Map<string, Set<string>>();
    const note = (m: Map<string, Set<string>>, k: string, game: string): void => {
        const s = m.get(k) ?? new Set<string>();
        s.add(game);
        m.set(k, s);
    };
    const walk = (v: unknown, path: string, game: string): void => {
        if (Array.isArray(v)) {
            for (const x of v) {
                walk(x, path, game);
            }
        } else if (typeof v === "object" && v !== null) {
            for (const [k, x] of Object.entries(v)) {
                if (path.startsWith("rules.do") && k === "act") {
                    note(atomUse, `action:${String(x)}`, game);
                }
                if (k === "use") {
                    note(atomUse, `behaviour:${String(x)}`, game);
                }
                if (k === "scheme") {
                    note(atomUse, `scheme:${String(x)}`, game);
                }
                if (k === "widget") {
                    note(atomUse, `widget:${String(x)}`, game);
                }
                if (k === "generator") {
                    note(atomUse, `generator:${String(x)}`, game);
                }
                const p = path === "" ? k : `${path}.${k}`;
                note(fieldUse, p, game);
                walk(x, p, game);
            }
        }
    };
    for (const r of recipes) {
        walk(r, "", r.meta.title);
    }
    const once = (m: Map<string, Set<string>>): Record<string, string> =>
        Object.fromEntries(
            [...m]
                .filter(
                    ([k, s]) =>
                        s.size === 1 && !k.startsWith("rules.when.") && !k.includes(".params."),
                )
                .map(([k, s]) => [k, [...s][0] ?? ""]),
        );
    return { fieldsUsedOnce: once(fieldUse), atomsUsedOnce: once(atomUse) };
}

const mode = process.argv[2];
if (mode === "offline") {
    offline();
} else if (mode === "live") {
    const out = await runLive(machine());
    save(`${LIVE_PASS}.json`, out);
} else if (mode === "resummarize") {
    resummarize();
} else if (mode === "tools" && process.argv[3] !== undefined) {
    await serveBuildTools(process.argv[3]);
} else {
    process.stderr.write("usage: node src/main.ts offline | live | resummarize | tools <dir>\n");
    process.exitCode = 2;
}
