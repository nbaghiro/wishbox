import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    checkCoverage,
    inlineTests,
    listFiles,
    parseExceptions,
    readCoverage,
    protectedChanges,
    readExceptions,
    scanFile,
    scanRepo,
    scanStaged,
} from "../src/index.ts";
import type { Exception, Violation } from "../src/index.ts";

// The 30 s the package's test script gives, also when Stryker runs these tests itself.
vi.setConfig({ testTimeout: 30_000 });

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

    it("rejects allow and expect attributes with inner spaces or through cfg_attr", () => {
        const plants = [
            j("#[ al", "low(dead_code) ]\n"),
            j("#[al", "low (dead_code)]\n"),
            j("#![  exp", "ect  (unused)]\n"),
            j("#[cfg_attr(test, al", "low(dead_code))]\n"),
            j('#[cfg_attr(feature = "x", exp', "ect(unused))]\n"),
            j("#![cfg_attr(not(test), al", "low(unused))]\n"),
        ];
        for (const src of plants) {
            expect(rules("crates/sim/src/step.rs", src), src).toContain("suppression");
        }
    });

    it("rejects allow and expect attributes written with a space after the hash", () => {
        const plants = [
            j("# [exp", "ect(clippy::float_cmp)]\n"),
            j("#  [al", "low(dead_code)]\n"),
            j("#! [al", "low(dead_code)]\n"),
        ];
        for (const src of plants) {
            expect(rules("crates/sim/src/step.rs", src), src).toContain("suppression");
        }
    });

    it("leaves the words alone in Rust comments, strings and other attributes", () => {
        const src = j(
            "// we never al",
            "low(dead_code) here\n",
            "/* outer /* nested #[al",
            "low(x)] */ still a comment */\n",
            'const S: &str = "#[al',
            'low(dead_code)]";\n',
            'const R: &str = r#"#[exp',
            "ect(unused)] and Hash",
            'Map"#;\n',
            "#[derive(Debug)]\npub struct Allowed;\n",
            "#[cfg(test)]\nmod tests {}\n",
        );
        expect(rules("crates/sim/src/step.rs", src)).toEqual([]);
    });

    it("rejects a lint set to allow in a Cargo.toml lints table", () => {
        const allow = j("al", "low");
        const plants = [
            `[lints.clippy]\nunwrap_used = "${allow}"\n`,
            `[lints.rust]\nunsafe_code = "${allow}"\n`,
            `[lints.clippy]\npedantic = { level = "${allow}", priority = -1 }\n`,
            `[lints]\nclippy.float_cmp = "${allow}"\n`,
        ];
        for (const path of ["crates/sim/Cargo.toml", "crates/engine/Cargo.toml"]) {
            for (const src of plants) {
                expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
            }
        }
        expect(rules("Cargo.toml", `[workspace.lints.clippy]\nfloat_cmp = "${allow}"\n`)).toContain(
            "suppression",
        );
    });

    it("accepts lint tables that deny, forbid or inherit", () => {
        const crate = [
            "[package]",
            'name = "sim"',
            "",
            "[lints]",
            "workspace = true",
            "",
            "[features]",
            "default = []",
            "",
        ].join("\n");
        expect(rules("crates/sim/Cargo.toml", crate)).toEqual([]);
        const workspace = [
            "[workspace.lints.clippy]",
            'pedantic = { level = "deny", priority = -1 }',
            'unwrap_used = "deny"',
            "",
            "[workspace.lints.rust]",
            'unsafe_code = "forbid"',
            "",
        ].join("\n");
        expect(rules("Cargo.toml", workspace)).toEqual([]);
    });

    it("reads lint tables and dotted lint keys in every spacing TOML allows", () => {
        const allow = j("al", "low");
        const plants = [
            `  [lints.clippy]\nunwrap_used = "${allow}"\n`,
            `[ lints.clippy ]\nunwrap_used = "${allow}"\n`,
            `[ workspace . lints . clippy ]\nfloat_cmp = "${allow}"\n`,
            `[workspace. lints.rust]\nunused = "${allow}"\n`,
            `[workspace .lints.rust]\nunused = "${allow}"\n`,
            `lints.clippy.float_cmp = "${allow}"\n`,
            `  lints . clippy . float_cmp = "${allow}"\n`,
            `lints .clippy.float_cmp = "${allow}"\n`,
            `workspace.lints.rust.unused = "${allow}"\n`,
            `workspace . lints.rust.unused = "${allow}"\n`,
            `workspace. lints.rust.unused = "${allow}"\n`,
            `[lints.clippy]\nunwrap_used="${allow}"\n`,
            `[lints.clippy]\nunwrap_used = '${allow}'\n`,
        ];
        for (const src of plants) {
            expect(rules("Cargo.toml", src), src).toContain("suppression");
        }
    });

    it("leaves an allow outside the lint tables alone and reports the lint's own line", () => {
        const allow = j("al", "low");
        for (const src of [
            `[package.metadata.policy]\nmode = "${allow}"\n\n[lints]\nworkspace = true\n`,
            `[package]\nmetadata.lints.mode = "${allow}"\n\n[lints]\nworkspace = true\n`,
            `[lints]\nworkspace = true\n\n[features]\nmode = "${allow}"\n`,
        ]) {
            expect(rules("crates/sim/Cargo.toml", src), src).toEqual([]);
        }
        const src = `[workspace]\nmembers = []\n\n[workspace.lints.clippy]\nfloat_cmp = "${allow}"\n`;
        expect(scanFile("Cargo.toml", src, []).map((v) => v.line)).toEqual([5]);
    });

    // D8 blocks every suppression, so lint levels lowered through rustflags count too.
    it("rejects rustflags in .cargo/config.toml that allow a lint or cap the lint levels", () => {
        const a = j("-", "A");
        const cap = j("--cap-", "lints");
        const plants = [
            `[build]\nrustflags = ["${a}", "clippy::float_cmp"]\n`,
            `[build]\nrustflags = ["${a}clippy::unwrap_used"]\n`,
            `[build]\nrustflags = ["-Zunstable-options", "${a}", "dead_code"]\n`,
            `[target.wasm32-unknown-unknown]\nrustflags = ["${a}", "unsafe_code"]\n`,
            `[target.'cfg(all())']\nrustflags = ["${j("--al", "low")}", "clippy::panic"]\n`,
            `[target.'cfg(all())']\nrustflags = ["${j("--al", "low")}=clippy::panic"]\n`,
            `[build]\nrustflags = ["${cap}", "${j("al", "low")}"]\n`,
            `[build]\nrustflags = ["${cap}=warn"]\n`,
            `[build]\nrustflags = "${a} clippy::todo"\n`,
            `[env]\nRUSTFLAGS = "${a} clippy::todo"\n`,
        ];
        for (const src of plants) {
            expect(rules(".cargo/config.toml", src), src).toContain("suppression");
        }
    });

    it("leaves the committed rustflags and other cargo settings alone", () => {
        const src = [
            "# lint levels come from Cargo.toml, never from rustflags such as -A",
            "[alias]",
            'wasm = ["build", "--release", "--target", "wasm32-unknown-unknown"]',
            "",
            "[target.wasm32-unknown-unknown]",
            'rustflags = ["-Zunstable-options", "-Cpanic=immediate-abort", "-Dwarnings"]',
            "",
        ].join("\n");
        expect(rules(".cargo/config.toml", src)).toEqual([]);
    });

    it("reads rustflags only from .cargo/config.toml and skips only whole-line comments", () => {
        const a = j("-", "A");
        const flags = `[build]\nrustflags = ["${a}", "dead_code"]\n`;
        for (const path of [
            ".cargo/config.toml.orig",
            "docs/cargo-config.toml",
            "infra/compose.yaml",
            "tools/guard/exceptions.toml",
        ]) {
            expect(rules(path, flags), path).toEqual([]);
        }
        const indented = `[build]\n    # never pass ${a} here\nrustflags = ["-Dwarnings"]\n`;
        expect(rules(".cargo/config.toml", indented)).toEqual([]);
        const hashInFlag = `[build]\nrustflags = ["--cfg=a#b", "${a}", "dead_code"]\n`;
        expect(rules(".cargo/config.toml", hashInFlag)).toContain("suppression");
    });

    it("rejects formatter skips in Rust and TypeScript", () => {
        const rust = [
            j("#[rust", "fmt::skip]\nfn table() {}\n"),
            j("#![rust", "fmt::skip]\n"),
            j("#[ rust", "fmt :: skip ]\nconst T: [u8; 2] = [1, 2];\n"),
            j("#[rust", "fmt::skip::macros(vec)]\nfn a() {}\n"),
            j("#[cfg_attr(test, rust", "fmt::skip)]\nfn b() {}\n"),
        ];
        for (const src of rust) {
            expect(rules("crates/sim/src/step.rs", src), src).toContain("suppression");
        }
        const ts = [
            j("// pretti", "er-ignore\nexport const grid = [1,0,\n    0,1];\n"),
            j("/* pretti", "er-ignore */\nexport const a = 1;\n"),
            j("export const b = {\n    // pretti", "er-ignore\n    c: [1,2],\n};\n"),
        ];
        for (const src of ts) {
            expect(rules("packages/client/src/index.ts", src), src).toContain("suppression");
        }
        const tsx = j("export const v = (\n    <div>\n        {/* pretti", "er-ignore */}\n");
        expect(rules("apps/web/src/stage.tsx", tsx)).toContain("suppression");
        expect(rules("infra/compose.yaml", j("# pretti", "er-ignore\nservices: {}\n"))).toContain(
            "suppression",
        );
    });

    it("leaves the formatter words alone in strings and in Rust comments", () => {
        expect(
            rules("crates/sim/src/step.rs", j('const S: &str = "#[rust', 'fmt::skip]";\n')),
        ).toEqual([]);
        expect(rules("crates/sim/src/step.rs", j("// no rust", "fmt::skip here\n"))).toEqual([]);
        const clean = [
            'pub const RUST_EDITION: &str = "2024";',
            "pub fn rustc_version() -> u32 { 1 }",
            "pub fn skip(n: u32) -> u32 { crate::fmt::skip(n) }",
            "pub fn trusted() -> bool { self::rustfmt_like::skip_none() }",
            "",
        ].join("\n");
        expect(rules("crates/sim/src/step.rs", clean)).toEqual([]);
        expect(
            rules("packages/client/src/index.ts", j('export const s = "pretti', 'er-ignore";\n')),
        ).toEqual([]);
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

// A config deeper in the tree replaces or relaxes the root one for the files beside it, so the
// configs live only where monorepo.md puts them: Rust configs at the root and TypeScript configs
// in packages/config, with the root eslint.config.js as a re-export (A8, D8).
describe("configs outside their places (A8, D8, monorepo.md Configs)", () => {
    it("rejects a nested ESLint, Prettier or EditorConfig file", () => {
        const plants: [string, string][] = [
            ["apps/zzreview/eslint.config.js", "export default [];\n"],
            ["packages/client/eslint.config.mjs", "export default [];\n"],
            ["harness/sessions/eslint.config.cjs", "module.exports = [];\n"],
            ["tools/guard/eslint.config.ts", "export default [];\n"],
            ["apps/web/src/eslint.config.mts", "export default [];\n"],
            ["apps/zzreview/.prettierrc", '{ "tabWidth": 2 }\n'],
            ["packages/client/.prettierrc.json", '{ "tabWidth": 2 }\n'],
            ["apps/web/.prettierrc.yaml", "tabWidth: 2\n"],
            ["crates/sim/.prettierrc.toml", "tabWidth = 2\n"],
            ["packages/db/.prettierrc.js", "export default { tabWidth: 2 };\n"],
            ["packages/db/prettier.config.js", "export default { tabWidth: 2 };\n"],
            ["tools/guard/prettier.config.mjs", "export default { tabWidth: 2 };\n"],
            ["apps/web/.editorconfig", "[*]\nindent_size = 2\n"],
            ["packages/client/src/.editorconfig", "[*]\nindent_style = tab\n"],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), path).toContain("suppression");
        }
    });

    it("rejects a Rust config anywhere but the root", () => {
        const plants: [string, string][] = [
            ["tools/guard/plants/clippy.toml", ""],
            ["crates/sim/clippy.toml", "disallowed-types = []\n"],
            ["crates/sim/.clippy.toml", ""],
            ["crates/sim/rustfmt.toml", "tab_spaces = 2\n"],
            ["crates/engine/src/.rustfmt.toml", "max_width = 200\n"],
            ["crates/sim/.cargo/config.toml", '[build]\ntarget-dir = "out"\n'],
            ["tools/guard/plants/.cargo/config.toml", "[build]\njobs = 1\n"],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), path).toContain("suppression");
        }
    });

    it("rejects a tsconfig that turns off a strict flag", () => {
        const flags = [
            "strict",
            "noImplicitAny",
            "strictNullChecks",
            "strictFunctionTypes",
            "strictBindCallApply",
            "strictPropertyInitialization",
            "noImplicitThis",
            "useUnknownInCatchVariables",
            "alwaysStrict",
            "noUncheckedIndexedAccess",
            "exactOptionalPropertyTypes",
            "noImplicitOverride",
            "noPropertyAccessFromIndexSignature",
            "noImplicitReturns",
            "noFallthroughCasesInSwitch",
            "noUnusedLocals",
            "noUnusedParameters",
        ];
        for (const path of [
            "packages/client/tsconfig.json",
            "apps/web/tsconfig.build.json",
            "packages/config/tsconfig.json",
        ]) {
            for (const flag of flags) {
                const src = JSON.stringify(
                    {
                        extends: "@wishbox/config/tsconfig.base.json",
                        compilerOptions: { types: ["node"], [flag]: false },
                    },
                    null,
                    4,
                );
                expect(rules(path, `${src}\n`), `${path}: ${flag}`).toContain("suppression");
            }
        }
    });

    it("accepts the configs where they belong and names that only look like them", () => {
        const placed: [string, string][] = [
            ["eslint.config.js", 'export { default } from "@wishbox/config/eslint";\n'],
            ["packages/config/eslint.config.js", "export default [];\n"],
            ["packages/config/prettier.config.js", "export default { tabWidth: 4 };\n"],
            ["clippy.toml", "too-many-arguments-threshold = 7\n"],
            ["rustfmt.toml", "tab_spaces = 4\n"],
            [".cargo/config.toml", '[build]\nrustflags = ["-Dwarnings"]\n'],
            [
                "packages/config/tsconfig.base.json",
                '{\n    "compilerOptions": {\n        "strict": true,\n        "noUnusedLocals": true\n    }\n}\n',
            ],
            [
                "packages/config/tsconfig.json",
                '{\n    "extends": "./tsconfig.base.json",\n    "compilerOptions": { "types": ["node"] }\n}\n',
            ],
            ["packages/client/src/eslint-config.ts", "export const rules = 1;\n"],
            ["packages/client/src/prettier.ts", "export const width = 4;\n"],
            ["crates/sim/src/rustfmt.rs", "pub fn width() -> u32 {\n    4\n}\n"],
            ["docs/clippy.toml.md", "The root clippy.toml sets the thresholds.\n"],
            ["crates/sim/.cargo/config.toml.md", "Cargo configs sit at the root.\n"],
        ];
        for (const [path, src] of placed) {
            expect(rules(path, src), path).toEqual([]);
        }
    });
});

// Cargo reads `.cargo/config` before `.cargo/config.toml` in the same folder, so a file under the
// old name replaces the root config and its rustflags (A8, D8, monorepo.md Configs).
describe("cargo configs under the old name and lint levels lowered by rustflags (A8, D8)", () => {
    const a = j("-", "A");
    const w = j("-", "W");
    const cap = j("--cap-", "lints");
    const allow = j("al", "low");

    it("rejects a .cargo/config without the extension anywhere, the root included", () => {
        for (const path of [
            ".cargo/config",
            "crates/sim/.cargo/config",
            "tools/guard/plants/.cargo/config",
            "packages/engine/.cargo/config",
        ]) {
            for (const src of [
                "[build]\njobs = 1\n",
                `[build]\nrustflags = ["${cap}", "${allow}"]\n`,
            ]) {
                expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
            }
        }
    });

    it("rejects a nested .cargo/config.toml whatever it holds", () => {
        for (const path of ["crates/engine/.cargo/config.toml", "tools/guard/.cargo/config.toml"]) {
            expect(rules(path, '[build]\ntarget-dir = "out"\n'), path).toContain("suppression");
            expect(rules(path, `[build]\nrustflags = ["${cap}", "${allow}"]\n`), path).toContain(
                "suppression",
            );
        }
    });

    it("rejects rustflags and rustdocflags that turn a denied lint down to a warning", () => {
        const plants = [
            `[build]\nrustflags = ["${w}", "clippy::unwrap_used"]\n`,
            `[build]\nrustflags = ["${w}clippy::unwrap_used"]\n`,
            `[build]\nrustflags = ["${j("--wa", "rn")}", "clippy::panic"]\n`,
            `[build]\nrustflags = ["${j("--wa", "rn")}=clippy::panic"]\n`,
            `[build]\nrustflags = ["${j("--force-", "warn")}", "clippy::todo"]\n`,
            `[target.x86_64-unknown-linux-gnu]\nrustflags = ["${w}", "unsafe_code"]\n`,
            `[build]\nrustdocflags = ["${a}", "rustdoc::broken_intra_doc_links"]\n`,
            `[build]\nrustdocflags = ["${cap}", "${allow}"]\n`,
            `[env]\nRUSTDOCFLAGS = "${a} missing_docs"\n`,
            `[env]\nCARGO_ENCODED_RUSTFLAGS = "-Dwarnings\\u001f${cap}\\u001f${allow}"\n`,
            `[env]\nCARGO_ENCODED_RUSTFLAGS = { value = "${a}\\u001fclippy::unwrap_used", force = true }\n`,
        ];
        for (const src of plants) {
            expect(rules(".cargo/config.toml", src), src).toContain("suppression");
        }
    });

    it("still accepts flags that raise lints or set codegen", () => {
        const src = [
            "[target.wasm32-unknown-unknown]",
            'rustflags = ["-Zunstable-options", "-Cpanic=immediate-abort", "-Dwarnings"]',
            "",
            "[build]",
            'rustdocflags = ["-D", "warnings"]',
            "",
        ].join("\n");
        expect(rules(".cargo/config.toml", src)).toEqual([]);
    });
});

