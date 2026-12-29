import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";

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

function files(dir: string, ending: string): string[] {
    const full = join(root, dir);
    if (!existsSync(full)) {
        return [];
    }
    return readdirSync(full, { recursive: true, encoding: "utf8" })
        .filter((name) => name.endsWith(ending) && statSync(join(full, name)).isFile())
        .map((name) => join(dir, name));
}

// The first scaffold of monorepo.md "Layout", less what "Created later by their units" lists
// (engine/live.rs and the M4 modes).
const crates: Record<string, string[]> = {
    schema: [
        "lib.rs",
        "recipe.rs",
        "ops.rs",
        "hash.rs",
        "migrate.rs",
        "binary.rs",
        "index.rs",
        "units.rs",
        "ids.rs",
        "refs.rs",
        "expr.rs",
        "registry.rs",
        "atoms.rs",
        "pack.rs",
        "layout.rs",
        "analysis.rs",
        "text.rs",
        "frame.rs",
        "blocks/things.rs",
        "blocks/stats.rs",
        "blocks/rules.rs",
        "blocks/behaviours.rs",
        "blocks/states.rs",
        "blocks/schedules.rs",
        "blocks/spawners.rs",
        "blocks/slots.rs",
        "blocks/graphs.rs",
        "blocks/controls.rs",
        "blocks/view.rs",
    ],
    sim: [
        "lib.rs",
        "math.rs",
        "rng.rs",
        "world.rs",
        "step.rs",
        "seats.rs",
        "rig.rs",
        "spaces.rs",
        "refs.rs",
        "tape.rs",
        "query.rs",
        "cost.rs",
        "state_hash.rs",
        "frame.rs",
        "pack.rs",
        "modes/collide.rs",
        "modes/none.rs",
        "modes/path.rs",
        "modes/grid.rs",
        "modes/plat2d.rs",
        "modes/free2d.rs",
        "modes/char3d.rs",
        "blocks/stats.rs",
        "blocks/rules.rs",
        "blocks/behaviours.rs",
        "blocks/states.rs",
        "blocks/schedules.rs",
        "blocks/spawners.rs",
        "blocks/slots.rs",
        "blocks/graphs.rs",
        "blocks/controls.rs",
        "blocks/outcome.rs",
        "blocks/view.rs",
    ],
    script: ["lib.rs", "bytecode.rs", "verify.rs", "interp.rs", "api.rs", "needs.rs", "pass.rs"],
    lumen: [
        "lib.rs",
        "verdict.rs",
        "effects.rs",
        "subset.rs",
        "goals.rs",
        "providers.rs",
        "reach.rs",
        "planner.rs",
        "search.rs",
        "sample.rs",
        "bot.rs",
        "seats.rs",
        "findings.rs",
        "fix.rs",
        "certify.rs",
        "probes.rs",
        "admit.rs",
    ],
    art: [
        "lib.rs",
        "parts.rs",
        "shapes.rs",
        "finish.rs",
        "palettes.rs",
        "tokens.rs",
        "overlay.rs",
        "contrast.rs",
    ],
    render: [
        "lib.rs",
        "frame.rs",
        "framing.rs",
        "webgl2.rs",
        "cpu.rs",
        "ink2d.rs",
        "toon3d.rs",
        "mesh.rs",
        "pack.rs",
        "text.rs",
        "diff.rs",
        "pick.rs",
        "glyphs.rs",
        "hud.rs",
        "look.rs",
    ],
    engine: ["lib.rs", "abi.rs", "sim.rs", "review.rs", "render.rs", "schema.rs", "native.rs"],
    cli: ["main.rs"],
};

const libraries = ["schema", "sim", "script", "lumen", "art", "render", "engine"];

// monorepo.md "Packages and apps"; ui, overlays and brand are Solid packages.
const packages = [
    "spec",
    "engine",
    "protocol",
    "mechanics",
    "client",
    "agents",
    "db",
    "ui",
    "overlays",
    "images",
    "brand",
];
const solid = new Set(["ui", "overlays", "brand"]);
const apps = ["web", "server"];

// monorepo.md "Crates": schema <- sim <- script <- lumen; schema <- art <- render; engine on all
// of these; cli on everything. render never depends on sim.
const allowed: Record<string, string[]> = {
    schema: [],
    sim: ["schema"],
    script: ["schema", "sim"],
    lumen: ["schema", "sim", "script"],
    art: ["schema"],
    render: ["schema", "art"],
    engine: ["schema", "sim", "script", "lumen", "art", "render"],
    cli: ["schema", "sim", "script", "lumen", "art", "render", "engine"],
};

function crateOf(path: unknown): string | undefined {
    if (typeof path !== "string") {
        return undefined;
    }
    const name = path.replace(/\/+$/, "").split("/").pop() ?? "";
    return name in crates ? name : undefined;
}

// Internal dependencies by the crate folder their path names, through the workspace table too.
function internalDependencies(crate: string): string[] {
    const manifest = toml(`crates/${crate}/Cargo.toml`);
    const shared = ((toml("Cargo.toml")["workspace"] as Table)["dependencies"] ?? {}) as Table;
    const names = new Set<string>();
    for (const key of ["dependencies", "build-dependencies"]) {
        const table = manifest[key];
        if (typeof table !== "object" || table === null) {
            continue;
        }
        for (const [name, spec] of Object.entries(table as Table)) {
            const entry = typeof spec === "object" && spec !== null ? (spec as Table) : {};
            const inherited =
                entry["workspace"] === true ? (shared[name] as Table | undefined) : undefined;
            const found = crateOf(entry["path"]) ?? crateOf(inherited?.["path"]);
            if (found !== undefined) {
                names.add(found);
            }
        }
    }
    return [...names].sort();
}

