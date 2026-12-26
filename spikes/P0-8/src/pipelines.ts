// The two new-game pipelines of releases-and-turns.md section 3, as the spike runs them.
// Version 1: one Haiku call, no tools, picks a base and presets and writes set ops inside the
// version 1 scope; the server builds and validates. Version 2: a Sonnet plan call, then a build
// loop with `schema`, `catalog`, `example`, `spec_get`, `check`, `look` and `submit`, served by a
// local MCP server, with at most two repairs. Every call goes through transport.ts on the signed-in
// subscriptions (build-plan.md D27) and is metered against the spend cap.

import {
    appendFileSync,
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import type { Demo, Op, Recipe, Stat } from "./blocks.ts";
import { COLLECTIONS } from "./blocks.ts";
import { DEMOS, PRESETS } from "./demos.ts";
import type { Preset, PresetBlocks } from "./demos.ts";
import { PROTOTYPE_FILES } from "./cores.ts";
import { nullPolicy, run } from "./interpret.ts";
import { serve } from "./mcp.ts";
import { renderStill } from "./still.ts";
import type { ToolDef, ToolReply } from "./mcp.ts";
import {
    ACTIONS,
    ANCHOR_ROLES,
    BEHAVIOURS,
    CONDITION_ATOMS,
    EVENTS,
    GENERATORS,
    QUERIES,
    SCHEMES,
    WIDGETS,
    atomNamed,
    generatorNamed,
    registryIndex,
} from "./registry.ts";
import type { AnchorRole, AtomSpec } from "./registry.ts";
import { CODEX_RESERVE_USD, askClaude, askCodex } from "./transport.ts";
import type { Answer, Usage } from "./transport.ts";
import { describe, errorClasses, validate } from "./validate.ts";
import type { Finding } from "./validate.ts";

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
const JUDGE = "gpt-6.3-astra";
const CAP_USD = spikeCap();
// Section 3.1's version 1 deadline. Through the CLI the process start-up counts too, so the call
// is only killed at V1_KILL_MS and the deadline is judged on the model time the CLI reports.
const V1_DEADLINE_MS = 3500;
const V1_KILL_MS = 30000;
const V2_DEADLINE_MS = 120000;
const V2_TOOL_CALLS = 12;
const V2_REPAIRS = 2;
const V2_TURNS = 16;
const K = 3;
// The most each call may spend (`--max-budget-usd`), reserved against the cap before it is sent.
const RESERVE = { v1: 0.1, plan: 0.5, build: 3, review: 0.3, count: 0.2 };

type Half = "tuning" | "held-out";

interface Prompt {
    id: string;
    text: string;
    demo?: string;
    kind?: string;
    half?: Half;
}

// An edit follows the open prompt `of` and changes that prompt's first accepted game.
interface Edit {
    id: string;
    of: string;
    text: string;
}

interface PromptFile {
    demo: { id: string; demo: string; text: string }[];
    open: { id: string; kind: string; text: string }[];
    edits: Edit[];
}

function loadEdits(): Edit[] {
    const file = JSON.parse(
        readFileSync(new URL("../prompts.json", import.meta.url), "utf8"),
    ) as PromptFile;
    return file.edits;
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
    const halves = splitHalves(file.open);
    return [
        ...file.demo.map((d) => ({ id: d.id, text: d.text, demo: d.demo })),
        ...file.open.map((o) => ({
            id: o.id,
            text: o.text,
            kind: o.kind,
            half: halves.get(o.id) ?? "held-out",
        })),
    ];
}

// The open prompts in a tuning half and a held-out half, fixed from their ids and drafted kinds
// alone, before any change after the third pass: sorted by kind and then id, alternate prompts go
// to each half. Changes may be judged on the tuning half only; the held-out half is the measurement.
function splitHalves(open: { id: string; kind: string }[]): Map<string, Half> {
    const sorted = [...open].sort((a, b) =>
        a.kind === b.kind ? a.id.localeCompare(b.id) : a.kind.localeCompare(b.kind),
    );
    return new Map(sorted.map((o, i) => [o.id, i % 2 === 0 ? "tuning" : "held-out"]));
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

const PRESET_KEYS = [
    "things",
    "stats",
    "rules",
    "states",
    "spawners",
    "schedules",
    "events",
    "controls",
] as const;

// Renames whole ids, in id fields and in condition and selector text alike.
function rename(v: unknown, names: Map<string, string>): unknown {
    if (typeof v === "string") {
        let s = v;
        for (const [from, to] of names) {
            s = s.replace(new RegExp(`(?<![a-z0-9-])${from}(?![a-z0-9-])`, "g"), to);
        }
        return s;
    }
    if (Array.isArray(v)) {
        return v.map((x) => rename(x, names));
    }
    if (typeof v === "object" && v !== null) {
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rename(x, names)]));
    }
    return v;
}

function mapAnchorParams(
    atom: AtomSpec | undefined,
    params: Record<string, unknown>,
    to: (anchor: string) => string,
): Record<string, unknown> {
    const ps = { ...params };
    for (const spec of atom?.params ?? []) {
        const x = ps[spec.name];
        if (spec.domain.kind === "ref" && spec.domain.of === "anchor" && typeof x === "string") {
            ps[spec.name] = to(x);
        }
    }
    return ps;
}

// Maps every anchor a block names: `anchor` fields, and action and behaviour parameters typed as
// anchors.
function mapAnchors(v: unknown, to: (anchor: string) => string): unknown {
    if (Array.isArray(v)) {
        return v.map((x) => mapAnchors(x, to));
    }
    if (typeof v !== "object" || v === null) {
        return v;
    }
    let obj = Object.fromEntries(
        Object.entries(v).map(([k, x]) => [
            k,
            k === "anchor" && typeof x === "string" ? to(x) : mapAnchors(x, to),
        ]),
    );
    const act = obj["act"];
    if (typeof act === "string") {
        obj = mapAnchorParams(atomNamed(ACTIONS, act), obj, to);
    }
    const use = obj["use"];
    const params = obj["params"];
    if (typeof use === "string" && typeof params === "object" && params !== null) {
        obj["params"] = mapAnchorParams(
            atomNamed(BEHAVIOURS, use),
            params as Record<string, unknown>,
            to,
        );
    }
    return obj;
}

const roleOf = (anchor: string): AnchorRole => ANCHOR_ROLES[anchor] ?? "area";

// The base's anchor that stands in for one its layout lacks: the same role, else an area.
function anchorFor(anchor: string, have: string[]): string {
    if (have.includes(anchor)) {
        return anchor;
    }
    const open = have.filter((a) => roleOf(a) !== "start");
    return (
        open.find((a) => roleOf(a) === roleOf(anchor)) ??
        open.find((a) => roleOf(a) === "area") ??
        open[0] ??
        anchor
    );
}

const anchorsOf = (r: Recipe): string[] =>
    r.spaces.flatMap((s) => generatorNamed(s.layout.generator)?.anchors ?? []);

