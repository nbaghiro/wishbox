# Wishbox game engine: analysis and plan

Written 2026-12-19. This document looks at the game engine that every Wishbox game runs on: what the prototype does today, what Lumischool has already built that we can share, which public engines and libraries are worth using, and the principles and plan for the engine we ship. It extends section 2 of [platform.md](platform.md), which chose a custom engine, and tests that choice against measurements and against the work already done in Lumischool.

Revised 2026-12-20 after the review in [engine-review.md](engine-review.md). The core is now Rust compiled to WebAssembly inside a TypeScript host (section 11), mechanics were traits in one rule language compiled to WebAssembly (section 13.2, since replaced by modules, see below), and the plan in section 10 follows the review. Sections 2 to 4 and 11.1 to 11.3 are kept as the analysis that led there.

Revised 2026-12-24 for Naib's decisions of that day ([engine-flexibility.md](engine-flexibility.md) sections 10 to 13) and the specs in [spec/](spec/). Where this document and build-plan.md, monorepo.md or a spec disagree, those win; this document is the analysis behind them. What changed:

- **Recipes are eleven generic blocks** (things, stats, rules, behaviours, states, schedules, spawners, slots, graphs, controls and view) over a registered vocabulary of atoms. There are no genre fields, no `dims` field and no single goal: goals are win and lose rules, and a game can have several (engine-flexibility.md section 5, spec/rules.md).
- **2D and 3D are one platform and one simulation build.** Every position has three components in world units (about a metre), with y up. A game is 3D because of its spaces, physics modes and camera. `sim.wasm` contains the 3D modes, and the renderer carries the 2D and toon 3D pipelines (section 6.1).
- **Physics modes are chosen per body**, and a contract defines how bodies in different modes collide: one static layer per space, a fixed mode order, proxies, and a response table per pair of classes (spec/kernel-contracts.md section 2).
- **`rigid` and `rope` are in-house kernel modes** that meet the arena rules, and Rapier is deferred until a measured trigger reopens eng Q8 (kernel-contracts.md section 3).
- **The renderer is WebGL2 in the Rust core**, with a CPU backend for server renders. The Canvas 2D tier is dropped (rust-core-structure.md section 4). Sections 7.1 and 7.2 below are rewritten for that; 7.4 keeps the prototype's Canvas 2D measurements as history.
- **Interactive in-game widgets are DOM overlays.** The simulation emits widget state as frame data, and only decorative HUD is drawn in WebGL (spec/ui-and-brand.md section 2).
- **The ABI has N seats** for online play, tapes keep a stream per seat, and camera rigs are simulation state where controls are camera-relative (kernel-contracts.md sections 4 and 5).
- **Mechanics the blocks can't express are modules** in a typed TypeScript subset compiled to the engine's bytecode (build-plan D3), not traits in a rule language compiled to WebAssembly. Section 13.2 is kept as the earlier design and marked as superseded.

## Contents

1. Summary
2. What the prototype does today
3. What Lumischool has, and what can be shared
4. Public engines and libraries
5. Core principles
6. Architecture
7. Rendering and previews
8. Lumen's analysis at speed
9. Determinism across browsers
10. Plan
11. Language: TypeScript, Rust and WebAssembly
12. How generation relies on the engine
13. Extensibility: new art, scenery, effects and mechanics
14. Decisions for Naib

---

## 1. Summary

**We keep our own engine.** The recipe schema is the real interface of Wishbox, and none of the public engines is built around data the way we need. The ones that are data-first (GDevelop, MakeCode) compile that data to code, which is the thing we avoid. Every full engine we looked at either can't run in Node or needs shims to do it, while Lumen depends on stepping a game headless, thousands of times, on a server.

**We share patterns and a renderer with Lumischool, not kernel code.** Lumischool's `engine/motion` holds the pieces Wishbox needs next: a fixed-step loop, a device-neutral input snapshot, input recording and replay, seeded randomness, a camera, platformer movement with forgiving jumps, and a generic replay witness. Its game contract (`step(state, pad) → happenings`, `frame(state) → Frame`) is the right seam for Wishbox too. Wishbox ports that kernel to Rust, with Lumischool's tests as the specification, and Lumischool keeps its TypeScript kernel. What Lumischool doesn't have is a data interpreter; Wishbox adds the one that turns a recipe into a game behind the same contract.

**The core is Rust, compiled to WebAssembly, inside a TypeScript host.** The core owns the simulation state and its systems, every physics mode in 2D and 3D, Lumen's analysis, the recipe schema and the renderer for the game view, so gameplay stays smooth as the engine grows (rust-core-structure.md). TypeScript keeps the app, the in-game DOM overlays, the mechanics compiler, the player and the studio. Engine-scale benchmarks on an M3 Pro found WebAssembly up to 2.5 times faster than JavaScript on 3D scene work, with identical results in every engine (section 11.5). The same benchmarks found compiled mechanics about 30 times faster than interpreted ones, which is why the earlier design compiled traits. The plan of record interprets module bytecode instead, so that figure is history here: whether the interpreter meets the tier 2 review budget is eng Q1, settled at the M3 gate.

**We borrow libraries where they're better than ours, and only where they fit the arena rules.** For the pilot, stacking and ropes use in-house `rigid` and `rope` modes, because Rapier allocates while it runs and snapshots by serialising; Rapier stays deferred until a measured trigger reopens it (kernel-contracts.md section 3.4). For the GPU renderer, a small WebGL2 batcher started from Lumischool's, rather than Pixi (section 7.2).

**The engine is built to be extended, including by the model.** Most new mechanics are new combinations of the eleven blocks. What grows is the registry of atoms (events, conditions, actions, behaviours, queries, widgets, control schemes, physics modes), and adding an atom never adds a recipe field. Logic the blocks can't express is a module in a typed TypeScript subset, compiled to the engine's bytecode, with declared needs, fuel and probes Lumen runs. Art and scenery use constrained formats the renderer bakes, and effects are bounded graphs that can't change the simulation. Section 13 sets this out; its registries and versioning belong in the first phase.

**The measured bottleneck is analysis.** Stepping a game is very cheap: one simulated minute of Star hop takes 0.7 ms in Node on an M3 Pro. Lumen's analysis, rather than the simulation, is what costs: the review of Star hop takes 224 ms and the fix search on a broken level takes 2.4 s on the same machine, against the 20 ms per simulated minute in platform.md. The fix is structural (section 8), and it should land before the primitive library grows.

---

## 2. What the prototype does today

The scratchpad engine is `engine.js` (868 lines), with `templates.js` for recipes and ops, `lumen.js` for review, and a skin per design direction.

What it gets right, and what we keep:

- **Simulation and drawing are separate.** `step(world, input)` advances the world at a fixed 60 Hz, and `draw(ctx, world, …)` reads it. The same code runs headless for Lumen.
- **Determinism.** A seeded mulberry32 source, a fixed step, and state as plain numbers. Two runs of the catch game with the same seed produced identical results in our benchmark.
- **Patrols are a pure function of time** (`enemyX(e, t)`), so the bot can predict them exactly.
- **Edits are ops** (`set`, `add`, `remove`, `move`), and every Lumen fix is written as ops, so "Fix it" is the same mechanism as any other edit.
- **Lumen reasons from physics.** It builds a reachability graph of platforms by simulating jump arcs with the real physics, then searches for the smallest numeric fix (lower gravity, move a platform, jump higher).
- **Skins replace drawing, never rules.** A skin can repaint every element but can't change a hitbox (`enemyScale` enlarges the drawing only).

What it doesn't do yet, and needs to:

- **Two genres hard-coded.** `template === "catch"` branches run through `create`, `step`, `draw` and `hurt`. A third genre would add a third branch everywhere. The engine needs components and rules (platform.md section 3) instead of genre branches.
- **Input is two booleans.** `{ dir, jump }` covers both genres today. It doesn't cover pointer, up and down, or an action button.
- **No input tape.** Bot runs keep a position trace for drawing, not the input log that would make every run replayable and every kid's winning run a regression test.
- **Caching is per skin, not per engine.** The R, R2 and R3 skins already paint their expensive looks once into offscreen canvases (a `once(key, make)` cache in each `skin.js`), which is why they draw cheaply (section 7.4). The engine's default drawing still creates gradients every frame, and nothing stops a future skin from painting everything per frame. The renderer should own the cache so every skin gets it.
- **`Math.random` in drawing** (screen shake) is harmless for the simulation but makes rendered frames unrepeatable, which matters for visual checks.
- **The catch bot loses its own default game** (19 of 20 cookies in seed 1). The difficulty check treats that as "too hard", so the starter game would warn on first open.

Measurements, Node 24 on an M3 Pro, `.scratchpad` code as copied from the other Mac:

| What | Time |
|---|---|
| `step()` for one simulated minute, no bot | 0.7 ms |
| Catch game, 41 s simulated, with bot | 1.6 ms |
| Reachability graph for Star hop | 65 ms |
| Platformer bot run to the door (7.8 s simulated) | 97 ms |
| Lumen review of Star hop | 224 ms |
| Lumen review of a broken level (fix search) | 2,441 ms |

