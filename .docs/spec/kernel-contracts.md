# Kernel contracts: units, collision across modes, stacking, seats and cameras

Written 2026-12-24. This spec fixes five contracts the kernel (layer 1 in engine-flexibility.md section 5.1) needs before Phase 0 freezes the schema and the ABI. It resolves four findings from plan-review-2026-12-24.md: M1 (world units), H9 (collision between physics modes), H8 (rigid bodies and Rapier) and H4 (seats, tapes and the camera, including O10).

Nothing here is built. The evidence is the 3D spike (`.scratchpad/options/d3-spike/core.js` and its games), the 2D prototype (`.scratchpad/templates.js`), build-plan.md sections 3.4 and 4, and the engineering design (eng-doc sections 2 to 4). Every cost in this document is an estimate or a thing to measure; none is a measurement.

Each statement carries one of four labels:

- **Decided:** settled by Naib on 2026-12-24 (engine-flexibility.md section 13).
- **Contract:** an engineering rule this spec sets. Like the decisions in build-plan.md section 1.2, it can be reversed by an ADR during Phase 0, and after Phase 0 a reversal is an interface change.
- **Proposed (pending Naib):** a default chosen here where a product choice is needed. Agents build against it until Naib answers. Each one is listed in section 7.
- **To measure:** a number that only a Phase 0 or later measurement can settle.

## Contents

1. One world unit for 2D and 3D (M1)
2. Collision between physics modes (H9)
3. Rigid stacking and rope in the pilot (H8)
4. Seats: the multi-seat ABI and tapes (H4)
5. Cameras: O10 (H4)
6. What this changes in other documents
7. Open decisions

---

## 1. One world unit for 2D and 3D (M1)

### 1.1 The unit

**Contract.** Every length in the simulation is in world units, and **1 world unit is the default tile edge, about a metre at character scale.** Speeds are units per second, accelerations units per second squared, and time is seconds (or whole steps at 60 Hz). The same numbers mean the same thing in a side view, a top-down view and in 3D.

