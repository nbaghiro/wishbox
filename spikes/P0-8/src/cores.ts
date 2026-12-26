// Typed ports of the two prototype cores the interpreter runs on, from the prototype's
// `.scratchpad/` folder. The 2D core is in pixels: `templates.js` holds its specs and ops, and the
// stepper they run on is `engine.js` beside it, whose platformer step and the catch game's planar
// move are ported here. The 3D core is `options/d3-spike/core.js`, in units, whose vector maths
// and the character, vehicle, roll, rigid, rope and ballistic modes are ported here. Orientation,
// cameras, point gravity and terrain are left out, since the interpreter reads only positions.

export const DT = 1 / 60;
export const PX_PER_UNIT = 48;

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

// ---------- 2D core (engine.js), in pixels ----------

export interface Platform {
    x: number;
    y: number;
    w: number;
}

export interface Body2d {
    x: number;
    y: number;
    vx: number;
    vy: number;
    onGround: boolean;
    plat: Platform | null;
}

export interface Spec2d {
    hero: { speed: number; jump: number };
    world: { gravity: number; width: number };
}

function landing(P: Platform[], x: number, y: number, ny: number, hw: number): Platform | null {
    let best: Platform | null = null;
    for (const p of P) {
        if (
            x + hw > p.x &&
            x - hw < p.x + p.w &&
            y <= p.y + 0.01 &&
            ny >= p.y &&
            (best === null || p.y < best.y)
        ) {
            best = p;
        }
    }
    return best;
}

// The platformer step: `b.y` is the feet, platforms are one-way tops, and the fall speed is capped.
export function physStep(
    b: Body2d,
    dir: number,
    jump: boolean,
    spec: Spec2d,
    P: Platform[],
    hw: number,
): void {
    b.vx = dir * spec.hero.speed;
    if (jump && b.onGround) {
        b.vy = -spec.hero.jump;
        b.onGround = false;
    }
    b.vy = Math.min(b.vy + spec.world.gravity * DT, 1500);
    const nx = clamp(b.x + b.vx * DT, hw, spec.world.width - hw);
    let ny = b.y + b.vy * DT;
    b.onGround = false;
    b.plat = null;
    if (b.vy >= 0) {
        const p = landing(P, nx, b.y, ny, hw);
        if (p !== null) {
            ny = p.y;
            b.vy = 0;
            b.onGround = true;
            b.plat = p;
        }
    }
    b.x = nx;
    b.y = ny;
}

// The catch game's move, clamped to the world, taken on both axes for a top-down space.
export function planarStep(
    b: { x: number; y: number },
    vx: number,
    vy: number,
    width: number,
    height: number,
    hw: number,
): void {
    b.x = clamp(b.x + vx * DT, hw, width - hw);
    b.y = clamp(b.y + vy * DT, hw, height - hw);
}

// ---------- 3D core (d3-spike/core.js), in units, y up ----------

export type Vec3 = [number, number, number];

const V = {
    add: (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k],
    addS: (a: Vec3, b: Vec3, k: number): Vec3 => [
        a[0] + b[0] * k,
        a[1] + b[1] * k,
        a[2] + b[2] * k,
    ],
    dot: (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len: (a: Vec3): number => Math.hypot(a[0], a[1], a[2]),
    norm(a: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
        const l = Math.hypot(a[0], a[1], a[2]);
        return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [fallback[0], fallback[1], fallback[2]];
    },
    lerp: (a: Vec3, b: Vec3, k: number): Vec3 => [
        a[0] + (b[0] - a[0]) * k,
        a[1] + (b[1] - a[1]) * k,
        a[2] + (b[2] - a[2]) * k,
    ],
    flat(a: Vec3, n: Vec3): Vec3 {
        const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2];
        return [a[0] - n[0] * d, a[1] - n[1] * d, a[2] - n[2] * d];
    },
};

interface Box3 {
    p: Vec3;
    h: Vec3;
}

