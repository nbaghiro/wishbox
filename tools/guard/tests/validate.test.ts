import { execFileSync, spawnSync } from "node:child_process";
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    realpathSync,
    rmSync,
    symlinkSync,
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

// HAR-10 (build-plan.md 5.2, 6.10): `--changed` limits the quick tier to the suites of what a
// branch touched. A suite names what it covers in `paths`, git-style globs from the repo root, and
// runs under `--changed` only when a changed file matches one; a suite with no `paths` covers the
// whole tree and always runs. What a branch touched is its commits since it left main, then what is
// staged, unstaged or untracked; on main itself, after a merge, it is what the merge brought in.
const author = ["-c", "user.name=t", "-c", "user.email=t@example.com"];

function commit(dir: string, message: string): void {
    git(dir, ["add", "-A"]);
    git(dir, [...author, "commit", "-q", "--no-verify", "-m", message]);
}

function write(dir: string, files: Record<string, string>): void {
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), content);
    }
}

// The error a run stops on: its message line, not the source line Node prints above it.
function stopLine(err: string): string {
    return (
        err
            .split("\n")
            .map((line) => line.trim())
            .find((line) => line.startsWith("Error:")) ?? ""
    );
}

describe("pnpm validate --changed (HAR-10)", () => {
    // A repo whose main holds the suites and a starting tree, then a README-only commit, checked
    // out on a unit branch that has one README-only commit of its own.
    function repo(suites: string, files: Record<string, string> = {}): string {
        const dir = realpathSync(mkdtempSync(join(tmpdir(), "wishbox-changed-")));
        made.push(dir);
        write(dir, {
            "harness/suites.toml": suites,
            ".gitignore": "ran.log\nharness/reports/\n",
            "README.md": "one\n",
            ...files,
        });
        git(dir, ["init", "-q", "-b", "main"]);
        commit(dir, "start");
        write(dir, { "README.md": "two\n" });
        commit(dir, "readme on main");
        git(dir, ["checkout", "-q", "-b", "unit/X-1"]);
        write(dir, { "README.md": "three\n" });
        commit(dir, "readme on the branch");
        return dir;
    }

    const tree = {
        "crates/a.rs": "fn a() {}\n",
        "Cargo.toml": "[workspace]\n",
        "packages/a.ts": "export const a = 1;\n",
        "docs/a.md": "a\n",
    };

    const four = [
        suite("rust", ["quick", "commit"], 'paths = ["crates/**", "Cargo.toml"]'),
        suite("typescript", ["quick", "commit"], 'paths = ["packages/**"]'),
        suite("everything", ["quick", "commit"]),
        suite("commit only", ["commit"], 'paths = ["crates/**"]'),
    ].join("\n");

    function changed(dir: string): Run {
        return validate(dir, ["--tier", "quick", "--changed"]);
    }

    it("runs a quick suite with paths only when the branch touched one of them", () => {
        const dir = repo(four, tree);
        write(dir, { "packages/a.ts": "export const a = 2;\n" });
        commit(dir, "change a package");
        const { status, err } = changed(dir);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["typescript", "everything"]);
        const results = report(dir, "quick").results;
        expect(results.map((r) => [r.suite, r.result])).toEqual([
            ["rust", "skipped"],
            ["typescript", "pass"],
            ["everything", "pass"],
        ]);
        expect(results[0]?.note ?? "").toMatch(/chang/i);
        expect(results[0]?.seconds).toBe(0);
    });

    it("runs every suite of the tier without --changed, paths or not", () => {
        const dir = repo(four, tree);
        write(dir, { "packages/a.ts": "export const a = 2;\n" });
        commit(dir, "change a package");
        expect(validate(dir, ["--tier", "quick"]).status).toBe(0);
        expect(ran(dir)).toEqual(["rust", "typescript", "everything"]);
        rmSync(join(dir, "ran.log"));
        expect(validate(dir, ["--tier", "commit"]).status).toBe(0);
        expect(ran(dir)).toEqual(["rust", "typescript", "everything", "commit only"]);
    });

    it("runs only the suites with no paths when the branch touched nothing they cover", () => {
        const dir = repo(four, tree);
        write(dir, { "docs/a.md": "b\n" });
        commit(dir, "change a doc");
        const { status, err } = changed(dir);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["everything"]);
        expect(report(dir, "quick").results.map((r) => [r.suite, r.result])).toEqual([
            ["rust", "skipped"],
            ["typescript", "skipped"],
            ["everything", "pass"],
        ]);
    });

    it("counts every commit of the branch since it left main", () => {
        const dir = repo(four, tree);
        write(dir, { "crates/a.rs": "fn b() {}\n" });
        commit(dir, "change a crate");
        write(dir, { "docs/a.md": "b\n" });
        commit(dir, "then a doc");
        expect(changed(dir).status).toBe(0);
        expect(ran(dir)).toEqual(["rust", "everything"]);
    });

    it("leaves out what main changed after the branch left it", () => {
        const dir = repo(four, tree);
        git(dir, ["checkout", "-q", "main"]);
        write(dir, { "crates/a.rs": "fn main_only() {}\n" });
        commit(dir, "change a crate on main");
        git(dir, ["checkout", "-q", "unit/X-1"]);
        write(dir, { "packages/a.ts": "export const a = 3;\n" });
        commit(dir, "change a package");
        expect(changed(dir).status).toBe(0);
        expect(ran(dir)).toEqual(["typescript", "everything"]);
    });

    it("counts staged, unstaged and untracked changes as touched", () => {
        const cases: [string, (dir: string) => void, string[]][] = [
            [
                "unstaged",
                (dir) => {
                    write(dir, { "crates/a.rs": "fn c() {}\n" });
                },
                ["rust", "everything"],
            ],
            [
                "staged",
                (dir) => {
                    write(dir, { "Cargo.toml": "[workspace]\nmembers = []\n" });
                    git(dir, ["add", "Cargo.toml"]);
                },
                ["rust", "everything"],
            ],
            [
                "untracked",
                (dir) => {
                    write(dir, { "packages/new/b.ts": "export const b = 1;\n" });
                },
                ["typescript", "everything"],
            ],
        ];
        for (const [kind, change, expected] of cases) {
            const dir = repo(four, tree);
            change(dir);
            const { status, err } = changed(dir);
            expect(status, `${kind}: ${err}`).toBe(0);
            expect(ran(dir), kind).toEqual(expected);
        }
    });

    it("counts a deleted file and both sides of a rename as touched", () => {
        const deleted = repo(four, tree);
        rmSync(join(deleted, "crates/a.rs"));
        commit(deleted, "delete a crate file");
        expect(changed(deleted).status).toBe(0);
        expect(ran(deleted)).toEqual(["rust", "everything"]);

        const renamed = repo(four, tree);
        git(renamed, ["mv", "packages/a.ts", "docs/a.ts"]);
        commit(renamed, "move a package file out");
        expect(changed(renamed).status).toBe(0);
        expect(ran(renamed)).toEqual(["typescript", "everything"]);
    });

    it("runs on main the suites of what the last merge brought in", () => {
        const dir = repo(four, tree);
        write(dir, { "crates/a.rs": "fn merged() {}\n" });
        commit(dir, "change a crate");
        git(dir, ["checkout", "-q", "main"]);
        git(dir, [...author, "merge", "-q", "--no-ff", "--no-edit", "unit/X-1"]);
        const { status, err } = changed(dir);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["rust", "everything"]);
    });

    // With nothing to count a branch from, every quick suite runs: a skip is only for a suite
    // whose paths the branch is known to have left alone.
    it("runs every quick suite when the repo has no main to count from", () => {
        const dir = repo(four, tree);
        git(dir, ["branch", "-q", "-D", "main"]);
        write(dir, { "docs/a.md": "b\n" });
        commit(dir, "change a doc");
        const { status, err } = changed(dir);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["rust", "typescript", "everything"]);
        expect(report(dir, "quick").results.map((r) => [r.suite, r.result])).toEqual([
            ["rust", "pass"],
            ["typescript", "pass"],
            ["everything", "pass"],
        ]);
    });

    it("counts from origin/main when there is no local main", () => {
        const dir = repo(four, tree);
        git(dir, ["update-ref", "refs/remotes/origin/main", "main"]);
        git(dir, ["branch", "-q", "-D", "main"]);
        write(dir, { "packages/a.ts": "export const a = 5;\n" });
        commit(dir, "change a package");
        const { status, err } = changed(dir);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["typescript", "everything"]);
    });

    it("prefers the local main over origin/main", () => {
        const dir = repo(four, tree);
        git(dir, ["update-ref", "refs/remotes/origin/main", "main~1"]);
        git(dir, ["checkout", "-q", "main"]);
        write(dir, { "crates/a.rs": "fn on_main() {}\n" });
        commit(dir, "change a crate on main");
        git(dir, ["checkout", "-q", "-b", "unit/X-3"]);
        write(dir, { "packages/a.ts": "export const a = 6;\n" });
        commit(dir, "change a package");
        const { status, err } = changed(dir);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["typescript", "everything"]);
    });

    it("runs every quick suite on main when no merge has landed yet", () => {
        const dir = repo(four, tree);
        git(dir, ["checkout", "-q", "main"]);
        const { status, err } = changed(dir);
        expect(status, err).toBe(0);
        expect(ran(dir)).toEqual(["rust", "typescript", "everything"]);
    });

    it("still skips a touched suite while a path it needs is missing", () => {
        const dir = repo(
            [
                suite(
                    "rust",
                    ["quick"],
                    'paths = ["crates/**"]\nneeds = ["crates/cli/Cargo.toml"]',
                ),
                suite("everything", ["quick"]),
            ].join("\n"),
            tree,
        );
        write(dir, { "crates/a.rs": "fn d() {}\n" });
        commit(dir, "change a crate");
        expect(changed(dir).status).toBe(0);
        expect(ran(dir)).toEqual(["everything"]);
        const note = report(dir, "quick").results[0]?.note ?? "";
        expect(note).toContain("crates/cli/Cargo.toml");
    });

    it("fails the quick tier when a touched suite fails, and not for an untouched one", () => {
        const dir = repo(
            [
                suite("rust", ["quick"], 'paths = ["crates/**"]', 1),
                suite("typescript", ["quick"], 'paths = ["packages/**"]', 1),
                suite("everything", ["quick"]),
            ].join("\n"),
            tree,
        );
        write(dir, { "packages/a.ts": "export const a = 4;\n" });
        commit(dir, "change a package");
        expect(changed(dir).status).toBe(1);
        expect(report(dir, "quick").results.map((r) => [r.suite, r.result])).toEqual([
            ["rust", "skipped"],
            ["typescript", "fail"],
            ["everything", "pass"],
        ]);
    });

    it("refuses --changed outside the quick tier", () => {
        const dir = repo(four, tree);
        for (const t of tiers.filter((name) => name !== "quick")) {
            const { status, err } = validate(dir, ["--tier", t, "--changed"]);
            expect(status, t).toBe(2);
            expect(err, t).toMatch(/usage|--changed/i);
        }
        expect(ran(dir)).toEqual([]);
        expect(reports(dir)).toEqual([]);
    });

    // A suite's paths are git-style globs over repo paths: `*` and `?` stay inside one folder,
    // `**` crosses folders, and both match names that start with a dot, so a change under
    // `.github/` or to a dotfile still runs the suites that cover it.
    it("matches dotted names, folders and single characters as git-style globs do", () => {
        const globs = [
            suite("ci", ["quick"], 'paths = [".github/**"]'),
            suite("typescript", ["quick"], 'paths = ["packages/**"]'),
            suite("top crates", ["quick"], 'paths = ["crates/*.rs"]'),
            suite("tests", ["quick"], 'paths = ["harness/**/x.ts"]'),
            suite("one char", ["quick"], 'paths = ["docs/?.md"]'),
            suite("manifest", ["quick"], 'paths = ["Cargo.toml"]'),
        ].join("\n");
        const cases: [string, string, string[]][] = [
            [".github/workflows/ci.yml", "a\n", ["ci"]],
            ["packages/a/.eslintrc.json", "{}\n", ["typescript"]],
            ["packages/.hidden/a.ts", "export {};\n", ["typescript"]],
            ["crates/.a.rs", "\n", ["top crates"]],
            ["crates/sub/a.rs", "\n", []],
            ["harness/x.ts", "\n", ["tests"]],
            ["harness/a/.b/x.ts", "\n", ["tests"]],
            ["harness/ax.ts", "\n", []],
            ["docs/b.md", "\n", ["one char"]],
            ["docs/bc.md", "\n", []],
            ["docs/b/c.md", "\n", []],
            ["Cargoxtoml", "\n", []],
            ["crates/Cargo.toml", "\n", []],
            ["xpackages/a.ts", "\n", []],
            [".github", "\n", []],
        ];
        for (const [path, content, expected] of cases) {
            const dir = repo(globs);
            write(dir, { [path]: content });
            commit(dir, `touch ${path}`);
            const { status, err } = changed(dir);
            expect(status, `${path}: ${err}`).toBe(0);
            expect(ran(dir), path).toEqual(expected);
        }
    }, 120_000);

    // The report of a --changed run says so and names the commit it counted from, so a quick
    // report shows which suites ran and against what.
    it("records in the report that it counted changes and the commit it counted from", () => {
        const dir = repo(four, tree);
        const fork = git(dir, ["rev-parse", "main"]);
        write(dir, { "packages/a.ts": "export const a = 7;\n" });
        commit(dir, "change a package");
        expect(changed(dir).status).toBe(0);
        const scoped = report(dir, "quick") as Report & { changed?: unknown; base?: unknown };
        expect(scoped.changed).toBe(true);
        expect(scoped.base).toBe(fork);
    });

    it("records the first parent of the last merge as the base on main", () => {
        const dir = repo(four, tree);
        const before = git(dir, ["rev-parse", "main"]);
        git(dir, ["checkout", "-q", "main"]);
        git(dir, [...author, "merge", "-q", "--no-ff", "--no-edit", "unit/X-1"]);
        expect(changed(dir).status).toBe(0);
        const scoped = report(dir, "quick") as Report & { changed?: unknown; base?: unknown };
        expect(scoped.changed).toBe(true);
        expect(scoped.base).toBe(before);
    });

    it("records a null base when there is no main to count from", () => {
        const dir = repo(four, tree);
        git(dir, ["branch", "-q", "-D", "main"]);
        expect(changed(dir).status).toBe(0);
        const scoped = report(dir, "quick") as Report & { changed?: unknown; base?: unknown };
        expect(scoped.changed).toBe(true);
        expect(scoped).toHaveProperty("base", null);
    });

    it("leaves the changed and base fields out of a full run's report", () => {
        const dir = repo(four, tree);
        expect(validate(dir, ["--tier", "quick"]).status).toBe(0);
        const full = report(dir, "quick");
        expect(Object.keys(full).sort()).toEqual(["results", "sha", "tier"]);
    });

    it("refuses a paths field that isn't a list of strings, naming the suite", () => {
        for (const value of ['"crates/**"', "[1]", "3"]) {
            const entry = `[[suite]]\nname = "p1"\ntiers = ["quick"]\ncommand = "true"\npaths = ${value}\n`;
            const dir = scratch(`${suite("good", ["quick"])}\n${entry}`);
            const { status, err } = validate(dir, ["--tier", "quick"]);
            expect(status, value).not.toBe(0);
            expect(status, value).not.toBeNull();
            const line = stopLine(err);
            expect(line, `${value}\n${err}`).toContain("harness/suites.toml");
            expect(line, value).toContain("p1");
            expect(line, value).toContain("paths");
            expect(ran(dir), value).toEqual([]);
        }
    });
});