Today the two prototypes disagree. The 2D prototype works in pixels of the 960 × 540 viewport (hero `speed: 220`, `gravity: 1800`, `jump: 650`, the goose's `r: 20`), and the 3D spike works in metres (`speed: 4.2`, `G: 18`, `r: 0.38`). "Make it 3D" keeps stats and rules unchanged (engine-flexibility.md section 10), so without one unit a converted game would be 50 to 100 times too large.

The two scales line up well at 48 pixels per unit. The 2D hedgehog's 220 px/s becomes 4.6 units/s and its radius of 18 px becomes 0.38 units, close to the spike's walking characters (4.2 units/s, radius 0.35 to 0.4). That's a comparison of hand-tuned prototype numbers, not a measurement of feel, but it's the reason for the default in 1.3.

Tile spaces declare a cell size in units, with 1 as the default. A game can use larger cells (the spike's temple uses 2), and everything else stays in units, so a cell size change never rescales speeds.

### 1.2 Axes

**Contract.** y is up in every game (D11). The plane a 2D game uses depends on its view:

| View | Plane the game moves in | Held at 0 |
|---|---|---|
| Side view (platformers, Pillow Fight) | x right, y up | z |
| Top-down (the goose garden, Ember Hill) | x right, z towards the viewer at the bottom of the screen | y (height above the ground) |

A top-down game therefore already lives on the ground plane a 3D version uses, and a side-view game already has the gravity axis a 3D version uses. Converting either one changes the camera, the space and the physics mode, and no position needs remapping. The 2D renderer maps the plane to the screen at draw time. `free2d` and `grid` in a top-down space move in x and z; `plat2d` moves in x and y.

### 1.3 Pixels per unit is a look setting

**Contract.** How many pixels a unit takes on screen is a look setting on the 2D camera framing (section 5.2). It's in the look projection, so changing it changes `lookHash` only and never `simHash` or any state hash.

**Proposed (pending Naib):** the default is 48 pixels per unit. The canonical viewport (eng rule R10) is then 20 × 11.25 units, the same area as today's 960 × 540 pixels, and it's restated in units everywhere it appears. The open question eng Q3 ("are 960 × 540 world units the right canonical viewport") becomes "is 20 × 11.25 units the right canonical viewport", and is answered the same way, from family testing.

### 1.4 Restated stops and caps

Every stop in the catalogue, every cap and every budget that's a length is restated in units. The table shows the conversions for the numbers other documents quote today, at 48 pixels per unit. The rounded column is **Proposed (pending Naib)** until the catalogue is rewritten; the rule that all of them are in units is a **Contract**.

| Quantity | Today | Exact in units | Rounded stop |
|---|---|---|---|
| Hero walk speed (goose, 2D prototype) | 220 px/s | 4.58 units/s | 4.5 units/s |
| Goose speed, and its next stop | 170 px/s, 200 px/s | 3.54, 4.17 units/s | 3.5, 4 units/s |
| Dog speed (goose walkthrough) | 150 px/s | 3.13 units/s | 3 units/s |
| Fern range (Ember Hill) | 150 px | 3.13 units | 3 units |
| Hedgehog radius, goose radius | 18 px, 20 px | 0.38, 0.42 units | 0.4, 0.4 units |
| Platformer gravity | 1,800 px/s² | 37.5 units/s² | 37.5 units/s² |
| Platformer jump speed, stops 480 to 820 | 650 px/s | 13.5 units/s (10 to 17.1) | 10 to 17 in steps of 1 |
| Platformer level (starter game) | 1,800 × 450 px | 37.5 × 9.4 units | unchanged, levels come from generators |

Two caps need more than a conversion:

- **Minimum collider thickness and the speed cap (B6).** B6 sets a minimum thickness of 8 (pixels, implicitly) and a fixed global speed cap, and eng 4.3 sets the cap to thickness × 60 per second. In pixels that's 480 px/s, which the prototype's own jump (650 px/s) already exceeds. In units the same rule gives 15 units/s for one step at a thickness of 0.25, which a platformer jump of 17 units/s and an ordinary fall both pass (at 37.5 units/s² a body is past 15 units/s after 0.4 s of falling). So the cap applies to a substep, and every mode that moves bodies continuously can substep:
  - **Contract.** The cap is per substep: thickness × 60 × substeps. Every continuous mode (`path`, `plat2d`, `free2d`, `char3d`, `vehicle`, `forces`, `rigid`, `rope`, `ballistic`) runs a whole number of substeps per step, fixed at load for each (space, mode) pair as the smallest count whose cap covers the mode's speed bound. The bound is the largest speed stop, launch stop and terminal fall speed the recipe gives that mode's bodies. Substep count is derived from simulation values, so it's in `simHash`, and a recipe never sets it. Each substep moves every body of the mode, then resolves same-mode pairs (2.4). `none` (commands only) and `grid` (cell moves, 2.4) don't substep.
  - **Contract.** Every continuous mode clamps each body's velocity to the cap per axis at the start of each substep: each world-axis component is clamped on its own, so no body moves further than the minimum thickness along any axis in one substep, and a speed raised by a rule or an impulse (C2) during play can't tunnel through an axis-aligned collider. Per axis is the rule eng 4.3 already uses, and it's the guarantee the per-axis swept test against grid cells needs. A diagonal move can cover up to √2 (2D) or √3 (3D) times the per-axis cap, which is safe against axis-aligned colliders; rotated pack boxes and hulls are swept as shapes (world-packs.md 4.2), so they don't rely on the clamp alone. Modes with gravity (`plat2d`, `char3d`, `forces`, `rigid`, `rope`, `ballistic`) also clamp the downward speed to a terminal fall speed, a stop on the body. Neither prototype has one today; the 2D starter level (9.4 units high) gives a fall of about 26.5 units/s from top to bottom at 37.5 units/s².
  - **Proposed (pending Naib):** minimum thickness 0.25 units, so 15 units/s per substep; at most 4 substeps for every continuous mode, for a hard cap of 60 units/s, kept per mode in `budgets.toml`; a default terminal fall speed of 30 units/s. With those numbers a platformer (jump stops up to 17, fall 30) runs 2 substeps, the spike's karts (18.9 units/s on boost, 14 × 1.35) run 2, and the spike's walking characters (4.2 units/s, gravity 18) run 2 because of the fall bound. A recipe whose bound exceeds 60 units/s fails validation with the mode and the stop that caused it.
  - **To measure:** the step cost of 2 and 4 substeps against B6's budget on the tier 2 and tier 3 devices.
- **The entity cap** (2,000) and other counts don't change.

The arcade gravity of a 2D platformer (37.5 units/s²) is much stronger than the spike's 3D gravity (16 to 18 units/s²). That's a feel difference between the two prototypes, not a conversion error. The point of one unit is that a converted game keeps its own numbers, so its jump is the same height in both views: about 2.25 tiles at the 13 units/s stop and 2.6 at 14 (v² / 2g at 37.5 units/s²). The prototype's exact 13.5 units/s would give 2.4, but it isn't a stop.

### 1.5 Pointer precision and level bounds

**Contract.** Pad v1 (A9) keeps its 16 bytes. The two pointer fields become signed fixed point, i32 in 1/256 of a unit (about 4 mm), because whole units are far too coarse for a pointer. Positions in the simulation stay f32.

**Proposed (pending Naib):** levels are bounded to 4,096 units on each axis, well inside the pointer's range. The bound comes from f32 precision, not from the pointer: at 4,096 units an f32 resolves about 0.0005 units, which keeps contact tolerances (section 2.4) meaningful. The validator rejects levels and generator parameters outside it.

### 1.6 The conversion test

Two units check that the unit holds, because Lumen and its bots arrive in M2 (build-plan.md section 5.2) and SIM-5a and SIM-5b are M1 units. **SIM-5b** checks the kernel half of items 1 and 2: positions on a scripted tape, speeds, and the jump apex and longest gap from the motion-preview query, at the tolerances below. **SIM-5a** checks item 3. Item 4 is the schema's catalogue test: SCH-1 builds the quantity tags and their ranges as schema types, SCH-9 runs the range check over every registry stop in CI, and CON-1's catalogue stops must pass it. **LUM-14** checks the Lumen half of items 1 and 2: Lumen facts, claim class and bot outcome. The parity corpus runs both pairs again once it exists.

1. **Top-down pair.** The goose garden as a `free2d` top-down game and its "make it 3D" version (`char3d` on a flat space with a follow camera, as in walkthrough-goose.md section 9.6). Every Lumen fact that's a length or a speed is equal within 1%. The claim class for each goal is the same. The bot outcome on seeds 1 to 8 is the same, using the parity wording proposed for H5 ("the same claim class or better, and the same bot outcome").
2. **Side-view pair.** A `plat2d` platformer and its `char3d` version on a lane at z = 0. The jump apex and the longest reachable gap are equal within 2%, and every other Lumen fact that's a length or a speed within 1%, as in the top-down pair. The claim class for each goal is the same, and so is the bot outcome on seeds 1 to 8, with the same parity wording.
3. **Look only.** Changing pixels per unit from 48 to 32 and to 64 leaves `simHash` and every per-step state hash unchanged.
4. **No pixel numbers left.** Checking stops against the speed cap and the level bound isn't enough: a length left in pixels (a range of 150, a radius of 18, a level width of 1,800) sits inside 4,096. So every numeric stop in the registry carries a **quantity tag**, and a stop without one fails CI. Each tag that has a length in it declares a plausible range in units, and every range spans less than a factor of 48 (its top is under 48 times its bottom). A correct value in units then lies in the range, and the same value left in pixels is 48 times larger and lies above it, so the test catches every leftover pixel number, not only the large ones. The schema test checks every catalogue stop against its tag's range, and the validator still checks recipes against the speed cap and the level bound.

| Tag | What it covers | Plausible range (units) |
|---|---|---|
| `size` | radius, half extents, collider thickness | 0.1 to 4 |
| `reach` | ranges, sight, attack and spawn distances | 0.5 to 20 |
| `extent` | level and generator widths, heights and depths in catalogue stops | 4 to 180 |
| `speed` | walk, run, drive and patrol speeds | 0.5 to 23 |
| `launch` | jump speeds, throw and shot speeds, impulses, terminal fall speed | 2 to 60 |
| `accel` | gravity, acceleration, braking | 2 to 90 |
| `time`, `count`, `ratio`, `angle` | durations, counts, multipliers, angles | no unit check |

The ranges are **Proposed (pending Naib)**. A recipe may still use a value outside its tag's range (a level wider than 180 units, up to the 4,096 bound); the range applies to the catalogue's own stops. If the catalogue later needs a wider span for some quantity, it splits the tag in two rather than widening one range past a factor of 48.

The 1% and 2% tolerances are **Proposed (pending Naib)**; they allow for `char3d`'s acceleration, which `free2d` doesn't have.

**Comparing with the pixel prototype (Contract; the tolerance Proposed (pending Naib)).** The 2D prototype (`.scratchpad/templates.js`) stays in pixels; it's frozen and isn't rewritten. Every check against it (build-plan.md E10, SIM-8 and CON-1, and the blocks spike's interpreter, releases-and-turns.md section 7) converts the prototype's positions, lengths, speeds and accelerations to units at 48 px per unit at the comparison boundary. A recipe that rounds a converted value to a stop of 1.4 (the hero's 4.58 units/s to 4.5) moves differently from the prototype by design, so the check runs the prototype with the rounded value (4.5 × 48 = 216 px/s), or lists the difference as accepted, as engine-flexibility.md section 13 item 9 does for Appendix A. E10's position tolerance ε is in units, **Proposed (pending Naib)** as 1/48 unit, one prototype pixel. The 3D spike already works in units and needs no conversion.

---

## 2. Collision between physics modes (H9)

In the spike, each mode collides only with its own idea of static geometry (`walls2d`, `colliders`, `solids`, `terrain`, a marble surface's walls), and only `rigid` handles body against body. The demos need more: snowballs (`ballistic`) hit a `char3d` hero and break walls, a kart (`vehicle`) runs into marbles, the hero stands on stacked boxes or rides a raft. This section defines what happens when bodies in different modes meet, so the result never depends on an accident of order.

### 2.1 Modes and classes

**Contract.** The kernel modes, with the spike names they come from, and the class each belongs to for collision:

| Mode | From the spike | Class |
|---|---|---|
| `none` | entities with no body, or fixtures moved only by commands (teleport, tween, resize) | Kinematic |
| `path` | `flow` | Kinematic |
| `grid` | the 2D prototype's grid moves | Character |
| `plat2d` | the 2D prototype; `plane2d` becomes a setting | Character |
| `free2d` | the 2D prototype | Character |
| `char3d` | `character3d` | Character |
| `vehicle` | `vehicle` | Mover |
| `forces` | `flight`, `swim`; `roll` becomes a setting | Mover |
| `rigid` | `rigid` (section 3) | Stack |
| `rope` | `rope` (section 3) | Hanging |
| `ballistic` | `ballistic` | Projectile |

`rapier2d` and `rapier3d` stay in the registry's enum with explicit discriminants (A7) but are not available in the pilot (section 3.4). A recipe that uses them fails validation with "not ready yet".

**Shapes (Contract, the fields Proposed (pending Naib) in engine-flexibility.md section 5.4).** A body's shape comes from the recipe, not from its mode:

- `r` gives a round shape of that radius in units: a circle in 2D modes, a sphere in 3D ones.
- `shape: "cell"` gives a thing in a tile space a solid that fills exactly the cell it stands on. It's valid only in a space with a `cell` size (1.1) and only for modes `none` and `grid`.
- A body with neither has no shape: it takes no part in collision, raises no contacts and blocks nothing. It's a position for anchors, queries and looks only. So a `none` body is a solid Kinematic fixture only when it has a shape.
- A shaped body is solid by default and responds by the pair table (2.5). `sensor: true` sets its response to `overlap` with every class, whatever the table's default, so other bodies pass through it and the pair raises contacts only. A sensor blocks no path and no sight (2.5).
- Validation rejects `r` and `shape` together, and `sensor` on a body with no shape.

### 2.2 One static geometry layer per space

**Contract.** Each space has exactly one static geometry layer, and every mode in that space collides with it through the same interface: sweep a shape, test an overlap, read the ground height and normal under a point. The layer holds tile solids, boxes, line walls, a heightfield and, once world packs land, convex hulls checked at build time (M7). Pack shapes follow world-packs.md section 4.2's caps: at most 64 vertices and 124 faces per hull with face planes precomputed, boxes rotated about y only, at most one heightfield of at most 513 × 513 samples, at most 4,096 boxes and hulls per space and an extent of at most 64 units per shape, all checked when the pack is built and again at load. It's built at load and never changes during play.

Anything that changes during play (a breakable wall, a door, a platform that grows) is an entity, usually in mode `none` with a solid shape, and it takes part in collision as a Kinematic body. That keeps the static layer immutable, so it can stay out of snapshots and the hash, like the dynamic grid in B4.

### 2.3 A fixed mode order

**Contract.** The Movement phase (eng 4.1) runs modes in this order, every step:

1. Kinematic: `none` (commands applied), then `path`
2. `vehicle`
3. `rigid`
4. `rope`
5. Character: `grid`, `plat2d`, `free2d`, `char3d`
6. `forces`
7. `ballistic`

Within a mode, bodies move in slot order, but no body sees another body of its own mode while it moves; same-mode contacts are resolved afterwards in a separate pass (2.4), so slot order never decides a same-mode result. The reasoning for the order of modes: things that carry others move first, so a rider sees its carrier's final position for the step; heavy bodies settle before light ones stand on them; projectiles go last, so they hit things where they ended up. The order is part of the engine build, not the recipe, and a test (2.9) checks that nothing in a recipe can change it.

### 2.4 Bodies in other modes are kinematic proxies

**Contract.** A mode writes positions only for its own bodies. Every body in another mode is shown to it as a **proxy**: the body's shape, position and velocity, which it treats as a moving solid it can't change. A proxy from a mode earlier in the order is at its position after this step's move; a proxy from a later mode is at its position from the end of the last step. Both are defined, so the result is deterministic.

A mode can respond to a proxy in one of four ways, chosen by the pair table (2.5):

- **block:** the mode resolves its own body out of the proxy, as it does against static geometry. A body standing on top of a proxy is carried by the proxy's displacement this step, when the proxy has already moved.
- **push:** as block, and the mode also queues a push (a displacement vector) on the proxy's body. The proxy's owner mode applies queued pushes through its own solver the next time it runs: later in this step if it comes later in the order, otherwise next step.
- **overlap:** no position change. The pair produces overlap events only.
- **ignore:** nothing, not even events.

**Bodies in the same mode (Contract).** The proxy rule covers bodies in other modes. Within one mode, each substep (1.4) has two parts:

1. **Move.** Every body of the mode moves in slot order against static geometry and proxies only. It doesn't see the other bodies of its own mode, so a lower slot is never seen at its moved position by a higher one, or the other way round.
2. **Resolve.** The mode collects its own overlapping pairs from the broad phase (the derived dynamic grid, B4) and visits them in order of `(min spawn key, max spawn key)`, using the instance spawn keys of things-and-players.md section 2.2, not slots and not ids. B11's frame key is a drawing label and orders nothing. For each pair it computes a correction from the positions after the move, not from corrections already applied in this pass, and adds the corrections up in that pair order before applying them. Each pair is resolved symmetrically:
   - **block:** each body is moved out by half the overlap along the contact normal, and the part of each body's velocity that closes the gap is removed.
   - **push:** as block, and both bodies then take the average of their two velocities along the normal, so a fast kart shoves a slow one and slows down. Bodies in the pilot have equal mass for this; a mass stat is not part of v1.
   - **overlap** and **ignore:** as in cross-mode pairs.
   In a `block` or `push` pair where one body is standing on the other (a normal within 45 degrees of up), the pair is resolved as block, and the upper body is grounded on it; it isn't carried by the lower body's movement in that step. **Proposed (pending Naib):** one resolve pass per substep, so a pile of three or more bodies can stay slightly overlapped for a step and is counted against the tolerance below. A fixed pass count higher than one is a mode setting.

Because corrections are computed from one set of positions, summed in spawn key order and applied together, the result depends on which bodies are present, not on their slots or the order they spawned in. Which pairs a recipe may choose comes from the pair table's diagonal (2.5): Character/Character, Mover/Mover, Hanging/Hanging and Projectile/Projectile resolve this way, Stack/Stack is solved inside `rigid` (section 3, also visiting pairs by spawn key), and Kinematic bodies never respond to each other.

`grid` is the exception, since it moves by whole cells. Its bodies claim target cells in spawn key order: a body may enter a cell that's empty or that a body earlier in that order has left this step, and otherwise it stays where it is. With `block`, two `grid` bodies never share a cell; with `overlap`, they may.

**`grid` against continuous proxies (Contract; the rules below Proposed (pending Naib)).**

- **Which cells a proxy covers.** A cell counts as covered by a proxy when the proxy's shape overlaps the cell's interior by more than the contact tolerance (0.01 units) on both axes. Touching a cell's edge doesn't cover it. So a body sitting across two cells covers both, and a body inside one cell covers only that one.
- **Which side resolves a mixed pair.** When a `grid` body and a continuous body meet, the continuous mode resolves its own body against the `grid` body as a proxy, and the `grid` body's cell is never adjusted by a continuous mode. In the other direction, a `grid` body treats every cell a proxy covers as occupied, so it doesn't enter it, but only for a pair whose response is `block` or `push`. A proxy whose pair with the `grid` body is `overlap` (a sensor, which takes `overlap` in every cell by 2.5, or a pair the recipe set to `overlap`) and a body with no shape never occupy a cell: the `grid` body enters it, and the cross-mode pass raises `touch` for the overlap. So a walker can step onto a sensor spring's cell, and Ember Hill's `bite` fires (engine-flexibility.md Appendix A). That holds whichever mode runs first.
- **Pushing a `grid` body.** A push queued on a `grid` body (2.4) is applied the next time `grid` runs as an attempt to move one cell along the push's larger axis, ties going to x, and only if that cell is free by the rule above; otherwise the push is dropped. A `grid` body never pushes a continuous one: where the table allows `push` for a pair involving `grid`, the `grid` side treats it as `block`.

After all modes have run, one cross-mode pass collects every overlapping pair (with `block` and `push` pairs counted at a tolerance of 0.01 units, **Proposed (pending Naib)**), and contact events are raised sorted by `(min spawn key, max spawn key, kind)`, the order rules.md section 4.3 uses for wave 0. Eng 4.4's sort by id within a mode is replaced by the same key, so a rename never reorders contacts. So the set of events in a step doesn't depend on the mode order, even where positions do. A body pinned between a proxy and static geometry with nowhere to go raises the `crushed` contact from B7.

**Held instances have no body.** An instance held in a Slots container takes no part in collision, proxies, the broad phase or contacts, and every spatial query skips it, from the Movement phase after it was put in. A contact already reported in the step it was put in still reaches rules. An item taken out is pending like a spawn until the next Movement phase. Decided (Naib, 2026-12-25), spec/slots-and-graphs.md sections 2.3 and 3.1.

**Contact kinds (Contract; the two new events Proposed (pending Naib)).** The cross-mode pass raises three kinds of contact, and each is a registered event that rules can trigger on (rules.md sections 4.1 and 4.2): `touch` for a pair whose response is `overlap`, or `block` or `push` between two non-Projectile bodies; `hit` for a Projectile blocked by a body or by static geometry, raised instead of `touch` for that pair; and `crushed` for a body pinned as above, with the pinning body as the other party, or none when two static faces pin it. All three are raised once per contact, in the step it starts, by the rule rules.md section 4.2 sets for `touch`. The same pass raises `collect` and `hurt`, as rules.md section 4.1 lists. A Projectile in an `overlap` pair raises `touch`, so a snowball passing into a hero is a `touch` and a snowball stopped by a wall is a `hit`.

### 2.5 A declared response for each pair of classes

**Contract.** The registry declares, for every pair of classes, the default response and the responses a recipe may choose instead. In each cell, the first word is the default; the ones in brackets are allowed.

| | Kinematic | Character | Mover | Stack | Hanging | Projectile |
|---|---|---|---|---|---|---|
| **Kinematic** | overlap | Character blocked and carried (overlap) | Mover blocked (overlap) | Stack blocked and carried (overlap) | Hanging blocked (overlap) | Projectile blocked, `hit` event (overlap) |
| **Character** | | overlap (block) | overlap (block, push) | block, stands on boxes (push) | overlap (block, push) | overlap (block) |
| **Mover** | | | push (block, overlap) | push (block, overlap) | block (overlap) | overlap (block) |
| **Stack** | | | | solved inside `rigid` | Hanging blocked, Stack pushed (overlap) | Projectile blocked, `hit` event (push, overlap) |
| **Hanging** | | | | | overlap (block) | overlap (block) |
| **Projectile** | | | | | | overlap (ignore) |

Kinematic bodies never respond to anything. Every class blocks against static geometry, and a blocked Projectile raises `hit` (2.4). A Projectile may instead stop on what it hits, the spike's `sticky`: **Proposed (pending Naib)**, a `sticky: true` field on a `ballistic` body, which stops it where it raised `hit` and makes it a Kinematic fixture from the next step, as `set-mode` to `none` would (2.8). Without `sticky`, a blocked Projectile rebounds or stops by its mode settings. `grid` bodies block by cell occupancy: a proxy covers the cells its shape overlaps, by the rule in 2.4, and occupies them only for `block` and `push` pairs. A sensor (2.1) takes `overlap` in every cell, so it never occupies a cell a `grid` body wants to enter. The Kinematic and Stack cell allows `overlap` so a sensor fixture can sit in a space with `rigid` bodies (Proposed (pending Naib)).

**Paths and sight.** The flow field that `follow-flow` reads, and the search behind `path-open`, treat a cell as blocked when static geometry or a solid body covers it. Sensors, bodies with no shape and `grid` bodies don't block it, so moving walkers never wall each other in. `line-of-sight` is blocked by static geometry only; no body blocks sight in the pilot. Proposed (pending Naib), engine-flexibility.md section 5.4. Damage and knockback are never collision responses; they come from rules on touch events, applying an impulse through the movement commands (C2). That keeps "the snowball hurts" in the rules, where Lumen and the model can see it.

**Proposed (pending Naib):** a thing chooses a non-default response with a list on its body, for example `body: { mode: "char3d", collide: [{ id: "pillow", with: "tag:pillow", response: "block" }] }`. `collide` is a keyed collection (things-and-players.md section 7.1); the model may leave `id` out, and the schema then generates it from the target `with` names (section 7.2 there). `with` is a stored selector, limited to a thing or a tag. Validation rejects a response the table doesn't allow for that pair of classes, and two entries whose `with` can match the same body.

### 2.6 Which modes work in which spaces

**Contract.** The registry carries this table, and validation checks every thing and spawner against it at load. An incompatible pair is a load error (`mode-space-incompatible`, naming the thing, the mode and the space kind) that the turn pipeline returns to the model as a repairable error.

| Mode | tiles (`tiles`) | free area (`free`) | path graph (`path`) | heightfield (`heightfield`) | lanes (`lanes`) | rooms (`rooms`) | board (`board`) | planet (`planet`) |
|---|---|---|---|---|---|---|---|---|
| `none` | yes | yes | yes | yes | yes | yes | yes | yes |
| `path` | on declared paths | on declared paths | yes | on declared paths | no | on declared paths | no | no |
| `grid` | yes | no | no | no | no | tile rooms only | yes | no |
| `plat2d` | yes | yes | no | no | yes | yes | no | no |
| `free2d` | yes | yes | no | no | no | yes | no | no |
| `char3d` | yes | yes | no | yes | yes | yes | no | yes |
| `vehicle` | yes | yes | no | yes | yes | no | no | no |
| `forces` | yes | yes | no | yes | no | yes | no | no |
| `rigid` | yes | yes | no | yes | no | yes | no | no |
| `rope` | yes | yes | no | yes | no | yes | no | no |
| `ballistic` | yes | yes | no | yes | yes | yes | no | no |

"On declared paths" means any space may carry a set of path lines in its own coordinates, and `path` bodies ride them (moving platforms in a platformer are the common case). A path graph space is a space made only of paths, such as the canal.

The planet is a space kind in engine-flexibility.md sections 5.2 and 10. It has point gravity, and only `char3d` supports it, as in the spike. Water (for swimming) is a region inside a space with its own surface height and drag, read by `forces`, not a kind of space. Drag is stored as a u32 in 1/65,536 per second: the fraction of a body's velocity relative to the water that `forces` removes per second (world-packs.md section 2.4, Proposed (pending Naib)).

The column ids in parentheses are the registry's `SpaceKind` ids, the values of a space's `kind` (things-and-players.md section 8.1, build-plan.md section 3.1). The `path` space kind and the `path` mode share a word but live in different enums. World packs use two of them (world-packs.md section 4.1): a pack space is `free` or `heightfield` and follows those columns, with the first packs limited to the 3D rows.

### 2.7 An entity belongs to one space

**Contract.** Every entity belongs to exactly one space. A thing or spawner names its space; when a game has one space, the schema fills it in. Collision, proxies, static geometry and every spatial query (`nearest`, `in-radius`, `line-of-sight`, `path-length`, `cells-in-range`) see only the entities of the querying entity's space. A game-level rule that queries space must name one when the game has more than one; otherwise validation rejects it.

Stats, slots, schedules and graphs aren't spatial, so they're shared across spaces. An entity moves to another space only through a kernel `transfer` command (entity, space, anchor), applied at the start of Movement like the other commands; the vocabulary decides which actions use it. Entering a room node of a Graph queues one for each traveller, however the node was entered (spec/slots-and-graphs.md section 5.6). A `transfer` of a holder carries the items held in its instance containers, which then follow its position; items in game, player or team containers aren't spatial and stay where they are (slots-and-graphs.md section 2.3). Decided (Naib, 2026-12-25).

### 2.8 Changing mode during play

**Contract.** A body may change mode during play through a `set-mode` command, applied at the start of Movement. Its velocity carries over, and the new mode must be compatible with the body's space. Sky Crane needs this: the crate on the hook is a `rope` body, and when dropped it becomes a `rigid` body.

### 2.9 Tests

These run in the SIM-5a harness over the modes SIM-4a builds, and SIM-5b extends them to `grid`, `path` and `char3d`:

- **Random mode pairs.** For every allowed combination of (mode, mode, space kind, response) in 2.5 and 2.6: 1,000 seeds with random shapes, sizes and speeds drawn from the catalogue's stops, 600 steps each. At the end of every step, `block` and `push` pairs overlap by no more than the tolerance unless a `crushed` contact was raised; `overlap` pairs leave both bodies exactly where they'd be if each ran alone; contact events are sorted and the same from both sides.
- **Order is fixed.** Changing the order in which bodies of different modes were spawned leaves every position unchanged. Positions are compared by instance name (things-and-players.md section 2.2), since slots and spawn keys both differ when the spawn order changes. No recipe field can change the mode order.
- **Same-mode pairs.** Two `char3d` heroes set to block, two `vehicle` karts on the default push, two `plat2d` heroes where one stands on the other, and a pile of four `free2d` bodies: permuting their slots (by freeing and reusing slots in a different order) leaves every position bit-identical by spawn key, and swapping the two bodies of a pair mirrors the correction exactly. Two `grid` bodies stepping into the same cell give the cell to the one earlier in spawn key order on every target. A `grid` body beside a `free2d` body straddling two cells treats both cells as occupied, and a push on a `grid` body moves it one cell or not at all.
- **Shapes.** A body with no shape raises no contacts; a sensor raises contacts and blocks nothing, the flow field included; a `shape: "cell"` fixture blocks exactly its cell.
- **Snapshot and restore** at a random step in each run gives the same hashes as a straight run, and the runs join the determinism matrix (6.7).
- **Load checks.** Every "no" cell in 2.6 and every response 2.5 doesn't allow is rejected at load with the right error.
- **Demo cases.** Fixtures for the cases the demos need: a snowball hitting a `char3d` hero (overlap and touch event), a snowball breaking a wall (`hit` event and `remove`), a kinematic door crushing a hero against a wall (`crushed` event), a kart pushing a marble, a hero standing on a rigid stack, a hero riding a `path` raft, and the Sky Crane drop (`rope` to `rigid`).

---

## 3. Rigid stacking and rope in the pilot (H8)

Every family is in the pilot (decided), and Moon Tower and Sky Crane need stacking. Rapier conflicts with the arena rules: it allocates while it runs (which breaks zero allocation after load, B12, and the rule that memory never grows), it snapshots by serialising, and its 3D build is 1.17 MB gzipped (engine.md, measured on a fast laptop). eng Q8 defers its snapshot design until after the pilot.

### 3.1 What's promoted

**Contract.** For the pilot, `rigid` and `rope` are in-house kernel modes, promoted from the spike's solvers. Rapier stays deferred.

- **`rigid`:** axis-aligned boxes solved on positions. Each step it applies gravity and damping, moves every box, then runs a fixed number of passes that push overlapping boxes apart along the axis of least overlap and lift boxes out of the ground and static geometry. Velocity is taken from how far each box really moved. A box resting on another takes on its support's sideways motion through friction, and a box whose centre hangs past the edge of its support slides off that way, which stands in for tipping. This is about 30 lines in the spike (`PHYSICS.rigid` and `boxPush`).
- **`rope`:** one weight on a rope of fixed length from an anchor. Each step it moves freely under gravity and damping, then is pulled back onto the rope's length if it's past it. The anchor is a fixed point or another entity, read as a proxy under 2.4. An anchor in a mode that runs before `rope` (Kinematic, `vehicle` or `rigid`) has already moved this step. An anchor in a later mode (a Character mode, `forces` or `ballistic`) is read at its position from the end of the last step, so the rope follows it one step behind. Both cases are deterministic; the one-step lag is the price of keeping the mode order fixed.

### 3.2 Meeting the arena rules

The spike's code isn't arena-safe as written. The kernel versions change it as follows:

| Spike | Kernel |
|---|---|
| `bodies(w, "rigid")` filters the entity list every step | Bodies of a mode are a column of slot indices, kept in slot order |
| `prev` is a `Map` allocated each step | A fixed column of previous positions, sized at load |
| `b.on` holds a reference to the supporting box | The support's slot id (or "ground", or a static geometry id), hashed and snapshotted |
| Pair tests over every pair | The derived dynamic grid (B4) as broad phase, rebuilt on restore and outside the hash; pairs visited in `(min spawn key, max spawn key)` order, as for same-mode pairs in 2.4 |
| Ten passes, implicit | A fixed pass count in the mode's settings, the same on every target |
| `Math.sign`, `Math.abs`, `Math.sqrt` | Only IEEE-exact operations and pinned `libm` (A3); `rigid` and `rope` need no trigonometry |
| The rope weight collides with nothing | The weight is a box or sphere that blocks against static geometry and follows the pair table |
| Unbounded number of boxes | A cap per space, sized at load, **Proposed (pending Naib)** at 64 rigid bodies; a spawn past it returns none, as spawner caps do |

Both modes implement the movement contract from B8 (`snapshot_into`, `restore_from`, `hash_into`, a per-body movement intent) and allocate nothing after load.

**To measure:** the step cost of 64 stacked boxes with 10 passes on the tier 2 and tier 3 devices, and the review cost of Moon Tower and Sky Crane under Lumen's sampled checks.

### 3.3 Limitations

The in-house modes don't rotate. Boxes stay axis-aligned, so there's no real tipping, no torque, no dominoes, no rolling with spin and no ragdolls. Towers fall by sliding off an overhang. The rope is a single segment with no collision along its length. The spike's Sky Crane plays with these limits; whether Moon Tower's 2D tipping survives the change is what its parity test (3.5) will show.

### 3.4 Rapier stays deferred, and when to revisit

**Contract.** Rapier is not in the pilot build, and eng Q8 stays after the pilot unless one of these triggers fires. When one does, Q8 moves into the current phase as a measured spike: Rapier state inside the arena or serialised into it, allocation behaviour, snapshot and restore cost, and size.

1. A stacking game in the parity corpus (Moon Tower, Sky Crane or a later one) can't reach parity because the boxes don't rotate.
2. In the open-ended eval (engine-flexibility.md section 7.5), requests that need rotating rigid bodies make up more than 5% of the "not yet" share, **Proposed (pending Naib)**.
3. Games need more rigid bodies per space than the cap, and raising it pushes the measured step cost past the tier 2 budget.

### 3.5 Tests

- Moon Tower and Sky Crane in the parity corpus, built from blocks with `rigid` and `rope`.
- Every arena rule from 3.2 under the counting allocator (B12) on the corpus and fuzzed stacks.
- A stack of 64 boxes settled for 10,000 steps: no finiteness fault, and no box sinks into another beyond the tolerance.
- Snapshot and restore mid-collapse gives the same hashes as a straight run, on every target in the matrix.

---

## 4. Seats: the multi-seat ABI and tapes (H4)

Multiplayer is online (decided). The ABI in build-plan.md section 3.4 has one 16-byte Pad (`pad_ptr()`) and tapes have one input stream, which can't carry several players. This section fixes ABI v1 for N seats from the start, so Phase 0 freezes the right interface.

### 4.1 Seats and players

**Contract.** A **seat** is an input slot in the ABI: one Pad, written by the host each step, plus a **controller**, which is either `pad` or `cpu`. A **player** is the recipe's idea of who is playing (H3). In v1, seat n drives player n + 1, one to one, and recipe seat `p1` is ABI seat 0 (things-and-players.md section 5.1).

- A `pad` seat is driven only by its Pad. The simulation never knows whether the Pad is written by a kid on this device, a kid on another device or a Lumen bot. That keeps hashes the same however a `pad` seat is filled, and lets Lumen play every seat.
- A `cpu` seat ignores its Pad. The simulation drives the seat's hero from its template's behaviours and States block, as things-and-players.md section 5.1 defines for `by: "cpu"` and `"either"`. Because that's simulation logic, it's deterministic and needs no input on the tape.

The controller is seat state: it's set by the seat's join (4.3), changes only through the takeover rule in 4.3, and is in the snapshot and the state hash. So "a seat is only its inputs" holds in this form: a seat is its recorded events and its Pad records, and nothing outside the tape decides what it does.

**Proposed (pending Naib):** the ABI's maximum is 8 seats, and pilot recipes declare at most 4 players. A single-player game has one seat. There's no separate single-seat ABI.

### 4.2 ABI v1

The export list, with the byte layouts, region table and status codes in spec/abi-v1.md sections 3 to 5. Decided (Naib, 2026-12-25), with the additions of abi-v1.md section 4.2:

```rust
fn abi_version() -> u32                                  // 1
fn regions_ptr() -> u32                                  // the region table, valid from instantiation (abi-v1.md 3.2)
fn prepare(in_bytes: u32, io_bytes: u32, review_bytes: u32, flags: u32) -> u32
                                                         // creates io for staging the recipe and pack before load,
                                                         // reserves review.wasm's region; returns io's ptr, or 0
fn load(bin_ptr: u32, len: u32, pack_ptr: u32, pack_len: u32, seed: u64) -> Status
                                                         // sizes the arena, including seat_capacity pads and rigs;
                                                         // pack_ptr/pack_len hold the pinned pack's sim.bin, 0 when none
fn seat_capacity() -> u32                                // seats this recipe declares, 1 to SEATS_MAX (8)
fn pads_ptr() -> u32                                     // seat_capacity Pads of 16 bytes, seat 0 first
fn seat_event(seat: u32, kind: u32, arg: u32) -> Status  // join, leave or choice, applied at the next Input phase
fn step(n: u32) -> StepResult                            // outcomes carry the player or team (H3)
fn frame_ptr() -> u32                                    // frame data: each seat's camera rig (section 5) and the
                                                         // widget section (ui-and-brand.md 2.4), output only
fn snapshot_len() -> u32
fn snapshot_into(ptr: u32) -> Status
fn restore_from(ptr: u32, len: u32) -> Status
fn hash64() -> u64
fn hash_groups(out_ptr: u32) -> Status
fn hash256(out_ptr: u32) -> Status                       // BLAKE3-256 of the state stream (abi-v1.md 9.4)
fn query(kind: u32, args_ptr: u32, out_ptr: u32) -> Status  // adds a ray query for placing in 3D (5.5)
fn trace(tape_ptr: u32, len: u32, out_ptr: u32) -> Status   // accepts multi-seat tapes (4.4)
// review.wasm only
fn review_begin(cfg_ptr: u32) -> Status; fn review_poll(units: u32) -> ReviewStatus; fn review_out_ptr() -> u32
```

The presentation ring has no export of its own: the host finds it, like every other region, through the region table (abi-v1.md sections 3.1 and 7.4).

`load` takes the pack buffer as world-packs.md section 3.4 defines it, with the load errors `pack-invalid` (a record outside the format's caps, found by the load-time range check), `pack-missing`, `pack-unexpected` and `pack-space-missing`, in `sim.wasm` and `review.wasm` alike.

**The `choice` kind (adopted by Naib on 2026-12-25, ui-and-brand.md section 2.5).** `seat_event` takes a third kind, `choice`, whose `arg` packs the control index (bits 24 to 31, the Control's position in rank order among the recipe's `controls`, so a rename never changes it, things-and-players.md 7.1), the verb (16 to 23) and a value (0 to 15), as ui-and-brand.md 2.5 lays out. Each seat queues at most one join or leave and up to `CHOICES_PER_STEP` = 4 choices per Input phase; a fifth returns `ChoiceQueueFull` and isn't queued. A choice for an interaction that isn't open, or a disabled option, is queued and on the tape, and the kernel drops it at latch time.

The widget section of `frame_ptr()` reports each seat's open interactions and their `selected` value, the panels whose `when` holds, and the end card's results and stars once the round ends. It's output only and never hashed; `selected` itself is Control state, in the snapshot and the hash (ui-and-brand.md 2.4).

`pad_ptr()` is removed. Each seat's Pad has its own layout id (A9), so seats in one game can use different control schemes, such as one player steering and another placing. Layout id 0 is reserved for "no input", which is what an empty seat reads.

In the Input phase, the kernel latches every seat in seat order: first that seat's queued join or leave, then its queued choices one at a time in arrival order, each checked against the state the previous one left, then its Pad. rules.md section 4.1 places the events they raise. A `cpu` seat latches layout 0 whatever the host wrote. Snapshots and the state hash include each seat's state (empty, joined or left), its controller (`pad` or `cpu`), its latched Pad and the stored part of its camera rig (yaw and pitch for a camera-relative seat, nothing for a camera-fixed one, 5.3).

### 4.3 Join and leave

**Contract.** A seat joins or leaves through `seat_event`, applied at the start of the next Input phase and raising a `seat-join` or `seat-leave` simulation event with the player. Rules handle these events like any other, for example greeting the player or giving a head start. The join itself creates the seat's per-seat instances (things-and-players.md section 5.5), so no rule spawns a hero on join.

- **A join's `arg` is the controller:** 0 for `pad`, 1 for `cpu`. `seat_event` rejects a join whose controller the recipe's seat doesn't allow: `pad` needs `by: "person"` or `"either"`, `cpu` needs `"cpu"` or `"either"`. Every other value is reserved and rejected. **Proposed (pending Naib).**
- **A leave's `arg`** gives the reason (quit, disconnect or timeout), which rules can read.

Seats that are present when play starts, `cpu` seats included, are recorded as joins at step 0 with their controller. The host fills a `by: "cpu"` seat with a `cpu` join and an empty `"either"` seat with either kind; the kernel never fills a seat by itself at load, so the tape always says how each seat started. Things-and-players.md section 5.5 has every seat filled at step 0 in the pilot. The ABI still supports joins later in a round, but `seat_event` rejects a join after step 0 unless the recipe sets `players.lateJoin: true` (default false), and a seat that left can't join again in the same round.

What a leave does follows things-and-players.md sections 5.5 and 6.3, which own the player and outcome model (H3). The kernel's part:

- The player keeps their seat, their instances and their stats. The kernel doesn't despawn anything; presets can add behaviour with ordinary rules on `seat-leave`.
- If the seat is `by: "either"`, the kernel switches its controller to `cpu` in the same Input phase that applies the leave, and the hero carries on under its behaviours and States block. The takeover is derived from the recipe and the recorded leave, so the tape needs no extra record for it, and replay reproduces it exactly. **Proposed (pending Naib):** the takeover is automatic for every `"either"` seat, matching things-and-players.md 5.5. A per-seat or per-room switch would be a recipe or join setting, not a host decision made outside the tape.
- Otherwise the seat reads layout 0 from the leave step on, so its hero stands idle.
- Either way the seat's result is `left`. Under `each-player` that is its side's result, ranked below every side that stayed; under `together` and `teams` the side plays on with the seats that stayed (things-and-players.md 6.3). The kernel doesn't define a separate rule.

### 4.4 Tapes

**Contract.** A tape is one stream per seat, plus a header. A single-player tape is a tape with one stream; there's one format.

```
Tape v1
  magic "WBTP", tape_version u16 = 1
  abi_version u32, sim_hash [u8; 32], seed u64
  seat_capacity u8, steps u32
  streams: seat_capacity × SeatStream, seat 0 first
  end: final_hash [u8; 32] (optional), outcome (optional)

SeatStream
  events: [(step u32, kind u8 = join | leave | choice, arg u32)], non-decreasing step; a join's arg is its
          controller (4.3), a choice's arg as in 4.2; records sharing a step: at most one join or leave
          first, then at most 4 choices in latch order
  pads:   [(step u32, pad [u8; 16])], ascending step; each record holds until the next one
```

All integers are little-endian, and the encoding is canonical, so a tape has one byte form. `tape_hash` is BLAKE3-256 over those bytes with the domain tag `wishbox/tape/1`; it's the `route_tape_hash` in the look review key (build-plan.md section 3.3). Replay merges the streams step by step in seat order, the same order the Input phase latches them. The `choice` kind and non-decreasing steps were adopted with ui-and-brand.md section 2.5 on 2026-12-25. A decoder rejects a tape whose same-step records break the order above. spec/abi-v1.md section 11 gives the byte encoding, the canonical rules and the outcome encoding.

**Replay checks `sim_hash`.** `trace`, certify and every replay reject a tape whose header `sim_hash` doesn't match the loaded recipe's. The probe runner and Lumen's in-game ablation, which replay a tape against a recipe with one module removed, derive that run's tape by **re-stamping** the header: `sim_hash` set to the ablated recipe's, `final_hash` and `outcome` cleared, and every seat stream unchanged (modules-and-blocks.md section 6.2). No path skips the check.

Keeping a stream per seat means each player's inputs can be stored, sent and checked separately: the `Session` object appends to each seat's stream as confirmed inputs arrive, and a kid's own inputs can be pulled out of a shared tape. What happens to a shared tape when one child's data is deleted is a privacy question for H11 and is listed in section 7.

Ghost runs ("beat my time") don't need multi-seat tapes. The friend's single-seat tape replays in its own instance beside the kid's run, as engine-flexibility.md section 11.2 describes.

### 4.5 trace, certify and review with several seats

- **`trace`** accepts any v1 tape and returns per-step hashes, so the determinism matrix (6.7) covers multi-seat tapes.
- **Certify** (eng 7.10) replays a multi-seat tape on the pinned build and checks the final state hash and the outcome event, including which player or team won. A live session's confirmed tape is a valid certificate input.
- **Review.** `review_begin`'s config names a bot profile for every seat and the mirrored-start runs for fairness (engine-flexibility.md section 11.2). Lumen's winning tapes for a multi-player game are multi-seat tapes. How finishability is claimed per player is lumen-composed.md section 9.1.

### 4.6 Online play

Nothing in the ABI is specific to the network. The `Session` object stamps each input with its step and relays it, applying the same per-seat cap as the kernel: at most one join or leave and four choices per seat per step, in arrival order, with the rest moved to the following steps in order (ui-and-brand.md section 2.5, live-play.md section 4.3). Clients call `seat_event` in exactly the relayed order, so a confirmed input never meets `ChoiceQueueFull`; clients write confirmed and predicted inputs into `pads_ptr()` and use `snapshot_into` and `restore_from` to roll back. Because seat state and rigs are in the snapshot, a rollback restores them too. Rollback cost on low-end devices is M4's to measure, and running `sim.wasm` in a Durable Object is M5's.

### 4.7 Tests

- Fuzzed Pads and seat events for every seat count from 1 to 8: no fault the validator didn't predict, and identical hashes on every target.
- A tape with seats joining and leaving mid-game replays to the same hashes after a snapshot and restore at a random step.
- The same game played with a seat filled by a recorded human tape and by a bot that writes the same bytes gives identical hashes.
- A `cpu` seat gives identical hashes whatever bytes the host writes to its Pad.
- A `pad` join on a `by: "cpu"` seat, or a `cpu` join on a `by: "person"` seat, is rejected.
- An `"either"` seat that leaves mid-game switches to `cpu` in the leave step, and a replay after snapshot and restore across that step gives the same hashes; a `"person"` seat that leaves reads layout 0 and its side's result is `left`.
- A two-seat tape split into its streams and merged again is byte-identical.
- The server certifies a multi-seat tape and rejects one whose outcome names the wrong winner.
- A tape whose `sim_hash` doesn't match the recipe is rejected by `trace` and certify; a re-stamped ablation tape replays with its streams byte-identical to the original's.
- A join after step 0 is rejected unless `players.lateJoin` is true.
- The `choice` kind: a fifth choice for one seat in one step returns `ChoiceQueueFull` and leaves the tape unchanged, and a tape with two choices and a join in one step decodes only in the order join, then choices.

---

## 5. Cameras: O10 (H4)

### 5.1 The decision

O10 deferred the camera "until 3D work", and 3D is now in scope everywhere. **Resolved here (Contract, confirmed by ADR as build-plan.md section 1.2 allows):**

1. Every seat has a **camera rig**.
2. Wherever a seat's controls are camera-relative, that seat's rig is **simulation state**: stepped at 60 Hz, in the snapshot and in the state hash.
3. Anything in the simulation or review that depends on what's visible uses that seat's **canonical viewport**, computed from its rig, never the device's canvas.

### 5.2 The rig and the framing

A camera has two parts, and the schema marks which projection each field belongs to:

- **The rig (simulation):** the camera kind, its target (a thing, normally the seat's controlled thing), its yaw and pitch, its pivot, and the settings that change yaw and pitch (how fast the look axis turns it, how fast a chase camera aligns with the target's heading). These decide which way "forward" is for the controls. Of these, only yaw and pitch can be stored state (5.3); the pivot is always derived (5.4).
- **The framing (look):** distance, height, field of view, easing, shake, collision pull-in, and pixels per unit for 2D. The renderer draws from the rig plus the framing, interpolating and smoothing as it likes; nothing it does feeds back into the simulation.

So a kid moving the camera closer is a look edit, with no re-review, while changing a follow camera to first person is a simulation edit, because it changes what the controls do. This replaces the old line that `camera (2D)` sits entirely in `lookHash` (build-plan.md section 3.3).

### 5.3 When the rig is simulation state

**Contract.** A control is camera-relative when it turns a direction input into a world direction through the camera's yaw, and that yaw can change during play. The schema works this out at load from the control scheme and the camera kind; the recipe never sets a flag, in the same way it never sets `dims`. The rule is the same for every kind: yaw can change in play if the kind has a **yaw source**, which is either a look axis in the seat's Pad layout that the kind reads, or an alignment rule that turns the camera towards its target or the target's heading. A kind with neither keeps the yaw the recipe gives it.

The table covers the eight kinds in engine-flexibility.md section 2.1, with what the spike's `resolveCamera` does for each:

| Camera | Yaw source | `character`, `steer` and `aim` controls |
|---|---|---|
| Side view 2D (orthographic, from the side) | none | camera-fixed |
| `topDown`, in 2D or 3D | none: the spike's `topDown` has a tilt (`angle`) and a distance, and no yaw | camera-fixed |
| `fixed` | none | camera-fixed |
| `iso` with a fixed angle | none | camera-fixed |
| `iso` that the player can rotate | the look axis | camera-relative |
| `orbit` | the look axis, or an automatic turn rate | camera-relative |
| `orbit` with no look axis and no turn rate | none | camera-fixed |
| `rail` | alignment: it turns to its target | camera-relative |
| `follow`, `chase` | alignment to the target's heading, and the look axis where the layout has one | camera-relative |
| `firstPerson` | the look axis and the target's heading | camera-relative |

A recipe that wants a top-down view the player can turn uses `orbit` or a rotatable `iso`; `topDown` stays camera-fixed so its controls always mean the same screen directions. A new camera kind declares its yaw source in the registry, and the same rule classifies it.

**Split screen** isn't a camera kind. It's a View layout (look projection) that draws several seats' views on one device, each in its own rectangle. Classification is per seat, from that seat's camera kind and Pad layout, so two seats on one screen can be one camera-fixed and one camera-relative. The rectangle a seat gets on screen is framing and never changes that seat's canonical viewport (5.4). Whether split screen ships in the pilot isn't decided here; the kernel needs nothing extra for it.

For a camera-fixed seat, the stored part of the rig is empty: the kind, yaw, pitch and settings are constants from the recipe, and the pivot is derived from hashed state (5.4). It adds nothing to the snapshot or the hash. The 2D pilot games are all camera-fixed, so they pay nothing for this.

For a camera-relative seat, the rig's yaw and pitch are stored, hashed and snapshotted. The Input phase updates them from the Pad's second axis pair and the kind's alignment rule, using pinned `libm`, before the controls read them. The alignment rule reads the target's position and heading from the end of the last step's Movement, so the controls see where the target ended up.

### 5.4 The canonical viewport, per seat

**Contract.** Visibility in the simulation (an "off-screen" spawn anchor, a rule that only fires on screen, the bot's perception) uses each seat's canonical viewport:

- In 2D, a 20 × 11.25 unit rectangle (section 1.3) centred on the rig's pivot, clamped to the space's bounds.
- In 3D, a frustum from the rig with a 16:9 aspect, fixed near and far planes, and a canonical vertical field of view per camera kind, **Proposed (pending Naib)** at 50 degrees, the spike's default. The look's field of view doesn't change it.

**The pivot is derived, never stored (Contract).** For every camera kind and both classes of seat, the pivot is a pure function of hashed state, worked out whenever the simulation needs it:

- A kind with a target (`follow`, `chase`, `topDown`, `firstPerson`, `rail`, a 2D side view that follows the hero) puts the pivot at the target's position at the end of the last Movement phase, plus a constant offset from the rig's settings. For `rail` it's the point on the rail nearest the target, as in the spike.
- A kind with no target (`fixed`, an `orbit` or `iso` around a set centre) has a constant pivot from the recipe.
- If the target selector is empty (the hero was removed and hasn't respawned yet), the pivot is the anchor the seat's hero spawns at. **Proposed (pending Naib).**

So a side-scrolling platformer is camera-fixed and its canonical viewport still scrolls with the hero: an "off-screen" spawn is off the screen the hero is on, and the seat adds no state. Easing, look-ahead smoothing and dead zones are framing (5.2), so the drawn view may lag the canonical viewport; the canonical one never lags, and nothing visible in the simulation depends on the smoothing.

Lumen's bot sees each seat through that seat's canonical viewport, replacing the single 960 × 540 viewport in eng 7.7. A later split-screen mode needs nothing new, since each seat already has its own rig.

### 5.5 The pointer in 3D

The Pad carries a pointer position in world units (1.5), so the host turns a screen tap into world coordinates before writing it. In 2D that's a mapping through the framing. In 3D the host casts a ray from the render camera with `query` and writes the hit point. Either way the tape records the world position, so render-side smoothing can't change a replay. In v1 the pointer is two coordinates in the control's plane (x and z on the ground for placing, x and y in a side view), not a full 3D point.

### 5.6 Tests

- A `char3d` game with a follow camera: a tape replays to identical hashes on every target, and changing any framing field (distance, field of view, easing) leaves every state hash unchanged.
- Changing the camera kind or the rig's turn rate changes `simHash`.
- For every camera-fixed combination in 5.3, the rig adds no bytes to the snapshot.
- Every camera kind in engine-flexibility.md section 2.1, and each kind added to the registry later, gets a classification at load from its yaw source, and a recipe with an unclassified kind fails validation.
- A side-scrolling `plat2d` game: the canonical viewport follows the hero, an "off-screen" spawn lands outside the viewport around the hero's current position on every seed, and snapshot and restore mid-level gives the same hashes with no rig bytes in the snapshot.
- A two-seat split-screen game with one `topDown` seat and one `orbit` seat: the first is camera-fixed and the second camera-relative, and changing the screen rectangles leaves every state hash unchanged.
- A two-seat 3D game where each seat turns its camera differently: each seat's controls move its own thing relative to its own rig.
- The import-boundary test from A10 stays: no simulation or review code reads render camera state.

---

## 6. What this changes in other documents

This spec doesn't edit them. These are the rows the build-plan rewrite (H1) should carry. Status 2026-12-24: applied in build-plan.md (sections 2 to 5) and the engineering design's open table (eng-doc section 14); the table stays as the record.

| Where | Change |
|---|---|
| build-plan §3.4 | `pad_ptr()` becomes `seat_capacity()`, `pads_ptr()` and `seat_event()`; `trace` takes v1 tapes; `query` adds the ray (section 4.2) |
| build-plan §3.3 | Camera rig fields join the sim projection, framing stays in look, the pivot is derived; add `tape_hash` |
| A9 | Pointer fields are i32 in 1/256 of a unit; levels bounded at 4,096 units (1.5) |
| A10, O10 | Replaced by section 5 |
| B6, eng 4.3 and 4.4 | Thickness and speed cap restated in units and per substep, substeps for every continuous mode, speed clamp and terminal fall speed (1.4) |
| B8, D13 | Mode list, classes, order, pair table and same-mode resolution by spawn key (section 2); `rigid` and `rope` in the pilot (section 3) |
| Catalogue and registry (SCH-1, SCH-9, CON-1) | A quantity tag on every numeric stop, with the plausible ranges in 1.6, and the item 4 check that every catalogue stop lies inside its tag's range |
| eng R10, Q3, 7.7 | Canonical viewport in units and per seat (1.3, 5.4) |
| eng 1.4, Q8 | Rapier deferred with the revisit triggers in 3.4 |
| SIM-5a, SIM-5b, SIM-7, LUM-14, SCH-1, SCH-9 | The tests in 1.6 (item 3 in SIM-5a, items 1 and 2 in SIM-5b, the Lumen half in LUM-14, item 4 in SCH-1 and SCH-9), 2.9, 3.5, 4.7 and 5.6 |

---

## 7. Open decisions

Proposed defaults agents build against until Naib decides:

1. **Pixels per unit and the 2D viewport.** 48 pixels per unit by default, so the canonical viewport is 20 × 11.25 units (1.3).
2. **Restated stops.** The rounded values in 1.4, until the catalogue is rewritten in units.
3. **Thickness, speed cap and terminal fall.** Minimum collider thickness 0.25 units, 15 units/s per substep, up to 4 substeps for every continuous mode (a hard cap of 60 units/s), and a default terminal fall speed of 30 units/s (1.4). The clamp is per axis (1.4).
4. **Level bound.** 4,096 units on each axis (1.5).
5. **Conversion test tolerances.** 1% for lengths and speeds in the top-down pair, 2% for the side-view jump, and E10's ε against the pixel prototype at 1/48 unit (1.6).
6. **Contact tolerance.** 0.01 units for `block` and `push` pairs (2.4).
7. **Choosing a collision response.** A `collide` keyed collection on the body, `{ id, with, response }`, limited to the responses in 2.5 (2.5; things-and-players.md section 7.1).
8. **Rigid body cap.** 64 per space (3.2).
9. **Rapier trigger.** Revisit if rotating rigid bodies exceed 5% of the "not yet" share in the open-ended eval (3.4).
10. **Seats.** At most 8 in the ABI and 4 players per pilot game (4.1).
11. **CPU seats and takeover.** A join's `arg` is the seat's controller (0 `pad`, 1 `cpu`), checked against the recipe's `by`; an `"either"` seat that leaves switches to `cpu` automatically in the leave step (4.3). What a leave means for the outcome isn't decided here: it follows things-and-players.md 5.5 and 6.3.
12. **3D canonical field of view.** 50 degrees (5.4).
13. **Quantity tag ranges.** The plausible ranges in units for `size`, `reach`, `extent`, `speed`, `launch` and `accel` (1.6).
14. **Same-mode resolution.** One resolve pass per substep, equal masses for `push`, and no carrying between bodies of the same mode (2.4).
15. **Empty camera target.** The pivot falls back to the seat's hero spawn anchor (5.4).
16. **Body shapes.** `r`, `shape: "cell"` and `sensor`, a body with no shape blocking nothing, and what blocks paths and sight (2.1, 2.5; engine-flexibility.md section 13 item 14).
17. **`grid` against continuous bodies.** Cell coverage by more than the contact tolerance, the continuous side resolving mixed pairs, and a push moving a `grid` body one cell or not at all (2.4).
18. **The `choice` seat event.** The kind, its `arg` layout, four choices per seat per step with `ChoiceQueueFull`, and non-decreasing tape steps (4.2, 4.4; ui-and-brand.md section 2.5).
19. **Water drag unit.** u32 in 1/65,536 per second (2.6; world-packs.md section 2.4).

Proposed elsewhere:

20. **Deleting one child's inputs from a shared tape.** Proposed (pending Naib) in live-play.md section 8.4: the deleted child's seat stream and any combined tape that includes them are deleted, and the other family keeps its own seat stream and result, which is no longer replayed as a full session.
21. **Finishability per player** in multi-player games: proposed in lumen-composed.md section 9.1.

Added with the contact events (proposed here):

22. **`hit` and `crushed` as registered events.** A blocked Projectile raises `hit` instead of `touch`, and a pinned body raises `crushed`, both once per contact (2.4; rules.md section 4.2).
23. **`sticky` on `ballistic` bodies.** A sticky Projectile stops where it raised `hit` and becomes a Kinematic fixture from the next step (2.5).

Contracts in this spec that an ADR can still reverse during Phase 0: the world unit and axes (1.1, 1.2), the mode order (2.3), the proxy rule, same-mode resolution and pair table (2.4, 2.5), substeps and the speed clamp (1.4), the mode and space table (2.6), in-house `rigid` and `rope` with Rapier deferred (3.1, 3.4), the seat ABI and tape format (4.2 to 4.4), and the O10 resolution with its camera classification and derived pivot (5.1 to 5.4).

To measure in Phase 0 or the unit that builds it: `rigid` step cost at 64 boxes on tier 2 and tier 3 (3.2), Moon Tower and Sky Crane review cost (3.2), tape size per minute for one to four seats (4.4), and the step cost of 2 and 4 substeps (1.4).
