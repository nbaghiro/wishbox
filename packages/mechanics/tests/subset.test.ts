// The subset of build-plan.md 3.5, construct by construct: each piece of the Types, State,
// Control flow and Needs rows compiles to bytecode with no diagnostics, and each thing the
// subset leaves out, or a header field that isn't a literal of its shape, gets a diagnostic on
// its line and no bytecode.

import { describe, expect, it } from "vitest";
import { API_MAJOR, compile } from "../src/index.ts";

interface Parts {
    readonly attach?: string;
    readonly params?: string;
    readonly needs?: string;
    readonly state?: string;
    readonly inputs?: string;
    readonly random?: string;
    readonly says?: string;
    readonly reads?: string;
    readonly handlers: string;
}

function mech(p: Parts): string {
    return `import { mechanic, param, state, list, need } from "@wishbox/mechanics";

export default mechanic({
    name: "subset",
    about: "One piece of the subset",
    attach: "${p.attach ?? "instance"}",
    params: { ${p.params ?? ""} },
    needs: { ${p.needs ?? ""} },
    state: { ${p.state ?? ""} },
    reads: [${p.reads ?? `{ field: "position", of: "self" }`}],
    inputs: [${p.inputs ?? ""}],
    moves: {},
    random: [${p.random ?? ""}],
    says: { ${p.says ?? ""} },

${p.handlers}
});
`;
}

function step(body: string, parts: Omit<Parts, "handlers"> = {}): string {
    return mech({ ...parts, handlers: `    onStep(ctx, self) {\n${body}\n    },` });
}

function accepts(text: string): void {
    const out = compile(text, API_MAJOR);
    expect(out.diagnostics, text).toEqual([]);
    expect(out.bytecode.length).toBeGreaterThan(0);
}

// The line of the first source line containing `marker`, counted from 1.
function lineOf(text: string, marker: string): number {
    return text.split("\n").findIndex((l) => l.includes(marker)) + 1;
}

function refuses(text: string, marker?: string): void {
    const out = compile(text, API_MAJOR);
    expect(out.diagnostics.length, text).toBeGreaterThan(0);
    expect(out.bytecode.length).toBe(0);
    for (const d of out.diagnostics) {
        expect(d.message.trim().length, text).toBeGreaterThan(0);
    }
    if (marker !== undefined) {
        expect(
            out.diagnostics.map((d) => d.line),
            text,
        ).toContain(lineOf(text, marker));
    }
}

const STATE =
    "n: state.int(), x: state.num(), on: state.bool(), at: state.vec(), who: state.entity(), " +
    "ring: list.int(4), spots: list.vec(2), crowd: list.entity(3), seen: list.bool(2), " +
    "marks: list.num(2)";

