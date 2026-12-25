# One game, end to end: the apple goose

Written 2026-12-24. This follows one game from a kid's first sentence to its later versions: what the model writes, how the engine core runs it step by step, how Lumen checks it, what the kid plays, and how later requests change it. It uses the generic blocks and vocabulary from [engine-flexibility.md](engine-flexibility.md) section 5. None of this runs yet; it's the design traced through one example, with the parts that are still open marked as such.

**Status, 2026-12-24.** This walkthrough follows the specs in [spec/](spec/), and where they and this page differ, the spec is the reference. Lengths and speeds are in world units here and in the specs (kernel-contracts.md section 1.4), so the numbers agree. The specs:

- the recipe forms (templates, stat owners, selectors, players, ids and ranks, layout provenance): [spec/things-and-players.md](spec/things-and-players.md), whose section 9 writes this game's solo and two-player versions;
- conditions, rule order, the cascade within a step, outcome claims and cost: [spec/rules.md](spec/rules.md), whose section 12 has the steal and catch in their stored form;
- world units, the multi-seat ABI and cameras: [spec/kernel-contracts.md](spec/kernel-contracts.md);
- the module in section 9.4: [spec/modules-and-blocks.md](spec/modules-and-blocks.md) section 8;
- Lumen's goals, effect graph and traps: [spec/lumen-composed.md](spec/lumen-composed.md), whose section 11 has this game's trap and its test cases;
- the turn: [spec/releases-and-turns.md](spec/releases-and-turns.md) sections 2 to 6;
- art: [spec/art-pipeline.md](spec/art-pipeline.md); live play: [spec/live-play.md](spec/live-play.md).

Recipes here are written the way the model writes a draft: selectors and conditions in the text form of rules.md section 2.2, which the schema parses into stored trees, and with the ids and ranks the schema generates left out. Lengths are world units (1 unit is about a metre, kernel-contracts.md section 1), converted from the prototype at the 48-pixels-per-unit default of kernel-contracts.md section 1.3, with section 1.4's table of restated stops. This page's copy of the recipe is the canonical one: section 7.1 names it as a CI fixture. Kid-facing lines are spoken by the builder, the role older docs call Boo; ui-and-brand.md section 6 proposes the name Hatch, pending Naib.

The game was chosen because its main mechanic, a goose that steals your apples and has to be chased to get them back, isn't a genre. No preset covers it, so it shows how a new mechanic is built from generic blocks.

## Contents

1. The request
2. Interpreting it
3. What the model writes
4. From recipe to engine
5. One step inside the core
6. The steal, frame by frame
7. Lumen's review
8. What the kid sees and plays
9. Later requests
10. What this example shows
11. Open decisions

---

## 1. The request

A kid aged 8 types, or says to the builder:

> a hedgehog collecting apples in a garden but a naughty goose keeps stealing them

## 2. Interpreting it

The words pass the safety check (no unkind words, no personal details). The router sees there's no current game, so the request is a `new-game` turn (releases-and-turns.md section 2.1). The first model call turns the words into an intent, a small structured object the rest of the turn works from:

```ts
const intent = {
    facets: { space: "top-down", control: "character", verbs: ["collect", "chase"],
              physics: "free2d", goal: "collect", pressure: "thief", structure: "one-screen",
              players: "solo" },
    cast: { hero: "hedgehog", foe: "goose" },
    things: ["apples", "garden"],
    mustHave: ["a hedgehog", "a goose", "the goose steals apples"],
    niceToHave: ["naughty"],
    avoid: [],
};
```

Facets describe the request for picking a base; they aren't recipe fields, and the recipe has no goal enum: goals are rules that claim `win` or `lose`. The only goal field is `meta.goal: "none"`, which a toy with no such rule sets (rules.md section 11); this game has goals, so it doesn't. Two readings would give different games: does a stolen apple vanish, or can you get it back? The model picks the more playful one (you chase the goose to get it back), because a mechanic where the kid only loses things has nothing to do. It doesn't need to ask, since either reading makes a fair game and the kid can change it later. The builder's acknowledgement comes from a template (D17): "A garden, a hedgehog and a sneaky goose. Building it now."

## 3. What the model writes

A new game arrives in two versions (releases-and-turns.md section 3).

**Version 1** comes from the same fast call that wrote the intent. It picks the nearest golden game, a top-down collect game, and sets the kid's cast, world and numbers on it, with no tools and no free-form recipe. The server copies the base, applies those `set` ops, resolves the layout from the base's certified seeds, runs Lumen's quick review and commits. The kid is playing a garden with a hedgehog and apples within the first-playable objective. No preset has a thief, so the server's `dropped` list carries the third must-have, and the builder says so plainly: "Here's your garden and your hedgehog. The goose that steals apples is in the next version."

**Version 2** starts as soon as the intent exists, while the kid plays version 1. The model looks up what it needs with the tools:

- `catalog("behaviour", "steal run away")` returns `seek`, `flee` and `wander`, with their parameters.
- `catalog("event", "touch")` and `catalog("action", "stat")` return `touch`, `change-stat` and `move-stat`.
- `example("thief")` returns no preset, so the model builds the mechanic from blocks.

It writes the recipe. Every field is from the eleven block types and the `players` and `events` sections; nothing in it is specific to geese, stealing or gardens. This is its first draft, with two mistakes that the next sections catch.

