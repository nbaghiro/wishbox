// The throwaway block interpreter. It runs a validated recipe at 60 Hz in the step order of
// rules.md section 4.1: input, clocks, states, behaviours, movement, contacts, the rule cascade
// in waves, the `becomes` wave and outcome resolution. Movement runs on the prototype's own cores,
// loaded by cores.ts: platformer and planar bodies on engine.js's step in pixels, converted at 48
// px per unit (kernel-contracts.md 1.6), and characters, vehicles, forces, rigid boxes, ropes and
// thrown things on core.js's modes in units. It is evidence that recipes run, not Lumen's
// finishability.

import type {
    Action,
    BotPlan,
    Cond,
    CondInput,
    Recipe,
    Rule,
    Selector,
    SelectorInput,
    StatRef,
    Thing,
} from "./blocks.ts";
import { parseCond, parseNum, parseSelector } from "./conditions.ts";
import { DT, PX_PER_UNIT, step2d, stepPhysics } from "./cores.ts";
import type { Body2d, Body3d, Ent3d, Vec3, World3d } from "./cores.ts";
import { resolveSpace, rng } from "./layout.ts";
import type { Box, Resolved } from "./layout.ts";

const CASCADE_CAP = 8;

interface Inst {
    key: number;
    thing: Thing;
    x: number;
    y: number;
    vx: number;
    vy: number;
    sx: number;
    sy: number;
    alive: boolean;
    seat: string | undefined;
    stats: Map<string, number>;
    cool: number;
    wanderT: number;
    wanderA: number;
    pathI: number;
    boostUntil: number;
    onGround: boolean;
    hidden: boolean;
}

// An instance's body on the 3D core, with the plane position and velocity last written back, so
// a change the rules make (a respawn, a move, a launch) is seen and handed to the core.
interface Core3d {
    ent: Ent3d;
    x: number;
    y: number;
    vx: number;
    vy: number;
}

type Party = { kind: "inst"; inst: Inst } | { kind: "player"; seat: string } | { kind: "game" };

interface Ev {
    type: string;
    self: Party;
    other: Inst | undefined;
    fields: Record<string, string | number>;
}

interface Ctx {
    self: Party;
    other: Inst | undefined;
    ev: Record<string, string | number>;
}

interface SeatInput {
    dx: number;
    dy: number;
    jump: boolean;
}

interface Choice {
    seat: string;
    control: string;
    verb: "select" | "confirm" | "place";
    option: string | number[];
}

export type Policy = (w: World, t: number) => { pads: Map<string, SeatInput>; choices: Choice[] };

export interface RunResult {
    outcome: "won" | "lost" | "ended" | "none";
    winner: string | undefined;
    seconds: number;
    fault: string | undefined;
    steps: number;
    events: number;
    says: number;
}

class Fault extends Error {}

class World {
    readonly recipe: Recipe;
    private readonly rules: Rule[];
    private readonly every: { id: string; every: number; on: SelectorInput }[];
    readonly space: Resolved;
    readonly insts: Inst[] = [];
    readonly game = new Map<string, number>();
    readonly players = new Map<string, Map<string, number>>();
    readonly machines = new Map<string, { state: string; since: number }>();
    readonly graphs = new Map<string, string>();
    readonly slots = new Map<string, number[]>();
    readonly doneSchedules = new Set<string>();
    private readonly rnd: () => number;
    private next = 1;
    private contacts = new Set<string>();
    private readonly condCache = new Map<string, Cond>();
    private readonly numCache = new Map<string, Cond>();
    private readonly selCache = new Map<string, Selector>();
    private readonly becomesPrev = new Map<string, boolean>();
    private readonly turnCounters = new Map<string, number>();
    private readonly firedRows = new Set<string>();
    private readonly anchorCursor = new Map<string, number>();
    private readonly timers = new Map<string, number>();
    private readonly flows = new Map<string, number[]>();
    private claims: { kind: "win" | "lose" | "end"; side: string }[] = [];
    private readonly cores = new Map<number, Core3d>();
    private world3d: World3d | undefined;
    t = 0;
    tick = 0;
    events = 0;
    says = 0;

    constructor(recipe: Recipe, seed: number) {
        this.recipe = recipe;
        this.every = recipe.rules.flatMap((r) => {
            const w = r.when as { every?: number; on?: SelectorInput };
            return w.every === undefined || w.on === undefined
                ? []
                : [{ id: r.id, every: w.every, on: w.on }];
        });
        this.rules = recipe.rules.map((r) =>
            "every" in r.when ? { ...r, when: { event: `timer:${r.id}` } } : r,
        );
        const first = recipe.spaces[0];
        if (first === undefined) {
            throw new Fault("no space");
        }
        this.space = resolveSpace(first);
        this.rnd = rng(seed);
        for (const s of recipe.stats) {
            if (s.on.kind === "game") {
                this.game.set(s.id, s.start);
            }
        }
        for (const seat of recipe.players.seats) {
            const m = new Map<string, number>();
            for (const s of recipe.stats) {
                if (s.on.kind === "player") {
                    m.set(s.id, s.start);
                }
            }
            this.players.set(seat.id, m);
        }
        for (const t of recipe.things) {
            if (t.count === "one") {
                this.spawnAt(
                    t,
                    this.anchorPoint(t.start?.anchor ?? "seat-starts", "first"),
                    undefined,
                );
            } else if (t.count === "per-seat") {
                for (const [i, seat] of recipe.players.seats.entries()) {
                    const pts = this.space.anchors.get(t.start?.anchor ?? "seat-starts") ?? [];
                    const p = pts[i % Math.max(1, pts.length)] ?? { x: 1, y: 1 };
                    this.spawnAt(t, p, seat.id);
                }
            }
        }
        for (const sp of recipe.spawners ?? []) {
            if (sp.at === "start") {
                for (let i = 0; i < (sp.count ?? 1); i++) {
                    this.spawnAt(
                        this.pickThing(sp.make),
                        this.anchorPoint(sp.where.anchor, sp.where.pick ?? "random"),
                        undefined,
                    );
                }
            }
        }
        for (const m of recipe.states ?? []) {
            if (m.on.kind === "game") {
                this.machines.set(`${m.id}@game`, { state: m.start, since: 0 });
            }
        }
        for (const g of recipe.graphs ?? []) {
            this.graphs.set(g.id, g.start);
        }
        for (const rule of this.rules) {
            const w = rule.when as Record<string, unknown>;
            if ("becomes" in w) {
                this.becomesPrev.set(
                    rule.id,
                    this.truth(this.cond(w["becomes"] as CondInput), {
                        self: { kind: "game" },
                        other: undefined,
                        ev: {},
                    }),
                );
            }
        }
    }

    // ---------- instances ----------

    private thingNamed(id: string): Thing {
        const t = this.recipe.things.find((x) => x.id === id);
        if (t === undefined) {
            throw new Fault(`no thing ${id}`);
        }
        return t;
    }

    private pickThing(make: string | { thing: string; weight: number }[]): Thing {
        if (typeof make === "string") {
            return this.thingNamed(make);
        }
        const total = make.reduce((a, m) => a + m.weight, 0);
        let r = this.rnd() * total;
        for (const m of make) {
            r -= m.weight;
            if (r <= 0) {
                return this.thingNamed(m.thing);
            }
        }
        return this.thingNamed(make[0]?.thing ?? "");
    }

    anchorPoint(anchor: string, pick: "random" | "even" | "first"): { x: number; y: number } {
        const pts = this.space.anchors.get(anchor) ?? [
            { x: this.space.w / 2, y: this.space.h / 2 },
        ];
        if (pick === "first") {
            return pts[0] ?? { x: 1, y: 1 };
        }
        if (pick === "even") {
            const i = this.anchorCursor.get(anchor) ?? 0;
            this.anchorCursor.set(anchor, i + 1);
            return pts[i % pts.length] ?? { x: 1, y: 1 };
        }
        return pts[Math.floor(this.rnd() * pts.length)] ?? { x: 1, y: 1 };
    }

    private spawnAt(t: Thing, p: { x: number; y: number }, seat: string | undefined): Inst {
        const stats = new Map<string, number>();
        for (const s of this.recipe.stats) {
            if (
                (s.on.kind === "thing" && s.on.thing === t.id) ||
                (s.on.kind === "tag" && t.tags.includes(s.on.tag))
            ) {
                stats.set(s.id, s.start);
            }
        }
        for (const o of t.stats ?? []) {
            if (o.start !== undefined) {
                stats.set(o.stat, o.start);
            }
        }
        const inst: Inst = {
            key: this.next++,
            thing: t,
            x: p.x,
            y: p.y,
            vx: 0,
            vy: 0,
            sx: p.x,
            sy: p.y,
            alive: true,
            seat,
            stats,
            cool: 0,
            wanderT: 0,
            wanderA: 0,
            pathI: 0,
            boostUntil: 0,
            onGround: false,
            hidden: false,
        };
        this.insts.push(inst);
        for (const m of this.recipe.states ?? []) {
            if (
                (m.on.kind === "thing" && m.on.thing === t.id) ||
                (m.on.kind === "tag" && t.tags.includes(m.on.tag))
            ) {
                this.machines.set(`${m.id}@${String(inst.key)}`, { state: m.start, since: this.t });
            }
        }
        return inst;
    }

    live(): Inst[] {
        return this.insts.filter((i) => i.alive && !i.hidden);
    }

    hero(seat: string): Inst | undefined {
        const heroId = this.recipe.players.seats.find((s) => s.id === seat)?.hero;
        return this.insts.find(
            (i) => i.alive && i.thing.id === heroId && (i.seat === seat || i.thing.count === "one"),
        );
    }

    // ---------- text forms, parsed once ----------