export interface World3d {
    gravity: { dir: Vec3; g: number; floor: number };
    solids: Box3[];
    // Wall boxes on the ground plane for the roll mode: x, z, width, length.
    walls: [number, number, number, number][];
    // Wall segments on the ground plane for the vehicle mode: x1, z1, x2, z2.
    walls2d: [number, number, number, number][];
}

interface Character {
    mode: "character3d";
    v: Vec3;
    r: number;
    speed: number;
    accel: number;
    jumpV: number;
    ground: boolean;
    fwd: Vec3;
    ctrl: { dir: Vec3 | undefined; jump: boolean };
}

interface Vehicle {
    mode: "vehicle";
    v: Vec3;
    r: number;
    speed: number;
    maxSpeed: number;
    accel: number;
    brake: number;
    steer: number;
    steerMax: number;
    yaw: number;
    wheelbase: number;
    grip: number;
    ctrl: { throttle: number; steer: number };
}

// The prototype tilts one shared surface; here each body carries its own tilt.
interface Roll {
    mode: "roll";
    v: Vec3;
    r: number;
    g: number;
    damp: number;
    bounce: number;
    tilt: [number, number];
}

interface Rigid {
    mode: "rigid";
    v: Vec3;
    h: Vec3;
    damp: number;
    friction: number;
    ground: boolean;
    on: Box3 | "ground" | null;
}

interface Rope {
    mode: "rope";
    v: Vec3;
    anchor: Vec3;
    len: number;
    damp: number;
}

interface Ballistic {
    mode: "ballistic";
    v: Vec3;
    r: number;
    drag: number;
    bounce: number;
    rest: boolean;
}

export type Body3d = Character | Vehicle | Roll | Rigid | Rope | Ballistic;

export interface Ent3d {
    p: Vec3;
    body: Body3d;
}

const upAt = (w: World3d): Vec3 => V.scale(w.gravity.dir, -1);
const heightAt = (w: World3d, p: Vec3): number => V.dot(p, upAt(w)) - w.gravity.floor;
const groundAt = (w: World3d): number => w.gravity.floor;
const inBox = (o: Box3, p: Vec3, pad: number): boolean =>
    Math.abs(p[0] - o.p[0]) < o.h[0] + pad && Math.abs(p[2] - o.p[2]) < o.h[2] + pad;

function standOnSolids(w: World3d, b: Character, p: Vec3): Vec3 {
    let q = p;
    for (const o of w.solids) {
        if (!inBox(o, q, b.r * 0.4)) {
            continue;
        }
        const top = o.p[1] + o.h[1];
        const bottom = o.p[1] - o.h[1];
        if (q[1] >= top - 0.45 && q[1] <= top + 0.08 && b.v[1] <= 0.01) {
            q = [q[0], top, q[2]];
            b.ground = true;
            b.v[1] = 0;
        } else if (q[1] < top - 0.45 && q[1] + 1.0 > bottom && inBox(o, q, b.r)) {
            const dx = q[0] - o.p[0];
            const dz = q[2] - o.p[2];
            const px = o.h[0] + b.r - Math.abs(dx);
            const pz = o.h[2] + b.r - Math.abs(dz);
            if (px < pz) {
                q = [q[0] + Math.sign(dx) * px, q[1], q[2]];
                if (b.v[0] * dx < 0) {
                    b.v[0] = 0;
                }
            } else {
                q = [q[0], q[1], q[2] + Math.sign(dz) * pz];
                if (b.v[2] * dz < 0) {
                    b.v[2] = 0;
                }
            }
        }
    }
    return q;
}