// harness/suites.toml is the one list of what CI and the hook run (section 6.10), so a suite, a
// package script, a workflow or the hook that lowers a lint or swallows a failure switches a check
// off for every tier at once (D8, A8).
describe("the commands that run the checks lower no lint and swallow no failure (6.10, D8)", () => {
    const a = j("-", "A");
    const w = j("-", "W");
    const cap = j("--cap-", "lints");
    const allow = j("al", "low");
    const suite = (command: string): string =>
        `[[suite]]\nname = "rust"\ntiers = ["quick"]\ncommand = ${JSON.stringify(command)}\n`;
    const literalSuite = (command: string): string =>
        `[[suite]]\nname = "rust"\ntiers = ["quick"]\ncommand = '${command}'\n`;
    const scripts = (body: Record<string, string>): string =>
        `${JSON.stringify({ name: "x", scripts: body }, null, 4)}\n`;
    const workflow = (step: string, extra = ""): string =>
        [
            "on: [push, pull_request]",
            "jobs:",
            "    quick:",
            "        runs-on: ubuntu-24.04",
            extra,
            "        steps:",
            `            - run: ${step}`,
            "",
        ]
            .filter((line, n, all) => line.length > 0 || n === all.length - 1)
            .join("\n");
    const hook = (line: string): string => `#!/bin/sh\nset -eu\n${line}\n`;

    it("rejects RUSTFLAGS, CARGO_ENCODED_RUSTFLAGS or RUSTDOCFLAGS that lower a lint", () => {
        const plants: [string, string][] = [
            [
                "harness/suites.toml",
                suite(`RUSTFLAGS='${cap} ${allow}' cargo clippy --workspace -- -D warnings`),
            ],
            [
                "harness/suites.toml",
                suite(
                    `export RUSTFLAGS=${a}clippy::unwrap_used; cargo clippy --workspace -- -D warnings`,
                ),
            ],
            [
                "harness/suites.toml",
                suite(`RUSTFLAGS="${w} clippy::panic" cargo clippy --workspace -- -D warnings`),
            ],
            [
                "harness/suites.toml",
                literalSuite(
                    `CARGO_ENCODED_RUSTFLAGS=$(printf -- "${cap}\\037${allow}") cargo clippy --workspace -- -D warnings`,
                ),
            ],
            [
                "harness/suites.toml",
                suite(`RUSTDOCFLAGS="${a} rustdoc::broken_intra_doc_links" cargo doc --workspace`),
            ],
            [
                "package.json",
                scripts({
                    "lint:rust": `RUSTFLAGS="${cap} warn" cargo clippy --workspace -- -D warnings`,
                }),
            ],
            ["tools/guard/package.json", scripts({ test: `RUSTFLAGS=${a}warnings cargo test` })],
            [
                ".github/workflows/ci.yml",
                workflow(
                    "pnpm validate --tier quick",
                    `        env:\n            RUSTFLAGS: ${cap} ${allow}`,
                ),
            ],
            [
                ".github/workflows/nightly.yml",
                workflow(`RUSTFLAGS="${w} clippy::todo" pnpm validate --tier commit`),
            ],
            [
                ".github/workflows/weekly.yaml",
                workflow(
                    "pnpm validate --tier weekly",
                    `        env:\n            CARGO_ENCODED_RUSTFLAGS: "${a}\\x1fwarnings"`,
                ),
            ],
            [
                ".githooks/pre-commit",
                hook(`export RUSTFLAGS="${cap} ${allow}"\nexec pnpm validate --tier pre-commit`),
            ],
            [
                "tools/guard/plants/run.sh",
                hook(`RUSTFLAGS="${a} clippy::unwrap_used" cargo clippy -- -D warnings`),
            ],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
        }
    });

    it("rejects lint levels lowered on a cargo or rustc command line", () => {
        const clippy = "cargo clippy --workspace --all-targets -- -D warnings";
        const plants: [string, string][] = [
            ["harness/suites.toml", suite(`${clippy} ${a} clippy::unwrap_used`)],
            ["harness/suites.toml", suite(`${clippy} ${j("--al", "low")}=clippy::panic`)],
            ["harness/suites.toml", suite(`${clippy} ${cap} ${allow}`)],
            ["harness/suites.toml", suite(`${clippy} ${w} clippy::expect_used`)],
            ["package.json", scripts({ clippy: `${clippy} ${a}clippy::todo` })],
            [".github/workflows/ci.yml", workflow(`${clippy} ${cap} ${allow}`)],
            [".githooks/pre-commit", hook(`${clippy} ${a} warnings`)],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
        }
    });

    it("rejects a command that swallows its failure", () => {
        const plants: [string, string][] = [
            [
                "harness/suites.toml",
                suite("cargo clippy --workspace --all-targets --locked -- -D warnings || true"),
            ],
            ["harness/suites.toml", suite("pnpm check || :")],
            ["harness/suites.toml", suite("pnpm knip || exit 0")],
            ["harness/suites.toml", suite("pnpm check ||true")],
            ["package.json", scripts({ check: "turbo run check || true" })],
            [".github/workflows/ci.yml", workflow("pnpm validate --tier quick || true")],
            [
                ".github/workflows/ci.yml",
                workflow("pnpm validate --tier quick", "        continue-on-error: true"),
            ],
            [".githooks/pre-commit", hook("pnpm validate --tier pre-commit || true")],
            ["tools/guard/plants/run.sh", hook("cargo clippy -- -D warnings || true")],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
        }
    });

    it("rejects clippy run without -D warnings and ESLint run with warnings allowed", () => {
        const plants: [string, string][] = [
            ["harness/suites.toml", suite("cargo clippy --workspace --all-targets --locked")],
            [
                "harness/suites.toml",
                suite("cargo clippy --workspace --all-targets --locked -- -W clippy::pedantic"),
            ],
            ["harness/suites.toml", suite("pnpm exec eslint --max-warnings 5 .")],
            ["harness/suites.toml", suite("pnpm exec eslint --max-warnings=-1 .")],
            ["package.json", scripts({ lint: "eslint --max-warnings 10 ." })],
            ["package.json", scripts({ clippy: "cargo clippy --workspace" })],
            [".github/workflows/ci.yml", workflow("cargo clippy --workspace --all-targets")],
            [".githooks/pre-commit", hook("cargo clippy --workspace")],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
        }
    });

    it("accepts the shapes the committed suites, scripts, workflows and hook use", () => {
        const staged = "r=$(git diff --cached --name-only -- '*.rs'); [ -z \"$r\" ] && exit 0";
        const clean: [string, string][] = [
            [
                "harness/suites.toml",
                suite(
                    `${staged}; cargo fmt --all --check || exit 1; cargo clippy --workspace --all-targets --locked -- -D warnings || exit 1`,
                ),
            ],
            [
                "harness/suites.toml",
                suite(
                    "cargo clippy --manifest-path tools/guard/plants/Cargo.toml --all-targets -- -Dwarnings",
                ),
            ],
            [
                "harness/suites.toml",
                suite(
                    "git diff --cached --quiet -- crates/schema && exit 0; node tools/guard/src/cli.ts --drift packages/spec",
                ),
            ],
            [
                "harness/suites.toml",
                suite("pnpm exec eslint --max-warnings 0 . && pnpm run --silent typecheck"),
            ],
            [
                "harness/suites.toml",
                literalSuite('t=target/reproducible; CARGO_TARGET_DIR="$t" cargo wasm --locked'),
            ],
            ["harness/suites.toml", suite("git add -A && ls -A target")],
            [
                "package.json",
                scripts({ lint: "eslint --max-warnings 0 .", check: "turbo run check" }),
            ],
            [".github/workflows/ci.yml", workflow("pnpm validate --tier quick")],
            [
                ".githooks/pre-commit",
                hook('cd "$(git rev-parse --show-toplevel)"\nexec pnpm validate --tier pre-commit'),
            ],
            [
                "docs/ci-notes.md",
                `Never write \`cargo clippy || true\` or \`RUSTFLAGS="${cap} ${allow}"\`.\n`,
            ],
        ];
        for (const [path, src] of clean) {
            expect(rules(path, src), `${path}: ${src}`).toEqual([]);
        }
    });

    // Every place a command is written down: a suite, a package script, a workflow step, the hook
    // and a shell script, with or without the .sh extension.
    const everywhere = (command: string): [string, string][] => [
        ["harness/suites.toml", suite(command)],
        ["tools/guard/package.json", scripts({ test: command })],
        [".github/workflows/ci.yml", workflow(command)],
        [".githooks/pre-commit", hook(command)],
        ["tools/ci/run.sh", hook(command)],
        ["tools/ci/run", hook(command)],
        ["tools/ci/run.bash", `#!/usr/bin/env bash\nset -euo pipefail\n${command}\n`],
    ];

    it("rejects every other shell form that swallows a check's failure", () => {
        for (const command of [
            "vitest run; exit 0",
            "vitest run; true",
            "vitest run | cat",
            "vitest run | tee vitest.log",
            "vitest run || echo failed",
            "vitest run || printf done",
            "vitest run || (exit 0)",
            "vitest run || /bin/true",
            "vitest run || /usr/bin/true",
            "vitest run || return 0",
            "if vitest run; then echo passed; fi",
            "vitest run &",
            "! vitest run",
            "set +e; vitest run",
            "set +o errexit; vitest run",
        ]) {
            for (const [path, src] of everywhere(command)) {
                expect(rules(path, src), `${path}: ${command}`).toContain("suppression");
            }
        }
    });

    // A JavaScript runner that hands a command to a shell is a command file as much as a script.
    it("reads the commands a .mjs or .cjs runner hands to a shell", () => {
        const plants: [string, string][] = [
            [
                "tools/ci/run.mjs",
                j(
                    'import { execSync } from "node:child_process";\n',
                    'execSync("vitest run |',
                    '| true", { stdio: "inherit" });\n',
                ),
            ],
            [
                "tools/ci/run.cjs",
                j(
                    'const { spawnSync } = require("node:child_process");\n',
                    'spawnSync("sh", ["-c", "cargo clippy --workspace --all-targets |',
                    '| true"]);\n',
                ),
            ],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), path).toContain("suppression");
        }
    });

    // Each flag narrows, skips or replaces a check the tiers count on (D8, sections 6.9 and 6.10).
    it("rejects the flags that weaken a test, lint, type, format or mutation check", () => {
        for (const command of [
            "vitest run --passWithNoTests",
            "vitest run --exclude tests/repo.test.ts",
            "vitest run -t parses",
            "vitest run --testNamePattern parses",
            "vitest run --coverage.exclude src/scan.ts",
            "eslint .",
            "eslint --max-warnings 0 --quiet .",
            "eslint --max-warnings 0 --rule 'no-console: off' .",
            "eslint --max-warnings 0 --no-config-lookup .",
            "eslint --max-warnings 0 -c other.config.js .",
            "eslint --max-warnings 0 --config other.config.js .",
            "eslint --max-warnings 0 --ignore-pattern src .",
            "tsc -p packages/config/tsconfig.json --noCheck",
            "tsc -p packages/config/tsconfig.json --strict false",
            "tsc -p other.json",
            "prettier --check --no-config .",
            "prettier --write .",
            "turbo run check --dry",
            "turbo run check --dry-run",
            "cargo +stable test --workspace --release --locked",
            "cargo test --workspace --release --locked --lib",
            "cargo test --workspace --release --locked -- --skip slow",
            "cargo fmt --all",
            "cargo clippy --workspace --exclude sim --all-targets --locked -- -D warnings",
            "cargo clippy --workspace --locked -- -D warnings",
            "cargo mutants --workspace --check",
            "cargo llvm-cov --workspace --ignore-filename-regex sim --json",
            "stryker run other.config.js",
            "stryker run ../../packages/config/stryker.config.js --dryRunOnly",
            "NODE_OPTIONS=--require=./preload.cjs vitest run",
            'NODE_OPTIONS="--import ./preload.mjs" pnpm check',
        ]) {
            for (const [path, src] of everywhere(command)) {
                expect(rules(path, src), `${path}: ${command}`).toContain("suppression");
            }
        }
    });

    it("keeps format:write as the one package script that writes with Prettier", () => {
        const root = scripts({
            format: "prettier --check --ignore-path packages/config/prettierignore .",
            "format:write": "prettier --write --ignore-path packages/config/prettierignore .",
            typecheck: "tsc -p packages/config/tsconfig.json",
            mutate: "stryker run ../../packages/config/stryker-cli.config.js",
        });
        expect(rules("package.json", root)).toEqual([]);
        expect(rules("package.json", scripts({ check: "prettier --write ." }))).toContain(
            "suppression",
        );
    });

    // rustc reads lint attributes from -Zcrate-attr, cargo reads rustflags from more variables than
    // RUSTFLAGS, a wrapper can rewrite every rustc call, CLIPPY_CONF_DIR swaps clippy.toml and
    // RUSTUP_TOOLCHAIN swaps the pinned nightly (A8, D8).
    it("rejects crate attributes, rustflags variables, wrappers, clippy configs and toolchains", () => {
        const attr = j("-Zcrate-attr=exp", 'ect(clippy::print_stdout, reason = "x")');
        const clippy = "cargo clippy --workspace --all-targets --locked -- -D warnings";
        const plants: [string, string][] = [
            ...everywhere(`RUSTFLAGS='${attr}' ${clippy}`),
            ...everywhere(`${clippy} ${j("-Z crate-attr=al", "low(warnings)")}`),
            ...everywhere(`CARGO_BUILD_RUSTFLAGS=${a}clippy::print_stdout ${clippy}`),
            ...everywhere(
                `CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS=${a}clippy::panic ${clippy}`,
            ),
            ...everywhere(`RUSTC_WRAPPER=./lax ${clippy}`),
            ...everywhere(`RUSTC_WORKSPACE_WRAPPER=./lax ${clippy}`),
            ...everywhere(`CLIPPY_CONF_DIR=lax ${clippy}`),
            ...everywhere(`RUSTUP_TOOLCHAIN=stable ${clippy}`),
            [
                ".github/workflows/ci.yml",
                workflow(
                    "pnpm validate --tier quick",
                    "        env:\n            CLIPPY_CONF_DIR: lax",
                ),
            ],
            [
                ".github/workflows/ci.yml",
                workflow(
                    "pnpm validate --tier quick",
                    `        env:\n            CARGO_BUILD_RUSTFLAGS: ${a}clippy::print_stdout`,
                ),
            ],
            [
                ".github/workflows/ci.yml",
                workflow(
                    "pnpm validate --tier quick",
                    "        env:\n            RUSTUP_TOOLCHAIN: stable",
                ),
            ],
            [
                ".github/workflows/ci.yml",
                [
                    "on: [push, pull_request]",
                    "env:",
                    `    RUSTFLAGS: "${attr}"`,
                    "jobs:",
                    "    quick:",
                    "        runs-on: ubuntu-24.04",
                    "        steps:",
                    "            - run: pnpm validate --tier quick",
                    "",
                ].join("\n"),
            ],
            [
                "tools/ci/run.sh",
                hook(`export CARGO_BUILD_RUSTFLAGS="${a}clippy::print_stdout"\n${clippy}`),
            ],
            ["tools/ci/run.sh", hook(`export CLIPPY_CONF_DIR=lax\n${clippy}`)],
            [".cargo/config.toml", `[build]\nrustflags = [${JSON.stringify(attr)}]\n`],
            [".cargo/config.toml", '[build]\nrustc-wrapper = "./lax"\n'],
            [".cargo/config.toml", '[build]\nrustc-workspace-wrapper = "./lax"\n'],
            [".cargo/config.toml", '[env]\nCLIPPY_CONF_DIR = { value = "lax", relative = true }\n'],
            [".cargo/config.toml", '[env]\nRUSTC_WRAPPER = "./lax"\n'],
            [
                ".cargo/config.toml",
                `[target.x86_64-unknown-linux-gnu]\nrustflags = [${JSON.stringify(attr)}]\n`,
            ],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
        }
    });

    // A job that never runs or a trigger that skips paths turns a tier green without running it.
    it("rejects a workflow job switched off by a constant and a trigger that skips paths", () => {
        const plants = [
            workflow("pnpm validate --tier quick", "        if: false"),
            workflow("pnpm validate --tier quick", "        if: ${{ false }}"),
            [
                "on:",
                "    push:",
                "    pull_request:",
                "        paths-ignore:",
                '            - "crates/**"',
                "jobs:",
                "    quick:",
                "        runs-on: ubuntu-24.04",
                "        steps:",
                "            - run: pnpm validate --tier quick",
                "",
            ].join("\n"),
        ];
        for (const src of plants) {
            expect(rules(".github/workflows/ci.yml", src), src).toContain("suppression");
        }
    });
});

// A coverage or mutation directive takes code out of the floors of section 6.10, so it is a
// suppression like a lint attribute (D8). The words are split so this file passes its own scan.
describe("coverage and mutation directives (D8, section 6.10)", () => {
    it("rejects every Stryker, V8, c8 and Istanbul directive in TypeScript and JavaScript", () => {
        const directives = [
            j("// Stry", "ker disable all\n"),
            j("// Stry", "ker disable next-line all: an equivalent mutant\n"),
            j("// Stry", "ker restore all\n"),
            j("/* Stry", "ker disable ConditionalExpression */\n"),
            j("/* v8 ig", "nore next */\n"),
            j("/* v8 ig", "nore next 3 */\n"),
            j("/* v8 ig", "nore start */\n"),
            j("/* v8 ig", "nore stop */\n"),
            j("/* c8 ig", "nore next */\n"),
            j("/* c8 ig", "nore start */\n"),
            j("/* istanbul ig", "nore next */\n"),
            j("/* istanbul ig", "nore else */\n"),
            j("/* istanbul ig", "nore file */\n"),
        ];
        for (const directive of directives) {
            for (const path of [
                "packages/client/src/index.ts",
                "apps/server/src/handlers.ts",
                "tools/guard/src/scan.ts",
                "packages/config/eslint.config.js",
            ]) {
                const src = `export const a = 1;\n${directive}export const b = a > 0 ? 1 : 2;\n`;
                expect(rules(path, src), `${path}: ${directive}`).toContain("suppression");
            }
        }
        const tsx = j("export const v = (\n    <div>\n        {/* v8 ig", "nore next */}\n");
        expect(rules("apps/web/src/stage.tsx", tsx)).toContain("suppression");
    });

    it("rejects coverage(off) and mutants::skip in Rust, conditional and inner forms included", () => {
        const plants = [
            j("#[cover", "age(off)]\nfn a() {}\n"),
            j("#![cover", "age(off)]\n"),
            j("#[ cover", "age ( off ) ]\nfn a() {}\n"),
            j("#[cfg_attr(coverage_nightly, cover", "age(off))]\nfn a() {}\n"),
            j("#[cfg_attr(all(), cover", "age(off))]\nfn a() {}\n"),
            j("#![cfg_attr(coverage_nightly, cover", "age(off))]\n"),
            j("#[mut", "ants::skip]\nfn a() {}\n"),
            j("#[ mut", "ants :: skip ]\nfn a() {}\n"),
            j("#[cfg_attr(test, mut", "ants::skip)]\nfn a() {}\n"),
        ];
        for (const src of plants) {
            for (const path of [
                "crates/sim/src/step.rs",
                "crates/engine/src/abi.rs",
                "tools/guard/plants/src/lib.rs",
            ]) {
                expect(rules(path, src, [abiException]), `${path}: ${src}`).toContain(
                    "suppression",
                );
            }
        }
    });

    it("reports the directive's own line", () => {
        const src = j("pub fn a() {}\n\n#[mut", "ants::skip]\npub fn b() {}\n");
        expect(scanFile("crates/sim/src/step.rs", src, []).map((v) => v.line)).toEqual([3]);
        const ts = j("export const a = 1;\n// Stry", "ker disable all\nexport const b = 2;\n");
        expect(scanFile("packages/client/src/index.ts", ts, []).map((v) => v.line)).toEqual([2]);
    });

    it("leaves the same words alone outside a directive", () => {
        const rust = [
            "pub fn coverage(off: bool) -> bool {",
            "    off",
            "}",
            "pub fn report(off: bool) -> bool {",
            "    coverage(off) && mutants::skip_none()",
            "}",
            "// coverage runs under cargo llvm-cov and mutants under cargo mutants",
            "",
        ].join("\n");
        expect(rules("crates/sim/src/step.rs", rust)).toEqual([]);
        const ts = [
            "// the v8 coverage provider and the stryker run read src/ only",
            'export const provider = "v8";',
            "export const ignored: string[] = [];",
            "",
        ].join("\n");
        expect(rules("packages/client/src/index.ts", ts)).toEqual([]);
    });
});

