# The Wishbox monorepo

Final layout, 2026-12-22. The layout, toolchain and rules for the production repo. The
decisions below were made by Naib on 2026-12-22; the rest follows from them and from the four
design reviews, and is part of the plan of record in [build-plan.md](build-plan.md).

Revised 2026-12-24 for Naib's decisions of that day (engine-flexibility.md sections 10 to 13)
and the specs in [spec/](spec/) that resolve plan-review-2026-12-24.md. The changes: recipes are
eleven generic blocks over a registered vocabulary, so `schema`, `sim` and `lumen` gain one file
per block and per contract; one `sim.wasm` carries the 2D and 3D modes, with `rigid` and `rope`
in the kernel and Rapier deferred; interactive in-game widgets are DOM overlays; and the repo
gains `apps/live` (the Cloudflare live layer), `apps/builds` (background world-pack builds, now
`apps/packs`) and two packages. Nothing here is built yet.

Revised 2026-12-25. The tree under "Layout" is the one Naib approved that day
([engine-readiness-2026-12-25.md](engine-readiness-2026-12-25.md) section 5.2, with the root
named `wishbox/`), and the rule changes that go with it are applied below: feature folders
inside `src/`, `schema` ← `art` ← `render` in the crate graph, the catalogue at the top,
`apps/builds` renamed `apps/packs`, `harness/sim` renamed `harness/sessions`, `.docs/spec/`
promoted out of `.docs/design/`, and the file moves the layout review found (section 5.1 there).

Revised 2026-12-25 for the console changes Naib adopted that day
([console-release.md](console-release.md) section 6): `engine` gains `native.rs` and `live.rs`,
`render` gains `glyphs.rs`, `catalog/` gains `fonts/` and `sounds/`, the thin client rule and
its import rules are added, and the determinism matrix gains the native host.

## Decided

- **Server side:** TypeScript services (API, turn service, job workers). The review workers run
  the same `.wasm` the browser runs, in isolated worker threads, so verdicts match the browser by
  construction and model-written code stays sandboxed. (Changed 2026-12-22 from a native addon
  after three reviewers flagged drift and in-process model code.) Amended 2026-12-25 (build-plan
  D1): there's no native build on the verdict path, and verdicts come only from the pinned wasm.
  A native host library of `engine` builds per commit for x86-64 and aarch64 and runs the golden
  tapes in the determinism matrix, but never produces a verdict.
- **Workflows:** a job table in Postgres, not Temporal. Deleting a child's data is a normal
  delete.
- **Mechanics runtime:** the model writes a small typed TypeScript subset against the `.d.ts`,
  which we compile to the engine's own bytecode: fixed-size state, exact fuel, movement only
  through commands, visible text only through checked keys. Not yet proven: the Phase 0
  mechanics spike (build-plan P0-4) tests it. Its gates are equal per-step hashes on Node,
  Chromium, Firefox, WebKit and workerd over 10,000-step tapes; identical fuel counts on every
  target, workerd included;
  the hostile corpus all rejected or faulted; a review with one trivial module costing at most
  1.5 times the review without it; a model pass rate of at least 60% first try and 85% within
  two repairs; and at most 40 KB gzipped added to `sim.wasm`. The last three are targets.
  workerd is in the hash and fuel gates because the interpreter is in `sim.wasm`, so the live
  layer's `Session` object steps games with modules. Adding it is proposed (pending Naib, open
  decision 6): build-plan P0-4 lists the four other targets, and P0-5 covers the spike's
  modules on workerd only later in Phase 0.
- **Scope:** keep the full pilot scope and accept 40 to 50 calendar weeks. The 2026-12-24
  decisions add work this estimate doesn't cover; the calendar is re-baselined in build-plan.md
  (plan-review H12), not here.
- **UI:** Solid for the product app, the admin console and the marketing site. ADR 013
  (2026-12-31) fixes the major version at Solid 2.
- **Model in tests:** recorded real responses on every commit, a live run nightly that
  re-records, and live calls under a budget for random simulations that need new turns. A
  deterministic stand-in model only for fault injection in the simulation harness.
- **Rust workspace:** seven library crates plus the `wbx` dev binary, with one longer file per
  concept inside each.

Decided by Naib on 2026-12-24, and what each means for the repo:

- **Generic blocks, every family in scope.** The recipe is the eleven blocks of
  engine-flexibility.md section 5.3 over registered atoms. Each block and each registry kind is
  one file in `crates/schema`, and each block that runs is one file in `crates/sim`. Genres
  exist only as presets in `catalog/`, never as code.
- **2D and 3D in one platform.** There is no `dims` field and no `dim3` feature. `sim.wasm`
  contains every kernel mode, 3D included, and `render.wasm` carries the 2D and toon 3D
  pipelines. A second sim build happens only if the measured size of the combined one fails its
  `budgets.toml` line.
