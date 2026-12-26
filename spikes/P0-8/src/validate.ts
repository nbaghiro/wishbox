// The throwaway validator: schema shape, `Ref` resolution, domains, selector cardinality, stat
// reference defaults and parsing condition text into trees. Every error carries a class, so the
// spike can report error classes per draft (releases-and-turns.md section 7.2, measurement 1).

import type {
    Action,
    BehaviourEntry,
    Cond,
    CondInput,
    Owner,
    Recipe,
    Rule,
    Selector,
    SelectorInput,
    StatRef,
    Thing,
} from "./blocks.ts";
import { TextError, parseCond, parseNum, parseSelector } from "./conditions.ts";
import {
    ACTIONS,
    BEHAVIOURS,
    CONDITION_ATOMS,
    EVENTS,
    LIBRARY,
    QUERIES,
    SCHEMES,
    WIDGETS,
    atomNamed,
    generatorNamed,
} from "./registry.ts";
import type { AtomSpec, ParamSpec } from "./registry.ts";

export type ErrorClass =
    | "shape"
    | "reference"
    | "domain"
    | "cardinality"
    | "stat-ref"
    | "condition-parse"
    | "missing-atom"
    | "goal";

export interface Finding {
    cls: ErrorClass;
    path: string;
    message: string;
}

const ID = /^[a-z][a-z0-9-]{0,31}$/;

// A draft's values come from model output, so a field typed as a string may hold anything.
const shown = (v: unknown): string => String(v);

const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

// The containers the checker walks, each as a path and the shape it must have. A draft missing
// one is reported before any check reads it.
const CONTAINERS: { at: string[]; kind: "object" | "array" }[] = [
    { at: ["meta"], kind: "object" },
    { at: ["players"], kind: "object" },
    { at: ["players", "seats"], kind: "array" },
    { at: ["players", "outcome"], kind: "object" },
    { at: ["spaces"], kind: "array" },
    { at: ["spaces", "*", "layout"], kind: "object" },
    { at: ["things"], kind: "array" },
    { at: ["things", "*", "tags"], kind: "array" },
    { at: ["things", "*", "body"], kind: "object" },
    { at: ["things", "*", "look"], kind: "object" },
    { at: ["stats"], kind: "array" },
    { at: ["stats", "*", "on"], kind: "object" },
    { at: ["rules"], kind: "array" },
    { at: ["rules", "*", "when"], kind: "object" },
    { at: ["rules", "*", "do"], kind: "array" },
    { at: ["states", "*", "states"], kind: "array" },
    { at: ["states", "*", "transitions"], kind: "array" },
    { at: ["schedules", "*", "rows"], kind: "array" },
    { at: ["graphs", "*", "nodes"], kind: "array" },
    { at: ["graphs", "*", "edges"], kind: "array" },
    { at: ["controls"], kind: "array" },
    { at: ["view"], kind: "object" },
    { at: ["view", "camera"], kind: "object" },
    { at: ["view", "hud"], kind: "array" },
    { at: ["look"], kind: "object" },
];

function unreadable(draft: unknown): Finding[] {
    const out: Finding[] = [];
    const walk = (v: unknown, rest: string[], path: string, kind: "object" | "array"): void => {
        const [head, ...tail] = rest;
        if (head === undefined) {
            if (kind === "array" ? !Array.isArray(v) : !isObject(v)) {
                out.push({ cls: "shape", path, message: `${path} must be an ${kind}` });
            }
        } else if (head === "*") {
            for (const [i, x] of (Array.isArray(v) ? v : []).entries()) {
                walk(x, tail, `${path}.${String(i)}`, kind);
            }
        } else if (isObject(v)) {
            walk(v[head], tail, path === "" ? head : `${path}.${head}`, kind);
        }
    };
    for (const c of CONTAINERS) {
        walk(draft, c.at, "", c.kind);
    }
    return out;
}

// What `self` can be at a point in a rule: the game, a player, or instances of these templates.
type SelfSet = { game: boolean; player: boolean; things: Set<string>; unknown: boolean };

const noneSelf = (): SelfSet => ({ game: false, player: false, things: new Set(), unknown: false });

class Checker {
    readonly out: Finding[] = [];
    private readonly r: Recipe;
    private readonly things: Map<string, Thing>;
    private readonly tags: Set<string>;
    private readonly stats: Map<string, Owner>;
    private readonly events: Set<string>;
    private readonly machines: Map<string, Set<string>>;
    private readonly anchors: Set<string>;
    private readonly options: Set<string>;
    private readonly nodes: Map<string, Set<string>>;
    private readonly seats: number;