```ts
const game: Recipe = {
    meta: { title: "title" },
    players: { seats: [{ id: "p1", hero: "hedgehog" }], outcome: { sides: "solo" } },
    look: { world: "willow-bend", finish: "ink" },

    // gen:garden-yard declares seat-starts, open-ground, pond, nest-spot and garden-centre.
    spaces: [{ id: "garden", kind: "free",
               layout: { generator: "gen:garden-yard", version: "3", seed: 4,
                         params: { size: "medium", scatter: ["bush", "flowerbed"] } },
               resolved: { /* written by the generator, never by the model */ } }],

    things: [
        { id: "hedgehog", count: "per-seat", start: { anchor: "seat-starts" }, tags: ["hedgehog"],
          body: { mode: "free2d", r: 0.4, speed: 4.5 }, look: { character: "hedgehog" } },
        { id: "goose", count: "one", start: { anchor: "pond" }, tags: ["goose"],
          body: { mode: "free2d", r: 0.4, speed: 3.5 }, look: { character: "goose" } },
        { id: "apple", tags: ["apple"], body: { mode: "none", r: 0.25, sensor: true },
          look: { part: "fruit.apple" } },
        { id: "nest", count: "one", start: { anchor: "nest-spot" }, tags: ["nest"],
          body: { mode: "none", r: 0.6, sensor: true }, look: { prop: "nest" } },
    ],

    stats: [
        { id: "apples", on: { kind: "player" }, start: 0, min: 0, label: "Apples" },
        { id: "carrying", on: { kind: "thing", thing: "goose" }, start: 0, min: 0, max: 3,
          label: "Apples the goose has" },
        { id: "time", on: { kind: "game" }, start: 90, min: 0, perSecond: -1, label: "Time" },
    ],

    events: [{ id: "stole" }, { id: "caught" }],

    states: [{
        id: "goose-mind", on: { kind: "thing", thing: "goose" }, start: "wander",
        states: [
            { id: "wander", behaviours: [{ use: "wander", speed: 0.6 }] },
            { id: "sneak", behaviours: [{ use: "seek", target: "hero", speed: 0.8 }] },
            { id: "flee", behaviours: [{ use: "flee", from: "hero", speed: 1.0, prefer: "nest" }] },
            { id: "dazed", behaviours: [], leaveAfter: 2 },
        ],
        transitions: [
            { from: "wander", to: "sneak", if: "apples of owner(hero) >= 2", after: 4 },
            { from: "sneak", to: "flee", on: "stole" },
            { from: "flee", to: "dazed", on: "caught" },
            { from: "dazed", to: "wander", on: "state-timeout" },
        ],
    }],

    spawners: [{ id: "apples", make: "apple", at: "start", count: 12,
                 where: { anchor: "open-ground", pick: "even" },
                 placed: [ /* written by the schema: apples-1 to apples-12, each { id, at },
                              placed in open-ground with the layout seed (things-and-players.md 8.3) */ ] }],

    rules: [
        { id: "pick", when: { event: "touch", a: "hedgehog", b: "tag:apple" },
          do: [{ act: "change-stat", stat: "apples", by: 1 },
               { act: "remove", target: "other" }, { act: "play-effect", fx: "sparkle" }] },
        { id: "steal", when: { event: "touch", a: "goose", b: "hedgehog" },
          if: "in-state(self, goose-mind, sneak) && apples of owner(other) > 0",
          do: [{ act: "move-stat", from: { stat: "apples", of: "owner(other)" },
                 to: { stat: "carrying" }, by: 1 },
               { act: "emit", event: "stole" }, { act: "say", text: "honk" }] },
        { id: "catch", when: { event: "touch", a: "hedgehog", b: "goose" },
          if: "in-state(other, goose-mind, flee)",
          do: [{ act: "move-stat", from: { stat: "carrying", of: "other" },
                 to: { stat: "apples" }, by: "all" },
               { act: "emit", event: "caught", self: "other" }, { act: "play-effect", fx: "feathers" }] },
        { id: "stash", when: { event: "touch", a: "goose", b: "nest" },
          if: "in-state(self, goose-mind, flee)",
          do: [{ act: "move-stat", from: { stat: "carrying" }, to: { stat: "kept", of: "nest" }, by: "all" },
               { act: "set-state", machine: "goose-mind", to: "wander" }] },
        { id: "win", when: { becomes: "apples >= 10", each: "each-player" },
          do: [{ act: "win", who: "self" }] },
        { id: "lose", when: { event: "stat-zero", stat: "time" }, do: [{ act: "lose" }] },
    ],

    controls: [{ id: "move", scheme: "character", player: "each" }],
    view: { camera: { kind: "topDown", follow: "hero(viewer)", angle: 0 },
            hud: [{ widget: "counter", stat: { stat: "apples", of: "viewer" }, outOf: 10 },
                  { widget: "timer", stat: { stat: "time" } },
                  { widget: "counter", stat: { stat: "carrying", of: "goose" },
                    when: "carrying of goose > 0", icon: "goose" }] },

    text: [
        { id: "title", text: "Apple Goose" },
        { id: "honk", text: "Honk." },
    ],
};
```

A few things to notice:

- **No coordinates.** The garden comes from a layout generator, stored with its provenance beside the resolved output, and every placement names an anchor the generator declares (things-and-players.md section 8). The twelve starting apples are resolved against the layout seed and stored, so the kid sees the same garden every round.
- **The mechanic is three generic pieces:** a `States` block on the goose, a `move-stat` action that moves apples between two stats without creating or losing any, and rules on `touch` with conditions on state. The same pieces would make a raccoon that steals coins or a cloud that steals stars.
- **Owners, not dotted names.** `apples` belongs to each player and `carrying` to the goose. In `steal`, `self` is the goose (the party that matched `a`), so `carrying` needs no owner, and the robbed player is `owner(other)`. In `catch`, `self` is the hedgehog, so `apples` defaults to its owner (things-and-players.md section 9.1 explains each default).
- **Bodies say how they take up space.** `r` gives each body a round shape. The hedgehog and the goose are `free2d` bodies, which overlap each other by default (kernel-contracts.md section 2.5), so they meet with a `touch` and neither pushes the other. The apples and the nest are `none` bodies with `sensor: true`, so the animals pass through them and the pair raises a `touch`. These body forms are **Proposed (pending Naib)** in engine-flexibility.md section 5.4.
- **`hero` is a selector,** the player's controlled thing. With one seat it's one hedgehog, so the goose's `seek` and `flee` can target it directly.
- **The nest's `kept` stat isn't declared.** That's a validation error, and section 3.1 shows what happens to it.
- **The game has a trap,** which validation can't see and Lumen does (section 7).
- **Every number has a domain.** Speeds are stops from the catalogue (3.5 units a second is one of the goose's allowed speeds), so a later "make the goose faster" moves to the next stop.

### 3.1 Checking before saving

The model calls `check(draft)`, which runs the same validation the server will:

```
error: ["rules", { "id": "stash" }, "do", { "id": "move-stat" }, "to"]: stat "kept" is not declared.
       Declare { id: "kept", on: { kind: "thing", thing: "nest" }, start: 0, min: 0 },
       or remove the action.
```

The model adds the stat and calls `check` again, which passes. This happens inside the turn, before anything is saved. If the loop's budget ran out with checks still failing, the fallback would keep every must-have it could and the builder would name any it couldn't (releases-and-turns.md section 6); version 1 stays in play meanwhile.

## 4. From recipe to engine

The server saves nothing yet. It:

1. **Resolves layout.** `gen:garden-yard` runs with seed 4 and produces the garden's walls, bushes and flowerbeds, with ids for each element and the anchors it declares. The start spawner resolves to twelve apple positions in `open-ground`. Every anchor reference in the recipe is checked against what the generator declared.
2. **Validates the whole document**: ids, `Ref` fields, domains, the cardinality of every selector, caps, the pilot allowlist and the capability set for the `7-8` band.
3. **Admits it on cost.** Every condition atom, action, query and behaviour has a cost in work units. The validator builds the event graph (which triggers can raise which events) and rejects cycles and chains longer than the cascade cap, and the population analysis looks for rules that make more of what triggers them. Here no rule spawns anything, so the static worst case (four live templates, twelve apples, a handful of rules per event) fits the per-step block budget and the recipe is admitted without the stress suite (rules.md section 9).
4. **Compiles to the core's binary layout** (`schema.wasm`, then `sim.wasm`'s `load`). Each block becomes data the core already knows how to run:

| Recipe block | What the core builds |
|---|---|
| things | templates in rank order; the instance table as a structure of arrays: position, velocity, radius, tag bits, physics mode, owner seat, template index and spawn key |
| players | one seat, the outcome model, and per-seat results in the state hash |
| stats | a stats table: one row per (stat, owner), with min, max, value and change per step; player rows are allocated when the seat joins |
| states | a machine record per owner: current state, time in state, and transition rows compiled to condition bytecode, in rank order |
| behaviours | per-state behaviour lists: atom id, parameters, target selector bytecode |
| rules | rule records in `(phase, priority, rank)` order: trigger and filters, condition bytecode, an ordered action list |
| spawners | the stored start positions, made at load |
| controls | one `character` control per joined seat, reading that seat's pad |
| view, look, text | the render projection: camera framing, HUD bindings, looks and text ids. Not part of the simulation hash. The `topDown` camera has no yaw source, so it adds nothing to the simulation (kernel-contracts.md section 5.3) |

Conditions such as `in-state(self, goose-mind, sneak) && apples of owner(other) > 0` compile to typed bytecode with a cost per node. Their cost isn't fixed in advance, because selectors fan out over sets and events cascade; what bounds it is the per-step budget, the cap on rule firings, the cascade depth cap and admission above.

The core never sees the words "goose" or "steal". It sees a named instance with the tag bit `goose`, a state machine with four states, and a rule that fires on a touch between that instance and an instance of the template the seat controls.

## 5. One step inside the core

Every 1/60 s, `step()` runs the same phases, in a fixed order (rules.md section 4.1). The table follows the step at 9.0 s in section 6, where the goose reaches the hedgehog:

| Phase | What happens in this game |
|---|---|
| 1. Input | The host has written each seat's pad into core memory. The arrow keys or the touch stick are pushing up-right, and the `character` control turns that into the hedgehog's desired velocity: up to 4.5 units a second. |
| 2. Clocks and stats | `time` drops by 1/60. If it reaches 0, a `stat-zero` event joins this step's first wave. |
| 3. States | Condition transitions are checked. The goose entered `sneak` at 7.42 s, and `sneak` has no condition transition, only the event transition on `stole`, so nothing changes here. |
| 4. Behaviours | The goose's current state lists `seek` with target `hero` at 0.8 of its speed. The behaviour reads the hedgehog's position and sets the goose's desired velocity towards it. Behaviours never write position. |
| 5. Movement and collision | `free2d` moves both animals on the ground plane by their desired velocity, slides them along the garden's walls and bushes, and keeps them inside the yard. This is the only phase that writes position. |
| 6. Contacts | The collision pass reports each pair that started touching in this step, once: the goose and the hedgehog. A pair that was already touching in the previous step raises nothing (the touch reading below). |
| 7. Rules | The cascade runs (below). `steal` passes its condition and fires. |
| 8. Outcome | Outcome claims from the cascade are resolved. There are none this step. |
| 9. Frame | The core writes the frame list: each instance's look id, position, facing and pose flags, plus the HUD values. The renderer reads it; the simulation doesn't wait for it. |