    private cond(c: CondInput | undefined): Cond {
        if (c === undefined) {
            return true;
        }
        if (typeof c !== "string") {
            return c;
        }
        let out = this.condCache.get(c);
        if (out === undefined) {
            out = parseCond(c);
            this.condCache.set(c, out);
        }
        return out;
    }

    private num(c: unknown): Cond {
        if (typeof c === "number") {
            return c;
        }
        if (typeof c !== "string") {
            return c as Cond;
        }
        let out = this.numCache.get(c);
        if (out === undefined) {
            out = parseNum(c);
            this.numCache.set(c, out);
        }
        return out;
    }

    private selector(s: SelectorInput | undefined): Selector | undefined {
        if (s === undefined || typeof s !== "string") {
            return s;
        }
        let out = this.selCache.get(s);
        if (out === undefined) {
            out = parseSelector(s);
            this.selCache.set(s, out);
        }
        return out;
    }

    // ---------- selectors ----------

    private ownerOf(p: Party): Party | undefined {
        if (p.kind === "inst") {
            return p.inst.seat === undefined ? undefined : { kind: "player", seat: p.inst.seat };
        }
        return p;
    }

    select(s: SelectorInput | undefined, ctx: Ctx): Party[] {
        const sel = this.selector(s);
        if (sel === undefined) {
            return [ctx.self];
        }
        const insts = (pred: (i: Inst) => boolean): Party[] =>
            this.live()
                .filter(pred)
                .map((inst) => ({ kind: "inst" as const, inst }));
        switch (sel.sel) {
            case "self":
                return [ctx.self];
            case "other":
                return ctx.other !== undefined && ctx.other.alive
                    ? [{ kind: "inst", inst: ctx.other }]
                    : [];
            case "game":
                return [{ kind: "game" }];
            case "instigator":
            case "owner": {
                const of = "of" in sel ? sel.of : undefined;
                const base = of !== undefined ? this.select(of, ctx) : [ctx.self];
                return base.flatMap((p) => {
                    const o = this.ownerOf(p);
                    return o === undefined ? [] : [o];
                });
            }
            case "hero": {
                const seats =
                    sel.of !== undefined
                        ? this.select(sel.of, ctx)
                        : this.recipe.players.seats.map((x) => ({
                              kind: "player" as const,
                              seat: x.id,
                          }));
                return seats.flatMap((p) => {
                    const o = this.ownerOf(p);
                    const h = o?.kind === "player" ? this.hero(o.seat) : undefined;
                    return h === undefined ? [] : [{ kind: "inst" as const, inst: h }];
                });
            }
            case "each-player":
                return this.recipe.players.seats.map((x) => ({ kind: "player", seat: x.id }));
            case "player":
                return [{ kind: "player", seat: sel.seat }];
            case "thing":
                return insts((i) => i.thing.id === sel.thing);
            case "tag":
                return insts((i) => i.thing.tags.includes(sel.tag));
            case "event":
                return [];
            case "query": {
                const among = this.select(sel.params["among"] as SelectorInput, ctx).filter(
                    (p) => p.kind === "inst",
                );
                const fromP = this.select(
                    (sel.params["from"] ?? sel.params["of"]) as SelectorInput,
                    ctx,
                )[0];
                const from = fromP?.kind === "inst" ? fromP.inst : undefined;
                if (from === undefined) {
                    return [];
                }
                const d = (p: Party): number =>
                    p.kind === "inst" ? Math.hypot(p.inst.x - from.x, p.inst.y - from.y) : 1e9;
                const sorted = among.filter((p) => p.inst !== from).sort((a, b) => d(a) - d(b));
                if (sel.query === "nearest") {
                    return sorted.slice(0, 1);
                }
                const r = this.value(sel.params["r"] as Cond, ctx) ?? 0;
                return sorted.filter((p) => d(p) <= r);
            }
            default:
                return [];
        }
    }

    // ---------- stats ----------

    private statDef(id: string): Recipe["stats"][number] {
        const s = this.recipe.stats.find((x) => x.id === id);
        if (s === undefined) {
            throw new Fault(`no stat ${id}`);
        }
        return s;
    }

    private owners(ref: StatRef, ctx: Ctx): { map: Map<string, number>; party: Party }[] {
        const def = this.statDef(ref.stat);
        if (def.on.kind === "game") {
            return [{ map: this.game, party: { kind: "game" } }];
        }
        const parties = ref.of === undefined ? [ctx.self] : this.select(ref.of, ctx);
        return parties.flatMap((p) => {
            if (def.on.kind === "player" || def.on.kind === "team") {
                const o = this.ownerOf(p);
                const m = o?.kind === "player" ? this.players.get(o.seat) : undefined;
                return m === undefined || o === undefined ? [] : [{ map: m, party: o }];
            }
            return p.kind === "inst" && p.inst.stats.has(ref.stat)
                ? [{ map: p.inst.stats, party: p }]
                : [];
        });
    }

    private bounds(id: string, party: Party): { min: number; max: number } {
        const def = this.statDef(id);
        let min = def.min ?? -1e9;
        let max = def.max ?? 1e9;
        if (party.kind === "inst") {
            const o = party.inst.thing.stats?.find((x) => x.stat === id);
            min = o?.min ?? min;
            max = o?.max ?? max;
        }
        return { min, max };
    }

    private write(ref: StatRef, ctx: Ctx, f: (v: number) => number, raise: Ev[]): void {
        for (const { map, party } of this.owners(ref, ctx)) {
            const before = map.get(ref.stat) ?? 0;
            const { min, max } = this.bounds(ref.stat, party);
            const after = Math.max(min, Math.min(max, f(before)));
            if (Number.isNaN(after)) {
                throw new Fault(`stat ${ref.stat} became NaN`);
            }
            map.set(ref.stat, after);
            if (after !== before) {
                const self = party;
                raise.push({
                    type: "stat-changed",
                    self,
                    other: ctx.self.kind === "inst" ? ctx.self.inst : undefined,
                    fields: { stat: ref.stat },
                });
                if (after <= min && before > min) {
                    raise.push({
                        type: "stat-zero",
                        self,
                        other: undefined,
                        fields: { stat: ref.stat },
                    });
                }
                if (after >= max && before < max) {
                    raise.push({
                        type: "stat-max",
                        self,
                        other: undefined,
                        fields: { stat: ref.stat },
                    });
                }
            }
        }
    }

    // ---------- conditions ----------

    value(c: Cond, ctx: Ctx): number | undefined {
        if (typeof c === "number") {
            return c;
        }
        if (typeof c === "boolean") {
            return c ? 1 : 0;
        }
        if ("stat" in c) {
            const o = this.owners(c, ctx)[0];
            return o?.map.get(c.stat);
        }
        if ("agg" in c) {
            if (c.agg === "count") {
                return this.select(c.of, ctx).length;
            }
            if (c.agg === "any" || c.agg === "all") {
                return this.truth(c, ctx) ? 1 : 0;
            }
            if (!("over" in c)) {
                return undefined;
            }
            const over = c.over;
            const vals = this.owners(over, ctx).map((o) => o.map.get(over.stat) ?? 0);
            if (vals.length === 0) {
                return c.agg === "sum" ? 0 : undefined;
            }
            return c.agg === "sum"
                ? vals.reduce((a, b) => a + b, 0)
                : c.agg === "min"
                  ? Math.min(...vals)
                  : Math.max(...vals);
        }
        if ("event" in c) {
            const v = ctx.ev[c.event];
            return typeof v === "number" ? v : undefined;
        }
        if ("code" in c) {
            return c.code.reduce((a, s) => a * 16 + s, 0);
        }
        if ("math" in c) {
            const vals = c.args.map((a) => this.value(a, ctx));
            if (vals.some((v) => v === undefined)) {
                return undefined;
            }
            const ns = vals.map((v) => v ?? 0);
            const [h, ...rest] = ns;
            switch (c.math) {
                case "+":
                    return ns.reduce((a, b) => a + b, 0);
                case "-":
                    return rest.reduce((a, b) => a - b, h ?? 0);
                case "*":
                    return ns.reduce((a, b) => a * b, 1);
                case "min":
                    return Math.min(...ns);
                case "max":
                    return Math.max(...ns);
            }
        }
        if ("query" in c) {
            const a = this.select(c.params["of"] as SelectorInput, ctx)[0];
            const b = this.select(c.params["to"] as SelectorInput, ctx)[0];
            if (a?.kind === "inst" && b?.kind === "inst") {
                return Math.hypot(a.inst.x - b.inst.x, a.inst.y - b.inst.y);
            }
            return undefined;
        }
        return this.truth(c, ctx) ? 1 : 0;
    }

    truth(c: Cond, ctx: Ctx): boolean {
        if (typeof c === "boolean") {
            return c;
        }
        if (typeof c === "number") {
            return c !== 0;
        }
        if ("and" in c) {
            return c.and.every((x) => this.truth(x, ctx));
        }
        if ("or" in c) {
            return c.or.some((x) => this.truth(x, ctx));
        }
        if ("not" in c) {
            return !this.truth(c.not, ctx);
        }
        if ("cmp" in c) {
            const l = this.value(c.l, ctx);
            const r = this.value(c.r, ctx);
            if (l === undefined || r === undefined) {
                return false;
            }
            switch (c.cmp) {
                case "<":
                    return l < r;
                case "<=":
                    return l <= r;
                case "==":
                    return l === r;
                case "!=":
                    return l !== r;
                case ">=":
                    return l >= r;
                case ">":
                    return l > r;
            }
        }
        if ("match" in c) {
            return ctx.ev[c.match] === c.is;
        }
        if ("agg" in c && (c.agg === "any" || c.agg === "all")) {
            const members = this.select(c.of, ctx);
            const test = (p: Party): boolean => this.truth(c.where, { ...ctx, self: p });
            return c.agg === "any" ? members.some(test) : members.every(test);
        }
        if ("atom" in c) {
            return this.atom(c.atom, c.params, ctx);
        }
        return (this.value(c, ctx) ?? 0) !== 0;
    }

