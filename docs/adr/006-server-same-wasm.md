# ADR 006: The server runs the same wasm

- **Status:** Decided (Naib, 2026-12-26)
- **Date:** 2026-12-26
- **Sources:** build-plan.md D1 (as amended 2026-12-25), section 6.7; console-release.md section
  6 item 1; spec/abi-v1.md.

## Context

The server reviews games (Lumen verdicts, look checks, certificates) and serves results that a
child then plays in the browser. If the server's engine and the browser's engine ever disagree,
a game proved finishable on the server could be unwinnable on the child's screen. P0-3 also built
a native host library of the `engine` crate, which is faster and could do the same work.

## Decision

Every verdict, certificate and served result comes only from the pinned `.wasm` build the
browser runs, executed in isolated Node worker threads on the server. The native host library
builds per commit for x86-64 and aarch64 and runs the golden tapes in the determinism matrix, so
native and wasm are proved equal, but nothing on the verdict path uses it.

## Consequences

- A verdict always describes the exact build the child plays, by pin.
- Server reviews cost more CPU than native would. Budgets in `budgets.toml` are measured on wasm.
- The native library stays available to tools, the determinism matrix and a future native shell.

## Alternatives considered

- **Native on the server, with wasm spot-checks.** Faster and cheaper, but any divergence the
  spot-checks miss is a verdict that doesn't match play.
- **Wasm by default, native for heavy batch jobs.** Saves time on world packs and background
  builds, but needs every batch result re-checked on wasm before it's served, which gives back
  most of the saving.
