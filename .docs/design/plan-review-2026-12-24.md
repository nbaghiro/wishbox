# Engine plan review, 2026-12-24

Three independent reviews of the engine and build plan, one each on the engine core and code structure, the AI-facing interface, and the plan as a whole. The findings below are merged and de-duplicated, and their key citations were checked against the docs. Severities are the reviewers' calls, adjusted where two reviews disagreed. Every effort estimate here is an estimate, not a measurement. Nothing is built yet, so every finding is a document change.

Three of the findings are mistakes in examples written today: the goose game can become unwinnable, Ember Hill's `bite` rule removes the spring instead of the beetle, and the walkthrough's claim that rules can't loop is wrong.

## High

**H1. The plan of record still describes the old engine, says it wins over other docs, and freezes its interfaces in Phase 0.**
build-plan.md line 8 says it wins where it disagrees with older documents, and lines 50 to 51 make any reversal after Phase 0 an interface change. But none of today's decisions has reached it:
- §3.1 still has `dims`, a goal enum, and prototypes and entities.
- O7 limits the pilot to platformer and catch with three modes.
- D15 and F2 keep generated images out, and F2's test rejects any turn with an art request.
- E9 and SCH-1 test that `dims: 3` round-trips.
- The calendar is still 46 weeks.

The same goes for model-language.md §2 (the model's prompt index), game-taxonomy.md (3D and online "later"), engine.md (Canvas 2D first, "3D later"), rust-core-structure.md (a separate 3D build, a native server) and the walkthrough (`dims`, one physics mode, one goal). Agents running the build workflow would build and freeze the wrong schema and ABI.
*Fix:* write the ADRs listed in engine-flexibility §12, then rewrite build-plan §3.1, §3.2 and §3.4, the rows D9, D13, D15, E9, F2, O7 and O10, the tests for those rows, and the calendar. Do this before the build workflow is ever run, and add a "decisions of 2026-12-24" table to build-plan §1.

**H2. Rule semantics aren't defined: conditions, ordering, timing, cost and selectors.**
- *Conditions* are free strings in four forms (`"in-state(goose, sneak) && stat(hedgehog.apples) > 0"`, `"> 0"`, inline `nearest(tag:hero)`, and structured objects). There's no grammar, no type rules and no `Ref` domain. So validation, renames, the remix sweep and Lumen can't read them, and build-plan's "every field has a domain" (§3.1) is broken.
- *Ordering:* rules have no phase or priority, so the order falls back to ids written by the model, and a rename changes behaviour.
- *Win and lose* are both ordinary rules and a separate last phase, with no tie rule.
- *Timing:* B14 delivers emitted events on the next step, so Ember Hill's chain (`stat-zero`, then `remove`, then `count == 0`, then `win`) lags a step at each link, and a dead beetle can still bite in the step after its health hits 0.
- *Conservation:* `move-stat` with clamping creates or destroys stock.
- *Selectors:* `self` and `other` aren't defined per event. Read the goose way, Ember Hill's `bite` removes the spring.
- *Cost:* walkthrough line 170 says "rules have no loops, so their worst-case cost is known". That's false. Selectors fan out over sets, `emit` cascades, and a rule like "every apple you pick makes two more" multiplies entities until the 2,000-entity cap faults the game. Fuel and admission cover modules only, though rules are now the main path.

*Fix:* one page of rule semantics before SCH-1:
- Conditions are a typed expression tree in JSON over registry atoms, with an optional text form parsed by the schema.
- Rules have a phase and a priority, with the order `(phase, priority, stable id)`.
- Same-step delivery of a bounded depth for game-structure events, with outcome resolution after it.
- A stated win-or-lose tie policy.
- Removed entities stay as tombstones until the end of the step.
- `move-stat` is atomic and conserves stock.
- `self` and `other` are defined per event kind, with touch matched in both directions.
- Each atom costs work units in proportion to the targets it touches, charged against a per-step rule budget.
- A cap on rule firings per step.
- A population analysis that flags rules that can multiply things.
- Rule-heavy recipes go through the same stress suite as modules.

**H3. "Thing" is a template, but rules treat thing ids as single objects, and there's no player model.**
`goose.carrying`, `in-state(goose, sneak)` and `on: "hedgehog"` assume exactly one object in play. With two geese or twelve apples, these don't say which one is meant. The two-player edit in the goose walkthrough doesn't work as written:
- It adds a second `hedgehog`, but ids are unique.
- It makes `apples` "per player", but stats have no per-player owner.
- It makes the win rule "first to 10", but `win` takes no winner argument.

*Fix:* separate templates from instances. Define who owns a stat: the game, a player, each instance, or a named single instance. Add the selectors `owner`, `player:<n>`, `each-player` and `instigator`. Give `win` and `lose` a player or team and an outcome model covering ranking and draws. Make `hero` mean "this player's controlled thing".

**H4. Multiplayer doesn't fit the ABI, tapes and camera decisions that freeze in Phase 0.**
The ABI has one 16-byte Pad (`pad_ptr()`, build-plan §3.4 line 430), tapes have one input stream, and O10 keeps the camera out of the simulation until "3D work", which has now started. Online play needs input from each player, a tape per player, and with 3D, controls relative to each player's camera.
*Fix:* make ABI v1 `pads_ptr()` with N seats from the start. Tapes store a stream per seat with join and leave events, and `trace` and `certify` accept them. Decide O10 now: each seat gets a camera rig as hashed simulation state wherever controls are relative to the camera.

**H5. Lumen can only sample freely composed rules. Its parity test and per-atom facts can't be met as stated, and the goose game has an unflagged trap.**
Whether a game can be finished is now a property of the whole rule graph. The goose facts were derived by hand, and two are wrong:
- "220 > 170, so the goose can always be caught" ignores walls and the goose's pull towards its nest.
- The game can't be won once the goose has stashed 3 apples (9 left against a target of 10). The kid would wait out the 90-second timer, which is exactly the no-trap finding Lumen is meant to catch, and the walkthrough reports a clean pass.

The parity criterion ("same verdict as each demo's hand-written check") needs a checker per game family, which the no-special-cases rule forbids. D4 still keys checkers to four goal names.
*Fix:* define a checkable subset (stats changed only by declared atoms with known sign and bounds, a "who changes this stat" graph, goals as thresholds that only move one way) and derive goals, sub-goals and trap conditions from it automatically. Outside that subset, accept Sampled. Restate parity as "the same claim class or better, and the same bot outcome". Recognise fact providers by block pattern, not by preset name. Fix the goose game, and add the trap to the test set. Re-estimate the Lumen lane.

**H6. The riskiest claim isn't tested until about week 27 to 38.**
The design rests on one claim: the model can turn open-ended kid prompts into valid, finishable block recipes, with modules as the rare escape hatch. Phase 0 only spikes modules, and the first point where a kid types a sentence and plays is G3.
*Fix:* add a P0 blocks spike. Write the block schema as TypeScript types, have the model write recipes for the 20 demo prompts and about 50 open ones, and run them through a throwaway validator and the JS prototype cores. Measure validity, which way the request was met (a setting, blocks, a module or "not yet"), tokens and latency. Then build one thin end-to-end slice by G1.

**H7. The turn pipeline and latency budget are still shaped for templates.**
- build-plan §2.4 says "free-form recipe writing stays out of the pilot", and §3.7 says `probe` and `look` are "not model tools in the pilot". The first game is still Haiku filling one of two templates, while the goose walkthrough has the model write a whole recipe with tools.
- A chat edit now runs in sequence: safety, router, handler, validate and place, Lumen, the line writer, then commit. engine-flexibility adds a tuning search and the replay of every saved tape on top. That won't fit `chat_edit = [2500, 6000]` ms.
- The fallback after two failed checks (the nearest golden game) quietly drops the mechanic the kid asked for.

*Fix:* add a "new game" request type with its model, its allowed tools, its budget, and `touches` scopes per block collection. The first game starts from a golden or preset base, and the full build arrives as version 2. Move tuning and tape replay after commit. Re-derive the latency budget from a table of steps added up. The fallback keeps the kid's must-haves, or Boo says plainly what was dropped.

**H8. Several pilot families need rigid bodies, but Rapier conflicts with the arena rules and its design is deferred until after the pilot.**
Moon Tower and Sky Crane need stacking. Rapier allocates memory while it runs (which breaks zero allocation after load and the rule against growing memory), snapshots by serialising, and is 1.17 MB gzipped in 3D. eng-doc Q8 says physics snapshotting will be designed "After the pilot".
*Fix:* for the pilot, promote the spike's own box-stacking solver (`rigid`, about 30 lines) and `rope` to kernel modes that meet the arena rules, and keep Rapier deferred. Otherwise, pull Q8 into Phase 0 with a measured spike.

**H9. Nothing defines how bodies in different physics modes collide.**
Each mode in the spike collides only with static geometry, and only `rigid` handles body against body. The demos mix modes: snowballs (`ballistic`) hit a `char3d` hero and break walls, a kart (`vehicle`) runs into marbles, and the hero stands on stacked boxes or a raft. Mashups multiply these cases. No contract covers it, so results depend on the order the modes run in.
*Fix:* a contract between modes in SIM-5:
- one static geometry layer per space;
- modes run in a fixed order, and each body is shown to the other modes as a kinematic proxy;
- a declared response for each pair of modes: block, push, or overlap events only;
- a table of which modes work in which kinds of space, checked at load;
- an entity belongs to one space, and queries and collision stay inside it;
- tests over random pairs of modes.

**H10. There are three or four definitions of the first release, and the privacy deferral depends on which one applies.**
O7 says family sharing with about 50 children aged 8 to 11, with consent, counsel and a COPPA notice at G4. The image-provider decision says the first build is for Naib's own kids. background-builds says ages 7 to 12. realworld-worlds marks world packs "pilot" in one place and asks whether they should be in another. Google's terms rule out the primary image provider as soon as other families' children use it.
*Fix:* define three releases:
- R0, the home build: own kids and own devices, with no consent flow.
- R1, the family pilot: consent, counsel, provider terms settled and the hosting ADR done.
- R2, the public launch.

Gate R1 on the image-provider terms. Set one age band.

**H11. Online play is a cross-family data flow that the plan's privacy model forbids, and it has no safety design.**
Invite rooms and friend ghosts cross families, which O2, O7 and DAT-1 rule out. The friend list "approved by a grown-up" has no data model, consent flow, blocking, reporting or moderation. A second hosting stack (Cloudflare) has no ops unit. engine-flexibility §7.2 still lists online play with a friend as "Not yet".
*Fix:* add a friendship consent model across families to the data and app lanes, write the hosting ADR before G0, schedule live play after G3 (start with ghost runs, which need no live layer), and fix the "Not yet" row.

**H12. The calendar no longer holds.**
Today's scope has no work units: the blocks and the registry, about eight more physics modes and four cameras, the toon3d pipeline, Lumen bots for each control scheme, the 20-game parity set, the image pipeline, the Cloudflare live layer, the background build service and the Wishbox app design. The reviewer's estimate is 25 to 45 extra weeks, for 70 to 90 in total.
*Fix:* re-baseline in an ADR, and cut for R0:
- Open families in waves of 3 to 4, each gated on its Lumen checker.
- 2D modes plus `char3d` first, with Rapier later.
- Images limited to backdrops and sprites at first, with layer splitting left out.
- Ghost runs before live play.
- World packs made by hand with an agent CLI before the job runner exists.
- Drop the R1-only units from R0.

## Medium

**M1. A world unit can't be both pixels and metres.** 2D numbers are pixels of the 960 × 540 viewport (`speed: 220`, `range: 150`), and the 3D spike is in metres. "Make it 3D" keeps the rules unchanged, so it's off by about 50 to 100 times. *Fix:* one world unit for both, such as 1 unit = 1 tile, about a metre. Pixels per unit becomes a look setting, every stop and cap is restated in that unit, and a test checks that a side-view game and its 3D version get the same Lumen facts.

**M2. Op paths can't reach much of the block structure.** `states.states` is a map keyed by state names the model writes. Transitions, action lists, HUD entries and behaviours have no ids, so a single `by: 1` can't be changed by an op. Behaviour ids are implicitly their `use` name, so two `seek` behaviours collide. Dotted ids inside strings bring back the slash paths E1 removed. *Fix:* every list element gets an id, generated deterministically by the schema; the state map becomes an array; every cross-reference is a `Ref` field; and a fuzz test checks that every field can be reached by a path.

**M3. How modules connect to blocks isn't defined.** "A module used as a rule's action" has no handler and breaks B14 ("no kernel call ever enters the interpreter") and the per-phase batching the fuel model assumes. The goose module reads a state machine and writes a behaviour target, and neither is in the reads and writes vocabulary. Its probe runs in a library scene that has no goose. *Fix:* a rule may only `emit` an event a module declares, handled in that module's `onEvent` under the normal phase order. Add a module API for stats, slots, states and events with declared reads and writes. Probes run against the current game with the module removed.

**M4. Rollback won't fit the low-end frame budget.** A friend in another city is about 80 to 150 ms away, which is 5 to 9 steps. With 2 to 4 steps of input delay, one late input means re-running 3 to 6 steps in a frame, over budget on tier 2 and worse on tier 3. The rollback snapshot isn't in the memory table, and predicted steps would play sounds, particles and text twice. *Fix:* add rollback snapshots to the memory table and a gate for re-running K steps within X ms. Allow 30 Hz with a longer delay on tier 3. Mark host events as predicted or confirmed, and play cosmetic cues once per step and event key.

**M5. Running sim.wasm in a Durable Object has unstated limits.** Workers likely can't compile WebAssembly from bytes at run time, so every engine version still in use for live play must be bundled at deploy, against a script size cap. Workers also aren't in the determinism test matrix, yet their hashes would decide resyncs. The reviewer marked both as worth checking against current Cloudflare docs. *Fix:* add workerd to the per-commit matrix, limit live play to the current engine versions (older games upgrade first), and confirm the limits in the hosting ADR.

**M6. The build plan still blocks generated art, and the new image pipeline conflicts with itself.**
- Text painted into images (titles, signs) gets around the rule that every visible string is checked.
- A three-layer backdrop (about US$0.16 to 0.20) breaks `new_game = 0.20` and most of the daily allowance.
- "Human review before anyone sees the image" contradicts "never waiting on art".
- An art swap-in creates a version outside any turn.
- The provider measurement went through Replicate, which isn't the production path.

*Fix:* add an image lane:
- OCR on every image, and block any text that wasn't asked for;
- the art arrival queued like a turn, as a server `set` on the look path;
- human sampling after delivery, not before;
- re-priced cost budgets;
- the provider and model in the art cache key;
- style prompts tuned for both providers;
- the production latency measured directly against the provider.

**M7. World packs carry simulation data but have no format, version pin or hash.** Collision, anchors and spawn points from a pack would change under existing verdicts and tapes. Realistic scenery means triangle meshes, which no planned mode collides with. There are no 3D budgets for triangles, draw calls, the toon outline pass or mesh memory on low-end devices. *Fix:* add `pins.worldPack` as a content hash, include the pack's simulation part in `simHash`, keep pack collision to heightfields, boxes and convex hulls checked at build time, and add per-tier pack detail levels and 3D budget lines.

**M8. Interactive screens in the View block would be drawn in WebGL, which the accessibility design rules out.** Choices, panels, the code lock and the bag would be unreachable by screen readers and keyboard focus, with no text-input path. *Fix:* the simulation emits widget state as data. The host renders interactive widgets as DOM overlays that return input as pad or choice actions, and the WebGL renderer draws only decorative HUD.

**M9. Safety lints cover modules only, but blocks can now build the excluded mechanics.** A rule like `when: input, if: chance(0.1), do: coins +100` is a slot machine made of blocks, and gacha is out (taxonomy line 118). Dialogue, endings and quiz answers multiply the model-written text, and quiz answers shown to children have no correctness check. *Fix:* run the "reward behind random input" lint over rules and spawners, cap text volume per age band, and take quiz answers from a vetted bank or a second-model check.

**M10. The worked examples hide the hard parts in opaque named atoms.** In Ember Hill, `plan:eight-waves`, `keep: "path-open:spring"` and "spark, shell, moth are beetles with other stats" (only a comment) put the defend game's real content where neither the model nor ops can edit it. "More beetles in wave 3" or "a beetle that splits" can't be expressed. Anchors such as `open-ground` come from nowhere. Several atoms used in the examples (`move-stat`, `stat-changed`, `state-timeout`, `schedule-end`, `follow`, `distance`) are missing from the vocabulary list. *Fix:* write wave rows as data in the Schedule block, allow stat overrides per thing, have spaces or generators declare their anchors, and make the examples compile as CI fixtures. Before SCH-1, port Ember Hill fully, with no opaque atoms.

**M11. Layout provenance is both stored and not stored.** The examples carry `from: "gen:garden-yard", seed: 4` and edit it, but build-plan says provenance isn't stored. *Fix:* store `{generator, version, seed, params}` alongside the resolved output, so ops on them re-resolve. Spawners that run during play use seeded queries inside the simulation.

**M12. The studio UI and acceptance flows still describe a platformer, and the app-reskin rule contradicts the brand direction.** production-plan's thirteen cards (hero with a jump arc, foes, map) and the platformer walkthrough used as the acceptance test don't cover defend, rhythm, story or race games. model-language §8 and §9 and lang#31 make the app's look come from the game's world, the opposite of the neutral Wishbox app. Nothing says how Wishbox relates to Wishbox, Boo and Lumen. *Fix:* cards become widgets backed by blocks (stats, schedules, slots, graphs, controls), add one walkthrough script per family as it opens, drop the reskin rule, move finish palettes out of `packages/brand`, and write a short naming and brand ADR.

**M13. Goal-less games conflict with "every game keeps one clear goal".** The sandbox and toys family has no goal, yet engine-flexibility §7.2 says every game has one, and "doing nothing must lose" is a standard check. *Fix:* sandbox games get look and performance checks only, and are exempt from the goal checks.

## Suggested order

1. Rule semantics, and the template, instance and player model (H2, H3, M2, M3). These shape every other format.
2. The units and mode-collision contracts, the multi-seat pad and O10 (M1, H9, H4).
3. The ADRs, and rewriting build-plan §3 and its tests to match (H1, H7, M11, M13).
4. The blocks spike, the thin slice, and the release definitions (H6, H10).
5. Re-baseline the calendar with the R0 cuts (H12), then the Lumen subset (H5), Rapier or the in-house solver (H8), and the image, live-play, pack and accessibility work (M4 to M9) in their lanes.