    constructor(r: Recipe) {
        this.r = r;
        this.things = new Map(r.things.map((t) => [t.id, t]));
        this.tags = new Set(r.things.flatMap((t) => t.tags));
        this.stats = new Map(r.stats.map((s) => [s.id, s.on]));
        this.events = new Set([...EVENTS.map((e) => e.name), ...(r.events ?? []).map((e) => e.id)]);
        this.machines = new Map(
            (r.states ?? []).map((m) => [m.id, new Set(m.states.map((s) => s.id))]),
        );
        this.anchors = new Set(
            r.spaces.flatMap((s) => generatorNamed(s.layout.generator)?.anchors ?? []),
        );
        this.options = new Set(
            r.controls.flatMap((c) => [
                ...(c.options ?? []).map((o) => o.id),
                ...(c.palette ?? []).map((p) => p.id),
            ]),
        );
        this.nodes = new Map(
            (r.graphs ?? []).map((g) => [g.id, new Set(g.nodes.map((n) => n.id))]),
        );
        this.seats = r.players.seats.length;
    }

    add(cls: ErrorClass, path: string, message: string): void {
        this.out.push({ cls, path, message });
    }

    run(): void {
        const r = this.r;
        this.ids();
        this.players();
        this.spaces();
        for (const t of r.things) {
            this.thing(t);
        }
        for (const s of r.stats) {
            this.stat(s.id, s.on, s.start, s.min, s.max);
        }
        for (const rule of r.rules) {
            this.rule(rule, `rules.${rule.id}`);
        }
        this.statesBlocks();
        this.schedulesAndSpawners();
        this.slotsAndGraphs();
        this.controlsAndView();
        this.goals();
    }

    private ids(): void {
        const cols: [string, { id: string }[] | undefined][] = [
            ["things", this.r.things],
            ["stats", this.r.stats],
            ["events", this.r.events],
            ["rules", this.r.rules],
            ["states", this.r.states],
            ["schedules", this.r.schedules],
            ["spawners", this.r.spawners],
            ["slots", this.r.slots],
            ["graphs", this.r.graphs],
            ["controls", this.r.controls],
            ["spaces", this.r.spaces],
        ];
        for (const [name, items] of cols) {
            const seen = new Set<string>();
            for (const item of items ?? []) {
                if (typeof item.id !== "string" || !ID.test(item.id)) {
                    this.add(
                        "shape",
                        `${name}.${shown(item.id)}`,
                        `id "${shown(item.id)}" does not match ^[a-z][a-z0-9-]{0,31}$`,
                    );
                } else if (seen.has(item.id)) {
                    this.add("shape", `${name}.${item.id}`, `duplicate id "${item.id}" in ${name}`);
                }
                seen.add(item.id);
            }
        }
    }

    private players(): void {
        const p = this.r.players;
        if (!Array.isArray(p.seats) || p.seats.length === 0 || p.seats.length > 8) {
            this.add("domain", "players.seats", "a game has 1 to 8 seats");
            return;
        }
        for (const s of p.seats) {
            if (!/^p[1-8]$/.test(s.id)) {
                this.add("reference", `players.seats.${s.id}`, "seat ids are p1 to p8");
            }
            if (s.hero !== undefined && !this.things.has(s.hero)) {
                this.add(
                    "reference",
                    `players.seats.${s.id}.hero`,
                    this.near("thing", s.hero, [...this.things.keys()]),
                );
            }
        }
    }

    private spaces(): void {
        for (const s of this.r.spaces) {
            const gen = generatorNamed(s.layout.generator);
            if (gen === undefined) {
                this.add(
                    "missing-atom",
                    `spaces.${s.id}.layout.generator`,
                    `no generator "${shown(s.layout.generator)}"`,
                );
            } else if (!gen.kinds.includes(s.kind)) {
                this.add(
                    "domain",
                    `spaces.${s.id}.kind`,
                    `${gen.name} makes ${gen.kinds.join(" or ")} spaces, not ${s.kind}`,
                );
            }
            if (typeof s.layout.seed !== "number") {
                this.add("shape", `spaces.${s.id}.layout.seed`, "a layout needs a numeric seed");
            }
        }
        if (!LIBRARY.worlds.includes(this.r.look.world)) {
            this.add(
                "reference",
                "look.world",
                this.near("world", this.r.look.world, LIBRARY.worlds),
            );
        }
        if (this.r.look.finish !== undefined && !LIBRARY.finishes.includes(this.r.look.finish)) {
            this.add(
                "reference",
                "look.finish",
                this.near("finish", this.r.look.finish, LIBRARY.finishes),
            );
        }
    }