- **Online multiplayer on Durable Objects**, modelled on Rally. The live layer is `apps/live`,
  which bundles the `sim.wasm` builds it carries (live-play.md section 6.2).
- **Generated images**, off the simulation's path. `packages/images` owns the whole image
  lane: provider adapters, safety gates, post-processing, the asset store and art cost. The
  server's `jobs` role and `apps/packs` call it (art-pipeline.md section 9.2).
- **World packs built offline** by sandboxed agent jobs whose loop we own. That service is
  `apps/packs` (background-builds.md), renamed from `apps/builds` on 2026-12-25 so it can't be
  confused with the wasm builds.
- **A neutral Wishbox app.** `packages/brand` holds only Wishbox. Finish palettes and overlay
  tokens live in `crates/art` (ui-and-brand.md section 5.4).

Contracts from the specs that shape the layout: one world unit for 2D and 3D, and collision
between modes through proxies and a pair table (kernel-contracts.md sections 1 and 2); `rigid`
and `rope` as kernel modes with Rapier deferred (section 3); N seats in ABI v1 with a stream per
seat in tapes, and camera rigs as simulation state where controls are camera-relative (sections
4 and 5); widget state emitted as frame data, drawn by the renderer with a hidden DOM mirror for
accessibility (ADR 012, which replaced the DOM overlays of ui-and-brand.md section 2); and world packs with a sim part pinned by hash (world-packs.md).

Decided by Naib on 2026-12-25 (engine-readiness-2026-12-25.md section 7):

- **The tree.** The layout below, approved as engine-readiness-2026-12-25.md section 5.2 with
  the root named `wishbox/`. It settles open decisions 1 to 4 of the 2026-12-24 revision
  (where the new services live, the overlays package, the images package, one block in two
  files); the rest stay proposed (see "Open decisions").
- **3D stays in R0.** `char3d`, `toon3d` and the 3D cameras are pilot work, so their files are
  in the first scaffold.
- **All eleven blocks are built in M1.** `slots.rs` and `graphs.rs` are scaffolded in `schema`
  and `sim` with the rest, against spec/slots-and-graphs.md (adopted 2026-12-25).

Decided by Naib on 2026-12-25 (console-release.md section 6, all ten changes), and what each
means for the repo:

- **A native host library.** `engine/native.rs` holds the Rust API (`Game`, `Reviewer`, the
  frame hand-off and the presentation ring) and a thin C ABI over it, and the wasm exports become
  a shim over the same functions. The `unsafe` pointer handling for both stays in `abi.rs`. It
  builds per commit for x86-64 and aarch64, and `wbx` runs through it.
- **The `LiveClient` in Rust.** `engine/live.rs` holds online play's client logic: prediction,
  restore and re-simulation to the confirmed step, predicted and confirmed marking, presentation
  ring de-duplication and the outgoing `choice` queue (live-play.md 5.6). TypeScript keeps only
  the socket.
- **Glyphs drawn in Rust.** `render/glyphs.rs` holds the `GlyphSource` trait and the Rust
  rasteriser; the bundled game font set is an asset in `catalog/fonts/`, beside the other
  content the build embeds. `packages/brand` keeps the Wishbox app's own fonts, which games never
  use.
- **Audio as data.** Cue kinds map to a sound-asset table in `catalog/sounds/`, in a portable
  format; look data holds no Web Audio graphs, and any synthesis runs in Rust and outputs PCM.
- **The thin client rule** (ADR 021) and the **mechanics capability boundary** (ADR 005) are
  in "Rules" and under "Packages and apps" below.

## Layout

Paths inside a crate are written from its `src/` folder: `sim/modes/collide.rs` is
`crates/sim/src/modes/collide.rs`.

