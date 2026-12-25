# The Rust engine, walked through

Written 2026-12-22. A tour of how the Wishbox engine core would be built in Rust: the overall
shape, the files, and a closer look at the parts that matter most, with code. It follows
[rust-core-structure.md](rust-core-structure.md) (what lives in Rust), [monorepo.md](monorepo.md)
(the crate and file layout), the specs in [spec/](spec/) (rule semantics and the step, modules,
kernel contracts, composed Lumen) and the engineering design for determinism and versions.
The engineering design's step, rule language and Lumen sections are stale (rust-core-structure.md
section 4 lists them): where this walkthrough cites them below, it takes only the movement
solver and the reach planner, never their phase, delivery or goal models.

Revised 2026-12-24 for Naib's decisions of that day and the specs in [spec/](spec/). The recipe
is now eleven generic blocks over a registered vocabulary, with no `dims` field and no single
goal. Physics modes are chosen per body, and a contract defines how bodies in different modes
collide. `rigid` and `rope` are kernel modes, Rapier is deferred, and there is one `sim.wasm`
for 2D and 3D. The ABI has N seats. Crate names follow monorepo.md instead of the earlier
`gh-*` names.

Revised 2026-12-25 for [spec/abi-v1.md](spec/abi-v1.md) and
[spec/slots-and-graphs.md](spec/slots-and-graphs.md), which Naib adopted that day: f64 compute
with f32 storage types, A2's random draw, faults that end the instance with no pre-step state,
and a frame of fixed-capacity sections.

The code is illustrative. It shows the real types and interfaces I'd start from, but there's
no Rust toolchain on this machine yet, so none of it has been compiled. Names, fields and
signatures will move once it is. Where a spec defines a contract, the spec wins over the code
here.

## 1. The shape

```
  TypeScript host (DOM app, in-game overlays, input, audio, network)
        │  numeric ABI for sim.wasm and review.wasm; generated bindings for render and schema
  ┌─────▼──────────────────────────────────────────────────────────┐
  │ engine     the four builds: sim · review · render · schema      │
  ├──────────────┬──────────────────────┬──────────────────────────┤
  │ lumen        │ render               │ script                   │
  │ effect graph │ framing, ink2d,      │ modules: verifier, fuel, │
  │ providers    │ toon3d, decorative   │ needs, module pass       │
  │ planner, bot │ HUD, pick, stills    │                          │
  ├──────────────┴──────────┬───────────┴──────────────────────────┤
  │ sim        arena · seats and rigs · nine phases · kernel modes  │
  │            collision contract · blocks that run · tapes · hash  │
  ├─────────────────────────┼──────────────────────────────────────┤
  │ schema     eleven blocks · registry of atoms · units · refs     │
  │            condition trees · ops · hashes · pack format         │
  │ art        parts, finishes, palettes, overlay tokens             │
  └────────────────────────────────────────────────────────────────┘
```

Three loops run on top of it:

- **The play loop**, 60 times a second: write each seat's Pad, `step` the world through its
  phases, read the frame data, draw the world and the decorative HUD, and lay the DOM overlays
  over the stage from the frame's widget section.
- **The review loop**, in a worker or in the server's engine pool: Lumen loads the same recipe
  into its own instance, builds the effect graph, picks the fact providers whose patterns
  match, and steps the world thousands of times with no drawing at all, with a bot in every
  seat.
- **The live loop**, in a `Session` Durable Object for online games: it steps the same
  `sim.wasm` on the confirmed inputs of every seat and compares state hashes with the clients
  (live-play.md section 4).

All three use the same `step` from the same bytes. That's what makes Lumen's verdicts true for
the game the kid actually plays, and what lets two kids in different homes agree on the result.

## 2. Files

The full layout is in monorepo.md. Each crate keeps one longer file per concept, flat under
`src/`; "blocks:" and "modes:" below are labels, not folders.

```
wishbox/
  Cargo.toml                    workspace, shared lints, release profile
  crates/
    schema/src/
      lib.rs  recipe.rs  ops.rs  hash.rs  migrate.rs  binary.rs  index.rs
      units.rs  ids.rs  refs.rs  expr.rs  registry.rs  atoms.rs  pack.rs
      blocks: things.rs  stats.rs  rules.rs  behaviours.rs  states.rs  schedules.rs
              spawners.rs  slots.rs  graphs.rs  controls.rs  view.rs
      catalog/                  presets, stops, starter worlds (data)
    sim/src/
      lib.rs  math.rs  rng.rs  world.rs  step.rs  seats.rs  rig.rs  spaces.rs  collide.rs
      modes:  none.rs  path.rs  grid.rs  plat2d.rs  free2d.rs  char3d.rs  vehicle.rs
              forces.rs  rigid.rs  rope.rs  ballistic.rs
      blocks: selectors.rs  stats.rs  rules.rs  behaviours.rs  states.rs  schedules.rs
              spawners.rs  slots.rs  graphs.rs  controls.rs  outcome.rs
      widgets.rs  pack.rs  tape.rs  query.rs  cost.rs  hash.rs
    script/src/
      lib.rs  bytecode.rs  verify.rs  interp.rs  api.rs  needs.rs  pass.rs
    lumen/src/
      lib.rs  verdict.rs  effects.rs  subset.rs  goals.rs  providers.rs  reach.rs  planner.rs
      search.rs  sample.rs  bot.rs  seats.rs  findings.rs  fix.rs  certify.rs  look.rs
    art/src/
      lib.rs  parts.rs  shapes.rs  finish.rs  palettes.rs  tokens.rs  overlay.rs  contrast.rs
    render/src/
      lib.rs  frame.rs  framing.rs  webgl2.rs  cpu.rs  ink2d.rs  toon3d.rs  mesh.rs  pack.rs
      text.rs  diff.rs  pick.rs
    engine/src/
      lib.rs  abi.rs
    cli/src/
      main.rs                   wbx codegen | replay | trace | corpus | minimise | bench | pack
  harness/
    corpus/                     golden recipes, tapes and expected hashes
    determinism/                the same tapes on Node, every browser engine and workerd
```

