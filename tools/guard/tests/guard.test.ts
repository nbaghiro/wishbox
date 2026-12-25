import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parseExceptions, protectedChanges, scanFile, scanRepo } from "../src/index.ts";
import type { Exception, Violation } from "../src/index.ts";

// Planted violations are assembled from parts so the guard never finds them in this file.
const j = (...parts: string[]): string => parts.join("");
const imp = (names: string, spec: string): string =>
    j("import ", names, " from ", '"', spec, '";\n');

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const cli = join(root, "tools/guard/src/cli.ts");

const abiException: Exception = {
    path: "crates/engine/src/abi.rs",
    lint: "unsafe_code",
    reason: "the audited ABI module",
    approver: "Naib",
};

function rules(path: string, content: string, exceptions: Exception[] = []): string[] {
    return scanFile(path, content, exceptions).map((v: Violation) => v.rule);
}

describe("suppressions (D8, A8)", () => {
    it("rejects a planted allow attribute in Rust", () => {
        const src = j("#[al", "low(dead_code)]\nfn unused() {}\n");
        expect(rules("crates/sim/src/step.rs", src)).toContain("suppression");
    });

    it("rejects an inner allow and an expect attribute", () => {
        expect(rules("crates/schema/src/lib.rs", j("#![al", "low(clippy::pedantic)]\n"))).toContain(
            "suppression",
        );
        expect(rules("crates/sim/src/rng.rs", j("#[exp", "ect(clippy::float_cmp)]\n"))).toContain(
            "suppression",
        );
    });

    it("rejects a planted ESLint directive in every comment form", () => {
        const forms = [
            j("/* eslint-", "disable */\n"),
            j("// eslint-", "disable-next-line no-console\n"),
            j("const a = 1; // eslint-", "disable-line\n"),
        ];
        for (const src of forms) {
            expect(rules("packages/client/src/index.ts", src)).toContain("suppression");
        }
    });

    it("rejects every TypeScript directive", () => {
        for (const directive of ["ignore", "expect-error", "nocheck"]) {
            const src = j("// @t", "s-", directive, "\nexport const x = 1;\n");
            expect(rules("packages/agents/src/index.ts", src)).toContain("suppression");
        }
    });

    it("reports the path and line of the violation", () => {
        const src = j("export const a = 1;\n\n// @t", "s-ignore\nexport const b = 2;\n");
        const found = scanFile("packages/db/src/index.ts", src, []);
        expect(found).toHaveLength(1);
        expect(found[0]?.line).toBe(3);
        expect(found[0]?.path).toBe("packages/db/src/index.ts");
    });
});

describe("the any type (D8)", () => {
    it("rejects an any annotation, an any cast and a double cast", () => {
        const plants = [
            j("export function f(x: ", "any): number { return 1; }\n"),
            j('export const y = JSON.parse("1") as ', "any;\n"),
            j("export const z = 1 as unknown ", "as string;\n"),
        ];
        for (const src of plants) {
            expect(rules("apps/server/src/index.ts", src), src).toContain("any");
        }
    });

    it("leaves words that only contain the letters alone", () => {
        const src = j(
            'export const company: string = "anyone";\n',
            "export function anyOf(): number { return 1; }\n",
        );
        expect(rules("apps/web/src/index.ts", src)).toEqual([]);
    });
});

describe("mocking libraries (section 6.1)", () => {
    it("rejects each mocking library", () => {
        const plants: [string, string][] = [
            ["packages/client/tests/a.test.ts", j("vi.", 'mock("x");\n')],
            ["packages/client/tests/b.test.ts", j("jest.", 'mock("x");\n')],
            ["packages/db/tests/c.test.ts", imp("sinon", j("si", "non"))],
            ["apps/web/tests/d.test.ts", imp("{ http }", j("m", "sw"))],
            ["crates/sim/tests/e.rs", j("use mock", "all::automock;\n")],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), path).toContain("mocking");
        }
    });
});

