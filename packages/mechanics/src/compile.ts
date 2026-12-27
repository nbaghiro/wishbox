// The subset compiler: a module's source is type-checked against the API's declarations, held
// to the subset (ADR 005 section 1), and lowered to the bytecode crates/script verifies and runs.
// The bytes depend only on the program, so line ends, trailing spaces and comments never change
// them.

import ts from "typescript";
import {
    ACTIONS,
    API_MAJOR,
    CALLS,
    DECLARATIONS,
    ELEMENTS,
    LIB,
    NEEDS,
    PROPERTIES,
    type Call,
    type Kind,
} from "./api.ts";

export interface Diagnostic {
    readonly line: number;
    readonly message: string;
}

export interface Compiled {
    readonly bytecode: Uint8Array;
    readonly header: {
        readonly apiMajor: number;
        readonly name: string;
        readonly attach: "instance" | "game";
        readonly inputs: readonly string[];
        readonly random: readonly string[];
        readonly needs: readonly {
            readonly id: string;
            readonly kind: string;
            readonly access: readonly string[];
        }[];
    };
    readonly diagnostics: readonly Diagnostic[];
}

type Header = Compiled["header"];

// The canonical source text: LF line ends, no trailing spaces, one final newline.
export function canonicalise(source: string): string {
    const lines = source
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((l) => l.trimEnd());
    while (lines.length > 0 && lines[lines.length - 1] === "") {
        lines.pop();
    }
    return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

// ---------- bytecode ----------

const OP = {
    Push: 1,
    Pop: 2,
    Add: 3,
    Sub: 4,
    Mul: 5,
    Lt: 6,
    Eq: 7,
    Load: 8,
    Store: 9,
    Jump: 10,
    JumpIfZero: 11,
    Call: 12,
    Return: 13,
    Attach: 14,
    Handler: 15,
    Field: 16,
    Param: 17,
    Need: 18,
    Input: 19,
    Random: 20,
    Say: 21,
    Num: 22,
    Enter: 23,
    Invoke: 24,
    Swap: 26,
    Not: 27,
    Rem: 29,
    Neg: 30,
    Le: 31,
    NumAdd: 32,
    NumSub: 33,
    NumMul: 34,
    NumDiv: 35,
    NumNeg: 36,
    NumLt: 37,
    NumLe: 38,
    NumEq: 39,
    ToNum: 40,
    ToInt: 41,
    LoadParam: 42,
    LoadField: 43,
    StoreField: 44,
    ListGet: 45,
    ListSet: 46,
    ListLen: 47,
    ListPush: 48,
    TempLen: 49,
    TempGet: 50,
    NumRem: 51,
} as const;

// Each op's operands: b u8, h u16, i i32, w u32, f f64.
const OPERANDS: Readonly<Record<number, string>> = {
    [OP.Push]: "i",
    [OP.Load]: "b",
    [OP.Store]: "b",
    [OP.Jump]: "h",
    [OP.JumpIfZero]: "h",
    [OP.Call]: "h",
    [OP.Attach]: "b",
    [OP.Handler]: "bh",
    [OP.Field]: "bh",
    [OP.Param]: "f",
    [OP.Need]: "bb",
    [OP.Input]: "b",
    [OP.Random]: "w",
    [OP.Say]: "w",
    [OP.Num]: "f",
    [OP.Enter]: "b",
    [OP.Invoke]: "hb",
    [OP.LoadParam]: "b",
    [OP.LoadField]: "h",
    [OP.StoreField]: "h",
    [OP.ListGet]: "h",
    [OP.ListSet]: "h",
    [OP.ListLen]: "h",
    [OP.ListPush]: "h",
    [OP.TempGet]: "b",
};

const MAGIC = [0x57, 0x42, 0x4d, 0x44];
const VERSION = 1;
const MAX_CODE = 65535;
const MAX_LOCALS = 255;
const MAX_POWER = 16;

interface Op {
    code: number;
    args: number[];
}

function encode(apiMajor: number, locals: number, code: readonly Op[]): Uint8Array {
    const out: number[] = [...MAGIC];
    const view = new DataView(new ArrayBuffer(8));
    const put = (bytes: number) => {
        for (let i = 0; i < bytes; i++) {
            out.push(view.getUint8(i));
        }
    };
    const u16 = (v: number) => {
        view.setUint16(0, v, true);
        put(2);
    };
    u16(VERSION);
    u16(apiMajor);
    out.push(locals, 0);
    u16(code.length);
    for (const op of code) {
        out.push(op.code);
        const shape = OPERANDS[op.code] ?? "";
        for (let i = 0; i < shape.length; i++) {
            const v = op.args[i] ?? 0;
            switch (shape[i]) {
                case "b":
                    out.push(v & 0xff);
                    break;
                case "h":
                    u16(v);
                    break;
                case "i":
                    view.setInt32(0, v, true);
                    put(4);
                    break;
                case "w":
                    view.setUint32(0, v, true);
                    put(4);
                    break;
                default:
                    view.setFloat64(0, v, true);
                    put(8);
            }
        }
    }
    return Uint8Array.from(out);
}

// FNV-1a over the name's UTF-8 bytes, the key Op::Random and Op::Say carry.
function hash(name: string): number {
    let h = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(name)) {
        h = Math.imul(h ^ byte, 0x01000193) >>> 0;
    }
    return h;
}

// ---------- the type check ----------

const LIB_FILE = "/lib.d.ts";
const API_FILE = "/wishbox-mechanics.d.ts";
const MODULE_FILE = "/module.ts";

const OPTIONS: ts.CompilerOptions = {
    noLib: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    noEmit: true,
};

let shared: { lib: ts.SourceFile; api: ts.SourceFile } | null = null;

function lineOf(file: ts.SourceFile, pos: number): number {
    return file.getLineAndCharacterOfPosition(pos).line + 1;
}

function check(text: string): { program: ts.Program; file: ts.SourceFile; found: Diagnostic[] } {
    shared ??= {
        lib: ts.createSourceFile(LIB_FILE, LIB, ts.ScriptTarget.ES2022),
        api: ts.createSourceFile(API_FILE, DECLARATIONS, ts.ScriptTarget.ES2022),
    };
    const fixed = shared;
    const file = ts.createSourceFile(MODULE_FILE, text, ts.ScriptTarget.ES2022, true);
    const files = new Map([
        [LIB_FILE, fixed.lib],
        [API_FILE, fixed.api],
        [MODULE_FILE, file],
    ]);
    const host: ts.CompilerHost = {
        getSourceFile: (name) => files.get(name),
        getDefaultLibFileName: () => LIB_FILE,
        writeFile: () => undefined,
        getCurrentDirectory: () => "/",
        getCanonicalFileName: (name) => name,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
        fileExists: (name) => files.has(name),
        readFile: () => undefined,
    };
    const program = ts.createProgram([LIB_FILE, API_FILE, MODULE_FILE], OPTIONS, host);
    const found = ts.getPreEmitDiagnostics(program).map((d) => ({
        line: d.file === file && d.start !== undefined ? lineOf(file, d.start) : 1,
        message: ts.flattenDiagnosticMessageText(d.messageText, " "),
    }));
    return { program, file, found };
}

// ---------- the subset ----------

const BANNED_NAMES = new Set([
    "eval",
    "Function",
    "globalThis",
    "Date",
    "Math",
    "Promise",
    "fetch",
    "require",
    "process",
    "window",
    "Reflect",
    "Proxy",
    "Symbol",
    "arguments",
]);

const BANNED_PROPERTIES = new Set([
    "constructor",
    "prototype",
    "__proto__",
    "call",
    "apply",
    "bind",
]);

const IMPORTABLE = new Set(["mechanic", "param", "state", "list", "need"]);

