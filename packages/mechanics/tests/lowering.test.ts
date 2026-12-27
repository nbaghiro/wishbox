// The bytes compute what the source says (build-plan.md 3.5 and C4, ADR 005 sections 1 and 2).
// Each module is compiled by the real compiler, then decoded and run by the reader below, which
// follows the module format and the op semantics of crates/script (bytecode.rs and interp.rs)
// and shares no code with the compiler. The expected values are what the TypeScript source
// computes, with the subset's rules on top: `int` is an i32 that saturates, numbers are
// totalised (`x / 0 = 0`, results clamp to plus or minus 1e9, `-0` reads as `+0`), and state
// stores numbers as f32.

import { describe, expect, it } from "vitest";
import { API_MAJOR, compile } from "../src/index.ts";

// ---------- the module format, from crates/script/src/bytecode.rs ----------

interface Op {
    readonly code: number;
    readonly args: readonly number[];
}

interface Decoded {
    readonly apiMajor: number;
    readonly locals: number;
    readonly code: readonly Op[];
}

// Each op's operands by code: b u8, h u16, i i32, w u32, f f64.
const SHAPES: Readonly<Record<number, string>> = {
    1: "i",
    8: "b",
    9: "b",
    10: "h",
    11: "h",
    12: "h",
    14: "b",
    15: "bh",
    16: "bh",
    17: "f",
    18: "bb",
    19: "b",
    20: "w",
    21: "w",
    22: "f",
    23: "b",
    24: "hb",
    42: "b",
    43: "h",
    44: "h",
    45: "h",
    46: "h",
    47: "h",
    48: "h",
    50: "b",
};

function decode(bytes: Uint8Array): Decoded {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x57, 0x42, 0x4d, 0x44]);
    expect(view.getUint16(4, true)).toBe(1);
    const apiMajor = view.getUint16(6, true);
    const locals = view.getUint8(8);
    expect(view.getUint8(9)).toBe(0);
    const count = view.getUint16(10, true);
    let at = 12;
    const code: Op[] = [];
    for (let n = 0; n < count; n++) {
        const op = view.getUint8(at);
        at += 1;
        expect(op >= 1 && op <= 51, `op ${String(op)} at byte ${String(at - 1)}`).toBe(true);
        const args: number[] = [];
        for (const s of SHAPES[op] ?? "") {
            if (s === "b") {
                args.push(view.getUint8(at));
                at += 1;
            } else if (s === "h") {
                args.push(view.getUint16(at, true));
                at += 2;
            } else if (s === "i") {
                args.push(view.getInt32(at, true));
                at += 4;
            } else if (s === "w") {
                args.push(view.getUint32(at, true));
                at += 4;
            } else {
                args.push(view.getFloat64(at, true));
                at += 8;
            }
        }
        code.push({ code: op, args });
    }
    expect(at).toBe(bytes.length);
    return { apiMajor, locals, code };
}

const DECLARATIONS = new Set([14, 15, 16, 17, 18, 19, 20, 21]);

interface Field {
    readonly elem: number;
    readonly cap: number;
    readonly offset: number;
    readonly width: number;
}

interface Prologue {
    readonly attach: number;
    readonly handlers: ReadonlyMap<number, number>;
    readonly fields: readonly Field[];
    readonly params: readonly number[];
    readonly needs: readonly (readonly [number, number])[];
    readonly inputs: readonly number[];
    readonly random: readonly number[];
    readonly says: readonly number[];
    readonly words: number;
}

function prologue(m: Decoded): Prologue {
    const handlers = new Map<number, number>();
    const fields: Field[] = [];
    const params: number[] = [];
    const needs: [number, number][] = [];
    const inputs: number[] = [];
    const random: number[] = [];
    const says: number[] = [];
    let attach = -1;
    let words = 0;
    for (const op of m.code) {
        if (!DECLARATIONS.has(op.code)) {
            break;
        }
        const [a = 0, b = 0] = op.args;
        switch (op.code) {
            case 14:
                attach = a;
                break;
            case 15:
                handlers.set(a, b);
                break;
            case 16: {
                const width = a === 5 ? 3 : 1;
                fields.push({ elem: a, cap: b, offset: words, width });
                words += b === 0 ? width : 1 + b * width;
                break;
            }
            case 17:
                params.push(a);
                break;
            case 18:
                needs.push([a, b]);
                break;
            case 19:
                inputs.push(a);
                break;
            case 20:
                random.push(a);
                break;
            default:
                says.push(a);
        }
    }
    return { attach, handlers, fields, params, needs, inputs, random, says, words };
}

// ---------- the values, from crates/script/src/interp.rs ----------

const LIMIT = 1e9;
const I32_MIN = -2147483648n;
const I32_MAX = 2147483647n;
const scratch = new DataView(new ArrayBuffer(8));

function totalise(x: number): number {
    if (Number.isNaN(x)) {
        return 0;
    }
    if (x > LIMIT) {
        return LIMIT;
    }
    if (x < -LIMIT) {
        return -LIMIT;
    }
    return x + 0;
}

function ofNum(x: number): bigint {
    scratch.setFloat64(0, totalise(x), true);
    return scratch.getBigInt64(0, true);
}

function num(v: bigint): number {
    scratch.setBigInt64(0, BigInt.asIntN(64, v), true);
    return totalise(scratch.getFloat64(0, true));
}

function int(v: bigint): bigint {
    return v < I32_MIN ? I32_MIN : v > I32_MAX ? I32_MAX : v;
}

function numToInt(x: number): bigint {
    if (Number.isNaN(x)) {
        return 0n;
    }
    if (x >= 2147483647) {
        return I32_MAX;
    }
    if (x <= -2147483648) {
        return I32_MIN;
    }
    return BigInt(Math.trunc(x));
}

function f32Bits(x: number): number {
    const v = Math.fround(x);
    if (!Number.isFinite(v) || Object.is(v, -0)) {
        return 0;
    }
    scratch.setFloat32(0, v, true);
    return scratch.getUint32(0, true);
}

function f32Value(bits: number): number {
    scratch.setUint32(0, bits, true);
    return scratch.getFloat32(0, true);
}

function load(f: Field, words: readonly number[], at: number): bigint[] {
    const word = (i: number) => words[at + i] ?? 0;
    switch (f.elem) {
        case 1:
            return [BigInt(word(0) | 0)];
        case 2:
            return [ofNum(f32Value(word(0)))];
        case 3:
            return [word(0) === 0 ? 0n : 1n];
        case 4:
            return [word(0) === 0xffffffff ? -1n : BigInt(word(0))];
        default:
            return [0, 1, 2].map((i) => ofNum(f32Value(word(i))));
    }
}