describe("determinism bans (A3, A8, abi-v1.md 2.4)", () => {
    it("rejects a planted hash map and hash set", () => {
        expect(
            rules("crates/sim/src/world.rs", j("use std::collections::Hash", "Map;\n")),
        ).toContain("disallowed-type");
        expect(rules("crates/lumen/src/search.rs", j("fn s(x: Hash", "Set<u32>) {}\n"))).toContain(
            "disallowed-type",
        );
    });

    it("allows BTreeMap", () => {
        expect(rules("crates/sim/src/world.rs", "use std::collections::BTreeMap;\n")).toEqual([]);
    });

    it("rejects a planted float sine outside math.rs", () => {
        expect(rules("crates/sim/src/step.rs", j("let a = f6", "4::sin(1.0);\n"))).toContain(
            "float-method",
        );
        expect(rules("crates/render/src/framing.rs", j("let a = f3", "2::sin(1.0);\n"))).toContain(
            "float-method",
        );
    });

    it("rejects the 32-bit float type in sim, script and lumen outside math.rs", () => {
        const plant = j("pub struct Body {\n    pub x: f3", "2,\n}\n");
        for (const path of [
            "crates/sim/src/world.rs",
            "crates/script/src/interp.rs",
            "crates/lumen/src/bot.rs",
        ]) {
            expect(rules(path, plant), path).toContain("f32-type");
        }
    });

    it("allows the 32-bit float type in math.rs and in crates outside the simulation", () => {
        const plant = j("pub struct S32(f3", "2);\n");
        expect(rules("crates/sim/src/math.rs", plant)).toEqual([]);
        expect(rules("crates/render/src/frame.rs", plant)).toEqual([]);
    });
});

describe("unsafe code and the one exception (D8, A8)", () => {
    const plant = j("pub fn read(p: *const u8) -> u8 {\n    un", "safe { *p }\n}\n");

    it("rejects unsafe code outside the exceptions", () => {
        expect(rules("crates/engine/src/native.rs", plant, [abiException])).toContain(
            "unsafe_code",
        );
        expect(rules("crates/sim/src/step.rs", plant, [abiException])).toContain("unsafe_code");
    });

    it("lets the listed file use the listed lint only", () => {
        expect(rules("crates/engine/src/abi.rs", plant, [abiException])).toEqual([]);
        const suppressed = j("#[al", "low(clippy::pedantic)]\n", plant);
        expect(rules("crates/engine/src/abi.rs", suppressed, [abiException])).toEqual([
            "suppression",
        ]);
    });

    it("rejects unsafe code in abi.rs when the exception is absent", () => {
        expect(rules("crates/engine/src/abi.rs", plant)).toContain("unsafe_code");
    });

    it("parses exceptions and requires path, lint, reason and approver", () => {
        const toml = j(
            '[[exception]]\npath = "crates/engine/src/abi.rs"\nlint = "unsafe_code"\n',
            'reason = "r"\napprover = "Naib"\n',
        );
        expect(parseExceptions(toml)).toEqual([{ ...abiException, reason: "r" }]);
        expect(() =>
            parseExceptions('[[exception]]\npath = "crates/engine/src/abi.rs"\n'),
        ).toThrow();
        expect(parseExceptions("")).toEqual([]);
    });
});

describe("import boundaries (monorepo.md, Packages and apps)", () => {
    const rejected: [string, string][] = [
        ["packages/agents/src/index.ts", imp("{ drizzle }", "drizzle-orm")],
        ["apps/server/src/index.ts", imp("pg", "pg")],
        ["packages/client/src/index.ts", imp("Anthropic", "@anthropic-ai/sdk")],
        ["packages/agents/src/index.ts", imp("ts", "typescript")],
        ["packages/overlays/src/index.ts", imp("{ tokens }", "@wishbox/ui")],
        ["packages/overlays/src/index.ts", imp("{ mark }", "@wishbox/brand")],
        ["packages/client/src/index.ts", imp("{ db }", "@wishbox/db")],
        ["packages/client/src/index.ts", imp("{ runTurn }", "@wishbox/agents")],
        ["packages/client/src/index.ts", imp("{ compile }", "@wishbox/mechanics")],
        ["packages/client/src/index.ts", imp("type { ImageProvider }", "@wishbox/images")],
        ["apps/live/src/index.ts", imp("{ db }", "@wishbox/db")],
        ["apps/live/src/index.ts", imp("{ createSession }", "@wishbox/client")],
        ["apps/web/src/index.ts", imp("{ start }", "../../server/src/index.ts")],
        [
            "packages/agents/src/index.ts",
            imp("{ model }", "../../../harness/sessions/faults/model.ts"),
        ],
        ["packages/agents/src/index.ts", imp("{ plan }", "../../../spikes/P0-8/plan.ts")],
        [
            "packages/client/src/index.ts",
            j("export const m = await WebAssembly.", "instantiate(bytes);\n"),
        ],
        [
            "apps/server/src/index.ts",
            j("const { drizzle } = await import(", '"drizzle-orm"', ");\n"),
        ],
    ];

    it("rejects each import outside its allowed package", () => {
        for (const [path, src] of rejected) {
            expect(rules(path, src), `${path}: ${src}`).toContain("import-boundary");
        }
    });

    const allowed: [string, string][] = [
        ["packages/db/src/index.ts", j(imp("{ drizzle }", "drizzle-orm"), imp("pg", "pg"))],
        ["packages/agents/src/index.ts", imp("Anthropic", "@anthropic-ai/sdk")],
        ["packages/mechanics/src/index.ts", imp("ts", "typescript")],
        [
            "apps/live/src/index.ts",
            j(imp("type { Turn }", "@wishbox/protocol"), imp("{ loadSim }", "@wishbox/engine")),
        ],
        ["harness/sessions/driver.ts", imp("{ model }", "./faults/model.ts")],
        [
            "packages/engine/src/index.ts",
            j("export const m = await WebAssembly.", "instantiate(bytes);\n"),
        ],
        ["packages/client/src/index.ts", imp("{ loadSim }", "@wishbox/engine")],
    ];

    it("allows each import inside its allowed package", () => {
        for (const [path, src] of allowed) {
            expect(rules(path, src), `${path}: ${src}`).toEqual([]);
        }
    });
});

