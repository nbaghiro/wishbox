// The two new-game pipelines of releases-and-turns.md section 3, as the spike runs them.
// Version 1: one Haiku call, no tools, picks a base and presets and writes set ops inside the
// version 1 scope; the server builds and validates. Version 2: a Sonnet plan call, then a build
// loop with `schema`, `catalog`, `example`, `spec_get`, `check`, `look` and `submit`, with at
// most two repairs. Model calls go over HTTP with fetch, because only packages/agents may import
// the Anthropic SDK. Every call is metered against the spend cap.

import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Demo, Op, Recipe } from "./blocks.ts";
import { COLLECTIONS } from "./blocks.ts";
import { DEMOS, PRESETS } from "./demos.ts";
import { nullPolicy, run } from "./interpret.ts";
import {
    ACTIONS,
    BEHAVIOURS,
    CONDITION_ATOMS,
    EVENTS,
    GENERATORS,
    QUERIES,
    SCHEMES,
    WIDGETS,
    registryIndex,
} from "./registry.ts";
import { describe, errorClasses, validate } from "./validate.ts";
import type { Finding } from "./validate.ts";

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
// US$ per million tokens: input, output, cache read, cache write (5-minute TTL is 1.25x input).
const PRICE: Record<string, { input: number; output: number; read: number; write: number }> = {
    [HAIKU]: { input: 0.1, output: 0.5, read: 0.01, write: 0.125 },
    [SONNET]: { input: 2, output: 10, read: 0.1, write: 2.5 },
};
const CAP_USD = spikeCap();
const V1_DEADLINE_MS = 3500;
const V2_DEADLINE_MS = 120000;
const V2_TOOL_CALLS = 12;
const V2_REPAIRS = 2;
const K = 3;

interface Prompt {
    id: string;
    text: string;
    demo?: string;
    kind?: string;
}

interface PromptFile {
    demo: { id: string; demo: string; text: string }[];
    open: { id: string; kind: string; text: string }[];
}