**When `touch` is raised.** This walkthrough reads `touch` as raised once, in the step two bodies start to overlap, and not again until they have separated and touched again. This is rules.md section 4.2's rule ("Touch is raised once per contact", Proposed (pending Naib), its open decision 18), and engine-flexibility.md section 5.4 records the reading in the vocabulary. The trace in section 6 depends on it. In the step after `steal`, the goose has only just started to flee and the two bodies (radii 0.4 and 0.4) still overlap, so if `touch` were raised on every step of overlap, `catch` would fire at once and the steal would never show. Under that other reading, `catch` would need a guard that the vocabulary doesn't have yet, such as a minimum time in `flee`.

**The cascade.** Events are delivered in waves within the same step (rules.md section 4.3). Wave 0 holds everything phases 1 to 6 raised. Every rule runs in its fixed order against the wave's events, and the events its actions raise, such as `stole` or a `stat-changed`, go into the next wave of the same step. Event transitions in a `States` block run in the cascade too, so the goose starts fleeing in the step it steals. Because everything in one wave is simultaneous, the result never depends on which rule happened to be written first. The cascade ends when a wave is empty, and then the `becomes` conditions are checked once.

Randomness comes only from seeded streams: `wander` draws its turns from a stream keyed by the round seed and the behaviour's rank, so the same seed and inputs always give the same goose, and renaming anything doesn't change a draw.

## 6. The steal, frame by frame

Here is the first theft and one catch, as the core sees them. Times are from the start of the round, and the goose has been in `wander` since the round started.

| Time | What the kid sees | What the core does |
|---|---|---|
| 7.4 s | The hedgehog picks up its second apple | Phase 7: `pick` fires; the player's `apples` goes from 1 to 2 |
| 7.42 s | The goose stops pecking and turns towards the hedgehog | Phase 3 of the next step: `goose-mind` moves from `wander` to `sneak`. `after: 4` counts time in the current state (rules.md section 7), and the goose has been in `wander` for 7.4 s, so the transition fires on the first step the player has 2 apples |
| 9.0 s | The goose bumps the hedgehog. "Honk." | Phase 6: the pair starts touching. Wave 0: `touch(goose, hedgehog)`; `steal` passes and moves 1 apple, so the player has 1 and the goose carries 1; `stole` goes to wave 1. Wave 1: `goose-mind` takes `stole` and enters `flee` |
| 9.02 s | The goose runs off with an apple in its beak | Phase 4 of the next step: `flee` steers away from the hedgehog and towards the nest. The two can still overlap for a few steps, but the pair isn't new, so no `touch` is raised and `catch` doesn't fire |
| 10.5 s | The hedgehog catches up and taps the goose. Feathers fly | Phase 6: the pair starts touching again. Wave 0: `catch` passes (the goose is in `flee`) and moves all carried apples back, so the player has 2 again; `caught` goes to wave 1 with the goose as `self`. Wave 1: `goose-mind` enters `dazed` |
| 10.52 s | The goose sits down, dizzy | `dazed` has no behaviours, so the goose stands still for 2 s |
| 12.5 s | The goose gets up and wanders off | Phase 2 raises `state-timeout`; the cascade moves the machine back to `wander`, and its time in state starts again from 0 |

The player still has 2 apples, so the goose sneaks again at 16.5 s, once it has spent 4 s back in `wander`. That pause after a catch is what `after: 4` is for; before the first theft it has no effect, because the goose has been wandering since the start.

If the hedgehog doesn't catch it, the goose reaches the nest and `stash` moves its apples into `kept`, and those apples are gone for the round. Section 7 shows why that's a problem in the first draft and how the version that reaches the kid handles it.

## 7. Lumen's review

Lumen reviews version 2 before it's offered (lumen-composed.md).

**Goals from the rules.** `win` is a threshold goal for the one player, `apples >= 10`. `lose` fires on `stat-zero` for `time`, which gives the round a deadline of 90 seconds.

**The effect graph.** Lumen records every writer of what the goal reads, with its direction:

| Node | How it reaches `apples` | Counts towards the goal |
|---|---|---|
| `apples` | itself | yes |
| `carrying` | a move edge in `catch` | yes |
| apples on the ground | a harvest edge in `pick`, 1 per apple | yes, 12 at the start |
| `kept` | none: `stash` moves apples in and no rule moves them out | no |

Every write has a known sign and bound, so the goal is in the checkable subset, and its **potential**, the most apples the player could still reach, is `apples + carrying + apples on the ground`: 12 at the start against a target of 10.

**The trap check.** `stash` moves apples from a node that counts into one that doesn't, so it's a lowering edge and the potential can fall. Lumen writes the trap condition as a condition tree:

```
sum(apples of each-player) + carrying of goose + count(tag:apple) < 10
```

No fail rule covers it (the only lose rule is the timer), so Lumen runs its trap-seeking bot, which plays to drive the potential down: pick two apples so the goose starts sneaking, let it steal, and don't chase it. After three stashes, 9 apples are left against a target of 10 with most of the 90 seconds to go. That tape is a witness, and the first draft is blocked: "If the goose takes 3 apples to its nest, there aren't enough left to reach 10." This is case G1 in lumen-composed.md section 11.2.

**The fix.** The fix search has three generic fixes for a supply trap (lumen-composed.md section 11.1): end the round when it can't be won, give the nest a way out, or add more apples. It offers the first one first, and the walkthrough uses it, as lumen-composed.md section 11.1 and its open decision 21 propose (**Proposed (pending Naib)**). It keeps the rule that stashed apples are gone for the round and turns the stuck wait into a clear loss. The version that reaches the kid adds one rule, written from the trap condition:

```ts
{ id: "too-few-left",
  when: { becomes: "sum(apples of each-player) + carrying of goose + count(tag:apple) < 10" },
  do: [{ act: "lose" }] },
```