Two rules keep this tidy as it grows. Dependencies only point one way (`schema` ← `sim` ←
`script` ← `lumen`; `art` ← `render`), which a CI check on `cargo metadata` enforces. `sim`
reaches modules only through the `StepHooks` trait it defines (section 5), which `script`
implements. And each
crate is organised by feature: a new physics mode is a new file plus one registry entry, and a
new action, query or widget is one entry in `schema/src/registry.rs` with no new recipe field.

### The workspace file

```toml
# Cargo.toml
[workspace]
members = ["crates/*"]
resolver = "2"

[workspace.lints.rust]
unsafe_code = "forbid"          # engine sets its own level for abi.rs

[workspace.lints.clippy]
float_cmp = "deny"
unwrap_used = "deny"            # faults are values (section 3.5 of the design)

[profile.release]
opt-level = "s"                 # size matters for every .wasm
lto = true
codegen-units = 1
panic = "abort"
```

```toml
# crates/engine/Cargo.toml
[features]
sim = ["dep:script"]                        # sim.wasm: every kernel mode, 2D and 3D, and modules
review = ["sim", "dep:lumen"]               # review.wasm: sim.wasm plus Lumen
render = ["dep:render", "dep:art"]          # render.wasm: both pipelines
schema = []                                 # schema.wasm: validation, ops, hashes
```

There is no `dim3` and no `rapier` feature. A 3D game loads the same `sim.wasm` as a 2D one,
and the server's engine pool runs `review.wasm` in Node worker threads, the same bytes the
browser runs. `script` is in `sim.wasm`, not only in `review.wasm`, because the play build in
the browser and the live layer's `Session` object both step games that may have modules
(build-plan D9; P0-4(f) budgets the interpreter and verifier inside `sim.wasm`).

## 3. Deep dive: maths that gives the same answer everywhere

WebAssembly's `+ − × ÷` and `sqrt` follow IEEE 754 exactly, so they match across browsers,
Node and workerd. Library functions like `sin`, `atan2` and `exp` don't have that guarantee if
they come from the host, so the core compiles its own, from the pinned `libm` crate (A3). That
code lives in one place, `sim/src/math.rs`, and nothing else in the simulation may call
`f64::sin` or `f32::sin`. Clippy's `disallowed_methods` enforces it.

The float rule is decided (Naib, 2026-12-25) and spec/abi-v1.md section 2 sets out how it's
enforced: compute in f64, store in f32, round once on every write. `math.rs` has two families of
types. The compute types do arithmetic; the storage types do none, so adding two stored values
without widening them doesn't compile, and every write goes through `store`, where the NaN rule
lives.

```rust
// sim/src/math.rs

/// Compute type: three f64. Only these do arithmetic.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64, // y is up in every game (D11)
    pub z: f64, // used by top-down 2D games as well as 3D (kernel-contracts.md 1.2)
}

impl Vec3 {
    pub const ZERO: Self = Self::new(0.0, 0.0, 0.0);
    pub const UP: Self = Self::new(0.0, 1.0, 0.0);

    pub const fn new(x: f64, y: f64, z: f64) -> Self {
        Self { x, y, z }
    }
    pub fn dot(self, o: Self) -> f64 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }
    pub fn length(self) -> f64 {
        self.dot(self).sqrt() // sqrt is correctly rounded, so deterministic
    }
    pub fn normalized_or(self, fallback: Self) -> Self {
        let l = self.length();
        if l > 1e-6 { self * (1.0 / l) } else { fallback }
    }
}

// Add, Sub and Mul<f64> as usual, on Vec3 only.

/// Storage type: an f32 with no arithmetic. Every arena column, table row and module block
/// stores these.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(transparent)]
pub struct S32(f32);

/// Three S32, 12 bytes, no padding.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(C)]
pub struct SVec3 { x: S32, y: S32, z: S32 }

impl S32 {
    pub fn load(self) -> f64 { self.0 as f64 } // widening is exact
    /// Rounds to nearest even. NaN, infinities and -0.0 become +0.0, and a non-finite value
    /// sets the step's finiteness flag (abi-v1.md 2.5).
    pub fn store(x: f64, site: Site) -> Self { /* ... */ }
}

impl SVec3 {
    pub fn load(self) -> Vec3 { Vec3::new(self.x.load(), self.y.load(), self.z.load()) }
    pub fn store(v: Vec3, site: Site) -> Self { /* each component through S32::store */ }
}

/// The only transcendental functions the simulation may call, in their f64 forms. libm is
/// compiled into the module and pinned, so every target runs the same instructions.
pub fn sin(x: f64) -> f64 { libm::sin(x) }
pub fn cos(x: f64) -> f64 { libm::cos(x) }
pub fn atan2(y: f64, x: f64) -> f64 { libm::atan2(y, x) }
```

Every function in `math.rs` has a golden table of inputs and expected bit patterns, checked on
every target in the determinism matrix. That's the "table trig" of Naib's 2026-12-25 answers:
pinned `libm` with golden tables, as A3 says, and no lookup tables.

All lengths are in world units, about a metre (kernel-contracts.md section 1). Pixels per unit
is a look setting in `render`, so a side view, a top-down view and a 3D version of the same game
share every number in the recipe.

Randomness is counter-based. Each user of randomness (a spawner, a schedule's variation, a
module, the kid-like bot) has its own stream, so adding a new spawner doesn't shift the numbers
every other part of the game sees. That keeps remixes and edits stable. The draw is A2's three
nested `splitmix64` calls, and the stream key comes from ranks, never ids: a purpose tag plus
the owning element's rank, plus the spawn ordinal for spawned instances or the declared stream
name for modules. The counters are state (section 17 of the state stream, abi-v1.md 9.2).