    private near(kind: string, id: unknown, have: string[]): string {
        const s = String(id);
        let best = "";
        let score = -1;
        for (const h of have) {
            let common = 0;
            while (common < Math.min(h.length, s.length) && h[common] === s[common]) {
                common++;
            }
            const sc = common * 2 - Math.abs(h.length - s.length);
            if (sc > score) {
                score = sc;
                best = h;
            }
        }
        return best === "" ? `no ${kind} "${s}"` : `no ${kind} "${s}"; nearest is "${best}"`;
    }

    private thing(t: Thing): void {
        const p = `things.${t.id}`;
        if (!Array.isArray(t.tags) || typeof t.body !== "object" || typeof t.look !== "object") {
            this.add("shape", p, "a thing needs tags, body and look");
            return;
        }
        if (t.count === "one" || t.count === "per-seat") {
            if (t.start === undefined) {
                this.add("shape", `${p}.start`, `a "${t.count}" thing needs a start anchor`);
            } else if (!this.anchors.has(t.start.anchor)) {
                this.add(
                    "reference",
                    `${p}.start.anchor`,
                    this.near("anchor", t.start.anchor, [...this.anchors]),
                );
            }
        }
        const modes = [
            "none",
            "path",
            "grid",
            "plat2d",
            "free2d",
            "char3d",
            "vehicle",
            "forces",
            "rigid",
            "rope",
            "ballistic",
        ];
        if (!modes.includes(t.body.mode)) {
            this.add("domain", `${p}.body.mode`, `mode must be one of ${modes.join(", ")}`);
        }
        this.range(`${p}.body.speed`, t.body.speed, 0, 15);
        this.range(`${p}.body.r`, t.body.r, 0.05, 4);
        this.range(`${p}.body.jump`, t.body.jump, 0, 20);
        for (const s of t.stats ?? []) {
            const on = this.stats.get(s.stat);
            if (on === undefined) {
                this.add(
                    "reference",
                    `${p}.stats.${s.stat}`,
                    this.near("stat", s.stat, [...this.stats.keys()]),
                );
            } else if (
                !(on.kind === "thing" && on.thing === t.id) &&
                !(on.kind === "tag" && t.tags.includes(on.tag))
            ) {
                this.add(
                    "stat-ref",
                    `${p}.stats.${s.stat}`,
                    `${s.stat} isn't an instance stat of ${t.id}, so it can't be overridden here`,
                );
            }
        }
        const self: SelfSet = { ...noneSelf(), things: new Set([t.id]) };
        for (const b of t.behaviours ?? []) {
            this.behaviour(b, `${p}.behaviours`, self);
        }
    }

    private range(path: string, v: unknown, min: number, max: number): void {
        if (v === undefined) {
            return;
        }
        if (typeof v !== "number" || Number.isNaN(v)) {
            this.add("domain", path, "expected a number");
        } else if (v < min || v > max) {
            this.add("domain", path, `${String(v)} is outside ${String(min)} to ${String(max)}`);
        }
    }

    private stat(id: string, on: Owner, start: number, min?: number, max?: number): void {
        const p = `stats.${id}`;
        if (
            typeof on !== "object" ||
            !["game", "player", "team", "thing", "tag"].includes(on.kind)
        ) {
            this.add("shape", `${p}.on`, "a stat's owner kind is game, player, team, thing or tag");
            return;
        }
        if (on.kind === "thing" && !this.things.has(on.thing)) {
            this.add(
                "reference",
                `${p}.on.thing`,
                this.near("thing", on.thing, [...this.things.keys()]),
            );
        }
        if (on.kind === "tag" && !this.tags.has(on.tag)) {
            this.add("reference", `${p}.on.tag`, this.near("tag", on.tag, [...this.tags]));
        }
        if (typeof start !== "number") {
            this.add("shape", `${p}.start`, "a stat needs a numeric start");
        } else if ((min !== undefined && start < min) || (max !== undefined && start > max)) {
            this.add("domain", `${p}.start`, "start is outside min and max");
        }
    }

    // ---------- selectors, conditions and stat references ----------

    private selector(input: SelectorInput | undefined, path: string): Selector | undefined {
        if (input === undefined) {
            return undefined;
        }
        if (typeof input === "string") {
            try {
                return this.checkSel(parseSelector(input), path);
            } catch (e) {
                this.textError(e, path);
                return undefined;
            }
        }
        if (typeof input !== "object" || typeof (input as { sel?: unknown }).sel !== "string") {
            this.add("shape", path, "a selector is an object with a sel field, or its text form");
            return undefined;
        }
        return this.checkSel(input, path);
    }

    private textError(e: unknown, path: string): void {
        if (e instanceof TextError) {
            this.add(e.code, path, `${e.message}${e.at >= 0 ? ` at ${String(e.at)}` : ""}`);
        } else {
            this.add("condition-parse", path, String(e));
        }
    }

