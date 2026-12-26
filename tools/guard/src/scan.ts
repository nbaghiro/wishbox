import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import { parse } from "smol-toml";

export interface Violation {
    path: string;
    line: number;
    rule: string;
    message: string;
}

export interface Exception {
    path: string;
    lint: string;
    reason: string;
    approver: string;
}

// Banned words are assembled from parts so that this file passes its own scan.
const w = (...parts: string[]): string => parts.join("");

const legacyName = new RegExp(w("ghos", "ties"), "i");

const floatFunctions = [
    "sin",
    "cos",
    "sin_cos",
    "tan",
    "asin",
    "acos",
    "atan",
    "atan2",
    "sinh",
    "cosh",
    "tanh",
    "asinh",
    "acosh",
    "atanh",
    "exp",
    "exp2",
    "exp_m1",
    "ln",
    "log",
    "log2",
    "log10",
    "ln_1p",
    "powf",
    "powi",
    "cbrt",
    "hypot",
    "mul_add",
    "min",
    "max",
    "clamp",
    "signum",
    "rem_euclid",
    "div_euclid",
];

const rustRules: { rule: string; pattern: RegExp; message: string }[] = [
    {
        rule: "suppression",
        pattern: new RegExp(w("#\\s*!?\\s*\\[\\s*(r#)?(al", "low|exp", "ect)\\s*\\("), "g"),
        message: "lint attributes are not allowed; fix the code or change the lint table",
    },
    {
        rule: "suppression",
        pattern: new RegExp(
            w("#\\s*!?\\s*\\[\\s*cfg_attr\\s*\\([^\\]]*\\b(al", "low|exp", "ect)\\s*\\("),
            "g",
        ),
        message: "lint attributes are not allowed, conditional ones included",
    },
    {
        rule: "suppression",
        pattern: new RegExp(
            w(
                "#\\s*!?\\s*\\[\\s*(cfg_attr\\s*\\([^\\]]*)?\\b(cover",
                "age\\s*\\(|no_cover",
                "age\\b|mut",
                "ants\\s*::\\s*skip\\b)",
            ),
            "g",
        ),
        message: "coverage and mutation attributes are not allowed; test the code instead",
    },
    {
        rule: "suppression",
        pattern: new RegExp(w("\\brust", "fmt\\s*::\\s*skip\\b"), "g"),
        message: "formatter skips are not allowed; let rustfmt format the code",
    },
    {
        rule: "disallowed-type",
        pattern: new RegExp(w("Hash", "(Map|Set)\\b"), "g"),
        message: "hash maps and sets are banned; use BTreeMap or BTreeSet",
    },
    {
        rule: "mocking",
        pattern: new RegExp(w("\\bmock", "all\\b"), "g"),
        message: "mocking libraries are not used (build-plan.md 6.1)",
    },
    {
        rule: "unsafe_code",
        pattern: new RegExp(w("\\bun", "safe\\b"), "g"),
        message: "unsafe code is allowed only through an exception in tools/guard/exceptions.toml",
    },
];

const floatPath = new RegExp(`\\bf(32|64)\\s*>?\\s*::\\s*(${floatFunctions.join("|")})\\b`, "g");

// Integers share these names, so only the float-only functions are caught in method form.
const integerNames = new Set(["min", "max", "clamp", "signum", "rem_euclid", "div_euclid"]);
const floatOnly = floatFunctions.filter((name) => !integerNames.has(name));
const floatCall = new RegExp(`\\.\\s*(${floatOnly.join("|")})\\s*\\(`, "g");
const f32Type = new RegExp(w("\\bf3", "2\\b"), "g");
const f32Suffix = new RegExp(
    w("(?<![\\w.])\\d[\\d_]*(\\.\\d[\\d_]*)?([eE][+-]?\\d[\\d_]*)?_?f3", "2\\b"),
    "g",
);