---

## 3. What Lumischool has, and what can be shared

Lumischool went through the same decision in September 2026 and recorded it in `lumischool/.docs/arcade.md`, `engine.md` and `game-engine.md`. It built a slingshot twice, once on its own engine and once in Phaser 4, and dropped Phaser: 348 kB gzipped against 59 kB for its own engine, three games and planck together, and a runtime that can't be imported in Node, so the Phaser build had no tests. It then moved every game onto one WebGL2 renderer after measuring its old DOM renderer at 18.5 ms a frame for 1,200 sprites against 0.8 to 2.7 ms for an instanced WebGL batch.

### 3.1 The pieces

| Area | Files | Size | Shareable |
|---|---|---|---|
| Loop and session | `engine/motion/loop.ts`, `session.ts` | 160 lines | As is. Fixed step with a capped catch-up and an injectable clock, so tests drive it with their own time. |
| Input | `motion/pad.ts`, `touches.ts`, `gesture.ts` | 360 lines | As is. `Pad` is a snapshot of held, pressed and released directions, go, brake, tap, pull, flick and pointer. |
| Replay | `motion/tape.ts`, `verify.ts` | 280 lines | As is. Inputs recorded run-length encoded; checkpoints are replays; `verifyReplay` is a generic headless witness. |
| Randomness | `motion/spawn.ts` | 13 lines | As is (mulberry32, same as ours). |
| Camera, springs, tweens | `camera.ts`, `spring.ts`, `timeline.ts`, `presentation.ts` | 515 lines | As is. |
| Generated levels | `generator.ts`, `goals.ts`, `tune.ts` | 190 lines | As is. `certified()` keeps only layouts a solver finishes. |
| Movement kits | `walker.ts`, `platforms.ts`, `actor.ts`, `steer.ts`, `flight.ts`, `aim.ts`, `burst.ts` and others | about 2,000 lines | As is, as kits the interpreter calls. `walker.ts` already has jump buffer, edge grace and variable jump height. |
| Physics | `motion/bodies.ts` | 925 lines | As is. The only file that imports planck. |
| Game contract | `school/games/game.ts` | 249 lines | With refactor: drop cards, grades, curriculum fields and icons. |
| Sound cues | `engine/sound/kit.ts`, `motion/cues.ts` | 220 lines | As is. Cues are data (oscillator and noise layers, envelopes, a voice limit). |
| WebGL renderer | `engine/ui/gl.ts`, `game-view.ts`, `game-atlas.ts` | 3,440 lines | With refactor: the sprite source is tied to Lumischool's SVG drawing shelf and paper grid. The atlas budgets, eviction, context-loss recovery and ready gate are reusable once looks come through a `rasterize(key) → bitmap` hook. |
| Input to Pad, loop host | `engine/ui/game-play.ts` | 1,842 lines | With refactor: separate the DOM, gamepad and loop parts from Lumischool's guide, prover and cards. |
| Games, levels, prover | `school/games/*` | about 80,000 lines | No. Curriculum games and characters. The patterns are useful (below), the code isn't. |

`boundaries.ts` confirms the extraction is clean: the `motion` module's allowed imports are empty, and its only package is planck.

### 3.2 Patterns worth copying even where code isn't shared

- **A game never touches the page.** `step` returns happenings and `frame` returns plain data, so every game runs and is tested in Node. The `Frame` (keyed sprites and marks) is the seam where renderers swap.
- **Record inputs, not trajectories.** A run is `(game, seed, tape)`. Checkpoints replay the tape rather than copying state.
- **Pilot tests per level.** For every level: a scripted pilot wins, replaying its inputs twice gives identical JSON, and random hands win at most 2 times in 10. This is Lumen's design in test form, and it's the right shape for Wishbox' golden sets.
- **Semantic events are separate from effects.** Goal events (`collect`, `hurt`, `win`) are separate from cues, puffs and shakes, so the bot reads one and the renderer the other.
- **Words and controls stay in the DOM**, over the canvas. The canvas is `aria-hidden`, and the game's `say()` writes a text version to an `aria-live` region.
- **Reduced motion is a mode of the game.** A press is worth N steps, and only the resting result is drawn.
- **Mobile memory budgets.** iPhones lose WebGL contexts under memory pressure, which drove an atlas budget of 48 MB on iPhones and devices under 4 GB (96 MB elsewhere), a pixel-ratio cap of 2, pooled canvases, and resize work batched once per animation frame.

### 3.3 How to share it

With the Rust core (section 11.4), this plan changed: Wishbox ports the kernel to Rust using Lumischool's tests as the specification, Lumischool keeps its TypeScript kernel, and the products share patterns rather than code, the renderer included (see the note at the end of this section). The original plan, for a TypeScript core, was:

The two products should share a small kernel package, not each other's code. I'd do it in two steps:

1. **Copy now.** Copy the kernel files (loop, session, pad, touches, gesture, tape, verify, spawn, camera, spring, timeline, generator, goals, tune, walker, platforms, bodies, the cue kit) into the Wishbox engine with a note of the Lumischool commit they came from. Wishbox is pre-alpha and its contract will move for a few weeks; a shared package would make every change a two-repo change.
2. **Extract when the contract settles.** Once Wishbox' interpreter runs the platformer and catch templates on the kernel, move the kernel to its own package (for example `@carefullabs/motion`, in its own repo or published privately) and switch both products to it. For Lumischool this is a change of import paths, because `motion` already has no outward imports. The genre models in `engine/motion` (pinball, kite, garden and the other forty) stay in Lumischool.

History, from 2026-12-19: that plan made the WebGL renderer a later share, extracted once Wishbox needed WebGL. That no longer applies. Since 2026-12-22 the renderer is WebGL2 in the Rust core (section 7.1), so Wishbox ports the useful parts of Lumischool's renderer (the 2D batcher from `map-gl.ts`, the atlas budgets, eviction, context-loss recovery and the ready gate) into `render` instead of sharing its TypeScript code (section 7.2).

---

## 4. Public engines and libraries

This section is the 2026-12-19 analysis, kept as history; where its "Our engine" row differs from section 7 or rust-core-structure.md, those win. Versions are from the npm registry on 2026-12-19. Sizes are full minified builds gzipped, measured by the research pass for this document, except where marked as Lumischool's September measurement.

| Option | Version, licence | Size gz | Headless, deterministic | Many per page | Fit for Wishbox |
|---|---|---|---|---|---|
| Our engine (as planned on 2026-12-19, superseded) | ours | Then a target of under 60 KB for the core alone. The core now carries the WebGL2 renderer and every 2D and 3D mode, so each build's size line is set from the P0-6 measurement | Yes, by design | Then Canvas 2D, which isn't subject to the WebGL context limit. Now one WebGL2 renderer instance per page draws every live game on it (section 7.3) | The recipe schema is the interface |
| Phaser | 4.3.0 (2026-12-10), MIT | 408 KB (360 KB for 4.2.1 per Lumischool) | Has a headless mode and `headlessStep`, but needs jsdom or canvas shims in Node, and its headless path has broken between versions | One WebGL context per game | Code-first. The best-known API for models (Rosebud generates Phaser code), which matters only if we generate code |
| PixiJS | 8.24.0 (2026-12-18), MIT | 257 KB full, much smaller tree-shaken | Renderer only | `multiView`: one context renders into many canvases (confirmed in the 8.24 source) | Considered as the second renderer; replaced by a small WebGL2 batcher after the review (section 7.2) |
| KAPLAY | 3001.0.19 (2025-06-15), MIT; 4000 in alpha | 67 to 70 KB | No headless mode | One context each | Friendly code API; no stable release in 18 months, and v4000 breaks it |
| Excalibur | 1.0.1 (2026-11-13), BSD-2 | 183 KB | Fixed update and seeded random; no headless build | One context each | Well typed, code-first |
| LittleJS | 1.31.5 (2026-12-18), MIT | 183 KB full build; small core | The best headless support of the libraries (`setHeadlessMode`, manual `engineStep`) | Module globals mean one instance per page or iframe | A good reference for the headless API shape |
| melonJS | 20.21.0, MIT | about 360 KB | Not designed for it | One context each | Tiled maps are data |
| Planck.js | 1.5.1 (2026-10-12), MIT | about 55 KB | Same input gives the same result on the same JavaScript engine; not across engines | n/a | Physics toys, behind one file |
| Rapier 2D, deterministic build | 0.21.0 (2026-09-25), Apache-2.0 | 549 KB of `.wasm` gz per Lumischool; the research pass measured more | Cross-platform deterministic | n/a | Only if physics replays must match across devices |
| Matter.js | 0.20.0 (2024-06), MIT | 26 KB | No claim; no continuous collision | n/a | Stale since 2024 |
| GDevelop runtime | MIT (name and logo excluded) | Large (Pixi plus runtime plus generated code) | Not a library you can drop in | One canvas per game | The closest analog: project JSON, but its events are transpiled to JavaScript. Its object, behaviour and event vocabulary is a useful checklist for our primitives |
| MakeCode Arcade | MIT | Heavy, iframe simulator | Compiled code | Iframe each | Blocks and Static TypeScript compiled in the browser |
| Scratch VM | AGPL-3.0 | Heavy | Has a step loop | n/a | AGPL rules it out as an embedded dependency |
| PuzzleScript | MIT | Small | Deterministic rule engine | n/a | Shows that a small declarative rule language suits grid puzzles and model authors |
| Godot web, Defold, Construct | various | Megabytes, or not embeddable | No | Heavy | No |

