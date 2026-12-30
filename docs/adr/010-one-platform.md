# ADR 010: One platform for 2D and 3D

- **Status:** Accepted (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** build-plan.md D9, D13 and D22 (sections 1.2 and 1.4), A3, A7, B3, B6 to B9 (section 2.1);
  engine-flexibility.md section 10 and section 12 items 3 and 4;
  spec/kernel-contracts.md sections 1 to 3 and 5; spec/abi-v1.md section 2;
  monorepo.md "Crates" and open decision 7; rust-core-structure.md section 5;
  engine-readiness-2026-12-25.md sections 3 and 7.

Naib's acceptance covers the defaults engine-readiness section 7 lists for this ADR. The rows
marked Contract in kernel-contracts.md are engineering rules, and this ADR adopts them as
written. Anything still Proposed in those sources is in "Still open" below.

## Context

Wishbox treats 2D and 3D as one platform (D22, decided 2026-12-24): a game is 3D because of the
space, physics mode or camera it uses, never because of a switch. The two prototypes disagreed
on units (pixels in 2D, metres in the 3D spike), had no rule for bodies in different modes
meeting, and relied on Rapier for stacking, which breaks the arena rules. The kernel needs one
unit, one mode list with a collision contract, and one simulation build before Phase 0 freezes
the schema and the ABI.

## Decision

### 1. The world unit and axes

- Every simulation length is in world units. 1 unit is the default tile edge, about a metre at
  character scale. Speeds are units/s, accelerations units/s², time is seconds or whole steps
  at 60 Hz (kernel-contracts.md 1.1).
- y is up in every game (D11). A side view moves in x and y with z held at 0; a top-down game
  moves in x and z with y held at 0, the ground plane its 3D version uses (1.2). Converting a
  game to 3D changes its camera, space and physics mode, and no position.
- Every position, velocity and size has three components. There is no `dims` field, and the
  schema rejects one (D22, SCH-1).
- Tile spaces declare a `cell` size in units, default 1. A cell size never rescales speeds.
- **48 pixels per unit** is the default, and it's a look setting on the 2D framing: it changes
  `lookHash` only. The 2D canonical viewport is therefore 20 × 11.25 units (1.3).
- **Levels are bounded to 4,096 units on each axis.** The validator rejects levels and generator
  parameters outside it. The bound comes from f32 resolution (about 0.0005 units at 4,096).
- Pad pointer fields are i32 in 1/256 of a unit (A9, kernel-contracts 1.5). Byte layout: ADR 011.

### 2. Speed, thickness and substeps

- Minimum collider thickness is 0.25 units, so the per-substep speed cap is **15 units/s**
  (thickness × 60 × substeps).
- Every continuous mode (`path`, `plat2d`, `free2d`, `char3d`, `vehicle`, `forces`, `rigid`,
  `rope`, `ballistic`) runs a whole number of substeps, **at most 4**, so the hard cap is 60
  units/s. The count is fixed at load per (space, mode) pair as the smallest that covers the
  mode's speed bound (largest speed stop, launch stop and terminal fall speed). It's derived, in
  `simHash`, and never set by a recipe. `none` and `grid` don't substep.
- Each substep clamps every body's velocity to the cap per world axis. Gravity modes also clamp
  downward speed to a terminal fall speed.
- A recipe whose bound exceeds 60 units/s fails validation naming the mode and the stop.
- The per-mode substep maximum lives in `budgets.toml`.

### 3. The kernel modes

Physics mode is chosen per body in the thing template's `body.mode`, never per game (D13). The
eleven modes and their collision classes (kernel-contracts.md 2.1):

| Mode | Class | Mode | Class |
|---|---|---|---|
| `none` | Kinematic | `vehicle` | Mover |
| `path` | Kinematic | `forces` (`roll` is a setting) | Mover |
| `grid` | Character | `rigid` | Stack |
| `plat2d` (`plane2d` is a setting) | Character | `rope` | Hanging |
| `free2d` | Character | `ballistic` | Projectile |
| `char3d` | Character | | |

`rapier2d` and `rapier3d` stay in the enum with explicit discriminants and fail validation with
"not ready yet" (`NotReadyYet` at `load`). Every stored enum has explicit discriminants, and
schema types are never cfg-gated; features gate implementations only (A7). Which modes are
allowlisted in which wave is ADR 003's (O7), and when SIM-10 and SIM-11 land is ADR 020's.

### 4. The mode contract

All Contract rows of kernel-contracts.md section 2, adopted as written. The rules an
implementer needs, with the section that holds the detail:

- **One static geometry layer per space** (2.2): tile solids, boxes, line walls, a heightfield,
  later pack hulls. Built at load, immutable, out of snapshots and the hash. Anything that
  changes in play is an entity, usually `none` with a solid shape.
- **Fixed mode order** in the Movement phase (2.3): `none`, `path`; `vehicle`; `rigid`; `rope`;
  `grid`, `plat2d`, `free2d`, `char3d`; `forces`; `ballistic`. It's part of the engine build, and
  no recipe field can change it.
- **Proxies** (2.4): a mode writes positions only for its own bodies and sees every other mode's
  body as a kinematic proxy (moved this step if earlier in the order, last step's position if
  later). Responses are `block`, `push`, `overlap` and `ignore`.
- **Same-mode resolution** (2.4): move against static geometry and proxies only, then resolve
  own pairs from the broad phase in `(min spawn key, max spawn key)` order, corrections summed
  from one set of positions and applied together. `grid` claims cells in spawn key order.
- **Contacts** (2.4): one cross-mode pass after all modes, events sorted by `(min spawn key,
  max spawn key, kind)`. Kinds are `touch`, `hit` and `crushed`, each raised once per contact.
- **Pair table** (2.5): the registry declares a default and allowed responses per pair of
  classes, as in the 2.5 table. Damage and knockback are rules on touch events, never responses.
- **Mode and space table** (2.6): checked at load; an incompatible pair is
  `mode-space-incompatible` (`ModeSpaceIncompatible`, abi-v1.md 5.1), returned to the model as
  repairable.
- **One space per entity** (2.7). Spatial queries see only the querying entity's space. Moving
  between spaces is the `transfer` command only; a holder's instance containers travel with it.
  Held instances in a Slots container have no body (decided 2026-12-25, slots-and-graphs.md).
- **`set-mode`** (2.8) changes a body's mode at the start of Movement, velocity carried over.
- Each mode implements the movement contract (B8): `snapshot_into`, `restore_from`,
  `hash_into` and a per-body movement intent, and allocates nothing after load (B12).

### 5. In-house `rigid` and `rope`, Rapier deferred

- `rigid` is axis-aligned boxes solved on positions with a fixed pass count; `rope` is one weight
  on a fixed-length rope from a fixed point or an entity read as a proxy (kernel-contracts 3.1).
- Both meet the arena rules of 3.2: mode bodies as a slot column, fixed previous-position column,
  support as a slot id, broad phase from the derived dynamic grid, pairs by spawn key, IEEE-exact
  operations only, a cap per space sized at load.
- Neither rotates (3.3): no torque, tipping, dominoes or ragdolls. Towers fall by sliding off.
- Rapier is not built for the pilot. eng Q8 comes forward only on a trigger in 3.4: a stacking
  game can't reach parity without rotation, rotating bodies pass the open-eval share in "Still
  open", or the body cap can't rise within the tier 2 step budget. If Rapier returns, it's a
  lazily loaded extra build (D9).

### 6. One simulation build

- Four wasm builds of the `engine` crate (D9): `sim.wasm` (`sim` plus `script`), `review.wasm`
  (`sim.wasm` plus `lumen`), `render.wasm` and `schema.wasm`.
- `sim.wasm` and `review.wasm` carry every pilot mode, 2D and 3D. `render.wasm` carries the 2D
  batcher and `toon3d`. There is no `dim3` feature.
- **One sim build until P0-6 says otherwise.** P0-6 measures the builds with every pilot mode and
  both pipelines and writes whether one sim build fits; a separate 3D build is made only if that
  measurement forces it, and then a game loads one sim build, never two.
- **3D stays in R0** (Naib, 2026-12-25): `char3d` (SIM-5), the 3D cameras (REN-4) and `toon3d`
  (REN-9) are pilot work in M1 to M3. P0-6 sets its ceilings with 3D in the build, and the new
  Lumen cost spike includes a `char3d` heightfield case.

### 7. Dispatch

Modes and Lumen fact providers are closed enums (`ModeId`, `ProviderId`) dispatched by a `match`
with no wildcard arm; each mode or provider is a concrete type behind its trait, used through
generics. There are no trait objects in `sim` or `lumen`. Adding a mode means its file, its
registry entry and variant, and one match arm (monorepo.md "Crates"; `sim/modes/collide.rs`
holds one field per mode).

### 8. Floats

The float rule of spec/abi-v1.md section 2, adopted as written:

- **f64 compute, f32 storage.** Every persisted float is f32, rounded once at the write with
  round-to-nearest-even. Recipe constants are f32 in the binary recipe. `sim/src/math.rs` holds
  the only float types: compute `Vec3` (three f64) and `f64`; storage `S32` and `SVec3`, which
  have no arithmetic and are written only through `store(x, site)`.
- **Trig and transcendental functions only through `math.rs`**, which calls pinned `libm` in its
  f64 forms. "Table trig" means build-plan.md A3 as written: golden bit-pattern tables of inputs
  and output bits for every `math.rs` function, checked on every target. No lookup tables.
- **Enforcement** (abi-v1.md 2.4): the type split; clippy `disallowed_methods` for transcendental
  functions, `mul_add`, `min`, `max`, `clamp`, `signum`, `rem_euclid` and `div_euclid` outside
  `math.rs`; `tools/guard` rejects the `f32` type in `sim`, `script` and `lumen` outside
  `math.rs` and `abi.rs`; no `simd128` or `relaxed-simd` and no `target-cpu=native`.
- **NaN and infinity are a fault, checked after every phase** (abi-v1.md 2.5). `store` writes
  `+0.0` for a non-finite value and sets a sticky flag; `-0.0` becomes `+0.0` silently;
  subnormals are kept. At the end of each phase a set flag stops the step with `NonFinite`
  (fault kind 7) naming the phase, state section and record. Recipe, pack, snapshot and query
  floats are checked on arrival. Frame and query output map non-finite values to `0.0` and set a
  diagnostics bit, never a fault.

### 9. Camera kinds

The registry carries the camera kinds of kernel-contracts.md 5.3: the 2D side view, `topDown`
(2D or 3D), `fixed`, `iso` (fixed or rotatable), `orbit`, `rail`, `follow`, `chase` and
`firstPerson`. Each declares a yaw source in the registry, and the load-time classification
of 5.3 sorts every seat as camera-fixed or camera-relative. A kind with no classification fails
validation. Split screen is a View layout, not a kind. The rig, framing, stored yaw and pitch,
derived pivot and canonical viewport are ADR 011's.

## Reasons

- One unit means "make it 3D" keeps stats, rules and numbers unchanged. At 48 px per unit the 2D
  prototype's numbers land close to the spike's (the hedgehog's 220 px/s is 4.6 units/s against
  the spike's 4.2); that's a comparison of hand-tuned numbers, not a measurement of feel.
- A per-substep cap lets a platformer jump (up to 17 units/s) and an ordinary fall pass without
  tunnelling, which the old pixel cap of 480 px/s couldn't.
- A fixed order, proxies and spawn-key resolution make cross-mode results independent of slot
  and spawn order, which determinism and rename stability need.
- In-house `rigid` and `rope` meet zero allocation after load and arena snapshots; Rapier
  allocates while it runs, snapshots by serialising, and its 3D build is 1.17 MB gzipped
  (engine.md, measured on a fast laptop).
- One sim build keeps one ABI, one determinism matrix and one size line, and avoids a second
  build per game until a measurement shows it's needed.
- `match` dispatch keeps the closed sets checked by the compiler and avoids `dyn` in hot loops.
- f64 compute keeps accumulated error well below the 0.01-unit contact tolerance; f32 storage
  halves snapshot, hash and resync bytes. NaN's bit pattern is the one non-deterministic part of
  wasm floats, and the NaN rule keeps it out of state.

## What it rules out

- A `dims` field, a 2D or 3D switch, or a `dim3` feature split.
- Pixel lengths anywhere in the simulation, the catalogue or a budget.
- A per-game physics mode, a recipe-set substep count, and a recipe that changes the mode order.
- Rapier, or any rotating rigid solver, in the pilot build.
- Trait objects for modes or providers, and a wildcard arm in their dispatch.
- f32 arithmetic, `f32::sin` and friends, fused multiply-add and SIMD in the simulation crates.
- Treating a NaN as a value: it's always a terminal fault (D12).

## Tests and gates

| Check | Unit |
|---|---|
| Conversion test items 1 to 3 (top-down and side-view pairs, kernel half; pixels per unit 32 and 64 leave every state hash unchanged), kernel-contracts.md 1.6 | SIM-5 |
| Conversion test item 4: a quantity tag on every numeric stop, each catalogue stop inside its tag's range | SCH-1, SCH-9 |
| Lumen half of the conversion pairs: facts within 1% (2% jump apex and gap), same claim class and bot outcome on seeds 1 to 8 | LUM-14 |
| Schema rejects `dims`; enums encode and decode across build configurations (A7) | SCH-1 |
| Thin colliders at high speed; jump envelope unchanged by an unrelated platform (B6); kinematic push and crush (B7); kernel-contracts.md 1.6 for these modes | SIM-4 |
| Mode contract tests of kernel-contracts.md 2.9 (random mode pairs, fixed order, same-mode pairs, shapes, snapshot and restore, load checks, demo cases); B8 | SIM-5 |
| `forces` drag parameter-stop harness (B9); 2.9 pair tests with movers and projectiles | SIM-10 |
| `rigid` and `rope` tests of kernel-contracts.md 3.5, no allocation after load | SIM-11 |
| Camera classification and rig tests of kernel-contracts.md 5.6 | SIM-3, REN-4 |
| A `char3d` heightfield game at 60 fps on the tier 2 profile | REN-9 |
| `math.rs` golden bit tables (A3, ABI-13); store rounding (ABI-14) | SIM-1 |
| Planted `f32` field, `f64::sin`, `mul_add`, `min` and float cast rejected (ABI-15, A8) | P0-2 |
| NaN injection per phase, fault order, arena scan (ABI-16, ABI-17, ABI-19) | SIM-3 |
| Non-finite recipe, pack, snapshot and query inputs rejected (ABI-18) | SIM-2, SIM-7 |
| No `RefCell`, `Rc<` or `dyn` in `sim` and `lumen` (B3) | P0-3 |
| Four builds measured with every pilot mode and both pipelines; written answer on one sim build; size gate per commit | P0-6, SIM-9, HAR-7 |
| Equal per-step hashes on all seven targets | P0-5, HAR-6 |

No unit names a check for the no-wildcard rule beyond the compiler's exhaustiveness check; the
clippy config in P0-2 is where one would go.

## Still open

Proposed (pending Naib) in the sources and not covered by their acceptance. Agents build against
the default until they answer.

| # | Item | Default | Source |
|---|---|---|---|
| 1 | Rounded catalogue stops | The rounded column of kernel-contracts.md 1.4 until the catalogue is rewritten in units | kc 1.4, 7 item 2 |
| 2 | Terminal fall speed | 30 units/s by default, a stop on the body | kc 1.4, 7 item 3 |
| 3 | Conversion tolerances | 1% for lengths and speeds, 2% for jump apex and longest gap, E10's ε at 1/48 unit | kc 1.6, 7 item 5 |
| 4 | Contact tolerance | 0.01 units for `block` and `push` pairs | kc 2.4, 7 item 6 |
| 5 | Choosing a response | `collide` keyed collection on the body, `{ id, with, response }`, `with` a thing or tag | kc 2.5, 7 item 7 |
| 6 | Rigid body cap | 64 per space; a spawn past it returns none | kc 3.2, 7 item 8 |
| 7 | Rapier trigger share | Revisit if rotating bodies exceed 5% of the open eval's "not yet" share | kc 3.4, 7 item 9 |
| 8 | Quantity tag ranges | The ranges in kernel-contracts.md 1.6 for `size`, `reach`, `extent`, `speed`, `launch`, `accel` | kc 7 item 13 |
| 9 | Same-mode resolution | One resolve pass per substep, equal masses for `push`, no carrying within a mode | kc 2.4, 7 item 14 |
| 10 | Body shapes | `r`, `shape: "cell"`, `sensor`; a body with no shape blocks nothing; only static geometry blocks sight; solid bodies block paths, sensors and `grid` bodies don't | kc 2.1, 2.5, 7 item 16 |
| 11 | `grid` against continuous bodies | Cell covered beyond the contact tolerance on both axes; the continuous side resolves; a push moves a `grid` body one cell or not at all | kc 2.4, 7 item 17 |
| 12 | Kinematic and Stack `overlap` | Allowed, so a sensor fixture can sit among `rigid` bodies | kc 2.5 |
| 13 | Water drag unit | u32 in 1/65,536 per second | kc 2.6, 7 item 19 |
| 14 | `hit` and `crushed` events | Registered events, once per contact; a blocked Projectile raises `hit` instead of `touch` | kc 2.4, 7 item 22 |
| 15 | `sticky` on `ballistic` | A sticky Projectile stops where it raised `hit` and is a Kinematic fixture from the next step | kc 2.5, 7 item 23 |
| 16 | Size ceilings before P0-6 | Ceilings for `sim.wasm`, `render.wasm` and tier 3 first load are set before P0-6 measures, so the split rule can fail. No numbers are proposed yet; until Naib sets them, the `[size]` lines stay "measurement plus 10%" and the split is P0-6's written answer plus their call | engine-readiness 2 item 2; rust-core-structure 5 item 1 |
| 17 | If the sim build splits | Two complete builds behind one ABI, base and 3D; a game loads one | rust-core-structure 5 item 2 |

To measure, owned by the units named: substep cost at 2 and 4 substeps on tiers 2 and 3
(SIM-4, SIM-5); `rigid` at 64 boxes and 10 passes on tiers 2 and 3, which no unit owns yet
(engine-readiness 2 item 10, acceptable while SIM-11 stays in M4); Moon Tower and Sky Crane
review cost; f64 `libm` size and speed against f32 (P0-6, SIM-1).