function store(f: Field, words: number[], at: number, vals: readonly bigint[]): void {
    const val = (i: number) => vals[i] ?? 0n;
    switch (f.elem) {
        case 1:
            words[at] = Number(int(val(0))) >>> 0;
            break;
        case 2:
            words[at] = f32Bits(num(val(0)));
            break;
        case 3:
            words[at] = val(0) === 0n ? 0 : 1;
            break;
        case 4:
            words[at] = val(0) >= 0n && val(0) <= 0xffffffffn ? Number(val(0)) : 0xffffffff;
            break;
        default:
            for (let i = 0; i < 3; i++) {
                words[at + i] = f32Bits(num(val(i)));
            }
    }
}

// Each call by id: its stack arguments, the values it returns and, for a call that hands back a
// list, the list's element width (crates/script/src/api.rs).
const CALLS: Readonly<Record<number, readonly [number, number, number]>> = {
    1: [0, 1, 0],
    10: [2, 1, 0],
    11: [3, 0, 0],
    12: [3, 0, 0],
    13: [4, 0, 0],
    14: [2, 1, 1],
    15: [2, 1, 0],
    16: [3, 1, 0],
    17: [3, 1, 0],
    18: [2, 1, 0],
    19: [2, 0, 0],
    20: [3, 1, 0],
    21: [2, 1, 0],
    22: [3, 0, 0],
    23: [6, 0, 0],
    24: [1, 1, 1],
    25: [1, 1, 0],
    26: [4, 1, 0],
    27: [2, 0, 0],
    28: [2, 1, 0],
    29: [2, 1, 0],
    30: [1, 1, 3],
    31: [5, 0, 0],
    32: [1, 3, 0],
    33: [3, 1, 0],
    34: [3, 1, 0],
    35: [0, 1, 0],
    36: [0, 1, 0],
    37: [4, 0, 0],
    38: [5, 0, 0],
    39: [4, 0, 0],
    40: [5, 0, 0],
    41: [4, 0, 0],
    42: [5, 0, 0],
    43: [4, 0, 0],
    44: [1, 1, 0],
    45: [1, 1, 0],
    46: [1, 1, 0],
    47: [2, 1, 0],
    48: [1, 1, 0],
    49: [3, 3, 0],
    50: [6, 1, 0],
    51: [7, 3, 0],
    52: [6, 3, 0],
    53: [6, 3, 0],
    54: [4, 3, 0],
    55: [3, 1, 0],
    56: [1, 1, 1],
    57: [1, 1, 0],
    58: [0, 1, 0],
    59: [3, 1, 0],
    60: [1, 1, 0],
    61: [1, 1, 0],
    62: [1, 1, 0],
    63: [1, 1, 0],
    64: [1, 1, 0],
    65: [1, 1, 0],
    66: [2, 1, 0],
    67: [2, 1, 0],
    68: [3, 1, 0],
};

interface Call {
    readonly id: number;
    readonly args: readonly bigint[];
}

interface Host {
    step: number;
    block: number[];
    // What a game would hand back for a call, by id: a list's items or the values it returns.
    readonly answers: ReadonlyMap<number, readonly bigint[]>;
    readonly calls: Call[];
    readonly values: number[];
}

const vec = (args: readonly bigint[], at: number) => [0, 1, 2].map((i) => num(args[at + i] ?? 0n));
const length = (v: readonly number[]) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));

// The pure calls, as the API declares them.
function pure(id: number, args: readonly bigint[]): bigint[] | null {
    const a = (i: number) => num(args[i] ?? 0n);
    const [p, q] = [vec(args, 0), vec(args, 3)];
    const each = (f: (x: number, i: number) => number) => p.map((x, i) => ofNum(f(x, i)));
    switch (id) {
        case 49:
            return p.map(ofNum);
        case 50:
            return [ofNum(length(p.map((x, i) => x - (q[i] ?? 0))))];
        case 51:
            return each((x, i) => x + ((q[i] ?? 0) - x) * a(6));
        case 52:
            return each((x, i) => x + (q[i] ?? 0));
        case 53:
            return each((x, i) => x - (q[i] ?? 0));
        case 54:
            return each((x) => x * a(3));
        case 55:
            return [ofNum(length(p))];
        case 58:
            return [ofNum(1 / 60)];
        case 61:
            return [ofNum(Math.sin(a(0)))];
        case 62:
            return [ofNum(Math.cos(a(0)))];
        case 63:
            return [ofNum(Math.sqrt(Math.max(a(0), 0)))];
        case 64:
            return [ofNum(Math.abs(a(0)))];
        case 65:
            return [ofNum(Math.floor(a(0)))];
        case 66:
            return [ofNum(Math.min(a(0), a(1)))];
        case 67:
            return [ofNum(Math.max(a(0), a(1)))];
        case 68:
            return [ofNum(Math.min(Math.max(a(0), a(1)), a(2)))];
        default:
            return null;
    }
}

interface Temp {
    readonly width: number;
    readonly items: readonly bigint[];
}