// A preset is cut from a demo, so its blocks name that demo's heroes, anchors and ids. Bound to a
// base, the source's heroes become the base's first hero, each anchor the base's layout lacks
// becomes the base's anchor of the same role, an id the base already uses for something else is
// renamed, and a stat the base has on the same owner is shared.
function bindPreset(base: Recipe, preset: Preset): PresetBlocks {
    const hero = base.players.seats[0]?.hero;
    const source = DEMOS.find((d) => d.id === preset.from)?.recipe;
    const names = new Map<string, string>();
    for (const s of source?.players.seats ?? []) {
        if (hero !== undefined && s.hero !== undefined && s.hero !== hero) {
            names.set(s.hero, hero);
        }
    }
    for (const key of PRESET_KEYS) {
        const have = (base[key] ?? []) as { id: string; on?: unknown }[];
        for (const block of (preset.blocks[key] ?? []) as { id: string; on?: unknown }[]) {
            const same = have.find((h) => h.id === block.id);
            const shared =
                same === undefined ||
                JSON.stringify(same) === JSON.stringify(block) ||
                (key === "stats" && JSON.stringify(same.on) === JSON.stringify(block.on));
            if (!shared && !names.has(block.id)) {
                names.set(block.id, `${block.id}-${preset.id}`);
            }
        }
    }
    const have = anchorsOf(base);
    return mapAnchors(rename(preset.blocks, names), (a) => anchorFor(a, have)) as PresetBlocks;
}

function insertPresets(base: Recipe, ids: string[]): { recipe: Recipe; unknown: string[] } {
    const r = clone(base);
    const unknown: string[] = [];
    const picked = ids.slice(0, 2);
    const order = [
        ...new Set(
            picked.flatMap((id) => [...(PRESETS.find((x) => x.id === id)?.needs ?? []), id]),
        ),
    ];
    for (const id of order) {
        const found = PRESETS.find((x) => x.id === id);
        if (found === undefined) {
            unknown.push(id);
            continue;
        }
        const blocks = bindPreset(r, found);
        for (const key of PRESET_KEYS) {
            const have = (r[key] ?? []) as { id: string }[];
            for (const block of (blocks[key] ?? []) as { id: string }[]) {
                if (!have.some((h) => h.id === block.id)) {
                    have.push(clone(block));
                }
            }
            Object.assign(r, { [key]: have });
        }
    }
    return { recipe: r, unknown };
}

// Every preset inserted alone into every base but its own source, validated with no ops: how
// often a preset binds to a base it wasn't cut from.
interface FitRow {
    valid: number;
    of: number;
    failing: Record<string, string[]>;
}

