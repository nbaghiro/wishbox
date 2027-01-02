import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, gzipSync } from "node:zlib";
import { loadRender } from "@wishbox/engine";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

// The size gate of P0-6 (build-plan.md 4.1, A4, D9, ADR 010 section 6): every `[size]` line in
// budgets.toml is set from measurement, and the four wasm builds as `@wishbox/engine` ships them
// stay inside their lines. Sizes are gzipped bytes at the highest compression level.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

type Table = Record<string, unknown>;

const builds = ["sim", "review", "render", "schema"] as const;
const lines = [
    "sim_wasm",
    "review_wasm",
    "render_wasm",
    "schema_wasm",
    "first_load_tier3",
    "live_worker_bundle",
] as const;

// live-play.md 6.2, proposed (pending Naib): the live Worker carries the current engine release
// and the one before it.
const carriedSimBuilds = 2;

const reportPath = ".docs/reports/P0-6-sizes-and-budgets.md";

function text(path: string): string {
    return readFileSync(join(root, path), "utf8");
}

function sizeTable(): Table {
    const budgets = parseToml(text("budgets.toml"));
    const size = budgets["size"];
    if (typeof size !== "object" || Array.isArray(size) || size instanceof Date) {
        throw new Error("budgets.toml has no [size] table");
    }
    return size;
}

function line(name: string): number {
    const value = sizeTable()[name];
    if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new Error(`budgets.toml [size] ${name} is not an integer`);
    }
    return value;
}

function gzipped(build: string): number {
    const path = join(root, "packages/engine/dist", `${build}.wasm`);
    if (!existsSync(path)) {
        throw new Error(`${build}.wasm is not built: run the @wishbox/engine build first`);
    }
    return gzipSync(readFileSync(path), { level: constants.Z_BEST_COMPRESSION }).length;
}

function report(): string {
    expect(existsSync(join(root, reportPath)), `${reportPath} is not written`).toBe(true);
    return text(reportPath);
}

function reportRows(): Map<string, { measured: number; ceiling: number }> {
    const rows = new Map<string, { measured: number; ceiling: number }>();
    for (const row of report().split("\n")) {
        const cells = row
            .split("|")
            .slice(1, -1)
            .map((cell) => cell.trim().replaceAll("`", ""));
        const [name, measured, ceiling] = cells;
        if (
            cells.length < 3 ||
            name === undefined ||
            !(lines as readonly string[]).includes(name)
        ) {
            continue;
        }
        rows.set(name, {
            measured: Number((measured ?? "").replaceAll(",", "")),
            ceiling: Number((ceiling ?? "").replaceAll(",", "")),
        });
    }
    return rows;
}

describe("size lines", () => {
    it("sets every size line in budgets.toml from measurement", () => {
        for (const name of lines) {
            expect(line(name), `budgets.toml [size] ${name}`).toBeGreaterThan(0);
        }
    });

    it("keeps each of the four wasm builds within its size line", () => {
        for (const build of builds) {
            const bytes = gzipped(build);
            const ceiling = line(`${build}_wasm`);
            expect(ceiling, `${build}_wasm is unset`).toBeGreaterThan(0);
            expect(
                bytes,
                `${build}.wasm is ${String(bytes)} gzipped bytes, over its line of ${String(ceiling)}`,
            ).toBeLessThanOrEqual(ceiling);
        }
    });

    it("sizes the live Worker bundle line to hold every carried sim build", () => {
        const sim = gzipped("sim");
        expect(line("live_worker_bundle")).toBeGreaterThan(carriedSimBuilds * sim);
    });

    it("sizes the first-load line to hold the play page's sim and render builds", () => {
        expect(line("first_load_tier3")).toBeGreaterThan(gzipped("sim") + gzipped("render"));
    });
});

describe("the size gate", () => {
    it("measures the same build files the engine package loads", async () => {
        const renderer = await loadRender("cpu");
        expect(renderer).toBeDefined();
        expect(gzipped("render")).toBeGreaterThan(0);
    });

    it("runs the size gate in the per-commit tier over the engine's shipped builds", () => {
        const suites = parseToml(text("harness/suites.toml"))["suite"];
        expect(Array.isArray(suites)).toBe(true);
        const gate = (suites as Table[]).find(
            (suite) =>
                typeof suite["command"] === "string" &&
                /\bturbo run budgets\b/.test(suite["command"]) &&
                Array.isArray(suite["tiers"]) &&
                suite["tiers"].includes("commit"),
        );
        expect(gate, "no commit-tier suite runs the budgets task").toBeDefined();

        const workspace = parseYaml(text("pnpm-workspace.yaml")) as { packages?: string[] };
        expect(workspace.packages ?? []).toContain("harness/budgets");

        const manifest = JSON.parse(text("harness/budgets/package.json")) as {
            scripts?: Record<string, string>;
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        expect(manifest.scripts?.["budgets"]).toMatch(/^vitest run$/);
        const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
        expect(dependencies["@wishbox/engine"]).toBe("workspace:*");
    });
});

describe("the P0-6 report", () => {
    it("sets each size line to its recorded measurement plus 10%", () => {
        const rows = reportRows();
        for (const name of lines) {
            const row = rows.get(name);
            expect(row, `${reportPath} has no row for ${name}`).toBeDefined();
            if (row === undefined) {
                continue;
            }
            expect(row.measured, `${name} measured`).toBeGreaterThan(0);
            expect(row.ceiling, `${name} ceiling`).toBe(Math.ceil(row.measured * 1.1));
            expect(line(name), `budgets.toml [size] ${name}`).toBe(row.ceiling);
        }
    });

    it("names the device and workload of its measurements", () => {
        const written = report();
        expect(written).toMatch(/^Device: \S.*$/m);
        expect(written).toMatch(/^Workload: \S.*$/m);
        expect(written).toMatch(/^Profile: \S.*$/m);
    });

    it("answers whether one simulation build carries 2D and 3D within budget", () => {
        const written = report();
        const heading = written.search(/^## One simulation build for 2D and 3D \(D9\)$/m);
        expect(heading, "no D9 answer section").toBeGreaterThanOrEqual(0);
        const section = written.slice(heading).split(/\n## /)[0] ?? "";
        expect(section).toMatch(/^Answer: (one simulation build|a separate 3D build)\.?$/m);
    });
});