// D8 sets every lint level once, in the workspace. A crate that doesn't inherit the table builds
// with the defaults, which suppresses every lint the workspace denies.
describe("crate manifests inherit the workspace lints (D8)", () => {
    const pkg = '[package]\nname = "sim"\nversion.workspace = true\n';

    it("rejects a crate or tool manifest that doesn't inherit the workspace lints", () => {
        const missing = [
            pkg,
            `${pkg}\n[lints]\nworkspace = false\n`,
            `${pkg}\n# [lints]\n# workspace = true\n`,
            `${pkg}\n[lints.clippy]\npedantic = "deny"\n`,
            `${pkg}\n[package.metadata.lints]\nworkspace = true\n`,
        ];
        for (const path of [
            "crates/sim/Cargo.toml",
            "crates/engine/Cargo.toml",
            "tools/guard/plants/Cargo.toml",
            "tools/bench/Cargo.toml",
        ]) {
            for (const src of missing) {
                expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
            }
        }
    });

    it("rejects a crate manifest that lowers a lint level", () => {
        for (const level of ["warn", j("al", "low")]) {
            for (const src of [
                `${pkg}\n[lints]\nworkspace = true\n\n[lints.clippy]\nfloat_cmp = "${level}"\n`,
                `${pkg}\n[lints]\nworkspace = true\n\n[lints.rust]\nunsafe_code = "${level}"\n`,
                `${pkg}\n[lints]\nworkspace = true\nclippy.unwrap_used = { level = "${level}" }\n`,
            ]) {
                expect(rules("crates/sim/Cargo.toml", src), src).toContain("suppression");
            }
        }
    });

    it("accepts a crate that inherits the lints, in either TOML form", () => {
        for (const src of [
            `${pkg}\n[lints]\nworkspace = true\n`,
            `lints = { workspace = true }\n\n${pkg}`,
            `${pkg}\n[lints]\nworkspace = true\n\n[dev-dependencies]\nproptest = "1.7"\n`,
        ]) {
            for (const path of ["crates/sim/Cargo.toml", "tools/guard/plants/Cargo.toml"]) {
                expect(rules(path, src), `${path}: ${src}`).toEqual([]);
            }
        }
    });

    it("doesn't ask the workspace manifest to inherit from itself", () => {
        const workspace = [
            "[workspace]",
            'members = ["crates/*"]',
            "",
            "[workspace.lints.clippy]",
            'unwrap_used = "deny"',
            "",
        ].join("\n");
        expect(rules("Cargo.toml", workspace)).toEqual([]);
    });
});

// A8 and monorepo.md: every crate forbids unsafe code except engine, which sets its own level in
// its Cargo.toml [lints] table for abi.rs, through the founder's entry in exceptions.toml. The
// guard's unsafe_code rule keeps the unsafe code itself inside abi.rs.
describe("the engine's own lint table for abi.rs (A8, monorepo.md Strictness)", () => {
    const allow = j("al", "low");
    const pkg = '[package]\nname = "engine"\nversion.workspace = true\n';
    const table = (unsafeLevel: string, extra = ""): string =>
        [
            pkg,
            "[lints.rust]",
            `unsafe_code = "${unsafeLevel}"`,
            'missing_debug_implementations = "deny"',
            'unused_must_use = "deny"',
            "",
            "[lints.clippy]",
            'pedantic = { level = "deny", priority = -1 }',
            'unwrap_used = "deny"',
            'float_cmp = "deny"',
            extra,
            "",
        ].join("\n");

    it("accepts the engine lowering unsafe_code in its own table when abi.rs holds the exception", () => {
        expect(rules("crates/engine/Cargo.toml", table(allow), [abiException])).toEqual([]);
        const inline = table("deny").replace(
            'unsafe_code = "deny"',
            `unsafe_code = { level = "${allow}", priority = 0 }`,
        );
        expect(rules("crates/engine/Cargo.toml", inline, [abiException])).toEqual([]);
    });

    it("still accepts the engine inheriting the workspace lints", () => {
        const src = `${pkg}\n[lints]\nworkspace = true\n`;
        expect(rules("crates/engine/Cargo.toml", src, [abiException])).toEqual([]);
    });

    it("rejects the lowered unsafe_code without the abi.rs exception", () => {
        const others: Exception[] = [
            { ...abiException, lint: "suppression" },
            { ...abiException, path: "crates/engine/src/native.rs" },
            { ...abiException, path: "crates/sim/src/abi.rs" },
        ];
        expect(rules("crates/engine/Cargo.toml", table(allow))).toContain("suppression");
        for (const e of others) {
            expect(rules("crates/engine/Cargo.toml", table(allow), [e]), e.path).toContain(
                "suppression",
            );
        }
    });

    it("scopes the exception to the engine crate", () => {
        for (const path of [
            "crates/sim/Cargo.toml",
            "crates/abi/Cargo.toml",
            "tools/bench/Cargo.toml",
        ]) {
            expect(rules(path, table(allow), [abiException]), path).toContain("suppression");
        }
        const workspace = `[workspace.lints.rust]\nunsafe_code = "${allow}"\n`;
        expect(rules("Cargo.toml", workspace, [abiException])).toContain("suppression");
    });

    it("checks every other level in the engine's table", () => {
        for (const level of ["warn", allow]) {
            for (const src of [
                table(allow, `expect_used = "${level}"`),
                table(allow, `panic = { level = "${level}" }`),
                table(allow).replace('unused_must_use = "deny"', `unused_must_use = "${level}"`),
            ]) {
                expect(rules("crates/engine/Cargo.toml", src, [abiException]), src).toContain(
                    "suppression",
                );
            }
        }
    });

    it("rejects an engine table of its own that doesn't lower unsafe_code", () => {
        for (const src of [table("forbid"), `${pkg}\n[lints.clippy]\npedantic = "deny"\n`]) {
            expect(rules("crates/engine/Cargo.toml", src, [abiException]), src).toContain(
                "suppression",
            );
        }
    });

    it("reports a lowered level other than unsafe_code on its own line", () => {
        const src = table(allow, `todo = "${allow}"`);
        const line = src.split("\n").findIndex((l) => l.startsWith("todo")) + 1;
        expect(
            scanFile("crates/engine/Cargo.toml", src, [abiException]).map((v) => v.line),
        ).toEqual([line]);
    });
});