    private one(s: unknown, ctx: Ctx): Inst | undefined {
        const p = this.select(s as SelectorInput, ctx)[0];
        return p?.kind === "inst" ? p.inst : undefined;
    }

    private atom(name: string, p: Record<string, unknown>, ctx: Ctx): boolean {
        switch (name) {
            case "in-state": {
                const of = this.select(p["of"] as SelectorInput, ctx)[0];
                const key = of?.kind === "inst" ? String(of.inst.key) : "game";
                return this.machines.get(`${String(p["machine"])}@${key}`)?.state === p["state"];
            }
            case "has-tag":
                return this.one(p["of"], ctx)?.thing.tags.includes(String(p["tag"])) ?? false;
            case "in-range":
            case "can-see": {
                const a = this.one(p["of"], ctx);
                const b = this.one(p["to"], ctx);
                const r = typeof p["r"] === "number" ? p["r"] : 6;
                return (
                    a !== undefined &&
                    b !== undefined &&
                    Math.hypot(a.x - b.x, a.y - b.y) <= r &&
                    (name === "in-range" || this.clearLine(a, b))
                );
            }
            case "at-node":
                return this.graphs.get(String(p["graph"])) === p["node"];
            case "at-ending": {
                const g = this.recipe.graphs?.find((x) => x.id === p["graph"]);
                const at = this.graphs.get(String(p["graph"]));
                return g?.nodes.find((n) => n.id === at)?.ending === true;
            }
            case "schedule-done":
                return this.doneSchedules.has(String(p["schedule"]));
            case "schedule-idle":
                return true;
            case "slot-is-full": {
                const s = this.recipe.slots?.find((x) => x.id === p["slot"]);
                return (
                    s !== undefined &&
                    (this.slots.get(String(p["slot"])) ?? []).length >= s.capacity
                );
            }
            case "in-slot": {
                const item = this.one(p["item"], ctx);
                return (
                    item !== undefined &&
                    (this.slots.get(String(p["slot"])) ?? []).includes(item.key)
                );
            }
            case "chance":
                return this.rnd() < (typeof p["p"] === "number" ? p["p"] : 0.5);
            default:
                throw new Fault(`the interpreter has no condition atom ${name}`);
        }
    }

    private clearLine(a: Inst, b: Inst): boolean {
        for (let k = 1; k < 10; k++) {
            const x = a.x + ((b.x - a.x) * k) / 10;
            const y = a.y + ((b.y - a.y) * k) / 10;
            if (
                this.space.solids.some(
                    (s) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h,
                )
            ) {
                return false;
            }
        }
        return true;
    }

    // ---------- actions ----------

    private statRefOf(v: unknown): StatRef {
        if (typeof v === "string") {
            const c = this.num(v);
            if (typeof c === "object" && "stat" in c) {
                return c;
            }
            throw new Fault(`not a stat reference: ${v}`);
        }
        return v as StatRef;
    }

    private act(a: Action, ctx: Ctx, raise: Ev[]): void {
        const amount = (key: string): number => {
            const v = a[key];
            if (v === undefined) {
                return 0;
            }
            return this.value(this.num(v), ctx) ?? 0;
        };
        switch (a.act) {
            case "change-stat": {
                const by = amount("by");
                this.write(
                    {
                        stat: String(a["stat"]),
                        ...(a["of"] === undefined ? {} : { of: a["of"] as Selector }),
                    },
                    ctx,
                    (v) => v + by,
                    raise,
                );
                break;
            }
            case "set-stat": {
                const to = amount("to");
                this.write(
                    {
                        stat: String(a["stat"]),
                        ...(a["of"] === undefined ? {} : { of: a["of"] as Selector }),
                    },
                    ctx,
                    () => to,
                    raise,
                );
                break;
            }
            case "move-stat": {
                const from = this.statRefOf(a["from"]);
                const to = this.statRefOf(a["to"]);
                const src = this.owners(from, ctx)[0];
                const dst = this.owners(to, ctx)[0];
                if (src === undefined || dst === undefined) {
                    break;
                }
                const have = src.map.get(from.stat) ?? 0;
                const room = this.bounds(to.stat, dst.party).max - (dst.map.get(to.stat) ?? 0);
                const want = a["by"] === "all" ? have : amount("by");
                const n = Math.max(0, Math.min(have, want, room));
                if (n > 0) {
                    this.write(from, ctx, (v) => v - n, raise);
                    this.write(to, ctx, (v) => v + n, raise);
                }
                break;
            }
            case "spawn": {
                const t = this.thingNamed(String(a["make"]));
                const count = a["count"] === undefined ? 1 : amount("count");
                const near = a["near"] === undefined ? undefined : this.one(a["near"], ctx);
                for (let i = 0; i < count; i++) {
                    const p =
                        near !== undefined
                            ? { x: near.x, y: near.y }
                            : this.anchorPoint(
                                  typeof a["at"] === "string" ? a["at"] : "open-ground",
                                  "even",
                              );
                    const inst = this.spawnAt(t, p, undefined);
                    raise.push({
                        type: "spawned",
                        self: { kind: "inst", inst },
                        other: ctx.self.kind === "inst" ? ctx.self.inst : undefined,
                        fields: {},
                    });
                }
                break;
            }
            case "remove":
                for (const p of this.select(a["target"] as SelectorInput, ctx)) {
                    if (p.kind === "inst" && p.inst.alive) {
                        p.inst.alive = false;
                        raise.push({
                            type: "removed",
                            self: p,
                            other: ctx.self.kind === "inst" ? ctx.self.inst : undefined,
                            fields: {},
                        });
                    }
                }
                break;
            case "respawn":
                for (const p of this.select(a["target"] as SelectorInput, ctx)) {
                    if (p.kind === "inst") {
                        p.inst.x = p.inst.sx;
                        p.inst.y = p.inst.sy;
                        p.inst.vx = 0;
                        p.inst.vy = 0;
                    }
                }
                break;
            case "set-state": {
                const targets =
                    a["of"] === undefined ? [ctx.self] : this.select(a["of"] as SelectorInput, ctx);
                for (const p of targets) {
                    this.enterState(String(a["machine"]), String(a["to"]), p, raise);
                }
                break;
            }
            case "go-to-node":
                this.goToNode(String(a["graph"]), String(a["node"]), raise);
                break;
            case "emit": {
                const self =
                    a["self"] === undefined
                        ? ctx.self
                        : (this.select(a["self"] as SelectorInput, ctx)[0] ?? ctx.self);
                const other = a["other"] === undefined ? ctx.other : this.one(a["other"], ctx);
                raise.push({ type: String(a["event"]), self, other, fields: {} });
                break;
            }
            case "say":
            case "play-effect":
                this.says++;
                break;
            case "push": {
                const from = this.one(a["from"], ctx);
                for (const p of this.select(a["target"] as SelectorInput, ctx)) {
                    if (p.kind !== "inst" || from === undefined) {
                        continue;
                    }
                    const dx = Math.sign(Math.round(p.inst.x - from.x));
                    const dy = dx === 0 ? Math.sign(Math.round(p.inst.y - from.y)) : 0;
                    const steps = a["until"] === "blocked" ? 20 : 1;
                    for (let s = 0; s < steps; s++) {
                        const nx = p.inst.x + dx;
                        const ny = p.inst.y + dy;
                        if (
                            nx < 0 ||
                            ny < 0 ||
                            nx > this.space.w ||
                            ny > this.space.h ||
                            this.solidAt(nx, ny)
                        ) {
                            break;
                        }
                        p.inst.x = nx;
                        p.inst.y = ny;
                    }
                }
                break;
            }
            case "boost":
                for (const p of this.select(a["target"] as SelectorInput, ctx)) {
                    if (p.kind === "inst") {
                        p.inst.boostUntil = this.t + amount("seconds");
                    }
                }
                break;
            case "put-in-slot": {
                const item = this.one(a["item"], ctx);
                const id = String(a["slot"]);
                const def = this.recipe.slots?.find((s) => s.id === id);
                const held = this.slots.get(id) ?? [];
                if (item !== undefined && def !== undefined && held.length < def.capacity) {
                    held.push(item.key);
                    item.hidden = true;
                    this.slots.set(id, held);
                    raise.push({
                        type: "slot-put",
                        self: { kind: "game" },
                        other: item,
                        fields: { slot: id },
                    });
                    if (held.length >= def.capacity) {
                        raise.push({
                            type: "slot-full",
                            self: { kind: "game" },
                            other: item,
                            fields: { slot: id },
                        });
                    }
                }
                break;
            }
            case "combine": {
                const id = String(a["slot"]);
                const def = this.recipe.slots?.find((s) => s.id === id);
                const held = this.slots.get(id) ?? [];
                const items = held
                    .map((k) => this.insts.find((i) => i.key === k))
                    .filter((i): i is Inst => i !== undefined);
                for (const c of def?.combine ?? []) {
                    const ia = items.find((i) => i.thing.id === c.a);
                    const ib = items.find((i) => i.thing.id === c.b && i !== ia);
                    if (ia !== undefined && ib !== undefined) {
                        ia.alive = false;
                        ib.alive = false;
                        const made = this.spawnAt(
                            this.thingNamed(c.makes),
                            { x: 0, y: 0 },
                            undefined,
                        );
                        made.hidden = true;
                        this.slots.set(id, [
                            ...held.filter((k) => k !== ia.key && k !== ib.key),
                            made.key,
                        ]);
                        raise.push({
                            type: "slot-combined",
                            self: { kind: "game" },
                            other: made,
                            fields: { slot: id, makes: c.makes },
                        });
                        break;
                    }
                }
                break;
            }
            case "win":
            case "lose":
            case "end": {
                const who =
                    a["who"] === undefined
                        ? [this.ownerOf(ctx.self) ?? { kind: "game" as const }]
                        : this.select(a["who"] as SelectorInput, ctx);
                for (const p of who) {
                    const o = this.ownerOf(p);
                    this.claims.push({ kind: a.act, side: o?.kind === "player" ? o.seat : "solo" });
                }
                break;
            }
            default:
                throw new Fault(`the interpreter has no action ${a.act}`);
        }
    }

