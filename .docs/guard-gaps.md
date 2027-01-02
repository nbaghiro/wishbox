# Guard gaps

P0-2 was accepted on 2026-12-25 after six review rounds. Each round's reviewer probed the guard
with planted changes and found further ways to weaken a check without it noticing. The guard
reads text, so a determined search will keep finding more, and holding every later unit until a
review came back clean would have stalled the engine. These are the findings still open from the
last review, ranked by how likely an agent is to hit them while trying to get a unit green. OPS-7
fixes them during M1, highest first.

Until OPS-7 lands, the per-unit reviewer is the backstop: it diffs every build commit against the
tests agent's last commit and reads the full diff, so a change to any file listed here shows up
in review even where the guard is silent.

## High: an agent chasing a green tier could do these by accident or on purpose

1. **Shared configs are editable in place.** The protected-file check leaves out
   `packages/config/**`, the root configs, `turbo.json`, `package.json`, `Cargo.toml`,
   `.cargo/config.toml`, `deny.toml`, `supply-chain/` and the workflows. Turning a lint rule off in
   `packages/config/eslint.config.js` or adding `noCheck` to the tsconfig passes every tier. Fix:
   add them to `protect.ts`, so a build commit that touches them fails review unless the unit's
   row names the change.
2. **ESLint's bulk-suppressions file.** ESLint 10 reads `eslint-suppressions.json` from the working
   directory, so `eslint --suppress-all` silences any error. Ban the file everywhere and list it in
   CODEOWNERS.
3. **Root scripts can be neutered.** Pipes through `sed`, `grep`, `sort` or `wc` mask a failure,
   `a; b` masks `a` because scripts run without `-e`, and flags such as `tsc --version` turn a
   check into a no-op. Fix: pin the root `check`, `lint`, `typecheck` and `test` scripts exactly in
   the repo tests, the way the guard's own test script already is.
4. **A turbo filter can empty the run.** `turbo run check --filter=[HEAD]` plans no tasks on a
   clean checkout. Allow git-range filters only in the hook.
5. **Packages without a `test` or `mutate` script drop out.** `pnpm check`, the pre-commit unit
   tests and mutation silently skip them. Require both scripts in every workspace package that has
   tests, and widen the coverage gate past the five units it names.
6. **Test scripts that pass failing tests.** `vitest run --update` rewrites a failing snapshot, and
   `"test": "node -e 0"` runs nothing. Pin each package's test script to the shared form.

## Medium: deliberate tricks that need several steps

7. **Code hidden from clippy by a build script.** A `build.rs` that sets a cfg only when clippy
   isn't the wrapper ships code clippy never sees. Ban `rustc-cfg` output from build scripts except
   in `crates/engine`, and apply the variable bans to `.rs` files.
8. **Feature sets.** Clippy runs with `--all-features` and tests with the defaults, so code behind
   `cfg(not(feature = ...))` or a file-level `#![cfg(feature = ...)]` escapes one or the other. Run
   both feature sets in both, or ban features in the core crates until one is needed.
9. **`.docs/design/` can be compiled in.** The guard skips the folder, but `#[path]` and TypeScript
   imports can reach it. Ban any import or module path into `.docs/`.
10. **Compiler and test-result variables.** `RUSTC`, `RUSTDOC`, `CARGO_BUILD_RUSTDOC`,
    `CARGO_PROFILE_*`, `INSTA_FORCE_PASS` and `INSTA_UPDATE` aren't banned.
11. **Dependency replacement.** pnpm `patchedDependencies`, `overrides` and `packageExtensions`,
    `patches/*.patch`, Cargo `[patch]`, `[source]` replacement and a swapped linker all pass. Ban
    them, or require a CODEOWNERS entry for each.
12. **Workspace membership.** A root `[workspace] exclude`, a nested `[workspace]` in a crate, and
    manifests outside `crates/` and `tools/` (`fuzz/`, `vendor/`) aren't checked, and excluded
    crates drop out of clippy and tests.
13. **Narrowed cargo commands.** `--manifest-path` counts as whole-workspace, `cargo vet
    --store-path`, `cargo machete <dir>` and `cargo mutants --timeout 0.1` pass, argument-array
    spawns are read one string at a time, and Makefiles and justfiles aren't scanned.
14. **Protected list for later expectation files.** Add evals datasets (the sealed held-out split
    first), every file under `harness/flows`, fuzz corpora, `proptest-regressions` and the native
    host C header snapshot before the units that create them start.
15. **Mutation and coverage scope.** Stryker mutates only `src/**/*.ts`, and the line gate counts
    only `<unit>/src/`. Widen both to every source extension and require package code to live in
    `src/`. Flag a tracked `reports/mutation/incremental.json`.

## Low: unusual forms, mostly caught by review

16. **Mock forms.** Aliased `vi`, destructured `stubGlobal`, `vi.fn<T>(impl)`, `Object.defineProperty`
    or `Reflect.set` on `globalThis`, and the packages esmock, pg-mem, memfs, mockdate and
    proxyquire. In Rust: httpmock, wiremock, faux and unimock.
17. **Test skips.** `it["skip"]`, `ctx.skip()`, a destructured `skip`, `it.fails`, Playwright's
    `test.fixme` and `test.fail`, and `playwright.config.*` outside CODEOWNERS.
18. **`any` through JSDoc** in JavaScript files.

## Not verified yet

- The native host build in CI and the Linux targets: main's first CI run after the P0-2 merge is
  the first evidence.
- The guard's own mutation score on the final code: the last reviewer's Stryker run stopped at 772
  of 4,758 mutants with none surviving and 221 timeouts, which count as detected but may be load
  artefacts. OPS-7 reruns it.
