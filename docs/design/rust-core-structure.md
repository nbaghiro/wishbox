# What lives in Rust, and how it's organised

Written 2026-12-22. Naib's direction: put as much of the engine as possible in the Rust core,
including the renderer for the game view, and check whether the whole app UI should also be
drawn in WebGL. This note sets out the split, the crate layout, and what it changes in the
production plan. Sizes and timings are estimates unless they say measured.

Revised 2026-12-24 for Naib's decisions of that day (engine-flexibility.md sections 10 to 13) and
the specs in [spec/](spec/). Four things changed here. The crate layout now follows
[monorepo.md](monorepo.md), which replaced the `gh-*` crate names on 2026-12-22, and adds one
file per block and per kernel contract. There is one simulation build with the 3D modes in it,
not a second `dim3` build. `rigid` and `rope` are in-house kernel modes and Rapier is deferred.
The server runs the same `.wasm` as the browser, not a native build. Interactive in-game widgets
are DOM overlays, so section 2's line between the core and the DOM moves slightly.

## 1. The rule for what goes where

Rust owns anything that is one of these:

- **Deterministic**, because it has to give the same result on every device, on the server and
  in the live layer's Durable Objects: simulation, physics, mechanics, versions and hashes.
- **Hot**, because it runs every frame or thousands of times per review: stepping, collision,
  Lumen's checks, drawing the game.
- **Shared between client and server**: recipe validation, ops, hashing, review.
- **Drawn in the game view**: the world, the decorative HUD (counters, meters, hearts, timers,
  labels, scores, previews, minimaps, lanes), speech bubbles, selection outlines, the diff
  animation between versions and Lumen's replay overlays.

TypeScript and the DOM own the rest: the app shell, chat, cards, forms, accessibility, text and
voice input, audio playback, networking, model calls and storage, and the interactive in-game
widgets (section 2). TypeScript stays a thin host, and its bindings to the core are generated
from Rust.

## 2. Should the whole app UI be drawn in WebGL?

I'd keep the app UI in the DOM and draw only the game view in WebGL. The reasons:

- **Accessibility.** Screen readers, keyboard navigation, zoom and high contrast come from the
  browser for DOM content. A canvas UI has to rebuild all of that. egui, the main Rust UI
  library, uses AccessKit for this natively, but on the web it captures text through a hidden
  input element, and its own issue tracker lists open problems with focus and mobile text
  editing.
- **Text and voice input.** Kids type, talk and use on-screen keyboards in several languages.
  The browser's input fields handle all of that, including IME composition.
- **Forms grown-ups fill in.** Consent, accounts and sharing need ordinary, trustworthy form
  behaviour: autofill, password managers, copy and paste.
- **Precedent.** Figma, the best-known app with a WebAssembly engine, draws its canvas with a
  C++ engine compiled to WebAssembly and builds its panels, menus and chrome in React and
  TypeScript.

The line between the two is clean. The core tells the host where things are on screen
(`anchor(key) -> screen rect`), and DOM elements like a chat card's pointer or a tap-to-edit
bubble are positioned from that. Live pictures inside cards (stills, replays, thumbnails) are
drawn by the core into an offscreen canvas, so cards still show the real game.

The same reasons apply inside the game. Choice panels, story panels, the palette, the code lock,
the bag and the end card take input or show more than a short label, so they're **interactive
widgets** and the host draws them as DOM overlays over the stage (ui-and-brand.md section 2). The
core still owns what they mean: the `Control` block decides which interaction is open and what
each option does, the simulation emits that as a widget section in the frame data, and the
overlay sends a Pad write or a `choice` seat event back (the latter proposed in ui-and-brand.md
section 2.5), so every choice is on the tape. The
overlays are styled with tokens derived from the game's finish (`art::overlay_tokens`), so they
look like part of the game while staying reachable by screen readers and keyboard focus.

## 3. The crate layout

One Cargo workspace. Dependencies only point one way, so the simulation never depends on
rendering and the review build leaves rendering out. The full layout, with every file, is in
[monorepo.md](monorepo.md); this is the summary.