    private solidAt(x: number, y: number): boolean {
        if (this.space.solids.some((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h)) {
            return true;
        }
        return this.live().some(
            (i) =>
                i.thing.body.shape === "cell" &&
                i.thing.body.sensor !== true &&
                Math.floor(i.x) === Math.floor(x) &&
                Math.floor(i.y) === Math.floor(y),
        );
    }

    private enterState(machine: string, to: string, p: Party, raise: Ev[]): void {
        const key = `${machine}@${p.kind === "inst" ? String(p.inst.key) : "game"}`;
        const cur = this.machines.get(key);
        if (cur === undefined) {
            return;
        }
        this.machines.set(key, { state: to, since: this.t });
        raise.push({
            type: "state-entered",
            self: p,
            other: undefined,
            fields: { machine, state: to },
        });
    }

    private goToNode(graph: string, node: string, raise: Ev[]): void {
        if (this.graphs.get(graph) === node) {
            return;
        }
        this.graphs.set(graph, node);
        raise.push({
            type: "enter-node",
            self: { kind: "game" },
            other: undefined,
            fields: { graph, node },
        });
        const g = this.recipe.graphs?.find((x) => x.id === graph);
        if (g?.nodes.find((n) => n.id === node)?.ending === true) {
            raise.push({
                type: "graph-ended",
                self: { kind: "game" },
                other: undefined,
                fields: { graph, node },
            });
        }
    }

    // ---------- triggers ----------

    private partyMatches(s: unknown, p: Party | Inst | undefined, ctx: Ctx): boolean {
        if (s === undefined) {
            return true;
        }
        if (p === undefined) {
            return false;
        }
        const party: Party = "kind" in p ? p : { kind: "inst", inst: p };
        const set = this.select(s as SelectorInput, ctx);
        return set.some((q) =>
            q.kind === "inst" && party.kind === "inst"
                ? q.inst === party.inst
                : q.kind === party.kind &&
                  (q.kind !== "player" || (party.kind === "player" && q.seat === party.seat)),
        );
    }

    // Returns the bound context when the event matches the rule's trigger.
    private match(rule: Rule, ev: Ev): Ctx | undefined {
        const w = rule.when as Record<string, unknown>;
        if (w["event"] !== ev.type) {
            return undefined;
        }
        const base: Ctx = { self: ev.self, other: ev.other, ev: ev.fields };
        if (ev.type === "touch") {
            const a = ev.self.kind === "inst" ? ev.self.inst : undefined;
            const b = ev.other;
            if (a === undefined || b === undefined) {
                return undefined;
            }
            if (this.partyMatches(w["a"], a, base) && this.partyMatches(w["b"], b, base)) {
                return { self: { kind: "inst", inst: a }, other: b, ev: ev.fields };
            }
            if (this.partyMatches(w["a"], b, base) && this.partyMatches(w["b"], a, base)) {
                return { self: { kind: "inst", inst: b }, other: a, ev: ev.fields };
            }
            return undefined;
        }
        for (const [k, v] of Object.entries(w)) {
            if (k === "event") {
                continue;
            }
            if (
                [
                    "stat",
                    "machine",
                    "state",
                    "control",
                    "verb",
                    "option",
                    "graph",
                    "node",
                    "slot",
                    "schedule",
                    "makes",
                ].includes(k)
            ) {
                if (ev.fields[k] !== v) {
                    return undefined;
                }
            } else if (k === "of" || k === "who" || k === "player") {
                if (!this.partyMatches(v, ev.self, base)) {
                    return undefined;
                }
            } else if (k === "by") {
                if (!this.partyMatches(v, ev.self, base)) {
                    return undefined;
                }
            } else if (k === "item") {
                if (!this.partyMatches(v, ev.other, base)) {
                    return undefined;
                }
            }
        }
        return base;
    }

    private ordered(): Rule[] {
        const phase = (r: Rule): number => (r.phase === "first" ? 0 : r.phase === "last" ? 2 : 1);
        return this.rules
            .map((r, i) => ({ r, i }))
            .sort(
                (a, b) =>
                    phase(a.r) - phase(b.r) ||
                    (b.r.priority ?? 0) - (a.r.priority ?? 0) ||
                    a.i - b.i,
            )
            .map((x) => x.r);
    }

    private cascade(wave: Ev[]): void {
        const rules = this.ordered();
        let depth = 0;
        while (wave.length > 0) {
            depth++;
            if (depth > CASCADE_CAP) {
                throw new Fault("the cascade reached its depth cap of 8 waves");
            }
            this.events += wave.length;
            for (const ev of wave) {
                this.advanceTurn(ev.type);
            }
            const next: Ev[] = [];
            this.machineEvents(wave, next);
            this.graphEvents(wave, next);
            for (const rule of rules) {
                for (const ev of wave) {
                    if (ev.self.kind === "inst" && !ev.self.inst.alive && ev.type !== "removed") {
                        continue;
                    }
                    const ctx = this.match(rule, ev);
                    if (ctx === undefined || !this.truth(this.cond(rule.if), ctx)) {
                        continue;
                    }
                    for (const a of rule.do) {
                        this.act(a, ctx, next);
                    }
                }
            }
            wave = next;
        }
    }

    private machineEvents(wave: Ev[], next: Ev[]): void {
        for (const m of this.recipe.states ?? []) {
            for (const [key, cur] of this.machines) {
                if (!key.startsWith(`${m.id}@`)) {
                    continue;
                }
                const ownerKey = key.slice(m.id.length + 1);
                const owner: Party =
                    ownerKey === "game"
                        ? { kind: "game" }
                        : (() => {
                              const inst = this.insts.find((i) => String(i.key) === ownerKey);
                              return inst === undefined
                                  ? { kind: "game" as const }
                                  : { kind: "inst" as const, inst };
                          })();
                if (owner.kind === "inst" && !owner.inst.alive) {
                    continue;
                }
                for (const t of m.transitions) {
                    if (t.on === undefined || t.from !== cur.state) {
                        continue;
                    }
                    const mine = (e: Ev): boolean =>
                        owner.kind === "game" ||
                        (e.self.kind === "inst" && e.self.inst === owner.inst);
                    const ev: Ev | undefined = wave.find(
                        (e) =>
                            e.type === t.on &&
                            mine(e) &&
                            (t.on !== "state-timeout" || e.fields["machine"] === m.id),
                    );
                    if (ev === undefined) {
                        continue;
                    }
                    if (
                        !this.truth(this.cond(t.if), {
                            self: owner,
                            other: ev.other,
                            ev: ev.fields,
                        })
                    ) {
                        continue;
                    }
                    this.enterState(m.id, t.to, owner, next);
                    break;
                }
            }
        }
    }

    private graphEvents(wave: Ev[], next: Ev[]): void {
        for (const g of this.recipe.graphs ?? []) {
            const at = this.graphs.get(g.id);
            for (const e of g.edges) {
                if (e.from !== at || e.on === undefined) {
                    continue;
                }
                const ev = wave.find((x) => x.type === e.on);
                if (
                    ev !== undefined &&
                    this.truth(this.cond(e.if), {
                        self: { kind: "game" },
                        other: ev.other,
                        ev: ev.fields,
                    })
                ) {
                    this.goToNode(g.id, e.to, next);
                    break;
                }
            }
        }
    }

    // ---------- one step ----------

    step(input: { pads: Map<string, SeatInput>; choices: Choice[] }): void {
        this.tick++;
        this.t += DT;
        this.claims = [];
        const wave: Ev[] = [];
        this.inputPhase(input, wave);
        this.clocks(wave);
        this.conditionTransitions(wave);
        this.behaviours(input.pads);
        this.movement();
        this.contactsPhase(wave);
        this.cascade(wave);
        this.becomesWave();
        for (const i of this.insts) {
            if (Number.isNaN(i.x) || Number.isNaN(i.y)) {
                throw new Fault(`instance ${i.thing.id} has a NaN position`);
            }
        }
    }

    private inputPhase(input: { choices: Choice[] }, wave: Ev[]): void {
        for (const c of input.choices) {
            const control = this.recipe.controls.find((x) => x.id === c.control);
            const hero = this.hero(c.seat);
            const self: Party =
                hero === undefined
                    ? { kind: "player", seat: c.seat }
                    : { kind: "inst", inst: hero };
            if (
                control === undefined ||
                !this.truth(this.cond(control.open), { self, other: undefined, ev: {} })
            ) {
                continue;
            }
            if (c.verb === "place") {
                const entry = control.palette?.find((p) => p.id === c.option);
                if (entry === undefined) {
                    continue;
                }
                const anchor = this.space.anchors.has("build-cells") ? "build-cells" : "pad";
                const inst = this.spawnAt(
                    this.thingNamed(entry.thing),
                    this.anchorPoint(anchor, "even"),
                    c.seat,
                );
                wave.push({
                    type: "place",
                    self: { kind: "inst", inst },
                    other: undefined,
                    fields: { control: c.control, option: entry.id },
                });
                continue;
            }
            const option = Array.isArray(c.option)
                ? c.option.reduce((a, s) => a * 16 + s, 0)
                : c.option;
            wave.push({
                type: "choice",
                self,
                other: undefined,
                fields: { control: c.control, verb: c.verb, option },
            });
        }
    }

    private clocks(wave: Ev[]): void {
        const raise: Ev[] = [];
        for (const s of this.recipe.stats) {
            if (s.perSecond === undefined) {
                continue;
            }
            const per = s.perSecond * DT;
            if (s.on.kind === "game") {
                this.write(
                    { stat: s.id },
                    { self: { kind: "game" }, other: undefined, ev: {} },
                    (v) => v + per,
                    raise,
                );
            } else if (s.on.kind === "player") {
                for (const seat of this.players.keys()) {
                    this.write(
                        { stat: s.id },
                        { self: { kind: "player", seat }, other: undefined, ev: {} },
                        (v) => v + per,
                        raise,
                    );
                }
            } else {
                for (const inst of this.live()) {
                    if (inst.stats.has(s.id)) {
                        this.write(
                            { stat: s.id },
                            { self: { kind: "inst", inst }, other: undefined, ev: {} },
                            (v) => v + per,
                            raise,
                        );
                    }
                }
            }
        }
        wave.push(
            ...raise.filter(
                (e) => e.type !== "stat-changed" || Math.floor(this.t) !== Math.floor(this.t - DT),
            ),
        );
        for (const e of this.every) {
            const last = this.timers.get(e.id) ?? 0;
            if (this.t - last >= e.every) {
                this.timers.set(e.id, this.t);
                for (const p of this.select(e.on, {
                    self: { kind: "game" },
                    other: undefined,
                    ev: {},
                })) {
                    wave.push({ type: `timer:${e.id}`, self: p, other: undefined, fields: {} });
                }
            }
        }
        for (const m of this.recipe.states ?? []) {
            for (const [key, cur] of this.machines) {
                if (!key.startsWith(`${m.id}@`)) {
                    continue;
                }
                const def = m.states.find((s) => s.id === cur.state);
                if (
                    def?.leaveAfter !== undefined &&
                    this.t - cur.since >= def.leaveAfter &&
                    this.t - DT - cur.since < def.leaveAfter
                ) {
                    const ownerKey = key.slice(m.id.length + 1);
                    const inst = this.insts.find((i) => String(i.key) === ownerKey);
                    wave.push({
                        type: "state-timeout",
                        self: inst === undefined ? { kind: "game" } : { kind: "inst", inst },
                        other: undefined,
                        fields: { machine: m.id },
                    });
                }
            }
        }
        this.schedules(wave);
        this.spawnersOnRate();
    }

    private schedules(wave: Ev[]): void {
        for (const s of this.recipe.schedules ?? []) {
            const clock = s.clock;
            const now =
                clock.kind === "time"
                    ? this.t
                    : clock.kind === "beat"
                      ? (this.t * clock.bpm) / 60
                      : (this.turnCounters.get(s.id) ?? 0);
            const laps = s.repeat ?? 1;
            const span = Math.max(...s.rows.map((r) => r.at)) + (clock.kind === "turn" ? 1 : 1);
            let allDone = true;
            for (let lap = 0; lap < laps; lap++) {
                for (const [i, row] of s.rows.entries()) {
                    const key = `${s.id}/${String(lap)}/${String(i)}`;
                    if (this.firedRows.has(key)) {
                        continue;
                    }
                    if (now < row.at + lap * span) {
                        allDone = false;
                        continue;
                    }
                    this.firedRows.add(key);
                    wave.push({
                        type: "schedule-entry",
                        self: { kind: "game" },
                        other: undefined,
                        fields: { schedule: s.id },
                    });
                    if (row.emit !== undefined) {
                        wave.push({
                            type: row.emit,
                            self: { kind: "game" },
                            other: undefined,
                            fields: {},
                        });
                    }
                    if (row.spawn !== undefined) {
                        const entries =
                            row.spawn.bag ??
                            (row.spawn.make === undefined
                                ? []
                                : [{ make: row.spawn.make, count: row.spawn.count ?? 1, gap: 0 }]);
                        for (const e of entries) {
                            const n = Array.isArray(e.count)
                                ? Math.round(e.count[0] + this.rnd() * (e.count[1] - e.count[0]))
                                : e.count;
                            for (let k = 0; k < n; k++) {
                                const inst = this.spawnAt(
                                    this.thingNamed(e.make),
                                    this.anchorPoint(
                                        row.spawn.where.anchor,
                                        row.spawn.where.pick ?? "random",
                                    ),
                                    undefined,
                                );
                                for (const o of e.stats ?? []) {
                                    inst.stats.set(o.stat, o.start);
                                }
                                inst.y +=
                                    k *
                                    0.6 *
                                    (this.space.kind === "lanes" || this.space.kind === "sky"
                                        ? -1
                                        : 0);
                                inst.x +=
                                    k *
                                    0.6 *
                                    (this.space.kind === "lanes" || this.space.kind === "sky"
                                        ? 0
                                        : -1);
                            }
                        }
                    }
                }
            }
            if (allDone && !this.doneSchedules.has(s.id)) {
                this.doneSchedules.add(s.id);
                wave.push({
                    type: "schedule-end",
                    self: { kind: "game" },
                    other: undefined,
                    fields: { schedule: s.id },
                });
            }
        }
    }

    private advanceTurn(event: string): void {
        for (const s of this.recipe.schedules ?? []) {
            if (s.clock.kind === "turn" && s.clock.on === event) {
                this.turnCounters.set(s.id, (this.turnCounters.get(s.id) ?? 0) + 1);
            }
        }
    }

    private spawnersOnRate(): void {
        for (const sp of this.recipe.spawners ?? []) {
            if (typeof sp.at !== "object") {
                continue;
            }
            const every = sp.at.every;
            if (Math.floor(this.t / every) === Math.floor((this.t - DT) / every)) {
                continue;
            }
            const made = this.insts.filter(
                (i) =>
                    i.alive &&
                    (typeof sp.make === "string"
                        ? i.thing.id === sp.make
                        : sp.make.some((m) => m.thing === i.thing.id)),
            ).length;
            if (sp.limit !== undefined && made >= sp.limit) {
                continue;
            }
            this.spawnAt(
                this.pickThing(sp.make),
                this.anchorPoint(sp.where.anchor, sp.where.pick ?? "random"),
                undefined,
            );
        }
    }

    private conditionTransitions(wave: Ev[]): void {
        for (const m of this.recipe.states ?? []) {
            for (const [key, cur] of this.machines) {
                if (!key.startsWith(`${m.id}@`)) {
                    continue;
                }
                const ownerKey = key.slice(m.id.length + 1);
                const inst = this.insts.find((i) => String(i.key) === ownerKey);
                if (inst !== undefined && !inst.alive) {
                    continue;
                }
                const owner: Party = inst === undefined ? { kind: "game" } : { kind: "inst", inst };
                for (const t of m.transitions) {
                    if (t.from !== cur.state || t.on !== undefined) {
                        continue;
                    }
                    if (t.after !== undefined && this.t - cur.since < t.after) {
                        continue;
                    }
                    if (this.truth(this.cond(t.if), { self: owner, other: undefined, ev: {} })) {
                        this.enterState(m.id, t.to, owner, wave);
                        break;
                    }
                }
            }
        }
        for (const g of this.recipe.graphs ?? []) {
            const at = this.graphs.get(g.id);
            for (const e of g.edges) {
                if (
                    e.from === at &&
                    e.on === undefined &&
                    e.if !== undefined &&
                    this.truth(this.cond(e.if), {
                        self: { kind: "game" },
                        other: undefined,
                        ev: {},
                    })
                ) {
                    this.goToNode(g.id, e.to, wave);
                    break;
                }
            }
        }
    }

    private activeBehaviours(i: Inst): { use: string; params: Record<string, unknown> }[] {
        const out = (i.thing.behaviours ?? []).map((b) => ({ use: b.use, params: b.params ?? {} }));
        for (const m of this.recipe.states ?? []) {
            const cur = this.machines.get(`${m.id}@${String(i.key)}`);
            const def = m.states.find((s) => s.id === cur?.state);
            for (const b of def?.behaviours ?? []) {
                out.push({ use: b.use, params: b.params ?? {} });
            }
        }
        return out;
    }

    private behaviours(pads: Map<string, SeatInput>): void {
        const heroes = new Set<Inst>();
        for (const seat of this.recipe.players.seats) {
            const h = this.hero(seat.id);
            if (h !== undefined && seat.controller !== "cpu") {
                heroes.add(h);
                const pad = pads.get(seat.id) ?? { dx: 0, dy: 0, jump: false };
                const sp = (h.thing.body.speed ?? 4) * (h.boostUntil > this.t ? 1.6 : 1);
                h.vx = pad.dx * sp;
                if (
                    this.space.gravity > 0 &&
                    (h.thing.body.mode === "plat2d" || h.thing.body.mode === "char3d")
                ) {
                    if (pad.jump && h.onGround) {
                        h.vy = -(h.thing.body.jump ?? 11);
                    }
                } else {
                    h.vy = pad.dy * sp;
                }
            }
        }
        for (const i of this.live()) {
            if (heroes.has(i)) {
                continue;
            }
            const list = this.activeBehaviours(i);
            if (list.length === 0) {
                if (i.thing.body.mode !== "ballistic") {
                    i.vx = 0;
                    if (this.space.gravity === 0) {
                        i.vy = 0;
                    }
                }
                continue;
            }
            const b = list[0];
            if (b === undefined) {
                continue;
            }
            const ctx: Ctx = { self: { kind: "inst", inst: i }, other: undefined, ev: {} };
            const k = typeof b.params["speed"] === "number" ? b.params["speed"] : 1;
            const sp = (i.thing.body.speed ?? 2) * k * (i.boostUntil > this.t ? 1.6 : 1);
            const toward = (tx: number, ty: number, sign: number): void => {
                const d = Math.hypot(tx - i.x, ty - i.y);
                if (d < 1e-6) {
                    i.vx = 0;
                    i.vy = 0;
                    return;
                }
                i.vx = (sign * (tx - i.x) * sp) / d;
                i.vy = this.space.gravity > 0 ? i.vy : (sign * (ty - i.y) * sp) / d;
            };
            switch (b.use) {
                case "patrol": {
                    const range = typeof b.params["range"] === "number" ? b.params["range"] : 3;
                    if (i.vx === 0) {
                        i.vx = sp;
                    }
                    if (i.x > i.sx + range) {
                        i.vx = -sp;
                    } else if (i.x < i.sx - range) {
                        i.vx = sp;
                    }
                    break;
                }
                case "seek":
                case "chase": {
                    const t = this.one(b.params["target"], ctx);
                    const range = typeof b.params["range"] === "number" ? b.params["range"] : 1e9;
                    if (t !== undefined && Math.hypot(t.x - i.x, t.y - i.y) <= range) {
                        toward(t.x, t.y, 1);
                    } else {
                        i.vx = 0;
                    }
                    break;
                }
                case "flee": {
                    const t = this.one(b.params["from"], ctx);
                    if (t !== undefined) {
                        toward(t.x, t.y, -1);
                    }
                    break;
                }
                case "wander":
                    if (this.t >= i.wanderT) {
                        i.wanderT = this.t + 1;
                        i.wanderA = this.rnd() * Math.PI * 2;
                    }
                    i.vx = Math.cos(i.wanderA) * sp;
                    i.vy = this.space.gravity > 0 ? i.vy : Math.sin(i.wanderA) * sp;
                    break;
                case "follow-path": {
                    const pts = this.space.anchors.get("track-side") ?? [];
                    const p = pts[i.pathI % Math.max(1, pts.length)];
                    if (p !== undefined) {
                        if (Math.hypot(p.x - i.x, p.y - i.y) < 1) {
                            i.pathI++;
                        }
                        toward(p.x, p.y, 1);
                    }
                    break;
                }
                case "follow-flow": {
                    const p = this.space.anchors.get(String(b.params["to"]))?.[0];
                    if (p !== undefined) {
                        const step = this.flowStep(String(b.params["to"]), p, i);
                        toward(step.x, step.y, 1);
                    }
                    break;
                }
                case "fall":
                case "scroll":
                    i.vx = 0;
                    i.vy = sp;
                    break;
                case "aim-and-throw": {
                    i.vx = 0;
                    i.vy = 0;
                    i.cool -= DT;
                    const range = typeof b.params["range"] === "number" ? b.params["range"] : 4;
                    const target = this.select(b.params["among"] as SelectorInput, ctx)
                        .flatMap((p) => (p.kind === "inst" ? [p.inst] : []))
                        .filter((t) => Math.hypot(t.x - i.x, t.y - i.y) <= range)
                        .sort(
                            (a, c) =>
                                Math.hypot(a.x - i.x, a.y - i.y) - Math.hypot(c.x - i.x, c.y - i.y),
                        )[0];
                    if (target !== undefined && i.cool <= 0) {
                        i.cool = typeof b.params["every"] === "number" ? b.params["every"] : 1;
                        const shot = this.spawnAt(
                            this.thingNamed(String(b.params["throws"])),
                            { x: i.x, y: i.y },
                            i.seat,
                        );
                        const d = Math.max(1e-6, Math.hypot(target.x - i.x, target.y - i.y));
                        const s = shot.thing.body.speed ?? 8;
                        shot.vx = ((target.x - i.x) / d) * s;
                        shot.vy = ((target.y - i.y) / d) * s;
                    }
                    break;
                }
                default:
                    throw new Fault(`the interpreter has no behaviour ${b.use}`);
            }
        }
    }

    // A breadth-first distance field over unit cells to an anchor, blocked by static geometry.
    private flowStep(
        anchor: string,
        goal: { x: number; y: number },
        i: Inst,
    ): { x: number; y: number } {
        const w = Math.ceil(this.space.w);
        const h = Math.ceil(this.space.h);
        let field = this.flows.get(anchor);
        if (field === undefined) {
            const f = new Array<number>(w * h).fill(Infinity);
            const blocked = (x: number, y: number): boolean =>
                this.space.solids.some(
                    (s) =>
                        x + 0.5 >= s.x &&
                        x + 0.5 < s.x + s.w &&
                        y + 0.5 >= s.y &&
                        y + 0.5 < s.y + s.h,
                );
            const gx = Math.min(w - 1, Math.floor(goal.x));
            const gy = Math.min(h - 1, Math.floor(goal.y));
            f[gy * w + gx] = 0;
            const queue = [[gx, gy]];
            for (let q = 0; q < queue.length; q++) {
                const [cx = 0, cy = 0] = queue[q] ?? [];
                const d = f[cy * w + cx] ?? 0;
                for (const [dx, dy] of [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                ] as const) {
                    const nx = cx + dx;
                    const ny = cy + dy;
                    if (
                        nx >= 0 &&
                        ny >= 0 &&
                        nx < w &&
                        ny < h &&
                        (f[ny * w + nx] ?? 0) === Infinity &&
                        !blocked(nx, ny)
                    ) {
                        f[ny * w + nx] = d + 1;
                        queue.push([nx, ny]);
                    }
                }
            }
            field = f;
            this.flows.set(anchor, f);
        }
        const cx = Math.min(w - 1, Math.max(0, Math.floor(i.x)));
        const cy = Math.min(h - 1, Math.max(0, Math.floor(i.y)));
        let best = { x: cx + 0.5, y: cy + 0.5 };
        let bestD = field[cy * w + cx] ?? Infinity;
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ] as const) {
            const nx = cx + dx;
            const ny = cy + dy;
            const d =
                nx >= 0 && ny >= 0 && nx < w && ny < h
                    ? (field[ny * w + nx] ?? Infinity)
                    : Infinity;
            if (d < bestD) {
                bestD = d;
                best = { x: nx + 0.5, y: ny + 0.5 };
            }
        }
        return bestD === 0 ? goal : best;
    }

    private movement(): void {
        const side = this.space.gravity > 0;
        const on3d: Inst[] = [];
        for (const i of this.live()) {
            const mode = i.thing.body.mode;
            if (mode === "none") {
                i.x += i.vx * DT;
                i.y += i.vy * DT;
            } else if (side && (mode === "plat2d" || mode === "char3d")) {
                this.platformStep(i);
            } else if (
                mode === "rigid" ||
                mode === "rope" ||
                mode === "ballistic" ||
                (!side && (mode === "char3d" || mode === "vehicle" || mode === "forces"))
            ) {
                on3d.push(i);
            } else {
                this.planar(i);
            }
        }
        if (on3d.length > 0) {
            this.step3d(on3d);
        }
    }

    // engine.js's platformer step in pixels. The instance's y is its middle, the core's its feet.
    private platformStep(i: Inst): void {
        const k = PX_PER_UNIT;
        const r = i.thing.body.r ?? 0.4;
        const b: Body2d = {
            x: i.x * k,
            y: (i.y + r) * k,
            vx: 0,
            vy: i.vy * k,
            onGround: i.onGround,
            plat: null,
        };
        const plats = this.space.solids.map((s) => ({ x: s.x * k, y: s.y * k, w: s.w * k }));
        step2d(
            b,
            Math.sign(i.vx),
            Math.abs(i.vx) * k,
            this.space.gravity * k,
            this.space.w * k,
            plats,
        );
        i.x = b.x / k;
        i.y = Math.min(b.y / k - r, this.space.h - r);
        i.vx = b.vx / k;
        i.vy = b.vy / k;
        i.onGround = b.onGround;
    }

    // The same step with gravity off and no platforms, which moves a body at its velocity on both
    // axes, then the spike's own push out of solids, since the prototype's top-down game has no
    // walls.
    private planar(i: Inst): void {
        const k = PX_PER_UNIT;
        const r = i.thing.body.r ?? 0.4;
        const b: Body2d = {
            x: i.x * k,
            y: i.y * k,
            vx: 0,
            vy: i.vy * k,
            onGround: false,
            plat: null,
        };
        step2d(b, Math.sign(i.vx), Math.abs(i.vx) * k, 0, this.space.w * k, []);
        i.x = b.x / k;
        i.y = b.y / k;
        i.onGround = false;
        for (const s of this.space.solids) {
            this.pushOut(i, s, r);
        }
        i.x = Math.max(r, Math.min(this.space.w - r, i.x));
        i.y = Math.max(r, Math.min(this.space.h - r, i.y));
    }

    // A side space is the core's x and up plane, with y measured down from the space's top; any
    // other space is the core's ground plane, x and z.
    private toCore(x: number, y: number, up: number): Vec3 {
        return this.space.gravity > 0 ? [x, this.space.h - y, 0] : [x, up, y];
    }

    private velToCore(vx: number, vy: number, up: number): Vec3 {
        return this.space.gravity > 0 ? [vx, -vy, 0] : [vx, up, vy];
    }

    private coreWorld(): World3d {
        if (this.world3d !== undefined) {
            return this.world3d;
        }
        const side = this.space.gravity > 0;
        const solids = this.space.solids.map((s): { p: Vec3; h: Vec3 } =>
            side
                ? { p: this.toCore(s.x + s.w / 2, s.y + s.h / 2, 0), h: [s.w / 2, s.h / 2, 1] }
                : { p: [s.x + s.w / 2, 1, s.y + s.h / 2], h: [s.w / 2, 1, s.h / 2] },
        );
        const walls2d = this.space.solids.flatMap((s): [number, number, number, number][] => [
            [s.x, s.y, s.x + s.w, s.y],
            [s.x + s.w, s.y, s.x + s.w, s.y + s.h],
            [s.x + s.w, s.y + s.h, s.x, s.y + s.h],
            [s.x, s.y + s.h, s.x, s.y],
        ]);
        this.world3d = {
            gravity: { dir: [0, -1, 0], g: this.space.gravity, floor: 0 },
            solids,
            walls: side ? [] : this.space.solids.map((s) => [s.x, s.y, s.w, s.h]),
            walls2d: side ? [] : walls2d,
        };
        return this.world3d;
    }

    private newBody(i: Inst): Body3d {
        const body = i.thing.body;
        const r = body.r ?? 0.4;
        const v = this.velToCore(i.vx, i.vy, 0);
        switch (body.mode) {
            case "char3d":
                return {
                    mode: "character3d",
                    v,
                    r,
                    speed: 0,
                    accel: 30,
                    jumpV: body.jump ?? 11,
                    ground: true,
                    fwd: [0, 0, 1],
                    ctrl: { dir: undefined, jump: false },
                };
            case "vehicle":
                return {
                    mode: "vehicle",
                    v,
                    r,
                    speed: 0,
                    maxSpeed: body.speed ?? 6,
                    accel: 14,
                    brake: 24,
                    steer: 0,
                    steerMax: 0.7,
                    yaw: Math.atan2(i.vx, i.vy),
                    wheelbase: 1.1,
                    grip: 10,
                    ctrl: { throttle: 0, steer: 0 },
                };
            case "forces":
                return { mode: "roll", v, r, g: 30, damp: 3, bounce: 0.3, tilt: [0, 0] };
            case "rigid":
                return {
                    mode: "rigid",
                    v,
                    h: [r, r, r],
                    damp: 0.05,
                    friction: 8,
                    ground: false,
                    on: null,
                };
            case "rope":
                return { mode: "rope", v, anchor: this.toCore(i.x, i.y, r), len: 1.5, damp: 0.2 };
            default:
                return { mode: "ballistic", v, r, drag: 0, bounce: 0.3, rest: false };
        }
    }

    // Hand a steered body its control for this step from the velocity the behaviours asked for.
    private control(b: Body3d, vx: number, vy: number): void {
        const sp = Math.hypot(vx, vy);
        if (b.mode === "character3d") {
            b.speed = sp;
            b.ctrl.dir = sp > 1e-6 ? [vx / sp, 0, vy / sp] : undefined;
        } else if (b.mode === "vehicle") {
            b.maxSpeed = Math.max(b.maxSpeed, sp);
            if (sp < 1e-6) {
                b.ctrl = { throttle: 0, steer: 0 };
            } else {
                const want = Math.atan2(vx, vy);
                const diff = Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw));
                b.ctrl = {
                    throttle: (sp / b.maxSpeed) * (Math.cos(diff) > -0.3 ? 1 : 0.3),
                    steer: Math.max(-1, Math.min(1, -diff * 2)),
                };
            }
        } else if (b.mode === "roll") {
            const tilt = (u: number): number =>
                Math.asin(Math.max(-1, Math.min(1, (u * b.damp) / b.g)));
            b.tilt = [tilt(vx), tilt(vy)];
        }
    }

    private step3d(list: Inst[]): void {
        const w = this.coreWorld();
        const side = this.space.gravity > 0;
        const ents: Ent3d[] = [];
        for (const i of list) {
            const r = i.thing.body.r ?? 0.4;
            let c = this.cores.get(i.key);
            if (c === undefined) {
                c = {
                    ent: { p: this.toCore(i.x, i.y, r), body: this.newBody(i) },
                    x: i.x,
                    y: i.y,
                    vx: i.vx,
                    vy: i.vy,
                };
                this.cores.set(i.key, c);
            }
            const b = c.ent.body;
            if (c.x !== i.x || c.y !== i.y) {
                c.ent.p = this.toCore(i.x, i.y, c.ent.p[1]);
            }
            if (b.mode === "character3d" || b.mode === "vehicle" || b.mode === "roll") {
                this.control(b, i.vx, i.vy);
            } else if (c.vx !== i.vx || c.vy !== i.vy) {
                b.v = this.velToCore(i.vx, i.vy, b.v[1]);
                if (b.mode === "ballistic") {
                    b.rest = false;
                }
            }
            ents.push(c.ent);
        }
        stepPhysics(w, ents, DT);
        for (const i of list) {
            const c = this.cores.get(i.key);
            if (c === undefined) {
                continue;
            }
            const p = c.ent.p;
            const v = c.ent.body.v;
            i.x = p[0];
            i.y = side ? this.space.h - p[1] : p[2];
            i.vx = v[0];
            i.vy = side ? -v[1] : v[2];
            i.onGround = false;
            const out = i.x < -2 || i.y < -2 || i.x > this.space.w + 2 || i.y > this.space.h + 2;
            if (out && i.thing.body.mode === "ballistic") {
                i.alive = false;
            } else if (out) {
                i.x = Math.max(0, Math.min(this.space.w, i.x));
                i.y = Math.max(0, Math.min(this.space.h, i.y));
            }
            c.x = i.x;
            c.y = i.y;
            c.vx = i.vx;
            c.vy = i.vy;
        }
    }

    private pushOut(i: Inst, s: Box, r: number): void {
        const cx = Math.max(s.x, Math.min(s.x + s.w, i.x));
        const cy = Math.max(s.y, Math.min(s.y + s.h, i.y));
        const dx = i.x - cx;
        const dy = i.y - cy;
        const d = Math.hypot(dx, dy);
        if (d >= r) {
            return;
        }
        if (d < 1e-6) {
            i.y = s.y - r;
            i.vy = Math.min(0, i.vy);
            i.onGround = true;
            return;
        }
        i.x = cx + (dx / d) * r;
        i.y = cy + (dy / d) * r;
        if (Math.abs(dy) > Math.abs(dx) && dy < 0) {
            i.vy = Math.min(0, i.vy);
            i.onGround = true;
        } else if (Math.abs(dy) > Math.abs(dx)) {
            i.vy = Math.max(0, i.vy);
        }
    }

    private contactsPhase(wave: Ev[]): void {
        const bodies = this.live().filter(
            (i) => i.thing.body.r !== undefined || i.thing.body.shape === "cell",
        );
        const now = new Set<string>();
        for (let a = 0; a < bodies.length; a++) {
            for (let b = a + 1; b < bodies.length; b++) {
                const p = bodies[a];
                const q = bodies[b];
                if (p === undefined || q === undefined) {
                    continue;
                }
                const rp = p.thing.body.r ?? 0.5;
                const rq = q.thing.body.r ?? 0.5;
                if (Math.hypot(p.x - q.x, p.y - q.y) < rp + rq) {
                    const key = `${String(p.key)}:${String(q.key)}`;
                    now.add(key);
                    if (!this.contacts.has(key)) {
                        wave.push({
                            type: "touch",
                            self: { kind: "inst", inst: p },
                            other: q,
                            fields: {},
                        });
                    }
                }
            }
        }
        this.contacts = now;
    }

    private becomesWave(): void {
        const wave: Ev[] = [];
        const ctx: Ctx = { self: { kind: "game" }, other: undefined, ev: {} };
        for (const rule of this.ordered()) {
            const w = rule.when as Record<string, unknown>;
            if (!("becomes" in w)) {
                continue;
            }
            const members =
                w["each"] === undefined
                    ? [{ kind: "game" as const }]
                    : this.select(w["each"] as SelectorInput, ctx);
            for (const m of members) {
                const key = `${rule.id}/${m.kind === "player" ? m.seat : m.kind === "inst" ? String(m.inst.key) : "game"}`;
                const mctx: Ctx = { self: m, other: undefined, ev: {} };
                const now = this.truth(this.cond(w["becomes"] as CondInput), mctx);
                const before = this.becomesPrev.get(key) ?? this.becomesPrev.get(rule.id) ?? now;
                this.becomesPrev.set(key, now);
                if (now && !before && this.truth(this.cond(rule.if), mctx)) {
                    for (const a of rule.do) {
                        this.act(a, mctx, wave);
                    }
                }
            }
        }
        this.cascade(wave);
    }

    outcome(): { kind: "win" | "lose" | "end"; side: string } | undefined {
        const win = this.claims.find((c) => c.kind === "win");
        return (
            win ??
            this.claims.find((c) => c.kind === "lose") ??
            this.claims.find((c) => c.kind === "end")
        );
    }
}

