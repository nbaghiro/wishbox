// P0-4 gate (e): the model writes five new mechanics from wishbox-mechanics.d.ts and the three
// ported examples, k = 3 samples each with at most two repairs, and the real compiler judges each
// answer. Calls run on the signed-in Claude subscription through `claude -p` (build-plan.md D27),
// metered from its `total_cost_usd`. The first sample of each mechanic that compiles is kept in
// ../modules/, and the tally goes to ../results/samples.json with the source of every attempt.
// Run with `node spikes/P0-4/src/main.ts`; `--rejudge` makes no calls and judges the stored
// attempts again with the current compiler, writing ../results/rejudged.json.

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The plan's `mechanic` role is Sonnet (build-plan.md 3.7); the CLI resolves the alias.
const MODEL = "sonnet";
const K = 3;
const REPAIRS = 2;

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const root = here("../../../");

const MECHANICS: readonly { name: string; ask: string }[] = [
    {
        name: "conveyor",
        ask: "conveyor: a belt on the game that carries every instance touching it along one direction at a speed the player can set",
    },
    {
        name: "magnet",
        ask: "magnet: an instance that pulls the nearest thing of one kind towards itself while it's within a radius the player can set",
    },
    {
        name: "tower-shooter",
        ask: "tower-shooter: a tower instance that, every so often, spawns a shot at itself aimed at the nearest foe it can select",
    },
    {
        name: "hungry-pet",
        ask: "hungry-pet: a pet instance whose hunger stat rises over time, which goes hungry past a threshold and is fed when the hero touches it",
    },
    {
        name: "switch-door",
        ask: "switch-door: a game module that opens a door (a machine with closed and open states) once the player has pressed use on switches in the right order",
    },
];

// The cap for one mechanic's sample, repairs included: budgets.toml [cost_usd] new_mechanic.
function sampleCap(): number {
    let section = "";
    for (const raw of readFileSync(`${root}budgets.toml`, "utf8").split("\n")) {
        const line = (raw.split("#")[0] ?? "").trim();
        if (line.startsWith("[")) {
            section = line;
        } else if (section === "[cost_usd]" && line.startsWith("new_mechanic")) {
            return Number(line.split("=")[1]);
        }
    }
    throw new Error("budgets.toml has no [cost_usd] new_mechanic");
}

interface Out {
    diagnostics: { line: number; message: string }[];
}

// Runs a script in a child process inside packages/mechanics, where it imports the compiler as
// @wishbox/mechanics, so the spike imports no package by path.
function child(script: string, input: string): string {
    const run = spawnSync("node", ["--input-type=module", "-e", script], {
        cwd: `${root}packages/mechanics`,
        input,
        encoding: "utf8",
    });
    if (run.status !== 0) {
        throw new Error(run.stderr);
    }
    return run.stdout;
}

function declarations(): string {
    return child(
        `const { DECLARATIONS } = await import("@wishbox/mechanics"); process.stdout.write(DECLARATIONS);`,
        "",
    );
}

function compiled(source: string): Out {
    const script = `const { compile, API_MAJOR } = await import("@wishbox/mechanics");
const { readFileSync } = await import("node:fs");
const out = compile(readFileSync(0, "utf8"), API_MAJOR);
process.stdout.write(JSON.stringify({ diagnostics: out.diagnostics }));`;
    return JSON.parse(child(script, source)) as Out;
}

function system(): string {
    const dts = declarations();
    const examples = ["ice-slide", "owl-sleep-chase-bored", "tower-support"]
        .map((n) => readFileSync(`${root}harness/corpus/modules/${n}.mech`, "utf8"))
        .join("\n\n");
    return `You write Wishbox mechanics: TypeScript modules in a small subset, compiled to bytecode.

The whole API is this declaration file:

\`\`\`ts
${dts}
\`\`\`

\`type int = number\` is a whole number. There is no Math, Date, Promise, class, try, arrow function, async, generator, any, type assertion, module-level variable or import other than "@wishbox/mechanics". Helper functions are plain function declarations. Every header field is a literal.

Three working modules:

\`\`\`ts
${examples}
\`\`\`

Answer with the whole module as the \`source\` field: TypeScript only, with no Markdown fence.`;
}

interface Reply {
    total_cost_usd: number;
    result: string;
    structured_output?: { source?: string };
    modelUsage?: Record<string, unknown>;
}

const SCHEMA = JSON.stringify({
    type: "object",
    properties: { source: { type: "string" } },
    required: ["source"],
});

interface Answer {
    text: string;
    usd: number;
    model: string;
    ms: number;
}