describe("the subset compiles", () => {
    it("if, for, while, break, continue and return", () => {
        accepts(
            step(
                `        let n: int = 0;
        for (let i = 0; i < 10; i++) {
            if (i === 3) continue;
            if (i > 6) break;
            n += i;
        }
        let k = 5;
        while (k > 0) {
            k--;
            n -= 1;
            if (n < -100) return;
        }
        if (n >= 2) {
            self.state.n = n;
        } else if (n <= -2) {
            self.state.n = -n;
        } else {
            self.state.n = 0;
        }`,
                { state: STATE },
            ),
        );
    });

    it("int and number arithmetic, comparisons and conversions", () => {
        accepts(
            step(
                `        let a: int = 7;
        a *= 3;
        a /= 2;
        a %= 5;
        a = a - 1;
        ++a;
        --a;
        let b = 1.5;
        b += a;
        b -= 0.25;
        b *= 2;
        b /= 3;
        b %= 4;
        b = -b + 2 ** 3 - a ** 2;
        self.state.x = b / a + a / 2;
        self.state.n = a;
        self.state.on = !(a === 2) || (b !== 3 && b > a);
        self.state.on = self.state.n != 1 || self.state.x == 2;
        self.state.x = a > 1 ? b : a;
        self.state.n = self.state.on ? a : 0;`,
                { state: STATE },
            ),
        );
    });

    it("state of every kind, read and written", () => {
        accepts(
            step(
                `        self.state.n = self.state.n + 1;
        self.state.x = self.state.x * 0.5;
        self.state.on = !self.state.on;
        self.state.at = ctx.vec.add(self.state.at, ctx.vec.of(1, 0, 0));
        self.state.x = self.state.at.x + self.state.at.y - self.state.at.z;
        if (self.state.who === null) {
            self.state.who = self;
        }
        const who = self.state.who;
        if (who !== null) {
            self.state.at = ctx.pos(who);
        }`,
                { state: STATE },
            ),
        );
    });

    it("lists: push, items, length and for...of", () => {
        accepts(
            step(
                `        if (self.state.ring.length < 4) self.state.ring.push(self.state.n);
        self.state.ring[0] = self.state.ring[1] + 2;
        self.state.spots[0] = ctx.pos(self);
        self.state.spots.push(ctx.vec.of(0, 1, 0));
        self.state.crowd.push(self);
        self.state.seen[1] = true;
        self.state.marks[0] = 0.5;
        let total = 0;
        for (const v of self.state.ring) {
            total += v;
        }
        for (const p of self.state.spots) {
            total = total + p.x;
        }
        for (const e of self.state.crowd) {
            if (e === self) total = total + 1;
        }
        for (const other of ctx.contacts.on(self)) {
            self.state.at = ctx.pos(other);
        }
        const touching = ctx.contacts.on(self);
        self.state.n = touching.length + self.state.crowd.length;
        if (touching.length > 0) {
            self.state.who = touching[0];
        }
        self.state.x = total;`,
                {
                    state: STATE,
                    reads: `{ field: "position", of: "self" }, { field: "contacts", of: "self" }`,
                },
            ),
        );
    });

    it("local functions, recursion and early returns", () => {
        accepts(
            step(
                `        function twice(v: number): number {
            return v * 2;
        }
        function down(n: int): int {
            if (n <= 0) return 0;
            return down(n - 1) + 1;
        }
        function far(d: number): boolean {
            return d > 3;
        }
        function mark(n: int): void {
            if (n === 0) return;
            ctx.move.impulse(self, ctx.vec.of(0, n, 0));
        }
        mark(self.state.n);
        self.state.x = twice(self.state.x) + down(3);
        self.state.on = far(ctx.vec.distance(ctx.pos(self), ctx.vec.of(0, 0, 0)));`,
                { state: STATE },
            ),
        );
    });

    it("every need kind through its calls", () => {
        accepts(
            step(
                `        const owner = ctx.owner(self);
        const score = self.needs.score;
        ctx.stat.change(score, owner, 1);
        ctx.stat.set(score, owner, ctx.stat.get(score, owner) + 1);
        ctx.stat.move(score, owner, owner, 2);
        if (ctx.slot.count(self, self.needs.bag) > 0 && ctx.slot.has(self, self.needs.bag, self)) {
            const item = ctx.slot.take(self, self.needs.bag);
            if (item !== null) ctx.slot.put(self, self.needs.bag, item);
            ctx.slot.consume(self, self.needs.bag);
        }
        for (const item of ctx.slot.items(self, self.needs.bag)) {
            ctx.remove(self.needs.coins, item);
        }
        if (ctx.machine.is(self, self.needs.mood, "calm") && ctx.machine.timeIn(self, self.needs.mood) > 2) {
            ctx.machine.set(self, self.needs.mood, "cross");
        }
        ctx.emit(self.needs.rang, { loud: 2, far: 1.5 });
        ctx.emit(self.needs.rang, {});
        const coin = ctx.spawn(self.needs.coins, ctx.vec.of(1, 2, 0));
        if (coin !== null && ctx.thing.count(self.needs.coins) > 3) ctx.remove(self.needs.coins, coin);
        for (const c of ctx.thing.all(self.needs.coins)) {
            ctx.move.teleport(c, ctx.vec.of(0, 0, 0));
        }
        const near = ctx.select(self, self.needs.pal);
        if (near !== null) ctx.move.towards(near, ctx.pos(self), 2);
        self.state.n = ctx.tag.indexIn(self, self.needs.kinds);
        for (const p of ctx.anchor.points(self.needs.spots)) {
            self.state.at = p;
        }
        ctx.say(self.text.hello);
        ctx.say(self.text.hello, 1, 2, 3);`,
                {
                    state: STATE,
                    needs: `score: need.stat({ owner: "player", access: ["read", "change", "set", "move"], sign: "any", most: 9 }),
        bag: need.slot({ access: ["read", "put", "take", "consume"] }),
        mood: need.machine({ states: ["calm", "cross"], access: ["read", "set"] }),
        rang: need.event({ dir: "emit", payload: { loud: "int", far: "num" } }),
        coins: need.thing({ access: ["read", "spawn", "remove"], limit: 5 }),
        pal: need.selector({ returns: "instance", most: 1, access: ["read", "move"] }),
        kinds: need.tags({ most: 4 }),
        spots: need.anchor(),`,
                    says: `hello: "Hello there"`,
                },
            ),
        );
    });

    it("movement, grid, vectors, maths, random and the step", () => {
        accepts(
            step(
                `        const here = ctx.pos(self);
        ctx.move.channel(self, ctx.vec.scale(here, 2), 0.5);
        ctx.move.override(self, ctx.vec.sub(here, ctx.vec.of(1, 1, 1)));
        ctx.move.tween(self, ctx.vec.lerp(here, ctx.vec.of(3, 0, 0), 0.5), 1);
        self.state.x =
            ctx.math.sin(ctx.step * ctx.dt) + ctx.math.cos(1) + ctx.math.sqrt(4) +
            ctx.math.abs(-1) + ctx.math.floor(2.5) + ctx.math.min(1, 2) + ctx.math.max(1, 2) +
            ctx.math.clamp(5, 0, 3) + ctx.vec.length(here) + ctx.random.num(self.random.luck);
        self.state.n = ctx.random.int(self.random.luck, 0, 3) + ctx.step;`,
                { state: STATE, random: `"luck"` },
            ),
        );
    });

    it("every handler, with its arguments", () => {
        accepts(
            mech({
                inputs: `"left", "jump"`,
                state: STATE,
                needs: `rang: need.event({ dir: "on" }),`,
                reads: `{ field: "position", of: "self" }, { field: "grid", of: "self" }`,
                handlers: `    onInput(ctx, self, action) {
        const dir = ctx.grid.dirOf(action);
        const cell = ctx.grid.cellOf(self);
        if (!ctx.move.busy(self) && ctx.grid.open(ctx.grid.step(cell, dir))) {
            ctx.move.moveCells(self, dir, 1, 4);
        }
    },

    onStep(ctx, self) {
        self.state.n = self.state.n + 1;
    },

    onSteer(ctx, self) {
        if (self.state.on) return ctx.steer.away(ctx.vec.of(0, 0, 0));
        if (self.state.n > 3) return ctx.steer.hold();
        if (self.state.n > 1) return ctx.steer.towards(ctx.pos(self));
        return ctx.steer.none();
    },

    onContact(ctx, self, contacts) {
        for (const other of contacts) {
            if (other !== self) self.state.who = other;
        }
    },

    onEvent(ctx, self, events) {
        self.state.n = self.state.n + 1;
    },`,
            }),
        );
    });

    it("params as stops and ranges, on a module on the game", () => {
        accepts(
            step(`        self.state.x = self.params.speed * self.params.grip;`, {
                attach: "game",
                state: "x: state.num()",
                params: `speed: param.stops([1, 2.5, -3], 2.5, "How fast"),
        grip: param.range(0, 1, 0.5, "How much grip")`,
            }),
        );
    });

    it("an empty module with no handlers", () => {
        accepts(mech({ handlers: "" }));
    });
});

