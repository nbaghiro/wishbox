// Builds the four wasm builds of crates/engine, one feature each, into dist/.

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const builds = ["sim", "review", "render", "schema"];

mkdirSync(join(here, "dist"), { recursive: true });
for (const build of builds) {
    const target = join(root, "target", `wasm-${build}`);
    const result = spawnSync(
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
        { cwd: root, stdio: "inherit" },
    );
    if (result.status !== 0) {
        process.exitCode = 1;
        throw new Error(`the ${build} wasm build failed`);
    }
    copyFileSync(
        join(target, "wasm32-unknown-unknown/release/engine.wasm"),
        join(here, "dist", `${build}.wasm`),
    );
}