function stepCharacter(w: World3d, e: Ent3d, b: Character, dt: number): void {
    const c = b.ctrl;
    let p = e.p;
    let up = upAt(w);
    let fwd = V.norm(V.flat(b.fwd, up), V.norm(V.flat([0, 0, 1], up), [1, 0, 0]));
    const want =
        c.dir === undefined
            ? V.scale(fwd, 0)
            : V.scale(V.norm(V.flat(c.dir, up), fwd), Math.min(1, V.len(c.dir)) * b.speed);
    if (c.dir !== undefined && V.len(c.dir) > 0.05) {
        fwd = V.norm(V.lerp(fwd, V.norm(V.flat(c.dir, up)), Math.min(1, dt * 6)), fwd);
    }
    let vn = V.dot(b.v, up);
    let vt = V.flat(b.v, up);
    vt = V.lerp(vt, want, Math.min(1, dt * (b.ground ? b.accel : b.accel * 0.35)));
    if (b.ground && c.jump) {
        vn = b.jumpV;
        b.ground = false;
    }
    vn -= w.gravity.g * dt;
    b.v = V.addS(vt, up, vn);
    p = V.addS(p, b.v, dt);
    const h = heightAt(w, p);
    up = upAt(w);
    if (h <= 0) {
        p = V.addS(p, up, -h);
        if (V.dot(b.v, up) < 0) {
            b.v = V.flat(b.v, up);
        }
        b.ground = true;
    } else {
        b.ground = h < 0.01;
    }
    p = standOnSolids(w, b, p);
    e.p = p;
    b.fwd = V.norm(V.flat(fwd, up), fwd);
}

function bump(b: Vehicle, nx: number, nz: number, f: Vec3): void {
    const vn = b.v[0] * nx + b.v[2] * nz;
    if (vn < 0) {
        b.v[0] -= vn * nx * 1.3;
        b.v[2] -= vn * nz * 1.3;
    }
    const head = -(f[0] * nx + f[2] * nz);
    if (head > 0) {
        b.speed *= 1 - head * 0.6;
    }
}

function stepVehicles(w: World3d, cars: { e: Ent3d; b: Vehicle }[], dt: number): void {
    for (const { e, b } of cars) {
        const c = b.ctrl;
        const p = e.p;
        const want = clamp(c.throttle, -0.5, 1) * b.maxSpeed;
        const rate =
            Math.sign(want - b.speed) === Math.sign(b.speed) || b.speed === 0 ? b.accel : b.brake;
        b.speed += clamp(want - b.speed, -rate * dt, rate * dt);
        b.steer +=
            (clamp(c.steer, -1, 1) *
                b.steerMax *
                (1 - 0.45 * Math.min(1, Math.abs(b.speed) / b.maxSpeed)) -
                b.steer) *
            Math.min(1, dt * 10);
        b.yaw -= ((b.speed * Math.tan(b.steer)) / b.wheelbase) * dt;
        const f: Vec3 = [Math.sin(b.yaw), 0, Math.cos(b.yaw)];
        b.v = V.lerp(b.v, V.scale(f, b.speed), Math.min(1, b.grip * dt));
        p[0] += b.v[0] * dt;
        p[2] += b.v[2] * dt;
        p[1] = groundAt(w);
        for (const [x1, z1, x2, z2] of w.walls2d) {
            const ex = x2 - x1;
            const ez = z2 - z1;
            const k = clamp(((p[0] - x1) * ex + (p[2] - z1) * ez) / (ex * ex + ez * ez), 0, 1);
            const dx = p[0] - (x1 + ex * k);
            const dz = p[2] - (z1 + ez * k);
            const d = Math.hypot(dx, dz);
            if (d < b.r && d > 1e-6) {
                const nx = dx / d;
                const nz = dz / d;
                p[0] += nx * (b.r - d);
                p[2] += nz * (b.r - d);
                bump(b, nx, nz, f);
            }
        }
    }
    for (let i = 0; i < cars.length; i++) {
        for (let j = i + 1; j < cars.length; j++) {
            const a = cars[i];
            const c = cars[j];
            if (a === undefined || c === undefined) {
                continue;
            }
            const dx = a.e.p[0] - c.e.p[0];
            const dz = a.e.p[2] - c.e.p[2];
            const d = Math.hypot(dx, dz);
            const r = a.b.r + c.b.r;
            if (d < r && d > 1e-6) {
                const nx = dx / d;
                const nz = dz / d;
                const k = (r - d) / 2;
                a.e.p[0] += nx * k;
                a.e.p[2] += nz * k;
                c.e.p[0] -= nx * k;
                c.e.p[2] -= nz * k;
            }
        }
    }
}

