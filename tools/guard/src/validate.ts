// `pnpm validate --tier <tier>` (build-plan.md 6.10): runs each suite harness/suites.toml registers
// for the tier, in file order, and writes harness/reports/<tier>-<sha>.json. The commit, nightly,
// weekly and release tiers first start the stack from infra/compose.yaml, so each host runs their
// suites against the same services. With `--changed`, the quick tier skips each suite whose
// `paths` the branch didn't touch, and the report records the commit it counted from. A CI job
// that runs part of a tier names its suites in WISHBOX_VALIDATE_ONLY or WISHBOX_VALIDATE_SKIP,
// separated by ";", and a name the tier doesn't hold is an error, so a renamed suite can't drop
// out of CI unseen. A job on a host with no Docker sets WISHBOX_VALIDATE_STACK=false and skips
// the suites that need the stack, so both show in its report as named skips.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";

const tiers = ["quick", "pre-commit", "commit", "nightly", "devices", "weekly", "release"];
const stacked = ["commit", "nightly", "weekly", "release"];
const compose = "infra/compose.yaml";

interface Suite {
    name: string;
    tiers: string[];
    command: string | null;
    needs: string[];
    paths: string[] | null;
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
            paths: entry["paths"] === undefined ? null : strings(entry["paths"], `${name}: paths`),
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

function git(root: string, args: string[]): string {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function lines(text: string): string[] {
    return text.split("\n").filter((line) => line.length > 0);
}

function revision(root: string, name: string): string | null {
    const found = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${name}^{commit}`], {
        cwd: root,
        encoding: "utf8",
    });
    return found.status === 0 ? found.stdout.trim() : null;
}

// The commit what the branch touched is counted from: where it left main, or on main itself the
// first parent of the last merge. Null when there is no main or no merge to count from.
function base(root: string): string | null {
    const main = revision(root, "main") ?? revision(root, "origin/main");
    if (main === null) {
        return null;
    }
    const head = git(root, ["rev-parse", "HEAD"]);
    const fork = git(root, ["merge-base", main, head]);
    if (fork !== head) {
        return fork;
    }
    const merge = git(root, ["rev-list", "--merges", "-n", "1", head]);
    return merge.length === 0 ? null : git(root, ["rev-parse", `${merge}^1`]);
}

// The files touched since `from`, renames as both sides, or null when everything counts.
function touched(root: string, from: string | null): string[] | null {
    if (from === null) {
        return null;
    }
    const diff = (args: string[]): string[] =>
        lines(git(root, ["diff", "--name-only", "--no-renames", ...args]));
    return [
        ...diff([from, "HEAD"]),
        ...diff(["--cached", "HEAD"]),
        ...diff([]),
        ...lines(git(root, ["ls-files", "--others", "--exclude-standard"])),
    ];
}

function covers(suite: Suite, files: string[] | null): boolean {
    const paths = suite.paths;
    if (paths === null || files === null) {
        return true;
    }
    const globs = paths.map(pattern);
    return files.some((file) => globs.some((glob) => glob.test(file)));
}

// A suite's glob as a pattern over repo paths. Unlike path.matchesGlob, `*` and `**` also match
// names that start with a dot.
function pattern(glob: string): RegExp {
    const parts = glob.split(/(\*\*\/|\*\*|\*|\?)/).map((part) => {
        switch (part) {
            case "**/":
                return "(?:.*/)?";
            case "**":
                return ".*";
            case "*":
                return "[^/]*";
            case "?":
                return "[^/]";
            default:
                return part.replace(/[.+^${}()|[\]\\]/g, "\\$&");
        }
    });
    return new RegExp(`^${parts.join("")}$`);
}

// Brings up the stack the tier's suites run against, reported like a suite.
function startStack(root: string): Result {
    const name = `stack from ${compose}`;
    if (process.env["WISHBOX_VALIDATE_STACK"] === "false") {
        const note = "this job runs without it (WISHBOX_VALIDATE_STACK=false)";
        return { suite: name, result: "skipped", seconds: 0, note };
    }
    process.stderr.write(`validate: ${name}\n`);
    const started = performance.now();
    const up = spawnSync("docker", ["compose", "-f", compose, "up", "-d", "--wait"], {
        cwd: root,
        stdio: ["ignore", "inherit", "inherit"],
    });
    const seconds = Math.round((performance.now() - started) / 100) / 10;
    if (up.error !== undefined) {
        return { suite: name, result: "fail", seconds, note: `docker: ${up.error.message}` };
    }
    return { suite: name, result: up.status === 0 ? "pass" : "fail", seconds };
}

function run(root: string, suite: Suite, files: string[] | null): Result {
    if (suite.command === null) {
        const note = suite.unit === null ? "no unit builds it yet" : `${suite.unit} builds it`;
        return { suite: suite.name, result: "not built", seconds: 0, note };
    }
    if (!covers(suite, files)) {
        const note = "the branch changed none of its paths";
        return { suite: suite.name, result: "skipped", seconds: 0, note };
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
    if (changed && tier !== "quick") {
        process.stderr.write("validate: --changed goes only with --tier quick\n");
        return 2;
    }
    if (!["", "true", "false"].includes(process.env["WISHBOX_VALIDATE_STACK"] ?? "")) {
        process.stderr.write("validate: WISHBOX_VALIDATE_STACK is true or false\n");
        return 2;
    }
    const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]);
    const suites = readSuites(readFileSync(join(root, "harness/suites.toml"), "utf8"));
    const picked = chosen(suites, tier);
    if (typeof picked === "string") {
        process.stderr.write(`validate: ${picked}\n`);
        return 2;
    }
    const from = changed ? base(root) : null;
    const files = touched(root, from);
    const stack =
        stacked.includes(tier) && existsSync(join(root, compose)) ? [startStack(root)] : [];
    const results = [...stack, ...picked.map((s) => run(root, s, files))];
    const sha = git(root, ["rev-parse", "--short=12", "HEAD"]);
    const report = join(root, "harness/reports", `${tier}-${sha}.json`);
    const scope = changed ? { changed: true, base: from } : {};
    mkdirSync(join(root, "harness/reports"), { recursive: true });
    writeFileSync(report, `${JSON.stringify({ tier, sha, ...scope, results }, null, 4)}\n`);
    for (const r of results) {
        const note = r.note === undefined ? "" : ` (${r.note})`;
        process.stderr.write(`validate: ${r.result.padEnd(9)} ${r.suite}${note}\n`);
    }
    return results.some((r) => r.result === "fail") ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