// What leaves the subset anywhere in the source, each with its line.
function subset(file: ts.SourceFile, text: string): Diagnostic[] {
    const out: Diagnostic[] = [];
    const flag = (node: ts.Node, message: string) => {
        out.push({ line: lineOf(file, node.getStart(file)), message });
    };
    text.split("\n").forEach((l, i) => {
        if (/@ts-/i.test(l)) {
            out.push({ line: i + 1, message: "TypeScript directives are outside the subset" });
        }
    });
    for (const s of file.statements) {
        if (ts.isImportDeclaration(s)) {
            const from = ts.isStringLiteral(s.moduleSpecifier) ? s.moduleSpecifier.text : "";
            const named = s.importClause?.namedBindings;
            // A type such as `type Entity` may be imported beside the values.
            const names =
                named !== undefined && ts.isNamedImports(named)
                    ? named.elements
                          .filter((e) => !e.isTypeOnly)
                          .map((e) => (e.propertyName ?? e.name).text)
                    : [];
            const plain =
                s.importClause?.phaseModifier === undefined &&
                s.importClause?.name === undefined &&
                named !== undefined &&
                ts.isNamedImports(named);
            if (from !== "@wishbox/mechanics" || !plain || names.some((n) => !IMPORTABLE.has(n))) {
                flag(
                    s,
                    `a module imports only ${[...IMPORTABLE].join(", ")} from @wishbox/mechanics`,
                );
            }
        } else if (
            !ts.isExportAssignment(s) &&
            !ts.isFunctionDeclaration(s) &&
            !ts.isTypeAliasDeclaration(s) &&
            !ts.isInterfaceDeclaration(s)
        ) {
            flag(s, "a module's top level holds only imports, functions, types and its mechanic");
        }
    }
    const visit = (node: ts.Node): void => {
        if (node.kind === ts.SyntaxKind.AnyKeyword) {
            flag(node, "`any` is outside the subset");
        } else if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
            flag(node, "type assertions are outside the subset");
        } else if (ts.isIdentifier(node) && BANNED_NAMES.has(node.text)) {
            flag(node, `\`${node.text}\` is outside the subset`);
        } else if (ts.isPropertyAccessExpression(node) && BANNED_PROPERTIES.has(node.name.text)) {
            flag(node, `\`.${node.name.text}\` is outside the subset`);
        } else if (
            ts.isClassDeclaration(node) ||
            ts.isClassExpression(node) ||
            ts.isTryStatement(node) ||
            ts.isThrowStatement(node) ||
            ts.isNewExpression(node) ||
            ts.isArrowFunction(node) ||
            ts.isFunctionExpression(node) ||
            ts.isAwaitExpression(node) ||
            ts.isYieldExpression(node) ||
            node.kind === ts.SyntaxKind.ThisKeyword ||
            ts.isDeleteExpression(node) ||
            ts.isWithStatement(node) ||
            ts.isDebuggerStatement(node) ||
            ts.isRegularExpressionLiteral(node) ||
            ts.isTemplateExpression(node) ||
            ts.isTaggedTemplateExpression(node)
        ) {
            flag(node, `${ts.SyntaxKind[node.kind]} is outside the subset`);
        } else if (
            (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) &&
            (node.asteriskToken !== undefined ||
                ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true)
        ) {
            flag(node, "async functions and generators are outside the subset");
        } else if (
            ts.isBinaryExpression(node) &&
            node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken &&
            power(node.right) === null
        ) {
            flag(node, "`**` takes only a whole number literal exponent up to 16");
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return out;
}

function power(node: ts.Expression): number | null {
    if (!ts.isNumericLiteral(node)) {
        return null;
    }
    const n = Number(node.text);
    return Number.isInteger(n) && n >= 0 && n <= MAX_POWER ? n : null;
}

// ---------- the header ----------

const ELEMENT_KINDS: ReadonlyMap<string, { kind: Kind; code: number }> = new Map(
    (["int", "num", "bool", "entity", "vec"] as const).map((k) => [
        k,
        { kind: k, code: ELEMENTS[k] ?? 0 },
    ]),
);

class Refusal extends Error {
    readonly line: number;

    constructor(line: number, message: string) {
        super(message);
        this.line = line;
    }
}

interface NeedDecl {
    readonly id: string;
    readonly kind: string;
    readonly access: readonly string[];
    readonly states: readonly string[];
}

interface FieldDecl {
    readonly id: string;
    readonly elem: Kind;
    readonly cap: number;
}

interface Decls {
    readonly header: Header;
    readonly params: readonly { id: string; value: number }[];
    readonly fields: readonly FieldDecl[];
    readonly needs: readonly NeedDecl[];
    readonly says: readonly string[];
    readonly reads: ReadonlySet<string>;
    readonly handlers: ReadonlyMap<string, ts.MethodDeclaration>;
}

const HANDLERS = ["onInput", "onStep", "onSteer", "onContact", "onEvent"];

// What a delivered event exposes, in the order of its three values.
const EVENT_PARTS: readonly (readonly [string, Kind])[] = [
    ["self", "entity"],
    ["other", "entity"],
    ["instigator", "owner"],
];

// The kernel field each reading call needs in the header's reads (build-plan.md 3.5).
const READS: Readonly<Record<string, string>> = {
    pos: "position",
    "contacts.on": "contacts",
    "grid.cellOf": "grid",
    "grid.step": "grid",
    "grid.open": "grid",
};
const HEADER_KEYS = [
    "name",
    "about",
    "attach",
    "params",
    "needs",
    "state",
    "reads",
    "inputs",
    "moves",
    "random",
    "says",
];

function empty(apiMajor: number): Header {
    return { apiMajor, name: "", attach: "game", inputs: [], random: [], needs: [] };
}

class Reader {
    readonly file: ts.SourceFile;

    constructor(file: ts.SourceFile) {
        this.file = file;
    }

    refuse(node: ts.Node, message: string): never {
        throw new Refusal(lineOf(this.file, node.getStart(this.file)), message);
    }

    string(node: ts.Node | undefined, what: string, at: ts.Node): string {
        if (node === undefined || !ts.isStringLiteral(node)) {
            return this.refuse(node ?? at, `${what} is a string literal`);
        }
        return node.text;
    }

    number(node: ts.Node | undefined, what: string, at: ts.Node): number {
        if (node !== undefined && ts.isNumericLiteral(node)) {
            return Number(node.text);
        }
        if (
            node !== undefined &&
            ts.isPrefixUnaryExpression(node) &&
            node.operator === ts.SyntaxKind.MinusToken &&
            ts.isNumericLiteral(node.operand)
        ) {
            return -Number(node.operand.text);
        }
        return this.refuse(node ?? at, `${what} is a number literal`);
    }

    object(node: ts.Node | undefined, what: string, at: ts.Node): Map<string, ts.Expression> {
        if (node === undefined || !ts.isObjectLiteralExpression(node)) {
            return this.refuse(node ?? at, `${what} is an object literal`);
        }
        const out = new Map<string, ts.Expression>();
        for (const p of node.properties) {
            if (
                !ts.isPropertyAssignment(p) ||
                !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
            ) {
                this.refuse(p, `${what} holds only plain properties`);
            }
            out.set(p.name.text, p.initializer);
        }
        return out;
    }

    strings(node: ts.Node | undefined, what: string, at: ts.Node): string[] {
        if (node === undefined || !ts.isArrayLiteralExpression(node)) {
            return this.refuse(node ?? at, `${what} is an array literal`);
        }
        return node.elements.map((e) => this.string(e, what, node));
    }

    // A declaration call such as `need.stat({...})`: the namespace, the function and its args.
    maker(node: ts.Node, what: string): [string, string, readonly ts.Expression[]] {
        if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            ts.isIdentifier(node.expression.expression)
        ) {
            return [node.expression.expression.text, node.expression.name.text, node.arguments];
        }
        return this.refuse(node, `${what} is a declaration call such as state.int()`);
    }

    decls(apiMajor: number): Decls {
        const exported = this.file.statements.find(ts.isExportAssignment);
        if (exported === undefined) {
            return this.refuse(this.file, "a module exports one mechanic({...}) as its default");
        }
        const call = exported.expression;
        if (
            !ts.isCallExpression(call) ||
            !ts.isIdentifier(call.expression) ||
            call.expression.text !== "mechanic" ||
            call.arguments.length !== 1
        ) {
            return this.refuse(exported, "a module exports one mechanic({...}) as its default");
        }
        const def = call.arguments[0];
        if (def === undefined || !ts.isObjectLiteralExpression(def)) {
            return this.refuse(call, "mechanic() takes one object literal");
        }
        const fields = new Map<string, ts.Expression>();
        const handlers = new Map<string, ts.MethodDeclaration>();
        for (const p of def.properties) {
            if (
                ts.isMethodDeclaration(p) &&
                ts.isIdentifier(p.name) &&
                HANDLERS.includes(p.name.text)
            ) {
                handlers.set(p.name.text, p);
            } else if (
                ts.isPropertyAssignment(p) &&
                ts.isIdentifier(p.name) &&
                HEADER_KEYS.includes(p.name.text)
            ) {
                fields.set(p.name.text, p.initializer);
            } else {
                this.refuse(p, "the header holds only its fields and the five handlers");
            }
        }
        const get = (key: string) => fields.get(key);
        const name = this.string(get("name"), "name", def);
        this.string(get("about"), "about", def);
        const attach = this.string(get("attach"), "attach", def);
        if (attach !== "instance" && attach !== "game") {
            return this.refuse(def, 'attach is "instance" or "game"');
        }
        const inputs = this.strings(get("inputs"), "inputs", def);
        for (const i of inputs) {
            if (!ACTIONS.includes(i)) {
                this.refuse(def, `${i} isn't a pad action`);
            }
        }
        const random = this.strings(get("random"), "random", def);
        const reads = get("reads");
        if (reads === undefined || !ts.isArrayLiteralExpression(reads)) {
            return this.refuse(reads ?? def, "reads is an array literal");
        }
        const read = new Set<string>();
        for (const r of reads.elements) {
            const parts = this.object(r, "a read", reads);
            this.string(parts.get("of"), "a read's of", r);
            read.add(this.string(parts.get("field"), "a read's field", r));
        }
        for (const v of this.object(get("moves"), "moves", def).values()) {
            this.string(v, "a move", def);
        }
        const says = [...this.object(get("says"), "says", def)].map(([key, v]) => {
            this.string(v, "a say", def);
            return key;
        });
        const params = [...this.object(get("params"), "params", def)].map(([id, v]) => ({
            id,
            value: this.param(v),
        }));
        const state = [...this.object(get("state"), "state", def)].map(([id, v]) =>
            this.field(id, v),
        );
        const needs = [...this.object(get("needs"), "needs", def)].map(([id, v]) =>
            this.need(id, v),
        );
        const onEvent = handlers.get("onEvent");
        if (
            onEvent !== undefined &&
            !needs.some((n) => n.kind === "event" && n.access.includes("on"))
        ) {
            this.refuse(onEvent, 'onEvent handles events a need.event({ dir: "on" }) binds');
        }
        return {
            header: {
                apiMajor,
                name,
                attach,
                inputs,
                random,
                needs: needs.map((n) => ({ id: n.id, kind: n.kind, access: n.access })),
            },
            params,
            fields: state,
            needs,
            says,
            reads: read,
            handlers,
        };
    }

    param(node: ts.Expression): number {
        const [space, fn, args] = this.maker(node, "a param");
        if (space === "param" && fn === "stops") {
            const stops = args[0];
            if (stops === undefined || !ts.isArrayLiteralExpression(stops)) {
                return this.refuse(node, "param.stops takes an array literal of numbers");
            }
            stops.elements.forEach((e) => this.number(e, "a stop", node));
            this.string(args[2], "a param's label", node);
            return this.number(args[1], "a param's value", node);
        }
        if (space === "param" && fn === "range") {
            this.number(args[0], "a range's least value", node);
            this.number(args[1], "a range's most value", node);
            this.string(args[3], "a param's label", node);
            return this.number(args[2], "a param's value", node);
        }
        return this.refuse(node, "a param is param.stops(...) or param.range(...)");
    }

    field(id: string, node: ts.Expression): FieldDecl {
        const [space, fn, args] = this.maker(node, "a state field");
        const elem = ELEMENT_KINDS.get(fn);
        if (elem === undefined || (space !== "state" && space !== "list")) {
            return this.refuse(
                node,
                "a state field is state.int() or list.int(capacity) and the like",
            );
        }
        const cap = space === "list" ? this.number(args[0], "a list's capacity", node) : 0;
        if (space === "list" && (!Number.isInteger(cap) || cap < 1 || cap > 1024)) {
            return this.refuse(node, "a list holds from 1 to 1024 items");
        }
        return { id, elem: elem.kind, cap };
    }

    need(id: string, node: ts.Expression): NeedDecl {
        const [space, kind, args] = this.maker(node, "a need");
        const shape = NEEDS[kind];
        if (space !== "need" || shape === undefined) {
            return this.refuse(node, "a need is need.stat({...}) and the like");
        }
        const opts =
            args[0] === undefined
                ? new Map<string, ts.Expression>()
                : this.object(args[0], "a need", node);
        for (const v of opts.values()) {
            this.literal(v);
        }
        const access =
            kind === "event"
                ? [this.string(opts.get("dir"), "an event's dir", node)]
                : opts.has("access")
                  ? this.strings(opts.get("access"), "a need's access", node)
                  : ["read"];
        if (access.length === 0 || access.some((a) => !shape.access.includes(a))) {
            return this.refuse(node, `a ${kind} need's access is from ${shape.access.join(", ")}`);
        }
        const states =
            kind === "machine" ? this.strings(opts.get("states"), "a machine's states", node) : [];
        return { id, kind, access, states };
    }

    // Any literal value: strings, numbers, booleans and arrays and objects of them.
    literal(node: ts.Expression): void {
        if (ts.isArrayLiteralExpression(node)) {
            node.elements.forEach((e) => {
                this.literal(e);
            });
        } else if (ts.isObjectLiteralExpression(node)) {
            this.object(node, "an option", node).forEach((v) => {
                this.literal(v);
            });
        } else if (
            !ts.isStringLiteral(node) &&
            node.kind !== ts.SyntaxKind.TrueKeyword &&
            node.kind !== ts.SyntaxKind.FalseKeyword
        ) {
            this.number(node, "an option", node);
        }
    }
}