// The cap is `blocks_spike_cap` in budgets.toml's [cost_usd] table, so it has one source.
function spikeCap(): number {
    const text = readFileSync(new URL("../../../budgets.toml", import.meta.url), "utf8");
    const start = text.search(/^\[cost_usd\]\s*$/m);
    const rest = start < 0 ? "" : text.slice(start).split("\n").slice(1).join("\n");
    const next = rest.search(/^\[/m);
    const table = next < 0 ? rest : rest.slice(0, next);
    const value = /^blocks_spike_cap\s*=\s*([0-9.]+)/m.exec(table)?.[1];
    const cap = Number(value);
    if (value === undefined || !Number.isFinite(cap) || cap <= 0) {
        throw new Error("budgets.toml has no [cost_usd] blocks_spike_cap");
    }
    return cap;
}

function loadPrompts(): Prompt[] {
    const file = JSON.parse(
        readFileSync(new URL("../prompts.json", import.meta.url), "utf8"),
    ) as PromptFile;
    for (const d of file.demo) {
        const demo = DEMOS.find((x) => x.id === d.demo);
        if (demo?.prompt !== d.text) {
            throw new Error(`prompts.json and demos.ts disagree on ${d.demo}`);
        }
    }
    return [
        ...file.demo.map((d) => ({ id: d.id, text: d.text, demo: d.demo })),
        ...file.open.map((o) => ({ id: o.id, text: o.text, kind: o.kind })),
    ];
}

// ---------- building a version from a base, presets and ops ----------

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface ApplyResult {
    recipe: Recipe;
    findings: Finding[];
}

const V1_SET = [
    /^things\.[a-z0-9-]+\.(look\.[a-z]+|body\.(speed|r|jump))$/,
    /^stats\.[a-z0-9-]+\.(start|min|max|label|perSecond)$/,
    /^spaces\.[a-z0-9-]+\.layout\.(seed|params\.[a-z]+)$/,
    /^look\.(world|finish)$/,
    /^meta\.title$/,
    /^spawners\.[a-z0-9-]+\.count$/,
];

function setPath(r: Recipe, path: string, to: unknown): string | undefined {
    const parts = path.split(".");
    let cur: unknown = r;
    for (let i = 0; i < parts.length - 1; i++) {
        const key = parts[i] ?? "";
        if (Array.isArray(cur)) {
            cur = cur.find(
                (x: unknown) =>
                    typeof x === "object" && x !== null && (x as { id?: unknown }).id === key,
            );
        } else if (typeof cur === "object" && cur !== null) {
            const obj = cur as Record<string, unknown>;
            if (obj[key] === undefined && i < parts.length - 1) {
                obj[key] = {};
            }
            cur = obj[key];
        }
        if (cur === undefined) {
            return `no element "${key}" on the path ${path}`;
        }
    }
    const last = parts[parts.length - 1] ?? "";
    if (typeof cur !== "object" || cur === null || Array.isArray(cur)) {
        return `the path ${path} doesn't name a field`;
    }
    (cur as Record<string, unknown>)[last] = to;
    return undefined;
}

function applyOps(base: Recipe, ops: Op[], scope: "v1" | "v2"): ApplyResult {
    const r = clone(base);
    const findings: Finding[] = [];
    if (ops.length > 200) {
        findings.push({ cls: "shape", path: "ops", message: "at most 200 ops per version" });
    }
    for (const [i, op] of ops.entries()) {
        const at = `ops.${String(i)}`;
        if (op.op === "set") {
            if (scope === "v1" && !V1_SET.some((re) => re.test(op.path))) {
                findings.push({
                    cls: "domain",
                    path: at,
                    message: `${op.path} is outside the version 1 scope (releases-and-turns.md 2.3)`,
                });
                continue;
            }
            const err = setPath(r, op.path, op.to);
            if (err !== undefined) {
                findings.push({ cls: "reference", path: at, message: err });
            }
        } else if (scope === "v1") {
            findings.push({
                cls: "domain",
                path: at,
                message: "version 1 writes set ops only; insert presets to add blocks",
            });
        } else if (!(COLLECTIONS as readonly string[]).includes(op.collection)) {
            findings.push({
                cls: "shape",
                path: at,
                message: `no collection ${op.collection}`,
            });
        } else {
            const key = op.collection;
            const list = (r[key] ?? []) as { id: string }[];
            if (op.op === "add") {
                list.push(op.value as { id: string });
            } else {
                const n = list.findIndex((x) => x.id === op.id);
                if (n < 0) {
                    findings.push({
                        cls: "reference",
                        path: at,
                        message: `no ${key} element ${op.id}`,
                    });
                } else {
                    list.splice(n, 1);
                }
            }
            Object.assign(r, { [key]: list });
        }
    }
    return { recipe: r, findings: [...findings, ...validate(r)] };
}

function insertPresets(base: Recipe, ids: string[]): { recipe: Recipe; unknown: string[] } {
    const r = clone(base);
    const unknown: string[] = [];
    for (const id of ids.slice(0, 2)) {
        const p = PRESETS.find((x) => x.id === id);
        if (p === undefined) {
            unknown.push(id);
            continue;
        }
        for (const key of [
            "things",
            "stats",
            "rules",
            "states",
            "spawners",
            "schedules",
            "events",
        ] as const) {
            const have = (r[key] ?? []) as { id: string }[];
            for (const block of (p.blocks[key] ?? []) as { id: string }[]) {
                if (!have.some((h) => h.id === block.id)) {
                    have.push(clone(block));
                }
            }
            Object.assign(r, { [key]: have });
        }
    }
    return { recipe: r, unknown };
}

function bases(exclude: string | undefined): Demo[] {
    return DEMOS.filter((d) => d.id !== exclude);
}

// The timeout path of section 3.1: match the scrubbed words against the base index's facets.
function pickByWords(text: string, exclude: string | undefined): Demo {
    const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/));
    let best: Demo | undefined;
    let score = 0;
    for (const d of bases(exclude)) {
        const s =
            d.facets.words.filter((w) => words.has(w)).length +
            d.facets.verbs.filter((w) => words.has(w)).length;
        if (s > score) {
            score = s;
            best = d;
        }
    }
    return (
        best ??
        DEMOS.find((d) => d.id === "egg-garden" && d.id !== exclude) ??
        DEMOS[0] ??
        (() => {
            throw new Error("no bases");
        })()
    );
}

export function wordFallback(): { id: string; base: string; valid: boolean; runs: boolean }[] {
    return loadPrompts().map((p) => {
        const base = pickByWords(p.text, p.demo);
        const findings = validate(base.recipe);
        const r = run(base.recipe, 1, nullPolicy, 60);
        return {
            id: p.id,
            base: base.id,
            valid: findings.length === 0,
            runs: r.fault === undefined,
        };
    });
}

// ---------- the model calls ----------

interface Usage {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
}

type Block =
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
    | { type: string };

interface Reply {
    content: Block[];
    stop_reason: string;
    usage: Usage;
}

interface Call {
    model: string;
    ms: number;
    usage: Usage;
    usd: number;
    toolResultChars: number;
    timedOut: boolean;
    retries: number;
}

function price(model: string): { input: number; output: number; read: number; write: number } {
    const p = PRICE[model];
    if (p === undefined) {
        throw new Error(`no price for ${model}`);
    }
    return p;
}

class Meter {
    spent = 0;
    capped = false;
    readonly calls: Call[] = [];

    readonly cap: number;

    constructor(cap: number) {
        this.cap = cap;
    }

    cost(model: string, u: Usage): number {
        const p = price(model);
        return (
            (u.input_tokens * p.input +
                u.output_tokens * p.output +
                (u.cache_read_input_tokens ?? 0) * p.read +
                (u.cache_creation_input_tokens ?? 0) * p.write) /
            1e6
        );
    }

