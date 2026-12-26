import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parse } from "smol-toml";

export interface CoverageGroup {
    key: string;
    units: string[];
}

// The units each [coverage] line in budgets.toml covers, as the comments there name them.
export const coverageGroups: CoverageGroup[] = [
    {
        key: "rust_core_lines",
        units: ["crates/schema", "crates/sim", "crates/script", "crates/lumen"],
    },
    { key: "rust_other_lines", units: ["crates/render", "crates/art"] },
    {
        key: "ts_service_lines",
        units: [
            "packages/agents",
            "packages/client",
            "packages/db",
            "packages/mechanics",
            "apps/server",
        ],
    },
];

interface Counts {
    total: number;
    covered: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function relativePath(root: string, file: string): string {
    return (isAbsolute(file) ? relative(root, file) : file).split(sep).join("/");
}

// An Istanbul file entry, as V8 coverage writes it: a line counts as covered when any statement
// that starts on it ran, and lines from several reports merge, so the tiers combine.
function istanbulLines(entry: Record<string, unknown>, into: Map<number, boolean>): void {
    const statements = isRecord(entry["statementMap"]) ? entry["statementMap"] : {};
    const counts = isRecord(entry["s"]) ? entry["s"] : {};
    for (const [id, statement] of Object.entries(statements)) {
        const start = isRecord(statement) && isRecord(statement["start"]) ? statement["start"] : {};
        const line = Number(start["line"]);
        into.set(line, (into.get(line) ?? false) || Number(counts[id]) > 0);
    }
}

// Line counts per repo file from cargo llvm-cov --json and V8 coverage-final.json reports. Each
// language counts only from its own tool (6.10): Rust from llvm-cov, TypeScript from V8.
export function readCoverage(root: string, reports: string[]): Map<string, Counts> {
    const lines = new Map<string, Map<number, boolean>>();
    const counts = new Map<string, Counts>();
    for (const report of reports) {
        const parsed: unknown = JSON.parse(readFileSync(resolve(root, report), "utf8"));
        const data = isRecord(parsed) && Array.isArray(parsed["data"]) ? parsed["data"] : null;
        if (data !== null) {
            for (const run of data.filter(isRecord)) {
                const files = Array.isArray(run["files"]) ? run["files"] : [];
                for (const file of files.filter(isRecord)) {
                    const path = relativePath(root, String(file["filename"]));
                    const summary = isRecord(file["summary"]) ? file["summary"] : {};
                    const found = isRecord(summary["lines"]) ? summary["lines"] : {};
                    if (!path.endsWith(".rs")) {
                        continue;
                    }
                    counts.set(path, {
                        total: Number(found["count"]),
                        covered: Number(found["covered"]),
                    });
                }
            }
        } else if (isRecord(parsed)) {
            for (const [file, entry] of Object.entries(parsed)) {
                const path = relativePath(root, file);
                if (isRecord(entry) && !path.endsWith(".rs")) {
                    const into = lines.get(path) ?? new Map<number, boolean>();
                    istanbulLines(entry, into);
                    lines.set(path, into);
                }
            }
        }
    }
    for (const [path, covered] of lines) {
        const values = [...covered.values()];
        counts.set(path, { total: values.length, covered: values.filter(Boolean).length });
    }
    return counts;
}

// Each unit that exists must meet its [coverage] line over its src files; a unit with no
// recorded lines fails, so a missing report can't pass for a covered one.
export function checkCoverage(
    root: string,
    budgets: string,
    counts: Map<string, Counts>,
): string[] {
    const table = parse(budgets)["coverage"];
    const lines = isRecord(table) ? table : {};
    const failures: string[] = [];
    for (const { key, units } of coverageGroups) {
        const floor = Number(lines[key]);
        if (!Number.isFinite(floor)) {
            failures.push(`budgets.toml: [coverage] ${key} must be a number`);
            continue;
        }
        for (const unit of units.filter((u) => existsSync(join(root, u, "src")))) {
            let total = 0;
            let covered = 0;
            for (const [path, c] of counts) {
                if (path.startsWith(`${unit}/src/`)) {
                    total += c.total;
                    covered += c.covered;
                }
            }
            const ratio = total === 0 ? 0 : covered / total;
            if (ratio < floor) {
                const measured = total === 0 ? "no lines recorded" : ratio.toFixed(3);
                failures.push(`${unit}: ${measured}, below ${key} = ${String(floor)}`);
            }
        }
    }
    return failures;
}
