// P0-4 gate (e): the model writes five new mechanics from wishbox-mechanics.d.ts and the three
// ported examples, k = 3 samples each with at most two repairs, and the real compiler judges each
// answer. Model calls go over HTTP with fetch, because only packages/agents may import the
// Anthropic SDK. The first sample of each mechanic that compiles is kept in ../modules/, and the
// tally goes to ../results/samples.json. Run with `node spikes/P0-4/src/main.ts`, with
// ANTHROPIC_API_KEY set.

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MODEL = "claude-sonnet-5-5";
// US$ per million tokens, input and output.
const PRICE = { input: 2, output: 10 };
const K = 3;
const REPAIRS = 2;
const MAX_TOKENS = 4000;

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

// Runs a script in a child process that imports the compiler, so the spike imports no package
// by path.
function child(script: string, input: string): string {
    const run = spawnSync("node", ["--input-type=module", "-e", script], {
        input,
        encoding: "utf8",
    });
    if (run.status !== 0) {
        throw new Error(run.stderr);
    }
    return run.stdout;
}

function declarations(): string {
    const api = `${root}packages/mechanics/src/api.ts`;
    return child(
        `const m = await import("file://${api}"); process.stdout.write(m.DECLARATIONS);`,
        "",
    );
}

function compiled(source: string): Out {
    const entry = `${root}packages/mechanics/src/index.ts`;
    const script = `const { compile, API_MAJOR } = await import("file://${entry}");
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

Answer with the module in one \`\`\`ts block and nothing else.`;
}

interface Message {
    role: "user" | "assistant";
    content: string;
}

interface Reply {
    content: { type: string; text?: string }[];
    usage: { input_tokens: number; output_tokens: number };
}

async function ask(key: string, sys: string, messages: Message[]): Promise<[string, number]> {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({ model: MODEL, max_tokens: MAX_TOKENS, system: sys, messages }),
    });
    if (!res.ok) {
        throw new Error(`HTTP ${String(res.status)}: ${await res.text()}`);
    }
    const reply = (await res.json()) as Reply;
    const text = reply.content.map((b) => b.text ?? "").join("");
    const usd =
        (reply.usage.input_tokens * PRICE.input + reply.usage.output_tokens * PRICE.output) / 1e6;
    return [text, usd];
}

// The most a request can cost: every byte sent as an input token, every allowed output token.
function worst(sys: string, messages: Message[]): number {
    const bytes = Buffer.byteLength(sys + JSON.stringify(messages));
    return (bytes * PRICE.input + MAX_TOKENS * PRICE.output) / 1e6;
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
    capped: boolean;
    diagnostics: string[];
}

async function main(): Promise<void> {
    const key = process.env["ANTHROPIC_API_KEY"];
    if (key === undefined || key === "") {
        process.stderr.write("ANTHROPIC_API_KEY is not set\n");
        process.exitCode = 1;
        return;
    }
    const cap = sampleCap();
    const sys = system();
    const samples: Sample[] = [];
    mkdirSync(here("../modules/"), { recursive: true });
    mkdirSync(here("../results/"), { recursive: true });
    for (const m of MECHANICS) {
        let kept = false;
        for (let s = 0; s < K; s++) {
            const messages: Message[] = [
                { role: "user", content: `Write this mechanic.\n\n${m.ask}` },
            ];
            const sample: Sample = {
                mechanic: m.name,
                sample: s + 1,
                attempts: 0,
                passed: false,
                usd: 0,
                capped: false,
                diagnostics: [],
            };
            while (sample.attempts <= REPAIRS && !sample.passed) {
                if (sample.usd + worst(sys, messages) > cap) {
                    sample.capped = true;
                    break;
                }
                const [text, usd] = await ask(key, sys, messages);
                sample.usd += usd;
                sample.attempts += 1;
                const source = code(text);
                const found = compiled(source).diagnostics;
                sample.diagnostics = found.map((d) => `${String(d.line)}: ${d.message}`);
                if (found.length === 0) {
                    sample.passed = true;
                    if (!kept) {
                        writeFileSync(here(`../modules/${m.name}.mech`), source);
                        kept = true;
                    }
                } else {
                    messages.push({ role: "assistant", content: text });
                    messages.push({
                        role: "user",
                        content: `The compiler refused it:\n${sample.diagnostics.join("\n")}\n\nAnswer with the whole fixed module.`,
                    });
                }
            }
            samples.push(sample);
        }
    }
    const first = samples.filter((s) => s.passed && s.attempts === 1).length / samples.length;
    const within = samples.filter((s) => s.passed).length / samples.length;
    const usd = samples.reduce((n, s) => n + s.usd, 0);
    writeFileSync(
        here("../results/samples.json"),
        `${JSON.stringify({ model: MODEL, k: K, repairs: REPAIRS, first, within, usd, samples }, null, 4)}\n`,
    );
    process.stdout.write(
        `first try ${(first * 100).toFixed(0)}%, within two repairs ${(within * 100).toFixed(0)}%, US$${usd.toFixed(2)}\n`,
    );
}

await main();