```rust
// sim/src/rng.rs
#[derive(Clone, Copy, Debug)]
pub struct Rng {
    seed: u64,
    stream_key: u64, // from a purpose tag and ranks (A2), compiled at load
    counter: u32,
}

impl Rng {
    pub fn new(seed: u64, stream_key: u64) -> Self {
        Self { seed, stream_key, counter: 0 }
    }
    pub fn next_u32(&mut self) -> u32 {
        // draw = splitmix64(splitmix64(splitmix64(seed) ^ stream_key) ^ counter)
        let x = splitmix64(splitmix64(splitmix64(self.seed) ^ self.stream_key) ^ self.counter as u64);
        self.counter = self.counter.wrapping_add(1);
        (x >> 32) as u32
    }
    /// uniform in [a, b), computed in f64
    pub fn range(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * (self.next_u32() as f64) * (1.0 / 4_294_967_296.0)
    }
}

fn splitmix64(mut z: u64) -> u64 {
    z = z.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}
```

## 4. Deep dive: the world

A recipe's `Thing` is a template. Instances are slots in fixed columns (structure of arrays),
sized once from the recipe's caps when the game loads. After `load`, memory never grows
(invariant M1 in the design), so the host's typed-array views of the columns never go stale.

```rust
// sim/src/world.rs
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct InstanceId {
    pub slot: u32,
    pub gen: u32, // a reused slot gets a new generation, so stale ids stop matching
}

/// Every position has three components in every game. A side-view game holds z at 0 and a
/// top-down game holds y at 0, so converting either to 3D remaps nothing.
/// Columns are storage types (SVec3, f32 underneath); code loads them into f64 Vec3 to compute.
pub struct Transforms {
    pub pos: Box<[SVec3]>,
    pub prev: Box<[SVec3]>,
    pub half: Box<[SVec3]>,  // collider half extents, separate from the look's size
    pub facing: Box<[SVec3]>,
}

pub struct World {
    pub step: u32,
    pub caps: Caps,
    pub alive: Box<[bool]>,
    pub gens: Box<[u32]>,
    pub template: Box<[u16]>,   // index into templates in rank order
    pub owner: Box<[SeatOrNone]>,
    pub spawn_key: Box<[u32]>,  // the one ordering column for instances (things-and-players.md 2.2)
    pub space: Box<[u8]>,       // an instance belongs to exactly one space (kernel-contracts.md 2.7)
    pub mode: Box<[ModeId]>,    // physics mode per body, changed only by set-mode
    pub xf: Transforms,
    pub vel: Box<[SVec3]>,
    pub stats: StatTable,       // one row per (stat, owner): game, seat, team or instance
    pub slots: SlotTable,       // per Slots block and owner: held items in put-in order
    pub graphs: GraphTable,     // per graph and owner: current node, entered step, unlocked bits
    pub machines: MachineTable, // current state per States block and owner
    pub seats: Seats,           // Pads, controllers, results, camera rigs
    pub next_spawn_key: u32,
    pub free: FifoFreeList,
    pub events: Waves,
}

impl World {
    pub fn spawn(&mut self, def: &SpawnDef) -> Result<InstanceId, Fault> {
        let slot = self.free.pop().ok_or(Fault::EntityCap)?;
        let i = slot as usize;
        self.gens[i] = self.gens[i].checked_add(1).ok_or(Fault::GenerationExhausted)?;
        self.alive[i] = true;
        self.template[i] = def.template;
        self.spawn_key[i] = self.next_spawn_key;
        self.next_spawn_key += 1; // never reused within a round, even after a removal
        self.space[i] = def.space;
        self.mode[i] = def.mode;
        self.xf.pos[i] = def.pos;
        self.stats.init_instance(i, def.template);
        Ok(InstanceId { slot, gen: self.gens[i] })
    }

    pub fn get(&self, id: InstanceId) -> Option<usize> {
        let i = id.slot as usize;
        (self.alive.get(i) == Some(&true) && self.gens[i] == id.gen).then_some(i)
    }
}
```

A snapshot is the state stream of spec/abi-v1.md section 9.2: every slot to the high-water mark,
the stats, slot, graph and machine tables, the seat state (controllers, latched Pads, results and
the stored part of each rig), the free list, the RNG counters and the late module deliveries.
Event waves live inside one step, so none is in it. The state hash runs over the same bytes in
a fixed order, so two devices agree on a hash only if they agree on every field that affects
play.

## 5. Deep dive: the step

Each step runs the same nine phases in the same order (rules.md section 4.1). Systems declare
their phase, and within a phase they run in one total order by rank, never by id (B2). Reads are
sequential, so a later system sees earlier writes, and there's no disjoint-write check; the only
load-time conflict check is two overrides on one axis.

Modules run at fixed points inside those phases (modules-and-blocks.md section 4.1), but `sim`
can't depend on `script`. So `sim` defines a `StepHooks` trait with one method per fixed point
and calls it from the step, and `script` implements it. `Game::step` takes the implementation
as a generic parameter, so `sim` has no trait objects. The `engine` crate owns a `Game` and a
`Scripts` and passes the `Scripts` on every step, in `sim.wasm` and `review.wasm` alike, and
`lumen` does the same when it steps a game. `NoModules` lets `sim`'s own tests step a game with
no modules. Naib accepted this seam and `match` dispatch on 2026-12-25 (engine-readiness-2026-12-25.md section 7, rust-core-structure.md section 5).