```
wishbox/
  Cargo.toml               Rust workspace, shared lints, release profile
  rust-toolchain.toml      one pinned nightly, wasm32-unknown-unknown
  .cargo/config.toml       target and build-std flags for the wasm builds
  deny.toml                cargo deny: licences, advisories, bans, sources
  supply-chain/            cargo vet audits and exemptions
  rustfmt.toml             Rust configs sit at the root (clippy doesn't read .config/)
  clippy.toml              disallowed types and methods, thresholds
  package.json             root scripts only
  pnpm-workspace.yaml
  turbo.json               task graph, including the cargo-backed wasm builds
  budgets.toml             every size, latency, frame, memory, fuel, cost, eval and coverage budget
  CLAUDE.md                conventions for agents: patterns, bans, commands per CI tier
  CODEOWNERS               founder owns interfaces, ADRs, budgets, corpus, cassettes, guard exceptions
  .githooks/pre-commit     enabled with core.hooksPath
  .github/workflows/       CI tiers (build-plan.md section 6.9)
  crates/
    schema/src/            lib.rs  recipe.rs  ops.rs  hash.rs  migrate.rs  binary.rs  index.rs
                           units.rs  ids.rs  refs.rs  expr.rs  registry.rs  atoms.rs  pack.rs
                           layout.rs     layout generators, deterministic (SCH-2b, TRN-5)
                           analysis.rs   static rule checks that can't call sim (SCH-10)
                           text.rs       the visible-text collector (SCH-8)
                           frame.rs      the frame layout sim writes and render reads
                           blocks/       things.rs  stats.rs  rules.rs  behaviours.rs  states.rs
                                         schedules.rs  spawners.rs  slots.rs  graphs.rs
                                         controls.rs  view.rs
    sim/src/               lib.rs  math.rs  rng.rs  world.rs  step.rs  seats.rs  rig.rs  spaces.rs
                           refs.rs       Ref fields and selectors at run time (was selectors.rs)
                           tape.rs  query.rs  cost.rs
                           state_hash.rs the per-step state hash and group hashes (was hash.rs)
                           frame.rs      writes the frame data, widgets and rigs included
                           pack.rs       world pack sim parts
                           modes/        collide.rs  none.rs  path.rs  grid.rs  plat2d.rs
                                         free2d.rs  char3d.rs
                           blocks/       stats.rs  rules.rs  behaviours.rs  states.rs
                                         schedules.rs  spawners.rs  slots.rs  graphs.rs
                                         controls.rs  outcome.rs
                                         view.rs       widget state for the frame (was widgets.rs)
    script/src/            lib.rs  bytecode.rs  verify.rs  interp.rs  api.rs  needs.rs  pass.rs
    lumen/src/             lib.rs  verdict.rs  effects.rs  subset.rs  goals.rs  providers.rs
                           reach.rs  planner.rs  search.rs  sample.rs  bot.rs  seats.rs
                           findings.rs  fix.rs  certify.rs
                           probes.rs     module probes (MEC-4, moved from script)
                           admit.rs      module admission (MEC-5, moved from script)
    art/src/               lib.rs  parts.rs  shapes.rs  finish.rs  palettes.rs  tokens.rs
                           overlay.rs  contrast.rs
    render/src/            lib.rs  frame.rs  framing.rs  webgl2.rs  cpu.rs  ink2d.rs  toon3d.rs
                           mesh.rs  pack.rs  text.rs  diff.rs  pick.rs
                           glyphs.rs     GlyphSource and the Rust rasteriser (REN-3)
                           hud.rs        the decorative HUD
                           look.rs       look checks on CPU frames (LUM-9, moved from lumen)
    engine/src/            lib.rs  abi.rs, then one entry file per wasm build:
                           sim.rs  review.rs  render.rs  schema.rs
                           native.rs     the native host: Rust API plus a thin C ABI (unsafe stays in abi.rs)
                           live.rs       the LiveClient for online play (LIV-4)
    cli/src/               main.rs: wbx codegen | replay | trace | corpus | minimise | bench | pack
  catalog/                 content and assets, not Rust: registry/ (entries), presets/, bases/
                           (golden bases), worlds/, parts/ (parts art), text/ (text tables),
                           bank/ (the question bank), fonts/ (the game font set render
                           embeds), sounds/ (the sound-asset table)
  fuzz/                    cargo-fuzz targets
  packages/
    config/                every TypeScript config: tsconfig.base.json, ESLint, Prettier
    spec/                  generated: TypeScript types, JSON Schemas, mechanics .d.ts, model slices
    engine/                @wishbox/engine: loads the four wasm builds in browsers and Node workers
    protocol/              turn envelope, SSE events, versions and shares API, errors, validators
    mechanics/             the TypeScript-subset compiler: tsc check, subset rules, lowering
    client/                headless app model shared by web and the harness
    agents/                router, handlers, context, scrubber, line writer, model client, cassettes
    db/                    Drizzle schema, migrations, RLS policies, withFamily, job queue
    ui/                    Solid component library for the Wishbox app
    overlays/              hidden DOM mirror of the in-game widgets, for assistive tech (ADR 012)
    images/                the whole image lane: provider adapters (nb3, gpt26), safety gates,
                           post-processing, asset store, art cost, provider config, telemetry
    brand/                 Wishbox only: tokens, fonts, the mark, app icons, Nova's name and art
  apps/
    web/                   the product: home, builder, play, embed, grown-up pages (Solid)
    server/                one image, roles api | jobs | engine-pool (TypeScript + the wasm builds);
                           the pack store sits in the jobs role until apps/packs exists
  harness/
    sessions/              random kid sessions against the real system: driver, oracles,
                           faults/ (the fault proxy and fault-injection model), shrinker
                           (was harness/sim)
    flows/                 predefined product flows end to end (Playwright), no mocking;
                           families/ holds the flows behind the family acceptance scripts
    determinism/           trace runners for Node, browsers and workerd
    corpus/                golden recipes, tapes, expected verdicts, broken specs, known-failures.toml, session repros
    cassettes/             recorded model responses keyed by request
    invariants.toml        every invariant mapped to the test that checks it
  evals/                   datasets (held-out split sealed), runner, judge, reports
  tools/
    guard/                 suppression, mocking and import-boundary guard; exceptions.toml
    webview-harness/       iOS (shared simulator, by UDID) and Android host apps that run traces
  infra/                   compose.yaml (Postgres 18, object storage, Mailpit, fault proxy, network
                           shaper), Dockerfile, IaC, runbooks
  spikes/                  throwaway Phase 0 code, one folder per spike (spikes/P0-8/); nothing
                           outside it may import it
  .docs/
    adr/                   the decision records, NNN-<slug>.md
    spec/                  the live specs, promoted out of design/
    design/                the archive: older design docs, kept as written
    acceptance/            the family acceptance scripts, <family>.md (CON-7)
    reports/               spike, gate and milestone reports
    build-plan.md  monorepo.md  plan-status.json
```