With 12 apples at load the condition is false, so the at-load baseline of rules.md section 4.4 doesn't fire it. When the third stashed apple brings the potential to 9, it fires in the same step, and the end card says why: "The goose hid too many apples in its nest." The fail rule's condition is the trap condition and it fires at once, well inside the 5-second wait limit, so every trap state ends the round and Lumen records a no-trap finding of the **checked** kind, by the covered check (case G2).

The second fix would also pass: a `raid` rule that lets the hedgehog take stashed apples back from the nest gives `kept` a move edge back to `apples`, no edge lowers the potential, and the static check passes (case G3). It keeps the round winnable for as long as there's time and gives the kid something to do about a stash. Which one the walkthrough shows follows lumen-composed.md decision 21, and section 11 here records the alternative.

**Other facts and hints.**

- The hedgehog's speed (4.5) is above the goose's flee speed (3.5). That's a **hint** for the planner and the fix search, never a guarantee: walls, bushes and the pull towards the nest decide whether a fleeing goose can be caught, so Lumen makes no claim from the ratio in either direction (case G6).
- Every apple position, the nest and the goose's area are reach sub-goals for the planner, decided by the reachability over-approximation of the `free2d` mode or by search.
- The `sneak` transition needs 2 apples, so the goose can't steal before there's something to steal.

**Then play.** Figures here are illustrative, since none of this runs yet.

- The **planner bot** plays seeds 1 to 8. It collects apples on the shortest tour and chases the goose whenever it steals, so stashes stay rare. A winning tape on every seed makes the claim **Proved**; a missed seed would make it Sampled.
- A **kid-like bot** for ages 7 to 8, with slower reactions and less precise steering, wins most seeds and sometimes loses apples to the nest. Its win rate decides whether the game sits in the age band's difficulty range, and the rounds it loses to `too-few-left` show how often a kid would see that end card.
- **Doing nothing** loses: the timer runs out with 0 apples.
- A **random-input bot** rarely wins, which shows the game needs the kid.

**Look checks** on rendered frames: the goose, the hedgehog, the apples and the nest are readable against the garden at phone size, and the nest isn't hidden behind a bush.

Other blocking findings go to the fix search the same way. Say the garden generator had put two apples behind a bush ring with no gap: Lumen reports "2 apples can't be reached", and the deterministic fix is to re-resolve with the next seed that the planner finishes, a `set` on the layout seed with no model call.

The verdict is cached by the version's simulation hash, together with the review build and config. Version 2 is then stored as offered, and the builder offers it at the end of the kid's current round.

### 7.1 The recipe as a CI fixture

**Proposed (pending Naib),** engine-flexibility.md section 13 item 16. This page holds the canonical copy of the solo goose game, and two fixtures are built from it:

- `goose-solo-draft`: the section 3 recipe with the `kept` stat that section 3.1 adds. Expected: case G1's outcome in lumen-composed.md section 11.2, a trap with a witness tape that blocks the version. Its `win` uses `becomes`, which case G7 says gives the same goal record as the `stat-changed` form.
- `goose-solo`: the same recipe plus `too-few-left` from this section, the version the kid gets. Expected: case G2, no trap, covered.

things-and-players.md section 9.1 explains the same game in stored form, and its numbers follow this page's. Cases G1 and G2 in lumen-composed.md section 11.2 run against these two fixtures, not that copy. Neither fixture compiles yet: both need the `touch` reading in section 5 (engine-flexibility.md section 13 item 11) and the body forms above (item 14) to be in rules.md and the registry.

## 8. What the kid sees and plays

The stage shows the garden, with library art painted in the Willow Bend world's ink finish, inside the neutral Wishbox app. The builder's line is written from the validated diff against version 1: "The goose is here. Collect 10 apples before time runs out. If the goose steals one, chase it and tap it to get it back. Apples it hides in its nest are gone, and if too few are left to reach 10, the round ends."

The card under the stage reads as sentences with tappable numbers, generated from the blocks and their labels (ui-and-brand.md section 3):

> Collect **10** apples in **90** seconds.
> The goose starts sneaking after you have **2** apples. It runs at **slow** speed.

Each bold value is a control: tapping "slow" offers the goose's speed stops. Changing one is a `set` op, a new version, and a quick review, with no model call.

The kid plays with the arrow keys or the touch stick. Their run is recorded as a tape: the seed and the inputs per step, per seat. If they win, that tape is replayed against every later version after it commits.

## 9. Later requests

Each request below takes a different path through the system. Each one starts from the version reviewed in section 7, so the examples stay independent of each other.

### 9.1 "make the goose faster"

A parameter, so the router picks the `knob` class: one fast model call, no tools, and an op that moves to the next stop:

```json
[{ "op": "set", "path": ["things", { "id": "goose" }, "body", "speed"], "value": 4 }]
```

Lumen's quick review runs before commit. The goose now flees at 4 units a second against the hedgehog's 4.5, which is a thinner margin, and the speed ratio stays a hint: the claim still comes from the planner's tapes. The kid-like bot's win rate drops, and the card shows the game a difficulty step harder. After commit, the kid's winning tapes are replayed. If the one from the last round now loses at 58 s, because the goose escaped once, the version stays current and the builder says so after the round: "The goose is faster now. Your last run wouldn't win any more, so it's a bit harder. Want to undo that?"

If the kid asked for "super super fast", the next stop (5 units a second) is faster than the hedgehog. Lumen doesn't block that on the speeds alone. The planner's runs decide it. A goose that can't be caught can still be kept away from apples: it sneaks at 0.8 of its speed, 4 units a second against the hedgehog's 4.5, so the planner may still win every seed by staying out of its reach. If it can't, the claim drops to Sampled or Unknown, never Refuted on speed alone (case G6), and `too-few-left` still ends a round that can't be won instead of leaving the kid waiting. If the kid-like bot's win rate falls outside the age band, the card says it's much harder and the builder offers ops: also raise the hedgehog's speed, or let the hedgehog dash.