interface OwnSuite {
    name: string;
    tiers: string[];
    built: boolean;
}

function ownBlocks(): string[] {
    return readFileSync(join(root, "harness/suites.toml"), "utf8").split(/^(?=\[\[suite\]\])/m);
}

function ownList(): OwnSuite[] {
    return ownBlocks()
        .map((block) => ({
            name: /^name = "([^"]*)"$/m.exec(block)?.[1] ?? "",
            tiers: [...(/^tiers = \[(.*)\]$/m.exec(block)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map(
                (m) => m[1] ?? "",
            ),
            built: /^command = /m.test(block),
        }))
        .filter((s) => s.name.length > 0);
}

// A scratch repo on main holding the repo's own harness/suites.toml, with each command replaced by
// one that records the suite's name and exits with the status `status` gives it, every path a
// suite needs made, and `extra` appended as further entries.
function ownRepo(status: (name: string) => number, extra = ""): string {
    const needs = new Set<string>();
    const text = ownBlocks()
        .map((block) => {
            const name = /^name = "([^"]*)"$/m.exec(block)?.[1];
            if (name === undefined) {
                return block;
            }
            const listed = /^needs = \[(.*)\]$/m.exec(block)?.[1] ?? "";
            for (const m of listed.matchAll(/"([^"]+)"/g)) {
                needs.add(m[1] ?? "");
            }
            const record = `command = "printf '%s\\\\n' '${name}' >> ran.log; exit ${String(status(name))}"`;
            return block.replace(/^command = .*$/m, record);
        })
        .join("");
    const files: Record<string, string> = {
        ".gitignore": "ran.log\nharness/reports/\n",
        "crates/sim/src/lib.rs": "\n",
        ".docs/notes.md": "a\n",
    };
    for (const path of needs) {
        files[/\.\w+$/.test(path) ? path : `${path}/.keep`] = "";
    }
    const dir = scratch(`${text}\n${extra}`, files);
    git(dir, ["branch", "-m", "main"]);
    return dir;
}