// ---------- code ----------

type Value = Kind | "null";

type Static =
    | { readonly tag: "ctx" }
    | { readonly tag: "need"; readonly index: number }
    | { readonly tag: "stream"; readonly index: number }
    | { readonly tag: "say"; readonly index: number };

type Binding = { readonly slot: number; kind: Value } | { readonly fixed: Static };

interface Label {
    at: number | null;
    uses: [number, number][];
}

interface Func {
    readonly node: ts.FunctionDeclaration;
    readonly label: Label;
    readonly params: readonly Value[];
    readonly width: number;
    readonly ret: Value;
}

const INT_LIKE = new Set<Value>([
    "int",
    "bool",
    "entity",
    "owner",
    "action",
    "dir",
    "cell",
    "steer",
    "null",
]);

function width(kind: Value): number {
    return kind === "vec" || kind === "event" ? 3 : kind === "void" ? 0 : 1;
}

function unify(a: Value, b: Value): Value {
    if (a === b) {
        return a;
    }
    if ((a === "num" && INT_LIKE.has(b)) || (b === "num" && INT_LIKE.has(a))) {
        return "num";
    }
    return a === "null" ? b : a;
}

function integral(n: number): boolean {
    return Number.isInteger(n) && n >= -2147483648 && n <= 2147483647;
}

const COMPARE: ReadonlyMap<ts.SyntaxKind, "lt" | "le" | "gt" | "ge" | "eq" | "ne"> = new Map([
    [ts.SyntaxKind.LessThanToken, "lt"],
    [ts.SyntaxKind.LessThanEqualsToken, "le"],
    [ts.SyntaxKind.GreaterThanToken, "gt"],
    [ts.SyntaxKind.GreaterThanEqualsToken, "ge"],
    [ts.SyntaxKind.EqualsEqualsEqualsToken, "eq"],
    [ts.SyntaxKind.EqualsEqualsToken, "eq"],
    [ts.SyntaxKind.ExclamationEqualsEqualsToken, "ne"],
    [ts.SyntaxKind.ExclamationEqualsToken, "ne"],
]);

const ARITH: ReadonlyMap<ts.SyntaxKind, string> = new Map([
    [ts.SyntaxKind.PlusToken, "+"],
    [ts.SyntaxKind.MinusToken, "-"],
    [ts.SyntaxKind.AsteriskToken, "*"],
    [ts.SyntaxKind.SlashToken, "/"],
    [ts.SyntaxKind.PercentToken, "%"],
    [ts.SyntaxKind.AsteriskAsteriskToken, "**"],
]);

const COMPOUND: ReadonlyMap<ts.SyntaxKind, string> = new Map([
    [ts.SyntaxKind.PlusEqualsToken, "+"],
    [ts.SyntaxKind.MinusEqualsToken, "-"],
    [ts.SyntaxKind.AsteriskEqualsToken, "*"],
    [ts.SyntaxKind.SlashEqualsToken, "/"],
    [ts.SyntaxKind.PercentEqualsToken, "%"],
]);

function arithKind(op: string, a: Value, b: Value): Value {
    if (op === "/") {
        return "num";
    }
    if (op === "**") {
        return a === "num" ? "num" : "int";
    }
    return a === "num" || b === "num" ? "num" : "int";
}

// What a type annotation holds.
function annotated(node: ts.TypeNode | undefined): Value | null {
    if (node === undefined) {
        return null;
    }
    switch (node.kind) {
        case ts.SyntaxKind.NumberKeyword:
            return "num";
        case ts.SyntaxKind.BooleanKeyword:
            return "bool";
        case ts.SyntaxKind.VoidKeyword:
            return "void";
        default:
    }
    if (ts.isUnionTypeNode(node)) {
        const kinds = node.types
            .filter(
                (t) => !(ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword),
            )
            .map(annotated);
        const [only] = kinds;
        return kinds.length === 1 && only === "entity" ? "entity" : null;
    }
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
        const names: Readonly<Record<string, Value>> = {
            int: "int",
            Entity: "entity",
            Vec3: "vec",
            Owner: "owner",
            Dir: "dir",
            Cell: "cell",
            Steer: "steer",
            Action: "action",
        };
        return names[node.typeName.text] ?? null;
    }
    return null;
}

interface Loop {
    readonly exit: Label;
    readonly next: Label;
}

class Lowering {
    readonly code: Op[] = [];
    locals = 0;
    private readonly funcs = new Map<ts.Symbol, Func>();
    private bindings = new Map<ts.Symbol, Binding>();
    private next = 0;
    private loops: Loop[] = [];
    private ret: Value = "void";
    private selfSymbol: ts.Symbol | undefined;
    private ctxSymbol: ts.Symbol | undefined;
    private nested = false;

    private readonly checker: ts.TypeChecker;
    private readonly reader: Reader;
    private readonly decls: Decls;
    private pending = new Map<ts.Symbol, Value>();

    constructor(checker: ts.TypeChecker, reader: Reader, decls: Decls) {
        this.checker = checker;
        this.reader = reader;
        this.decls = decls;
    }

    refuse(node: ts.Node, message: string): never {
        return this.reader.refuse(node, message);
    }

    emit(code: number, ...args: number[]): void {
        this.code.push({ code, args });
    }

    label(): Label {
        return { at: null, uses: [] };
    }

    place(l: Label): void {
        l.at = this.code.length;
    }