### 9.2 "add a dog that scares the goose away"

A new combination of blocks. It changes a `States` block, so it's a `structural` turn (releases-and-turns.md section 2.3). The model adds a thing and a transition:

```json
[
    { "op": "add", "path": ["things"], "value": { "id": "dog", "count": "one",
        "start": { "anchor": "garden-centre" }, "tags": ["dog"],
        "body": { "mode": "free2d", "r": 0.45, "speed": 3 }, "look": { "character": "dog" },
        "behaviours": [{ "use": "follow", "target": "hero", "distance": 1.25 }] } },
    { "op": "add", "path": ["states", { "id": "goose-mind" }, "transitions"],
      "value": { "id": "scared", "from": "sneak", "to": "flee", "if": "distance(self, dog) < 2.5" } }
]
```

`follow` and `distance` are registered atoms, so this is data only. Lumen notices something the kid might not have meant: a scared goose that hasn't stolen anything flees with nothing, so the dog makes stealing almost impossible. The review passes (the game is still finishable), but the kid-like bot's win rate puts the difficulty below the age band, and the builder offers a choice: "With the dog nearby, the goose hardly ever gets an apple. Want the dog to nap sometimes?" A yes adds a `States` block on the dog with an `awake` state that lists `follow` and a `nap` state with no behaviours, each left after a few seconds. No field in the schema was added for any of this.

### 9.3 "when I get all the apples a giant pie appears and the goose wants it too"

Structure and a new goal. The model replaces the win rule with a sequence, using rules, a spawn and a new state:

```ts
[
    { op: "add", path: ["things"], value: { id: "pie", tags: ["pie"],
        body: { mode: "none", r: 0.6, sensor: true }, look: { prop: "pie" } } },
    { op: "add", path: ["events"], value: { id: "pie-ready" } },
    { op: "remove", path: ["rules", { id: "win" }] },
    { op: "add", path: ["rules"], value: { id: "pie-time",
        when: { becomes: "apples >= 10", each: "each-player" }, if: "count(pie) == 0",
        do: [{ act: "spawn", make: "pie", where: { anchor: "garden-centre", pick: "random" } },
             { act: "emit", event: "pie-ready", self: "goose" }] } },
    { op: "add", path: ["rules"], value: { id: "eat-pie",
        when: { event: "touch", a: "hedgehog", b: "pie" }, do: [{ act: "win", who: "owner(self)" }] } },
    { op: "add", path: ["rules"], value: { id: "goose-pie",
        when: { event: "touch", a: "goose", b: "pie" }, do: [{ act: "lose" }] } },
    { op: "add", path: ["states", { id: "goose-mind" }, "states"], value: { id: "grab",
        behaviours: [{ use: "seek", target: "nearest(pie, from: self)", speed: 1.0 }] } },
    { op: "add", path: ["states", { id: "goose-mind" }, "transitions"],
      value: { from: "wander", to: "grab", on: "pie-ready" } },
    { op: "add", path: ["states", { id: "goose-mind" }, "transitions"],
      value: { from: "sneak", to: "grab", on: "pie-ready" } },
    { op: "add", path: ["states", { id: "goose-mind" }, "transitions"],
      value: { from: "flee", to: "grab", on: "pie-ready" } },
    { op: "add", path: ["states", { id: "goose-mind" }, "transitions"],
      value: { from: "dazed", to: "grab", on: "pie-ready" } },
]
```

A few details carry the meaning. `pie-time` uses `becomes`, so it fires on the step the tenth apple arrives, and `count(pie) == 0` keeps a second pie from appearing if the goose steals an apple and the kid gets back to 10. `pie-ready` sets the goose as its `self`, because a machine on an instance only takes events whose `self` is that instance. A transition names one `from` state, so the goose needs one row for each of its four states. `eat-pie` names `owner(self)` as the winner, which a solo game ignores and a two-seat game needs.

Lumen now derives two parts: the threshold `apples >= 10`, which gates the pie, and then a contact goal, the hedgehog reaching the pie before the goose does, with the goose's touch as a fail condition. It searches the race from the hedgehog's likely positions to the pie against the goose's, over the seeds, and checks the hedgehog can win it from most of the garden. If the goose is always closer, the fix search points the pie's spawn at another point anchor the generator declares, and the builder says so.

### 9.4 "the goose should remember where I usually go and wait there"

A module, through the `mechanic` class. Nothing in the vocabulary keeps a running average of where the hero has been, and a rule can't express one. The source below is modules-and-blocks.md section 8.2, which is the reference for it:

```ts
import { mechanic, param, state, need } from "@wishbox/mechanics";

export default mechanic({
    name: "lie-in-wait",
    about: "The goose learns where the hedgehog goes most and waits there",
    attach: "instance",
    params: {
        memory: param.stops([3, 6, 12], 6, "How long the goose remembers, in seconds"),
        near: param.stops([0.5, 1, 2], 1, "How close it waits"),
    },
    needs: {
        quarry: need.selector({ returns: "instance", most: 1 }),
    },
    state: { spot: state.vec(), samples: state.int() },
    reads: [{ field: "position", of: "self" }, { field: "position", of: "quarry" }],
    inputs: [],
    moves: {},
    random: [],
    says: {},

    onStep(ctx, self) {
        const quarry = ctx.select(self, self.needs.quarry);
        if (quarry === null) return;
        if (self.state.samples === 0) {
            self.state.spot = ctx.pos(quarry);
        } else {
            self.state.spot = ctx.vec.lerp(self.state.spot, ctx.pos(quarry), ctx.dt / self.params.memory);
        }
        self.state.samples = self.state.samples + 1;
    },

    onSteer(ctx, self) {
        if (self.state.samples * ctx.dt < self.params.memory) return ctx.steer.none();
        if (ctx.vec.distance(ctx.pos(self), self.state.spot) <= self.params.near) return ctx.steer.hold();
        return ctx.steer.towards(self.state.spot);
    },
});
```

