// A throwaway effect-graph and potential pass (lumen-composed.md sections 3 to 5): stocks per
// stat, supplies per template, edges from every action, clock and spawner, goals normalised from
// the rules, the checkable subset, the potential of threshold goals and the static no-trap
// check. Stocks are kept per stat rather than per owner, which over-approximates for games with
// several seats. Its cost per recipe is the spike's measurement 8.

import type { Action, Cond, CondInput, Recipe, Rule, SelectorInput } from "./blocks.ts";
import { parseCond, parseNum, parseSelector } from "./conditions.ts";

type Bound = number | "unbounded";

interface Edge {
    kind: "move" | "harvest" | "create" | "destroy" | "spawn";
    from: string | undefined;
    to: string | undefined;
    amount: Bound;
    rule: string;
}

export interface GoalReport {
    rule: string;
    claim: "win" | "lose" | "end";
    shape: "threshold" | "contact" | "node" | "state" | "time" | "opaque";
    inSubset: boolean;
    reason: string;
    potential: Bound | undefined;
    target: number | undefined;
    refuted: boolean;
    staticNoTrap: boolean;
}

export interface StaticReport {
    nodes: number;
    edges: number;
    goals: GoalReport[];
}

const stock = (stat: string): string => `stock:${stat}`;
const supply = (thing: string): string => `supply:${thing}`;

function asCond(c: CondInput | undefined): Cond | undefined {
    if (c === undefined) {
        return undefined;
    }
    return typeof c === "string" ? parseCond(c) : c;
}

function templatesOf(r: Recipe, s: unknown, self: string[], other: string[] = []): string[] {
    if (s === undefined) {
        return self;
    }
    const sel = typeof s === "string" ? parseSelector(s) : (s as ReturnType<typeof parseSelector>);
    switch (sel.sel) {
        case "thing":
            return [sel.thing];
        case "tag":
            return r.things.filter((t) => t.tags.includes(sel.tag)).map((t) => t.id);
        case "self":
            return self;
        case "other":
            return other;
        default:
            return [];
    }
}

function partyTemplates(r: Recipe, rule: Rule): { self: string[]; other: string[] } {
    const w = rule.when as Record<string, unknown>;
    if (w["event"] === "touch") {
        return { self: templatesOf(r, w["a"], []), other: templatesOf(r, w["b"], []) };
    }
    if (w["event"] === "stat-zero" || w["event"] === "stat-max") {
        const on = r.stats.find((s) => s.id === w["stat"])?.on;
        if (on?.kind === "thing") {
            return { self: [on.thing], other: [] };
        }
        if (on?.kind === "tag") {
            return { self: templatesOf(r, `tag:${on.tag}`, []), other: [] };
        }
    }
    return { self: [], other: [] };
}

function literal(v: unknown): number | undefined {
    if (typeof v === "number") {
        return v;
    }
    if (typeof v === "string") {
        const c = parseNum(v);
        return typeof c === "number" ? c : undefined;
    }
    return undefined;
}

function statOf(v: unknown): string | undefined {
    if (typeof v === "string") {
        const c = parseNum(v);
        return typeof c === "object" && "stat" in c ? c.stat : undefined;
    }
    if (typeof v === "object" && v !== null && "stat" in v) {
        return String((v).stat);
    }
    return undefined;
}

function deadline(r: Recipe): number | undefined {
    for (const rule of r.rules) {
        const w = rule.when as Record<string, unknown>;
        if (
            w["event"] === "stat-zero" &&
            rule.do.some((a) => a.act === "lose" || a.act === "end")
        ) {
            const s = r.stats.find((x) => x.id === w["stat"]);
            if (s?.on.kind === "game" && s.perSecond !== undefined && s.perSecond < 0) {
                return s.start / -s.perSecond;
            }
        }
    }
    return undefined;
}