    private checkSel(s: Selector, path: string): Selector {
        switch (s.sel) {
            case "thing":
                if (!this.things.has(s.thing)) {
                    this.add(
                        "reference",
                        path,
                        this.near("thing", s.thing, [...this.things.keys()]),
                    );
                }
                break;
            case "tag":
                if (!this.tags.has(s.tag)) {
                    this.add("reference", path, this.near("tag", s.tag, [...this.tags]));
                }
                break;
            case "player":
                if (!this.r.players.seats.some((x) => x.id === s.seat)) {
                    this.add("reference", path, `no seat ${s.seat}`);
                }
                break;
            case "owner":
            case "hero":
            case "team-of":
            case "members":
                if (s.of !== undefined) {
                    this.checkSel(s.of, path);
                }
                break;
            case "query": {
                const q = atomNamed(QUERIES, s.query);
                if (q === undefined) {
                    this.add("missing-atom", path, `no query "${s.query}"`);
                } else {
                    this.params(q, s.params, path, noneSelf());
                }
                break;
            }
            case "viewer":
                if (!path.startsWith("view")) {
                    this.add("domain", path, "viewer is allowed only in the view");
                }
                break;
            default:
                break;
        }
        return s;
    }

    one(s: Selector, self: SelfSet): boolean {
        switch (s.sel) {
            case "tag":
            case "each-player":
            case "each-team":
            case "members":
                return false;
            case "hero":
                return (
                    this.seats <= 1 ||
                    (s.of !== undefined
                        ? this.one(s.of, self)
                        : self.player && !self.game && self.things.size === 0)
                );
            case "thing": {
                const t = this.things.get(s.thing);
                return (
                    t !== undefined &&
                    (t.count === "one" || (t.count === "per-seat" && this.seats <= 1))
                );
            }
            case "query":
                return s.query === "nearest";
            default:
                return true;
        }
    }

    private selfOf(s: Selector | undefined, ctx: SelfSet): SelfSet {
        const out = noneSelf();
        if (s === undefined) {
            out.unknown = true;
            return out;
        }
        switch (s.sel) {
            case "thing":
                out.things.add(s.thing);
                break;
            case "tag":
                for (const t of this.r.things) {
                    if (t.tags.includes(s.tag)) {
                        out.things.add(t.id);
                    }
                }
                break;
            case "hero":
                for (const seat of this.r.players.seats) {
                    if (seat.hero !== undefined) {
                        out.things.add(seat.hero);
                    }
                }
                break;
            case "each-player":
            case "player":
            case "instigator":
                out.player = true;
                break;
            case "game":
                out.game = true;
                break;
            case "self":
                return ctx;
            default:
                out.unknown = true;
        }
        return out;
    }

    private statRef(ref: StatRef, path: string, self: SelfSet, needOne: boolean): void {
        const on = this.stats.get(ref.stat);
        if (on === undefined) {
            this.add("reference", path, this.near("stat", ref.stat, [...this.stats.keys()]));
            return;
        }
        const of = this.selector(ref.of, `${path}.of`);
        if (on.kind === "game") {
            if (ref.of !== undefined) {
                this.add("stat-ref", path, `${ref.stat} is a game stat, so it takes no of`);
            }
            return;
        }
        if (of !== undefined) {
            if (needOne && !this.one(of, self)) {
                this.add(
                    "cardinality",
                    path,
                    `${ref.stat} of ... can select several owners here; use sum(...), max(...) or any(...)`,
                );
            }
            return;
        }
        if (self.unknown) {
            return;
        }
        if (on.kind === "player" || on.kind === "team") {
            const perSeat = [...self.things].every((t) => this.things.get(t)?.count === "per-seat");
            if (self.game || (!self.player && (self.things.size === 0 || !perSeat))) {
                this.add(
                    "stat-ref",
                    path,
                    `${ref.stat} is a ${on.kind} stat and self here has no owner; write ${ref.stat} of owner(...) or of a player`,
                );
            }
            return;
        }
        const covered = [...self.things].every((t) => {
            const thing = this.things.get(t);
            return (
                thing !== undefined &&
                ((on.kind === "thing" && on.thing === t) ||
                    (on.kind === "tag" && thing.tags.includes(on.tag)))
            );
        });
        if (self.game || self.player || self.things.size === 0 || !covered) {
            this.add(
                "stat-ref",
                path,
                `${ref.stat} is an instance stat that self doesn't carry here; write ${ref.stat} of <selector>`,
            );
        }
    }

    cond(input: CondInput | undefined, path: string, self: SelfSet, num = false): Cond | undefined {
        if (input === undefined) {
            return undefined;
        }
        let c: Cond;
        if (typeof input === "string") {
            try {
                c = num ? parseNum(input) : parseCond(input);
            } catch (e) {
                this.textError(e, path);
                return undefined;
            }
        } else {
            c = input;
        }
        this.walk(c, path, self);
        return c;
    }

