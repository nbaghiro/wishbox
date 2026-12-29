import { execFileSync, spawnSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

// The 30 s the package's test script gives, also when Stryker runs these tests itself.
vi.setConfig({ testTimeout: 30_000 });

// `pnpm validate --tier <tier>` (build-plan.md 6.10), run as its own process against scratch
// repos with their own harness/suites.toml.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
// The six tiers of section 6.9 and `devices`, which holds the WebView determinism suite and runs
// nightly on GitHub-hosted phone runners and on the founder's Mac before each gate (decided
// 2026-12-28).
const tiers = ["quick", "pre-commit", "commit", "nightly", "devices", "weekly", "release"];

function runnerPath(): string {
    const scripts = (
        JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
            scripts: Record<string, string>;
        }
    ).scripts;
    const script = scripts["validate"] ?? "";
    const match = /^node\s+(\S+\.ts)$/.exec(script.trim());
    expect(match, `package.json validate script: ${script}`).not.toBeNull();
    return join(root, match?.[1] ?? "");
}

const made: string[] = [];

afterEach(() => {
    for (const dir of made.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function git(dir: string, args: string[]): string {
    return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}

function scratch(suites: string, files: Record<string, string> = {}): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "wishbox-validate-")));
    made.push(dir);
    const all = { "harness/suites.toml": suites, ...files };
    for (const [path, content] of Object.entries(all)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), content);
    }
    git(dir, ["init", "-q", "-b", "scratch"]);
    git(dir, ["add", "-A"]);
    git(dir, [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "commit",
        "-q",
        "--no-verify",
        "-m",
        "suites",
    ]);
    return dir;
}

interface Run {
    status: number | null;
    err: string;
}

function validate(cwd: string, args: string[], env: Record<string, string> = {}): Run {
    const r = spawnSync(process.execPath, [runnerPath(), ...args], {
        cwd,
        encoding: "utf8",
        env: { ...process.env, WISHBOX_VALIDATE_ONLY: "", WISHBOX_VALIDATE_SKIP: "", ...env },
    });
    return { status: r.status, err: `${r.stdout}${r.stderr}` };
}

interface Result {
    suite: string;
    result: string;
    seconds: number;
    note?: string;
}

interface Report {
    tier: string;
    sha: string;
    results: Result[];
}

function reports(dir: string): string[] {
    const folder = join(dir, "harness/reports");
    return existsSync(folder) ? readdirSync(folder).sort() : [];
}

// The one report a tier's run wrote, checked against the name 6.10 gives it.
function report(dir: string, tier: string): Report {
    const head = git(dir, ["rev-parse", "HEAD"]);
    const names = reports(dir).filter((name) => name.startsWith(`${tier}-`));
    expect(names, `reports for ${tier}`).toHaveLength(1);
    const name = names[0] ?? "";
    const sha = name.slice(tier.length + 1).replace(/\.json$/, "");
    expect(name).toBe(`${tier}-${sha}.json`);
    expect(sha.length).toBeGreaterThanOrEqual(7);
    expect(head.startsWith(sha), `${sha} is a prefix of HEAD ${head}`).toBe(true);
    const parsed = JSON.parse(readFileSync(join(dir, "harness/reports", name), "utf8")) as Report;
    expect(parsed.tier).toBe(tier);
    expect(parsed.sha).toBe(sha);
    return parsed;
}

function ran(dir: string): string[] {
    const log = join(dir, "ran.log");
    return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
}

// A suite that records its name in ran.log and exits with the given status.
function suite(name: string, suiteTiers: string[], extra = "", status = 0): string {
    return [
        "[[suite]]",
        `name = "${name}"`,
        `tiers = [${suiteTiers.map((t) => `"${t}"`).join(", ")}]`,
        `command = "printf '%s\\\\n' '${name}' >> ran.log; exit ${String(status)}"`,
        extra,
        "",
    ].join("\n");
}