What this settles:

- **No full engine fits the headless requirement.** Lumischool checked by importing each under Node in September: none of Phaser, KAPLAY, Excalibur, LittleJS or melonJS imported without a `window`. Lumen's farm (platform.md 9.3) depends on stepping games in plain Node workers.
- **The data-first systems compile to code.** GDevelop transpiles events to JavaScript and MakeCode compiles Static TypeScript. With model-written content, interpreting a closed set of rule verbs keeps the no-eval guarantee and keeps edits as JSON patches.
- **Bundle and memory.** Phaser alone is about seven times the whole engine budget in platform.md (under 60 KB gzipped for engine and player).
- **The WebGL context limit shapes previews.** Chrome, Firefox and WebKit keep about 16 live WebGL contexts per page and drop the oldest past that; some Android browsers have been reported lower. An engine that takes one context per game can't put 20 live previews on a gallery page. Canvas 2D isn't counted, and Pixi's `multiView` shares one context.

When to reconsider: if Wishbox ever moves to generating code for older kids, Phaser 4 is the pragmatic target because models write it well; and if we want a full no-code editor for older kids, GDevelop's MIT runtime is the strongest open base. Neither changes the plan for the core product.

---

## 5. Core principles

These are the rules the engine is built to. Each one is there because something in the product depends on it.

1. **Recipes are data, interpreted.** A game is a JSON recipe from a closed schema. The engine interprets it. The one exception is modules (spec/modules-and-blocks.md): the model writes a typed TypeScript subset, our compiler checks it and lowers it to the engine's bytecode, and the interpreter in `script` verifies that bytecode and runs it with exact fuel. Nothing the model writes runs as code it wrote, only as verified bytecode behind the module API. This is what makes generation cheap, edits small, review possible and remixes safe.
2. **One game contract for every genre.** A compiled recipe is a `Game` with `start(seed)`, `step(state, pads) → events` and `frame(state) → Frame`. Genres are made of the eleven blocks over registered atoms, never `if (template === …)` branches in the engine and never fields only one genre uses.
3. **The simulation never touches the page.** No DOM, canvas, `window`, timers or network in the simulation. It imports in Node and in a worker unchanged.
4. **Same recipe, seed and tape give the same state.** Fixed step (60 Hz default, 120 Hz where a component needs it), one seeded generator in the state, stable iteration order, no `Math.random`, `Date` or `performance.now` in the simulation, and transcendental functions only from the core's own `libm` (section 9). Rendering may use anything.
5. **Inputs are actions, and bots use the same actions.** Devices map to a `Pad` of named actions (`left`, `right`, `up`, `down`, `jump`, `action`, `pointer`), one Pad per seat. Keyboard, touch, gamepad, tilt, a kid on another device and bots are adapters onto it, which is why a bot's run is a fair test and why Lumen can play every seat.
6. **Record inputs, not trajectories.** Every run, bot or kid, keeps its tape, with one stream per seat. A run is `(recipe hash, engine version, seed, tape)`, so any run can be replayed, watched or re-checked against a new version, and an online round's confirmed tape is a valid certificate.
7. **Events are semantic.** The simulation emits `collect`, `hurt`, `win`, `need-stars` and similar. Sound, particles and shake are reactions to events, and the bot reads only events. Effects draw from their own random stream, so changing an effect never changes the simulation.
8. **Every atom can be reasoned about.** A registry entry ships with its simulation, its parameter ranges in world units, its kid-facing label, its cost in work units and what Lumen can compute about it (jump envelope, patrol position at time t, spawn rate over a timer). An atom without a check is sampled-only and is marked as such.
9. **Analysis reuses physics, but not by brute force.** Lumen derives envelopes (how far and high a jump goes) once per parameter set and answers geometric questions with them, then confirms the answer with one real simulated run.
10. **Skins change looks, never rules.** A skin can repaint anything and can't change a hitbox, a timing or a rule. Visual size and collision size are separate numbers.
11. **Paint once, draw cheaply.** Expensive looks (watercolour washes, painted backdrops) are rendered to bitmaps when a game loads or a skin changes, and frames are composed from those bitmaps. Per-frame drawing is blits, transforms and a few strokes.
12. **The page decides what's live.** A page can show many games but runs few: previews are poster frames or recorded loops until they're visible and wanted, and a page has a budget of live games.
13. **Words and controls are DOM.** Text a kid reads, buttons, the game's interactive widgets (choices, panels, the palette, the code lock, the bag, the end card) and the accessible description of the game live outside the canvas. The simulation emits widget state as data and the host draws the overlays. The canvas, with its decorative HUD, is decorative to assistive technology.
14. **Budgets are tested.** Bundle size, frame time at a set entity count, headless time per simulated minute, and Lumen's review time are CI checks with numbers, not goals.
15. **Version everything that changes outcomes.** Recipes carry `format`; runs carry the engine version; a review result is cached by `(recipe hash, engine version)`. An engine change that alters a replay is a migration, not a patch.
16. **Everything new is a kit.** A mechanic, look, scenery, effect or sound, whether we wrote it or the model made it for one game, has the same shape: parameters with ranges and labels, declared capabilities, a body in a constrained format, and a review record. The engine grants only the declared capabilities and enforces budgets itself.

---

## 6. Architecture

### 6.1 Crates and packages

The core is Rust, and so are the schema and the renderer for the game view (rust-core-structure.md). The full layout is in [monorepo.md](monorepo.md); in summary:

```
crates/
  schema    the eleven blocks, the registry of atoms, world units, refs and selectors,
            condition trees, ops, hashes, migrations, the world pack format, the catalogue
  sim       world arena, seats and camera rigs, the nine step phases, every kernel mode in
            2D and 3D (none, path, grid, plat2d, free2d, char3d, vehicle, forces, rigid,
            rope, ballistic), the collision contract between modes, the blocks that run,
            widget state, world pack sim parts, tapes, state hash
  script    model-written modules: verifier, interpreter with exact fuel, needs, module pass
  lumen     effect graph, checkable subset, fact providers by pattern, planner, sampled
            play, kid bot, per-seat checks, fixes, certificates, look checks
  art       parts and shapes, finishes and palettes, overlay tokens, contrast
  render    WebGL2 and CPU backends, ink2d and toon3d pipelines, decorative HUD, picking
  engine    four builds: sim.wasm (sim and script), review.wasm (sim.wasm plus lumen),
            render.wasm, schema.wasm

packages/
  spec      generated from crates/schema: types, JSON Schema, the model's .d.ts
  engine    @wishbox/engine, the only code that loads wasm
  overlays  the in-game DOM widgets
  mechanics the TypeScript-subset compiler for modules
```

There is one `sim.wasm` for every game, 2D and 3D, and it carries the module interpreter, so a game with a module plays in the browser and in the live layer's `Session` object (build-plan D9 and P0-4(f)). `sim` reaches `script` only through a hook trait it defines and calls at the module handlers' fixed points; `script` implements it, so the dependency still points one way (monorepo.md, `sim` and `script`). A second build is a fallback if the measured size of the combined one fails its budget, not the plan. Rapier is in no pilot build.

The core has no imports beyond the functions the host passes in, so it can't reach the DOM or the network. Nothing in `schema`, `sim`, `script` or `lumen` depends on rendering, and a boundaries check fails the build if one does, as Lumischool's does.

### 6.2 The contract

```ts
interface Game<S> {
    rate: 60 | 120;
    seats: SeatDef[];                        // 1 to 8; each with its Pad layout and controller
    start(seed: number, level?: number): S;  // plain JSON state
    seatEvent(state: S, seat: number, kind: "join" | "leave" | "choice", arg: number): void;  // "choice" proposed, ui-and-brand.md 2.5
    step(state: S, pads: Pad[]): GameEvent[];  // mutates state, returns semantic events
    frame(state: S, seat: number): Frame;    // what to draw and the widget state, as data
    status(state: S): SeatResult[];          // playing, won, lost or left, per seat
    say(state: S, seat: number): string;     // text description for assistive tech
}

interface Frame {
    rig: CameraRig;         // kind, target, yaw and pitch; the framing is look
    layers: Layer[];        // backdrop, world, fx, decorative hud; each a list of draw items
    widgets: FrameWidgets;  // interactive widget state for the DOM overlays
}
type DrawItem =
    | { look: LookKey; x: number; y: number; w: number; h: number; flip?: boolean; alpha?: number; rot?: number }
    | { mark: "trace" | "ring" | "cross" | "highlight"; points: number[]; style: MarkStyle };
```

`LookKey` names something a skin knows how to paint (`hero.boo.run.3`, `platform.ledge.120x18`, `backdrop.meadow`). The renderer asks the skin to paint each look once into a cache and then draws from the cache. This is how the watercolour skins keep their richness without repainting every frame, and it's the same model as Lumischool's atlas, which keeps the door open to sharing its WebGL renderer.