    // The most a request can cost: every byte of the body as its own input token at the
    // cache-write price, and every allowed output token.
    worst(model: string, body: Record<string, unknown>): number {
        const p = price(model);
        const bytes = Buffer.byteLength(JSON.stringify(body));
        const maxOut = typeof body["max_tokens"] === "number" ? body["max_tokens"] : 0;
        return (bytes * Math.max(p.input, p.write) + maxOut * p.output) / 1e6;
    }

    // Reserves a request's worst case before it is sent, so no call can take spend past the cap.
    admit(model: string, body: Record<string, unknown>): boolean {
        if (this.spent + this.worst(model, body) > this.cap) {
            this.capped = true;
        }
        return !this.capped;
    }

    room(): boolean {
        return !this.capped && this.spent < this.cap;
    }
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 529]);
const RETRIES = 3;

const wait = (ms: number): Promise<void> =>
    new Promise((done) => {
        setTimeout(done, ms);
    });

// One metered call. An overloaded or rate-limited reply is retried up to three times after the
// server's retry-after or a doubling pause; the time recorded is the attempt that answered.
async function call(
    meter: Meter,
    key: string,
    body: Record<string, unknown>,
    deadlineMs: number,
    toolResultChars: number,
): Promise<Reply | undefined> {
    const model = String(body["model"]);
    if (!meter.admit(model, body)) {
        return undefined;
    }
    for (let attempt = 0; ; attempt++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => {
            ctrl.abort();
        }, deadlineMs);
        const t0 = performance.now();
        try {
            const res = await fetch("https://api.anthropic.com/v1/messages", {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "x-api-key": key,
                    "anthropic-version": "2023-06-01",
                },
                body: JSON.stringify(body),
                signal: ctrl.signal,
            });
            if (RETRY_STATUS.has(res.status) && attempt < RETRIES) {
                const after = Number(res.headers.get("retry-after") ?? "");
                await res.text();
                clearTimeout(timer);
                await wait(
                    Number.isFinite(after) && after > 0 ? after * 1000 : 2000 * 2 ** attempt,
                );
                continue;
            }
            if (!res.ok) {
                throw new Error(`HTTP ${String(res.status)}: ${await res.text()}`);
            }
            const reply = (await res.json()) as Reply;
            const usd = meter.cost(model, reply.usage);
            meter.spent += usd;
            meter.calls.push({
                model,
                ms: performance.now() - t0,
                usage: reply.usage,
                usd,
                toolResultChars,
                timedOut: false,
                retries: attempt,
            });
            return reply;
        } catch (e) {
            if (ctrl.signal.aborted) {
                meter.calls.push({
                    model,
                    ms: performance.now() - t0,
                    usage: { input_tokens: 0, output_tokens: 0 },
                    usd: 0,
                    toolResultChars,
                    timedOut: true,
                    retries: attempt,
                });
                return undefined;
            }
            throw e;
        } finally {
            clearTimeout(timer);
        }
    }
}

function textOf(reply: Reply): string {
    return reply.content
        .flatMap((b) => (b.type === "text" && "text" in b ? [b.text] : []))
        .join("");
}

function firstJson(text: string): unknown {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) {
        return undefined;
    }
    try {
        return JSON.parse(text.slice(start, end + 1));
    } catch {
        return undefined;
    }
}

function baseIndex(exclude: string | undefined): string {
    const lines = bases(exclude).map(
        (d) =>
            `- ${d.id}: ${d.recipe.meta.title}; family ${d.facets.family}; space ${d.facets.space}; control ${d.facets.control}; verbs ${d.facets.verbs.join("/")}; goal ${d.facets.goal}; things ${d.recipe.things.map((t) => t.id).join(", ")}; stats ${d.recipe.stats.map((s) => s.id).join(", ")}`,
    );
    return lines.join("\n");
}

function presetIndex(): string {
    return PRESETS.map(
        (p) =>
            `- ${p.id}: ${p.doc} (from ${p.from}; adds ${[...(p.blocks.things ?? []).map((t) => t.id), ...(p.blocks.rules ?? []).map((r) => `rule ${r.id}`)].join(", ")})`,
    ).join("\n");
}