export function run(recipe: Recipe, seed: number, policy: Policy, seconds: number): RunResult {
    let world: World | undefined;
    try {
        const w = new World(recipe, seed);
        world = w;
        const total = Math.round(seconds / DT);
        for (let s = 0; s < total; s++) {
            w.step(policy(w, w.t));
            const o = w.outcome();
            if (o !== undefined) {
                const solo = recipe.players.outcome.sides === "solo";
                const p1 = o.side === "p1" || o.side === "solo";
                const outcome =
                    o.kind === "end"
                        ? "ended"
                        : (o.kind === "win") === (solo || p1)
                          ? "won"
                          : "lost";
                return {
                    outcome,
                    winner: o.kind === "win" ? o.side : undefined,
                    seconds: w.t,
                    fault: undefined,
                    steps: w.tick,
                    events: w.events,
                    says: w.says,
                };
            }
        }
        return {
            outcome: "none",
            winner: undefined,
            seconds: w.t,
            fault: undefined,
            steps: w.tick,
            events: w.events,
            says: w.says,
        };
    } catch (e) {
        return {
            outcome: "none",
            winner: undefined,
            seconds: world?.t ?? 0,
            fault: e instanceof Error ? e.message : String(e),
            steps: world?.tick ?? 0,
            events: world?.events ?? 0,
            says: world?.says ?? 0,
        };
    }
}