```
crates/
  schema     the one definition of recipes, as eleven blocks over a registered vocabulary:
               recipe, ops, ids and ranks, Ref fields and selectors (refs), condition trees
               and their text form (expr), world units and quantity tags, the registry of
               atoms (events, conditions, actions, behaviours, queries, widgets, control
               schemes, physics modes, cameras, layout generators, fact providers), the world
               pack format, canonical form, hashes, migrations, binary layout, the index
             layout (deterministic layout generators), analysis (static rule checks that
               can't call sim), text (the visible-text collector), frame (the frame layout
               sim writes and render reads)
             blocks/, one file per block: things, stats, rules, behaviours, states,
               schedules, spawners, slots, graphs, controls, view
  sim        deterministic simulation: maths, RNG, world arena, the step, seats and camera
               rigs, spaces, refs (Ref fields at run time), tapes, queries, rule cost,
               state_hash (the per-step hash), frame (the frame writer), pack (world pack
               sim parts)
             modes/: collide (proxies, the pair table, the mode order), none, path, grid,
               plat2d, free2d, char3d; vehicle, forces, ballistic, rigid and rope join in M4
               (SIM-10, SIM-11)
             blocks/, the blocks that run: stats, rules (the cascade), behaviours, states,
               schedules, spawners, slots, graphs, controls, outcome, view (widget state for
               the frame only)
  script     model-written modules: bytecode, verifier, interpreter with exact fuel, the
               API registry, needs bound to blocks, the module pass
  lumen      the effect graph, the checkable subset, derived goals and traps, fact
               providers by pattern, reach graphs and planner, search, sampled play, the
               kid-like bot, per-seat checks and fairness, fixes, certificates, module probes
               and admission (probes, admit)
  art        parts and shapes in 2D and 3D forms, finishes and their palettes, world look
               tokens, overlay tokens, contrast and colour-vision maths
  render     frame list to GPU: framing, the ink2d and toon3d pipelines, meshes and pack
               look parts per tier, the decorative HUD (hud), particles, text, picking,
               device tiers, look checks on CPU frames (look)
  engine     the facade, with one entry file per build: sim, review, render, schema
  cli        wbx, the native dev tool: codegen, replay, trace, corpus, minimise, bench, pack
catalog/     content and assets at the repo root, not Rust: registry entries, presets,
               golden bases, worlds, parts art, text tables, the question bank
```

Dependencies run `schema` ← `sim` ← `script` ← `lumen` and `schema` ← `art` ← `render`.
`render` needs `schema` for the frame layout and never depends on `sim`. Three files sit in
the crate whose dependencies they need, not the lane that owns them: look checks are in
`render/look.rs` because they need the CPU renderer and `review.wasm` has no rendering, and
module probes and admission are in `lumen/probes.rs` and `lumen/admit.rs` because they need
Lumen, which sits above `script`. Inside `src/`, each crate may have one level of feature
folders, one per closed family (`blocks/`, `modes/`), as monorepo.md's folder rule says. This
tree was approved by Naib on 2026-12-25 (engine-readiness-2026-12-25.md section 5.2).

Audio synthesis and animation, which the first version of this note gave their own crates,
are files in `render` (`diff.rs` for the version-diff animator) and in the host (Web Audio), as
monorepo.md lists them.

### Builds

- **`sim.wasm`:** `sim` and `script`, one build for every game, 2D and 3D. It contains every
  kernel mode in the table above, `char3d` included, and the module verifier and interpreter,
  so a game with a module plays in the browser and in the live layer's `Session` object
  (build-plan D9; P0-4(f) budgets the interpreter and verifier inside this build). A game is 3D
  because of its spaces, modes and camera, never because of a flag or a different build
  (engine-flexibility.md section 10).
- **`review.wasm`:** everything in `sim.wasm` plus `lumen`, no rendering (build-plan D9). It runs in a worker on the
  client and in Node `worker_threads` in the server's engine pool, so verdicts match the
  browser by construction.
- **`render.wasm`:** the renderer instance per page, with both the 2D and the toon 3D pipelines.
- **`schema.wasm`:** validation, ops and hashes, used by the client, the server and the agents.
- **The live layer** (`apps/live`) bundles the current `sim.wasm` builds into its Worker, so a
  `Session` object steps exactly the build the game pins (live-play.md section 6.2).
- **No native server build.** Every determinism test runs the release `.wasm` bytes on the
  targets in the determinism matrix, which now includes workerd. `wbx` is native, for
  development only, and never produces a verdict.
- **Rapier is not in any pilot build.** If eng Q8 is reopened by a trigger in kernel-contracts.md
  section 3.4, Rapier comes as a separate, lazily loaded build for the games that need it.

A second sim build is a fallback, not the plan. If the measured size of the combined `sim.wasm`
fails its `budgets.toml` line, the 3D modes move to a lazily loaded build behind the same ABI.
That's a measurement for Phase 0 (build-plan P0-6).