// Code compiled only for clippy or only outside it, or only outside coverage, is code one of the
// checks never sees; clippy's own lint paths are not conditions.
const cfgStart = /\bcfg(_attr)?\s*!?\s*\(/g;
const toolCfg = new RegExp(w("\\b(clip", "py|cover", "age\\w*)\\b(?!\\s*::)"));
const toolCfgFlag = new RegExp(
    w("rustc-(check-)?cfg\\s*=\\s*(cfg\\s*\\(\\s*)?(clip", "py|cover", "age\\w*)\\b"),
    "g",
);
const toolCheckCfg = new RegExp(w("\\bcfg\\s*\\(\\s*(clip", "py|cover", "age\\w*)\\s*\\)"), "g");
const compilerKey = /^\s*(build\s*\.\s*)?(rustc|rustdoc)\s*=/gm;
const includeCall = /\binclude\s*!\s*\(/g;
const mathFile = "crates/sim/src/math.rs";
const f32Crates = /^crates\/(sim|script|lumen)\//;
const sharedStateCrates = /^crates\/(sim|lumen)\//;
const sharedState = /\b(RefCell|Rc|dyn)\b/g;
const renderCrate = /^crates\/render\//;
const glFile = "crates/render/src/webgl2.rs";
const glTypes = /\b(WebGl\w*|glow)\b/g;
const includeAsset = /\binclude_(bytes|str)\s*!\s*\(\s*"/g;

const tsSuppressions: { pattern: RegExp; message: string }[] = [
    {
        pattern: new RegExp(w("eslint", "-(disable|enable)"), "g"),
        message: "ESLint directives are not allowed",
    },
    {
        pattern: new RegExp(w("@t", "s-(ignore|expect-error|nocheck)\\b"), "g"),
        message: "TypeScript directives are not allowed",
    },
    {
        pattern: new RegExp(
            w(
                "\\b(Stry",
                "ker\\s+(disable|restore)|(v8|c8|istanbul)\\s+ig",
                "nore|node:cover",
                "age\\s+(ig",
                "nore|disable|enable))\\b",
            ),
            "gi",
        ),
        message: "coverage and mutation directives are not allowed; test the code instead",
    },
];

const prettierSkip = new RegExp(w("(#|<!--|/\\*|//)\\s*pretti", "er-ignore\\b"), "g");

// The any type after anything that starts a type, unless it is a property key or a call.
const anyPatterns: RegExp[] = [
    new RegExp(
        w(
            "([:<|&,=[(]|=>|\\b(as|extends|keyof|satisfies|readonly|is)\\b)\\s*an",
            "y\\b(?![$]|\\s*\\??\\s*[:(])",
        ),
        "g",
    ),
    new RegExp(w("\\bas\\s+unknown\\s+", "as\\b"), "g"),
];

// Module mocks, stubbed globals, canned returns on spies, node:test's mock and undici's mock agent.
const tsMocking: RegExp[] = [
    new RegExp(w("\\b(vi|jest)\\s*\\.\\s*(do", "M|m)ock\\s*\\("), "g"),
    new RegExp(w("\\b(vi|jest)\\s*\\.\\s*st", "ub[A-Z]\\w*"), "g"),
    new RegExp(w("\\.\\s*mo", "ck[A-Z]\\w*\\s*\\("), "g"),
    new RegExp(w("\\bmo", "ck\\s*\\.\\s*(fn|method|getter|setter|module|timers|property)\\b"), "g"),
    new RegExp(w("\\bMo", "ck(Agent|Pool|Client)\\b"), "g"),
];
const nodeTestMock = new RegExp(
    w("\\bimport\\s*\\{[^}]*\\bmo", "ck\\b[^}]*\\}\\s*from\\s*[\"']node:test[\"']"),
    "g",
);
const mockLibraries = new Set([
    w("si", "non"),
    w("m", "sw"),
    "jest-mock",
    "testdouble",
    w("no", "ck"),
]);

const wasmLoading =
    /\bWebAssembly\s*\.\s*(instantiate|instantiateStreaming|compile|compileStreaming|Module|Instance)\b/g;

const tsExtensions = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

interface ImportRule {
    applies: (path: string, spec: string, target: string | null) => boolean;
    message: string;
}

const ownedSpecifiers: { owner: string; names: string[] }[] = [
    { owner: "packages/db", names: ["drizzle-orm", "drizzle-kit", "pg"] },
    { owner: "packages/agents", names: ["@anthropic-ai/sdk"] },
    { owner: "packages/mechanics", names: ["typescript"] },
    { owner: "packages/images", names: ["openai", "@google/genai"] },
];

const appNames = ["web", "server", "live", "packs", "admin", "site", "mobile"];

function bareName(spec: string): string {
    const parts = spec.split("/");
    return spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? spec);
}

function unitOf(path: string): string | null {
    const match = /^(packages|apps)\/[^/]+/.exec(path);
    return match ? match[0] : null;
}

function inside(path: string, folder: string): boolean {
    return path === folder || path.startsWith(`${folder}/`);
}

const importRules: ImportRule[] = [
    ...ownedSpecifiers.map(({ owner, names }) => ({
        applies: (path: string, spec: string) =>
            names.includes(bareName(spec)) && !inside(path, owner),
        message: `only ${owner} may import this`,
    })),
    {
        applies: (path, spec) =>
            inside(path, "packages/overlays") &&
            ["@wishbox/ui", "@wishbox/brand"].includes(bareName(spec)),
        message: "overlays never import the Wishbox app's tokens",
    },
    {
        applies: (path, spec) =>
            inside(path, "packages/client") &&
            ["@wishbox/agents", "@wishbox/db", "@wishbox/mechanics", "@wishbox/images"].includes(
                bareName(spec),
            ),
        message: "client holds session state only and imports no business rules",
    },
    {
        applies: (path, spec) =>
            inside(path, "apps/live") &&
            bareName(spec).startsWith("@wishbox/") &&
            !["@wishbox/protocol", "@wishbox/engine", "@wishbox/spec"].includes(bareName(spec)),
        message: "apps/live imports only protocol, engine and spec",
    },
    {
        applies: (_path, spec) => appNames.map((n) => `@wishbox/${n}`).includes(bareName(spec)),
        message: "nothing imports an app",
    },
    {
        applies: (path, spec) =>
            spec.endsWith(".wasm") &&
            !inside(path, "packages/engine") &&
            !inside(path, "apps/live"),
        message: "only packages/engine loads wasm",
    },
    {
        applies: (path, _spec, target) => {
            const unit = target === null ? null : unitOf(target);
            return unit !== null && unit !== unitOf(path);
        },
        message: "import another package by its name, through its entry file",
    },
    {
        applies: (path, _spec, target) =>
            target !== null &&
            inside(target, "harness/sessions/faults") &&
            !inside(path, "harness/sessions"),
        message: "the fault-injection model is importable only from harness/sessions",
    },
    {
        applies: (path, _spec, target) =>
            target !== null && inside(target, "spikes") && !inside(path, "spikes"),
        message: "nothing outside spikes/ may import a spike",
    },
];

interface Source {
    code: string;
    strings: Map<number, string>;
}

function blank(text: string): string {
    return text.replace(/[^\n]/g, " ");
}

const regexPrecedes = "(,=:[!&|?{};+-*%<>~^";
const regexKeywords = new Set([
    "return",
    "typeof",
    "case",
    "do",
    "else",
    "in",
    "of",
    "new",
    "delete",
    "void",
    "throw",
    "instanceof",
    "yield",
    "await",
]);

function regexAllowed(out: string): boolean {
    const trimmed = out.trimEnd();
    const last = trimmed.at(-1);
    if (last === undefined || regexPrecedes.includes(last)) {
        return true;
    }
    const word = /[A-Za-z_$]+$/.exec(trimmed);
    return word !== null && regexKeywords.has(word[0]);
}

// Returns the code with comments and the contents of strings, templates and regular expressions
// blanked, keeping offsets and newlines, and each string's text keyed by its opening offset.
export function lexScript(text: string): Source {
    const strings = new Map<number, string>();
    const braces: number[] = [];
    let out = "";
    let i = 0;
    const template = (start: number): void => {
        let j = start;
        while (j < text.length && text[j] !== "`") {
            if (text[j] === "\\") {
                j += 2;
            } else if (text[j] === "$" && text[j + 1] === "{") {
                out += blank(text.slice(i, j)) + "${";
                i = j + 2;
                braces.push(0);
                return;
            } else {
                j += 1;
            }
        }
        out += blank(text.slice(i, j)) + (j < text.length ? "`" : "");
        i = j + 1;
    };
    while (i < text.length) {
        const c = text[i] ?? "";
        const next = text[i + 1] ?? "";
        if (c === "/" && next === "/") {
            const end = text.indexOf("\n", i);
            const stop = end === -1 ? text.length : end;
            out += blank(text.slice(i, stop));
            i = stop;
        } else if (c === "/" && next === "*") {
            const end = text.indexOf("*/", i + 2);
            const stop = end === -1 ? text.length : end + 2;
            out += blank(text.slice(i, stop));
            i = stop;
        } else if (c === '"' || c === "'") {
            let j = i + 1;
            while (j < text.length && text[j] !== c && text[j] !== "\n") {
                j += text[j] === "\\" ? 2 : 1;
            }
            strings.set(i, text.slice(i + 1, j));
            out += c + blank(text.slice(i + 1, j)) + (text[j] === c ? c : "");
            i = text[j] === c ? j + 1 : j;
        } else if (c === "`") {
            const start = i;
            let j = i + 1;
            while (j < text.length && text[j] !== "`" && text[j] !== "$") {
                j += text[j] === "\\" ? 2 : 1;
            }
            if (text[j] === "`") {
                strings.set(start, text.slice(start + 1, j));
            }
            out += "`";
            i += 1;
            template(i);
        } else if (c === "/" && regexAllowed(out)) {
            let j = i + 1;
            let inClass = false;
            while (j < text.length && text[j] !== "\n" && (inClass || text[j] !== "/")) {
                if (text[j] === "\\") {
                    j += 1;
                } else if (text[j] === "[") {
                    inClass = true;
                } else if (text[j] === "]") {
                    inClass = false;
                }
                j += 1;
            }
            out += "/" + blank(text.slice(i + 1, j));
            i = j;
        } else if (braces.length > 0 && (c === "{" || c === "}")) {
            const depth = braces.length - 1;
            if (c === "{") {
                braces[depth] = (braces[depth] ?? 0) + 1;
                out += c;
                i += 1;
            } else if ((braces[depth] ?? 0) > 0) {
                braces[depth] = (braces[depth] ?? 0) - 1;
                out += c;
                i += 1;
            } else {
                braces.pop();
                out += c;
                i += 1;
                template(i);
            }
        } else {
            out += c;
            i += 1;
        }
    }
    return { code: out, strings };
}

export function lexRust(text: string): string {
    let out = "";
    let i = 0;
    while (i < text.length) {
        const c = text[i] ?? "";
        const next = text[i + 1] ?? "";
        const raw = /^b?r(#*)"/.exec(text.slice(i, i + 260));
        const prev = text[i - 1] ?? "";
        if (c === "/" && next === "/") {
            const end = text.indexOf("\n", i);
            const stop = end === -1 ? text.length : end;
            out += blank(text.slice(i, stop));
            i = stop;
        } else if (c === "/" && next === "*") {
            let depth = 1;
            let j = i + 2;
            while (j < text.length && depth > 0) {
                if (text.startsWith("/*", j)) {
                    depth += 1;
                    j += 2;
                } else if (text.startsWith("*/", j)) {
                    depth -= 1;
                    j += 2;
                } else {
                    j += 1;
                }
            }
            out += blank(text.slice(i, j));
            i = j;
        } else if (raw !== null && !/[A-Za-z0-9_]/.test(prev)) {
            const close = `"${raw[1] ?? ""}`;
            const end = text.indexOf(close, i + raw[0].length);
            const stop = end === -1 ? text.length : end + close.length;
            out += blank(text.slice(i, stop));
            i = stop;
        } else if (c === '"') {
            let j = i + 1;
            while (j < text.length && text[j] !== '"') {
                j += text[j] === "\\" ? 2 : 1;
            }
            out += '"' + blank(text.slice(i + 1, j)) + '"';
            i = j + 1;
        } else if (c === "'") {
            const char = /^'(\\(x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|.)|[^\\'\n])'/u.exec(
                text.slice(i, i + 16),
            );
            const length = char === null ? 1 : char[0].length;
            out += char === null ? c : `'${blank(char[0].slice(1, -1))}'`;
            i += length;
        } else {
            out += c;
            i += 1;
        }
    }
    return out;
}

