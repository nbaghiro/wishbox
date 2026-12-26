// One review per version, as the client would run it: build the over-approximation, refute
// from it or plan a winning tape, replay the tape on a fresh instance, then look for a trap
// within what is left of the work budget. The same code runs in Node and in Chrome, so it
// uses no Node or DOM API; the caller passes the clock and the heap reading.

import { buildNav, domain3D, emberVersions, type NavGraph } from "./char3d.ts";
import { lanternVersions } from "./lantern.ts";
import { buildReach, domain2D } from "./plat2d.ts";
import {
    guide,
    meter,
    plan,
    probeTrap,
    replay,
    seekTrap,
    type Domain,
    type Meter,
    type SearchOptions,
} from "./search.ts";

// budgets.toml [review] work_units and [latency_ms] client_verdict_tier2, copied here because
// the spike may not import outside its folder; main.ts checks them against the file.
export const WORK_UNITS = 2_000_000;
export const CLIENT_VERDICT_TIER2_MS = [300, 1000] as const;
const MAX_LEGS = 400;
const GEM_FRAMES = 60;
const GRAPH_EDGE_BYTES = 16;

export interface Deps {
    readonly clock: () => number;
    readonly heap: () => number;
}

type Verdict = "Proved" | "Refuted" | "Unknown";

interface Phase {
    ms: number;
    steps: number;
    work: number;
}

export interface VersionResult {
    game: string;
    id: string;
    label: string;
    mode: "plat2d" | "char3d";
    instances: number;
    overApprox: Phase & { nodes: number; edges: number; bytes: number };
    verdict: Verdict;
    planner: Phase & {
        kind: "guided" | "best-first" | "none";
        found: boolean;
        tapeMacros: number;
        tapeSteps: number;
        legs: number;
        misses: number;
        repairs: number;
        poolBytes: number;
        replayWins: boolean;
        replayHashEqual: boolean;
        finalHash: string;
        fallback: (Phase & { found: boolean; expansions: number; poolBytes: number }) | null;
    };
    trap: Phase & {
        kind: "witness" | "searched" | "not run";
        how: "probe" | "budgeted search" | "none";
        candidates: number;
        exhausted: boolean;
        expansions: number;
        poolBytes: number;
        witnessSteps: number;
    };
    total: Phase & { poolBytes: number; heapGrowth: number };
    withinWorkUnits: boolean;
}

interface Built<S> {
    domain: Domain<S>;
    over: Phase & { nodes: number; edges: number; bytes: number };
    refuted: boolean;
    instances: number;
    lazySteps: () => number;
}

function phase(ms: number, m: { steps: number; work: number }): Phase {
    return { ms, steps: m.steps, work: m.work };
}