### How modules reach the step

Dependencies run `schema` ← `sim` ← `script`, so `sim` can't call `script` directly. But
`sim::step` runs all nine phases in one call, and the module handlers sit inside them:
`onInput` in Input, `onStep` and `onSteer` in Behaviours, `onContact` after the contact pass,
and the module pass in Rules, between the cascade and the `becomes` wave
(modules-and-blocks.md section 4). **Proposed (pending Naib):** `sim` defines a `StepHooks`
trait with one method per fixed point and calls it from the step; `Game::step` takes the
implementation as a generic parameter, so there are no trait objects in `sim`. `script`
implements it as `Scripts`, `sim::NoModules` is the empty implementation for tests of `sim`
alone, and `engine` passes `Scripts` in both `sim.wasm` and `review.wasm`. `lumen` steps games
the same way. The walkthrough (section 5) shows the trait and the Rules phase.

### The kernel contracts the layout carries

These are defined in [spec/kernel-contracts.md](spec/kernel-contracts.md); this is where each
one lives.

- **One world unit** for 2D and 3D, about a metre, with y up (sections 1.1 and 1.2). Quantity
  tags and their plausible ranges are in `schema/units.rs`. Pixels per unit is a look setting
  in `render/framing.rs`, so it never reaches the state hash.
- **Physics modes are per body**, not per game. Each mode is one file in `sim/modes/`,
  implementing one `PhysicsMode` trait. `sim/modes/collide.rs` holds the fixed mode order, the
  proxy rule, the pair table of responses per class, same-mode resolution by stable key and the cross-mode contact
  pass (section 2). `sim/spaces.rs` holds each space's one static geometry layer and the table
  of which modes work in which spaces, checked at load.
- **`rigid` and `rope`** are the spike's box-stacking and single-rope solvers, rewritten to the
  arena rules: no allocation after load, columns sized at load, supports stored as slot ids, a
  fixed pass count, and a cap of rigid bodies per space (section 3).
- **Seats.** `sim/seats.rs` owns the N Pads behind `pads_ptr()`, `seat_event` for join, leave and
  `choice`, and each seat's controller. Tapes in `sim/tape.rs` store a stream per seat
  (section 4).
- **Camera rigs.** `sim/rig.rs` steps a seat's yaw and pitch wherever its controls are
  camera-relative and derives every pivot; the framing (distance, field of view, easing) is
  look, in `render/framing.rs` (section 5).

### Blocks in the crates

The recipe's blocks follow one pattern. `schema/blocks/` owns each block's type, its domains,
its ids and its validation; the file of the same name in `sim/blocks/` owns how it runs in the
step. Rules are in step phase 7 with the cascade of rules.md section 4.3; stats, clocks and
schedules raise their events in phase 2; states in phase 3; behaviours in phase 4; movement and
collision in phase 5; contacts in phase 6; outcome in phase 8. `sim/frame.rs` writes the frame
data after the step, in the layout `schema/frame.rs` defines, so `render` reads the same layout
without depending on `sim`. The registry of atoms in `schema/registry.rs` is what grows: a new
action, query, behaviour or widget is one entry with its parameters, ranges, labels, cost and
Lumen facts, and never a new recipe field. `lumen` reads the same registry for its fact
providers, so a provider is recognised by the pattern of blocks and atoms a recipe uses, never
by a preset's name (lumen-composed.md section 7).

### The renderer

`render` sits on a small backend trait, with WebGL2 as the first backend: it's expected on all
three test devices, which needs confirming on the devices themselves. The CPU backend draws
deterministic frames on the server for look checks and covers (build-plan D10, REN-6). WebGPU is now shipping in Chrome, Safari 26 and Firefox
on Windows, and can be a second GPU backend when a measured need appears. wgpu would give both
behind one API. Its effect on download size has to be measured against a small hand-written
WebGL2 backend before choosing, because load time on a cheap tablet matters more than features
we don't use yet.

The 3D spike's look (cartoon shading with a three-step ramp, back-face ink outlines, blob
shadows, paper grain) and the 2D ink-and-wash finish become the `toon3d` and `ink2d` pipelines,
chosen by the game's finish. Both are in every `render.wasm`. The 3D budgets per tier (triangles,
draw calls, the outline pass, mesh memory) stay in world-packs.md section 7.3 until the P0-7
devices measure them, and join `budgets.toml` then; today only the `pack_sim` row is there
(build-plan.md sections 3.8 and 6.8).