const V1_SYSTEM = (
    exclude: string | undefined,
): string => `You turn a child's game idea into version 1 of a game for Wishbox, a game maker for ages 7 to 12.
You don't write a recipe. You pick the closest base game, at most two presets, and set ops that give it the child's cast, look and numbers.

Reply with one JSON object and nothing else:
{"intent": {"facets": {"family": string, "space": string, "control": string, "goal": string, "players": number}, "cast": string[], "mustHave": string[] (at most 3: the cast the child named and what they said happens), "niceToHave": string[], "avoid": string[]},
 "base": "<base id>", "presets": ["<preset id>", ...], "ops": [{"op": "set", "path": "<collection>.<element id>.<field>...", "to": <value>}]}

Version 1 may only set: things.<id>.look.character|part|prop|shape|tint, things.<id>.body.speed|r|jump, stats.<id>.start|min|max|label|perSecond, spaces.<id>.layout.seed|params.<name>, spawners.<id>.count, look.world, look.finish, meta.title.
Lengths are world units (1 is about a metre). Speeds 0.5 to 12. Keep numbers near the base's own.

Bases:
${baseIndex(exclude)}

Presets:
${presetIndex()}

Registry:
${registryIndex()}`;

interface V1Run {
    prompt: string;
    k: number;
    base: string | undefined;
    presets: string[];
    timedOut: boolean;
    parsed: boolean;
    valid: boolean;
    classes: Record<string, number>;
    ms: number;
    mustHave: string[];
    recipe: Recipe | undefined;
}

async function versionOne(meter: Meter, key: string, p: Prompt, k: number): Promise<V1Run> {
    const exclude = p.demo;
    const before = meter.calls.length;
    const reply = await call(
        meter,
        key,
        {
            model: HAIKU,
            max_tokens: 600,
            thinking: { type: "disabled" },
            output_config: { effort: "low" },
            system: [
                { type: "text", text: V1_SYSTEM(exclude), cache_control: { type: "ephemeral" } },
            ],
            messages: [{ role: "user", content: p.text }],
        },
        V1_DEADLINE_MS,
        0,
    );
    const ms = meter.calls.length > before ? (meter.calls[before]?.ms ?? 0) : 0;
    const out =
        reply === undefined
            ? undefined
            : (firstJson(textOf(reply)) as
                  | {
                        base?: string;
                        presets?: string[];
                        ops?: Op[];
                        intent?: { mustHave?: string[] };
                    }
                  | undefined);
    const fallbackBase = pickByWords(p.text, exclude);
    const base =
        bases(exclude).find((d) => d.id === out?.base) ??
        (out === undefined ? fallbackBase : undefined);
    if (base === undefined) {
        return {
            prompt: p.id,
            k,
            base: out?.base,
            presets: [],
            timedOut: false,
            parsed: true,
            valid: false,
            classes: { reference: 1 },
            ms,
            mustHave: [],
            recipe: undefined,
        };
    }
    const inserted = insertPresets(base.recipe, out?.presets ?? []);
    const applied = applyOps(inserted.recipe, out?.ops ?? [], "v1");
    // A reply that timed out or held no JSON falls back to the word match so version 2 still
    // has a base, but it is not a valid version 1.
    const findings: Finding[] = [
        ...(out === undefined
            ? [
                  {
                      cls: "shape" as const,
                      path: "",
                      message: reply === undefined ? "no reply" : "reply holds no JSON",
                  },
              ]
            : []),
        ...inserted.unknown.map((u) => ({
            cls: "reference" as const,
            path: "presets",
            message: `no preset ${u}`,
        })),
        ...applied.findings,
    ];
    return {
        prompt: p.id,
        k,
        base: base.id,
        presets: out?.presets ?? [],
        timedOut: reply === undefined,
        parsed: out !== undefined,
        valid: findings.length === 0,
        classes: errorClasses(findings),
        ms,
        mustHave: out?.intent?.mustHave ?? [],
        recipe: applied.recipe,
    };
}

// ---------- version 2 ----------

const TOOLS = [
    {
        name: "schema",
        description: "The block schema as TypeScript types (stored and draft forms).",
        input_schema: { type: "object", properties: {}, additionalProperties: false },
    },
    {
        name: "catalog",
        description: "Registry entries of one kind with parameters and docs.",
        input_schema: {
            type: "object",
            properties: {
                kind: {
                    type: "string",
                    enum: [
                        "events",
                        "conditions",
                        "queries",
                        "actions",
                        "behaviours",
                        "widgets",
                        "schemes",
                        "generators",
                        "presets",
                    ],
                },
            },
            required: ["kind"],
            additionalProperties: false,
        },
    },
    {
        name: "example",
        description: "A golden game's full recipe by id.",
        input_schema: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
            additionalProperties: false,
        },
    },
    {
        name: "spec_get",
        description:
            "A spec section: conditions (text grammar), stat-refs (stat reference defaults), selectors.",
        input_schema: {
            type: "object",
            properties: {
                topic: { type: "string", enum: ["conditions", "stat-refs", "selectors"] },
            },
            required: ["topic"],
            additionalProperties: false,
        },
    },
    {
        name: "check",
        description: "Apply ops to version 1 and validate. Returns the errors, or ok.",
        input_schema: {
            type: "object",
            properties: { ops: { type: "array", items: { type: "object" } } },
            required: ["ops"],
            additionalProperties: false,
        },
    },
    {
        name: "look",
        description:
            "Text look checks on the draft: looks present, hero size, hazards distinct from pickups.",
        input_schema: {
            type: "object",
            properties: { ops: { type: "array", items: { type: "object" } } },
            required: ["ops"],
            additionalProperties: false,
        },
    },
    {
        name: "submit",
        description: "Submit the final ops for version 2.",
        input_schema: {
            type: "object",
            properties: { ops: { type: "array", items: { type: "object" } } },
            required: ["ops"],
            additionalProperties: false,
        },
    },
];

