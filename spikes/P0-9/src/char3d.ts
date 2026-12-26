// The `char3d` heightfield case. The movement is a typed port of the 3D spike's character mode
// (`.scratchpad/options/d3-spike/core.js`, `character3d` with a down gravity, the bilinear
// heightfield, cylinder colliders and box solids with springs), in metres. The level, Ember
// Ridge, is written for this spike because the 3D spike has no `char3d` level with a goal that
// Lumen proves: a lava channel to jump, a rock wall with a jumpable gap, a pen that a spring
// throws the hero into, embers, a crystal door and an eruption clock.
//
// The spike's 3D Lumen only samples, so there's no reach graph to reuse. The graph here plays
// the 2D reach graph's part: from a resting hero in each 1 m cell it tries the sixteen planner
// macros on the hero alone and records where each lands, which embers it passes and whether it
// touches lava. Like the 2D graph, it starts only from rest, so it isn't a sound
// over-approximation; LUM-2 builds that.

import type { Domain, Edge, Meter } from "./search.ts";

const DT = 1 / 60;
const G = 18;
const SPEED = 4.2;
const ACCEL = 12;
const JUMP_V = 6.5;
const RADIUS = 0.38;
const LAVA_BELOW = -0.6;
const DEADLINE_STEPS = 150 * 60;
const WAIT_LIMIT_STEPS = 300;
const HEARTS = 3;
const HOP_FRAMES = 40;

interface Terrain {
    readonly x0: number;
    readonly z0: number;
    readonly cell: number;
    readonly nx: number;
    readonly nz: number;
    readonly h: Float64Array;
}

interface Solid {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly hx: number;
    readonly hy: number;
    readonly hz: number;
    readonly spring: number;
}

interface Collider {
    readonly x: number;
    readonly z: number;
    readonly r: number;
    readonly h: number;
}

export interface Level3D {
    readonly name: string;
    readonly terrain: Terrain;
    readonly solids: readonly Solid[];
    readonly colliders: readonly Collider[];
    readonly embers: readonly (readonly [number, number])[];
    readonly crystal: readonly [number, number];
    readonly checkpoint: readonly [number, number];
    readonly start: readonly [number, number];
    readonly need: number;
}

export interface World3D {
    frame: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    fx: number;
    fz: number;
    ground: boolean;
    onSolid: number;
    inv: number;
    lives: number;
    embers: number;
    checkOn: boolean;
    state: number;
}

// 16 scalars at 8 bytes each, as the 2D snapshot.
const SNAPSHOT_BYTES_3D = 16 * 8;

const PLAY = 0;
const WIN = 1;
const LOSE = 2;

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

function makeTerrain(
    x0: number,
    z0: number,
    cell: number,
    nx: number,
    nz: number,
    fn: (x: number, z: number) => number,
): Terrain {
    const h = new Float64Array(nx * nz);
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            h[j * nx + i] = fn(x0 + i * cell, z0 + j * cell);
        }
    }
    return { x0, z0, cell, nx, nz, h };
}

