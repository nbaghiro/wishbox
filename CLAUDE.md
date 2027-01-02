# Working in the Wishbox repo

The plan of record is [.docs/build-plan.md](.docs/build-plan.md), and the layout, toolchain and
rules are in [.docs/monorepo.md](.docs/monorepo.md). The live specs are in `.docs/spec/`, and
`.docs/design/` is an archive that is kept as written. This file only adds what an agent needs
day to day; where it and the plan differ, the plan wins.

## Files agents may not edit

These are owned by the founder through `CODEOWNERS`. On a unit branch, the tests agent reports
the commit its work ends at, and the reviewer runs `guard --protected <that commit>` on the
branch. The branch's own `tools/guard/src` is build code it may have changed, so the reviewer runs
the guard from that commit instead: `git worktree add <dir> <that commit>`, `pnpm install
--offline` in `<dir>`, then `node <dir>/tools/guard/src/cli.ts --protected <that commit>` from the
branch's checkout. It lists every file below that changed, moved or was deleted after that
commit, and any listed file fails review, so a build agent stops and asks for an approved change
instead. Inline Rust tests count as test files too: the `#[cfg(test)]` items with the attributes
above them, bare `#[test]` items, `tests` modules and doctests already in a `src/` file may not
change after that commit, and neither may a file that one of those test modules loads by name or
`#[path]`, the `mod` line that compiles a file holding them, a package's `api-extractor.json` or
a path a suite `needs`.

- `budgets.toml`
- `harness/corpus/known-failures.toml` and the rest of `harness/corpus/` (expected verdicts,
  goldens, tapes)
- `harness/cassettes/`
- `harness/suites.toml`, the one list of what CI and the hook run
- `tools/guard/exceptions.toml`
- `harness/invariants.toml` and every test file (`tests/` folders, `tests.rs`, `*.test.ts`, `*.spec.ts`)
  and snapshot (`__snapshots__/`, `snapshots/*.snap`)
- the planted-bug assets in `tools/guard/plants/` (`plant.sh` and the crate's sources; its
  `Cargo.toml` is a manifest, below)
- the harness oracles (`harness/sessions/oracles.ts`, `harness/sessions/oracles/`, and the same
  under `harness/sessions/src/`), which the tests agent writes; the driver, faults and shrinker
  beside them are build code
- interface entry files (`crates/*/src/lib.rs`, `packages/*/src/index.ts`, and
  `src/index.tsx` in the Solid packages `ui`, `overlays` and `brand`) and the public API
  snapshots (`crates/*/public-api.txt`, `packages/*/etc/*.api.md`), which change only through an
  approved interface PR

`CODEOWNERS` also covers every config that can switch a check off: the Rust configs at the root,
`.cargo/`, `turbo.json`, `packages/config/`, the root `eslint.config.js`, `harness/suites.toml`,
`.github/`, `.githooks/`, `infra/` and `tools/guard/`, and wherever they sit in the tree,
`rust-toolchain`, `api-extractor.json`, `vitest.config.*`, `vite.config.*`, `vitest.workspace.*`,
`tsconfig*.json`, `package.yaml` and `.npmrc`. It also covers the test files, snapshots and
oracles above and every crate and tool manifest. The manifests stay outside the freeze: new
crates and dependencies go to founder review (build-plan.md 7.2), and the guard checks every lint
table and rejects a manifest that turns off a test target.

## Commits

One line, imperative and specific, no body. A unit's commits start with its id (`P0-5: ...`);
plan, doc and tooling commits have no prefix. No `Co-Authored-By` line or other attribution,
whoever writes the commit: `.githooks/commit-msg` rejects one, and `--no-verify` is never used.

## Code

- One longer file per concept, one entry file per crate or package, at most one level of feature
  folders inside `src/`.
- 4-space indentation and double quotes everywhere. Rust uses rustfmt; TypeScript uses Prettier
  from `packages/config`.