function review<S>(
    game: string,
    id: string,
    label: string,
    mode: "plat2d" | "char3d",
    build: (m: Meter) => Built<S>,
    deps: Deps,
): VersionResult {
    const heap0 = deps.heap();
    let heapPeak = heap0;
    const sample = (): number => {
        const h = deps.heap();
        heapPeak = Math.max(heapPeak, h);
        return h;
    };
    const opts = (workCap: number): SearchOptions => ({
        workCap,
        weight: 2,
        heap: sample,
        clock: deps.clock,
    });
    const om = meter();
    const t0 = deps.clock();
    const b = build(om);
    const overMs = deps.clock() - t0;
    const d = b.domain;
    const planner: VersionResult["planner"] = {
        kind: "none",
        found: false,
        tapeMacros: 0,
        tapeSteps: 0,
        legs: 0,
        misses: 0,
        repairs: 0,
        poolBytes: 0,
        replayWins: false,
        replayHashEqual: false,
        finalHash: "",
        fallback: null,
        ms: 0,
        steps: 0,
        work: 0,
    };
    let verdict: Verdict = "Refuted";
    let tape: number[] = [];
    const room = (used: number): number => Math.max(0, WORK_UNITS - b.over.work - used);
    if (!b.refuted) {
        const g = guide(d, opts(room(0)), MAX_LEGS);
        Object.assign(planner, {
            kind: "guided",
            found: g.found,
            legs: g.legs,
            misses: g.misses,
            repairs: g.repairs,
            poolBytes: g.poolBytes,
            finalHash: g.finalHash,
            ms: g.ms,
            steps: g.steps,
            work: g.work,
        });
        tape = g.tape;
        if (!g.found) {
            const p = plan(d, opts(room(g.work)));
            planner.fallback = {
                found: p.found,
                expansions: p.expansions,
                poolBytes: p.poolBytes,
                ms: p.ms,
                steps: p.steps,
                work: p.work,
            };
            planner.ms += p.ms;
            planner.steps += p.steps;
            planner.work += p.work;
            planner.poolBytes = Math.max(planner.poolBytes, p.poolBytes);
            if (p.found) {
                planner.kind = "best-first";
                planner.found = true;
                planner.finalHash = p.finalHash;
                tape = p.tape;
            }
        }
        verdict = planner.found ? "Proved" : "Unknown";
    }
    if (planner.found) {
        const end = replay(d, tape);
        planner.tapeMacros = tape.length;
        planner.tapeSteps = d.cost(end);
        planner.replayWins = d.won(end);
        planner.replayHashEqual = d.hash(end) === planner.finalHash;
    }
    const trap: VersionResult["trap"] = {
        kind: "not run",
        how: "none",
        candidates: 0,
        exhausted: false,
        expansions: 0,
        poolBytes: 0,
        witnessSteps: 0,
        ms: 0,
        steps: 0,
        work: 0,
    };
    if (verdict === "Proved") {
        const left = room(planner.work);
        const p = probeTrap(d, opts(left), MAX_LEGS);
        Object.assign(trap, {
            kind: p.kind,
            how: "probe",
            candidates: p.candidates,
            expansions: p.expansions,
            poolBytes: p.poolBytes,
            ms: p.ms,
            steps: p.steps,
            work: p.work,
        });
        if (p.kind === "witness") {
            trap.witnessSteps = d.cost(replay(d, p.tape));
        } else {
            const s = seekTrap(d, opts(Math.max(0, left - p.work)));
            trap.how = "budgeted search";
            trap.kind = s.kind;
            trap.exhausted = s.exhausted;
            trap.expansions += s.expansions;
            trap.poolBytes = Math.max(trap.poolBytes, s.poolBytes);
            trap.ms += s.ms;
            trap.steps += s.steps;
            trap.work += s.work;
            if (s.kind === "witness") {
                trap.witnessSteps = d.cost(replay(d, s.tape));
            }
        }
    }
    const lazy = b.lazySteps();
    const over = { ...b.over, steps: b.over.steps + lazy, work: b.over.work + lazy };
    const work = over.work + planner.work + trap.work;
    sample();
    return {
        game,
        id,
        label,
        mode,
        instances: b.instances,
        overApprox: { ...over, ms: overMs },
        verdict,
        planner,
        trap,
        total: {
            ms: overMs + planner.ms + trap.ms,
            steps: over.steps + planner.steps + trap.steps,
            work,
            poolBytes: over.bytes + Math.max(planner.poolBytes, trap.poolBytes),
            heapGrowth: heapPeak - heap0,
        },
        withinWorkUnits: work <= WORK_UNITS,
    };
}

function navBytes(nav: NavGraph): { nodes: number; edges: number; bytes: number } {
    let edges = 0;
    for (let i = 0; i < nav.size(); i++) {
        edges += nav.edgesOf(i).length;
    }
    return {
        nodes: nav.size(),
        edges,
        bytes: nav.size() * nav.snapshotBytes + edges * GRAPH_EDGE_BYTES,
    };
}

export function runAll(deps: Deps): VersionResult[] {
    const out: VersionResult[] = [];
    for (const v of lanternVersions()) {
        const L = v.level;
        out.push(
            review(
                "Lantern Peaks",
                v.id,
                v.label,
                "plat2d",
                (m) => {
                    const R = buildReach(L, m);
                    const domain = domain2D(L, R, { gemFrames: GEM_FRAMES, trapPhases: false });
                    const edges = R.macros.length;
                    return {
                        domain,
                        over: {
                            ...phase(0, { steps: m.overSteps, work: m.overWork }),
                            nodes: L.platforms.length,
                            edges,
                            bytes: edges * 2 * GRAPH_EDGE_BYTES + L.platforms.length ** 2,
                        },
                        refuted: !(R.closure[R.start] ?? []).includes(R.goal),
                        instances: 1 + L.platforms.length + L.gems.length + L.foes.length + 3,
                        lazySteps: () => 0,
                    };
                },
                deps,
            ),
        );
    }
    for (const v of emberVersions()) {
        const L = v.level;
        let nav: NavGraph | null = null;
        let built = 0;
        out.push(
            review(
                "Ember Ridge",
                v.id,
                v.label,
                "char3d",
                (m) => {
                    const g = buildNav(L, m);
                    nav = g;
                    built = g.steps;
                    return {
                        domain: domain3D(L, g, GEM_FRAMES),
                        over: {
                            ...phase(0, { steps: m.overSteps, work: m.overWork }),
                            ...navBytes(g),
                        },
                        refuted: g.distances(0).goal < 0,
                        instances: 2 + L.solids.length + L.colliders.length + L.embers.length + 2,
                        lazySteps: () => (nav === null ? 0 : nav.steps - built),
                    };
                },
                deps,
            ),
        );
    }
    return out;
}