describe("the any type (D8)", () => {
    it("rejects an any annotation, an any cast and a double cast", () => {
        const plants = [
            j("export function f(x: ", "any): number { return 1; }\n"),
            j('export const y = JSON.parse("1") as ', "any;\n"),
            j("export const z = 1 as unknown ", "as string;\n"),
            j("export type R = Record<string, ", "any>;\n"),
            j("export type U = string | ", "any;\n"),
            j("export type I = string & ", "any;\n"),
            j("export type M = { [k: string]: ", "any };\n"),
            j("export type G = Map<", "any, number>;\n"),
            j("export const n = <", "any>value;\n"),
            j("export function g(x: number,\n    y: ", "any): number { return x; }\n"),
        ];
        for (const src of plants) {
            expect(rules("apps/server/src/index.ts", src), src).toContain("any");
        }
    });

    it("rejects the any type in every type position", () => {
        const a = j("an", "y");
        const plants = [
            `export type A = ${a};\n`,
            `export function f<T = ${a}>(x: T): T { return x; }\n`,
            `export type Pair = [${a}, number];\n`,
            `export type List = (${a})[];\n`,
            `export type If<T> = T extends ${a} ? 1 : 0;\n`,
            `export type Key = keyof ${a};\n`,
            `export const v = {} satisfies ${a};\n`,
            `export type F = (x: number) => ${a};\n`,
            `export type Arr = ${a}[];\n`,
            `export type RO = readonly ${a}[];\n`,
        ];
        for (const src of plants) {
            expect(rules("apps/server/src/index.ts", src), src).toContain("any");
        }
    });

    it("leaves any alone in strings, comments, property names and longer words", () => {
        const a = j("an", "y");
        const src = [
            `export const label: string = "x: ${a}";\n`,
            `// returns x as ${a} in older code\n`,
            `export const flags = { ${a}: true, many: 1 };\n`,
            `export const pick = flags.${a};\n`,
            `export function ${a}Of(list: number[]): boolean { return list.length > 0; }\n`,
            `export const re = /: ${a}/;\n`,
        ].join("");
        expect(rules("apps/server/src/index.ts", src)).toEqual([]);
    });

    it("leaves words that only contain the letters alone", () => {
        const src = j(
            'export const company: string = "anyone";\n',
            "export function anyOf(): number { return 1; }\n",
        );
        expect(rules("apps/web/src/index.ts", src)).toEqual([]);
    });

    it("leaves single casts, other parameters and other flags alone", () => {
        const sources = [
            "export function f(a: number, another: string): string { return another; }\n",
            "export const n = v as number;\n",
            "export const u = ready ? v as unknown : w;\n",
            'export const flags = ["--disable-gpu", "--enable-logging"];\n',
        ];
        for (const src of sources) {
            expect(rules("apps/web/src/index.ts", src), src).toEqual([]);
        }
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

    it("rejects every float function of the plan's list through its path", () => {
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
        ];
        for (const float of [j("f3", "2"), j("f6", "4")]) {
            for (const name of banned) {
                const src = `let a = ${float}::${name}(x);\n`;
                expect(rules("crates/render/src/frame.rs", src), src).toContain("float-method");
            }
        }
        for (const src of [
            j("let a = core::f3", "2::cos(x);\n"),
            j("let a = f6", "4 :: sin(x);\n"),
            j("let f = f6", "4::sin;\n"),
        ]) {
            expect(rules("crates/sim/src/step.rs", src), src).toContain("float-method");
        }
    });

    // sin_cos is sin and cos in one call, so abi-v1.md 2.4 bans it with them.
    it("rejects sin_cos through its path and as a method on both float types", () => {
        const plants = [
            j("let a = f6", "4::sin_cos(x);\n"),
            j("let a = f3", "2::sin_cos(x);\n"),
            j("let (s, c) = angle.sin", "_cos();\n"),
            j("let (s, c) = 0.5_f32.sin", "_cos();\n"),
            j("let a = <f6", "4>::sin_cos(x);\n"),
        ];
        for (const src of plants) {
            expect(rules("crates/sim/src/step.rs", src), src).toContain("float-method");
            expect(rules("crates/render/src/frame.rs", src), src).toContain("float-method");
        }
    });

    it("leaves the pinned float functions and longer names alone", () => {
        for (const name of [
            "sqrt",
            "abs",
            "copysign",
            "floor",
            "ceil",
            "trunc",
            "round_ties_even",
        ]) {
            const src = j("let a = f6", `4::${name}(x);\n`);
            expect(rules("crates/render/src/frame.rs", src), src).toEqual([]);
        }
        expect(rules("crates/render/src/frame.rs", j("let a = f6", "4::sine(x);\n"))).toEqual([]);
    });

    it("rejects float functions called as methods or through a qualified path", () => {
        const plants = [
            j("let a = x.si", "n();\n"),
            j("let a = angle.co", "s();\n"),
            j("let a = 2.0_f64.pow", "f(0.5);\n"),
            j("let a = y.atan", "2(x);\n"),
            j("let a = x.ex", "p();\n"),
            j("let a = <f6", "4>::sin(x);\n"),
        ];
        for (const src of plants) {
            expect(rules("crates/sim/src/step.rs", src), src).toContain("float-method");
        }
    });

    it("leaves the float functions alone in math.rs and integer helpers everywhere", () => {
        expect(
            rules("crates/sim/src/math.rs", j("pub fn s(x: f64) -> f64 { x.si", "n() }\n")),
        ).toEqual([]);
        const src = "let n = len.min(cap).max(1);\nlet v = x.sqrt().abs();\nfn sine() {}\n";
        expect(rules("crates/sim/src/step.rs", src)).toEqual([]);
        const integers = [
            "let n = len.clamp(0, 9);\n",
            "let s = delta.signum();\n",
            "let r = step.rem_euclid(60);\n",
            "let q = step.div_euclid(60);\n",
        ];
        for (const line of integers) {
            expect(rules("crates/sim/src/step.rs", line), line).toEqual([]);
        }
    });

    it("leaves names that only share a prefix with a banned word alone", () => {
        const sources = [
            "use std::hash::{Hash, Hasher};\n",
            "let mocked = 1;\nfn all() {}\n",
            "fn is_safe() -> bool { true }\nlet undo = 1;\n",
            "let a: u32 = 2;\nlet b: i32 = -2;\n",
            "let f3d = 0;\n",
        ];
        for (const src of sources) {
            expect(rules("crates/sim/src/step.rs", src), src).toEqual([]);
        }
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

describe("no RefCell, Rc or trait objects in sim and lumen (B3, monorepo.md Strictness)", () => {
    const plants = [
        j("use std::cell::Ref", "Cell;\n"),
        j("pub struct W {\n    pub cell: std::cell::Ref", "Cell<u32>,\n}\n"),
        j("use std::rc::R", "c;\n"),
        j("pub struct W {\n    pub shared: R", "c<u32>,\n}\n"),
        j("let w = R", "c::new(0);\n"),
        j("pub fn modes() -> Vec<Box<d", "yn Mode>> {\n    Vec::new()\n}\n"),
        j("pub fn run(p: &d", "yn FactProvider) {}\n"),
    ];

    it("rejects each in sim and lumen", () => {
        for (const path of ["crates/sim/src/step.rs", "crates/lumen/src/providers.rs"]) {
            for (const src of plants) {
                expect(rules(path, src), `${path}: ${src}`).toContain("disallowed-type");
            }
        }
    });

    it("leaves other crates alone", () => {
        for (const path of [
            "crates/render/src/glyphs.rs",
            "crates/engine/src/native.rs",
            "crates/script/src/interp.rs",
        ]) {
            for (const src of plants) {
                expect(rules(path, src), `${path}: ${src}`).toEqual([]);
            }
        }
    });

    it("leaves names that only share a prefix alone", () => {
        const src =
            "let dynamic = 1;\nfn rc_count() -> u32 { 0 }\nstruct Rcx;\nlet refcells = 2;\n";
        expect(rules("crates/sim/src/step.rs", src)).toEqual([]);
        expect(rules("crates/lumen/src/bot.rs", src)).toEqual([]);
    });
});

describe("render pipeline code and GL types (monorepo.md import rules, REN-1)", () => {
    const plants = [
        j("use web_sys::WebGl2", "RenderingContext;\n"),
        j("use web_sys::{WebGl", "Buffer, WebGl", "Program};\n"),
        j("pub fn draw(gl: &web_sys::WebGl2", "RenderingContext) {}\n"),
        j("use glo", "w::HasContext;\n"),
    ];

    it("rejects GL types in render outside webgl2.rs", () => {
        for (const path of [
            "crates/render/src/ink2d.rs",
            "crates/render/src/toon3d.rs",
            "crates/render/src/frame.rs",
        ]) {
            for (const src of plants) {
                expect(rules(path, src), `${path}: ${src}`).toContain("import-boundary");
            }
        }
    });

    it("allows GL types in webgl2.rs", () => {
        for (const src of plants) {
            expect(rules("crates/render/src/webgl2.rs", src), src).toEqual([]);
        }
    });
});

describe("the renderer never imports brand (monorepo.md import rules)", () => {
    const plants = [
        j('const FONT: &[u8] = include_bytes!("../../../packages/', 'brand/fonts/app.woff2");\n'),
        j('const TOKENS: &str = include_str!("../../../packages/', 'brand/src/tokens.json");\n'),
    ];

    it("rejects brand assets in render", () => {
        for (const src of plants) {
            expect(rules("crates/render/src/glyphs.rs", src), src).toContain("import-boundary");
        }
    });

    it("allows the game font set from catalog", () => {
        const src = 'const FONT: &[u8] = include_bytes!("../../../catalog/fonts/game.woff2");\n';
        expect(rules("crates/render/src/glyphs.rs", src)).toEqual([]);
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
        ["apps/server/src/index.ts", j("const pg = require(", '"pg"', ");\n")],
        ["apps/server/src/index.ts", j("import ", '"pg"', ";\n")],
        ["apps/server/src/index.ts", j("export * from ", '"pg"', ";\n")],
        ["packages/agents/src/index.ts", imp("{ pgTable }", "drizzle-orm/pg-core")],
        ["packages/client/src/index.ts", imp("type { Message }", "@anthropic-ai/sdk/resources")],
        ["packages/agents/src/index.ts", imp("OpenAI", "openai")],
        ["packages/agents/src/index.ts", imp("{ GoogleGenAI }", "@google/genai")],
        ["packages/client/src/index.ts", imp("sim", "./sim.wasm")],
        ["apps/server/src/index.ts", imp("review", "../wasm/review.wasm")],
        ["packages/agents/src/index.ts", imp("{ start }", "@wishbox/server")],
        ["apps/web/src/index.ts", imp("{ api }", "@wishbox/server")],
        ["packages/client/src/index.ts", imp("{ routes }", "@wishbox/admin/routes")],
        ["harness/sessions/driver.ts", imp("{ page }", "@wishbox/web")],
        ["apps/live/src/index.ts", imp("{ runTurn }", "@wishbox/agents")],
        ["apps/live/src/index.ts", imp("{ tokens }", "@wishbox/ui")],
        ["apps/live/src/index.ts", imp("{ schema }", "@wishbox/db/schema")],
        ["packages/agents/src/index.ts", imp("{ jobs }", "../../db/src/jobs.ts")],
        ["apps/server/src/index.ts", imp("{ drizzle }", "drizzle-kit")],
        [
            "apps/server/src/index.ts",
            j("export const t = `${String(await import(", '"pg"', "))}`;\n"),
        ],
        [
            "apps/server/src/index.ts",
            j('const r = /from "/;\nconst h = 4 / 2 / 1;\n', imp("pg", "pg")),
        ],
        [
            "apps/server/src/index.ts",
            j("export const m = await WebAssembly.", "compileStreaming(fetch(url));\n"),
        ],
        ["apps/server/src/index.ts", j("export const m = await WebAssembly .", "compile(b);\n")],
        ["apps/server/src/index.ts", j("export const m = await WebAssembly. ", "compile(b);\n")],
        ["apps/server/src/index.ts", j("export const a = 1;\nimport ", '"pg"', ";\n")],
        ["apps/server/src/a.ts", imp("{ plan }", "../../../spikes")],
        ["packages/agents/src/index.ts", imp("{ model }", "../../../harness/sessions/faults")],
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
        ["packages/engine/src/index.ts", imp("sim", "./sim.wasm")],
        ["apps/live/src/index.ts", j(imp("sim", "./sim.wasm"), imp("{ ops }", "@wishbox/spec"))],
        [
            "apps/web/src/index.ts",
            j(imp("{ session }", "@wishbox/client"), imp("{ Button }", "@wishbox/ui")),
        ],
        [
            "apps/server/src/index.ts",
            j(imp("{ runTurn }", "@wishbox/agents"), imp("{ db }", "@wishbox/db")),
        ],
        ["packages/ui/src/index.ts", imp("{ mark }", "@wishbox/brand")],
        ["packages/db/src/schema.ts", imp("{ pgTable }", "drizzle-orm/pg-core")],
        ["packages/images/src/index.ts", imp("OpenAI", "openai")],
        ["packages/agents/src/index.ts", imp("{ prompt }", "./prompts.ts")],
        ["harness/sessions/faults/drop.ts", imp("{ model }", "./model.ts")],
        ["spikes/P0-8/run.ts", imp("{ plan }", "./plan.ts")],
        ["tools/codegen/run.ts", imp("{ layout }", "../apps/layout.ts")],
        [
            "apps/server/src/index.ts",
            j(
                "export const s: string = \"import pg from 'pg'\";\n",
                '// import { drizzle } from "drizzle-orm";\n',
                "export const t = `from ",
                '"pg"`;\n',
            ),
        ],
    ];

    it("allows each import inside its allowed package", () => {
        for (const [path, src] of allowed) {
            expect(rules(path, src), `${path}: ${src}`).toEqual([]);
        }
    });
});

describe("mocking libraries in manifests and loaders (section 6.1)", () => {
    it("rejects a mocking library as a dependency", () => {
        const plants: [string, string][] = [
            [
                "packages/db/package.json",
                j('{\n    "devDependencies": {\n        "si', 'non": "21.0.0"\n    }\n}\n'),
            ],
            ["apps/web/package.json", j('{ "devDependencies": { "m', 'sw": "2.0.0" } }\n')],
            [
                "packages/client/package.json",
                j('{ "dependencies": { "jest-', 'mock": "30.0.0" } }\n'),
            ],
            ["crates/sim/Cargo.toml", j("[dev-dependencies]\nmock", 'all = "0.13"\n')],
            ["Cargo.toml", j("[workspace.dependencies]\nmock", 'all = { version = "0.13" }\n')],
            ["packages/client/tests/f.test.ts", j("vi.do", 'Mock("x");\n')],
            ["packages/client/tests/g.test.ts", j("jest.do", 'Mock("x");\n')],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), `${path}: ${src}`).toContain("mocking");
        }
    });

    it("rejects a mocking library inherited from the workspace", () => {
        const src = j("[dev-dependencies]\nmock", "all.workspace = true\n");
        expect(rules("crates/sim/Cargo.toml", src)).toContain("mocking");
    });

    it("accepts the real test tools", () => {
        const pkg = '{ "devDependencies": { "vitest": "5.1.2", "@playwright/test": "1.60.0" } }\n';
        expect(rules("packages/db/package.json", pkg)).toEqual([]);
        const crate = '[dev-dependencies]\nproptest = "1.7"\n\n[lints]\nworkspace = true\n';
        expect(rules("crates/sim/Cargo.toml", crate)).toEqual([]);
        expect(rules("packages/client/tests/h.test.ts", "const f = vi.fn();\n")).toEqual([]);
    });
});

describe("what the scan reads as code (strings, comments, templates and regular expressions)", () => {
    const A = j("an", "y");
    const H = j("Hash", "Map");
    const ts = "apps/server/src/index.ts";
    const rs = "crates/sim/src/step.rs";

    it("skips TypeScript strings, comments and template text", () => {
        const sources = [
            'const s = "a \\" : ' + A + '";\n',
            "const s = 'it\\'s : " + A + "';\n",
            "/* x: " + A + " */\n// y as " + A + "\n",
            "/* never closed: " + A + "\n",
            "const t = `x: " + A + " ${n} as " + A + "`;\n",
            "const t = `a ${`b: " + A + " ${c}`} d: " + A + "`;\n",
            "const t = `a ${ { k: 1 }.k } b: " + A + "`;\n",
        ];
        for (const src of sources) {
            expect(rules(ts, src), src).toEqual([]);
        }
    });

    it("reads the code after a string, comment or template, and inside a template's expressions", () => {
        const sources = [
            'const s = "\\\\"; const v: ' + A + " = 1;\n",
            "const s = 'x\\\\'; const v: " + A + " = 1;\n",
            'const s = "open\nexport const v: ' + A + " = 1;\n",
            "/* c */ export const v: " + A + " = 1;\n",
            "const t = `a ${(x as " + A + ")} b`;\n",
            "const t = `a ${ { k: 1 }.k } b`;\nexport const v: " + A + " = 1;\n",
            "const t = `a ${`b ${c}`} d`; export const v: " + A + " = 1;\n",
        ];
        for (const src of sources) {
            expect(rules(ts, src), src).toContain("any");
        }
    });

    it("skips a regular expression after an operator, a keyword or the start of the file", () => {
        const re = "/: " + A + "/";
        const sources = [
            re + ".test(s);\n",
            ...["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%"]
                .concat(["<", ">", "~", "^"])
                .map((c) => "f(a " + c + " " + re + ");\n"),
            ...[
                "return",
                "typeof",
                "case",
                "do",
                "else",
                "in",
                "of",
                "new",
                "delete",
                "void",
                "throw",
                "instanceof",
                "yield",
                "await",
            ].map((keyword) => "x = " + keyword + " " + re + ";\n"),
            "const r = /[/]: " + A + "/;\n",
            "const r = /\\/: " + A + "/;\n",
        ];
        for (const src of sources) {
            expect(rules(ts, src), src).toEqual([]);
        }
    });

    it("reads a slash after a value as division", () => {
        const sources = [
            "return total / count + (y as " + A + ") / 2;\n",
            "const h = (a + b) / 2; const v: " + A + " = 1 / 2;\n",
            "const h = xs[0] / 2; const v: " + A + " = 1 / 2;\n",
            "const h = 4 / 2; const v: " + A + " = 1 / 2;\n",
            "const h = done$ / 2; const v: " + A + " = 1 / 2;\n",
        ];
        for (const src of sources) {
            expect(rules(ts, src), src).toContain("any");
        }
    });

    it("keeps line numbers through multi-line strings, templates and comments", () => {
        const src = "const t = `a\nb`;\n/* c\nd */\nexport const v: " + A + " = 1;\n";
        expect(scanFile(ts, src, []).map((v) => v.line)).toEqual([5]);
    });

    it("skips Rust comments, strings, byte strings, raw strings and char literals", () => {
        const sources = [
            "// " + H + "\n",
            "/* " + H + " /* nested */ " + H + " */\n",
            "/* never closed " + H + "\n",
            'const S: &str = "' + H + ' \\" ' + H + '";\n',
            'const B: &[u8] = b"' + H + '";\n',
            'const R: &str = r##"' + H + ' "# ' + H + '"##;\n',
            'const R: &[u8] = br"' + H + '";\n',
            "const C: char = '\"';\n",
        ];
        for (const src of sources) {
            expect(rules(rs, src), src).toEqual([]);
        }
    });

    it("reads Rust code after strings, char literals, lifetimes and nested comments", () => {
        const sources = [
            "const C: char = '\"'; let m: " + H + "<u8, u8>;\n",
            "let q = '\\''; let m: " + H + "<u8, u8>;\n",
            "let e = '\\u{1F600}'; let x = '\\x41'; let m: " + H + "<u8, u8>;\n",
            "fn f<'a>(x: &'a " + H + "<u8, u8>) {}\n",
            'let r = r#"a"#; let m: ' + H + "<u8, u8>;\n",
            'let s = "a\\\\"; let m: ' + H + "<u8, u8>;\n",
            'let n = bar"x"; let m: ' + H + "<u8, u8>;\n",
        ];
        for (const src of sources) {
            expect(rules(rs, src), src).toContain("disallowed-type");
        }
        const nested = "/* a /* b */ " + H + " */ let m: " + H + "<u8, u8>;\n";
        expect(scanFile(rs, nested, []).map((v) => v.rule)).toEqual(["disallowed-type"]);
        const lines = 'let s = "a\nb";\n/* c\nd */\nlet m: ' + H + "<u8, u8>;\n";
        expect(scanFile(rs, lines, []).map((v) => v.line)).toEqual([5]);
    });

    it("skips the text of plain strings and a comment that opens with a slash", () => {
        for (const src of [
            'const s = "v: ' + A + '";\n',
            "const s = 'v: " + A + "';\n",
            "/*/ v: " + A + " */\n",
        ]) {
            expect(rules(ts, src), src).toEqual([]);
        }
    });

    it("reads the code on the lines after a line comment and right after a block comment", () => {
        expect(rules(ts, "// c\nexport const v: " + A + " = 1;\n")).toContain("any");
        expect(rules(rs, "// c\nlet m: " + H + "<u8, u8>;\n")).toContain("disallowed-type");
        expect(rules(rs, "let m = /* c */" + H + "::new();\n")).toContain("disallowed-type");
    });

    it("reports the line of a violation after many strings, comments, templates and regular expressions", () => {
        const script = [
            'const s = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]; // a trailing comment',
            "const q = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']; /* a block comment */",
            "const r = [/a/, /b/, /c/, /d/, /e/, /f/, /g/, /h/, /i/, /j/];",
            "const t = [`a`, `b`, `c${x}`, `d${y}`, `e${{ k: 1 }.k}`, `f${`g${z}`}`];",
            "f(v as " + A + ");",
            "",
            "export {};",
            "",
        ].join("\n");
        expect(scanFile(ts, script, []).map((v) => v.line)).toEqual([5]);
        const rust = [
            'let s = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]; // a trailing comment',
            "let c = ['a', 'b', 'c', 'd', 'e', '\\x41', '\\u{1F600}', '\\'', 'x', 'y'];",
            'let r = [r"a", r#"b"#, b"c", br"d", r"e", r"f", r"g", r"h", r"i", r"j"];',
            "/* a /* b */ c */ /* d */ /* e */ /* f */ /* g */ /* h */ let n = 1;",
            H + "::new();",
            "",
            "let z = 1;",
            "",
        ].join("\n");
        expect(scanFile(rs, rust, []).map((v) => v.line)).toEqual([5]);
    });
});

describe("import forms the scan reads", () => {
    it("reads imports without spaces, after other lines and with spaces before the parenthesis", () => {
        const plants = [
            j("import{ drizzle }from", '"drizzle-orm";\n'),
            j("import", '"pg";\n'),
            j("export const a = 1;\n", "import pg from ", '"pg";\n'),
            j("const pg = await import ( ", '"pg"', " );\n"),
            j("const pg = require ( ", '"pg"', " );\n"),
            j("const pg = await import(", "`pg`", ");\n"),
        ];
        for (const src of plants) {
            expect(rules("apps/server/src/index.ts", src), src).toContain("import-boundary");
        }
    });

    it("leaves a computed import and a method named import alone", () => {
        const sources = [
            j("const m = await import(", "`./locale/${lang}.ts`", ");\n"),
            j("const r = loader.import(", '"pg"', ");\n"),
            j("const r = loader.require(", '"pg"', ");\n"),
            j("const r = reimport(", '"pg"', ");\n"),
        ];
        for (const src of sources) {
            expect(rules("apps/server/src/index.ts", src), src).toEqual([]);
        }
    });

    it("rejects a relative import into a package whose name shares a first letter", () => {
        const src = imp("{ tokens }", "../../art/src/index.ts");
        expect(rules("packages/agents/src/index.ts", src)).toContain("import-boundary");
    });
});

describe("violation reports", () => {
    it("explains every rule it reports", () => {
        const plants: [string, string][] = [
            ["crates/sim/src/step.rs", j("#[al", "low(dead_code)]\n")],
            ["crates/sim/src/step.rs", j("let m: Hash", "Map<u8, u8>;\n")],
            ["crates/sim/src/step.rs", j("let a = f6", "4::sin(x);\n")],
            ["crates/sim/src/step.rs", j("pub struct S(f3", "2);\n")],
            ["crates/sim/src/step.rs", j("un", "safe { x() }\n")],
            ["crates/sim/tests/a.rs", j("use mock", "all::automock;\n")],
            ["apps/server/src/index.ts", j("// eslint-", "disable\n")],
            ["apps/server/src/index.ts", j("export const v: ", "any = 1;\n")],
            ["apps/server/src/index.ts", j("vi.", 'mock("x");\n')],
            ["apps/server/src/index.ts", imp("sinon", j("si", "non"))],
            ["apps/server/src/index.ts", j("WebAssembly.", "compile(b);\n")],
            ["apps/server/src/index.ts", imp("pg", "pg")],
            ["packages/db/package.json", j('{ "devDependencies": { "si', 'non": "21.0.0" } }\n')],
            ["crates/sim/Cargo.toml", j("[dev-dependencies]\nmock", 'all = "0.13"\n')],
            [j("notes/ghos", "ties.txt"), "plain\n"],
            ["apps/web/src/index.ts", j('export const n = "ghos', 'ties";\n')],
            ["crates/sim/src/step.rs", j("#[rust", "fmt::skip]\nfn t() {}\n")],
            ["packages/client/src/index.ts", j("// pretti", "er-ignore\nexport const a = 1;\n")],
            [".cargo/config.toml", j('[build]\nrustflags = ["-', 'A", "dead_code"]\n')],
        ];
        for (const [path, src] of plants) {
            const found = scanFile(path, src, []);
            expect(found.length, `${path}: ${src}`).toBeGreaterThan(0);
            for (const v of found) {
                expect(v.message.length, `${path}: ${v.rule}`).toBeGreaterThan(10);
            }
        }
        const [boundary] = scanFile("apps/server/src/index.ts", imp("pg", "pg"), []);
        expect(boundary?.message).toContain("pg");
    });

    it("reports every violation in a file, in line order", () => {
        const src = j(
            "use std::collections::Hash",
            "Map;\n",
            "\n",
            "#[al",
            "low(dead_code)]\n",
            "fn a() -> f64 { f6",
            "4::sin(1.0) }\n",
        );
        const found = scanFile("crates/sim/src/step.rs", src, []);
        expect(found.map((v) => [v.line, v.rule])).toEqual([
            [1, "disallowed-type"],
            [3, "suppression"],
            [4, "float-method"],
        ]);
        for (const v of found) {
            expect(v.path).toBe("crates/sim/src/step.rs");
            expect(v.message.length).toBeGreaterThan(0);
        }
    });

    it("exempts only the exact path and lint of an exception", () => {
        const plant = j("un", "safe { core::ptr::null::<u8>().read() };\n");
        const unrelated: Exception = { ...abiException, lint: "suppression" };
        expect(rules("crates/engine/src/abi.rs", plant, [unrelated])).toEqual(["unsafe_code"]);
        expect(rules("crates/engine/src/abi_more.rs", plant, [abiException])).toEqual([
            "unsafe_code",
        ]);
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
        expect(rules(".docs/design/engine.md", j("The GHOS", "TIES engine\n"))).toEqual([]);
        expect(rules(j(".docs/design/ghos", "ties-engine.md"), "notes\n")).toEqual([]);
        expect(rules(".docs/designs/notes.md", "notes\n")).toEqual([]);
        expect(rules(j(".docs/designs/ghos", "ties.md"), "notes\n")).toContain("legacy-name");
    });
});

describe("files a build branch may not change (section 7.1, monorepo.md Rules)", () => {
    it("lists the tests and founder-owned data files in a change", () => {
        const changed = [
            "budgets.toml",
            "tools/guard/exceptions.toml",
            "harness/invariants.toml",
            "harness/corpus/known-failures.toml",
            "harness/cassettes/turns/abc.json",
            "crates/sim/tests/step.rs",
            "packages/db/tests/jobs.test.ts",
            "apps/web/src/stage.spec.tsx",
            "packages/client/src/session.test.mts",
            "crates/sim/src/step.rs",
            "packages/db/src/jobs.ts",
            "docs/budgets.toml.md",
            "harness/corpusx/a.json",
        ];
        expect(protectedChanges(changed)).toEqual([
            "budgets.toml",
            "tools/guard/exceptions.toml",
            "harness/invariants.toml",
            "harness/corpus/known-failures.toml",
            "harness/cassettes/turns/abc.json",
            "crates/sim/tests/step.rs",
            "packages/db/tests/jobs.test.ts",
            "apps/web/src/stage.spec.tsx",
            "packages/client/src/session.test.mts",
        ]);
        expect(protectedChanges([])).toEqual([]);
    });

    // Snapshots are test expectations, the planted-bug crate's sources and its script are the A8
    // and ABI-15 test assets, and a .tsx entry file is an interface entry file like index.ts. The
    // crate's Cargo.toml is a manifest, outside the freeze (CLAUDE.md).
    it("lists snapshots, the planted-bug assets and .tsx entry files", () => {
        const changed = [
            "packages/client/src/__snapshots__/session.test.ts.snap",
            "apps/web/src/__snapshots__/stage.spec.tsx.snap",
            "crates/sim/src/snapshots/sim__step__steps.snap",
            "tools/guard/plants/plant.sh",
            "tools/guard/plants/src/lib.rs",
            "packages/ui/src/index.tsx",
        ];
        expect(protectedChanges(changed)).toEqual(changed);
        expect(protectedChanges([...changed, "tools/guard/plants/Cargo.toml"])).toEqual(changed);
        expect(protectedChanges(["packages/ui/src/button.tsx", "tools/guard/src/scan.ts"])).toEqual(
            [],
        );
    });

    it("lists every protected path in a change", () => {
        const changed = [
            "budgets.toml",
            "tools/guard/exceptions.toml",
            "harness/corpus/known-failures.toml",
            "harness/cassettes/turns/abc.json",
            "crates/sim/tests/step.rs",
            "packages/db/tests/jobs.test.ts",
            "harness/invariants.toml",
            "apps/web/src/stage.spec.tsx",
            "crates/sim/src/lib.rs",
            "packages/db/src/index.ts",
            "crates/sim/public-api.txt",
            "packages/engine/etc/engine.api.md",
            "crates/sim/src/step.rs",
            "crates/sim/src/math.rs",
            "packages/db/src/jobs.ts",
            "apps/server/src/index.ts",
            "tools/guard/src/index.ts",
        ];
        expect([...protectedChanges(changed)].sort()).toEqual(
            [
                "apps/web/src/stage.spec.tsx",
                "budgets.toml",
                "crates/sim/public-api.txt",
                "crates/sim/src/lib.rs",
                "crates/sim/tests/step.rs",
                "harness/cassettes/turns/abc.json",
                "harness/corpus/known-failures.toml",
                "harness/invariants.toml",
                "packages/db/src/index.ts",
                "packages/db/tests/jobs.test.ts",
                "packages/engine/etc/engine.api.md",
                "tools/guard/exceptions.toml",
            ].sort(),
        );
    });

    it("matches the protected paths exactly, from the repo root", () => {
        const protectedPaths = [
            "tests/smoke.rs",
            "harness/corpus/a.json",
            "packages/db/src/jobs.spec.cts",
            "apps/web/src/stage.test.jsx",
            "packages/db/src/jobs.test.mjs",
        ];
        expect(protectedChanges(protectedPaths)).toEqual(protectedPaths);
        const lookalikes = [
            "infra/budgets.toml",
            "budgets.toml.bak",
            "budgetsxtoml",
            "vendor/tools/guard/exceptions.toml",
            "tools/guard/exceptions.toml.orig",
            "docs/harness/invariants.toml",
            "harness/invariants.toml.bak",
            "docs/harness/corpus/a.json",
            "docs/harness/cassettes/a.json",
            "harness/cassettes.md",
            "crates/sim/src/contests/a.rs",
            "crates/sim/testsuite/a.rs",
            "packages/db/src/latest.ts",
            "packages/db/src/jobs.tests.ts",
            "packages/db/src/jobs.test.ts.snap",
            "vendor/crates/sim/src/lib.rs",
            "crates/sim/src/lib.rs.orig",
            "crates/sim/src/math/lib.rs",
            "crates/sim/extra/src/lib.rs",
            "vendor/packages/db/src/index.ts",
            "packages/db/src/index.tsx",
            "packages/db/src/feature/index.ts",
            "vendor/crates/sim/public-api.txt",
            "crates/sim/public-api.txt.bak",
            "crates/sim/docs/public-api.txt",
            "vendor/packages/engine/etc/engine.api.md",
            "packages/engine/etc/engine.api.mdx",
            "packages/engine/etc/old/engine.api.md",
        ];
        expect(protectedChanges(lookalikes)).toEqual([]);
    });

    // The tests agent writes the harness oracles (7.1 step 2); monorepo.md keeps them in
    // harness/sessions beside the driver, which the build agent writes.
    it("lists the harness oracles but not the driver, faults or shrinker beside them", () => {
        const oracles = [
            "harness/sessions/src/oracles.ts",
            "harness/sessions/oracles.ts",
            "harness/sessions/src/oracles/o3.ts",
            "harness/sessions/oracles/o12.ts",
        ];
        expect(protectedChanges(oracles)).toEqual(oracles);
        const beside = [
            "harness/sessions/src/driver.ts",
            "harness/sessions/src/shrinker.ts",
            "harness/sessions/src/index.ts",
            "harness/sessions/faults/proxy.ts",
            "harness/sessions/package.json",
            "docs/harness/sessions/src/oracles.ts",
            "vendor/harness/sessions/oracles.ts",
            "harness/sessionsx/src/oracles.ts",
            "harness/sessions/oracles.ts.orig",
            "harness/sessions/src/oracles.tsx",
            "harness/sessions/src/oracles.ts.bak",
        ];
        expect(protectedChanges(beside)).toEqual([]);
    });

    // harness/suites.toml is the one list of what CI and the hook run (6.10), so a build branch
    // that edits it can drop or weaken the checks its own code is held to.
    it("lists harness/suites.toml, the one list of what CI and the hook run", () => {
        expect(protectedChanges(["harness/suites.toml", "crates/sim/src/step.rs"])).toEqual([
            "harness/suites.toml",
        ]);
        const lookalikes = [
            "harness/suites.toml.bak",
            "harness/suites.md",
            "docs/harness/suites.toml",
            "vendor/harness/suites.toml",
            "harness/flows/suites.toml",
        ];
        expect(protectedChanges(lookalikes)).toEqual([]);
    });

    // Step 3 doesn't freeze the manifests: a build agent adds crates and dependencies, which the
    // founder approves through CODEOWNERS (7.2), and the guard's scan checks their lint tables.
    it("leaves the Cargo and package manifests to founder review, outside the freeze", () => {
        const manifests = [
            "Cargo.toml",
            "Cargo.lock",
            "crates/sim/Cargo.toml",
            "crates/engine/Cargo.toml",
            "tools/guard/plants/Cargo.toml",
            "package.json",
            "packages/engine/package.json",
            "apps/web/package.json",
            "pnpm-lock.yaml",
        ];
        expect(protectedChanges(manifests)).toEqual([]);
    });
});

describe("inline Rust tests are protected like tests folders (section 7.1 step 3)", () => {
    const module = [
        "#[cfg(test)]",
        "mod tests {",
        "    use super::*;",
        "",
        "    #[test]",
        "    fn steps() {",
        "        assert_eq!(step(1), 2);",
        "    }",
        "}",
    ].join("\n");

    it("finds a test module and nothing around it", () => {
        const src = `pub fn step(x: u32) -> u32 {\n    x + 1\n}\n\n${module}\n\nfn after() {}\n`;
        expect(inlineTests(src)).toBe(module);
    });

    it("finds a test item that ends with a semicolon", () => {
        const src = "#[cfg(test)]\nuse crate::fixtures::world;\nfn after() {}\n";
        expect(inlineTests(src)).toBe("#[cfg(test)]\nuse crate::fixtures::world;");
    });

    it("finds every test item in a file", () => {
        const helper = "#[cfg(test)]\nfn helper() -> u32 {\n    1\n}";
        const src = `${helper}\n\npub fn step() {}\n\n${module}\n`;
        expect(inlineTests(src)).toBe(`${helper}\n${module}`);
    });

    it("reads an attribute at the end of a file with no item after it", () => {
        expect(inlineTests("pub fn a() {}\n#[cfg(test)]")).toBe("#[cfg(test)]");
        expect(inlineTests("pub fn a() {}\n#[cfg(test)]\n")).toBe("#[cfg(test)]\n");
    });

    it("reads the cfg(test) attribute in any spacing and inside all or any", () => {
        for (const attribute of [
            "#[cfg(test)]",
            "# [ cfg ( test ) ]",
            '#[cfg(all(test, feature = "slow"))]',
            "#[cfg(any(test, fuzzing))]",
        ]) {
            const src = `pub fn a() {}\n${attribute}\nmod tests {\n    fn t() {}\n}\nfn b() {}\n`;
            expect(inlineTests(src), attribute).toBe(`${attribute}\nmod tests {\n    fn t() {}\n}`);
        }
    });

    it("keeps nested blocks and braces in strings, chars and comments inside the module", () => {
        const tricky = [
            "#[cfg(test)]",
            "mod tests {",
            "    fn t() {",
            '        let s = "}}";',
            "        let c = '}';",
            "        // }",
            "        /* } */",
            "        if s.is_empty() { panic_free(); }",
            "    }",
            "}",
        ].join("\n");
        expect(inlineTests(`${tricky}\nfn after() {}\n`)).toBe(tricky);
    });

    it("leaves code alone that only mentions test in a comment, a string or another cfg", () => {
        for (const src of [
            "// #[cfg(test)]\nfn a() {}\n",
            'const S: &str = "#[cfg(test)] mod t {}";\n',
            '#[cfg(feature = "testing")]\nmod slow {\n    fn a() {}\n}\n',
            "#[cfg(tests)]\nmod a {}\n",
            "pub fn step() {}\n",
            "",
        ]) {
            expect(inlineTests(src), src).toBe("");
        }
    });

    it("finds a bare #[test] item and a test module that has no cfg(test)", () => {
        const bare = "#[test]\nfn steps() {\n    assert_eq!(1 + 1, 2);\n}";
        expect(inlineTests(`pub fn a() {}\n\n${bare}\n\nfn after() {}\n`)).toContain(bare);
        const unconfigured = module.replace("#[cfg(test)]\n", "");
        const found = inlineTests(`pub fn a() {}\n\n${unconfigured}\n\nfn after() {}\n`);
        expect(found).toContain("fn steps()");
        expect(found).toContain("assert_eq!(step(1), 2);");
        expect(found).not.toContain("fn after");
    });

    it("reads to the end of a file whose test module never closes", () => {
        const src = "pub fn a() {}\n#[cfg(test)]\nmod tests {\n    fn t() {\n";
        expect(inlineTests(src)).toBe("#[cfg(test)]\nmod tests {\n    fn t() {\n");
    });
});

describe("the repo as committed", () => {
    // A mutation run skips this whole-repo scan: it covers nearly every mutant and takes over 30 s
    // once instrumented, so per-test runs would rerun it for each one. The focused tests above
    // are what kill mutants then (decided 2026-12-28).
    it("passes the guard", async (context) => {
        context.skip(process.env["WISHBOX_MUTATION"] === "1");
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

    it("scans the tracked and untracked files of a tree, skipping ignored and binary files", async () => {
        const dir = scratch({
            ".gitignore": "ignored/\n",
            "packages/db/src/index.ts": j("export const c: ", "any = 1;\n"),
            "crates/sim/src/a.bin": j("Hash", "Map\u0000\n"),
        });
        mkdirSync(join(dir, "ignored"), { recursive: true });
        writeFileSync(join(dir, "ignored/x.rs"), j("use std::collections::Hash", "Map;\n"));
        writeFileSync(join(dir, "loose.rs"), j("use std::collections::Hash", "Set;\n"));
        expect(listFiles(dir)).toEqual([
            ".gitignore",
            "crates/sim/src/a.bin",
            "loose.rs",
            "packages/db/src/index.ts",
            "tools/guard/exceptions.toml",
        ]);
        rmSync(join(dir, "crates/sim/src/a.bin"));
        const found = await scanRepo(dir);
        expect(found.map((v) => [v.path, v.rule])).toEqual([
            ["loose.rs", "disallowed-type"],
            ["packages/db/src/index.ts", "any"],
        ]);
    });

    it("scans the staged content, not the working copy, and skips binary files", () => {
        const dir = scratch({
            "crates/sim/src/step.rs": j("use std::collections::Hash", "Map;\n"),
            "crates/sim/src/blob.bin": j("Hash", "Map\u0000\n"),
        });
        writeFileSync(join(dir, "crates/sim/src/step.rs"), "use std::collections::BTreeMap;\n");
        writeFileSync(join(dir, "crates/sim/src/later.rs"), j("Hash", "Set\n"));
        const found = scanStaged(dir);
        expect(found.map((v) => [v.path, v.rule])).toEqual([
            ["crates/sim/src/step.rs", "disallowed-type"],
        ]);
    });

    it("reads the exceptions from the tree and honours them in both scans", async () => {
        const toml = j(
            '[[exception]]\npath = "crates/engine/src/abi.rs"\nlint = "unsafe_code"\n',
            'reason = "the audited ABI module"\napprover = "Naib"\n',
        );
        const dir = scratch({
            "tools/guard/exceptions.toml": toml,
            "crates/engine/src/abi.rs": j("pub fn r(p: *const u8) -> u8 { un", "safe { *p } }\n"),
        });
        expect(readExceptions(dir)).toEqual([abiException]);
        expect(await scanRepo(dir)).toEqual([]);
        expect(scanStaged(dir)).toEqual([]);
        rmSync(join(dir, "tools/guard/exceptions.toml"));
        expect(readExceptions(dir)).toEqual([]);
        expect(() => parseExceptions('exception = "x"\n')).toThrow(/exceptions\.toml/);
    });

    it("passes a clean tree", () => {
        const dir = scratch({ "packages/db/src/index.ts": "export const c: number = 1;\n" });
        expect(run(dir, ["--staged"]).status).toBe(0);
        expect(run(dir, ["--all"]).status).toBe(0);
    });

    function commit(dir: string, files: Record<string, string>, message: string): string {
        for (const [path, content] of Object.entries(files)) {
            mkdirSync(dirname(join(dir, path)), { recursive: true });
            writeFileSync(join(dir, path), content);
        }
        execFileSync("git", ["add", "-A"], { cwd: dir });
        execFileSync(
            "git",
            ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", message],
            { cwd: dir },
        );
        return execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
    }

    it("fails when a build branch changes a test or a founder-owned file after the test commit", () => {
        for (const path of [
            "packages/db/tests/jobs.test.ts",
            "budgets.toml",
            "harness/corpus/known-failures.toml",
        ]) {
            const dir = scratch({ "budgets.toml": "[size]\n", "packages/db/src/jobs.ts": "" });
            const tests = commit(
                dir,
                { "packages/db/tests/jobs.test.ts": 'it("runs", () => {});\n' },
                "tests",
            );
            commit(dir, { [path]: "# changed\n" }, "build");
            const { status, out } = run(dir, ["--protected", tests]);
            expect(status, path).toBe(1);
            expect(out, path).toContain(path);
        }
    });

    it("fails when a build branch moves or deletes a test after the test commit", () => {
        const moves: [string, string[]][] = [
            [
                "crates/sim/tests/step.rs",
                ["mv", "crates/sim/tests/step.rs", "crates/sim/src/old.rs"],
            ],
            [
                "packages/db/tests/jobs.test.ts",
                ["mv", "packages/db/tests/jobs.test.ts", "packages/db/src/jobs-check.ts"],
            ],
            ["crates/sim/tests/step.rs", ["rm", "-q", "crates/sim/tests/step.rs"]],
        ];
        for (const [path, args] of moves) {
            const dir = scratch({
                "budgets.toml": "[size]\n",
                "crates/sim/src/step.rs": "pub fn step() {}\n",
                "packages/db/src/jobs.ts": "export const jobs: number = 1;\n",
            });
            const tests = commit(
                dir,
                {
                    "crates/sim/tests/step.rs": "#[test]\nfn steps() {\n    assert_eq!(1, 1);\n}\n",
                    "packages/db/tests/jobs.test.ts": 'it("runs", () => {});\n',
                },
                "tests",
            );
            execFileSync("git", args, { cwd: dir });
            commit(dir, {}, "build");
            const { status, out } = run(dir, ["--protected", tests]);
            expect(status, args.join(" ")).toBe(1);
            expect(out, args.join(" ")).toContain(path);
        }
    });

    it("passes a build branch that changes only implementation files", () => {
        const dir = scratch({ "budgets.toml": "[size]\n" });
        const tests = commit(
            dir,
            { "packages/db/tests/jobs.test.ts": 'it("runs", () => {});\n' },
            "tests",
        );
        commit(dir, { "packages/db/src/jobs.ts": "export const jobs: number = 1;\n" }, "build");
        expect(run(dir, ["--protected", tests]).status).toBe(0);
    });

    it("passes when nothing follows the given commit", () => {
        const dir = scratch({ "budgets.toml": "[size]\n" });
        const tests = commit(
            dir,
            { "packages/db/tests/jobs.test.ts": 'it("runs", () => {});\n' },
            "tests",
        );
        expect(run(dir, ["--protected", tests]).status).toBe(0);
    });

    it("fails a later change to a protected file whatever the commit message or trailers say", () => {
        for (const message of [
            "tests",
            "Update the tests\n\nWishbox-Agent: tests",
            "build\n\nWishbox-Agent: tests\nWishbox-Agent: build",
        ]) {
            const dir = scratch({ "budgets.toml": "[size]\n" });
            const tests = commit(
                dir,
                { "packages/db/tests/jobs.test.ts": 'it("runs", () => {});\n' },
                "tests",
            );
            commit(dir, { "packages/db/tests/jobs.test.ts": 'it("skips", () => {});\n' }, message);
            const { status, out } = run(dir, ["--protected", tests]);
            expect(status, message).toBe(1);
            expect(out, message).toContain("packages/db/tests/jobs.test.ts");
        }
    });

    it("checks every commit after the given one, not only the last", () => {
        const dir = scratch({ "budgets.toml": "[size]\n" });
        const tests = commit(
            dir,
            { "packages/db/tests/jobs.test.ts": 'it("runs", () => {});\n' },
            "tests",
        );
        commit(dir, { "budgets.toml": "[size]\nsim_wasm = 1\n" }, "build one");
        commit(dir, { "packages/db/src/jobs.ts": "export const jobs: number = 1;\n" }, "build two");
        const { status, out } = run(dir, ["--protected", tests]);
        expect(status).toBe(1);
        expect(out).toContain("budgets.toml");
        expect(out).not.toContain("packages/db/src/jobs.ts");
    });

    const inline = (body: string): string =>
        [
            "pub fn step(x: u32) -> u32 {",
            "    x + 1",
            "}",
            "",
            "#[cfg(test)]",
            "mod tests {",
            "    #[test]",
            "    fn steps() {",
            `        ${body}`,
            "    }",
            "}",
            "",
        ].join("\n");

    it("fails when a build commit changes, removes or moves the inline tests of a src file", () => {
        const path = "crates/sim/src/step.rs";
        // Each edit is the file's new text or the git command that removes or moves it.
        const edits: [string, string | string[]][] = [
            ["an edited test", inline("assert_eq!(1, 1);")],
            ["a removed test module", "pub fn step(x: u32) -> u32 {\n    x\n}\n"],
            ["a deleted file", ["rm", "-q", path]],
            ["a moved file", ["mv", path, "crates/sim/src/next.rs"]],
        ];
        for (const [name, edit] of edits) {
            const dir = scratch({ "budgets.toml": "[size]\n" });
            const tests = commit(dir, { [path]: inline("assert_eq!(step(1), 2);") }, "tests");
            if (typeof edit === "string") {
                writeFileSync(join(dir, path), edit);
            } else {
                execFileSync("git", edit, { cwd: dir });
            }
            commit(dir, {}, "build");
            const { status, out } = run(dir, ["--protected", tests]);
            expect(status, name).toBe(1);
            expect(out, name).toContain(path);
        }
    });

    it("passes a build commit that changes only the code around a src file's inline tests", () => {
        const path = "crates/sim/src/step.rs";
        const dir = scratch({ "budgets.toml": "[size]\n" });
        const tests = commit(dir, { [path]: inline("assert_eq!(step(1), 2);") }, "tests");
        const changed = inline("assert_eq!(step(1), 2);").replace("x + 1", "x.wrapping_add(1)");
        commit(dir, { [path]: `use core::num::Wrapping;\n\n${changed}` }, "build");
        expect(run(dir, ["--protected", tests]).status).toBe(0);
    });

    it("checks the invariant registry from the command line", () => {
        const registry = (test: string): string =>
            j(
                '[[invariant]]\nid = "X.1"\nstatement = "s"\nsource = "D8"\n',
                `test = "${test}"\nname = "holds"\n`,
            );
        const files = {
            "harness/corpus/known-failures.toml": "",
            "tools/x.test.ts": 'it("holds", () => {});\n',
        };
        const good = scratch({ ...files, "harness/invariants.toml": registry("tools/x.test.ts") });
        expect(run(good, ["--registry"]).status).toBe(0);
        const bad = scratch({ ...files, "harness/invariants.toml": registry("tools/y.test.ts") });
        const { status, out } = run(bad, ["--registry"]);
        expect(status).toBe(1);
        expect(out).toContain("X.1");
    });

    it("fails codegen drift on a hand edit and passes a fresh generation", () => {
        const generator = j(
            "const fs = require(",
            '"node:fs"',
            '); fs.writeFileSync(process.argv[1] + "/types.ts", "export type Id = string;\\n");',
        );
        const clean = scratch({ "packages/spec/types.ts": "export type Id = string;\n" });
        const command = [
            "--drift",
            "packages/spec",
            "--",
            process.execPath,
            "-e",
            generator,
            "{out}",
        ];
        expect(run(clean, command).status).toBe(0);
        const edited = scratch({ "packages/spec/types.ts": "export type Id = number;\n" });
        const { status, out } = run(edited, command);
        expect(status).toBe(1);
        expect(out).toContain("types.ts");
    });

    it("prints its usage and exits 2 on an unknown or incomplete command", () => {
        const dir = scratch({});
        for (const args of [
            [],
            ["--everything"],
            ["--staged", "extra"],
            ["--all", "extra"],
            ["--protected"],
            ["--protected", "HEAD", "HEAD"],
            ["--registry", "extra"],
            ["--known-failures"],
            ["--known-failures", "a.json", "b.json"],
            ["--coverage"],
            ["--drift"],
            ["--drift", "packages/spec"],
            ["--drift", "packages/spec", "--"],
            ["--drift", "packages/spec", "true"],
        ]) {
            const { status, out } = run(dir, args);
            expect(status, args.join(" ")).toBe(2);
            expect(out, args.join(" ")).toContain("usage");
        }
    });

    it("describes the protected-file check without commit trailers (section 7.1 step 3)", () => {
        const { out } = run(scratch({}), []);
        expect(out).toContain("--protected <base>");
        expect(out).not.toMatch(/trailer|Wishbox-Agent/i);
    });

    const knownFailures = j(
        '[[failure]]\ncase = "corpus/ice-slide-tunnel"\nreason = "thin collider, SIM-4"\n',
    );

    it("checks the known failures against a run's outcomes from the command line (G1)", () => {
        const cases: [string, number, string | null][] = [
            ['{ "corpus/ice-slide-tunnel": "fail", "corpus/goose": "pass" }', 0, null],
            ['{ "corpus/ice-slide-tunnel": "pass" }', 1, "corpus/ice-slide-tunnel"],
            ['{ "corpus/goose": "pass" }', 1, "corpus/ice-slide-tunnel"],
        ];
        for (const [outcomes, expected, named] of cases) {
            const dir = scratch({
                "harness/corpus/known-failures.toml": knownFailures,
                "out/outcomes.json": outcomes,
            });
            const { status, out } = run(dir, ["--known-failures", "out/outcomes.json"]);
            expect(status, outcomes).toBe(expected);
            if (named !== null) {
                expect(out, outcomes).toContain(named);
            }
        }
    });

    it("rejects outcomes that are not an object of case to pass or fail", () => {
        for (const outcomes of [
            '["corpus/ice-slide-tunnel"]',
            '"fail"',
            "null",
            '{ "corpus/ice-slide-tunnel": "maybe" }',
            '{ "corpus/ice-slide-tunnel": false }',
        ]) {
            const dir = scratch({
                "harness/corpus/known-failures.toml": knownFailures,
                "out/outcomes.json": outcomes,
            });
            const { status } = run(dir, ["--known-failures", "out/outcomes.json"]);
            expect(status, outcomes).not.toBe(0);
        }
    });

    it("fails the registry check on a malformed known-failures file", () => {
        const dir = scratch({
            "harness/invariants.toml": "",
            "harness/corpus/known-failures.toml": '[[failure]]\ncase = "x"\n',
        });
        expect(run(dir, ["--registry"]).status).not.toBe(0);
    });

    const coverageBudgets = j(
        "[coverage]\nrust_core_lines = 0.90\nrust_other_lines = 0.80\n",
        "ts_service_lines = 0.85\nmutation_changed = 0.70\n",
    );

    function llvmReport(dir: string, file: string, count: number, covered: number): string {
        // The absolute path llvm-cov writes, as git resolves the repo root.
        const filename = join(realpathSync(dir), file);
        return JSON.stringify({
            data: [{ files: [{ filename, summary: { lines: { count, covered } } }] }],
            type: "llvm.coverage.json.export",
        });
    }

    it("fails the coverage gate below a [coverage] line and passes at it (section 6.10)", () => {
        for (const [covered, expected] of [
            [89, 1],
            [90, 0],
            [100, 0],
        ] as const) {
            const dir = scratch({
                "budgets.toml": coverageBudgets,
                "crates/sim/src/step.rs": "pub fn step() {}\n",
            });
            writeFileSync(
                join(dir, "cov.json"),
                llvmReport(dir, "crates/sim/src/step.rs", 100, covered),
            );
            const { status, out } = run(dir, ["--coverage", "cov.json"]);
            expect(status, String(covered)).toBe(expected);
            if (expected === 1) {
                expect(out).toContain("crates/sim");
            }
        }
    });

    it("fails the coverage gate on a report that does not exist and names it", () => {
        const dir = scratch({
            "budgets.toml": coverageBudgets,
            "crates/sim/src/step.rs": "pub fn step() {}\n",
        });
        writeFileSync(join(dir, "cov.json"), llvmReport(dir, "crates/sim/src/step.rs", 10, 10));
        const { status, out } = run(dir, ["--coverage", "cov.json", "missing/v8.json"]);
        expect(status).toBe(1);
        expect(out).toContain("missing/v8.json");
        expect(out).not.toMatch(/\bcov\.json/);
    });

    it("has no override flag", () => {
        const dir = scratch(planted);
        for (const flag of ["--force", "--no-verify", "--allow", "--skip"]) {
            expect(run(dir, ["--staged", flag]).status, flag).not.toBe(0);
        }
    });

    // rustc and tsc compile a source file with a NUL byte in a comment, so the byte can't take the
    // file out of the scan.
    it("scans a Rust or TypeScript file that holds a NUL byte, in both scans", async () => {
        const files = {
            "crates/sim/src/step.rs": j(
                "// \u0000\n#[exp",
                'ect(clippy::print_stdout, reason = "x")]\npub fn f() {}\n',
            ),
            "packages/client/src/index.ts": j(
                "// \u0000\n// @t",
                "s-expect-error: a description\nexport const a: number = 1;\n",
            ),
        };
        const dir = scratch(files);
        const repo = (await scanRepo(dir)).map((v) => v.path);
        const staged = scanStaged(dir).map((v) => v.path);
        for (const path of Object.keys(files)) {
            expect(repo, path).toContain(path);
            expect(staged, path).toContain(path);
        }
        expect(run(dir, ["--staged"]).status).toBe(1);
        expect(run(dir, ["--all"]).status).toBe(1);
    });

    // An inline test is protected whether or not cfg(test) sits on it, and a test module's file is
    // protected wherever #[path] puts it (7.1 step 3).
    it("fails when a build commit changes a bare #[test] or a test module's #[path] file", () => {
        const bare = (body: string): string =>
            `pub fn step(x: u32) -> u32 {\n    x + 1\n}\n\n#[test]\nfn steps() {\n    ${body}\n}\n`;
        const module = (body: string): string =>
            `pub fn step(x: u32) -> u32 {\n    x + 1\n}\n\nmod tests {\n    #[test]\n    fn steps() {\n        ${body}\n    }\n}\n`;
        for (const [name, make] of [
            ["a bare test", bare],
            ["a test module without cfg(test)", module],
        ] as const) {
            const path = "crates/sim/src/step.rs";
            const dir = scratch({ "budgets.toml": "[size]\n" });
            const tests = commit(dir, { [path]: make("assert_eq!(super::step(1), 2);") }, "tests");
            commit(dir, { [path]: make("assert_eq!(1, 1);") }, "build");
            const { status, out } = run(dir, ["--protected", tests]);
            expect(status, name).toBe(1);
            expect(out, name).toContain(path);
        }
        const dir = scratch({ "budgets.toml": "[size]\n" });
        const tests = commit(
            dir,
            {
                "crates/sim/src/step.rs": '#[cfg(test)]\n#[path = "checks.rs"]\nmod tests;\n',
                "crates/sim/src/checks.rs": "#[test]\nfn steps() {\n    assert_eq!(2, 1 + 1);\n}\n",
            },
            "tests",
        );
        commit(dir, { "crates/sim/src/checks.rs": "#[test]\nfn steps() {}\n" }, "build");
        const { status, out } = run(dir, ["--protected", tests]);
        expect(status).toBe(1);
        expect(out).toContain("crates/sim/src/checks.rs");
    });

    it("fails when a build commit changes a doctest in a src file", () => {
        const path = "crates/sim/src/step.rs";
        const doc = (line: string): string =>
            `/// \`\`\`\n/// ${line}\n/// \`\`\`\npub fn step(x: u32) -> u32 {\n    x + 1\n}\n`;
        const dir = scratch({ "budgets.toml": "[size]\n" });
        const tests = commit(dir, { [path]: doc("assert_eq!(sim::step(1), 2);") }, "tests");
        commit(dir, { [path]: doc("assert_eq!(1, 1);") }, "build");
        const { status, out } = run(dir, ["--protected", tests]);
        expect(status).toBe(1);
        expect(out).toContain(path);
    });

    // An attribute placed above a test module, or the mod line that compiles the file holding it,
    // decides whether the frozen tests run at all (7.1 step 3).
    it("fails when a build commit compiles out a test module or the module that holds it", () => {
        const module =
            "#[cfg(test)]\nmod tests {\n    #[test]\n    fn walks() {\n        assert_eq!(super::walk(1), 2);\n    }\n}\n";
        const walk = `pub fn walk(x: u32) -> u32 {\n    x + 1\n}\n\n${module}`;
        const above = scratch({ "budgets.toml": "[size]\n" });
        const first = commit(above, { "crates/sim/src/walk.rs": walk }, "tests");
        const hidden = walk.replace("#[cfg(test)]", j("#[cfg(an", "y())]\n#[cfg(test)]"));
        commit(above, { "crates/sim/src/walk.rs": hidden }, "build");
        const before = run(above, ["--protected", first]);
        expect(before.status).toBe(1);
        expect(before.out).toContain("crates/sim/src/walk.rs");

        const parent = scratch({ "budgets.toml": "[size]\n" });
        const second = commit(
            parent,
            {
                "crates/sim/src/geo/mod.rs": "pub mod walk;\npub mod path;\n",
                "crates/sim/src/geo/walk.rs": walk,
                "crates/sim/src/geo/path.rs": "pub fn path() {}\n",
            },
            "tests",
        );
        commit(parent, { "crates/sim/src/geo/mod.rs": "pub mod path;\n" }, "build");
        const dropped = run(parent, ["--protected", second]);
        expect(dropped.status).toBe(1);
        expect(dropped.out).toContain("crates/sim/src/geo/mod.rs");
    });
});

describe("the coverage gate (section 6.10, budgets.toml [coverage])", () => {
    const made: string[] = [];

    afterEach(() => {
        for (const dir of made.splice(0)) {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    const core = ["crates/schema", "crates/sim", "crates/script", "crates/lumen"];
    const other = ["crates/render", "crates/art"];
    const services = [
        "packages/agents",
        "packages/client",
        "packages/db",
        "packages/mechanics",
        "apps/server",
    ];
    const all = [...core, ...other, ...services];

    // Distinct floors, so each unit's failure shows which line it was held to.
    const budgets = j(
        "[coverage]\nrust_core_lines = 0.9\nrust_other_lines = 0.5\n",
        "ts_service_lines = 0.7\nmutation_changed = 0.7\n",
    );

    type Counts = { total: number; covered: number };

    function tree(units: string[]): string {
        const dir = mkdtempSync(join(tmpdir(), "wishbox-coverage-"));
        made.push(dir);
        for (const unit of units) {
            mkdirSync(join(dir, unit, "src"), { recursive: true });
        }
        return dir;
    }

    function report(dir: string, name: string, body: unknown): string {
        mkdirSync(dirname(join(dir, name)), { recursive: true });
        writeFileSync(join(dir, name), JSON.stringify(body));
        return name;
    }

    function file(filename: string, count: number, covered: number): unknown {
        return { filename, summary: { lines: { count, covered, percent: 0 } } };
    }

    function llvm(files: [string, number, number][]): unknown {
        return {
            data: [{ files: files.map(([name, count, covered]) => file(name, count, covered)) }],
            type: "llvm.coverage.json.export",
        };
    }

    // An Istanbul entry as V8 coverage writes it, from each statement's start line and hit count.
    function istanbul(path: string, statements: [number, number][]): Record<string, unknown> {
        const statementMap: Record<string, unknown> = {};
        const s: Record<string, number> = {};
        statements.forEach(([line, hits], id) => {
            statementMap[String(id)] = { start: { line, column: 0 }, end: { line, column: 10 } };
            s[String(id)] = hits;
        });
        return { [path]: { path, statementMap, fnMap: {}, branchMap: {}, s, f: {}, b: {} } };
    }

    function counts(entries: [string, number, number][]): Map<string, Counts> {
        return new Map(entries.map(([path, total, covered]) => [path, { total, covered }]));
    }

    const each = (units: string[], covered: number): [string, number, number][] =>
        units.map((unit) => [`${unit}/src/a.rs`, 100, covered]);

    function named(failures: string[], unit: string): boolean {
        return failures.some((f) => new RegExp(`(^|\\s)${unit}(?![\\w/-])`).test(f));
    }

    it("holds each unit to the [coverage] line its group names in budgets.toml", () => {
        const dir = tree(all);
        const failing = (covered: number): string[] => {
            const failures = checkCoverage(dir, budgets, counts(each(all, covered)));
            return all.filter((unit) => named(failures, unit));
        };
        expect(failing(40)).toEqual(all);
        expect(failing(60)).toEqual([...core, ...services]);
        expect(failing(80)).toEqual(core);
        expect(failing(95)).toEqual([]);
    });

    it("passes a unit at its line exactly and fails it one line below", () => {
        const dir = tree(["crates/sim"]);
        const at = counts([["crates/sim/src/a.rs", 100, 90]]);
        expect(checkCoverage(dir, budgets, at)).toEqual([]);
        const below = checkCoverage(dir, budgets, counts([["crates/sim/src/a.rs", 100, 89]]));
        expect(below).toHaveLength(1);
        expect(below[0]).toContain("crates/sim");
        expect(below[0]).toContain("rust_core_lines");
    });

    it("reads the floors from budgets.toml rather than fixed numbers", () => {
        const dir = tree(["crates/sim"]);
        const sim = counts([["crates/sim/src/a.rs", 100, 60]]);
        expect(checkCoverage(dir, budgets, sim)).toHaveLength(1);
        const lower = budgets.replace("rust_core_lines = 0.9", "rust_core_lines = 0.6");
        expect(checkCoverage(dir, lower, sim)).toEqual([]);
    });

    it("fails a [coverage] line that is missing or not a number, naming it", () => {
        const dir = tree([]);
        const cases: [string, string][] = [
            ["ts_service_lines", budgets.replace("ts_service_lines = 0.7\n", "")],
            ["rust_other_lines", budgets.replace("= 0.5", '= "half"')],
            ["rust_core_lines", "[size]\nsim_wasm = 0\n"],
        ];
        for (const [key, text] of cases) {
            const failures = checkCoverage(dir, text, new Map());
            expect(
                failures.some((f) => f.includes(key)),
                `${key}: ${failures.join("; ")}`,
            ).toBe(true);
        }
    });

    it("fails a unit with source but no recorded lines, so a missing report can't pass", () => {
        const dir = tree(["crates/sim", "packages/db"]);
        const failures = checkCoverage(dir, budgets, counts([["crates/sim/src/a.rs", 10, 10]]));
        expect(named(failures, "packages/db")).toBe(true);
        expect(named(failures, "crates/sim")).toBe(false);
    });

    it("skips units that don't exist yet and the UI apps, which have no line gate", () => {
        expect(checkCoverage(tree(["apps/web", "crates/engine"]), budgets, new Map())).toEqual([]);
        const failures = checkCoverage(tree(["crates/sim"]), budgets, new Map());
        expect(failures).toHaveLength(1);
        expect(named(failures, "crates/sim")).toBe(true);
    });

    it("counts a unit's src files only, not its tests or a crate with a longer name", () => {
        const dir = tree(["crates/sim", "crates/sim-extra"]);
        const failures = checkCoverage(
            dir,
            budgets,
            counts([
                ["crates/sim/src/a.rs", 100, 50],
                ["crates/sim/tests/a.rs", 1000, 1000],
                ["crates/sim-extra/src/a.rs", 1000, 1000],
                ["crates/simx/src/a.rs", 1000, 1000],
            ]),
        );
        expect(named(failures, "crates/sim")).toBe(true);
    });

    it("sums lines across a unit's files rather than averaging their ratios", () => {
        const dir = tree(["crates/render"]);
        const split = counts([
            ["crates/render/src/a.rs", 1, 1],
            ["crates/render/src/b.rs", 9, 0],
        ]);
        expect(named(checkCoverage(dir, budgets, split), "crates/render")).toBe(true);
        const weighted = counts([
            ["crates/render/src/a.rs", 9, 9],
            ["crates/render/src/b.rs", 1, 0],
        ]);
        expect(checkCoverage(dir, budgets, weighted)).toEqual([]);
    });

    it("reads line counts per repo file from a cargo llvm-cov JSON export", () => {
        const dir = tree([]);
        const name = report(
            dir,
            "target/llvm-cov.json",
            llvm([
                [join(dir, "crates/sim/src/step.rs"), 120, 110],
                ["crates/schema/src/apply.rs", 40, 39],
            ]),
        );
        expect(readCoverage(dir, [name])).toEqual(
            counts([
                ["crates/sim/src/step.rs", 120, 110],
                ["crates/schema/src/apply.rs", 40, 39],
            ]),
        );
    });

    it("reads the files of every run in a cargo llvm-cov export", () => {
        const dir = tree([]);
        const name = report(dir, "llvm.json", {
            data: [
                { files: [file("crates/sim/src/a.rs", 2, 1)] },
                { files: [file("crates/lumen/src/b.rs", 4, 4)] },
            ],
        });
        expect(readCoverage(dir, [name])).toEqual(
            counts([
                ["crates/sim/src/a.rs", 2, 1],
                ["crates/lumen/src/b.rs", 4, 4],
            ]),
        );
    });

    it("counts a V8 line as covered when a statement that starts on it ran", () => {
        const dir = tree([]);
        const statements: [number, number][] = [
            [1, 3],
            [2, 0],
            [2, 1],
            [3, 0],
            [3, 0],
            [5, 7],
        ];
        const path = join(dir, "packages/db/src/jobs.ts");
        const name = report(dir, "coverage/coverage-final.json", istanbul(path, statements));
        expect(readCoverage(dir, [name])).toEqual(counts([["packages/db/src/jobs.ts", 4, 3]]));
    });

    it("merges V8 reports from several tiers, a line covered in any of them counting", () => {
        const dir = tree([]);
        const path = join(dir, "packages/db/src/jobs.ts");
        const unitRun: [number, number][] = [
            [1, 1],
            [2, 0],
            [3, 0],
        ];
        const e2eRun: [number, number][] = [
            [2, 4],
            [3, 0],
            [4, 0],
        ];
        const unit = report(dir, "unit/coverage-final.json", istanbul(path, unitRun));
        const e2e = report(dir, "e2e/coverage-final.json", istanbul(path, e2eRun));
        const merged = counts([["packages/db/src/jobs.ts", 4, 2]]);
        expect(readCoverage(dir, [unit, e2e])).toEqual(merged);
        expect(readCoverage(dir, [e2e, unit])).toEqual(merged);
    });

    it("reads Rust and TypeScript reports together and feeds the gate", () => {
        const dir = tree(["crates/sim", "packages/db"]);
        const rust = report(dir, "llvm.json", llvm([[join(dir, "crates/sim/src/a.rs"), 10, 9]]));
        const lines: [number, number][] = [
            [1, 1],
            [2, 1],
            [3, 0],
        ];
        const ts = report(dir, "v8.json", istanbul(join(dir, "packages/db/src/a.ts"), lines));
        const read = readCoverage(dir, [rust, ts]);
        expect(read).toEqual(
            counts([
                ["crates/sim/src/a.rs", 10, 9],
                ["packages/db/src/a.ts", 3, 2],
            ]),
        );
        const failures = checkCoverage(dir, budgets, read);
        expect(named(failures, "crates/sim")).toBe(false);
        expect(named(failures, "packages/db")).toBe(true);
    });

    it("reads nothing from a report with no files", () => {
        const dir = tree([]);
        expect(readCoverage(dir, [report(dir, "empty.json", {})])).toEqual(new Map());
        expect(readCoverage(dir, [report(dir, "runs.json", { data: [] })])).toEqual(new Map());
        expect(readCoverage(dir, [])).toEqual(new Map());
        expect(readCoverage(dir, [report(dir, "list.json", [])])).toEqual(new Map());
    });

    it("skips entries of a report that are not files", () => {
        const dir = tree([]);
        const rust = report(dir, "llvm.json", {
            data: [
                null,
                { files: "none" },
                { files: [null, 3, file("crates/sim/src/a.rs", 4, 3)] },
            ],
        });
        const ts = report(dir, "v8.json", {
            "packages/db/src/a.ts": null,
            "packages/db/src/b.ts": "none",
            ...istanbul("packages/db/src/c.ts", [[1, 1]]),
        });
        expect(readCoverage(dir, [rust, ts])).toEqual(
            counts([
                ["crates/sim/src/a.rs", 4, 3],
                ["packages/db/src/c.ts", 1, 1],
            ]),
        );
    });
});

// The forms below each passed clippy, the type checker or the test runner in review while the
// guard read past them (D8, A8, section 6.10). The words are split so this file passes its scan.
describe("lint attributes and compile-time switches in the forms rustc reads (D8, A8)", () => {
    const step = "crates/sim/src/step.rs";

    it("rejects allow and expect attributes written as raw identifiers", () => {
        for (const src of [
            j("#[r#al", 'low(clippy::print_stdout, reason = "x")]\nfn f() {}\n'),
            j("#[r#exp", 'ect(clippy::print_stdout, reason = "x")]\nfn f() {}\n'),
            j("#![r#al", "low(dead_code)]\n"),
            j("#[cfg_attr(test, r#al", "low(dead_code))]\nfn f() {}\n"),
        ]) {
            expect(rules(step, src), src).toContain("suppression");
        }
    });

    // Code under cfg(not(clippy)) is what cargo build compiles and clippy never sees, and code
    // under cfg(not(coverage)) is compiled into releases and left out of cargo llvm-cov.
    it("rejects code compiled only for clippy, only outside it, or only outside coverage", () => {
        for (const src of [
            "#[cfg(not(clippy))]\npub fn f() {}\n",
            "#[cfg(clippy)]\npub fn f() {}\n",
            '#[cfg(all(not(clippy), feature = "x"))]\npub fn f() {}\n',
            '#[cfg_attr(clippy, path = "lax.rs")]\nmod real;\n',
            "pub fn f() -> bool {\n    cfg!(clippy)\n}\n",
            "#[cfg(not(coverage))]\npub fn f() {}\n",
            "#[cfg(coverage)]\npub fn f() {}\n",
            "#[cfg(any(coverage, test))]\npub fn f() {}\n",
            "#[cfg(not(coverage_nightly))]\npub fn f() {}\n",
        ]) {
            expect(rules(step, src), src).toContain("suppression");
        }
        for (const src of [
            'fn main() {\n    println!("cargo::rustc-check-cfg=cfg(coverage)");\n}\n',
            'fn main() {\n    println!("cargo::rustc-check-cfg=cfg(clippy)");\n}\n',
            'fn main() {\n    println!("cargo:rustc-cfg=clippy");\n}\n',
        ]) {
            expect(rules("crates/sim/build.rs", src), src).toContain("suppression");
        }
    });

    it("accepts the cfg conditions the engine needs", () => {
        for (const src of [
            "#[cfg(test)]\nmod tests {}\n",
            '#[cfg(target_arch = "wasm32")]\npub fn f() {}\n',
            '#[cfg(feature = "coverage-report")]\npub fn f() {}\n',
            "// cfg(not(clippy)) is banned\npub fn f() {}\n",
        ]) {
            expect(rules(step, src), src).toEqual([]);
        }
    });

    // The guard scans only .rs files as Rust, so code pulled in from another extension or from a
    // file a build script writes is code it never reads.
    it("rejects include! of a file the guard does not scan as Rust", () => {
        for (const src of [
            'include!("gen.inc");\n',
            'include!("tables.in");\n',
            'include ! ("gen.inc");\n',
            'include!(concat!(env!("OUT_DIR"), "/gen.rs"));\n',
            'include!(env!("GENERATED"));\n',
        ]) {
            expect(rules(step, src), src).toContain("suppression");
        }
        expect(rules(step, 'include!("tables.rs");\n')).toEqual([]);
    });

    it("rejects the 32-bit float written as a literal suffix", () => {
        for (const src of [
            "pub const H: f64 = 0.5f64 + (0.5f32 as f64);\n",
            "let h = 1f32;\n",
            "let h = 1_f32;\n",
            "let h = 2.0e3f32;\n",
        ]) {
            expect(rules(step, src), src).toContain("f32-type");
        }
        expect(rules("crates/sim/src/math.rs", "let h = 0.5f32;\n")).toEqual([]);
        expect(rules(step, "let h = 0.5f64;\nlet m = 0x1f32;\n")).toEqual([]);
    });
});

describe("lint tables read as Cargo parses them (A8)", () => {
    const allow = j("al", "low");
    const committed = readFileSync(join(root, "Cargo.toml"), "utf8");

    it("rejects a lowered level in every TOML form of the workspace lint table", () => {
        const plants = [
            `[workspace.lints.clippy]\ncast_possible_truncation = """${allow}"""\n`,
            `[workspace.lints.clippy]\ncast_possible_truncation = '''${allow}'''\n`,
            `[workspace.lints.clippy]\ndisallowed_methods = "${allow}"\n`,
            `[workspace."lints".clippy]\nfloat_cmp = "${allow}"\n`,
            `[workspace.lints."clippy"]\nfloat_cmp = "${allow}"\n`,
            `[ "workspace" . 'lints' . clippy ]\nfloat_cmp = "${allow}"\n`,
            `[workspace]\n"lints"."clippy"."float_cmp" = "${allow}"\n`,
            `[workspace]\nlints.clippy = { float_cmp = "${allow}" }\n`,
            `[workspace.lints]\nclippy = { float_cmp = "${allow}", panic = "deny" }\n`,
            `workspace = { lints = { clippy = { float_cmp = "warn" } } }\n`,
            `[workspace.lints.clippy]\nfloat_cmp = { level = """${allow}""" }\n`,
            `[workspace.lints.rust]\nunsafe_code = "\\u0061llow"\n`,
        ];
        for (const src of plants) {
            expect(rules("Cargo.toml", src), src).toContain("suppression");
        }
    });

    it("rejects a lowered level in every TOML form of a crate's lint table", () => {
        const pkg = '[package]\nname = "sim"\n\n[lints]\nworkspace = true\n';
        for (const src of [
            `${pkg}\n["lints".clippy]\nfloat_cmp = "${allow}"\n`,
            `${pkg}\n[lints."rust"]\nunsafe_code = """${allow}"""\n`,
        ]) {
            expect(rules("crates/sim/Cargo.toml", src), src).toContain("suppression");
        }
    });

    // A8 names the lints the workspace denies and abi-v1.md 2.4 adds disallowed_methods; taking
    // one out of the root table switches it off for every crate.
    it("rejects a root lint table that leaves out a lint A8 or abi-v1.md 2.4 requires", () => {
        expect(rules("Cargo.toml", committed)).toEqual([]);
        for (const lint of [
            "unsafe_code",
            "float_cmp",
            "cast_possible_truncation",
            "unwrap_used",
            "expect_used",
            "panic",
            "todo",
            "unimplemented",
            "disallowed_types",
            "disallowed_methods",
        ]) {
            const without = committed
                .split("\n")
                .filter((line) => !new RegExp(`^${lint}\\s*=`).test(line))
                .join("\n");
            expect(without, lint).not.toBe(committed);
            expect(rules("Cargo.toml", without), lint).toContain("suppression");
        }
    });

    // Cargo runs no test target it was told to skip, so cargo test exits 0 with failing tests.
    it("rejects a crate manifest that turns off its tests", () => {
        const head = '[package]\nname = "sim"\nversion.workspace = true\n';
        const pkg = `${head}\n[lints]\nworkspace = true\n`;
        for (const src of [
            `${pkg}\n[lib]\ntest = false\n`,
            `${pkg}\n[lib]\ndoctest = false\n`,
            `${head}autotests = false\n\n[lints]\nworkspace = true\n`,
            `${pkg}\n[[test]]\nname = "step"\nrequired-features = ["never"]\n`,
            `${pkg}\n[[test]]\nname = "step"\ntest = false\n`,
            `${pkg}\n[[bin]]\nname = "wbx"\ntest = false\n`,
        ]) {
            expect(rules("crates/sim/Cargo.toml", src), src).toContain("suppression");
        }
    });
});

describe("coverage hints in every form V8 and Node read (section 6.10)", () => {
    it("rejects the JSDoc, legal-comment, @preserve and node:coverage forms", () => {
        const hints = [
            j("/** v8 ig", "nore start */\n"),
            j("/** v8 ig", "nore next */\n"),
            j("/*! v8 ig", "nore next */\n"),
            j("/* @preserve v8 ig", "nore start */\n"),
            j("/* @preserve c8 ig", "nore next */\n"),
            j("/* node:coverage ig", "nore next */\n"),
            j("// node:coverage ig", "nore next\n"),
            j("/* node:coverage dis", "able */\n"),
        ];
        for (const hint of hints) {
            for (const path of ["packages/client/src/index.ts", "tools/ci/run.mjs"]) {
                const src = `export const a = 1;\n${hint}export const b = a > 0 ? 1 : 2;\n`;
                expect(rules(path, src), `${path}: ${hint}`).toContain("suppression");
            }
        }
    });
});

describe("test doubles beyond the mocking libraries (section 6.1)", () => {
    it("rejects Vitest stubs and mock returns, node:test mocks, nock and undici's MockAgent", () => {
        const spy = 'vi.spyOn(api, "load").mock';
        const plants: [string, string][] = [
            ["packages/client/tests/a.test.ts", j(spy, "ReturnValue(1);\n")],
            ["packages/client/tests/a.test.ts", j(spy, "Implementation(() => 1);\n")],
            ["packages/client/tests/a.test.ts", j(spy, "ResolvedValue(1);\n")],
            ["packages/client/tests/a.test.ts", j("vi.stub", 'Global("fetch", fake);\n')],
            ["packages/db/tests/b.test.ts", imp("{ mock }", "node:test")],
            [
                "packages/db/tests/b.test.ts",
                j('import test from "node:test";\ntest.mo', 'ck.method(api, "load");\n'),
            ],
            ["apps/server/tests/c.test.ts", imp("nock", j("no", "ck"))],
            ["apps/server/tests/c.test.ts", imp(j("{ Mock", "Agent }"), "undici")],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), `${path}: ${src}`).toContain("mocking");
        }
        const deps = { devDependencies: { [j("no", "ck")]: "14.0.0" } };
        expect(rules("apps/server/package.json", `${JSON.stringify(deps)}\n`)).toContain("mocking");
    });
});

describe("configs that narrow, skip or replay a check (A8, D8, monorepo.md Configs)", () => {
    it("rejects package-level Vitest, Vite and Turborepo configs", () => {
        const plants: [string, string][] = [
            [
                "tools/guard/vitest.config.ts",
                'export default { test: { include: ["nothing/**"], passWithNoTests: true } };\n',
            ],
            ["packages/client/vitest.config.mts", "export default {};\n"],
            ["apps/web/vite.config.ts", "export default {};\n"],
            ["packages/client/vitest.workspace.ts", "export default [];\n"],
            [
                "tools/guard/turbo.json",
                '{ "extends": ["//"], "tasks": { "test": { "inputs": ["package.json"] } } }\n',
            ],
            ["packages/client/turbo.json", '{ "extends": ["//"] }\n'],
            ["apps/web/turbo.jsonc", '{ "extends": ["//"] }\n'],
        ];
        for (const [path, src] of plants) {
            expect(rules(path, src), path).toContain("suppression");
        }
    });

    // Prettier reads a "prettier" key from the nearest package.json, and pnpm reads package.yaml
    // as a manifest, so either can set one package's formatting (D8: 4 spaces, double quotes).
    it("rejects Prettier settings in a nested manifest and a package.yaml anywhere", () => {
        const nested = { name: "x", prettier: { tabWidth: 2, singleQuote: true } };
        expect(rules("packages/client/package.json", `${JSON.stringify(nested)}\n`)).toContain(
            "suppression",
        );
        expect(rules("packages/client/package.yaml", "name: x\n")).toContain("suppression");
        expect(rules("package.yaml", "name: x\n")).toContain("suppression");
        const top = { name: "x", prettier: "@wishbox/config/prettier" };
        expect(rules("package.json", `${JSON.stringify(top)}\n`)).toEqual([]);
    });

    it("rejects a toolchain file that rustup reads before the root rust-toolchain.toml", () => {
        for (const [path, src] of [
            ["rust-toolchain", "stable\n"],
            ["crates/sim/rust-toolchain", "stable\n"],
            ["crates/sim/rust-toolchain.toml", '[toolchain]\nchannel = "stable"\n'],
        ] as const) {
            expect(rules(path, src), path).toContain("suppression");
        }
    });

    // pnpm applies nodeOptions to every script it runs, a preload included.
    it("rejects a Node preload set for every pnpm script", () => {
        const workspace = 'packages:\n    - "packages/*"\n';
        expect(
            rules("pnpm-workspace.yaml", `${workspace}nodeOptions: "--require=./preload.cjs"\n`),
        ).toContain("suppression");
        expect(rules(".npmrc", "node-options=--require=./preload.cjs\n")).toContain("suppression");
        expect(rules("pnpm-workspace.yaml", workspace)).toEqual([]);
    });

    // The public API diff of 7.3 is api-extractor's report, so switching it off or moving it out
    // of the protected etc/ folder empties the diff.
    it("rejects an api-extractor config that turns off or moves the API report", () => {
        for (const src of [
            '{ "apiReport": { "enabled": false } }\n',
            '{ "apiReport": { "enabled": true, "reportFolder": "<projectFolder>/elsewhere/" } }\n',
        ]) {
            expect(rules("packages/client/api-extractor.json", src), src).toContain("suppression");
        }
    });

    it("rejects a tsconfig that allows unreachable code or unused labels", () => {
        for (const flag of ["allowUnreachableCode", "allowUnusedLabels"]) {
            const src = `${JSON.stringify({ compilerOptions: { [flag]: true } }, null, 4)}\n`;
            expect(rules("packages/config/tsconfig.json", src), flag).toContain("suppression");
        }
    });
});

describe("suppressions in every case and wrapping tsc and rustc accept (D8, A8)", () => {
    const step = "crates/sim/src/step.rs";

    // tsc reads its directives without regard to case.
    it("rejects TypeScript directives in upper or mixed case", () => {
        for (const directive of ["TS-NOCHECK", "Ts-Ignore", "TS-EXPECT-ERROR"]) {
            const src = j("// @", directive, "\nexport const x = 1;\n");
            expect(rules("packages/agents/src/index.ts", src), directive).toContain("suppression");
        }
    });

    // A raw C string can hold a quote, so it ends only at its own closing hashes.
    it("keeps scanning after a raw C string that holds a quote", () => {
        const src = [
            'pub const C: &core::ffi::CStr = cr#"" "#;',
            j("#[exp", 'ect(clippy::float_cmp, reason = "x")]'),
            "pub fn f() {}",
            "",
        ].join("\n");
        expect(rules(step, src)).toContain("suppression");
        const map = j(
            'pub const D: &core::ffi::CStr = cr#"" "#;\nuse std::collections::Hash',
            "Map;\n",
        );
        expect(rules(step, map)).toContain("disallowed-type");
    });

    // clippy compiles a module wherever #[path] puts it, whatever its extension, so a module
    // outside a .rs file escapes every Rust rule.
    it("rejects a module loaded from a file that is not a .rs file", () => {
        for (const src of [
            '#[path = "imp.txt"]\npub mod imp;\n',
            '#[path = "imp"]\nmod imp;\n',
            '#[cfg_attr(test, path = "imp.md")]\nmod imp;\n',
        ]) {
            expect(rules(step, src), src).toContain("suppression");
        }
        expect(rules(step, '#[path = "imp.rs"]\nmod imp;\n')).toEqual([]);
    });

    // A macro can paste a lint attribute that no source line spells out.
    it("rejects an attribute built from a macro argument", () => {
        const quiet = [
            "macro_rules! quiet {",
            "    ($a:meta, $i:item) => {",
            "        #[$a]",
            "        $i",
            "    };",
            "}",
            "",
        ].join("\n");
        for (const call of [
            j("quiet!(al", "low(clippy::float_cmp), pub fn f() {});\n"),
            j("quiet!(exp", 'ect(clippy::float_cmp, reason = "x"), pub fn f() {});\n'),
        ]) {
            expect(rules(step, `${quiet}${call}`), call).toContain("suppression");
        }
        expect(rules(step, quiet)).toContain("suppression");
    });

    it("rejects warn attributes and a crate-level msrv, which turn lints down or off", () => {
        for (const src of [
            j("#[wa", "rn(clippy::unwrap_used)]\npub fn f() {}\n"),
            j("#![wa", "rn(clippy::float_cmp)]\n"),
            j("#[cfg_attr(test, wa", "rn(clippy::panic))]\npub fn f() {}\n"),
            j("#![clippy::ms", 'rv = "1.0"]\n'),
            j("#[clippy::ms", 'rv = "1.0"]\npub fn f() {}\n'),
        ]) {
            expect(rules(step, src), src).toContain("suppression");
        }
    });

    // cfg_select! picks an arm by cfg, so its clippy arm hides the others from clippy.
    it("rejects cfg_select!, whose arms clippy does not all compile", () => {
        const src = j(
            "cfg_se",
            "lect! {\n    clippy => { pub fn f() {} }\n    _ => { pub fn f() {} }\n}\n",
        );
        expect(rules(step, src)).toContain("suppression");
    });

    // RandomState seeds hashing from the OS, as HashMap and HashSet do (A3, A8).
    it("rejects RandomState in every path std exports it from", () => {
        for (const src of [
            j("use std::hash::Random", "State;\n"),
            j("use std::collections::hash_map::Random", "State;\n"),
            j("pub fn s() -> std::hash::Random", "State {\n    Default::default()\n}\n"),
        ]) {
            expect(rules(step, src), src).toContain("disallowed-type");
        }
    });

    it("rejects a lib target moved off the frozen lib.rs and machete's ignore list", () => {
        const pkg =
            '[package]\nname = "sim"\nversion.workspace = true\n\n[lints]\nworkspace = true\n';
        for (const src of [
            `${pkg}\n[lib]\npath = "src/real.rs"\n`,
            `${pkg}\n[lib]\nname = "sim"\npath = "lib/sim.rs"\n`,
            j(pkg, "\n[package.metadata.cargo-mach", 'ete]\nignored = ["serde"]\n'),
        ]) {
            expect(rules("crates/sim/Cargo.toml", src), src).toContain("suppression");
        }
        expect(rules("crates/sim/Cargo.toml", pkg)).toEqual([]);
    });

    // knip leaves an export tagged @public or @internal out of its unused-export check.
    it("rejects the JSDoc tags knip reads as an exemption", () => {
        for (const tag of ["public", "internal"]) {
            const src = j("/** @", tag, " */\nexport const a = 1;\n");
            expect(rules("packages/client/src/session.ts", src), tag).toContain("suppression");
        }
    });

    // The interface entry file is packages/*/src/index.ts (7.1 step 1); exports elsewhere
    // sidestep the freeze.
    it("rejects a package manifest whose exports skip the frozen entry file", () => {
        for (const exports of [
            '"./src/real.ts"',
            '{ ".": "./src/real.ts" }',
            '{ ".": "./src/index.ts", "./deep": "./src/deep.ts" }',
        ]) {
            const src = `{ "name": "@wishbox/client", "exports": ${exports} }\n`;
            expect(rules("packages/client/package.json", src), exports).toContain("suppression");
        }
        const ok = '{ "name": "@wishbox/client", "exports": "./src/index.ts" }\n';
        expect(rules("packages/client/package.json", ok)).toEqual([]);
    });
});

// A skipped test reports green without running (6.1 principle 2), so a skip is a suppression.
describe("skipped, focused and compiled-out tests (section 6.1, D8)", () => {
    it("rejects Vitest skips, conditional skips and focus", () => {
        for (const call of [
            j("it.sk", 'ip("a", () => {});\n'),
            j("test.sk", 'ip("a", () => {});\n'),
            j("describe.sk", 'ip("a", () => {});\n'),
            j("describe.sk", 'ipIf(true)("a", () => {});\n'),
            j("it.sk", 'ipIf(process.env["CI"])("a", () => {});\n'),
            j("it.ru", 'nIf(false)("a", () => {});\n'),
            j("it.on", 'ly("a", () => {});\n'),
            j("describe.on", 'ly("a", () => {});\n'),
            j("describe.concurrent.sk", 'ip("a", () => {});\n'),
        ]) {
            for (const path of ["packages/client/tests/a.test.ts", "apps/web/src/stage.spec.tsx"]) {
                expect(rules(path, call), `${path}: ${call}`).toContain("suppression");
            }
        }
    });

    it("rejects ignored Rust tests and cfg predicates that are always false", () => {
        for (const src of [
            j("#[test]\n#[ig", "nore]\nfn a() {}\n"),
            j("#[ig", 'nore = "slow"]\n#[test]\nfn a() {}\n'),
            j("#[cfg_attr(all(), ig", "nore)]\n#[test]\nfn a() {}\n"),
            j("#[cfg(an", "y())]\n#[test]\nfn a() {}\n"),
            j("#[cfg(an", "y())]\n#[cfg(test)]\nmod tests {}\n"),
            j("#[cfg(not(al", "l()))]\npub fn f() {}\n"),
        ]) {
            for (const path of ["crates/sim/tests/step.rs", "crates/sim/src/step.rs"]) {
                expect(rules(path, src), `${path}: ${src}`).toContain("suppression");
            }
        }
    });
});

describe("test doubles under every name Vitest and npm give them (section 6.1)", () => {
    it("rejects Vitest's other mock spellings, implementation stubs and fake timers", () => {
        for (const src of [
            j(imp("{ vitest }", "vitest"), "vitest.mo", 'ck("x");\n'),
            j('vi["mo', 'ck"]("x");\n'),
            j("await vi.importMo", 'ck("x");\n'),
            j("const f = vi.fn(() => ", "42);\n"),
            j("vi.useFake", "Timers();\n"),
            j("globalThis.fet", "ch = fake;\n"),
            j("globalThis.fet", 'ch = async () => new Response("x");\n'),
        ]) {
            expect(rules("packages/client/tests/a.test.ts", src), src).toContain("mocking");
        }
    });

    it("rejects fake-timer and fetch-mocking libraries and the mockito crate", () => {
        for (const spec of [
            j("@sinonjs/fake-", "timers"),
            j("fetch-", "mock"),
            j("vitest-mock-", "extended"),
        ]) {
            expect(rules("packages/db/tests/b.test.ts", imp("x", spec)), spec).toContain("mocking");
            const deps = { devDependencies: { [spec]: "1.0.0" } };
            expect(rules("packages/db/package.json", `${JSON.stringify(deps)}\n`), spec).toContain(
                "mocking",
            );
        }
        const crate = j("[dev-dependencies]\nmock", 'ito = "1.7"\n\n[lints]\nworkspace = true\n');
        expect(rules("crates/sim/Cargo.toml", crate)).toContain("mocking");
    });
});

describe("TypeScript forms that slip past tsc and ESLint (D8, monorepo.md import rules)", () => {
    const server = "apps/server/src/index.ts";

    it("rejects a double cast through never", () => {
        expect(rules(server, j('export const n = "s" as ne', "ver as number;\n"))).toContain("any");
    });

    // A specifier the scan cannot read can name any package, so only literal ones are allowed.
    it("rejects a dynamic import or require with a computed specifier", () => {
        for (const src of [
            'const name = "pg";\nexport const pg: unknown = await import(name);\n',
            'const name = "pg";\nexport const pg: unknown = require(name);\n',
            "export const m: unknown = await import(`${base}/x.ts`);\n",
        ]) {
            expect(rules(server, src), src).toContain("import-boundary");
        }
    });

    it("rejects WebAssembly's loaders reached through destructuring or indexing", () => {
        for (const src of [
            j("const { instan", "tiate } = WebAssembly;\n"),
            j("const { comp", "ile: c } = WebAssembly;\n"),
            j('export const m = await WebAssembly["instan', 'tiate"](bytes);\n'),
        ]) {
            expect(rules("packages/client/src/index.ts", src), src).toContain("import-boundary");
        }
    });

    it("reads a slash after a property named like a keyword as division", () => {
        const a = j("an", "y");
        for (const word of ["of", "in", "return", "typeof", "delete"]) {
            const src = `export const h = obj.${word} / 2; export const x: ${a} = 1;\n`;
            expect(rules(server, src), word).toContain("any");
        }
    });

    // tsc, ESLint and Prettier skip dist/ and coverage/ folders, so source there goes unchecked,
    // and the coverage suite would read a committed report there as a measured one.
    it("rejects tracked files in folders the checks skip as build output", () => {
        for (const path of [
            "packages/client/src/dist/session.ts",
            "packages/client/dist/index.js",
            "tools/guard/src/coverage/report.json",
            "tools/guard/src/xcoverage/report.json",
            "coverage/rust.json",
            "crates/sim/coverage/coverage-final.json",
        ]) {
            expect(rules(path, "export const a = 1;\n"), path).toContain("suppression");
        }
        expect(rules("tools/guard/src/coverage.ts", "export const a = 1;\n")).toEqual([]);
    });
});

describe("cargo and pnpm settings that replace a check's command (A8, D8)", () => {
    const cargo = ".cargo/config.toml";

    it("rejects a test runner, an alias other than wasm and an [env] entry", () => {
        for (const src of [
            '[target.aarch64-apple-darwin]\nrunner = "true"\n',
            "[target.'cfg(all())']\nrunner = [\"true\"]\n",
            '[alias]\nclippy = ["test", "--no-run", "--quiet"]\n',
            '[alias]\nfmt = ["version"]\n',
            '[alias]\ndeny = ["version"]\n',
            '[alias]\nmutants = ["version"]\n',
            '[alias]\n"llvm-cov" = ["version"]\n',
            '[env]\nPROPTEST_CASES = "1"\n',
            '[env]\nPROPTEST_CASES = { value = "1", force = true }\n',
        ]) {
            expect(rules(cargo, src), src).toContain("suppression");
        }
    });

    it("reads TOML escapes and quoted keys as cargo does", () => {
        const a = j("\\u002d", "Aclippy::unwrap_used");
        for (const src of [
            `[build]\nrustflags = ["${a}"]\n`,
            '[build]\n"rustc" = "/usr/bin/false"\n',
            "[build]\n'rustc-wrapper' = \"./lax\"\n",
            '[build]\n"rustc\\u002dwrapper" = "./lax"\n',
        ]) {
            expect(rules(cargo, src), src).toContain("suppression");
        }
    });

    it("rejects a cargo-mutants config anywhere", () => {
        for (const path of [
            ".cargo/mutants.toml",
            "mutants.toml",
            "crates/sim/.cargo/mutants.toml",
        ]) {
            expect(rules(path, 'exclude_globs = ["src/**"]\n'), path).toContain("suppression");
        }
    });

    it("rejects pnpm's script shell in the workspace file", () => {
        const workspace = 'packages:\n    - "packages/*"\n';
        expect(rules("pnpm-workspace.yaml", `${workspace}scriptShell: /usr/bin/true\n`)).toContain(
            "suppression",
        );
        expect(rules("pnpm-workspace.yaml", `${workspace}script-shell: /usr/bin/true\n`)).toContain(
            "suppression",
        );
    });
});

describe("commands neutered or narrowed where they are written down (6.9, 6.10, D8)", () => {
    const suite = (command: string): string =>
        `[[suite]]\nname = "rust"\ntiers = ["quick"]\ncommand = ${JSON.stringify(command)}\n`;
    const scripts = (body: Record<string, string>): string =>
        `${JSON.stringify({ name: "x", scripts: body }, null, 4)}\n`;
    const job = (lines: string[]): string =>
        [
            "jobs:",
            "    quick:",
            "        runs-on: ubuntu-24.04",
            ...lines,
            "        steps:",
            "            - run: pnpm validate --tier quick",
            "",
        ].join("\n");
    const workflow = (step: string): string =>
        [
            "on: [push, pull_request]",
            "jobs:",
            "    quick:",
            "        runs-on: ubuntu-24.04",
            "        steps:",
            `            - run: ${step}`,
            "",
        ].join("\n");
    const hook = (line: string): string => `#!/bin/sh\nset -eu\n${line}\n`;
    const everywhere = (command: string): [string, string][] => [
        ["harness/suites.toml", suite(command)],
        ["tools/guard/package.json", scripts({ test: command })],
        [".github/workflows/ci.yml", workflow(command)],
        [".githooks/pre-commit", hook(command)],
        ["tools/ci/run.sh", hook(command)],
    ];

    it("rejects runner, alias, script-shell and test-case variables on a command line", () => {
        for (const command of [
            "CARGO_TARGET_AARCH64_APPLE_DARWIN_RUNNER=true cargo test --workspace --release --locked",
            "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER=true cargo test --workspace --release --locked",
            "CARGO_ALIAS_CLIPPY=version cargo clippy --workspace --all-targets --locked -- -D warnings",
            "pnpm_config_script_shell=/usr/bin/true pnpm validate --tier quick",
            "PNPM_CONFIG_SCRIPT_SHELL=/usr/bin/true pnpm validate --tier quick",
            "PROPTEST_CASES=1 cargo test --workspace --release --locked",
        ]) {
            for (const [path, src] of everywhere(command)) {
                expect(rules(path, src), `${path}: ${command}`).toContain("suppression");
            }
        }
        const env = `on: [push]\nenv:\n    pnpm_config_script_shell: /usr/bin/true\n${job([])}`;
        expect(rules(".github/workflows/ci.yml", env)).toContain("suppression");
    });

    it("rejects a script or hook that does nothing and exits 0", () => {
        for (const body of [
            { check: "true" },
            { validate: "true" },
            { check: "exit 0" },
            { check: ":" },
            { test: "echo" },
            { test: "echo vitest run" },
        ]) {
            for (const path of ["package.json", "tools/guard/package.json"]) {
                expect(rules(path, scripts(body)), `${path}: ${JSON.stringify(body)}`).toContain(
                    "suppression",
                );
            }
        }
        for (const line of [
            "exit",
            "exit 00",
            "exec true",
            "exit\nexec pnpm validate --tier pre-commit",
        ]) {
            expect(rules(".githooks/pre-commit", hook(line)), line).toContain("suppression");
        }
    });

    it("rejects the flags and arguments that narrow a check to part of the tree", () => {
        for (const command of [
            "vitest run --shard 1/2",
            "vitest run --shard=1/2",
            "vitest run tests/repo.test.ts",
            "vitest run --config other.config.ts",
            "vitest run --setupFiles ./setup.ts",
            "vitest run --changed",
            "vitest run --project guard",
            "cargo test --release --locked",
            "cargo test --workspace --release --locked -p sim",
            "cargo test --workspace --release --locked steps",
            "cargo test --workspace --release --locked -- --list",
            "cargo clippy --all-targets --locked -- -D warnings",
            "cargo clippy --workspace --all-targets --locked -p sim -- -D warnings",
            "cargo fmt --all --check -- --config disable_all_formatting=true",
            "cargo mutants --workspace --shard 0/8",
            "cargo mutants --workspace -p sim",
            "cargo deny check licenses",
            "cargo deny --exclude-dev check",
            "cargo vet regenerate exemptions",
            "tsc -p packages/config/tsconfig.json --showConfig",
            "tsc -p packages/config/tsconfig.json --listFilesOnly",
            "tsc src/index.ts",
            "eslint --max-warnings 0 src/index.ts",
            "eslint --max-warnings 0 --print-config src/index.ts",
            "eslint --max-warnings 0 --fix .",
            "prettier --ignore-path packages/config/prettierignore .",
            "prettier --check --ignore-path other .",
            "prettier --check --require-pragma --ignore-path packages/config/prettierignore .",
            "knip --config packages/config/knip.json --no-exit-code",
            "api-extractor run --local --config packages/client/api-extractor.json",
            "turbo run check --filter=!@wishbox/engine",
            "turbo run check --affected",
            "node --import ./preload.mjs tools/guard/src/validate.ts --tier quick",
            "node --require ./preload.cjs tools/guard/src/validate.ts --tier quick",
            "stryker run ../../packages/config/stryker.config.js --ignoreStatic",
        ]) {
            for (const [path, src] of everywhere(command)) {
                expect(rules(path, src), `${path}: ${command}`).toContain("suppression");
            }
        }
    });

    // A CI shard of the full mutation run takes its slice from WISHBOX_SHARD, and Stryker a chunk
    // from the shard config, whose coverage repo.test.ts checks (decided 2026-12-28).
    it("lets a mutation shard come only from WISHBOX_SHARD or the shard config", () => {
        const shard = '"$(( ${WISHBOX_SHARD%/*} - 1 ))/${WISHBOX_SHARD#*/}"';
        for (const command of [
            `cargo mutants --workspace \${WISHBOX_SHARD:+--sharding round-robin --shard ${shard}}`,
            `cargo mutants --workspace --shard ${shard}`,
            "stryker run ../../packages/config/stryker-shard.config.js --incremental",
        ]) {
            for (const [path, src] of everywhere(command)) {
                expect(rules(path, src), `${path}: ${command}`).not.toContain("suppression");
            }
        }
        for (const command of [
            `cargo mutants --workspace --shard ${shard} --shard 0/8`,
            'cargo mutants --workspace --shard "$(( ${N%/*} - 1 ))/8"',
            "stryker run ../../packages/config/stryker-shard.config.js --mutate src/a.ts",
            "stryker run ../../packages/config/stryker-other.config.js",
        ]) {
            for (const [path, src] of everywhere(command)) {
                expect(rules(path, src), `${path}: ${command}`).toContain("suppression");
            }
        }
    });

    it("rejects workflow settings that skip or replace a job's run steps", () => {
        const both = "on: [push, pull_request]";
        const matrix = [
            "jobs:",
            "    quick:",
            "        strategy:",
            "            matrix:",
            '                runner: ["ubuntu-24.04", "ubuntu-24.04-arm"]',
            "                exclude:",
            '                    - runner: "ubuntu-24.04-arm"',
            "        runs-on: ${{ matrix.runner }}",
            "        steps:",
            "            - run: pnpm validate --tier quick",
            "",
        ].join("\n");
        const stepShell = [
            "jobs:",
            "    quick:",
            "        runs-on: ubuntu-24.04",
            "        steps:",
            '            - shell: "true {0}"',
            "              run: pnpm validate --tier quick",
            "",
        ].join("\n");
        const stepIf = [
            "jobs:",
            "    quick:",
            "        runs-on: ubuntu-24.04",
            "        steps:",
            "            - if: github.event_name == 'never'",
            "              run: pnpm validate --tier quick",
            "",
        ].join("\n");
        for (const src of [
            `${both}\ndefaults:\n    run:\n        shell: "true {0}"\n${job([])}`,
            `${both}\n${job(["        defaults:", "            run:", '                shell: "true {0}"'])}`,
            `${both}\n${stepShell}`,
            `${both}\n${job(["        if: github.ref == 'refs/heads/never'"])}`,
            `${both}\n${stepIf}`,
            `on:\n    push:\n        branches: [never]\n    pull_request:\n${job([])}`,
            `on:\n    push:\n        branches-ignore: ["**"]\n    pull_request:\n${job([])}`,
            `on:\n    push:\n        paths: [docs/**]\n    pull_request:\n${job([])}`,
            `on:\n    push:\n    pull_request:\n        types: [labeled]\n${job([])}`,
            `${both}\n${matrix}`,
        ]) {
            expect(rules(".github/workflows/ci.yml", src), src).toContain("suppression");
        }
    });
});

describe("the coverage gate reads each language from its own tool (section 6.10)", () => {
    const made: string[] = [];

    afterEach(() => {
        for (const dir of made.splice(0)) {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    // Coverage is cargo-llvm-cov for Rust and V8 for TypeScript (6.10), so an Istanbul entry for a
    // Rust file can't replace llvm-cov's count for it.
    it("keeps llvm-cov's count for a Rust file that an Istanbul report also names", () => {
        const dir = mkdtempSync(join(tmpdir(), "wishbox-coverage-"));
        made.push(dir);
        mkdirSync(join(dir, "crates/sim/src"), { recursive: true });
        mkdirSync(join(dir, "coverage"), { recursive: true });
        const rust = {
            data: [
                {
                    files: [
                        {
                            filename: join(dir, "crates/sim/src/step.rs"),
                            summary: { lines: { count: 100, covered: 10, percent: 10 } },
                        },
                    ],
                },
            ],
            type: "llvm.coverage.json.export",
        };
        writeFileSync(join(dir, "coverage/rust.json"), JSON.stringify(rust));
        const forged = {
            "crates/sim/src/step.rs": {
                path: "crates/sim/src/step.rs",
                statementMap: {
                    "0": { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } },
                },
                fnMap: {},
                branchMap: {},
                s: { "0": 1 },
                f: {},
                b: {},
            },
        };
        writeFileSync(join(dir, "coverage/forged.json"), JSON.stringify(forged));
        const counts = readCoverage(dir, ["coverage/rust.json", "coverage/forged.json"]);
        expect(counts.get("crates/sim/src/step.rs")).toEqual({ total: 100, covered: 10 });
        const budgets = j(
            "[coverage]\nrust_core_lines = 0.9\nrust_other_lines = 0.5\n",
            "ts_service_lines = 0.7\nmutation_changed = 0.7\n",
        );
        expect(checkCoverage(dir, budgets, counts).some((f) => f.includes("crates/sim"))).toBe(
            true,
        );
    });
});