describe("the subset refuses", () => {
    const refusals: [string, string, string][] = [
        ["a class", "class Box {}", "class Box"],
        ["a string variable", `const word = "hi";`, "const word"],
        ["an object variable", "const o = { a: 1 };", "const o"],
        ["a destructured variable", "const [a] = [1];", "const [a]"],
        ["a while loop with a labelled break", "outer: while (true) { break outer; }", "outer:"],
        ["a do loop", "do { self.state.n = 1; } while (false);", "do {"],
        ["a switch", "switch (self.state.n) { case 1: break; }", "switch"],
        ["a list assigned whole", "self.state.ring = self.state.ring;", "self.state.ring ="],
        ["a param written", "self.params.speed = 2;", "self.params.speed ="],
        ["a for...in loop", "for (const k in self.state) { self.state.n = 1; }", "for (const k"],
        ["a typeof", `if (typeof self === "number") self.state.n = 1;`, "typeof"],
        ["an arrow stored in a const", "const f = () => 1;", "const f"],
        ["a function with a default", "function f(a: int = 1): int { return a; }", "function f"],
        ["a function with a string param", "function f(a: string): void { return; }", "function f"],
        ["a new", "const d = new Array(3);", "new Array"],
        ["a template string", "const t = `${self.state.n}`;", "const t"],
        ["a delete", "delete self.state.n;", "delete"],
        ["a spread", "ctx.say(self.text.hi, ...[1, 2]);", "..."],
        ["a list read whole", "const all = self.state.ring;", "const all"],
        ["a need in a let", "let s = self.needs.score;", "let s"],
        ["a power with a variable exponent", "self.state.x = 2 ** self.state.n;", "2 **"],
        [
            "a payload with five values",
            "ctx.emit(self.needs.rang, { a: 1, b: 2, c: 3, d: 4, e: 5 });",
            "ctx.emit",
        ],
        ["a push of two items", "self.state.ring.push(1, 2);", "push(1, 2)"],
        ["a call of something not an API", "self.state.ring[0].toString();", "toString"],
        ["a comma expression", "self.state.n = (1, 2);", "(1, 2)"],
        ["a bitwise operator", "self.state.n = self.state.n | 1;", "| 1"],
        ["a null written to an int", "self.state.n = null;", "= null"],
        ["a string comparison", `if (self.text.hi === "x") self.state.n = 1;`, `=== "x"`],
    ];
    for (const [what, line, marker] of refusals) {
        it(what, () => {
            refuses(
                step(`        ${line}`, {
                    state: STATE,
                    params: `speed: param.stops([1, 2], 1, "How fast")`,
                    needs: `score: need.stat({ owner: "game", access: ["read"] }),
        rang: need.event({ dir: "emit" }),`,
                    says: `hi: "Hi"`,
                }),
                marker,
            );
        });
    }

    const headers: [string, Parts][] = [
        ["an unknown attachment", { attach: "world", handlers: "" }],
        ["a list with no room", { state: "ring: list.int(0)", handlers: "" }],
        ["a list past its cap", { state: "ring: list.int(2000)", handlers: "" }],
        ["a state field that isn't a declaration", { state: "n: 3", handlers: "" }],
        ["a param that isn't a declaration", { params: "speed: 3", handlers: "" }],
        [
            "stops that aren't numbers",
            { params: `speed: param.stops(["a"], 1, "x")`, handlers: "" },
        ],
        ["a need that isn't a declaration", { needs: "score: 1", handlers: "" }],
        [
            "a need with an access its kind doesn't have",
            { needs: `score: need.stat({ owner: "game", access: ["fly"] })`, handlers: "" },
        ],
        ["an input that isn't a pad action", { inputs: `"fly"`, handlers: "" }],
        ["a random stream that isn't a string", { random: "1", handlers: "" }],
        ["a say that isn't a string", { says: "hi: 3", handlers: "" }],
        ["a handler with no body", { handlers: "    onStep(ctx, self);" }],
        ["a handler the API doesn't have", { handlers: "    onLate(ctx, self) {}," }],
        ["an extra header field", { handlers: "    extra: 3," }],
    ];
    for (const [what, parts] of headers) {
        it(what, () => {
            refuses(mech(parts));
        });
    }

    it("a module that isn't one default mechanic", () => {
        refuses(`import { mechanic } from "@wishbox/mechanics";\nexport const x = 1;\n`);
        refuses(`export default 3;\n`);
        refuses(mech({ handlers: "" }).replace("export default mechanic(", "export default ("));
    });
});

