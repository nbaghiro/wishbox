# The language the model writes

Written 2026-12-22, rewritten 2026-12-24 to match the generic blocks and the specs in
[spec/](spec). This page describes what the model sees and writes when it makes or changes a
game, a world, a mechanic or a piece of art, and how much room that leaves. It doesn't own any
format. The recipe, the ops and the module format are defined in build-plan.md section 3 and
in the specs: [spec/things-and-players.md](spec/things-and-players.md) (templates, players,
selectors, paths), [spec/rules.md](spec/rules.md) (rules, conditions, the step),
[spec/modules-and-blocks.md](spec/modules-and-blocks.md) (modules),
[spec/kernel-contracts.md](spec/kernel-contracts.md) (units, modes, cameras, seats),
[spec/releases-and-turns.md](spec/releases-and-turns.md) (request classes and tools) and
[spec/art-pipeline.md](spec/art-pipeline.md) (art requests). Where this page and a spec
disagree, the spec wins. build-plan.md section 3 was rewritten on 2026-12-24 to match the
specs (review finding H1), so the two now describe the same formats.

What is settled comes from Naib's decisions of 2026-12-24 (engine-flexibility.md sections 5,
10, 11 and 13, recorded as D20 to D26 in build-plan.md section 1.4): every game is built from eleven generic blocks over a registered vocabulary,
with no genre-specific fields; 2D and 3D are one platform with no `dims` flag; multiplayer is
online with approved friends; generated images are in scope and never touch the simulation;
and the app is a neutral Wishbox-branded platform whose art styles belong to games. Choices
this page makes that need Naib are marked **Proposed (pending Naib)** and listed at the end.

## 1. One schema, five things to write

Everything the model produces is typed by one generated declaration file, built from the Rust
`schema` crate and the vocabulary registry. There is no separate language for worlds, games or
art. The model writes TypeScript-shaped data and, where it needs behaviour, a module in a
strict TypeScript subset, and the same validator reads all of it.

| What | Form | When |
|---|---|---|
| **A recipe** | a typed JSON document made of the eleven blocks | a new game from a sentence (version 2 of the `new-game` class) |
| **Ops** | a list of typed edits to a recipe, addressed by ids | almost every later turn |
| **Mechanic modules** | a module in the TypeScript subset, plus its entry in the recipe | logic the blocks can't express |
| **Art** | parts and shapes as data, or an `ArtRequest` for a generated image | a look the catalogue doesn't have |
| **The turn result** | ops, art requests, card requests and at most one question | every turn |

The builder's line to the kid isn't in the model's structured output. An acknowledgement comes
from a template, and the real line is written from the validated diff (build-plan.md D17). The
kid-facing name of the builder (Hatch, which replaces Boo) is proposed in
[spec/ui-and-brand.md](spec/ui-and-brand.md) section 6, so this page says "the builder".

Ops and recipes cover nearly every turn. Modules and new art come in only when data can't
express what the kid asked for. Data is versioned and cheap to check, while modules and
generated art cost more to check and to run.

## 2. What the model is given

The prompt carries a short, stable index. The details are fetched with tools, so the prompt
stays small and cacheable as the vocabulary grows.

**The index** is generated from the registry, one slice per capability set (build-plan.md E5):
the router, `knob` and `content`, `structural`, `mechanic`, and the two versions of
`new-game`. A slice lists only what exists and is allowed for its class, and the validator
enforces the same set. The version 1 `new-game` slice also lists the golden games and presets
with their facets, generated from the catalogue (releases-and-turns.md section 3.1); no other
slice carries families or facets. An excerpt of the `structural` slice:

```ts
// wishbox.d.ts index, structural slice (excerpt)
// Recipe: players, spaces, things, stats, rules, states, schedules, spawners, slots, graphs,
//   controls, view, events, modules, look, text, meta. Lookup: schema("Recipe")
// Things are templates: count is "one", "per-seat" or made by spawners. Lookup: schema("Thing")
// Stats have an owner kind: game, player, team, thing or tag. Lookup: schema("Stat")
// Selectors: self, other, game, owner, instigator, hero, each-player, player:<n>, tag:<name>,
//   a thing id, and set queries such as nearest(hero, from: self). Lookup: schema("Selector")
// Conditions are written as text, e.g. apples of owner(other) > 0. Lookup: schema("Cond")
// Events: touch, collect, stat-zero, stat-changed, state-timeout, schedule-end, input, ...
// Actions: change-stat, set-stat, move-stat, spawn, remove, put-in-slot, take-from-slot,
//   set-state, emit, say, play-effect, win, lose, end, ... Lookup: catalog("action", q)
// Behaviours: patrol, chase, flee, wander, seek, follow-flow, follow-path, ...
//   Lookup: catalog("behaviour", q)
// Physics modes, per thing: none | grid | plat2d | free2d | char3d | vehicle | forces |
//   rigid | rope | ballistic | path
// Spaces: tiles, free, path graphs, heightfields, lanes, rooms, boards, planets; made by a
//   generator (gen:*) or a world pack (pack:*). Lookup: catalog("generator", q)
// Cameras: side | topDown | fixed | iso | orbit | rail | follow | chase | firstPerson
// Controls: character | cursor | place | choose | code | bag | lanes | steer | aim | watch
// Widgets, HUD: counter, meter, hearts, timer, label, scores, ... Overlays: choices, palette,
//   code, bag; panels: panel. Lookup: catalog("widget", q)
// Presets: catalog("preset", q). Parts: catalog("part", q). Finishes: ink | bold | soft | toon3d
// Units: 1 unit is one tile, about a metre. Never write a position: use anchors.
// Ops: set | add | remove | module, and place | rename (model-only). A path is an array of
//   field names and { id } selectors. Values must be in range or at a stop.
// When the blocks can't express it: a module (schema("Mechanic")). Art: schema("ArtRequest").
```

There is no `dims`, no goal enum and no list of game types in the index. A game is 3D because
of the space, modes and camera it uses (engine-flexibility.md section 10, build-plan.md D22), and its goals are its
`win` and `lose` rules (rules.md section 3.1). The only goal field is `meta.goal: "none"`, which a
sandbox or toy must set when no rule claims `win` or `lose`, and which a recipe with such a rule
must not set (rules.md section 11, build-plan.md O19). A sandbox is written like any game, with
that one field and no outcome rules; Lumen then skips the goal checks and keeps the look and
performance checks.

**Tools the model can call during a turn.** Which classes get which tools is set in
releases-and-turns.md section 2.1: `knob`, `content`, `difficulty` and `explain` get none and
work from context the server assembles; `structural` gets every tool except `probe`;
`mechanic` gets all seven; version 2 of `new-game` gets all of them, with `probe` only when
its draft has a module.

| Tool | Returns |
|---|---|
| `schema(name)` | the full declaration, with doc comments, for one type |
| `catalog(kind, query)` | matching atoms, presets, generators, parts, sounds or world packs, with their parameters and domains |
| `example(query)` | a worked recipe, op list or module from the golden games |
| `spec.get(id)` | one block or space from the current game, in full |
| `check(draft)` | type errors, validation errors and lint findings, without saving anything; each error names a path, the reason and a fix |
| `probe(module, test)` | runs a module's probe on the current draft, with and without the module, and returns both traces on a failure (modules-and-blocks.md section 6) |
| `look(draft)` | a still of the draft and the look checks (contrast, readability) as text, with the image attached only when a check fails |

`check`, `probe` and `look` let the model fix its own mistakes before the kid sees anything.

## 3. A game from a sentence

The kid says: "a snowy mountain where my cat collects gems and an owl tries to catch her".

A new game comes in two versions (releases-and-turns.md section 3). Version 1 is a golden or
preset base with the kid's cast and look, ready in a few seconds. Version 2 is the full build
below, written in the background with tools and offered when it passes review.