export function buildEdges(r: Recipe): Edge[] {
    const edges: Edge[] = [];
    const round = deadline(r);
    for (const rule of r.rules) {
        const parties = partyTemplates(r, rule);
        const raises = rule.do.filter(
            (a) => a.act === "change-stat" && (literal(a["by"]) ?? 0) > 0,
        );
        const removes = rule.do.filter((a) => a.act === "remove");
        for (const a of rule.do) {
            edges.push(...actionEdges(r, rule, a, parties, raises, removes));
        }
    }
    for (const s of r.stats) {
        if (s.perSecond !== undefined && s.perSecond !== 0) {
            const amount: Bound = round === undefined ? "unbounded" : Math.abs(s.perSecond) * round;
            edges.push({
                kind: s.perSecond > 0 ? "create" : "destroy",
                from: undefined,
                to: stock(s.id),
                amount,
                rule: `clock:${s.id}`,
            });
        }
    }
    for (const sp of r.spawners ?? []) {
        const makes = typeof sp.make === "string" ? [sp.make] : sp.make.map((m) => m.thing);
        const total: Bound =
            sp.at === "start"
                ? (sp.count ?? 1)
                : typeof sp.at === "object" && round !== undefined
                  ? Math.ceil(round / sp.at.every)
                  : "unbounded";
        for (const m of makes) {
            edges.push({
                kind: "spawn",
                from: undefined,
                to: supply(m),
                amount: total,
                rule: `spawner:${sp.id}`,
            });
        }
    }
    for (const s of r.schedules ?? []) {
        for (const row of s.rows) {
            const entries =
                row.spawn?.bag ??
                (row.spawn?.make === undefined
                    ? []
                    : [{ make: row.spawn.make, count: row.spawn.count ?? 1 }]);
            for (const e of entries) {
                const n = Array.isArray(e.count) ? e.count[1] : e.count;
                edges.push({
                    kind: "spawn",
                    from: undefined,
                    to: supply(e.make),
                    amount: n * (s.repeat ?? 1),
                    rule: `schedule:${s.id}`,
                });
            }
        }
    }
    for (const t of r.things) {
        if (t.count === "one" || t.count === "per-seat") {
            edges.push({
                kind: "spawn",
                from: undefined,
                to: supply(t.id),
                amount: t.count === "one" ? 1 : r.players.seats.length,
                rule: `start:${t.id}`,
            });
        }
    }
    return edges;
}

function actionEdges(
    r: Recipe,
    rule: Rule,
    a: Action,
    parties: { self: string[]; other: string[] },
    raises: Action[],
    removes: Action[],
): Edge[] {
    const out: Edge[] = [];
    switch (a.act) {
        case "change-stat": {
            const by = literal(a["by"]);
            const target = stock(String(a["stat"]));
            const harvested = removes.length > 0 && by !== undefined && by > 0;
            if (harvested) {
                for (const rm of removes) {
                    for (const t of templatesOf(r, rm["target"], parties.self, parties.other)) {
                        out.push({
                            kind: "harvest",
                            from: supply(t),
                            to: target,
                            amount: by,
                            rule: rule.id,
                        });
                    }
                }
                if (out.length > 0) {
                    break;
                }
            }
            if (by === undefined) {
                out.push({
                    kind: "create",
                    from: undefined,
                    to: target,
                    amount: "unbounded",
                    rule: rule.id,
                });
                out.push({
                    kind: "destroy",
                    from: target,
                    to: undefined,
                    amount: "unbounded",
                    rule: rule.id,
                });
            } else if (by > 0) {
                out.push({
                    kind: "create",
                    from: undefined,
                    to: target,
                    amount: by,
                    rule: rule.id,
                });
            } else if (by < 0) {
                out.push({
                    kind: "destroy",
                    from: target,
                    to: undefined,
                    amount: -by,
                    rule: rule.id,
                });
            }
            break;
        }
        case "set-stat": {
            const def = r.stats.find((s) => s.id === a["stat"]);
            const span: Bound =
                def?.min !== undefined && def.max !== undefined ? def.max - def.min : "unbounded";
            out.push({
                kind: "create",
                from: undefined,
                to: stock(String(a["stat"])),
                amount: span,
                rule: rule.id,
            });
            out.push({
                kind: "destroy",
                from: stock(String(a["stat"])),
                to: undefined,
                amount: span,
                rule: rule.id,
            });
            break;
        }
        case "move-stat": {
            const from = statOf(a["from"]);
            const to = statOf(a["to"]);
            if (from !== undefined && to !== undefined) {
                out.push({
                    kind: "move",
                    from: stock(from),
                    to: stock(to),
                    amount: a["by"] === "all" ? "unbounded" : (literal(a["by"]) ?? "unbounded"),
                    rule: rule.id,
                });
            }
            break;
        }
        case "remove": {
            const t = templatesOf(r, a["target"], parties.self, parties.other);
            if (raises.length === 0) {
                for (const x of t) {
                    out.push({
                        kind: "destroy",
                        from: supply(x),
                        to: undefined,
                        amount: 1,
                        rule: rule.id,
                    });
                }
            }
            break;
        }
        case "spawn":
            out.push({
                kind: "spawn",
                from: undefined,
                to: supply(String(a["make"])),
                amount: "unbounded",
                rule: rule.id,
            });
            break;
        default:
            break;
    }
    return out;
}