### Created later by their units

These aren't in the first scaffold. Each unit creates its folder or files when it starts.

| Folder or files | Created by | When |
|---|---|---|
| `apps/live` | LIV-3 | R1 |
| `engine/live.rs` (shown in the tree) | LIV-4 | R1 |
| `apps/admin` | IMG-10a, with the daily art review page | M3 |
| `apps/packs` (was `apps/builds`) and `infra/sandbox` | WPK-4 and WPK-5 | M3 to M4 |
| `apps/site` | APP-8 | M4 |
| `tools/device-lab` | PIL-4 | M4 |
| The M4 sim modes in `sim/modes/` (`vehicle.rs`, `forces.rs`, `ballistic.rs`, `rigid.rs`, `rope.rs`) | SIM-10 and SIM-11 | M4; their ids answer "not ready yet" until then |
| `apps/mobile` | none | later |

## Crates

Dependencies point one way: `schema` ← `sim` ← `script` ← `lumen`; `schema` ← `art` ←
`render`; `engine` depends on all of these; `cli` depends on everything. `render` needs
`schema` for the shared frame layout (`schema/frame.rs`) and never depends on `sim`. A CI
check on `cargo metadata` enforces it. Each crate exposes its interface from `lib.rs` only.

`sim` runs all nine phases in one `step` call, and the module handlers sit inside them, so `sim`
defines a `StepHooks` trait with one method per fixed point and calls it from the step.
`script` implements it as `Scripts`; `engine` owns a `Game` and a `Scripts` and passes the
`Scripts` on every step; `lumen` does the same. Proposed (pending Naib), open decision 5.

`step` takes only the pads and the hooks. `StepCtx` (the step's time delta, RNG bank and work
budget) is built inside `step` from the `Game`'s own fields; it's a public type only because
`StepHooks` methods receive it, and nothing outside `sim` constructs one. `StepOut` carries
what the caller needs from one step besides the new state: the outcome change from phase 8, if
any side's status changed (won, lost or ranked, per player or team), and the work units and
module fuel the step spent. The ABI's `step(n)` in `engine` loops over it and stops on a fault
or an outcome change, which is how `StepResult` is built (build-plan section 3.4). Proposed
(pending Naib), with open decision 5.

`sim` and `lumen` have no trait objects, so the shared traits there (`PhysicsMode`,
`FactProvider`) are used through generics, and a set of them is dispatched with a `match` on a
closed enum with no wildcard arm: `ModeId` in the Movement phase (`sim/modes/collide.rs` holds
one field per kernel mode) and `ProviderId` in `lumen/providers.rs`. Registering a mode or a
provider means its file, its registry entry and variant, and one match arm, which the compiler
checks. Proposed (pending Naib), open decision 7; rust-core-structure.md section 3 has the
detail.

`sim.wasm` is `sim` plus `script`, and `review.wasm` is `sim.wasm` plus `lumen` (build-plan
D9), so a game with a module runs in the browser's play build and in the live layer's
`Session` object.

`blocks/` and `modes/` are real folders, the one level of feature folders the folder rule
allows. Each block is two files with the same name: its type, domains and validation in
`schema/blocks/`, and how it runs in `sim/blocks/`. `things.rs` has no `sim` file, since the
world arena in `sim/world.rs` runs things. `sim/blocks/view.rs` only reports the `View` block's
widget state, and `sim/frame.rs` writes it into the frame in the layout `schema/frame.rs`
defines. The paired names are deliberate: `refs.rs` in both crates, `blocks/view.rs` in both,
and `sim/state_hash.rs` for the per-step hash so it can't be confused with `schema/hash.rs`,
which hashes recipes.

Files that moved crate in the 2026-12-25 review, and why:

- **`render/look.rs`** (was `lumen/look.rs`). Look checks need the CPU renderer (LUM-9 depends
  on REN-6, D11), and `review.wasm` has no rendering. The LUM lane still owns the file.