// Runs the function at `entry` with `args` in its first locals, and returns what it returns.
function exec(m: Decoded, p: Prologue, host: Host, entry: number, args: bigint[]): bigint {
    const width = m.locals;
    const locals: bigint[] = Array.from({ length: width }, (_, i) => args[i] ?? 0n);
    const stack: bigint[] = [];
    const frames: number[] = [];
    const temps: Temp[] = [];
    const pop = () => {
        const v = stack.pop();
        if (v === undefined) {
            throw new Error("stack underflow");
        }
        return v;
    };
    const take = (n: number) => {
        if (stack.length < n) {
            throw new Error("stack underflow");
        }
        return stack.splice(stack.length - n, n);
    };
    const field = (f: number) => {
        const d = p.fields[f];
        if (d === undefined) {
            throw new Error(`no field ${String(f)}`);
        }
        return d;
    };
    let at = entry;
    for (let budget = 0; ; budget++) {
        if (budget > 1_000_000) {
            throw new Error("the run didn't end");
        }
        const op = m.code[at];
        if (op === undefined) {
            throw new Error(`no op at ${String(at)}`);
        }
        at += 1;
        const [x = 0, y = 0] = op.args;
        const base = frames.length * width;
        switch (op.code) {
            case 1:
                stack.push(BigInt(x));
                break;
            case 22:
                stack.push(ofNum(x));
                break;
            case 2:
                pop();
                break;
            case 26: {
                const b = pop();
                const a = pop();
                stack.push(b, a);
                break;
            }
            case 3:
            case 4:
            case 5:
            case 6:
            case 7:
            case 29:
            case 31: {
                const b = pop();
                const a = pop();
                const r: Readonly<Record<number, () => bigint>> = {
                    3: () => int(a + b),
                    4: () => int(a - b),
                    5: () => int(a * b),
                    6: () => (a < b ? 1n : 0n),
                    7: () => (a === b ? 1n : 0n),
                    29: () => (b === 0n ? 0n : int(a % b)),
                    31: () => (a <= b ? 1n : 0n),
                };
                stack.push((r[op.code] ?? (() => 0n))());
                break;
            }
            case 32:
            case 33:
            case 34:
            case 35:
            case 51:
            case 37:
            case 38:
            case 39: {
                const b = num(pop());
                const a = num(pop());
                const r: Readonly<Record<number, () => bigint>> = {
                    32: () => ofNum(a + b),
                    33: () => ofNum(a - b),
                    34: () => ofNum(a * b),
                    35: () => ofNum(Math.abs(b) > 0 ? a / b : 0),
                    51: () => ofNum(Math.abs(b) > 0 ? a % b : 0),
                    37: () => (a < b ? 1n : 0n),
                    38: () => (a <= b ? 1n : 0n),
                    39: () => (Object.is(a, b) ? 1n : 0n),
                };
                stack.push((r[op.code] ?? (() => 0n))());
                break;
            }
            case 27:
                stack.push(pop() === 0n ? 1n : 0n);
                break;
            case 30:
                stack.push(int(-pop()));
                break;
            case 36:
                stack.push(ofNum(-num(pop())));
                break;
            case 40:
                stack.push(ofNum(Number(int(pop()))));
                break;
            case 41:
                stack.push(numToInt(num(pop())));
                break;
            case 42:
                stack.push(ofNum(p.params[x] ?? Number.NaN));
                break;
            case 43: {
                const f = field(x);
                stack.push(...load(f, host.block, f.offset));
                break;
            }
            case 44: {
                const f = field(x);
                store(f, host.block, f.offset, take(f.width));
                break;
            }
            case 47:
                stack.push(BigInt(host.block[field(x).offset] ?? 0));
                break;
            case 45:
            case 46:
            case 48: {
                const f = field(x);
                const len = host.block[f.offset] ?? 0;
                const vals = op.code === 45 ? [] : take(f.width);
                const index = op.code === 48 ? len : Number(pop());
                if (index < 0 || index >= f.cap) {
                    throw new Error("list overflow");
                }
                const word = f.offset + 1 + index * f.width;
                if (op.code === 45) {
                    stack.push(...load(f, host.block, word));
                } else {
                    store(f, host.block, word, vals);
                    if (index >= len) {
                        host.block[f.offset] = index + 1;
                    }
                }
                break;
            }
            case 49: {
                const t = temps[Number(pop())];
                if (t === undefined) {
                    throw new Error("no temp");
                }
                stack.push(BigInt(t.items.length / t.width));
                break;
            }
            case 50: {
                const index = Number(pop());
                const t = temps[Number(pop())];
                if (t === undefined || t.width !== x) {
                    throw new Error("bad temp");
                }
                if (index < 0 || (index + 1) * x > t.items.length) {
                    throw new Error("temp overflow");
                }
                stack.push(...t.items.slice(index * x, (index + 1) * x));
                break;
            }
            case 8: {
                const v = locals[base + x];
                if (v === undefined) {
                    throw new Error(`no local ${String(x)}`);
                }
                stack.push(v);
                break;
            }
            case 9:
                if (x >= width) {
                    throw new Error(`no local ${String(x)}`);
                }
                locals[base + x] = pop();
                break;
            case 10:
                at = x;
                break;
            case 11:
                if (pop() === 0n) {
                    at = x;
                }
                break;
            case 23:
                break;
            case 24: {
                if (frames.length >= 16) {
                    throw new Error("too deep");
                }
                const passed = take(y);
                locals.push(...Array.from({ length: width }, (_, i) => passed[i] ?? 0n));
                frames.push(at);
                at = x;
                break;
            }
            case 13: {
                const v = pop();
                const back = frames.pop();
                if (back === undefined) {
                    return v;
                }
                locals.length = base;
                stack.push(v);
                at = back;
                break;
            }
            case 12: {
                const shape = CALLS[x];
                if (shape === undefined) {
                    throw new Error(`no call ${String(x)}`);
                }
                const [n, rets, list] = shape;
                const passed = take(n);
                host.calls.push({ id: x, args: passed });
                if (x === 12) {
                    host.values.push(num(passed[2] ?? 0n));
                }
                const answer = host.answers.get(x);
                const value = pure(x, passed);
                if (list > 0) {
                    temps.push({ width: list, items: answer ?? [] });
                    stack.push(BigInt(temps.length - 1));
                } else if (x === 1) {
                    stack.push(BigInt(host.step));
                } else if (value !== null) {
                    stack.push(...value);
                } else {
                    const out = answer ?? [];
                    stack.push(...Array.from({ length: rets }, (_, i) => out[i] ?? 0n));
                }
                break;
            }
            default:
                throw new Error(`op ${String(op.code)} doesn't run in a function`);
        }
    }
}

// ---------- the modules ----------

interface Parts {
    readonly attach?: string;
    readonly params?: string;
    readonly needs?: string;
    readonly state?: string;
    readonly inputs?: string;
    readonly random?: string;
    readonly says?: string;
    readonly handlers: string;
}

function mech(p: Parts): string {
    return `import { mechanic, param, state, list, need } from "@wishbox/mechanics";

export default mechanic({
    name: "lowering",
    about: "One piece of the lowering",
    attach: "${p.attach ?? "instance"}",
    params: { ${p.params ?? ""} },
    needs: { out: need.stat({ owner: "game", access: ["set"] }), ${p.needs ?? ""} },
    state: { ${p.state ?? ""} },
    reads: [{ field: "position", of: "self" }, { field: "contacts", of: "self" }, { field: "grid", of: "self" }],
    inputs: [${p.inputs ?? ""}],
    moves: {},
    random: [${p.random ?? ""}],
    says: { ${p.says ?? ""} },

${p.handlers}
});
`;
}

const VALUE = `        function value(v: number): void {
            ctx.stat.set(self.needs.out, ctx.owner(self), v);
        }`;

function onStep(body: string, parts: Omit<Parts, "handlers"> = {}): string {
    return mech({ ...parts, handlers: `    onStep(ctx, self) {\n${VALUE}\n${body}\n    },` });
}

const SELF = 7n;

interface Module {
    readonly m: Decoded;
    readonly p: Prologue;
}

function build(text: string): Module {
    const out = compile(text, API_MAJOR);
    expect(out.diagnostics, text).toEqual([]);
    const m = decode(out.bytecode);
    expect(m.apiMajor).toBe(API_MAJOR);
    return { m, p: prologue(m) };
}

interface Run {
    readonly values: number[];
    readonly calls: Call[];
    readonly block: number[];
}