```ts
const game: Recipe = {
    players: {
        seats: [{ id: "p1", hero: "cat" }],
        outcome: { sides: "solo" },
    },

    look: { world: "lantern-peaks", finish: "ink" },

    // As the model writes it; the schema fills layout.version and resolved (things-and-players.md 8.1).
    spaces: [{ id: "slopes", kind: "tiles",
               layout: { generator: "gen:platform-run", seed: 7,
                         params: { length: "medium", ledges: "many" } } }],

    things: [
        { id: "cat", count: "per-seat", start: { anchor: "seat-starts" }, tags: ["cat"],
          body: { mode: "plat2d", r: 0.4, speed: 4.5, jump: 13 },
          look: { character: "snow-cat" } },
        { id: "owl", count: "one", start: { anchor: "high-perch" }, tags: ["owl"],
          body: { mode: "forces", r: 0.5, speed: 3 }, look: { character: "owl" } },
        { id: "gem", tags: ["gem"], body: { mode: "none", r: 0.3, sensor: true },
          look: { part: "gem.round", colour: "sky" } },
    ],

    stats: [
        { id: "gems", on: { kind: "player" }, start: 0, min: 0, label: "Gems" },
        { id: "hearts", on: { kind: "player" }, start: 3, min: 0, label: "Hearts" },
        { id: "time", on: { kind: "game" }, start: 120, min: 0, perSecond: -1, label: "Time" },
    ],

    spawners: [{ id: "gems", make: "gem", at: "start", count: 12,
                 where: { anchor: "ledges", pick: "even" } }],

    states: [{
        id: "owl-mind", on: { kind: "thing", thing: "owl" }, start: "watch",
        states: [
            { id: "watch", behaviours: [{ use: "patrol", route: "owl-route", speed: 0.5 }] },
            { id: "swoop", behaviours: [{ use: "chase", speed: 1.0,
                target: { sel: "query", query: "nearest", among: { sel: "hero" },
                          from: { sel: "self" } } }], leaveAfter: 2 },
            { id: "rest", behaviours: [], leaveAfter: 3 },
        ],
        transitions: [
            { from: "watch", to: "swoop", if: "count(in-radius(self, 5, hero)) > 0" },
            { from: "swoop", to: "rest", on: "state-timeout" },
            { from: "rest", to: "watch", on: "state-timeout" },
        ],
    }],

    rules: [
        { id: "pick",
          when: { event: "touch", a: { sel: "hero" }, b: { sel: "tag", tag: "gem" } },
          do: [{ act: "change-stat", stat: "gems", by: 1 },
               { act: "remove", target: { sel: "other" } },
               { act: "play-effect", fx: "sparkle" }] },
        { id: "grab",
          when: { event: "touch", a: { sel: "thing", thing: "owl" }, b: { sel: "hero" } },
          if: "in-state(self, owl-mind, swoop)",
          do: [{ act: "change-stat", stat: "hearts", of: { sel: "owner", of: { sel: "other" } },
                 by: -1 },
               { act: "set-state", machine: "owl-mind", to: "rest" }] },
        { id: "win",
          when: { event: "stat-changed", stat: "gems", of: { sel: "each-player" } },
          if: "gems of self >= 12",
          do: [{ act: "win", who: { sel: "self" } }] },
        { id: "out-of-hearts",
          when: { event: "stat-zero", stat: "hearts", of: { sel: "each-player" } },
          do: [{ act: "lose", who: { sel: "self" } }] },
        { id: "time-up", when: { event: "stat-zero", stat: "time" }, do: [{ act: "lose" }] },
    ],

    controls: [{ id: "move", scheme: "character", player: "each" }],

    view: { camera: { kind: "side", follow: { sel: "hero", of: { sel: "viewer" } } },
            hud: [{ widget: "counter", stat: { stat: "gems", of: { sel: "viewer" } }, outOf: 12 },
                  { widget: "hearts", stat: { stat: "hearts", of: { sel: "viewer" } } },
                  { widget: "timer", stat: { stat: "time" } }] },
};
```

What to notice:

- **No coordinates.** The model names a layout generator, a seed and its parameters, and refers
  to anchors the generator declares (`seat-starts`, `high-perch`, `owl-route`, `ledges`). The
  generator writes the resolved space, which the model never writes (things-and-players.md
  section 8, build-plan.md D16). Start spawns are resolved against the layout seed when the op
  is applied, so the kid sees the same gems every round.
- **Numbers are world units.** The cat walks at 4.5 units a second and jumps at 13, both stops
  from kernel-contracts.md section 1.4, so the same numbers hold if the kid later asks for a 3D
  version.
- **Goals are rules.** `win`, `out-of-hearts` and `time-up` are ordinary rules whose actions
  are `win` and `lose`. Lumen reads them through the rule graph to decide what to check
  ([spec/lumen-composed.md](spec/lumen-composed.md)). There are 12 gems, nothing can take one
  away, and the target is 12, so this game has no supply trap; the timer makes doing nothing
  lose.
- **Ids for nested elements are left out.** The schema generates them (`change-stat`,
  `watch-to-swoop`) and allocates every rank, so the model never writes one
  (things-and-players.md section 7.2).
- **`hero` is a selector,** meaning a player's controlled thing, not a tag. With one seat it's
  the one cat; the owl's chase target is already `nearest(hero, from: self)`, so a second seat
  needs no change to it.

Everything here is a block, an atom from the registry or a value in its domain. The engine can
load it, and Lumen can review it.

## 4. Changes are ops

Most turns change a few values. A path is an array of field names and `{ "id": ... }`
selectors, with no numeric indices and no slash strings (build-plan.md E1). The server checks
each path against the class's `touches` scope (releases-and-turns.md section 2.3) and each
value against its domain. "Make the owl slower and put more gems up high":

```json
[
    { "op": "set", "path": ["things", { "id": "owl" }, "body", "speed"], "value": 2 },
    { "op": "set", "path": ["spawners", { "id": "gems" }, "count"], "value": 16 },
    { "op": "set", "path": ["spawners", { "id": "gems" }, "where", "anchor"], "value": "high-ledges" }
]
```

The stored ops are `set`, `add`, `remove` and `module`. Two more are model-only and are resolved
into stored ops before validation: `place`, which the schema turns into an `add` of a start
spawner and places against the stored anchors with the layout seed, writing the positions
into the spawner's `placed` list with no generator run (things-and-players.md section 8.3,
build-plan.md E4), and `rename`, which rewrites every `Ref` to an id (things-and-players.md section
7.4). There is no `move` op. An `add` takes an optional `after` to choose its position, and a
`set` on an element's `rank` with a position such as `{ "after": { "id": "pick" } }` moves it
(things-and-players.md section 7.1).

Each turn's ops become one version the kid can undo, every change is a diff the stage can
animate, and a remix can replay its history.

### 4.1 Playing with a friend

"Play with my friend, first to 12 gems wins" is a `structural` turn. The model's first draft
adds a seat and sets the outcome; the cat is per-seat, so the new seat gets its own cat at the
next `seat-starts` point:

```json
[
    { "op": "add", "path": ["players", "seats"], "value": { "id": "p2", "hero": "cat" } },
    { "op": "set", "path": ["players", "outcome"],
      "value": { "sides": "each-player", "ends": "first-win",
                 "rankBy": { "stat": "gems", "order": "high" } } }
]
```

`check(draft)` rejects it:

```
error: rules/time-up/do/lose/who: outcome sides is each-player, so lose needs a who, and
       its default, instigator, is empty here: stat-zero on time comes from a perSecond
       clock on a game stat, which credits nobody. Replace it with end to rank the players
       when time runs out, or name who loses.
```

Under `"each-player"`, `who` defaults to `instigator`, and it's a validation error when the
event has none (things-and-players.md section 6.2). A `perSecond` clock on a game stat credits
nobody (things-and-players.md section 4.2). The solo rule was valid only because a solo `lose`
needs no `who`. The second draft makes the same three changes things-and-players.md section
9.3 makes for the goose: `time-up` ends the round and ranks both players by `gems`, a refill
spawner keeps gems on the ledges, and a score row shows both counts:

```json
[
    { "op": "remove", "path": ["rules", { "id": "time-up" }] },
    { "op": "add", "path": ["rules"],
      "value": { "id": "time-up", "when": { "event": "stat-zero", "stat": "time" },
                 "do": [{ "act": "end" }] } },
    { "op": "add", "path": ["spawners"],
      "value": { "id": "more-gems", "make": "gem", "every": 4, "limit": 6,
                 "where": { "anchor": "ledges", "pick": "far-from", "from": { "sel": "hero" } } } },
    { "op": "add", "path": ["view", "hud"],
      "value": { "widget": "scores", "stat": { "stat": "gems", "of": { "sel": "each-player" } } } }
]
```

The refill is there because 12 gems can't give either player 12 once the other has picked one.
`check` doesn't find that. It returns type errors, validation errors and lint findings, and
runs no trap analysis. Lumen's review of the version (releases-and-turns.md section 4) finds
it from the effect graph ([spec/lumen-composed.md](spec/lumen-composed.md) sections 5.4 and
9.4). Without the refill, each player's potential is their own gems plus the gems still on
the ledges, and a pick by the other player lowers it, so the static check can't rule a trap
out. The potential is an upper bound that ignores competition between seats (lumen-composed.md
section 5.3), so the stuck state has to be found by search. No rule moves gems from one
player to the other, so the `supply` provider offers its pigeonhole hint (12 gems against
2 × 11), the trap-seeking bot aims for a split, and one gem each is the witness. With a ranked
`end` that state is an information finding that doesn't block; with no `end`, `lose` or
deadline it would be a stalemate that does (lumen-composed.md section 11.2, tests M1 and M2;
both rules are *Proposed (pending Naib)* there). With the refill, the spawner's round budget
over the 120-second timer keeps each player's potential above 12. That's an upper bound, so
it certifies no winner, and the ranked `end` closes the round either way.

The `win` and `out-of-hearts` rules need no change: both name `self`, the player whose stat
changed. things-and-players.md section 9 works through the same edit for the goose game,
including the errors `check` returns. The game is played online with approved friends
([spec/live-play.md](spec/live-play.md)), and Lumen plays every seat.

## 5. A world

The world is look only (build-plan.md E3). It sets the sky, layers, ground, weather, finish,
palette and the cast's looks, and nothing in it has a collider, a position or a rule, so
changing it never changes `simHash`. A recipe names its world in `look.world`, a
`Ref<"world">` for a library world, or the pinned pack's `Ref<"pack">` (which must then equal
`pins.worldPack.id`, world-packs.md section 1). A library world sets its time of day with
`sky.light`, as below; a pack recipe picks one of the pack's light presets with `look.light`
(world-packs.md section 6.1), a name from the pack's manifest. The model picks a world from the
catalogue, or writes a new one in the same form:

```ts
const world: WorldLook = {
    name: "Willow Bend",                      // shown text: a literal in a draft, stored as a Ref<"text">
    sky: { top: "#BFE0F2", bottom: "#FCEFD8", light: "morning" },
    layers: [
        { id: "far", shape: "hills", colour: "#C8DDB5" },
        { id: "near", shape: "roofs", colour: "#EBC9A6" },
    ],
    ground: "grass",
    weather: { kind: "leaves", amount: 0.2 },
    face: "cosy",
    finish: "ink",
    cast: [
        { id: "hero", character: { body: "round", ears: "floppy", fur: "#E7B65C",
                                   outfit: { kind: "raincoat", colour: "#F4D35E" } } },
        { id: "rival", character: { base: "goose" } },
    ],
};
```

The cast is a keyed collection of looks by slot, because no model-written name may be an
object key (things-and-players.md section 7.3). Which thing plays which part is recipe data.

**World packs** are places built offline, such as a Tokyo night block or a monsoon jungle
([spec/world-packs.md](spec/world-packs.md)). A kid's turn never builds one; it picks one. A
pack is a layout source like a generator: a space whose `layout.generator` is `pack:<id>`
loads one of the pack's spaces with its anchors and collision, and `look.world` holds the same
`Ref<"pack">`, which validation checks against `pins.worldPack.id`. The rules, stats, things and spawners stay ordinary recipe data.

