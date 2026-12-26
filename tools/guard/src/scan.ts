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
        pattern: new RegExp(w("#\\s*!?\\s*\\[\\s*(al", "low|exp", "ect)\\s*\\("), "g"),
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
            w("(//|/\\*)\\s*(Stry", "ker\\s+(disable|restore)|(v8|c8|istanbul)\\s+ig", "nore)\\b"),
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

const tsMocking = new RegExp(w("\\b(vi|jest)\\s*\\.\\s*(do", "M|m)ock\\s*\\("), "g");
const mockLibraries = new Set([w("si", "non"), w("m", "sw"), "jest-mock", "testdouble"]);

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
    if (path !== mathFile) {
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
    for (const index of matches(tsMocking, source.code)) {
        add(index, "mocking", "mocking libraries are not used (build-plan.md 6.1)");
    }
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
): void {
    let inLints = false;
    let table = "";
    let offset = 0;
    for (const line of text.split("\n")) {
        const header = /^\s*\[([^\]]*)\]/.exec(line);
        if (header) {
            inLints = lintsHeader.test(line);
            table = (header[1] ?? "").replace(/\s/g, "");
        }
        const key = (/^\s*([\w.\s]+?)\s*=/.exec(line)?.[1] ?? "").replace(/\s/g, "");
        const own = unsafeAllowed && !header && engineUnsafeKey(table, key);
        if ((inLints || lintsKey.test(line)) && lowLevel.test(line) && !own) {
            add(offset, "suppression", "lint tables deny, forbid or inherit; they never lower one");
        }
        offset += line.length + 1;
    }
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

// A config deeper in the tree replaces or relaxes the shared one for the files beside it, so each
// lives only where monorepo.md puts it.
const configNames =
    /^(eslint\.config\.[cm]?[jt]s|\.prettierrc.*|prettier\.config\.[cm]?[jt]s|\.editorconfig|\.?(clippy|rustfmt)\.toml)$/;
const configPlaces = new Set([
    "eslint.config.js",
    "packages/config/eslint.config.js",
    "packages/config/prettier.config.js",
    "clippy.toml",
    "rustfmt.toml",
    ".cargo/config.toml",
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
        for (const index of matches(strictOff, text)) {
            add(index, "suppression", "a tsconfig never turns off a strict check");
        }
    }
}

// Cargo reads `.cargo/config` before `.cargo/config.toml` in the same folder, so only the root's
// `config.toml` is allowed.
const cargoConfig = /(^|\/)\.cargo\/config(\.toml)?$/;

// Lint levels lowered from the command line, which rustflags and the cargo and rustc command lines
// pass to every crate.
const lintFlags = new RegExp(
    w(
        "(?<![\\w-])(-A|-W|--cap-lints(?![\\w-])|--(force-)?wa",
        "rn(?![\\w-])|--al",
        "low(?![\\w-]))",
    ),
    "g",
);
const rustContext =
    /\bcargo\s+[\w-]|\brustc\b|\b(CARGO_ENCODED_RUSTFLAGS|RUSTFLAGS|RUSTDOCFLAGS)\b/;
const clippyRun = /\bcargo\s+clippy\b/;
const warningsDenied = /(?<![\w-])-D\s*warnings\b/;
const swallowed = [
    /\|\|\s*(true\b|:(?![^\s;&|)"'])|exit\s+0\b)/g,
    /\bcontinue-on-error\s*:\s*(?!false\b)/g,
];
const eslintWarnings = /\beslint\b[^\n;&|]*--max-warnings(\s*=\s*|\s+)(?!0(?![\w.-]))/g;

// harness/suites.toml is the one list of what CI and the hook run (build-plan.md 6.10); the package
// scripts, workflows, hooks and shell scripts are the other places a command is written down.
function commandFile(path: string): boolean {
    return (
        path === "harness/suites.toml" ||
        posix.basename(path) === "package.json" ||
        (inside(path, ".github") && /\.ya?ml$/.test(path)) ||
        inside(path, ".githooks") ||
        path.endsWith(".sh")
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

function scanCommands(
    text: string,
    add: (index: number, rule: string, message: string) => void,
): void {
    const code = withoutComments(text);
    for (const segment of segments(code)) {
        if (rustContext.test(segment.text)) {
            for (const index of matches(lintFlags, segment.text)) {
                add(segment.index + index, "suppression", "a command never lowers a lint level");
            }
        }
        if (clippyRun.test(segment.text) && !warningsDenied.test(segment.text)) {
            add(segment.index, "suppression", "clippy runs with -D warnings");
        }
    }
    for (const pattern of swallowed) {
        for (const index of matches(pattern, code)) {
            add(index, "suppression", "a check's failure is never swallowed");
        }
    }
    for (const index of matches(eslintWarnings, code)) {
        add(index, "suppression", "ESLint runs with --max-warnings 0");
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
        for (const index of matches(lintFlags, withoutComments(text))) {
            add(
                index,
                "suppression",
                "rustflags never lower a lint level; lints are in Cargo.toml",
            );
        }
    }
    if (commandFile(path)) {
        scanCommands(text, add);
    }
    if (name === "Cargo.toml") {
        const unsafeAllowed = path === engineManifest && exempt(abiFile, "unsafe_code", exceptions);
        scanCargoLints(text, unsafeAllowed, add);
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

function binary(content: string): boolean {
    return content.includes("\u0000");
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
        if (!binary(content)) {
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
        if (!binary(content)) {
            found.push(...scanFile(path, content, exceptions));
        }
    }
    return found;
}