```rust
// sim/src/step.rs
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Phase {
    Input,          // latch each seat: its join, leave or choice, then its Pad; rigs; onInput
    ClocksAndStats, // timers, per-second stat change, schedules, beats
    States,         // condition transitions
    Behaviours,     // onStep, then desired velocity, facing and aim; onSteer for module entries
    Movement,       // the kernel modes, in a fixed order (section 6)
    Contacts,       // touch, collect, hurt from the cross-mode contact pass; then onContact
    Rules,          // the cascade, the module pass, the cascade again, the becomes wave
    Outcome,        // win, lose and ranking per player or team
    Frame,          // frame data: draw items, widget state, rigs
}

/// Built by `Game::step` from the game's own fields and handed to each phase and hook. The
/// type is public because `StepHooks` methods receive it; only `sim` constructs one.
pub struct StepCtx<'a> {
    pub dt: f64,
    pub rng: &'a mut RngBank,
    pub budget: &'a mut WorkBudget, // the per-step block budget, separate from module fuel
}

/// What one step reports besides its new state (monorepo.md, the `sim` interface).
pub struct StepOut {
    pub outcome: Option<OutcomeChange>, // sides whose status changed in phase 8, if any
    pub work: WorkUsed,                 // work units and module fuel spent this step
}

/// The fixed points where modules run (modules-and-blocks.md section 4.1). `sim` calls these;
/// `script::Scripts` implements them. Each is called at most once per step.
pub trait StepHooks {
    fn on_input(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
    fn on_step(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
    /// Read-only: fills a desired movement for every active module behaviour entry.
    fn on_steer(&mut self, w: &World, out: &mut SteerTable) -> Result<(), Fault>;
    fn on_contact(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
    /// onEvent for every module with pending bound events, in rank order.
    fn module_pass(&mut self, w: &mut World, ctx: &mut StepCtx) -> Result<(), Fault>;
}

/// For games with no modules, and for testing `sim` on its own. Every method does nothing.
pub struct NoModules;

impl Game {
    pub fn step<H: StepHooks>(&mut self, pads: &[Pad], hooks: &mut H) -> Result<StepOut, Fault> {
        self.budget.begin_step();
        self.world.events.begin_step();
        self.world.xf.prev.copy_from_slice(&self.world.xf.pos);
        // disjoint fields of Game (build-plan B3), so these borrows split cleanly
        let mut ctx = StepCtx { dt: STEP_DT, rng: &mut self.rng, budget: &mut self.budget };
        for phase in Phase::ALL {
            // each phase calls its hooks at its fixed point; a fault stops the step
            self.schedule.run_phase(phase, &mut self.world, pads, hooks, &mut ctx)?;
        }
        self.world.step += 1;
        Ok(StepOut { outcome: self.world.outcome.take_change(), work: ctx.budget.used() })
    }
}
```

The Rules phase is where the blocks meet. Events raised in phases 1 to 6 form wave 0. Every
rule runs over each wave in the order `(phase, priority, rank)` from rules.md section 3.2,
actions take effect at once, and events the actions raise go into the next wave. The cascade
stops when a wave is empty or at the depth cap. Then the module pass runs once, counted as one
wave against the same cap, the cascade resumes from the events the pass raised, and the
`becomes` wave runs last with the cascade it starts (modules-and-blocks.md section 4.2,
rules.md section 4.4). Every condition atom, action and query charges
work units in proportion to the targets it touches, and the firing cap bounds the number of
rule firings. Removed instances stay as tombstones until the end of the step, so a rule later
in the cascade can still read what was removed.

```rust
// sim/src/rules.rs
pub fn rules_phase<H: StepHooks>(w: &mut World, rules: &CompiledRules, hooks: &mut H, ctx: &mut StepCtx) -> Result<(), Fault> {
    cascade(w, rules, ctx)?;          // from wave 0 until a wave is empty
    ctx.budget.wave(rules.depth_cap)?; // the module pass counts as one wave
    hooks.module_pass(w, ctx)?;       // its events go into the resumed cascade
    cascade(w, rules, ctx)?;
    w.events.raise_becomes(rules)?;   // the becomes wave (rules.md 4.4)
    cascade(w, rules, ctx)
}

pub fn cascade(w: &mut World, rules: &CompiledRules, ctx: &mut StepCtx) -> Result<(), Fault> {
    while let Some(wave) = w.events.take_wave() {
        ctx.budget.wave(rules.depth_cap)?; // the depth cap, counted across the whole phase
        for rule in rules.in_order() {
            for ev in wave.matching(rule.trigger) {
                let bound = rule.bind(ev, w)?;          // self and other per event kind
                if !rule.condition.eval(&bound, w, ctx.budget)? { continue; }
                ctx.budget.fire()?;                     // the firing cap
                for action in rule.actions() {
                    action.run(&bound, w, ctx)?;        // charges work units per target
                }
            }
        }
    }
    Ok(())
}
```

A fault, such as a budget overrun, a cascade past its cap or an entity cap, comes back as a
value and never panics. Faults are terminal for the instance (D12, B1): `step` returns the fault
and refuses every later step, and nothing keeps or restores a pre-step state. The host shows the
last drawn frame, loads the last good version in a fresh instance and uploads the tape. A
non-finite value is caught the same way, at the end of the phase that wrote it (abi-v1.md 2.5).

## 6. Deep dive: physics modes and collision between them

Every body picks a physics mode, and one game can mix them: a `char3d` hero, `ballistic`
snowballs, a `rigid` stack and a `path` raft. Modes share one interface and one query API, and
[kernel-contracts.md](spec/kernel-contracts.md) section 2 defines how they meet.

```rust
// schema/src/atoms.rs (the enum is a registry entry with explicit discriminants, A7)
#[repr(u8)]
pub enum ModeId {
    None = 0, Path = 1, Grid = 2, Plat2d = 3, Free2d = 4, Char3d = 5,
    Vehicle = 6, Forces = 7, Rigid = 8, Rope = 9, Ballistic = 10,
    Rapier2d = 11, Rapier3d = 12, // reserved; validation rejects them as "not ready yet"
}

pub enum ModeClass { Kinematic, Character, Mover, Stack, Hanging, Projectile }
```

