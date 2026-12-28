// The native host runner (D1 as amended, A1): builds the engine's native library for the
// architecture, links native/trace.c against its C ABI and runs every job through `wb_trace`.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Schema } from "@wishbox/engine";
import type { TraceJob, TraceResult } from "@wishbox/trace-compare";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

export type Arch = "x86_64" | "aarch64";

function triple(arch: Arch): string {
    if (process.platform === "darwin") {
        return `${arch}-apple-darwin`;
    }
    if (process.platform === "linux") {
        return `${arch}-unknown-linux-gnu`;
    }
    throw new Error(`no native host target for ${process.platform}`);
}

const host: Arch = process.arch === "arm64" ? "aarch64" : "x86_64";

// The matrix runs the native host on the runner's own architecture. macOS on Apple Silicon can
// also build and run x86-64 under Rosetta 2; Linux runs only its own.
function checkRunnable(arch: Arch): void {
    if (process.platform === "linux" && arch !== host) {
        throw new Error(`a ${host} Linux host can't run the ${arch} native target`);
    }
}

function run(command: string, args: readonly string[]): void {
    const done = spawnSync(command, args, {
        cwd: root,
        encoding: "utf8",
        timeout: 1_800_000,
    });
    if (done.error !== undefined) {
        throw done.error;
    }
    if (done.status !== 0) {
        throw new Error(`${command} ${args.join(" ")} failed:\n${done.stderr}`);
    }
}

const built = new Map<Arch, string>();

// The release native host library for the target, and the runner linked against it.
function runner(arch: Arch): string {
    const found = built.get(arch);
    if (found !== undefined) {
        return found;
    }
    checkRunnable(arch);
    const target = triple(arch);
    run("cargo", [
        "build",
        "--release",
        "--locked",
        "--manifest-path",
        join(root, "crates/engine/Cargo.toml"),
        "--target",
        target,
    ]);
    const lib = join(root, "target", target, "release");
    const exe = join(lib, "wishbox-trace");
    const flags =
        process.platform === "darwin" ? ["-arch", arch === "aarch64" ? "arm64" : arch] : [];
    run("cc", [
        ...flags,
        "-std=c11",
        "-O2",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-I",
        join(root, "crates/engine/include"),
        join(here, "../native/trace.c"),
        "-L",
        lib,
        "-lengine",
        `-Wl,-rpath,${lib}`,
        "-o",
        exe,
    ]);
    built.set(arch, exe);
    return exe;
}

function u32(value: number): Uint8Array {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, value, true);
    return bytes;
}

async function encodeJobs(jobs: readonly TraceJob[]): Promise<Uint8Array> {
    const parts: Uint8Array[] = [u32(jobs.length)];
    for (const job of jobs) {
        const binary = await Schema.toBinary(job.recipe);
        const seed = new Uint8Array(8);
        new DataView(seed.buffer).setBigUint64(0, BigInt.asUintN(64, job.seed), true);
        parts.push(u32(binary.length), binary, seed, u32(job.tape.length), job.tape);
    }
    return Buffer.concat(parts);
}

export async function traceNative(
    arch: Arch,
    jobs: readonly TraceJob[],
): Promise<{ runtime: string; results: TraceResult[] }> {
    const exe = runner(arch);
    const dir = mkdtempSync(join(tmpdir(), "wishbox-trace-"));
    try {
        const input = join(dir, "jobs.bin");
        const output = join(dir, "results.bin");
        writeFileSync(input, await encodeJobs(jobs));
        run(exe, [input, output]);
        const bytes = readFileSync(output);
        let at = 0;
        const next = (): number => {
            const value = bytes.readUInt32LE(at);
            at += 4;
            return value;
        };
        const length = next();
        const runtime = bytes.toString("utf8", at, at + length);
        at += length;
        const results = jobs.map((): TraceResult => {
            const status = next();
            const size = next();
            const out = new Uint8Array(bytes.subarray(at, at + size));
            at += size;
            const count = next();
            const groups = new Uint8Array(bytes.subarray(at, at + count));
            at += count;
            return { status, out, groups };
        });
        return { runtime, results };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