// Quantities a threshold reads: stat stocks and template supplies, with the direction each is read in.
function quantities(r: Recipe, c: Cond, dir: 1 | -1, out: Map<string, number>): boolean {
    if (typeof c !== "object") {
        return true;
    }
    const mark = (node: string, d: number): boolean => {
        const prev = out.get(node);
        out.set(node, d);
        return prev === undefined || prev === d;
    };
    if ("stat" in c) {
        return mark(stock(c.stat), dir);
    }
    if ("agg" in c) {
        if (c.agg === "count") {
            const ts = templatesOf(r, c.of, []);
            return ts.every((t) => mark(supply(t), dir));
        }
        if ("over" in c) {
            return mark(stock(c.over.stat), dir);
        }
        return false;
    }
    if ("math" in c) {
        return c.math !== "-" && c.args.every((a) => quantities(r, a, dir, out));
    }
    if ("cmp" in c) {
        if (c.cmp === "!=") {
            return false;
        }
        const up = c.cmp === ">=" || c.cmp === ">";
        const lit = typeof c.r === "number";
        if (!lit) {
            return false;
        }
        return quantities(r, c.l, up ? dir : (-dir as 1 | -1), out);
    }
    if ("and" in c) {
        return c.and.every((x) => quantities(r, x, dir, out));
    }
    if ("or" in c) {
        return c.or.every((x) => quantities(r, x, dir, out));
    }
    if ("atom" in c) {
        return c.atom === "schedule-done";
    }
    return false;
}

function threshold(c: Cond): { target: number } | undefined {
    if (
        typeof c === "object" &&
        "cmp" in c &&
        (c.cmp === ">=" || c.cmp === ">") &&
        typeof c.r === "number"
    ) {
        return { target: c.cmp === ">" ? c.r + 1 : c.r };
    }
    if (typeof c === "object" && "and" in c) {
        for (const x of c.and) {
            const t = threshold(x);
            if (t !== undefined) {
                return t;
            }
        }
    }
    return undefined;
}

function initial(r: Recipe, node: string): number {
    if (node.startsWith("stock:")) {
        return r.stats.find((s) => `stock:${s.id}` === node)?.start ?? 0;
    }
    return 0;
}

function potential(
    r: Recipe,
    edges: Edge[],
    goalNodes: string[],
): { value: Bound; contributing: Set<string> } {
    const contributing = new Set(goalNodes);
    let grew = true;
    while (grew) {
        grew = false;
        for (const e of edges) {
            if (
                (e.kind === "move" || e.kind === "harvest") &&
                e.to !== undefined &&
                e.from !== undefined &&
                contributing.has(e.to) &&
                !contributing.has(e.from)
            ) {
                contributing.add(e.from);
                grew = true;
            }
        }
    }
    let value: Bound = 0;
    const add = (v: Bound): void => {
        value = value === "unbounded" || v === "unbounded" ? "unbounded" : value + v;
    };
    for (const n of contributing) {
        add(initial(r, n));
        if (n.startsWith("supply:")) {
            const yieldMax = Math.max(
                1,
                ...edges
                    .filter((e) => e.kind === "harvest" && e.from === n)
                    .map((e) => (e.amount === "unbounded" ? 1 : e.amount)),
            );
            for (const e of edges.filter((x) => x.kind === "spawn" && x.to === n)) {
                add(e.amount === "unbounded" ? "unbounded" : e.amount * yieldMax);
            }
        }
    }
    for (const e of edges) {
        if (
            e.kind === "create" &&
            e.to !== undefined &&
            contributing.has(e.to) &&
            !e.rule.startsWith("clock:")
        ) {
            const tied = edges.some((h) => h.kind === "harvest" && h.rule === e.rule);
            add(tied ? 0 : "unbounded");
        } else if (e.kind === "create" && e.to !== undefined && contributing.has(e.to)) {
            add(e.amount);
        }
    }
    return { value, contributing };
}