The interface above describes the contract. In the Rust core, `load`, `seat_event`, `step` and `frame_ptr` are exports of the numeric ABI (kernel-contracts.md section 4.2), each seat's `Pad` is written into core memory behind `pads_ptr()`, and the frame data and events are binary layouts in a reused buffer (look ids, positions, sizes, flags; events as small integer codes) that TypeScript reads through typed-array views with no copying. Text stays in string table ids, and every string has passed the visible-text checks before the version can be played.

### 6.3 The interpreter

`schema` validates the recipe and writes it into the core's binary layout. The core resolves each `Thing` template into instances in a structure-of-arrays arena (positions, velocities, sizes, owners, spawn keys), so the step loop doesn't allocate, builds a spatial grid for collisions that is derived from state and rebuilt on restore, and wires each block to the code that runs it:

- **Physics modes, per body:** `none`, `path`, `grid`, `plat2d` (on the kernel's `walker`), `free2d`, `char3d`, `vehicle`, `forces`, `rigid`, `rope` and `ballistic`. Each space has one static geometry layer, and validation checks every body's mode against its space's kind (kernel-contracts.md section 2.6).
- **Blocks that run:** selectors and stats (owned by the game, a player, a team or each instance), rules and their cascade, behaviours, states, schedules, spawners, slots, graphs, controls and outcome.
- **Modules:** model-written logic for what the blocks can't express, called only at fixed points in the step (spec/modules-and-blocks.md section 4).

Every step runs the same nine phases (spec/rules.md section 4.1):

1. Input: each seat's join, leave or choice, then its Pad, in seat order; camera rigs for camera-relative seats.
2. Clocks and stats: timers, per-second stat change, schedules, beats.
3. States: condition transitions.
4. Behaviours: desired velocity, facing and aim.
5. Movement and collision: the kernel modes in a fixed order, each body seeing bodies of other modes as proxies, then one cross-mode contact pass.
6. Contacts: `touch`, `hit`, `crushed`, `collect` and `hurt` from that pass (kernel-contracts.md section 2.4).
7. Rules: the cascade of waves within the same step, the module pass, then the `becomes` wave.
8. Outcome: win, lose and ranking, per player or team, with the tie policy of rules.md section 4.5.
9. Frame: draw items, widget state and rigs.

Within a phase, the order is fixed: rules by `(phase, priority, rank)` (ids never order anything, rules.md section 3.2), modes by the order in kernel-contracts.md section 2.3, instances by spawn key. Only the Movement phase writes position, and modes write positions only for their own bodies. A new kind of game is a new combination of blocks and atoms, not a new branch, and a new atom is one registry entry.

### 6.4 Where the prototype's code goes

| Prototype | Becomes |
|---|---|
| `physStep`, `landing` | the `plat2d` mode on `walker` (adds coyote time, jump buffer, variable jump) |
| `enemyX` | the `patrol` behaviour atom, unchanged semantics |
| `stepCatch` spawner | a `Spawner` block and a `free2d` or `plat2d` body |
| `reach`, `arc`, `maxJumpHeight` | the reach fact provider in `lumen` (section 8) |
| `platformerBot`, `catchBot` | the planner and the kid-like bot in `lumen`, driving each seat's `Pad` |
| `Game` class | the player host in `@wishbox/engine` |
| `draw*` and skin hooks | `render` plus finishes that paint looks |
| `Templates.apply` | `schema` ops on id-addressed paths (things-and-players.md section 7) |

---

## 7. Rendering and previews

### 7.1 WebGL2 in the core, painted looks cached

Revised 2026-12-24. The first version of this section made Canvas 2D the first renderer. That was replaced on 2026-12-22, when the renderer moved into the Rust core (rust-core-structure.md section 4): one renderer instance per page owns the only WebGL2 context, and a CPU backend draws deterministic frames on the server for look checks and covers (build-plan D10). The Canvas 2D tier is dropped. The 2D `ink2d` and the 3D `toon3d` pipelines are both in every `render.wasm`, chosen by the game's finish, so a game that becomes 3D changes pipeline and nothing else.

What made the prototype's Canvas 2D drawing slow was painting complex paths every frame, and the same lesson applies on the GPU. The R skins avoid it with their own cache, and the renderer makes it the rule for every finish (principle 11): paint each look once into an atlas texture at the device's pixel ratio (capped at 2), keyed by look and size, and compose frames from it. Parallax backdrops become a few tall bitmaps scrolled at different rates. Animated looks (the ghost's bob and hem wave, the grumble's squash) are a small number of pre-painted poses or simple transforms of one bitmap.

The look cache has a byte budget per device tier (96, 48 and 24 MB, engine-review.md 7.3), stored as atlas pages with least-recently-used eviction, and a ready gate: a game reports ready only when the looks for its first screen are painted. The tier comes from a short frame-time probe, not from `navigator.deviceMemory`, which Safari doesn't have. The prototype already holds 103.5 MB of canvases at DPR 2, so the paper grain is baked into the backdrop textures rather than drawn as a full-screen overlay, only the current finish is baked, and baking runs in a worker. 3D games and world packs add per-tier budgets for triangles, draw calls, the outline pass and mesh memory (world-packs.md section 7.3); these start as lines in world-packs.md section 7.3 and join `budgets.toml` once the P0-7 devices measure them (build-plan.md sections 3.8 and 6.8).

Measured draw cost of the current skins: see 7.4.

### 7.2 A small WebGL2 batcher, not Pixi

The review found that Pixi v8's `multiView` renders into one shared canvas and then copies the result into each view's 2D canvas every frame, is marked experimental, and is 257 KB gzipped as a full build. The 2D pipeline is therefore a small WebGL2 sprite batcher started from Lumischool's `map-gl.ts` (instanced quads, a particle path, context-loss handling), ported into `render` and fed the frame data. The `toon3d` pipeline (a three-step light ramp, back-face ink outlines, blob shadows) comes from the 3D spike. Interactive widgets are not drawn here: the host draws them as DOM overlays from the frame's widget section (spec/ui-and-brand.md section 2).

### 7.3 Many games on one page

The marketing site embeds one to five live games per direction today, and a gallery could show dozens. The policy:

- Every game has a **poster frame** and a short **recorded loop**, made by replaying a bot run's tape through the renderer on the server or at publish time. Galleries show these by default.
- A game becomes **live** when it's visible (IntersectionObserver) and the kid hovers, taps or presses play. A page has a budget of live games set by device tier (four, two or one). Leaving the viewport pauses a game; being evicted from the budget destroys it and frees its looks. Every live game on a page draws through the page's one renderer instance, so the WebGL context limit in section 4 never applies per game.
- The hero game on a marketing page may start live, because it's the one game the page is about.

### 7.4 Measured draw cost

These are the prototype's Canvas 2D numbers, kept as history; the WebGL2 renderer has not been measured. Headless Chrome on an M3 Pro, the R, R2 and R3 play pages at a pixel ratio of 2, the bot playing each template for 150 frames, with the first 30 dropped as warm-up. The time is the main-thread cost of one `Ghost.draw` call.

| Skin | CPU | Platformer p95 / max | Catch p95 / max |
|---|---|---|---|
| R Ink and wash | 1× | 0.1 / 0.3 ms | 0.1 / 0.1 ms |
| R Ink and wash | 4× slower | 0.8 / 1.0 ms | 0.5 / 0.8 ms |
| R2 Morning meadow | 4× slower | 0.6 / 1.8 ms | 0.5 / 1.3 ms |
| R3 Seaside village | 4× slower | 1.5 / 7.3 ms | 1.2 / 5.3 ms |
| Engine default drawing | 4× slower | 0.6 to 1.7 / up to 4.4 ms | 0.5 to 1.2 / up to 2.3 ms |

The skins cost about the same as the engine's plain drawing because their painting is cached. Two limits on what this shows. Chrome records Canvas 2D commands on the main thread and rasterises them on the GPU later, so this measures the main thread, not the GPU; a first run that read a pixel back after every frame (forcing the GPU to finish) gave medians of 15 to 85 ms, which mostly measures the readback itself, so neither number is the time a frame takes on screen. And a CPU slowdown in Chrome isn't a low-end GPU. The E2 gate therefore uses frame times from a real low-end device, recorded with the browser's own frame timing, rather than this benchmark. The performance review found the cost is pixel fill: with software raster, one game at DPR 2 ran at 27.9 fps with the full skin and 60 fps without the paper overlay and parallax. E2 also gates on main-thread busy time with software raster forced and on a 10-minute thermal run.

---

## 8. Lumen's analysis at speed

Lumen's time goes to the reachability graph. For every platform, `reach()` simulates jump arcs from a take-off point every 6 px, in two directions and three hold lengths, plus walk-offs, for every star test. The fix search then rebuilds the whole graph for each candidate gravity, jump and platform position. That's where the 224 ms review and the 2.4 s fix search come from.

The structure that makes it fast:

1. **Jump envelopes.** With instant horizontal speed, a jump's shape doesn't depend on where it starts. For a given (speed, jump, gravity, hold) the arc is one polyline relative to the take-off point. Compute the envelope once per parameter set (a few dozen arcs) and cache it by parameters.
2. **Geometric reachability.** Platform B is reachable from platform A if some take-off x on A, shifted envelope, lands on B's top before hitting anything else. That's an interval test against B's span and a short sweep for ceilings, not a simulation.
3. **Analytic fix search.** The envelope gives the maximum rise and gap directly, so "lowest gravity that makes this jump" and "how far down must this platform move" are solved by bisection on the envelope, not by rebuilding the graph for every candidate.
4. **Confirm with one real run.** After the geometric answer, the bot plays the level once with the real simulation and the recorded tape is kept. The geometric graph decides where to look; the real run is the evidence.
5. **Cache by hash.** Envelopes by parameters, reviews by `(recipe hash, engine version)`, as platform.md already plans for playtests.

The review found the reachability graph ignores enemies, `minStars` and time, so an unwinnable game passed. Review now blocks sharing unless the planner wins on a reviewed seed, models enemies that never move as obstacles and moving ones as time windows, checks star counts statically, and runs in a worker with a budget in work units.

With coyote time, variable jump height and air control (from `walker`), the envelope becomes a region rather than one arc, still computed once per parameter set. The target is the one in platform.md: under 20 ms of CPU per simulated minute, and a full review of a template-sized level under 50 ms in a browser on a mid-range laptop, with the fix search under 200 ms.

Under block recipes, envelopes and reachability are one fact provider among several, recognised by the pattern of bodies and rules a recipe uses rather than by a template name. Lumen first builds an effect graph of every stat and what changes it, derives goals, sub-goals and traps inside a checkable subset, and falls back to sampled play outside it. A game with several seats gets a bot in every seat and per-seat checks. That design is in [spec/lumen-composed.md](spec/lumen-composed.md); the measurements above are the prototype's.

---

## 9. Determinism across browsers

Lumen runs on a server, and kids play in Chrome (V8), Safari (JavaScriptCore) and Firefox (SpiderMonkey). WebAssembly's arithmetic is fully specified apart from NaN bit patterns, so the same core module gives the same results everywhere, provided the core follows these rules (engine-review.md 3.4):

- Transcendental functions (`sin`, `cos`, `atan2`, `exp`, `pow`) come from the `libm` crate, compiled into the module, on every build. No sine table is needed.
- No `HashMap` or `HashSet` in simulation state; every order is an explicit array.
- No relaxed SIMD and no threads in the core.
- Any NaN in simulation state is a fault that blocks the version, and state is canonicalised before hashing.
- Float-to-integer conversions are explicit about saturating or wrapping.
- The server runs the same `.wasm` file as the browsers.
- Effects draw from their own random stream, and a test checks that swapping an effect leaves the simulation's state hash unchanged.
- The simulation's budgets (block work units, module fuel, entity count) are the same on every device. Device tiers change only cosmetic budgets.
- Every physics mode, `rigid` and `rope` included, is ours, uses only IEEE-exact operations and pinned `libm`, and allocates nothing after load. Modes run in a fixed order, and same-mode pairs are resolved by stable key, so results never depend on spawn order (kernel-contracts.md section 2). Rapier is not in the pilot.
- A golden-trace test runs the same recipes, seeds and tapes in Chrome, Safari, Firefox, Node, workerd, iOS WKWebView and Android WebView and compares a hash of the final state. With online play a divergence is a desync between two kids, so workerd is in the per-commit matrix and the matrix gates every engine release (live-play.md section 6.3).
- Lumen's verdicts keep a margin (jump height slack, timing windows), so a borderline level isn't reported as winnable on the strength of a frame-perfect run, and kids play only seeds Lumen reviewed.

---

## 10. Plan

Each phase ends with gates that are measured, as Lumischool's plan does.

This is the plan as of 2026-12-20. The plan of record is now build-plan.md's units, and its calendar is being re-baselined for the 2026-12-24 decisions (plan-review H12). The phases below are corrected where they contradict those decisions, and are otherwise kept as the original sequence.

**E0. Core and contract (2 weeks).** A Rust workspace with the core crate: world layout, `detmath` and random streams, `Pad` and tapes, the walker and loop ported from Lumischool with its tests as the specification, and the step phases. `@wishbox/spec` compiles recipes into the core's binary layout, with ops restricted to schema paths. The vocabulary registry and versioning. Port Star hop and Cookie catch as block recipes (things, stats, rules, a spawner, a patrol behaviour, controls and view), with win and lose rules instead of a goal type.
Gates: both templates run from the same `.wasm` in Node and in the browser; tapes replay to identical state hashes in Chrome, Safari, Firefox, Node, workerd, iOS WKWebView and Android WebView; effects can't change the state hash; each of the four builds is measured and its `budgets.toml` size line is set from that measurement plus 10% (build-plan P0-6 and A4). The old target of 60 KB gzipped for the core alone doesn't hold with the renderer and the 3D modes in the core (rust-core-structure.md section 4).

**E1. Envelopes and the fast Lumen, in Rust (1 week).** Envelopes and geometric tests replace `reach()` and the fix search. Bots drive `Pad`. Review blocks on "the planner wins on a reviewed seed", models enemies, checks `minStars`, uses sequential seed tests, and runs in a worker with a work budget.
Gates: review of Star hop under 50 ms and fix search under 200 ms in Chrome on a mid-range laptop; the broken variants from the review (blocked door, missing stars, oversized levels) are caught.

**E2. Renderer with a look atlas (1 to 2 weeks; the move to Rust adds 1.5 to 3, rust-core-structure.md section 4).** The WebGL2 renderer in `render` drawing frame data from an atlas with LRU and tier budgets, the fill budget, the paper grain baked in, baking in a worker. Port the R skin (and R2, R3) to paint looks.
Gates: main-thread busy time with software raster forced; dropped frames and a 10-minute thermal run on the real low-end devices; canvas memory within the tier budget; visual parity with the scratchpad skins.

**E3. Player and previews (1 week).** One scheduler for every game on a page, visibility gating, rendering only on change while idle, the instance pool, input sampled with timestamps, sound, accessibility, self-hosted fonts. Poster frames and video loops from tapes; the review result delivered with the published game.
Gates: the marketing page with five games stays under its frame budget; a gallery of 40 games starts no engine; first frame of a shared game under 1.5 s on a 10 Mbps connection.

**E4. Vocabulary and modes, in waves (ongoing).** Add atoms and physics modes as families open, three or four families at a time, each gated on its Lumen checks (plan-review H12), including `airJumps` and `wallBounce` on `plat2d` and enemies on flying paths. The 3D modes (`char3d`), `vehicle`, `forces`, `ballistic`, `rigid` and `rope` land here in the main `sim.wasm`, with the collision contract between modes, and `toon3d` in the renderer. Each atom lands with its checks and its bot support.
Gates per atom or mode: golden pilots pass, random input rarely wins, Lumen's checks have a broken-recipe test, and every new mode passes the random mode-pair tests (kernel-contracts.md section 2.9).

**E5 to E8** (section 13.8) add modules, generated looks and scenery, effects and images, and promotion.

**E9 and E10 are folded in.** Physics games and 3D were later phases. Stacking and ropes are now kernel modes and 3D is in the main build, so both are E4 work. Rapier is deferred: it returns only if a trigger in kernel-contracts.md section 3.4 reopens eng Q8, as a measured spike and a separate lazily loaded build.

Before E0, the template work in the scratchpad can continue on the prototype engine; recipes made there carry over because E0 ports the same format.

---

## 11. Language: TypeScript, Rust and WebAssembly

**Decided 2026-12-20: option B, a Rust core inside a TypeScript host**, in the shape described in 11.4 and engine-review.md section 3. Sections 11.1 to 11.3 are the original analysis; engine-review.md 3.5 corrects several points in them.

The first version of this document assumed TypeScript, partly because the comparison started from what runs in Node. Lumen's farm doesn't actually need Node: it needs something that steps games headless on a server. A Rust core compiled to WebAssembly runs in every browser, in Node, and natively on a server, so this section weighs the options without that constraint.

### 11.1 The options

| | Option | What runs where |
|---|---|---|
| A | TypeScript everywhere | Simulation, Lumen, renderer, player and studio in TypeScript; server runs the same code in Node |
| B | Rust core, TypeScript shell | Simulation, rules, bots and Lumen's analysis in Rust, compiled to WebAssembly for browsers and to native code or WebAssembly on the server; renderer, skins, player, input, sound, accessibility and studio stay in TypeScript |
| C | Rust end to end | B plus rendering in Rust (wgpu or WebGL through an engine like Bevy or macroquad), so the page hosts one WebAssembly app |
| D | TypeScript, with WebAssembly for hot spots | A, with Rapier (already Rust) for physics toys and Lumen's analysis moved to Rust later if it becomes the bottleneck |
| E | Other languages to WebAssembly | AssemblyScript, Zig, C or C++, Go, C# |

### 11.2 What I measured

I ported Lumen's reachability graph (`reach()` from `engine.js`) to Rust without changing the algorithm, built it native and for `wasm32-unknown-unknown` with `wasm-opt -Oz`, and timed it on Star hop. All four versions produce the same graph (18 edges, 8 reachable platforms, 7 collectable stars). Times are per graph, the median of three runs of 50, after warm-up.

| Version | M4 Pro, Node 26 | M3 Pro, Chrome 159 |
|---|---|---|
| Original JavaScript (`engine.js`, objects and Sets per arc) | 15.3 ms | |
| The same algorithm as tight JavaScript (typed arrays, no allocation in the loop) | 2.9 ms | 2.6 ms |
| Rust compiled to WebAssembly | 0.75 ms | 0.79 ms |
| Rust native | 0.65 ms | |

The WebAssembly module is 25 KB, 10.5 KB gzipped. The benchmark code is in `.scratchpad/bench/`.

What the numbers say. Data layout is the first factor of five: the original JavaScript allocates on every simulated step, and the tight version doesn't. The language is the next factor of three to four on this kind of code (tight numeric loops). The algorithm is larger than both: section 8's envelopes replace hundreds of thousands of simulated steps with a few dozen arcs per parameter set, which no language change matches. These are numbers for one function on fast laptops; Safari and low-end devices weren't measured, and a full core would have different hot spots.

### 11.3 Weighing them

**Performance.** B and C are about 3 to 4 times faster than careful TypeScript on simulation and analysis, and native Rust on the server is a little faster again. For the player this matters little: stepping a game costs well under a millisecond a frame in either language. For Lumen it matters more, because the farm runs 10 to 20 playtests and an analysis per version, and its CPU cost scales with every edit every kid makes.

**Determinism.** This is the strongest argument for Rust. WebAssembly's floating-point arithmetic is fully specified (only NaN bit patterns can vary), and functions like `sin` compile into the module rather than calling the browser's own, so the same module gives bit-identical results in Chrome, Safari, Firefox and Node. In TypeScript we get the same guarantee only by discipline (section 9: no transcendental functions in the simulation, a sine table, a lint rule). With Rust it holds by construction, as long as we avoid relaxed SIMD and keep the server on the same WebAssembly build, or on native code built with the same `libm` (a native build using the platform's maths library can differ in the last bit). Rapier, which section 4 kept as the fallback for cross-device physics replays, is a Rust library, so in option B it links into our core directly instead of shipping as a separate half-megabyte module.

**Size and start time.** A Rust core sized like ours should fit the engine budget: the reachability port is 10.5 KB gzipped, and a full simulation with rules, bots and analysis would be a multiple of that. Browsers compile WebAssembly as it streams, so start-up cost is small at this size. Option C is different: full Rust game engines on the web ship far larger modules and render into a canvas the page can't style, which conflicts with DOM text and controls (principle 13) and with Canvas 2D skins.

**The boundary.** In B, JavaScript and Rust meet once or twice a frame, not once per entity. The player writes the `Pad` into WebAssembly memory, calls `step`, and reads the `Frame` back as typed arrays over the same memory, with no copying and no strings. Text goes through `text` keys, which already exist for review. This is the main design cost of B: the `Frame` becomes a binary layout instead of a JavaScript object, and skins read looks from it by key.

**Skins and the renderer stay in TypeScript.** (Reversed on 2026-12-22: the renderer moved into the Rust core on WebGL2, rust-core-structure.md. The reasoning below held for a Canvas 2D renderer.) The Canvas 2D API is a JavaScript API, and calling it from Rust once per drawing command costs more than it saves. The watercolour skins are also the part designers and models iterate on daily, and they should stay quick to edit and reload.

**Server.** In B the playtest farm can be a native Rust worker (no Node, small memory, fast start) or WebAssembly in Node or Wasmtime. Running the exact module that browsers run is the safer choice for determinism, and costs only the native-to-WebAssembly difference above.

**Safety.** Recipes are data in every option, so the main safety argument doesn't change. WebAssembly adds a memory sandbox and makes it structurally impossible for the core to reach the DOM or the network, which principle 3 otherwise enforces with a lint rule.

**Development speed.** A is one language, one build and one debugger, with hot reload everywhere. B adds a Rust toolchain, a build step for the core, two test runners and WebAssembly debugging, which is workable in Chrome but less direct than TypeScript. In a pre-alpha where primitives change every week, that cost is real. Claude and Codex write both languages well; the Rust compiler catches more of the mistakes an agent makes in state handling, and TypeScript's ecosystem is closer to the rest of the stack.

**Sharing with Lumischool.** A keeps the kernel shareable as planned in section 3. In B, Wishbox shares Lumischool's patterns (the contract, pilots, tapes, envelopes) and its TypeScript renderer and sound kit, not the kernel code, unless Lumischool moves its kernel to Rust too. The kernel is about 1.5k lines, so porting it to Rust is a few days of work, and Lumischool's tests describe its behaviour precisely.

**Mobile apps.** Both work in an Expo WebView. B also allows a native core in the iOS and Android apps later, without changing games, since the core is already outside JavaScript.

**Other languages.** AssemblyScript reads like TypeScript but has a smaller ecosystem and weaker tooling than Rust. Zig and C produce small modules but give up memory safety. Go and C# carry garbage collectors and much larger runtimes into WebAssembly. Rust is the best fit of these for a numeric, deterministic core.

### 11.4 Decision

**B: a Rust core compiled to WebAssembly, inside a TypeScript host.** The engine is meant to grow into many more mechanics, physics games and 3D (in scope since 2026-12-24), and gameplay has to stay smooth on cheap devices as it does. The core is where that work happens every frame.

The split:

- **Rust:** simulation state and systems, every physics mode in 2D and 3D, collision, the step phases, the blocks, the module interpreter, particles, Lumen's analysis, and, since 2026-12-22, the recipe schema and the renderer (rust-core-structure.md).
- **TypeScript:** the module compiler, Lumen's orchestration, the in-game DOM overlays, the player, the studio and the live layer's Worker.
- **Modules:** generated mechanics are a typed TypeScript subset compiled to the engine's bytecode and run by the interpreter in `script` with exact fuel (build-plan D3). The compiled-trait design in section 13.2 was replaced by this.

The review's main objection to B was the cost of two languages for every schema change. The first answer was to keep the schema and validation in TypeScript. Since 2026-12-22 they're in Rust instead (`crates/schema`), and `@wishbox/spec` is generated from it, so a schema change is made once and the TypeScript types follow (rust-core-structure.md section 4). The module compiler stays in TypeScript because it parses the model's TypeScript source. JSON is read only by `schema.wasm`; the simulation gets the binary layout.

Lumischool keeps its TypeScript kernel, and Wishbox ports the kernel to Rust. The server runs the same `.wasm` as the browsers.

### 11.5 Engine-scale measurements

The decision rests on a second round of benchmarks, which measured the kinds of hot work a large engine does rather than one function. Each is the same algorithm in Rust and JavaScript, and every version produced the same checksum bit for bit. Times are ms on an M3 Pro, the best of three runs. The code is in `.scratchpad/bench/bigbench/`.

| Workload | JS, V8 | JS, Safari | Wasm, V8 | Wasm, Safari | Native Rust |
|---|---|---|---|---|---|
| AI-style mechanic, interpreted (4,000 entities × 600 steps) | 323 | 171 | 218 | 197 | 157 |
| The same mechanic, compiled at runtime to WebAssembly | | | 8.2 | 6.4 | |
| The same mechanic, hand-written | 10.1 | 7.5 | 6.5 | 4.8 | 5.8 |
| 2D physics (4,000 bodies, grid and impulses, 600 steps) | 421 | 362 | 343 | 332 | 342 |
| 3D scene (20,000 nodes, hierarchy and culling, 300 frames) | 369 | 265 | 148 | 154 | 160 |

Interpreting a mechanic costs 20 to 40 times more than running it compiled, in every language, which is why the first design compiled traits to WebAssembly (1.5 KB and about 1 ms to compile for this one). The plan of record now interprets module bytecode with exact fuel (build-plan D3), and eng Q1 asks whether that meets the tier 2 review budget. WebAssembly's lead over JavaScript is largest on 3D scene work (2.5 times in V8, 1.7 in Safari) and small on the physics loop, and WebAssembly ran within 10% of native Rust. Rapier 3D's deterministic build stepped 2,000 bodies in 1.5 ms, with 0.17 ms more to read their transforms from JavaScript; its module is 1.17 MB gzipped. That size, and its allocation while running, are part of why Rapier is deferred (kernel-contracts.md section 3). These are fast laptops; low-end devices will be several times slower, and Firefox wasn't measured.

---

## 12. How generation relies on the engine

When a kid talks to the builder, the model doesn't write game code. It writes a recipe that combines building blocks the engine already runs, and Lumen plays every version before the kid sees it. The variety comes from combinations, layouts, numbers, words and looks. The engine is what makes each result a real, finishable game.

### 12.1 What the model writes

A recipe is JSON from a closed schema of eleven generic blocks (engine-flexibility.md section 5.3):

- **Things, stats, slots and spawners**: templates with a body (a physics mode and a shape) and a look, named numbers owned by the game, a player, a team or each instance, containers, and what to make where and when. Every number has typed stops in world units, a kid-safe range and a label.
- **Rules, behaviours, states, schedules and graphs**, which are the logic: `when` an event, `if` a condition tree, `do` actions, all from registered atoms. "When the player touches a star, add 1 to score and remove the star." Win and lose are actions, so a game can have several goals, or none in a sandbox.
- **Controls and the view**: each player's input scheme, the camera, the HUD and the end card, with text in checked keys so every word a player sees can be reviewed.

The model chooses and combines. It can't produce something the engine can't run, reach the page or the network, or write a game Lumen can't reason about. Because every parameter has a range and a label, the studio can turn any number in any recipe into a control.

### 12.2 Why the mechanics are real

- **One simulation everywhere.** The kid's game, Lumen's bot run and "Watch Lumen play" are the same code with the same physics. In the prototype, Lumen's headless run of Star hop and the live replay both finish in 7.8 s.
- **Same recipe, seed and inputs, same result.** A bot's win is evidence that the game can be finished, and a kid's winning tape can be replayed against the next version as a regression check.
- **Every building block can be reasoned about.** Each carries what Lumen can compute: jump reach, a patrol's position at time t, the items that fall before a timer ends. That lets Lumen explain a problem in the kid's terms ("the jump needs 3 tiles and your ghost jumps 2.5") and propose a fix as ops.

### 12.3 Variety that stays meaningful

| Source of variety | What keeps it meaningful |
|---|---|
| Combining mechanics: "catch pumpkins, dodge bats, and it gets faster" becomes a hero thing, a spawner, a hazard thing and a rule on a timer that raises the fall speed every 10 s | Rule checks: a win path exists, references resolve, the target is possible in the time, no trap is reachable |
| Layout generators the model calls (`layout.platformRun(seed, params)`, `layout.maze(w, h, seed)`) instead of placing every platform | Lumischool's `certified()` pattern: keep only layouts the planner finishes, and require that random input rarely wins |
| Numbers tuned to the player: speeds, gravity, timers, spawn rates | Age-limited bots (`kid-7`, `kid-9`) on several seeds, and a tuning search that moves numbers into a target difficulty band |
| Words: titles, intros, dialogue, quiz text | Text safety before anything is shared |
| Looks: theme, cast, skin, scenery | Skins can't change hitboxes or rules; contrast and readability checks |

A seed gives a fresh level from the same idea, and the checks reject seeds that make an unfair one.

### 12.4 The chat flow

The turn pipeline is defined in build-plan.md and [spec/releases-and-turns.md](spec/releases-and-turns.md); in outline:

1. The kid's message is checked for unkind words and personal details before a model sees it.
2. The model reads the intent: facets, cast, things, must-haves, nice-to-haves.
3. Version 1 starts from the nearest golden game or preset, with the kid's cast and look, so the kid plays quickly. The full build, written as blocks with the model's tools, arrives as version 2.
4. Validation; schema errors go back to the model as a "fix only this" request, at most twice. A fallback keeps the kid's must-haves, or says plainly which one it couldn't keep.
5. Lumen reviews: static checks, bot runs on several seeds in every seat, difficulty, text and visuals. Blocking findings go to the deterministic fix search first and to the model only after that.
6. The kid plays. Later chat edits are small ops on id paths (the hero's gravity from 37.5 to 45 units/s²) that go through the same review; sliders and "Fix it" need no model call at all.

---

## 13. Extensibility: new art, scenery, effects and mechanics

Combining a fixed library goes a long way, but the part of Wishbox that makes it fun is that a kid can ask for something new: a ghost that looks like their cat, a level inside a snow globe with drifting snow, a jump that lets you bounce off walls, a game where you grow plants that become platforms. If every such request ends in "I can't do that yet", the product feels like a template picker. The engine has to be a set of extensible building blocks that the model, and eventually the kid directly, can build new things from.

The difficulty is keeping what section 12 relies on. A new mechanic still has to run the same on every device, still has to be playable by Lumen, still can't reach outside the game, and still has to be editable with controls. The design below gets flexibility by making each kind of new thing a constrained, checkable format, never free code or free markup.

### 13.1 One shape for everything that can be added

Every addition, built in by us or made by the model for one kid's game, is a **kit**: a small, versioned package of data with the same parts.

```ts
interface Kit {
    id: string;                      // "mech.wall-bounce", "scene.snow-globe", "look.cat-ghost"
    kind: "mechanic" | "scenery" | "effect" | "look" | "sound";
    params: ParamDef[];              // type, default, kid-safe range, label: becomes sliders
    uses: Capability[];              // what it needs from the engine (inputs, events, layers)
    body: MechanicBody | SceneryGraph | EffectGraph | LookSource | SoundDef;
    checks?: CheckHint[];            // what Lumen can compute about it, if anything
    origin: "core" | "generated" | "kid";
    review: ReviewRecord;            // who and what approved it
}
```

A mechanic kit's body is a module (spec/modules-and-blocks.md), and most new mechanics need no kit at all, since they're combinations of the eleven blocks. A recipe refers to core kits by id and version, and stores generated kits inside its snapshot, content-addressed, so a remix or a deleted account can't break a game. Our built-in primitives (section 6.3) are registry atoms with `origin: "core"`, written in Rust in the core. Generated kits are written in the constrained formats below. The studio treats them the same way: a generated kit's parameters appear as sliders, its findings appear in Lumen's panel, and it can be remixed.

### 13.2 New mechanics: behaviours in a sandboxed language

**Superseded.** This section is the 2026-12-20 design. The plan of record (build-plan D3 and monorepo.md) replaced traits in a rule language compiled to WebAssembly with modules: a typed TypeScript subset compiled to the engine's bytecode, interpreted with exact fuel, with declared needs bound to stats, slots, states and events, and probes (spec/modules-and-blocks.md). Since 2026-12-24 most new mechanics are combinations of the eleven blocks, and a module is the escape hatch for logic the blocks can't express. The step phases are now the nine in section 6.3. The checks below (probes, declared moves, lints, promotion) carry over to modules.

**Today's plan** (platform.md 3.3) has a scripting VM for ages 11 to 12 as a later escape hatch. For the goal here it moves to the centre: it's how the model writes mechanics that the library doesn't have. The review (engine-review.md section 4) reshaped it as follows.

- **The unit is a trait.** A trait attaches to a tag and has parameters, its own state, rules grouped by phase, and declared reads and writes. Core movement such as `move.platformer` is a trait too, written natively in the core with the same interface.
- **Fixed phases and ownership.** Traits run in the step phases of section 6.3, ordered by (priority, trait id). They never write position. Velocity pushes from several traits sum; replacing a value needs declared ownership of that field in that phase, and two traits claiming the same field fail validation until the model sets a priority. Traits talk through emitted events.
- **One rule language.** Events, conditions with expressions, and about twenty verbs (engine-review.md 4.3), including `resize` for colliders that change size and `history` for input history. The model writes a short text form; our TypeScript compiler parses and checks it and returns errors to the model.
- **Compiled, not interpreted.** Each trait compiles to a small WebAssembly module that imports the core's memory and only its granted query and action functions. Cost is counted statically per block, against one budget per game per step that is the same on every device. Running out is a fault that blocks the version. A reference interpreter checks every compiled trait on its probes.
- **What a trait can do.** Anything expressible as phase rules over the engine's verbs, with the engine owning position and collision: wall bounces, double jumps, gliding, grappling to anchors, plants that grow into platforms, gravity that flips on a switch, enemies that copy the player's last moves. A new physics solver or drawing outside its looks still needs core work.
- **How Lumen checks it.** Every trait ships with probes (a small scene, an input tape and an expected result) that Lumen runs in the real simulation. Traits that change movement declare moves the planner can use. A trait whose probe fails can only be a bonus, never on the only route. Slider ranges are measured at generation time. Lints reject random rewards tied to repeated input, timers that punish absence and unbounded spawning. Check hints are accepted only when the compiler can derive them from the trait itself.
- **How kids get it.** "Make the ghost bounce off walls" goes to `edit.route` as a structural change. If no kit covers it, the model writes a trait, it's compiled and checked, Lumen runs its probes and reviews the game, and the kid gets new sliders and a card that reads as a sentence with tappable numbers. A text view is available to ages 11 to 12 with a parent's opt-in.
- **How the library grows.** Traits that many kids make are candidates for core. Promotion creates a new version, and existing games keep the generated one until the kid accepts the upgrade and Lumen reviews the game again.

### 13.3 New art: looks the engine can draw and the checks can see

Art is a look source the renderer paints into its cache (section 7.1), never free markup or an arbitrary remote image.

- **Constrained vector looks (first).** The model writes a sprite as shapes from a closed grammar (circles, rounded rectangles, paths), colours from the game's palette, and the style's line and wash treatment. The skin paints it in the current style, so a generated "cat ghost" or "grumpy cloud" looks like part of the same picture book. They're tiny, style-locked by construction and easy to moderate.
- **Generated images (in the pilot, decided 2026-12-24).** An image model (Nano Banana 3, with gpt-image as the fallback) generates a backdrop, prop or particle sprite (textures join in R2, proposed in build-plan.md D15 and releases-and-turns.md section 1.6) with a style reference and the game's palette; the pipeline removes the background, crops to the bounds, runs OCR and an image classifier before any device shows it, samples for human review afterwards, and stores it in our own storage. It fills only look fields and never a body or a rule, and the game is playable before it arrives. The lane is in [spec/art-pipeline.md](spec/art-pipeline.md).
- **A kid's own drawing (later).** A drawing in the studio, or a photo of a paper drawing with parent approval, is traced and cleaned into a look. Faces and identifying details are blocked for under-13s.
- **Animation.** Any look can be rigged: split into layers with pivots (body, face parts, arms, hem), animated by small keyframe sets and procedural motion (bob, squash and stretch, blink). Rigs are data, so generated characters animate without new illustration.
- **What the engine guarantees.** Visual size and hitbox are separate numbers, so a large or oddly shaped generated look can't make a level unfair. Lumen's visual checks (contrast, size on a phone, readability of hero, hazard and goal) run on generated looks the same as on library ones.

### 13.4 New scenery: backgrounds as small generative graphs

Scenery is the part kids will play with most, and it doesn't affect gameplay, so it can be the most open.

- A **scenery graph** is a list of layers, each built from a closed set of generators and operators: sky gradients, terrain lines from seeded noise, scatter of looks along a line or in an area (trees, houses, reeds, lanterns), water bands, cloud banks, distance haze, light and time of day, and the style's wash and paper treatment. Each node has parameters with ranges, so "make it later in the evening" or "more trees" are parameter changes, and the scenery can be edited with controls.
- The renderer **bakes** each layer into tall bitmaps once per scene, size and style, so a rich generated landscape costs the same per frame as the cached R skin today.
- Scenery can reference generated looks (13.3), so "a snow globe village" is a scenery graph that scatters generated houses under a glass dome.
- Because scenery doesn't touch the simulation, a generated scenery kit only needs the visual checks: contrast behind the play area, no hidden hazards, and the photosensitivity check below.

### 13.5 New effects: a bounded effect graph

Effects are particles, weather and screen treatments: falling snow, fireflies, sparkles on collect, ripples, glow around the door, wind that sways scenery.

- **Particles** become definitions instead of four presets: emitter shape, rate, lifetime, motion (gravity, drift, swirl from tables), size and colour curves, and a look. Counts are capped per effect and per frame by the device tier.
- **Screen treatments** (glow, tint, vignette, paper grain, ripple) are a graph of vetted nodes. On WebGL the graph compiles to a shader from our own node templates, never from model-written shader text; on the lower device tiers and the CPU backend each node has a cheaper fallback or is skipped.
- **Effects are cosmetic.** They can react to events (`collect`, `hurt`, `win`) but can't change the simulation, so they never affect what Lumen proves. The prototype broke this, because its particles drew from the simulation's random stream; effects now have their own stream, and a test enforces it.
- **Photosensitivity.** Every effect is checked for flash rate and large-area luminance changes before it can be shared, using the WCAG three-flashes threshold, measured on rendered frames. Because effects fire on input, the renderer also caps flash rate, red saturation and luminance change per frame, whatever an effect says.

### 13.6 What the engine needs for this

- **Registries for every kind of kit** (mechanic, scenery node, effect node, look source, sound), versioned, with recipes declaring the kits and versions they use. An engine release never changes what an existing kit version does; it adds a new version.
- **Capabilities as the extension contract.** A kit declares what it uses (an input action, an event, a query, a render layer). The engine grants only those, which is also what Lumen and the reviewers read to know what a kit could affect.
- **Budgets.** Block work units, module fuel and entity counts are fixed and the same on every device, so replays match. Particle, layer and look-memory budgets scale by device tier. All are enforced by the engine rather than trusted from the kit.
- **Evidence-based review for anything without a proof.** Sampled bot play, fuzzing and regression replays become the general path; static proofs are an optimisation for kits that have them.
- **Provenance.** Every kit records its origin, the request that made it, its review and who has used it, so a problem found in one game can be traced to every game that uses the same kit.

### 13.7 Trade-offs

- **Flexibility moves review from proof to evidence.** For core kits Lumen can say "the door can't be reached, and here's the jump that blocks it". For generated mechanics it can say "Lumen didn't reach the door in 10 tries, and it got stuck here". That's still useful to a kid, but weaker, and the fix search has less to work with.
- **Generated content needs more moderation.** Mechanics and scenery are low risk; images are the main moderation cost, which is why the image lane has automated gates before delivery and sampled review after it (art-pipeline.md sections 4 and 8).
- **Kits must be supported forever.** A kid's game from 2027 should still play in 2030. Versioned kits and an interpreter that keeps old versions cost maintenance, and the language for mechanics has to be designed with that in mind from the start.
- **The language is a product decision as much as a technical one.** If kids aged 11 to 12 will read and edit mechanics, the language needs a readable block and text form; if only the model writes it, it can be terser. Designing it for both from the start is cheaper than retrofitting.

### 13.8 Where it fits in the plan

Extensibility doesn't change E0 to E3, but it changes how they're built. The registries, the versioning of atoms and of the module API (the API major and compiler in a recipe's `pins`) and the step phases go into E0, because retrofitting them means migrating every recipe. Core atoms declare the same reads, writes, cost and Lumen facts that a module declares, from the start. The phases after E4:

- **E5. Modules.** The TypeScript-subset compiler, the bytecode verifier and interpreter with fuel, needs bound to blocks, probes and declared moves, structural requests routed to module generation when no combination of blocks covers them, and cards and sliders in the studio.
- **E6. Generated looks and scenery.** Constrained vector looks, rigs, scenery graphs including frames and overlays, baking within tier budgets, OCR and image checks on every look and layer.
- **E7. Effect graphs and generated images.** Particle definitions, the effect node graph with WebGL2 compilation and a CPU backend fallback for server renders, the renderer's flash limiter, the image pipeline with moderation.
- **E8. Promotion.** The pipeline that turns popular generated modules into new registry atoms or core versions.

Physics games and 3D no longer follow as separate phases: both are part of E4 (section 10).

---

## 14. Decisions for Naib

Decided:

- **Language** (2026-12-20). A Rust core compiled to WebAssembly inside a TypeScript host (section 11.4).
- **Kernel sharing.** Wishbox ports Lumischool's kernel to Rust; Lumischool keeps its TypeScript kernel, and the products share patterns and the WebGL batcher.
- **Renderer.** WebGL2 in the Rust core, started from Lumischool's batcher, not Pixi, with Canvas 2D dropped (sections 7.1 and 7.2, rust-core-structure.md).
- **Blocks** (2026-12-24). Eleven generic blocks over a registered vocabulary, with no genre-specific fields, and every game family in scope.
- **2D and 3D** (2026-12-24). One platform, implicit dimension, and one simulation build containing the 3D modes.
- **Multiplayer** (2026-12-24). Online, on Cloudflare Durable Objects modelled on Rally, with an N-seat ABI.
- **Generated images** (2026-12-24). In the pilot, off the simulation's path.

Contracts set by the 2026-12-24 specs, reversible by ADR during Phase 0: one world unit for 2D and 3D, the collision contract between modes, `rigid` and `rope` as kernel modes with Rapier deferred, the seat ABI and tape format, camera rigs as simulation state where controls are camera-relative, and DOM overlays for interactive widgets.

Open:

1. **Target devices.** Buy a Celeron N4000 Chromebook, a 7th-generation iPad and a Fire HD 8 class tablet before E2. Every device budget is unproven until they're measured.
2. **Who gets generated mechanics.** Proposed (pending Naib): every age through chat, with cards and sliders, and the text view for ages 11 to 12 with a parent's opt-in. platform.md 3.3 needs updating to match.
3. **Photos.** Proposed (pending Naib): none at launch, as platform.md 10.2 says, and an attributes-only path later after legal review (engine-review.md 5.2).
4. **3D.** Resolved on 2026-12-24: 3D is in scope now, in the main build, with our own `toon3d` pipeline in `render`.

Proposed (pending Naib), from this revision:

5. **Splitting `sim.wasm`.** Keep one simulation build for 2D and 3D unless the measured size of the combined build fails its `budgets.toml` line, set from the Phase 0 measurement. If it does, the 3D modes move to a lazily loaded build behind the same ABI.
6. **When 3D modes land.** In E4's family waves, with `char3d` in the first wave so "make it 3D" works early, rather than after every 2D family. The order belongs to the calendar re-baseline (plan-review H12).
7. **How modules reach the step.** `sim` defines a `StepHooks` trait with one method per module handler's fixed point (`on_input`, `on_step`, `on_steer`, `on_contact`, `module_pass`), and `Game::step` takes an implementation as a generic parameter. `script::Scripts` implements it, `sim::NoModules` is the empty one, and the `engine` crate passes `Scripts` in every build that steps a game (rust-engine-walkthrough.md section 5, monorepo.md open decision 5).