### Code structure inside a crate

Each crate is organised by feature, not by layer: one longer file per concept
(`sim/modes/forces.rs`, `lumen/reach.rs`), with its tests beside it. The shared shape of a mode, a
fact provider, a pipeline or a backend is a small trait: `PhysicsMode`, `FactProvider`,
`Pipeline`, `Backend`. That's the same rule the mechanics follow: no element-specific hooks in
shared code.

`sim` and `lumen` have no trait objects (build-plan B3 and P0-3), so those traits are only
ever used through generics and concrete types, and dispatch over a set is a `match` on a closed
enum. **Proposed (pending Naib):**

- **Modes.** `ModeId` (in `schema/atoms.rs`, explicit discriminants, A7) is the registry key.
  `sim/modes/collide.rs` owns a `Modes` struct with one field per kernel mode, each a concrete type
  that implements `PhysicsMode`, and the Movement phase walks `MODE_ORDER` with one `match`
  arm per `ModeId` calling that field's `substep`. Adding a mode means its file, its
  discriminant and registry entry, one field and one match arm, and a place in `MODE_ORDER`
  and the pair and space tables. The compiler flags a missing arm, because the match has no
  wildcard.
- **Fact providers.** Each provider is a registry entry (its pattern and `requires`, as data,
  lumen-composed.md section 7.1) with a `ProviderId`, and one concrete type in `lumen` that
  implements `FactProvider`. `lumen/providers.rs` matches on `ProviderId` to call it. Adding a
  provider means its registry entry, its type, its variant and one arm.
- **Render.** `render` may use trait objects, since the rule covers `sim` and `lumen` only, but
  with two backends and two pipelines, an enum is simpler there too.


## 4. What this changes in the plan

- **The spec moves to Rust.** `@wishbox/spec` is generated from `crates/schema`, so the client,
  the server and the model's `.d.ts` all come from one definition. Part 1 starts the Rust
  workspace instead of a TypeScript package. Roughly the same size.
- **The renderer moves to Rust.** Part 4 builds `render` with the WebGL2 backend, the 2D
  batcher and the frame list, instead of `@wishbox/render` in TypeScript. I'd estimate 1.5 to
  3 extra weeks for the plumbing that the browser's Canvas 2D gave for free: text, image
  decoding into textures and the first pipelines. The Canvas 2D tier is dropped.
- **3D is in the main build.** `char3d`, the 3D spaces and the `toon3d` pipeline are pilot work,
  not a later phase. That's new work the 2026-12-22 estimate didn't include; it goes into the
  re-baseline (plan-review H12), not this note.
- **The host shrinks** to the app shell, input capture, the in-game DOM overlays, audio
  playback, networking and workers.