export const nullPolicy: Policy = () => ({ pads: new Map(), choices: [] });

// What a still shows: the space, and each live thing where it stands after `seconds` with no input.
export interface Still {
    space: Resolved;
    things: { id: string; tags: string[]; x: number; y: number; r: number }[];
    stats: Record<string, number>;
}

export function still(recipe: Recipe, seed: number, seconds: number): Still {
    const w = new World(recipe, seed);
    for (let s = 0; s < Math.round(seconds / DT) && w.outcome() === undefined; s++) {
        w.step(nullPolicy(w, w.t));
    }
    const stats: Record<string, number> = Object.fromEntries(w.game);
    for (const [stat, v] of w.players.values().next().value ?? []) {
        stats[stat] = v;
    }
    return {
        space: w.space,
        things: w.live().flatMap((i) =>
            i.hidden
                ? []
                : [
                      {
                          id: i.thing.id,
                          tags: i.thing.tags,
                          x: i.x,
                          y: i.y,
                          r: i.thing.body.r ?? 0.4,
                      },
                  ],
        ),
        stats,
    };
}

// A scripted bot: walk to the nearest thing of the first kind it seeks that is still there, step away from what it avoids, jump on a
// beat in side-view games, and make the demo's timed choices.
export function botPolicy(plan: BotPlan): Policy {
    const made = new Set<number>();
    const slider = plan.slide === undefined ? undefined : slidePilot(plan.slide);
    return (w, t) => {
        const pads = new Map<string, SeatInput>();
        for (const seat of w.recipe.players.seats) {
            if (seat.controller === "cpu") {
                continue;
            }
            const h = w.hero(seat.id);
            if (h === undefined) {
                continue;
            }
            if (slider !== undefined) {
                pads.set(seat.id, slider(w, h));
                continue;
            }
            const want = plan.seek.find((s) =>
                w.live().some((i) => i !== h && (i.thing.id === s || i.thing.tags.includes(s))),
            );
            const targets = w
                .live()
                .filter(
                    (i) =>
                        i !== h &&
                        want !== undefined &&
                        (i.thing.id === want || i.thing.tags.includes(want)),
                );
            targets.sort(
                (a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y),
            );
            let dx = 0;
            let dy = 0;
            const target = targets[0];
            if (target !== undefined) {
                const d = Math.max(1e-6, Math.hypot(target.x - h.x, target.y - h.y));
                dx = (target.x - h.x) / d;
                dy = (target.y - h.y) / d;
            }
            for (const i of w.live()) {
                if ((plan.avoid ?? []).some((s) => i.thing.id === s || i.thing.tags.includes(s))) {
                    const d = Math.hypot(i.x - h.x, i.y - h.y);
                    if (d < 2.5 && d > 1e-6) {
                        dx -= ((i.x - h.x) / d) * 1.5;
                        dy -= ((i.y - h.y) / d) * 1.5;
                    }
                }
            }
            const len = Math.hypot(dx, dy);
            if (len > 1) {
                dx /= len;
                dy /= len;
            }
            const jump =
                plan.jumpEvery !== undefined &&
                Math.floor(t / plan.jumpEvery) !== Math.floor((t - DT) / plan.jumpEvery);
            pads.set(seat.id, {
                dx,
                dy,
                jump: jump || (target !== undefined && target.y < h.y - 1.2),
            });
        }
        const choices: Choice[] = [];
        for (const [i, c] of (plan.choices ?? []).entries()) {
            if (!made.has(i) && t >= c.at) {
                made.add(i);
                choices.push({ seat: "p1", control: c.control, verb: c.verb, option: c.option });
            }
        }
        return { pads, choices };
    };
}