function specSection(file: string, heading: string): string {
    const text = readFileSync(new URL(`../../../docs/spec/${file}`, import.meta.url), "utf8");
    const at = text.indexOf(heading);
    if (at < 0) {
        return "";
    }
    const next = text.indexOf("\n### ", at + heading.length);
    return text.slice(at, next < 0 ? undefined : next);
}

function lookChecks(r: Recipe): string[] {
    const out: string[] = [];
    for (const t of r.things) {
        if (Object.keys(t.look).length === 0) {
            out.push(`${t.id} has no look`);
        }
    }
    for (const seat of r.players.seats) {
        const h = r.things.find((t) => t.id === seat.hero);
        if (h !== undefined && (h.body.r ?? 0.4) < 0.3) {
            out.push(`the hero ${h.id} is small on a phone (r below 0.3)`);
        }
    }
    const looks = new Map<string, string>();
    for (const t of r.things) {
        const l = JSON.stringify(t.look);
        const prev = looks.get(l);
        if (prev !== undefined) {
            out.push(`${t.id} and ${prev} look the same`);
        }
        looks.set(l, t.id);
    }
    return out.length === 0 ? ["ok"] : out;
}

function tool(
    name: string,
    input: Record<string, unknown>,
    v1: Recipe,
    exclude: string | undefined,
): string {
    const ops = (input["ops"] ?? []) as Op[];
    switch (name) {
        case "schema":
            return readFileSync(new URL("./blocks.ts", import.meta.url), "utf8");
        case "catalog": {
            const lists: Record<string, unknown> = {
                events: EVENTS,
                conditions: CONDITION_ATOMS,
                queries: QUERIES,
                actions: ACTIONS,
                behaviours: BEHAVIOURS,
                widgets: WIDGETS,
                schemes: SCHEMES,
                generators: GENERATORS,
                presets: PRESETS,
            };
            return JSON.stringify(lists[String(input["kind"])] ?? []);
        }
        case "example": {
            const d = bases(exclude).find((x) => x.id === input["id"]);
            return d === undefined
                ? `no example ${String(input["id"])}; examples: ${bases(exclude)
                      .map((x) => x.id)
                      .join(", ")}`
                : JSON.stringify(d.recipe);
        }
        case "spec_get":
            return input["topic"] === "conditions"
                ? specSection("rules.md", "### 2.2")
                : input["topic"] === "stat-refs"
                  ? specSection("rules.md", "### 1.2")
                  : specSection("rules.md", "### 1.1");
        case "check": {
            const f = applyOps(v1, ops, "v2").findings;
            return f.length === 0 ? "ok" : describe(f);
        }
        case "look":
            return lookChecks(applyOps(v1, ops, "v2").recipe).join("\n");
        default:
            return `no tool ${name}`;
    }
}

const RUNGS = [
    "parameter",
    "preset",
    "combination",
    "module",
    "art",
    "reinterpretation",
    "not-yet",
];

interface V2Run {
    prompt: string;
    k: number;
    plan: { needs: { need: string; rung: string; mustHave?: string }[] } | undefined;
    submits: { valid: boolean; classes: Record<string, number>; missingAtoms: string[] }[];
    validFirst: boolean;
    validAfter1: boolean;
    validAfter2: boolean;
    toolCalls: number;
    ms: number;
    timedOut: boolean;
    runs60: boolean | undefined;
    idleWins: boolean | undefined;
    recipe: Recipe | undefined;
}

