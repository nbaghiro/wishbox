// The text form of conditions, selectors and numeric parameters (rules.md section 2.2): a
// grammar that builds an untyped syntax tree, then a resolution pass that gives each node its
// meaning from the position it sits in.

import type { Cond, Param, Selector } from "./blocks.ts";
import { CONDITION_ATOMS, QUERIES, atomNamed } from "./registry.ts";
import type { AtomSpec, Domain } from "./registry.ts";

export class TextError extends Error {
    readonly code: "condition-parse" | "missing-atom";
    readonly at: number;

    constructor(code: "condition-parse" | "missing-atom", message: string, at: number) {
        super(message);
        this.code = code;
        this.at = at;
    }
}

type Syn =
    | { k: "num"; v: number; at: number }
    | { k: "bool"; v: boolean; at: number }
    | { k: "name"; v: string; at: number }
    | { k: "kw"; v: string; at: number }
    | { k: "prefixed"; p: "tag" | "player" | "team"; v: string; at: number }
    | { k: "call"; f: string; args: { name?: string; e: Syn }[]; at: number }
    | { k: "of"; stat: string; target: Syn; at: number }
    | { k: "math"; op: "+" | "-" | "*"; l: Syn; r: Syn; at: number }
    | { k: "cmp"; op: "<" | "<=" | "==" | "!=" | ">=" | ">"; l: Syn; r: Syn; at: number }
    | { k: "and" | "or"; args: Syn[]; at: number }
    | { k: "not"; e: Syn; at: number };

type Tok = { t: string; at: number; space: boolean };

const KEYWORDS = new Set([
    "self",
    "other",
    "game",
    "owner",
    "instigator",
    "hero",
    "each-player",
    "each-team",
    "viewer",
]);
const NAME = /^[a-z][a-z0-9-]{0,31}/;

function lex(src: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    while (i < src.length) {
        const c = src.charAt(i);
        if (c === " ") {
            i++;
            continue;
        }
        const space = i > 0 && src.charAt(i - 1) === " ";
        const rest = src.slice(i);
        const two = rest.slice(0, 2);
        if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
            out.push({ t: two, at: i, space });
            i += 2;
            continue;
        }
        if ("()<>,*+!:".includes(c)) {
            out.push({ t: c, at: i, space });
            i++;
            continue;
        }
        const numMatch = /^-?\d+(\.\d+)?/.exec(rest);
        if (numMatch !== null) {
            out.push({ t: numMatch[0], at: i, space });
            i += numMatch[0].length;
            continue;
        }
        if (c === "-") {
            out.push({ t: "-", at: i, space });
            i++;
            continue;
        }
        const nameMatch = NAME.exec(rest);
        if (nameMatch !== null) {
            out.push({ t: nameMatch[0], at: i, space });
            i += nameMatch[0].length;
            continue;
        }
        throw new TextError("condition-parse", `unexpected character "${c}"`, i);
    }
    return out;
}

class Parser {
    private readonly toks: Tok[];
    private i = 0;

    constructor(src: string) {
        this.toks = lex(src);
    }

    private peek(): Tok | undefined {
        return this.toks[this.i];
    }

    private atPos(): number {
        return this.peek()?.at ?? -1;
    }

    private take(t?: string): Tok {
        const tok = this.toks[this.i];
        if (tok === undefined) {
            throw new TextError(
                "condition-parse",
                t === undefined ? "unexpected end" : `expected "${t}" at end`,
                -1,
            );
        }
        if (t !== undefined && tok.t !== t) {
            throw new TextError("condition-parse", `expected "${t}", found "${tok.t}"`, tok.at);
        }
        this.i++;
        return tok;
    }

    whole(): Syn {
        const e = this.or();
        const left = this.peek();
        if (left !== undefined) {
            throw new TextError("condition-parse", `unexpected "${left.t}"`, left.at);
        }
        return e;
    }

    private or(): Syn {
        const at = this.atPos();
        const args = [this.and()];
        while (this.peek()?.t === "||") {
            this.take();
            args.push(this.and());
        }
        return args.length === 1 && args[0] !== undefined ? args[0] : { k: "or", args, at };
    }

    private and(): Syn {
        const at = this.atPos();
        const args = [this.unary()];
        while (this.peek()?.t === "&&") {
            this.take();
            args.push(this.unary());
        }
        return args.length === 1 && args[0] !== undefined ? args[0] : { k: "and", args, at };
    }

    private unary(): Syn {
        if (this.peek()?.t === "!") {
            const at = this.take().at;
            return { k: "not", e: this.unary(), at };
        }
        return this.compare();
    }

    private compare(): Syn {
        const l = this.sum();
        const op = this.peek()?.t;
        if (op === "<" || op === "<=" || op === "==" || op === "!=" || op === ">=" || op === ">") {
            const at = this.take().at;
            return { k: "cmp", op, l, r: this.sum(), at };
        }
        return l;
    }