function normalise(r: Recipe, rule: Rule): { shape: GoalReport["shape"]; cond: Cond | undefined } {
    const w = rule.when as Record<string, unknown>;
    if ("becomes" in w) {
        return { shape: "threshold", cond: asCond(w["becomes"] as CondInput) };
    }
    switch (w["event"]) {
        case "stat-changed":
            return { shape: "threshold", cond: asCond(rule.if) };
        case "stat-max": {
            const s = r.stats.find((x) => x.id === w["stat"]);
            return {
                shape: "threshold",
                cond: s?.max === undefined ? undefined : { cmp: ">=", l: { stat: s.id }, r: s.max },
            };
        }
        case "stat-zero": {
            const s = r.stats.find((x) => x.id === w["stat"]);
            return { shape: s?.perSecond !== undefined ? "time" : "threshold", cond: undefined };
        }
        case "touch":
        case "collect":
        case "hurt":
            return { shape: "contact", cond: asCond(rule.if) };
        case "enter-node":
        case "graph-ended":
            return { shape: "node", cond: undefined };
        case "state-entered":
            return { shape: "state", cond: undefined };
        default:
            return { shape: "opaque", cond: undefined };
    }
}

export function staticPass(r: Recipe): StaticReport {
    const edges = buildEdges(r);
    const nodes = new Set<string>();
    for (const e of edges) {
        for (const n of [e.from, e.to]) {
            if (n !== undefined) {
                nodes.add(n);
            }
        }
    }
    const goals: GoalReport[] = [];
    for (const rule of r.rules) {
        const claim = rule.do.find(
            (a) => a.act === "win" || a.act === "lose" || a.act === "end",
        )?.act;
        if (claim !== "win" && claim !== "lose" && claim !== "end") {
            continue;
        }
        const { shape, cond } = normalise(r, rule);
        const report: GoalReport = {
            rule: rule.id,
            claim,
            shape,
            inSubset: false,
            reason: "",
            potential: undefined,
            target: undefined,
            refuted: false,
            staticNoTrap: false,
        };
        if (shape !== "threshold" || cond === undefined || claim !== "win") {
            report.reason = shape === "threshold" ? "lose-or-end goal" : `${shape} goal`;
            goals.push(report);
            continue;
        }
        const qs = new Map<string, number>();
        const monotone = quantities(r, cond, 1, qs);
        const up = [...qs].filter(([, d]) => d === 1).map(([n]) => n);
        const clocked =
            up.length > 0 &&
            up.every((n) =>
                edges
                    .filter((e) => e.to === n || e.from === n)
                    .every((e) => e.rule.startsWith("clock:")),
            );
        if (clocked) {
            report.shape = "time";
            report.reason = "survive goal: the threshold reads only a stat clock";
            goals.push(report);
            continue;
        }
        const untracked = up.filter((n) =>
            edges.some(
                (e) =>
                    e.to === n &&
                    e.kind === "create" &&
                    e.amount === "unbounded" &&
                    !e.rule.startsWith("clock:"),
            ),
        );
        report.inSubset = monotone && untracked.length === 0;
        report.reason = !monotone
            ? "not-monotone"
            : untracked.length > 0
              ? `untracked: ${untracked.join(", ")}`
              : "in subset";
        const t = threshold(cond);
        if (report.inSubset && t !== undefined && up.length > 0) {
            const p = potential(r, edges, up);
            report.potential = p.value;
            report.target = t.target;
            report.refuted = p.value !== "unbounded" && p.value < t.target;
            const lowering = edges.some(
                (e) =>
                    (e.kind === "move" &&
                        e.from !== undefined &&
                        p.contributing.has(e.from) &&
                        (e.to === undefined || !p.contributing.has(e.to))) ||
                    (e.kind === "destroy" && e.from !== undefined && p.contributing.has(e.from)) ||
                    (e.kind === "harvest" &&
                        e.from !== undefined &&
                        p.contributing.has(e.from) &&
                        (e.to === undefined || !p.contributing.has(e.to))),
            );
            report.staticNoTrap = !lowering;
        } else if (report.inSubset) {
            report.reason = "in subset; downward threshold, whose floor the spike doesn't compute";
        }
        goals.push(report);
    }
    return { nodes: nodes.size, edges: edges.length, goals };
}