    jump(code: number, l: Label, extra: number[] = []): void {
        l.uses.push([this.code.length, 0]);
        this.emit(code, 0, ...extra);
    }

    resolve(labels: readonly Label[]): void {
        for (const l of labels) {
            for (const [at, arg] of l.uses) {
                const op = this.code[at];
                if (op !== undefined) {
                    op.args[arg] = l.at ?? 0;
                }
            }
        }
    }

    symbol(node: ts.Node): ts.Symbol | undefined {
        return this.checker.getSymbolAtLocation(node);
    }

    // ---------- the module ----------

    module(): void {
        const d = this.decls;
        const handlerOps: [number, ts.MethodDeclaration][] = [];
        this.emit(OP.Attach, d.header.attach === "instance" ? 1 : 0);
        HANDLERS.forEach((name, i) => {
            const h = d.handlers.get(name);
            if (h !== undefined) {
                handlerOps.push([this.code.length, h]);
                this.emit(OP.Handler, i + 1, 0);
            }
        });
        for (const f of d.fields) {
            this.emit(OP.Field, ELEMENT_KINDS.get(f.elem)?.code ?? 1, f.cap);
        }
        for (const p of d.params) {
            this.emit(OP.Param, p.value);
        }
        for (const n of d.needs) {
            const shape = NEEDS[n.kind];
            const bits = n.access.reduce((b, a) => b | (1 << (shape?.access.indexOf(a) ?? 0)), 0);
            this.emit(OP.Need, shape?.kind ?? 0, bits);
        }
        for (const i of d.header.inputs) {
            this.emit(OP.Input, ACTIONS.indexOf(i) + 1);
        }
        for (const r of d.header.random) {
            this.emit(OP.Random, hash(r));
        }
        for (const s of d.says) {
            this.emit(OP.Say, hash(s));
        }
        this.emit(OP.Push, 0);
        this.emit(OP.Return);
        this.collect();
        for (const [at, h] of handlerOps) {
            const op = this.code[at];
            if (op !== undefined) {
                op.args[1] = this.code.length;
            }
            this.handler(h);
        }
        for (const f of this.funcs.values()) {
            this.place(f.label);
            this.func(f);
        }
        this.resolve([...this.funcs.values()].map((f) => f.label));
        if (this.code.length > MAX_CODE) {
            this.refuse(this.reader.file, "the module is too long");
        }
    }

    // Every function declaration, at the top level or inside a handler.
    collect(): void {
        const visit = (node: ts.Node): void => {
            if (ts.isFunctionDeclaration(node)) {
                if (node.name === undefined || node.body === undefined) {
                    this.refuse(node, "a function has a name and a body");
                }
                const sym = this.symbol(node.name);
                if (sym === undefined) {
                    this.refuse(node, "the function has no name");
                }
                const params = node.parameters.map((p) => {
                    const kind = annotated(p.type);
                    if (
                        !ts.isIdentifier(p.name) ||
                        kind === null ||
                        kind === "void" ||
                        p.initializer !== undefined
                    ) {
                        return this.refuse(
                            p,
                            "a parameter is a plain name with an int, number, boolean, Entity or Vec3 type",
                        );
                    }
                    return kind;
                });
                const ret = node.type === undefined ? "void" : annotated(node.type);
                if (ret === null || ret === "vec") {
                    this.refuse(node, "a function returns int, number, boolean, Entity or nothing");
                }
                this.funcs.set(sym, {
                    node,
                    label: this.label(),
                    params,
                    width: 1 + params.reduce((n, k) => n + width(k), 0),
                    ret,
                });
            }
            ts.forEachChild(node, visit);
        };
        visit(this.reader.file);
    }

    begin(arity: number): void {
        this.bindings = new Map();
        this.loops = [];
        this.next = arity;
        this.locals = Math.max(this.locals, arity);
        this.emit(OP.Enter, arity);
    }

    handler(h: ts.MethodDeclaration): void {
        const name = ts.isIdentifier(h.name) ? h.name.text : "";
        const arity = name === "onStep" || name === "onSteer" ? 1 : 2;
        this.nested = false;
        this.begin(arity);
        const [ctx, self, third] = h.parameters;
        this.ctxSymbol = ctx === undefined ? undefined : this.symbol(ctx.name);
        this.selfSymbol = self === undefined ? undefined : this.symbol(self.name);
        if (third !== undefined) {
            const sym = this.symbol(third.name);
            if (sym !== undefined) {
                const kind =
                    name === "onInput" ? "action" : name === "onContact" ? "entities" : "events";
                this.bindings.set(sym, { slot: 1, kind });
            }
        }
        this.ret = name === "onSteer" ? "steer" : "void";
        if (h.body === undefined) {
            this.refuse(h, "a handler has a body");
        }
        this.body(h.body);
    }

    func(f: Func): void {
        this.nested = true;
        this.begin(f.width);
        const outer = ts.findAncestor(f.node, ts.isMethodDeclaration);
        const [ctx, self] = outer === undefined ? [] : outer.parameters;
        this.ctxSymbol = ctx === undefined ? undefined : this.symbol(ctx.name);
        this.selfSymbol = self === undefined ? undefined : this.symbol(self.name);
        let slot = 1;
        f.node.parameters.forEach((p, i) => {
            const sym = this.symbol(p.name);
            const kind = f.params[i] ?? "int";
            if (sym !== undefined) {
                this.bindings.set(sym, { slot, kind });
            }
            slot += width(kind);
        });
        this.ret = f.ret;
        if (f.node.body !== undefined) {
            this.body(f.node.body);
        }
    }

    body(block: ts.Block): void {
        this.infer(block);
        this.block(block);
        this.emit(OP.Push, 0);
        this.emit(OP.Return);
    }

    // ---------- kinds ----------