    private sum(): Syn {
        let l = this.product();
        for (;;) {
            const tok = this.peek();
            if (tok === undefined || (tok.t !== "+" && tok.t !== "-")) {
                return l;
            }
            if (tok.t === "-" && !tok.space) {
                throw new TextError(
                    "condition-parse",
                    "a binary minus needs a space on each side",
                    tok.at,
                );
            }
            this.take();
            l = { k: "math", op: tok.t, l, r: this.product(), at: tok.at };
        }
    }

    private product(): Syn {
        let l = this.term();
        while (this.peek()?.t === "*") {
            const at = this.take().at;
            l = { k: "math", op: "*", l, r: this.term(), at };
        }
        return l;
    }

    private term(): Syn {
        const tok = this.take();
        if (/^-?\d/.test(tok.t)) {
            return { k: "num", v: Number(tok.t), at: tok.at };
        }
        if (tok.t === "true" || tok.t === "false") {
            return { k: "bool", v: tok.t === "true", at: tok.at };
        }
        if (tok.t === "(") {
            const e = this.or();
            this.take(")");
            return e;
        }
        if (!NAME.test(tok.t)) {
            throw new TextError("condition-parse", `unexpected "${tok.t}"`, tok.at);
        }
        if (
            (tok.t === "tag" || tok.t === "player" || tok.t === "team") &&
            this.peek()?.t === ":" &&
            this.toks[this.i + 1]?.space === false
        ) {
            this.take(":");
            return { k: "prefixed", p: tok.t, v: this.take().t, at: tok.at };
        }
        if (this.peek()?.t === "(" && this.peek()?.space === false) {
            return this.call(tok);
        }
        if (KEYWORDS.has(tok.t)) {
            return { k: "kw", v: tok.t, at: tok.at };
        }
        if (this.peek()?.t === "of") {
            this.take("of");
            return { k: "of", stat: tok.t, target: this.target(), at: tok.at };
        }
        return { k: "name", v: tok.t, at: tok.at };
    }

    private target(): Syn {
        const tok = this.take();
        if ((tok.t === "tag" || tok.t === "player" || tok.t === "team") && this.peek()?.t === ":") {
            this.take(":");
            return { k: "prefixed", p: tok.t, v: this.take().t, at: tok.at };
        }
        if (this.peek()?.t === "(" && this.peek()?.space === false) {
            return this.call(tok);
        }
        if (KEYWORDS.has(tok.t)) {
            return { k: "kw", v: tok.t, at: tok.at };
        }
        return { k: "name", v: tok.t, at: tok.at };
    }

    private call(name: Tok): Syn {
        this.take("(");
        const args: { name?: string; e: Syn }[] = [];
        if (this.peek()?.t !== ")") {
            for (;;) {
                const a = this.peek();
                const b = this.toks[this.i + 1];
                const c = this.toks[this.i + 2];
                if (a !== undefined && b?.t === ":" && c?.space === true && NAME.test(a.t)) {
                    this.i += 2;
                    args.push({ name: a.t, e: this.or() });
                } else {
                    args.push({ e: this.or() });
                }
                if (this.peek()?.t === ",") {
                    this.take(",");
                    continue;
                }
                break;
            }
        }
        this.take(")");
        return { k: "call", f: name.t, args, at: name.at };
    }
}

function fail(s: Syn, message: string): never {
    throw new TextError("condition-parse", message, s.at);
}

const SIMPLE = new Set([
    "self",
    "other",
    "game",
    "instigator",
    "each-player",
    "each-team",
    "viewer",
]);

function resolveSelector(s: Syn): Selector {
    switch (s.k) {
        case "kw":
            if (s.v === "owner" || s.v === "hero") {
                return { sel: s.v };
            }
            if (SIMPLE.has(s.v)) {
                return { sel: s.v as "self" };
            }
            return fail(s, `"${s.v}" is not a selector`);
        case "prefixed":
            if (s.p === "tag") {
                return { sel: "tag", tag: s.v };
            }
            if (s.p === "team") {
                return { sel: "team", team: s.v };
            }
            return { sel: "player", seat: `p${s.v}` };
        case "name":
            return { sel: "thing", thing: s.v };
        case "call": {
            if (s.f === "owner" || s.f === "hero" || s.f === "team-of" || s.f === "members") {
                const a = s.args[0];
                if (a === undefined) {
                    if (s.f === "owner" || s.f === "hero") {
                        return { sel: s.f };
                    }
                    return fail(s, `${s.f} needs a selector`);
                }
                return { sel: s.f, of: resolveSelector(a.e) };
            }
            if (s.f === "event") {
                const a = s.args[0];
                if (a !== undefined && a.e.k === "name" && (a.e.v === "item" || a.e.v === "with")) {
                    return { sel: "event", field: a.e.v };
                }
                return fail(s, "event(...) as a selector takes item or with");
            }
            const q = atomNamed(QUERIES, s.f);
            if (q === undefined) {
                throw new TextError("missing-atom", `no query named "${s.f}"`, s.at);
            }
            return { sel: "query", query: s.f, params: resolveArgs(q, s) };
        }
        default:
            return fail(
                s,
                "expected a selector; numbers and conditions go through count(...), any(...) or <stat> of ...",
            );
    }
}

