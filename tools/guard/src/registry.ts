import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";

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

function definesTest(path: string, source: string, name: string): boolean {
    const pattern = path.endsWith(".rs")
        ? new RegExp(`\\bfn\\s+${escape(name)}\\s*[<(]`)
        : new RegExp(`\\b(it|test)(\\.\\w+)*\\(\\s*(["'\`])${escape(name)}(\\3| \\()`);
    return pattern.test(source);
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
