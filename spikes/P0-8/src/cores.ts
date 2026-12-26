// The two prototype cores the interpreter runs on, loaded from the prototype's own files and run
// as they are: `engine.js` for 2D, in pixels, and `options/d3-spike/core.js` for 3D, in units
// (releases-and-turns.md section 7.1). `templates.js` beside them holds only specs and their edit
// ops; the 2D stepper those specs run on is `engine.js`. The files live outside this repository,
// in the prototype's `.scratchpad` folder, which `SPIKE_PROTOTYPE` names, and each run records
// their hashes, so a result names the exact prototype it ran on.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Script, createContext } from "node:vm";

export const DT = 1 / 60;
export const PX_PER_UNIT = 48;

function prototypeDir(): string {
    const dir = process.env["SPIKE_PROTOTYPE"];
    if (dir === undefined || dir === "") {
        throw new Error("set SPIKE_PROTOTYPE to the prototype's .scratchpad folder");
    }
    return dir;
}

export const PROTOTYPE_DIR = prototypeDir();

const ENGINE_FILE = join(PROTOTYPE_DIR, "engine.js");
const CORE_FILE = join(PROTOTYPE_DIR, "options/d3-spike/core.js");

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function source(file: string): string {
    try {
        return readFileSync(file, "utf8");
    } catch {
        throw new Error(
            `the prototype core ${file} is missing; set SPIKE_PROTOTYPE to the prototype's .scratchpad folder`,
        );
    }
}

// Named from the prototype's folder, so a result doesn't carry this machine's paths.
export const PROTOTYPE_FILES = [ENGINE_FILE, CORE_FILE].map((file) => ({
    file: relative(PROTOTYPE_DIR, file),
    sha256: createHash("sha256").update(source(file)).digest("hex"),
}));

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

// The part of an engine.js world its platformer step reads and writes.
interface World2d {
    spec: {
        meta: { template: "platformer" };
        hero: { speed: number; jump: number; lives: number };
        world: { gravity: number; width: number; height: number };
        rules: { minStars: number };
    };
    frame: number;
    t: number;
    rand: () => number;
    score: number;
    lives: number;
    state: string;
    deaths: unknown[];
    fx: unknown[];
    shake: number;
    events: unknown[];
    P: Platform[];
    stars: unknown[];
    enemies: unknown[];
    goal: null;
    flags: unknown[];
    check: { x: number; y: number };
    hero: Body2d & { face: number; inv: number };
}

interface Engine2d {
    step: (w: World2d, inp: { dir: number; jump: boolean }) => void;
}

// engine.js is a browser script that sets `window.Ghost`; it runs here in its own context.
function loadEngine(): Engine2d {
    const sandbox: { window: Record<string, unknown> } = { window: {} };
    createContext(sandbox);
    new Script(source(ENGINE_FILE), { filename: ENGINE_FILE }).runInContext(sandbox);
    const ghost = sandbox.window["Ghost"];
    const step = isRecord(ghost) ? ghost["step"] : undefined;
    if (typeof step !== "function") {
        throw new Error(`${ENGINE_FILE} did not set window.Ghost.step`);
    }
    return {
        step: (w, inp) => {
            Reflect.apply(step, ghost, [w, inp]);
        },
    };
}

const engine = loadEngine();

// One step of engine.js's platformer on a world that holds only this body and the platforms:
// `b.y` is the feet, platforms are one-way tops and the fall speed is capped. With gravity at
// zero and no platforms it is the same step's free move, which top-down bodies use.
export function step2d(
    b: Body2d,
    dir: number,
    speed: number,
    gravity: number,
    width: number,
    P: Platform[],
): void {
    const hero = { ...b, face: 1, inv: 0 };
    const w: World2d = {
        spec: {
            meta: { template: "platformer" },
            hero: { speed, jump: 0, lives: 1 },
            world: { gravity, width, height: Infinity },
            rules: { minStars: 0 },
        },
        frame: 0,
        t: 0,
        rand: () => 0,
        score: 0,
        lives: 1,
        state: "play",
        deaths: [],
        fx: [],
        shake: 0,
        events: [],
        P,
        stars: [],
        enemies: [],
        goal: null,
        flags: [],
        check: { x: b.x, y: b.y },
        hero,
    };
    engine.step(w, { dir, jump: false });
    b.x = hero.x;
    b.y = hero.y;
    b.vx = hero.vx;
    b.vy = hero.vy;
    b.onGround = hero.onGround;
    b.plat = hero.plat;
}

