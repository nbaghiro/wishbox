import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// P0-5's reproducible build check (build-plan.md 4.1, 6.7): two clean builds of each of the four
// release wasm builds give the same bytes, and those are the bytes @wishbox/engine ships.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const builds = ["sim", "review", "render", "schema"] as const;

function cleanBuild(build: string): Uint8Array {
    const target = mkdtempSync(join(tmpdir(), `wishbox-${build}-`));
    try {
        const cargo = spawnSync(
            "cargo",
            [
                "build",
                "--release",
                "--target",
                "wasm32-unknown-unknown",
                "-Zbuild-std=std,panic_abort",
                "--locked",
                "--manifest-path",
                join(root, "crates/engine/Cargo.toml"),
                "--features",
                build,
                "--target-dir",
                target,
            ],
            { cwd: root, encoding: "utf8", timeout: 1_200_000 },
        );
        expect(cargo.error).toBeUndefined();
        expect(cargo.status, cargo.stderr).toBe(0);
        return readFileSync(join(target, "wasm32-unknown-unknown/release/engine.wasm"));
    } finally {
        rmSync(target, { recursive: true, force: true });
    }
}

function digest(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString("base64");
}

describe("reproducible wasm builds (P0-5)", () => {
    it("builds each wasm build twice from clean to the same bytes it ships", () => {
        for (const build of builds) {
            const first = cleanBuild(build);
            const second = cleanBuild(build);
            expect(first.length, `${build}.wasm`).toBeGreaterThan(0);
            expect(digest(second), `${build}.wasm differs between two clean builds`).toBe(
                digest(first),
            );
            const shipped = join(root, "packages/engine/dist", `${build}.wasm`);
            expect(existsSync(shipped), `${build}.wasm is not built`).toBe(true);
            expect(digest(readFileSync(shipped)), `the shipped ${build}.wasm`).toBe(digest(first));
        }
    }, 3_600_000);
});
