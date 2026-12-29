import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    checkInvariants,
    checkKnownFailures,
    driftCheck,
    parseInvariants,
    parseKnownFailures,
} from "../src/index.ts";

// The 30 s the package's test script gives, also when Stryker runs these tests itself.
vi.setConfig({ testTimeout: 30_000 });

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

const made: string[] = [];

afterEach(() => {
    for (const dir of made.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function scratch(): string {
    const dir = mkdtempSync(join(tmpdir(), "wishbox-registry-"));
    made.push(dir);
    return dir;
}

function write(dir: string, path: string, content: string): void {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
}

describe("known failures (G1)", () => {
    const registry = [
        "[[failure]]",
        'case = "corpus/ice-slide-tunnel"',
        'reason = "thin collider at speed, SIM-4"',
        "",
        "[[failure]]",
        'case = "corpus/owl-wakes-late"',
        'reason = "waits on MEC-3"',
        "",
    ].join("\n");

    it("parses each listed case", () => {
        expect(parseKnownFailures(registry)).toEqual([
            { case: "corpus/ice-slide-tunnel", reason: "thin collider at speed, SIM-4" },
            { case: "corpus/owl-wakes-late", reason: "waits on MEC-3" },
        ]);
        expect(parseKnownFailures("")).toEqual([]);
    });

    it("requires a reason for every case", () => {
        expect(() => parseKnownFailures('[[failure]]\ncase = "corpus/a"\n')).toThrow();
    });

    it("rejects malformed entries and names the file and entry", () => {
        const ok = '[[failure]]\ncase = "corpus/a"\nreason = "r"\n';
        const malformed = [
            'failure = "corpus/a"\n',
            "failure = [1]\n",
            `${ok}\n[[failure]]\ncase = ""\nreason = "r"\n`,
            `${ok}\n[[failure]]\ncase = 3\nreason = "r"\n`,
            `${ok}\n[[failure]]\ncase = "corpus/b"\nreason = ""\n`,
        ];
        for (const text of malformed) {
            expect(() => parseKnownFailures(text), text).toThrow(/known-failures\.toml/);
        }
        expect(() => parseKnownFailures(`${ok}\n[[failure]]\ncase = "corpus/b"\n`)).toThrow(
            /entry 2 needs a reason/,
        );
        expect(() => parseInvariants('invariant = "x"\n')).toThrow(/invariants\.toml/);
        expect(() =>
            parseInvariants('[[invariant]]\nid = "x"\nstatement = "s"\nsource = "A1"\n'),
        ).toThrow(/invariants\.toml: entry 1 needs a test/);
    });

    it("is quiet while every listed case still fails", () => {
        const outcomes = new Map<string, "pass" | "fail">([
            ["corpus/ice-slide-tunnel", "fail"],
            ["corpus/owl-wakes-late", "fail"],
            ["corpus/goose-solo", "pass"],
        ]);
        expect(checkKnownFailures(parseKnownFailures(registry), outcomes)).toEqual([]);
    });

    it("errors when a listed case starts passing, naming it", () => {
        const outcomes = new Map<string, "pass" | "fail">([
            ["corpus/ice-slide-tunnel", "pass"],
            ["corpus/owl-wakes-late", "fail"],
        ]);
        const errors = checkKnownFailures(parseKnownFailures(registry), outcomes);
        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("corpus/ice-slide-tunnel");
    });

    it("errors when a listed case no longer exists", () => {
        const outcomes = new Map<string, "pass" | "fail">([["corpus/owl-wakes-late", "fail"]]);
        const errors = checkKnownFailures(parseKnownFailures(registry), outcomes);
        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("corpus/ice-slide-tunnel");
    });

    it("errors on a case listed twice", () => {
        const twice = `${registry}\n[[failure]]\ncase = "corpus/owl-wakes-late"\nreason = "again"\n`;
        const outcomes = new Map<string, "pass" | "fail">([
            ["corpus/ice-slide-tunnel", "fail"],
            ["corpus/owl-wakes-late", "fail"],
        ]);
        const errors = checkKnownFailures(parseKnownFailures(twice), outcomes);
        expect(errors.some((e) => e.includes("corpus/owl-wakes-late"))).toBe(true);
    });

    it("starts empty in the repo (section 7.3)", () => {
        const text = readFileSync(join(root, "harness/corpus/known-failures.toml"), "utf8");
        expect(parseKnownFailures(text)).toEqual([]);
    });
});

describe("the invariant registry (section 6.1 principle 2)", () => {
    it("passes when every invariant names a test that exists", () => {
        const dir = scratch();
        write(dir, "crates/sim/tests/rng.rs", "#[test]\nfn streams_do_not_collide() {}\n");
        const toml = [
            "[[invariant]]",
            'id = "A2.rng-streams"',
            'statement = "RNG streams never collide"',
            'source = "A2"',
            'test = "crates/sim/tests/rng.rs"',
            'name = "streams_do_not_collide"',
            "",
        ].join("\n");
        expect(checkInvariants(dir, parseInvariants(toml))).toEqual([]);
    });

    it("fails an invariant whose test file is missing or lacks the named test", () => {
        const dir = scratch();
        write(dir, "crates/sim/tests/rng.rs", "#[test]\nfn something_else() {}\n");
        const toml = [
            "[[invariant]]",
            'id = "A2.rng-streams"',
            'statement = "RNG streams never collide"',
            'source = "A2"',
            'test = "crates/sim/tests/rng.rs"',
            'name = "streams_do_not_collide"',
            "",
            "[[invariant]]",
            'id = "A3.golden-trig"',
            'statement = "math.rs matches the golden bit tables"',
            'source = "A3"',
            'test = "crates/sim/tests/math.rs"',
            'name = "golden_tables"',
            "",
        ].join("\n");
        const problems = checkInvariants(dir, parseInvariants(toml));
        expect(problems).toHaveLength(2);
        expect(problems.some((p) => p.includes("A2.rng-streams"))).toBe(true);
        expect(problems.some((p) => p.includes("A3.golden-trig"))).toBe(true);
    });

    it("fails an invariant with no test and an id listed twice", () => {
        expect(() =>
            parseInvariants('[[invariant]]\nid = "x"\nstatement = "s"\nsource = "A1"\n'),
        ).toThrow();
        const dir = scratch();
        write(dir, "t.test.ts", 'it("one", () => {});\n');
        const entry =
            '[[invariant]]\nid = "dup"\nstatement = "s"\nsource = "G1"\ntest = "t.test.ts"\nname = "one"\n';
        const problems = checkInvariants(dir, parseInvariants(`${entry}\n${entry}`));
        expect(problems.some((p) => p.includes("dup"))).toBe(true);
    });

    it("matches test names literally and by the file's language", () => {
        const dir = scratch();
        write(dir, "a.test.ts", 'it("rejects xzy (plain)", () => {});\n');
        write(dir, "b.test.ts", "test.concurrent(`holds for (n)`, () => {});\n");
        write(dir, "c.rs", "#[test]\nfn holds_for_all<T>() {}\n");
        write(dir, "d.rs", 'it("holds", () => {});\n');
        const entry = (id: string, test: string, name: string): string =>
            `[[invariant]]\nid = "${id}"\nstatement = "s"\nsource = "D8"\ntest = "${test}"\nname = "${name}"\n`;
        const toml = [
            entry("dot", "a.test.ts", "rejects x.y (plain)"),
            entry("each", "b.test.ts", "holds for (n)"),
            entry("generic", "c.rs", "holds_for_all"),
            entry("rust-it", "d.rs", "holds"),
            entry("prefix", "a.test.ts", "rejects"),
        ].join("\n");
        const problems = checkInvariants(dir, parseInvariants(toml));
        expect(problems.map((p) => p.split(":")[0]).sort()).toEqual(["dot", "prefix", "rust-it"]);
    });

    // An invariant counts as checked only by a test that runs (section 6.1 principle 2).
    it("counts only tests that run, not skipped or todo tests or plain functions", () => {
        const dir = scratch();
        write(
            dir,
            "a.test.ts",
            [
                'it("runs", () => {});',
                'test("runs too", () => {});',
                'it.skip("skipped", () => {});',
                'test.skip("skipped too", () => {});',
                'it.todo("later");',
                'test.todo("later too");',
                'describe.skip("off", () => {\n    it("inside a skipped group", () => {});\n});',
                "",
            ].join("\n"),
        );
        write(
            dir,
            "b.rs",
            [
                "#[test]",
                "fn runs() {}",
                "",
                "#[test]",
                "#[should_panic]",
                "fn panics() {}",
                "",
                "proptest! {",
                "    #[test]",
                "    fn holds(x in 0..10u32) {}",
                "}",
                "",
                "#[test]",
                "#[ignore]",
                "fn ignored() {}",
                "",
                '#[ignore = "slow"]',
                "#[test]",
                "fn ignored_with_reason() {}",
                "",
                "fn helper() {}",
                "",
            ].join("\n"),
        );
        const entry = (id: string, test: string, name: string): string =>
            `[[invariant]]\nid = "${id}"\nstatement = "s"\nsource = "D8"\ntest = "${test}"\nname = "${name}"\n`;
        const toml = [
            entry("ts-runs", "a.test.ts", "runs"),
            entry("ts-runs-too", "a.test.ts", "runs too"),
            entry("ts-skip", "a.test.ts", "skipped"),
            entry("ts-skip-too", "a.test.ts", "skipped too"),
            entry("ts-todo", "a.test.ts", "later"),
            entry("ts-todo-too", "a.test.ts", "later too"),
            entry("ts-group", "a.test.ts", "inside a skipped group"),
            entry("rs-runs", "b.rs", "runs"),
            entry("rs-panics", "b.rs", "panics"),
            entry("rs-prop", "b.rs", "holds"),
            entry("rs-ignored", "b.rs", "ignored"),
            entry("rs-ignored-reason", "b.rs", "ignored_with_reason"),
            entry("rs-helper", "b.rs", "helper"),
        ].join("\n");
        const problems = checkInvariants(dir, parseInvariants(toml));
        expect(problems.map((p) => p.split(":")[0]).sort()).toEqual(
            [
                "rs-helper",
                "rs-ignored",
                "rs-ignored-reason",
                "ts-group",
                "ts-skip",
                "ts-skip-too",
                "ts-todo",
                "ts-todo-too",
            ].sort(),
        );
    });

    it("counts a test that follows a skipped group, and none inside one in any spelling", () => {
        const dir = scratch();
        write(
            dir,
            "a.test.ts",
            [
                'describe.skip("off", () => {',
                '    it("inside", () => {',
                "        expect(f(1)).toBe((2));",
                "    });",
                "});",
                "",
                'it("after the group", () => {});',
                "",
                'describe.concurrent.skip("off too", () => {',
                '    it("inside a concurrent group", () => {});',
                "});",
                "",
                'describe.skip ("spaced", () => {',
                '    it("inside a spaced group", () => {});',
                "});",
                "",
                'describe.todo("later", () => {',
                '    it("inside a todo group", () => {});',
                "});",
                "",
                'describe("on", () => {',
                '    it("inside a running group", () => {});',
                "});",
                "",
                '// it("in a comment", () => {});',
                "const s = 'it(\"in a string\", () => {})';",
                'test("last", () => {});',
                "",
            ].join("\n"),
        );
        const entry = (id: string, name: string): string =>
            `[[invariant]]\nid = "${id}"\nstatement = "s"\nsource = "D8"\ntest = "a.test.ts"\nname = "${name}"\n`;
        const toml = [
            entry("inside", "inside"),
            entry("after", "after the group"),
            entry("concurrent", "inside a concurrent group"),
            entry("spaced", "inside a spaced group"),
            entry("todo-group", "inside a todo group"),
            entry("running-group", "inside a running group"),
            entry("comment", "in a comment"),
            entry("string", "in a string"),
            entry("last", "last"),
        ].join("\n");
        const problems = checkInvariants(dir, parseInvariants(toml));
        expect(problems.map((p) => p.split(":")[0]).sort()).toEqual(
            ["comment", "concurrent", "inside", "spaced", "string", "todo-group"].sort(),
        );
    });

    it("reads every spelling of the Rust test and ignore attributes", () => {
        const dir = scratch();
        write(
            dir,
            "c.rs",
            [
                "# [test]",
                "fn hash_spaced() {}",
                "",
                "#[ test ]",
                "fn bracket_spaced() {}",
                "",
                "#[tokio::test]",
                "async fn runner() {}",
                "",
                "#[tokio :: test]",
                "async fn runner_spaced() {}",
                "",
                '#[tokio:: test(flavor = "current_thread")]',
                "async fn runner_args() {}",
                "",
                "#[test ]",
                "fn closing_spaced() {}",
                "",
                "#[test]",
                "# [ignore]",
                "fn ignored_hash_spaced() {}",
                "",
                "#[test]",
                "#[ ignore ]",
                "fn ignored_bracket_spaced() {}",
                "",
                "#[testing]",
                "fn not_a_test() {}",
                "",
                "#[test]",
                "#[ignored_by_nobody]",
                "fn not_ignored() {}",
                "",
            ].join("\n"),
        );
        const entry = (name: string): string =>
            `[[invariant]]\nid = "${name}"\nstatement = "s"\nsource = "D8"\ntest = "c.rs"\nname = "${name}"\n`;
        const names = [
            "hash_spaced",
            "bracket_spaced",
            "runner",
            "runner_spaced",
            "runner_args",
            "closing_spaced",
            "ignored_hash_spaced",
            "ignored_bracket_spaced",
            "not_a_test",
            "not_ignored",
        ];
        const problems = checkInvariants(dir, parseInvariants(names.map(entry).join("\n")));
        expect(problems.map((p) => p.split(":")[0]).sort()).toEqual(
            ["ignored_bracket_spaced", "ignored_hash_spaced", "not_a_test"].sort(),
        );
    });

    // A conditional skip, an attribute that always applies ignore, a cfg that is never true and a
    // test registered inside a function nobody calls all report green without running.
    it("counts no test that is skipped by a condition, compiled out or never registered", () => {
        const dir = scratch();
        write(
            dir,
            "a.test.ts",
            [
                'describe.skipIf(true)("off", () => {',
                '    it("inside a conditional skip", () => {});',
                "});",
                "",
                'it.skipIf(true)("skipped by a condition", () => {});',
                'it.runIf(false)("run by no condition", () => {});',
                "",
                "function later(): void {",
                '    it("inside an uncalled function", () => {});',
                "}",
                "",
                'it("runs", () => {});',
                "",
            ].join("\n"),
        );
        write(
            dir,
            "b.rs",
            [
                "#[cfg_attr(all(), ignore)]",
                "#[test]",
                "fn ignored_by_cfg_attr() {}",
                "",
                "#[cfg(any())]",
                "#[test]",
                "fn compiled_out() {}",
                "",
                "#[cfg(any())]",
                "mod hidden {",
                "    #[test]",
                "    fn inside_a_compiled_out_module() {}",
                "}",
                "",
                "#[test]",
                "fn runs() {}",
                "",
            ].join("\n"),
        );
        const entry = (id: string, test: string, name: string): string =>
            `[[invariant]]\nid = "${id}"\nstatement = "s"\nsource = "D8"\ntest = "${test}"\nname = "${name}"\n`;
        const toml = [
            entry("ts-group", "a.test.ts", "inside a conditional skip"),
            entry("ts-skip-if", "a.test.ts", "skipped by a condition"),
            entry("ts-run-if", "a.test.ts", "run by no condition"),
            entry("ts-uncalled", "a.test.ts", "inside an uncalled function"),
            entry("ts-runs", "a.test.ts", "runs"),
            entry("rs-cfg-attr", "b.rs", "ignored_by_cfg_attr"),
            entry("rs-cfg", "b.rs", "compiled_out"),
            entry("rs-module", "b.rs", "inside_a_compiled_out_module"),
            entry("rs-runs", "b.rs", "runs"),
        ].join("\n");
        const problems = checkInvariants(dir, parseInvariants(toml));
        expect(problems.map((p) => p.split(":")[0]).sort()).toEqual(
            [
                "rs-cfg",
                "rs-cfg-attr",
                "rs-module",
                "ts-group",
                "ts-run-if",
                "ts-skip-if",
                "ts-uncalled",
            ].sort(),
        );
    });

    it("is complete in the repo", () => {
        const text = readFileSync(join(root, "harness/invariants.toml"), "utf8");
        const invariants = parseInvariants(text);
        expect(invariants.length).toBeGreaterThan(0);
        expect(checkInvariants(root, invariants)).toEqual([]);
    });
});

describe("the codegen drift check (P0-2, ADR 001, SCH-6)", () => {
    const generated: Record<string, string> = {
        "src/recipe.ts": "export type Recipe = { version: 1 };\n",
        "schemas/recipe.json": '{"type":"object"}\n',
        "wishbox-mechanics.d.ts": "export declare function emit(key: string): void;\n",
    };

    function regenerate(out: string): void {
        for (const [path, content] of Object.entries(generated)) {
            write(out, path, content);
        }
    }

    function committed(): string {
        const dir = scratch();
        regenerate(dir);
        return dir;
    }

    it("passes when the committed output equals a fresh generation", async () => {
        expect(await driftCheck(committed(), regenerate)).toEqual([]);
    });

    it("fails on a hand edit and names the file", async () => {
        const dir = committed();
        writeFileSync(join(dir, "src/recipe.ts"), "export type Recipe = { version: 2 };\n");
        expect(await driftCheck(dir, regenerate)).toEqual(["src/recipe.ts"]);
    });

    it("lists every generated file when nothing is committed, sorted, and cleans up", async () => {
        let fresh = "";
        const missing = join(scratch(), "packages/spec");
        const drifted = await driftCheck(missing, (out) => {
            fresh = out;
            write(out, "z.ts", "z\n");
            regenerate(out);
        });
        expect(drifted).toEqual([
            "schemas/recipe.json",
            "src/recipe.ts",
            "wishbox-mechanics.d.ts",
            "z.ts",
        ]);
        expect(fresh.length).toBeGreaterThan(0);
        expect(existsSync(fresh)).toBe(false);
    });

    it("removes the fresh folder when generation fails", async () => {
        let fresh = "";
        await expect(
            driftCheck(committed(), (out) => {
                fresh = out;
                write(out, "partial.ts", "p\n");
                throw new Error("codegen failed");
            }),
        ).rejects.toThrow("codegen failed");
        expect(existsSync(fresh)).toBe(false);
    });

    it("fails on a hand-added and a hand-deleted file", async () => {
        const dir = committed();
        write(dir, "src/extra.ts", "export const extra = 1;\n");
        unlinkSync(join(dir, "schemas/recipe.json"));
        expect([...(await driftCheck(dir, regenerate))].sort()).toEqual(
            ["schemas/recipe.json", "src/extra.ts"].sort(),
        );
    });
});
