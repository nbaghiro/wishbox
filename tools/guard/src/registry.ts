import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";
import { cfgValue, lexRust, lexScript, topLevel } from "./scan.ts";

export interface KnownFailure {
    case: string;
    reason: string;
}

export interface Invariant {
    id: string;
    statement: string;
    source: string;
    test: string;
    name: string;
}

export type Outcome = "pass" | "fail";

function entries<K extends string>(
    text: string,
    file: string,
    table: string,
    fields: readonly K[],
): Record<K, string>[] {
    const list = parse(text)[table] ?? [];
    if (!Array.isArray(list)) {
        throw new Error(`${file}: [[${table}]] must be an array of tables`);
    }
    return list.map((entry: unknown, n) => {
        const record =
            typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
        const out: Partial<Record<K, string>> = {};
        for (const field of fields) {
            const value = record[field];
            if (typeof value !== "string" || value.length === 0) {
                throw new Error(`${file}: entry ${String(n + 1)} needs a ${field}`);
            }
            out[field] = value;
        }
        return out as Record<K, string>;
    });
}

export function parseKnownFailures(text: string): KnownFailure[] {
    return entries(text, "known-failures.toml", "failure", ["case", "reason"] as const);
}

export function checkKnownFailures(
    failures: KnownFailure[],
    outcomes: ReadonlyMap<string, Outcome>,
): string[] {
    const errors: string[] = [];
    const seen = new Set<string>();
    for (const failure of failures) {
        if (seen.has(failure.case)) {
            errors.push(`${failure.case} is listed twice in known-failures.toml`);
            continue;
        }
        seen.add(failure.case);
        const outcome = outcomes.get(failure.case);
        if (outcome === undefined) {
            errors.push(`${failure.case} is listed as a known failure but no longer exists`);
        } else if (outcome === "pass") {
            errors.push(`${failure.case} now passes; remove it from known-failures.toml`);
        }
    }
    return errors;
}

export function parseInvariants(text: string): Invariant[] {
    return entries(text, "invariants.toml", "invariant", [
        "id",
        "statement",
        "source",
        "test",
        "name",
    ] as const);
}