```rust
// sim/src/collide.rs
/// The Movement phase runs modes in this order every step. It's part of the engine build,
/// never the recipe: carriers move first, heavy bodies settle before light ones stand on
/// them, and projectiles go last.
pub const MODE_ORDER: [ModeId; 11] = [
    ModeId::None, ModeId::Path, ModeId::Vehicle, ModeId::Rigid, ModeId::Rope,
    ModeId::Grid, ModeId::Plat2d, ModeId::Free2d, ModeId::Char3d,
    ModeId::Forces, ModeId::Ballistic,
];

pub trait PhysicsMode {
    fn id(&self) -> ModeId;
    /// Move this mode's bodies for one substep against the space's static layer and the
    /// proxies of every other mode, then resolve same-mode pairs by stable key.
    fn substep(
        &mut self,
        w: &mut World,
        space: &Space,
        proxies: &Proxies,       // other modes' bodies: shape, position, velocity; read only
        pairs: &PairTable,       // block, push, overlap or ignore per pair of classes
        pushes: &mut PushQueue,  // pushes this mode queues on other modes' bodies
        dt: f64,
    ) -> Result<(), Fault>;
}

/// One field per kernel mode, each a concrete type. `sim` has no trait objects (build-plan
/// B3), so the Movement phase dispatches with a `match` that has no wildcard: a new `ModeId`
/// fails to compile until it has an arm here.
pub struct Modes { pub path: PathMode, pub plat2d: Plat2d, pub char3d: Char3d, /* ... */ }

pub fn movement(m: &mut Modes, w: &mut World, cx: &mut MoveCtx) -> Result<(), Fault> {
    for id in MODE_ORDER {
        match id {
            ModeId::None => {}
            ModeId::Path => run(&mut m.path, w, cx)?,
            ModeId::Plat2d => run(&mut m.plat2d, w, cx)?,
            ModeId::Char3d => run(&mut m.char3d, w, cx)?,
            // ... one arm per kernel mode
            ModeId::Rapier2d | ModeId::Rapier3d => return Err(Fault::ModeNotReady), // validation rejects these first
        }
    }
    Ok(())
}

fn run<M: PhysicsMode>(mode: &mut M, w: &mut World, cx: &mut MoveCtx) -> Result<(), Fault> {
    // for each space and each of the mode's substeps:
    //     mode.substep(w, space, &cx.proxies, &cx.pairs, &mut cx.pushes, cx.dt)?;
    Ok(())
}
```

This dispatch is proposed, pending Naib (rust-core-structure.md section 5, decision 5).

A mode writes positions only for its own bodies. Every other body is a proxy it can be blocked
by, push or overlap, as the pair table says. A proxy from an earlier mode in the order is where
it ended this step; one from a later mode is where it ended last step. Both are defined, so the
result never depends on spawn order. After every mode has run, one cross-mode pass collects the
overlapping pairs and raises contact events sorted by spawn key, so the set of events doesn't
depend on the mode order. Each continuous mode runs a whole number of substeps, derived at load
from the speed bounds of its bodies, so fast bodies don't tunnel.

`plat2d` is the swept-box solver from section 4 of the engineering design, the solver only:
that section's six phases and next-step event delivery are replaced by rules.md section 4. Here are three of the other
modes, to show how small a mode's core can be.

**Forces**, for flying and swimming: lift, drag and buoyancy, with gravity in any direction.

```rust
// sim/src/forces.rs
/// Loaded from the body's S32 stat columns for one substep; compute only.
pub struct Body {
    pub mass: f64,
    pub drag: f64,      // quadratic drag coefficient
    pub lift: f64,      // lift per unit speed², along the body's up
    pub buoyancy: f64,  // upward force while inside a water region
}

pub fn accel(b: &Body, vel: Vec3, up: Vec3, gravity: Vec3, in_water: bool) -> Vec3 {
    let speed = vel.length();
    let drag = vel * (-b.drag * speed / b.mass);
    let lift = up * (b.lift * speed * speed / b.mass);
    let float = if in_water { gravity * (-b.buoyancy / b.mass) } else { Vec3::ZERO };
    gravity + drag + lift + float
}
```

**Char3d**, a character that walks on any surface. "Up" comes from a gravity field, so the
same code handles a flat garden and a tiny round planet. It's in every `sim.wasm`.

```rust
// sim/src/char3d.rs
pub enum GravityField {
    Constant(Vec3),                       // a flat world: (0, -g, 0)
    Towards { centre: Vec3, g: f64 },     // a little planet
}

impl GravityField {
    pub fn at(&self, p: Vec3) -> Vec3 {
        match *self {
            GravityField::Constant(g) => g,
            GravityField::Towards { centre, g } => (centre - p).normalized_or(Vec3::new(0.0, -1.0, 0.0)) * g,
        }
    }
}

pub fn local_up(field: &GravityField, p: Vec3) -> Vec3 {
    (field.at(p) * -1.0).normalized_or(Vec3::UP)
}
```

**Rigid**, the spike's box stacker, rewritten to the arena rules. Boxes stay axis-aligned and
are solved on positions with a fixed number of passes; supports are slot ids, so the stack is
snapshotted and hashed like any column.