// ---------- 3D core (d3-spike/core.js), in units, y up ----------

export type Vec3 = [number, number, number];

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

// The prototype tilts one shared surface; each body here carries its own tilt and is stepped on
// a surface of its own.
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
    on: unknown;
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

// An entity as core.js holds it: a transform, a body, and a character's control and heading.
interface CoreEnt {
    tf: { p: Vec3; q: number[]; s: number };
    body: Body3d;
    ctrl: Character["ctrl"] | Vehicle["ctrl"] | undefined;
    fwd: Vec3 | undefined;
}

interface CoreWorld {
    gravity: { kind: "dir"; dir: Vec3; g: number; floor: number };
    solids: Box3[];
    walls2d: [number, number, number, number][];
    surface?: { g: number; tilt: [number, number]; walls: [number, number, number, number][] };
    ents: CoreEnt[];
}

type ModeStep = (w: CoreWorld, dt: number) => void;

type Mode = "character3d" | "roll" | "vehicle" | "rigid" | "rope" | "ballistic";

// core.js is an ES module with no imports: its `export` keywords are dropped so it runs as a
// script, which hands back its PHYSICS table.
function loadCore(): Record<Mode, ModeStep> {
    const sandbox = {};
    createContext(sandbox);
    const text = `${source(CORE_FILE).replace(/^export /gm, "")}\n;PHYSICS;`;
    const physics: unknown = new Script(text, { filename: CORE_FILE }).runInContext(sandbox);
    const mode = (name: Mode): ModeStep => {
        const entry = isRecord(physics) ? physics[name] : undefined;
        const step = isRecord(entry) ? entry["step"] : undefined;
        if (typeof step !== "function") {
            throw new Error(`${CORE_FILE} has no PHYSICS.${name}.step`);
        }
        return (w, dt) => {
            Reflect.apply(step, entry, [w, dt]);
        };
    };
    return {
        character3d: mode("character3d"),
        roll: mode("roll"),
        vehicle: mode("vehicle"),
        rigid: mode("rigid"),
        rope: mode("rope"),
        ballistic: mode("ballistic"),
    };
}

const PHYSICS = loadCore();

// One fixed step over every body on core.js's own modes: characters, rolling balls, cars, boxes,
// ropes, then thrown things.
export function stepPhysics(w: World3d, ents: Ent3d[], dt: number): void {
    const core = ents.map((e): CoreEnt => ({
        tf: { p: e.p, q: [0, 0, 0, 1], s: 1 },
        body: e.body,
        ctrl: e.body.mode === "character3d" || e.body.mode === "vehicle" ? e.body.ctrl : undefined,
        fwd: e.body.mode === "character3d" ? e.body.fwd : undefined,
    }));
    const world: CoreWorld = {
        gravity: { kind: "dir", ...w.gravity },
        solids: w.solids,
        walls2d: w.walls2d,
        ents: core,
    };
    PHYSICS.character3d(world, dt);
    for (const e of core) {
        if (e.body.mode === "roll") {
            const b = e.body;
            PHYSICS.roll(
                { ...world, surface: { g: b.g, tilt: b.tilt, walls: w.walls }, ents: [e] },
                dt,
            );
        }
    }
    PHYSICS.vehicle(world, dt);
    PHYSICS.rigid(world, dt);
    PHYSICS.rope(world, dt);
    PHYSICS.ballistic(world, dt);
    for (const [i, e] of ents.entries()) {
        const c = core[i];
        if (c === undefined) {
            continue;
        }
        e.p = c.tf.p;
        if (e.body.mode === "character3d" && c.fwd !== undefined) {
            e.body.fwd = c.fwd;
        }
    }
}
