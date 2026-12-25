import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
    checkInvariants,
    driftCheck,
    parseInvariants,
    parseKnownFailures,
    protectedChanges,
    scanRepo,
    scanStaged,
} from "./index.ts";
import type { Violation } from "./index.ts";

const usage = [
    "usage: guard --staged",
    "       guard --all",
    "       guard --protected <base>",
    "       guard --registry",
    "       guard --drift <dir> -- <command> [args...]   ({out} names the fresh folder)",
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
        const changed = git(root, ["diff", "--name-only", `${rest[0]}...HEAD`]).split("\n");
        const touched = protectedChanges(changed.filter((p) => p.length > 0));
        return report(touched, "guard: a build branch may not change these files");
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
