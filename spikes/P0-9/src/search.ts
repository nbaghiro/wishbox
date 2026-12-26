// The throwaway planners and trap searches: a flat best-first planner, a planner guided by the
// over-approximation's graph one sub-goal at a time, a flat trap search with the objective
// reversed and a guided trap probe. All run macros on the real step function from stored
// snapshots and count what LUM-3 would charge: simulated steps, and work units as steps
// weighted by the instances alive in each step (C7, with no modules attached). Every search checks
// the work cap before each expansion, and the guided ones also before each macro of a leg and
// each repair expansion, so a search overshoots the cap by at most one expansion. A search never
// frees a node, so the nodes it stored are the peak its snapshot pool would have to hold.

export interface Meter {
    steps: number;
    work: number;
    overSteps: number;
    overWork: number;
}

export function meter(): Meter {
    return { steps: 0, work: 0, overSteps: 0, overWork: 0 };
}

// One edge of the over-approximation's graph: the macro, the node it is predicted to land in,
// the items it is predicted to pass and whether it passes the goal.
export interface Edge {
    readonly macro: number;
    readonly to: number;
    readonly items: number;
    readonly win: boolean;
}

export interface Domain<S> {
    readonly snapshotBytes: number;
    readonly need: number;
    node(s: S): number;
    edges(node: number): readonly Edge[];
    items(s: S): number;
    lives(s: S): number;
    deadEnd(node: number): boolean;
    start(m: Meter): S;
    clone(s: S): S;
    macros(s: S): readonly number[];
    apply(s: S, macro: number, m: Meter): void;
    key(s: S): string;
    trapKey(s: S): string;
    won(s: S): boolean;
    ended(s: S): boolean;
    cost(s: S): number;
    estimate(s: S): number;
    trapped(s: S): boolean;
    trapRank(s: S): number;
    wait(s: S, m: Meter): void;
    hash(s: S): string;
}

export interface SearchOptions {
    readonly workCap: number;
    readonly weight: number;
    readonly heap: () => number;
    readonly clock: () => number;
}

// Per stored node beyond its snapshot: parent index, macro id and cost (u32, u16, u32, padded
// to 16 bytes), and one key-table entry of a 64-bit key hash and a u32 index (16 bytes).
const NODE_OVERHEAD_BYTES = 16;
const REPAIR_EXPANSIONS = 200;
const KEY_ENTRY_BYTES = 16;

interface SearchStats {
    expansions: number;
    stored: number;
    steps: number;
    work: number;
    capped: boolean;
    ms: number;
    poolBytes: number;
    heapGrowth: number;
}

export interface PlanResult extends SearchStats {
    found: boolean;
    tape: number[];
    finalHash: string;
}

type TrapKind = "witness" | "searched";

export interface TrapResult extends SearchStats {
    kind: TrapKind;
    exhausted: boolean;
    tape: number[];
}

// A binary min-heap on (priority, insertion order), so equal priorities pop in a fixed order.
class Heap {
    private prio: number[] = [];
    private order: number[] = [];
    private value: number[] = [];
    private serial = 0;

    get size(): number {
        return this.value.length;
    }

    push(priority: number, value: number): void {
        this.prio.push(priority);
        this.order.push(this.serial);
        this.value.push(value);
        this.serial += 1;
        let i = this.value.length - 1;
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (!this.less(i, p)) {
                break;
            }
            this.swap(i, p);
            i = p;
        }
    }

    pop(): number {
        const top = this.value[0] ?? -1;
        const n = this.value.length - 1;
        this.swap(0, n);
        this.prio.pop();
        this.order.pop();
        this.value.pop();
        let i = 0;
        for (;;) {
            const l = 2 * i + 1;
            const r = l + 1;
            let m = i;
            if (l < n && this.less(l, m)) {
                m = l;
            }
            if (r < n && this.less(r, m)) {
                m = r;
            }
            if (m === i) {
                return top;
            }
            this.swap(i, m);
            i = m;
        }
    }

    private less(a: number, b: number): boolean {
        const pa = this.prio[a] ?? 0;
        const pb = this.prio[b] ?? 0;
        return pa < pb || (pa === pb && (this.order[a] ?? 0) < (this.order[b] ?? 0));
    }

    private swap(a: number, b: number): void {
        for (const arr of [this.prio, this.order, this.value]) {
            const t = arr[a] ?? 0;
            arr[a] = arr[b] ?? 0;
            arr[b] = t;
        }
    }
}

interface Tree<S> {
    states: S[];
    parent: number[];
    macro: number[];
}

function tapeOf<S>(t: Tree<S>, at: number): number[] {
    const out: number[] = [];
    for (let i = at; i > 0; i = t.parent[i] ?? 0) {
        out.push(t.macro[i] ?? -1);
    }
    return out.reverse();
}