- Every TypeScript config lives in `packages/config` (ESLint, Prettier, `tsconfig`, Knip and
  Stryker). The root `eslint.config.js` is a one-line re-export of `@wishbox/config/eslint`, so
  the command line finds it; don't add rules to it. ESLint and Prettier look for a config from
  each file's own folder upwards, so a config deeper in the tree would replace the shared one for
  the files beside it. The guard rejects any `eslint.config.*`, `.prettierrc*`,
  `prettier.config.*`, `.editorconfig`, `clippy.toml`, `rustfmt.toml` (dotted or not) or
  `.cargo/config.toml` outside the root and `packages/config`, any `.cargo/config` (Cargo reads
  it before `config.toml`), any `tsconfig` that turns a strict flag off or allows unreachable
  code or unused labels, any Vitest, Vite or Turborepo config below the root, any `package.yaml`
  or `rust-toolchain` file, a `"prettier"` key in a nested `package.json`, a Node preload in
  `pnpm-workspace.yaml` or `.npmrc`, and an `api-extractor.json` that turns off or moves the
  API report.
- Rustflags in any variable or Cargo config never lower a lint or add a crate attribute
  (`-Zcrate-attr`), and nothing sets a rustc wrapper, `CLIPPY_CONF_DIR`, `RUSTUP_TOOLCHAIN`,
  `NODE_OPTIONS`, a test runner (`runner`, `CARGO_TARGET_<triple>_RUNNER`), a cargo alias other
  than `wasm` (`CARGO_ALIAS_*` included), `[env]`, `PROPTEST_*` or pnpm's script shell
  (`scriptShell`, `pnpm_config_script_shell`). The guard reads Cargo configs as Cargo parses them,
  escapes and quoted keys included, and no `mutants.toml` exists. The commands in `harness/suites.toml`, `package.json` scripts, workflows,
  hooks, shell scripts with or without an extension, and the strings a script hands to `exec` or
  `spawn` never lower a lint, swallow a failure (`|| true`, `; exit 0`, a pipe into `cat` or
  `tee`, `if`, `!`, `&`, `set +e`, `continue-on-error`) or pass a flag that narrows a check
  (`--passWithNoTests`, `-t`, `--quiet`, `--noCheck`, `--dry`, `cargo test --lib`, clippy
  without `--all-targets`, `cargo fmt` without `--check`, and the like), and each runs over the
  whole tree: no file or test-name filters, `-p`, `--shard`, `--changed`, `--filter` other than a
  git range, `cargo deny check <one>`, `knip --no-exit-code`, `api-extractor --local` or `node
--import`. A suite or script never starts with `true`, `:`, `exit` or `echo`, and a hook never
  ends early with `exit` or `exec true`. A workflow job or step has no `if` other than `always()`
  or a matrix switch, no `shell` other than `bash`, no matrix `exclude`, and a trigger never filters
  paths, branches, tags or event types. The guard checks each.
- Every crate and tool manifest has `[lints] workspace = true`, lowers no level in any TOML form
  and turns off no test target (`test = false`, `doctest = false`, `autotests = false`,
  `required-features` on a test); the guard fails one that does. The root table denies every
  lint A8 and abi-v1.md 2.4 name.
- No code is compiled only for clippy, only outside it or only outside coverage (`cfg(clippy)`,
  `cfg(not(coverage))`), no `cfg_select!`, no cfg that is never true (`cfg(any())`), no
  attribute built from a macro argument, and `include!` and `#[path]` take only a `.rs` file, so
  the guard sees all the Rust that builds. The rust suite runs clippy in the dev and release
  profiles and for `wasm32-unknown-unknown`, with `--all-features`.
- Comments only where the code can't say it.
- No suppressions of any kind: no `#[allow]`, `#[expect]`, `#[warn]`, clippy tool attributes such
  as `#![clippy::msrv]`, `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck` (in any
  case), `any`, `as unknown as` or `as never as`, no coverage or mutation directives (Stryker, V8,
  c8 and Istanbul comments, `#[coverage(off)]`, `#[mutants::skip]`), no knip `@public` or
  `@internal` tags, no `[package.metadata.cargo-machete]`, and no skipped, conditional or focused
  test (`it.skip`, `describe.skipIf`, `.only`, `#[ignore]`). Fix the code instead. The guard has
  no override flag.