async function versionTwo(
    meter: Meter,
    key: string,
    p: Prompt,
    k: number,
    v1: Recipe,
): Promise<V2Run> {
    const t0 = performance.now();
    const exclude = p.demo;
    const result: V2Run = {
        prompt: p.id,
        k,
        plan: undefined,
        submits: [],
        validFirst: false,
        validAfter1: false,
        validAfter2: false,
        toolCalls: 0,
        ms: 0,
        timedOut: false,
        runs60: undefined,
        idleWins: undefined,
        recipe: undefined,
    };
    const system = `You build version 2 of a child's game for Wishbox from version 1, by writing ops: {"op":"set","path":"<collection>.<id>.<field>","to":v}, {"op":"add","collection":"rules","value":{...}}, {"op":"remove","collection":"things","id":"..."}.
Use the generic blocks; no field exists for one genre. Conditions may be written in the text form (spec_get conditions). Use check before submit. Submit once with the full op list.
Registry:
${registryIndex()}
Presets:
${presetIndex()}`;
    const planReply = await call(
        meter,
        key,
        {
            model: SONNET,
            max_tokens: 1500,
            output_config: { effort: "low" },
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            messages: [
                {
                    role: "user",
                    content: `Child's request: ${p.text}\n\nVersion 1 is this recipe:\n${JSON.stringify(v1)}\n\nList the needs as JSON {"needs":[{"need":"...","rung":"parameter|preset|combination|module|art|reinterpretation|not-yet","mustHave":"..."}]} and nothing else.`,
                },
            ],
        },
        V2_DEADLINE_MS,
        0,
    );
    if (planReply !== undefined) {
        const plan = firstJson(textOf(planReply)) as V2Run["plan"];
        if (plan !== undefined && Array.isArray(plan.needs)) {
            result.plan = { needs: plan.needs.filter((n) => RUNGS.includes(n.rung)) };
        }
    }
    const messages: { role: "user" | "assistant"; content: unknown }[] = [
        {
            role: "user",
            content: `Child's request: ${p.text}\nPlan: ${JSON.stringify(result.plan ?? {})}\nVersion 1:\n${JSON.stringify(v1)}\nBuild version 2 with the tools, then call submit.`,
        },
    ];
    let repairs = 0;
    while (result.toolCalls < V2_TOOL_CALLS && meter.room()) {
        const left = V2_DEADLINE_MS - (performance.now() - t0);
        if (left <= 0) {
            result.timedOut = true;
            break;
        }
        const reply = await call(
            meter,
            key,
            {
                model: SONNET,
                max_tokens: 12000,
                output_config: { effort: "medium" },
                system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
                tools: TOOLS,
                messages,
            },
            left,
            0,
        );
        if (reply === undefined) {
            result.timedOut = true;
            break;
        }
        messages.push({ role: "assistant", content: reply.content });
        const uses = reply.content.filter(
            (
                b,
            ): b is {
                type: "tool_use";
                id: string;
                name: string;
                input: Record<string, unknown>;
            } => b.type === "tool_use",
        );
        if (uses.length === 0) {
            break;
        }
        const results: {
            type: "tool_result";
            tool_use_id: string;
            content: string;
            is_error?: boolean;
        }[] = [];
        let done = false;
        for (const u of uses) {
            result.toolCalls++;
            if (u.name === "submit") {
                const applied = applyOps(v1, (u.input["ops"] ?? []) as Op[], "v2");
                const valid = applied.findings.length === 0;
                result.submits.push({
                    valid,
                    classes: errorClasses(applied.findings),
                    missingAtoms: applied.findings
                        .filter((f) => f.cls === "missing-atom")
                        .map((f) => f.message),
                });
                if (valid || repairs >= V2_REPAIRS) {
                    result.recipe = valid ? applied.recipe : undefined;
                    done = true;
                    results.push({
                        type: "tool_result",
                        tool_use_id: u.id,
                        content: valid ? "accepted" : describe(applied.findings),
                        is_error: !valid,
                    });
                } else {
                    repairs++;
                    results.push({
                        type: "tool_result",
                        tool_use_id: u.id,
                        content: `rejected; fix and submit again:\n${describe(applied.findings)}`,
                        is_error: true,
                    });
                }
            } else {
                results.push({
                    type: "tool_result",
                    tool_use_id: u.id,
                    content: tool(u.name, u.input, v1, exclude),
                });
            }
        }
        const last = meter.calls[meter.calls.length - 1];
        if (last !== undefined) {
            last.toolResultChars = results.reduce((a, r) => a + r.content.length, 0);
        }
        messages.push({ role: "user", content: results });
        if (done) {
            break;
        }
    }
    const firsts = result.submits;
    result.validFirst = firsts[0]?.valid === true;
    result.validAfter1 = result.validFirst || firsts[1]?.valid === true;
    result.validAfter2 = result.validAfter1 || firsts[2]?.valid === true;
    if (result.recipe !== undefined) {
        const r60 = run(result.recipe, 1, nullPolicy, 60);
        const idle = run(result.recipe, 1, nullPolicy, 300);
        result.runs60 = r60.fault === undefined;
        result.idleWins = idle.outcome === "won";
    }
    result.ms = performance.now() - t0;
    return result;
}

async function review(
    meter: Meter,
    key: string,
    p: Prompt,
    recipe: Recipe,
): Promise<number | undefined> {
    const reply = await call(
        meter,
        key,
        {
            model: SONNET,
            max_tokens: 300,
            output_config: { effort: "low" },
            messages: [
                {
                    role: "user",
                    content: `A child asked for: "${p.text}". Here is the game recipe that was built:\n${JSON.stringify(recipe)}\nRate 1 to 5 how well it is what the child asked for (5 = exactly). Reply as JSON {"score": n, "why": "..."} only.`,
                },
            ],
        },
        60000,
        0,
    );
    const out =
        reply === undefined
            ? undefined
            : (firstJson(textOf(reply)) as { score?: number } | undefined);
    return out?.score;
}

