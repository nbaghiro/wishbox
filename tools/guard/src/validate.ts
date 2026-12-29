// `pnpm validate --tier <tier>` (build-plan.md 6.10): runs each suite harness/suites.toml registers
// for the tier, in file order, and writes harness/reports/<tier>-<sha>.json. HAR-10 replaces this
// runner; until then `--changed` is accepted and runs the whole tier. A CI job that runs part of a
// tier names its suites in WISHBOX_VALIDATE_ONLY or WISHBOX_VALIDATE_SKIP, separated by ";", and
// a name the tier doesn't hold is an error, so a renamed suite can't drop out of CI unseen.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";

const tiers = ["quick", "pre-commit", "commit", "nightly", "devices", "weekly", "release"];

interface Suite {
    name: string;
    tiers: string[];
    command: string | null;
    needs: string[];
    unit: string | null;
}

interface Result {
    suite: string;
    result: "pass" | "fail" | "skipped" | "not built";
    seconds: number;
    note?: string;
}

function strings(value: unknown, field: string): string[] {
    if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
        throw new Error(`harness/suites.toml: ${field} must be a list of strings`);
    }
    return value;
}

function optional(value: unknown, field: string): string | null {
    if (value === undefined) {
        return null;
    }
    if (typeof value !== "string") {
        throw new Error(`harness/suites.toml: ${field} must be a string`);
    }
    return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readSuites(text: string): Suite[] {
    const entries: unknown = parse(text)["suite"];
    if (!Array.isArray(entries) || !entries.every(isRecord)) {
        throw new Error("harness/suites.toml: expected [[suite]] tables");
    }
    return entries.map((entry) => {
        const name = optional(entry["name"], "name") ?? "";
        const suite = {
            name,
            tiers: strings(entry["tiers"], `${name}: tiers`),
            command: optional(entry["command"], `${name}: command`),
            needs: entry["needs"] === undefined ? [] : strings(entry["needs"], `${name}: needs`),
            unit: optional(entry["unit"], `${name}: unit`),
        };
        const unknown = suite.tiers.filter((t) => !tiers.includes(t));
        if (name.length === 0 || unknown.length > 0) {
            throw new Error(
                `harness/suites.toml: ${name || "a suite"} needs a name and known tiers`,
            );
        }
        return suite;
    });
}

function run(root: string, suite: Suite): Result {
    if (suite.command === null) {
        const note = suite.unit === null ? "no unit builds it yet" : `${suite.unit} builds it`;
        return { suite: suite.name, result: "not built", seconds: 0, note };
    }
    const missing = suite.needs.filter((path) => !existsSync(join(root, path)));
    if (missing.length > 0) {
        return {
            suite: suite.name,
            result: "skipped",
            seconds: 0,
            note: `needs ${missing.join(", ")}`,
        };
    }
    process.stderr.write(`validate: ${suite.name}: ${suite.command}\n`);
    const started = performance.now();
    const status = spawnSync("sh", ["-c", suite.command], { cwd: root, stdio: "inherit" }).status;
    const seconds = Math.round((performance.now() - started) / 100) / 10;
    return { suite: suite.name, result: status === 0 ? "pass" : "fail", seconds };
}

function names(variable: string): string[] | null {
    const value = process.env[variable];
    if (value === undefined || value.trim() === "") {
        return null;
    }
    return value
        .split(";")
        .map((name) => name.trim())
        .filter((name) => name.length > 0);
}

// The tier's suites this job runs, or a message naming the suites the tier doesn't hold.
function chosen(suites: Suite[], tier: string): Suite[] | string {
    const only = names("WISHBOX_VALIDATE_ONLY");
    const skip = names("WISHBOX_VALIDATE_SKIP");
    if (only !== null && skip !== null) {
        return "set WISHBOX_VALIDATE_ONLY or WISHBOX_VALIDATE_SKIP, not both";
    }
    const inTier = suites.filter((s) => s.tiers.includes(tier));
    const named = only ?? skip ?? [];
    const unknown = named.filter((name) => !inTier.some((s) => s.name === name));
    if (unknown.length > 0) {
        return `the ${tier} tier has no suite ${unknown.map((n) => `"${n}"`).join(", ")}`;
    }
    if (only !== null) {
        return inTier.filter((s) => only.includes(s.name));
    }
    return inTier.filter((s) => !named.includes(s.name));
}

function main(args: string[]): number {
    const [flag, tier, ...rest] = args;
    const changed = rest.length === 1 && rest[0] === "--changed";
    if (
        flag !== "--tier" ||
        tier === undefined ||
        !tiers.includes(tier) ||
        (rest.length > 0 && !changed)
    ) {
        process.stderr.write(`usage: pnpm validate --tier <${tiers.join("|")}> [--changed]\n`);
        return 2;
    }
    const git = (a: string[]): string => execFileSync("git", a, { encoding: "utf8" }).trim();
    const root = git(["rev-parse", "--show-toplevel"]);
    const suites = readSuites(readFileSync(join(root, "harness/suites.toml"), "utf8"));
    const picked = chosen(suites, tier);
    if (typeof picked === "string") {
        process.stderr.write(`validate: ${picked}\n`);
        return 2;
    }
    const results = picked.map((s) => run(root, s));
    const sha = git(["rev-parse", "--short=12", "HEAD"]);
    const report = join(root, "harness/reports", `${tier}-${sha}.json`);
    mkdirSync(join(root, "harness/reports"), { recursive: true });
    writeFileSync(report, `${JSON.stringify({ tier, sha, results }, null, 4)}\n`);
    for (const r of results) {
        const note = r.note === undefined ? "" : ` (${r.note})`;
        process.stderr.write(`validate: ${r.result.padEnd(9)} ${r.suite}${note}\n`);
    }
    return results.some((r) => r.result === "fail") ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