    private walk(c: Cond, path: string, self: SelfSet): void {
        if (typeof c !== "object") {
            return;
        }
        if ("stat" in c) {
            this.statRef(c, path, self, true);
        } else if ("agg" in c) {
            if (c.agg === "count") {
                this.selector(c.of, path);
            } else if (c.agg === "any" || c.agg === "all") {
                const of = this.selector(c.of, path);
                this.walk(c.where, path, this.selfOf(of, self));
            } else if ("over" in c) {
                this.statRef(c.over, path, self, false);
            }
        } else if ("atom" in c) {
            const a = atomNamed(CONDITION_ATOMS, c.atom);
            if (a === undefined) {
                this.add("missing-atom", path, `no condition atom "${c.atom}"`);
            } else {
                this.params(a, c.params, path, self);
            }
        } else if ("query" in c) {
            const q = atomNamed(QUERIES, c.query);
            if (q === undefined) {
                this.add("missing-atom", path, `no query "${c.query}"`);
            } else {
                this.params(q, c.params, path, self);
            }
        } else if ("math" in c) {
            for (const a of c.args) {
                this.walk(a, path, self);
            }
        } else if ("cmp" in c) {
            this.walk(c.l, path, self);
            this.walk(c.r, path, self);
        } else if ("and" in c) {
            for (const a of c.and) {
                this.walk(a, path, self);
            }
        } else if ("or" in c) {
            for (const a of c.or) {
                this.walk(a, path, self);
            }
        } else if ("not" in c) {
            this.walk(c.not, path, self);
        } else if ("match" in c) {
            if (!this.options.has(c.is)) {
                this.add("reference", path, this.near("option", c.is, [...this.options]));
            }
        }
    }

    private params(
        atom: AtomSpec,
        given: Record<string, unknown>,
        path: string,
        self: SelfSet,
    ): void {
        for (const spec of atom.params) {
            const v = given[spec.name];
            const at = `${path}.${spec.name}`;
            if (v === undefined) {
                if (spec.optional !== true) {
                    this.add("shape", at, `${atom.name} needs ${spec.name}`);
                }
                continue;
            }
            this.param(spec, v, at, self);
        }
        for (const k of Object.keys(given)) {
            if (
                k !== "act" &&
                k !== "use" &&
                k !== "id" &&
                !atom.params.some((p) => p.name === k)
            ) {
                this.add(
                    "shape",
                    `${path}.${k}`,
                    `${atom.name} has no parameter ${k}; it takes ${atom.params.map((p) => p.name).join(", ")}`,
                );
            }
        }
    }

    private param(spec: ParamSpec, v: unknown, at: string, self: SelfSet): void {
        const d = spec.domain;
        switch (d.kind) {
            case "selector": {
                const s = this.selector(v as SelectorInput, at);
                if (s !== undefined && spec.one === true && !this.one(s, self)) {
                    this.add(
                        "cardinality",
                        at,
                        `${spec.name} must select at most one; use nearest(..., from: self)`,
                    );
                }
                break;
            }
            case "num":
                this.range(at, v, d.min ?? -1e9, d.max ?? 1e9);
                break;
            case "expr":
                if (v !== "all" && typeof v !== "number") {
                    this.cond(v as CondInput, at, self, true);
                }
                break;
            case "cond":
                this.cond(v as CondInput, at, self);
                break;
            case "stat":
                if (typeof v === "string") {
                    try {
                        const parsed = parseNum(v);
                        if (typeof parsed === "object" && "stat" in parsed) {
                            this.statRef(parsed, at, self, true);
                        } else {
                            this.add("shape", at, "expected a stat reference");
                        }
                    } catch (e) {
                        this.textError(e, at);
                    }
                } else if (typeof v === "object" && v !== null && "stat" in v) {
                    this.statRef(v as StatRef, at, self, true);
                } else {
                    this.add("shape", at, "expected a stat reference");
                }
                break;
            case "ref":
                this.refParam(d.of, v, at);
                break;
            case "enum":
                if (typeof v !== "string" || !d.values.includes(v)) {
                    this.add("domain", at, `expected one of ${d.values.join(", ")}`);
                }
                break;
            case "text":
                if (typeof v !== "string" || v.length > 120) {
                    this.add("domain", at, "text is a string of at most 120 characters");
                }
                break;
        }
    }

