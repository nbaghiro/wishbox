# Working in the Wishbox repo

The plan of record is [docs/build-plan.md](docs/build-plan.md), and the layout, toolchain and
rules are in [docs/monorepo.md](docs/monorepo.md). The live specs are in `docs/spec/`, and
`docs/design/` is an archive that is kept as written. This file only adds what an agent needs
day to day; where it and the plan differ, the plan wins.

## Files agents may not edit

These are owned by the founder through `CODEOWNERS`. A build branch that changes them fails CI
(`guard --protected`), so stop and ask for an approved change instead:

- `budgets.toml`
- `harness/corpus/known-failures.toml` and the rest of `harness/corpus/` (expected verdicts,
  goldens, tapes)
- `harness/cassettes/`
- `tools/guard/exceptions.toml`
- `harness/invariants.toml` and every test file (`tests/` folders, `*.test.ts`, `*.spec.ts`)
- interface entry files once frozen at P0-3 (`crates/*/src/lib.rs`, `packages/*/src/index.ts`)
  and the public API snapshots

## Code

- One longer file per concept, one entry file per crate or package, at most one level of feature
  folders inside `src/`.
- 4-space indentation and double quotes everywhere. Rust uses rustfmt; TypeScript uses Prettier
  from `packages/config`.
- Comments only where the code can't say it.
- No suppressions of any kind: no `#[allow]`, `#[expect]`, `eslint-disable`, `@ts-ignore`,
  `@ts-expect-error`, `@ts-nocheck`, `any` or `as unknown as`. Fix the code instead. The guard
  has no override flag.
- Rust: no `HashMap` or `HashSet` (use `BTreeMap` and `BTreeSet`), no float functions such as
  `f64::sin` outside `crates/sim/src/math.rs`, no `f32` in `sim`, `script` or `lumen` outside
  `math.rs`, no `unwrap`, `expect` or `panic` outside tests, and no `unsafe` outside
  `crates/engine/src/abi.rs`.
- TypeScript: no `console` in app code, no mocking libraries (`vi.mock`, `jest.mock`, `sinon`,
  `msw`, `mockall` in Rust).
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

A harness oracle checks an invariant from the plan and is listed in `harness/invariants.toml`
with the test that checks it. A TypeScript test uses Vitest and real modules:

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

| Tier | Command |
|---|---|
| Install | `pnpm install` (also sets `core.hooksPath` to `.githooks`) |
| Pre-commit | runs on `git commit` through `.githooks/pre-commit`: Prettier, ESLint and `tsc` on staged files, the guard on staged files, `cargo fmt` and clippy on touched crates, codegen drift when `crates/schema` changes, unit tests of touched packages |
| Per commit, TypeScript | `pnpm check` (Turborepo: tests, lint, types, format and the guard over the repo) |
| Per commit, Rust | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace --release`, `cargo deny check`, `cargo vet`, `cargo machete` |
| Guard | `node tools/guard/src/cli.ts --staged`, `--all`, `--registry` (the invariant registry), `--protected <base>` (files a build branch may not change), `--drift <dir> -- <command>` (codegen drift) |
| Local stack | `docker compose -f infra/compose.yaml up -d` (Postgres on 8473, object storage on 8474 and 8475, Mailpit on 8476 and 8477, the fault proxy on 8478) |

The nightly, weekly and gate tiers run in `.github/workflows/`. Each job starts doing real work
when the unit that adds its path lands.
