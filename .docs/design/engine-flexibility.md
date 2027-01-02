# Any game from a sentence: how the engine stays open-ended

Written 2026-12-24. This document reviews what the engine and its plan can do today, and sets out how the engine supports the range of games young children will ask for: many mechanic types, styles and gameplay variations, together with art made on demand for backgrounds, effects and characters. It builds on [engine.md](engine.md), [model-language.md](model-language.md), [mechanics-as-code.md](mechanics-as-code.md), [game-taxonomy.md](game-taxonomy.md) and the formats in [build-plan.md](build-plan.md) section 3. Where this document disagrees with build-plan.md, the change is listed in section 12 so it can go through an ADR.

**Status, 2026-12-24.** The decisions in section 13 are Naib's. The detail they need is specified in `spec/`, and where this document and a spec differ, the spec is the later and more precise statement, The edits section 14 listed for other owners (lengths in units in rules.md section 2.1, things-and-players.md section 9.1 and lumen-composed.md, the `deadline` match for Ember Hill in lumen-composed.md sections 7.2 and 8.2, and the readings of `touch`, `in-state` and `choice`) have been applied in those specs, so no exception remains.

| Spec | What it settles |
|---|---|
| [spec/rules.md](spec/rules.md) | conditions as typed trees with a text form, rule order, the cascade within a step, outcome claims, tombstones, cost, population, safety lints over blocks, games without a goal |
| [spec/things-and-players.md](spec/things-and-players.md) | templates and instances, stat owners, selectors, players, teams and outcomes, ids and ranks, layout provenance and anchors |
| [spec/kernel-contracts.md](spec/kernel-contracts.md) | one world unit for 2D and 3D, collision between physics modes, `rigid` and `rope`, seats in the ABI and tapes, cameras |
| [spec/modules-and-blocks.md](spec/modules-and-blocks.md) | how modules bind to blocks, where they run in the step, probes |
| [spec/lumen-composed.md](spec/lumen-composed.md) | the effect graph, the checkable subset, traps, fact providers, parity, several seats |
| [spec/releases-and-turns.md](spec/releases-and-turns.md) | releases R0 to R2, request classes, version 1 and version 2 of a new game, what runs after commit, the latency budget |
| [spec/art-pipeline.md](spec/art-pipeline.md) | the image lane |
| [spec/live-play.md](spec/live-play.md) | friendships across families, ghost runs, live sessions, the hosting ADR outline |
| [spec/world-packs.md](spec/world-packs.md) | the pack format, pins, hashes, collision and 3D budgets |
| [spec/ui-and-brand.md](spec/ui-and-brand.md) | widgets as overlays, studio cards, acceptance scripts per family, naming |

Recipe examples in this document are written the way the model writes a draft: selectors and conditions in the text form of rules.md section 2.2, which the schema parses into stored trees, and with the ids and ranks the schema generates left out (things-and-players.md section 7.2). Lengths are world units (kernel-contracts.md section 1). Kid-facing lines are spoken by the builder, the role older docs call Boo; ui-and-brand.md section 6 proposes the name Hatch, pending Naib.

## Contents

1. Summary
2. What exists today
3. What the twenty demo games needed
4. Where the plan is too narrow
5. The architecture: generic blocks, not genre systems
6. How a game is written down
7. The model's side: from an open-ended sentence to a game
8. Art on demand
9. Lumen for composed games
10. One platform for 2D and 3D
11. Multiplayer
12. Changes to the build plan
13. Decisions
14. Edits needed in other documents

Appendix A. Ember Hill, ported in full

---

## 1. Summary

**The prototypes show the engine can host a wide range of mechanics, but each one was written by hand.** The twenty demo games cover twelve of the sixteen families in game-taxonomy.md; catch and dodge, grow and care, board and cards, and sandbox have no game in this set. The 3D core has ten physics modes and eight camera kinds behind one interface. But every game is a hand-written module of 80 to 1,200 lines, and nothing in the prototypes turns a recipe into a game. The demos are evidence about the kernel, not about what the model can produce.

**The plan's data vocabulary is much smaller than what the demos used.** The pilot recipe has three physics modes, four goals, two templates, one space type and no notion of rounds, waves, rooms, shops, screens or a HUD. Under that plan, most of the demo games could only be made by the model writing mechanic modules, and the module budget is eight per game. Open-ended requests would push almost every turn onto the most expensive and least checkable path.

**The fix is a small set of generic blocks over a growing vocabulary.** Every game is written with the same eleven block types: things, stats, rules, behaviours, states, schedules, spawners, slots, graphs, controls and a view. The blocks refer to registered atoms (events, conditions, actions, behaviours, queries, widgets, control schemes). New capability arrives as new atoms, never as new fields, so no genre needs a special case and the model's interface stays stable. Unseen mechanics are new combinations of blocks first, modules second. Under this design, Ember Hill, Rooftop Beat, the Night Library and Pillow Fight all use the same block types, and Appendix A writes Ember Hill out in full.

**Generated art is in the pilot, kept off the simulation's path** (decided). Generated images are allowed for backdrops, props and particle sprites in R0 and R1, and textures join in R2 (Proposed (pending Naib), releases-and-turns.md section 1.6 and art-pipeline.md 11.3's `[art] kinds`). They're always style-locked and checked automatically before any device shows them. A game is playable with library art first, and the generated art swaps in when it's ready. art-pipeline.md specifies the lane.

**2D and 3D are one platform, and multiplayer is online** (decided). Dimension follows from the space, physics modes and camera a game uses, so a kid can turn a 2D game into a 3D one by asking. Live play follows Rally's Cloudflare Durable Objects design, with input relay and rollback on top of the engine's determinism, between children whose grown-ups have approved the friendship (live-play.md).

**The acceptance test for flexibility is concrete.** Each of the twenty demo games is re-expressed as a recipe built only from the generic blocks, and has to reach parity with the hand-written version: the same claim class or better and the same bot outcome (lumen-composed.md section 8.1), which means the planner bot wins seeds 1 to 8, doing nothing loses, and the round length is within 20% of the demo's. A set of open-ended kid prompts measures how often a turn lands on data, on a module, or on "not yet".

---

## 2. What exists today

### 2.1 The prototype code

Two small cores and twenty games live in `.scratchpad/options/`.

**The 3D core** (`d3-spike/core.js`, 491 lines) is a JavaScript model of the planned Rust core. It has:

- vectors, quaternions and transforms with three components, so 2D games use z = 0;
- a world of plain-data entities with components, an event list and a seeded random stream kept in state;
- a fixed 60 Hz step that runs the game's rules, then every physics mode the world uses;
- ten physics modes chosen per body: `plane2d`, `roll`, `character3d` (any gravity field, including a small planet), `flight`, `swim`, `vehicle`, `rigid` (stacking boxes), `rope`, `ballistic` and `flow` (bodies riding a path graph with switchable junctions);
- a heightfield terrain, box solids with moving tops and springs, and round colliders;
- eight camera kinds as data: `follow`, `topDown`, `orbit`, `chase`, `firstPerson`, `iso`, `rail` and `fixed`, plus split screen;
- a render boundary: a frame is a camera and a list of items `{ id, kind, p, q, s, v }`, which `app.js` turns into three.js objects;
- a Lumen registry keyed by goal and physics mode, and a `botRun` sampler.

**The 2D core** (`g2-games/core.js`, 130 lines) is a contract and helpers only: seeded random streams, a six-button pad with edge flags, a headless runner, and drawing helpers for faces, limbs, labels and pills. It has no physics. Each 2D game implements its own movement, collision, pathfinding and drawing.

**The game contract** is the same in both: `make(seed)`, `step(state, input)`, `bot(state)`, a draw or frame function, a HUD, an end banner, card copy, and a `lumen(seed)` check that reports `proved`, `sampled`, `refuted` or `unknown`. That contract is the right seam, and the planned Rust ABI keeps it.

**The games** are hand-written:

| Set | Games | Size |
|---|---|---|
| Y mechanics, 2D | Day and Night, Storm Kite, Egg Garden, Moon Tower, Ice Push | 962 lines together |
| G2, 2D | Dune Loop, Ember Hill, The Night Library, Rooftop Beat, Pillow Fight | 738 to 1,187 lines each, 4,549 together |
| D3, 3D | Runner, Marble, Planet, Glider, Pond, Toy Kart Race, Sky Crane, Volcano Temple, Snowball Fort, Lantern Canal | 83 to 401 lines each, plus the shared 1,617-line view in `app.js` |

What this shows: one small kernel interface can host platforming, flight, swimming, vehicles, stacking, ropes, projectiles and path flow, with deterministic steps and a bot that wins on every seed. What it doesn't show: that a model can produce these games from data. Every rule in them is JavaScript written for that game.

### 2.2 The plan

This is the plan as it stood before the 2026-12-24 decisions, kept for the record. build-plan.md has since been rewritten around the blocks (its sections 1 to 3), so the recipe fields, the mode list and the module header below are superseded.

The build plan (section 3) and the Rust walkthrough describe the production engine:

- A **recipe** is typed JSON from a closed schema: `dims`, `look`, `camera`, `gravity`, `spaces`, `prototypes`, `entities`, `modules`, `mechanics`, `goal` and `text`.
- **Ops** (`set`, `add`, `remove`, `module`) edit it, and every turn's ops become one version.
- **Physics mode is per prototype** (D13). The pilot ships `plat2d`, `free2d` and `grid`; the crate plan adds `forces`, `char3d`, `rapier2d` and `rapier3d`.
- **`gh-mechanics`** holds the built-in vocabulary: spawners, timers, state machines, patrol and chase, pathfinding, line of sight, scoring, win and lose.
- **Mechanic modules** are a typed TypeScript subset compiled to the engine's bytecode (D3), with declared state, reads and writes, movement through commands only, fuel, and probes. The cap is eight modules per game.
- **Kits** (engine.md 13.1) give every addition one shape: parameters with kid-safe ranges and labels, declared capabilities, a body, checks and a review record.
- **Lumen** picks its checker by goal and physics mode, with sampled play as the fallback.
- **Art** has three levels: parts, shapes and generated images. D15 removes generated images, draw modules, shaders and effect modules from the pilot.
- **The pilot vocabulary** (O7): templates platformer and catch; modes `plat2d`, `free2d` and `grid`; goals `reach`, `collect`, `catch` and `solve`.

The plan's principles hold up well: data first, one contract, determinism, inputs as actions, semantic events, looks separate from rules, kits with declared capabilities, and modules for what data can't express. The gaps are in coverage, not in principle.

---

## 3. What the twenty demo games needed

This table lists the pieces each demo relies on, named as kernel or system pieces rather than as the game's own code. It's the clearest evidence of what an open-ended vocabulary needs.

| Game | Family | Physics and space | Systems it needs | Structure |
|---|---|---|---|---|
| Day and Night | Jump and run | platformer, side view | switch that toggles a world state, collectibles, door | one level |
| Storm Kite | Fly and float | forces, auto-scroll | spawner along a lane, shield every N pickups, hazards | endless to a distance |
| Egg Garden | Sneak and escape | top-down free | line of sight, hiding zones, patrol and chase states | one map |
| Moon Tower | Build and stack | rigid boxes | placement, wind, height goal, stability | one screen |
| Ice Push | Puzzle | grid, slide until blocked | push rules, solver search | levels |
| Dune Loop | Race | top-down vehicle, drift | laps, rivals on racing lines, boost charge, items, slipstream, shortcuts, ghost lap | three laps, medals |
| Ember Hill | Defend | grid, flow field | placement with cost, towers with range and cooldown, enemy kinds with counters, economy with interest, waves, boss | eight waves |
| The Night Library | Story and puzzle | side view, rooms | inventory, combining items, codes, light puzzle, branching endings, candle timer | four rooms, four endings |
| Rooftop Beat | Music | lanes | chart on a beat clock, holds and chords, call and response, meter, combo | seven sections |
| Pillow Fight | Sports and party | side view, arena | charge throws, catch timing, power-ups, court hazards, CPU personalities, two players | best of five rounds |
| Runner, Marble, Planet, Glider, Pond | Five families | plane, roll, char3d, flight, swim | collectibles, timers, updrafts, buoyancy | one course each |
| Toy Kart Race | Race | vehicle | wind-up resource, keys, marbles crossing the track, split screen | laps |
| Sky Crane | Build and stack | rope, rigid | timed docks, rising wind, perfect-drop streaks | three airships |
| Volcano Temple | Puzzle and explore | char3d, iso | push blocks, plates, doors, fire jets on a timer, raft, steam vent, hearts and checkpoints | three rooms |
| Snowball Fort | Blast and battle | char3d, ballistic, first person | ammo and refill, breakable walls, peek-and-throw timing, escalation | sunrise timer |
| Lantern Canal | Sort | flow | gates, lock, lift bridge, wave plan, chains, mix-ups as lives | five waves |

Pieces that recur across games and are not in the plan's vocabulary:

- **Game structure:** waves, rounds, laps, sections, rooms and levels; between-round breaks; checkpoints; stars and medals; unlocks introduced one at a time; endings.
- **Economy:** coins, costs, interest, refunds, upgrades with levels.
- **Inventory:** carried items, combining two into one, keys and codes.
- **Combat and health:** hearts, damage with types and counters (armour, flying, splitting), stun, shields, power-ups.
- **Time-based play:** a beat clock and note charts, timed hazards on a schedule, charge and release, combo windows.
- **AI:** racing lines, wave directors, personalities with habits, peek-and-throw states.
- **Players:** two on one device, split screen, CPU opponents.
- **Screens:** choice panels, code locks, a bag, end cards with tips.
- **HUD:** counters, meters, lap and wave labels, next-item previews. Tool bars are interactive, so they're `palette` overlays drawn by the host, with the other screens above (ui-and-brand.md sections 2.1 and 2.2).

None of these needs new physics. They need generic structure the recipe can name: stats, schedules, slots, graphs, states and per-player controls.

---

## 4. Where the plan is too narrow

**4.1 The pilot vocabulary covers about three of the twenty demos.** With `plat2d`, `free2d` and `grid` and the goals `reach`, `collect`, `catch` and `solve`, the recipe can express Day and Night, Egg Garden and Ice Push, with Ice Push's slide rule as a module. The others need modes, goals or systems outside the allowlist. O7 keeps enums at full size and rejects values outside the pilot, which is the right mechanism; the allowlist is what needs to grow.

**4.2 The recipe has no game structure.** There is no field for rounds, waves, levels, rooms, a between-round shop, a title or end screen, checkpoints, stars or unlocks. A defend game, a race, a party game and a multi-room puzzle all depend on these, and modules can't add them cleanly, because structure decides what Lumen checks (one wave or eight) and what the kid sees between rounds.

**4.3 Screen-led play has no home.** Story, quiz, rhythm and parts of puzzle play are driven by panels, choices and lanes rather than bodies in space. The plan's recipe has `spaces` and `entities` only. Modules can't create UI, because text is limited to checked `say` keys (correctly), and the HUD is not in the frame list at all.

**4.4 Modules would carry too much.** With the pilot vocabulary, nearly every request beyond a platformer or a catch game turns into module code. That costs a model call with retries, type checks, probes, fuel measurement and a weaker Lumen verdict (evidence rather than proof). The cap of eight modules per game would be reached by an ordinary defend or race game. Modules are the right escape hatch; they shouldn't be the main road.

**4.5 Lumen's checks are per single goal.** `registerCheck(goal, mode)` gives one checker per pair. Kids mash ideas together ("a race where you solve puzzles to open the gates"), so a game often has a primary goal with sub-goals and gates. The verdict needs to compose: every gate is solvable, the race is winnable after the gates, and the time limit still allows both.

**4.6 Generated art is out of the pilot (D15).** Without it, a kid who asks for "a candy castle in space with jelly rain" gets library scenery with tinted colours and a particle preset. That will often be fine, but it caps the part of the product kids notice first. Decision 1 in section 13 replaces D15.

**4.7 Camera kinds and modes have drifted.** The plan lists five camera kinds and seven modes; the prototype has eight cameras and ten modes, including `vehicle`, `rope`, `ballistic` and `flow`, which aren't in the crate plan. Several of the prototype's modes would be covered by Rapier in the plan, but `vehicle` (arcade handling, not a simulated car) and `flow` (path graphs) are their own things. kernel-contracts.md section 2.1 now fixes the mode list.

---

## 5. The architecture: generic blocks, not genre systems

Naib's rule for the interface (2026-12-24): the fields the model writes should be generic enough that a new kind of game never needs a new special case. That rules out a library of named genre systems ("tower", "shop", "rhythm chart", "pet"), because each one would bring its own fields and the schema would grow with every genre kids invent. Instead the engine exposes a small number of generic blocks, every game is built from them, and genres exist only as examples and presets.

The test for the design: Ember Hill, Rooftop Beat, The Night Library and Pillow Fight are four very different games, and all four should be written with the same eleven block types and no field that only one of them uses.

### 5.1 The layers

```
5  Look        worlds, finishes, characters and parts, shapes, scenery graphs, effects, sound,
               generated images                                     (never changes the simulation)
4  Modules     model-written logic for what the blocks can't express (typed TS subset, fuel, probes)
3  Blocks      eleven generic block types, configured by data (section 5.3)
2  Vocabulary  the registered atoms the blocks refer to: events, conditions, actions, behaviours,
               queries, widgets, input schemes, physics modes (section 5.4)
1  Kernel      world, step phases, per-body physics modes, collision and queries, pathfinding and
               flow fields, clocks, random streams, events, snapshots, tapes, hashes
```

The schema has a fixed set of block types (layer 3). What grows over time is the vocabulary (layer 2): a new action, query, behaviour or widget is one registry entry, with its parameters, ranges, labels, cost and what Lumen can compute about it. Adding one never adds a field to the recipe, so recipes, ops, the `.d.ts` index and the model's habits stay stable as the engine grows.

### 5.2 The kernel

The kernel is what the Rust core owns and what no recipe can change:

- **Physics modes, per body**, as kernel-contracts.md section 2.1 lists them: `none`, `path` (the prototype's `flow`: bodies riding a path graph with switchable junctions), `grid`, `plat2d`, `free2d`, `char3d`, `vehicle` (arcade handling, from the prototype), `forces` (flight and swimming), `rigid` (in-house box stacking), `rope` and `ballistic`. `roll` and `plane2d` from the spike become settings of `forces` and `plat2d`. `rapier2d` and `rapier3d` stay in the enum but are deferred (kernel-contracts.md section 3.4). Each pair of modes has a declared collision response (kernel-contracts.md section 2.5).
- **Spaces:** tile grids, free areas, path graphs, heightfields, lanes, rooms connected by doors, boards with cells, and planets. Every space has three coordinates (section 10), and kernel-contracts.md section 2.6 says which modes work in which spaces.
- **One world unit.** Every length is in world units, and 1 unit is the default tile edge, about a metre at character scale. Pixels per unit is a look setting (kernel-contracts.md section 1).
- **Queries:** rays, overlaps, nearest by tag, line of sight, path and flow-field distance, reachability on a grid, cells in range.
- **Clocks:** the 60 Hz step plus clocks a game declares (a beat clock with bpm and offset, a day clock, a turn counter). Clocks count integer steps, so they stay deterministic.
- **Events:** semantic and registered, with payloads limited to numbers, ids and enums.

### 5.3 The eleven blocks

Every block sits in its own top-level keyed collection (`things`, `rules` and so on), carries an `id`, and refers to other blocks by `Ref` fields and to vocabulary atoms by name; the block kind comes from the collection, so there is no `kind` field (build-plan.md section 3.1 has the typed shapes). Elements of keyed collections have ids. Top-level blocks, states inside a States block, graph nodes, teams, `choose` options and `place` palette entries take ids the model writes, because rules name them; other nested elements may leave the id out, and the schema generates it deterministically (things-and-players.md section 7.2), and elements that run in order have a schema-assigned `rank`. Value sets, fixed tuples and the positional lists inside opaque values (condition trees, for example) have no ids (things-and-players.md section 7.1). Numbers carry a domain (stops or a range) and a kid-facing label, as now.

| Block | What it is | Covers, in the demos |
|---|---|---|
| **Thing** | a template: tags, a body (physics mode and shape), a look, stat overrides, behaviours, and capacity overrides for the containers it holds. `count` says whether it has one named instance, one per seat, or any number made by spawners (things-and-players.md section 2) | the hero, beetles, towers, karts, notes, books, pillows, boats |
| **Stat** | a named number with an owner kind (the game, each player, each team, or each instance of a thing or a tag), with min, max, start, change per second, and events at zero, at max and on change. Templates can override start, min and max (things-and-players.md section 3) | hearts, coins, ammo, wind-up spring, the street meter, hunger, score, combo, fuel, a candle that burns down, a timer |
| **Rule** | `when` an event, `if` a condition, `do` an ordered list of actions, with an optional phase and priority (rules.md section 3) | everything that reacts: collect a gem, hit a wrong note, pay for a tower, a beetle reaching the spring |
| **Behaviour** | a named movement or decision atom with parameters, attached to a thing or a state; several combine by weight or by rank order | patrol, chase, flee, follow a flow field, follow a racing line, aim and throw, peek, keep distance, wander |
| **States** | a small state machine on the game, a thing or a tag: an array of states, each with its own behaviours and rules, and transitions on events or conditions | the owl's sleep, chase and bored states; a sprite that peeks then throws; a CPU opponent's habits; the build, wave and break phases of a defend game |
| **Schedule** | rows on a clock (time, beat or turn), each raising an event or spawning things, with repeat, per-row stat overrides and variation by seed (rules.md section 8) | waves, a rhythm chart, fire jets on a timer, airships docking, turn order, a day cycle |
| **Spawner** | what to make (a thing or a weighted list), where (an anchor the space declares), when (at the start, on a rate, a schedule or a rule), and limits | falling stars, beetle waves, marbles crossing the track, boats on the canal |
| **Slots** | a container kind with an owner kind (the game, each player, each team, or each instance of a thing or a tag), each container holding up to N things with tag filters, plus combine rules (two things in, one out) (spec/slots-and-graphs.md section 2) | an inventory and the bag, a tower's cell, the canal stalls, carried snowballs, a stack, seats in a kart |
| **Graph** | nodes and edges with conditions, owned by the game, a player, a team or an instance; story state for scenes, rooms, dialogue, unlocks and endings (spec/slots-and-graphs.md section 4). Physics path networks and canal channels aren't graphs: bodies that ride them use a `path` space or declared path lines (kernel-contracts.md section 2.6) | the library's rooms and endings, dialogue choices, the temple's rooms, which canal stalls a boat has visited, new ideas unlocking one wave at a time |
| **Control** | an input scheme per seat (`player: "each"` or one seat) and what each action does: move a thing, move a cursor, place from a palette, choose from options, enter a code, use a bag, play a lane, steer, aim | character play, tower placing, the four chimney pots, the code lock |
| **View** | camera, decorative HUD widgets bound to stats and slots (`hud`), interactive widgets that present a Control (`overlays`), screen panels bound to graph nodes or conditions (`panels`), and the end card (ui-and-brand.md section 2.3). It may use `viewer`, the seat a device draws for, and nothing in it changes the simulation except the camera rig of a camera-relative seat (kernel-contracts.md section 5) | lap and wave labels, hearts, the tool bar, the next-boat chip, choice panels, end banners with tips |

Two top-level sections sit beside the blocks, both **Proposed (pending Naib)** in things-and-players.md: `players` (seats, teams and the outcome model, section 5 there) and `events` (the game-defined events that rules emit, section 7.4 there).

Goals are rules too: a rule whose action is `win`, `lose` or `end`. `win` and `lose` take a `who` selector, and each records an outcome claim that is resolved once per step after the cascade (rules.md section 4.5, things-and-players.md section 6). A game with three gates and a race is a set of rules, so composite goals need no special type. Lumen derives what to check from the rules (section 9).

Presets are named, saved bundles of blocks: "tower", "shop between rounds", "rhythm lane", "pet needs". They live in the catalogue as examples the model copies and edits, never as schema. A preset the model changes is still just blocks.

### 5.4 The vocabulary

The blocks refer to atoms from fixed, registered lists. This is where the engine grows. The lists below are the atoms the examples in this document and its specs use; the full pilot list is the registry's job (section 12, item 2). Atoms marked *new* were added on 2026-12-24 for the examples and are **Proposed (pending Naib)**.

| Atom | Examples | Used by |
|---|---|---|
| **Events** | `touch`, `hit` (*new*: a projectile blocked, kernel-contracts.md section 2.4), `crushed` (*new*: a body pinned, B7), `collect`, `hurt`, `defeat`, `stat-zero`, `stat-max`, `stat-changed`, `removed`, `spawned`, `spawn-blocked`, `state-entered`, `state-exited`, `state-timeout`, `slot-full`, `slot-put`, `slot-taken`, `slot-combined`, `place`, `choice`, `input`, `beat`, `schedule-entry`, `schedule-end`, `enter-node`, `leave-node`, `graph-ended`, `timer` (from `every`), `seat-join`, `seat-leave` | rules, states, schedules, module bindings |
| **Conditions** | comparisons and arithmetic; the built-in aggregates `count`, `sum`, `min`, `max` and quantifiers `any`, `all` (rules.md section 2.1); atoms `has-tag`, `in-slot`, `slot-is-full`, `in-range`, `can-see`, `in-state`, `at-node`, `at-ending`, `node-unlocked`, `schedule-done`, `schedule-idle` (*new*: no row of the schedule is still spawning), `path-open` (*new*: a walking path exists between two places on the flow grid), `chance` (seeded) | rules, transitions, graph edges, control and view conditions |
| **Actions** | `change-stat`, `set-stat`, `move-stat` (atomic and conserving, rules.md section 12), `spawn` (with an optional `into` a container), `respawn`, `remove`, `move` (through movement commands), `put-in-slot`, `take-from-slot`, `move-to-slot`, `swap-slots`, `combine`, `set-state`, `go-to-node`, `unlock-node`, `emit`, `say`, `play-effect`, `win`, `lose`, `end` | rules, schedules, graph edges |
| **Behaviours** | `patrol`, `chase`, `flee`, `wander`, `seek`, `follow`, `follow-flow`, `follow-path`, `aim-and-throw`, `keep-distance`, `orbit`, `hide` | things, states |
| **Queries** | sets: `nearest`, `in-radius`, `line-of-sight`, `cells-in-range`, `filter` (*new*: members of a set for which a condition holds, with `self` bound to each), `contents` (a container's held items, in put-in order); numbers: `distance`, `path-length` | selectors, conditions, behaviours |
| **Widgets** | decorative: `counter`, `meter`, `hearts`, `timer`, `label`, `scores`, `preview`, `minimap`, `lanes`; interactive: `choices`, `panel`, `palette`, `code`, `bag` (ui-and-brand.md section 2.2) | views |
| **Control schemes** | `character`, `cursor`, `place`, `choose`, `code` (*new*: a code lock), `bag` (*new*: presents a Slots block), `lanes`, `steer`, `aim`, `watch`; each interactive widget presents exactly one scheme (ui-and-brand.md section 2.3) | controls |
| **Layout generators** | `gen:garden-yard`, `gen:open-field`, `gen:race-track`, `gen:platform-run`, `gen:rooms`; each declares the anchors it makes (things-and-players.md section 8.5). `gen:rooms` makes one room per space and declares an `entry` anchor in it, the arrival point a room node names (spec/slots-and-graphs.md sections 5.6 and 6), beside the seat start points every generator declares | spaces |

The slot and graph atoms in the table (the `slot-*` and node events, `in-slot`, `slot-is-full`, `at-node`, `at-ending`, `node-unlocked`, `contents`, the slot actions, `go-to-node`, `unlock-node` and `spawn`'s `into`) are decided (Naib, 2026-12-25); spec/slots-and-graphs.md sections 3 and 5 define them.

Two scheme parameters are also *new* and **Proposed (pending Naib)**, both used by Appendix A: the `place` scheme's `builds` list, where an entry with `onto` replaces the thing already on the cell (planting on a stone, growing a tower to its next level), and its `refuse` list, conditions evaluated as if the candidate were already placed, with `self` bound to it; and the `choose` scheme's `open` condition and `holds` flag (ui-and-brand.md section 2.6). The `code` and `bag` schemes carry `open` and `holds` too, with the fields ui-and-brand.md section 2.3 lists.

Three readings of existing atoms are also **Proposed (pending Naib)**. The goose walkthrough and Appendix A depend on them, and rules.md sections 4.2 and 8 now carry them as proposals (section 13 items 11, 12 and 15):

- **`touch` is raised once per contact,** in the step two bodies start to overlap, and not again until they have separated and touched again. A spawned instance's first step with contacts counts as a start. The goose's steal and catch need this reading: right after a steal the two still overlap, and a `touch` on every step of overlap would fire `catch` at once (walkthrough-goose.md section 5).
- **`in-state(x, machine, state)` is false when `x`'s template carries no machine with that id.** Validation still rejects a machine id that no possible template of `x` carries. Appendix A's `spray` filters read the `chill` machine for every beetle, and moths carry `chill-air` instead, so they get the intended result from this rule and not from the order in which `&&` evaluates its operands.
- **`choice` takes `control`, `verb` and `option` filters.** ui-and-brand.md section 2.5 has the kernel raise `choice` with the fields `control`, `verb` and `option` (or `item`, and `item` and `with`, by verb), and rules.md section 4.2 now gives `choice` these filters beside `player?`. The trigger is `{ event: "choice", control?: Ref<"control">, verb?, option?, player? }`. A `choose` control's option reaches it this way: the overlay sends `seat_event(seat, kind = choice, arg)` with the option's index, the kernel latches it in the next Input phase and raises `choice` with `verb: select`, and it drops the choice instead when the control's `open` condition is false for that seat. Appendix A's `call*` rules filter on `control` alone, since `call-wave` has one option.

How a thing's body takes up space is also **Proposed (pending Naib)**. kernel-contracts.md section 2.1 used to let mode `none` mean both "no body" and "a solid fixture", with nothing in a recipe saying which. These rules settled it, and kernel-contracts.md sections 2.1 and 2.5 now carry them:

- **Shape.** `r` gives a body a round shape of that radius (a circle in 2D, a sphere in 3D). `shape: "cell"` gives a thing in a tile space a solid that fills exactly the cell it stands on. A body with neither has no shape: it takes no part in collision, raises no contacts and blocks nothing, and it is only a position for anchors, queries and looks.
- **Solid or sensor.** A body with a shape is solid by default and responds as kernel-contracts.md section 2.5's table says for its class: a `none` body with a shape is a Kinematic fixture, and `grid` bodies treat the cells it covers as occupied. `sensor: true` sets its response to `overlap` with every class, so other bodies pass through it and the pair raises contacts only. That includes `grid` bodies: a sensor never occupies a cell, so a walker steps onto the spring's cell and `bite` fires (kernel-contracts.md section 2.4). The 2.5 table now allows `overlap` between Kinematic and Stack, so a sensor works in a space with `rigid` bodies too.
- **What blocks paths and sight.** The flow field that `follow-flow` reads and `path-open` searches treats a cell as blocked when static geometry or a solid body covers it. Sensors, bodies with no shape and `grid` bodies don't block it, so beetles never wall each other in. `line-of-sight` is blocked by static geometry only; no body blocks sight in the pilot.

Every registry entry carries its parameters with domains and labels, a cost in work units (rules.md section 9.1), and the declarations other parts read: `effects` on actions for Lumen's effect graph (lumen-composed.md section 3.3), `skill` on events for the reward lint (rules.md section 10.1), interactive or decorative on widgets, a quantity tag on every numeric stop (kernel-contracts.md section 1.6), a yaw source on camera kinds (kernel-contracts.md section 5.3) and the declared anchors on generators.

An action's target is always a selector, also generic. The full list, with each selector's stored form and cardinality, is things-and-players.md section 4.1: `self`, `other`, `owner`, `instigator`, `player:<n>`, `each-player`, `team:<id>`, `hero` (a player's controlled thing), a thing id, `tag:<name>`, the queries above, and `game`. `tag:<name>` is the text form the model writes; the schema stores `{ "sel": "tag", "tag": "<name>" }`. That one rule replaces most special cases: "every beetle within 3 units of the fern loses 2 health" is `change-stat` with `of: in-radius(self, 3, tag:beetle)`.

### 5.5 How new and unseen mechanics are made

Naib's second rule: the engine should support mechanics nobody has seen, using the blocks it exposes. There are four ways, in the order the model tries them:

1. **A new combination of blocks.** Most new mechanics are combinations. "The goose steals your coins and you have to chase it to get them back" is a `States` block on the goose (wander, then seek the hero, then flee), a rule on `touch` that moves coins from the player's stat to the goose's with `move-stat`, and a rule that gives them back when the hero touches the goose while it flees. No field is new. walkthrough-goose.md traces this game end to end.
2. **New parameters on existing atoms.** "Gravity flips when you ring the bell" is `set-stat` on the game's gravity, which is already a stat.
3. **A module.** Logic that rules can't express, like a running average or a search over a set, is a module (layer 4). A module reads and writes through the same stats, slots, states, events and movement commands as rules, declared as needs and bound to block ids (modules-and-blocks.md section 3), so it plugs into the blocks instead of beside them.
4. **A new vocabulary atom, by us.** When the same module turns up in many games, or a request needs a kernel capability (a new physics mode, a new query), engineers add an atom to the registry. Existing recipes don't change.

What can't be made this way: anything that needs a new kernel capability (online voice chat, a new physics solver, drawing outside the look layer). Those go on the missing list.

### 5.6 Modules

Modules stay as D3 decided: a typed TypeScript subset compiled to the engine's bytecode, with declared state, movement through commands, fuel and probes. Under the block design (modules-and-blocks.md):

- A module entry in the recipe's `modules` collection is attached to an owner kind (a thing, a tag or the game) and binds each need its source declares to a block id.
- A module can be a behaviour entry in a state's list, steering like a behaviour atom.
- Rules reach a module only through events it binds, handled in a fixed module pass in the Rules phase. No rule action calls a module.
- Probes run on the current game, once with the module and once with it removed.

Its parameters appear as stats and labels like everything else. The cap of eight per game stays as a budget; the eval in section 7.5 measures how many games need any.

### 5.7 Look

The look never changes the simulation. Visual size and hitbox are separate numbers, effects draw from their own random stream, and a test checks that swapping any look leaves the state hash unchanged. A world sets the palette, light, weather, cast and places; a finish sets how everything is drawn; characters are built from parts and rigged; shapes cover missing parts; scenery graphs and effect graphs give backgrounds and weather; sound cues are data and can follow the beat clock; generated images are covered in section 8. The app around the game is the neutral Wishbox platform, and its chrome never takes a game's style (decision 7, ui-and-brand.md section 5).

---

## 6. How a game is written down

Ember Hill is 971 lines of JavaScript today. Appendix A writes all of it with the generic blocks: the eight waves as rows of a `Schedule`, each beetle kind as a template with stat overrides, the slope's anchors declared by its layout generator, tower levels, the economy and the placement rules. It's the fixture that M10 asks for, and it contains no named atom that hides game content. The spec lines it needs are now in rules.md and kernel-contracts.md; it compiles once the registry entries (SCH-9), the schema's `cell` field on tile spaces (SCH-1) and the fixture's stored `resolved` under layout `version: "0"` exist, as Appendix A's precondition list says (things-and-players.md section 8.1, build-plan.md SCH-10). An excerpt shows the shape:

```ts
// excerpt; the complete recipe is Appendix A
stats: [
    { id: "hearts", on: { kind: "game" }, start: 10, min: 0, max: 10, label: "hearts" },
    { id: "hp", on: { kind: "tag", tag: "beetle" }, start: 5, min: 0 },
],
things: [
    { id: "shell", tags: ["beetle", "walker", "armour"], body: { mode: "grid", r: 0.15, speed: 1.27 },
      look: { character: "shell-beetle" },
      stats: [{ stat: "hp", start: 12 }, { stat: "bounty", start: 3 }, { stat: "bite", start: 2 }] },
],
schedules: [{ id: "waves", clock: { kind: "turn", on: "wave-start" }, vary: "seed",
    rows: [
        { at: 3, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "ember", count: [4, 6], gap: [0.92, 1.2], stats: [{ stat: "hp", start: 8 }] },
            { make: "shell", count: [2, 4], gap: [0.92, 1.2], stats: [{ stat: "hp", start: 19.2 }] } ] } },
    ] }],
rules: [
    { id: "bite", when: { event: "touch", a: "tag:beetle", b: "spring" },
      do: [{ act: "change-stat", stat: "hearts", by: "-1 * bite" }, { act: "remove", target: "self" }] },
    { id: "win", when: { becomes: "schedule-done(waves) && count(tag:beetle) == 0" },
      do: [{ act: "win" }] },
],
```

`bite` removes `self`, the beetle, because `self` is the party that matched `a` whichever way round the collision pass reported the pair (rules.md section 4.2). `win` uses `becomes`, so it fires on the step the last row has spawned everything and the last beetle is gone, in either order (rules.md section 4.4). "More beetles in wave 3" is a `set` on that bag entry's `count`, and "a beetle that splits" is a template and a rule on its `stat-zero`, as the clump in Appendix A shows.

Rooftop Beat uses the same block types differently: a `Schedule` on a beat clock is the chart, a `Control` with the `lanes` scheme plays it, a `Stat` is the street meter with rules on `stat-zero` (lose) and on thresholds (windows light up, which is a look change), and a `Graph` holds the seven sections. The Night Library is a `Graph` of rooms and endings, `Slots` for the bag with combine rules, a `Stat` for the candle, and rules for the code locks. Pillow Fight is a `players` section with two seats, one `Control` with `player: "each"`, player `Stat` blocks for points and rounds, a `States` block for each CPU opponent's habits, and a `Graph` for the rotating courts.

A mashup is the same kind of document. "A race where you solve puzzles to open the gates, and it rains marshmallows" is a vehicle race, three gate things whose `open` rule fires on a puzzle node in the `Graph`, a `rain` effect using a marshmallow look, and win rules that require every gate. No genre has to exist for it.

The model doesn't write coordinates (D16). Layout generators (`gen:open-field`, `gen:race-track`, `gen:platform-run`, `gen:rooms`) produce spaces from a seed and parameters, and the recipe stores the provenance `{ generator, version, seed, params }` beside the resolved output, so an op on the seed or a parameter re-resolves the layout (things-and-players.md section 8). Each generator's registry entry lists the anchors it declares, and every anchor reference is checked after re-resolution. Lumen's `certified()` pattern keeps only seeds the planner finishes. Generators are vocabulary atoms too, so a new one adds no fields.

---

## 7. The model's side: from an open-ended sentence to a game

### 7.1 The turn

releases-and-turns.md sections 2 to 4 set the request classes, their budgets and what runs before and after commit. In outline:

1. **Interpret.** The kid's words, after the safety check, become an intent: facet values (space, control, verbs, physics, goal, pressure, structure, players), the things the kid named (characters, places, objects), must-haves (the cast and what the kid said happens), nice-to-haves ("it rains marshmallows"), and anything they asked to avoid. The builder restates the idea in one line before building, and asks at most one question when two readings would give very different games.
2. **Version 1 for a new game.** A fast model call picks the nearest golden game or preset as a base and sets the kid's cast, look and numbers on it. No tools, no free-form recipe. The kid plays it within the first-playable objective, and the builder says plainly which must-haves are still coming.
3. **Plan.** For version 2 of a new game, or for an edit, the model lists the blocks and atoms it needs and marks each need as covered by a parameter, a preset, a new combination of blocks, a module, an art request or "not yet", mapping every must-have to the needs that deliver it.
4. **Build.** It writes the recipe or ops using the tools in releases-and-turns.md section 2.1 (`schema`, `catalog`, `example`, `spec.get`, `check`, `look`, and `probe` when there's a module), inside the scopes its class may touch. `place` ops with anchors handle layout.
5. **Review.** Lumen's quick review runs before commit (section 9), with the line writer in parallel. Blocking findings go to the deterministic fix search first and back to the model only after that. If the draft still fails, the fallback keeps every must-have it can and the builder names any it couldn't (releases-and-turns.md section 6).
6. **Commit and show.** An edit becomes current at once. Version 2 of a new game is offered at the end of the kid's current round. Library art is on screen at once; generated art swaps in when it's ready (section 8.4).
7. **After commit.** The certificate, the replay of the kid's winning tapes, the tuning search and any art arrival run after commit and never hold it up (section 7.3). There are two exceptions for tuning: version 2 of a new game is tuned before it's committed as offered (releases-and-turns.md section 3.2, step 4), and a `difficulty` request runs the capped tuning search as its handler, before commit (releases-and-turns.md sections 2.1 and 4). The model's first numbers are what the kid plays first, so they come from the catalogue's stops for the age band.

### 7.2 The ladder for open-ended requests

Every request is handled by the cheapest rung that delivers it, and the plan step records which rung was used:

| Rung | Example | Cost |
|---|---|---|
| A parameter | "faster", "more beetles", "make it night" | an op, no model code |
| A preset | "add a shop between waves" | ops that copy a preset's blocks into the game |
| A new combination of blocks | "the owl falls asleep if you're quiet" (a `States` block with a sleep state, and a `Stat` for noise) | ops; the catalogue's examples show common combinations |
| A module | "the goose copies your last three moves" | a module with probes |
| Art | "a castle made of jelly" | an art request (section 8) |
| A reinterpretation | "my dog eats the moon" becomes a dog collecting moon pieces with a big final bite | ops; the builder says what it made |
| Not yet | "talk to my friend with my voice while we play" | the nearest version that exists (preset reactions, live-play.md section 3.6), an honest line from the builder, and an entry on the missing list |

Online play with a friend is not a "not yet" request any more. It's in scope from R1: between devices in one family once LIV-3 to LIV-5 pass, after G4, and with an approved friend in another family once L2 (friends and ghost runs across families) has also run for a while (build-plan.md O27, live-play.md section 2, releases-and-turns.md section 1.6, pending Naib's adoption of the release structure). R0 has ghost runs within the family and no live play. Voice chat needs a capability the kernel and the live layer don't have, so it stays on the missing list.

The reinterpretation rung matters for young children. Many requests describe a feeling or a picture rather than a mechanic ("a super happy game with rainbows"). The model turns these into a standard, finishable mechanic carrying the kid's picture, rather than inventing a mechanic that has no goal. Every game keeps one clear goal and a fair way to lose, because that's what Lumen can check and what makes it a game. The one exception is a sandbox or toy, which the plan step marks with `meta.goal: "none"` only when the request was read as a toy; it gets the look and performance checks and skips the goal checks (rules.md section 11, proposed).

### 7.3 Edits

Later turns are ops, as now. Structural requests ("make it two player", "add a boss", "make it 3D") go through the same ladder under the `structural` class. Every winning tape the kid has made is kept and replayed against the next version after commit (at most the 20 most recent, proposed in releases-and-turns.md section 4). A tape that used to win and now doesn't is a regression finding: the version stays current, because the kid asked for the change, and after the round the builder says what no longer works and offers undo. Replay never blocks the commit.

### 7.4 Keeping the vocabulary learnable

The model's prompt carries a short index generated from the registry. The eleven block types are described once, in full. Each vocabulary atom and preset has a doc comment written for the model and one example. Golden games are the examples the model looks up. As the vocabulary grows, the index grows by a line per atom; the detail stays behind the `schema` and `catalog` tools.

### 7.5 Measuring open-endedness

A set of open-ended kid prompts, drafted by agents and labelled by Naib as O14 describes, runs through the whole pipeline. For each prompt the eval records which rung of the ladder was used, whether the game validated and passed Lumen, how many modules it needed, whether its goals landed in Lumen's checkable subset (the review's `coverage` field, lumen-composed.md section 6), and whether a reviewer agrees it's what the kid asked for. The share of turns that need a module, and the share that land on "not yet", are tracked numbers. The missing list, grouped by what would have covered each request, is the build order for new atoms and presets. The Phase 0 blocks spike runs the first version of this eval on the 20 demo prompts and about 50 open ones (releases-and-turns.md section 7).

---

## 8. Art on demand

art-pipeline.md is the spec for this section; what follows is the outline.

### 8.1 What generated art is for

Generated images cover what parts, shapes and scenery graphs can't: painted backdrops, textures, props with an unusual look and particle sprites (marshmallows, leaves, confetti). Characters stay mainly on parts and rigs, because they have to animate and read clearly at play size; a generated image can still give a character a texture or a costume detail. Covers come from a render of the game itself with our own title lockup, and no image in the pilot may show text, both proposed in art-pipeline.md sections 3.1 and 6.

### 8.2 The pipeline

1. **Request.** The model writes an `ArtRequest` (art-pipeline.md section 3.1): a kind (`backdrop`, `texture`, `prop`, `particle` or `cover`), a short rewritten description, the world and finish to match, the look field it fills, and for a backdrop the layers to cut it into (layered backdrops are out of R0 on cost).
2. **Description check.** The description passes the same text checks as the kid's words. Franchise and celebrity names are replaced with original descriptions (O17).
3. **Style lock.** The request goes to the image model with the style pack for the game's finish and the chosen provider: Nano Banana 3 first, gpt-image-2.6 flare as the fallback (decision 5).
4. **Automated gates before delivery.** The image classifier and OCR run on the raw output and on every final asset, and an image may show no text it wasn't asked for. No person reviews an image before a kid sees it. This replaces the earlier step that put human review here, which contradicted section 8.4.
5. **Cut and match.** The background is removed for props and sprites; backdrops can be split into parallax layers; colours are pulled towards the world's palette; the image is cropped to its bounds and given pivots where it has to move.
6. **Look checks.** Contrast behind the play area, readability of the hero, hazards and goals, size on a phone, and the photosensitivity limit for anything animated. These are the same checks library art passes.
7. **Store and arrive.** Content-addressed in our own storage, cached by a key that includes the normalised request, the world's palette, the finish, the provider, the model and the style pack (art-pipeline.md section 10). Keying by palette rather than world id is Proposed (pending Naib) there, so two worlds with the same palette share images. The image arrives as a server version on look fields only (section 8.4).
8. **Human sampling after delivery.** A person samples delivered images and can recall one from every game that uses it. Proposed for R0: Naib sees every generated image on a daily review page (art-pipeline.md section 8).

### 8.3 Background effects

Background effects are scenery graphs and effect graphs, which already fit section 5.5: parallax drift, weather (rain, snow, petals, marshmallows), light that changes with time or with the game's state (the Rooftop Beat windows lighting up with the meter), glow and ripples. A generated image can be a layer in a scenery graph or the look of a particle, so "jelly rain in a candy castle" is a generated backdrop, a generated jelly sprite and a `rain` effect definition. None of it touches the simulation.

### 8.4 Never waiting on art

A game is playable before any generated art is ready. The first version uses library looks chosen to be close (a castle from parts, a pink sky from the scenery graph, a round sweet particle), and the stage shows a small "painting your castle" note. When the image passes its checks it arrives as a version made by the server: `set` ops on look fields only, queued behind any turn in flight, and applied only if the field still waits for that request (art-pipeline.md section 7). Its `simHash` is the parent's, so the rules aren't reviewed again; only the look review reruns. If generation fails or is blocked, the library version stays and the builder says so plainly.

### 8.5 What's unknown

- Production latency per image, measured directly against each provider from our server region rather than through Replicate, and cost per image against the new cost lines (art-pipeline.md sections 11 and 12).
- How well palette matching and cutting hold up across finishes, especially `toon3d` textures.
- The moderation rate: how often an innocent request produces an image that fails the classifier or OCR, and how the builder explains that.

---

## 9. Lumen for composed games

lumen-composed.md is the spec for this section.

- **Goals come from the rules.** Lumen reads every rule that can claim `win`, `lose` or `end`, normalises it to a goal record, and derives sub-goals from it. Nothing is keyed to goal names or presets, so a game with several conditions at once gets one check per condition and a composite verdict that is the weakest part. The race-with-puzzles game passes only when every gate's puzzle is solvable, the race is winnable after the gates, and the time limit leaves room for both.
- **The effect graph replaces per-atom facts.** Facts about one atom don't compose into facts about a game: in the goose walkthrough, the speed comparison and the "at most 2 apples lost" margin were both wrong once walls, the nest and the other rules were taken into account. Instead, each action atom declares its `effects`, and Lumen builds one graph of who changes which stat, in which direction and by how much.
- **The checkable subset.** Where every write to what a goal reads has a known sign and bound, and the goal is a threshold that more supply can never make false, Lumen computes an upper bound on what's still reachable. It can then refute an impossible goal and find **traps**, states where no win is reachable any more and the round won't end soon, statically where it can and by a trap-seeking bot otherwise. A trap with a witness blocks the version (proposed). Outside the subset the claim is Sampled, or Proved where the search finds a winning tape on every served seed.
- **Fact providers, matched by pattern.** Families that need more than a bound (an exact best score for a beat chart, a path search after each placement, a puzzle's state space) get registry providers matched by the shape of the blocks, never by a preset's name. Every fact is `exact`, `bound` or `hint`, and no claim may rest on a hint.
- **Bots for every control scheme.** The planner gains actions per control scheme: place, choose, enter a code, use a bag, play a lane, steer, aim and throw (lumen-composed.md section 10.1 for the code lock and the bag). Kits that change movement declare moves the planner can use, as modules already do.
- **Doing nothing must lose**, for every recipe with a goal, and per seat in games with several sides, except survive goals and sandbox games (rules.md section 11).
- **Several seats.** Per-side finishability, a static symmetry check, and sampled win shares over swapped seats (lumen-composed.md section 9).
- **Parity.** Each demo, rebuilt from blocks, must reach the same claim class or better as its hand-written check and the same bot outcome (lumen-composed.md section 8.1). That needs no checker per demo.

---

## 10. One platform for 2D and 3D

Naib decided (2026-12-24) that 2D and 3D are both supported, and that nobody should have to switch between them: dimension is a property a game has, not a mode of the platform.

- **One coordinate system and one unit.** Every position, velocity and size has three components, with y up in both (D11), and every length is in world units. A 2D game is a game whose things stay on one plane and whose camera is orthographic from the side or above: a side view moves in x and y, and a top-down game moves on the ground plane in x and z, which is the plane its 3D version uses (kernel-contracts.md sections 1.1 and 1.2). The 3D prototype core already works this way.
- **Dimension comes from the blocks.** The model never sets a `dims` flag. A game is 3D when it uses a 3D space (a heightfield, rooms with depth, a planet), a 3D physics mode (`char3d`) or a perspective camera, and 2D otherwise. A kid can turn a side-view platformer into a 3D one by asking, and the change is ops on the camera, the space and the hero's physics mode; stats, rules, schedules and slots carry over unchanged, with the same numbers.
- **Every block is dimension-free.** Rules, stats, schedules, slots, graphs and controls never mention a dimension. Behaviours and queries take vectors and work in either; `in-radius` is a circle in 2D and a sphere in 3D.
- **Cameras per seat.** Every seat has a camera rig. Where a seat's controls are relative to the camera (a `follow` camera, for example), its rig's yaw and pitch are simulation state; framing such as distance and field of view stays in the look (kernel-contracts.md section 5, which resolves O10).
- **Looks come in both.** Characters and props are built from parts that have 2D and 3D forms (model-language.md section 7 already allows a shape to be extruded or lathed). The finish decides how they're drawn: `ink` and `bold` for 2D, `toon3d` for 3D, with the same palette.
- **One engine build.** The crate plan splits 3D into a second WebAssembly file behind a `dim3` feature. With 3D in scope everywhere, the default is one simulation build containing the 3D modes, and a separate build only if measured size forces it. Rapier is deferred; stacking and ropes in the pilot use the in-house `rigid` and `rope` modes (kernel-contracts.md section 3). The render instance (D10) carries both the 2D batcher and the toon 3D pipeline.
- **What has to be measured.** The size of one combined `sim.wasm`, the 3D renderer's frame time on the target low-end devices, and the step cost of the substeps that the speed cap needs (kernel-contracts.md section 1.4).

---

## 11. Multiplayer

Naib decided (2026-12-24) that multiplayer is online, modelled on Rally's Cloudflare system. Two players on one device isn't needed for now, though it may matter for a later console release. live-play.md is the spec for friendships, sequencing, the live protocol and the hosting ADR outline.

### 11.1 What Rally does

Rally (`rally/.docs/plan.md`) runs its live layer on Cloudflare Durable Objects behind one Worker, with Postgres for accounts and results:

- A `Player` object per player holds presence and the one active match.
- A `Queue` object per mode pairs players, and offers a recorded ghost after 8 seconds when the queue is thin.
- A `Duel` object per match owns the seed, the clock, every answer and the result. It uses the WebSocket Hibernation API, syncs clocks and starts play 3 seconds ahead, checkpoints to its own storage on every accepted answer, and writes the result to Postgres through an outbox with the match id as the idempotency key.
- A `Room` object per code holds members and starts matches.
- Clients reconnect with `partysocket` and get a full snapshot from the object.

### 11.2 How it fits Wishbox

Wishbox' engine is already deterministic: the same recipe, seed and inputs give the same state on every device, and the ABI has `snapshot_into`, `restore_from` and per-step hashes. That suits **input relay with server checks** better than streaming state:

- A **`Session` object** per live game holds the recipe hash, the seed and each seat's inputs stamped with the step they apply to. Clients send inputs and receive everyone's, and each client runs `sim.wasm` itself. The ABI reads one pad per seat (`pads_ptr()`), and tapes store a stream per seat with joins and leaves (kernel-contracts.md section 4).
- Clients run a little ahead and **roll back** when a late input arrives: restore the last confirmed snapshot, replay the confirmed inputs, then predict forward. For the slow-paced games most kids make, an input delay of 3 to 10 steps, set per session with a floor of 6 on tier 3, hides most of it (live-play.md section 5.1). Whether rollback fits the frame budget on low-end tablets is a gate to measure (live-play.md section 5).
- **The object can run the simulation too.** Workers run WebAssembly, so the `Session` object can step the same `sim.wasm` on the confirmed inputs, compare state hashes with the clients, and own the result. A client whose hash diverges is resynced from the object's snapshot. The platform limits this depends on are listed to confirm in the hosting ADR (live-play.md section 6).
- **Friends, not strangers.** Kids play with people they know: in their own family, or with a friend whose friendship both families' grown-ups approved (live-play.md section 3). There's no public matchmaking and no free text chat; players communicate with preset reactions. game-taxonomy.md already rules out online play with strangers.
- **Ghosts first.** Rally's ghosts carry over directly, because every run is a tape: "beat my time" replays a friend's tape alongside the kid's own run, with no live connection. Ghost runs ship before any live layer (live-play.md section 2).
- **The recipe says how many players.** The `players` section lists seats and the outcome model, `Control` blocks are per seat (`player: "each"`), stats can be per player, and the `View` decides what each seat's device shows (things-and-players.md section 5). Online, each player sees their own view; the same blocks would serve a split-screen console mode later.
- **Lumen plays every seat.** For a game with several players, Lumen claims finishability per side, checks static symmetry, and runs sampled fairness with seats rotated, as the Pillow Fight demo does (lumen-composed.md section 9).

### 11.3 What this changes

- **Hosting.** The build plan's default is AWS in one region (O1). The live layer would run on Cloudflare, as in Rally, with accounts, recipes and results in Postgres. This needs an ADR covering children's data: which data passes through Cloudflare (inputs and session state only), where it's stored, and for how long. live-play.md section 8 outlines it, and nothing runs on Cloudflare until it's merged.
- **Determinism becomes a network requirement.** The determinism matrix in build-plan.md section 6.7 already compares state hashes across browsers; with multiplayer, a divergence is a desync between two kids, so the matrix gates every engine release, with workerd added to it (live-play.md section 6.3).
- **What has to be measured.** Rollback cost on low-end tablets (restore and replay a few steps within a frame), Durable Object cost for sessions of a few minutes using Rally's cost model, and real latency between two homes in different cities.

---

## 12. Changes to the build plan

These go through ADRs, as build-plan.md section 1.2 allows.

1. **Recipe schema.** Replace the genre-shaped fields with the eleven blocks in section 5.3: `things` (templates with `count`, replacing `prototypes` and `entities`), `stats` (with owner kinds), `rules`, `behaviours` (on things and states), `states`, `schedules`, `spawners`, `slots`, `graphs`, `controls` and `view`, plus the `players` and `events` sections. Goals become win, lose and end rules. `dims` is removed; dimension follows from spaces, physics modes and the camera (section 10). Every element of a keyed collection has an id and every ordered element a rank, and layout provenance is stored (things-and-players.md sections 7 and 8).
2. **Vocabulary registry.** Events, conditions, actions, behaviours, queries, widgets, control schemes, layout generators and presets are registry entries with parameters, ranges, labels, costs and the declarations in section 5.4: `effects` on actions, `skill` on events, interactive or decorative on widgets, quantity tags on stops, yaw sources on cameras and declared anchors on generators. The `.d.ts`, the catalogue and the studio's controls are generated from it. Adding an entry never changes the schema.
3. **Physics modes and cameras.** Add `vehicle`, `path` and `ballistic` from the prototype, promote `rigid` and `rope` as kernel modes, fold `roll` and `plane2d` into `forces` and `plat2d`, and add the `iso`, `rail`, `fixed` and `firstPerson` cameras and per-seat rigs (kernel-contracts.md sections 2, 3 and 5).
4. **One simulation build** with 2D and 3D modes, Rapier deferred, and the render instance carrying both pipelines (section 10).
5. **Pilot scope.** Every family is in the pilot (decided). O7's allowlist mechanism stays, but it limits vocabulary entries that aren't ready rather than whole families.
6. **Parity corpus.** Add the twenty demo games to the golden corpus as recipes built only from blocks and registered atoms. Each must reach parity with the hand-written version: the same claim class or better and the same bot outcome, meaning the bot wins seeds 1 to 8, doing nothing loses, and the round length is within 20% of the demo (lumen-composed.md section 8.1). Each recipe compiles as a CI fixture; Appendix A is the first, once the three items in its precondition list exist: the registry entries (SCH-9), the schema's `cell` field (SCH-1) and the stored `resolved` under layout `version: "0"` (SCH-10). The rules.md lines it needs are already in place. The solo goose game is the second pair of fixtures (section 13 item 16): walkthrough-goose.md section 7's reviewed version, expected to pass with no trap, and its first draft, expected to be blocked by the trap. Any field one game needed and no other did is a design failure to fix, not a field to add.
7. **Generated art.** D15 is replaced (decided): generated images through the image lane, off the simulation's path. The per-release cut is proposed: backdrops, props and particle sprites in R0 and R1, textures in R2 (build-plan.md D15, releases-and-turns.md section 1.6). Draw modules, shaders and effect modules stay out of the pilot. The provider is decided (decision 5). art-pipeline.md section 16.1 has the replacement rows for D15 and F2.
8. **Multiplayer.** A live layer on Cloudflare Durable Objects (`Session` and `Room`), input relay with rollback and server hash checks, friendships approved by grown-ups in both families, and ghost runs first. LIV-2 (ghost runs) is built in the R0 checks, LIV-1 (friendships across families) in M4, after G3 and before G4, and the live layer, LIV-3 to LIV-5, after G4, inside R1, and the hosting ADR is written in Phase 0 (live-play.md sections 2 and 10, build-plan.md O27, section 7.2 here).
9. **Open-ended eval.** Add the prompt set and ladder metrics in section 7.5, with the module share and the "not yet" share as tracked numbers.
10. **Rule semantics.** Conditions as typed trees, rule order by `(phase, priority, rank)`, the cascade within a step in place of B14's next-step delivery, outcome claims, tombstones, `move-stat`, work units, the firing cap, admission and the population analysis (rules.md section 13).
11. **Kernel contracts.** The world unit, the mode collision contract, the multi-seat ABI and tapes, and the camera resolution of O10 (kernel-contracts.md section 6).
12. **Modules.** Needs and bindings in place of `writes`, the module pass, probes on the current game (modules-and-blocks.md section 10).
13. **Turns and releases.** R0, R1 and R2, the `new-game` class with version 1 from a base and version 2 as the full build, tuning and tape replay after commit, and the latency budget added up from steps (releases-and-turns.md section 9).
14. **Lumen.** The effect graph, the subset, traps, providers and the re-estimated lane (lumen-composed.md sections 10 and 12).
15. **World packs, widgets and naming.** world-packs.md section 9 and ui-and-brand.md section 8.

The calendar needed re-estimating against the 46-week plan: the vocabulary, the blocks, the 3D modes in the main build, the image lane and the multiplayer layer are new work, while the generic blocks replace module work the plan would otherwise push onto the model. The proposed re-baseline is now in build-plan.md section 5.3, draft ADR 020 (Proposed, pending Naib); lumen-composed.md section 10's estimate for the Lumen lane is one of its inputs.

---

## 13. Decisions

Decided by Naib on 2026-12-24:

| # | Decision |
|---|---|
| 1 | Generated art is in the pilot, off the simulation's path (D15 replaced). |
| 2 | Every family is in the pilot, and the engine supports unseen mechanics by composing the blocks it exposes. The interface uses eleven generic blocks over a registered vocabulary, with no special cases per game type. |
| 3 | 2D and 3D are both supported, implicitly: no switching, one platform. |
| 4 | Multiplayer is online, on the model of Rally's Cloudflare Durable Objects. Same-device play may come later for a console release. |
| 5 | Image provider: Nano Banana 3 primary, gpt-image-2.6 flare as fallback (2026-12-24). The first build is for Naib's own kids, so provider terms for child-directed services are deferred to the public launch; `image-bakeoff.md` records the Google under-18 clause to revisit then. releases-and-turns.md section 1.1 proposes doing that work before R1, the first release with other families' children, pending Naib. |
| 6 | World packs are built offline by long-running sandboxed agent jobs whose loop we own (background-builds.md). |
| 7 | The app is a neutral Wishbox-branded platform, and art styles belong to games. |

Still open. Items 6, 11, 12, 14 and 15 are now written into rules.md (sections 2.1, 4.2 and 8) and kernel-contracts.md (sections 2.1 and 2.5) as proposals, and item 16 into lumen-composed.md section 11.2; they stay listed here because Naib hasn't decided them.

1. The hosting ADR for the live layer on Cloudflare alongside the AWS default, covering children's data. live-play.md section 8 outlines it, and it's ADR 009 in build-plan.md section 4.2.
2. Whether presets are visible to kids as starting points ("start from a tower game") or only to the model.
3. Before other families' children use the providers: provider terms for child-directed use (Google's under-18 clause, OpenAI's consent and zero-retention conditions), alongside the hosting ADR.
4. **Proposed (pending Naib):** the online "not yet" example in section 7.2 becomes voice chat, and online play with approved friends is described as in scope by release.
5. **Proposed (pending Naib):** the vocabulary additions in section 5.4 that Appendix A needs: the `schedule-idle` and `path-open` condition atoms, the `filter` query, the `place` scheme's `builds` (with `onto`) and `refuse`, and the `choose` scheme's `open` and `holds`. Appendix A doesn't compile until they are registry entries. The `code` and `bag` schemes (ui-and-brand.md section 2.3) are also new, for the Night Library rather than Appendix A.
6. **Proposed (pending Naib):** a schedule row may spawn a **bag**, a list of entries with counts and gaps drawn as ranges, shuffled once per round by the schedule's seeded stream (`vary: "seed"`), with an optional `pin` (called `slot` before 2026-12-25) that pins an entry at a fraction of the way through. Each entry may override the row's `where` and the template's stats. A bag row finishes when its last spawn is made. `schedule-end` is raised in the step the last row finishes, and `schedule-done` is true from then on; `schedule-idle` is true whenever no row is still spawning. rules.md section 8 now carries these lines as a proposal, so Appendix A no longer waits on rules.md; it waits on the items in its precondition list.
7. **Proposed (pending Naib):** Lumen treats a stat that no action, clock or module writes as a constant per template, so a `by` that reads one (Ember Hill's `bounty` and `bite`) is bounded by the largest start value across the templates that carry it, with their sign. lumen-composed.md section 3.3 currently makes any `by` that reads a stat unbounded, which leaves Ember Hill's `coins` and `hearts` untracked until its owner decides.
8. **Proposed (pending Naib):** Appendix A converts at the 48-pixel default of kernel-contracts.md section 1.3, so its numbers match section 1.4's table (the fern's 150-pixel range is 3 units) and the slope declares cells of 4/3 units to keep the prototype's geometry. The alternative is that tile games convert at their own tile size (cells of 1 unit, the fern at 2.3 units), which is simpler for a grid game but needs kernel-contracts.md section 1.4 to say so first. Until its owner decides, the appendix follows the spec.
9. **Proposed (pending Naib):** the differences between Appendix A and the prototype listed at the end of the appendix are accepted for now, and the parity run decides whether each can stay.
10. Possible later simplification, for the rules.md owner: integer division by a positive literal in the condition tree would turn Appendix A's seven economy rules into three. The appendix doesn't depend on it.
11. **Decided (Naib, 2026-12-25):** `touch` is raised once per contact, in the step the two bodies start to overlap, and a spawned instance's first step with contacts counts as a start (section 5.4). The goose walkthrough's steal and catch depend on it.
12. **Proposed (pending Naib):** `in-state` on an instance whose template has no machine with that id is false, and validation rejects only a machine id that no possible template carries (section 5.4). Appendix A's `spray` filters depend on it.
13. **Proposed (pending Naib):** Ember Hill's `boss-drop` keeps the prototype's open-ended drops, so its win goal is outside the checkable subset with `unbounded-supply: hot-spark` (Appendix A.2). The alternative is a `total` parameter on `spawn`, a new registry parameter, which would bring the goal into the subset.
14. **Proposed (pending Naib):** how a body takes up space (section 5.4): `r` or `shape: "cell"` gives it a shape, a body with no shape blocks nothing, a shaped body is solid unless `sensor: true`, the flow field and `path-open` treat cells covered by static geometry or a solid body as blocked, and only static geometry blocks `line-of-sight`. Appendix A's walls and the goose's apples and nest depend on it.
15. **Decided (Naib, 2026-12-25):** the `choice` trigger takes `control`, `verb` and `option` filters, matching the fields ui-and-brand.md section 2.5 gives the event (section 5.4). Appendix A's `call*` rules depend on it.
16. **Proposed (pending Naib):** the canonical copy of the solo goose game is walkthrough-goose.md: the section 3 draft with the `kept` stat from section 3.1 is the fixture `goose-solo-draft` (expected: case G1's outcome, a trap with a witness that blocks; its `win` uses `becomes`, and case G7 checks that the `stat-changed` form gives the same goal record), and that draft plus section 7's `too-few-left` is the fixture `goose-solo` (expected: case G2, no trap, covered). things-and-players.md section 9.1 stays the stored-form explanation of the same game, and its numbers follow the walkthrough's. The fixtures compile once items 11 and 14 are in rules.md and the registry.

---

## 14. Edits needed in other documents

Status 2026-12-24: applied. Each edit below is now in the file it names (rules.md sections 2.1, 4.2 and 8; kernel-contracts.md sections 2.1 and 2.5; things-and-players.md section 9.1; lumen-composed.md sections 2, 7.2, 8.2 and 11.2), each still Proposed (pending Naib) where section 13 says so. The registry entries are the one part that waits for code: SCH-9 adds them, and SCH-10 compiles Appendix A as a fixture once they exist. The list stays as the record of what was asked.

Today's fixes to Appendix A and the goose walkthrough rested on lines that other specs didn't carry yet. The bullets below are the edits that were asked of each file, kept as the record; every one has been made, as the status line above says, except the registry entries, which wait for SCH-9. The schema's `cell` field is now in the stored `Space` type (things-and-players.md section 8.1, build-plan.md section 3.1), and SCH-1 builds it. Each one is Proposed (pending Naib) where section 13 says so.

- **spec/rules.md:**
  - Section 4.2: `touch` is raised once per contact, in the step two bodies start to overlap, and a spawned instance's first step with contacts counts as a start (section 13 item 11). walkthrough-goose.md sections 5 and 6 depend on it.
  - Section 2.1: `in-state` on an instance whose template has no machine with that id is false, and validation rejects only a machine id that no possible template carries (section 13 item 12).
  - Section 8: bag rows (entries with `count` and `gap` as ranges, `pin`, per-entry `stats` and `where` overrides), when a bag row finishes, `schedule-end` in the step the last row finishes, and `schedule-idle` (section 13 item 6).
  - Section 2.1, the quantifier example: `in-radius(self, 150, tag:beetle)` is a pixel range; at 48 pixels per unit it's `in-radius(self, 3, tag:beetle)`.
  - Section 4.2, the trigger table: `choice` gains `control`, `verb` and `option` filters beside `player?`, as ui-and-brand.md section 2.5 already assumes (section 13 item 15).
- **The registry (section 12 item 2):** entries for `schedule-idle`, `path-open`, `filter`, the `place` scheme's `builds`, `onto` and `refuse`, and the `choose` scheme's `open` and `holds` (section 13 item 5), the `code` and `bag` schemes (ui-and-brand.md section 2.3), and, if Naib prefers it, a `total` parameter on `spawn` (section 13 item 13). The schema also needs the `cell` field on tile spaces that kernel-contracts.md section 1.1 describes, and the body fields `r`, `shape: "cell"` and `sensor` (section 13 item 14).
- **spec/kernel-contracts.md section 2 (applied):** section 2.1 says that a `none` body is a solid fixture only when it has a shape, and section 2.5 lists `sensor: true` as the shorthand for `overlap` with every class, allows `overlap` in the Kinematic and Stack cell, and says what the flow field and `line-of-sight` treat as obstacles (section 13 item 14).
- **spec/things-and-players.md section 9.1 (applied):** the goose recipe's bodies were in pixels. In units, as kernel-contracts.md section 1.4 and walkthrough-goose.md section 3 give them: the hedgehog `r: 0.4, speed: 4.5` (was 18 and 220), the goose `r: 0.4, speed: 3.5` (was 20 and 170), the apple `r: 0.25` (was 12) and the nest `r: 0.6` (was 30).
- **spec/lumen-composed.md:**
  - Section 2 (applied): the quoted speeds "220" and "170" are marked as the walkthrough's first draft in pixels, with 4.5 and 3.5 units a second beside them.
  - Case G6 (applied): the goose at 5 and the hedgehog at 4.5 units a second, the stop above the hedgehog's speed that walkthrough-goose.md section 9.1 uses (230 and 220 pixels a second before).
  - Cases G1 and G2 (applied): point at the fixtures `goose-solo-draft` and `goose-solo` in walkthrough-goose.md (section 13 item 16) instead of things-and-players.md section 9.1's copy.
  - Sections 7.2 and 8.2 (applied): Ember Hill doesn't match `deadline`, since no fail rule reads a clock, so `deadline` is out of section 7.2's line on overlapping providers and out of Ember Hill's row in the parity table. Its `rate-budget` facts need a horizon other than a deadline, such as the schedule's length.
  - Section 11.2: case E2 holds for rules.md section 12's excerpt. A case for Appendix A in full would expect `unbounded-supply: hot-spark` and a searched no-trap, unless section 13 item 13 adds a total bound.
  - Section 11.1 and decision 21 need no change: walkthrough-goose.md now shows `too-few-left`, and records `raid` as the alternative.
- **spec/kernel-contracts.md section 1.4:** no change while Appendix A follows its table. If Naib prefers that tile games convert at their own tile size (section 13 item 8), the Ember Hill row becomes 2.3 units and the section says so.

---

## Appendix A. Ember Hill, ported in full

This is Ember Hill (`.scratchpad/options/g2-games/games/ember.js`) written as one recipe, with nothing hidden in a named atom. Every wave is a row of data, every beetle kind is a template with stat overrides, the slope's anchors come from its generator, and the economy, tower levels, placement rules and unlocks are rules and control data a model or an op can edit. It's meant to become a CI fixture, and it can't compile yet. The spec lines it relies on are now in rules.md and kernel-contracts.md (section 14 here records the edits), each still Proposed (pending Naib) where section 13 says so. What's missing is listed below: the registry entries, the schema's `cell` field, and a stored `resolved` for the slope under layout `version: "0"`, since the generator isn't built until TRN-5. Until they exist it's checked by hand against the specs it uses. Lengths and speeds come from the prototype, converted at the 48-pixel default of kernel-contracts.md section 1.3 and section 1.4's table, so the slope's 64-pixel tiles are cells of 4/3 units (`cell: 1.33`, stored at the nearest 1/256 step) and the fern's 150-pixel range is 3 units, the rounded stop that table gives. Section 13 item 8 records the alternative.

**Precondition for the fixture.** Appendix A compiles only after these exist. Each is Proposed (pending Naib) and listed in section 13:

- in the registry (SCH-9): the `schedule-idle` and `path-open` condition atoms, the `filter` query, the `place` scheme's `builds` with `onto` and its `refuse` list, and the `choose` scheme's `open` and `holds` (section 13 item 5). The `code` and `bag` schemes (ui-and-brand.md section 2.3) are new registry entries too, but Appendix A doesn't use them;
- in the schema (SCH-1): the `cell` field on a tile space, which kernel-contracts.md section 1.1 describes and the stored `Space` type now carries (things-and-players.md section 8.1, build-plan.md section 3.1); SCH-1 builds it;
- for the slope: `gen:open-field`'s registry entry with its declared anchors (`entry`, `exit`, `build-cells`, `fly-lanes`), in SCH-9, and a stored `resolved` for the fixture under layout `version: "0"`, written from `ember.js`'s level data in units, because the generator itself is built in TRN-5. Once TRN-5 builds it, the fixture is re-resolved from its seed (build-plan.md SCH-10 and TRN-5).

The spec lines Appendix A also needs are already in place: bag rows, `schedule-end` and `schedule-done` for a bag row (rules.md section 8), `in-state` on a template with no such machine (rules.md section 2.1), the `control`, `verb` and `option` filters on `choice` (rules.md section 4.2), and the body fields `r`, `shape: "cell"` and `sensor` with what blocks paths and sight (kernel-contracts.md sections 2.1 and 2.5). SCH-10 compiles the appendix as a fixture once the three items above exist.

Until then this appendix makes no claim that the recipe compiles.

### A.1 The recipe

```ts
const game: Recipe = {
    meta: { title: "title" },
    players: { seats: [{ id: "p1" }], outcome: { sides: "solo" } },
    look: { world: "ember-hill", finish: "bold" },

    // The generator declares entry, exit, build-cells and fly-lanes for every parameter value.
    // Cells are 4/3 units: the prototype's 64-pixel tile at 48 pixels per unit.
    spaces: [{ id: "slope", kind: "tiles", cell: 1.33,
        layout: { generator: "gen:open-field", version: "0", seed: 3,
                  params: { cols: 15, rows: 7, entry: "west", exit: "east",
                            pillars: 5, flyLanes: 5, scenery: ["hut"] } },
        resolved: { /* never written by the model; version "0" marks the fixture's hand-converted
                       output from ember.js, which validation accepts only in fixtures. Once TRN-5
                       builds the generator, the fixture is re-resolved from its seed */ } }],

    things: [
        // No shape: the crater is a position and a look, and beetles spawn on it freely.
        { id: "crater", count: "one", start: { anchor: "entry" }, tags: ["crater"],
          body: { mode: "none" }, look: { prop: "crater" } },
        // A small sensor at the cell's centre: beetles pass into it and raise `touch`.
        { id: "spring", count: "one", start: { anchor: "exit" }, tags: ["spring"],
          body: { mode: "none", r: 0.1, sensor: true }, look: { prop: "hot-spring" } },

        // Beetles. Health, coins when cooled, and hearts taken at the spring are stat overrides.
        { id: "ember", tags: ["beetle", "walker"], body: { mode: "grid", r: 0.15, speed: 1.67 },
          look: { character: "ember-beetle" },
          stats: [{ stat: "hp", start: 5 }, { stat: "bounty", start: 1 }, { stat: "bite", start: 1 }] },
        { id: "spark", tags: ["beetle", "walker"], body: { mode: "grid", r: 0.15, speed: 3.07 },
          look: { character: "spark" },
          stats: [{ stat: "hp", start: 3 }, { stat: "bounty", start: 1 }, { stat: "bite", start: 1 }] },
        { id: "shell", tags: ["beetle", "walker", "armour"], body: { mode: "grid", r: 0.15, speed: 1.27 },
          look: { character: "shell-beetle" },
          stats: [{ stat: "hp", start: 12 }, { stat: "bounty", start: 3 }, { stat: "bite", start: 2 }] },
        { id: "moth", tags: ["beetle", "flyer"], body: { mode: "path", r: 0.15, speed: 2.8 },
          look: { character: "ember-moth" },
          stats: [{ stat: "hp", start: 4 }, { stat: "bounty", start: 2 }, { stat: "bite", start: 1 }] },
        { id: "clump", tags: ["beetle", "walker"], body: { mode: "grid", r: 0.15, speed: 1.47 },
          look: { character: "cinder-clump" },
          stats: [{ stat: "hp", start: 9 }, { stat: "bounty", start: 2 }, { stat: "bite", start: 2 }] },
        { id: "cinder", tags: ["beetle", "walker"], body: { mode: "grid", r: 0.15, speed: 2.4 },
          look: { character: "cinder" },
          stats: [{ stat: "hp", start: 20 }, { stat: "bounty", start: 0 }, { stat: "bite", start: 1 }] },
        { id: "boss", tags: ["beetle", "walker", "armour"], body: { mode: "grid", r: 0.15, speed: 0.8 },
          look: { character: "old-cinder" },
          stats: [{ stat: "hp", start: 460 }, { stat: "bounty", start: 25 }, { stat: "bite", start: 10 }] },
        { id: "hot-spark", tags: ["beetle", "walker"], body: { mode: "grid", r: 0.15, speed: 3.07 },
          look: { character: "spark" },
          stats: [{ stat: "hp", start: 24 }, { stat: "bounty", start: 1 }, { stat: "bite", start: 1 }] },

        // What the keeper places. Each tower level is its own template, and each fills its cell
        // as a solid, so walkers and the flow field go round it. Nothing placed blocks sight.
        { id: "stone", tags: ["block"], body: { mode: "none", shape: "cell" }, look: { prop: "stone" } },
        { id: "fern", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "mist-fern" } },
        { id: "fern-2", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "mist-fern-2" } },
        { id: "fern-3", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "mist-fern-3" } },
        { id: "lily", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "snow-lily" } },
        { id: "lily-2", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "snow-lily-2" } },
        { id: "lily-3", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "snow-lily-3" } },
        { id: "geyser", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "geyser" } },
        { id: "geyser-2", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "geyser-2" } },
        { id: "geyser-3", tags: ["tower"], body: { mode: "none", shape: "cell" }, look: { prop: "geyser-3" } },
    ],

    stats: [
        { id: "hearts", on: { kind: "game" }, start: 10, min: 0, max: 10, label: "hearts" },
        { id: "coins", on: { kind: "game" }, start: 24, min: 0, label: "coins" },
        { id: "wave", on: { kind: "game" }, start: 0, min: 0, max: 8, label: "wave-label" },
        { id: "countdown", on: { kind: "game" }, start: 10, min: 0, perSecond: -1 },
        { id: "hp", on: { kind: "tag", tag: "beetle" }, start: 5, min: 0 },
        { id: "bounty", on: { kind: "tag", tag: "beetle" }, start: 1, min: 0, max: 25 },
        { id: "bite", on: { kind: "tag", tag: "beetle" }, start: 1, min: 1, max: 10 },
    ],

    events: [{ id: "wave-start" }],

    states: [
        { id: "round", on: { kind: "game" }, start: "build",
          states: [{ id: "build" }, { id: "wave" }, { id: "break" }],
          transitions: [
              { from: "build", to: "wave", if: "countdown <= 0" },
              { from: "break", to: "wave", if: "countdown <= 0" },
              { from: "wave", to: "break",
                if: "schedule-idle(waves) && count(tag:beetle) == 0 && wave < 8" },
          ] },
        // Lilies chill what's near them: walkers follow the flow field at half speed.
        { id: "chill", on: { kind: "tag", tag: "walker" }, start: "warm",
          states: [
              { id: "warm", behaviours: [{ use: "follow-flow", to: "spring", speed: 1 }] },
              { id: "chilled", behaviours: [{ use: "follow-flow", to: "spring", speed: 0.5 }] },
          ],
          transitions: [
              { from: "warm", to: "chilled", if: "count(in-radius(self, 2.2, lily)) + "
                  + "count(in-radius(self, 2.6, lily-2)) + count(in-radius(self, 3, lily-3)) > 0" },
              { from: "chilled", to: "warm", if: "count(in-radius(self, 2.2, lily)) + "
                  + "count(in-radius(self, 2.6, lily-2)) + count(in-radius(self, 3, lily-3)) == 0" },
          ] },
        // Moths fly their lane over the walls, and lilies chill them too.
        { id: "chill-air", on: { kind: "thing", thing: "moth" }, start: "warm",
          states: [
              { id: "warm", behaviours: [{ use: "follow-path", to: "spring", speed: 1 }] },
              { id: "chilled", behaviours: [{ use: "follow-path", to: "spring", speed: 0.5 }] },
          ],
          transitions: [
              { from: "warm", to: "chilled", if: "count(in-radius(self, 2.2, lily)) + "
                  + "count(in-radius(self, 2.6, lily-2)) + count(in-radius(self, 3, lily-3)) > 0" },
              { from: "chilled", to: "warm", if: "count(in-radius(self, 2.2, lily)) + "
                  + "count(in-radius(self, 2.6, lily-2)) + count(in-radius(self, 3, lily-3)) == 0" },
          ] },
    ],

    // One row per wave. Counts and gaps are ranges drawn once per round from the seed.
    schedules: [{ id: "waves", clock: { kind: "turn", on: "wave-start" }, vary: "seed", rows: [
        { at: 1, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "ember", count: [7, 9], gap: [1.1, 1.38], stats: [{ stat: "hp", start: 3.5 }] } ] } },
        { at: 2, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "ember", count: [6, 8], gap: [1.01, 1.29], stats: [{ stat: "hp", start: 5.3 }] },
            { make: "spark", count: [5, 7], gap: [0.4, 0.6], stats: [{ stat: "hp", start: 3.2 }] } ] } },
        { at: 3, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "ember", count: [4, 6], gap: [0.92, 1.2], stats: [{ stat: "hp", start: 8 }] },
            { make: "shell", count: [2, 4], gap: [0.92, 1.2], stats: [{ stat: "hp", start: 19.2 }] } ] } },
        { at: 4, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "ember", count: [4, 6], gap: [0.83, 1.11], stats: [{ stat: "hp", start: 14 }] },
            { make: "spark", count: [3, 5], gap: [0.4, 0.6], stats: [{ stat: "hp", start: 8.4 }] },
            { make: "shell", count: [2, 4], gap: [0.83, 1.11], stats: [{ stat: "hp", start: 33.6 }] } ] } },
        { at: 5, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "ember", count: [4, 6], gap: [0.74, 1.02], stats: [{ stat: "hp", start: 22.5 }] },
            { make: "moth", count: [6, 8], gap: [0.74, 1.02], stats: [{ stat: "hp", start: 18 }],
              where: { anchor: "fly-lanes", pick: "random" } } ] } },
        { at: 6, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "clump", count: [3, 5], gap: [0.65, 0.93], stats: [{ stat: "hp", start: 61.2 }] },
            { make: "spark", count: [4, 6], gap: [0.4, 0.6], stats: [{ stat: "hp", start: 20.4 }] },
            { make: "ember", count: [2, 4], gap: [0.65, 0.93], stats: [{ stat: "hp", start: 34 }] } ] } },
        { at: 7, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "ember", count: [4, 6], gap: [0.56, 0.84], stats: [{ stat: "hp", start: 48 }] },
            { make: "shell", count: [4, 6], gap: [0.56, 0.84], stats: [{ stat: "hp", start: 115.2 }] },
            { make: "moth", count: [5, 7], gap: [0.56, 0.84], stats: [{ stat: "hp", start: 38.4 }],
              where: { anchor: "fly-lanes", pick: "random" } },
            { make: "clump", count: [3, 5], gap: [0.56, 0.84], stats: [{ stat: "hp", start: 86.4 }] },
            { make: "spark", count: [3, 5], gap: [0.4, 0.6], stats: [{ stat: "hp", start: 28.8 }] } ] } },
        { at: 8, spawn: { where: { anchor: "entry", pick: "random" }, bag: [
            { make: "boss", count: 1, gap: 2.4, pin: 0.15 },
            { make: "spark", count: [3, 5], gap: [0.4, 0.6], stats: [{ stat: "hp", start: 24 }] },
            { make: "moth", count: [3, 5], gap: [0.47, 0.75], stats: [{ stat: "hp", start: 32 }],
              where: { anchor: "fly-lanes", pick: "random" } },
            { make: "shell", count: [1, 3], gap: [0.47, 0.75], stats: [{ stat: "hp", start: 96 }] } ] } },
    ] }],

    rules: [
        // The round: each wave raises the counter and advances the schedule's turn clock.
        { id: "start-wave", when: { event: "state-entered", machine: "round", state: "wave" },
          do: [{ act: "change-stat", stat: "wave", by: 1 }, { act: "emit", event: "wave-start" }] },

        // Clearing a wave pays interest on savings first, then the clear bonus (2, rising every two waves).
        { id: "interest-30", priority: 3, if: "coins >= 30",
          when: { event: "state-entered", machine: "round", state: "break" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "interest-20", priority: 2, if: "coins >= 20",
          when: { event: "state-entered", machine: "round", state: "break" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "interest-10", priority: 1, if: "coins >= 10",
          when: { event: "state-entered", machine: "round", state: "break" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "cleared", when: { event: "state-entered", machine: "round", state: "break" },
          do: [{ act: "change-stat", stat: "coins", by: 2 }, { act: "set-stat", stat: "countdown", to: 3 }] },
        { id: "cleared-3", if: "wave >= 3", when: { event: "state-entered", machine: "round", state: "break" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "cleared-5", if: "wave >= 5", when: { event: "state-entered", machine: "round", state: "break" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "cleared-7", if: "wave >= 7", when: { event: "state-entered", machine: "round", state: "break" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },

        // Calling the wave early pays 1 coin, plus 1 for each two seconds left above 2.
        { id: "call-4", priority: 1, if: "countdown >= 4", when: { event: "choice", control: "call-wave" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "call-6", priority: 1, if: "countdown >= 6", when: { event: "choice", control: "call-wave" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "call-8", priority: 1, if: "countdown >= 8", when: { event: "choice", control: "call-wave" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }] },
        { id: "call", when: { event: "choice", control: "call-wave" },
          do: [{ act: "change-stat", stat: "coins", by: 1 }, { act: "set-stat", stat: "countdown", to: 0 }] },

        // Ferns spray the beetle nearest the spring that they can see. Unchilled shells shrug it off.
        { id: "spray", when: { every: 0.72, on: "fern" },
          do: [{ act: "change-stat", stat: "hp", by: -2,
                 of: "nearest(filter(line-of-sight(self, in-radius(self, 3, tag:beetle)), "
                     + "where: !(has-tag(self, armour) && in-state(self, chill, warm))), from: spring)" }] },
        { id: "spray-2", when: { every: 0.52, on: "fern-2" },
          do: [{ act: "change-stat", stat: "hp", by: -2.6,
                 of: "nearest(filter(line-of-sight(self, in-radius(self, 3.6, tag:beetle)), "
                     + "where: !(has-tag(self, armour) && in-state(self, chill, warm))), from: spring)" }] },
        { id: "spray-3", when: { every: 0.38, on: "fern-3" },
          do: [{ act: "change-stat", stat: "hp", by: -3.2,
                 of: "nearest(filter(line-of-sight(self, in-radius(self, 4.1, tag:beetle)), "
                     + "where: !(has-tag(self, armour) && in-state(self, chill, warm))), from: spring)" }] },

        // Geysers burst over every walking beetle around them, shells included.
        { id: "burst", when: { every: 1.9, on: "geyser" }, if: "count(in-radius(self, 2, tag:walker)) > 0",
          do: [{ act: "change-stat", stat: "hp", by: -4, of: "in-radius(self, 2, tag:walker)" },
               { act: "play-effect", fx: "steam" }] },
        { id: "burst-2", when: { every: 1.55, on: "geyser-2" }, if: "count(in-radius(self, 2.3, tag:walker)) > 0",
          do: [{ act: "change-stat", stat: "hp", by: -6, of: "in-radius(self, 2.3, tag:walker)" },
               { act: "play-effect", fx: "steam" }] },
        { id: "burst-3", when: { every: 1.25, on: "geyser-3" }, if: "count(in-radius(self, 2.7, tag:walker)) > 0",
          do: [{ act: "change-stat", stat: "hp", by: -8, of: "in-radius(self, 2.7, tag:walker)" },
               { act: "play-effect", fx: "steam" }] },

        // Cooled beetles pay their bounty. Clumps break into three cinders first.
        { id: "split", priority: 1, when: { event: "stat-zero", stat: "hp", of: "clump" },
          do: [{ act: "spawn", make: "cinder", count: 3, at: "self" }] },
        { id: "beetle-down", when: { event: "stat-zero", stat: "hp", of: "tag:beetle" },
          do: [{ act: "change-stat", stat: "coins", by: "bounty" }, { act: "remove", target: "self" }] },
        // Old Cinder drops two hot sparks every six seconds while it walks.
        { id: "boss-drop", when: { every: 6, on: "boss" },
          do: [{ act: "spawn", make: "hot-spark", count: 2, at: "self", limit: 12 }] },

        // A beetle that reaches the spring takes its bite in hearts.
        { id: "bite", when: { event: "touch", a: "tag:beetle", b: "spring" },
          do: [{ act: "change-stat", stat: "hearts", by: "-1 * bite" }, { act: "remove", target: "self" },
               { act: "play-effect", fx: "splash" }] },

        { id: "lose", when: { event: "stat-zero", stat: "hearts" }, do: [{ act: "lose" }] },
        { id: "win", when: { becomes: "schedule-done(waves) && count(tag:beetle) == 0" },
          do: [{ act: "win" }] },
    ],

    controls: [
        { id: "build", scheme: "place", player: "each", cells: "build-cells", spend: "coins",
          palette: [
              { id: "stone", builds: [{ thing: "stone", cost: 1 }] },
              { id: "fern", builds: [
                  { thing: "fern", cost: 4 }, { thing: "fern", onto: "stone", cost: 3 },
                  { thing: "fern-2", onto: "fern", cost: 5 }, { thing: "fern-3", onto: "fern-2", cost: 7 } ] },
              { id: "lily", if: "wave >= 2 || (wave == 1 && in-state(game, round, break))", builds: [
                  { thing: "lily", cost: 5 }, { thing: "lily", onto: "stone", cost: 4 },
                  { thing: "lily-2", onto: "lily", cost: 5 }, { thing: "lily-3", onto: "lily-2", cost: 7 } ] },
              { id: "geyser", if: "wave >= 3 || (wave == 2 && in-state(game, round, break))", builds: [
                  { thing: "geyser", cost: 7 }, { thing: "geyser", onto: "stone", cost: 6 },
                  { thing: "geyser-2", onto: "geyser", cost: 7 }, { thing: "geyser-3", onto: "geyser-2", cost: 9 } ] },
          ],
          // Evaluated as if the candidate were already placed, with self bound to it.
          refuse: [
              { if: "count(in-radius(self, 0.67, tag:walker)) > 0", say: "beetle-there" },
              { if: "!path-open(crater, spring)", say: "path-closed" },
              { if: "!all(tag:walker, path-open(self, spring))", say: "beetle-trapped" },
          ] },
        { id: "call-wave", scheme: "choose", player: "each", holds: false,
          open: "in-state(game, round, build) || in-state(game, round, break)",
          options: [{ id: "call-now", text: "call-now" }] },
    ],

    view: {
        camera: { kind: "fixed" },
        hud: [
            { widget: "hearts", stat: { stat: "hearts" }, outOf: 10 },
            { widget: "counter", stat: { stat: "coins" }, icon: "coin" },
            { widget: "label", stat: { stat: "wave" }, outOf: 8, text: "wave-label" },
        ],
        overlays: [                                   // interactive, drawn as DOM (ui-and-brand.md 2.3)
            { widget: "palette", control: "build" },
            { widget: "choices", control: "call-wave", near: "crater" },
        ],
        panels: [
            { widget: "panel", text: "news-ember", when: "wave == 0" },
            { widget: "panel", text: "news-spark", when: "wave == 2 && in-state(game, round, wave)" },
            { widget: "panel", text: "news-lily", when: "wave == 1 && in-state(game, round, break)" },
            { widget: "panel", text: "news-shell", when: "wave == 3 && in-state(game, round, wave)" },
            { widget: "panel", text: "news-geyser", when: "wave == 2 && in-state(game, round, break)" },
            { widget: "panel", text: "news-moth", when: "wave == 5 && in-state(game, round, wave)" },
            { widget: "panel", text: "news-clump", when: "wave == 6 && in-state(game, round, wave)" },
            { widget: "panel", text: "news-boss", when: "wave == 8 && in-state(game, round, wave)" },
        ],
        end: {
            won: { text: "spring-safe", stars: [{ if: "hearts >= 10", n: 3 }, { if: "hearts >= 5", n: 2 }, { n: 1 }] },
            lost: { text: "embers-reached" },
        },
    },

    text: [
        { id: "title", text: "Ember Hill" },
        { id: "hearts", text: "Hearts" },
        { id: "coins", text: "Coins" },
        { id: "wave-label", text: "Wave" },
        { id: "call-now", text: "Call the wave now" },
        { id: "beetle-there", text: "A beetle is on that spot" },
        { id: "path-closed", text: "That would close the path" },
        { id: "beetle-trapped", text: "That would trap a beetle" },
        { id: "news-ember", text: "Ember beetles walk the shortest open path. Stones make it longer." },
        { id: "news-spark", text: "Sparks run fast. A snow lily slows them down." },
        { id: "news-lily", text: "New: snow lilies slow every beetle near them." },
        { id: "news-shell", text: "Water slides off a shell. Try a geyser, or a lily next to a fern." },
        { id: "news-geyser", text: "New: geysers burst over every walking beetle around them." },
        { id: "news-moth", text: "Moths fly over your walls. Only ferns can reach them." },
        { id: "news-clump", text: "Each clump breaks into three cinders." },
        { id: "news-boss", text: "Old Cinder is coming. Grow your geysers and lilies." },
        { id: "spring-safe", text: "The spring is safe" },
        { id: "embers-reached", text: "The embers reached the spring" },
    ],
};
```

### A.2 How it works

- **The slope.** `gen:open-field` lays out a 15 by 7 tile slope, 20 by 9.3 units at 4/3 units a cell, with five basalt pillars and two huts, and declares four anchors: `entry` and `exit` (points), `build-cells` (a region) and `fly-lanes` (a point set, each the start of a path line to the exit). Pillars are static geometry, so they block walking and line of sight. Stones and towers are things with `shape: "cell"` and no `sensor`, so each is a solid Kinematic fixture on its cell: `grid` beetles can't enter it, and the flow field and `path-open` treat the cell as blocked. Only static geometry blocks `line-of-sight`, so stones and towers block walking but not sight, as in the prototype (section 5.4). The crater has no shape, so it blocks nothing, beetles spawn on it, and `path-open(crater, spring)` starts from its cell. Which seeds to use comes from `certified()`, since the prototype's pillar rules exist to keep the bot's wall plan possible.
- **Beetles.** Seven kinds are seven templates, plus `hot-spark` for the sparks Old Cinder drops, whose health is that of a wave 8 spark. All carry the tag `beetle`, which owns `hp`, `bounty` and `bite`, and each template overrides their starting values. Walkers are `grid` bodies that follow the flow field to the spring; moths are `path` bodies on the fly lanes, which pass over walls, because `path` is Kinematic and two Kinematic bodies only overlap (kernel-contracts.md section 2.5). Every beetle has a round collider of radius 0.15 units, used only for contacts. The spring is a sensor of radius 0.1 at its cell's centre, so `bite` fires when a beetle is within 0.25 units of that centre, and moving beetles never block each other or the flow field. Each wave's row overrides `hp` to the prototype's value for that wave (base health times its wave multiplier), so "tougher shells in wave 4" is a `set` on one number.
- **The round.** The `round` machine on the game holds `build` (10 seconds before the first wave), `wave` and `break` (3 seconds). Entering `wave` raises the counter and emits `wave-start`, which advances the schedule's turn clock, so row `n` is due on the step after wave `n` starts. `wave` moves to `break` when no row is still spawning and no beetle is left, before the last wave. `win` fires when the schedule is done and no beetle is left; `lose` when the hearts reach zero. A last beetle that takes the last heart at the same moment gives both claims in one step, and under rules.md section 4.5's proposed tie policy the win stands.
- **Towers.** Each level of each tower is a template, so growing a fern is a `place` with `onto: "fern"` that replaces it with `fern-2`. Ferns spray every 0.72, 0.52 or 0.38 seconds by level; geysers burst every 1.9, 1.55 or 1.25 seconds over walkers only; lilies have no rule of their own, because the `chill` machines read where they are.
- **Economy.** Coins start at 24. A cooled beetle pays its `bounty`. Clearing a wave pays up to 3 coins of interest (1 for every 10 coins saved) and then a clear bonus of 2, 2, 3, 3, 4, 4 and 5 for waves 1 to 7. Interest runs at a higher priority than the bonus, so it's computed on the savings before the bonus arrives, as in the prototype. Calling a wave early pays at least 1 coin and more the more countdown is left.
- **Placement.** The palette's entries cost what the prototype charges, lilies are ready from the break after wave 1 and geysers from the break after wave 2 (the `wave` stat is 1 from the start of wave 1, so each `if` also checks the `break` state), and the `refuse` list gives the prototype's three reasons, in its words.
- **Order within a step.** A beetle sprayed to zero in the same step it reaches the spring still bites, because both are in wave 0 of the cascade and the bite rule doesn't check health; that matches the prototype, which applies bites before towers fire. `split` runs before `beetle-down` (priority 1), so the cinders appear where the clump was.
- **Lumen.** The recipe matches the `wave-plan`, `keep-open` and `rate-budget` providers by its shape (lumen-composed.md section 7.2): the rows are seed-fixed at the start of the round, damage comes from placed things with literal amounts, and placement can block cells on a grid with a flow field. It doesn't match `deadline`, because no fail rule reads a clock: `countdown` only times the build and break phases, and the round lasts as long as the waves do. lumen-composed.md sections 5.1 and 7.2 say the same; they used to list `deadline` for Ember Hill, and section 14 records the edit. `count(tag:beetle) == 0` is **outside** the checkable subset. lumen-composed.md section 4.1 tracks a `count` only when every template it reads has bounded spawns, or spawns at a known rate with a deadline. The schedule rows are bounded, and `split` is bounded by the clumps, but `boss-drop` spawns `hot-spark` at a known rate (2 every 6 seconds) with no total: its `limit: 12` caps live instances, not how many are made. Ember Hill has no deadline either: its only fail is `lose` on `hearts`, and `countdown` has no fail on `stat-zero`. Under the table in lumen-composed.md section 6 the coverage reason is `unbounded-supply: hot-spark`, so the claim is Sampled, or Proved where the planner wins every served seed, and no-trap is searched at best. Having removal edges on every beetle template gives the count a floor of 0, but that alone doesn't put it in the subset. **Proposed (pending Naib):** keep `boss-drop` as the prototype has it, with no total, and accept this coverage; the alternative is a total bound on the action (a new `total` parameter on `spawn`, for example 24), which brings the goal into the subset at the cost of a rule the prototype doesn't have (section 13 item 13). `coins` and `hearts` are untracked until section 13 item 7 is decided, because `bounty` and `bite` are read by `by`. Parity with the prototype's check (Proved, from a winning tape and the path invariant) comes from the planner's tapes either way, since lumen-composed.md section 6 keeps Proved available outside the subset.

### A.3 What differs from the prototype

These are the port's differences from the prototype, most of them simplifications made so that it uses only the atoms above. Each is stated so the parity run (round length within 20%, the same bot outcome on seeds 1 to 8) can judge it, and each can be undone with more rules or a new atom if parity fails.

- A fern's spray hits at once. In the prototype a water drop flies at about 9 units a second (430 pixels), so a hit lands up to about 0.45 seconds later.
- A fern targets the visible beetle nearest the spring in a straight line. The prototype picks the beetle furthest along its walking path.
- A chilled beetle moves at half speed at every lily level, where the prototype slows it by 0.42, 0.52 or 0.62 by level, and water does its normal damage to a chilled beetle rather than 1.25 times as much. Lily levels still widen the range.
- A tower's timer restarts when nothing is in range. The prototype keeps a ready tower charged until a beetle arrives.
- Cinders have 20 health. The prototype scales them with the wave: 17 in wave 6 and 24 in wave 7.
- Each moth picks its own lane. The prototype picks one lane per wave.
- The bite fires when a beetle comes within 0.25 units of the spring's centre (the two colliders touch). That matches the prototype's 12-pixel mark for moths, but the prototype's walkers bite only on reaching the centre, so a walker moving smoothly between cells bites up to about 0.3 seconds earlier (Old Cinder, at 0.8 units a second).
- `boss-drop` caps live hot sparks at 12 (`limit: 12`), which the prototype doesn't. The cap only matters when many hot sparks are alive at once, but then it can change the round length and the bot's outcome.
- Old Cinder's first drop comes 6 seconds after it spawns, from `every: 6`. The prototype's first drop comes at 5 seconds (`spawnT: 5`), and every later one 6 seconds after the last.
- The prototype makes no drop in the step Old Cinder reaches the spring (`!b.home`). In the port, `boss-drop` and `bite` can fire in the same cascade wave, so a drop due in that step still spawns two hot sparks at the spring, and they bite on their first step. A guard on `boss-drop` would need a condition saying the boss is touching the spring, which the vocabulary doesn't have.
- The lost end card has one line. The prototype's tip names the beetle kind that leaked most, which would need a leak stat per kind. The chain counter and the keeper walking beside the cursor are look only and aren't written here.