    private refParam(kind: string, v: unknown, at: string): void {
        if (typeof v !== "string") {
            this.add("shape", at, `expected a ${kind} id`);
            return;
        }
        const pools: Record<string, string[]> = {
            stat: [...this.stats.keys()],
            thing: [...this.things.keys()],
            tag: [...this.tags],
            machine: [...this.machines.keys()],
            state: [...this.machines.values()].flatMap((s) => [...s]),
            event: [...this.events],
            anchor: [...this.anchors],
            schedule: (this.r.schedules ?? []).map((s) => s.id),
            slots: (this.r.slots ?? []).map((s) => s.id),
            graph: [...this.nodes.keys()],
            node: [...this.nodes.values()].flatMap((s) => [...s]),
            control: this.r.controls.map((c) => c.id),
            option: [...this.options],
        };
        const pool = pools[kind];
        if (pool !== undefined && !pool.includes(v)) {
            this.add("reference", at, this.near(kind, v, pool));
        }
    }

    private behaviour(b: BehaviourEntry, path: string, self: SelfSet): void {
        const a = atomNamed(BEHAVIOURS, b.use);
        if (a === undefined) {
            this.add("missing-atom", `${path}.${b.use}`, `no behaviour "${shown(b.use)}"`);
            return;
        }
        this.params(a, b.params ?? {}, `${path}.${b.use}`, self);
    }

    // ---------- rules ----------

    private ruleSelf(rule: Rule): SelfSet {
        const w = rule.when as Record<string, unknown>;
        if ("becomes" in w) {
            const each = w["each"];
            if (each === undefined) {
                return { ...noneSelf(), game: true };
            }
            return this.selfOf(
                this.selector(each as SelectorInput, `rules.${rule.id}.when.each`),
                noneSelf(),
            );
        }
        if ("every" in w) {
            return this.selfOf(
                this.selector(w["on"] as SelectorInput, `rules.${rule.id}.when.on`),
                noneSelf(),
            );
        }
        const ev = w["event"];
        const party = (k: string): SelfSet =>
            this.selfOf(
                this.selector(w[k] as SelectorInput, `rules.${rule.id}.when.${k}`),
                noneSelf(),
            );
        switch (ev) {
            case "touch":
                return party("a");
            case "collect":
            case "hit":
                return party("by");
            case "hurt":
            case "removed":
            case "spawned":
                return party("who");
            case "stat-zero":
            case "stat-max":
            case "stat-changed": {
                const on = this.stats.get(String(w["stat"]));
                const out = noneSelf();
                if (on === undefined) {
                    out.unknown = true;
                } else if (on.kind === "game") {
                    out.game = true;
                } else if (on.kind === "player" || on.kind === "team") {
                    out.player = true;
                } else if (on.kind === "thing") {
                    out.things.add(on.thing);
                } else {
                    return this.selfOf({ sel: "tag", tag: on.tag }, noneSelf());
                }
                return out;
            }
            case "input":
            case "place":
            case "choice":
            case "seat-join":
                return this.selfOf({ sel: "hero" }, noneSelf());
            case "schedule-entry":
            case "schedule-end":
            case "beat":
                return { ...noneSelf(), game: true };
            default:
                return { ...noneSelf(), unknown: true };
        }
    }

    rule(rule: Rule, path: string): void {
        if (typeof rule.when !== "object" || !Array.isArray(rule.do)) {
            this.add("shape", path, "a rule needs when and do");
            return;
        }
        this.range(`${path}.priority`, rule.priority, -10, 10);
        const w = rule.when as Record<string, unknown>;
        const self = this.ruleSelf(rule);
        if ("becomes" in w) {
            this.cond(w["becomes"] as CondInput, `${path}.when.becomes`, self);
        } else if ("every" in w) {
            this.range(`${path}.when.every`, w["every"], 0.1, 600);
        } else if (typeof w["event"] === "string") {
            const ev = w["event"];
            const spec = atomNamed(EVENTS, ev);
            if (spec === undefined) {
                if (!this.events.has(ev)) {
                    this.add(
                        "reference",
                        `${path}.when.event`,
                        this.near("event", ev, [...this.events]),
                    );
                }
            } else {
                const filters = Object.fromEntries(
                    Object.entries(w).filter(([k]) => k !== "event"),
                );
                this.params(spec, filters, `${path}.when`, self);
            }
        } else {
            this.add("shape", `${path}.when`, "a trigger has event, every or becomes");
        }
        this.cond(rule.if, `${path}.if`, self);
        for (const [i, a] of rule.do.entries()) {
            this.action(a, `${path}.do.${String(i)}`, self);
        }
    }