function share(xs: boolean[]): number | null {
    return xs.length === 0 ? null : xs.filter(Boolean).length / xs.length;
}

function quantile(xs: number[], q: number): number | null {
    if (xs.length === 0) {
        return null;
    }
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? null;
}

function tally(keys: string[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const k of keys) {
        out[k] = (out[k] ?? 0) + 1;
    }
    return out;
}

function sumClasses(list: Record<string, number>[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const c of list) {
        for (const [k, n] of Object.entries(c)) {
            out[k] = (out[k] ?? 0) + n;
        }
    }
    return out;
}

// Measurements 1 to 7 of releases-and-turns.md section 7.2 over the runs that finished, and the
// four targets of section 7.3. A prompt counts as valid when its runs are valid on a majority of k.
function summarize(
    prompts: Prompt[],
    v1: V1Run[],
    v2: V2Run[],
    reviews: { prompt: string; k: number; score: number | undefined }[],
    calls: Call[],
): Record<string, unknown> {
    const isDemo = new Set(prompts.filter((p) => p.demo !== undefined).map((p) => p.id));
    const perPrompt = <T>(runs: T[], id: (r: T) => string, ok: (r: T) => boolean): string[] => {
        const by = new Map<string, boolean[]>();
        for (const r of runs) {
            by.set(id(r), [...(by.get(id(r)) ?? []), ok(r)]);
        }
        return [...by]
            .filter(([, xs]) => xs.filter(Boolean).length * 2 > xs.length)
            .map(([p]) => p);
    };
    // Only prompts with finished runs count, so a run the cap stopped is not scored as a miss.
    const ran = new Set(v1.map((r) => r.prompt));
    const promptShare = (ids: string[], set: (p: string) => boolean): number | null => {
        const all = prompts.filter((p) => ran.has(p.id) && set(p.id)).length;
        return all === 0 ? null : ids.filter(set).length / all;
    };
    const v1Valid = perPrompt(
        v1,
        (r) => r.prompt,
        (r) => r.valid,
    );
    const v2Valid2 = perPrompt(
        v2,
        (r) => r.prompt,
        (r) => r.validAfter2,
    );
    const open = (p: string): boolean => !isDemo.has(p);
    const demo = (p: string): boolean => isDemo.has(p);
    const needs = v2.flatMap((r) =>
        (r.plan?.needs ?? []).map((n) => ({ prompt: r.prompt, rung: n.rung })),
    );
    const openWith = (rung: string): number | null =>
        promptShare(
            perPrompt(
                v2,
                (r) => r.prompt,
                (r) => (r.plan?.needs ?? []).some((n) => n.rung === rung),
            ),
            open,
        );
    const byModel = (model: string): Call[] => calls.filter((c) => c.model === model);
    const tokens = (model: string): Record<string, number> => {
        const cs = byModel(model);
        return {
            calls: cs.length,
            input: cs.reduce((a, c) => a + c.usage.input_tokens, 0),
            cacheRead: cs.reduce((a, c) => a + (c.usage.cache_read_input_tokens ?? 0), 0),
            cacheWrite: cs.reduce((a, c) => a + (c.usage.cache_creation_input_tokens ?? 0), 0),
            output: cs.reduce((a, c) => a + c.usage.output_tokens, 0),
            toolResultChars: cs.reduce((a, c) => a + c.toolResultChars, 0),
        };
    };
    const latency = (model: string): Record<string, number | null> => {
        const ms = byModel(model)
            .filter((c) => !c.timedOut)
            .map((c) => c.ms);
        return { p50: quantile(ms, 0.5), p95: quantile(ms, 0.95) };
    };
    const v1CallP95 = quantile(
        v1.filter((r) => !r.timedOut).map((r) => r.ms),
        0.95,
    );
    const v2RunP50 = quantile(
        v2.map((r) => r.ms),
        0.5,
    );
    const validV2 = v2.filter((r) => r.validAfter2);
    const missing = Object.entries(
        tally(
            [
                ...new Set(
                    v2.flatMap((r) =>
                        r.submits.flatMap((s) => s.missingAtoms.map((m) => `${r.prompt}|${m}`)),
                    ),
                ),
            ].map((k) => k.slice(k.indexOf("|") + 1)),
        ),
    ).sort((a, b) => b[1] - a[1]);
    const scores = reviews.flatMap((r) => (r.score === undefined ? [] : [r.score]));
    const v1First = promptShare(v1Valid, () => true);
    const v2Demo = promptShare(v2Valid2, demo);
    const v2Open = promptShare(v2Valid2, open);
    const moduleOpen = openWith("module");
    const notYetOpen = openWith("not-yet");
    const met = (x: number | null, ok: (v: number) => boolean): string =>
        x === null ? "not run" : ok(x) ? "met" : "missed";
    return {
        runs: { v1: v1.length, v2: v2.length },
        validity: {
            v1FirstTry: v1First,
            v2ByRun: {
                first: share(v2.map((r) => r.validFirst)),
                afterOne: share(v2.map((r) => r.validAfter1)),
                afterTwo: share(v2.map((r) => r.validAfter2)),
            },
            v2WithinTwo: { demo: v2Demo, open: v2Open },
            v1Classes: sumClasses(v1.map((r) => r.classes)),
            v2FirstDraftClasses: sumClasses(
                v2.flatMap((r) => (r.submits[0] === undefined ? [] : [r.submits[0].classes])),
            ),
        },
        rungs: {
            needs: tally(needs.map((n) => n.rung)),
            openPromptsNeedingModule: moduleOpen,
            openPromptsNotYet: notYetOpen,
        },
        tokens: { [HAIKU]: tokens(HAIKU), [SONNET]: tokens(SONNET) },
        latencyMs: {
            perCall: { [HAIKU]: latency(HAIKU), [SONNET]: latency(SONNET) },
            v1CallP95,
            v2RunP50,
            v2RunP95: quantile(
                v2.map((r) => r.ms),
                0.95,
            ),
            retriedCalls: calls.filter((c) => c.retries > 0).length,
            timedOutCalls: calls.filter((c) => c.timedOut).length,
        },
        running: {
            validRuns: validV2.length,
            runs60WithoutFault: share(validV2.map((r) => r.runs60 === true)),
            idleWins: share(validV2.map((r) => r.idleWins === true)),
        },
        intent: {
            reviewed: scores.length,
            meanScore:
                scores.length === 0 ? null : scores.reduce((a, b) => a + b, 0) / scores.length,
            calibration: "not run: needs Naib's labels on a sample of 30",
        },
        missingAtoms: Object.fromEntries(missing),
        targets: {
            v1FirstTry95: met(v1First, (v) => v >= 0.95),
            v2Demo85: met(v2Demo, (v) => v >= 0.85),
            v2Open70: met(v2Open, (v) => v >= 0.7),
            modules20: met(moduleOpen, (v) => v <= 0.2),
            notYet15: met(notYetOpen, (v) => v <= 0.15),
            v1CallP95Under2800ms: met(v1CallP95, (v) => v <= 2800),
            v2RunP50Under30s: met(v2RunP50, (v) => v < 30000),
        },
    };
}