- **`lumen/probes.rs` and `lumen/admit.rs`** (MEC-4 and MEC-5 were filed under `script`). Module probes and
  admission need Lumen, which sits above `script`. The MEC lane still owns them.
- **`schema/layout.rs`.** Layout generators must be deterministic Rust, run the same in every
  build, so they live in `schema` rather than in `packages/agents`. TRN-5 owns them.

| Crate | Responsibility | Public interface |
|---|---|---|
| `schema` | The one definition of recipes (the eleven blocks), ops, domains, world units and quantity tags, deterministic ids and ranks, `Ref` fields and selectors, condition trees and their text form, the vocabulary registry, deterministic layout generators, static rule analysis, the visible-text collector, the frame layout shared by `sim` and `render`, the world pack format, canonical form, hashes, migrations, the binary layout, the recipe index, and validation of the catalogue data in `catalog/` | `Recipe`, `Op`, `Path`, `apply(&Recipe, &[Op]) -> Result<Applied, OpError>` (recipe, hashes, touched paths), `validate`, `canonical_bytes`, `hashes() -> Hashes { sim, look, version }`, `migrate`, `to_binary`, `index() -> RecipeIndex`, `registry() -> &Registry`, `parse_condition`, `visible_text()` |
| `sim` | Deterministic simulation: maths, RNG, world arena with templates, instances and owners, the nine step phases, seats and camera rigs, spaces with one static layer each, the kernel modes and the collision contract between them, the blocks that run (refs and selectors, stats, rules and the cascade, behaviours, states, schedules, spawners, slots, graphs, controls, outcome), widget state and the frame writer, world pack sim parts, tapes, queries, rule cost, the per-step state hash | `Game::load(&BinaryRecipe, Option<&PackSim>, seed) -> Result<Game, Fault>`, `seat_event(seat, kind, arg)`, `step<H: StepHooks>(&[Pad], &mut H) -> Result<StepOut, Fault>`, the `StepHooks` trait (`on_input`, `on_step`, `on_steer`, `on_contact`, `module_pass`) and `NoModules`, `snapshot_into`, `restore_from`, `state_hash`, `group_hashes`, `query(Query) -> QueryOut`, `frame_data()` (including widgets and each seat's rig) |
| `script` | Mechanic modules: bytecode, verifier, interpreter with exact fuel, the API registry and its costs, needs bound to stats, slots, states and events, and the module pass in the Rules phase | `verify(&[u8], api_major) -> Result<Module, VerifyError>`, `Scripts::load(&[Module], &BoundNeeds) -> Result<Scripts, Fault>`, `impl sim::StepHooks for Scripts` (the module pass is its `module_pass`, called by `sim` inside the Rules phase), `api_registry() -> &Registry` |
| `lumen` | Review: verdicts, the effect graph, the checkable subset, derived goals, sub-goals and traps, fact providers recognised by pattern, reach graphs, planner, generic search, sampled play, kid bot, per-seat checks and fairness, findings, fixes, certificates, module probes and admission | `Reviewer::begin(&Game, &ReviewConfig)` (a bot profile per seat), `poll(units) -> Poll<Review>`, `certify(&Game, &Tape) -> Outcome`, `Review`, `Claim`, `Finding`, `Fix` |
| `art` | Parametric parts and shapes in 2D and 3D forms, finishes and their palettes, world look tokens, overlay tokens for in-game widgets, contrast and colour-vision maths | `Character`, `Shape`, `Finish`, `build(&Character) -> Geometry`, `overlay_tokens(&WorldLook, &Finish) -> OverlayTokens`, `contrast(a, b)`, `simulate_cvd` |
| `render` | One renderer instance per page: frame list, framing (the look part of each camera), WebGL2 and CPU backends behind a small backend trait with no GL types outside `webgl2.rs`, the `ink2d` and `toon3d` pipelines, meshes and world pack look parts per tier, decorative HUD, glyphs drawn in Rust through `GlyphSource` into the text atlas, diff animator, picking, anchors, stills, and look checks on CPU frames (`look.rs`, for Lumen's look findings) | `Renderer::new(Backend, Tier)`, `frame(&FrameData, alpha)`, `draw`, `still(region, size)`, `animate_diff(old, new)`, `anchor(key) -> Rect`, `pick(x, y)` |
| `engine` | The WebAssembly facade and the four builds, one entry file each (`sim` with `script`, `review` with `sim`, `script` and `lumen`, `render`, `schema`); the native host library (`native.rs`), whose functions the wasm exports shim; the `LiveClient` (`live.rs`); steps each game as `game.step(pads, &mut scripts)`; the only crate with `unsafe`, all of it in `abi.rs`, which does the pointer handling for both the wasm exports and the C ABI, so the guard's one exception doesn't widen | The numeric ABI for `sim.wasm` and `review.wasm` (build-plan 3.4); wasm-bindgen exports for `render.wasm` and `schema.wasm`; the native Rust API and its C ABI with a generated header, built for x86-64 and aarch64 and never on the verdict path; `LiveClient` |
| `cli` | `wbx`, a native dev tool that runs through the native host library, never deployed and never producing a verdict | `codegen [--check]`, `replay`, `trace`, `corpus [--compare-wasm]`, `minimise`, `bench`, `pack` (load, validate, render a camera path, play a sample game; the tool a build agent uses inside its sandbox) |

What `sim` does not contain: a `dims` flag, a `dim3` feature or a Rapier dependency. `rapier2d`
and `rapier3d` keep explicit discriminants in the mode enum in `schema` (A7), and validation
rejects them as "not ready yet" until eng Q8 is reopened by one of the triggers in
kernel-contracts.md section 3.4. If that happens, Rapier arrives as a separate lazily loaded
build, as engine-flexibility.md section 10 allows.

## Packages and apps

Each package exposes its interface from `src/index.ts` only.

| Package | Responsibility | Public interface |
|---|---|---|
| `@wishbox/config` | Every TypeScript config in the repo; Rust configs stay at the root | `tsconfig.base.json`, `eslint.config.js`, Prettier config |
| `@wishbox/spec` | Generated types and schemas, no runtime | `Recipe`, `Op`, `TurnResult`, `CardRequest`, `schemas/*.json`, `wishbox-mechanics.d.ts`, slices |
| `@wishbox/engine` | The only code that touches wasm | `loadSim`, `loadReview`, `loadRender`, `Schema.apply/validate/hash/index`, `Game`, `Reviewer` (worker in browsers, `worker_threads` in Node), `Stage`, `TapeRecorder`, `EnginePool` (by pin), and from LIV-4 a binding to the Rust `LiveClient` that the socket feeds |
| `@wishbox/protocol` | The client and server contract | `Turn`, `TurnEvent`, `VersionUpload`, `ShareRequest`, `ApiError`, validators |
| `@wishbox/mechanics` | Compile model-written modules to bytecode (server only) | `compile(source, apiMajor) -> { bytecode, header, diagnostics }`, `canonicalise(source)` |
| `@wishbox/client` | Session state only, under the thin client rule below: everything the builder does that isn't drawing, with no DOM, no business rules and no ops or hashes; online play's socket, with the rollback logic in the `LiveClient` | `createSession(deps)`, stores for game, versions, turns and cards; actions `say`, `knob`, `fix`, `undo`, `play`, `share` |
| `@wishbox/agents` | One turn, model side | `runTurn(ctx, turn, deps): AsyncIterable<TurnEvent>`; `ModelClient` (live, cassette) |
| `@wishbox/db` | Data access | `db`, `withFamily(id, tx => ...)`, typed queries, `jobs.enqueue/claim/complete`, migrations |
| `@wishbox/ui` | Solid components for the Wishbox app | Tokens, controls, card shell, accessible primitives |
| `@wishbox/overlays` | The visually hidden DOM mirror of the in-game widgets, for screen reader and switch users (ADR 012). The renderer draws every widget in Rust, interactive ones included; the mirror is built only from the same frame data | `GameOverlays(props: { widgets: FrameWidgets, seat, tokens: OverlayTokens, send })`: reads the frame's widget section, gives each open widget its role, label, options and state, keeps focus in step with the renderer's focus, announces changes through a live region, and sends the same `choice` seat events back through `@wishbox/engine` |
| `@wishbox/images` | The whole image lane, server only (art-pipeline.md section 9.2): provider adapters, safety gates, post-processing, the asset store, arrival and art cost | `ImageProvider` for `nb3` and `gpt26`, the per-kind provider config, failover, one telemetry shape, and the lane's job steps that the `jobs` role runs |
| `@wishbox/brand` | Wishbox identity | Tokens, fonts, the mark, app icons, Nova's name and art |
| `apps/web` | The product | Routes for home, builder, play, embed, grown-up |
| `apps/server` | One deployable with three roles | `api` (HTTP and SSE), `jobs` (runner; it calls `@wishbox/images` for the image lane, and holds the pack store until `apps/packs` exists), `engine-pool` (review, certify, layout tools, compile) |
| `apps/live` | The live layer on Cloudflare (live-play.md section 4), created by LIV-3 | One Worker with `Player`, `Room` and `Session` Durable Objects; verifies signed tickets; relays per-seat inputs; steps the bundled `sim.wasm` builds on confirmed inputs and compares hashes; writes results to AWS through an outbox. No database connection |
| `apps/packs` | Background world-pack builds (background-builds.md), was `apps/builds`; created by WPK-4 and WPK-5 | Brief writer, job runner with phases, budgets and rounds, a pluggable builder harness, sandbox management, threshold gates and the reviewer call, the pack store (moved here from the `jobs` role) |
| `apps/admin` | Staff console, created by IMG-10a | Separate origin and auth |
| `apps/site` | Marketing and legal, created by APP-8 | Static pages built with Solid's prerender (ADR 013) |

Import rules, enforced by the guard and ESLint `no-restricted-imports`: only `engine` loads
wasm; only `db` imports Drizzle and `pg`; only `agents` imports the Anthropic SDK or starts the `claude` and `codex` CLIs (D27); only
`mechanics` imports `typescript`; only `images` calls image providers; `client` never imports
the DOM; `overlays` imports neither `@wishbox/ui` nor `@wishbox/brand`, since `ui` exports
the Wishbox tokens and `overlays` → `ui` → `brand` would get around the rule, and the renderer
never imports `brand`, so no game picks up the app's colours (overlay tokens come from
`art::overlay_tokens`); `apps/live` imports only `protocol`, `engine` and `spec`, and never `db`; `client`
imports no business rules: it doesn't import `agents`, `db`, `mechanics` or `images`, and
re-implements no op, hash or rollback step (it calls `engine` for them); `overlays` reads no
DOM key names outside its one navigation-action mapping; `render` pipeline code imports no GL
types outside `webgl2.rs`; apps never import each other; nothing imports mocking libraries; the fault-injection model is
importable only from `harness/sessions/faults`.

`apps/live` can't compile WebAssembly from bytes at run time (to confirm against current
Cloudflare docs, live-play.md section 6.1), so its build imports the carried `sim.wasm` files
as modules, listed by sha256 in its deploy manifest. `apps/packs` runs agent sessions only
inside sandboxes made from `infra/sandbox`; its gates run outside the sandbox, and every
verdict they use comes from `review.wasm` in the engine pool, never from `wbx`.