    private action(a: Action, path: string, self: SelfSet): void {
        const spec = atomNamed(ACTIONS, a.act);
        if (spec === undefined) {
            this.add("missing-atom", path, `no action "${shown(a.act)}"`);
            return;
        }
        if (spec.name === "change-stat" || spec.name === "set-stat") {
            const of = a["of"] as SelectorInput | undefined;
            const ref: StatRef =
                of === undefined
                    ? { stat: String(a["stat"]) }
                    : {
                          stat: String(a["stat"]),
                          of: this.selector(of, `${path}.of`) ?? { sel: "self" },
                      };
            this.statRef(ref, `${path}.stat`, self, false);
            const amount = spec.name === "change-stat" ? a["by"] : a["to"];
            if (typeof amount !== "number") {
                this.cond(
                    amount as CondInput,
                    `${path}.${spec.name === "change-stat" ? "by" : "to"}`,
                    self,
                    true,
                );
            }
            return;
        }
        this.params(spec, a, path, self);
    }

    // ---------- the other blocks ----------

    private statesBlocks(): void {
        for (const m of this.r.states ?? []) {
            const p = `states.${m.id}`;
            const names = new Set(m.states.map((s) => s.id));
            if (!names.has(m.start)) {
                this.add("reference", `${p}.start`, this.near("state", m.start, [...names]));
            }
            const self = this.ownerSelf(m.on);
            for (const s of m.states) {
                for (const b of s.behaviours ?? []) {
                    this.behaviour(b, `${p}.states.${s.id}.behaviours`, self);
                }
            }
            for (const [i, t] of m.transitions.entries()) {
                const tp = `${p}.transitions.${String(i)}`;
                for (const end of [t.from, t.to]) {
                    if (!names.has(end)) {
                        this.add("reference", tp, this.near("state", end, [...names]));
                    }
                }
                if (t.on !== undefined && !this.events.has(t.on)) {
                    this.add("reference", `${tp}.on`, this.near("event", t.on, [...this.events]));
                }
                if (t.on === undefined && t.if === undefined && t.after === undefined) {
                    this.add("shape", tp, "a transition needs on, if or after");
                }
                this.cond(t.if, `${tp}.if`, self);
            }
        }
    }

    private ownerSelf(on: Owner): SelfSet {
        const out = noneSelf();
        if (on.kind === "game") {
            out.game = true;
        } else if (on.kind === "player" || on.kind === "team") {
            out.player = true;
        } else if (on.kind === "thing") {
            out.things.add(on.thing);
        } else {
            return this.selfOf({ sel: "tag", tag: on.tag }, noneSelf());
        }
        return out;
    }

    private where(w: { anchor: string } | undefined, path: string): void {
        if (w === undefined || !this.anchors.has(w.anchor)) {
            this.add(
                "reference",
                `${path}.where`,
                this.near("anchor", w?.anchor, [...this.anchors]),
            );
        }
    }

    private schedulesAndSpawners(): void {
        for (const s of this.r.schedules ?? []) {
            const p = `schedules.${s.id}`;
            if (s.clock.kind === "turn" && !this.events.has(s.clock.on)) {
                this.add(
                    "reference",
                    `${p}.clock.on`,
                    this.near("event", s.clock.on, [...this.events]),
                );
            }
            for (const [i, row] of s.rows.entries()) {
                const rp = `${p}.rows.${String(i)}`;
                if (row.emit !== undefined && !this.events.has(row.emit)) {
                    this.add(
                        "reference",
                        `${rp}.emit`,
                        this.near("event", row.emit, [...this.events]),
                    );
                }
                if (row.spawn !== undefined) {
                    this.where(row.spawn.where, rp);
                    for (const make of [
                        row.spawn.make,
                        ...(row.spawn.bag ?? []).map((b) => b.make),
                    ]) {
                        if (make !== undefined && !this.things.has(make)) {
                            this.add(
                                "reference",
                                `${rp}.spawn`,
                                this.near("thing", make, [...this.things.keys()]),
                            );
                        }
                    }
                }
            }
        }
        for (const s of this.r.spawners ?? []) {
            const p = `spawners.${s.id}`;
            const makes = typeof s.make === "string" ? [s.make] : s.make.map((m) => m.thing);
            for (const m of makes) {
                if (!this.things.has(m)) {
                    this.add(
                        "reference",
                        `${p}.make`,
                        this.near("thing", m, [...this.things.keys()]),
                    );
                }
            }
            this.where(s.where, p);
            this.range(`${p}.count`, s.count, 1, 200);
            this.range(`${p}.limit`, s.limit, 1, 100);
        }
    }