export function presetFit(): { pairs: number; valid: number; byPreset: Record<string, FitRow> } {
    const byPreset: Record<string, FitRow> = {};
    let pairs = 0;
    let valid = 0;
    for (const p of PRESETS) {
        const row: FitRow = { valid: 0, of: 0, failing: {} };
        for (const d of DEMOS.filter((x) => x.id !== p.from)) {
            const findings = validate(insertPresets(d.recipe, [p.id]).recipe);
            row.of++;
            pairs++;
            if (findings.length === 0) {
                row.valid++;
                valid++;
            } else {
                row.failing[d.id] = findings
                    .slice(0, 3)
                    .map((f) => `${f.cls} at ${f.path}: ${f.message}`);
            }
        }
        byPreset[p.id] = row;
    }
    return { pairs, valid, byPreset };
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

// ---------- the meter ----------

// `count` is the token count of a build loop's tool results (measurement 3), not a pipeline call.
interface Call {
    model: string;
    role: "v1" | "plan" | "build" | "review" | "judge" | "count";
    wallMs: number;
    apiMs: number;
    usage: Usage;
    usd: number;
    turns: number;
    toolResultChars: number;
    toolResultTokens: number;
    stills: number;
    timedOut: boolean;
    retries: number;
    error: string | null;
}

// A subscription limit or a refused login: the run stops and keeps what it has.
class Stop extends Error {}

// One run's calls, and whether the cap refused any of them.
interface Ledger {
    calls: Call[];
    cut: boolean;
}

class Meter {
    spent = 0;
    reserved = 0;
    readonly cap: number;

    constructor(cap: number) {
        this.cap = cap;
    }

    // Reserves a call's most before it is sent, so no call, running alone or beside others, can
    // take spend past the cap. A refused call marks its run as cut.
    async metered(
        ledger: Ledger,
        model: string,
        role: Call["role"],
        reserve: number,
        send: () => Promise<Answer>,
    ): Promise<Answer | undefined> {
        if (this.spent + this.reserved + reserve > this.cap) {
            ledger.cut = true;
            return undefined;
        }
        this.reserved += reserve;
        try {
            const a = await send();
            this.spent += a.usd;
            ledger.calls.push(callOf(model, role, a));
            if (a.fatal) {
                throw new Stop(a.error ?? "the CLI refused the call");
            }
            return a;
        } finally {
            this.reserved -= reserve;
        }
    }
}

function callOf(model: string, role: Call["role"], a: Answer): Call {
    return {
        model,
        role,
        wallMs: a.wallMs,
        apiMs: a.apiMs,
        usage: a.usage,
        usd: a.usd,
        turns: a.turns,
        toolResultChars: 0,
        toolResultTokens: 0,
        stills: 0,
        timedOut: a.timedOut,
        retries: a.retries,
        error: a.error ?? null,
    };
}

// Anthropic's image token estimate, width times height over 750, for one 800 by 450 still.
const STILL_TOKENS = Math.round((800 * 450) / 750);

const COUNT_SYSTEM = "Reply with the single word ok.";
let countBaseline: number | undefined;

const inputOf = (a: Answer): number => a.usage.input + a.usage.cacheRead + a.usage.cacheWrite;

// The CLI has no token count, so a build loop's tool-result text is counted by sending it to the
// same model as one prompt and taking the input tokens above an empty prompt's, measured once.
async function countTokens(meter: Meter, ledger: Ledger, texts: string[]): Promise<number> {
    const text = texts.filter((t) => t !== "").join("\n\n");
    if (text === "") {
        return 0;
    }
    const ask = (prompt: string): Promise<Answer | undefined> =>
        meter.metered(ledger, SONNET, "count", RESERVE.count, () =>
            askClaude({
                model: SONNET,
                system: COUNT_SYSTEM,
                prompt,
                effort: "low",
                maxTurns: 1,
                maxUsd: RESERVE.count,
                deadlineMs: 60000,
            }),
        );
    if (countBaseline === undefined) {
        const base = await ask(".");
        countBaseline = base?.ok === true ? inputOf(base) : undefined;
    }
    const a = await ask(text);
    return a?.ok === true && countBaseline !== undefined
        ? Math.max(0, inputOf(a) - countBaseline)
        : 0;
}

const range = (s: Stat): string =>
    `${s.id} ${String(s.min ?? "")}..${String(s.max ?? "")} from ${String(s.start)}`;

// Each base with what version 1's set ops may name: its hero, things, stats with their ranges,
// spawners and anchors.
function baseIndex(exclude: string | undefined): string {
    const lines = bases(exclude).map((d) => {
        const r = d.recipe;
        const spawners = (r.spawners ?? []).map((s) => s.id);
        return `- ${d.id}: ${r.meta.title}; family ${d.facets.family}; space ${d.facets.space}; control ${d.facets.control}; verbs ${d.facets.verbs.join("/")}; goal ${d.facets.goal}; hero ${r.players.seats[0]?.hero ?? "none"}; things ${r.things.map((t) => t.id).join(", ")}; stats ${r.stats.map(range).join(", ")}; spawners ${spawners.length === 0 ? "none" : spawners.join(", ")}; anchors ${anchorsOf(r).join(", ")}`;
    });
    return lines.join("\n");
}

// A preset whose rules name its source's hero only binds to a base with a hero.
function needsHero(p: Preset): boolean {
    const source = DEMOS.find((d) => d.id === p.from)?.recipe;
    const heroes = (source?.players.seats ?? []).flatMap((s) =>
        s.hero === undefined ? [] : [s.hero],
    );
    const text = JSON.stringify(p.blocks);
    return heroes.some((h) => new RegExp(`(?<![a-z0-9-])${h}(?![a-z0-9-])`).test(text));
}

function presetIndex(): string {
    return PRESETS.map((p) => {
        const adds = [
            ...(p.blocks.things ?? []).map((t) => t.id),
            ...(p.blocks.stats ?? []).map((s) => `stat ${s.id}`),
            ...(p.blocks.rules ?? []).map((r) => `rule ${r.id}`),
        ];
        const notes = [
            ...(needsHero(p) ? ["needs a base with a hero"] : []),
            ...(p.needs.length > 0 ? [`brings ${p.needs.join(", ")}`] : []),
        ];
        return `- ${p.id}: ${p.doc} (adds ${adds.join(", ")}${notes.length > 0 ? `; ${notes.join("; ")}` : ""})`;
    }).join("\n");
}

const V1_SYSTEM = (
    exclude: string | undefined,
): string => `You turn a child's game idea into version 1 of a game for Wishbox, a game maker for ages 7 to 12.
You don't write a recipe. You pick the closest base game, at most two presets, and set ops that give it the child's cast, look and numbers.

Reply with one JSON object and nothing else:
{"intent": {"facets": {"family": string, "space": string, "control": string, "goal": string, "players": number}, "cast": string[], "mustHave": string[] (at most 3: the cast the child named and what they said happens), "niceToHave": string[], "avoid": string[]},
 "base": "<base id>", "presets": ["<preset id>", ...], "ops": [{"op": "set", "path": "<collection>.<element id>.<field>...", "to": <value>}]}
Keep it short: one to three words per intent entry, and at most 8 ops, only for the cast's looks and names, the world, the title and numbers the child asked for.

Version 1 may only set: things.<id>.look.character|part|prop|shape|tint, things.<id>.body.speed|r|jump, stats.<id>.start|min|max|label|perSecond, spaces.<id>.layout.seed|params.<name>, spawners.<id>.count, look.world, look.finish, meta.title.
Only name ids the chosen base lists (or a preset adds). A stat's start stays inside its range; change min or max with it if needed.
A preset that needs a hero only goes on a base with a hero.
Lengths are world units (1 is about a metre). Speeds 0.5 to 12. Keep numbers near the base's own.

Bases:
${baseIndex(exclude)}

Presets:
${presetIndex()}

Registry:
${registryIndex()}`;

const V1_SCHEMA = {
    type: "object",
    properties: {
        intent: {
            type: "object",
            properties: {
                facets: {
                    type: "object",
                    properties: {
                        family: { type: "string" },
                        space: { type: "string" },
                        control: { type: "string" },
                        goal: { type: "string" },
                        players: { type: "number" },
                    },
                },
                cast: { type: "array", items: { type: "string" } },
                mustHave: { type: "array", items: { type: "string" }, maxItems: 3 },
                niceToHave: { type: "array", items: { type: "string" } },
                avoid: { type: "array", items: { type: "string" } },
            },
            required: ["mustHave"],
        },
        base: { type: "string" },
        presets: { type: "array", items: { type: "string" }, maxItems: 2 },
        ops: {
            type: "array",
            maxItems: 8,
            items: {
                type: "object",
                properties: {
                    op: { type: "string", enum: ["set"] },
                    path: { type: "string" },
                    to: {},
                },
                required: ["op", "path", "to"],
            },
        },
    },
    required: ["intent", "base", "presets", "ops"],
};

interface RunCheck {
    runs60: boolean;
    idleWins: boolean;
}

function runCheck(r: Recipe): RunCheck {
    const r60 = run(r, 1, nullPolicy, 60);
    const idle = run(r, 1, nullPolicy, 300);
    return { runs60: r60.fault === undefined, idleWins: idle.outcome === "won" };
}

const firstErrors = (fs: Finding[]): string[] =>
    fs.slice(0, 6).map((f) => `${f.cls} at ${f.path}: ${f.message}`);

// An error without its path and quoted names, so like errors tally together.
const errorKind = (e: string): string =>
    e
        .replace(/ at [^:]*:/, ":")
        .replace(/"[^"]*"/g, "…")
        .replace(/\d+(\.\d+)?/g, "n");

interface V1Run {
    prompt: string;
    k: number;
    base: string | undefined;
    presets: string[];
    timedOut: boolean;
    overDeadline: boolean;
    parsed: boolean;
    valid: boolean;
    classes: Record<string, number>;
    errors: string[];
    apiMs: number;
    wallMs: number;
    mustHave: string[];
    check: RunCheck | undefined;
    recipe: Recipe | undefined;
}

async function versionOne(meter: Meter, ledger: Ledger, p: Prompt, k: number): Promise<V1Run> {
    const exclude = p.demo;
    const a = await meter.metered(ledger, HAIKU, "v1", RESERVE.v1, () =>
        askClaude({
            model: HAIKU,
            system: V1_SYSTEM(exclude),
            prompt: p.text,
            effort: "low",
            schema: V1_SCHEMA,
            maxTurns: 3,
            maxUsd: RESERVE.v1,
            deadlineMs: V1_KILL_MS,
        }),
    );
    const out =
        a?.ok === true
            ? (a.structured as
                  | {
                        base?: string;
                        presets?: string[];
                        ops?: Op[];
                        intent?: { mustHave?: string[] };
                    }
                  | undefined)
            : undefined;
    const timing = {
        apiMs: a?.apiMs ?? 0,
        wallMs: a?.wallMs ?? 0,
        timedOut: a?.timedOut ?? false,
        overDeadline: a === undefined || a.timedOut || a.apiMs > V1_DEADLINE_MS,
    };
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
            ...timing,
            parsed: true,
            valid: false,
            classes: { reference: 1 },
            errors: [`no base ${String(out?.base)}`],
            mustHave: [],
            check: undefined,
            recipe: undefined,
        };
    }
    const inserted = insertPresets(base.recipe, out?.presets ?? []);
    const applied = applyOps(inserted.recipe, out?.ops ?? [], "v1");
    // A reply that failed or held no JSON falls back to the word match so version 2 still has a
    // base, but it is not a valid version 1.
    const findings: Finding[] = [
        ...(out === undefined
            ? [
                  {
                      cls: "shape" as const,
                      path: "",
                      message: a === undefined ? "no reply" : (a.error ?? "reply holds no JSON"),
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
    const valid = findings.length === 0;
    return {
        prompt: p.id,
        k,
        base: base.id,
        presets: out?.presets ?? [],
        ...timing,
        parsed: out !== undefined,
        valid,
        classes: errorClasses(findings),
        errors: firstErrors(findings),
        mustHave: out?.intent?.mustHave ?? [],
        check: valid ? runCheck(applied.recipe) : undefined,
        recipe: applied.recipe,
    };
}

// ---------- version 2 ----------

const TOOLS: ToolDef[] = [
    {
        name: "schema",
        description: "The block schema as TypeScript types (stored and draft forms).",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    {
        name: "catalog",
        description: "Registry entries of one kind with parameters and docs.",
        inputSchema: {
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
        inputSchema: {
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
        inputSchema: {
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
        inputSchema: {
            type: "object",
            properties: { ops: { type: "array", items: { type: "object" } } },
            required: ["ops"],
            additionalProperties: false,
        },
    },
    {
        name: "look",
        description:
            "A still of the draft drawn by the prototype's renderer, with a caption and the look checks (looks present, hero size, things that look alike).",
        inputSchema: {
            type: "object",
            properties: { ops: { type: "array", items: { type: "object" } } },
            required: ["ops"],
            additionalProperties: false,
        },
    },
    {
        name: "submit",
        description: "Submit the final ops for version 2.",
        inputSchema: {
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

function tool(name: string, input: Record<string, unknown>, exclude: string | undefined): string {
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

interface Submit {
    valid: boolean;
    classes: Record<string, number>;
    errors: string[];
    missingAtoms: string[];
}

interface ToolLog {
    name: string;
    chars: number;
    // The result text, kept so the parent can count its tokens.
    text?: string;
    still?: boolean;
    submit?: Submit;
    draft?: Submit;
    final?: boolean;
    recipe?: Recipe;
}

// The build loop's tools as a stdio MCP server, run as `node src/main.ts tools <dir>` by the
// `claude -p` child. It reads the run's version 1 from <dir>/input.json, enforces the tool-call
// and repair limits, and appends every call to <dir>/log.jsonl for the parent to read.
export async function serveBuildTools(dir: string): Promise<void> {
    const input = JSON.parse(readFileSync(join(dir, "input.json"), "utf8")) as {
        v1: Recipe;
        exclude: string | null;
    };
    const exclude = input.exclude ?? undefined;
    let used = 0;
    let repairs = 0;
    let done = false;
    const log = (entry: ToolLog): void => {
        appendFileSync(join(dir, "log.jsonl"), `${JSON.stringify(entry)}\n`);
    };
    const reply = (
        name: string,
        text: string,
        isError: boolean,
        extra: Partial<ToolLog>,
    ): ToolReply => {
        log({ name, chars: text.length, text, ...extra });
        return { text, isError };
    };
    await serve(TOOLS, async (name, args) => {
        if (done) {
            return reply(name, "Version 2 is already submitted. Stop now.", true, {});
        }
        used++;
        if (used > V2_TOOL_CALLS) {
            done = true;
            return reply(name, "The tool-call limit is reached. Stop now.", true, {});
        }
        if (name === "look") {
            const draft = applyOps(input.v1, (args["ops"] ?? []) as Op[], "v2").recipe;
            const checks = `Checks: ${lookChecks(draft).join("; ")}`;
            try {
                const s = await renderStill(draft);
                return {
                    ...reply(name, `${s.caption}\n${checks}`, false, { still: true }),
                    png: s.png,
                };
            } catch (e) {
                const why = e instanceof Error ? e.message : String(e);
                return reply(name, `No still: ${why}\n${checks}`, false, { still: false });
            }
        }
        if (name !== "submit" && name !== "check") {
            return reply(name, tool(name, args, exclude), false, {});
        }
        const applied = applyOps(input.v1, (args["ops"] ?? []) as Op[], "v2");
        const valid = applied.findings.length === 0;
        const draft: Submit = {
            valid,
            classes: errorClasses(applied.findings),
            errors: firstErrors(applied.findings),
            missingAtoms: applied.findings
                .filter((f) => f.cls === "missing-atom")
                .map((f) => f.message),
        };
        if (name === "check") {
            return reply(name, valid ? "ok" : describe(applied.findings), false, { draft });
        }
        const submit = draft;
        if (valid || repairs >= V2_REPAIRS) {
            done = true;
            return reply(
                name,
                valid ? "accepted. Stop now." : `${describe(applied.findings)}\nFinal. Stop now.`,
                !valid,
                { submit, final: true, ...(valid ? { recipe: applied.recipe } : {}) },
            );
        }
        repairs++;
        return reply(name, `rejected; fix and submit again:\n${describe(applied.findings)}`, true, {
            submit,
        });
    });
}

const ENTRY = fileURLToPath(new URL("./main.ts", import.meta.url));

interface V2Run {
    prompt: string;
    k: number;
    plan: { needs: { need: string; rung: string; mustHave?: string }[] } | undefined;
    submits: Submit[];
    // Every draft the validator saw, `check` and `submit` alike, in order: the first is the
    // first try, the next two are the repairs measurement 1 counts.
    drafts: Submit[];
    validFirst: boolean;
    validAfter1: boolean;
    validAfter2: boolean;
    submitValidFirst: boolean;
    toolCalls: number;
    toolsUsed: Record<string, number>;
    ms: number;
    timedOut: boolean;
    stopReason: string | null;
    check: RunCheck | undefined;
    recipe: Recipe | undefined;
}

const PLAN_SCHEMA = {
    type: "object",
    properties: {
        needs: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    need: { type: "string" },
                    rung: { type: "string", enum: RUNGS },
                    mustHave: { type: "string" },
                },
                required: ["need", "rung"],
            },
        },
    },
    required: ["needs"],
};

// The ladder of engine-flexibility.md section 7.2, as the plan step reads it. Its examples share
// no prompt or close paraphrase with prompts.json (demos, open prompts and edits), as F11 requires.
const LADDER = `Rungs, cheapest first:
- parameter: a number or setting ("jump higher", "a longer timer", "a purple sky").
- preset: a preset's blocks copied in ("give me three lives").
- combination: blocks combined in a new way ("the scarecrow turns round whenever the bell rings": a states block and an event).
- module: code, only for behaviour no block can express ("the weathervane always points at the heaviest crate").
- art: a look the library doesn't have ("a lighthouse knitted from wool").
- reinterpretation: the nearest game the blocks make that keeps the child's picture and feeling, said plainly ("my socks go on holiday" becomes guiding two socks across the laundry room to find each other).
- not-yet: only when no rung above gives the child something they would recognise as their idea (printing a real certificate, switching on the bedroom lights).
Before marking a need not-yet, check the bases: flying, swimming, driving, rolling, stacking, throwing, walking in 3D, two players and playing to a beat already have bases or body modes, so a need like that is a combination or a reinterpretation.
Body modes: none, path, grid, plat2d, free2d, char3d, vehicle, forces (rolling), rigid (stacking), rope, ballistic (throwing, bouncing balls).`;

function v2System(exclude: string | undefined): string {
    return `You build version 2 of a child's game for Wishbox from version 1, by writing ops: {"op":"set","path":"<collection>.<id>.<field>","to":v}, {"op":"add","collection":"rules","value":{...}}, {"op":"remove","collection":"things","id":"..."}.
Use the generic blocks; no field exists for one genre. Conditions may be written in the text form (spec_get conditions). Use check before submit. Submit once with the full op list. When submit answers, stop and reply with one word.
${LADDER}
Bases (golden games; the example tool returns any of them):
${baseIndex(exclude)}
Registry:
${registryIndex()}
Presets:
${presetIndex()}`;
}

async function versionTwo(
    meter: Meter,
    ledger: Ledger,
    p: Prompt,
    k: number,
    v1: Recipe,
): Promise<V2Run> {
    const t0 = performance.now();
    const result: V2Run = {
        prompt: p.id,
        k,
        plan: undefined,
        submits: [],
        drafts: [],
        validFirst: false,
        validAfter1: false,
        validAfter2: false,
        submitValidFirst: false,
        toolCalls: 0,
        toolsUsed: {},
        ms: 0,
        timedOut: false,
        stopReason: null,
        check: undefined,
        recipe: undefined,
    };
    const system = v2System(p.demo);
    const plan = await meter.metered(ledger, SONNET, "plan", RESERVE.plan, () =>
        askClaude({
            model: SONNET,
            system,
            prompt: `Child's request: ${p.text}\n\nVersion 1 is this recipe:\n${JSON.stringify(v1)}\n\nList the needs, each with the rung that meets it.`,
            effort: "low",
            schema: PLAN_SCHEMA,
            maxTurns: 3,
            maxUsd: RESERVE.plan,
            deadlineMs: V2_DEADLINE_MS,
        }),
    );
    if (plan !== undefined) {
        const out = plan.structured as V2Run["plan"];
        if (plan.ok && out !== undefined && Array.isArray(out.needs)) {
            result.plan = { needs: out.needs.filter((n) => RUNGS.includes(n.rung)) };
        }
    }
    const left = V2_DEADLINE_MS - (performance.now() - t0);
    const dir = mkdtempSync(join(tmpdir(), "p0-8-tools-"));
    let buildCall: Call | undefined;
    let toolTexts: string[] = [];
    try {
        writeFileSync(join(dir, "input.json"), JSON.stringify({ v1, exclude: p.demo ?? null }));
        const build =
            left <= 0
                ? undefined
                : await meter.metered(ledger, SONNET, "build", RESERVE.build, () =>
                      askClaude({
                          model: SONNET,
                          system,
                          prompt: `Child's request: ${p.text}\nPlan: ${JSON.stringify(result.plan ?? {})}\nVersion 1:\n${JSON.stringify(v1)}\nBuild version 2 with the tools, then call submit.`,
                          effort: "medium",
                          mcp: { command: process.execPath, args: [ENTRY, "tools", dir] },
                          maxTurns: V2_TURNS,
                          maxUsd: RESERVE.build,
                          deadlineMs: left,
                      }),
                  );
        const logFile = join(dir, "log.jsonl");
        const log: ToolLog[] = existsSync(logFile)
            ? readFileSync(logFile, "utf8")
                  .split("\n")
                  .filter((l) => l !== "")
                  .map((l) => JSON.parse(l) as ToolLog)
            : [];
        if (build !== undefined) {
            const last = ledger.calls[ledger.calls.length - 1];
            if (last !== undefined) {
                last.toolResultChars = log.reduce((n, e) => n + e.chars, 0);
                last.stills = log.filter((e) => e.still === true).length;
                buildCall = last;
                toolTexts = log.map((e) => e.text ?? "");
            }
            result.timedOut = build.timedOut;
            result.stopReason = build.error ?? null;
        } else {
            result.timedOut = left <= 0;
            result.stopReason = left <= 0 ? "deadline" : "spend cap";
        }
        result.toolCalls = log.length;
        result.toolsUsed = tally(log.map((e) => e.name));
        result.submits = log.flatMap((e) => (e.submit === undefined ? [] : [e.submit]));
        result.drafts = log.flatMap((e) => {
            const d = e.draft ?? e.submit;
            return d === undefined ? [] : [d];
        });
        result.recipe = log.find((e) => e.final === true && e.recipe !== undefined)?.recipe;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    const s = result.drafts;
    result.submitValidFirst = result.submits[0]?.valid === true;
    result.validFirst = s[0]?.valid === true;
    result.validAfter1 = result.validFirst || s[1]?.valid === true;
    result.validAfter2 = result.validAfter1 || s[2]?.valid === true;
    if (result.recipe !== undefined) {
        result.check = runCheck(result.recipe);
    }
    result.ms = performance.now() - t0;
    // Counted after the run's clock stops, so the count call adds nothing to its latency.
    if (buildCall !== undefined) {
        buildCall.toolResultTokens =
            (await countTokens(meter, ledger, toolTexts)) + buildCall.stills * STILL_TOKENS;
    }
    return result;
}

const SCORE_SCHEMA = {
    type: "object",
    properties: {
        score: { type: "integer", minimum: 1, maximum: 5 },
        why: { type: "string" },
    },
    required: ["score", "why"],
    additionalProperties: false,
};

const reviewPrompt = (p: Prompt, recipe: Recipe): string =>
    `A child asked for: "${p.text}". Here is the game recipe that was built:\n${JSON.stringify(recipe)}\nRate 1 to 5 how well it is what the child asked for (5 = exactly), with a one-sentence reason.`;

interface Score {
    score: number | undefined;
    why: string;
}

function scoreOf(a: Answer | undefined): Score {
    const out = a?.ok === true ? (a.structured as { score?: number; why?: string }) : undefined;
    return { score: out?.score, why: out?.why ?? a?.error ?? "" };
}

// The reviewer agent of measurement 6, a Claude call.
async function review(meter: Meter, ledger: Ledger, p: Prompt, recipe: Recipe): Promise<Score> {
    const a = await meter.metered(ledger, SONNET, "review", RESERVE.review, () =>
        askClaude({
            model: SONNET,
            system: "You review games made for children aged 7 to 12 against what the child asked for.",
            prompt: reviewPrompt(p, recipe),
            effort: "low",
            schema: SCORE_SCHEMA,
            maxTurns: 3,
            maxUsd: RESERVE.review,
            deadlineMs: 60000,
        }),
    );
    return scoreOf(a);
}

// The independent second judge for the intent calibration, which must not be Claude.
async function judge(meter: Meter, ledger: Ledger, p: Prompt, recipe: Recipe): Promise<Score> {
    const a = await meter.metered(ledger, JUDGE, "judge", CODEX_RESERVE_USD, () =>
        askCodex({
            model: JUDGE,
            prompt: `You review games made for children aged 7 to 12. Use no tools. ${reviewPrompt(p, recipe)}`,
            schema: SCORE_SCHEMA,
            effort: "low",
            deadlineMs: 180000,
        }),
    );
    return scoreOf(a);
}

function share(xs: boolean[]): number | null {
    return xs.length === 0 ? null : xs.filter(Boolean).length / xs.length;
}

// Every p50 and p95 the spike reports: linear interpolation between closest ranks, at rank
// q * (n - 1) of the sorted values counted from 0 (Hyndman and Fan type 7, numpy's default).
export const QUANTILE_METHOD =
    "linear interpolation between closest ranks at rank q * (n - 1) from 0 (Hyndman and Fan type 7)";

export function quantile(xs: number[], q: number): number | null {
    if (xs.length === 0) {
        return null;
    }
    const s = [...xs].sort((a, b) => a - b);
    const at = q * (s.length - 1);
    const lo = s[Math.floor(at)] ?? 0;
    const hi = s[Math.ceil(at)] ?? lo;
    return lo + (hi - lo) * (at - Math.floor(at));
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

// ---------- the live run ----------

interface RunRecord {
    kind: "run";
    prompt: string;
    k: number;
    v1: V1Run;
    v2: V2Run;
    review: Score | null;
    calls: Call[];
}

interface JudgeRecord {
    kind: "judge";
    prompt: string;
    k: number;
    claude: number | null;
    codex: Score;
    calls: Call[];
}

// A follow-up request of walkthrough-goose.md section 9, built by version 2's loop as an edit of
// the first accepted game of the prompt it follows.
interface EditRecord {
    kind: "edit";
    prompt: string;
    k: number;
    of: string;
    v2: V2Run;
    calls: Call[];
}

type LiveRecord = RunRecord | JudgeRecord | EditRecord;

const CHECKPOINT = new URL("../results/live-runs.jsonl", import.meta.url);

// Earlier full passes, kept beside the current one; their spend counts against the same cap.
const EARLIER_PASSES = ["live-pass1.jsonl", "live-pass2.jsonl", "live-pass3.jsonl"].map(
    (f) => new URL(`../results/${f}`, import.meta.url),
);

function loadRecords(file: URL): LiveRecord[] {
    return existsSync(file)
        ? readFileSync(file, "utf8")
              .split("\n")
              .filter((l) => l !== "")
              .map((l) => JSON.parse(l) as LiveRecord)
        : [];
}

const loadCheckpoint = (): LiveRecord[] => loadRecords(CHECKPOINT);

const spendOf = (records: LiveRecord[]): number =>
    records.flatMap((r) => r.calls).reduce((a, c) => a + c.usd, 0);

// Measurements 1 to 7 of releases-and-turns.md section 7.2 over the runs that finished, and the
// four targets of section 7.3. A prompt counts as valid when its runs are valid on a majority of k.
function summarize(prompts: Prompt[], records: LiveRecord[]): Record<string, unknown> {
    const runs = records.filter((r): r is RunRecord => r.kind === "run");
    const judged = records.filter((r): r is JudgeRecord => r.kind === "judge");
    const v1 = runs.map((r) => r.v1);
    const v2 = runs.map((r) => r.v2);
    const edits = records.filter((r): r is EditRecord => r.kind === "edit");
    const calls = [...runs, ...judged].flatMap((r) => r.calls);
    const isDemo = new Set(prompts.filter((p) => p.demo !== undefined).map((p) => p.id));
    const perPrompt = <T>(xs: T[], id: (r: T) => string, ok: (r: T) => boolean): string[] => {
        const by = new Map<string, boolean[]>();
        for (const r of xs) {
            by.set(id(r), [...(by.get(id(r)) ?? []), ok(r)]);
        }
        return [...by]
            .filter(([, bs]) => bs.filter(Boolean).length * 2 > bs.length)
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
    const halfOf = new Map(prompts.map((p) => [p.id, p.half]));
    const inHalf =
        (h: Half) =>
        (p: string): boolean =>
            halfOf.get(p) === h;
    const heldOut = inHalf("held-out");
    const tuning = inHalf("tuning");
    const needs = v2.flatMap((r) =>
        (r.plan?.needs ?? []).map((n) => ({ prompt: r.prompt, rung: n.rung })),
    );
    const promptsWith = (rung: string): string[] =>
        perPrompt(
            v2,
            (r) => r.prompt,
            (r) => (r.plan?.needs ?? []).some((n) => n.rung === rung),
        );
    const openWith = (rung: string, set: (p: string) => boolean): number | null =>
        promptShare(promptsWith(rung), set);
    const byHalf = (ids: string[]): Record<string, string[]> => ({
        tuning: ids.filter(tuning),
        heldOut: ids.filter(heldOut),
    });
    const tokens = (cs: Call[]): Record<string, number> => ({
        calls: cs.length,
        input: cs.reduce((a, c) => a + c.usage.input, 0),
        cacheRead: cs.reduce((a, c) => a + c.usage.cacheRead, 0),
        cacheWrite: cs.reduce((a, c) => a + c.usage.cacheWrite, 0),
        output: cs.reduce((a, c) => a + c.usage.output, 0),
        toolResultChars: cs.reduce((a, c) => a + c.toolResultChars, 0),
        toolResultTokens: cs.reduce((a, c) => a + c.toolResultTokens, 0),
        stills: cs.reduce((a, c) => a + c.stills, 0),
        usd: cs.reduce((a, c) => a + c.usd, 0),
    });
    const roles = ["v1", "plan", "build", "review", "judge", "count"] as const;
    const byRole = (role: Call["role"]): Call[] => calls.filter((c) => c.role === role);
    const latency = (cs: Call[]): Record<string, number | null> => {
        const done = cs.filter((c) => !c.timedOut);
        return {
            wallP50: quantile(
                done.map((c) => c.wallMs),
                0.5,
            ),
            wallP95: quantile(
                done.map((c) => c.wallMs),
                0.95,
            ),
            apiP50: quantile(
                done.map((c) => c.apiMs),
                0.5,
            ),
            apiP95: quantile(
                done.map((c) => c.apiMs),
                0.95,
            ),
        };
    };
    const v1CallP95 = quantile(
        v1.filter((r) => !r.timedOut).map((r) => r.apiMs),
        0.95,
    );
    const v2RunP50 = quantile(
        v2.map((r) => r.ms),
        0.5,
    );
    const missing = Object.entries(
        tally(
            [
                ...new Set(
                    v2.flatMap((r) =>
                        r.drafts.flatMap((s) => s.missingAtoms.map((m) => `${r.prompt}|${m}`)),
                    ),
                ),
            ].map((k) => k.slice(k.indexOf("|") + 1)),
        ),
    ).sort((a, b) => b[1] - a[1]);
    const scores = runs.flatMap((r) => (r.review?.score === undefined ? [] : [r.review.score]));
    const pairs = judged.flatMap((j) =>
        j.claude === null || j.codex.score === undefined ? [] : [[j.claude, j.codex.score]],
    );
    const gap = pairs.map(([a, b]) => Math.abs((a ?? 0) - (b ?? 0)));
    const validV1 = v1.filter((r) => r.valid);
    const validV2 = v2.filter((r) => r.check !== undefined);
    const v1First = promptShare(v1Valid, () => true);
    const v1Measured = promptShare(v1Valid, (p) => demo(p) || heldOut(p));
    const v2Demo = promptShare(v2Valid2, demo);
    const v2Open = promptShare(v2Valid2, open);
    const v2HeldOut = promptShare(v2Valid2, heldOut);
    const moduleHeldOut = openWith("module", heldOut);
    const notYetHeldOut = openWith("not-yet", heldOut);
    const met = (x: number | null, ok: (v: number) => boolean): string =>
        x === null ? "not run" : ok(x) ? "met" : "missed";
    return {
        runs: { v1: v1.length, v2: v2.length, prompts: ran.size },
        halves: {
            note: "open prompts split by splitHalves; the targets on open prompts read the held-out half",
            tuning: prompts.filter((p) => tuning(p.id)).map((p) => p.id),
            heldOut: prompts.filter((p) => heldOut(p.id)).map((p) => p.id),
        },
        validity: {
            v1FirstTry: v1First,
            v1FirstTryByGroup: {
                demo: promptShare(v1Valid, demo),
                tuning: promptShare(v1Valid, tuning),
                heldOut: promptShare(v1Valid, heldOut),
                demoAndHeldOut: v1Measured,
            },
            // As section 3.1 scores it, where a call past the deadline falls back to the word match.
            v1FirstTryWithinDeadline: promptShare(
                perPrompt(
                    v1,
                    (r) => r.prompt,
                    (r) => r.valid && !r.overDeadline,
                ),
                () => true,
            ),
            v1ByRun: share(v1.map((r) => r.valid)),
            v1PresetsUsed: share(v1.map((r) => r.presets.length > 0)),
            v1ByRunWithPresets: share(v1.filter((r) => r.presets.length > 0).map((r) => r.valid)),
            v1ByRunWithoutPresets: share(
                v1.filter((r) => r.presets.length === 0).map((r) => r.valid),
            ),
            v1Errors: tally(v1.flatMap((r) => r.errors.map(errorKind))),
            v2FirstDraftErrors: tally(
                v2.flatMap((r) => (r.drafts[0]?.errors ?? []).map(errorKind)),
            ),
            v2ByRun: {
                first: share(v2.map((r) => r.validFirst)),
                afterOne: share(v2.map((r) => r.validAfter1)),
                afterTwo: share(v2.map((r) => r.validAfter2)),
                firstSubmit: share(v2.map((r) => r.submitValidFirst)),
                accepted: share(v2.map((r) => r.check !== undefined)),
                draftsP50: quantile(
                    v2.map((r) => r.drafts.length),
                    0.5,
                ),
            },
            v2WithinTwo: {
                demo: v2Demo,
                open: v2Open,
                tuning: promptShare(v2Valid2, tuning),
                heldOut: v2HeldOut,
            },
            v2NeverSubmitted: v2.filter((r) => r.submits.length === 0).length,
            v1Classes: sumClasses(v1.map((r) => r.classes)),
            v2FirstDraftClasses: sumClasses(
                v2.flatMap((r) => (r.drafts[0] === undefined ? [] : [r.drafts[0].classes])),
            ),
        },
        rungs: {
            needs: tally(needs.map((n) => n.rung)),
            openPromptsNeedingModule: {
                all: openWith("module", open),
                tuning: openWith("module", tuning),
                heldOut: moduleHeldOut,
                prompts: byHalf(promptsWith("module")),
            },
            openPromptsNotYet: {
                all: openWith("not-yet", open),
                tuning: openWith("not-yet", tuning),
                heldOut: notYetHeldOut,
                prompts: byHalf(promptsWith("not-yet")),
            },
        },
        tokens: Object.fromEntries(roles.map((r) => [r, tokens(byRole(r))])),
        latencyMs: {
            note: "measured through the claude and codex CLIs, so not representative (D27); wall includes process start-up, api is the CLI's own model time",
            percentiles: QUANTILE_METHOD,
            perCall: Object.fromEntries(roles.map((r) => [r, latency(byRole(r))])),
            v1CallApiP95: v1CallP95,
            v1OverDeadline: v1.filter((r) => r.overDeadline).length,
            v2RunP50,
            v2RunP95: quantile(
                v2.map((r) => r.ms),
                0.95,
            ),
            v2ToolCallsP50: quantile(
                v2.map((r) => r.toolCalls),
                0.5,
            ),
            retriedCalls: calls.filter((c) => c.retries > 0).length,
            timedOutCalls: calls.filter((c) => c.timedOut).length,
        },
        running: {
            v1: {
                validRuns: validV1.length,
                runs60WithoutFault: share(validV1.map((r) => r.check?.runs60 === true)),
                idleWins: share(validV1.map((r) => r.check?.idleWins === true)),
            },
            v2: {
                validRuns: validV2.length,
                runs60WithoutFault: share(validV2.map((r) => r.check?.runs60 === true)),
                idleWins: share(validV2.map((r) => r.check?.idleWins === true)),
            },
        },
        intent: {
            reviewed: scores.length,
            meanScore:
                scores.length === 0 ? null : scores.reduce((a, b) => a + b, 0) / scores.length,
            scores: tally(scores.map(String)),
            secondJudge: {
                model: JUDGE,
                pairs: pairs.length,
                exact: share(gap.map((g) => g === 0)),
                withinOne: share(gap.map((g) => g <= 1)),
                meanGap: gap.length === 0 ? null : gap.reduce((a, b) => a + b, 0) / gap.length,
            },
            calibration: "pending: needs Naib's labels on a sample of 30 games",
        },
        missingAtoms: Object.fromEntries(missing),
        edits: {
            runs: edits.length,
            validWithinTwo: share(edits.map((e) => e.v2.validAfter2)),
            validFirst: share(edits.map((e) => e.v2.validFirst)),
            byEdit: Object.fromEntries(
                [...new Set(edits.map((e) => e.prompt))].map((id) => {
                    const es = edits.filter((e) => e.prompt === id);
                    return [
                        id,
                        {
                            validWithinTwo: es.filter((e) => e.v2.validAfter2).length,
                            of: es.length,
                            rungs: tally(
                                es.flatMap((e) => (e.v2.plan?.needs ?? []).map((n) => n.rung)),
                            ),
                        },
                    ];
                }),
            ),
            usd: edits.flatMap((e) => e.calls).reduce((a, c) => a + c.usd, 0),
        },
        // The open-prompt targets read the held-out half, and version 1's reads the demos with it.
        targets: {
            v1FirstTry95: met(v1Measured, (v) => v >= 0.95),
            v2Demo85: met(v2Demo, (v) => v >= 0.85),
            v2Open70: met(v2HeldOut, (v) => v >= 0.7),
            modules20: met(moduleHeldOut, (v) => v <= 0.2),
            notYet15: met(notYetHeldOut, (v) => v <= 0.15),
            v1CallP95Under2800ms: met(v1CallP95, (v) => v <= 2800),
            v2RunP50Under30s: met(v2RunP50, (v) => v < 30000),
        },
    };
}

// Recomputes the saved summaries of the second and third passes from their run records, so every
// pass's figures come from the same code, the percentile method included.
export function resummarize(): void {
    const prompts = loadPrompts();
    for (const pass of ["live-pass2", "live-pass3"]) {
        const file = new URL(`../results/${pass}.json`, import.meta.url);
        const saved = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
        const records = loadRecords(new URL(`../results/${pass}.jsonl`, import.meta.url));
        const out = { ...saved, summary: summarize(prompts, records) };
        writeFileSync(file, `${JSON.stringify(out, null, 4)}\n`);
    }
}

const pause = (ms: number): Promise<void> =>
    new Promise((done) => {
        setTimeout(done, ms);
    });

// One run of one prompt: version 1, version 2 from it (or from the word match if it failed), and
// the reviewer on a valid version 2.
async function oneRun(
    meter: Meter,
    p: Prompt,
    k: number,
): Promise<{ record: RunRecord; cut: boolean }> {
    const ledger: Ledger = { calls: [], cut: false };
    const one = await versionOne(meter, ledger, p, k);
    const base = one.recipe ?? pickByWords(p.text, p.demo).recipe;
    one.recipe = undefined;
    const two = await versionTwo(meter, ledger, p, k, base);
    const score = two.recipe === undefined ? null : await review(meter, ledger, p, two.recipe);
    return {
        record: {
            kind: "run",
            prompt: p.id,
            k,
            v1: one,
            v2: two,
            review: score,
            calls: ledger.calls,
        },
        cut: ledger.cut,
    };
}

// The network is named by whoever starts the run, as `SPIKE_NETWORK`. The run resumes from
// results/live-runs.jsonl, so a stop (the cap, a usage limit) loses nothing already finished.
// SPIKE_CONCURRENCY runs (default 2) go at once, with SPIKE_PAUSE_MS between a worker's runs.
export async function runLive(machine: Record<string, string | number>): Promise<unknown> {
    const network = process.env["SPIKE_NETWORK"] ?? "";
    const workers = Number(process.env["SPIKE_CONCURRENCY"] ?? "2");
    const gapMs = Number(process.env["SPIKE_PAUSE_MS"] ?? "5000");
    const prompts = loadPrompts();
    const records = loadCheckpoint();
    const meter = new Meter(CAP_USD);
    const earlierUsd = EARLIER_PASSES.reduce((a, f) => a + spendOf(loadRecords(f)), 0);
    meter.spent = earlierUsd + spendOf(records);
    const key = (kind: string, prompt: string, k: number): string =>
        `${kind}|${prompt}|${String(k)}`;
    const have = new Set(records.map((r) => key(r.kind, r.prompt, r.k)));
    const save = (r: LiveRecord): void => {
        records.push(r);
        appendFileSync(CHECKPOINT, `${JSON.stringify(r)}\n`);
    };
    let stopped: string | undefined;
    const pool = async <T>(jobs: T[], work: (job: T) => Promise<void>): Promise<void> => {
        const queue = [...jobs];
        await Promise.all(
            Array.from({ length: Math.max(1, workers) }, async () => {
                for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
                    if (stopped !== undefined) {
                        return;
                    }
                    try {
                        await work(job);
                    } catch (e) {
                        stopped = e instanceof Error ? e.message : String(e);
                        return;
                    }
                    await pause(gapMs);
                }
            }),
        );
    };
    const runJobs = prompts.flatMap((p) =>
        Array.from({ length: K }, (_, i) => ({ p, k: i + 1 })).filter(
            (j) => !have.has(key("run", j.p.id, j.k)),
        ),
    );
    await pool(runJobs, async ({ p, k }) => {
        const { record: r, cut } = await oneRun(meter, p, k);
        // A run the cap cut short is left out, so no partial run counts as a miss.
        if (cut) {
            throw new Error(
                `spend cap of US$${String(CAP_USD)} reached at ${p.id} run ${String(k)}`,
            );
        }
        save(r);
        process.stderr.write(
            `${p.id} ${String(k)}: v1 ${r.v1.valid ? "valid" : "invalid"}, v2 ${r.v2.validAfter2 ? "valid" : "invalid"}, US$${meter.spent.toFixed(2)}\n`,
        );
    });
    // The second judge scores each prompt's first run with a valid version 2.
    const judgeJobs = prompts.flatMap((p) => {
        const first = records
            .filter((r): r is RunRecord => r.kind === "run" && r.prompt === p.id)
            .filter((r) => r.v2.recipe !== undefined)
            .sort((a, b) => a.k - b.k)[0];
        return first === undefined || have.has(key("judge", p.id, first.k)) ? [] : [{ p, first }];
    });
    if (stopped === undefined) {
        await pool(judgeJobs, async ({ p, first }) => {
            const ledger: Ledger = { calls: [], cut: false };
            const recipe = first.v2.recipe;
            if (recipe === undefined) {
                return;
            }
            const codex = await judge(meter, ledger, p, recipe);
            if (ledger.cut) {
                throw new Error(`spend cap of US$${String(CAP_USD)} reached judging ${p.id}`);
            }
            save({
                kind: "judge",
                prompt: p.id,
                k: first.k,
                claude: first.review?.score ?? null,
                codex,
                calls: ledger.calls,
            });
        });
    }
    const editJobs = loadEdits().flatMap((e) => {
        const game = records
            .filter((r): r is RunRecord => r.kind === "run" && r.prompt === e.of)
            .filter((r) => r.v2.recipe !== undefined)
            .sort((a, b) => a.k - b.k)[0]?.v2.recipe;
        return game === undefined
            ? []
            : Array.from({ length: K }, (_, i) => ({ e, k: i + 1, game })).filter(
                  (j) => !have.has(key("edit", e.id, j.k)),
              );
    });
    if (stopped === undefined) {
        await pool(editJobs, async ({ e, k, game }) => {
            const ledger: Ledger = { calls: [], cut: false };
            const two = await versionTwo(
                meter,
                ledger,
                { id: e.id, text: `Change the current game: ${e.text}` },
                k,
                game,
            );
            if (ledger.cut) {
                throw new Error(`spend cap of US$${String(CAP_USD)} reached at ${e.id}`);
            }
            save({ kind: "edit", prompt: e.id, k, of: e.of, v2: two, calls: ledger.calls });
            process.stderr.write(
                `${e.id} ${String(k)}: ${two.validAfter2 ? "valid" : "invalid"}, US$${meter.spent.toFixed(2)}\n`,
            );
        });
    }
    return {
        machine,
        prototype: PROTOTYPE_FILES,
        network: network === "" ? null : network,
        networkNote:
            network === ""
                ? "pending: SPIKE_NETWORK not named by Naib; latency is not representative in any case (D27)"
                : "latency is not representative: measured through the CLIs (D27)",
        transport: "claude -p and codex exec on the signed-in subscriptions (build-plan.md D27)",
        concurrency: workers,
        when: new Date().toISOString(),
        ran: true,
        complete:
            stopped === undefined &&
            records.filter((r) => r.kind === "run").length === prompts.length * K,
        stopped: stopped ?? null,
        capUsd: CAP_USD,
        spentUsd: meter.spent - earlierUsd,
        spentAllPassesUsd: meter.spent,
        summary: summarize(prompts, records),
    };
}
