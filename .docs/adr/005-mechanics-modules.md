# ADR 005: Mechanics bytecode, the subset, and modules in blocks

- **Status:** Accepted (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** build-plan.md D3, section 3.5, B14 and C1 to C12 (section 2.1), P0-4 (section 4.1);
  spec/modules-and-blocks.md (the definition); monorepo.md "Crates" and open decisions 5 and 6;
  rust-core-structure.md section 3, "How modules reach the step"; rust-engine-walkthrough.md
  section 5; spec/abi-v1.md 5.4, 9.2 and 11.2 (adopted as written); engine-readiness-2026-12-25.md
  sections 2, 5.1 and 7.

Naib accepted the `StepHooks` seam (monorepo.md open decision 5) and approved the tree that puts
module probes and admission in `lumen`. Anything else still Proposed in the sources is in "Still
open". P0-4 still has to prove the language and the interpreter before MEC-1 freezes them.

## Context

Modules are the escape hatch for logic the blocks can't express, such as a goose that learns
where you go. D3 (2026-12-22) fixed the language: a typed TypeScript subset compiled to our own
bytecode, with fixed-size state, exact fuel, movement only through commands, visible text only
through checked keys, and no QuickJS. Plan-review M3 found that a rule could call a module
mid-cascade, modules had no declared way to touch a machine or a slot, and probes ran without the
game. modules-and-blocks.md closes those gaps. Where this summary and a spec differ, the spec
wins (O18).

## Decision

### 1. The language

Modules are type-checked with `tsc` against the generated `wishbox-mechanics.d.ts` for the
game's API major. The full rules are build-plan.md 3.5's table:

- **Header** fields are literals: `name`, `about`, `attach: "instance" | "game"`, `params`,
  `needs`, `state`, `reads`, `inputs`, `moves`, `random`, `says`. `about`, param labels and `says`
  go into the recipe's `text` table as `VisibleText`. Source never names a recipe id.
- **Types:** `number` (f64 compute, f32 store), `int` (i32, saturating), `bool`, string-literal
  enums compiled to integers, `Vec3`, `Entity` (opaque), `list.T(capacity)`, records of these.
  No runtime strings.
- **Control flow:** `if`, `for`, `for of`, `while`, `break`, `continue`, `return`, local functions
  (recursion depth at most 16), and arrow functions only as direct arguments to list and query
  helpers.
- **Excluded:** classes, `try`, `async`, generators, spread of unknown shapes, `any`, `@ts-*`,
  double assertions, module-level `let`, imports other than the API, and every name outside the
  subset and the API, such as `eval`, `Function`, `Date` and `Math` (C6).
- **Arithmetic** is totalised (C4): `x / 0 = 0`, results clamp to ±1e9, `-0` becomes `+0`.
  `ctx.math` is `libm` through the kernel. `**` takes only integer literal exponents.

### 2. Bytecode, verifier, interpreter

- `packages/mechanics` compiles (MEC-3); `crates/script` verifies at load and interprets (MEC-1).
  The server compiles. Bytecode is a cache keyed by `(source hash, compiler build)` and is never
  accepted from a client. Source is canonicalised and stored once by hash with its API major.
- **State** is declared with capacities and laid out in the module's fixed arena block; there
  are no globals, closures or heap (C1), and overflow is a fault. Module blocks are in snapshots
  and the state hash (abi-v1.md 9.2 section 18).
- **Fuel** is exact (C3): fixed cost per opcode, list helpers and kernel calls charged by work
  with a per-call cap, and a per-module per-step budget, `[fuel] module_step` (20,000, a target
  until P0-4 sets it). Overrun is the terminal `ModuleFuel` fault.
- **The API registry** in `crates/script` holds names, argument types, costs, capabilities and
  the vocabulary action each call equals. Codegen writes the `.d.ts` and the compiler's API table
  from it (MEC-2), so the compiler and the verifier can't disagree.
- **Versions** (C11): old API majors stay as `.d.ts` files and verifier tables; a module runs on
  the major it was admitted under. The compiler build hash and API major are in `pins` and in
  `sim_review_key`.

### 3. A module in the recipe

```ts
interface ModuleEntry {
    id: ModuleId;           // mod: namespace; Ref<"module">
    rank: Rank;             // module pass order and random stream key
    source: SourceHash;     // canonical source, with its API major
    on: OwnerKind;          // { kind: "thing", thing } | { kind: "tag", tag } | { kind: "game" }
    params: ParamValue[];   // { id, value }, one per declared param
    bind: Binding[];        // { id, ...target }, one per declared need
    probes: Probe[];        // section 6
}
```

- `modules` is an ordered collection with unique ranks; at most 8 per game. A module on a thing
  or tag runs for each live instance, one on the game runs once.
- Params and bindings are keyed collections whose ids are the source's declared names, one each.
  All recipe ids live in `Ref` fields, so `rename` never edits source.
- The `module` op (C10) replaces source by id and carries params over by id and type, bindings by
  id and need kind, listing dropped ones in the diff.
- **Removing an entry always leaves a valid recipe:** module behaviour entries return `none()`,
  and its events are never raised. SCH tests remove every module from every corpus recipe.

### 4. Needs, bindings and scopes

`needs` replaces `writes`. The kinds (modules-and-blocks.md 3.1): `stat` (`read`, `change`,
`set`, `move`), `slot` (`read`, `put`, `take`, `consume`), `machine` (`read`, `set`), `event`
(`on`, `emit`), `thing` (`read`, `spawn`, `remove`), `selector` (`read`, `move`), `tags` and
`anchor` (`read`). There is no graph need in API v1 (slots-and-graphs.md 14, item 27).

- **Same semantics as actions:** a call that equals a vocabulary action has its clamping,
  conservation, events, tombstone rules and work-unit cost, charged to the module's fuel. Writes
  are immediate; events are queued into the wave modules-and-blocks.md 4.1 gives.
- **Instigator** is that of the handled event; in `onStep`, the owner of `self` or nobody.
- `sign` and `most` are allowed only on `change`, and a call outside them is the `ModuleNeed`
  fault. `limit` is required with `spawn`.
- **Bindings** map each need to a block id through a `Ref` field, with kinds and cardinality
  checked; a machine need binds each local state name to a `Ref<"state">`.
- **Scope** is a selector naming whose stat, slot or machine a write may touch, checked at every
  call (`ModuleScope` outside it). A scope that can include a player's hero or a gate turns off
  negative claims for the game (C2).
- **The access table** joins needs and bindings per block id. The event graph, Lumen's effect
  graph (lumen-composed.md 3.3), the lints and the module's card read it.
- **Kernel reads** stay in `reads` (`position`, `velocity`, `facing`, `contacts`, `grid`,
  `input`). There is no position write; movement is commands (`impulse`, `channel`, `override`,
  `towards`, `teleport`, `tween`, `moveCells`) applied at the start of Movement.

### 5. Where modules run, and the seam

| Phase | Handler | Its events go to |
|---|---|---|
| 1 Input | `onInput(ctx, self, action)`, after every seat is latched | wave 0 |
| 4 Behaviours | `onStep(ctx, self)` first, then `onSteer(ctx, self)`, read-only | wave 0; none |
| 6 Contacts | `onContact(ctx, self, contacts)`, after the collision pass | wave 0, after the kernel's |
| 7 Rules | `onEvent(ctx, self, events)`, in the module pass | the resumed cascade |

- Each handler runs at most once per step, over live attached instances in spawn key order (C7).
- **A rule reaches a module only through an event the module binds with `on`.** No rule action
  calls a module, a module never runs a rule, and a module can't claim `win` or `lose`.
- **The module pass** runs once per step in phase 7, between the cascade and the resumed cascade,
  and counts as one of the 8 waves (ADR 004). Modules run in rank order, later ones see earlier
  writes, and events the pass raises reach no module in that pass. A module-bound event raised in
  or after the pass is delivered in the next step's pass, first; the queue is abi-v1.md 9.2
  section 19, and overflow is `QueueOverflow` (queue 2).
- **Modules as behaviours:** an entry `module: Ref<"module">` whose `onSteer` returns `towards`,
  `away`, `hold()` or `none()`. The verifier rejects any write, emit, command or state change in it.
- **B14:** no kernel call and no rule ever enters the interpreter; call depth from the host is one.

**The seam (accepted).** `sim` defines `StepHooks` and calls it at each fixed point inside
`Game::step`. `script` implements it as `Scripts`, `sim::NoModules` is the empty implementation
for `sim`'s own tests, `engine` passes `Scripts` in `sim.wasm` and `review.wasm`, and `lumen`
steps games the same way.

```rust
pub trait StepHooks {
    fn on_input(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
    fn on_step(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
    fn on_steer(&mut self, w: &World, out: &mut SteerTable) -> Result<(), Fault>; // read-only
    fn on_contact(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
    fn module_pass(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
}
// sim: pub fn step<H: StepHooks>(&mut self, pads: &[Pad], hooks: &mut H) -> Result<StepOut, Fault>
```

`step` is generic over the hooks, so `sim` has no trait objects. `StepCtx` (time delta, RNG bank,
work budget) is built only inside `step`. `StepOut` carries the phase 8 outcome change and the
work units and fuel spent; the ABI's `step(n)` loops over it and stops on a fault or an outcome
change. The crate graph stays `schema` ← `sim` ← `script` ← `lumen`.

### 6. Probes and admission

- **Probes are data on the entry** (`id`, `says: Ref<"text">`, `setup?`, `tape`, `expect`), with
  no rank. Each runs on the current game in `review.wasm` per probe seed: run A with the module,
  expanding the tape's macros into a concrete Tape v1, then run B with the entry removed,
  replaying that tape. It passes when `expect` holds on every run A and fails on every run B.
  True on both is rejected; a failure goes back to the model with both traces, at most twice.
- **Run B's tape is re-stamped** with the ablated `sim_hash` and no end fields, seat streams
  byte-identical (abi-v1.md 11.2). Replay keeps its strict check, and only the probe runner and
  in-game ablation re-stamp.
- `setup` is only `set` ops on stat `start`, `min`, `max` and spawner `count`, `limit`. `expect`
  is a rules.md condition on `game` plus places (`frac`, `pos`, `anchor:`, `mark:`) and the time
  forms `at`, `always`, `sometime`. Tapes use modules-and-blocks.md 7's macro grammar; declared
  `moves` are open-loop macros kept in source.
- **Checks the model can't tune** (C12): property probes, mutation adequacy and in-game ablation,
  through the same runner.
- **Admission** (C5) is part of every review: spawners at cap, lists full, contact caps
  saturated, random kid input for the time cap, params at their extremes. Fuel is fitted to a
  cost model over attached-instance counts, and the module is admitted only if the extrapolation
  to the caps, with a margin, fits. Ops that change counts re-check it.
- **Where they live (accepted):** `lumen/probes.rs` (MEC-4) and `lumen/admit.rs` (MEC-5), since
  both need Lumen, which sits above `script`. The MEC lane owns both.
- **Lints:** a module that declares `random` can't call reward APIs from input-triggered
  handlers (C8, in the verifier), and is a random node in rules.md 10.1's path lint. Each module
  is one event-graph node, able to raise every declared event. `says` text counts towards the
  text caps.

## Reasons

- Our own bytecode gives fixed state, exact fuel and the same behaviour on every target, which
  replay, review and live play need, and QuickJS can promise neither.
- Events at fixed points keep interpreter depth at one, fuel batched per phase, and every goal a
  rule Lumen reads. Needs bound by `Ref` let renames, the effect graph and the lints see module
  writes without reading bytecode.
- Probes with ablation on the current game test the module where it's used.
- `StepHooks` keeps the phase order in `sim`, dependencies one way and `dyn` out of `sim`; probes
  and admission in `lumen` follow the crate graph.

## What it rules out

QuickJS or any general JavaScript runtime; client-supplied bytecode; a module as a rule action, a
module running a rule or claiming an outcome; position writes, undeclared writes and recipe ids in
source; more than one entry per handler per step; `engine` driving the phases one at a time; trait
objects in `sim`; probes in source or library scenes, and probes that pass without the module;
`probes.rs` and `admit.rs` in `script`.

## Tests and gates

**P0-4 proves it first:** the subset compiler, the verifier and interpreter, a hand-written API
slice with block needs, three ported mechanics (ice slide, owl sleep-chase-bored, tower support)
and five model-written ones (conveyor, magnet, tower shooting the nearest foe, a hungry pet, a door
after a switch sequence).

| Gate | Target |
|---|---|
| (a) | Equal per-step hashes on Node, Chromium, Firefox and WebKit over 10,000-step tapes for all eight |
| (b) | Identical fuel counts on every target |
| (c) | The hostile corpus all rejected or faulted |
| (d) | Lantern Peaks review with one trivial module on the hero costs at most 1.5× the work without it (target) |
| (e) | Five new mechanics, k = 3: at least 60% pass first try, 85% within two repairs (target) |
| (f) | Interpreter and verifier add at most 40 KB gzipped to `sim.wasm` (target) |

It also measures the module pass cost on the tier 3 profile. A miss follows build-plan.md 4.3:
(a) to (c) are design bugs fixed in Phase 0; (d) and (e) have their own fallbacks there.

| Unit | What checks this ADR |
|---|---|
| MEC-1 | C1 snapshot differential; C2 random API calls over 10,000 recipes, a cloud module writing the hero faults; C3 hostile corpus faults at the same step everywhere; C4 hashes; C8 load rule; B14 depth harness; modules-and-blocks.md 4 tests |
| MEC-2 | C9: handlers for undeclared inputs rejected |
| MEC-3 | C6 escape corpus; E11 module fuzz; F4 canonicalisation |
| MEC-4 | C12 weak-probe fixtures rejected or flagged; modules-and-blocks.md 6 tests |
| MEC-5 | C5 admission tests; oracle O7 |
| MEC-6 | C10 dropped params and needs listed; C11 stored modules replay on their pinned major |
| SCH-10, LUM-10 | Module nodes in the cycle and depth checks; needs in the effect graph |
| LUM-3 | C7 benchmarks with a module attached |
| P0-3, HAR-8 | No `RefCell`, `Rc<` or `dyn` in `sim` and `lumen`; verifier and compiler fuzz clean nightly |

## Still open

Proposed (pending Naib) and not covered by their acceptance. Agents build against the default until
they answer. Numbers are modules-and-blocks.md's open decisions.

1. **`onLate` (1):** dropped.
2. **Cross-step cycles (2):** one pass per step and late delivery are fixed by ADR 004 and
   abi-v1.md 9.2. Default: a loop back to a module across steps, self-loops included, is
   rejected, and each late path warns.
3. **Probes as entry data (4):** on the entry, not in source.
4. **Probe seeds and pass rule (5):** seeds 1 to 4, all with, none without.
5. **Probe caps (6):** 4 probes per module, 3,600 steps per run and per tape.
6. **Probe `setup` (7):** as in section 6.
7. **Macro expansion (8):** once, in run A; run B replays. Re-stamping (17) is fixed by abi-v1.md.
8. **`go` defaults (9):** within 0.5 units, at most 10 s; a timeout is a tape error.
9. **Write scopes (10):** `self`, `owner`, `instigator`, `game`, `team-of(owner)`, a one-instance
   thing, `tag:<name>`, `hero`, `each-player`.
10. **`sign` default (11):** `"any"`, which leaves the stat outside the checkable subset.
11. **Module events (12):** all `skill: false`.
12. **Emit parties (13):** `self` is the handled instance or `game`, no `other`, unless `parties`
    sets them from handles the handler holds; `other` is always an instance.
13. **`set` and `move` needs (14):** `set` reads as `set-stat`, edges bounded by `max - min`;
    `move` adds conserving edges both ways between its stats.
14. **Tombstones in the pass (15):** events naming one are dropped except `removed`, which is
    delivered with the tombstone as `self`, readable and not writable.
15. **Behaviour output (16):** velocity only; facing follows it, kept on `hold()`; no aim.
16. **Writes to nobody (18):** a no-op at base cost, not a fault; validation rejects a write scope
    that can be empty in any handler context.
17. **`most` (19):** held by the run-time fault and the C5 stress suite, not a static check.
18. **workerd in P0-4 (monorepo.md decision 6):** proposed for gates (a) and (b). Default, per
    build-plan.md P0-4: modules on workerd are first gated at P0-5.
19. **P0-4 can't run as written** (engine-readiness section 2, item 3): gate (d) needs a review
    before LUM-3, and the ported mechanics need movement and contacts before SIM-4 and SIM-5.
    Proposed: a named throwaway kernel, with gate (d) measured against the prototype `lumen.js`
    or moved to LUM-3. The source leaves the choice open. This draft suggests the throwaway
    kernel under `spikes/`, gate (d) against `lumen.js`, re-measured in LUM-3.

Still to measure: the module pass on tier 3 (P0-4), a probe's wall time at the caps on the server
pool, how often first probes pass ablation (MEC-4), and in-game ablation cost per review.

## Amended 2026-12-25

Decided (Naib, 2026-12-25, console-release.md section 6 item 10): the capability boundary for
mechanics is written down and tested as an invariant.

- **The boundary.** A module reaches only its game: the stats, slots, states and events its needs
  bind, the commands the API offers, and checked text keys. It can't reach network, storage,
  platform services or UI outside the game surface. That's already true of the design (section 2
  and build-plan.md 3.5); this records it as a rule an API change can't break quietly.
- **Why it's written down.** It's the argument for treating made games as content rather than new
  product features under platform rules on downloaded code (console-release.md section 2), and it
  keeps the interpreter acceptable on hosts with no JIT.
- **How it's tested.** MEC-2 adds a registry check that fails CI if any API entry's declared
  effects name anything outside the game's own state, events, commands and checked text keys, and
  the C3 hostile corpus gains cases that try each excluded capability (build-plan.md oracle O12).
  A new API entry that needs anything outside the boundary is an ADR, not a registry change.

## Decided 2026-12-25

Still open item 19 (P0-4 as written): decided by Naib on 2026-12-25. P0-4 runs on a named throwaway kernel under `spikes/`, gate (d) is measured against the prototype `lumen.js`, and LUM-3 measures it again on the real planner. Every other still-open item here keeps its written default.