The source names no recipe id. The model's ops add the module's entry, which binds the `quarry` need to `nearest(hero, from: self)` and carries its probe, then put the module first in `wander`'s behaviour list and set the goose's `combine` to `first`, so the module steers once it has learned for `memory` seconds and `wander` takes over whenever it returns `none()`. The States block alone decides when the module steers, so the module never reads the machine or its state names. modules-and-blocks.md section 8.3 gives the ops in full.

The probe runs on the current game, not a library scene: it sets the apple spawner's count to 0 so the goose stays in `wander` (`too-few-left` is then true at load, so by rules.md section 4.4 it never fires during the probe), has the hedgehog circle one corner for 20 seconds and then walk to the opposite corner, and expects the goose near the first corner at 20 s and still closer to it at 22 s. It runs once with the module and once with it removed, so it proves the module does something. Lumen then reviews the game with the module, measuring its fuel per step on every review tape, and reports Sampled where the goose's route matters, since its steering isn't a fact the effect graph can compute. Its parameters become card lines: "The goose remembers where you go for **6** seconds" and "It waits **close** to that spot". Later "make it remember longer" is a `set` on the `memory` parameter, with no new code.

The module raises no events and writes no stats, slots or states. It only returns a steering output that the kernel combines like any behaviour's, so collision, the steal and catch rules, and the trap check work as before.

### 9.5 "make the garden out of candy"

Art. Nothing in the simulation changes, so the rules aren't reviewed again. The model writes an art request (art-pipeline.md section 3):

```ts
{ kind: "backdrop", describe: "a garden made of candy: liquorice fences, lollipop trees, a sugar path",
  match: { world: "willow-bend", finish: "ink" }, target: ["look", "backdrop"] }
```

It asks for no layers (layered backdrops are out of R0 on cost) and no text (no image in the pilot may show any). The turn commits with the backdrop's art slot `pending`, and the stage switches at once to library pieces that are close (pink ground, round trees), with a small "painting your candy garden" note. The image lane checks the description, generates the image with the ink style pack on Nano Banana 3, runs the classifier and OCR, matches the palette and runs the look checks. If the candy path is too close in colour to the apples, the contrast check catches it and the palette match shifts the path's colour. The image then arrives as a server version that sets only the art slot, queued behind any turn in flight; its simulation hash is the parent's, so Lumen's verdict and the kid's tapes carry over. No person reviews it before the kid sees it. In R0, Naib sees it afterwards on the daily review page and can recall it.

### 9.6 "make it 3D" and "play with my friend"

**3D** is a `structural` turn: ops on the camera, the physics modes and the finish.

```json
[
    { "op": "set", "path": ["view", "camera"],
      "value": { "kind": "follow", "follow": "hero(viewer)", "dist": 6, "height": 3 } },
    { "op": "set", "path": ["things", { "id": "hedgehog" }, "body", "mode"], "value": "char3d" },
    { "op": "set", "path": ["things", { "id": "goose" }, "body", "mode"], "value": "char3d" },
    { "op": "set", "path": ["look", "finish"], "value": "toon3d" }
]
```

The space doesn't change. A top-down game already moves on the ground plane, in x and z, which is the plane a 3D version uses, and `char3d` works in a free area (kernel-contracts.md sections 1.2 and 2.6), so no position is remapped and the layout isn't re-resolved. Speeds and sizes keep their numbers, because both versions use the same world unit: the hedgehog still walks at 4.5 units a second, and the follow camera sits 6 units behind it. The stats, rules, states and the module are unchanged, since none of them mentions a dimension. The looks switch to the toon 3D forms of the same characters.

One thing does change in the simulation: a `follow` camera turns with its target's heading, so the `character` control becomes camera-relative, and the seat's camera rig (its yaw and pitch) becomes simulation state, stepped and hashed (kernel-contracts.md section 5.3). Distance and height stay framing, in the look. Lumen reviews the version as a sim change. kernel-contracts.md section 1.6 makes this pair a test: every length and speed fact equal within 1%, the same claim class, and the same bot outcome on seeds 1 to 8. The kid's 2D tapes are replayed after commit like any others, and since the same stick push now means a direction relative to the camera, most of them won't win any more; the builder says that once, not per tape.

**Two players** is the edit in things-and-players.md section 9.3, which is the reference; the ops below are the same, with selectors in the text form rather than the stored form. The model adds a seat and changes what assumed one hedgehog:

```json
[
    { "op": "add", "path": ["players", "seats"], "value": { "id": "p2", "hero": "hedgehog" } },
    { "op": "set", "path": ["players", "outcome"],
      "value": { "sides": "each-player", "ends": "first-win",
                 "rankBy": { "stat": "apples", "order": "high" } } },
    { "op": "set", "path": ["states", { "id": "goose-mind" }, "transitions",
                            { "id": "wander-to-sneak" }, "if"],
      "value": "any(each-player, apples >= 2)" },
    { "op": "set", "path": ["states", { "id": "goose-mind" }, "states", { "id": "sneak" },
                            "behaviours", { "id": "seek" }, "target"],
      "value": "nearest(hero, from: self)" },
    { "op": "set", "path": ["states", { "id": "goose-mind" }, "states", { "id": "flee" },
                            "behaviours", { "id": "flee" }, "from"],
      "value": "nearest(hero, from: self)" },
    { "op": "remove", "path": ["rules", { "id": "lose" }] },
    { "op": "remove", "path": ["rules", { "id": "too-few-left" }] },
    { "op": "add", "path": ["rules"],
      "value": { "id": "time-up", "when": { "event": "stat-zero", "stat": "time" },
                 "do": [{ "act": "end" }] } },
    { "op": "add", "path": ["spawners"],
      "value": { "id": "more-apples", "make": "apple", "every": 4, "limit": 6,
                 "where": { "anchor": "open-ground", "pick": "far-from", "from": "hero",
                            "clearance": "small" } } },
    { "op": "add", "path": ["view", "hud"],
      "value": { "widget": "scores", "stat": { "stat": "apples", "of": "each-player" } } }
]
```