const DIRS: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];

interface Grid {
    w: number;
    h: number;
    walls: boolean[];
}

interface Push {
    from: number;
    dir: number;
}

function stepCell(g: Grid, c: number, dir: number): number {
    const d = DIRS[dir] ?? [0, 0];
    const x = (c % g.w) + d[0];
    const y = Math.floor(c / g.w) + d[1];
    return x < 0 || y < 0 || x >= g.w || y >= g.h ? -1 : y * g.w + x;
}

// The cells the hero can walk to, each with the cell it was reached from.
function walkable(g: Grid, start: number, blocks: Set<number>): Map<number, number> {
    const seen = new Map<number, number>([[start, start]]);
    const queue = [start];
    for (let q = 0; q < queue.length; q++) {
        const c = queue[q] ?? start;
        for (let dir = 0; dir < DIRS.length; dir++) {
            const n = stepCell(g, c, dir);
            if (n >= 0 && g.walls[n] !== true && !blocks.has(n) && !seen.has(n)) {
                seen.set(n, c);
                queue.push(n);
            }
        }
    }
    return seen;
}

// Breadth-first search over block layouts: a push slides a block until a wall, the edge or
// another block stops it, and a block that stops on a spot covers it.
function solveSlides(g: Grid, blocks: number[], spots: number[], hero: number): Push[] | undefined {
    const seen = new Set<string>();
    const queue: { blocks: number[]; spots: number[]; hero: number; path: Push[] }[] = [
        { blocks, spots, hero, path: [] },
    ];
    for (let q = 0; q < queue.length && q < 200000; q++) {
        const s = queue[q];
        if (s === undefined) {
            break;
        }
        if (s.spots.length === 0) {
            return s.path;
        }
        const taken = new Set(s.blocks);
        const reach = walkable(g, s.hero, taken);
        const layout = [...s.blocks].sort((a, b) => a - b).join(",");
        const key = `${layout}|${s.spots.join(",")}|${String(Math.min(...reach.keys()))}`;
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        for (const [j, b] of s.blocks.entries()) {
            for (let dir = 0; dir < DIRS.length; dir++) {
                const from = stepCell(g, b, dir ^ 1);
                if (from < 0 || !reach.has(from)) {
                    continue;
                }
                let c = b;
                for (let n = stepCell(g, c, dir); n >= 0 && g.walls[n] !== true && !taken.has(n);) {
                    c = n;
                    n = stepCell(g, c, dir);
                }
                if (c === b) {
                    continue;
                }
                queue.push({
                    blocks: s.blocks.map((x, k) => (k === j ? c : x)),
                    spots: s.spots.filter((x) => x !== c),
                    hero: b,
                    path: [...s.path, { from: b, dir }],
                });
            }
        }
    }
    return undefined;
}