**The thin client rule** (ADR 021, decided 2026-12-25). Business rules stay on the server, and
ops and hashes stay in `schema`. `@wishbox/client` holds only session state, so a native shell
re-implements little: it binds the same server API and the same engine functions through the
native host. An embedded interpreter without a JIT (QuickJS or Hermes) is recorded as an escape
hatch for running `client` inside a native shell, subject to each platform's policy. It isn't
planned.

**The mechanics capability boundary** (ADR 005, amended 2026-12-25). Modules can't reach
network, storage, platform services or UI outside the game surface. The `script` API registry
has no entry that could, and MEC-2's registry check and the hostile corpus test it as an
invariant (build-plan oracle O12).

Types flow one way: a change to `crates/schema` or the `script` API registry runs `wbx
codegen`, which rewrites `packages/spec`; Turbo rebuilds the wasm; everything else imports types
from `spec` and behaviour from `engine`. Nothing in TypeScript re-declares a recipe type or
re-implements `apply` or a hash.

## Rules

- **Files:** one longer file per concept. Split a file only when it holds two concepts, not
  because it's long.
- **Folders:** a crate or package may have one level of feature folders inside `src/`, one
  per closed family (`blocks/` in `schema`, `modes/` and `blocks/` in `sim`), and nothing nests
  inside a feature folder. Data, assets and tests are exempt: `catalog/`, `harness/corpus`,
  asset folders, crate `tests/` folders, `harness/sessions/faults` and `harness/flows/families`
  may nest as their content needs.