```rust
// sim/src/rigid.rs
pub fn substep(boxes: &mut RigidColumns, space: &Space, settings: &RigidSettings, dt: f64) {
    for i in boxes.in_slot_order() {
        let mut vel = boxes.vel[i].load();          // f32 storage widened to f64
        vel.y -= settings.gravity * dt;
        vel = vel * settings.damping;
        let pos = boxes.pos[i].load() + vel * dt;
        boxes.vel[i] = SVec3::store(vel, Site::RIGID_VEL); // rounded once, NaN checked
        boxes.pos[i] = SVec3::store(pos, Site::RIGID_POS);
    }
    for _ in 0..settings.passes {
        // pairs from the derived broad phase, visited by (min spawn key, max spawn key)
        for (a, b) in boxes.overlapping_pairs_by_stable_key() {
            boxes.separate_on_least_axis(a, b);
        }
        boxes.lift_out_of(space.static_layer());
    }
    boxes.velocity_from_displacement(dt);
}
```

The in-house modes don't rotate: there's no torque, no dominoes and no ragdolls, and towers
fall by sliding off an overhang (kernel-contracts.md section 3.3). Rapier stays deferred until
one of the triggers in section 3.4 fires (eng Q8).

## 7. Deep dive: mechanics written by the model

Most mechanics are blocks: a rule, a States block, a behaviour from the registry. Logic the
blocks can't express, such as a loop or a search, is a module: a typed TypeScript subset
compiled to the engine's bytecode, run by `script`. A module never touches the world directly.
It declares **needs** (the stats, slots, states and events it reads and writes), the recipe
binds them, and every call goes through an `Api` that checks the access and charges fuel
(modules-and-blocks.md section 3).

```rust
// script/src/api.rs
pub struct Api<'w> {
    world: &'w mut World,
    query: &'w dyn SpatialQuery,
    needs: &'w BoundNeeds,
    fuel: &'w mut Fuel,
}

impl Api<'_> {
    /// Modules move things only through movement commands, applied in the next Movement
    /// phase by the thing's own mode. They never write a position.
    pub fn steer(&mut self, who: InstanceId, cmd: Steer) -> Result<(), Fault> {
        self.fuel.charge(Cost::COMMAND)?;
        self.needs.require_steer(who)?; // undeclared use: a fault, not a crash
        self.world.commands.push(who, cmd);
        Ok(())
    }

    pub fn change_stat(&mut self, need: NeedId, owner: Owner, by: i32) -> Result<(), Fault> {
        self.fuel.charge(Cost::WRITE)?;
        let stat = self.needs.stat(need, Access::Change)?;
        self.world.stats.change(stat, owner, by) // raises stat events into the next wave
    }

    pub fn nearest(&mut self, from: Vec3, tag: Tag, range: f64) -> Result<Option<InstanceId>, Fault> {
        self.fuel.charge(Cost::QUERY)?;
        Ok(self.query.nearest(from, tag, range.min(MAX_QUERY_RANGE)))
    }
}
```

Modules run only at fixed points in the step: `onInput` in the Input phase, `onStep` and
`onSteer` in the Behaviours phase, `onContact` after the contact pass, and `onEvent` in the
module pass inside the Rules phase. Each is a method of `StepHooks` (section 5), which
`Scripts` implements by calling the interpreter with an `Api` for that handler. A rule reaches a module only by emitting an event the module binds, so no rule
ever calls into the interpreter (modules-and-blocks.md section 4).

## 8. Deep dive: Lumen

A game has no single goal type any more. Its goals are its win and lose rules, so Lumen first
builds an **effect graph** from the recipe: a stock node per stat and owner, edges for every
action, stat clock and module need that moves, creates or destroys stock, and the spawn edges
for every template (lumen-composed.md section 3). Inside the **checkable subset** (stats changed
only by declared atoms with known sign and bounds, goals as thresholds that only move one way),
Lumen derives goals, sub-goals and traps from the graph. Outside it, review falls back to
sampled play.

Facts beyond the graph come from **fact providers**, recognised by the pattern of blocks, atoms
and modes a recipe uses, never by a preset's name.

```rust
// lumen/src/providers.rs
pub trait FactProvider {
    fn id(&self) -> &'static str;
    /// Matches the normalised recipe and the effect graph; never reads ids as text.
    fn matches(&self, recipe: &NormalRecipe, graph: &EffectGraph) -> Option<Match>;
    fn facts(&self, m: &Match, game: &Game, budget: &mut WorkBudget) -> Result<Vec<Fact>, Declined>;
}

pub enum FactKind { Exact, Bound, Hint } // a claim never rests on a hint

/// The claim for one goal, per seat (lumen-composed.md sections 1 and 5).
pub enum Claim {
    Proved { tape: TapeRef },                 // a winning tape on every served seed
    Refuted { cut: Cut, reason: Reason },     // "there are 9 apples and you need 10"; subset only
    Sampled { wins: u32, runs: u32 },         // "the bot finished on 9 of 10 runs"
    Unknown,                                  // outside the subset and the search didn't win
    Fault { step: u32, kind: FaultKind },     // the game faulted on a reviewed tape
    NoGoal,                                   // meta.goal "none": a sandbox, goal checks skipped
}

pub enum Finding {
    Trap { witness: TapeRef, reason: Reason }, // a reachable state where the goal can't be met
    // ...
}

// Sandbox games have no goal rules and record NoGoal, so they get look and performance checks only.
// The canonical enum, with every field, is build-plan.md section 3.6.
```

Providers are dispatched the same way as modes. Each is a registry entry with a `ProviderId`
and its pattern and `requires` as data (lumen-composed.md section 7.1), plus one concrete type
that implements `FactProvider`; `lumen/providers.rs` matches on `ProviderId` to call it, with
no trait objects.

The reach provider is the large one. It takes the reach graph and planner from section 7 of the
engineering design, but not that section's single goal or monotone gates, which
lumen-composed.md replaces. It matches bodies in
`plat2d`, `char3d` and the other jumping modes and derives envelopes and reachability. In a game
with several seats, `review_begin` names a bot profile for every seat, and Lumen checks
finishability per seat and fairness with mirrored starts (lumen-composed.md section 9).

## 9. Deep dive: the render boundary