    // Settles each variable's kind before any code: its annotation, or its initialiser's kind,
    // widened to num when any assignment gives it a num.
    infer(block: ts.Block): void {
        const decls: ts.VariableDeclaration[] = [];
        const assigns: [ts.Identifier, ts.Expression | null, string][] = [];
        const visit = (node: ts.Node): void => {
            if (ts.isFunctionDeclaration(node)) {
                return;
            }
            if (ts.isVariableDeclaration(node)) {
                decls.push(node);
            } else if (ts.isBinaryExpression(node) && ts.isIdentifier(node.left)) {
                const op = node.operatorToken.kind;
                if (op === ts.SyntaxKind.EqualsToken) {
                    assigns.push([node.left, node.right, "="]);
                } else if (COMPOUND.has(op)) {
                    assigns.push([node.left, node.right, COMPOUND.get(op) ?? "+"]);
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(block);
        const kinds = new Map<ts.Symbol, Value>();
        this.pending = kinds;
        for (const d of decls) {
            const sym = this.symbol(d.name);
            if (sym === undefined || !ts.isIdentifier(d.name)) {
                this.refuse(d, "a variable is a plain name");
            }
            const of = ts.isForOfStatement(d.parent.parent)
                ? this.element(d.parent.parent.expression)
                : null;
            const kind =
                annotated(d.type) ??
                of ??
                (d.initializer === undefined ? "int" : this.kindOf(d.initializer));
            kinds.set(sym, kind === "null" ? "entity" : kind);
        }
        for (let changed = true; changed;) {
            changed = false;
            for (const [id, rhs, op] of assigns) {
                const sym = this.symbol(id);
                const now = sym === undefined ? undefined : kinds.get(sym);
                if (sym === undefined || now !== "int") {
                    continue;
                }
                const rk = rhs === null ? "int" : this.kindOf(rhs);
                const after = op === "=" ? rk : arithKind(op, now, rk);
                if (after === "num") {
                    kinds.set(sym, "num");
                    changed = true;
                }
            }
        }
    }

    fixed(node: ts.Expression): Static | null {
        if (ts.isIdentifier(node)) {
            const sym = this.symbol(node);
            if (sym !== undefined && sym === this.ctxSymbol) {
                return { tag: "ctx" };
            }
            const b = sym === undefined ? undefined : this.bindings.get(sym);
            return b !== undefined && "fixed" in b ? b.fixed : null;
        }
        if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) {
            return this.fixed(node.expression);
        }
        if (ts.isPropertyAccessExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
            const inner = node.expression;
            if (this.isSelf(inner.expression)) {
                const key = node.name.text;
                const d = this.decls;
                switch (inner.name.text) {
                    case "needs":
                        return this.found(
                            node,
                            "need",
                            d.needs.findIndex((n) => n.id === key),
                        );
                    case "random":
                        return this.found(node, "stream", d.header.random.indexOf(key));
                    case "text":
                        return this.found(node, "say", d.says.indexOf(key));
                    default:
                }
            }
        }
        return null;
    }

    found(node: ts.Node, tag: "need" | "stream" | "say", index: number): Static {
        if (index < 0) {
            this.refuse(node, `the header declares no such ${tag}`);
        }
        return { tag, index };
    }

    isSelf(node: ts.Expression): boolean {
        if (!ts.isIdentifier(node)) {
            return false;
        }
        const sym = this.symbol(node);
        return sym !== undefined && sym === this.selfSymbol;
    }

    // `self.state.<id>` as its field index.
    stateField(node: ts.Expression): number | null {
        if (
            ts.isPropertyAccessExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === "state" &&
            this.isSelf(node.expression.expression)
        ) {
            const i = this.decls.fields.findIndex((f) => f.id === node.name.text);
            if (i < 0) {
                this.refuse(node, `no state field ${node.name.text}`);
            }
            return i;
        }
        return null;
    }

    // `ctx.a.b` or `ctx.a` as the API name.
    apiName(node: ts.Expression): string | null {
        if (!ts.isPropertyAccessExpression(node)) {
            return null;
        }
        if (this.fixed(node.expression)?.tag === "ctx") {
            return node.name.text;
        }
        const inner = node.expression;
        if (ts.isPropertyAccessExpression(inner) && this.fixed(inner.expression)?.tag === "ctx") {
            return `${inner.name.text}.${node.name.text}`;
        }
        return null;
    }

    localKind(sym: ts.Symbol | undefined): Value | null {
        if (sym === undefined) {
            return null;
        }
        const b = this.bindings.get(sym);
        if (b !== undefined && "slot" in b) {
            return b.kind;
        }
        return this.pending.get(sym) ?? null;
    }

    element(node: ts.Expression): Value {
        const field = this.stateField(node);
        if (field !== null) {
            return this.decls.fields[field]?.elem ?? "int";
        }
        const k = this.kindOf(node);
        if (k === "entities") {
            return "entity";
        }
        if (k === "points") {
            return "vec";
        }
        if (k === "events") {
            return "event";
        }
        return this.refuse(node, "for...of goes over a state list or a list the API returned");
    }

    kindOf(node: ts.Expression): Value {
        if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) {
            return this.kindOf(node.expression);
        }
        if (ts.isNumericLiteral(node)) {
            return integral(Number(node.text)) ? "int" : "num";
        }
        if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
            return "bool";
        }
        if (node.kind === ts.SyntaxKind.NullKeyword) {
            return "null";
        }
        const fixed = this.fixed(node);
        if (fixed !== null) {
            return fixed.tag === "ctx" ? "void" : fixed.tag;
        }
        if (ts.isIdentifier(node)) {
            if (this.isSelf(node)) {
                return "entity";
            }
            return (
                this.localKind(this.symbol(node)) ??
                this.refuse(node, `\`${node.text}\` isn't a variable here`)
            );
        }
        if (ts.isPrefixUnaryExpression(node)) {
            return node.operator === ts.SyntaxKind.ExclamationToken
                ? "bool"
                : this.kindOf(node.operand);
        }
        if (ts.isPostfixUnaryExpression(node)) {
            return this.kindOf(node.operand);
        }
        if (ts.isConditionalExpression(node)) {
            return unify(this.kindOf(node.whenTrue), this.kindOf(node.whenFalse));
        }
        if (ts.isBinaryExpression(node)) {
            const op = node.operatorToken.kind;
            if (COMPARE.has(op)) {
                return "bool";
            }
            if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) {
                return this.logicKind(node);
            }
            const arith = ARITH.get(op);
            if (arith !== undefined) {
                return arithKind(arith, this.kindOf(node.left), this.kindOf(node.right));
            }
            return this.kindOf(node.right);
        }
        if (ts.isPropertyAccessExpression(node)) {
            return this.propertyKind(node);
        }
        if (ts.isElementAccessExpression(node)) {
            return this.element(node.expression);
        }
        if (ts.isCallExpression(node)) {
            return this.callKind(node);
        }
        return this.refuse(node, `${ts.SyntaxKind[node.kind]} is outside the subset`);
    }

    // The kind `a && b` or `a || b` gives: either operand can be the result.
    logicKind(node: ts.BinaryExpression): Value {
        const a = this.kindOf(node.left);
        const b = this.kindOf(node.right);
        const scalar = (k: Value) => k === "num" || INT_LIKE.has(k);
        if (!scalar(a) || !scalar(b) || a === "steer" || b === "steer") {
            return this.refuse(node, "&& and || take numbers, booleans and entities");
        }
        if (a === b || b === "null") {
            return a;
        }
        if (a === "null") {
            return b;
        }
        return a === "num" || b === "num" ? "num" : "int";
    }

    propertyKind(node: ts.PropertyAccessExpression): Value {
        const field = this.stateField(node);
        if (field !== null) {
            const f = this.decls.fields[field];
            return f === undefined || f.cap > 0 ? "void" : f.elem;
        }
        const api = this.apiName(node);
        if (api !== null && PROPERTIES.has(api)) {
            return CALLS[api]?.ret ?? "void";
        }
        const inner = node.expression;
        if (
            ts.isPropertyAccessExpression(inner) &&
            inner.name.text === "params" &&
            this.isSelf(inner.expression)
        ) {
            return "num";
        }
        const name = node.name.text;
        if (name === "length") {
            return "int";
        }
        if (["x", "y", "z"].includes(name) && this.kindOf(inner) === "vec") {
            return "num";
        }
        const part = EVENT_PARTS.find(([p]) => p === name);
        if (part !== undefined && this.kindOf(inner) === "event") {
            return part[1];
        }
        return this.refuse(node, `\`.${name}\` isn't something a module can read`);
    }

    callKind(node: ts.CallExpression): Value {
        const callee = node.expression;
        if (ts.isIdentifier(callee)) {
            const f = this.funcFor(callee);
            return f.ret;
        }
        const api = this.apiName(callee);
        if (api !== null) {
            const call = CALLS[api];
            if (call === undefined || PROPERTIES.has(api)) {
                return this.refuse(node, `ctx.${api} isn't in API major ${String(API_MAJOR)}`);
            }
            return call.ret;
        }
        if (ts.isPropertyAccessExpression(callee) && callee.name.text === "push") {
            return "void";
        }
        return this.refuse(node, "only API calls, local functions and list push can be called");
    }

    funcFor(callee: ts.Identifier): Func {
        const sym = this.symbol(callee);
        const f = sym === undefined ? undefined : this.funcs.get(sym);
        return f ?? this.refuse(callee, `\`${callee.text}\` isn't a function in this module`);
    }

    // ---------- statements ----------

    block(node: ts.Block): void {
        for (const s of node.statements) {
            this.statement(s);
        }
    }

    statement(s: ts.Statement): void {
        if (ts.isBlock(s)) {
            this.block(s);
        } else if (ts.isExpressionStatement(s)) {
            this.effect(s.expression);
        } else if (ts.isVariableStatement(s)) {
            this.variables(s.declarationList);
        } else if (ts.isIfStatement(s)) {
            const otherwise = this.label();
            const end = this.label();
            this.condition(s.expression);
            this.jump(OP.JumpIfZero, otherwise);
            this.statement(s.thenStatement);
            if (s.elseStatement !== undefined) {
                this.jump(OP.Jump, end);
            }
            this.place(otherwise);
            if (s.elseStatement !== undefined) {
                this.statement(s.elseStatement);
            }
            this.place(end);
            this.resolve([otherwise, end]);
        } else if (ts.isWhileStatement(s)) {
            const top = this.label();
            const exit = this.label();
            this.place(top);
            this.condition(s.expression);
            this.jump(OP.JumpIfZero, exit);
            this.loop({ exit, next: top }, s.statement);
            this.jump(OP.Jump, top);
            this.place(exit);
            this.resolve([top, exit]);
        } else if (ts.isForStatement(s)) {
            this.forLoop(s);
        } else if (ts.isForOfStatement(s)) {
            this.forOf(s);
        } else if (ts.isBreakStatement(s) || ts.isContinueStatement(s)) {
            const loop = this.loops[this.loops.length - 1];
            if (loop === undefined || s.label !== undefined) {
                this.refuse(s, "break and continue stay inside their own loop");
            }
            this.jump(OP.Jump, ts.isBreakStatement(s) ? loop.exit : loop.next);
        } else if (ts.isReturnStatement(s)) {
            this.returns(s);
        } else if (
            !ts.isFunctionDeclaration(s) &&
            !ts.isEmptyStatement(s) &&
            !ts.isTypeAliasDeclaration(s) &&
            !ts.isInterfaceDeclaration(s)
        ) {
            this.refuse(s, `${ts.SyntaxKind[s.kind]} is outside the subset`);
        }
    }

    loop(loop: Loop, body: ts.Statement): void {
        this.loops.push(loop);
        this.statement(body);
        this.loops.pop();
    }

    forLoop(s: ts.ForStatement): void {
        const top = this.label();
        const next = this.label();
        const exit = this.label();
        if (s.initializer !== undefined) {
            if (ts.isVariableDeclarationList(s.initializer)) {
                this.variables(s.initializer);
            } else {
                this.effect(s.initializer);
            }
        }
        this.place(top);
        if (s.condition !== undefined) {
            this.condition(s.condition);
            this.jump(OP.JumpIfZero, exit);
        }
        this.loop({ exit, next }, s.statement);
        this.place(next);
        if (s.incrementor !== undefined) {
            this.effect(s.incrementor);
        }
        this.jump(OP.Jump, top);
        this.place(exit);
        this.resolve([top, next, exit]);
    }

    forOf(s: ts.ForOfStatement): void {
        const list = s.initializer;
        const decl = ts.isVariableDeclarationList(list) ? list.declarations[0] : undefined;
        if (
            decl === undefined ||
            !ts.isIdentifier(decl.name) ||
            !ts.isVariableDeclarationList(list) ||
            list.declarations.length !== 1
        ) {
            return this.refuse(s, "for...of declares one plain variable");
        }
        const kind = this.element(s.expression);
        const field = this.stateField(s.expression);
        const index = this.alloc(1, s);
        let handle = -1;
        if (field === null) {
            handle = this.alloc(1, s);
            this.value(s.expression, this.kindOf(s.expression));
            this.emit(OP.Store, handle);
        }
        this.emit(OP.Push, 0);
        this.emit(OP.Store, index);
        const slot = this.bind(decl.name, kind, s);
        const top = this.label();
        const next = this.label();
        const exit = this.label();
        this.place(top);
        this.emit(OP.Load, index);
        if (field === null) {
            this.emit(OP.Load, handle);
            this.emit(OP.TempLen);
        } else {
            this.emit(OP.ListLen, field);
        }
        this.emit(OP.Lt);
        this.jump(OP.JumpIfZero, exit);
        if (field === null) {
            this.emit(OP.Load, handle);
            this.emit(OP.Load, index);
            this.emit(OP.TempGet, width(kind));
        } else {
            this.emit(OP.Load, index);
            this.emit(OP.ListGet, field);
        }
        this.storeSlots(slot, kind);
        this.loop({ exit, next }, s.statement);
        this.place(next);
        this.emit(OP.Load, index);
        this.emit(OP.Push, 1);
        this.emit(OP.Add);
        this.emit(OP.Store, index);
        this.jump(OP.Jump, top);
        this.place(exit);
        this.resolve([top, next, exit]);
    }

    alloc(n: number, at: ts.Node): number {
        const slot = this.next;
        this.next += n;
        if (this.next > MAX_LOCALS) {
            this.refuse(at, "the function uses too many variables");
        }
        this.locals = Math.max(this.locals, this.next);
        return slot;
    }

    bind(name: ts.Identifier, kind: Value, at: ts.Node): number {
        const sym = this.symbol(name);
        if (sym === undefined) {
            return this.refuse(name, "the variable has no name");
        }
        const slot = this.alloc(width(kind), at);
        this.bindings.set(sym, { slot, kind });
        return slot;
    }

    storeSlots(slot: number, kind: Value): void {
        for (let i = width(kind) - 1; i >= 0; i--) {
            this.emit(OP.Store, slot + i);
        }
    }

    variables(list: ts.VariableDeclarationList): void {
        const constant = (list.flags & ts.NodeFlags.Const) !== 0;
        for (const d of list.declarations) {
            if (!ts.isIdentifier(d.name)) {
                this.refuse(d, "a variable is a plain name");
            }
            const fixed = d.initializer === undefined ? null : this.fixed(d.initializer);
            if (fixed !== null) {
                const sym = this.symbol(d.name);
                if (!constant || sym === undefined || fixed.tag === "ctx") {
                    this.refuse(d, "a need, stream or say is held only in a const");
                }
                this.bindings.set(sym, { fixed });
                continue;
            }
            const sym = this.symbol(d.name);
            const kind = (sym === undefined ? undefined : this.pending.get(sym)) ?? "int";
            if (
                ["void", "steer", "need", "stream", "say", "state", "payload", "vars"].includes(
                    kind,
                )
            ) {
                this.refuse(d, "a variable holds a number, boolean, entity, Vec3 or list");
            }
            if (d.initializer === undefined) {
                for (let i = 0; i < width(kind); i++) {
                    this.emit(OP.Push, 0);
                }
            } else {
                this.value(d.initializer, kind);
            }
            const slot = this.bind(d.name, kind, d);
            this.storeSlots(slot, kind);
        }
    }

    returns(s: ts.ReturnStatement): void {
        if (s.expression === undefined) {
            if (this.ret !== "void") {
                this.refuse(s, "this function returns a value");
            }
            this.emit(OP.Push, 0);
        } else if (this.ret === "void") {
            this.refuse(s, "this function returns nothing");
        } else {
            this.value(s.expression, this.ret);
        }
        this.emit(OP.Return);
    }

    // An expression whose value is dropped.
    effect(node: ts.Expression): void {
        if (ts.isParenthesizedExpression(node)) {
            this.effect(node.expression);
            return;
        }
        if (ts.isBinaryExpression(node)) {
            const op = node.operatorToken.kind;
            if (op === ts.SyntaxKind.EqualsToken) {
                this.assign(node.left, (k) => {
                    this.value(node.right, k);
                });
                return;
            }
            const compound = COMPOUND.get(op);
            if (compound !== undefined) {
                this.assign(node.left, (k, load) => {
                    load();
                    this.arith(compound, k, node.right, node);
                });
                return;
            }
            if (op === ts.SyntaxKind.CommaToken) {
                this.effect(node.left);
                this.effect(node.right);
                return;
            }
        }
        if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
            const op = node.operator;
            if (op === ts.SyntaxKind.PlusPlusToken || op === ts.SyntaxKind.MinusMinusToken) {
                this.assign(node.operand, (k, load) => {
                    load();
                    this.emit(k === "num" ? OP.Num : OP.Push, 1);
                    const add = op === ts.SyntaxKind.PlusPlusToken;
                    this.emit(k === "num" ? (add ? OP.NumAdd : OP.NumSub) : add ? OP.Add : OP.Sub);
                });
                return;
            }
        }
        const kind = this.expr(node);
        for (let i = 0; i < width(kind); i++) {
            this.emit(OP.Pop);
        }
    }

    // A store to a variable, a state field or a state list item. `put` pushes the new value in
    // the target's kind; `load` pushes the old one.
    assign(target: ts.Expression, put: (kind: Value, load: () => void) => void): void {
        while (ts.isParenthesizedExpression(target)) {
            target = target.expression;
        }
        if (ts.isIdentifier(target)) {
            const sym = this.symbol(target);
            const b = sym === undefined ? undefined : this.bindings.get(sym);
            if (b === undefined || !("slot" in b)) {
                return this.refuse(target, `\`${target.text}\` can't be assigned here`);
            }
            put(b.kind, () => {
                this.loadSlots(b.slot, b.kind);
            });
            this.storeSlots(b.slot, b.kind);
            return;
        }
        const field = this.stateField(target);
        if (field !== null) {
            const f = this.decls.fields[field];
            if (f === undefined || f.cap > 0) {
                return this.refuse(target, "a list is changed through its items or push");
            }
            put(f.elem, () => {
                this.emit(OP.LoadField, field);
            });
            this.emit(OP.StoreField, field);
            return;
        }
        if (ts.isElementAccessExpression(target)) {
            const list = this.stateField(target.expression);
            const f = list === null ? undefined : this.decls.fields[list];
            if (list === null || f === undefined || f.cap === 0) {
                return this.refuse(target, "only a state list's items can be assigned");
            }
            const index = this.alloc(1, target);
            this.value(target.argumentExpression, "int");
            this.emit(OP.Store, index);
            this.emit(OP.Load, index);
            put(f.elem, () => {
                this.emit(OP.Load, index);
                this.emit(OP.ListGet, list);
            });
            this.emit(OP.ListSet, list);
            return;
        }
        this.refuse(target, "only variables, state fields and state list items can be assigned");
    }

    loadSlots(slot: number, kind: Value): void {
        for (let i = 0; i < width(kind); i++) {
            this.emit(OP.Load, slot + i);
        }
    }

    // ---------- expressions ----------

    // Pushes the expression's value as `want`.
    value(node: ts.Expression, want: Value): void {
        const literal = this.literal(node);
        if (literal !== null && (want === "num" || want === "int")) {
            if (want === "num" || !integral(literal)) {
                this.emit(OP.Num, literal === 0 ? 0 : literal);
                if (want === "int") {
                    this.emit(OP.ToInt);
                }
            } else {
                this.emit(OP.Push, literal);
            }
            return;
        }
        const kind = this.expr(node);
        this.convert(kind, want, node);
    }

    literal(node: ts.Expression): number | null {
        if (ts.isParenthesizedExpression(node)) {
            return this.literal(node.expression);
        }
        if (ts.isNumericLiteral(node)) {
            return Number(node.text);
        }
        if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
            const inner = this.literal(node.operand);
            return inner === null ? null : -inner;
        }
        return null;
    }

    convert(from: Value, to: Value, at: ts.Node): void {
        if (from === to || (INT_LIKE.has(from) && INT_LIKE.has(to) && to !== "num")) {
            return;
        }
        if (to === "num" && INT_LIKE.has(from)) {
            this.emit(OP.ToNum);
        } else if (from === "num" && INT_LIKE.has(to)) {
            this.emit(OP.ToInt);
        } else if (!((from === "entities" || from === "points") && from === to)) {
            this.refuse(at, `a ${from} is used where a ${to} goes`);
        }
    }

    // Pushes a value and returns its kind.
    expr(node: ts.Expression): Value {
        if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) {
            return this.expr(node.expression);
        }
        const literal = this.literal(node);
        if (literal !== null) {
            if (integral(literal)) {
                this.emit(OP.Push, literal);
                return "int";
            }
            this.emit(OP.Num, literal);
            return "num";
        }
        if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
            this.emit(OP.Push, node.kind === ts.SyntaxKind.TrueKeyword ? 1 : 0);
            return "bool";
        }
        if (node.kind === ts.SyntaxKind.NullKeyword) {
            this.emit(OP.Push, -1);
            return "null";
        }
        const fixed = this.fixed(node);
        if (fixed !== null) {
            if (fixed.tag === "ctx") {
                return this.refuse(node, "ctx is used only to call the API");
            }
            this.emit(OP.Push, fixed.index);
            return fixed.tag;
        }
        if (ts.isIdentifier(node)) {
            if (this.isSelf(node)) {
                this.emit(OP.Load, 0);
                return "entity";
            }
            const sym = this.symbol(node);
            const b = sym === undefined ? undefined : this.bindings.get(sym);
            if (b === undefined || !("slot" in b)) {
                return this.refuse(
                    node,
                    this.nested
                        ? `\`${node.text}\` isn't a variable of this function`
                        : `\`${node.text}\` isn't a variable here`,
                );
            }
            this.loadSlots(b.slot, b.kind);
            return b.kind;
        }
        if (ts.isPrefixUnaryExpression(node)) {
            return this.unary(node);
        }
        if (ts.isConditionalExpression(node)) {
            const kind = this.kindOf(node);
            const otherwise = this.label();
            const end = this.label();
            this.condition(node.condition);
            this.jump(OP.JumpIfZero, otherwise);
            this.value(node.whenTrue, kind);
            this.jump(OP.Jump, end);
            this.place(otherwise);
            this.value(node.whenFalse, kind);
            this.place(end);
            this.resolve([otherwise, end]);
            return kind;
        }
        if (ts.isBinaryExpression(node)) {
            return this.binary(node);
        }
        if (ts.isPropertyAccessExpression(node)) {
            return this.property(node);
        }
        if (ts.isElementAccessExpression(node)) {
            return this.item(node);
        }
        if (ts.isCallExpression(node)) {
            return this.call(node);
        }
        if (ts.isObjectLiteralExpression(node)) {
            return this.refuse(node, "an object literal goes only into ctx.emit");
        }
        return this.refuse(node, `${ts.SyntaxKind[node.kind]} is outside the subset`);
    }

    unary(node: ts.PrefixUnaryExpression): Value {
        switch (node.operator) {
            case ts.SyntaxKind.ExclamationToken:
                this.condition(node.operand);
                this.emit(OP.Not);
                return "bool";
            case ts.SyntaxKind.MinusToken: {
                const kind = this.expr(node.operand);
                if (kind === "num") {
                    this.emit(OP.NumNeg);
                    return "num";
                }
                this.convert(kind, "int", node);
                this.emit(OP.Neg);
                return "int";
            }
            case ts.SyntaxKind.PlusToken:
                return this.expr(node.operand);
            default:
                return this.refuse(node, "++ and -- stand only as statements");
        }
    }

    // Pushes 0 for false and anything else for true.
    condition(node: ts.Expression): void {
        this.test(this.expr(node), node);
    }

    // With a value of `kind` pushed, replaces it with 0 for false and anything else for true.
    test(kind: Value, node: ts.Expression): void {
        if (kind === "num") {
            this.emit(OP.Num, 0);
            this.emit(OP.NumEq);
            this.emit(OP.Not);
        } else if (kind === "entity" || kind === "null") {
            this.emit(OP.Push, -1);
            this.emit(OP.Eq);
            this.emit(OP.Not);
        } else if (!INT_LIKE.has(kind)) {
            this.refuse(node, `a ${kind} can't be a condition`);
        }
    }

    binary(node: ts.BinaryExpression): Value {
        const op = node.operatorToken.kind;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) {
            const short = this.label();
            const end = this.label();
            const and = op === ts.SyntaxKind.AmpersandAmpersandToken;
            const kind = this.logicKind(node);
            if (kind !== "bool") {
                // As in TypeScript, the result is the operand that decided.
                const slot = this.alloc(1, node);
                this.value(node.left, kind);
                this.emit(OP.Store, slot);
                this.emit(OP.Load, slot);
                this.test(kind, node.left);
                if (!and) {
                    this.emit(OP.Not);
                }
                this.jump(OP.JumpIfZero, short);
                this.value(node.right, kind);
                this.jump(OP.Jump, end);
                this.place(short);
                this.emit(OP.Load, slot);
                this.place(end);
                this.resolve([short, end]);
                return kind;
            }
            this.truth(node.left);
            if (!and) {
                this.emit(OP.Not);
            }
            this.jump(OP.JumpIfZero, short);
            this.truth(node.right);
            this.jump(OP.Jump, end);
            this.place(short);
            this.emit(OP.Push, and ? 0 : 1);
            this.place(end);
            this.resolve([short, end]);
            return "bool";
        }
        const compare = COMPARE.get(op);
        if (compare !== undefined) {
            this.compare(compare, node);
            return "bool";
        }
        const arith = ARITH.get(op);
        if (arith === undefined) {
            return this.refuse(
                node,
                `${ts.tokenToString(op) ?? "the operator"} is outside the subset`,
            );
        }
        const kind = arithKind(arith, this.kindOf(node.left), this.kindOf(node.right));
        if (arith === "**") {
            const times =
                power(node.right) ??
                this.refuse(node, "`**` takes only a whole number literal exponent up to 16");
            if (times === 0) {
                this.emit(OP.Push, 1);
                this.convert("int", kind, node);
                return kind;
            }
            const slot = this.alloc(1, node);
            this.value(node.left, kind);
            this.emit(OP.Store, slot);
            this.emit(OP.Load, slot);
            for (let i = 1; i < times; i++) {
                this.emit(OP.Load, slot);
                this.emit(kind === "num" ? OP.NumMul : OP.Mul);
            }
            return kind;
        }
        this.value(node.left, kind);
        this.arith(arith, kind, node.right, node);
        return kind;
    }

    // With the left operand pushed as `kind`, pushes the right and applies `op`.
    arith(op: string, kind: Value, right: ts.Expression, at: ts.Node): void {
        const num = kind === "num";
        if (!num && kind !== "int") {
            this.refuse(at, `arithmetic on a ${kind}`);
        }
        if (op === "/" && !num) {
            this.emit(OP.ToNum);
        }
        this.value(right, num || op === "/" ? "num" : "int");
        const ops: Readonly<Record<string, readonly [number, number]>> = {
            "+": [OP.Add, OP.NumAdd],
            "-": [OP.Sub, OP.NumSub],
            "*": [OP.Mul, OP.NumMul],
            "/": [OP.NumDiv, OP.NumDiv],
            "%": [OP.Rem, OP.NumRem],
        };
        const pair = ops[op] ?? this.refuse(at, `${op} is outside the subset`);
        this.emit(num ? pair[1] : pair[0]);
        if (op === "/" && !num) {
            this.emit(OP.ToInt);
        }
    }

    truth(node: ts.Expression): void {
        this.condition(node);
        this.emit(OP.Not);
        this.emit(OP.Not);
    }

    compare(op: "lt" | "le" | "gt" | "ge" | "eq" | "ne", node: ts.BinaryExpression): void {
        const action = ts.isStringLiteral(node.right)
            ? node.right
            : ts.isStringLiteral(node.left)
              ? node.left
              : null;
        if (action !== null) {
            const other = action === node.right ? node.left : node.right;
            if ((op !== "eq" && op !== "ne") || this.kindOf(other) !== "action") {
                this.refuse(action, "a string is compared only with === or !== to the action");
            }
        }
        const lk = action === node.left ? "action" : this.kindOf(node.left);
        const rk = action === node.right ? "action" : this.kindOf(node.right);
        if (op === "eq" || op === "ne") {
            if (action !== null) {
                this.expr(action === node.right ? node.left : node.right);
                const id = ACTIONS.indexOf(action.text) + 1;
                if (id === 0) {
                    this.refuse(action, `${action.text} isn't a pad action`);
                }
                this.emit(OP.Push, id);
                this.emit(OP.Eq);
            } else {
                const kind = unify(lk, rk);
                if (kind === "vec" || !(kind === "num" || INT_LIKE.has(kind))) {
                    this.refuse(node, `a ${kind} can't be compared`);
                }
                this.value(node.left, kind === "null" ? "entity" : kind);
                this.value(node.right, kind === "null" ? "entity" : kind);
                this.emit(kind === "num" ? OP.NumEq : OP.Eq);
            }
            if (op === "ne") {
                this.emit(OP.Not);
            }
            return;
        }
        const kind = lk === "num" || rk === "num" ? "num" : "int";
        const swap = op === "gt" || op === "ge";
        const [first, second] = swap ? [node.right, node.left] : [node.left, node.right];
        this.value(first, kind);
        this.value(second, kind);
        const strict = op === "lt" || op === "gt";
        if (kind === "num") {
            this.emit(strict ? OP.NumLt : OP.NumLe);
        } else {
            this.emit(strict ? OP.Lt : OP.Le);
        }
    }

    property(node: ts.PropertyAccessExpression): Value {
        const field = this.stateField(node);
        if (field !== null) {
            const f = this.decls.fields[field];
            if (f === undefined || f.cap > 0) {
                return this.refuse(node, "a list is read through its items, length or for...of");
            }
            this.emit(OP.LoadField, field);
            return f.elem;
        }
        const api = this.apiName(node);
        if (api !== null) {
            const call = CALLS[api];
            if (call === undefined || !PROPERTIES.has(api)) {
                return this.refuse(
                    node,
                    `ctx.${api} isn't a value in API major ${String(API_MAJOR)}`,
                );
            }
            this.emit(OP.Call, call.id);
            return call.ret;
        }
        const inner = node.expression;
        const name = node.name.text;
        if (
            ts.isPropertyAccessExpression(inner) &&
            inner.name.text === "params" &&
            this.isSelf(inner.expression)
        ) {
            const i = this.decls.params.findIndex((p) => p.id === name);
            if (i < 0) {
                return this.refuse(node, `no param ${name}`);
            }
            this.emit(OP.LoadParam, i);
            return "num";
        }
        if (name === "length") {
            const list = this.stateField(inner);
            if (list !== null) {
                this.emit(OP.ListLen, list);
                return "int";
            }
            const kind = this.expr(inner);
            if (kind !== "entities" && kind !== "points" && kind !== "events") {
                return this.refuse(node, "`.length` is read only from a list");
            }
            this.emit(OP.TempLen);
            return "int";
        }
        const inKind = this.kindOf(inner);
        const axis =
            inKind === "vec"
                ? ["x", "y", "z"].indexOf(name)
                : inKind === "event"
                  ? EVENT_PARTS.findIndex(([p]) => p === name)
                  : -1;
        if (axis >= 0) {
            const part = inKind === "vec" ? "num" : (EVENT_PARTS[axis]?.[1] ?? "entity");
            const local = ts.isIdentifier(inner) ? this.symbol(inner) : undefined;
            const b = local === undefined ? undefined : this.bindings.get(local);
            if (b !== undefined && "slot" in b) {
                this.emit(OP.Load, b.slot + axis);
                return part;
            }
            this.expr(inner);
            const picks: readonly (readonly number[])[] = [
                [OP.Pop, OP.Pop],
                [OP.Pop, OP.Swap, OP.Pop],
                [OP.Swap, OP.Pop, OP.Swap, OP.Pop],
            ];
            for (const op of picks[axis] ?? []) {
                this.emit(op);
            }
            return part;
        }
        return this.refuse(node, `\`.${name}\` isn't something a module can read`);
    }

    item(node: ts.ElementAccessExpression): Value {
        const field = this.stateField(node.expression);
        if (field !== null) {
            const f = this.decls.fields[field];
            if (f === undefined || f.cap === 0) {
                return this.refuse(node, "only a list has items");
            }
            this.value(node.argumentExpression, "int");
            this.emit(OP.ListGet, field);
            return f.elem;
        }
        const kind = this.expr(node.expression);
        if (kind !== "entities" && kind !== "points" && kind !== "events") {
            return this.refuse(node, "only a list has items");
        }
        this.value(node.argumentExpression, "int");
        const elem = kind === "points" ? "vec" : kind === "events" ? "event" : "entity";
        this.emit(OP.TempGet, width(elem));
        return elem;
    }

    call(node: ts.CallExpression): Value {
        const callee = node.expression;
        if (ts.isIdentifier(callee)) {
            const f = this.funcFor(callee);
            this.emit(OP.Load, 0);
            if (node.arguments.length !== f.params.length) {
                this.refuse(node, `${callee.text} takes ${String(f.params.length)} arguments`);
            }
            node.arguments.forEach((a, i) => {
                this.value(a, f.params[i] ?? "int");
            });
            f.label.uses.push([this.code.length, 0]);
            this.emit(OP.Invoke, 0, f.width);
            return f.ret === "void" ? this.dropVoid() : f.ret;
        }
        const api = this.apiName(callee);
        if (api !== null) {
            const call = CALLS[api];
            if (call === undefined || PROPERTIES.has(api)) {
                return this.refuse(node, `ctx.${api} isn't in API major ${String(API_MAJOR)}`);
            }
            const read = READS[api];
            if (read !== undefined && !this.decls.reads.has(read)) {
                this.refuse(node, `ctx.${api} reads ${read}, which the header's reads don't list`);
            }
            this.apiArgs(call, node);
            this.emit(OP.Call, call.id);
            return call.ret;
        }
        if (ts.isPropertyAccessExpression(callee) && callee.name.text === "push") {
            const list = this.stateField(callee.expression);
            const f = list === null ? undefined : this.decls.fields[list];
            const [arg] = node.arguments;
            if (
                list === null ||
                f === undefined ||
                f.cap === 0 ||
                arg === undefined ||
                node.arguments.length !== 1
            ) {
                return this.refuse(node, "push adds one item to a state list");
            }
            this.value(arg, f.elem);
            this.emit(OP.ListPush, list);
            return "void";
        }
        return this.refuse(node, "only API calls, local functions and list push can be called");
    }

    // A function with no value still returns one; it's dropped here.
    dropVoid(): Value {
        this.emit(OP.Pop);
        return "void";
    }

    apiArgs(call: Call, node: ts.CallExpression): void {
        const args = node.arguments;
        const vars = call.args.includes("vars");
        if (!vars && args.length !== call.args.length) {
            this.refuse(node, `this call takes ${String(call.args.length)} arguments`);
        }
        let need: NeedDecl | undefined;
        call.args.forEach((kind, i) => {
            const arg = args[i];
            if (kind === "vars") {
                const rest = args.slice(i);
                if (rest.length > 3) {
                    this.refuse(node, "say takes at most three values");
                }
                this.emit(OP.Push, rest.length);
                for (let j = 0; j < 3; j++) {
                    const v = rest[j];
                    if (v === undefined) {
                        this.emit(OP.Num, 0);
                    } else {
                        this.value(v, "num");
                    }
                }
                return;
            }
            if (arg === undefined) {
                this.refuse(node, `this call takes ${String(call.args.length)} arguments`);
            }
            if (kind === "need" || kind === "stream" || kind === "say") {
                const fixed = this.fixed(arg);
                if (fixed === null || fixed.tag !== kind) {
                    this.refuse(
                        arg,
                        `this argument is a ${kind} from the header, such as self.needs.name`,
                    );
                }
                if (fixed.tag === "need") {
                    need = this.decls.needs[fixed.index];
                }
                this.emit(OP.Push, fixed.index);
            } else if (kind === "state") {
                const states = need?.states ?? [];
                if (!ts.isStringLiteral(arg) || !states.includes(arg.text)) {
                    this.refuse(arg, `a state is one of ${states.join(", ")}`);
                }
                this.emit(OP.Push, states.indexOf(arg.text));
            } else if (kind === "payload") {
                this.payload(arg);
            } else {
                this.value(arg, kind);
            }
        });
    }

    payload(arg: ts.Expression): void {
        if (!ts.isObjectLiteralExpression(arg) || arg.properties.length > 4) {
            this.refuse(arg, "a payload is an object literal of at most four numbers");
        }
        this.emit(OP.Push, arg.properties.length);
        for (let i = 0; i < 4; i++) {
            const p = arg.properties[i];
            if (p === undefined) {
                this.emit(OP.Num, 0);
            } else if (ts.isPropertyAssignment(p)) {
                this.value(p.initializer, "num");
            } else {
                this.refuse(p, "a payload holds plain properties");
            }
        }
    }
}