function terrainAt(t: Terrain, x: number, z: number): number {
    const fx = clamp((x - t.x0) / t.cell, 0, t.nx - 1.001);
    const fz = clamp((z - t.z0) / t.cell, 0, t.nz - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const a = fx - i;
    const b = fz - j;
    const H = t.h;
    const n = t.nx;
    const h00 = H[j * n + i] ?? 0;
    const h10 = H[j * n + i + 1] ?? 0;
    const h01 = H[(j + 1) * n + i] ?? 0;
    const h11 = H[(j + 1) * n + i + 1] ?? 0;
    return (h00 * (1 - a) + h10 * a) * (1 - b) + (h01 * (1 - a) + h11 * a) * b;
}

interface Control {
    readonly dx: number;
    readonly dz: number;
    readonly jump: boolean;
}

const inBox = (o: Solid, x: number, z: number, pad: number): boolean =>
    Math.abs(x - o.x) < o.hx + pad && Math.abs(z - o.z) < o.hz + pad;

function standOnSolids(L: Level3D, w: World3D): void {
    w.onSolid = -1;
    for (let k = 0; k < L.solids.length; k++) {
        const o = L.solids[k];
        if (o === undefined || !inBox(o, w.x, w.z, RADIUS * 0.4)) {
            continue;
        }
        const top = o.y + o.hy;
        const bottom = o.y - o.hy;
        if (w.y >= top - 0.45 && w.y <= top + 0.08 && w.vy <= 0.01) {
            w.y = top;
            w.ground = true;
            w.vy = 0;
            if (o.spring > 0) {
                w.vy = o.spring;
                w.ground = false;
            }
            w.onSolid = k;
        } else if (w.y < top - 0.45 && w.y + 1.0 > bottom && inBox(o, w.x, w.z, RADIUS)) {
            const dx = w.x - o.x;
            const dz = w.z - o.z;
            const px = o.hx + RADIUS - Math.abs(dx);
            const pz = o.hz + RADIUS - Math.abs(dz);
            if (px < pz) {
                w.x += Math.sign(dx) * px;
                if (w.vx * dx < 0) {
                    w.vx = 0;
                }
            } else {
                w.z += Math.sign(dz) * pz;
                if (w.vz * dz < 0) {
                    w.vz = 0;
                }
            }
        }
    }
}

// The spike's `character3d.step` with gravity along -y and steering by a world direction.
function moveHero(L: Level3D, w: World3D, c: Control): void {
    const len = Math.hypot(c.dx, c.dz);
    let fx = w.fx;
    let fz = w.fz;
    let wantX = 0;
    let wantZ = 0;
    if (len > 0) {
        const k = (Math.min(1, len) * SPEED) / len;
        wantX = c.dx * k;
        wantZ = c.dz * k;
        if (len > 0.05) {
            const lx = fx + (c.dx / len - fx) * Math.min(1, DT * 6);
            const lz = fz + (c.dz / len - fz) * Math.min(1, DT * 6);
            const ll = Math.hypot(lx, lz);
            if (ll > 1e-9) {
                fx = lx / ll;
                fz = lz / ll;
            }
        }
    }
    const rate = Math.min(1, DT * (w.ground ? ACCEL : ACCEL * 0.35));
    w.vx += (wantX - w.vx) * rate;
    w.vz += (wantZ - w.vz) * rate;
    let vn = w.vy;
    if (w.ground && c.jump) {
        vn = JUMP_V;
        w.ground = false;
    }
    vn -= G * DT;
    w.vy = vn;
    w.x += w.vx * DT;
    w.y += w.vy * DT;
    w.z += w.vz * DT;
    for (const o of L.colliders) {
        const ddx = w.x - o.x;
        const ddz = w.z - o.z;
        const dl = Math.hypot(ddx, ddz);
        const r = o.r + RADIUS;
        const oy = terrainAt(L.terrain, o.x, o.z);
        const above = w.y - terrainAt(L.terrain, w.x, w.z);
        if (dl < r && Math.hypot(ddx, w.y - oy, ddz) < r + 2 && above < o.h) {
            const nx = dl > 1e-9 ? ddx / dl : fx;
            const nz = dl > 1e-9 ? ddz / dl : fz;
            const vdot = w.vx * nx + w.vz * nz;
            w.x += nx * (r - dl);
            w.z += nz * (r - dl);
            if (vdot < 0) {
                w.vx -= nx * vdot;
                w.vz -= nz * vdot;
            }
        }
    }
    const h = w.y - terrainAt(L.terrain, w.x, w.z);
    if (h <= 0) {
        w.y -= h;
        if (w.vy < 0) {
            w.vy = 0;
        }
        w.ground = true;
    } else {
        w.ground = h < 0.01;
    }
    standOnSolids(L, w);
    w.fx = fx;
    w.fz = fz;
}

function create3D(L: Level3D): World3D {
    const [x, z] = L.start;
    return {
        frame: 0,
        x,
        y: terrainAt(L.terrain, x, z),
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        fx: 0,
        fz: 1,
        ground: true,
        onSolid: -1,
        inv: 0,
        lives: HEARTS,
        embers: 0,
        checkOn: false,
        state: PLAY,
    };
}

function onLava(L: Level3D, w: World3D): boolean {
    return w.ground && w.onSolid < 0 && terrainAt(L.terrain, w.x, w.z) < LAVA_BELOW;
}

function respawn(L: Level3D, w: World3D): void {
    const [x, z] = w.checkOn ? L.checkpoint : L.start;
    w.x = x;
    w.z = z;
    w.y = terrainAt(L.terrain, x, z);
    w.vx = 0;
    w.vy = 0;
    w.vz = 0;
    w.ground = true;
    w.onSolid = -1;
    w.inv = 60;
}

function step3D(L: Level3D, w: World3D, c: Control): void {
    if (w.state !== PLAY) {
        return;
    }
    w.frame += 1;
    moveHero(L, w, c);
    if (w.inv > 0) {
        w.inv -= 1;
    }
    if (w.inv === 0 && onLava(L, w)) {
        w.lives -= 1;
        if (w.lives <= 0) {
            w.state = LOSE;
            return;
        }
        respawn(L, w);
    }
    for (let i = 0; i < L.embers.length; i++) {
        const e = L.embers[i];
        if (e === undefined || (w.embers & (1 << i)) !== 0) {
            continue;
        }
        if (Math.hypot(w.x - e[0], w.z - e[1]) < 0.9) {
            w.embers |= 1 << i;
        }
    }
    const [cx, cz] = L.checkpoint;
    if (!w.checkOn && Math.hypot(w.x - cx, w.z - cz) < 1.5) {
        w.checkOn = true;
    }
    const [gx, gz] = L.crystal;
    if (Math.hypot(w.x - gx, w.z - gz) < 1.0 && popcount(w.embers) >= L.need) {
        w.state = WIN;
        return;
    }
    if (w.frame >= DEADLINE_STEPS) {
        w.state = LOSE;
    }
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

function liveInstances3D(L: Level3D, w: World3D): number {
    return (
        1 +
        1 +
        L.solids.length +
        L.colliders.length +
        (L.embers.length - popcount(w.embers)) +
        1 +
        1
    );
}

const DIRS: readonly (readonly [number, number])[] = Array.from({ length: 8 }, (_, k) => [
    Math.round(Math.cos((k * Math.PI) / 4) * 1e6) / 1e6,
    Math.round(Math.sin((k * Math.PI) / 4) * 1e6) / 1e6,
]);

// Macro 2k walks direction k for 15 steps; macro 2k + 1 walks it for 6 steps, then jumps and
// holds it until landing. Both then brake until the hero stands nearly still, so a macro's
// outcome depends little on the speed it started at and the planner's states stay close to
// the graph's resting ones.
const MACROS_3D = 16;

interface Probe {
    lava: boolean;
    embers: number;
    goal: boolean;
}

function runMacro3D(
    L: Level3D,
    w: World3D,
    id: number,
    stepFn: (c: Control) => void,
    probe: Probe | null,
): void {
    const dir = DIRS[id >> 1] ?? [1, 0];
    const walk: Control = { dx: dir[0], dz: dir[1], jump: false };
    const jump: Control = { dx: dir[0], dz: dir[1], jump: true };
    const stop: Control = { dx: 0, dz: 0, jump: false };
    const lives = w.lives;
    const watch = (): boolean => {
        if (probe !== null) {
            if (onLava(L, w)) {
                probe.lava = true;
            }
            for (let i = 0; i < L.embers.length; i++) {
                const e = L.embers[i];
                if (e !== undefined && Math.hypot(w.x - e[0], w.z - e[1]) < 0.9) {
                    probe.embers |= 1 << i;
                }
            }
            const [gx, gz] = L.crystal;
            if (Math.hypot(w.x - gx, w.z - gz) < 1.0) {
                probe.goal = true;
            }
            return probe.lava;
        }
        return w.state !== PLAY || w.lives !== lives;
    };
    const brake = (): void => {
        for (let f = 0; f < 30 && (!w.ground || Math.hypot(w.vx, w.vz) > 0.3); f++) {
            stepFn(stop);
            if (watch()) {
                return;
            }
        }
    };
    if ((id & 1) === 0) {
        for (let f = 0; f < 15; f++) {
            stepFn(walk);
            if (watch()) {
                return;
            }
        }
        brake();
        return;
    }
    for (let f = 0; f < 6; f++) {
        stepFn(walk);
        if (watch()) {
            return;
        }
    }
    stepFn(w.ground ? jump : walk);
    if (watch()) {
        return;
    }
    for (let f = 0; f < 90 && !w.ground; f++) {
        stepFn(walk);
        if (watch()) {
            return;
        }
    }
    brake();
}

const cellKey = (w: World3D): string =>
    [Math.floor(w.x), Math.floor(w.z), w.onSolid >= 0 ? 1 : 0].join(",");

// The graph of cells reachable from rest, grown lazily as the search reaches new cells.
export class NavGraph {
    readonly snapshotBytes = SNAPSHOT_BYTES_3D;
    readonly ids = new Map<string, number>();
    readonly keys: string[] = [];
    readonly reps: World3D[] = [];
    readonly out: number[][] = [];
    readonly lavaFrom: boolean[] = [];
    readonly embersFrom: number[] = [];
    readonly goalFrom: boolean[] = [];
    readonly edgeList: Edge[][] = [];
    steps = 0;
    private expanded = 0;
    private dirty = true;
    private toGoal: Int32Array = new Int32Array(0);
    private toEmber: Int32Array[] = [];
    private canDie: Uint8Array = new Uint8Array(0);

    private readonly L: Level3D;
    private readonly cap: number;

    constructor(L: Level3D, cap: number) {
        this.L = L;
        this.cap = cap;
    }

    node(w: World3D): number {
        const k = cellKey(w);
        const known = this.ids.get(k);
        if (known !== undefined) {
            return known;
        }
        if (this.reps.length >= this.cap) {
            return -1;
        }
        const id = this.reps.length;
        this.ids.set(k, id);
        this.keys.push(k);
        this.reps.push({ ...w, vx: 0, vy: 0, vz: 0, ground: true, inv: 0 });
        this.out.push([]);
        this.lavaFrom.push(false);
        this.embersFrom.push(0);
        this.goalFrom.push(false);
        this.edgeList.push([]);
        this.dirty = true;
        return id;
    }

    // Expands every node not yet expanded, which adds the nodes their macros land in.
    grow(): void {
        const L = this.L;
        while (this.expanded < this.reps.length) {
            const id = this.expanded;
            this.expanded += 1;
            const rep = this.reps[id];
            if (rep === undefined) {
                continue;
            }
            const edges = new Set<number>();
            const list: Edge[] = [];
            for (let m = 0; m < MACROS_3D; m++) {
                const w: World3D = { ...rep };
                const probe: Probe = { lava: false, embers: 0, goal: false };
                runMacro3D(
                    L,
                    w,
                    m,
                    (c) => {
                        this.steps += 1;
                        moveHero(L, w, c);
                    },
                    probe,
                );
                this.embersFrom[id] = (this.embersFrom[id] ?? 0) | probe.embers;
                if (probe.goal) {
                    this.goalFrom[id] = true;
                }
                if (probe.lava) {
                    this.lavaFrom[id] = true;
                    if (probe.goal) {
                        list.push({ macro: m, to: -1, items: probe.embers, win: true });
                    }
                    continue;
                }
                for (let f = 0; f < 60 && !w.ground; f++) {
                    this.steps += 1;
                    moveHero(L, w, { dx: 0, dz: 0, jump: false });
                }
                if (onLava(L, w)) {
                    this.lavaFrom[id] = true;
                    continue;
                }
                const to = this.node(w);
                if (to >= 0 && to !== id) {
                    edges.add(to);
                }
                if (to !== id || probe.embers !== 0 || probe.goal) {
                    list.push({ macro: m, to, items: probe.embers, win: probe.goal });
                }
            }
            this.out[id] = [...edges];
            this.edgeList[id] = list;
            this.dirty = true;
        }
    }

    private backward(targets: (i: number) => boolean): Int32Array {
        const n = this.reps.length;
        const rev: number[][] = Array.from({ length: n }, () => []);
        for (let i = 0; i < n; i++) {
            for (const j of this.out[i] ?? []) {
                rev[j]?.push(i);
            }
        }
        const dist = new Int32Array(n).fill(-1);
        const q: number[] = [];
        for (let i = 0; i < n; i++) {
            if (targets(i)) {
                dist[i] = 0;
                q.push(i);
            }
        }
        for (let h = 0; h < q.length; h++) {
            const v = q[h] ?? 0;
            for (const u of rev[v] ?? []) {
                if (dist[u] === -1) {
                    dist[u] = (dist[v] ?? 0) + 1;
                    q.push(u);
                }
            }
        }
        return dist;
    }

    private refresh(): void {
        if (!this.dirty) {
            return;
        }
        this.grow();
        this.toGoal = this.backward((i) => this.goalFrom[i] === true);
        this.toEmber = this.L.embers.map((_, e) =>
            this.backward((i) => ((this.embersFrom[i] ?? 0) & (1 << e)) !== 0),
        );
        const die = this.backward((i) => this.lavaFrom[i] === true);
        this.canDie = Uint8Array.from(die, (d) => (d >= 0 ? 1 : 0));
        this.dirty = false;
    }

    distances(id: number): { goal: number; embers: number[]; die: boolean } {
        this.refresh();
        return {
            goal: this.toGoal[id] ?? -1,
            embers: this.toEmber.map((d) => d[id] ?? -1),
            die: this.canDie[id] === 1,
        };
    }

    keyOf(id: number): string {
        return this.keys[id] ?? "lava";
    }

    edgesOf(id: number): readonly Edge[] {
        if (id >= this.expanded) {
            this.grow();
        }
        return this.edgeList[id] ?? [];
    }

    size(): number {
        return this.reps.length;
    }
}

export function buildNav(L: Level3D, meter: Meter): NavGraph {
    const g = new NavGraph(L, 20000);
    g.node(create3D(L));
    g.grow();
    meter.overSteps += g.steps;
    meter.overWork += g.steps;
    return g;
}

function hash3D(w: World3D): string {
    return [
        w.frame,
        w.x.toFixed(6),
        w.y.toFixed(6),
        w.z.toFixed(6),
        w.lives,
        w.embers,
        w.state,
    ].join(":");
}

// The planner's view of Ember Ridge. The key is the 0.75 m cell, the solid layer, the
// horizontal velocity in 1.4 m/s buckets, the embers, hearts, checkpoint and invulnerability.
// The eruption clock is left out of the key: nothing else in the level depends on time, so a
// state reached earlier dominates the same state reached later, and the search keeps the
// cheaper one. The trap key also drops the embers, since collecting one never lowers the
// potential.
export function domain3D(L: Level3D, nav: NavGraph, gemFrames: number): Domain<World3D> {
    const tick = (w: World3D, c: Control, m: Meter): void => {
        m.steps += 1;
        m.work += liveInstances3D(L, w);
        step3D(L, w, c);
    };
    const near = (w: World3D): { goal: number; embers: number[]; die: boolean } | null => {
        const id = nav.node(w);
        if (id < 0) {
            return null;
        }
        return nav.distances(id);
    };
    const checkNode = (w: World3D): number => {
        const [x, z] = w.checkOn ? L.checkpoint : L.start;
        return nav.node({ ...w, x, z, y: terrainAt(L.terrain, x, z), onSolid: -1 });
    };
    const available = (w: World3D): { goal: boolean; embers: number } | null => {
        const here = near(w);
        if (here === null) {
            return null;
        }
        let goal = here.goal >= 0;
        let mask = 0;
        here.embers.forEach((d, e) => {
            if (d >= 0) {
                mask |= 1 << e;
            }
        });
        if (here.die && w.lives > 1) {
            const back = nav.distances(checkNode(w));
            goal = goal || back.goal >= 0;
            back.embers.forEach((d, e) => {
                if (d >= 0) {
                    mask |= 1 << e;
                }
            });
        }
        return { goal, embers: popcount(w.embers) + popcount(mask & ~w.embers) };
    };
    const vb = (v: number): number => Math.round(v / 1.4);
    const cell = (w: World3D, embers: number): string =>
        [
            Math.round(w.x / 0.75),
            Math.round(w.z / 0.75),
            w.onSolid >= 0 ? 1 : 0,
            vb(w.vx),
            vb(w.vz),
            embers,
            w.lives,
            w.checkOn ? 1 : 0,
            w.inv > 0 ? 1 : 0,
        ].join("|");
    return {
        snapshotBytes: SNAPSHOT_BYTES_3D,
        need: L.need,
        node: (w) => nav.node(w),
        edges: (n) => nav.edgesOf(n),
        items: (w) => w.embers,
        lives: (w) => w.lives,
        deadEnd(n) {
            const d = nav.distances(n);
            return d.goal < 0 && !d.die;
        },
        start: () => create3D(L),
        clone: (w) => ({ ...w }),
        macros: () => MACRO_IDS,
        apply(w, id, m) {
            runMacro3D(
                L,
                w,
                id,
                (c) => {
                    tick(w, c, m);
                },
                null,
            );
            for (let f = 0; f < 60 && !w.ground && w.state === PLAY; f++) {
                tick(w, { dx: 0, dz: 0, jump: false }, m);
            }
        },
        key: (w) => cell(w, w.embers),
        trapKey: (w) => cell(w, -1),
        won: (w) => w.state === WIN,
        ended: (w) => w.state !== PLAY,
        cost: (w) => w.frame,
        estimate(w) {
            const here = near(w);
            if (here === null || here.goal < 0) {
                return 1e6;
            }
            const deficit = L.need - popcount(w.embers);
            if (deficit <= 0) {
                return HOP_FRAMES * here.goal;
            }
            const open = here.embers
                .filter((d, e) => d >= 0 && (w.embers & (1 << e)) === 0)
                .sort((a, b) => a - b)
                .slice(0, deficit);
            if (open.length < deficit) {
                return 1e6;
            }
            const tour = open.reduce((a, b) => a + b, 0);
            return HOP_FRAMES * Math.max(tour, here.goal) + gemFrames * (deficit - 1);
        },
        trapped(w) {
            const a = available(w);
            return a !== null && (!a.goal || a.embers < L.need);
        },
        trapRank(w) {
            const a = available(w);
            return a === null ? 1e6 : (a.goal ? 100 : 0) + a.embers;
        },
        wait(w, m) {
            for (let f = 0; f < WAIT_LIMIT_STEPS && w.state === PLAY; f++) {
                tick(w, { dx: 0, dz: 0, jump: false }, m);
            }
        },
        hash: hash3D,
    };
}

const MACRO_IDS: readonly number[] = Array.from({ length: MACROS_3D }, (_, i) => i);

function heightFn(x: number, z: number): number {
    const bumps =
        (Math.sin(x * 1.3 + z * 0.4) + Math.sin(z * 1.7 - x * 0.6) * 0.8) * 0.16 +
        Math.sin(x * 0.5) * Math.cos(z * 0.45) * 0.12;
    const ridge = z > 40 ? Math.min(2.5, (z - 40) * 0.18) : 0;
    const lava = clamp(Math.min(z - 16, 18.4 - z) / 0.4, 0, 1);
    return (bumps + ridge) * (1 - lava) - 1.4 * lava;
}

const box = (x: number, z: number, hx: number, hz: number, height: number): Solid => ({
    x,
    y: height / 2 - 0.5,
    z,
    hx,
    hy: height / 2 + 0.5,
    hz,
    spring: 0,
});

function emberRidge(penGap: boolean, need: number, name: string): Level3D {
    const terrain = makeTerrain(-20, 0, 0.5, 81, 121, heightFn);
    const solids: Solid[] = [
        box(-20.5, 30, 0.5, 31, 8),
        box(20.5, 30, 0.5, 31, 8),
        box(0, -0.5, 21, 0.5, 8),
        box(0, 60.5, 21, 0.5, 8),
        box(-6.5, 28, 13.5, 0.3, 2.4),
        box(14.5, 28, 5.5, 0.3, 2.4),
        box(-10, 34, 4, 0.25, 2.4),
        box(-10, 42, 4, 0.25, 2.4),
        box(-14, 38, 0.25, 4, 2.4),
    ];
    if (penGap) {
        solids.push(box(-6, 35.5, 0.25, 1.5, 2.4), box(-6, 40.5, 0.25, 1.5, 2.4));
    } else {
        solids.push(box(-6, 38, 0.25, 4, 2.4));
    }
    solids.push({ x: -10, y: 0.05, z: 31.5, hx: 0.6, hy: 0.15, hz: 0.6, spring: 11 });
    return {
        name,
        terrain,
        solids,
        colliders: [
            { x: 7.5, z: 28, r: 0.5, h: 0.7 },
            { x: 3, z: 10, r: 0.8, h: 99 },
            { x: -4, z: 24, r: 0.8, h: 99 },
            { x: 10, z: 46, r: 0.8, h: 99 },
        ],
        embers: [
            [0, 8],
            [-8, 13],
            [8, 24],
            [-10, 38],
            [12, 36],
            [0, 50],
        ],
        crystal: [0, 56],
        checkpoint: [0, 21],
        start: [0, 2],
        need,
    };
}

export interface Version3D {
    readonly id: string;
    readonly label: string;
    readonly level: Level3D;
}

export function emberVersions(): Version3D[] {
    return [
        {
            id: "er-pen",
            label: "5 of 6 embers; the spring throws the hero into a closed pen",
            level: emberRidge(false, 5, "Ember Ridge"),
        },
        {
            id: "er-gap",
            label: "the pen's east wall opened",
            level: emberRidge(true, 5, "Ember Ridge"),
        },
        {
            id: "er-all",
            label: "pen opened, the crystal wants all 6 embers",
            level: emberRidge(true, 6, "Ember Ridge"),
        },
    ];
}