function stepRoll(w: World3d, e: Ent3d, b: Roll, dt: number): void {
    const p = e.p;
    b.v[0] += b.g * Math.sin(b.tilt[0]) * dt;
    b.v[2] += b.g * Math.sin(b.tilt[1]) * dt;
    const damp = 1 - b.damp * dt;
    b.v[0] *= damp;
    b.v[2] *= damp;
    b.v[1] = 0;
    p[0] += b.v[0] * dt;
    p[2] += b.v[2] * dt;
    p[1] = b.r;
    for (const [wx, wz, ww, wl] of w.walls) {
        const cx = clamp(p[0], wx, wx + ww);
        const cz = clamp(p[2], wz, wz + wl);
        const dx = p[0] - cx;
        const dz = p[2] - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < b.r * b.r && d2 > 1e-9) {
            const d = Math.sqrt(d2);
            const nx = dx / d;
            const nz = dz / d;
            p[0] = cx + nx * b.r;
            p[2] = cz + nz * b.r;
            const vn = b.v[0] * nx + b.v[2] * nz;
            if (vn < 0) {
                b.v[0] -= (1 + b.bounce) * vn * nx;
                b.v[2] -= (1 + b.bounce) * vn * nz;
            }
        }
    }
}

interface Boxy {
    h: Vec3;
    on: Box3 | "ground" | null;
}

// Push two boxes apart along the axis where they overlap least; the lower one becomes the upper
// one's support.
function boxPush(pa: Vec3, A: Boxy, pc: Vec3, C: Boxy, fixed: boolean): void {
    const ox = A.h[0] + C.h[0] - Math.abs(pa[0] - pc[0]);
    if (ox <= 0) {
        return;
    }
    const oy = A.h[1] + C.h[1] - Math.abs(pa[1] - pc[1]);
    if (oy <= 0) {
        return;
    }
    const oz = A.h[2] + C.h[2] - Math.abs(pa[2] - pc[2]);
    if (oz <= 0) {
        return;
    }
    const ax = oy <= ox * 0.9 && oy <= oz * 0.9 ? 1 : ox < oz ? 0 : 2;
    const o = ax === 0 ? ox : ax === 1 ? oy : oz;
    const s = Math.sign(pa[ax] - pc[ax]) || 1;
    const ka = fixed ? 1 : 0.5;
    const kc = fixed ? 0 : 0.5;
    const ra = ax === 1 && !fixed ? (s > 0 ? 0.9 : 0.1) : ka;
    const rc = ax === 1 && !fixed ? 1 - ra : kc;
    pa[ax] += s * o * ra;
    pc[ax] -= s * o * rc;
    if (ax === 1) {
        if (s > 0) {
            A.on = { p: pc, h: C.h };
        } else if (!fixed) {
            C.on = { p: pa, h: A.h };
        }
    }
}

// Boxes that fall, stack and slide, solved on positions. The prototype also carries a box along
// with a moving box under it; solids here don't move, so that part is left out.
function stepRigid(w: World3d, bs: { e: Ent3d; b: Rigid }[], dt: number): void {
    const g = w.gravity.g;
    const prev = new Map<Ent3d, Vec3>();
    for (const { e, b } of bs) {
        b.v[1] -= g * dt;
        const k = 1 - b.damp * dt;
        b.v[0] *= k;
        b.v[2] *= k;
        prev.set(e, [e.p[0], e.p[1], e.p[2]]);
        e.p = V.addS(e.p, b.v, dt);
        b.on = null;
        b.ground = false;
    }
    for (let it = 0; it < 10; it++) {
        for (const { e, b } of bs) {
            const gy = groundAt(w);
            if (e.p[1] - b.h[1] < gy) {
                e.p[1] = gy + b.h[1];
                b.ground = true;
                b.on = "ground";
            }
            for (const o of w.solids) {
                boxPush(e.p, b, o.p, { h: o.h, on: null }, true);
            }
        }
        for (let i = 0; i < bs.length; i++) {
            for (let j = i + 1; j < bs.length; j++) {
                const a = bs[i];
                const c = bs[j];
                if (a !== undefined && c !== undefined) {
                    boxPush(a.e.p, a.b, c.e.p, c.b, false);
                }
            }
        }
    }
    for (const { e, b } of bs) {
        const p0 = prev.get(e) ?? e.p;
        b.v = V.scale(V.sub(e.p, p0), 1 / dt);
        const fr = Math.min(1, b.friction * dt);
        if (b.on !== null && b.on !== "ground") {
            const s = b.on;
            b.v[0] -= b.v[0] * fr;
            b.v[2] -= b.v[2] * fr;
            for (const a of [0, 2] as const) {
                const off = e.p[a] - s.p[a];
                if (Math.abs(off) > s.h[a]) {
                    b.v[a] += Math.sign(off) * g * 0.8 * dt;
                }
            }
        } else if (b.ground) {
            b.v[0] *= 1 - fr;
            b.v[2] *= 1 - fr;
        }
    }
}