The simulation never draws. After each `step` call it writes the frame data once, after the
last step it completed: what to draw as plain data, the widget section and each seat's camera
rig. The renderer only reads it. That's what lets the 2D and 3D pipelines, card thumbnails,
server covers and Lumen's replays all share one path.

Every list in the frame is a fixed-capacity section sized at `load` from the recipe's caps
(spec/abi-v1.md section 7), so nothing in the frame path allocates (M1, B12). A section that
would overflow keeps its first records and sets a flag; that can't happen in a correct build,
since each capacity is the exact upper bound its formula gives.

```rust
// sim/src/blocks/view.rs, written in the Frame phase; output only, never hashed
pub struct FrameWidgets {
    pub hud: ArenaList<HudValue>,          // decorative: drawn by render in WebGL
    pub hud_items: ArenaList<HudItem>,     // held items of HUD entries bound to a Slots block
    pub interactions: ArenaList<Interaction>, // interactive: drawn by the host in the DOM
    pub options: ArenaList<OptionView>,    // every interaction's options, by index range
    pub panels: ArenaList<PanelView>,      // panels whose `when` holds, seat then rank order
    pub end: ArenaList<EndView>,           // count 0 until the round ends, then 1
    pub end_seats: ArenaList<EndSeat>,     // one per seat, with its own stars
}

/// A buffer with a capacity fixed at load; `push` returns false when full.
pub struct ArenaList<T> { /* ... */ }

pub struct Interaction {
    pub seat: u8,
    pub control: u8,                // Control index in rank order
    pub kind: InteractionKind,      // choose, palette, code or bag
    pub flags: u8,                  // holds; graph-backed choose
    pub opened: u32,                // step
    pub selected: u16,              // reported here (none when empty); the state lives in the Control
    pub option_count: u16,
    pub option_first: u32,          // index of the first OptionView in `options`
}

pub struct PanelView { pub seat: u8, pub panel: u8, pub opened: u32, pub text_id: u32 }
pub struct EndView { pub step: u32 }
pub struct EndSeat { pub result: u8, pub place: u8, pub side: u8, pub stars: u8 }
```

Pictures are look data, so the host joins each option to its picture from the View by option
id (ui-and-brand.md section 2.4). The byte layout of every record is spec/abi-v1.md section 7.2.

A camera has two parts (kernel-contracts.md section 5). The **rig** is simulation: its kind,
target, yaw and pitch. Where a seat's controls are camera-relative, the yaw and pitch are
stepped in the Input phase, hashed and snapshotted, so "forward" means the same thing on every
device and in every replay. The **framing** is look: distance, height, field of view, easing,
shake and pixels per unit. The renderer combines the two and nothing it does feeds back.

```rust
// render/src/framing.rs
pub struct Framing {
    pub distance: f32,
    pub height: f32,
    pub fov_deg: f32,
    pub easing: f32,
    pub pixels_per_unit: f32, // 2D only; changes lookHash, never simHash
}

pub fn eye(rig: &RigView, f: &Framing) -> CameraPose {
    let back = rig.forward() * -f.distance;
    CameraPose { eye: rig.pivot + back + rig.up() * f.height, look: rig.pivot, up: rig.up() }
}
```

```rust
// render/src/lib.rs
pub trait Backend {
    fn resize(&mut self, width: u32, height: u32, pixel_ratio: f32);
    fn upload(&mut self, assets: &AssetBatch) -> Result<(), RenderError>;
    fn draw(&mut self, frame: &FrameList, pipelines: &Pipelines) -> Result<(), RenderError>;
}
```

The toon look from the 3D spike becomes the `toon3d` pipeline: a three-step light ramp in the
fragment shader, an ink outline pass drawing back faces pushed out along their normals, and
blob shadows. The 2D ink-and-wash finish becomes `ink2d`. Both are in every `render.wasm`, and
the finish chooses.

## 10. Deep dive: recipes, ops and hashes

The recipe types live in `schema`, and the TypeScript side is generated from them by `wbx
codegen` (with a crate such as `specta` or `ts-rs`), so the host, the server and the model's
API reference can't disagree. The code below is illustrative, as build-plan.md section 2.4 says
of this walkthrough: the recipe of record is build-plan.md section 3.1 and the ops of record are
section 3.2 there, with things-and-players.md section 7 for ids and ranks. Where they differ
from this sketch, they win.

```rust
// schema/src/recipe.rs
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Recipe {
    pub format: Format,             // "wishbox/1"
    pub pins: Pins,                 // schema, engine ABI, API major, compiler; world pack id, hash and sim hash
    pub meta: Meta,                 // title (a text ref), band, and goal: "none" for a sandbox
    pub players: Players,           // seats, teams and outcome
    pub spaces: Vec<Space>,         // with layout provenance: generator, version, seed, params
    pub things: Vec<Thing>,         // templates: count, body (mode and shape), look, stats
    pub stats: Vec<Stat>,           // owned by the game, a player, a team or each instance
    pub rules: Vec<Rule>,           // when, if (a condition tree), do; goals are win and lose rules
    pub states: Vec<States>,
    pub schedules: Vec<Schedule>,
    pub spawners: Vec<Spawner>,
    pub slots: Vec<Slots>,
    pub graphs: Vec<Graph>,
    pub controls: Vec<Control>,     // per seat or "each"; camera rigs come with the control scheme
    pub view: View,                 // framing, HUD, overlays, panels, end card
    pub events: Vec<GameEvent>,     // game-defined events, { id, payload }
    pub modules: Vec<ModuleEntry>,
    pub look: WorldLook,
    pub text: Vec<TextEntry>,       // every visible string, referenced by Ref<"text">
}
```

There's no `dims`, no game-wide physics mode and no `goal` block. A game is 3D because of its
spaces, modes and camera. Every element of a keyed collection has an id, and every ordered one a
rank. The schema generates an id only when the model leaves one out of a nested element, and it
allocates every rank. Every cross-reference is a `Ref` field, so an op can reach any number in
any block (things-and-players.md section 7).