// Plays a slide puzzle: plans from the live layout, walks cell centre to cell centre to the
// cell behind the block, shoves, and plans again once the block has moved.
function slidePilot(slide: { block: string; onto: string }): (w: World, h: Inst) => SeatInput {
    let push: (Push & { key: number }) | undefined;
    let route: number[] = [];
    let unsolved: string | undefined;
    const idle = { dx: 0, dy: 0, jump: false };
    return (w, h) => {
        const g: Grid = { w: Math.ceil(w.space.w), h: Math.ceil(w.space.h), walls: [] };
        const cellOf = (x: number, y: number): number => Math.floor(y) * g.w + Math.floor(x);
        const named = (i: Inst, id: string): boolean =>
            i.thing.id === id || i.thing.tags.includes(id);
        const blocks = w.live().filter((i) => named(i, slide.block));
        if (push !== undefined) {
            const key = push.key;
            const b = blocks.find((i) => i.key === key);
            if (b === undefined || cellOf(b.x, b.y) !== push.from) {
                push = undefined;
            }
        }
        if (push === undefined) {
            for (let c = 0; c < g.w * g.h; c++) {
                const x = (c % g.w) + 0.5;
                const y = Math.floor(c / g.w) + 0.5;
                g.walls.push(
                    w.space.solids.some(
                        (s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h,
                    ),
                );
            }
            const cells = blocks.map((i) => cellOf(i.x, i.y));
            const spots = w
                .live()
                .filter((i) => named(i, slide.onto))
                .map((i) => cellOf(i.x, i.y))
                .sort((a, b) => a - b);
            const start = cellOf(h.x, h.y);
            const layout = `${cells.join(",")}|${spots.join(",")}`;
            if (layout === unsolved) {
                return idle;
            }
            const first = solveSlides(g, cells, spots, start)?.[0];
            const block = blocks.find((i) => cellOf(i.x, i.y) === first?.from);
            if (first === undefined || block === undefined) {
                unsolved = layout;
                return idle;
            }
            push = { ...first, key: block.key };
            const parents = walkable(g, start, new Set(cells));
            route = [];
            for (let c = stepCell(g, first.from, first.dir ^ 1); c !== start;) {
                route.unshift(c);
                c = parents.get(c) ?? start;
            }
            route.unshift(start);
        }
        const next = route[0];
        if (next === undefined) {
            const d = DIRS[push.dir] ?? [0, 0];
            return { dx: d[0], dy: d[1], jump: false };
        }
        const tx = (next % g.w) + 0.5 - h.x;
        const ty = Math.floor(next / g.w) + 0.5 - h.y;
        const dist = Math.hypot(tx, ty);
        if (dist < 1e-6) {
            route.shift();
            return idle;
        }
        const k = 1 / Math.max(dist, (h.thing.body.speed ?? 4) * DT);
        return { dx: tx * k, dy: ty * k, jump: false };
    };
}
