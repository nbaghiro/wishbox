import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import prettier from "prettier";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { parseExceptions } from "../src/index.ts";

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
        const named = readdirSync(join(root, ".github/workflows"))
            .map((f) => readFileSync(join(root, ".github/workflows", f), "utf8"))
            .flatMap((body) => body.match(/\btools\/[\w./-]*(Cargo\.toml|\.sh)\b/g) ?? []);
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
});

describe("the founder-owned files (sections 6.8 and 7.2, G1, A8)", () => {
    it("holds every budget section and line of section 6.8", () => {
        const plan = text("docs/build-plan.md");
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

    it("puts the protected files and every file that can switch a check off behind the founder", () => {
        const rulesInOrder = text("CODEOWNERS")
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.length > 0 && !line.startsWith("#"))
            .map((line) => {
                const [pattern = "", ...owners] = line.split(/\s+/);
                return { pattern, owners };
            });
        const matches = (pattern: string, path: string): boolean => {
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
        const owners = (path: string): string[] => {
            let found: string[] = [];
            for (const rule of rulesInOrder) {
                if (matches(rule.pattern, path)) {
                    found = rule.owners;
                }
            }
            return found;
        };
        for (const path of [
            "budgets.toml",
            "tools/guard/exceptions.toml",
            "harness/corpus/known-failures.toml",
            "harness/corpus/verdicts/goose-solo.json",
            "harness/cassettes/turns/abc.json",
            "docs/adr/001-plan-of-record.md",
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
        ]) {
            expect(owners(path), path).toContain("@nbaghiro");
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
            "docs/build-plan.md",
            "docs/monorepo.md",
            "budgets.toml",
            "known-failures.toml",
            "exceptions.toml",
        ]) {
            expect(claude, needle).toContain(needle);
        }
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
});

describe("CI tiers (section 6.9, A1, A5)", () => {
    type Step = { if?: string; run?: string };
    type Job = { "runs-on"?: unknown; strategy?: unknown; uses?: string; steps?: Step[] };
    type Workflow = { on?: unknown; jobs?: Record<string, Job> };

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

    it("runs pnpm install and pnpm check on every push and pull request", () => {
        const perCommit = workflows().filter((w) => {
            const t = triggers(w.parsed);
            return "push" in t && "pull_request" in t;
        });
        expect(perCommit.length).toBeGreaterThan(0);
        const runs = perCommit.flatMap((w) =>
            Object.values(w.parsed.jobs ?? {}).flatMap((job) =>
                (job.steps ?? []).map((s) => s.run ?? ""),
            ),
        );
        expect(runs.some((r) => /pnpm install/.test(r))).toBe(true);
        expect(runs.some((r) => /pnpm check/.test(r))).toBe(true);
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
        const nativeJobs = workflows().flatMap((w) =>
            Object.entries(w.parsed.jobs ?? {})
                .filter(([id]) => /native/i.test(id))
                .map(([, job]) => JSON.stringify(job)),
        );
        expect(nativeJobs.length).toBeGreaterThan(0);
        const seen = new Set<string>();
        for (const body of nativeJobs) {
            for (const [label, [os, arch]] of Object.entries(labels)) {
                if (body.includes(`"${label}"`)) {
                    seen.add(os);
                    seen.add(arch);
                }
            }
        }
        expect([...seen].sort()).toEqual(["arm64", "linux", "macos", "x64"]);
        expect(workflows().some((w) => w.body.includes("wasm32-unknown-unknown"))).toBe(true);
    });

    // The jobs' steps only, so a comment naming a tool doesn't count as running it.
    const tier = (kind: "commit" | "nightly" | "weekly"): string =>
        workflows()
            .filter(({ parsed }) => {
                const t = triggers(parsed);
                if (kind === "commit") {
                    return "push" in t && "pull_request" in t;
                }
                const days = crons(parsed).map((c) => c.trim().split(/\s+/)[4] ?? "");
                return days.some((d) => (kind === "nightly" ? d === "*" : /^\d$/.test(d)));
            })
            .map(({ parsed }) => JSON.stringify(parsed.jobs ?? {}))
            .join("\n");

    it("runs knip, both public API diffs, coverage and the instruction-count budget per commit", () => {
        const commit = tier("commit");
        expect(commit).toMatch(/\bknip\b/);
        expect(commit).toMatch(/api-extractor/);
        expect(commit).toMatch(/cargo public-api/);
        expect(commit).toMatch(/cargo llvm-cov/);
        expect(commit).toMatch(/coverage-v8|coverage\.provider[= ]v8/);
        expect(commit).toMatch(/instruction/i);
    });

    it("runs mutation testing on changed files nightly and in full weekly", () => {
        const nightly = tier("nightly");
        const weekly = tier("weekly");
        for (const [name, body] of [
            ["nightly", nightly],
            ["weekly", weekly],
        ]) {
            expect(body, name).toMatch(/stryker/i);
            expect(body, name).toMatch(/cargo mutants/);
        }
        expect(nightly).toMatch(/--in-diff|--since|--incremental|changed/);
    });

    it("checks codegen drift through one command in the hook and in CI", () => {
        const hook = readFileSync(join(root, ".githooks/pre-commit"), "utf8")
            .split("\n")
            .filter((line) => !line.trim().startsWith("#"));
        const ci = workflows().flatMap(({ parsed }) =>
            Object.values(parsed.jobs ?? {}).flatMap((job) =>
                (job.steps ?? []).flatMap((s) => (s.run ?? "").split("\n")),
            ),
        );
        const commands = [...hook, ...ci]
            .map((line) => line.trim())
            .filter((line) => /\bcodegen\b/.test(line));
        expect(commands.length).toBeGreaterThanOrEqual(2);
        expect(new Set(commands).size, commands.join("\n")).toBe(1);
    });

    it("leaves the protected-file check to the reviewer on the branch, with no unit pull requests (7.1 step 3)", () => {
        for (const { file, body } of workflows()) {
            expect(body, file).not.toContain("--protected");
            expect(body, file).not.toMatch(/head_ref[^\n]*unit\//);
            expect(body, file).not.toMatch(/Wishbox-Agent/);
        }
    });

    it("builds wasm with the immediate-abort panic strategy, not the retired std feature", () => {
        const config = text(".cargo/config.toml");
        expect(config).not.toMatch(/build-std-features=[^"]*panic_immediate_abort/);
        expect(`${config}\n${text("Cargo.toml")}`).toMatch(/immediate-abort/);
    });

    // A job's text with the repo files it names, so a step may call a script or a scratch crate.
    // Tests and docs are left out, since they describe the plants rather than plant them.
    function filesUnder(path: string): string[] {
        if (statSync(path).isFile()) {
            return [path];
        }
        return readdirSync(path).flatMap((name) => filesUnder(join(path, name)));
    }

    function withReferences(job: Job): string {
        const body = JSON.stringify(job);
        const named = [...new Set(body.match(/[\w.-]+(?:\/[\w.-]+)+/g) ?? [])]
            .map((p) => join(root, p))
            .filter((p) => existsSync(p))
            .flatMap((p) => (p.endsWith("Cargo.toml") ? filesUnder(dirname(p)) : filesUnder(p)))
            .filter((p) => !/\/(tests|docs|node_modules)\/|\.test\.|\.md$/.test(p));
        return [body, ...[...new Set(named)].map((p) => readFileSync(p, "utf8"))].join("\n");
    }

    const perCommitJobs = (): Job[] =>
        workflows()
            .filter(({ parsed }) => {
                const t = triggers(parsed);
                return "push" in t && "pull_request" in t;
            })
            .flatMap(({ parsed }) => Object.values(parsed.jobs ?? {}));

    it("plants each float violation of ABI-15 in a scratch crate and runs clippy on it now", () => {
        const plants: [string, RegExp][] = [
            ["an f32 field", /\w+\s*:\s*f32\b/],
            ["f64::sin", /\bf64\s*::\s*sin\b/],
            ["f64::mul_add", /\bf64\s*::\s*mul_add\b/],
            ["f64::min", /\bf64\s*::\s*min\b/],
            ["the method form x.min(y)", /\b\w+\s*\.\s*min\s*\(\s*\w+\s*\)/],
            ["a float as cast", /\bas\s+[iu](8|16|32|64|128|size)\b/],
        ];
        const jobs = perCommitJobs().map(withReferences);
        const missing = plants
            .filter(
                ([, plant]) => !jobs.some((body) => /cargo clippy/.test(body) && plant.test(body)),
            )
            .map(([name]) => name);
        expect(missing, "plants no per-commit clippy job carries").toEqual([]);
        const planting = perCommitJobs().filter((job) => {
            const body = withReferences(job);
            return /cargo clippy/.test(body) && plants.every(([, plant]) => plant.test(body));
        });
        expect(planting.length).toBeGreaterThan(0);
        for (const job of planting) {
            for (const step of (job.steps ?? []).filter((s) => /clippy/.test(s.run ?? ""))) {
                expect(step.if ?? "", step.run).not.toMatch(/crates\//);
            }
        }
    });

    it("fails a per-commit job when coverage falls below the budgets.toml [coverage] lines", () => {
        const gated = perCommitJobs().filter((job) => {
            const steps = JSON.stringify(job.steps ?? []);
            return /llvm-cov|coverage/.test(steps) && /budgets\.toml/.test(withReferences(job));
        });
        expect(gated.length).toBeGreaterThan(0);
    });

    // Each `pnpm validate --tier <tier>` a workflow's steps run, by the kind of trigger.
    const validated = (kind: "commit" | "nightly" | "weekly"): string[] =>
        [...tier(kind).matchAll(/pnpm validate --tier ([\w-]+)/g)].map((m) => m[1] ?? "");

    it("calls one validation command with a tier from every schedule (section 6.10)", () => {
        const scripts = table(json("package.json")["scripts"]);
        expect(typeof scripts["validate"]).toBe("string");
        const quick = validated("commit");
        expect(quick.length).toBeGreaterThan(0);
        expect(new Set(quick)).toEqual(new Set(["quick"]));
        expect(validated("nightly")).toEqual(expect.arrayContaining(["commit", "nightly"]));
        expect(validated("weekly")).toContain("weekly");
    });

    it("registers each 6.9 job that has no unit yet as a suite of its tier (section 6.10)", () => {
        const tiers = ["quick", "pre-commit", "commit", "nightly", "weekly", "release"];
        const suites: Table[] = [];
        const collect = (value: unknown): void => {
            if (Array.isArray(value)) {
                value.forEach(collect);
            } else if (typeof value === "object" && value !== null) {
                const entry = value as Table;
                if (Array.isArray(entry["tiers"])) {
                    suites.push(entry);
                }
                Object.values(entry).forEach(collect);
            }
        };
        expect(existsSync(join(root, "harness/suites.toml"))).toBe(true);
        collect(toml("harness/suites.toml"));
        expect(suites.length).toBeGreaterThan(0);
        for (const suite of suites) {
            for (const t of suite["tiers"] as unknown[]) {
                expect(tiers, JSON.stringify(suite)).toContain(t);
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
            const found = suites.some(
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
    });
});