// The two planners with no work budget, up to `cap`, for the sensitivity table.
export interface Unbudgeted {
    id: string;
    guided: { found: boolean; ms: number; work: number; legs: number };
    bestFirst: { found: boolean; ms: number; work: number; expansions: number; poolBytes: number };
}

export function unbudgeted(deps: Deps, cap: number): Unbudgeted[] {
    const opts: SearchOptions = { workCap: cap, weight: 2, heap: deps.heap, clock: deps.clock };
    const one = <S>(id: string, d: Domain<S>): Unbudgeted => {
        const g = guide(d, opts, 4000);
        const p = plan(d, opts);
        return {
            id,
            guided: { found: g.found, ms: g.ms, work: g.work, legs: g.legs },
            bestFirst: {
                found: p.found,
                ms: p.ms,
                work: p.work,
                expansions: p.expansions,
                poolBytes: p.poolBytes,
            },
        };
    };
    const out: Unbudgeted[] = [];
    for (const v of lanternVersions().slice(1)) {
        const R = buildReach(v.level, meter());
        out.push(one(v.id, domain2D(v.level, R, { gemFrames: GEM_FRAMES, trapPhases: false })));
    }
    for (const v of emberVersions()) {
        out.push(one(v.id, domain3D(v.level, buildNav(v.level, meter()), GEM_FRAMES)));
    }
    return out;
}

// Trap search run to exhaustion or a large cap, for the sensitivity table: how much work a
// search that doesn't stop at the budget needs.
export interface Exhaustion {
    id: string;
    phases: boolean;
    exhausted: boolean;
    kind: string;
    ms: number;
    work: number;
    expansions: number;
    poolBytes: number;
}

export function exhaustTraps(deps: Deps, cap: number): Exhaustion[] {
    const out: Exhaustion[] = [];
    const opts: SearchOptions = { workCap: cap, weight: 2, heap: deps.heap, clock: deps.clock };
    for (const v of lanternVersions().slice(1)) {
        for (const trapPhases of [false, true]) {
            const R = buildReach(v.level, meter());
            const s = seekTrap(domain2D(v.level, R, { gemFrames: GEM_FRAMES, trapPhases }), opts);
            out.push({
                id: v.id,
                phases: trapPhases,
                exhausted: s.exhausted,
                kind: s.kind,
                ms: s.ms,
                work: s.work,
                expansions: s.expansions,
                poolBytes: s.poolBytes,
            });
        }
    }
    for (const v of emberVersions()) {
        const g = buildNav(v.level, meter());
        const s = seekTrap(domain3D(v.level, g, GEM_FRAMES), opts);
        out.push({
            id: v.id,
            phases: false,
            exhausted: s.exhausted,
            kind: s.kind,
            ms: s.ms,
            work: s.work,
            expansions: s.expansions,
            poolBytes: s.poolBytes,
        });
    }
    return out;
}

// How much of each char3d graph a version could reuse from the version before it: the share
// of cells whose sixteen macro outcomes land in the same cells with the same embers.
export function navReuse(): { from: string; to: string; nodes: number; same: number }[] {
    const vs = emberVersions();
    const graphs = vs.map((v) => buildNav(v.level, meter()));
    const out: { from: string; to: string; nodes: number; same: number }[] = [];
    for (let i = 1; i < graphs.length; i++) {
        const a = graphs[i - 1];
        const b = graphs[i];
        if (a === undefined || b === undefined) {
            continue;
        }
        const sig = (g: NavGraph, id: number): string =>
            g
                .edgesOf(id)
                .map((e) => `${String(e.macro)}>${g.keyOf(e.to)}:${String(e.items)}`)
                .join(";");
        let same = 0;
        for (const [k, id] of b.ids) {
            const other = a.ids.get(k);
            if (other !== undefined && sig(a, other) === sig(b, id)) {
                same += 1;
            }
        }
        out.push({ from: vs[i - 1]?.id ?? "", to: vs[i]?.id ?? "", nodes: b.size(), same });
    }
    return out;
}