- **Seat p2** gets its own hedgehog when its join is applied at step 0, because `hedgehog` is per-seat, at the second point of the generator's `seat-starts` anchor. The `move` control is `player: "each"`, so p2 gets a control with no op. Adding a second `hedgehog` thing would be an error: things are templates and ids are unique.
- **`apples` needed no change.** It was already a player stat, and `pick`, `steal`, `catch` and `win` already name the right player through their owners. A hedgehog that catches the goose gets the apples, whoever lost them.
- **The outcome** makes each player a side. The first to reach 10 wins, and two players reaching 10 in the same step share first place. When time runs out, `end` ranks both by apples, and equal counts are a draw.
- **`too-few-left` goes.** With two players, a round where 10 is out of reach still has a ranked `end` to play for, so lumen-composed.md section 9.4 treats that as an information finding, not a trap, and a `lose` would cut short a round both kids can still play for rank. The refill spawner below (fix 3) and `time-up` replace it, as lumen-composed.md section 11.1 says for this version (case G9).
- **The goose** starts sneaking once either player has 2 apples, and chases and flees from whichever hedgehog is nearer. `hero` with two seats is a set, and a behaviour target needs at most one instance, so validation would have reported each of these with this fix (things-and-players.md section 9.2).
- **More apples.** Twelve apples between two players would often leave neither able to reach 10, so a spawner keeps up to 6 on the ground, one every 4 seconds away from the hedgehogs, with positions drawn from the round seed inside the simulation.
- **The HUD** keeps each device's own counter, and adds a score row for both players. The camera already follows `hero(viewer)`, so each kid's device follows their own hedgehog.

Lumen claims finishability per side, checks that the two seats are interchangeable (both per-seat, a control for each, and fair start points), and plays 20 seed pairs with the seats swapped, expecting each seat's win share between 0.3 and 0.7 (lumen-composed.md section 9).

Online, a `Session` object relays both kids' inputs stamped with the step they apply to, each device runs the same `sim.wasm` with a pad per seat, and the object compares state hashes (live-play.md section 4). Ghost runs come first: "beat my time" replays a sibling's tape beside the kid's own run with no live connection. Live play between two devices in the family comes once the live layer is built and the hosting ADR is merged, and with a friend from another family only after both families' grown-ups have approved the friendship, from R1 (live-play.md sections 2 and 3, pending Naib's adoption of the release structure).

## 10. What this example shows

- **A new mechanic without a new field.** The goose's stealing, fleeing, being caught, waiting, and chasing a pie are all `States`, `Stat`, `Rule` and `Behaviour` blocks over registered atoms. Only "remember where the hero goes" needed a module, and it plugged into the same blocks through a declared need and a behaviour entry.
- **Most turns are small.** Of the six follow-ups, the faster goose was one op, the dog and the pie were a handful of ops each, the candy garden was art only, the memory was a module, and the 3D and two-player changes were ops on the camera, bodies, players, controls and a few selectors.
- **Lumen's checks come from the rule graph.** The goal, the potential and the trap come from who writes what, not from a goal name, and that's how the first draft's trap was found and its fix confirmed. Speeds are hints, the pie race comes from search, and the module's probe and fuel give evidence where there's no proof.
- **Tapes keep earlier wins honest.** Every winning run is replayed against the next version after it commits, so a change that makes the game harder is reported in plain words without slowing the turn.

## 11. Open decisions

All **Proposed (pending Naib)**:

1. **The trap fix shown here.** The walkthrough uses the `too-few-left` lose rule (fix 1, case G2), following lumen-composed.md section 11.1 and its decision 21, so stashed apples stay gone and the round ends when 10 can't be reached. The alternative is a `raid` rule that lets the hedgehog take stashed apples back (fix 2, case G3), which keeps the round winnable while time remains. Either passes the trap check; if Naib prefers `raid`, lumen-composed.md decision 21 and sections 7, 8, 9.1 and 9.6 here change together.
2. **When `touch` is raised.** Once, in the step a contact starts (section 5). The steal and catch in section 6 depend on it. rules.md section 4.2 now carries the line, including the spawned-onto-overlap case (a spawned instance's first step with contacts, after the next Movement phase, counts as a start), as its open decision 18; what's pending is Naib's decision, not a missing spec line.
3. **Each later request starts from the section 7 version,** so the examples don't depend on each other. Combining them (the pie with two players, for example) is left to the specs.
4. **"Make it 3D" keeps the space,** because a top-down free area already sits on the ground plane and `char3d` works in it. A garden with height would be a re-resolved layout or a world pack, with the anchor check that follows.
5. **The canonical copy and its fixtures.** This page's recipe is the canonical solo goose game, with `goose-solo-draft` and `goose-solo` as CI fixtures (section 7.1, engine-flexibility.md section 13 item 16).
6. **How bodies take up space.** `r` for a round shape, `sensor: true` for a body others pass through, as the apples and the nest use (section 3, engine-flexibility.md section 13 item 14).

Settled elsewhere and not repeated here: the text form of conditions and its grammar (rules.md section 2.2), the atoms used above (engine-flexibility.md section 5.4), and how the builder explains a blocked version, which belongs to the line writer's templates (releases-and-turns.md section 6).