describe("pnpm validate (build-plan.md 6.10)", () => {
    it("sits where the guard's mutation run reads its source", () => {
        const stryker = readFileSync(join(root, "packages/config/stryker.config.js"), "utf8");
        const list = /mutate:\s*\[([^\]]*)\]/.exec(stryker)?.[1] ?? "";
        const globs = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
        expect(globs.length).toBeGreaterThan(0);
        const path = relative(join(root, "tools/guard"), runnerPath());
        expect(
            globs.some((glob) => matchesGlob(path, glob)),
            `${path} against ${globs.join(", ")}`,
        ).toBe(true);
    });

    it("prints its usage and exits 2 on a missing, unknown or extra argument", () => {
        const dir = scratch(suite("a", ["quick"]));
        for (const args of [
            [],
            ["--tier"],
            ["quick"],
            ["--level", "quick"],
            ["--tier", "hourly"],
            ["--tier", "Quick"],
            ["--tier", "device"],
            ["--tier", "Devices"],
            ["--tier", "quick", "--fast"],
            ["--tier", "quick", "--changed", "--changed"],
            ["--tier", "quick", "--changed", "main"],
            ["--changed", "--tier", "quick"],
        ]) {
            const { status, err } = validate(dir, args);
            expect(status, args.join(" ")).toBe(2);
            expect(err, args.join(" ")).toMatch(/usage/i);
            expect(err, args.join(" ")).toContain("--tier");
        }
        expect(ran(dir)).toEqual([]);
        expect(reports(dir)).toEqual([]);
    });

    it("names every tier in its usage", () => {
        const { status, err } = validate(scratch(suite("a", ["quick"])), ["--tier", "hourly"]);
        expect(status).toBe(2);
        const usage = err.split("\n").find((line) => /usage/i.test(line)) ?? "";
        for (const t of tiers) {
            expect(usage, t).toMatch(new RegExp(`[<|]${t}[|>]`));
        }
    });

    it("accepts each of the seven tiers", () => {
        const dir = scratch(tiers.map((t) => suite(t, [t])).join("\n"));
        for (const t of tiers) {
            const { status, err } = validate(dir, ["--tier", t]);
            expect(status, `${t}: ${err}`).toBe(0);
            expect(report(dir, t).results.map((r) => r.suite)).toEqual([t]);
        }
        expect(ran(dir)).toEqual(tiers);
    });

    it("runs every suite registered for the tier and no other, in the file's order", () => {
        const dir = scratch(
            [
                suite("first", ["quick", "commit"]),
                suite("second", ["commit"]),
                suite("nightly only", ["nightly"]),
                suite("devices only", ["devices"]),
                suite("third", ["weekly", "commit"]),
                suite("quick only", ["quick"]),
            ].join("\n"),
        );
        expect(validate(dir, ["--tier", "commit"]).status).toBe(0);
        expect(ran(dir)).toEqual(["first", "second", "third"]);
        expect(report(dir, "commit").results.map((r) => [r.suite, r.result])).toEqual([
            ["first", "pass"],
            ["second", "pass"],
            ["third", "pass"],
        ]);
    });

    it("runs only the tier's suites with --changed", () => {
        const dir = scratch(
            [suite("q1", ["quick"]), suite("c1", ["commit"]), suite("q2", ["quick"])].join("\n"),
        );
        const { status, err } = validate(dir, ["--tier", "quick", "--changed"]);
        expect(status, err).toBe(0);
        expect(ran(dir).every((name) => name === "q1" || name === "q2")).toBe(true);
        expect(report(dir, "quick").results.every((r) => r.suite !== "c1")).toBe(true);
    });

    it("fails the tier when one suite fails, still runs the rest and writes the report", () => {
        const dir = scratch(
            [
                suite("before", ["commit"]),
                suite("broken", ["commit"], "", 3),
                suite("after", ["commit"]),
                suite("broken elsewhere", ["nightly"], "", 1),
            ].join("\n"),
        );
        const { status } = validate(dir, ["--tier", "commit"]);
        expect(status).toBe(1);
        expect(ran(dir)).toEqual(["before", "broken", "after"]);
        expect(report(dir, "commit").results.map((r) => [r.suite, r.result])).toEqual([
            ["before", "pass"],
            ["broken", "fail"],
            ["after", "pass"],
        ]);
    });

    it("passes a tier whose failing suites belong to other tiers", () => {
        const dir = scratch(
            [suite("fine", ["quick"]), suite("broken", ["nightly"], "", 1)].join("\n"),
        );
        expect(validate(dir, ["--tier", "quick"]).status).toBe(0);
        expect(ran(dir)).toEqual(["fine"]);
    });

    it("passes a tier with no suites and writes an empty report", () => {
        const dir = scratch(suite("a", ["nightly"]));
        expect(validate(dir, ["--tier", "release"]).status).toBe(0);
        expect(report(dir, "release").results).toEqual([]);
        expect(ran(dir)).toEqual([]);
    });

    it("runs each command through sh from the repo root, wherever it is started", () => {
        const toml = [
            "[[suite]]",
            'name = "shell"',
            'tiers = ["commit"]',
            'command = \'test -f harness/suites.toml && x=root && printf "%s\\n" "$x" >> ran.log\'',
            "",
        ].join("\n");
        const dir = scratch(toml, { "deep/er/keep.txt": "" });
        const { status, err } = validate(join(dir, "deep/er"), ["--tier", "commit"]);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["root"]);
        expect(existsSync(join(dir, "deep/er/ran.log"))).toBe(false);
        expect(report(dir, "commit").results[0]?.result).toBe("pass");
    });

    it("skips a suite while a path it needs is missing and names that path", () => {
        const dir = scratch(
            [
                suite("ready", ["commit"], 'needs = ["crates/cli/Cargo.toml"]'),
                suite("waiting", ["commit"], 'needs = ["crates/cli/Cargo.toml", "packages/spec"]'),
                suite("plain", ["commit"], "needs = []"),
            ].join("\n"),
            { "crates/cli/Cargo.toml": "" },
        );
        expect(validate(dir, ["--tier", "commit"]).status).toBe(0);
        expect(ran(dir)).toEqual(["ready", "plain"]);
        const results = report(dir, "commit").results;
        expect(results.map((r) => [r.suite, r.result])).toEqual([
            ["ready", "pass"],
            ["waiting", "skipped"],
            ["plain", "pass"],
        ]);
        const note = results[1]?.note ?? "";
        expect(note).toContain("packages/spec");
        expect(note).not.toContain("crates/cli/Cargo.toml");
        expect(results[1]?.seconds).toBe(0);
    });

    it("records a suite with no command as not built, naming its unit, without failing", () => {
        const toml = [
            "[[suite]]",
            'name = "personas"',
            'tiers = ["nightly"]',
            'unit = "HAR-5"',
            'source = "build-plan.md 6.3"',
            "",
            "[[suite]]",
            'name = "dependency updates"',
            'tiers = ["nightly"]',
            "",
            suite("real", ["nightly"]),
        ].join("\n");
        const dir = scratch(toml);
        expect(validate(dir, ["--tier", "nightly"]).status).toBe(0);
        expect(ran(dir)).toEqual(["real"]);
        const results = report(dir, "nightly").results;
        expect(results.map((r) => [r.suite, r.result])).toEqual([
            ["personas", "not built"],
            ["dependency updates", "not built"],
            ["real", "pass"],
        ]);
        expect(results[0]?.note ?? "").toContain("HAR-5");
        expect((results[1]?.note ?? "").length).toBeGreaterThan(0);
        expect(results[1]?.note ?? "").not.toMatch(/HAR-5|null|undefined/);
        expect(results[0]?.seconds).toBe(0);
    });

    it("records each suite's time in seconds", () => {
        const toml = [
            "[[suite]]",
            'name = "slow"',
            'tiers = ["commit"]',
            'command = "sleep 0.4"',
            "",
            suite("fast", ["commit"]),
        ].join("\n");
        const dir = scratch(toml);
        expect(validate(dir, ["--tier", "commit"]).status).toBe(0);
        const [slow, fast] = report(dir, "commit").results;
        expect(slow?.seconds).toBeGreaterThanOrEqual(0.3);
        expect(slow?.seconds).toBeLessThan(5);
        expect(fast?.seconds).toBeGreaterThanOrEqual(0);
        expect(fast?.seconds).toBeLessThan(0.4);
    });

    it("prints each suite's result as it reports them", () => {
        const dir = scratch(
            [
                suite("green one", ["commit"]),
                suite("red one", ["commit"], "", 1),
                suite("held one", ["commit"], 'needs = ["nowhere"]'),
            ].join("\n"),
        );
        const { err } = validate(dir, ["--tier", "commit"]);
        const lines = err.split("\n");
        for (const [name, result] of [
            ["green one", "pass"],
            ["red one", "fail"],
            ["held one", "skipped"],
            ["held one", "nowhere"],
        ]) {
            expect(
                lines.some((line) => line.includes(name ?? "") && line.includes(result ?? "")),
                `${name ?? ""}: ${err}`,
            ).toBe(true);
        }
    });

    it("writes one report per tier into an existing reports folder", () => {
        const dir = scratch([suite("a", ["quick"]), suite("b", ["commit"])].join("\n"));
        expect(validate(dir, ["--tier", "quick"]).status).toBe(0);
        expect(validate(dir, ["--tier", "commit"]).status).toBe(0);
        expect(validate(dir, ["--tier", "quick"]).status).toBe(0);
        expect(reports(dir)).toHaveLength(2);
        expect(report(dir, "quick").results.map((r) => r.suite)).toEqual(["a"]);
        expect(report(dir, "commit").results.map((r) => r.suite)).toEqual(["b"]);
    });

    // The error a run stops on: its message line, not the source line Node prints above it.
    function errorLine(err: string): string {
        return (
            err
                .split("\n")
                .map((line) => line.trim())
                .find((line) => line.startsWith("Error:")) ?? ""
        );
    }

    it("refuses a malformed harness/suites.toml before running anything, naming the problem", () => {
        const good = suite("good", ["commit"]);
        const bad: [string, string[]][] = [
            ['[[suite]]\ntiers = ["commit"]\ncommand = "true"\n', ["name"]],
            ['[[suite]]\nname = ""\ntiers = ["commit"]\ncommand = "true"\n', ["name"]],
            ['[[suite]]\nname = 3\ntiers = ["commit"]\ncommand = "true"\n', ["name"]],
            ['[[suite]]\nname = "x1"\ncommand = "true"\n', ["x1", "tiers"]],
            ['[[suite]]\nname = "x2"\ntiers = "commit"\ncommand = "true"\n', ["x2", "tiers"]],
            ['[[suite]]\nname = "x3"\ntiers = [1]\ncommand = "true"\n', ["x3", "tiers"]],
            ['[[suite]]\nname = "x4"\ntiers = ["hourly"]\ncommand = "true"\n', ["x4", "tiers"]],
            [
                '[[suite]]\nname = "x5"\ntiers = ["commit", "hourly"]\ncommand = "true"\n',
                ["x5", "tiers"],
            ],
            ['[[suite]]\nname = "x6"\ntiers = ["commit"]\ncommand = 3\n', ["x6", "command"]],
            [
                '[[suite]]\nname = "x7"\ntiers = ["commit"]\ncommand = "true"\nneeds = "a"\n',
                ["x7", "needs"],
            ],
            [
                '[[suite]]\nname = "x8"\ntiers = ["commit"]\ncommand = "true"\nneeds = [1]\n',
                ["x8", "needs"],
            ],
            ['[[suite]]\nname = "x9"\ntiers = ["commit"]\nunit = 4\n', ["x9", "unit"]],
        ];
        for (const [entry, words] of bad) {
            const dir = scratch(`${good}\n${entry}`);
            const { status, err } = validate(dir, ["--tier", "commit"]);
            expect(status, entry).not.toBe(0);
            expect(status, entry).not.toBeNull();
            const line = errorLine(err);
            expect(line, `${entry}\n${err}`).toContain("harness/suites.toml");
            for (const word of words) {
                expect(line, entry).toContain(word);
            }
            expect(ran(dir), entry).toEqual([]);
            expect(reports(dir), entry).toEqual([]);
        }
    });

    it("refuses a harness/suites.toml with no suite tables", () => {
        for (const text of ['suite = "none"\n', "suite = [1, 2]\n", "suite = [[1], [2]]\n"]) {
            const { status, err } = validate(scratch(text), ["--tier", "commit"]);
            expect(status, text).not.toBe(0);
            expect(status, text).not.toBeNull();
            const line = errorLine(err);
            expect(line, `${text}\n${err}`).toContain("harness/suites.toml");
            expect(line, text).toMatch(/\[\[suite\]\]|table/i);
        }
    });

    it("reads the repo's own harness/suites.toml", () => {
        const text = readFileSync(join(root, "harness/suites.toml"), "utf8");
        const dir = scratch(text.replace(/^command = .*$/gm, 'command = "true"'));
        for (const t of tiers) {
            const { status, err } = validate(dir, ["--tier", t]);
            expect(status, `${t}: ${err}`).toBe(0);
        }
    });

    // A CI job that runs part of a tier, such as one shard of the mutation suites (decided
    // 2026-12-28), names its suites; a name the tier doesn't hold fails the run.
    it("runs only the named suites, or all but the named ones, and refuses unknown names", () => {
        const suites = [
            suite("a, first", ["nightly"]),
            suite("b", ["nightly"]),
            suite("c", ["nightly"]),
            suite("d", ["weekly"]),
        ].join("\n");
        const only = scratch(suites);
        expect(
            validate(only, ["--tier", "nightly"], { WISHBOX_VALIDATE_ONLY: "a, first; c" }).status,
        ).toBe(0);
        expect(ran(only)).toEqual(["a, first", "c"]);
        expect(report(only, "nightly").results.map((r) => r.suite)).toEqual(["a, first", "c"]);

        const skip = scratch(suites);
        expect(validate(skip, ["--tier", "nightly"], { WISHBOX_VALIDATE_SKIP: "b" }).status).toBe(
            0,
        );
        expect(ran(skip)).toEqual(["a, first", "c"]);

        for (const env of [
            { WISHBOX_VALIDATE_ONLY: "d" },
            { WISHBOX_VALIDATE_SKIP: "b;e" },
            { WISHBOX_VALIDATE_ONLY: "b", WISHBOX_VALIDATE_SKIP: "c" },
        ]) {
            const dir = scratch(suites);
            const r = validate(dir, ["--tier", "nightly"], env);
            expect(r.status, JSON.stringify(env)).toBe(2);
            expect(ran(dir), JSON.stringify(env)).toEqual([]);
            expect(reports(dir), JSON.stringify(env)).toEqual([]);
        }
    });
});
