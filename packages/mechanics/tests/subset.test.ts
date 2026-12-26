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
    reads: [{ field: "position", of: "self" }],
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
                { state: STATE },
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

    onContact(ctx, self, other) {
        if (other !== self) self.state.who = other;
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