describe("the old name (ADR 019, still open item 9)", () => {
    it("rejects the old name in code and in paths, case ignored", () => {
        expect(
            rules("packages/ui/src/index.ts", j('export const name = "Ghos', 'ties";\n')),
        ).toContain("legacy-name");
        expect(
            rules("crates/cli/src/main.rs", j('const TAG: &str = "ghos', 'ties/v1";\n')),
        ).toContain("legacy-name");
        expect(rules(j("catalog/ghos", "ties/notes.txt"), "plain\n")).toContain("legacy-name");
    });

    it("allows it in the design archive", () => {
        expect(rules("docs/design/engine.md", j("The GHOS", "TIES engine\n"))).toEqual([]);
    });
});

describe("files a build branch may not change (section 7.1, monorepo.md Rules)", () => {
    it("lists every protected path in a change", () => {
        const changed = [
            "budgets.toml",
            "tools/guard/exceptions.toml",
            "harness/corpus/known-failures.toml",
            "harness/cassettes/turns/abc.json",
            "crates/sim/tests/step.rs",
            "packages/db/tests/jobs.test.ts",
            "crates/sim/src/step.rs",
            "packages/db/src/index.ts",
        ];
        expect([...protectedChanges(changed)].sort()).toEqual(
            [
                "budgets.toml",
                "crates/sim/tests/step.rs",
                "harness/cassettes/turns/abc.json",
                "harness/corpus/known-failures.toml",
                "packages/db/tests/jobs.test.ts",
                "tools/guard/exceptions.toml",
            ].sort(),
        );
    });
});

describe("the repo as committed", () => {
    it("passes the guard", async () => {
        expect(await scanRepo(root)).toEqual([]);
    });
});

describe("the guard command", () => {
    const made: string[] = [];

    afterEach(() => {
        for (const dir of made.splice(0)) {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    function scratch(files: Record<string, string>): string {
        const dir = mkdtempSync(join(tmpdir(), "wishbox-guard-"));
        made.push(dir);
        execFileSync("git", ["init", "-q", "-b", "scratch"], { cwd: dir });
        const all = { "tools/guard/exceptions.toml": "", ...files };
        for (const [path, content] of Object.entries(all)) {
            mkdirSync(dirname(join(dir, path)), { recursive: true });
            writeFileSync(join(dir, path), content);
        }
        execFileSync("git", ["add", "-A"], { cwd: dir });
        return dir;
    }

    function run(dir: string, args: string[]): { status: number | null; out: string } {
        const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
        return { status: r.status, out: `${r.stdout}${r.stderr}` };
    }

    const planted: Record<string, string> = {
        "crates/sim/src/world.rs": j("use std::collections::Hash", "Map;\n"),
        "crates/sim/src/step.rs": j("pub fn s() -> f64 { f6", "4::sin(1.0) }\n"),
        "crates/schema/src/lib.rs": j("#[al", "low(dead_code)]\nfn a() {}\n"),
        "packages/client/src/index.ts": j("// eslint-", "disable-next-line\nexport const a = 1;\n"),
        "packages/agents/src/index.ts": j("// @t", "s-ignore\nexport const b = 1;\n"),
        "packages/db/src/index.ts": j("export const c: ", "any = 1;\n"),
    };

    it("fails on each planted violation in the staged files and names the file", () => {
        for (const [path, content] of Object.entries(planted)) {
            const dir = scratch({ [path]: content });
            const { status, out } = run(dir, ["--staged"]);
            expect(status, path).toBe(1);
            expect(out, path).toContain(path);
        }
    });

    it("passes a clean tree", () => {
        const dir = scratch({ "packages/db/src/index.ts": "export const c: number = 1;\n" });
        expect(run(dir, ["--staged"]).status).toBe(0);
        expect(run(dir, ["--all"]).status).toBe(0);
    });

    it("has no override flag", () => {
        const dir = scratch(planted);
        for (const flag of ["--force", "--no-verify", "--allow", "--skip"]) {
            expect(run(dir, ["--staged", flag]).status, flag).not.toBe(0);
        }
    });
});
