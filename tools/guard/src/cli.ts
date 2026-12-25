import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
    checkCoverage,
    checkInvariants,
    checkKnownFailures,
    driftCheck,
    parseInvariants,
    parseKnownFailures,
    protectedBuildChanges,
    readCoverage,
    scanRepo,
    scanStaged,
    testTrailer,
} from "./index.ts";
import type { Outcome, Violation } from "./index.ts";

const usage = [
    "usage: guard --staged",
    "       guard --all",
    `       guard --protected <base>   (skips commits with a "${testTrailer}: tests" trailer)`,
    "       guard --registry",
    "       guard --known-failures <outcomes.json>   (a JSON object of case to pass or fail)",
    "       guard --drift <dir> -- <command> [args...]   ({out} names the fresh folder)",
    "       guard --coverage <report.json>...   (cargo llvm-cov --json or V8 coverage-final.json)",
    "",
].join("\n");

function report(lines: string[], heading: string): number {
    if (lines.length === 0) {
        return 0;
    }
    process.stderr.write(`${heading}\n${lines.map((l) => `  ${l}`).join("\n")}\n`);
    return 1;
}

function violations(found: Violation[]): number {
    const lines = found.map((v) => `${v.path}:${String(v.line)}: ${v.rule}: ${v.message}`);
    return report(lines, `guard: ${String(found.length)} violation(s)`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOutcomes(text: string): Map<string, Outcome> {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) {
        throw new Error("outcomes: expected a JSON object of case to pass or fail");
    }
    const outcomes = new Map<string, Outcome>();
    for (const [name, value] of Object.entries(parsed)) {
        if (value !== "pass" && value !== "fail") {
            throw new Error(`outcomes: ${name} must be pass or fail`);
        }
        outcomes.set(name, value);
    }
    return outcomes;
}

function git(root: string, args: string[]): string {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" });
}

async function main(args: string[]): Promise<number> {
    const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
    const [mode, ...rest] = args;
    if (mode === "--staged" && rest.length === 0) {
        return violations(scanStaged(root));
    }
    if (mode === "--all" && rest.length === 0) {
        return violations(await scanRepo(root));
    }
    if (mode === "--protected" && rest.length === 1 && rest[0] !== undefined) {
        return report(
            protectedBuildChanges(root, rest[0]),
            "guard: a build commit may not change these files",
        );
    }
    if (mode === "--registry" && rest.length === 0) {
        const invariants = parseInvariants(
            readFileSync(join(root, "harness/invariants.toml"), "utf8"),
        );
        parseKnownFailures(readFileSync(join(root, "harness/corpus/known-failures.toml"), "utf8"));
        return report(
            checkInvariants(root, invariants),
            "guard: the invariant registry is incomplete",
        );
    }
    if (mode === "--known-failures" && rest.length === 1 && rest[0] !== undefined) {
        const failures = parseKnownFailures(
            readFileSync(join(root, "harness/corpus/known-failures.toml"), "utf8"),
        );
        const outcomes = parseOutcomes(readFileSync(resolve(root, rest[0]), "utf8"));
        return report(
            checkKnownFailures(failures, outcomes),
            "guard: known-failures.toml no longer matches the corpus",
        );
    }
    if (mode === "--coverage" && rest.length > 0) {
        const missing = rest.filter((r) => !existsSync(resolve(root, r)));
        if (missing.length > 0) {
            return report(missing, "guard: these coverage reports do not exist");
        }
        return report(
            checkCoverage(
                root,
                readFileSync(join(root, "budgets.toml"), "utf8"),
                readCoverage(root, rest),
            ),
            "guard: line coverage is below budgets.toml [coverage]",
        );
    }
    const [dir, separator, command, ...commandArgs] = rest;
    if (mode === "--drift" && dir !== undefined && separator === "--" && command !== undefined) {
        const drifted = await driftCheck(resolve(root, dir), (out) => {
            execFileSync(
                command,
                commandArgs.map((a) => a.replaceAll("{out}", out)),
                {
                    cwd: root,
                    stdio: "inherit",
                },
            );
        });
        return report(drifted, `guard: ${dir} differs from a fresh generation`);
    }
    process.stderr.write(usage);
    return 2;
}

process.exitCode = await main(process.argv.slice(2));