- A crate's library is its `src/lib.rs` and a package exports only its `src/index.ts`, so `[lib]
path` and `exports` never move off the frozen entry file. Nothing is tracked in a `dist/` or
  `*coverage/` folder, which the checks skip, and coverage counts Rust only from llvm-cov and
  TypeScript only from V8.
- Rust: no `HashMap`, `HashSet` or `RandomState` (use `BTreeMap` and `BTreeSet`), no float functions such as
  `f64::sin` outside `crates/sim/src/math.rs`, no `f32` in `sim`, `script` or `lumen` outside
  `math.rs`, no `unwrap`, `expect` or `panic` outside tests, and no `unsafe` outside
  `crates/engine/src/abi.rs`.
- TypeScript: no `console` in app code, no mocking libraries or stand-ins (`vi.mock` and
  `vitest.mock`, `vi.importMock`, `jest.mock`, `vi.stubGlobal`, `vi.fn` with an implementation,
  fake timers, assigning to `globalThis`, `.mockReturnValue` and the other canned returns,
  node:test's `mock`, `sinon` and `@sinonjs/fake-timers`, `msw`, `nock`, `fetch-mock`,
  `vitest-mock-extended`, undici's `MockAgent`, `mockall` and `mockito` in Rust). JavaScript files
  are type-checked and linted with the typed rules like TypeScript, and an import or `require`
  outside tests names its module with a literal.
- Import rules are in monorepo.md under "Packages and apps", and the guard enforces them: only
  `engine` loads wasm, only `db` imports Drizzle and `pg`, only `agents` imports the Anthropic
  SDK, only `mechanics` imports `typescript`, `client` imports no business rules, `overlays`
  imports neither `ui` nor `brand`, apps never import each other, and nothing imports
  `spikes/` or the fault-injection model outside `harness/sessions`.

## Patterns

An error type is a closed enum with a stable code, and functions return `Result`:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpError {
    UnknownPath { path: Path },
    OutOfDomain { path: Path, domain: Domain },
}
```

A property test runs real code on generated input, with no stand-ins:

```rust
proptest! {
    #[test]
    fn apply_never_yields_an_invalid_recipe(ops in arb_ops()) {
        if let Ok(applied) = apply(&base(), &ops) {
            prop_assert!(validate(&applied.recipe).is_ok());
        }
    }
}
```

A harness oracle checks an invariant from the plan by reading what the system stored, and shares
no code with what it checks. Its entry in `harness/invariants.toml` names the test, and
`guard --registry` fails CI if the test is missing:

```toml
[[invariant]]
id = "O1"
statement = "Every Proved tape replays to a win on a fresh instance with equal hashes"
source = "build-plan.md 6.2"
test = "harness/sessions/tests/oracles.test.ts"
name = "every proved tape replays to a win"
```

```ts
it("every proved tape replays to a win", async () => {
    for (const verdict of await stored.provedVerdicts(sql)) {
        const game = await loadSim(verdict.recipe, verdict.seed);
        const run = replay(game, verdict.tape);
        expect(run.outcome).toBe("win");
        expect(run.stateHash).toBe(verdict.stateHash);
    }
});
```

A TypeScript test uses Vitest and real modules:

```ts
it("replays a tape to the same state hash", async () => {
    const game = await loadSim(recipe, seed);
    expect(replay(game, tape).stateHash).toBe(recorded.stateHash);
});
```

A Solid component takes typed props and keeps state in signals:

```tsx
export function KnobRow(props: { label: string; value: number; onChange: (v: number) => void }) {
    return <Slider label={props.label} value={props.value} onInput={props.onChange} />;
}
```

A handler takes its dependencies as arguments, so tests pass real ones:

```ts
export async function* runTurn(ctx: TurnContext, turn: Turn, deps: TurnDeps) {
    yield { kind: "started", turnId: turn.id };
}
```

## Commands per CI tier

| Tier                   | Command                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install                | `pnpm install` (also sets `core.hooksPath` to `.githooks`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Validate               | `pnpm validate --tier <quick\|pre-commit\|commit\|nightly\|devices\|weekly\|release>` runs the suites `harness/suites.toml` registers for that tier and writes `harness/reports/<tier>-<sha>.json`. A unit's agents run `--tier quick --changed`, which runs only the quick suites whose `paths` the branch touched. The commit, nightly, weekly and release tiers start the stack from `infra/compose.yaml` first, unless a job on a host without Docker sets `WISHBOX_VALIDATE_STACK=false` and skips the suites that need it. CI runs `quick` on push and pull request, `commit` and `nightly` nightly, `devices` (the WebView determinism suite) nightly on its iOS and Android runners and on the founder's Mac before each gate, `weekly` weekly and `release` at a gate. A suite with no command is a job no unit has built yet |
| Pre-commit             | runs on `git commit`: `.githooks/pre-commit` calls `pnpm validate --tier pre-commit`, whose suites run Prettier, ESLint and `tsc` on staged files, the guard on staged files, `cargo fmt` and clippy on touched crates, codegen drift when `crates/schema` changes, unit tests of touched packages                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Per commit, TypeScript | `pnpm check` (Turborepo: tests, lint, types, format and the guard over the repo), `pnpm knip`, `api-extractor run` in each package with an `api-extractor.json`, V8 coverage with `pnpm turbo run test -- --coverage.enabled --coverage.provider=v8 --coverage.reporter=json '--coverage.include=src/**'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Per commit, Rust       | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace --release`, `cargo deny check`, `cargo vet --locked`, `cargo machete`, `cargo public-api`, `cargo llvm-cov`, `cargo wasm` (the release wasm build, with build-std and `-Cpanic=immediate-abort`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Planted violations     | `bash tools/guard/plants/plant.sh` writes each ABI-15 and A8 violation into the `tools/guard/plants` scratch crate and a scratch repo, and fails unless clippy or the guard rejects each one. The crate is a workspace member for its lints but not a default member. Until `crates/engine` exists, the native host and wasm jobs build it instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Mutation               | `pnpm turbo run mutate` per package (Stryker, failing under `mutation_changed` in `budgets.toml`); the suites run `node packages/config/mutation.ts` (nightly with `--incremental`), which cuts the run into the chunks of `packages/config/mutation-chunks.ts`, and CI runs it as eight shards with `WISHBOX_SHARD=k/8`. `cargo mutants` runs nightly with `--in-diff` and weekly in full, also as eight shards. A package whose tests run its command line in a child process uses `@wishbox/config/stryker-cli`, which runs every test for every mutant; the guard runs per-test except for its command-line files                                                                                                                                                                                                                  |
| Guard                  | `node tools/guard/src/cli.ts --staged`, `--all`, `--registry` (the invariant registry), `--protected <base>` (protected files changed in `<base>..HEAD`, renames and deletions included), `--known-failures <outcomes.json>` (each case in `known-failures.toml` still fails), `--drift <dir> -- <command>` (codegen drift; the pre-commit, quick and commit tiers all run `--drift packages/spec -- cargo run --quiet --bin wbx -- codegen --out {out}`), `--coverage <report.json>...` (line coverage per crate and package against `budgets.toml` `[coverage]`)                                                                                                                                                                                                                                                                     |
| Local stack            | `docker compose -f infra/compose.yaml up -d` (Postgres on 8473, object storage on 8474 and 8475, Mailpit on 8476 and 8477, the fault proxy on 8478)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

The nightly, weekly and gate tiers run in `.github/workflows/`; `gate.yml` calls the per-commit,
nightly and weekly workflows before the release tier. Each job and suite starts doing real work
when the unit that adds its path lands.