// One call with Claude Code's own tools off, no local settings read and nothing kept after it.
// `--max-budget-usd` stops a call that would take the sample past its cap.
function ask(sys: string, prompt: string, budget: number): Answer {
    const started = Date.now();
    const run = spawnSync(
        "claude",
        [
            "-p",
            "--model",
            MODEL,
            "--system-prompt",
            sys,
            "--json-schema",
            SCHEMA,
            "--tools",
            "",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--no-session-persistence",
            "--max-budget-usd",
            budget.toFixed(4),
            "--output-format",
            "json",
        ],
        { input: prompt, encoding: "utf8", maxBuffer: 1 << 26 },
    );
    if (run.stdout === "") {
        throw new Error(`claude exited ${String(run.status)}: ${run.stderr}`);
    }
    const reply = JSON.parse(run.stdout) as Reply;
    return {
        text: reply.structured_output?.source ?? reply.result,
        usd: reply.total_cost_usd,
        model: Object.keys(reply.modelUsage ?? {})[0] ?? MODEL,
        ms: Date.now() - started,
    };
}

function code(text: string): string {
    const match = /```(?:ts|typescript)?\n([\s\S]*?)```/.exec(text);
    return match?.[1] ?? text;
}

interface Sample {
    mechanic: string;
    sample: number;
    attempts: number;
    passed: boolean;
    usd: number;
    ms: number[];
    capped: boolean;
    diagnostics: string[][];
    sources: string[];
}

interface Tally {
    first: number;
    within: number;
}

function tally(samples: readonly Pick<Sample, "passed" | "attempts">[]): Tally {
    return {
        first: samples.filter((s) => s.passed && s.attempts === 1).length / samples.length,
        within: samples.filter((s) => s.passed).length / samples.length,
    };
}

function found(source: string): string[] {
    return compiled(source).diagnostics.map((d) => `${String(d.line)}: ${d.message}`);
}

// A stored sample passes again when one of its attempts, in order, compiles now; it counts as
// first try when that is its first attempt.
function rejudge(): void {
    const stored = JSON.parse(readFileSync(here("../results/samples.json"), "utf8")) as {
        samples: Sample[];
    };
    const samples = stored.samples.map((s) => {
        const diagnostics = s.sources.map(found);
        const at = diagnostics.findIndex((d) => d.length === 0);
        return {
            mechanic: s.mechanic,
            sample: s.sample,
            passed: at >= 0,
            attempts: at >= 0 ? at + 1 : s.attempts,
            diagnostics,
        };
    });
    const result = { judged: "the compiler as it stands", ...tally(samples), samples };
    writeFileSync(here("../results/rejudged.json"), `${JSON.stringify(result, null, 4)}\n`);
    process.stdout.write(
        `rejudged: first try ${(result.first * 100).toFixed(0)}%, within two repairs ${(result.within * 100).toFixed(0)}%\n`,
    );
}

function main(): void {
    const cap = sampleCap();
    const sys = system();
    const samples: Sample[] = [];
    const models = new Set<string>();
    mkdirSync(here("../modules/"), { recursive: true });
    mkdirSync(here("../results/"), { recursive: true });
    for (const m of MECHANICS) {
        let kept = false;
        for (let s = 0; s < K; s++) {
            const sample: Sample = {
                mechanic: m.name,
                sample: s + 1,
                attempts: 0,
                passed: false,
                usd: 0,
                ms: [],
                capped: false,
                diagnostics: [],
                sources: [],
            };
            let prompt = `Write this mechanic.\n\n${m.ask}`;
            while (sample.attempts <= REPAIRS && !sample.passed) {
                if (sample.usd >= cap) {
                    sample.capped = true;
                    break;
                }
                const answer = ask(sys, prompt, cap - sample.usd);
                models.add(answer.model);
                sample.usd += answer.usd;
                sample.ms.push(answer.ms);
                sample.attempts += 1;
                const source = code(answer.text);
                const refused = found(source);
                sample.sources.push(source);
                sample.diagnostics.push(refused);
                if (refused.length === 0) {
                    sample.passed = true;
                    if (!kept) {
                        writeFileSync(here(`../modules/${m.name}.mech`), source);
                        kept = true;
                    }
                } else {
                    prompt = `Write this mechanic.\n\n${m.ask}\n\nYou wrote:\n\n${source}\n\nThe compiler refused it:\n${refused.join("\n")}\n\nAnswer with the whole fixed module.`;
                }
            }
            samples.push(sample);
            process.stdout.write(
                `${m.name} #${String(s + 1)}: ${sample.passed ? "passed" : "failed"} in ${String(sample.attempts)}, US$${sample.usd.toFixed(3)}\n`,
            );
        }
    }
    const { first, within } = tally(samples);
    const usd = samples.reduce((n, s) => n + s.usd, 0);
    const result = {
        models: [...models],
        transport: "claude -p on the signed-in subscription (D27)",
        latency: "measured through the CLI, not representative",
        k: K,
        repairs: REPAIRS,
        capUsd: cap,
        first,
        within,
        usd,
        samples,
    };
    writeFileSync(here("../results/samples.json"), `${JSON.stringify(result, null, 4)}\n`);
    process.stdout.write(
        `first try ${(first * 100).toFixed(0)}%, within two repairs ${(within * 100).toFixed(0)}%, US$${usd.toFixed(2)}\n`,
    );
}

if (process.argv.includes("--rejudge")) {
    rejudge();
} else {
    main();
}