// Runs a handler kind (1 onInput, 2 onStep, 3 onSteer, 4 onContact) `steps` times on one block.
function run(
    mod: Module,
    options: {
        readonly kind?: number;
        readonly third?: bigint;
        readonly steps?: number;
        readonly answers?: ReadonlyMap<number, readonly bigint[]>;
    } = {},
): Run & { readonly returned: bigint[] } {
    const kind = options.kind ?? 2;
    const entry = mod.p.handlers.get(kind);
    if (entry === undefined) {
        throw new Error(`no handler ${String(kind)}`);
    }
    expect(mod.m.code[entry]?.code, "a handler starts at its Enter").toBe(23);
    const host: Host = {
        step: 0,
        block: Array.from({ length: mod.p.words }, () => 0),
        answers: options.answers ?? new Map(),
        calls: [],
        values: [],
    };
    const returned: bigint[] = [];
    for (let s = 0; s < (options.steps ?? 1); s++) {
        host.step = s;
        const args = options.third === undefined ? [SELF] : [SELF, options.third];
        returned.push(exec(mod.m, mod.p, host, entry, args));
    }
    return { values: host.values, calls: host.calls, block: host.block, returned };
}

function values(body: string, parts: Omit<Parts, "handlers"> = {}, steps = 1): number[] {
    return run(build(onStep(body, parts)), { steps }).values;
}

const STATE =
    "n: state.int(), x: state.num(), on: state.bool(), at: state.vec(), who: state.entity(), " +
    "ring: list.int(4), spots: list.vec(2), crowd: list.entity(3), seen: list.bool(2), " +
    "marks: list.num(2)";

// ---------- the tests ----------

describe("int arithmetic", () => {
    const cases: [string, string, number[]][] = [
        [
            "adds, subtracts and multiplies",
            "const a = 7; const b = -3; value(a + b); value(a - b); value(a * b);",
            [4, 10, -21],
        ],
        [
            "takes the remainder with the dividend's sign",
            "const a = -7; const b = 3; value(a % b); value(7 % -3); value(a % 7);",
            [-1, 1, 0],
        ],
        [
            "divides to a number",
            "const a = 7; const b = 2; value(a / b); value(-7 / 2);",
            [3.5, -3.5],
        ],
        [
            "divides by zero to zero",
            "const a = 7; const z = a - a; value(a / z); value(z / a);",
            [0, 0],
        ],
        [
            "saturates at the i32 range",
            "let a: int = 2147483647; a = a + 1; value(a === 2147483647 ? 1 : 0); let b: int = -2147483647; b = b - 5; value(b === -2147483648 ? 1 : 0); value(a * 2 - 2147483647); value(b * 3 + 2147483647);",
            [1, 1, 0, -1],
        ],
        ["negates", "const a = 5; value(-a); value(- -a); value(+a);", [-5, 5, 5]],
        [
            "applies compound assignments in order",
            "let a: int = 7; a *= 3; value(a); a -= 1; value(a); a %= 6; value(a); a += 4; value(a);",
            [21, 20, 2, 6],
        ],
        [
            "increments and decrements",
            "let a = 1; a++; ++a; value(a); a--; --a; --a; value(a);",
            [3, 0],
        ],
        [
            "keeps precedence and parentheses",
            "const a = 2; value(a + 3 * 4); value((a + 3) * 4); value(a - 3 - 4); value(a * 3 % 4);",
            [14, 20, -5, 2],
        ],
    ];
    for (const [what, body, want] of cases) {
        it(what, () => {
            expect(values(body)).toEqual(want);
        });
    }
});

describe("number arithmetic", () => {
    const cases: [string, string, number[]][] = [
        [
            "adds, subtracts, multiplies and divides",
            "const a = 1.5; const b = 0.25; value(a + b); value(a - b); value(a * b); value(a / b);",
            [1.75, 1.25, 0.375, 6],
        ],
        ["takes the remainder", "const a = 5.5; value(a % 2); value(-5.5 % 2);", [1.5, -1.5]],
        [
            "mixes ints into numbers",
            "const a = 3; const b = 0.5; value(a + b); value(b - a); value(a * b); value(b / a * 6);",
            [3.5, -2.5, 1.5, 1],
        ],
        [
            "divides by zero to zero",
            "const a = 2.5; const z = a - a; value(a / z); value(-a / z); value(a % z);",
            [0, 0, 0],
        ],
        [
            "clamps to 1e9 each way",
            "const a: number = 1e8; value(a * 100); value(-a * 100); value(a * 100 - 1e9 + 5); const i = 1e8; value(i * 100 - 1e9 > 0 ? 1 : 0);",
            [1e9, -1e9, 5, 1],
        ],
        ["reads negative zero as zero", "const a = 0.5; value(-(a - a)); value(-0);", [0, 0]],
        [
            "widens a variable that gets a number",
            "let n = 1; n = n + 0.5; value(n); let k = 2; k /= 4; value(k); let j = 3; j += 0.25; value(j);",
            [1.5, 0.5, 3.25],
        ],
        [
            "applies compound assignments",
            "let b = 1.5; b += 2; value(b); b -= 0.25; value(b); b *= 2; value(b); b /= 4; value(b); b %= 1; value(b);",
            [3.5, 3.25, 6.5, 1.625, 0.625],
        ],
        [
            "increments and decrements a number",
            "let b = 0.5; b++; value(b); b--; b--; value(b);",
            [1.5, -0.5],
        ],
        ["negates", "const b = 0.5; value(-b); value(+b);", [-0.5, 0.5]],
    ];
    for (const [what, body, want] of cases) {
        it(what, () => {
            expect(values(body)).toEqual(want);
        });
    }

    it("takes a power with a whole literal exponent", () => {
        expect(
            values(
                "const e = 3; const h = 1.5; value(e ** 0); value(e ** 1); value(e ** 2); value(e ** 4); value(h ** 2); value(h ** 0); value(2 ** 10);",
            ),
        ).toEqual([1, 3, 9, 81, 2.25, 1, 1024]);
    });

    it("keeps an int power an int, so it saturates", () => {
        expect(values("const e = 100000; let p: int = e ** 2; value(p); value(p + 1);")).toEqual([
            1e9, 1e9,
        ]);
        expect(values("const e = -2; value(e ** 3); value(e ** 16);")).toEqual([-8, 65536]);
    });
});

