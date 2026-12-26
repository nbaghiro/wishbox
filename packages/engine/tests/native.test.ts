import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

// A1 and oracle O11: `wbx` runs through the native host library, and `corpus --compare-wasm`
// runs every corpus recipe through it and through sim.wasm, prints a line per case that starts
// with the case id, and fails on the first unequal hash.
describe("the native host against sim.wasm (A1, O11, P0-3)", () => {
    it("gives the skeleton recipes equal hashes through the native host and sim.wasm", () => {
        const wbx = spawnSync(
            "cargo",
            ["run", "--release", "--locked", "--bin", "wbx", "--", "corpus", "--compare-wasm"],
            { cwd: root, encoding: "utf8", timeout: 600_000 },
        );
        expect(wbx.error).toBeUndefined();
        expect(wbx.stderr).not.toMatch(/mismatch|differ/i);
        expect(wbx.status).toBe(0);
        expect(wbx.stdout).toMatch(/^skeleton\s/m);
        expect(wbx.stdout).toMatch(/^skeleton-win\s/m);
    }, 600_000);
});
