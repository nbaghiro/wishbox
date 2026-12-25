import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";
import { lexRust, lexScript } from "./scan.ts";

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
const rustIgnore = /#\s*\[\s*ignore\b/;

// A Rust test that runs: a function marked #[test], or a runner's ::test, and not #[ignore].
function definesRustTest(source: string, name: string): boolean {
    const pattern = new RegExp(
        String.raw`((?:${rustAttribute}\s*)+)(?:pub(?:\([^)]*\))?\s+)?(?:(?:async|unsafe|const)\s+)*fn\s+${escape(name)}\s*[<(]`,
        "g",
    );
    return [...lexRust(source).matchAll(pattern)].some((m) => {
        const attributes = m[1] ?? "";
        return rustTestAttribute.test(attributes) && !rustIgnore.test(attributes);
    });
}

// The spans of describe.skip and describe.todo groups, whose tests don't run.
function skippedGroups(code: string): [number, number][] {
    const spans: [number, number][] = [];
    for (const m of code.matchAll(/\bdescribe(\.\w+)*\.(skip|todo)\s*\(/g)) {
        let end = m.index + m[0].length;
        let depth = 1;
        while (depth > 0 && end < code.length) {
            depth += code[end] === "(" ? 1 : code[end] === ")" ? -1 : 0;
            end += 1;
        }
        spans.push([m.index, end]);
    }
    return spans;
}

// A TypeScript test that runs: it(...) or test(...) in code, with no .skip or .todo and outside
// a skipped group.
function definesScriptTest(source: string, name: string): boolean {
    const { code } = lexScript(source);
    const skipped = skippedGroups(code);
    const pattern = new RegExp(
        String.raw`\b(it|test)((?:\.\w+)*)\(\s*(["'` + "`" + String.raw`])${escape(name)}(\3| \()`,
        "g",
    );
    return [...source.matchAll(pattern)].some(
        (m) =>
            code.startsWith(m[1] ?? "", m.index) &&
            !/\.(skip|todo)\b/.test(m[2] ?? "") &&
            !skipped.some(([start, end]) => m.index > start && m.index < end),
    );
}

function definesTest(path: string, source: string, name: string): boolean {
    return path.endsWith(".rs") ? definesRustTest(source, name) : definesScriptTest(source, name);
}

export function checkInvariants(root: string, invariants: Invariant[]): string[] {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const invariant of invariants) {
        if (seen.has(invariant.id)) {
            problems.push(`${invariant.id} is listed twice in invariants.toml`);
            continue;
        }
        seen.add(invariant.id);
        const file = join(root, invariant.test);
        if (!existsSync(file)) {
            problems.push(`${invariant.id}: ${invariant.test} does not exist`);
        } else if (!definesTest(invariant.test, readFileSync(file, "utf8"), invariant.name)) {
            problems.push(`${invariant.id}: ${invariant.test} has no test "${invariant.name}"`);
        }
    }
    return problems;
}