function escape(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// One Rust attribute, with one level of nested brackets for arguments such as `#[case([1, 2])]`.
const rustAttribute = String.raw`#\s*\[(?:[^\[\]]|\[[^\[\]]*\])*\]`;
const rustTestAttribute = /#\s*\[\s*(\w+\s*::\s*)*test\s*[\](]/;
const rustIgnore = /#\s*\[\s*(cfg_attr\s*\([^\]]*)?\bignore\b/;

// The end of the item that starts at an index: its closing brace or semicolon.
function itemEnd(code: string, start: number): number {
    const open = code.slice(start).search(/[{;]/);
    let end = open === -1 ? code.length : start + open;
    if (code[end] !== "{") {
        return end + 1;
    }
    let depth = 0;
    do {
        depth += code[end] === "{" ? 1 : code[end] === "}" ? -1 : 0;
        end += 1;
    } while (depth > 0 && end < code.length);
    return end;
}

// The spans of the items a cfg that is never true compiles out.
function compiledOut(code: string): [number, number][] {
    const spans: [number, number][] = [];
    for (const m of code.matchAll(/#\s*\[\s*cfg\s*\(/g)) {
        let depth = 1;
        let end = m.index + m[0].length;
        while (depth > 0 && end < code.length) {
            depth += code[end] === "(" ? 1 : code[end] === ")" ? -1 : 0;
            end += 1;
        }
        if (cfgValue(topLevel(code.slice(m.index + m[0].length, end - 1))[0] ?? "") === false) {
            spans.push([m.index, itemEnd(code, end)]);
        }
    }
    return spans;
}

// A Rust test that runs: a function marked #[test], or a runner's ::test, not #[ignore] and not
// inside an item a cfg compiles out.
function definesRustTest(source: string, name: string): boolean {
    const pattern = new RegExp(
        String.raw`((?:${rustAttribute}\s*)+)(?:pub(?:\([^)]*\))?\s+)?(?:(?:async|unsafe|const)\s+)*fn\s+${escape(name)}\s*[<(]`,
        "g",
    );
    const code = lexRust(source);
    const out = compiledOut(code);
    return [...code.matchAll(pattern)].some((m) => {
        const attributes = m[1] ?? "";
        return (
            rustTestAttribute.test(attributes) &&
            !rustIgnore.test(attributes) &&
            !out.some(([start, end]) => m.index >= start && m.index < end)
        );
    });
}

// The index after the parenthesised arguments that open just before an index.
function closeOf(code: string, open: number): number {
    let end = open;
    let depth = 1;
    while (depth > 0 && end < code.length) {
        depth += code[end] === "(" ? 1 : code[end] === ")" ? -1 : 0;
        end += 1;
    }
    return end;
}

// The spans of skipped, todo and conditional groups, whose tests don't run or run only on a
// condition, and the bodies of functions declared and never called, whose tests are never
// registered.
function skippedGroups(code: string): [number, number][] {
    const spans: [number, number][] = [];
    for (const m of code.matchAll(/\bdescribe(\.\w+)*\.(skip|todo|skipIf|runIf)\s*\(/g)) {
        let end = closeOf(code, m.index + m[0].length);
        const call = /^\s*\(/.exec(code.slice(end));
        if (/If$/.test(m[2] ?? "") && call !== null) {
            end = closeOf(code, end + call[0].length);
        }
        spans.push([m.index, end]);
    }
    return [...spans, ...uncalledBodies(code)];
}

// The bodies of functions declared and never called, whose tests are never registered.
function uncalledBodies(code: string): [number, number][] {
    const spans: [number, number][] = [];
    const declaration =
        /\bfunction\s+([\w$]+)\s*(<[^>]*>)?\s*\(|\bconst\s+([\w$]+)\s*=\s*(async\s+)?(function\s*\(|\()/g;
    for (const m of code.matchAll(declaration)) {
        const name = m[1] ?? m[3] ?? "";
        const after = closeOf(code, m.index + m[0].length);
        const arrow = m[3] !== undefined && m[5] === "(";
        const opening = (arrow ? /^\s*(:[^{=;]+)?=>\s*\{/ : /^\s*(:[^{=;]+)?\{/).exec(
            code.slice(after),
        );
        if (opening === null) {
            continue;
        }
        let end = after + opening[0].length - 1;
        let depth = 0;
        do {
            depth += code[end] === "{" ? 1 : code[end] === "}" ? -1 : 0;
            end += 1;
        } while (depth > 0 && end < code.length);
        const uses = new RegExp(String.raw`(?<![\w$.])${escape(name)}\b`, "g");
        if (![...code.matchAll(uses)].some((use) => use.index < m.index || use.index >= end)) {
            spans.push([m.index, end]);
        }
    }
    return spans;
}

// A TypeScript test that runs: it(...) or test(...) in code, with no skip, todo or condition, and
// outside a skipped group or a function nobody calls. The file is lexed once for all its names.
function scriptTestFinder(source: string): (name: string) => boolean {
    const { code } = lexScript(source);
    const skipped = skippedGroups(code);
    return (name) => definesScriptTest(source, code, skipped, name);
}

function definesScriptTest(
    source: string,
    code: string,
    skipped: [number, number][],
    name: string,
): boolean {
    const pattern = new RegExp(
        String.raw`\b(it|test)((?:\.\w+)*)\(\s*(["'` + "`" + String.raw`])${escape(name)}(\3| \()`,
        "g",
    );
    return [...source.matchAll(pattern)].some(
        (m) =>
            code.startsWith(m[1] ?? "", m.index) &&
            !/\.(skip|todo|skipIf|runIf)\b/.test(m[2] ?? "") &&
            !skipped.some(([start, end]) => m.index > start && m.index < end),
    );
}

function testFinder(path: string, source: string): (name: string) => boolean {
    return path.endsWith(".rs")
        ? (name) => definesRustTest(source, name)
        : scriptTestFinder(source);
}

export function checkInvariants(root: string, invariants: Invariant[]): string[] {
    const problems: string[] = [];
    const seen = new Set<string>();
    const finders = new Map<string, (name: string) => boolean>();
    for (const invariant of invariants) {
        if (seen.has(invariant.id)) {
            problems.push(`${invariant.id} is listed twice in invariants.toml`);
            continue;
        }
        seen.add(invariant.id);
        const file = join(root, invariant.test);
        if (!existsSync(file)) {
            problems.push(`${invariant.id}: ${invariant.test} does not exist`);
        } else {
            let finder = finders.get(invariant.test);
            if (finder === undefined) {
                finder = testFinder(invariant.test, readFileSync(file, "utf8"));
                finders.set(invariant.test, finder);
            }
            if (!finder(invariant.name)) {
                problems.push(`${invariant.id}: ${invariant.test} has no test "${invariant.name}"`);
            }
        }
    }
    return problems;
}