describe("the repo's own suites under the HAR-10 runner (build-plan.md 5.2)", () => {
    // HAR-10's acceptance: a planted failure in any registered suite fails its tier.
    it("fails each tier on a planted failure in any one of its registered suites", () => {
        const built = ownList().filter((s) => s.built);
        expect(built.length).toBeGreaterThan(10);
        for (const planted of built) {
            for (const t of planted.tiers) {
                const dir = ownRepo((name) => (name === planted.name ? 1 : 0));
                const { status, err } = validate(dir, ["--tier", t]);
                expect(status, `${planted.name} in ${t}: ${err}`).toBe(1);
                const results = report(dir, t).results;
                const failed = results.filter((r) => r.result === "fail").map((r) => r.suite);
                expect(failed, `${planted.name} in ${t}`).toEqual([planted.name]);
                expect(ran(dir), `${planted.name} in ${t}`).toContain(planted.name);
            }
        }
    }, 600_000);

    // HAR-10's acceptance: adding a suite is one entry in suites.toml.
    it("runs a suite added as one entry, in every tier it names, after the rest", () => {
        const added = suite("added by one entry", ["quick", "commit", "weekly"]);
        const dir = ownRepo(() => 0, added);
        for (const t of ["quick", "commit", "weekly"]) {
            const { status, err } = validate(dir, ["--tier", t]);
            expect(status, `${t}: ${err}`).toBe(0);
            const names = report(dir, t).results.map((r) => r.suite);
            expect(names.at(-1), t).toBe("added by one entry");
            const own = ownList()
                .filter((s) => s.tiers.includes(t))
                .map((s) => s.name);
            expect(names.slice(0, -1), t).toEqual(own);
        }
        expect(validate(dir, ["--tier", "nightly"]).status).toBe(0);
        expect(report(dir, "nightly").results.map((r) => r.suite)).not.toContain(
            "added by one entry",
        );
    }, 120_000);

    // 6.10: a unit's agents and the integration step run `--tier quick --changed`, which leaves
    // out the Rust suites when a branch touched no Rust and keeps the whole-tree checks.
    it("leaves the Rust suites out of quick --changed on a docs-only branch and runs them on a crate change", () => {
        const rustOnly = ["rust", "native host build"];
        const quick = ownList()
            .filter((s) => s.tiers.includes("quick") && s.built)
            .map((s) => s.name);
        for (const name of [...rustOnly, "check", "invariant registry"]) {
            expect(quick, name).toContain(name);
        }
        const dir = ownRepo(() => 0);
        git(dir, ["checkout", "-q", "-b", "unit/X-2"]);
        write(dir, { ".docs/notes.md": "b\n" });
        commit(dir, "docs");

        const docs = validate(dir, ["--tier", "quick", "--changed"]);
        expect(docs.status, docs.err).toBe(0);
        for (const name of rustOnly) {
            expect(ran(dir), name).not.toContain(name);
        }
        for (const name of ["check", "invariant registry"]) {
            expect(ran(dir), name).toContain(name);
        }

        rmSync(join(dir, "ran.log"));
        write(dir, { "crates/sim/src/lib.rs": "pub fn changed() {}\n" });
        commit(dir, "crate");
        const crate = validate(dir, ["--tier", "quick", "--changed"]);
        expect(crate.status, crate.err).toBe(0);
        for (const name of [...rustOnly, "check", "invariant registry"]) {
            expect(ran(dir), name).toContain(name);
        }
    }, 120_000);
});