// The network is named by whoever starts the run, as `SPIKE_NETWORK`, since latency figures
// mean nothing without it.
export async function runLive(machine: Record<string, string | number>): Promise<unknown> {
    const key = process.env["ANTHROPIC_API_KEY"];
    if (key === undefined || key === "") {
        return { machine, ran: false, reason: "not run: no ANTHROPIC_API_KEY in the environment" };
    }
    const network = process.env["SPIKE_NETWORK"];
    if (network === undefined || network === "") {
        return { machine, ran: false, reason: "not run: no SPIKE_NETWORK naming the network" };
    }
    const meter = new Meter(CAP_USD);
    const prompts = loadPrompts();
    const v1: V1Run[] = [];
    const v2: V2Run[] = [];
    const reviews: { prompt: string; k: number; score: number | undefined }[] = [];
    let stopped: string | undefined;
    for (const p of prompts) {
        for (let k = 1; k <= K && stopped === undefined; k++) {
            // A request the API rejects outright stops the run, keeping the runs and spend so far.
            let one: V1Run;
            let two: V2Run;
            let score: number | undefined;
            try {
                one = await versionOne(meter, key, p, k);
                const base = one.recipe ?? pickByWords(p.text, p.demo).recipe;
                two = await versionTwo(meter, key, p, k, base);
                score =
                    two.recipe === undefined ? undefined : await review(meter, key, p, two.recipe);
            } catch (e) {
                stopped = `${p.id} run ${String(k)} failed: ${e instanceof Error ? e.message : String(e)}`;
                break;
            }
            // A run the cap cut short is left out, so no partial run counts as a miss.
            if (meter.capped) {
                stopped = `spend cap of US$${String(CAP_USD)} reached at ${p.id} run ${String(k)}`;
            } else {
                v1.push(one);
                v2.push(two);
                if (two.recipe !== undefined) {
                    reviews.push({ prompt: p.id, k, score });
                }
            }
            two.recipe = undefined;
            one.recipe = undefined;
        }
    }
    return {
        machine,
        network,
        when: new Date().toISOString(),
        ran: true,
        stopped: stopped ?? null,
        capUsd: CAP_USD,
        spentUsd: meter.spent,
        summary: summarize(prompts, v1, v2, reviews, meter.calls),
        calls: meter.calls,
        v1,
        v2,
        reviews,
    };
}