describe("comparisons", () => {
    const pairs: [number, number][] = [
        [1, 2],
        [2, 2],
        [3, 2],
    ];
    const ops: [string, (a: number, b: number) => boolean][] = [
        ["<", (a, b) => a < b],
        ["<=", (a, b) => a <= b],
        [">", (a, b) => a > b],
        [">=", (a, b) => a >= b],
        ["===", (a, b) => a === b],
        ["!==", (a, b) => a !== b],
        ["==", (a, b) => a === b],
        ["!=", (a, b) => a !== b],
    ];
    for (const [op, f] of ops) {
        it(`${op} on ints, numbers and both`, () => {
            const lines: string[] = [];
            const want: number[] = [];
            for (const [a, b] of pairs) {
                for (const [l, r] of [
                    [String(a), String(b)],
                    [`${String(a)}.5`, `${String(b)}.5`],
                    [String(a), `${String(b)}.0 + 0.5 - 0.5`],
                    [`${String(a)}.5 - 0.5`, String(b)],
                ] as const) {
                    lines.push(`{ let a = ${l}; let b = ${r}; value(a ${op} b ? 1 : 0); }`);
                    want.push(f(a, b) ? 1 : 0);
                }
            }
            expect(values(lines.join("\n"))).toEqual(want);
        });
    }

    it("compares booleans and entities", () => {
        expect(
            values(
                `const t = self.state.n === 0; const f = self.state.n !== 0;
        value(t === f ? 1 : 0); value(t !== f ? 1 : 0); value(t === true ? 1 : 0);
        const me = self;
        value(me === self ? 1 : 0); value(me !== self ? 1 : 0);
        self.state.who = null;
        const none = self.state.who;
        value(none === null ? 1 : 0); value(none !== null ? 1 : 0); value(me === null ? 1 : 0);`,
                { state: STATE },
            ).map(Boolean),
        ).toEqual([false, true, true, true, false, true, false, false]);
    });
});

describe("logic", () => {
    it("&&, || and ! on booleans", () => {
        const lines: string[] = [];
        const want: number[] = [];
        for (const a of [true, false]) {
            for (const b of [true, false]) {
                lines.push(
                    `{ const a = ${String(a)}; const b = ${String(b)}; value(a && b ? 1 : 0); value(a || b ? 1 : 0); value(!a ? 1 : 0); value(!(a && !b) ? 1 : 0); }`,
                );
                want.push(a && b ? 1 : 0, a || b ? 1 : 0, !a ? 1 : 0, !(a && !b) ? 1 : 0);
            }
        }
        expect(values(lines.join("\n"))).toEqual(want);
    });

    it("stops at the first operand that decides", () => {
        const body = `function hit(v: number): boolean {
            value(v);
            return v > 1;
        }
        if (hit(0) && hit(1)) value(10);
        if (hit(2) || hit(3)) value(11);
        if (hit(4) && hit(5)) value(12);
        if (hit(0) || hit(6)) value(13);`;
        expect(values(body)).toEqual([0, 2, 11, 4, 5, 12, 0, 6, 13]);
    });

    it("keeps a boolean's value through && and ||", () => {
        expect(
            values(
                "let a = 3; const big = a > 2 && a < 5; const odd = a === 4 || a === 3; self.state.on = big && odd; value(self.state.on ? 1 : 0); value(big ? 1 : 0);",
                { state: STATE },
            ),
        ).toEqual([1, 1]);
    });

    it("reads a number, an int and an entity as a condition", () => {
        expect(
            values(
                `const h = 0.5; const z = h - h; const k = 2; self.state.who = null; const none = self.state.who;
        if (h) value(1);
        if (z) value(2);
        if (k) value(3);
        if (k - k) value(4);
        if (self) value(5);
        if (none) value(6);
        if (!h) value(7);
        if (!z) value(8);
        if (!none) value(9);
        value(h ? 10 : 11);`,
                { state: STATE },
            ),
        ).toEqual([1, 3, 5, 8, 9, 10]);
    });
});

describe("the conditional operator", () => {
    it("picks a branch and unifies its kinds", () => {
        expect(
            values(
                "const a = 3; value(a > 2 ? 7 : 9); value(a < 2 ? 7 : 9); value(a > 2 ? 1 : 0.5); value(a < 2 ? 1 : 0.5); value(a > 2 ? a > 5 ? 1 : 2 : 3);",
            ),
        ).toEqual([7, 9, 1, 0.5, 2]);
    });
});

describe("control flow", () => {
    it("if, else if and else", () => {
        const body = (n: number) =>
            `let n = ${String(n)};
        if (n > 5) {
            value(1);
        } else if (n > 2) {
            value(2);
        } else {
            value(3);
        }
        if (n === 4) value(4);
        value(9);`;
        expect(values(body(7))).toEqual([1, 9]);
        expect(values(body(4))).toEqual([2, 4, 9]);
        expect(values(body(1))).toEqual([3, 9]);
    });

    it("for with continue and break", () => {
        expect(
            values(`let n = 0;
        for (let i = 0; i < 10; i++) {
            if (i === 3) continue;
            if (i > 6) break;
            n += i;
        }
        value(n);`),
        ).toEqual([18]);
    });

    it("for with no condition, an outside counter and no increment", () => {
        expect(
            values(`let i = 0;
        for (;;) {
            if (i >= 4) break;
            i = i + 1;
        }
        value(i);
        let j = 0;
        for (i = 10; i > 7;) {
            i -= 1;
            j += 1;
        }
        value(i * 10 + j);`),
        ).toEqual([4, 73]);
    });

    it("while with continue and break", () => {
        expect(
            values(`let k = 0;
        let n = 0;
        while (k < 10) {
            k++;
            if (k % 2 === 0) continue;
            if (k > 7) break;
            n += k;
        }
        value(n);
        value(k);`),
        ).toEqual([16, 9]);
    });

    it("break and continue act on the innermost loop", () => {
        expect(
            values(`let n = 0;
        for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 3; j++) {
                if (j === 1) continue;
                if (j === 2) break;
                n += 10;
            }
            n += 1;
        }
        value(n);`),
        ).toEqual([33]);
    });

    it("returns early from a handler", () => {
        expect(values("value(1); if (self) return; value(2);")).toEqual([1]);
    });

    it("loops while a number is not zero", () => {
        expect(values("let x = 2.5; let n = 0; while (x) { x -= 0.5; n++; } value(n);")).toEqual([
            5,
        ]);
    });
});