function stepRope(w: World3d, e: Ent3d, b: Rope, dt: number): void {
    b.v[1] -= w.gravity.g * dt;
    b.v = V.scale(b.v, 1 - b.damp * dt);
    const free = V.addS(e.p, b.v, dt);
    const d = V.sub(free, b.anchor);
    const l = V.len(d);
    const q = l > b.len ? V.addS(b.anchor, d, b.len / l) : free;
    b.v = V.scale(V.sub(q, e.p), 1 / dt);
    e.p = q;
}

function stepBallistic(w: World3d, e: Ent3d, b: Ballistic, dt: number): void {
    if (b.rest) {
        return;
    }
    b.v[1] -= w.gravity.g * dt;
    b.v = V.scale(b.v, 1 - b.drag * dt);
    const p = V.addS(e.p, b.v, dt);
    const gy = groundAt(w);
    if (p[1] - b.r < gy) {
        p[1] = gy + b.r;
        if (b.v[1] < 0) {
            b.v[1] *= -b.bounce;
        }
        b.v[0] *= 0.7;
        b.v[2] *= 0.7;
        if (V.len(b.v) < 0.6) {
            b.v = [0, 0, 0];
            b.rest = true;
        }
    }
    for (const o of w.solids) {
        const d: Vec3 = [p[0] - o.p[0], p[1] - o.p[1], p[2] - o.p[2]];
        const c: Vec3 = [
            clamp(d[0], -o.h[0], o.h[0]),
            clamp(d[1], -o.h[1], o.h[1]),
            clamp(d[2], -o.h[2], o.h[2]),
        ];
        const n = V.sub(d, c);
        const l = V.len(n);
        if (l < b.r) {
            const nn = V.norm(n, [0, 1, 0]);
            for (const k of [0, 1, 2] as const) {
                p[k] += nn[k] * (b.r - l);
            }
            const vn = V.dot(b.v, nn);
            if (vn < 0) {
                b.v = V.addS(b.v, nn, -(1 + b.bounce) * vn);
            }
        }
    }
    e.p = p;
}

// One fixed step over every body, mode by mode in the prototype's order.
export function stepPhysics(w: World3d, ents: Ent3d[], dt: number): void {
    const cars: { e: Ent3d; b: Vehicle }[] = [];
    const boxes: { e: Ent3d; b: Rigid }[] = [];
    for (const e of ents) {
        const b = e.body;
        if (b.mode === "character3d") {
            stepCharacter(w, e, b, dt);
        } else if (b.mode === "roll") {
            stepRoll(w, e, b, dt);
        } else if (b.mode === "vehicle") {
            cars.push({ e, b });
        } else if (b.mode === "rigid") {
            boxes.push({ e, b });
        }
    }
    stepVehicles(w, cars, dt);
    stepRigid(w, boxes, dt);
    for (const e of ents) {
        const b = e.body;
        if (b.mode === "rope") {
            stepRope(w, e, b, dt);
        } else if (b.mode === "ballistic") {
            stepBallistic(w, e, b, dt);
        }
    }
}