function resolveDomain(d: Domain, s: Syn): Param {
    switch (d.kind) {
        case "selector":
            return resolveSelector(s);
        case "num":
        case "expr":
            return resolveNum(s);
        case "cond":
            return resolveBool(s);
        case "ref":
        case "enum":
        case "text":
        case "stat":
            if (s.k === "name") {
                return s.v;
            }
            return fail(s, `expected an id for ${d.kind === "ref" ? d.of : d.kind}`);
    }
}

function resolveArgs(atom: AtomSpec, s: Syn & { k: "call" }): Record<string, Param> {
    const out: Record<string, Param> = {};
    let pos = 0;
    for (const a of s.args) {
        const spec =
            a.name === undefined ? atom.params[pos++] : atom.params.find((p) => p.name === a.name);
        if (spec === undefined) {
            return fail(a.e, `${atom.name} has no parameter ${a.name ?? String(pos)}`);
        }
        out[spec.name] = resolveDomain(spec.domain, a.e);
    }
    for (const p of atom.params) {
        if (p.optional !== true && !(p.name in out)) {
            return fail(s, `${atom.name} needs ${p.name}`);
        }
    }
    return out;
}

function resolveNum(s: Syn): Cond {
    switch (s.k) {
        case "num":
            return s.v;
        case "name":
            return { stat: s.v };
        case "of":
            return { stat: s.stat, of: resolveSelector(s.target) };
        case "math":
            return { math: s.op, args: [resolveNum(s.l), resolveNum(s.r)] };
        case "call": {
            if (s.f === "count") {
                const a = s.args[0];
                return a === undefined
                    ? fail(s, "count needs a selector")
                    : { agg: "count", of: resolveSelector(a.e) };
            }
            if (s.f === "sum" || ((s.f === "min" || s.f === "max") && s.args.length === 1)) {
                const a = s.args[0];
                if (a === undefined) {
                    return fail(s, `${s.f} needs a stat reference`);
                }
                const over = resolveNum(a.e);
                if (typeof over !== "object" || !("stat" in over)) {
                    return fail(a.e, `${s.f} takes a stat reference`);
                }
                return { agg: s.f as "sum", over };
            }
            if (s.f === "min" || s.f === "max") {
                return { math: s.f, args: s.args.map((a) => resolveNum(a.e)) };
            }
            if (s.f === "event") {
                const a = s.args[0];
                return a !== undefined && a.e.k === "name"
                    ? { event: a.e.v }
                    : fail(s, "event(...) takes a field");
            }
            if (s.f === "code") {
                return {
                    code: s.args.map((a) =>
                        a.e.k === "num" ? a.e.v : fail(a.e, "a code takes symbols"),
                    ),
                };
            }
            const q = atomNamed(QUERIES, s.f);
            if (q === undefined) {
                throw new TextError("missing-atom", `no numeric query named "${s.f}"`, s.at);
            }
            return { query: s.f, params: resolveArgs(q, s) };
        }
        default:
            return fail(s, "expected a number");
    }
}

function resolveBool(s: Syn): Cond {
    switch (s.k) {
        case "bool":
            return s.v;
        case "and":
            return { and: s.args.map(resolveBool) };
        case "or":
            return { or: s.args.map(resolveBool) };
        case "not":
            return { not: resolveBool(s.e) };
        case "cmp": {
            const isEventField = (x: Syn): x is Syn & { k: "call" } =>
                x.k === "call" &&
                x.f === "event" &&
                x.args[0]?.e.k === "name" &&
                x.args[0].e.v === "option";
            if (isEventField(s.l) && s.r.k === "name" && (s.op === "==" || s.op === "!=")) {
                const m: Cond = { match: "option", is: s.r.v };
                return s.op === "==" ? m : { not: m };
            }
            return { cmp: s.op, l: resolveNum(s.l), r: resolveNum(s.r) };
        }
        case "call": {
            if (s.f === "any" || s.f === "all") {
                const [of, where] = s.args;
                if (of === undefined || where === undefined) {
                    return fail(s, `${s.f} takes a selector and a condition`);
                }
                return { agg: s.f, of: resolveSelector(of.e), where: resolveBool(where.e) };
            }
            const atom = atomNamed(CONDITION_ATOMS, s.f);
            if (atom === undefined) {
                throw new TextError("missing-atom", `no condition atom named "${s.f}"`, s.at);
            }
            return { atom: s.f, params: resolveArgs(atom, s) };
        }
        default:
            return fail(s, "expected a condition (true or false)");
    }
}

export function parseCond(src: string): Cond {
    return resolveBool(new Parser(src).whole());
}

export function parseNum(src: string): Cond {
    return resolveNum(new Parser(src).whole());
}

export function parseSelector(src: string): Selector {
    return resolveSelector(new Parser(src).whole());
}