// 5.2 and 6.10: the commit, nightly, weekly and release tiers run their suites against the real
// stack from infra/compose.yaml, so validate brings it up first with `docker compose up -d
// --wait` and reports that step ahead of the suites. A `docker` placed first on PATH records how
// it was called and exits with the status it is given.
describe("pnpm validate and the stack (HAR-10)", () => {
    const composeFile = "services: {}\n";

    function withDocker(status: number): { bin: string; log: string } {
        const bin = realpathSync(mkdtempSync(join(tmpdir(), "wishbox-docker-")));
        made.push(bin);
        const log = join(bin, "docker.log");
        const script = join(bin, "docker");
        writeFileSync(
            script,
            `#!/bin/sh\nprintf '%s|%s\\n' "$PWD" "$*" >> '${log}'\nexit ${String(status)}\n`,
        );
        chmodSync(script, 0o755);
        return { bin, log };
    }

    function calls(log: string): string[] {
        return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
    }

    const stackTiers = ["commit", "nightly", "weekly", "release"];
    const name = "stack from infra/compose.yaml";

    it("starts the stack before the suites of the commit, nightly, weekly and release tiers", () => {
        for (const t of stackTiers) {
            const dir = scratch(suite("s", [t]), { "infra/compose.yaml": composeFile });
            const docker = withDocker(0);
            const { status, err } = validate(dir, ["--tier", t], {
                PATH: `${docker.bin}:${process.env["PATH"] ?? ""}`,
            });
            expect(status, `${t}: ${err}`).toBe(0);
            expect(calls(docker.log), t).toEqual([
                `${dir}|compose -f infra/compose.yaml up -d --wait`,
            ]);
            const results = report(dir, t).results;
            expect(
                results.map((r) => [r.suite, r.result]),
                t,
            ).toEqual([
                [name, "pass"],
                ["s", "pass"],
            ]);
            expect(typeof results[0]?.seconds, t).toBe("number");
            expect(err, t).toContain(name);
        }
    });

    it("leaves the stack alone in the quick, pre-commit and devices tiers", () => {
        for (const t of ["quick", "pre-commit", "devices"]) {
            const dir = scratch(suite("s", [t]), { "infra/compose.yaml": composeFile });
            const docker = withDocker(0);
            const { status, err } = validate(dir, ["--tier", t], {
                PATH: `${docker.bin}:${process.env["PATH"] ?? ""}`,
            });
            expect(status, `${t}: ${err}`).toBe(0);
            expect(calls(docker.log), t).toEqual([]);
            expect(
                report(dir, t).results.map((r) => r.suite),
                t,
            ).toEqual(["s"]);
        }
    });

    it("starts no stack in a repo with no infra/compose.yaml", () => {
        const dir = scratch(suite("s", ["commit"]));
        const docker = withDocker(0);
        const { status, err } = validate(dir, ["--tier", "commit"], {
            PATH: `${docker.bin}:${process.env["PATH"] ?? ""}`,
        });
        expect(status, err).toBe(0);
        expect(calls(docker.log)).toEqual([]);
        expect(report(dir, "commit").results.map((r) => r.suite)).toEqual(["s"]);
    });

    it("fails the tier when the stack doesn't come up, and still runs and reports the suites", () => {
        const dir = scratch(suite("s", ["commit"]), { "infra/compose.yaml": composeFile });
        const docker = withDocker(1);
        const { status, err } = validate(dir, ["--tier", "commit"], {
            PATH: `${docker.bin}:${process.env["PATH"] ?? ""}`,
        });
        expect(status, err).toBe(1);
        expect(report(dir, "commit").results.map((r) => [r.suite, r.result])).toEqual([
            [name, "fail"],
            ["s", "pass"],
        ]);
    });

    it("fails the tier and names docker when there is no docker to start the stack", () => {
        const dir = scratch(suite("s", ["commit"]), { "infra/compose.yaml": composeFile });
        const bin = realpathSync(mkdtempSync(join(tmpdir(), "wishbox-nodocker-")));
        made.push(bin);
        for (const tool of ["git", "sh"]) {
            const found = execFileSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" });
            symlinkSync(found.trim(), join(bin, tool));
        }
        const { status, err } = validate(dir, ["--tier", "commit"], { PATH: bin });
        expect(status, err).toBe(1);
        const results = report(dir, "commit").results;
        expect(results.map((r) => [r.suite, r.result])).toEqual([
            [name, "fail"],
            ["s", "pass"],
        ]);
        expect(results[0]?.note ?? "").toMatch(/docker/i);
    });
});