const EMPTY = encode(API_MAJOR, 0, [
    { code: OP.Push, args: [0] },
    { code: OP.Return, args: [] },
]);

function failed(header: Header, diagnostics: Diagnostic[]): Compiled {
    const seen = new Set<string>();
    const unique = diagnostics
        .filter((d) => {
            const key = `${String(d.line)}:${d.message}`;
            return !seen.has(key) && Boolean(seen.add(key));
        })
        .sort((a, b) => a.line - b.line);
    return { bytecode: new Uint8Array(), header, diagnostics: unique };
}

export function compile(source: string, apiMajor: number): Compiled {
    if (apiMajor !== API_MAJOR) {
        return failed(empty(apiMajor), [
            { line: 1, message: `API major ${String(apiMajor)} is unknown` },
        ]);
    }
    const text = canonicalise(source);
    if (text === "") {
        return { bytecode: EMPTY, header: empty(apiMajor), diagnostics: [] };
    }
    const { program, file, found } = check(text);
    const outside = subset(file, text);
    const reader = new Reader(file);
    try {
        const decls = reader.decls(apiMajor);
        if (outside.length > 0 || found.length > 0) {
            return failed(decls.header, [...outside, ...found]);
        }
        const lowering = new Lowering(program.getTypeChecker(), reader, decls);
        lowering.module();
        return {
            bytecode: encode(apiMajor, lowering.locals, lowering.code),
            header: decls.header,
            diagnostics: [],
        };
    } catch (e) {
        if (e instanceof Refusal) {
            return failed(empty(apiMajor), [
                ...outside,
                ...found,
                { line: e.line, message: e.message },
            ]);
        }
        throw e;
    }
}