- **Configs:** Rust configs (`rustfmt.toml`, `clippy.toml`, `deny.toml`, `.cargo/config.toml`)
  sit at the root, and TypeScript configs live only in `packages/config`. There's no
  `.config/` folder.
- **Interfaces:** each crate and package exposes a small public surface from one entry file.
  Anything else is private. Public API snapshots (`cargo public-api`, `api-extractor`) fail CI
  on any change not in an approved interface PR.
- **Generated code:** `packages/spec` is generated and never edited by hand. CI fails if
  regenerating changes it.
- **Comments:** only where the code can't say it.
- **Format:** 4-space indentation and double quotes everywhere. Rust uses rustfmt. TypeScript
  uses Prettier with `tabWidth: 4`, `singleQuote: false`, `semi: true`, `printWidth: 100`.
- **Strictness:**
  - Rust: clippy `pedantic` at deny with `-D warnings`; also deny `unwrap_used`, `expect_used`,
    `panic`, `todo`, `unimplemented`, `dbg_macro`, `print_stdout`, `float_cmp`,
    `allow_attributes`, and `cast_possible_truncation` in `sim`, `script` and `lumen`;
    `disallowed_types` for `HashMap` and `HashSet`; `disallowed_methods` for `f32::sin` and the
    other float functions outside `crates/sim/src/math.rs`; `unsafe_code = "forbid"` in every crate
    except `engine`, which sets its level in its own `Cargo.toml` `[lints]` table for `abi.rs`.
    No `RefCell`, `Rc` or trait objects in `sim` and `lumen`.
  - TypeScript: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
    `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`;
    typescript-eslint `strictTypeChecked`; no `any`; no `console` in app code;
    `linterOptions: { noInlineConfig: true }`.
  - `tools/guard` scans every change and fails pre-commit and CI on `#[allow`, `#[expect`,
    `eslint-disable`, any `@ts-` directive, `as any`, `: any`, `as unknown as` and mocking
    imports. The only exceptions are entries in `tools/guard/exceptions.toml` (path, lint,
    reason, approver), owned by the founder and expected to hold only `crates/engine/src/abi.rs`.
    There's no override flag.
  - Build branches may not change tests' expectations, `budgets.toml`, corpus verdicts,
    cassettes, `known-failures.toml` or `exceptions.toml`; the guard checks this too.