The world and the pack style the game only. The app around the game is Wishbox everywhere and
never changes per game (ui-and-brand.md section 5).

## 6. A mechanic the blocks can't express

Most new mechanics are new combinations of blocks (engine-flexibility.md section 5.5). When the
blocks can't express a request, the model writes a module. The format is build-plan.md section
3.5 as amended by modules-and-blocks.md: a strict TypeScript subset compiled to the engine's
own bytecode, with declared state, needs instead of a writes list, movement only through
commands, exact fuel, and probes stored as recipe data. Kid: "when the cat stands on a cloud it
slowly sinks, and it floats back up when she jumps off".

```ts
import { mechanic, param, state } from "@wishbox/mechanics";

export default mechanic({
    name: "sinking-cloud",
    about: "Clouds sink while something stands on them and float back when they're empty",
    attach: "instance",
    params: {
        sink: param.stops([0.25, 0.5, 1], 0.5, "How fast clouds sink"),
        rise: param.stops([0.5, 1, 2], 1, "How fast they float back"),
        depth: param.stops([2, 4, 6], 4, "How far they sink"),
    },
    needs: {},
    state: { home: state.vec(), started: state.bool() },
    reads: [{ field: "position", of: "self" }, { field: "contacts", of: "self" }],
    inputs: [],
    moves: {},
    random: [],
    says: {},

    onStep(ctx, self) {
        const p = ctx.pos(self);
        if (self.state.started === false) {
            self.state.home = p;
            self.state.started = true;
        }
        const loaded = ctx.contacts.on(self).length > 0;
        const y = loaded ? self.state.home[1] - self.params.depth : self.state.home[1];
        const speed = loaded ? self.params.sink : self.params.rise;
        ctx.move.towards(self, [p[0], y, p[2]], speed);
    },
});
```

The source never names a recipe id. Where it runs and what it's bound to is the module's entry
in the recipe, which the model adds with an op, with its probe as data:

```json
{ "op": "add", "path": ["modules"], "value": {
    "id": "sinking-cloud", "source": "<hash>", "on": { "kind": "tag", "tag": "cloud" },
    "params": [ { "id": "sink", "value": 0.5 }, { "id": "rise", "value": 1 },
                { "id": "depth", "value": 4 } ],
    "bind": [],
    "probes": [ { "id": "sinks-under-you", "says": "probe-sinking-cloud",
                  "tape": "go nearest(tag:cloud, from: hero) within 1; mark on-cloud; wait 3s; mark later",
                  "expect": "distance(mark:on-cloud, mark:later) > 1" } ] } }
```

The probe walks the cat onto the nearest cloud, waits three seconds and checks that she has
gone down with it. It runs on the current game twice, with the module and with it removed, and
counts only if it passes the first run and fails the second (modules-and-blocks.md section
6.2). The `probe` tool lets the model check the tape against the real layout before saving.