// The functions of spec/abi-v1.md 4.1, which the native host's C ABI carries (ADR 011 amended).
const abi = [
    "abi_version",
    "regions_ptr",
    "prepare",
    "load",
    "seat_capacity",
    "pads_ptr",
    "seat_event",
    "step",
    "frame_ptr",
    "snapshot_len",
    "snapshot_into",
    "restore_from",
    "hash64",
    "hash_groups",
    "hash256",
    "query",
    "trace",
];

describe("the skeleton's tree (P0-3, monorepo.md Layout)", () => {
    it("has every crate of the first scaffold with its entry file and concept files", () => {
        const missing: string[] = [];
        for (const [crate, list] of Object.entries(crates)) {
            for (const path of [
                `crates/${crate}/Cargo.toml`,
                ...list.map((f) => `crates/${crate}/src/${f}`),
            ]) {
                if (!existsSync(join(root, path))) {
                    missing.push(path);
                }
            }
        }
        expect(missing).toEqual([]);
    });

    it("makes the crates workspace members", () => {
        const workspace = toml("Cargo.toml")["workspace"] as Table;
        expect(workspace["members"]).toContain("crates/*");
    });

    it("has every package and app with its one entry file", () => {
        const missing: string[] = [];
        for (const name of packages) {
            const entry = solid.has(name) ? "src/index.tsx" : "src/index.ts";
            for (const path of [`packages/${name}/package.json`, `packages/${name}/${entry}`]) {
                if (!existsSync(join(root, path))) {
                    missing.push(path);
                }
            }
        }
        for (const name of apps) {
            for (const path of [`apps/${name}/package.json`, `apps/${name}/src`]) {
                if (!existsSync(join(root, path))) {
                    missing.push(path);
                }
            }
        }
        expect(missing).toEqual([]);
        for (const name of packages) {
            const manifest = JSON.parse(text(`packages/${name}/package.json`)) as Table;
            expect(manifest["name"]).toBe(`@wishbox/${name}`);
        }
    });

    // build-plan.md 7.3: the "e2e flows on cassettes" suite runs `pnpm turbo run e2e:commit`, which
    // reaches only workspace packages, so the end-to-end flow runs only if harness/flows is one.
    it("puts the end-to-end flows in the pnpm workspace", () => {
        const workspace = parseYaml(text("pnpm-workspace.yaml")) as { packages?: string[] };
        const globs = workspace.packages ?? [];
        expect(globs.some((glob) => glob === "harness/flows" || glob === "harness/*")).toBe(true);
        const manifest = JSON.parse(text("harness/flows/package.json")) as Table;
        expect((manifest["scripts"] as Table)["e2e:commit"]).toBeTypeOf("string");
    });

    it("points crate dependencies one way", () => {
        for (const crate of Object.keys(crates)) {
            const deps = internalDependencies(crate);
            for (const dep of deps) {
                expect(allowed[crate], `${crate} depends on ${dep}`).toContain(dep);
            }
        }
        expect(internalDependencies("engine")).toEqual([...(allowed["engine"] ?? [])].sort());
        expect(internalDependencies("render")).not.toContain("sim");
    });
});

describe("the frozen interfaces (P0-3, 7.1 step 1, ADR 019)", () => {
    it("commits a cargo public-api snapshot for every library crate", () => {
        for (const crate of libraries) {
            const path = `crates/${crate}/public-api.txt`;
            expect(existsSync(join(root, path)), path).toBe(true);
            expect(text(path).trim().length, path).toBeGreaterThan(0);
        }
    });

    it("commits an api-extractor report for every package", () => {
        for (const name of packages) {
            const config = `packages/${name}/api-extractor.json`;
            expect(existsSync(join(root, config)), config).toBe(true);
            const reports = files(`packages/${name}/etc`, ".api.md");
            expect(reports, `packages/${name}/etc`).not.toEqual([]);
            expect(reports.every((report) => text(report).includes("@wishbox/"))).toBe(true);
        }
    });

    it("commits the generated C header of the native host with every ABI function", () => {
        const headers = files("crates/engine", ".h");
        expect(headers).not.toEqual([]);
        const header = headers.map(text).join("\n");
        for (const name of [...abi, "review_begin", "review_poll", "review_out_ptr"]) {
            expect(header, name).toMatch(new RegExp(String.raw`\b\w*${name}\s*\(`));
        }
    });

    it("keeps the Rust public API of engine's native host in its snapshot", () => {
        const api = text("crates/engine/public-api.txt");
        expect(api).toMatch(/\bGame\b/);
        expect(api).toMatch(/\bReviewer\b/);
    });
});

describe("no RefCell, Rc or trait objects in sim and lumen (B3)", () => {
    it("finds none in the sim and lumen sources", () => {
        const sources = [...files("crates/sim", ".rs"), ...files("crates/lumen", ".rs")];
        expect(sources.length).toBeGreaterThan(0);
        for (const path of sources) {
            expect(text(path), path).not.toMatch(/\bRefCell\b|\bRc\s*</);
            expect(text(path), path).not.toMatch(/\bdyn\s+[A-Za-z_]/);
        }
    });
});