- **Pre-commit** (`.githooks/pre-commit`, enabled with `git config core.hooksPath .githooks`):
  format check, lint, type check, the guard, codegen drift and unit tests for what the commit
  touches. CI runs everything, since hooks can be skipped.

## Toolchain

| Tool | Choice |
|---|---|
| Packages and tasks | pnpm workspaces, Turborepo (wraps the cargo wasm builds with `crates/**` as inputs; remote cache off for release builds) |
| Rust | One pinned nightly; release wasm with `-Zbuild-std` and `panic_immediate_abort`; tests run on the release bytes |
| Wasm | `cargo build`, the `wasm-bindgen` CLI pinned to the crate version (render and schema builds only), `wasm-opt` pinned |
| Codegen | `ts-rs` or `specta` for types, `schemars` for JSON Schema, a custom pass for the mechanics `.d.ts` and slices, all run by `wbx codegen` |
| Rust checks | `cargo deny`, `cargo vet`, `cargo machete`, `cargo-llvm-cov`, `cargo-mutants`, `cargo-fuzz`, `twiggy` |
| TypeScript checks | `tsc`, ESLint, Prettier, `knip`, `api-extractor`, Stryker |
| Tests | Rust `proptest`; Vitest for the few TypeScript unit tests; Playwright for flows; the harness driver in `harness/sessions` |
| Data | Postgres 18, Drizzle migrations (expand and contract), the job table |
| Local stack | `infra/compose.yaml` on the O16 block, ports 8470 to 8480 (8471 is the explorer); `apps/live` runs locally under `wrangler dev` (workerd) on 8480 |

## Testing

The test strategy is in [build-plan.md](build-plan.md) section 6: the simulation harness and
its oracles, the e2e flows, unit and integration policy, the determinism matrix, fuzzing, evals,
`budgets.toml` and the CI tiers. The determinism matrix gains workerd on every commit
(live-play.md section 6.3) and the native host library on x86-64 and aarch64, which runs the
golden tapes per commit and must give the same hashes as the wasm (build-plan 6.7, oracle O11), and `budgets.toml` gains the combined `sim.wasm` size line, the
`live_worker_bundle` line and the `pack_sim` row. The other per-tier 3D and pack lines in
world-packs.md section 7.3 join it only once the resource profiles have measured them (build-plan.md
sections 3.8, 6.8 and 6.10).

## Open decisions

Decided by Naib on 2026-12-25, by approving the tree. These were proposed on 2026-12-24:

1. **Where the new services live.** `apps/live` and `apps/packs` are apps in this repo, rather
   than separate repos, so they share `spec`, `protocol` and `engine` and the determinism
   matrix covers the live layer. Each is created by its unit (see "Created later by their
   units").
2. **A separate overlays package.** In-game widgets are in `packages/overlays` rather than in
   `packages/ui`, so the import rule that keeps Wishbox colours out of games is a package
   boundary.
3. **The image lane as a package.** `packages/images` owns the whole lane and is shared by the
   server's `jobs` role and `apps/packs`, rather than code inside `apps/server`.
4. **One block, two files.** Each block is one file in `schema/blocks/` and one in
   `sim/blocks/`, with the same name, rather than one file per block family.

Proposed (pending Naib). Agents build against these until Naib answers:

5. **Decided (Naib, 2026-12-25): `StepHooks` as the seam between `sim` and `script`.** `sim` defines the trait and calls it
   at each module handler's fixed point, and `script` implements it, rather than the `engine`
   crate driving the nine phases one at a time. It keeps the phase order in one place, `sim`,
   and keeps the dependencies pointing one way (rust-engine-walkthrough.md section 5). The
   public `step` takes pads and hooks and returns `StepOut`; `StepCtx` is built inside it.
6. **workerd in the mechanics spike's gates.** P0-4's gates (a) and (b), equal per-step hashes
   and identical fuel counts, run on workerd as well as Node, Chromium, Firefox and WebKit, so
   module determinism in the live layer is gated in the spike rather than only in P0-5.
   build-plan P0-4 needs the same change; that's build-plan.md's edit to make.
7. **Decided (Naib, 2026-12-25): dispatch by `match`.** Physics modes and fact providers are closed enums dispatched by a
   `match` with no wildcard, with each mode or provider a concrete type behind its trait,
   rather than a table of trait objects.