// build-plan.md 3.5, Kernel reads. crates/script/tests/spike.rs checks that a read the header
// doesn't list is refused.
describe("declared reads", () => {
    it("lets a module with no kernel reads declare none", () => {
        accepts(
            step("        self.state.at = ctx.vec.add(ctx.vec.of(1, 0, 0), self.state.at);", {
                state: STATE,
                reads: "",
            }),
        );
    });
});

// Each line that leaves the subset gets its own diagnostic, so a repair can fix them all at once.
describe("the subset check reports every line that leaves it", () => {
    const constructs: [string, string][] = [
        ["any", "{ const a: any = 1; self.state.n = a; }"],
        ["an as assertion", "{ const a = 1 as number; self.state.n = a; }"],
        ["an angle-bracket assertion", "{ const a = <number>1; self.state.n = a; }"],
        ["eval", "{ const f = eval; }"],
        ["Math", "{ const m = Math; }"],
        ["arguments", "{ const a = arguments; }"],
        ["a constructor property", "{ const c = self.state.ring.constructor; }"],
        ["a prototype property", "{ const c = self.state.ring.prototype; }"],
        ["an arrow function", "{ const f = (): int => 1; }"],
        ["a function expression", "{ const f = function (): int { return 1; }; }"],
        ["a try", "try { self.state.n = 1; } catch { self.state.n = 2; }"],
        ["a throw", "if (self.state.n > 9) { throw 1; }"],
        ["a new", "{ const d = new Array<number>(); }"],
        ["this", "{ const t = this; }"],
        ["a delete", "{ delete self.state.who; }"],
        ["a debugger statement", "debugger;"],
        ["a regular expression", "{ const r = /a/; }"],
        ["a template string", "{ const s = `a${String(self.state.n)}`; }"],
        ["a tagged template", "{ const s = String`a`; }"],
        ["a variable power", "self.state.x = 2 ** self.state.n;"],
        ["a fractional power", "self.state.x = self.state.x ** 0.5;"],
        ["a power past 16", "self.state.x = self.state.x ** 17;"],
        ["an async function", "{ async function g(): Promise<void> { return; } }"],
        ["a generator", "{ function* g(): Iterator<number> { yield 1; } }"],
    ];
    for (const [what, line] of constructs) {
        it(what, () => {
            const text = step(`        ${line}\n        self.state.n = 3;\n        ${line}`, {
                state: STATE,
            });
            const first = lineOf(text, line);
            const out = compile(text, API_MAJOR);
            expect(out.bytecode.length).toBe(0);
            const lines = out.diagnostics.map((d) => d.line);
            expect(lines, text).toContain(first);
            expect(lines, text).toContain(first + 2);
            expect(lines, text).not.toContain(first + 1);
        });
    }

    it("an import other than the API's own names, on each import line", () => {
        const text = mech({ handlers: "" }).replace(
            `import { mechanic, param, state, list, need } from "@wishbox/mechanics";`,
            `import { mechanic, param, state, list, need } from "@wishbox/mechanics";
import { readFileSync } from "node:fs";
import * as all from "@wishbox/mechanics";
import mech from "@wishbox/mechanics";
import { mechanic as make } from "other";`,
        );
        const lines = compile(text, API_MAJOR).diagnostics.map((d) => d.line);
        for (const marker of ["node:fs", "* as all", "import mech", `"other"`]) {
            expect(lines, marker).toContain(lineOf(text, marker));
        }
        expect(lines).not.toContain(1);
    });

    it("a top-level statement other than an import, a function, a type or the mechanic", () => {
        const text = mech({ handlers: "" }).replace(
            "export default",
            "const LIMIT = 3;\nlet count = 0;\nif (count > LIMIT) count = 0;\nexport default",
        );
        const lines = compile(text, API_MAJOR).diagnostics.map((d) => d.line);
        for (const marker of ["const LIMIT", "let count", "if (count"]) {
            expect(lines, marker).toContain(lineOf(text, marker));
        }
    });

    it("but not a top-level function, type or interface", () => {
        accepts(
            mech({
                state: "n: state.int()",
                handlers: `    onStep(ctx, self) {
        self.state.n = bump(self.state.n);
    },`,
            }).replace(
                "export default",
                "type Count = number;\ninterface Box { readonly n: Count }\nfunction bump(n: int): int {\n    return n + 1;\n}\nexport default",
            ),
        );
    });
});