function stats(
    m: Meter,
    expansions: number,
    stored: number,
    keys: number,
    snapshotBytes: number,
    capped: boolean,
    ms: number,
    heapGrowth: number,
): SearchStats {
    return {
        expansions,
        stored,
        steps: m.steps,
        work: m.work,
        capped,
        ms,
        poolBytes: stored * (snapshotBytes + NODE_OVERHEAD_BYTES) + keys * KEY_ENTRY_BYTES,
        heapGrowth,
    };
}

// Weighted best-first search on cost so far plus `weight` times the estimate, with duplicate
// detection on the abstract key; a key is reopened only when reached more cheaply.
export function plan<S>(d: Domain<S>, o: SearchOptions): PlanResult {
    const m = meter();
    const t0 = o.clock();
    const heap0 = o.heap();
    let heapPeak = heap0;
    const root = d.start(m);
    const tree: Tree<S> = { states: [root], parent: [0], macro: [-1] };
    const best = new Map<string, number>([[d.key(root), d.cost(root)]]);
    const open = new Heap();
    open.push(d.cost(root) + o.weight * d.estimate(root), 0);
    let expansions = 0;
    let found = -1;
    let capped = false;
    while (open.size > 0 && found < 0) {
        if (m.work > o.workCap) {
            capped = true;
            break;
        }
        const at = open.pop();
        const s = tree.states[at];
        if (s === undefined) {
            break;
        }
        expansions += 1;
        if ((expansions & 63) === 0) {
            heapPeak = Math.max(heapPeak, o.heap());
        }
        for (const id of d.macros(s)) {
            const c = d.clone(s);
            d.apply(c, id, m);
            if (d.ended(c) && !d.won(c)) {
                continue;
            }
            const k = d.key(c);
            const g = d.cost(c);
            const seen = best.get(k);
            if (seen !== undefined && seen <= g) {
                continue;
            }
            best.set(k, g);
            const i = tree.states.length;
            tree.states.push(c);
            tree.parent.push(at);
            tree.macro.push(id);
            if (d.won(c)) {
                found = i;
                break;
            }
            open.push(g + o.weight * d.estimate(c), i);
        }
    }
    heapPeak = Math.max(heapPeak, o.heap());
    const ms = o.clock() - t0;
    const won = tree.states[found];
    return {
        ...stats(
            m,
            expansions,
            tree.states.length,
            best.size,
            d.snapshotBytes,
            capped,
            ms,
            heapPeak - heap0,
        ),
        found: found >= 0,
        tape: found >= 0 ? tapeOf(tree, found) : [],
        finalHash: won === undefined ? "" : d.hash(won),
    };
}

// The planner with the objective reversed: it expands first the states whose over-approximated
// reachable set is smallest, and stops at the first state where every win goal is impossible
// and the round doesn't end within the wait limit. Otherwise it runs until the abstract space
// is exhausted or the work cap is hit.
export function seekTrap<S>(d: Domain<S>, o: SearchOptions): TrapResult {
    const m = meter();
    const t0 = o.clock();
    const heap0 = o.heap();
    let heapPeak = heap0;
    const root = d.start(m);
    const tree: Tree<S> = { states: [root], parent: [0], macro: [-1] };
    const seen = new Set<string>([d.trapKey(root)]);
    const open = new Heap();
    open.push(d.trapRank(root), 0);
    let expansions = 0;
    let witness = -1;
    let capped = false;
    while (open.size > 0 && witness < 0) {
        if (m.work > o.workCap) {
            capped = true;
            break;
        }
        const at = open.pop();
        const s = tree.states[at];
        if (s === undefined) {
            break;
        }
        expansions += 1;
        if ((expansions & 63) === 0) {
            heapPeak = Math.max(heapPeak, o.heap());
        }
        for (const id of d.macros(s)) {
            const c = d.clone(s);
            d.apply(c, id, m);
            if (d.ended(c)) {
                continue;
            }
            const k = d.trapKey(c);
            if (seen.has(k)) {
                continue;
            }
            seen.add(k);
            const i = tree.states.length;
            tree.states.push(c);
            tree.parent.push(at);
            tree.macro.push(id);
            if (d.trapped(c)) {
                const after = d.clone(c);
                d.wait(after, m);
                if (!d.ended(after) && d.trapped(after)) {
                    witness = i;
                    break;
                }
            }
            open.push(d.trapRank(c), i);
        }
    }
    heapPeak = Math.max(heapPeak, o.heap());
    const ms = o.clock() - t0;
    return {
        ...stats(
            m,
            expansions,
            tree.states.length,
            seen.size,
            d.snapshotBytes,
            capped,
            ms,
            heapPeak - heap0,
        ),
        kind: witness >= 0 ? "witness" : "searched",
        exhausted: witness < 0 && !capped,
        tape: witness >= 0 ? tapeOf(tree, witness) : [],
    };
}