describe("local functions", () => {
    it("pass every kind of argument and return every kind of value", () => {
        expect(
            values(`function sum(a: int, b: number, c: boolean): number {
            return a + b + (c ? 100 : 0);
        }
        function half(a: int): number {
            return a / 2;
        }
        function cut(a: number): int {
            return a;
        }
        function big(a: int): boolean {
            return a > 3;
        }
        value(sum(1, 0.5, true));
        value(sum(2, 0.25, false));
        value(half(5));
        value(cut(2.75));
        value(cut(-2.75));
        value(big(4) ? 1 : 0);
        value(big(3) ? 1 : 0);`),
        ).toEqual([101.5, 2.25, 2.5, 2, -2, 1, 0]);
    });

    it("recurse, return early and drop a void result", () => {
        expect(
            values(`function down(n: int): int {
            if (n <= 0) return 0;
            return down(n - 1) + 2;
        }
        function fib(n: int): int {
            if (n < 2) return n;
            return fib(n - 1) + fib(n - 2);
        }
        function say(n: int): void {
            if (n === 0) return;
            value(n);
        }
        say(0);
        say(4);
        value(down(5));
        value(fib(10));`),
        ).toEqual([4, 10, 55]);
    });

    it("keep their locals apart from the caller's", () => {
        expect(
            values(`function bump(a: int): int {
            let b = a + 1;
            b = b * 2;
            return b;
        }
        let b = 5;
        const c = bump(b);
        value(b);
        value(c);`),
        ).toEqual([5, 12]);
    });

    it("fault past sixteen frames deep", () => {
        const mod = build(
            onStep(
                `function down(n: int): int {
            if (n <= 0) return 0;
            return down(n - 1) + 1;
        }
        value(down(self.state.n));`,
                { state: "n: state.int()" },
            ),
        );
        expect(run(mod).values).toEqual([0]);
        expect(() => {
            const host: Host = {
                step: 0,
                block: [40],
                answers: new Map(),
                calls: [],
                values: [],
            };
            exec(mod.m, mod.p, host, mod.p.handlers.get(2) ?? 0, [SELF]);
        }).toThrow("too deep");
    });
});

describe("vectors", () => {
    it("reads each axis of a local, an expression, a param and a state field", () => {
        expect(
            values(
                `const v = ctx.vec.of(1, 2, 3);
        value(v.x); value(v.y); value(v.z);
        value(ctx.vec.of(4, 5, 6).x); value(ctx.vec.of(4, 5, 6).y); value(ctx.vec.of(4, 5, 6).z);
        const w = ctx.vec.of(7, 8, 9);
        value(w.x * 100 + w.y * 10 + w.z);
        self.state.at = ctx.vec.of(0.5, -1, 2);
        value(self.state.at.x); value(self.state.at.y); value(self.state.at.z);`,
                { state: STATE },
            ),
        ).toEqual([1, 2, 3, 4, 5, 6, 789, 0.5, -1, 2]);
    });

    it("computes with the vector calls", () => {
        expect(
            values(
                `const a = ctx.vec.of(1, 2, 2);
        const b = ctx.vec.of(4, 6, 2);
        value(ctx.vec.length(a));
        value(ctx.vec.distance(a, b));
        const s = ctx.vec.add(a, b); value(s.x * 100 + s.y * 10 + s.z);
        const d = ctx.vec.sub(b, a); value(d.x * 100 + d.y * 10 + d.z);
        const k = ctx.vec.scale(a, 3); value(k.x * 100 + k.y * 10 + k.z);
        const m = ctx.vec.lerp(a, b, 0.5); value(m.x * 100 + m.y * 10 + m.z);
        let w = a;
        w = ctx.vec.add(w, w);
        value(w.z);`,
            ),
        ).toEqual([3, 5, 584, 340, 366, 292, 4]);
    });

    it("compares vector axes and holds a vector unchanged in a variable", () => {
        expect(
            values(
                "const a = ctx.vec.of(1, 2, 3); const b = a; value(b.x === 1 ? 1 : 0); value(a.z > a.y ? 1 : 0);",
            ),
        ).toEqual([1, 1]);
    });
});

describe("maths and the step", () => {
    it("calls each maths function", () => {
        expect(
            values(
                `value(ctx.math.sqrt(16)); value(ctx.math.sqrt(-4)); value(ctx.math.abs(-2.5)); value(ctx.math.floor(-2.5));
        value(ctx.math.min(3, -1)); value(ctx.math.max(3, -1)); value(ctx.math.clamp(5, 0, 3)); value(ctx.math.clamp(-5, 0, 3));
        value(ctx.math.clamp(1.5, 0, 3)); value(ctx.math.sin(0)); value(ctx.math.cos(0));`,
            ),
        ).toEqual([4, 0, 2.5, -3, -1, 3, 3, 0, 1.5, 0, 1]);
    });

    it("reads the step and the step length", () => {
        const mod = build(onStep("value(ctx.step); value(ctx.dt * 60); value(ctx.step * 2 + 1);"));
        expect(run(mod, { steps: 3 }).values).toEqual([0, 1, 1, 1, 1, 3, 2, 1, 5]);
    });
});

describe("state", () => {
    it("keeps each kind of field from one step to the next", () => {
        const mod = build(
            onStep(
                `self.state.n = self.state.n + 1;
        self.state.x = self.state.x + 0.5;
        self.state.on = !self.state.on;
        self.state.at = ctx.vec.add(self.state.at, ctx.vec.of(1, 2, 3));
        if (self.state.who === null) self.state.who = self;
        value(self.state.n); value(self.state.x); value(self.state.on ? 1 : 0); value(self.state.at.z);`,
                {
                    state: "n: state.int(), x: state.num(), on: state.bool(), at: state.vec(), who: state.entity()",
                },
            ),
        );
        expect(run(mod, { steps: 3 }).values).toEqual([1, 0.5, 1, 3, 2, 1, 0, 6, 3, 1.5, 1, 9]);
    });

    it("stores a number as f32 and an int saturated", () => {
        expect(
            values(
                "self.state.x = 0.1; value(self.state.x); self.state.n = 2147483647; self.state.n = self.state.n + 1; value(self.state.n - 2147483000); self.state.x = 1e8 * 100; value(self.state.x);",
                { state: STATE },
            ),
        ).toEqual([Math.fround(0.1), 647, 1e9]);
    });

    it("lays the fields out in declaration order with their kinds and capacities", () => {
        const mod = build(onStep("", { state: STATE }));
        expect(mod.p.fields.map((f) => [f.elem, f.cap])).toEqual([
            [1, 0],
            [2, 0],
            [3, 0],
            [5, 0],
            [4, 0],
            [1, 4],
            [5, 2],
            [4, 3],
            [3, 2],
            [2, 2],
        ]);
    });

    it("compound assignments and increments on state fields", () => {
        expect(
            values(
                "self.state.n = 5; self.state.n += 3; self.state.n *= 2; self.state.n -= 1; self.state.n++; value(self.state.n); self.state.x = 1; self.state.x /= 4; self.state.x -= 1; self.state.x--; value(self.state.x);",
                { state: STATE },
            ),
        ).toEqual([16, -1.75]);
    });
});