// A header field that isn't a literal of its shape is refused with a diagnostic that names it.
describe("the header", () => {
    const base = mech({
        params: `speed: param.stops([1, 2], 1, "How fast"), grip: param.range(0, 1, 0.5, "Grip")`,
        needs: `score: need.stat({ owner: "game", access: ["read"] }), mind: need.machine({ states: ["a", "b"], access: ["read"] }), rang: need.event({ dir: "emit" })`,
        state: "n: state.int(), ring: list.int(4)",
        inputs: `"left"`,
        random: `"luck"`,
        says: `hi: "Hi"`,
        handlers: "",
    });

    it("accepts the base", () => {
        accepts(base);
    });

    const cases: [string, string, string][] = [
        [`name: "subset",`, `name: "sub" + "set",`, "name"],
        [`about: "One piece of the subset",`, `about: "One" + " piece",`, "about"],
        [`attach: "instance",`, `attach: "inst" + "ance",`, "attach"],
        [`attach: "instance",`, `attach: "world",`, "attach"],
        [`inputs: ["left"],`, `inputs: "left",`, "inputs"],
        [`inputs: ["left"],`, `inputs: [1],`, "inputs"],
        [`inputs: ["left"],`, `inputs: ["fly"],`, "fly"],
        [`random: ["luck"],`, `random: "luck",`, "random"],
        [`reads: [{ field: "position", of: "self" }],`, `reads: "position",`, "reads"],
        [`reads: [{ field: "position", of: "self" }],`, `reads: ["position"],`, "read"],
        [
            `reads: [{ field: "position", of: "self" }],`,
            `reads: [{ field: 1, of: "self" }],`,
            "field",
        ],
        [`reads: [{ field: "position", of: "self" }],`, "", "reads"],
        [`moves: {},`, `moves: [],`, "moves"],
        [`moves: {},`, `moves: { dash: 1 },`, "move"],
        [`moves: {},`, "", "moves"],
        [`says: { hi: "Hi" },`, `says: ["Hi"],`, "says"],
        [`says: { hi: "Hi" },`, `says: { hi: 1 },`, "say"],
        [`says: { hi: "Hi" },`, `says: { hi },`, "says"],
        [`name: "subset",`, "", "name"],
        [`about: "One piece of the subset",`, "", "about"],
        [`param.stops([1, 2], 1, "How fast")`, `param.stops(1, 1, "How fast")`, "stops"],
        [`param.stops([1, 2], 1, "How fast")`, `param.stops([1, "2"], 1, "How fast")`, "stop"],
        [`param.stops([1, 2], 1, "How fast")`, `param.stops([1, 2], 1, 3)`, "label"],
        [`param.stops([1, 2], 1, "How fast")`, `param.stops([1, 2], "1", "How fast")`, "value"],
        [`param.range(0, 1, 0.5, "Grip")`, `param.range("0", 1, 0.5, "Grip")`, "least"],
        [`param.range(0, 1, 0.5, "Grip")`, `param.range(0, "1", 0.5, "Grip")`, "most"],
        [`param.range(0, 1, 0.5, "Grip")`, `param.range(0, 1, "0.5", "Grip")`, "value"],
        [`param.range(0, 1, 0.5, "Grip")`, `param.range(0, 1, 0.5, 4)`, "label"],
        [`param.range(0, 1, 0.5, "Grip")`, `param.ramp(0, 1, 0.5, "Grip")`, "param"],
        [`param.range(0, 1, 0.5, "Grip")`, `state.int()`, "param"],
        [`param.range(0, 1, 0.5, "Grip")`, `3`, "param"],
        [`n: state.int()`, `n: state.text()`, "state field"],
        [`n: state.int()`, `n: param.int()`, "state field"],
        [`n: state.int()`, `n: 1`, "state field"],
        [`list.int(4)`, `list.int("4")`, "capacity"],
        [`list.int(4)`, `list.int(1.5)`, "1024"],
        [`list.int(4)`, `list.int(1025)`, "1024"],
        [`list.int(4)`, `list.int(-1)`, "1024"],
        [`access: ["read"] }), mind`, `access: "read" }), mind`, "access"],
        [`access: ["read"] }), mind`, `access: [] }), mind`, "access"],
        [`access: ["read"] }), mind`, `access: ["read", "fly"] }), mind`, "change"],
        [`access: ["read"] }), mind`, `access: ["read"], most: 1 + 1 }), mind`, "option"],
        [`need.event({ dir: "emit" })`, `need.event({})`, "dir"],
        [`need.event({ dir: "emit" })`, `need.event({ dir: "sideways" })`, "on, emit"],
        [
            `need.machine({ states: ["a", "b"], access: ["read"] })`,
            `need.machine({ access: ["read"] })`,
            "states",
        ],
        [`need.stat(`, `need.score(`, "need"],
        [`need.stat(`, `param.stat(`, "need"],
        [`rang: need.event({ dir: "emit" })`, `rang: 2`, "need"],
        [`says: { hi: "Hi" },`, `says: { hi: "Hi" },\n    onStep: 3,`, "handlers"],
    ];
    for (const [from, to, word] of cases) {
        it(`refuses ${to === "" ? `no ${word}` : to}`, () => {
            expect(base).toContain(from);
            const text = base.replace(from, to);
            refuses(text);
            const messages = compile(text, API_MAJOR).diagnostics.map((d) => d.message);
            expect(
                messages.some((m) => m.includes(word)),
                messages.join("\n"),
            ).toBe(true);
        });
    }

    for (const field of ["params", "state", "needs"]) {
        it(`refuses ${field} that aren't an object literal`, () => {
            const text = base.replace(new RegExp(`${field}: \\{.*\\},`), `${field}: [],`);
            expect(text).not.toBe(base);
            refuses(text);
            const messages = compile(text, API_MAJOR).diagnostics.map((d) => d.message);
            expect(
                messages.some((m) => m.includes(field)),
                messages.join("\n"),
            ).toBe(true);
        });
    }

    it("accepts lists of one and of 1024 items", () => {
        accepts(base.replace("list.int(4)", "list.int(1)"));
        accepts(base.replace("list.int(4)", "list.int(1024)"));
    });

    it("reads each need's access, with read alone when it names none and an event's dir", () => {
        const out = compile(
            mech({
                needs: `score: need.stat({ owner: "game", access: ["read", "set"] }), spots: need.anchor(), rang: need.event({ dir: "on" }), mind: need.machine({ states: ["a"], access: ["set"] })`,
                handlers: "",
            }),
            API_MAJOR,
        );
        expect(out.diagnostics).toEqual([]);
        expect(out.header.needs).toEqual([
            { id: "score", kind: "stat", access: ["read", "set"] },
            { id: "spots", kind: "anchor", access: ["read"] },
            { id: "rang", kind: "event", access: ["on"] },
            { id: "mind", kind: "machine", access: ["set"] },
        ]);
    });

    it("reads the attachment, inputs and streams of a module on the game", () => {
        const out = compile(
            mech({ attach: "game", inputs: `"use", "up"`, random: `"a", "b"`, handlers: "" }),
            API_MAJOR,
        );
        expect(out.header).toEqual({
            apiMajor: API_MAJOR,
            name: "subset",
            attach: "game",
            inputs: ["use", "up"],
            random: ["a", "b"],
            needs: [],
        });
    });
});