- **Things to measure early:** the size of the combined `sim.wasm` with the 3D modes and the
  module interpreter, and of
  `render.wasm` with both pipelines (the old gate was 60 KB gzipped for the core alone, which
  won't hold with a renderer); frame time on the cheapest test device with each pipeline; and
  the step cost of `rigid` at its cap on tier 2 and tier 3 (kernel-contracts.md section 3.2).

The production plan (sections 4.1, 4.2 and part 4) is updated to match.

**Known stale: the engineering design (`eng-doc/`).** Most of it was written on 2026-12-22
for the template engine, and these parts contradict the decisions of 2026-12-22 and 2026-12-24:

| eng-doc section | What it still says | What wins |
|---|---|---|
| 1, the system | The spec and the renderer in the TypeScript host; a "Rapier physics build" row that waits for a separate design | This note, monorepo.md, kernel-contracts.md section 3 |
| 2, determinism, row R4 | One Pad, pointer positions as `i16` in world units | kernel-contracts.md sections 1.5 and 4.2: N seats, pointer fields `i32` in 1/256 of a unit (A9); spec/abi-v1.md sections 2 and 9 for the float rule, the state stream and its hashes |
| 3, core memory and interface | A `dimensions` field; "Rapier 2D and 3D are later modes"; a pre-step state kept after a fault | build-plan.md section 3.4, kernel-contracts.md section 3, spec/abi-v1.md sections 3, 4 and 10 |
| 4, the step | Six phases with Early and Late; handlers ordered by `(priority, link_key, slot)`; a double-buffered queue delivered at the next step's Early phase | rules.md section 4 (nine phases, same-step waves, order `(phase, priority, rank)`) and modules-and-blocks.md section 4; spec/abi-v1.md section 7 for the frame and presentation ring |
| 5, the rule language | Game rules and generated mechanics in one language | rules.md, modules-and-blocks.md, build-plan.md section 3.5 |
| 7, Lumen | One goal per game, with monotone gates as the proof condition | lumen-composed.md: goals derived from the effect graph, the checkable subset, providers by pattern |
| 11, budgets and objectives | Budgets for the TypeScript-hosted core and Canvas 2D | `budgets.toml` (build-plan.md section 6.8) |
| 13, delivery | The milestone order for that design | build-plan.md sections 4 and 5 |
| Appendix A, review log | "Rapier determinism and snapshots unaddressed", deferred | kernel-contracts.md section 3 |

Until it's revised, build-plan.md, monorepo.md, this note and the specs in [spec/](spec/) win
over the engineering design, and no build unit should take an interface, a phase order, an
event-delivery rule, a claim model, a budget or a milestone from the sections above.
build-plan.md section 2.4 keeps parts of eng sections 2, 4 and 7 as authoritative with its
resolutions applied; where one of those parts disagrees with a spec, the spec wins (O18).
The movement solver in eng section 4 and the reach graph and planner in eng section 7 are
still the starting point for `plat2d` and the reach provider, but not their phase or goal
models.

Each section in the table now opens with a stale banner pointing at the documents that win
(added 2026-12-25), and the rendered copies, `eng-doc/design.html` and
`eng-doc/ghosties-engineering-design.pdf`, were rebuilt with `node eng-doc/build.cjs` the same
day. The sections themselves aren't rewritten, so the HTML and PDF are still a snapshot, not a
reference. The same notice is at the end of the eng-doc's open questions
(section 14), and the revision is tracked item 1 in section 5 below.

## 5. Open decisions

Proposed (pending Naib):

1. **The split threshold for `sim.wasm`.** One sim build until the measured size of the
   combined build fails its `budgets.toml` line; the line itself is set from the Phase 0 size
   measurement (P0-6), not chosen here.
2. **If `sim.wasm` is split, a game loads one sim build, never two.** This applies only if
   decision 1's measurement forces a split. Then there are two complete builds behind the same
   ABI: a base build without the 3D modes, and a 3D build with everything in the base plus the
   3D modes. A game that uses no 3D space, mode or camera loads the base build; any other game
   loads the 3D build in its place. The module interpreter is in both.
3. **`StepHooks` as the seam between `sim` and `script`** (section 3, "How modules reach the
   step"), rather than the `engine` crate driving the phases one at a time. The public `step`
   takes pads and hooks and returns `StepOut`; `StepCtx` is built inside it (monorepo.md,
   "Crates").
4. **The eng-doc revision lands before the build workflow runs.** P0-1 owns it, as part of
   ADR 001 (document authority): the stale sections in section 4's table are rewritten to the
   specs or replaced by a pointer to them, and the HTML and PDF are rebuilt with
   `node eng-doc/build.cjs`. The build workflow already waits on the P0-1 ADRs (build-plan.md,
   the note at the top), so this adds the revision to that gate rather than making a new one.
   If it can't land in time, the fallback is a stale banner at the top of each listed eng-doc
   section, in the sources and the rebuilt output, before the workflow's first run. That
   fallback was applied on 2026-12-25; the rewrite itself is still P0-1's.
5. **Modes and providers are dispatched by `match`, not trait objects** (section 3, "Code
   structure inside a crate").

Tracked, not a decision:

1. **Revise the engineering design** to the Rust spec and renderer, the blocks, the rule
   semantics, composed Lumen and the single platform: every row of section 4's table, then
   rebuild `design.html` and the PDF. Owner P0-1 and deadline "before the build workflow's
   first run", both proposed in decision 4. build-plan.md section 2.4's list of
   authoritative eng sections should shrink to match; that's build-plan.md's change to make.

## Sources

- [web.dev, WebGPU is now supported in major browsers](https://web.dev/blog/webgpu-supported-major-browsers)
- [egui accessibility notes](https://raw.githubusercontent.com/emilk/egui/main/docs/accessibility.md) and [eframe's web text agent](https://docs.rs/crate/eframe/latest/source/src/web/text_agent.rs)
- [Figma, Building a professional design tool on the web](https://www.figma.com/blog/building-a-professional-design-tool-on-the-web/) and [Figma rendering: Powered by WebGPU](https://www.figma.com/blog/figma-rendering-powered-by-webgpu/)