export interface GuideResult extends SearchStats {
    found: boolean;
    tape: number[];
    finalHash: string;
    legs: number;
    misses: number;
    repairs: number;
}

function popcount(n: number): number {
    let c = 0;
    let v = n >>> 0;
    while (v !== 0) {
        v &= v - 1;
        c += 1;
    }
    return c;
}

// Breadth-first over the graph from `from` to the first edge `target` accepts, skipping edges
// marked bad. Returns the edges of the leg, or null.
function leg(
    edges: (node: number) => readonly Edge[],
    from: number,
    bad: ReadonlySet<string>,
    target: (e: Edge) => boolean,
): Edge[] | null {
    const prev = new Map<number, [number, Edge] | null>([[from, null]]);
    const q = [from];
    for (let h = 0; h < q.length; h++) {
        const v = q[h] ?? 0;
        for (const e of edges(v)) {
            if (bad.has(`${String(v)}:${String(e.macro)}`)) {
                continue;
            }
            if (target(e)) {
                const out = [e];
                for (let at = prev.get(v); at !== null && at !== undefined; at = prev.get(at[0])) {
                    out.push(at[1]);
                }
                return out.reverse();
            }
            if (e.to >= 0 && !prev.has(e.to)) {
                prev.set(e.to, [v, e]);
                q.push(e.to);
            }
        }
    }
    return null;
}

interface Walk<S> {
    s: S;
    tape: number[];
    misses: number;
    legs: number;
    repairs: number;
    peak: number;
    capped: boolean;
    offTarget: Map<string, number>;
}

// A bounded uniform-cost search on the real engine from `s0` until the hero stands in the
// edge's target node holding the items the edge promised, without losing a heart. This is the
// local repair for a macro the graph predicted from rest but that fails from the real state:
// a foe in the way, or a landing a little off the resting position.
function repair<S>(
    d: Domain<S>,
    m: Meter,
    walk: Walk<S>,
    e: Edge,
    maxExpansions: number,
    workCap: number,
): boolean {
    const s0 = walk.s;
    const lives = d.lives(s0);
    const need = e.items | d.items(s0);
    const tree: Tree<S> = { states: [s0], parent: [0], macro: [-1] };
    const best = new Map<string, number>([[d.key(s0), d.cost(s0)]]);
    const open = new Heap();
    open.push(d.cost(s0), 0);
    for (let n = 0; n < maxExpansions && open.size > 0; n++) {
        if (m.work > workCap) {
            walk.capped = true;
            break;
        }
        const at = open.pop();
        const s = tree.states[at];
        if (s === undefined) {
            break;
        }
        for (const id of d.macros(s)) {
            const c = d.clone(s);
            d.apply(c, id, m);
            const reached = d.won(c) || (d.node(c) === e.to && (need & ~d.items(c)) === 0);
            if ((d.ended(c) && !d.won(c)) || d.lives(c) < lives) {
                continue;
            }
            const k = d.key(c);
            const g = d.cost(c);
            const seen = best.get(k);
            if (seen !== undefined && seen <= g) {
                continue;
            }
            best.set(k, g);
            const i = tree.states.length;
            tree.states.push(c);
            tree.parent.push(at);
            tree.macro.push(id);
            if (reached) {
                walk.s = c;
                walk.tape.push(...tapeOf(tree, i));
                walk.peak = Math.max(walk.peak, tree.states.length);
                walk.repairs += 1;
                return true;
            }
            open.push(g, i);
        }
    }
    walk.peak = Math.max(walk.peak, tree.states.length);
    return false;
}

// Follows one leg on the real engine from snapshots. A macro whose outcome loses a heart or
// ends the round is undone and repaired locally; if the repair fails, its edge is marked bad.
// A macro that lands somewhere else is kept, and the leg is planned again from there, unless
// it made no progress at all, which also goes to repair.
function follow<S>(
    d: Domain<S>,
    m: Meter,
    walk: Walk<S>,
    path: readonly Edge[],
    bad: Set<string>,
    repairExpansions: number,
    workCap: number,
): void {
    for (const e of path) {
        if (m.work > workCap) {
            walk.capped = true;
            return;
        }
        const from = d.node(walk.s);
        const label = `${String(from)}:${String(e.macro)}`;
        const c = d.clone(walk.s);
        d.apply(c, e.macro, m);
        if (d.won(c)) {
            walk.s = c;
            walk.tape.push(e.macro);
            return;
        }
        if (d.ended(c) || d.lives(c) < d.lives(walk.s)) {
            walk.misses += 1;
            if (!repair(d, m, walk, e, repairExpansions, workCap)) {
                if (!walk.capped) {
                    bad.add(label);
                }
                return;
            }
            continue;
        }
        const before = d.items(walk.s);
        const at = d.node(c);
        const missed = (e.items & ~d.items(c)) !== 0;
        if (at === e.to && !missed) {
            walk.s = c;
            walk.tape.push(e.macro);
            continue;
        }
        walk.misses += 1;
        const n = (walk.offTarget.get(label) ?? 0) + 1;
        walk.offTarget.set(label, n);
        if (n >= 3 || (at === from && d.items(c) === before)) {
            if (!repair(d, m, walk, e, repairExpansions, workCap) && !walk.capped) {
                bad.add(label);
            }
            return;
        }
        walk.s = c;
        walk.tape.push(e.macro);
        return;
    }
}

