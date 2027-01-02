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
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import prettier from "prettier";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import { parseExceptions } from "../src/index.ts";

// The 30 s the package's test script gives, also when Stryker runs these tests itself.
vi.setConfig({ testTimeout: 30_000 });

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

type Table = Record<string, unknown>;

function text(path: string): string {
    return readFileSync(join(root, path), "utf8");
}

function toml(path: string): Table {
    return parseToml(text(path));
}

function json(path: string): Table {
    return JSON.parse(text(path)) as Table;
}

function table(value: unknown): Table {
    expect(typeof value).toBe("object");
    expect(value).not.toBeNull();
    return value as Table;
}

function level(value: unknown): unknown {
    return typeof value === "object" && value !== null ? (value as Table)["level"] : value;
}

describe("the Rust toolchain (P0-2, D1 as amended)", () => {
    it("pins one nightly with wasm32 and the native host targets", () => {
        const toolchain = table(toml("rust-toolchain.toml")["toolchain"]);
        expect(toolchain["channel"]).toMatch(/^nightly-\d{4}-\d{2}-\d{2}$/);
        const targets = toolchain["targets"] as string[];
        expect(targets).toContain("wasm32-unknown-unknown");
        expect(targets.some((t) => t.startsWith("x86_64-"))).toBe(true);
        expect(targets.some((t) => t.startsWith("aarch64-"))).toBe(true);
        const components = toolchain["components"] as string[];
        expect(components).toEqual(expect.arrayContaining(["rustfmt", "clippy"]));
    });

    it("sets the shared lints at the workspace root (A8, monorepo.md Strictness)", () => {
        const lints = table(table(toml("Cargo.toml")["workspace"])["lints"]);
        const clippy = table(lints["clippy"]);
        for (const name of [
            "pedantic",
            "unwrap_used",
            "expect_used",
            "panic",
            "todo",
            "unimplemented",
            "dbg_macro",
            "print_stdout",
            "float_cmp",
            "allow_attributes",
        ]) {
            expect(level(clippy[name]), name).toBe("deny");
        }
        expect(level(table(lints["rust"])["unsafe_code"])).toBe("forbid");
    });

    // Only engine may keep its own table, for abi.rs, and it repeats every workspace lint at the
    // workspace's level except unsafe_code, so no other check drops out with the inheritance.
    it("has every crate inherit the workspace lints, or engine repeat them but unsafe_code", () => {
        const workspace = table(table(toml("Cargo.toml")["workspace"])["lints"]);
        const crates = existsSync(join(root, "crates")) ? readdirSync(join(root, "crates")) : [];
        for (const name of crates.filter((c) =>
            existsSync(join(root, "crates", c, "Cargo.toml")),
        )) {
            const lints = table(toml(`crates/${name}/Cargo.toml`)["lints"]);
            if (lints["workspace"] === true) {
                continue;
            }
            expect(name, "only engine sets its own lint levels").toBe("engine");
            for (const [group, entries] of Object.entries(workspace)) {
                const own = table(lints[group]);
                for (const [lint, value] of Object.entries(table(entries))) {
                    if (group === "rust" && lint === "unsafe_code") {
                        expect(level(own[lint]), "engine's unsafe_code").toBe("allow");
                        const exceptions = parseExceptions(text("tools/guard/exceptions.toml"));
                        expect(exceptions).toContainEqual(
                            expect.objectContaining({
                                path: "crates/engine/src/abi.rs",
                                lint: "unsafe_code",
                            }),
                        );
                    } else {
                        expect(own[lint], `${group}.${lint}`).toEqual(value);
                    }
                }
            }
        }
    });

    it("bans hash maps and the unpinned float methods in clippy.toml (A3, A8, abi-v1.md 2.4)", () => {
        const clippy = toml("clippy.toml");
        const paths = (key: string): string[] =>
            (clippy[key] as unknown[]).map((entry) =>
                typeof entry === "string" ? entry : String((entry as Table)["path"]),
            );
        const types = paths("disallowed-types");
        const hashed = ["Map", "Set"].map((kind) => `std::collections::Hash${kind}`);
        expect(types).toEqual(expect.arrayContaining(hashed));
        const banned = [
            "sin",
            "cos",
            "tan",
            "asin",
            "acos",
            "atan",
            "atan2",
            "sinh",
            "cosh",
            "tanh",
            "asinh",
            "acosh",
            "atanh",
            "exp",
            "exp2",
            "exp_m1",
            "ln",
            "log",
            "log2",
            "log10",
            "ln_1p",
            "powf",
            "powi",
            "cbrt",
            "hypot",
            "mul_add",
            "min",
            "max",
            "clamp",
            "signum",
            "rem_euclid",
            "div_euclid",
            "sin_cos",
        ];
        const allowed = ["sqrt", "abs", "copysign", "floor", "ceil", "trunc", "round_ties_even"];
        const methods = paths("disallowed-methods");
        for (const float of ["f32", "f64"]) {
            for (const name of banned) {
                expect(methods, `${float}::${name}`).toContain(`${float}::${name}`);
            }
            for (const name of allowed) {
                expect(methods, `${float}::${name}`).not.toContain(`${float}::${name}`);
            }
        }
    });

    // abi-v1.md is the founder's spec, so the check runs from it to clippy.toml: every method a
    // 2.4 list item names is banned on both float types. clippy.toml may ban more, like sin_cos.
    it("bans in clippy.toml every float method abi-v1.md 2.4 names, on both float types", () => {
        const spec = text(".docs/spec/abi-v1.md");
        const start = spec.indexOf("### 2.4 Enforcement");
        const end = spec.indexOf("### 2.5", start);
        expect(start).toBeGreaterThan(-1);
        const layer =
            /\n2\. \*\*Clippy `disallowed_methods`\*\*[\s\S]*?\n {3}- float-to-integer/.exec(
                spec.slice(start, end),
            );
        expect(layer).not.toBeNull();
        const named = (layer?.[0] ?? "")
            .split("\n")
            .filter((line) => line.startsWith("   - "))
            .flatMap((line) =>
                [...(line.split(" because ")[0] ?? "").matchAll(/`(\w+)`/g)].map((m) => m[1] ?? ""),
            );
        expect(named).toEqual(expect.arrayContaining(["sin", "hypot", "mul_add", "div_euclid"]));
        const methods = (toml("clippy.toml")["disallowed-methods"] as unknown[]).map((entry) =>
            typeof entry === "string" ? entry : String((entry as Table)["path"]),
        );
        for (const name of named) {
            for (const float of ["f32", "f64"]) {
                expect(methods, `${float}::${name}`).toContain(`${float}::${name}`);
            }
        }
    });

    it("never enables SIMD or the native CPU (abi-v1.md 2.4 item 4)", () => {
        const config = text(".cargo/config.toml");
        expect(config).not.toMatch(/simd128|relaxed-simd|target-cpu\s*=\s*native/);
    });

    it("formats Rust with four spaces", () => {
        const fmt = toml("rustfmt.toml");
        expect(fmt["hard_tabs"] ?? false).toBe(false);
        expect(fmt["tab_spaces"] ?? 4).toBe(4);
    });

    it("configures cargo deny and cargo vet", () => {
        const deny = toml("deny.toml");
        for (const section of ["licenses", "advisories", "bans", "sources"]) {
            expect(deny[section], section).toBeDefined();
        }
        expect(existsSync(join(root, "supply-chain/config.toml"))).toBe(true);
    });

    it("keeps the planted-bug fixtures in the guard's lane and out of the default members", () => {
        expect(existsSync(join(root, "tools/plants"))).toBe(false);
        expect(text("CODEOWNERS")).not.toMatch(/tools\/plants/);
        const workspace = table(toml("Cargo.toml")["workspace"]);
        const defaults = (workspace["default-members"] ?? workspace["members"] ?? []) as string[];
        for (const member of defaults) {
            expect(member).not.toMatch(/^tools\//);
        }
        const named =
            text("harness/suites.toml").match(/\btools\/[\w./-]*(Cargo\.toml|\.sh)\b/g) ?? [];
        expect(named.length).toBeGreaterThan(0);
        for (const path of named) {
            expect(path).toMatch(/^tools\/guard\//);
            expect(existsSync(join(root, path)), path).toBe(true);
        }
    });

    it("commits the audit imports that cargo vet --locked reads without fetching", () => {
        const imports = Object.keys(table(toml("supply-chain/config.toml")["imports"] ?? {}));
        const lock = existsSync(join(root, "supply-chain/imports.lock"));
        expect(imports.length === 0 || lock, imports.join(", ")).toBe(true);
    });
});

describe("the TypeScript workspace (P0-2, D8, monorepo.md)", () => {
    it("runs check from the root with pnpm and enables the hooks on install (D19)", () => {
        const pkg = json("package.json");
        expect(pkg["private"]).toBe(true);
        expect(String(pkg["packageManager"])).toMatch(/^pnpm@\d+\.\d+\.\d+/);
        const scripts = table(pkg["scripts"]);
        expect(typeof scripts["check"]).toBe("string");
        expect(String(scripts["prepare"])).toContain("core.hooksPath .githooks");
    });

    // The determinism runner's pure logic is its own package, so its tests and mutation run need no
    // browser, device, native build or engine (decided 2026-12-28).
    it("keeps the matrix's pure runner logic in @wishbox/trace-compare, tested and mutated", () => {
        const workspace = parseYaml(text("pnpm-workspace.yaml")) as { packages: string[] };
        expect(
            workspace.packages.some((g) => g === "harness/trace-compare" || g === "harness/*"),
        ).toBe(true);
        const pkg = json("harness/trace-compare/package.json");
        expect(pkg["name"]).toBe("@wishbox/trace-compare");
        expect(pkg["exports"]).toBe("./src/index.ts");
        expect(existsSync(join(root, "harness/trace-compare/src/index.ts"))).toBe(true);
        const scripts = table(pkg["scripts"]);
        expect(String(scripts["test"])).toMatch(/^vitest run( --test-timeout=\d+)?$/);
        expect(String(scripts["mutate"])).toBe(
            "stryker run ../../packages/config/stryker.config.js",
        );
        const deps = Object.keys({
            ...(pkg["dependencies"] as Table | undefined),
            ...(pkg["devDependencies"] as Table | undefined),
        });
        for (const launcher of [
            "@wishbox/engine",
            "@wishbox/determinism",
            "playwright",
            "workerd",
        ]) {
            expect(deps, launcher).not.toContain(launcher);
        }
        expect(deps).toContain("@stryker-mutator/core");
        const determinism = json("harness/determinism/package.json");
        expect(table(determinism["dependencies"])["@wishbox/trace-compare"]).toBe("workspace:*");
        expect(existsSync(join(root, "harness/determinism/src/compare.ts"))).toBe(false);
    });

    it("includes the guard in the pnpm workspace", () => {
        const workspace = parseYaml(text("pnpm-workspace.yaml")) as { packages: string[] };
        const matches = workspace.packages.some(
            (glob) => glob === "tools/guard" || glob === "tools/*",
        );
        expect(matches).toBe(true);
        expect(workspace.packages).toEqual(expect.arrayContaining(["packages/*", "apps/*"]));
    });

    it("has a Turborepo task graph with a check task", () => {
        const turbo = json("turbo.json");
        expect(Object.keys(table(turbo["tasks"]))).toContain("check");
    });

    it("keeps the strict compiler options in packages/config", () => {
        const options = table(json("packages/config/tsconfig.base.json")["compilerOptions"]);
        for (const flag of [
            "strict",
            "noUncheckedIndexedAccess",
            "exactOptionalPropertyTypes",
            "noImplicitOverride",
            "noPropertyAccessFromIndexSignature",
            "verbatimModuleSyntax",
        ]) {
            expect(options[flag], flag).toBe(true);
        }
    });

    // The Solid apps and packages (monorepo.md) are .tsx, and `pnpm typecheck` must read them, the
    // harness flows, evals and fuzz included.
    it("type-checks the Solid .tsx files with the workspace's compiler options", () => {
        const config = json("packages/config/tsconfig.json");
        const include = (config["include"] ?? []) as string[];
        const reads = (path: string): boolean =>
            include.some((glob) => matchesGlob(path, glob.replace(/^(\.\.\/)+/, "")));
        for (const path of [
            "apps/web/src/stage.tsx",
            "packages/ui/src/index.tsx",
            "packages/overlays/src/panel.tsx",
            "packages/client/src/index.ts",
            "tools/guard/src/index.ts",
            "harness/flows/families/play.tsx",
            "evals/src/runner.ts",
            "fuzz/src/specs.ts",
        ]) {
            expect(reads(path), path).toBe(true);
        }
        const options = {
            ...table(json("packages/config/tsconfig.base.json")["compilerOptions"]),
            ...table(config["compilerOptions"] ?? {}),
        };
        expect(options["jsx"]).toBe("preserve");
        expect(options["jsxImportSource"]).toBe("solid-js");
    });

    it("resolves Prettier to four spaces, double quotes, semicolons and width 100", async () => {
        const config = await prettier.resolveConfig(join(root, "tools/guard/tests/repo.test.ts"));
        expect(config).toMatchObject({
            tabWidth: 4,
            singleQuote: false,
            semi: true,
            printWidth: 100,
        });
    });

    it("resolves ESLint with no inline config, no any and no console", async () => {
        const eslint = new ESLint({ cwd: root });
        const config = (await eslint.calculateConfigForFile(
            join(root, "tools/guard/src/index.ts"),
        )) as { linterOptions?: { noInlineConfig?: boolean }; rules?: Record<string, unknown> };
        expect(config.linterOptions?.noInlineConfig).toBe(true);
        const severity = (rule: string): unknown => {
            const value = config.rules?.[rule];
            return Array.isArray(value) ? value[0] : value;
        };
        expect([2, "error"]).toContain(severity("@typescript-eslint/no-explicit-any"));
        expect([2, "error"]).toContain(severity("no-console"));
    });

    // TypeScript modules in .mts and .cts are TypeScript like .ts (D8: strict typing), and
    // JavaScript is app code too, so no-console holds for every script extension.
    it("lints .mts and .cts with the typed rules and every JavaScript file with no console", async () => {
        const eslint = new ESLint({ cwd: root });
        const severity = async (path: string, rule: string): Promise<unknown> => {
            const config = (await eslint.calculateConfigForFile(join(root, path))) as
                { rules?: Record<string, unknown> } | undefined;
            const value = config?.rules?.[rule];
            return Array.isArray(value) ? value[0] : value;
        };
        for (const path of ["tools/guard/src/run.mts", "packages/client/src/load.cts"]) {
            for (const rule of [
                "no-console",
                "@typescript-eslint/no-explicit-any",
                "@typescript-eslint/no-unsafe-member-access",
            ]) {
                expect([2, "error"], `${path}: ${rule}`).toContain(await severity(path, rule));
            }
        }
        for (const path of [
            "tools/guard/src/run.js",
            "tools/guard/src/run.mjs",
            "packages/client/src/load.cjs",
        ]) {
            expect([2, "error"], path).toContain(await severity(path, "no-console"));
        }
    });

    it("type-checks .mts and .cts files with the workspace's compiler options", () => {
        const include = (json("packages/config/tsconfig.json")["include"] ?? []) as string[];
        const reads = (path: string): boolean =>
            include.some((glob) => matchesGlob(path, glob.replace(/^(\.\.\/)+/, "")));
        for (const path of [
            "tools/guard/src/run.mts",
            "packages/client/src/load.cts",
            "harness/sessions/src/drive.mts",
            "apps/server/src/boot.cts",
        ]) {
            expect(reads(path), path).toBe(true);
        }
    });

    // D8 asks for strict typing; leaving a flag out of the base switches it off as surely as
    // setting it to false, and unreachable code and unused labels are errors only when false.
    it("sets every strict compiler option in tsconfig.base.json", () => {
        const options = table(json("packages/config/tsconfig.base.json")["compilerOptions"]);
        for (const flag of [
            "strict",
            "noUncheckedIndexedAccess",
            "exactOptionalPropertyTypes",
            "noImplicitOverride",
            "noPropertyAccessFromIndexSignature",
            "noImplicitReturns",
            "noFallthroughCasesInSwitch",
            "noUnusedLocals",
            "noUnusedParameters",
        ]) {
            expect(options[flag], flag).toBe(true);
        }
        for (const flag of [
            "noImplicitAny",
            "strictNullChecks",
            "strictFunctionTypes",
            "strictBindCallApply",
            "strictPropertyInitialization",
            "noImplicitThis",
            "useUnknownInCatchVariables",
            "alwaysStrict",
        ]) {
            expect([undefined, true], flag).toContain(options[flag]);
        }
        expect(options["allowUnreachableCode"]).toBe(false);
        expect(options["allowUnusedLabels"]).toBe(false);
    });

    // pnpm check reaches the guard's tests only through this script.
    it("runs the guard's whole test suite from its test script", () => {
        const scripts = table(json("tools/guard/package.json")["scripts"]);
        expect(scripts["test"]).toBe("vitest run --test-timeout=30000");
    });

    // The guard's tests read root files that belong to no package and scan the whole tree, so a
    // change to any of them must reach Turborepo's hash: globalDependencies both stops a cached
    // pass from replaying and puts every package in scope for the hook's `...[HEAD]` filter.
    it("puts every root file the guard's tests read in turbo.json's globalDependencies", () => {
        const globs = (json("turbo.json")["globalDependencies"] ?? []) as string[];
        expect(Array.isArray(globs)).toBe(true);
        const read = [
            ...readFileSync(join(here, "repo.test.ts"), "utf8").matchAll(
                /\b(?:text|toml|json)\("([^"]+)"\)/g,
            ),
        ].map((m) => m[1] ?? "");
        expect(read).toEqual(expect.arrayContaining(["CODEOWNERS", "CLAUDE.md"]));
        const outside = read.filter((path) => !path.startsWith("tools/guard/"));
        for (const path of [
            ...outside,
            "harness/suites.toml",
            "harness/corpus/known-failures.toml",
            ".github/workflows/ci.yml",
            ".githooks/pre-commit",
            ".docs/spec/abi-v1.md",
            "infra/compose.yaml",
            "crates/sim/src/step.rs",
        ]) {
            const covered = globs.some((glob) =>
                matchesGlob(path, glob.replace(/^\$TURBO_ROOT\$\//, "")),
            );
            expect(covered, path).toBe(true);
        }
    });
});

describe("the founder-owned files (sections 6.8 and 7.2, G1, A8)", () => {
    it("holds every budget section and line of section 6.8", () => {
        const plan = text(".docs/build-plan.md");
        const start = plan.indexOf("### 6.8 Budgets as tests");
        const block = /```toml\n([\s\S]*?)```/.exec(plan.slice(start));
        expect(block).not.toBeNull();
        const planned = parseToml(block?.[1] ?? "") as Table;
        const budgets = toml("budgets.toml");
        const keys = (t: Table, prefix = ""): string[] =>
            Object.entries(t).flatMap(([k, v]) =>
                typeof v === "object" && v !== null && !Array.isArray(v)
                    ? keys(v as Table, `${prefix}${k}.`)
                    : [`${prefix}${k}`],
            );
        expect(keys(budgets).sort()).toEqual(keys(planned).sort());
    });

    it("lists only the ABI module as a guard exception", () => {
        const exceptions = parseExceptions(text("tools/guard/exceptions.toml"));
        expect(exceptions.length).toBeGreaterThan(0);
        for (const e of exceptions) {
            expect(e.path).toBe("crates/engine/src/abi.rs");
            expect(e.reason.length).toBeGreaterThan(0);
            expect(e.approver.length).toBeGreaterThan(0);
        }
    });

    const codeOwners = (path: string): string[] => {
        const rulesInOrder = text("CODEOWNERS")
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.length > 0 && !line.startsWith("#"))
            .map((line) => {
                const [pattern = "", ...owners] = line.split(/\s+/);
                return { pattern, owners };
            });
        const matches = (pattern: string): boolean => {
            const anchored = pattern.startsWith("/");
            const body = pattern.replace(/^\//, "");
            const source = body.replace(/\*\*|\*|[.+^${}()|[\]\\]/g, (token) =>
                token === "**" ? ".*" : token === "*" ? "[^/]*" : `\\${token}`,
            );
            const dir = body.endsWith("/") ? ".*" : "(/.*)?";
            const re = new RegExp(
                `${anchored || body.includes("/") ? "^" : "(^|/)"}${source}${dir}$`,
            );
            return re.test(path);
        };
        let found: string[] = [];
        for (const rule of rulesInOrder) {
            if (matches(rule.pattern)) {
                found = rule.owners;
            }
        }
        return found;
    };

    it("puts the protected files and every file that can switch a check off behind the founder", () => {
        for (const path of [
            "budgets.toml",
            "tools/guard/exceptions.toml",
            "harness/corpus/known-failures.toml",
            "harness/corpus/verdicts/goose-solo.json",
            "harness/cassettes/turns/abc.json",
            ".docs/adr/001-plan-of-record.md",
            "pnpm-lock.yaml",
            "Cargo.lock",
            "CODEOWNERS",
            ".cargo/config.toml",
            "rustfmt.toml",
            "clippy.toml",
            "deny.toml",
            "eslint.config.js",
            "packages/config/eslint.config.js",
            "turbo.json",
            "infra/compose.yaml",
            ".github/workflows/ci.yml",
            ".githooks/pre-commit",
            "tools/guard/src/scan.ts",
            "harness/invariants.toml",
            "crates/sim/src/lib.rs",
            "packages/engine/src/index.ts",
            "harness/suites.toml",
        ]) {
            expect(codeOwners(path), path).toContain("@nbaghiro");
        }
    });

    // CLAUDE.md says CODEOWNERS covers every config that can switch a check off; the claim holds
    // only if each path it names there is behind the founder, harness/suites.toml among them.
    it("backs every path CLAUDE.md says CODEOWNERS covers, harness/suites.toml included", () => {
        const claude = text("CLAUDE.md");
        const start = claude.indexOf("`CODEOWNERS` also covers");
        expect(start).toBeGreaterThan(-1);
        const end = claude.indexOf("\n\n", start);
        const paragraph = claude.slice(start, end === -1 ? claude.length : end);
        const named = [...paragraph.matchAll(/`([^`\s]+)`/g)]
            .map((m) => m[1] ?? "")
            .filter((token) => token !== "CODEOWNERS" && /[./]/.test(token));
        expect(named).toContain("harness/suites.toml");
        for (const token of named) {
            const sample = token.endsWith("/") ? `${token}x` : token;
            expect(codeOwners(sample), token).toContain("@nbaghiro");
        }
    });

    // CLAUDE.md says the tests and the harness oracles are owned by the founder through
    // CODEOWNERS, and every config below a package that can narrow, skip or replay a check is
    // one of the configs that can switch a check off (7.2).
    it("puts the test files, the oracles and every package-level check config behind the founder", () => {
        for (const path of [
            "packages/db/tests/jobs.test.ts",
            "apps/web/src/stage.spec.tsx",
            "crates/sim/tests/step.rs",
            "crates/sim/src/tests.rs",
            "harness/sessions/oracles.ts",
            "harness/sessions/oracles/collect.ts",
            "harness/sessions/src/oracles.ts",
            "harness/sessions/src/oracles/collect.ts",
            "packages/ui/src/index.tsx",
            "packages/client/api-extractor.json",
            "packages/client/turbo.json",
            "apps/web/turbo.json",
            "packages/client/vitest.config.ts",
            "apps/web/vite.config.ts",
            "apps/web/vitest.workspace.ts",
            "rust-toolchain",
            "tools/xtask/Cargo.toml",
        ]) {
            expect(codeOwners(path), path).toContain("@nbaghiro");
        }
    });

    // pnpm runs .pnpmfile.cjs on install, cargo runs build.rs before compiling, .gitattributes can
    // mark a source file binary so the guard skips it, and .gitignore decides what the guard sees.
    it("puts the files that rewrite installs, builds or what git tracks behind the founder", () => {
        for (const path of [
            ".pnpmfile.cjs",
            "packages/client/.pnpmfile.cjs",
            "crates/sim/build.rs",
            "tools/guard/plants/build.rs",
            ".gitattributes",
            "crates/sim/.gitattributes",
            ".gitignore",
            "packages/client/.gitignore",
            "packages/client/src/index.tsx",
        ]) {
            expect(codeOwners(path), path).toContain("@nbaghiro");
        }
    });
});

describe("hooks, agents and the local stack (D19, section 7.4, O16)", () => {
    it("has an executable pre-commit hook that runs the guard", () => {
        const hook = join(root, ".githooks/pre-commit");
        expect(statSync(hook).mode & 0o111).not.toBe(0);
        expect(readFileSync(hook, "utf8")).toContain("guard");
    });

    it("has a CLAUDE.md that points to the plan and names the files agents may not edit", () => {
        const claude = text("CLAUDE.md");
        for (const needle of [
            ".docs/build-plan.md",
            ".docs/monorepo.md",
            "budgets.toml",
            "known-failures.toml",
            "exceptions.toml",
        ]) {
            expect(claude, needle).toContain(needle);
        }
    });

    it("lists harness/suites.toml among the files the protected-file check fails on", () => {
        const claude = text("CLAUDE.md");
        const start = claude.indexOf("## Files agents may not edit");
        const end = claude.indexOf("`CODEOWNERS` also covers", start);
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        expect(claude.slice(start, end)).toContain("`harness/suites.toml`");
    });

    it("has a CLAUDE.md that describes the protected-file check without commit trailers (7.1 step 3)", () => {
        const claude = text("CLAUDE.md");
        expect(claude).toContain("--protected");
        expect(claude).not.toMatch(/Wishbox-Agent|trailer/i);
    });

    it("binds the local stack to the O16 ports only", () => {
        type Port = string | number | { published?: string | number };
        const compose = parseYaml(text("infra/compose.yaml")) as {
            services: Record<string, { image?: string; ports?: Port[] }>;
        };
        const hostPorts = (service: { ports?: Port[] }): number[] =>
            (service.ports ?? []).map((p) => {
                if (typeof p === "object") {
                    return Number(p.published);
                }
                const parts = String(p).split(":");
                return Number(parts.length >= 2 ? parts[parts.length - 2] : parts[0]);
            });
        const services = Object.values(compose.services);
        const all = services.flatMap(hostPorts);
        for (const port of all) {
            expect(port).toBeGreaterThanOrEqual(8470);
            expect(port).toBeLessThanOrEqual(8479);
            expect(port).not.toBe(8471);
        }
        const postgres = services.find((s) => (s.image ?? "").startsWith("postgres:18"));
        expect(postgres).toBeDefined();
        expect(hostPorts(postgres ?? {})).toContain(8473);
        const mailpit = services.find((s) => (s.image ?? "").includes("mailpit"));
        expect(hostPorts(mailpit ?? {})).toEqual(expect.arrayContaining([8476, 8477]));
        const storage = services.find((s) => {
            const ports = hostPorts(s);
            return ports.includes(8474) && ports.includes(8475);
        });
        expect(storage).toBeDefined();
        expect(all).toContain(8478);
    });

    // monorepo.md's layout puts a network shaper in infra/compose.yaml beside the fault proxy.
    it("runs a network shaper beside the fault proxy in the local stack (monorepo.md)", () => {
        const layout = text(".docs/monorepo.md");
        expect(layout).toMatch(/fault proxy, network\s+shaper/);
        const compose = parseYaml(text("infra/compose.yaml")) as {
            services: Record<string, { image?: string }>;
        };
        const names = Object.keys(compose.services);
        const shaper = names.find((name) => /shaper/i.test(name));
        expect(shaper, names.join(", ")).toBeDefined();
        const image = compose.services[shaper ?? ""]?.image ?? "";
        expect(image.length).toBeGreaterThan(0);
        expect(image).toMatch(/:[\w.-]+$/);
        expect(image).not.toMatch(/:latest$/);
    });
});

describe("CI tiers (sections 6.9 and 6.10, A1, A5)", () => {
    type Step = { if?: string; run?: string; uses?: string; with?: Table; env?: Table };
    type Job = {
        "runs-on"?: unknown;
        strategy?: unknown;
        uses?: string;
        env?: Table;
        steps?: Step[];
    };
    type Workflow = { on?: unknown; jobs?: Record<string, Job> };
    type Suite = { name: string; tiers: string[]; command: string; needs: string[] };

    // Section 6.9's tiers and `devices`, the WebView determinism suite on the phone runners
    // (decided 2026-12-28).
    const tierNames = ["quick", "pre-commit", "commit", "nightly", "devices", "weekly", "release"];

    const dir = join(root, ".github/workflows");
    const workflows = (): { file: string; body: string; parsed: Workflow }[] =>
        readdirSync(dir)
            .filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"))
            .map((file) => {
                const body = readFileSync(join(dir, file), "utf8");
                return { file, body, parsed: parseYaml(body) as Workflow };
            });

    const triggers = (w: Workflow): Table => {
        const on = w.on;
        if (typeof on === "string") {
            return { [on]: null };
        }
        if (Array.isArray(on)) {
            return Object.fromEntries(on.map((k: string) => [k, null]));
        }
        return (on ?? {}) as Table;
    };

    const crons = (w: Workflow): string[] => {
        const schedule = triggers(w)["schedule"];
        return Array.isArray(schedule) ? schedule.map((s: Table) => String(s["cron"])) : [];
    };

    const kindOf = (w: Workflow, kind: "commit" | "nightly" | "weekly"): boolean => {
        const t = triggers(w);
        if (kind === "commit") {
            return "push" in t && "pull_request" in t;
        }
        const days = crons(w).map((c) => c.trim().split(/\s+/)[4] ?? "");
        return days.some((d) => (kind === "nightly" ? d === "*" : /^\d$/.test(d)));
    };

    const suites = (): Suite[] => {
        const list = toml("harness/suites.toml")["suite"];
        expect(Array.isArray(list)).toBe(true);
        return (list as Table[]).map((entry) => ({
            name: String(entry["name"]),
            tiers: (entry["tiers"] ?? []) as string[],
            command: typeof entry["command"] === "string" ? entry["command"] : "",
            needs: (entry["needs"] ?? []) as string[],
        }));
    };

    // A command's text with the repo files it names, so a suite may call a script or a scratch
    // crate. Tests and docs are left out, since they describe the plants rather than plant them.
    function filesUnder(path: string): string[] {
        if (statSync(path).isFile()) {
            return [path];
        }
        return readdirSync(path).flatMap((name) => filesUnder(join(path, name)));
    }

    function withReferences(body: string): string {
        const named = [...new Set(body.match(/[\w.-]+(?:\/[\w.-]+)+/g) ?? [])]
            .map((p) => join(root, p))
            .filter((p) => existsSync(p))
            .flatMap((p) => (p.endsWith("Cargo.toml") ? filesUnder(dirname(p)) : filesUnder(p)))
            .filter((p) => !/\/(tests|docs|node_modules)\/|\.test\.|\.md$/.test(p));
        return [body, ...[...new Set(named)].map((p) => readFileSync(p, "utf8"))].join("\n");
    }

    const inTier = (tier: string): Suite[] => suites().filter((s) => s.tiers.includes(tier));
    const tierText = (tier: string): string =>
        inTier(tier)
            .map((s) => withReferences(s.command))
            .join("\n");

    // What a step runs: its `run`, or the `script` it hands an action that runs commands, as the
    // Android emulator action does.
    const stepRuns = (step: Step): string =>
        [step.run ?? "", typeof step.with?.["script"] === "string" ? step.with["script"] : ""]
            .filter((run) => run.length > 0)
            .join("\n");

    const tiersRun = (job: Job): string[] =>
        (job.steps ?? [])
            .map(stepRuns)
            .flatMap((run) => [...run.matchAll(/pnpm validate --tier ([\w-]+)/g)])
            .map((m) => m[1] ?? "");

    // Each `pnpm validate --tier <tier>` the steps of a kind of workflow run.
    const validated = (kind: "commit" | "nightly" | "weekly"): string[] =>
        workflows()
            .filter(({ parsed }) => kindOf(parsed, kind))
            .flatMap(({ parsed }) => Object.values(parsed.jobs ?? {}))
            .flatMap(tiersRun);

    // The two phone jobs of nightly.yml run the devices tier and nothing else, iOS on macos-15 and
    // Android on ubuntu-24.04, both GitHub-hosted (decided 2026-12-28).
    const phones: Record<string, string> = { "macos-15": "ios", "ubuntu-24.04": "android" };
    const phoneOf = (file: string, job: Job): string | null => {
        const tiers = tiersRun(job);
        if (file !== "nightly.yml" || tiers.length === 0 || tiers.some((t) => t !== "devices")) {
            return null;
        }
        return typeof job["runs-on"] === "string" ? (phones[job["runs-on"]] ?? null) : null;
    };

    const setup = [
        /^pnpm install( --frozen-lockfile)?$/,
        /^rustup toolchain install$/,
        /^docker compose -f infra\/compose\.yaml up -d --wait$/,
    ];
    // The per-commit and nightly workflows may also install the browsers the determinism matrix
    // runs on (build-plan.md 6.7, decided 2026-12-27).
    const browsers =
        /^pnpm (--dir harness\/determinism )?exec playwright install --with-deps( (chromium|firefox|webkit))+$/;
    const validateLine = new RegExp(`^pnpm validate --tier (${tierNames.join("|")})$`);
    // The phone jobs may also set up their device: iOS creates a throwaway simulator named like
    // the founder's shared one on the ephemeral runner, and Android gives the runner user KVM,
    // installs a system image and starts the emulator.
    const arg = String.raw`("[^"]+"|[\w.-]+)`;
    const android = (tool: string): string =>
        String.raw`"?(\$\{?ANDROID_(HOME|SDK_ROOT)\}?\/[\w./-]+\/)?` + `${tool}"?`;
    const phoneSetup: Record<string, RegExp[]> = {
        ios: [new RegExp(`^xcrun simctl create "Shared iPhone 17 Pro" ${arg} ${arg}$`)],
        android: [
            /^(echo|printf) (['"]).*KERNEL==\\?"kvm\\?".*\2 \| sudo tee \/etc\/udev\/rules\.d\/[\w-]+\.rules( > ?\/dev\/null)?$/,
            /^sudo udevadm control --reload-rules$/,
            /^sudo udevadm trigger --name-match=kvm$/,
            new RegExp(
                `^((yes|echo y) \\| )?${android("sdkmanager")}( --install)?( ("[\\w;.-]+"|[\\w.-]+))+$`,
            ),
            new RegExp(`^((yes|echo y) \\| )?${android("sdkmanager")} --licenses$`),
            new RegExp(`^(echo no \\| )?${android("avdmanager")} create avd( -?-[\\w-]+ ${arg})+$`),
            new RegExp(`^${android("emulator")} -avd [\\w.-]+( -[\\w-]+( [\\w.:-]+)?)*$`),
            new RegExp(`^${android("adb")} wait-for-device$`),
        ],
    };

    it("calls pnpm validate with a tier and nothing else in every job (section 6.10)", () => {
        const problems: string[] = [];
        for (const { file, parsed } of workflows()) {
            const mayInstallBrowsers = kindOf(parsed, "commit") || kindOf(parsed, "nightly");
            for (const [id, job] of Object.entries(parsed.jobs ?? {})) {
                const phone = phoneOf(file, job);
                const device = phone === null ? [] : (phoneSetup[phone] ?? []);
                if (job.uses !== undefined) {
                    if (!/^\.\/\.github\/workflows\/[\w-]+\.ya?ml$/.test(job.uses)) {
                        problems.push(`${file} ${id}: calls ${job.uses}`);
                    }
                    continue;
                }
                let calls = 0;
                for (const step of job.steps ?? []) {
                    const runs = stepRuns(step);
                    if (runs.length === 0) {
                        continue;
                    }
                    const lines = runs
                        .split("\n")
                        .map((line) => line.trim())
                        .filter((line) => line.length > 0 && !line.startsWith("#"));
                    for (const line of lines) {
                        if (validateLine.test(line)) {
                            calls += 1;
                            if (step.if !== undefined) {
                                problems.push(`${file} ${id}: runs "${line}" only if ${step.if}`);
                            }
                        } else if (
                            !setup.some((p) => p.test(line)) &&
                            !(mayInstallBrowsers && phone === null && browsers.test(line)) &&
                            !device.some((p) => p.test(line))
                        ) {
                            problems.push(`${file} ${id}: runs "${line}"`);
                        }
                    }
                }
                if (calls === 0) {
                    problems.push(`${file} ${id}: never calls pnpm validate`);
                }
            }
        }
        expect(problems).toEqual([]);
    });

    it("runs pnpm install and the quick tier, which holds pnpm check, on every push and pull request", () => {
        const perCommit = workflows().filter((w) => kindOf(w.parsed, "commit"));
        expect(perCommit.length).toBeGreaterThan(0);
        const runs = perCommit.flatMap((w) =>
            Object.values(w.parsed.jobs ?? {}).flatMap((job) =>
                (job.steps ?? []).map((s) => s.run ?? ""),
            ),
        );
        expect(runs.some((r) => /pnpm install/.test(r))).toBe(true);
        expect(validated("commit")).toContain("quick");
        expect(inTier("quick").some((s) => /\bpnpm check\b/.test(s.command))).toBe(true);
    });

    it("has nightly and weekly schedules", () => {
        const all = workflows().flatMap((w) => crons(w.parsed));
        const fields = all.map((c) => c.trim().split(/\s+/));
        expect(fields.some((f) => f[2] === "*" && f[4] === "*")).toBe(true);
        expect(fields.some((f) => f[2] === "*" && f[4] !== undefined && /^\d$/.test(f[4]))).toBe(
            true,
        );
    });

    it("builds the native host on x86-64 and aarch64, Linux and macOS, beside wasm32", () => {
        const labels: Record<string, [string, string]> = {
            "ubuntu-latest": ["linux", "x64"],
            "ubuntu-24.04": ["linux", "x64"],
            "ubuntu-22.04": ["linux", "x64"],
            "ubuntu-24.04-arm": ["linux", "arm64"],
            "ubuntu-22.04-arm": ["linux", "arm64"],
            "macos-13": ["macos", "x64"],
            "macos-15-intel": ["macos", "x64"],
            "macos-14": ["macos", "arm64"],
            "macos-15": ["macos", "arm64"],
            "macos-latest": ["macos", "arm64"],
        };
        const native = (tier: string): boolean =>
            inTier(tier).some(
                (s) => /\bcargo build\b/.test(s.command) && !/wasm32/.test(s.command),
            );
        const nativeTiers = tierNames.filter(native);
        expect(nativeTiers.length, "a suite builds the native host").toBeGreaterThan(0);
        const seen = new Set<string>();
        for (const { parsed } of workflows()) {
            for (const job of Object.values(parsed.jobs ?? {})) {
                const runs = (job.steps ?? []).map((s) => s.run ?? "").join("\n");
                const tiers = [...runs.matchAll(/pnpm validate --tier ([\w-]+)/g)].map(
                    (m) => m[1] ?? "",
                );
                if (!tiers.some((t) => nativeTiers.includes(t))) {
                    continue;
                }
                const body = JSON.stringify({ on: job["runs-on"], strategy: job.strategy });
                for (const [label, [os, arch]] of Object.entries(labels)) {
                    if (body.includes(`"${label}"`)) {
                        seen.add(os);
                        seen.add(arch);
                    }
                }
            }
        }
        expect([...seen].sort()).toEqual(["arm64", "linux", "macos", "x64"]);
        const commit = tierText("commit");
        const alias = /\bcargo wasm\b/.test(commit) ? text(".cargo/config.toml") : "";
        expect(`${commit}\n${alias}`).toMatch(/wasm32-unknown-unknown/);
    });

    it("registers knip, both public API diffs, coverage and the instruction-count budget in the commit tier", () => {
        const commit = tierText("commit");
        expect(commit).toMatch(/\bknip\b/);
        expect(commit).toMatch(/api-extractor/);
        expect(commit).toMatch(/cargo public-api/);
        expect(commit).toMatch(/cargo llvm-cov/);
        expect(commit).toMatch(/coverage-v8|coverage\.provider[= ]v8/);
        expect(commit).toMatch(/instruction/i);
        expect(commit).toMatch(/cargo deny/);
        expect(commit).toMatch(/cargo vet/);
        expect(commit).toMatch(/cargo machete/);
    });

    it("registers mutation testing on changed code nightly and in full weekly", () => {
        const guard = table(json("tools/guard/package.json")["scripts"]);
        expect(String(guard["mutate"])).toMatch(/stryker/);
        const stryker = /stryker|\brun mutate\b/i;
        const nightly = tierText("nightly");
        const weekly = tierText("weekly");
        for (const [name, body] of [
            ["nightly", nightly],
            ["weekly", weekly],
        ]) {
            expect(body, name).toMatch(stryker);
            expect(body, name).toMatch(/cargo mutants/);
        }
        const changed = /--in-diff|--since|--incremental|changed/;
        const nightlyMutation = inTier("nightly").filter((s) =>
            /stryker|\brun mutate\b|cargo mutants/i.test(s.command),
        );
        expect(nightlyMutation.length).toBeGreaterThan(0);
        for (const s of nightlyMutation) {
            expect(withReferences(s.command), s.name).toMatch(changed);
        }
    });

    // A job that runs part of a tier names its suites in WISHBOX_VALIDATE_ONLY or
    // WISHBOX_VALIDATE_SKIP, and a sharded suite runs as WISHBOX_SHARD k/n over a matrix (decided
    // 2026-12-28). Across a workflow's jobs every suite of each tier still runs, and a sharded one
    // runs on every shard from 1 to n, so no mutant drops out.
    it("runs every suite of each tier across a workflow's jobs, and every shard of a sharded one", () => {
        const problems: string[] = [];
        const list = (value: unknown): string[] =>
            typeof value === "string" && value.trim() !== ""
                ? value
                      .split(";")
                      .map((n) => n.trim())
                      .filter(Boolean)
                : [];
        for (const { file, parsed } of workflows()) {
            const runs = new Map<string, Set<string>>();
            for (const [id, job] of Object.entries(parsed.jobs ?? {})) {
                const matrix = table(table(job.strategy ?? {})["matrix"] ?? {});
                const axes = Object.entries(matrix).filter(
                    ([key, v]) => key !== "include" && Array.isArray(v),
                );
                let combos: Table[] = [{}];
                for (const [key, values] of axes) {
                    combos = combos.flatMap((c) =>
                        (values as unknown[]).map((v) => ({ ...c, [key]: v })),
                    );
                }
                for (const combo of combos) {
                    const env = Object.fromEntries(
                        Object.entries(job.env ?? {}).map(([k, v]) => [
                            k,
                            String(v).replace(/\$\{\{\s*matrix\.(\w+)\s*\}\}/g, (_, m: string) =>
                                String(combo[m]),
                            ),
                        ]),
                    );
                    const only = list(env["WISHBOX_VALIDATE_ONLY"]);
                    const skip = list(env["WISHBOX_VALIDATE_SKIP"]);
                    const shard = env["WISHBOX_SHARD"] ?? "";
                    for (const tier of tiersRun(job)) {
                        const names = inTier(tier).map((t) => t.name);
                        for (const n of [...only, ...skip]) {
                            if (!names.includes(n)) {
                                problems.push(
                                    `${file} ${id}: the ${tier} tier has no suite "${n}"`,
                                );
                            }
                        }
                        const chosen =
                            only.length > 0 ? only : names.filter((n) => !skip.includes(n));
                        for (const name of chosen) {
                            const key = `${tier}\u0000${name}`;
                            runs.set(key, (runs.get(key) ?? new Set()).add(shard));
                        }
                        if (shard !== "" && only.length === 0) {
                            problems.push(`${file} ${id}: shards the whole ${tier} tier`);
                        }
                    }
                }
            }
            const tiers = new Set([...runs.keys()].map((k) => k.split("\u0000")[0] ?? ""));
            for (const tier of tiers) {
                for (const { name } of inTier(tier)) {
                    const shards = runs.get(`${tier}\u0000${name}`);
                    if (shards === undefined) {
                        problems.push(`${file}: no job runs "${name}" of the ${tier} tier`);
                        continue;
                    }
                    const sharded = [...shards].filter((s) => s !== "");
                    if (sharded.length === 0) {
                        continue;
                    }
                    const n = Number(sharded[0]?.split("/")[1]);
                    const want = Array.from(
                        { length: n },
                        (_, k) => `${String(k + 1)}/${String(n)}`,
                    );
                    if (shards.has("") || [...want].sort().join() !== [...sharded].sort().join()) {
                        problems.push(
                            `${file}: "${name}" runs on shards ${[...shards].join(", ")}`,
                        );
                    }
                }
            }
        }
        expect(problems).toEqual([]);
    });

    it("cuts the TypeScript mutation run into chunks that cover every source line once", async () => {
        type Chunk = { id: string; mutate: string[]; pkg: { dir: string } };
        const plan = (await import(join(root, "packages/config/mutation-chunks.ts"))) as {
            chunks: (root: string) => Chunk[];
            shardChunks: (root: string, k: number, n: number) => Chunk[];
        };
        const all = plan.chunks(root);
        const mutates = (dir: string): boolean => {
            const scripts: unknown = json(`${dir}/package.json`)["scripts"];
            const mutate =
                typeof scripts === "object" && scripts !== null
                    ? (scripts as Table)["mutate"]
                    : null;
            return typeof mutate === "string" && /stryker/.test(mutate);
        };
        const mutated = ["tools", "packages", "harness", "apps"]
            .filter((top) => existsSync(join(root, top)))
            .flatMap((top) => readdirSync(join(root, top)).map((name) => `${top}/${name}`))
            .filter((dir) => existsSync(join(root, dir, "package.json")))
            .filter(mutates);
        expect([...new Set(all.map((c) => c.pkg.dir))].sort()).toEqual(mutated.sort());
        for (const dir of mutated) {
            const files = readdirSync(join(root, dir, "src"), { recursive: true, encoding: "utf8" })
                .filter((f) => f.endsWith(".ts"))
                .map((f) => `src/${f}`);
            const lines = new Map(
                files.map((f) => [f, readFileSync(join(root, dir, f), "utf8").split("\n").length]),
            );
            const seen = new Map<string, number[]>();
            for (const c of all.filter((chunk) => chunk.pkg.dir === dir)) {
                for (const m of c.mutate) {
                    const [file = "", range] = m.split(":");
                    const count = lines.get(file) ?? 0;
                    const [from, to] =
                        range === undefined ? [1, count] : range.split("-").map(Number);
                    const marks = seen.get(file) ?? Array.from({ length: count }, () => 0);
                    for (let line = from ?? 1; line <= Math.min(to ?? count, count); line += 1) {
                        marks[line - 1] = (marks[line - 1] ?? 0) + 1;
                    }
                    seen.set(file, marks);
                }
            }
            for (const file of files) {
                const marks = seen.get(file) ?? [0];
                expect(
                    marks.every((m) => m === 1),
                    `${dir}/${file} lines mutated once`,
                ).toBe(true);
            }
        }
        for (const n of [1, 3, 8]) {
            const ids = Array.from({ length: n }, (_, k) => plan.shardChunks(root, k + 1, n))
                .flat()
                .map((c) => c.id)
                .sort();
            expect(ids, `${String(n)} shards`).toEqual(all.map((c) => c.id).sort());
        }
    });

    it("registers fuzzing nightly and weekly and the reproducible wasm check nightly", () => {
        expect(tierText("nightly")).toMatch(/cargo fuzz/);
        expect(tierText("weekly")).toMatch(/cargo fuzz/);
        const reproducible = inTier("nightly").some((s) => {
            const body = withReferences(s.command);
            return (
                /cargo wasm\b|wasm32-unknown-unknown/.test(body) && /\bcmp\b|\bdiff\b/.test(body)
            );
        });
        expect(reproducible).toBe(true);
    });

    it("checks codegen drift through one command in the hook and in the suites", () => {
        const hook = readFileSync(join(root, ".githooks/pre-commit"), "utf8")
            .split("\n")
            .filter((line) => !line.trim().startsWith("#"));
        const registered = suites().flatMap((s) => s.command.split(/\s*(?:&&|;)\s*/));
        const commands = [...hook, ...registered]
            .map((line) => line.trim())
            .filter((line) => /\bcodegen\b/.test(line));
        expect(commands.length).toBeGreaterThanOrEqual(2);
        expect(new Set(commands).size, commands.join("\n")).toBe(1);
        expect(inTier("commit").some((s) => /\bcodegen\b/.test(s.command))).toBe(true);
    });

    // The hook's clippy suite runs on a scratch workspace whose cargo records each call and leaves
    // clippy and rustfmt out; every other cargo call goes to the real cargo.
    it("runs clippy with -D warnings on every staged workspace member in the hook, tools included", () => {
        const rust = inTier("pre-commit").filter((s) => /cargo clippy/.test(s.command));
        expect(rust.length).toBe(1);
        const command = rust[0]?.command ?? "";
        const real = spawnSync("sh", ["-c", "command -v cargo"], {
            encoding: "utf8",
        }).stdout.trim();
        expect(real.length, "cargo on PATH").toBeGreaterThan(0);
        const dir = realpathSync(mkdtempSync(join(tmpdir(), "wishbox-hook-clippy-")));
        try {
            const files: Record<string, string> = {
                "Cargo.toml":
                    '[workspace]\nresolver = "3"\nmembers = ["crates/sim", "tools/guard/plants"]\ndefault-members = []\n',
                "crates/sim/Cargo.toml":
                    '[package]\nname = "sim"\nversion = "0.0.0"\nedition = "2024"\n',
                "crates/sim/src/lib.rs": "pub fn one() -> u32 {\n    1\n}\n",
                "tools/guard/plants/Cargo.toml":
                    '[package]\nname = "plants"\nversion = "0.0.0"\nedition = "2024"\n',
                "tools/guard/plants/src/lib.rs": "pub fn two() -> u32 {\n    2\n}\n",
                "packages/client/src/index.ts": "export const a = 1;\n",
                "bin/cargo": [
                    "#!/bin/sh",
                    'printf "%s\\n" "$*" >> "$CARGO_LOG"',
                    'case " $* " in *" clippy "*|*" fmt "*) exit 0 ;; esac',
                    'exec "$REAL_CARGO" "$@"',
                    "",
                ].join("\n"),
            };
            for (const [path, content] of Object.entries(files)) {
                mkdirSync(dirname(join(dir, path)), { recursive: true });
                writeFileSync(join(dir, path), content);
            }
            chmodSync(join(dir, "bin/cargo"), 0o755);
            const git = (args: string[]): void => {
                execFileSync("git", args, { cwd: dir, encoding: "utf8" });
            };
            git(["init", "-q", "-b", "scratch"]);
            git(["add", "-A"]);
            git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "base"]);
            const log = join(dir, "cargo.log");
            const run = (staged: string): string[] => {
                writeFileSync(join(dir, staged), `${readFileSync(join(dir, staged), "utf8")}\n`);
                git(["add", staged]);
                writeFileSync(log, "");
                const r = spawnSync("sh", ["-c", command], {
                    cwd: dir,
                    encoding: "utf8",
                    env: {
                        ...process.env,
                        PATH: `${join(dir, "bin")}:${process.env["PATH"] ?? ""}`,
                        CARGO_LOG: log,
                        REAL_CARGO: real,
                    },
                });
                git(["reset", "-q", "--hard"]);
                expect(r.status, `${staged}: ${r.stderr}`).toBe(0);
                return readFileSync(log, "utf8")
                    .split("\n")
                    .filter((line) => /(^|\s)clippy(\s|$)/.test(line));
            };
            const covers = (calls: string[], member: string, name: string): boolean =>
                calls.some(
                    (call) =>
                        /(^|\s)-D\s*warnings(\s|$)/.test(call) &&
                        (/(^|\s)--(workspace|all)(\s|$)/.test(call) ||
                            new RegExp(`--manifest-path[ =]\\S*${member}/Cargo\\.toml`).test(
                                call,
                            ) ||
                            new RegExp(`(^|\\s)(-p|--package)[ =]${name}(\\s|$)`).test(call)),
                );
            for (const [staged, member, name] of [
                ["tools/guard/plants/src/lib.rs", "tools/guard/plants", "plants"],
                ["tools/guard/plants/Cargo.toml", "tools/guard/plants", "plants"],
                ["crates/sim/src/lib.rs", "crates/sim", "sim"],
                ["Cargo.toml", "tools/guard/plants", "plants"],
            ] as const) {
                const calls = run(staged);
                expect(covers(calls, member, name), `${staged}:\n${calls.join("\n")}`).toBe(true);
            }
            expect(run("packages/client/src/index.ts")).toEqual([]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("leaves the protected-file check to the reviewer on the branch, with no unit pull requests (7.1 step 3)", () => {
        for (const { file, body } of workflows()) {
            expect(body, file).not.toContain("--protected");
            expect(body, file).not.toMatch(/head_ref[^\n]*unit\//);
            expect(body, file).not.toMatch(/Wishbox-Agent/);
        }
        expect(text("harness/suites.toml")).not.toContain("--protected");
    });

    it("builds wasm with the immediate-abort panic strategy, not the retired std feature", () => {
        const config = text(".cargo/config.toml");
        expect(config).not.toMatch(/build-std-features=[^"]*panic_immediate_abort/);
        expect(`${config}\n${text("Cargo.toml")}`).toMatch(/immediate-abort/);
    });

    it("plants each float violation of ABI-15 in a scratch crate and runs clippy on it now", () => {
        const plants: [string, RegExp][] = [
            ["an f32 field", /\w+\s*:\s*f32\b/],
            ["f64::sin", /\bf64\s*::\s*sin\b/],
            ["f64::mul_add", /\bf64\s*::\s*mul_add\b/],
            ["f64::min", /\bf64\s*::\s*min\b/],
            ["the method form x.min(y)", /\b\w+\s*\.\s*min\s*\(\s*\w+\s*\)/],
            ["a float as cast", /\bas\s+[iu](8|16|32|64|128|size)\b/],
        ];
        const commit = inTier("commit");
        const bodies = commit.map((s) => withReferences(s.command));
        const missing = plants
            .filter(([, plant]) => !bodies.some((b) => /cargo clippy/.test(b) && plant.test(b)))
            .map(([name]) => name);
        expect(missing, "plants no commit-tier clippy suite carries").toEqual([]);
        const planting = commit.filter((s) => {
            const body = withReferences(s.command);
            return /cargo clippy/.test(body) && plants.every(([, plant]) => plant.test(body));
        });
        expect(planting.length).toBeGreaterThan(0);
        for (const s of planting) {
            for (const need of s.needs) {
                expect(need, s.name).not.toMatch(/^crates\//);
            }
        }
    });

    it("fails a commit-tier suite when coverage falls below the budgets.toml [coverage] lines", () => {
        const gated = inTier("commit").filter(
            (s) =>
                /llvm-cov|coverage/.test(s.command) &&
                /budgets\.toml/.test(withReferences(s.command)),
        );
        expect(gated.length).toBeGreaterThan(0);
    });

    // A report anywhere else, committed under a folder whose name ends in coverage, would count
    // as measured coverage.
    it("reads coverage only from the reports the suite itself writes", () => {
        const gated = inTier("commit").filter((s) => /--coverage\b/.test(s.command));
        expect(gated.length).toBeGreaterThan(0);
        for (const { name, command } of gated) {
            expect(command, name).not.toMatch(/\*coverage\/|\*\/coverage\/\*\.json/);
            expect(command, name).toContain("coverage/rust.json");
            expect(command, name).toContain("coverage/coverage-final.json");
        }
    });

    // The wasm build and cargo test --release compile code that a host dev-profile clippy never
    // sees: cfg(target_arch = "wasm32"), cfg(not(debug_assertions)) and optional features (A8).
    it("runs clippy in every profile, target and feature set the builds and tests compile", () => {
        const clippy = ["quick", "commit"].map((tier) =>
            inTier(tier)
                .map((s) => s.command)
                .join("\n")
                .split(/&&|;|\n/)
                .map((part) => part.trim())
                .filter((part) => /^cargo clippy (-Z[\w-]+ )?--workspace\b/.test(part)),
        );
        for (const [n, commands] of clippy.entries()) {
            const tier = n === 0 ? "quick" : "commit";
            const has = (re: RegExp): boolean =>
                commands.some(
                    (c) => re.test(c) && /--all-features\b/.test(c) && /-D warnings/.test(c),
                );
            expect(has(/^(?!.*--release)(?!.*--target)/), `${tier}: dev profile`).toBe(true);
            expect(has(/--release\b(?!.*--target)/), `${tier}: release profile`).toBe(true);
            expect(has(/--target wasm32-unknown-unknown\b/), `${tier}: wasm32`).toBe(true);
        }
    });

    it("never reads V8 coverage from a turbo cache hit that does not restore it", () => {
        const test = table(table(json("turbo.json")["tasks"])["test"]);
        const outputs = Array.isArray(test["outputs"]) ? (test["outputs"] as string[]) : [];
        const restored = outputs.includes("coverage/**");
        const runs = inTier("commit").filter(
            (s) => /--coverage/.test(s.command) && /\bturbo run test\b/.test(s.command),
        );
        expect(runs.length).toBeGreaterThan(0);
        const uncached = runs.every((s) =>
            /--force\b|--cache=local:,remote:|--no-cache\b/.test(s.command),
        );
        expect(restored || uncached).toBe(true);
    });

    it("calls one validation command with a tier from every schedule (section 6.10)", () => {
        const scripts = table(json("package.json")["scripts"]);
        expect(typeof scripts["validate"]).toBe("string");
        const quick = validated("commit");
        expect(quick.length).toBeGreaterThan(0);
        expect(new Set(quick)).toEqual(new Set(["quick"]));
        expect(validated("nightly")).toEqual(
            expect.arrayContaining(["commit", "nightly", "devices"]),
        );
        expect(validated("weekly")).toContain("weekly");
    });

    const targetsSet = (job: Job): string[] =>
        [job.env, ...(job.steps ?? []).map((step) => step.env)]
            .map((env) => env?.["WISHBOX_DETERMINISM_TARGETS"])
            .filter((value) => value !== undefined)
            .map(String);

    it("runs the devices tier in the two phone jobs of the nightly workflow and nowhere else", () => {
        const found: string[] = [];
        for (const { file, parsed } of workflows()) {
            for (const [id, job] of Object.entries(parsed.jobs ?? {})) {
                const tiers = tiersRun(job);
                if (!tiers.includes("devices")) {
                    continue;
                }
                const phone = phoneOf(file, job);
                expect(phone, `${file} ${id} runs ${tiers.join(", ")}`).not.toBeNull();
                found.push(phone ?? "");
                expect(job.strategy, `${file} ${id}`).toBeUndefined();
                const own = phone === "ios" ? "ios-wkwebview" : "android-webview";
                expect(targetsSet(job), `${file} ${id} names its own WebView target`).toEqual([
                    own,
                ]);
            }
        }
        expect(found.sort()).toEqual(["android", "ios"]);
    });

    it("names no WebView target in a job outside the phone jobs", () => {
        for (const { file, parsed } of workflows()) {
            for (const [id, job] of Object.entries(parsed.jobs ?? {})) {
                if (phoneOf(file, job) !== null) {
                    continue;
                }
                for (const list of targetsSet(job)) {
                    expect(list, `${file} ${id}`).not.toMatch(/wkwebview|android-webview/);
                }
            }
        }
    });

    it("pins every third-party action a phone job adds by its full commit SHA", () => {
        const all = workflows();
        const elsewhere = new Set(
            all.flatMap(({ file, parsed }) =>
                Object.values(parsed.jobs ?? {})
                    .filter((job) => phoneOf(file, job) === null)
                    .flatMap((job) => (job.steps ?? []).map((step) => step.uses ?? "")),
            ),
        );
        for (const { file, parsed } of all) {
            for (const [id, job] of Object.entries(parsed.jobs ?? {})) {
                if (phoneOf(file, job) === null) {
                    continue;
                }
                for (const step of job.steps ?? []) {
                    const uses = step.uses;
                    if (uses === undefined || uses.startsWith("actions/") || elsewhere.has(uses)) {
                        continue;
                    }
                    expect(uses, `${file} ${id}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
                }
            }
        }
    });

    it("holds only the WebView determinism suite in the devices tier, and the WebViews nowhere else", () => {
        const pkg = json("harness/determinism/package.json");
        const scripts = table(pkg["scripts"]);
        const scriptOf = (command: string): string[] =>
            [...command.matchAll(/\bturbo run ([\w:-]+)/g)].map((m) => String(scripts[m[1] ?? ""]));
        const devices = inTier("devices");
        expect(devices.length).toBeGreaterThan(0);
        for (const s of devices) {
            expect(s.tiers, s.name).toEqual(["devices"]);
            expect(s.needs, s.name).toContain("harness/determinism/package.json");
            const run = scriptOf(s.command);
            expect(run.length, s.name).toBeGreaterThan(0);
            for (const script of run) {
                expect(script, s.name).toMatch(/(^|\s)WISHBOX_DETERMINISM_TIER=devices\s/);
                expect(script, s.name).toMatch(/\bvitest run$/);
            }
        }
        for (const s of suites().filter((x) => !x.tiers.includes("devices"))) {
            for (const script of scriptOf(s.command)) {
                expect(script, s.name).not.toMatch(/WISHBOX_DETERMINISM_TIER=devices/);
                expect(script, s.name).not.toMatch(/wkwebview|android-webview/);
            }
        }
        const nightly = inTier("nightly").filter((s) => /determinism/.test(s.command));
        expect(nightly.length, "the full matrix still runs nightly").toBeGreaterThan(0);
    });

    it("names the devices tier in CLAUDE.md's commands and section 6.9 of the plan", () => {
        const claude = text("CLAUDE.md");
        const usage = /pnpm validate --tier <([^>]+)>/.exec(claude)?.[1] ?? "";
        expect(usage.split(/\\?\|/).sort()).toEqual([...tierNames].sort());
        const plan = text(".docs/build-plan.md");
        const start = plan.indexOf("### 6.9 CI tiers");
        expect(start).toBeGreaterThan(0);
        const section = plan.slice(start, plan.indexOf("\n### ", start + 1));
        expect(section).toMatch(/`devices`/);
        expect(section).toMatch(/WebView/);
    });

    it("registers each 6.9 job that has no unit yet as a suite of its tier (section 6.10)", () => {
        const all: Table[] = [];
        const collect = (value: unknown): void => {
            if (Array.isArray(value)) {
                value.forEach(collect);
            } else if (typeof value === "object" && value !== null) {
                const entry = value as Table;
                if (Array.isArray(entry["tiers"])) {
                    all.push(entry);
                }
                Object.values(entry).forEach(collect);
            }
        };
        expect(existsSync(join(root, "harness/suites.toml"))).toBe(true);
        collect(toml("harness/suites.toml"));
        expect(all.length).toBeGreaterThan(0);
        for (const suite of all) {
            for (const t of suite["tiers"] as unknown[]) {
                expect(tierNames, JSON.stringify(suite)).toContain(t);
            }
        }
        const jobs: [string, RegExp, string][] = [
            ["the live re-record run", /re-?record/i, "nightly"],
            ["kid personas with the judge", /persona/i, "nightly"],
            ["the real-KMS deletion test", /kms/i, "nightly"],
            ["throttled performance traces", /throttl/i, "nightly"],
            ["dependency updates as one PR", /dependenc/i, "weekly"],
            ["spec examples compiled and run", /spec[\s_-]*example/i, "commit"],
        ];
        for (const [name, pattern, wanted] of jobs) {
            const found = all.some(
                (s) =>
                    pattern.test(JSON.stringify(s)) && (s["tiers"] as unknown[]).includes(wanted),
            );
            expect(found, `${name} in ${wanted}`).toBe(true);
        }
    });

    it("runs every tier above in the release and milestone gate (section 6.9)", () => {
        const all = workflows();
        const gate = all.find((w) => /^gate\.ya?ml$/.test(w.file));
        expect(gate).toBeDefined();
        const gateJobs = gate?.parsed.jobs ?? {};
        const called = Object.values(gateJobs).map((job) => job.uses ?? "");
        for (const tier of ["ci", "nightly", "weekly"]) {
            const workflow = all.find((w) => w.file === `${tier}.yml`);
            expect(workflow, tier).toBeDefined();
            const calls = called.includes(`./.github/workflows/${tier}.yml`);
            const copies = Object.keys(workflow?.parsed.jobs ?? {}).every((id) => id in gateJobs);
            expect(calls || copies, `gate.yml runs ${tier}.yml`).toBe(true);
            if (calls) {
                expect(triggers(workflow?.parsed ?? {}), tier).toHaveProperty("workflow_call");
            }
        }
        const runs = Object.values(gateJobs)
            .flatMap((job) => (job.steps ?? []).map((s) => s.run ?? ""))
            .join("\n");
        expect(runs).toMatch(/pnpm validate --tier release/);
    });

    // A job switched off by a constant condition, a trigger that skips paths, or an environment
    // that swaps the toolchain, the lint flags, clippy's config or the compiler turns a tier
    // green without running it (D8, section 6.9).
    it("runs every job on every change with the repo's own toolchain and lint configs", () => {
        const banned = [
            "RUSTFLAGS",
            "RUSTDOCFLAGS",
            "CARGO_ENCODED_RUSTFLAGS",
            "CARGO_BUILD_RUSTFLAGS",
            "CARGO_BUILD_RUSTC_WRAPPER",
            "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER",
            "RUSTC_WRAPPER",
            "RUSTC_WORKSPACE_WRAPPER",
            "CLIPPY_CONF_DIR",
            "RUSTUP_TOOLCHAIN",
            "NODE_OPTIONS",
        ];
        const envKeys = (env: unknown): string[] =>
            typeof env === "object" && env !== null ? Object.keys(env) : [];
        const off = (condition: unknown): boolean =>
            condition === false ||
            condition === 0 ||
            (typeof condition === "string" &&
                ["false", "${{false}}", "0", "${{0}}"].includes(condition.replace(/\s/g, "")));
        for (const { file, parsed } of workflows()) {
            const raw = parsed as Workflow & { env?: unknown };
            const on = triggers(parsed);
            for (const event of ["push", "pull_request"]) {
                const filter = on[event];
                if (typeof filter === "object" && filter !== null) {
                    expect(Object.keys(filter), `${file}: ${event}`).not.toEqual(
                        expect.arrayContaining(["paths-ignore"]),
                    );
                    expect(Object.keys(filter), `${file}: ${event}`).not.toEqual(
                        expect.arrayContaining(["paths"]),
                    );
                }
            }
            const keys = [...envKeys(raw.env)];
            for (const [name, job] of Object.entries(parsed.jobs ?? {})) {
                const full = job as Job & { if?: unknown; env?: unknown };
                expect(off(full.if), `${file}: ${name}`).toBe(false);
                keys.push(...envKeys(full.env));
                for (const step of job.steps ?? []) {
                    keys.push(...envKeys((step as Step & { env?: unknown }).env));
                    expect(off(step.if), `${file}: ${name}`).toBe(false);
                }
            }
            for (const key of keys) {
                const triple = /^CARGO_TARGET_\w+_RUSTFLAGS$/.test(key);
                expect(banned.includes(key) || triple, `${file}: ${key}`).toBe(false);
            }
        }
    });
});

// One branch carries every unit (7.6), so CODEOWNERS reviews no unit PR and the root configs are
// held to their settings here (A8, D8, 7.2).
describe("the root configs keep every check switched on (A8, D8, section 7.2)", () => {
    const sources = [
        "packages/engine/src/index.ts",
        "packages/client/src/session.ts",
        "packages/db/src/jobs.ts",
        "apps/web/src/stage.tsx",
        "apps/server/src/index.ts",
        "tools/guard/src/scan.ts",
        "harness/sessions/src/driver.ts",
        "evals/src/run.ts",
    ];

    it("formats Rust with nothing switched off or skipped", () => {
        const fmt = toml("rustfmt.toml");
        for (const key of [
            "disable_all_formatting",
            "ignore",
            "skip_children",
            "format_generated_files",
        ]) {
            expect(fmt[key], key).toBeUndefined();
        }
    });

    it("keeps every lint the workspace denies at the root", () => {
        const lints = table(table(toml("Cargo.toml")["workspace"])["lints"]);
        const rust = table(lints["rust"]);
        for (const name of ["missing_debug_implementations", "unused_must_use"]) {
            expect(level(rust[name]), name).toBe("deny");
        }
        const clippy = table(lints["clippy"]);
        for (const name of [
            "print_stderr",
            "allow_attributes_without_reason",
            "cast_possible_truncation",
            "disallowed_types",
            "disallowed_methods",
            "rc_buffer",
            "mem_forget",
        ]) {
            expect(level(clippy[name]), name).toBe("deny");
        }
        expect(table(clippy["pedantic"])["priority"]).toBe(-1);
    });

    // clippy.toml thresholds and allow lists raise the bar a lint fires at.
    it("sets only the test allowances and the disallowed lists in clippy.toml", () => {
        const allowed = [
            "allow-unwrap-in-tests",
            "allow-expect-in-tests",
            "allow-panic-in-tests",
            "allow-dbg-in-tests",
            "allow-print-in-tests",
            "disallowed-types",
            "disallowed-methods",
        ];
        for (const key of Object.keys(toml("clippy.toml"))) {
            expect(allowed, key).toContain(key);
        }
    });

    it("runs the tests and every root check in Turborepo's check, over all of each package", () => {
        const tasks = table(json("turbo.json")["tasks"]);
        const check = table(tasks["check"]);
        expect(check["dependsOn"]).toEqual(
            expect.arrayContaining(["test", "//#lint", "//#typecheck", "//#format", "//#guard"]),
        );
        for (const name of ["test", "check"]) {
            expect(table(tasks[name])["inputs"], name).toBeUndefined();
        }
    });

    it("lints and formats every source folder", async () => {
        const eslint = new ESLint({ cwd: root });
        const ignorePath = join(root, "packages/config/prettierignore");
        for (const path of sources) {
            expect(await eslint.isPathIgnored(join(root, path)), path).toBe(false);
            const info = await prettier.getFileInfo(join(root, path), { ignorePath });
            expect(info.ignored, path).toBe(false);
        }
    });

    it("breaks the mutation run at the budgets.toml floor", async () => {
        const floor = Number(table(toml("budgets.toml")["coverage"])["mutation_changed"]);
        expect(Number.isFinite(floor)).toBe(true);
        for (const path of [
            "packages/config/stryker.config.js",
            "packages/config/stryker-cli.config.js",
            "packages/config/stryker-shard.config.js",
        ]) {
            if (path.endsWith("stryker-shard.config.js")) {
                process.env["WISHBOX_MUTATION_CHUNK"] = "mechanics";
            }
            const config = (await import(join(root, path))) as { default: Table };
            const thresholds = table(config.default["thresholds"]);
            expect(thresholds["break"], path).toBe(Math.round(floor * 100));
            expect(config.default["ignoreStatic"] ?? false, path).toBe(false);
        }
    });

    it("denies yanked crates, ignores no advisory and bans the mocking crates", () => {
        const deny = toml("deny.toml");
        const advisories = table(deny["advisories"]);
        expect(advisories["yanked"]).toBe("deny");
        expect(advisories["ignore"] ?? []).toEqual([]);
        const banned = (table(deny["bans"])["deny"] as unknown[]).map((entry) =>
            typeof entry === "string" ? entry : String(table(entry)["name"]),
        );
        expect(banned).toEqual(expect.arrayContaining(["mockall", "mockito"]));
    });

    it("leaves knip's ignore list to docs", () => {
        const knip = json("packages/config/knip.json");
        expect(knip["ignore"] ?? []).toEqual([".docs/**"]);
        for (const key of [
            "ignoreDependencies",
            "ignoreExportsUsedInFile",
            "ignoreBinaries",
            "ignoreFiles",
        ]) {
            expect(knip[key], key).toBeUndefined();
        }
    });
});