describe("lists", () => {
    it("push, set, grow, length and for...of over each kind", () => {
        expect(
            values(
                `self.state.ring.push(1);
        self.state.ring.push(2);
        value(self.state.ring.length);
        self.state.ring[3] = 4;
        value(self.state.ring.length);
        let total = 0;
        for (const v of self.state.ring) total += v;
        value(total);
        value(self.state.ring[1] * 10 + self.state.ring[2]);
        self.state.ring[0] += 5;
        self.state.ring[1]++;
        value(self.state.ring[0] * 10 + self.state.ring[1]);
        self.state.spots.push(ctx.vec.of(1, 2, 3));
        self.state.spots[1] = ctx.vec.of(4, 5, 6);
        let s = 0;
        for (const p of self.state.spots) s = s + p.x + p.y * 10;
        value(s);
        value(self.state.spots[1].z);
        self.state.crowd.push(self);
        for (const e of self.state.crowd) if (e === self) value(77);
        self.state.seen[1] = true;
        value(self.state.seen[0] ? 1 : 0);
        value(self.state.seen[1] ? 1 : 0);
        self.state.marks.push(0.5);
        self.state.marks[0] = self.state.marks[0] * 3;
        value(self.state.marks[0]);`,
                { state: STATE },
            ),
        ).toEqual([2, 4, 7, 20, 63, 75, 6, 77, 0, 1, 1.5]);
    });

    it("faults on a write past the capacity", () => {
        const mod = build(
            onStep("for (let i = 0; i < 5; i++) self.state.ring.push(i);", { state: STATE }),
        );
        expect(() => run(mod)).toThrow("list overflow");
    });

    it("for...of over a list the API hands back, with its items and length", () => {
        const mod = build(
            onStep(
                `let n = 0;
        for (const other of ctx.contacts.on(self)) {
            n = n * 100 + other;
        }
        value(n);
        const touching = ctx.contacts.on(self);
        value(touching.length);
        if (touching.length > 1) value(touching[1]);
        for (const p of ctx.anchor.points(self.needs.spots)) value(p.y);
        const pts = ctx.anchor.points(self.needs.spots);
        value(pts.length);
        if (pts.length > 1) value(pts[1].z);`,
                { needs: "spots: need.anchor()," },
            ),
        );
        const answers = new Map<number, readonly bigint[]>([
            [56, [3n, 5n, 9n]],
            [30, [ofNum(1), ofNum(2), ofNum(3), ofNum(4), ofNum(5), ofNum(6)]],
        ]);
        expect(run(mod, { answers }).values).toEqual([30509, 3, 5, 2, 5, 2, 6]);
        expect(run(mod).values).toEqual([0, 0, 0]);
    });
});

describe("params", () => {
    it("reads each param's value", () => {
        expect(
            values(
                "value(self.params.speed); value(self.params.grip); value(self.params.speed * self.params.grip);",
                {
                    params: `speed: param.stops([1, 2.5, -3], 2.5, "How fast"),
        grip: param.range(-1, 1, -0.5, "How much grip")`,
                },
            ),
        ).toEqual([2.5, -0.5, -1.25]);
    });
});

// The ids and argument order of the API calls (crates/script/src/api.rs), with what the source
// passes them.
describe("calls into the API", () => {
    const N = ofNum;
    function calls(body: string, parts: Omit<Parts, "handlers"> = {}) {
        return run(build(onStep(body, parts)))
            .calls.filter((c) => c.id !== 12 && c.id !== 57)
            .map((c) => [c.id, ...c.args]);
    }

    it("movement commands take the body, then their vector and number", () => {
        expect(
            calls(`ctx.move.impulse(self, ctx.vec.of(1, 2, 3));
        ctx.move.channel(self, ctx.vec.of(1, 0, 0), 0.5);
        ctx.move.override(self, ctx.vec.of(0, 1, 0));
        ctx.move.towards(self, ctx.vec.of(2, 2, 0), 3);
        ctx.move.teleport(self, ctx.vec.of(0, 0, 1));
        ctx.move.tween(self, ctx.vec.of(5, 0, 0), 2);`).filter((c) => c[0] !== 49),
        ).toEqual([
            [37, SELF, N(1), N(2), N(3)],
            [38, SELF, N(1), N(0), N(0), N(0.5)],
            [39, SELF, N(0), N(1), N(0)],
            [40, SELF, N(2), N(2), N(0), N(3)],
            [41, SELF, N(0), N(0), N(1)],
            [42, SELF, N(5), N(0), N(0), N(2)],
        ]);
    });

    it("grid calls take an action, a cell and a direction", () => {
        const mod = build(
            mech({
                inputs: `"up"`,
                handlers: `    onInput(ctx, self, action) {
        const dir = ctx.grid.dirOf(action);
        const cell = ctx.grid.cellOf(self);
        if (ctx.grid.open(ctx.grid.step(cell, dir)) && !ctx.move.busy(self)) {
            ctx.move.moveCells(self, dir, 3, 2.5);
        }
    },`,
            }),
        );
        const answers = new Map<number, readonly bigint[]>([
            [45, [2n]],
            [46, [4100n]],
            [47, [4101n]],
            [48, [1n]],
        ]);
        expect(
            run(mod, { kind: 1, third: 3n, answers }).calls.map((c) => [c.id, ...c.args]),
        ).toEqual([
            [45, 3n],
            [46, SELF],
            [47, 4100n, 2n],
            [48, 4101n],
            [44, SELF],
            [43, SELF, 2n, 3n, N(2.5)],
        ]);
    });

    it("say takes its key, how many values it got and three values", () => {
        expect(
            calls(
                `ctx.say(self.text.hi); ctx.say(self.text.bye, 1, 2.5); ctx.say(self.text.bye, 1, 2, 3);`,
                {
                    says: `hi: "Hi", bye: "Bye"`,
                },
            ),
        ).toEqual([
            [31, 0n, 0n, N(0), N(0), N(0)],
            [31, 1n, 2n, N(1), N(2.5), N(0)],
            [31, 1n, 3n, N(1), N(2), N(3)],
        ]);
    });

    it("emit takes the need, how many values it got and four values", () => {
        expect(
            calls(
                `ctx.emit(self.needs.rang, { loud: 2, far: 1.5 }); ctx.emit(self.needs.rang, {});`,
                {
                    needs: `rang: need.event({ dir: "emit", payload: { loud: "int", far: "num" } }),`,
                },
            ),
        ).toEqual([
            [23, 1n, 2n, N(2), N(1.5), N(0), N(0)],
            [23, 1n, 0n, N(0), N(0), N(0), N(0)],
        ]);
    });

    it("need calls take the need's index in the header and a state's index in its machine", () => {
        const body = `const owner = ctx.owner(self);
        ctx.stat.change(self.needs.score, owner, 1);
        ctx.stat.move(self.needs.score, owner, owner, 2);
        value(ctx.stat.get(self.needs.score, owner));
        ctx.machine.set(self, self.needs.mood, "cross");
        if (ctx.machine.is(self, self.needs.mood, "calm")) value(1);
        ctx.slot.consume(self, self.needs.bag);
        ctx.remove(self.needs.coins, self);
        ctx.spawn(self.needs.coins, ctx.vec.of(1, 2, 0));
        ctx.tag.indexIn(self, self.needs.kinds);
        ctx.select(self, self.needs.pal);
        const held = self.needs.bag;
        ctx.slot.count(self, held);`;
        expect(
            calls(body, {
                needs: `score: need.stat({ owner: "player", access: ["read", "change", "move"] }),
        bag: need.slot({ access: ["read", "consume"] }),
        mood: need.machine({ states: ["calm", "cross"], access: ["read", "set"] }),
        coins: need.thing({ access: ["spawn", "remove"] }),
        kinds: need.tags({ most: 4 }),
        pal: need.selector({ returns: "instance" }),`,
            }).filter((c) => c[0] !== 49),
        ).toEqual([
            [11, 1n, 0n, N(1)],
            [13, 1n, 0n, 0n, N(2)],
            [10, 1n, 0n],
            [22, SELF, 3n, 1n],
            [20, SELF, 3n, 0n],
            [19, SELF, 2n],
            [27, 4n, SELF],
            [26, 4n, N(1), N(2), N(0)],
            [29, SELF, 5n],
            [28, SELF, 6n],
            [15, SELF, 2n],
        ]);
    });

    it("random calls take the stream's index in the header", () => {
        expect(
            calls("ctx.random.int(self.random.b, 0, 9); ctx.random.num(self.random.a);", {
                random: `"a", "b"`,
            }),
        ).toEqual([
            [59, 1n, 0n, 9n],
            [60, 0n],
        ]);
    });

    it("onSteer returns the steering its call made", () => {
        const mod = build(
            mech({
                state: "n: state.int()",
                handlers: `    onSteer(ctx, self) {
        self.state.n = self.state.n + 1;
        if (self.state.n === 1) return ctx.steer.hold();
        if (self.state.n === 2) return ctx.steer.towards(ctx.vec.of(1, 2, 3));
        if (self.state.n === 3) return ctx.steer.away(ctx.vec.of(4, 5, 6));
        return ctx.steer.none();
    },`,
            }),
        );
        const answers = new Map<number, readonly bigint[]>([
            [33, [33n]],
            [34, [34n]],
            [35, [35n]],
            [36, [36n]],
        ]);
        const out = run(mod, { kind: 3, steps: 4, answers });
        expect(out.returned).toEqual([35n, 33n, 34n, 36n]);
        expect(out.calls.filter((c) => c.id === 33 || c.id === 34).map((c) => c.args)).toEqual([
            [N(1), N(2), N(3)],
            [N(4), N(5), N(6)],
        ]);
    });

    // modules-and-blocks.md 4.1: onContact(ctx, self, contacts) is called once per instance
    // with every body touching it, and onEvent(ctx, self, events) runs in the module pass.
    it("compiles onEvent and onContact with the arguments of modules-and-blocks.md 4.1", () => {
        const mod = build(
            mech({
                needs: `rang: need.event({ dir: "on" }),`,
                handlers: `    onContact(ctx, self, contacts) {
${VALUE}
        value(contacts.length);
        for (const other of contacts) {
            if (other !== self) value(1);
        }
    },
    onEvent(ctx, self, events) {},
    onStep(ctx, self) {},
    onInput(ctx, self, action) {},
    onSteer(ctx, self) { return ctx.steer.none(); },`,
            }),
        );
        expect(mod.p.handlers.size, "one entry for each of the five handlers").toBe(5);
        const targets = new Set(mod.p.handlers.values());
        expect(targets.size, "each handler has its own entry").toBe(5);
        for (const target of targets) {
            expect(mod.m.code[target]?.code).toBe(23);
        }
        expect(mod.m.code[mod.p.handlers.get(4) ?? 0]?.args, "self and the contacts").toEqual([2]);
    });
});