    private slotsAndGraphs(): void {
        for (const g of this.r.graphs ?? []) {
            const p = `graphs.${g.id}`;
            const names = this.nodes.get(g.id) ?? new Set<string>();
            if (!names.has(g.start)) {
                this.add("reference", `${p}.start`, this.near("node", g.start, [...names]));
            }
            for (const [i, e] of g.edges.entries()) {
                for (const end of [e.from, e.to]) {
                    if (!names.has(end)) {
                        this.add(
                            "reference",
                            `${p}.edges.${String(i)}`,
                            this.near("node", end, [...names]),
                        );
                    }
                }
                if (e.on !== undefined && !this.events.has(e.on)) {
                    this.add(
                        "reference",
                        `${p}.edges.${String(i)}.on`,
                        this.near("event", e.on, [...this.events]),
                    );
                }
                this.cond(e.if, `${p}.edges.${String(i)}.if`, this.ownerSelf(g.on));
            }
        }
        for (const s of this.r.slots ?? []) {
            this.range(`slots.${s.id}.capacity`, s.capacity, 1, 32);
            for (const c of s.combine ?? []) {
                if (!this.things.has(c.makes)) {
                    this.add(
                        "reference",
                        `slots.${s.id}.combine`,
                        this.near("thing", c.makes, [...this.things.keys()]),
                    );
                }
            }
        }
    }

    private controlsAndView(): void {
        for (const c of this.r.controls) {
            const p = `controls.${c.id}`;
            if (!SCHEMES.includes(c.scheme)) {
                this.add("missing-atom", `${p}.scheme`, `no control scheme "${shown(c.scheme)}"`);
            }
            if (c.scheme === "choose" && (c.options ?? []).length < 2) {
                this.add("shape", `${p}.options`, "a choose control needs at least two options");
            }
            if (c.scheme === "code" && (c.length === undefined || c.alphabet === undefined)) {
                this.add("shape", p, "a code control needs length and alphabet");
            }
            if (c.scheme === "place") {
                for (const e of c.palette ?? []) {
                    if (!this.things.has(e.thing)) {
                        this.add(
                            "reference",
                            `${p}.palette.${e.id}`,
                            this.near("thing", e.thing, [...this.things.keys()]),
                        );
                    }
                }
            }
            if (c.player !== "each" && !this.r.players.seats.some((s) => s.id === c.player)) {
                this.add("reference", `${p}.player`, `no seat ${c.player}`);
            }
            if (c.graded !== undefined && c.scheme !== "choose") {
                this.add("domain", `${p}.graded`, "only a choose control can be graded");
            }
        }
        const view = this.r.view;
        if (typeof view.camera !== "object" || !Array.isArray(view.hud)) {
            this.add("shape", "view", "a view needs camera and hud");
            return;
        }
        for (const [i, h] of view.hud.entries()) {
            const p = `view.hud.${String(i)}`;
            if (!WIDGETS.includes(h.widget)) {
                this.add("missing-atom", p, `no widget "${shown(h.widget)}"`);
            }
            if (h.stat !== undefined) {
                const of =
                    h.stat.of === undefined ? undefined : this.selector(h.stat.of, `${p}.stat.of`);
                const on = this.stats.get(h.stat.stat);
                if (on === undefined) {
                    this.add(
                        "reference",
                        `${p}.stat`,
                        this.near("stat", h.stat.stat, [...this.stats.keys()]),
                    );
                } else if (on.kind !== "game" && of === undefined) {
                    this.add(
                        "stat-ref",
                        `${p}.stat`,
                        `the HUD has no self, so ${h.stat.stat} names its owner`,
                    );
                }
            }
        }
        for (const panel of view.panels ?? []) {
            if (!this.nodes.has(panel.graph)) {
                this.add(
                    "reference",
                    "view.panels",
                    this.near("graph", panel.graph, [...this.nodes.keys()]),
                );
            }
        }
    }

    private goals(): void {
        const claims = this.r.rules.some((rule) =>
            rule.do.some((a) => a.act === "win" || a.act === "lose"),
        );
        if (this.r.meta.goal === "none" && claims) {
            this.add("goal", "meta.goal", "a sandbox can't have rules that claim win or lose");
        }
        if (this.r.meta.goal !== "none" && !claims) {
            this.add(
                "goal",
                "rules",
                "no rule claims win or lose; add a goal or set meta.goal to none",
            );
        }
    }
}

export function validate(recipe: Recipe): Finding[] {
    const broken = unreadable(recipe);
    if (broken.length > 0) {
        return broken;
    }
    const c = new Checker(recipe);
    try {
        c.run();
    } catch (e) {
        c.add("shape", "", `the draft could not be read: ${String(e)}`);
    }
    return c.out;
}

export function errorClasses(found: Finding[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const f of found) {
        out[f.cls] = (out[f.cls] ?? 0) + 1;
    }
    return out;
}

export function describe(found: Finding[]): string {
    return found.map((f) => `[${f.cls}] ${f.path}: ${f.message}`).join("\n");
}