The parameters become card lines and things the kid can change by asking: "make the clouds sink
faster" is a `set` on `["modules", { "id": "sinking-cloud" }, "params", { "id": "sink" },
"value"]`, with no new code. A module that needs stats, slots, states or events declares them
as needs and the entry binds them, as modules-and-blocks.md sections 8 and 9 show. A rule
reaches a module only by emitting an event the module binds, and a module never claims `win` or
`lose` itself.

## 7. Art

Art has three levels, and the model uses the cheapest one that can deliver what the kid asked
for. All of it is look data, so none of it changes the simulation.

**Level 1: parts.** Characters, props and places are assembled from the parts catalogue with
parameters. This covers most requests and always matches the game's finish.

```ts
const hero: Character = {
    body: "bean", ears: "pointy", tail: "fluffy", eyes: "big", mouth: "smile",
    fur: "#9C88C9", pattern: { kind: "spots", colour: "#F3DDC2" },
    outfit: { kind: "scarf", colour: "#E25B4B" },
};
```

**Level 2: shapes.** For a part that doesn't exist yet, the model draws it as data: vector
paths in a small subset of SVG path commands, with named pivots so it can be animated, and
colours from the palette. Shape coordinates are local to the part and are art data, not
positions in the world. The engine draws it through the finish, so a new part still looks
hand-inked, and the same shape can be extruded or lathed into a 3D part. Shapes are capped and
rendered through OCR and the image classifier before they become visible (build-plan.md F2).

```ts
const part: Shape = {
    id: "ears.antler",
    pivot: { name: "base", at: [0, 0] },
    paths: [
        { d: "M0 0 C-4 -20 -2 -40 6 -58 M2 -30 C10 -36 16 -38 22 -36", stroke: "ink", width: 3 },
        { d: "M-2 0 L2 0 L4 -56 L0 -58 Z", fill: "palette.wood" },
    ],
    mirror: true,          // a matching right antler
    depth: { extrude: 4 }, // how it becomes 3D
};
```

**Level 3: generated images.** For what parts and shapes can't express, such as a painted
backdrop or a prop with an unusual look, the model writes an `ArtRequest` beside its ops
(art-pipeline.md section 3). Which kinds a turn may request depends on the release (releases-and-turns.md
section 1.6 and art-pipeline.md 11.3, proposed there): R0 and R1 offer `backdrop`, `prop` and
`particle`, and `texture` is R2 only. Pack builds can still make textures offline in any
release, each reviewed by a person (art-pipeline.md section 13), but a kid's turn can't ask for
one before R2. "A castle made of jelly":

```ts
const request: ArtRequest = {
    kind: "prop",
    describe: "a small castle made of wobbly pink jelly, with round towers",
    match: { world: "willow-bend", finish: "ink" },
    target: ["things", { id: "castle" }, "look"],
};
```

- The thing's library look (`prop: "castle-pink"`) draws at once, and the image swaps in when
  it's ready, as a version the server makes on the look path. The game never waits on art.
- `describe` is the model's own description, never the kid's words, and it's checked before it
  leaves the server. The model never names a provider, a model, a size or a style prompt.
- Every image passes the classifier, OCR and the look checks before any device shows it, and a
  person samples delivered images afterwards. The checks aren't optional, so there's no field
  to turn them on.
- Requests can't carry `text` in the pilot, and generated covers are out of the pilot slices
  (art-pipeline.md section 17, items 1 and 2). Layered backdrops are off in R0.
- `ArtRequest` is in the slices of `new-game`, `content`, `structural` and `mechanic` only.

Effects (rain, sparkles, splashes) are particle definitions, also data, and a generated image
can be a particle's look. Shaders, draw modules and effect modules aren't something the model
writes in the pilot (build-plan.md D15).

## 8. How much flexibility there is

| The kid asks for | Handled by | Checked by |
|---|---|---|
| a different number, speed, size, colour | a `set` on a field with a domain | range and stops, Lumen for simulation changes |
| more things, a longer level, a new arrangement | ops on spawners, layout parameters and the layout seed | validation, the anchor check, Lumen |
| a game of a different kind | a recipe from the same blocks with other modes, controls, rules and spaces | validation, Lumen's goals derived from the rules |
| "make it 3D" | ops on the camera, the space and the things' physics modes; stats, rules, schedules and slots carry over | validation, the mode and space table, Lumen |
| behaviour the vocabulary has | an atom with parameters, a preset, or a new combination of blocks | validation, Lumen |
| behaviour the vocabulary doesn't have | a module bound to blocks through needs | type check, lint, verifier, probes, fuel, Lumen |
| to play with a friend | a seat and an outcome, then online play with an approved friend | validation, Lumen on every seat, fairness checks |
| a character or prop the catalogue can build | parts | look checks |
| a part that doesn't exist | a shape | caps, OCR, image classifier, look checks |
| a painted look or an unusual prop, and from R2 a texture | an `ArtRequest` (textures R2 only) | description check, classifier, OCR, look checks, human sampling |
| a game set in a real place | a world pack picked from the catalogue | the pack's build-time gates, then validation and Lumen as usual |
| a whole new look for the game, including its in-game overlays | a world or a finish | contrast checks on the overlay tokens derived from the palette and finish |
| something that needs a new kernel capability, such as online voice chat or a new physics solver | none yet | the request goes on the missing list for engineers |

So the limit is the kernel and the registry, not the language. If the kernel can do it, the
model can express it with blocks, a module or art. If it can't, the request is recorded rather
than faked, the builder says plainly what it made instead, and the missing list shows what to
build next.

**Proposed (pending Naib):** when a kid asks for a real place that has no world pack, the model
uses the nearest pack or a generator with a matching world look, the builder says which, and
the place goes on the missing list as a candidate pack.

## 9. What the model can't write

These limits are deliberate:

- **No HTML, CSS or app code.** The app's look is Wishbox's and never changes per game.
  In-game overlays take tokens derived from the game's palette and finish, and the model never
  writes those tokens either (ui-and-brand.md section 5).
- **No positions.** The model writes anchors, generators, seeds and generator parameters.
  Resolved layouts come from generators and world packs, and free coordinates only from
  generators, the schema's start-spawn placement into `placed` (things-and-players.md section
  8.3) or a kid's drag (D16).
- **No ranks, and no ids for resolved elements.** The schema allocates ranks and generates
  nested ids; generators name what they resolve.
- **No `dims` flag and no goal type.** Dimension follows from the blocks, and goals are rules.
  The one goal field is `meta.goal: "none"`, set only for a toy (rules.md section 11).
- **No numbers on cards.** Card data comes from the engine and Lumen.
- **No direct world access from modules.** Modules go through the checked API, with declared
  needs, reads and scopes, movement only through commands, and fuel. No rule calls a module
  and no module claims an outcome.
- **No raw generated images, and no text in images in the pilot.** Every image is checked
  before it arrives, and visible words come from `VisibleText` entries drawn by the engine.
- **No shaders yet.** The finish and the particle definitions cover the look for now. If kids
  ask for effects those can't make, a restricted effect language is the next step.

## 10. Keeping it learnable as it grows

- The declarations, the index slices and the catalogues are generated from the schema and the
  registry, so they never describe something the engine doesn't do. Adding an atom adds a line
  to the index and never a field to the recipe.
- Every atom, preset, generator and part has a doc comment written for the model, with one
  example.
- The golden games, including the twenty demos rewritten as block recipes, are the examples
  the model looks up.
- The Phase 0 blocks spike (releases-and-turns.md section 7) measures how often the model
  writes valid recipes that load and run from this index, and which rung of the ladder each
  request lands on. It gives evidence that recipes run, not Lumen's finishability, which comes
  later with the LUM units. In the spike a demo prompt is scored without its own game in the
  base index or the examples (releases-and-turns.md section 7.1). Its numbers set the token caps and decide whether the index or the examples need
  to change.
- Evals run kid prompts through the whole pipeline: a turn passes when its recipe or ops
  validate, its modules pass their probes, and Lumen's verdict is what the eval expects.

## 11. Open decisions

**Proposed (pending Naib):**

1. A request for a real place with no world pack uses the nearest pack or a generator with a
   matching world look, says so, and adds the place to the missing list (section 8).

**To settle in the registry (engineering, not product):**

2. The registry id of the 2D side-view camera. This page uses `side`; kernel-contracts.md
   section 5.3 lists the kind without an id.
3. The parameters of `patrol` and the anchor kinds it accepts as a route. The example uses a
   point-set anchor (`route: "owl-route"`).

**Owned by other specs, used here as their defaults:** probes as recipe data on the module
entry (modules-and-blocks.md section 11, item 4); the `events` collection and the model-only
`rename` op (things-and-players.md section 12, items 11 and 14); no text in images and no
generated covers in the pilot (art-pipeline.md section 17, items 1 and 2); Hatch as the
builder's kid-facing name (ui-and-brand.md section 9, item 12); and the `new-game` class with
its two versions (releases-and-turns.md section 10).