describe("the prologue", () => {
    it("declares the attachment, each handler at its Enter and every header list", () => {
        const mod = build(
            mech({
                attach: "game",
                inputs: `"jump", "left", "use"`,
                random: `"luck", "fate"`,
                says: `hi: "Hi", bye: "Bye", hey: "Hey"`,
                params: `speed: param.stops([1, 2], 2, "Speed"), grip: param.range(0, 1, 0.25, "Grip")`,
                needs: `bag: need.slot({ access: ["put", "consume"] }),
        mind: need.machine({ states: ["a"], access: ["read", "set"] }),
        rang: need.event({ dir: "on" }),
        pal: need.selector({ returns: "instance", access: ["move"] }),
        spots: need.anchor(),`,
                handlers: `    onContact(ctx, self, other) {},
    onStep(ctx, self) {},
    onInput(ctx, self, action) {},
    onSteer(ctx, self) { return ctx.steer.none(); },`,
            }),
        );
        const p = mod.p;
        expect(p.attach).toBe(0);
        expect([...p.handlers.keys()].sort()).toEqual([1, 2, 3, 4]);
        for (const target of p.handlers.values()) {
            expect(mod.m.code[target]?.code).toBe(23);
        }
        expect(mod.m.code[p.handlers.get(1) ?? 0]?.args).toEqual([2]);
        expect(mod.m.code[p.handlers.get(2) ?? 0]?.args).toEqual([1]);
        expect(mod.m.code[p.handlers.get(3) ?? 0]?.args).toEqual([1]);
        expect(mod.m.code[p.handlers.get(4) ?? 0]?.args).toEqual([2]);
        expect(p.inputs).toEqual([5, 1, 6]);
        expect(p.params).toEqual([2, 0.25]);
        expect(p.needs).toEqual([
            [1, 0b0100],
            [2, 0b1010],
            [3, 0b11],
            [4, 0b01],
            [6, 0b10],
            [8, 0b1],
        ]);
        expect(p.random).toHaveLength(2);
        expect(new Set(p.random).size).toBe(2);
        expect(p.says).toHaveLength(3);
        expect(new Set(p.says).size).toBe(3);
        const instance = build(mech({ handlers: "" }));
        expect(instance.p.attach).toBe(1);
        expect(instance.p.handlers.size).toBe(0);
    });

    it("keys a stream and a say by name, the same in every module", () => {
        const a = build(mech({ random: `"luck"`, says: `hi: "Hi"`, handlers: "" })).p;
        const b = build(
            mech({ random: `"x", "luck"`, says: `yo: "Yo", hi: "Hello"`, handlers: "" }),
        ).p;
        expect(b.random[1]).toBe(a.random[0]);
        expect(b.says[1]).toBe(a.says[0]);
        expect(b.random[0]).not.toBe(a.random[0]);
        expect(b.says[0]).not.toBe(a.says[0]);
    });

    it("gives the module enough locals for its deepest function", () => {
        const mod = build(
            onStep(`let a = 1; let b = 2; let c = 3; let d = ctx.vec.of(1, 2, 3);
        value(a + b + c + d.z);`),
        );
        expect(mod.m.locals).toBeGreaterThanOrEqual(1 + 3 + 3);
        expect(run(mod).values).toEqual([9]);
    });
});