// The planner with sub-goal macros: it plans one leg at a time on the over-approximation's
// graph, to the nearest edge that passes an item still needed, or to the goal once enough are
// held, and runs each leg on the real engine. Only the real steps are charged; the graph
// search costs no simulation.
export function guide<S>(d: Domain<S>, o: SearchOptions, maxLegs: number): GuideResult {
    const m = meter();
    const t0 = o.clock();
    const heap0 = o.heap();
    const walk: Walk<S> = {
        s: d.start(m),
        tape: [],
        misses: 0,
        legs: 0,
        repairs: 0,
        peak: 0,
        capped: false,
        offTarget: new Map(),
    };
    const bad = new Set<string>();
    while (!d.won(walk.s) && !d.ended(walk.s) && walk.legs < maxLegs && !walk.capped) {
        if (m.work > o.workCap) {
            walk.capped = true;
            break;
        }
        const have = d.items(walk.s);
        const enough = popcount(have) >= d.need;
        const path = leg(
            (n) => d.edges(n),
            d.node(walk.s),
            bad,
            enough ? (e) => e.win : (e) => (e.items & ~have) !== 0,
        );
        if (path === null) {
            break;
        }
        walk.legs += 1;
        follow(d, m, walk, path, bad, REPAIR_EXPANSIONS, o.workCap);
    }
    const heapGrowth = o.heap() - heap0;
    const ms = o.clock() - t0;
    const found = d.won(walk.s);
    return {
        ...stats(
            m,
            walk.legs,
            walk.tape.length + 1 + walk.peak,
            walk.peak,
            d.snapshotBytes,
            walk.capped,
            ms,
            heapGrowth,
        ),
        found,
        tape: found ? walk.tape : [],
        finalHash: found ? d.hash(walk.s) : "",
        legs: walk.legs,
        misses: walk.misses,
        repairs: walk.repairs,
    };
}

export interface ProbeResult extends SearchStats {
    kind: TrapKind;
    candidates: number;
    tape: number[];
}

// The trap search's cheap first pass: drive to the nearest graph node from which the
// over-approximation reaches neither the goal nor a respawn, and check that state on the real
// engine with the wait limit. With no such node in the graph it reports no candidate.
export function probeTrap<S>(d: Domain<S>, o: SearchOptions, maxLegs: number): ProbeResult {
    const m = meter();
    const t0 = o.clock();
    const heap0 = o.heap();
    const walk: Walk<S> = {
        s: d.start(m),
        tape: [],
        misses: 0,
        legs: 0,
        repairs: 0,
        peak: 0,
        capped: false,
        offTarget: new Map(),
    };
    const bad = new Set<string>();
    let candidates = 0;
    let witness = false;
    while (!d.ended(walk.s) && walk.legs < maxLegs && !walk.capped) {
        if (m.work > o.workCap) {
            walk.capped = true;
            break;
        }
        if (d.trapped(walk.s)) {
            const after = d.clone(walk.s);
            d.wait(after, m);
            if (!d.ended(after) && d.trapped(after)) {
                witness = true;
                break;
            }
        }
        const path = leg(
            (n) => d.edges(n),
            d.node(walk.s),
            bad,
            (e) => e.to >= 0 && d.deadEnd(e.to),
        );
        if (path === null) {
            break;
        }
        candidates += 1;
        walk.legs += 1;
        follow(d, m, walk, path, bad, REPAIR_EXPANSIONS, o.workCap);
    }
    const heapGrowth = o.heap() - heap0;
    const ms = o.clock() - t0;
    return {
        ...stats(
            m,
            walk.legs,
            walk.tape.length + 1 + walk.peak,
            walk.peak,
            d.snapshotBytes,
            walk.capped,
            ms,
            heapGrowth,
        ),
        kind: witness ? "witness" : "searched",
        candidates,
        tape: witness ? walk.tape : [],
    };
}

// Replays a tape of macros on a fresh instance, as oracle O1 would, and returns the end state.
export function replay<S>(d: Domain<S>, tape: readonly number[]): S {
    const m = meter();
    const s = d.start(m);
    for (const id of tape) {
        d.apply(s, id, m);
    }
    return s;
}