```rust
// schema/src/ops.rs
// Stored ops: what a version holds. Paths are field names and { id } selectors, never indices.
pub enum Op {
    Set { path: Path, value: Value },                      // a value of { after } on `rank` moves the element
    Add { path: Path, value: Value, after: After },        // After::Last by default, After::First, After::Id(id)
    Remove { path: Path },                                 // the path ends at { id }
    Module { id: ModuleId, source: String },               // add or replace module source by stable id
}

pub fn apply(recipe: &Recipe, ops: &[Op]) -> Result<Applied, OpError> {
    let mut next = recipe.clone();
    for op in ops {
        op.check_domain(&next)?;   // a schema path; numbers only at declared stops
        op.apply_to(&mut next)?;   // `add` fills missing nested ids from hints and allocates one rank
                                   // between its neighbours; `set` on `rank` allocates one fresh rank.
                                   // No other id or rank changes.
    }
    validate(&next)?;              // caps, refs, unique ranks, mode and space table, cost admission
    Ok(Applied::new(next))
}
```

`place` and `rename` are model-only. The schema resolves them into `add` and `set` ops before
`apply` runs, so they never reach a stored version. A generated id is stored and never
regenerated, and a rename or a remix leaves ranks as they were, so the same draft gets the same
ids and ranks on the client and the server (things-and-players.md sections 7.1 and 7.2).

The hashes are computed over a canonical encoding: `simHash` over everything that affects play,
including a pinned world pack's sim part, and `lookHash` over everything that affects only the
picture. A colour change or a new framing gives a new `lookHash` and the same `simHash`, so
Lumen's earlier verdict still holds and only the look checks run again.

## 11. One turn, through the crates

The kid says: "make the goose slower".

1. **Host:** the turn service sends the model the envelope. The model returns one op on the
   goose template's speed stop, in world units:
   `{ "op": "set", "path": ["things", { "id": "goose" }, "body", "speed"], "value": 3 }`.
2. **schema:** `apply` checks the path and that 3 units/s is one of the declared stops,
   validates, and computes the new hashes. `simHash` changed, so this is a rule change.
3. **engine:** loads the new recipe into a fresh `sim.wasm` instance (or reuses a cached one
   with that hash). The goose's `free2d` body reads its new speed.
4. **lumen**, in a worker: the effect graph shows the win rule on the hedgehog's `apples` stat
   and the lose rule on the timer. The game is inside the checkable subset, so Lumen derives
   the goal and the trap conditions, and the kid-like bot runs on the reviewed seeds. The bot
   now finishes more often, which goes on the card.
5. **render:** the stage shows the change. Rule changes apply at the next go, so the stage marks
   the goose and says so; nothing jumps mid-play.
6. **Host:** the chat shows the builder's line and the playtest card, with numbers from step 4.

## 12. Build order

| Plan part | What gets built |
|---|---|
| 1 Foundations | workspace, `schema` with the blocks, registry, units, refs and codegen; CI with the cross-target hash matrix, workerd included |
| 2 Rust core | `sim`: world, seats, the nine phases with `StepHooks` and `NoModules`, the cascade, `none`, `path`, `grid`, `plat2d`, `free2d` and the collision contract; `engine` play exports |
| 3 Lumen | `lumen`: effect graph, checkable subset, reach provider, planner, sampled play, kid bot, per-seat checks |
| 4 Renderer and player | `render` (`ink2d`, WebGL2 and CPU backends, framing, picking, decorative HUD), `art` with overlay tokens; the DOM overlays in `packages/overlays` |
| 3D and the other modes | `char3d`, `vehicle`, `forces`, `ballistic`, `rigid` and `rope` in `sim`; `toon3d` and meshes in `render`; opened in waves of families, each gated on its Lumen checks |
| 8 Mechanics | `script` (its `StepHooks` implementation linked into `sim.wasm` and `review.wasm`) and the generated `.d.ts` |
| Deferred | Rapier, only if a trigger in kernel-contracts.md section 3.4 fires |

The order of the 3D modes against the 2D families is the calendar's call (plan-review H12); this
table only says which crate each piece lands in.

## 13. How it's tested

- **Golden tapes:** recorded inputs, a stream per seat, with the expected state hash after every
  step, for every starter game and demo. Any change that alters a hash fails CI until the tape
  is consciously updated.
- **Cross-target:** the same tapes as WebAssembly in V8, JavaScriptCore, SpiderMonkey and
  workerd. Hashes must match on every step.
- **Mode pairs:** random pairs of modes in every allowed space and response, with the overlap,
  event and order checks in kernel-contracts.md section 2.9.
- **Unit conversion:** a top-down game and its 3D version, and a side-view game and its 3D
  version, give the same Lumen facts within the tolerances in kernel-contracts.md section 1.6.
- **Property tests** (`proptest`) on ops: random op sequences never produce an invalid recipe,
  `apply` followed by its inverse returns the original hash, and every field in every block is
  reachable by a path.
- **Benchmarks** (`criterion`) for the step, each physics mode, the cascade at its caps and each
  provider, tracked over time against `budgets.toml` (build-plan.md section 6.8), not the stale budgets
in section 11 of the engineering design.
- **Size budget:** the size of each `.wasm` is checked in CI, with a breakdown by crate (using
  `twiggy`), so growth is visible in the change that caused it. The combined `sim.wasm` with the
  3D modes is the line to watch.

## 14. Next step

Turning this into a compiling skeleton is the quickest way to check the interfaces: install
the Rust toolchain with the WebAssembly target, create the workspace with these crates and
traits, port the lane runner's rules onto `sim` with `free2d` and two seats, and compare its
state hashes between Node, a browser and workerd.