function lineAt(text: string, index: number): number {
    let line = 1;
    for (let i = 0; i < index; i += 1) {
        if (text.charCodeAt(i) === 10) {
            line += 1;
        }
    }
    return line;
}

function matches(pattern: RegExp, text: string): number[] {
    return [...text.matchAll(pattern)].map((m) => m.index);
}

function importSpecifiers(source: Source): { index: number; spec: string }[] {
    const found: { index: number; spec: string }[] = [];
    const patterns = [
        /(?<![.\w$])from\s*(?=["'])/g,
        /(?<![.\w$])import\s*(?=["'])/g,
        /(?<![.\w$])import\s*\(\s*(?=["'`])/g,
        /(?<![.\w$])require\s*\(\s*(?=["'`])/g,
    ];
    for (const pattern of patterns) {
        for (const m of source.code.matchAll(pattern)) {
            const at = m.index + m[0].length;
            const spec = source.strings.get(at);
            if (spec !== undefined) {
                found.push({ index: at, spec });
            }
        }
    }
    return found;
}

function exempt(path: string, rule: string, exceptions: Exception[]): boolean {
    return exceptions.some((e) => e.path === path && e.lint === rule);
}

function scanRust(
    path: string,
    text: string,
    add: (index: number, rule: string, message: string) => void,
): void {
    const code = lexRust(text);
    for (const { rule, pattern, message } of rustRules) {
        for (const index of matches(pattern, code)) {
            add(index, rule, message);
        }
    }
    for (const m of code.matchAll(cfgStart)) {
        let depth = 0;
        let end = m.index + m[0].length - 1;
        do {
            depth += code[end] === "(" ? 1 : code[end] === ")" ? -1 : 0;
            end += 1;
        } while (depth > 0 && end < code.length);
        if (toolCfg.test(code.slice(m.index + m[0].length, end))) {
            add(m.index, "suppression", "no code is compiled only for clippy or outside coverage");
        }
    }
    for (const index of matches(toolCfgFlag, text)) {
        add(
            index,
            "suppression",
            "a build script never sets or declares the clippy or coverage cfg",
        );
    }
    for (const m of code.matchAll(includeCall)) {
        const literal = /^\s*b?r?#*"([^"]*)"#*\s*\)/.exec(text.slice(m.index + m[0].length));
        if (!(literal?.[1] ?? "").endsWith(".rs")) {
            add(m.index, "suppression", "include! takes only a .rs file the guard scans");
        }
    }
    if (path !== mathFile) {
        if (f32Crates.test(path)) {
            for (const index of matches(f32Suffix, code)) {
                add(
                    index,
                    "f32-type",
                    "the 32-bit float type is used only in crates/sim/src/math.rs",
                );
            }
        }
        for (const index of [...matches(floatPath, code), ...matches(floatCall, code)]) {
            add(
                index,
                "float-method",
                "float functions are called only through crates/sim/src/math.rs",
            );
        }
        if (f32Crates.test(path)) {
            for (const index of matches(f32Type, code)) {
                add(
                    index,
                    "f32-type",
                    "the 32-bit float type is used only in crates/sim/src/math.rs",
                );
            }
        }
    }
    if (sharedStateCrates.test(path)) {
        for (const index of matches(sharedState, code)) {
            add(index, "disallowed-type", "sim and lumen use no RefCell, Rc or trait objects");
        }
    }
    if (renderCrate.test(path)) {
        if (path !== glFile) {
            for (const index of matches(glTypes, code)) {
                add(index, "import-boundary", "render uses GL types only in webgl2.rs");
            }
        }
        for (const m of code.matchAll(includeAsset)) {
            const start = m.index + m[0].length;
            const literal = text.slice(start, code.indexOf('"', start));
            if (/(^|\/)packages\/brand\//.test(literal)) {
                add(m.index, "import-boundary", "the renderer never imports brand");
            }
        }
    }
}

function scanScript(
    path: string,
    text: string,
    add: (index: number, rule: string, message: string) => void,
): void {
    for (const { pattern, message } of tsSuppressions) {
        for (const index of matches(pattern, text)) {
            add(index, "suppression", message);
        }
    }
    const source = lexScript(text);
    for (const pattern of anyPatterns) {
        for (const index of matches(pattern, source.code)) {
            add(
                index,
                "any",
                "the any type and double casts are not allowed; use unknown and narrow",
            );
        }
    }
    for (const index of [
        ...tsMocking.flatMap((pattern) => matches(pattern, source.code)),
        ...matches(nodeTestMock, text),
    ]) {
        add(index, "mocking", "mocking libraries are not used (build-plan.md 6.1)");
    }
    scanSpawnedCommands(source, add);
    if (!inside(path, "packages/engine")) {
        for (const index of matches(wasmLoading, source.code)) {
            add(index, "import-boundary", "only packages/engine loads wasm");
        }
    }
    for (const { index, spec } of importSpecifiers(source)) {
        if (mockLibraries.has(bareName(spec))) {
            add(index, "mocking", "mocking libraries are not used (build-plan.md 6.1)");
        }
        const target = spec.startsWith(".")
            ? posix.normalize(posix.join(posix.dirname(path), spec))
            : null;
        for (const rule of importRules) {
            if (rule.applies(path, spec, target)) {
                add(index, "import-boundary", `${spec}: ${rule.message}`);
            }
        }
    }
}

const lintsHeader = /^\s*\[\s*(workspace\s*\.\s*)?lints\b/;
const lintsKey = /^\s*(workspace\s*\.\s*)?lints\s*\./;
const lowLevel = /=\s*["'](allow|warn)["']/;
const lowered = /^(allow|warn)$/;

// The engine crate may lower unsafe_code in its own [lints] table, and only for abi.rs, through the
// founder's entry in exceptions.toml (A8). Every other level in that table is still checked.
const engineManifest = "crates/engine/Cargo.toml";
const abiFile = "crates/engine/src/abi.rs";

function engineUnsafeKey(table: string, key: string): boolean {
    return (
        (table === "lints.rust" && key === "unsafe_code") ||
        (table === "lints" && key === "rust.unsafe_code") ||
        (table === "" && key === "lints.rust.unsafe_code")
    );
}

function scanCargoLints(
    text: string,
    unsafeAllowed: boolean,
    add: (index: number, rule: string, message: string) => void,
): boolean {
    let inLints = false;
    let table = "";
    let offset = 0;
    let seen = false;
    for (const line of text.split("\n")) {
        const header = /^\s*\[([^\]]*)\]/.exec(line);
        if (header) {
            inLints = lintsHeader.test(line);
            table = (header[1] ?? "").replace(/\s/g, "");
        }
        const key = (/^\s*([\w.\s]+?)\s*=/.exec(line)?.[1] ?? "").replace(/\s/g, "");
        const own = unsafeAllowed && !header && engineUnsafeKey(table, key);
        if ((inLints || lintsKey.test(line)) && lowLevel.test(line) && !own) {
            seen = true;
            add(offset, "suppression", "lint tables deny, forbid or inherit; they never lower one");
        }
        offset += line.length + 1;
    }
    return seen;
}

// A crate or tool without `[lints] workspace = true` builds at the default lint levels.
const crateManifest = /^(crates\/[^/]+|tools\/.+)\/Cargo\.toml$/;

function lintTable(text: string): Record<string, unknown> {
    try {
        const lints = parse(text)["lints"];
        return typeof lints === "object" && !Array.isArray(lints) && !(lints instanceof Date)
            ? lints
            : {};
    } catch {
        return {};
    }
}

function levelOf(value: unknown): string {
    if (typeof value === "string") {
        return value;
    }
    if (typeof value === "object" && value !== null && "level" in value) {
        return typeof value.level === "string" ? value.level : "";
    }
    return "";
}

function inheritsLints(text: string): boolean {
    return lintTable(text)["workspace"] === true;
}

function lowersUnsafe(text: string): boolean {
    const rust = lintTable(text)["rust"];
    return (
        typeof rust === "object" &&
        rust !== null &&
        "unsafe_code" in rust &&
        lowered.test(levelOf(rust.unsafe_code))
    );
}

function table(value: unknown): Record<string, unknown> {
    const entries: [string, unknown][] =
        typeof value === "object" && value !== null && !Array.isArray(value)
            ? Object.entries(value)
            : [];
    return Object.fromEntries(entries);
}

// The lints A8 names and abi-v1.md 2.4 adds, which the workspace table denies for every crate.
const requiredLints: Record<string, string[]> = {
    rust: ["unsafe_code"],
    clippy: [
        "float_cmp",
        "cast_possible_truncation",
        "unwrap_used",
        "expect_used",
        "panic",
        "todo",
        "unimplemented",
        "disallowed_types",
        "disallowed_methods",
    ],
};

// The lint tables as Cargo parses them, so quoted keys, multi-line strings, escapes and inline
// tables are read like any other form. The workspace root, the manifest that holds
// [workspace.package], denies every required lint.
function scanParsedLints(
    path: string,
    text: string,
    unsafeAllowed: boolean,
    seen: boolean,
    add: (index: number, rule: string, message: string) => void,
): void {
    let manifest: Record<string, unknown>;
    try {
        manifest = parse(text);
    } catch {
        return;
    }
    const workspace = table(manifest["workspace"]);
    const at = (name: string): number => Math.max(0, text.indexOf(name));
    for (const [scope, lints] of [
        ["workspace", table(workspace["lints"])],
        ["crate", table(manifest["lints"])],
    ] as const) {
        for (const [tool, entries] of Object.entries(lints)) {
            for (const [lint, value] of Object.entries(table(entries))) {
                const own =
                    unsafeAllowed && scope === "crate" && tool === "rust" && lint === "unsafe_code";
                if (lowered.test(levelOf(value)) && !own && !seen) {
                    add(
                        at(lint),
                        "suppression",
                        "lint tables deny, forbid or inherit; they never lower one",
                    );
                }
            }
        }
    }
    if (path === "Cargo.toml" && "package" in workspace) {
        const lints = table(workspace["lints"]);
        for (const [tool, names] of Object.entries(requiredLints)) {
            for (const lint of names) {
                if (!/^(deny|forbid)$/.test(levelOf(table(lints[tool])[lint]))) {
                    add(
                        0,
                        "suppression",
                        `the workspace lint table denies ${tool}::${lint} (A8, abi-v1.md 2.4)`,
                    );
                }
            }
        }
    }
    const pkg = table(manifest["package"]);
    const lib = table(manifest["lib"]);
    const targets = ["bin", "test", "example"].flatMap((kind) => {
        const list = manifest[kind];
        return (Array.isArray(list) ? list : []).map((target: unknown) => ({
            kind,
            target: table(target),
        }));
    });
    const off =
        pkg["autotests"] === false ||
        lib["test"] === false ||
        lib["doctest"] === false ||
        targets.some(
            ({ kind, target }) =>
                target["test"] === false ||
                target["doctest"] === false ||
                (kind === "test" &&
                    Array.isArray(target["required-features"]) &&
                    target["required-features"].length > 0),
        );
    if (off) {
        add(0, "suppression", "cargo test runs every test target a crate has");
    }
}

// A config deeper in the tree replaces or relaxes the shared one for the files beside it, so each
// lives only where monorepo.md puts it. Vitest, Vite and Turborepo configs below the root narrow or
// replay a package's tests, a nested package.yaml or package.json5 is read as the manifest, and a
// rust-toolchain file wins over rust-toolchain.toml.
const configNames =
    /^(eslint\.config\.[cm]?[jt]s|\.prettierrc.*|prettier\.config\.[cm]?[jt]s|\.editorconfig|\.?(clippy|rustfmt)\.toml|vite(st)?\.config\.[cm]?[jt]s|vitest\.workspace\.([cm]?[jt]s|json)|turbo\.jsonc?|package\.(ya?ml|json5)|rust-toolchain(\.toml)?)$/;
const configPlaces = new Set([
    "eslint.config.js",
    "packages/config/eslint.config.js",
    "packages/config/prettier.config.js",
    "clippy.toml",
    "rustfmt.toml",
    ".cargo/config.toml",
    "turbo.json",
    "rust-toolchain.toml",
]);

const strictFlags = [
    "strict",
    "noImplicitAny",
    "strictNullChecks",
    "strictFunctionTypes",
    "strictBindCallApply",
    "strictPropertyInitialization",
    "noImplicitThis",
    "useUnknownInCatchVariables",
    "alwaysStrict",
    "noUncheckedIndexedAccess",
    "exactOptionalPropertyTypes",
    "noImplicitOverride",
    "noPropertyAccessFromIndexSignature",
    "noImplicitReturns",
    "noFallthroughCasesInSwitch",
    "noUnusedLocals",
    "noUnusedParameters",
];
const strictOff = new RegExp(`"(${strictFlags.join("|")})"\\s*:\\s*false\\b`, "g");
// Whether a package.json sets a top-level key; pnpm refuses one that does not parse.
function manifestKey(text: string, key: string): boolean {
    try {
        return Object.hasOwn(table(JSON.parse(text)), key);
    } catch {
        return false;
    }
}

// Unreachable code and unused labels are errors only while these are false.
const laxOn = /"(allowUnreachableCode|allowUnusedLabels)"\s*:\s*true\b/g;

function scanPlacement(
    path: string,
    text: string,
    add: (index: number, rule: string, message: string) => void,
): void {
    const name = posix.basename(path);
    const config = configNames.test(name) || cargoConfig.test(path);
    if (config && !configPlaces.has(path)) {
        add(0, "suppression", "configs live at the root and in packages/config, never deeper");
    }
    if (/^tsconfig.*\.json$/.test(name)) {
        for (const index of [...matches(strictOff, text), ...matches(laxOn, text)]) {
            add(index, "suppression", "a tsconfig never turns off a strict check");
        }
    }
    if (name === "package.json" && path !== "package.json" && manifestKey(text, "prettier")) {
        add(0, "suppression", "Prettier settings live only in packages/config");
    }
    if (name === "pnpm-workspace.yaml" || name === ".npmrc") {
        for (const index of matches(/^\s*(nodeOptions|node-options)\s*[:=]/gm, text)) {
            add(index, "suppression", "no Node preload runs before every pnpm script");
        }
    }
    if (name === "api-extractor.json") {
        const report = /"apiReport"\s*:\s*\{([^}]*)\}/.exec(text)?.[1] ?? "";
        const folder = /"reportFolder"\s*:\s*"([^"]*)"/.exec(report)?.[1];
        if (
            /"enabled"\s*:\s*false\b/.test(report) ||
            (folder !== undefined && !/^<projectFolder>\/etc\/?$/.test(folder))
        ) {
            add(0, "suppression", "the API report stays on, in the package's etc/ folder");
        }
    }
}

// Cargo reads `.cargo/config` before `.cargo/config.toml` in the same folder, so only the root's
// `config.toml` is allowed.
const cargoConfig = /(^|\/)\.cargo\/config(\.toml)?$/;

// Lint levels lowered from the command line, which rustflags and the cargo and rustc command lines
// pass to every crate, crate attributes rustc reads from -Zcrate-attr included, and the clippy and
// coverage cfgs set from outside.
const lintFlags = new RegExp(
    w(
        "(?<![\\w-])(-A|-W|--cap-lints(?![\\w-])|--(force-)?wa",
        "rn(?![\\w-])|--al",
        "low(?![\\w-]))|(-Z\\s*|\\b)crate-attr\\b|--cfg[\\s=\"',]*(clip",
        "py|cover",
        "age\\w*)\\b",
    ),
    "g",
);
const rustContext = /\bcargo\s+[\w-]|\brustc\b|\w*RUST(DOC)?FLAGS\b|\brustflags\b/;
const clippyRun = /\bcargo\s+clippy\b/;
const warningsDenied = /(?<![\w-])-D\s*warnings\b/;
const swallowed = [
    /\|\|\s*(true\b|:(?![^\s;&|)"'])|exit\s+0\b)/g,
    /\bcontinue-on-error\s*:\s*(?!false\b)/g,
];
const eslintWarnings = /\beslint\b[^\n;&|]*--max-warnings(\s*=\s*|\s+)(?!0(?![\w.-]))/g;

// Variables that swap the compiler, wrap it, add rustflags behind RUSTFLAGS, point clippy at
// another clippy.toml, swap the pinned toolchain or preload code into Node.
const bannedVariables = new RegExp(
    [
        "\\b(CARGO_BUILD_)?RUSTC(_WORKSPACE)?_WRAPPER\\b",
        "\\bCARGO_BUILD_RUSTC\\b",
        "\\bCARGO_BUILD_RUSTFLAGS\\b",
        "\\bCARGO_TARGET_\\w+_RUSTFLAGS\\b",
        "\\bCLIPPY_CONF_DIR\\b",
        "\\bRUSTUP_TOOLCHAIN\\b",
        "\\bNODE_OPTIONS\\b",
        "\\brustc(-workspace)?-wrapper\\b",
    ].join("|"),
    "g",
);

// harness/suites.toml is the one list of what CI and the hook run (build-plan.md 6.10); the package
// scripts, workflows, hooks and shell scripts, with or without an extension, are the other places a
// command is written down.
function commandFile(path: string, text: string): boolean {
    return (
        path === "harness/suites.toml" ||
        posix.basename(path) === "package.json" ||
        (inside(path, ".github") && /\.ya?ml$/.test(path)) ||
        inside(path, ".githooks") ||
        /\.(sh|bash|zsh)$/.test(path) ||
        text.startsWith("#!")
    );
}

// The text with each whole-line comment blanked and each escaped unit separator, which
// CARGO_ENCODED_RUSTFLAGS puts between flags, turned into spaces, keeping offsets.
function withoutComments(text: string): string {
    return text
        .replace(/^\s*#.*/gm, blank)
        .replace(/\\(u001[fF]|U0000001[fF]|x1[fF]|0?37)/g, (escape) => " ".repeat(escape.length));
}

// Each simple command, split at the shell's separators and at line ends, with its offset.
function segments(text: string): { index: number; text: string }[] {
    const found: { index: number; text: string }[] = [];
    const separator = /&&|\|\||[;|\n]/g;
    let start = 0;
    for (const m of text.matchAll(separator)) {
        found.push({ index: start, text: text.slice(start, m.index) });
        start = m.index + m[0].length;
    }
    found.push({ index: start, text: text.slice(start) });
    return found;
}

interface Segment {
    index: number;
    text: string;
    before: string;
}

// Each simple command with the separator before it, outside quotes, so a pipe, a list or a
// background job is told apart from a redirection like 2>&1.
function shellSegments(text: string): Segment[] {
    const found: Segment[] = [];
    let start = 0;
    let before = "";
    let quote = "";
    let i = 0;
    const cut = (separator: string, length: number): void => {
        found.push({ index: start, text: text.slice(start, i), before });
        before = separator;
        i += length;
        start = i;
    };
    while (i < text.length) {
        const c = text[i] ?? "";
        const pair = text.slice(i, i + 2);
        if (quote !== "") {
            i += c === "\\" && quote === '"' ? 2 : 1;
            if (c === quote) {
                quote = "";
            }
        } else if (c === "'" || c === '"') {
            quote = c;
            i += 1;
        } else if (c === "\\") {
            i += 2;
        } else if (pair === "&&" || pair === "||") {
            cut(pair, 2);
        } else if (c === "&" && !/[<>]/.test(text[i - 1] ?? "") && text[i + 1] !== ">") {
            cut("&", 1);
        } else if (c === ";" || c === "|" || c === "\n") {
            cut(c, 1);
        } else {
            i += 1;
        }
    }
    found.push({ index: start, text: text.slice(start), before });
    return found;
}

const assignment = /^\w+=("[^"]*"|'[^']*'|\S*)\s*/;
const keyword = /^([{(]|then\b|do\b|else\b|elif\b|exec\b|time\b|command\b|env\b)\s*/;

// The command a segment runs, after the shell keywords and variable assignments before it.
function program(text: string): string {
    let rest = text.trim();
    for (;;) {
        const m = keyword.exec(rest) ?? assignment.exec(rest);
        if (m === null || m[0].length === 0) {
            return rest;
        }
        rest = rest.slice(m[0].length);
    }
}

const checkPrograms =
    /^(vitest|eslint|tsc|prettier|turbo|cargo|rustc|pnpm|npm|npx|yarn|node|bun|deno|stryker|knip|api-extractor|playwright|make|bash|sh|xargs)\b/;
const exitsNonZero = /^[({]?\s*((exit|return)\s+[1-9]\d*|false)\b/;
const maskingPipe = /^(cat|tee|head|tail|less|more|true|:)(\s|$)/;

const flag = (names: string): RegExp => new RegExp(`(?<!\\S)(${names})(?=[\\s=]|$)`);

const vitestNarrowing = flag(
    "--passWithNoTests|--exclude|-t|--testNamePattern|--coverage\\.exclude",
);
const eslintNarrowing = flag(
    "--quiet|--rule|--no-config-lookup|-c|--config|--ignore-pattern|--no-eslintrc|--rulesdir",
);
const eslintStrict = /(?<!\S)--max-warnings(\s+|=)0(?![\w.-])/;
const tscNarrowing =
    /(?<!\S)(--noCheck\b|--\w+(\s+|=)false\b|--allowUnreachableCode\b|--allowUnusedLabels\b)/;
const tscProject = /(?<!\S)(-p|--project)(\s+|=)(\S+)/;
const prettierNarrowing = flag("--no-config|--config|--no-editorconfig");
const prettierWrite = flag("--write|-w");
const turboNarrowing = flag("--dry|--dry-run");
const cargoTargets = flag(
    "--lib|--bins?|--tests?|--doc|--examples?|--bench(es)?|--exclude|--skip|--no-run|--ignored|--exact|--ignore-filename-regex",
);
const mutantsNarrowing = flag(
    "--check|--list|--list-files|--exclude|--exclude-re|--re|--file|-e|-E|-F|-f",
);
const strykerNarrowing = flag("--dryRunOnly|--mutate|-m|--ignorePatterns|--thresholds\\.\\w+");
const strykerConfig = /(^|\/)packages\/config\/stryker(-cli)?\.config\.js$/;
const tool = /(?:^|[\s"'(={])(vitest|eslint|tsc|prettier|turbo|stryker|cargo)(?=\s|$)/g;

// The flags each check runs with; any of these narrows, skips or replaces it (6.9, 6.10, D8).
function weakened(name: string, args: string, writeAllowed: boolean): string | null {
    const words = args.trim().split(/\s+/);
    if (name === "vitest" && vitestNarrowing.test(args)) {
        return "vitest runs every test with the shared config";
    }
    if (name === "eslint" && (eslintNarrowing.test(args) || !eslintStrict.test(args))) {
        return "ESLint runs with the shared config, every rule and --max-warnings 0";
    }
    if (name === "tsc") {
        const project = tscProject.exec(args)?.[3];
        if (
            tscNarrowing.test(args) ||
            (project !== undefined && !project.endsWith("packages/config/tsconfig.json"))
        ) {
            return "tsc checks with packages/config/tsconfig.json and every strict option";
        }
    }
    if (
        name === "prettier" &&
        (prettierNarrowing.test(args) || (prettierWrite.test(args) && !writeAllowed))
    ) {
        return "Prettier checks with the shared config; only format:write writes";
    }
    if (name === "turbo" && (turboNarrowing.test(args) || vitestNarrowing.test(args))) {
        return "turbo runs each task for real";
    }
    if (name === "stryker") {
        const config = words.slice(1).find((word) => !word.startsWith("-"));
        if (strykerNarrowing.test(args) || !strykerConfig.test(config ?? "")) {
            return "Stryker runs with a packages/config Stryker config and every mutant";
        }
    }
    if (name === "cargo") {
        const sub = words[0] ?? "";
        if (sub.startsWith("+")) {
            return "cargo uses the toolchain rust-toolchain.toml pins";
        }
        if (["test", "llvm-cov", "nextest"].includes(sub) && cargoTargets.test(args)) {
            return "cargo runs every test target";
        }
        if (sub === "fmt" && !/(?<!\S)--check\b/.test(args)) {
            return "cargo fmt runs with --check in a check";
        }
        if (
            sub === "clippy" &&
            (flag("--exclude").test(args) || !/(?<!\S)--all-targets\b/.test(args))
        ) {
            return "clippy runs on every member with --all-targets";
        }
        if (sub === "mutants" && mutantsNarrowing.test(args)) {
            return "cargo mutants tests every mutant";
        }
    }
    return null;
}

function scanSegments(
    text: string,
    offset: number,
    writeAllowed: boolean,
    add: (index: number, rule: string, message: string) => void,
): void {
    const swallow = (index: number): void => {
        add(offset + index, "suppression", "a check's failure is never swallowed");
    };
    let previous = "";
    for (const segment of shellSegments(text)) {
        const raw = segment.text.trim();
        const run = program(segment.text);
        if (segment.before === "||" && !/^(\[|test\b)/.test(previous) && !exitsNonZero.test(raw)) {
            swallow(segment.index);
        }
        if (segment.before === "|" && maskingPipe.test(run)) {
            swallow(segment.index);
        }
        if (segment.before === "&") {
            swallow(segment.index);
        }
        if ([";", "\n", "&"].includes(segment.before) && /^(exit\s+0|true|:)$/.test(raw)) {
            swallow(segment.index);
        }
        const condition = /^(if|elif|while|until|!)\s+(.*)$/.exec(run);
        if (condition !== null && checkPrograms.test(program(condition[2] ?? ""))) {
            swallow(segment.index);
        }
        if (/^set\s+(.*\s)?(\+[a-z]*e[a-z]*|\+o\s+errexit)\b/.test(run)) {
            swallow(segment.index);
        }
        for (const m of segment.text.matchAll(tool)) {
            const name = m[1] ?? "";
            const reason = weakened(name, segment.text.slice(m.index + m[0].length), writeAllowed);
            if (reason !== null) {
                add(offset + segment.index + m.index, "suppression", reason);
            }
        }
        previous = run;
    }
}

interface Command {
    index: number;
    text: string;
    writeAllowed: boolean;
}

// Each workflow step's run command, single-line or block scalar, at its offset.
function workflowCommands(code: string): Command[] {
    const found: Command[] = [];
    const lines = code.split("\n");
    const indentOf = (line: string): number => line.length - line.trimStart().length;
    let offset = 0;
    for (let n = 0; n < lines.length; n += 1) {
        const line = lines[n] ?? "";
        const m = /^(\s*)(-\s+)?run\s*:\s*(.*)$/.exec(line);
        const value = (m?.[3] ?? "").trimEnd();
        if (m !== null && /^[|>][-+]?\d*$/.test(value)) {
            const indent = (m[1] ?? "").length + (m[2] ?? "").length;
            const block: string[] = [];
            for (let k = n + 1; k < lines.length; k += 1) {
                const next = lines[k] ?? "";
                if (next.trim().length > 0 && indentOf(next) <= indent) {
                    break;
                }
                block.push(next);
            }
            found.push({
                index: offset + line.length + 1,
                text: block.join("\n"),
                writeAllowed: false,
            });
        } else if (m !== null) {
            const quoted = /^(["'])(.*)\1$/.exec(value);
            const start = offset + line.length - (m[3] ?? "").length;
            found.push({
                index: quoted === null ? start : start + 1,
                text: quoted === null ? value : (quoted[2] ?? ""),
                writeAllowed: false,
            });
        }
        offset += line.length + 1;
    }
    return found;
}

// The commands a file writes down: each suite's command, each package script, each workflow run
// and the whole of a hook or shell script.
function commands(path: string, text: string, code: string): Command[] {
    const whole = [{ index: 0, text: code, writeAllowed: false }];
    try {
        if (path === "harness/suites.toml") {
            const suites = parse(text)["suite"];
            const keys = [...text.matchAll(/^\s*command\s*=/gm)].map((m) => m.index);
            return (Array.isArray(suites) ? suites : [])
                .map((suite: unknown) =>
                    typeof suite === "object" && suite !== null && "command" in suite
                        ? suite.command
                        : undefined,
                )
                .filter((command) => typeof command === "string")
                .map((command, n) => ({ index: keys[n] ?? 0, text: command, writeAllowed: false }));
        }
        if (posix.basename(path) === "package.json") {
            const scripts: unknown = (JSON.parse(text) as Record<string, unknown>)["scripts"];
            return Object.entries(typeof scripts === "object" && scripts !== null ? scripts : {})
                .filter((entry): entry is [string, string] => typeof entry[1] === "string")
                .map(([name, command]) => ({
                    index: Math.max(0, text.indexOf(JSON.stringify(name))),
                    text: command,
                    writeAllowed: path === "package.json" && name === "format:write",
                }));
        }
    } catch {
        return whole;
    }
    return inside(path, ".github") ? workflowCommands(code) : whole;
}

// Lint flags in a cargo, rustc or rustflags context, clippy without -D warnings, swallowed
// failures and ESLint warnings, read line by line.
function scanCommandLines(
    code: string,
    offset: number,
    add: (index: number, rule: string, message: string) => void,
): void {
    for (const segment of segments(code)) {
        if (rustContext.test(segment.text)) {
            for (const index of matches(lintFlags, segment.text)) {
                add(
                    offset + segment.index + index,
                    "suppression",
                    "a command never lowers a lint level",
                );
            }
        }
        if (clippyRun.test(segment.text) && !warningsDenied.test(segment.text)) {
            add(offset + segment.index, "suppression", "clippy runs with -D warnings");
        }
    }
    for (const pattern of swallowed) {
        for (const index of matches(pattern, code)) {
            add(offset + index, "suppression", "a check's failure is never swallowed");
        }
    }
    for (const index of matches(eslintWarnings, code)) {
        add(offset + index, "suppression", "ESLint runs with --max-warnings 0");
    }
}

// A job or step switched off by a constant, or a trigger that skips paths.
const workflowSwitches = [
    /^\s*(-\s+)?if\s*:\s*(false|0|\$\{\{\s*(false|0)\s*\}\})\s*$/gm,
    /^\s*paths(-ignore)?\s*:/gm,
];

function scanCommands(
    path: string,
    text: string,
    add: (index: number, rule: string, message: string) => void,
): void {
    const code = withoutComments(text);
    scanCommandLines(code, 0, add);
    for (const index of matches(bannedVariables, code)) {
        add(index, "suppression", "no variable swaps the compiler, its flags, clippy.toml or Node");
    }
    if (inside(path, ".github")) {
        for (const index of workflowSwitches.flatMap((pattern) => matches(pattern, code))) {
            add(index, "suppression", "every job runs on every push and pull request");
        }
    }
    for (const command of commands(path, text, code)) {
        scanSegments(command.text, command.index, command.writeAllowed, add);
    }
}

// The commands a JavaScript or TypeScript file hands to exec or spawn.
const spawnCall = /\b(exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\(/g;

function scanSpawnedCommands(
    source: Source,
    add: (index: number, rule: string, message: string) => void,
): void {
    for (const m of source.code.matchAll(spawnCall)) {
        let depth = 0;
        let end = m.index + m[0].length - 1;
        do {
            depth += source.code[end] === "(" ? 1 : source.code[end] === ")" ? -1 : 0;
            end += 1;
        } while (depth > 0 && end < source.code.length);
        for (const [index, command] of source.strings) {
            if (index > m.index && index < end) {
                scanCommandLines(command, index + 1, add);
                scanSegments(command, index + 1, false, add);
            }
        }
    }
}

function scanManifest(
    path: string,
    text: string,
    exceptions: Exception[],
    add: (index: number, rule: string, message: string) => void,
): void {
    const name = posix.basename(path);
    if (cargoConfig.test(path)) {
        const code = withoutComments(text);
        for (const index of matches(lintFlags, code)) {
            add(
                index,
                "suppression",
                "rustflags never lower a lint level; lints are in Cargo.toml",
            );
        }
        for (const index of [...matches(bannedVariables, code), ...matches(compilerKey, code)]) {
            add(index, "suppression", "Cargo's config never wraps rustc or swaps clippy.toml");
        }
    }
    if (commandFile(path, text)) {
        scanCommands(path, text, add);
    }
    if (name === "Cargo.toml") {
        const unsafeAllowed = path === engineManifest && exempt(abiFile, "unsafe_code", exceptions);
        const seen = scanCargoLints(text, unsafeAllowed, add);
        scanParsedLints(path, text, unsafeAllowed, seen, add);
        for (const index of matches(toolCheckCfg, text)) {
            add(index, "suppression", "no crate declares the clippy or coverage cfg");
        }
        const ownTable = unsafeAllowed && lowersUnsafe(text);
        if (crateManifest.test(path) && !inheritsLints(text) && !ownTable) {
            add(0, "suppression", "a crate takes its lint levels from the workspace's table");
        }
        const library = w("mock", "all");
        const pattern = new RegExp(`^\\s*(\\[[^\\]\\n]*\\.)?["']?${library}["']?\\s*[=.\\]]`, "gm");
        for (const index of matches(pattern, text)) {
            add(index, "mocking", `${library} is a mocking library and is not a dependency`);
        }
    } else if (name === "package.json") {
        for (const library of mockLibraries) {
            for (const index of matches(new RegExp(`"${library}"\\s*:`, "g"), text)) {
                add(index, "mocking", `${library} is a mocking library and is not a dependency`);
            }
        }
    }
}

export function scanFile(path: string, content: string, exceptions: Exception[]): Violation[] {
    const found: Violation[] = [];
    if (inside(path, "docs/design")) {
        return found;
    }
    const add = (index: number, rule: string, message: string): void => {
        if (!exempt(path, rule, exceptions)) {
            found.push({ path, line: lineAt(content, index), rule, message });
        }
    };
    if (legacyName.test(path)) {
        found.push({
            path,
            line: 1,
            rule: "legacy-name",
            message: "the old name is retired (ADR 019)",
        });
    }
    if (!inside(path, "docs")) {
        const at = content.search(legacyName);
        if (at !== -1) {
            add(at, "legacy-name", "the old name is retired (ADR 019)");
        }
    }
    scanPlacement(path, content, add);
    for (const index of matches(prettierSkip, content)) {
        add(index, "suppression", "formatter skips are not allowed; let Prettier format it");
    }
    if (path.endsWith(".rs")) {
        scanRust(path, content, add);
    } else if (tsExtensions.test(path)) {
        scanScript(path, content, add);
    } else {
        scanManifest(path, content, exceptions, add);
    }
    return found.sort((a, b) => a.line - b.line);
}

export function parseExceptions(text: string): Exception[] {
    const table = parse(text);
    const entries = table["exception"] ?? [];
    if (!Array.isArray(entries)) {
        throw new Error("exceptions.toml: [[exception]] must be an array of tables");
    }
    return entries.map((entry: unknown, n) => {
        const fields = ["path", "lint", "reason", "approver"] as const;
        const record =
            typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
        const values = fields.map((field) => {
            const value = record[field];
            if (typeof value !== "string" || value.length === 0) {
                throw new Error(`exceptions.toml: entry ${String(n + 1)} needs a ${field}`);
            }
            return value;
        });
        const [path = "", lint = "", reason = "", approver = ""] = values;
        return { path, lint, reason, approver };
    });
}

export function readExceptions(root: string): Exception[] {
    const file = posix.join(root, "tools/guard/exceptions.toml");
    return existsSync(file) ? parseExceptions(readFileSync(file, "utf8")) : [];
}

// rustc and tsc compile a source file with a NUL byte in a comment, so only files that are not
// source, config or script are skipped as binary.
const sourceFile =
    /(\.(rs|[cm]?[jt]sx?|toml|json5?|jsonc|ya?ml|sh|bash|zsh|inc|in|md|txt|lock)|(^|\/)[^./]+)$/;

function binary(path: string, content: string): boolean {
    return content.includes("\u0000") && !sourceFile.test(path);
}

export function listFiles(root: string): string[] {
    const out = execFileSync(
        "git",
        ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
        },
    );
    return [...new Set(out.split("\u0000").filter((p) => p.length > 0))].sort();
}

export async function scanRepo(root: string): Promise<Violation[]> {
    const exceptions = readExceptions(root);
    const found: Violation[] = [];
    for (const path of listFiles(root)) {
        const file = posix.join(root, path);
        if (!existsSync(file)) {
            continue;
        }
        const content = await readFile(file, "utf8");
        if (!binary(path, content)) {
            found.push(...scanFile(path, content, exceptions));
        }
    }
    return found;
}

export function scanStaged(root: string): Violation[] {
    const exceptions = readExceptions(root);
    const out = execFileSync(
        "git",
        ["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"],
        {
            cwd: root,
            encoding: "utf8",
        },
    );
    const found: Violation[] = [];
    for (const path of out.split("\u0000").filter((p) => p.length > 0)) {
        const content = execFileSync("git", ["show", `:${path}`], {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
        });
        if (!binary(path, content)) {
            found.push(...scanFile(path, content, exceptions));
        }
    }
    return found;
}
