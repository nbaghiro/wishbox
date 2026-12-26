// A typed port of the 2D prototype's platformer (`.scratchpad/engine.js`): the step, the patrol
// foes, checkpoints, the star gate and the reach graph `reach()` builds, in the prototype's own
// pixels. The reach graph also keeps each edge's take-off, so the planner can use the edges as
// macros. No drawing, particles or random draws, since none of them changes the outcome.

import type { Domain, Edge, Meter } from "./search.ts";

const DT = 1 / 60;
const HERO_W = 30;
const HERO_H = 40;
const ENEMY_W = 32;
const ENEMY_H = 26;
const HW = HERO_W / 2;
const WAIT_LIMIT_STEPS = 300;

export interface Platform {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface Point {
    readonly id: string;
    readonly x: number;
    readonly y: number;
}

export interface Foe extends Point {
    readonly range: number;
    readonly speed: number;
}

export interface Level2D {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly gravity: number;
    readonly speed: number;
    readonly jump: number;
    readonly lives: number;
    readonly heroX: number;
    readonly heroY: number;
    readonly platforms: readonly Platform[];
    readonly gems: readonly Point[];
    readonly foes: readonly Foe[];
    readonly flags: readonly Point[];
    readonly door: Point;
    readonly minGems: number;
}

const Outcome = { Play: 0, Win: 1, Lose: 2 } as const;
type Outcome = (typeof Outcome)[keyof typeof Outcome];

export interface World2D {
    frame: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    onGround: boolean;
    plat: number;
    inv: number;
    lives: number;
    score: number;
    checkX: number;
    checkY: number;
    gems: number;
    flags: number;
    told: boolean;
    state: Outcome;
}

// The fields a Rust snapshot would hold: 16 scalars at 8 bytes each.
const SNAPSHOT_BYTES_2D = 16 * 8;

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

function overlaps(
    ax: number,
    ay: number,
    aw: number,
    ah: number,
    bx: number,
    by: number,
    bw: number,
    bh: number,
): boolean {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function foeX(e: Foe, t: number): number {
    const d = e.range;
    if (d === 0) {
        return e.x;
    }
    const p = (((e.speed * t) % (2 * d)) + 2 * d) % (2 * d);
    return e.x + (p < d ? p : 2 * d - p);
}

function landing(P: readonly Platform[], x: number, y: number, ny: number): number {
    let best = -1;
    let bestY = Infinity;
    for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (p === undefined) {
            continue;
        }
        if (x + HW > p.x && x - HW < p.x + p.w && y <= p.y + 0.01 && ny >= p.y && p.y < bestY) {
            best = i;
            bestY = p.y;
        }
    }
    return best;
}

interface Body {
    x: number;
    y: number;
    vx: number;
    vy: number;
    onGround: boolean;
    plat: number;
}

function physStep(b: Body, dir: number, jump: boolean, L: Level2D): void {
    b.vx = dir * L.speed;
    if (jump && b.onGround) {
        b.vy = -L.jump;
        b.onGround = false;
    }
    b.vy = Math.min(b.vy + L.gravity * DT, 1500);
    const nx = clamp(b.x + b.vx * DT, HW, L.width - HW);
    let ny = b.y + b.vy * DT;
    b.onGround = false;
    b.plat = -1;
    if (b.vy >= 0) {
        const p = landing(L.platforms, nx, b.y, ny);
        const hit = L.platforms[p];
        if (hit !== undefined) {
            ny = hit.y;
            b.vy = 0;
            b.onGround = true;
            b.plat = p;
        }
    }
    b.x = nx;
    b.y = ny;
}

function create2D(L: Level2D): World2D {
    return {
        frame: 0,
        x: L.heroX,
        y: L.heroY,
        vx: 0,
        vy: 0,
        onGround: false,
        plat: -1,
        inv: 0,
        lives: L.lives,
        score: 0,
        checkX: L.heroX,
        checkY: L.heroY,
        gems: 0,
        flags: 0,
        told: false,
        state: Outcome.Play,
    };
}

function hurt(w: World2D): void {
    w.lives -= 1;
    if (w.lives <= 0) {
        w.state = Outcome.Lose;
        return;
    }
    w.x = w.checkX;
    w.y = w.checkY;
    w.vx = 0;
    w.vy = 0;
    w.onGround = false;
    w.plat = -1;
    w.inv = 70;
}

function step2D(L: Level2D, w: World2D, dir: number, jump: boolean): void {
    if (w.state !== Outcome.Play) {
        return;
    }
    w.frame += 1;
    const t = w.frame * DT;
    physStep(w, dir, jump, L);
    if (w.inv > 0) {
        w.inv -= 1;
    }
    const hx = w.x - HW;
    const hy = w.y - HERO_H;
    for (let i = 0; i < L.gems.length; i++) {
        const g = L.gems[i];
        if (g === undefined || (w.gems & (1 << i)) !== 0) {
            continue;
        }
        if (overlaps(hx, hy, HERO_W, HERO_H, g.x - 12, g.y - 12, 24, 24)) {
            w.gems |= 1 << i;
            w.score += 1;
        }
    }
    if (w.inv === 0) {
        for (const e of L.foes) {
            const ex = foeX(e, t) - ENEMY_W / 2 + 3;
            if (overlaps(hx, hy, HERO_W, HERO_H, ex, e.y - ENEMY_H, ENEMY_W - 6, ENEMY_H)) {
                hurt(w);
                return;
            }
        }
    }
    if (w.y > L.height + 120) {
        hurt(w);
        return;
    }
    for (let i = 0; i < L.flags.length; i++) {
        const c = L.flags[i];
        if (c === undefined || (w.flags & (1 << i)) !== 0) {
            continue;
        }
        if (w.onGround && w.x >= c.x - 10 && Math.abs(w.y - c.y) < 2) {
            w.flags |= 1 << i;
            w.checkX = c.x;
            w.checkY = c.y - 1;
        }
    }
    const d = L.door;
    if (overlaps(hx, hy, HERO_W, HERO_H, d.x - 20, d.y - 56, 40, 56)) {
        if (w.score >= L.minGems) {
            w.state = Outcome.Win;
        } else {
            w.told = true;
        }
    }
}

function liveInstances2D(L: Level2D, w: World2D): number {
    let gems = 0;
    for (let i = 0; i < L.gems.length; i++) {
        if ((w.gems & (1 << i)) === 0) {
            gems += 1;
        }
    }
    return 1 + L.platforms.length + gems + L.foes.length + L.flags.length + 1;
}

const MacroKind = { Jump: 0, WalkOff: 1, Door: 2, Wait: 3 } as const;
type MacroKind = (typeof MacroKind)[keyof typeof MacroKind];

interface Macro2D {
    readonly kind: MacroKind;
    readonly from: number;
    readonly takeoff: number;
    readonly dir: number;
    readonly hold: number;
    readonly to: number;
    readonly gems: number;
}

export interface ReachGraph {
    readonly edges: readonly (readonly number[])[];
    readonly deathFrom: readonly boolean[];
    readonly gemsFrom: readonly number[];
    readonly macros: readonly Macro2D[];
    readonly macrosFrom: readonly (readonly number[])[];
    readonly start: number;
    readonly goal: number;
    readonly closure: readonly (readonly number[])[];
    readonly hops: readonly (readonly number[])[];
    readonly arcSteps: number;
}

interface ArcResult {
    plat: number;
    frames: number;
    fell: boolean;
    gems: number;
}

// One move from a standing position on the hero alone, as the prototype's `arc()` does.
function arc(L: Level2D, from: Body, dir: number, hold: number, walk: boolean): ArcResult {
    const b: Body = { x: from.x, y: from.y, vx: 0, vy: 0, onGround: true, plat: from.plat };
    let gems = 0;
    for (let f = 0; f < 320; f++) {
        const d = f < hold ? dir : 0;
        physStep(b, d, !walk && f === 0, L);
        for (let i = 0; i < L.gems.length; i++) {
            const g = L.gems[i];
            if (
                g !== undefined &&
                overlaps(b.x - HW, b.y - HERO_H, HERO_W, HERO_H, g.x - 12, g.y - 12, 24, 24)
            ) {
                gems |= 1 << i;
            }
        }
        if (b.y > L.height + 120) {
            return { plat: -1, frames: f + 1, fell: true, gems };
        }
        if (b.onGround) {
            if (!walk && f > 0) {
                return { plat: b.plat, frames: f + 1, fell: false, gems };
            }
            if (walk && (b.plat !== from.plat || d === 0)) {
                return { plat: b.plat, frames: f + 1, fell: false, gems };
            }
        }
    }
    return { plat: -1, frames: 320, fell: false, gems };
}

function bfs(edges: readonly (readonly number[])[], from: number): number[] {
    const dist = edges.map(() => -1);
    if (from < 0) {
        return dist;
    }
    dist[from] = 0;
    const q = [from];
    for (let h = 0; h < q.length; h++) {
        const p = q[h] ?? 0;
        for (const n of edges[p] ?? []) {
            if (dist[n] === -1) {
                dist[n] = (dist[p] ?? 0) + 1;
                q.push(n);
            }
        }
    }
    return dist;
}

// The prototype's reach graph: every 6 px along each platform, a still jump, and jumps left
// and right held for 999, 22 and 10 frames, plus walking off each end. Each new (from, to,
// direction, hold) pair keeps the first take-off that produced it, and each arc that passes a
// gem adds a gem macro from that take-off. The spike adds hops that land back on the same
// platform every 60 px, so a repair can jump over a foe, and a wait macro when there are foes.
export function buildReach(L: Level2D, meter: Meter): ReachGraph {
    const P = L.platforms;
    const edgeSets = P.map(() => new Set<number>());
    const gemsFrom = P.map(() => 0);
    const deathFrom = P.map(() => false);
    const macros: Macro2D[] = [];
    const macrosFrom: number[][] = P.map(() => []);
    const seen = new Set<string>();
    let arcSteps = 0;
    const add = (m: Macro2D, label: string): void => {
        if (seen.has(label)) {
            return;
        }
        seen.add(label);
        macrosFrom[m.from]?.push(macros.length);
        macros.push(m);
    };
    for (let pi = 0; pi < P.length; pi++) {
        const p = P[pi];
        if (p === undefined) {
            continue;
        }
        let gemMask = 0;
        for (let x = p.x - HW + 2; x <= p.x + p.w + HW - 2; x += 6) {
            const from: Body = { x, y: p.y, vx: 0, vy: 0, onGround: true, plat: pi };
            for (let i = 0; i < L.gems.length; i++) {
                const g = L.gems[i];
                if (
                    g !== undefined &&
                    overlaps(x - HW, p.y - HERO_H, HERO_W, HERO_H, g.x - 12, g.y - 12, 24, 24)
                ) {
                    if ((gemMask & (1 << i)) === 0) {
                        const r = arc(L, from, 0, 0, false);
                        arcSteps += r.frames;
                        add(
                            {
                                kind: MacroKind.Jump,
                                from: pi,
                                takeoff: x,
                                dir: 0,
                                hold: 0,
                                to: r.plat,
                                gems: r.gems | (1 << i),
                            },
                            ["w", pi, i].join(":"),
                        );
                    }
                    gemMask |= 1 << i;
                }
            }
            const still = arc(L, from, 0, 0, false);
            arcSteps += still.frames;
            const fresh = still.gems & ~gemMask;
            if (fresh !== 0 && still.plat >= 0) {
                add(
                    {
                        kind: MacroKind.Jump,
                        from: pi,
                        takeoff: x,
                        dir: 0,
                        hold: 0,
                        to: still.plat,
                        gems: still.gems,
                    },
                    ["g", pi, fresh, 0].join(":"),
                );
            }
            gemMask |= still.gems;
            for (const dir of [-1, 1]) {
                for (const hold of [999, 22, 10]) {
                    const r = arc(L, from, dir, hold, false);
                    arcSteps += r.frames;
                    const newGems = r.gems & ~gemMask;
                    gemMask |= r.gems;
                    if (r.fell) {
                        deathFrom[pi] = true;
                    }
                    if (r.plat >= 0 && r.plat !== pi) {
                        edgeSets[pi]?.add(r.plat);
                        add(
                            {
                                kind: MacroKind.Jump,
                                from: pi,
                                takeoff: x,
                                dir,
                                hold,
                                to: r.plat,
                                gems: r.gems,
                            },
                            ["e", pi, r.plat, dir, hold].join(":"),
                        );
                    }
                    if (newGems !== 0 && r.plat >= 0) {
                        add(
                            {
                                kind: MacroKind.Jump,
                                from: pi,
                                takeoff: x,
                                dir,
                                hold,
                                to: r.plat,
                                gems: r.gems,
                            },
                            ["g", pi, newGems, dir, hold].join(":"),
                        );
                    }
                }
            }
        }
        for (let x = p.x + HW; x <= p.x + p.w - HW; x += 60) {
            const from: Body = { x, y: p.y, vx: 0, vy: 0, onGround: true, plat: pi };
            for (const dir of [-1, 1]) {
                const r = arc(L, from, dir, 999, false);
                arcSteps += r.frames;
                if (r.plat === pi) {
                    add(
                        {
                            kind: MacroKind.Jump,
                            from: pi,
                            takeoff: x,
                            dir,
                            hold: 999,
                            to: pi,
                            gems: r.gems,
                        },
                        ["h", pi, x, dir].join(":"),
                    );
                }
            }
        }
        for (const dir of [-1, 1]) {
            const x = dir > 0 ? p.x + p.w + HW - 2 : p.x - HW + 2;
            const from: Body = { x, y: p.y, vx: 0, vy: 0, onGround: true, plat: pi };
            const r = arc(L, from, dir, 999, true);
            arcSteps += r.frames;
            gemMask |= r.gems;
            if (r.fell) {
                deathFrom[pi] = true;
            }
            if (r.plat >= 0 && r.plat !== pi) {
                edgeSets[pi]?.add(r.plat);
                add(
                    {
                        kind: MacroKind.WalkOff,
                        from: pi,
                        takeoff: x,
                        dir,
                        hold: 999,
                        to: r.plat,
                        gems: r.gems,
                    },
                    ["o", pi, dir].join(":"),
                );
            }
        }
        gemsFrom[pi] = gemMask;
    }
    const startBody: Body = { x: L.heroX, y: L.heroY - 1, vx: 0, vy: 0, onGround: false, plat: -1 };
    let start = -1;
    for (let f = 0; f < 120 && start < 0; f++) {
        physStep(startBody, 0, false, L);
        arcSteps += 1;
        if (startBody.onGround) {
            start = startBody.plat;
        }
    }
    const goal = landing(P, L.door.x, L.door.y - 1, L.door.y + 1);
    if (goal >= 0) {
        add(
            {
                kind: MacroKind.Door,
                from: goal,
                takeoff: L.door.x,
                dir: 0,
                hold: 0,
                to: goal,
                gems: 0,
            },
            ["d", goal].join(":"),
        );
    }
    if (L.foes.length > 0) {
        for (let pi = 0; pi < P.length; pi++) {
            add(
                { kind: MacroKind.Wait, from: pi, takeoff: 0, dir: 0, hold: 15, to: pi, gems: 0 },
                ["z", pi].join(":"),
            );
        }
    }
    const edges = edgeSets.map((s) => [...s].sort((a, b) => a - b));
    const hops = P.map((_, i) => bfs(edges, i));
    const closure = hops.map((d) => d.flatMap((v, i) => (v >= 0 ? [i] : [])));
    meter.overSteps += arcSteps;
    meter.overWork += arcSteps;
    return {
        edges,
        deathFrom,
        gemsFrom,
        macros,
        macrosFrom,
        start,
        goal,
        closure,
        hops,
        arcSteps,
    };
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

function flagPlatform(L: Level2D, w: World2D): number {
    return landing(L.platforms, w.checkX, w.checkY, w.checkY + 2);
}

// Platforms the over-approximation reaches from the hero's platform, adding the respawn
// platform when a fall is reachable and a heart would be left after it.
function reachable(L: Level2D, R: ReachGraph, w: World2D): Set<number> {
    const out = new Set<number>(R.closure[w.plat] ?? []);
    if (w.lives > 1 && [...out].some((p) => R.deathFrom[p] === true)) {
        for (const p of R.closure[flagPlatform(L, w)] ?? []) {
            out.add(p);
        }
    }
    return out;
}

function stand(L: Level2D, w: World2D, meter: Meter): void {
    for (let f = 0; f < 240 && w.state === Outcome.Play && !w.onGround; f++) {
        tick(L, w, 0, false, meter);
    }
}

function tick(L: Level2D, w: World2D, dir: number, jump: boolean, meter: Meter): void {
    meter.steps += 1;
    meter.work += liveInstances2D(L, w);
    step2D(L, w, dir, jump);
}

function localFoes(L: Level2D, p: Platform | undefined): Foe[] {
    if (p === undefined) {
        return [];
    }
    return L.foes.filter(
        (e) => Math.abs(e.y - p.y) < 2 && e.x - 200 < p.x + p.w && e.x + e.range + 200 > p.x,
    );
}

function wait(L: Level2D, w: World2D, steps: number, meter: Meter): void {
    for (let f = 0; f < steps && w.state === Outcome.Play; f++) {
        tick(L, w, 0, false, meter);
    }
}

const playing = (w: World2D): boolean => w.state === Outcome.Play;
const grounded = (w: World2D): boolean => w.onGround;

function runMacro(L: Level2D, w: World2D, m: Macro2D, meter: Meter): void {
    const lives = w.lives;
    const from = w.plat;
    if (m.kind === MacroKind.Wait) {
        wait(L, w, m.hold, meter);
        stand(L, w, meter);
        return;
    }
    const pace = (L.speed * DT) / 2;
    for (let f = 0; f < 900 && playing(w) && w.lives === lives; f++) {
        const dx = m.takeoff - w.x;
        if (Math.abs(dx) <= pace) {
            break;
        }
        tick(L, w, Math.sign(dx), false, meter);
        if (!w.onGround || w.plat !== from) {
            break;
        }
    }
    if (!playing(w) || w.lives !== lives || !w.onGround || w.plat !== from) {
        stand(L, w, meter);
        return;
    }
    if (m.kind === MacroKind.Door) {
        wait(L, w, 2, meter);
        return;
    }
    if (m.kind === MacroKind.WalkOff) {
        for (let f = 0; f < 320 && playing(w) && w.lives === lives; f++) {
            tick(L, w, m.dir, false, meter);
            if (grounded(w) && w.plat !== from) {
                break;
            }
        }
        stand(L, w, meter);
        return;
    }
    for (let f = 0; f < 320 && playing(w) && w.lives === lives; f++) {
        tick(L, w, f < m.hold ? m.dir : 0, f === 0, meter);
        if (f > 0 && grounded(w)) {
            break;
        }
    }
    stand(L, w, meter);
}

function hash2D(w: World2D): string {
    return [
        w.frame,
        w.x.toFixed(6),
        w.y.toFixed(6),
        w.lives,
        w.score,
        w.gems,
        w.flags,
        w.state,
    ].join(":");
}

export interface Tuning2D {
    readonly gemFrames: number;
    readonly trapPhases: boolean;
}

// The planner's and trap search's view of the 2D prototype. The key is the platform, the
// x position in 24 px buckets, every hidden component the abstraction doesn't model (gems,
// flags, hearts, invulnerability) and the phase of each foe patrolling near the platform in
// 0.1 s buckets, which is SIPP by period restricted to the foes that can touch this platform.
// The trap key drops the gems, since collecting one never lowers the potential, and drops the
// foe phases unless `trapPhases` is set.
export function domain2D(L: Level2D, R: ReachGraph, tune: Tuning2D): Domain<World2D> {
    const need = L.minGems;
    const gemPlats = L.gems.map((_, i) =>
        R.gemsFrom.flatMap((m, p) => ((m & (1 << i)) !== 0 ? [p] : [])),
    );
    const toGoal = (p: number): number => {
        const d = R.goal >= 0 ? R.hops[p]?.[R.goal] : -1;
        return d === undefined || d < 0 ? 1e6 : d;
    };
    const local = L.platforms.map((p) => localFoes(L, p));
    const edgeList: Edge[][] = R.macrosFrom.map((ids) =>
        ids.flatMap((id) => {
            const m = R.macros[id];
            return m === undefined || m.kind === MacroKind.Wait
                ? []
                : [{ macro: id, to: m.to, items: m.gems, win: m.kind === MacroKind.Door }];
        }),
    );
    const phases = (w: World2D): string => {
        const t = w.frame * DT;
        return (local[w.plat] ?? [])
            .map((e) => Math.floor(((e.speed * t) % (2 * e.range)) / (e.speed * 0.1)))
            .join(",");
    };
    return {
        snapshotBytes: SNAPSHOT_BYTES_2D,
        need,
        node: (w) => w.plat,
        edges: (n) => edgeList[n] ?? [],
        items: (w) => w.gems,
        lives: (w) => w.lives,
        deadEnd(n) {
            const set = R.closure[n] ?? [];
            return !set.includes(R.goal) && !set.some((p) => R.deathFrom[p] === true);
        },
        start(meter: Meter): World2D {
            const w = create2D(L);
            stand(L, w, meter);
            return w;
        },
        clone: (w) => ({ ...w }),
        macros: (w) => (w.onGround ? (R.macrosFrom[w.plat] ?? []) : []),
        apply(w, id, meter) {
            const m = R.macros[id];
            if (m !== undefined) {
                runMacro(L, w, m, meter);
            }
        },
        key: (w) =>
            [
                w.plat,
                Math.round(w.x / 24),
                w.gems,
                w.flags,
                w.lives,
                w.inv > 0 ? 1 : 0,
                phases(w),
            ].join("|"),
        trapKey: (w) =>
            [
                w.plat,
                Math.round(w.x / 24),
                w.flags,
                w.lives,
                w.inv > 0 ? 1 : 0,
                tune.trapPhases ? phases(w) : "",
            ].join("|"),
        won: (w) => w.state === Outcome.Win,
        ended: (w) => w.state !== Outcome.Play,
        cost: (w) => w.frame,
        estimate(w) {
            if (w.score >= need) {
                return 45 * toGoal(w.plat) + Math.abs(L.door.x - w.x) / (L.speed * DT);
            }
            let best = 1e6;
            for (let i = 0; i < L.gems.length; i++) {
                if ((w.gems & (1 << i)) !== 0) {
                    continue;
                }
                for (const gp of gemPlats[i] ?? []) {
                    const d = R.hops[w.plat]?.[gp] ?? -1;
                    if (d >= 0) {
                        best = Math.min(best, d + toGoal(gp));
                    }
                }
            }
            return 45 * best + tune.gemFrames * (need - w.score - 1);
        },
        trapped(w) {
            if (w.plat < 0) {
                return false;
            }
            const set = reachable(L, R, w);
            let open = 0;
            for (const p of set) {
                open |= R.gemsFrom[p] ?? 0;
            }
            const available = w.score + popcount(open & ~w.gems);
            return !set.has(R.goal) || available < need;
        },
        trapRank: (w) => reachable(L, R, w).size,
        wait(w, meter) {
            wait(L, w, WAIT_LIMIT_STEPS, meter);
        },
        hash: hash2D,
    };
}
