# Slots and graphs

Status: spec written 2026-12-25 and adopted by Naib as written the same day. Nothing here is built. It defines the last two of the eleven blocks, Slots and Graph, so that SCH-1 can type them, SIM-6 can run them and Lumen can check them.

What is decided: the recipe is eleven generic blocks over a registered vocabulary of atoms, with no field for one genre (build-plan.md D20, engine-flexibility.md section 5). On 2026-12-25 Naib decided that all eleven blocks are specced and built in M1, so Slots and Graph aren't deferred (build-plan.md, the 2026-12-25 update; engine-readiness-2026-12-25.md section 7). On the same day they accepted the engine defaults, including ranks as order keys, breadth-first waves, `touch` once per contact and the `choice` seat event kind before Tape v1 freezes (engine-readiness-2026-12-25.md section 7). Everything else on this page was written as a proposal, and Naib adopted every proposal as written on 2026-12-25. The choices that were product calls are labelled **Adopted (Naib, 2026-12-25)** and listed in section 14. Caps are design targets, not measurements, and the numbers still to measure are listed separately.

This spec uses the other specs' names and forms without restating them: templates, instances, spawn keys, owner kinds, selectors, ids and ranks (things-and-players.md sections 2 to 4 and 7); conditions, the cascade, step phases, tombstones and the lints (rules.md sections 2, 4, 5 and 10); the `bag` and `choose` Controls, the `choice` seat event and its verb table (ui-and-brand.md sections 2.3 to 2.5); seats, `transfer` and spaces (kernel-contracts.md sections 2.6, 2.7 and 4); module needs (modules-and-blocks.md section 3); and the effect graph, the checkable subset and fact providers (lumen-composed.md sections 3 to 7). Conditions in the examples are written in rules.md's text form; the schema stores the trees.

## Contents

1. Summary
2. The Slots block
3. Slots at run time
4. The Graph block
5. Graphs at run time
6. Example: a Night Library fragment
7. Ids, ranks and paths
8. Hashes, snapshots and frames
9. Lumen
10. Cost, caps and population
11. How it compiles
12. Test cases
13. Changes needed elsewhere
14. Decisions adopted on 2026-12-25

---

## 1. Summary

- **A Slots block is a container kind with an owner kind,** the way a Stat is a number with an owner kind. There is one container per owner: the game, each player, each team, or each instance of a template or tag. It has a capacity, an optional tag filter and combine rules.
- **Slot contents are instances,** held off the field: they keep their stats and states but have no body in the world while held. Contents are ordered by put-in sequence, oldest first, which is the order the `bag` Control's item index counts.
- **Storage is fixed at load.** The kernel sizes every container from the recipe before step 0, and nothing grows during play.
- **Five actions** move items (`put-in-slot`, `take-from-slot`, `move-to-slot`, `swap-slots`, `combine`), `spawn` gains an `into` parameter, and four events report changes (`slot-put`, `slot-taken`, `slot-full`, `slot-combined`). Rules read contents with `in-slot`, `slot-is-full` and the set query `contents`.
- **A Graph block is nodes and edges with an owner kind.** Each owner has a current node and a set of unlocked nodes. Nodes are plain, choice or ending, and may stand for a room in a space. Edges carry an event, a condition or a wait, and when several could be taken the first in rank order is.
- **Choice nodes are answered through a `choose` Control** that names the graph. Its options are the node's out-edges in rank order, and the `choice` seat event picks one.
- **Endings are ordinary nodes with no way out.** Win, lose and end stay in rules, which read `enter-node`, `graph-ended` or `at-node`, as D20 requires.
- **Lumen's `graph-ends` provider** builds an abstract story state from the graph, the slots and the guards that read them, and computes reachable endings, dead ends and the items each ending needs. Those facts are exact when every guard is decided by that abstract state, and sound bounds otherwise.

## 2. The Slots block

### 2.1 Shape

```ts
interface Slots {
    id: Id;                       // Ref<"slots"> points here
    rank: Rank;                   // schema-assigned; Adopted (Naib, 2026-12-25), section 7.1
    on: OwnerKind;                // { kind: "game" | "player" | "team" } or { kind: "thing", thing } or { kind: "tag", tag }
    capacity: number;             // Range(1, 16, 1): items per owner
    accepts?: Ref<"tag">[];       // value set; absent means any item fits
    start?: SlotStart[];          // items each owner starts with; ordered, keyed
    combine?: CombineRule[];      // two items in, one out; ordered, keyed
}

interface SlotStart {
    id: Id;                       // generated: the template it names
    rank: Rank;
    make: Ref<"thing">;           // a "many" template
    count: number;                // Range(1, 16, 1)
}

interface CombineRule {
    id: Id;                       // generated: <item>-with-<item>, such as "string-with-magnet"
    rank: Rank;                   // the first matching rule in rank order wins
    a: ItemMatch;
    b: ItemMatch;
    makes: Ref<"thing">;          // a "many" template
}

type ItemMatch = { sel: "thing"; thing: Ref<"thing"> } | { sel: "tag"; tag: Ref<"tag"> };
```

`on` uses the five owner-kind objects of things-and-players.md section 3, unchanged. "The world" in a request is the game. A Slots block on `{ kind: "tag", tag: "kart" }` gives every instance of every kart template its own container.

An `ItemMatch` is the stored form of a `thing` or `tag` selector, restricted to those two forms, so the text form is the same (`string`, `tag:metal`) and renames reach it.

**Template overrides.** *Adopted (Naib, 2026-12-25):* a template overrides a container's capacity the way it overrides a stat's `start`, `min` and `max`. `Thing.slots` changes from `Ref<"slots">[]` (things-and-players.md section 2.1) to a keyed collection of overrides:

```ts
interface SlotsOverride {
    id: Id;                       // the Slots block it names, like a StatOverride
    slots: Ref<"slots">;
    capacity?: number;            // Range(1, 16, 1)
}
```

Which instances have a container comes from the Slots block's `on`, never from the template's list, so there is one source of truth for ownership, as for stats. A template may override only a Slots block whose `on` covers it, and two overrides of one block in one list are rejected. A four-seat kart template overrides `seats` to 4 while the block's default is 2.

### 2.2 Owners and the default `of`

Every action, condition and query that names a container takes `slot: Ref<"slots">` and an optional `of: Selector` that picks the owner. `of` resolves at validation by the rules things-and-players.md section 3.2 gives for stat references, unchanged:

1. **Game container:** the owner is the game, and writing `of` is a validation error.
2. **Instance container** (`thing` or `tag`): `of` defaults to `self` where `self` is an instance the block covers; otherwise it's required.
3. **Player container:** `of` defaults to `owner`, under the same condition as a player stat.
4. **Team container:** `of` defaults to `team-of(owner)`.

`of` must select owners of the container's kind. Positions that act on one container (every action's owner, and a condition outside an aggregate) need at most one owner (things-and-players.md section 4.5). "Either player has the key" is `any(each-player, in-slot(bag, tag: key))`.

The catalogue teaches that an inventory a player earns belongs to the player, as things-and-players.md section 5.2 says for scores and lives: a player-owned bag survives a respawn and carries over to more seats. A container on an instance is for things that are part of that object: a pot's ingredients, a kart's seats, a tower's cell.

### 2.3 Items are held instances

Slot contents are instances, as ui-and-brand.md section 2.5 and rules.md section 4.2 already assume. **Adopted (Naib, 2026-12-25):** while an instance is held:

- It stays live. It's a member of `thing` and `tag` selectors and of `count`, keeps its stats, its machines and their timers, and its modules keep running.
- It has no body in the world. It takes no part in collision or contacts, isn't in the dynamic grid, doesn't block flow fields or `path-open`, and is invisible to every spatial query (`nearest`, `in-radius`, `line-of-sight`, `cells-in-range`, `distance`, `path-length`). Its behaviours don't run, its velocity is zero, and movement commands on it do nothing.
- Its position follows its holder after each Movement phase when the owner is an instance. When the owner is the game, a player or a team, it keeps the position it had when it was put in. It's in its holder's space, and a `transfer` of the holder carries its held items with it (kernel-contracts.md section 2.7).
- It isn't drawn on the stage unless the look says how to show it (on the holder, in a `bag` widget). That's look data and changes no hash.
- It can't be put into a second container. `move-to-slot` and `swap-slots` move held items between containers.

**No nesting.** *Adopted (Naib, 2026-12-25):* an instance that holds items can't be put into a container, and a held instance's own containers refuse puts. So holders never form chains or cycles, and a held item's position follows exactly one holder. A chest inside a chest isn't expressible; a game that needs it uses a module or a second container on the outer holder.

A seat's hero can be held, which is how a kid rides in a kart seat. While held, its movement commands do nothing, so the recipe's Control drives the holder through its `thing` field (things-and-players.md section 5.2). Validation warns when a seat's hero can be held and no Control can drive anything at that point.

### 2.4 Order of contents

Each container's contents are kept as a compact array in put-in order, oldest first. Every operation that adds an item (`put-in-slot`, `move-to-slot` and `swap-slots` on the receiving side, a `combine` result, `spawn` with `into`, start items) appends it at the end. Every operation that takes one out closes the gap, so the later items move up one place.

An item's position in that array is its **item index**, the number the `bag` Control's `pick`, `use`, `drop` and `combine` verbs carry (ui-and-brand.md section 2.5). An item taken out and put back counts as new and goes to the end. This is the order ui-and-brand.md section 2.5 asks the Slots spec to adopt, and it holds without a stored sequence number: the array order is the sequence.

`contents` returns items in this order, and actions over a `contents` set run in this order. That's the one exception to "query results by distance, then spawn key" (things-and-players.md section 4.3), because contents have no distance.

### 2.5 Capacity, filters and fixed storage

- **Capacity** is the most items one owner's container holds, `Range(1, 16, 1)` (Adopted (Naib, 2026-12-25)), after any template override. A container with as many items as its capacity is **full**.
- **`accepts`** is a value set of tags. An item fits when its template carries at least one of them. With no `accepts`, any instance fits, named and per-seat instances included. *Adopted (Naib, 2026-12-25):* any-of, with no "refuses" list; a game that needs more filters with a rule's `if`.
- **Fixed storage.** At load, the kernel allocates for each Slots block a table of `rows × cells` item handles, where `cells` is the largest capacity the block or any override allows. Rows are: 1 for a game container; one per team; one per seat in `seat_capacity` for a player container, reserved at load and initialised when the seat joins; and for an instance container, the most live instances of the covered templates at once, which the validator computes from spawner `limit`s and the population analysis (rules.md section 9.3) and caps at the 2,000-instance limit. Instance rows are taken from a free list when an instance is created and returned at the end of the step in which it's freed. No action changes a capacity, and no row is added after load.
- **Cap.** *Adopted (Naib, 2026-12-25):* at most 16,384 item cells per recipe across every Slots block, and at most 16 Slots blocks. At 8 bytes per handle the cells come to 128 KiB. That's arithmetic, not a measurement; whether it fits beside everything else in the tier 3 play and review arenas is checked against the B13 memory table (section 14).

### 2.6 Combine rules

A combine rule says that one item matching `a` and one matching `b`, both in the same container, become one new instance of `makes`. Matching is unordered: the rule matches the pair `{x, y}` when `x` matches `a` and `y` matches `b`, or the other way round. The rules are tried in rank order, and the first match wins, as things-and-players.md section 7.1 already says for slot combine rules. If no rule matches, nothing changes.

Two items in and one out means a combine can never overflow its container. `makes` must be a `"many"` template, and validation warns when `makes` doesn't fit the container's `accepts`, since the result would then have nowhere to go (section 3.8). *Adopted (Naib, 2026-12-25):* both inputs are always consumed; a rule that keeps one input (a lamp filled with oil) is written as a `use` rule instead.

## 3. Slots at run time

### 3.1 Actions

Every slot action is an action atom with a registry entry, a cost in work units, `effects` for Lumen (section 9.1) and the same semantics whether a rule or a module calls it (modules-and-blocks.md section 3.1). An action whose owner or item selector is empty does nothing, as things-and-players.md section 4.3 defines. Effects are immediate within the cascade, and the events they raise go into the next wave (rules.md section 4.3).

| Action | Parameters | What it does |
|---|---|---|
| `put-in-slot` | `slot`, `of?`, `item: Selector` | For each selected instance in instance order, puts it in the owner's container if it's live, loose, fits `accepts`, holds nothing, and the container isn't full. Stops at the first item that finds the container full. Each accepted item leaves the world as section 2.3 says and is appended |
| `take-from-slot` | `slot`, `of?`, `item?: Selector` or `pick?: "oldest" \| "newest"`, `at?` | Takes the selected held items (default `pick: "oldest"`) out of that container and places them loose at `at`: a selector of at most one instance (its position and space), or a `SpawnWhere` on an anchor (things-and-players.md section 8.4). Without `at`, an item goes to its holder's position for an instance container, to the player's `hero` for a player container (validation checks it's one instance there), and `at` is required for game and team containers |
| `move-to-slot` | `item: Selector`, `slot`, `of?` | Moves each selected held item from whatever container holds it to the named one, if it fits there and that container isn't full. Atomic per item: it's either in the old container or the new one. A loose item is refused; `put-in-slot` is for those |
| `swap-slots` | `item: Selector`, `with: Selector` | Exchanges two held items in different containers, if each fits the other's `accepts`. Each is appended at the end of the other's container. Capacity is unchanged. Refused if either isn't held or both are in one container |
| `combine` | `slot`, `of?`, `item: Selector`, `with: Selector` | Both must be held in that one container and distinct. Applies the first matching combine rule: the two inputs are removed (tombstoned, rules.md section 5), and one instance of `makes` is created held at the end of the container. No match: nothing changes |
| `spawn` (new parameter) | `into?: { slot, of? }` | Each instance `spawn` makes is put straight into that container instead of placed in the world. If it doesn't fit or the container is full, that instance isn't made and no `spawned` event is raised. `into` excludes `at` and `where` |
| `remove` (existing, on a held item) | | The item leaves its container first, then becomes a tombstone |

A refused put, take, move, swap or combine raises no event. *Adopted (Naib, 2026-12-25):* no `slot-refused` event in the pilot. A rule that should tell the kid "your bag is full" guards its put with `slot-is-full` in a sibling rule.

Items taken out are pending in the world the way a spawn is (rules.md section 4.3): members of selectors at once, but with no contacts and not seen by spatial queries until after the next Movement phase.

The owner of an instance made by `combine` or `spawn` with `into` follows things-and-players.md section 2.3's rule for `spawn`: the owner of the rule's `self`, otherwise the event's `instigator`, otherwise nobody.

A combine rule's `makes` is a source of that template, and its inputs are sinks, in the population analysis (section 10).

### 3.2 Events

| Event | Trigger filters | `self` | `other` | Fields |
|---|---|---|---|---|
| `slot-put` (new) | `slot: Ref<"slots">`, `of?: Selector`, `item?: Selector` | the container's owner | the item put in | none beyond the filters |
| `slot-taken` (new) | `slot`, `of?`, `item?` | the container's owner | the item taken out (a tombstone when it left by `remove` or `combine`) | `how`: `take`, `move`, `swap` or `remove` |
| `slot-full` (existing) | `slot`, `of?` | the container's owner | the item whose arrival filled it | none |
| `slot-combined` (new) | `slot`, `of?`, `makes?: Ref<"thing">` | the container's owner | the new item | none |

- The owner is an instance, a player, a team or the game, as for stat events (rules.md section 4.2). `other` is always an instance, as rules.md requires.
- One action raises its events in this order: `slot-taken` from the source, `slot-put` into the destination, then `slot-full` if that put filled it. A `combine` raises `removed` for each input, then `spawned` and `slot-combined` for the result; it raises no `slot-taken` or `slot-put`, so a rule on `slot-put` doesn't see combine results. *Adopted (Naib, 2026-12-25).*
- `slot-full` fires on the crossing, from not full to full, once per container per wave, like `stat-max`.
- Start items (section 3.4) raise no slot events.
- Instigator: the instigator of the event whose rule ran the action (things-and-players.md section 4.2).
- All four are `skill: false` for the reward lint (rules.md section 10.1).

### 3.3 Conditions and queries

| Atom | Kind | Parameters | Value |
|---|---|---|---|
| `in-slot` (existing) | condition | `slot`, `of?`, and at most one of `item: Selector`, `thing: Ref<"thing">`, `tag: Ref<"tag">` | true when the container holds the item (any member of the set), or any item of that template or tag; with none of the three, true when it holds anything |
| `slot-is-full` (new) | condition | `slot`, `of?` | true when the container is full |
| `contents` (new) | set query | `slot`, `of?`, at most one of `thing`, `tag`, and `pick?: "oldest" \| "newest"` | the held items, in put-in order; with `pick`, only the oldest or newest of them, so at most one |

`pick` is how a rule names one item of a kind: "give Pip one cheese" is `remove` with `target: contents(bag, tag: cheese, pick: oldest)`, which validation types as at most one instance.

Counting uses the built-in aggregate over the set query, so there's no separate count atom: "three map pieces in the bag" is `count(contents(bag, tag: map-piece)) >= 3`. Quantifiers work the same way: `all(contents(pot), has-tag(self, fruit))`. Text forms: `in-slot(bag, tag: key)`, `in-slot(bag, item: other)`, `slot-is-full(cell, of: self)`.

**A selector for an event's item fields.** rules.md section 2.1 says an instance field of an event (`item` and `with` on `choice`) is read through a selector, and things-and-players.md section 4.1 has no selector for that. *Adopted (Naib, 2026-12-25):* `event(<field>)` in a `Selector` position is the selector `{ "sel": "event", "field": "item" | "with" }`, which returns the instance in that field, at most one, or nothing when the event doesn't carry it. For bag verbs `other` is already the `item` (rules.md section 4.2), so the new form is needed only for `with`. The grammar's resolution step 3 already decides by position, so `event(with)` in a selector position doesn't collide with `event(option)` in a match.

### 3.4 Where it runs in the step

Slots have no phase of their own. Every change comes from an action in the Rules phase (phase 7) or from a module call in the module pass, so slot events are delivered within the same step's cascade.

- **Start items** are created with their owner: at load for game and team containers, when the seat's join is applied for player containers (things-and-players.md section 5.5), and in the same action or spawn as the holder for instance containers. They're made in the order of the `start` entries' ranks, get spawn keys straight after the holder's, and raise `spawned` exactly when the holder's own creation would. A start entry whose items don't fit is a validation error.
- **Held bodies leave the world** from the next Movement phase. A contact the collision pass already reported this step still reaches rules, since the item was loose when it happened.
- **Behaviours** (phase 4) skip held instances.
- **Position follow** runs at the end of Movement (phase 5), after every body has moved.

### 3.5 Removal

rules.md section 5 left the fate of a removed holder's contents to this spec, with the proposal that they're removed with it. This spec adopts that, *Adopted (Naib, 2026-12-25)*:

- When an instance with a container is removed, each held item is removed in the same action, in put-in order. Each leaves the container (`slot-taken` with `how: remove`) and becomes a tombstone, so `removed` is raised for the holder and then for each item, in the next wave.
- The tombstoned holder's container can still be read by a rule on its `removed` event, through `self`, which is how a rule pays out what a defeated beetle carried. It can't be written.
- Player, team and game containers are never removed. A player who leaves keeps their container and its contents, as they keep their stats (things-and-players.md section 5.5).
- A combine's inputs are removed this way too, without a `slot-taken`.

### 3.6 The `bag` Control

The `bag` scheme presents one Slots block (ui-and-brand.md section 2.3). This spec settles the parts that depend on Slots:

- **Item index** is the position in put-in order (section 2.4). The kernel resolves it to an instance when it latches the choice, and drops the choice if the index is past the end.
- **`holder`.** ui-and-brand.md section 2.3 has `holder` select an instance, default `hero`. That can't present a player-owned bag, which is the form the catalogue teaches (section 2.2). *Adopted (Naib, 2026-12-25):* `holder` selects the container's owner, at most one per seat, with a default by the block's owner kind: the seat's player for a player container, `team-of` the seat's player for a team container, the game for a game container, and the seat's `hero` for a thing or tag container.
- **`selected`** (per seat, simulation state) is cleared when the selected item leaves the container for any reason, as ui-and-brand.md section 2.5 says.
- **The bag preset's default rules** use the actions above. `drop` becomes `take-from-slot` with `item: other`, placed at the holder's position (for a player container, the seat's hero). `combine` becomes `combine` with `item: other` and `with: event(with)`.

```ts
// The two default rules of the "bag" preset, for a player-owned bag presented by Control "bag".
rules: [
    { id: "bag-drop", when: { event: "choice", control: "bag", verb: "drop" },
      do: [{ act: "take-from-slot", slot: "bag", item: "other" }] },
    { id: "bag-combine", when: { event: "choice", control: "bag", verb: "combine" },
      do: [{ act: "combine", slot: "bag", item: "other", with: "event(with)" }] },
]
```

In both, `self` is the player's hero (rules.md section 4.2), so `bag`'s `of` defaults to `owner`, the player, by section 2.2.

### 3.7 How a recipe ties slots to stats and rules

Slots hold things and stats hold numbers, and recipes join them with ordinary rules. There are no fields that link a container to a stat. The common shapes:

- **Collect into a container.** A rule on `touch` with `a: hero, b: tag:shell` does `put-in-slot` with `item: other`. The shell stops colliding from the next Movement phase.
- **Score from contents.** A rule on `slot-put` into the `basket` changes a player's `score` by 1, or a `becomes` goal reads `count(contents(basket, of: player:1)) >= 5`.
- **A stat on the item.** An item carries its own instance stats. A lantern with an `oil` stat burns down while held, since held instances keep their stat clocks.
- **Spend from a container.** A shop is `move-stat` of coins and a `spawn` with `into`. The reward lint treats an item put into a player's container as a reward (rules.md section 10.1), so a weighted `make` list behind a `choice` or a coin spend is rejected like any slot machine.
- **Use an item.** A rule on `{ event: "choice", control: "bag", verb: "use" }` with `if: has-tag(other, key) && at-node(rooms, hall)` unlocks the cellar and removes the key (section 6).
- **Gate a palette entry or an edge.** A `place` palette entry's `if`, or a graph edge's `if`, reads `in-slot`.
- **A module that reads contents.** `need.slot` binds a Slots block (modules-and-blocks.md section 3.1); `ctx.slot.items` returns contents in put-in order, and `consume` is `take-from-slot` followed by `remove`.

### 3.8 Validation

- `capacity`, every override's `capacity` and every start `count` are in their domains; the start items of one owner fit its capacity and `accepts`.
- `accepts` names tags that exist. `start` and `makes` name `"many"` templates. A combine rule whose `a` or `b` can never fit the container, or whose `makes` doesn't fit, is a warning. A second combine rule matching the same unordered pair as an earlier one can never fire, and is a warning.
- Every `slot` parameter names a Slots block; `of` follows section 2.2; owner positions select at most one; `item` and `with` select instances.
- `combine`'s `item` and `with` each select at most one instance.
- `take-from-slot` on a game or team container has `at`.
- Total item cells and the number of Slots blocks are within section 2.5's cap.
- An `into` with `at` or `where` beside it is rejected.
- A template that a container's `accepts` admits and that also holds a container is a warning, since the no-nesting rule (section 2.3) will refuse it while it holds anything.

## 4. The Graph block

### 4.1 Shape

```ts
interface Graph {
    id: Id;                       // Ref<"graph"> points here
    rank: Rank;                   // schema-assigned; Adopted (Naib, 2026-12-25), section 7.1
    on: OwnerKind;                // game, player, team, thing or tag, as a Stat's `on`
    start?: Ref<"node">;          // omitted: an unlock-only graph with no current node (5.8)
    travellers?: Selector;        // who a room node moves (5.6); default by owner kind
    nodes: GraphNode[];           // keyed; ids written by the model
    edges: Edge[];                // keyed; ids generated as <from>-to-<to>; ordered by rank
}

interface GraphNode {
    id: Id;                       // Ref<"node">, scoped to the graph
    rank: Rank;                   // compiled index only; Adopted (Naib, 2026-12-25), section 7.1
    kind?: "plain" | "choice" | "ending";   // default "plain"
    locked?: boolean;             // default false; opened by unlock-node
    room?: { space?: Ref<"space">; at: Ref<"anchor"> };
    text?: Ref<"text">;           // the node's line or title, shown by a panel (5.3)
    graded?: boolean;             // choice nodes only; written only by the plan step (rules.md 10.3)
}

interface Edge {
    id: Id;
    rank: Rank;                   // the first edge that can be taken, in rank order, is taken
    from: Ref<"node">;
    to: Ref<"node">;
    on?: { event: Ref<"event">; [filter: string]: unknown };   // an event edge; filters per rules.md 4.2
    if?: Cond;                    // default true
    after?: number;               // seconds at `from` before the edge can be taken; Range(0, 600, 0.5)
    text?: Ref<"text">;           // option text: required on edges out of a choice node, refused elsewhere
}
```

One block covers the structures engine-flexibility.md section 5.3 lists: rooms, dialogue, story beats, unlock trees and endings. A graph on the game is one story for everyone; on a player, each player has their own place in it; on a thing or a tag, each instance does, which is how each villager keeps its own place in a conversation.

Physics path networks aren't Graph blocks. Bodies that ride paths use a `path` space or declared path lines (kernel-contracts.md sections 2.1 and 2.6), whose junctions switch through the kernel. The canal's channels are a space; a Graph block can still describe which stalls a boat has visited, as story state.

### 4.2 Nodes

- **`plain`** nodes are places to be. The owner leaves one by an edge or by `go-to-node`.
- **`choice`** nodes ask the player something. Their out-edges are the options, each with `text`, and the owner leaves only through a choice (section 5.3). A choice node needs at least two out-edges.
- **`ending`** nodes have no out-edges. Entering one raises `graph-ended` after `enter-node`, and the owner stays there for the rest of the round.

`locked` nodes can't be entered until unlocked (section 5.8). `room` ties a node to a place in a space (section 5.6). `text` is the node's line, a room's name or a beat of story, which a panel shows (section 5.3).

### 4.3 Edges

An edge is one of three kinds, decided by its fields:

| Kind | Fields | Taken |
|---|---|---|
| Condition edge | no `on`; optional `if` and `after` | in step phase 3, when `after` has passed and `if` holds |
| Event edge | `on`, optional `if` | in the cascade, when a matching event applies to the owner and `if` holds |
| Choice edge | out of a choice node; `text`, optional `if` | when the owner's seat picks it through a `choose` Control |

An edge out of a plain node with neither `on`, `if` nor `after` is taken in the first phase 3 after the owner arrives, which makes the node a pass-through. `if` is evaluated with `self` bound to the graph's owner, as a machine's transitions bind it to the machine's owner, so `count(contents(bag)) >= 3` on a player graph reads that player's bag by section 2.2. `after` counts whole steps from the step the owner entered `from`, so it's deterministic like a state's `leaveAfter`.

### 4.4 State per owner

Each owner row holds:

- `node`: the current node's index, or none in an unlock-only graph;
- `entered`: the step it entered the current node, for `after`;
- `unlocked`: one bit per node, at most 64 nodes per graph (section 10).

An owner's row starts at `start`, with every node not marked `locked` in `unlocked`. It's created at load for the game and each team, when the seat's join is applied for a player (reserved at load, as for player containers), and when the instance is created for a thing or tag graph. No `enter-node` is raised for the start node. *Adopted (Naib, 2026-12-25):* a recipe that wants to react to the beginning uses `seat-join`, `spawned`, or a panel whose `when` reads `at-node`, which needs no event. `start` can't be `locked`.

Storage is fixed at load, sized by owner rows as in section 2.5, and freed with the instance.

## 5. Graphs at run time

### 5.1 Which edge is taken

The rule for every kind of edge: from the owner's current node, among the edges that could be taken now, the first in rank order is taken. An edge can be taken when its trigger has happened (a phase 3 check, an event, a choice), its `if` holds, its `after` has passed, and its `to` is unlocked. An edge whose `to` is locked is skipped, and the next one in rank order is tried. *Adopted (Naib, 2026-12-25):* the rank order of things-and-players.md section 7.1, which that spec already proposes for graph edges.

Taking an edge sets the current node at once, so a rule later in the same wave sees the new node. It raises `leave-node` and `enter-node`, then `graph-ended` if the new node is an ending, into the next wave.

**One edge per owner per wave.** An owner takes at most one edge in phase 3 and at most one per wave of the cascade. *Adopted (Naib, 2026-12-25).* With the cascade's cap of 8 waves (rules.md section 4.3), that bounds an owner to 9 edges per step without a cap of its own. `go-to-node` isn't counted against it: it's an explicit action and runs as written.

### 5.2 Where it runs in the step

| Step phase | What graphs do |
|---|---|
| 1. Input | the kernel latches `choice` seat events and drops those for a closed interaction or a disabled option (5.3) |
| 3. States | after every machine's condition transitions: for each graph in rank order, each owner row in owner order (the game; players by seat; teams by rank; instances by spawn key), the first condition edge from the current plain node that can be taken |
| 5. Movement | `transfer` commands queued by room nodes are applied at the start of the phase (5.6) |
| 7. Rules | event edges and choice edges run in each wave as if they were rules in phase `first`, after the machines' event transitions, ordered by the graph's rank and then the edge's rank; `go-to-node` and `unlock-node` run where rules call them |
| 9. Frame | the output-only pass reports bound nodes, graph-backed choices and node panels (section 8.3) |

Within a wave, the edge pass mirrors rules.md section 4.3: for each event edge in that order, the wave's events matching its `on` are taken in wave order, and for each owner the event applies to whose current node is the edge's `from`, which hasn't taken an edge in this wave, and whose `if` passes, the edge is taken.

**Which owners an event applies to.** *Adopted (Naib, 2026-12-25):*

- a graph on the game: every matching event;
- a graph on a thing or tag: events whose `self` is that instance, as for a machine on an instance (rules.md section 7);
- a graph on a player: events whose `self` is that player, or whose `instigator` is that player;
- a graph on a team: events whose `self` is that team, or whose `instigator` is on it.

**Instigator of graph events.** For a choice, the seat that chose; for an event edge, that event's instigator; for `go-to-node`, the instigator of the event whose rule ran it; for a phase 3 edge, the owner if it's a player, the owner of an owned instance, and otherwise nobody, as for a stat clock (things-and-players.md section 4.2).

### 5.3 Choice nodes and the `choose` Control

A choice node is answered through a `choose` Control that names its graph. *Adopted (Naib, 2026-12-25),* a second form of the `choose` scheme in ui-and-brand.md section 2.3:

```ts
interface ChooseFromGraph {
    id: Id;
    rank: Rank;
    scheme: "choose";
    player: Ref<"seat"> | "each";
    graph: Ref<"graph">;          // instead of `options`
    owner?: Selector;             // whose place in the graph; at most one per seat
    open?: Cond;
    holds?: boolean;              // default true, as for choose
}
```

- **Owner.** `owner` picks which row of the graph the seat answers for, with the default of section 3.6's `holder`: the game, the seat's player, the seat's team, or the seat's hero for a thing graph. For a graph on a tag, such as one conversation per villager, `owner` is required and usually `nearest(tag:villager, from: hero)`.
- **Open.** The interaction is open for a seat while that owner's current node is a choice node and the Control's own `open` holds.
- **Options** are the current node's out-edges in rank order. An option is enabled while its edge's `if` holds and its `to` is unlocked. The frame lists them with their `text` (section 8.3), and the overlay joins pictures by edge id.
- **The seat event.** The overlay sends `seat_event(seat, kind = choice, arg)` with verb `select` and the option's index among the out-edges in rank order (ui-and-brand.md section 2.5). The kernel latches it in phase 1, drops it if the interaction isn't open or the option is disabled, and otherwise raises `choice` into wave 0 with `control` and `verb: select`. It carries no `option` field: the edge has a generated id, which no rule names, and rules react to the node it leads to instead, through `enter-node`. A rule that reads `event(option)` on a graph-backed Control is a validation error that names `enter-node` as the fix.
- **Taking the edge.** In wave 0's edge pass, the chosen edge is taken if the owner is still at its `from`, its `if` still holds and its `to` is still unlocked. Phases 2 to 6 can change a stat the `if` reads, so it's checked again then. If any of those fails, the edge isn't taken; the `choice` event is still on the tape and still reaches rules.
- **Two seats, one owner.** On a game graph with `player: "each"`, two seats can choose in the same step. Both are latched in seat order and both raise `choice`; in the edge pass the first takes its edge, and the second finds the owner no longer at `from` and does nothing. Every device and every replay gets the same result.

A choice node with no `choose` Control naming its graph is a validation error, since nothing could ever answer it. A Control may also keep the plain form with `options` (ui-and-brand.md section 2.3); a `choose` Control has exactly one of `options` and `graph`.

**Node text in panels.** *Adopted (Naib, 2026-12-25):* a View panel may name `graph: Ref<"graph">` (and `owner?`, defaulting through `viewer` as above) in place of `text`, and then shows the text of the current node in that graph. releases-and-turns.md section 2.3 already lets the `content` class set node text, so dialogue lines live on the nodes and the panel is one entry. A panel with its own `text` and `when: at-node(...)` stays valid.

**Quizzes.** A choice node may carry `graded: true`, set only by the plan step (rules.md section 10.3, releases-and-turns.md section 2.3). Whether it's graded is computed from the event graph as for a `choose` Control: a choice node whose edges lead to nodes with different rewards or penalties is graded, and so is one the plan step marked. Its answer source in `answerSources` names the node (`choice: Ref<"node">`, build-plan.md section 3.1).

### 5.4 Actions

| Action | Parameters | What it does |
|---|---|---|
| `go-to-node` (existing) | `graph`, `node`, `of?` | For each selected owner, sets the current node to `node`, whatever edges exist, unless `node` is locked or is already the current node. Raises `leave-node`, `enter-node` and, for an ending, `graph-ended` |
| `unlock-node` (new) | `graph`, `node`, `of?` | Adds `node` to each selected owner's unlocked set. In a graph without `start` it applies only when the node's prerequisites hold (5.8). Unlocking an unlocked node does nothing |

`of` defaults by owner kind as in section 2.2, and may select several owners; the action applies to each in owner order. `go-to-node` on a graph without `start` is a validation error.

There is no `lock-node`. *Adopted (Naib, 2026-12-25):* unlocks only accumulate within a round, which keeps every unlocked set a monotone quantity for Lumen (section 9.3). A door that closes again is an edge with an `if` on a stat or a state.

### 5.5 Events and conditions

| Event | Trigger filters | `self` | `other` | Fields |
|---|---|---|---|---|
| `enter-node` (existing) | `graph: Ref<"graph">`, `node?: Ref<"node">`, `of?: Selector` | the graph's owner | none | `from`: the node left |
| `leave-node` (new) | `graph`, `node?`, `of?` | the graph's owner | none | `to`: the node entered |
| `graph-ended` (new) | `graph`, `node?`, `of?` | the graph's owner | none | the ending is the trigger's `node` |

`node` filters on the node entered, left or ended at. `from` and `to` are `Ref<"node">` fields, read through a match (`event(from) == hall`). All three are `skill: false`.

| Condition atom | Parameters | True when |
|---|---|---|
| `at-node` (existing) | `graph`, `node`, `of?` | the owner's current node is `node` |
| `at-ending` (new) | `graph`, `of?` | the owner's current node is an ending |
| `node-unlocked` (new) | `graph`, `node`, `of?` | `node` is in the owner's unlocked set |

Text forms: `at-node(story, bright)`, `at-ending(story)`, `node-unlocked(ideas, frost)`. The end card's `stars` rows read them with `of: viewer`, which is valid in the View (things-and-players.md section 5.4).

### 5.6 Rooms and spaces

A node with `room` stands for a place in a space. *Adopted (Naib, 2026-12-25):* each room is its own space. A space already bounds collision and every spatial query (kernel-contracts.md section 2.7), so "which room is this in" is the space an instance belongs to, which the kernel already tracks. A four-room library is four spaces, each from a layout generator or a pack, and a room graph whose nodes name them.

- **Entering a room node** queues a kernel `transfer` (entity, space, anchor) for each traveller, to `room.space` at `room.at`, applied at the start of the next step's Movement (kernel-contracts.md section 2.7). That's the "`go-to-node` where a graph's nodes are rooms" kernel-contracts.md already names, and it applies however the node was entered. `space` may be left out when the game has one space, and then the transfer moves the traveller within it.
- **The arrival point** is the seat's point of the anchor for a traveller that is a seat's hero, as at a start anchor (things-and-players.md section 8.5), and otherwise the anchor's first point in its declared order.
- **Travellers** default by owner kind: the player's `hero` for a player graph; the heroes of the team's members for a team graph; every player's `hero` for a game graph; the owner instance itself for a thing or tag graph. `travellers` overrides that with a selector of instances, evaluated with `self` bound to the owner.
- **Held items travel with their holder.** Items held in a player or game container aren't spatial and stay where they are.
- **Consistency at load.** Every traveller template starts in the start node's room: its `start` placement is in that node's space. Otherwise validation fails with the fix (move the start, or change `start`).
- **Mode and space.** Each traveller template's physics mode must work in every room space it can reach, by kernel-contracts.md section 2.6's table.
- **One room graph per traveller.** Two graphs with room nodes whose travellers can select the same template are rejected, since their transfers would disagree.

Within a room the hero moves by physics as usual. Going through a door is an event edge, such as `on: { event: "touch", a: hero, b: cellar-door }`, or a rule with `go-to-node`. A game that wants one connected map uses one space and no room nodes.

The camera follows `hero(viewer)` into its new space; which space the renderer draws is a look concern outside this spec.

### 5.7 Endings and outcomes

Endings don't decide the outcome by themselves: goals stay rules, as D20 says. A recipe ties endings to `win`, `lose` and `end` with rules on `enter-node` with a `node` filter, or on `graph-ended` with an `if`, and the end card's `stars` read `at-node` (section 6 has both). Because those rules claim outcomes in the same cascade, the round ends in phase 8 of the step the ending is entered (rules.md section 4.5).

In a goal game, validation warns about an ending node that no rule or `stars` row reads, since reaching it would do nothing, and about a goal game whose every ending is unread by goal rules.

### 5.8 Unlocks

Each owner has a set of unlocked nodes. A locked node can't be entered by any edge or `go-to-node`, and an option leading to one is shown disabled.

**Unlock-only graphs.** A graph without `start` has no current node. It's an unlock tree: Ember Hill's new tower kinds, or a garden's new seeds. *Adopted (Naib, 2026-12-25):* its edges are prerequisites. `unlock-node` on a node succeeds only when every edge into it has an unlocked `from` and a true `if`; a node with no incoming edges unlocks freely. Edges in an unlock-only graph may not carry `on`, `after` or `text`, and every node is `plain`. A palette entry's `if: node-unlocked(ideas, frost)` shows the result.

### 5.9 Validation

- Node ids are written by the model and unique in the graph; `start`, every `from` and `to`, and every `Ref<"node">` in conditions, filters and actions name nodes of the named graph.
- `start` exists and isn't locked, unless the graph is unlock-only.
- Ending nodes have no out-edges; choice nodes have at least two, every one with `text` and none with `on` or `after`; only choice edges carry `text`; `graded` appears only on choice nodes.
- Every choice node has a `choose` Control that names its graph; that Control's `owner` selects at most one owner per seat; rules on it don't read `event(option)`.
- Room nodes: their anchors exist in their spaces (and are re-checked after re-resolution, things-and-players.md section 8.5); travellers select instances; section 5.6's load, mode and overlap checks pass.
- A node no edge, `go-to-node` or start can reach is a warning ("the cellar can never be reached"). A locked node that no `unlock-node` names is a warning.
- Event edges join the event graph: an edge on event E raises `leave-node` and `enter-node`, so an edge on `enter-node` of its own graph that can loop is rejected like any cycle (rules.md section 4.3).
- Caps of section 10.
- Text: node and edge text count towards rules.md section 10.2's caps, and "on screen at once" counts the text that can be visible at one node.

## 6. Example: a Night Library fragment

This fragment shows the shapes on a game in the spirit of The Night Library (engine-flexibility.md section 3, demo-gaps-2d.md). It isn't that demo's full recipe: there's no light puzzle, book sequence or code lock here, and the rooms, items and endings are cut down to what the blocks need to show. Ids are written; ranks and generated ids are left out, as rules.md section 12 does.

```ts
slots: [
    { id: "bag", on: { kind: "player" }, capacity: 6,
      combine: [ { a: "string", b: "magnet", makes: "fishing-line" } ] },
],

graphs: [
    // Where the player is. Each node is a room, and each room is its own space.
    { id: "rooms", on: { kind: "player" }, start: "hall",
      nodes: [
          { id: "hall", room: { space: "hall", at: "entry" }, text: "room-hall" },
          { id: "stacks", room: { space: "stacks", at: "entry" }, text: "room-stacks" },
          { id: "cellar", locked: true, room: { space: "cellar", at: "entry" }, text: "room-cellar" },
      ],
      edges: [
          { from: "hall", to: "stacks", on: { event: "touch", a: "hero", b: "stacks-door" } },
          { from: "stacks", to: "hall", on: { event: "touch", a: "hero", b: "hall-door" } },
          { from: "hall", to: "cellar", on: { event: "touch", a: "hero", b: "cellar-door" } },
          { from: "cellar", to: "hall", on: { event: "touch", a: "hero", b: "hall-door" } },
      ] },

    // How the story ends. The first edge whose condition holds, in rank order, is taken.
    { id: "story", on: { kind: "player" }, start: "searching",
      nodes: [
          { id: "searching" },
          { id: "bright", kind: "ending", text: "end-bright" },
          { id: "dim", kind: "ending", text: "end-dim" },
          { id: "caught", kind: "ending", text: "end-caught" },
          { id: "dark", kind: "ending", text: "end-dark" },
      ],
      edges: [
          { from: "searching", to: "bright",
            if: "count(contents(bag, tag: map-piece)) >= 3 && at-node(rooms, hall) && candle >= 120" },
          { from: "searching", to: "dim",
            if: "count(contents(bag, tag: map-piece)) >= 3 && at-node(rooms, hall)" },
          { from: "searching", to: "caught", if: "noise >= 3" },
          { from: "searching", to: "dark", if: "candle <= 0" },
      ] },

    // Pip the mouse, who fetches the grate piece for a bit of cheese.
    { id: "pip", on: { kind: "player" }, start: "idle",
      nodes: [
          { id: "idle" },
          { id: "ask", kind: "choice", text: "pip-ask" },
          { id: "fetching", text: "pip-fetching" },
          { id: "done", text: "pip-done" },
      ],
      edges: [
          { from: "idle", to: "ask", on: { event: "touch", a: "hero", b: "pip" } },
          { from: "ask", to: "fetching", text: "pip-yes", if: "in-slot(bag, tag: cheese)" },
          { from: "ask", to: "idle", text: "pip-no" },
          { from: "fetching", to: "done", after: 3 },
      ] },
],

controls: [
    { id: "bag", scheme: "bag", player: "each", slots: "bag" },
    { id: "pip-talk", scheme: "choose", player: "each", graph: "pip" },
],

rules: [
    { id: "pick-up", when: { event: "touch", a: "hero", b: "tag:loot" },
      do: [{ act: "put-in-slot", slot: "bag", item: "other" }] },
    { id: "open-cellar", when: { event: "choice", control: "bag", verb: "use" },
      if: "has-tag(other, key) && at-node(rooms, hall)",
      do: [{ act: "unlock-node", graph: "rooms", node: "cellar" }, { act: "remove", target: "other" }] },
    { id: "pay-pip", when: { event: "enter-node", graph: "pip", node: "fetching" },
      do: [{ act: "remove", target: "contents(bag, tag: cheese, pick: oldest)" }] },
    { id: "pip-brings", when: { event: "enter-node", graph: "pip", node: "done" },
      do: [{ act: "spawn", make: "grate-piece", into: { slot: "bag" } }] },
    { id: "fish", when: { event: "choice", control: "bag", verb: "use" },
      if: "has-tag(other, line) && at-node(rooms, cellar)",
      do: [{ act: "spawn", make: "grate-piece", into: { slot: "bag" } }, { act: "remove", target: "other" }] },
    { id: "won-bright", when: { event: "enter-node", graph: "story", node: "bright" }, do: [{ act: "win" }] },
    { id: "won-dim", when: { event: "enter-node", graph: "story", node: "dim" }, do: [{ act: "win" }] },
    { id: "lost", when: { event: "graph-ended", graph: "story" },
      if: "at-node(story, caught) || at-node(story, dark)", do: [{ act: "lose" }] },
],

view: {
    overlays: [ { widget: "bag", control: "bag" }, { widget: "choices", control: "pip-talk", near: "pip" } ],
    panels: [ { widget: "panel", graph: "rooms" }, { widget: "panel", graph: "pip" }, { widget: "panel", graph: "story" } ],
    end: { stars: [ { if: "at-node(story, bright, of: viewer)", stars: 3 },
                    { if: "at-node(story, dim, of: viewer)", stars: 2 } ] },
},
```

How it reads:

- `bag` is owned by each player, so `pick-up`'s `of` defaults to `owner`, the player whose hero touched the loot (section 2.2). The fishing line is `string` and `magnet` combined through the bag's `combine` verb and the preset's `bag-combine` rule (section 3.6).
- `rooms` moves the player's hero between three spaces. Touching `cellar-door` while the cellar is locked does nothing, because the edge's `to` is locked (section 5.1). Using a key in the hall unlocks it, and the key is removed from the bag (`slot-taken` with `how: remove`).
- `dark` is a condition edge rather than an event edge on the candle's `stat-zero`. `candle` is a game stat run down by its clock, so its `stat-zero` has the game as `self` and no instigator, and by section 5.2 it doesn't apply to a player's graph. The condition edge reads the game stat from every player's row and is taken in the next phase 3.
- `story` has two ways to win. If both hold on the same step, `bright` is taken because its edge comes first in rank order. Swapping their ranks is a real edit, `{ "op": "set", "path": [..., "rank"], "value": { "after": ... } }`, and changes which ending a kid gets.
- `pip` asks a question through `pip-talk`. "Yes" is disabled without cheese in the bag. After three seconds at `fetching` the condition edge to `done` is taken in phase 3, and `pip-brings` spawns the grate piece straight into the bag. `pay-pip` removes one cheese, the oldest, through `contents` with `pick` (section 3.3).
- Endings feed rules: entering `bright` or `dim` claims `win`, and `caught` or `dark` claims `lose` through one rule on `graph-ended`. The end card's stars read the same nodes for the viewer.
- Rules on the `choice` event read `other`, which is the bag item for the `use` verb (rules.md section 4.2), so no `event(item)` is needed.

## 7. Ids, ranks and paths

### 7.1 Ranks

things-and-players.md section 7.1 lists slot combine rules as ranked, proposes ranks on graph edges, and says graph nodes carry no rank. This spec needs three more ranked collections, *Adopted (Naib, 2026-12-25)*:

- **Top-level `slots` and `graphs`.** Containers and graphs are hashed, snapshotted and stepped in a fixed order (phase 3 runs graphs one after another, and a removed holder's containers are emptied one after another). Without a rank that order would fall back to ids, and a rename would change `hash64()`. Their ranks play the part a stat's rank plays for the stat index.
- **Graph nodes.** The current node and the unlocked bits are stored as node indices. If those indices followed ids, renaming a node would change the per-step state hash, which things-and-players.md section 7.6 step 6 forbids. Nodes get a rank that fixes their compiled index and nothing else: no edge, choice or event is ordered by node rank.
- **Start entries** of a Slots block, since their items are created in order and take spawn keys in that order.

Edges keep their rank, unique within the graph's `edges` collection. Edges out of one node are tried in rank order among themselves, and a choice node's options are its out-edges in that order, so a choice's index survives renames and edges added elsewhere in the graph.

### 7.2 Ids

- Top-level Slots and Graph ids and graph node ids are written by the model and are `Ref` targets (`Ref<"slots">`, `Ref<"graph">`, `Ref<"node">`), as things-and-players.md section 7.2 already says for nodes. A draft that leaves a node id out fails validation with the path.
- Generated ids, by things-and-players.md section 7.2's hints: an edge `<from>-to-<to>` (`hall-to-cellar`, then `hall-to-cellar-2`), a combine rule `<item>-with-<item>` from its `a` and `b` (`string-with-magnet`; a tag gives its name), a start entry the template it names, and a `SlotsOverride` the Slots block it names.
- No rule names an edge or a combine rule, so neither is a `Ref` kind.

### 7.3 Paths

```json
{ "op": "set", "path": ["slots", { "id": "bag" }, "capacity"], "value": 8 }
{ "op": "add", "path": ["slots", { "id": "bag" }, "combine"],
  "value": { "a": { "sel": "thing", "thing": "lamp" }, "b": { "sel": "thing", "thing": "oil" },
             "makes": "lit-lamp" } }
{ "op": "set", "path": ["graphs", { "id": "story" }, "edges", { "id": "searching-to-bright" }, "if"],
  "value": "count(contents(bag, tag: map-piece)) >= 3 && at-node(rooms, hall) && candle >= 90" }
{ "op": "set", "path": ["graphs", { "id": "rooms" }, "nodes", { "id": "cellar" }, "locked"], "value": false }
{ "op": "set", "path": ["things", { "id": "kart" }, "slots", { "id": "seats" }, "capacity"], "value": 4 }
```

`touches` scopes already have rows for `slots` and `graphs` (releases-and-turns.md section 2.3). The `content` class may set node text; edge `text` is option text of the same kind and should sit in the same scope (section 13). `graded` on a choice node is in no scope, as for a `choose` Control.

## 8. Hashes, snapshots and frames

### 8.1 `simHash` and `lookHash`

Every field of a Slots or Graph block is in the simulation projection, ids included, as for every block. Text fields (`text` on nodes and edges) hold `Ref<"text">` ids, and the strings themselves sit in the `text` table, in the look projection (build-plan.md section 3.3). So rewording a node's line changes `lookHash` and not `simHash`, and adding an option changes `simHash`. `graded` is in the simulation projection and read only by validation, as for a `choose` Control. A rename changes `simHash`, as things-and-players.md section 7.6 step 6 expects.

### 8.2 The state hash and snapshots

The per-step state hash (`hash64()`) and snapshots gain, *Adopted (Naib, 2026-12-25)*:

- **Containers:** for each Slots block in rank order, for each owner row in owner order (the game; seats by seat number, every reserved seat included; teams by rank; instances in arena slot order up to the high-water mark, following B4), the row's length and its item handles in put-in order. The free list of instance rows is included, as B4 includes the arena's free list.
- **Graphs:** for each graph in rank order and each owner row in the same order, the current node index (or none), `entered`, and the 64 unlocked bits.
- **The `selected` bag item** per seat, already in the hash as Control state (ui-and-brand.md section 2.4).
- **The held flag** on each instance is derived from the container rows, rebuilt on restore, and in neither the hash nor the snapshot, like the dynamic grid (B4).

Nothing in these orders reads an id: Slots blocks, graphs and nodes by rank, owners by seat number, team rank and arena slot. So a rename of any Slots block, graph, node, edge or combine rule leaves `hash64()` unchanged, which the fuzz test in things-and-players.md section 7.6 checks.

### 8.3 Frames

The widget section of the frame (ui-and-brand.md section 2.4) is output only. For the blocks here it carries:

- **A HUD entry bound to a container:** the template index of each held item in put-in order, so the host can draw the right look, with the item's spawn key beside it (abi-v1.md section 7.2's `HudItem`). The simulation holds no ids at run time, so the frame carries indices, not ids.
- **A HUD entry bound to a node:** the node index in rank order.
- **A graph-backed `choose` interaction:** the out-edges of the owner's current node as `(option index, text id, enabled)`, in rank order.
- **A panel bound to a graph:** the text id of the viewer's current node, in the panel's entry.

## 9. Lumen

### 9.1 The effect graph

lumen-composed.md section 3 builds one graph of stocks, supplies and edges per version. Slots add, *Adopted (Naib, 2026-12-25)*:

- **Slot stocks:** one node per Slots block, owner and item template, whose value is how many items of that template the owner's container holds. For `"many"` holder templates there's one stock per holder template, as for instance stats (lumen-composed.md section 3.1).
- **Edges:** `put-in-slot` is a conserving move from the item template's loose supply into the slot stock, and `take-from-slot` the reverse; `move-to-slot` and `swap-slots` are conserving moves between slot stocks; `combine` is a destroy edge on one `a` stock and one `b` stock and a create edge on the `makes` stock, bounded by the smaller input; `spawn` with `into` is a spawn edge into the slot stock; `remove` of a held item is a destroy edge on its stock.
- **Capacity** is each slot stock's `max`, so lumen-composed.md section 5.4's clamping rule applies: a goal `count(contents(bag)) >= 5` with a capacity of 4 is Refuted at the start, with the cut "the bag holds 4 and you need 5".

So `count(contents(...))` is a tracked quantity when every edge into its stock has a known bound, by lumen-composed.md section 4.1's rule. A module's `need.slot` access maps to the same edges: `put`, `take`, and `consume` as a take plus a destroy.

Action registry entries declare these in `effects`. lumen-composed.md section 3.3's `ActionEffects` has no field for them yet; *Adopted (Naib, 2026-12-25):* it gains `slots?: { param: string; access: "put" | "take" | "move" | "consume" | "combine" }[]` and `graph?: { param: string; access: "go" | "unlock" }`, so the effect graph and `graph-ends` find every writer of slot and graph state from the registry rather than from atom names (section 13).

Graph state isn't a stock. It's read through goal shapes and the `graph-ends` provider below.

### 9.2 Goals

Goal normalisation (lumen-composed.md section 5.1) already maps `enter-node` and `at-node` to a node goal. This spec adds, *Adopted (Naib, 2026-12-25)*: `graph-ended` with a `node` filter is the node goal on that ending; `graph-ended` without one, and `at-ending`, are the node goal on "any ending of that graph", with any `if` as a guard; `leave-node` is a node goal on the nodes reachable from the one left. Sub-goals for node goals are a path through the graph whose edge conditions become sub-goals (lumen-composed.md section 5.2), which `graph-ends` supplies.

### 9.3 The `graph-ends` provider

lumen-composed.md section 7.2 lists `graph-ends`: "a Graph block with ending nodes; reachable endings, dead ends, which items each ending needs (exact)". This section defines it.

**Pattern.** A Graph block with at least one ending node, where a goal rule (one that can claim `win`, `lose` or `end`, followed through emit chains) reads that graph through `enter-node`, `graph-ended`, `at-node` or `at-ending`. The pattern reads block shapes and the effect graph, never ids, labels or preset names (lumen-composed.md section 7.1).

**The story state.** The provider builds an abstract state from what the matched graph's edges and the story rules read:

- for each graph involved, each owner row's current node and unlocked set;
- for each Slots block a guard reads, each owner's held items by template, counted up to capacity;
- for each machine a guard reads, its current state;
- for each tracked stat a guard compares with a literal, which side of each literal it's on.

A **story rule** is a rule, transition or edge whose actions change that state: `go-to-node`, `unlock-node`, the slot actions, `spawn` with `into`, `remove` of a held item, `set-state`, and `change-stat` on those stats. Each becomes an abstract transition: its guard (trigger and `if`) and its effect.

**Triggers.** A trigger decided by the story state (`enter-node`, `leave-node`, `graph-ended`, slot events, `choice` on a Control whose options the state fixes, `state-entered`, stat events on the tracked stats, and emit chains of those) is followed exactly. A contact trigger with an instance of template T is **available** at a story state when T has a live, loose instance in the space the travellers occupy at that state; with no room nodes, in any space. Every other trigger (`input`, `timer`, `chance`, spatial conditions, untracked stats, module events) is taken as possibly true, which over-approximates.

**Room reach.** Contact availability assumes the hero can reach every placed thing inside a room. The provider requires LUM-2's over-approximation to show that every start position and anchor in each room space is reachable from that room's entry for the travellers' physics mode. When that isn't shown for a room, the contacts in that room count as possibly true.

**Exact or bound.** The abstraction is **exact** when every guard and trigger is followed exactly, every room's reach is shown, no module writes a slot, stat or machine the abstraction reads, and every item template the guards read has a bounded supply. Then every abstract path is a path some play of the game can follow, apart from time. Otherwise the provider runs in **bound** mode: the abstraction has every real path and possibly more. The review records the mode and, for bound mode, each guard that made it so, as coverage reasons (`graph-ends: possibly-true <rule or edge>`).

**What it computes,** by enumerating every abstract state reachable from the start:

| Fact | Meaning | Kind, exact mode | Kind, bound mode |
|---|---|---|---|
| `endings` | the ending nodes some reachable state enters | exact | bound: an ending outside the set can't be reached in the game |
| `unreachable` | nodes no reachable state enters, and nodes never unlocked | exact | bound, the same way |
| `dead-ends` | reachable states from which no win ending of that side is reachable, with a shortest abstract path to each | exact | hint |
| `needs` | for each ending, the item templates every path to it holds at some point | exact | bound: every item listed is needed |
| `ways` | for each ending, the minimal sets of item templates that suffice, up to 8 sets | exact | hint |
| `paths` | a shortest abstract path to each ending | hint | hint |

Why the kinds differ: an over-approximation can make an unreachable ending look reachable, never the reverse, so "unreachable" is sound in both modes. More paths can only shrink the intersection of what every path needs, so each item in `needs` is really needed in both modes. Dead ends and minimal sets depend on which states are really reachable, so they're exact only in exact mode.

**How the facts are used:**

- A win goal on an ending outside `endings` is Refuted, with the cut naming the ending and the guards that block it ("the cellar never unlocks, so the grate piece can't be fetched").
- A dead end, in exact mode, is a trap when lumen-composed.md section 5.4's second condition holds (no fail, `end` or deadline ends the round within the wait limit). The trap-seeking bot follows the abstract path to make a witness tape, and a tape that reaches it blocks the version (lumen-composed.md open decision 7). In bound mode a dead end is a target for that bot, and blocks only if a tape reaches it.
- `paths` become the planner's sub-goals, chained by snapshot (lumen-composed.md section 5.2). Whether an ending is reached in time, before a candle runs out, comes from those tapes and the `deadline` provider. `graph-ends` doesn't reason about time beyond `after` edges, which it treats as always eventually available.
- `needs` and `ways` give the studio's graph card its lines ("The grate piece needs the fishing line or Pip"), and the checks that each clue is necessary.

**With `state-search`.** A puzzle inside a room (a book sequence, a sliding lamp) is `state-search`'s, and it usually raises an event or changes a stat that a story rule reads. When `state-search` proves the puzzle can be solved from every state the story can enter it in, that trigger counts as followed exactly; when it proves it can't, as never available. Otherwise it's possibly true.

**Several seats.** With graphs and containers per player and no guard that reads another player's rows, the provider analyses one owner at a time. Otherwise it analyses the owners together, which multiplies states.

**State cap.** *Adopted (Naib, 2026-12-25):* at most 65,536 abstract states per graph analysis. Over the cap, the provider declines with the coverage reason `graph-ends: state cap` and the goal falls to the generic search. The prototype's own branch check visited 10,000 to 21,000 puzzle states per seed (demo-gaps-2d.md), which is a different search and says nothing about this one's state count or time; both are to measure in LUM-12L (section 14).

**Tests for admission** follow lumen-composed.md section 7.3: renaming every id and reordering independent edges gives the same facts; the same story written as a graph and as rules with `go-to-node` gives the same endings and needs; and near misses decline with the right reason (section 12).

### 9.4 Bots, lints and quizzes

- **Bots.** The `choose` bot action (LUM-6) works on a graph-backed Control unchanged: its candidates are the enabled out-edges of the current node, sent through `choice` seat events. The `bag` bot action is lumen-composed.md section 10.1's, over contents in put-in order and combine rules in rank order.
- **Reward lint.** rules.md section 10.1 already counts an item put into a player's container and an unlock in a graph as rewards. `spawn` with `into` from a weighted `make` list behind `input`, `choice` or a stat spend is rejected like any block-built slot machine. `combine` is deterministic and isn't a random node.
- **Quizzes.** A graded choice node is checked by rules.md section 10.3, with the node in place of the Control.

## 10. Cost, caps and population

- **Work units.** Each new atom declares `base + perTarget` in its registry entry (rules.md section 9.1). For the slot actions a target is an item moved; for `contents`, `in-slot` and `slot-is-full`, a candidate is a held item visited; for `go-to-node` and `unlock-node`, an owner. Graph edges checked in phase 3 and in the edge pass are charged as condition evaluations against the shared per-step block budget, which the stress suite sets (rules.md section 9.1).
- **Caps,** *Adopted (Naib, 2026-12-25)*, all design targets: capacity at most 16 per container; at most 16,384 item cells and 16 Slots blocks per recipe (section 2.5); at most 64 nodes and 256 edges per graph, so the unlocked set fits 64 bits; at most 16 graphs per recipe; and section 9.3's 65,536 abstract states per `graph-ends` analysis.
- **Population analysis** (rules.md section 9.3): a combine rule is a source of `makes` and a sink of its inputs; `spawn` with `into` is a source, bounded by the containers it fills; start items are sources made once per owner. Items held in containers count towards the 2,000 live instances.

## 11. How it compiles

A note for SCH-1, SIM-6b and the ABI spec; the byte layouts belong to spec/abi-v1.md.

- **SCH-1** types the blocks as written here, with `Thing.slots` as `SlotsOverride[]`, the second `choose` form, the panel's `graph` field, and the new ranked collections.
- **Slot tables:** per Slots block in rank order, `rows × cells` handles plus a length per row and, for instance containers, a row index column on the arena and a free list of rows. The compiler writes each block's row count and cell count into the binary, so `load` sizes everything before step 0.
- **Graph tables:** per graph in rank order and owner row, `{ node u8 | none, entered u32, unlocked u64 }`. Nodes are indexed in rank order, edges are compiled into per-node lists in rank order, and each edge's `on`, `if` and `after` compile like a transition's.
- **Held flag:** a derived column on the arena, rebuilt from the slot tables on restore, read by collision, the broad phase, queries and behaviours to skip held instances.
- **Transfers** from room nodes are queued as kernel commands and applied at the start of Movement.
- **SCH-10** adds the validation of sections 3.8 and 5.9 and the event-graph nodes for graph edges. **SIM-6b** runs them. LUM-10 adds the effect-graph edges of section 9.1; LUM-12 builds `graph-ends` in M2, as build-plan.md section 5.2 already plans, and LUM-6 the bot actions.

## 12. Test cases

These go into the SCH-1, SCH-2b, SCH-10 and SIM-6b suites and LUM-12's provider tests. Expected results are what this spec predicts; none has been run.

**Slots**

| Case | Setup | Expected |
|---|---|---|
| S1 | put five items into a capacity-4 container in one action | four held, in instance order; one `slot-full` after the fourth `slot-put`; the fifth stays loose |
| S2 | an item whose template carries none of `accepts` | refused, no event |
| S3 | put a, b, c; take b; put d | contents a, c, d; bag item index 1 resolves to c |
| S4 | take a and put it back | contents end with a; a `pick` on its old index selects a different item |
| S5 | two combine rules match one pair | the lower rank wins; renaming both and moving neither changes nothing |
| S6 | `combine` with no matching rule through the bag | nothing changes; the `choice` event is on the tape |
| S7 | `swap-slots` between a player's bag and a stall | each item at the end of the other's container; `slot-taken` twice, then `slot-put` twice |
| S8 | remove a pot holding three items | `removed` for the pot, then the items in put-in order, next wave; a rule on the pot's `removed` reads its contents through `self` |
| S9 | a held item and a hero at the same position | no `touch`; `nearest(tag:apple, from: hero)` doesn't return it; it isn't drawn on the stage |
| S10 | take an item from a kart that moved this step | the item appears at the kart's position after Movement and has no contacts until the next Movement |
| S11 | put an instance that holds items | refused (no nesting) |
| S12 | `spawn` with `into` a full container | nothing made, no `spawned` |
| S13 | snapshot and restore at random steps while items move between containers | hashes match a straight run; the held flag is rebuilt |
| S14 | rename every Slots block and combine rule | `hash64()` unchanged on a replayed tape; `simHash` changes |
| S15 | a recipe over 16,384 item cells | validation fails with the count |
| S16 | a player-owned bag in a two-seat game | each seat's bag holds its own items; a bag Control with `player: "each"` presents the right one per seat |
| S17 | a goal `count(contents(bag)) >= 5` on a capacity-4 bag | Refuted at the start, cut "the bag holds 4 and you need 5" |

**Graphs**

| Case | Setup | Expected |
|---|---|---|
| R1 | two condition edges from one node that both hold | the lower rank is taken; moving ranks changes the result |
| R2 | an edge whose `to` is locked, and a later one that isn't | the later one is taken |
| R3 | `go-to-node` across rooms | `leave-node` then `enter-node` next wave; the hero is in the new space after the next Movement; held items go with it |
| R4 | entering an ending | `enter-node` then `graph-ended`; a `win` rule on it ends the round in phase 8 of the same step |
| R5 | a choice node answered through a graph-backed `choose` | the chosen edge is taken in wave 0; a disabled option's choice is dropped at latch |
| R6 | two seats choose on a game graph in one step | the lower seat's edge is taken; the other does nothing; identical hashes on every target |
| R7 | a choice whose edge `if` turns false between latch and wave 0 | not taken; the `choice` event still reaches rules |
| R8 | a node with an `after: 3` edge | taken in the phase 3 of the step 180 steps after entry, at 60 Hz |
| R9 | an event edge on `enter-node` of its own graph that loops | rejected by the cycle check |
| R10 | an unlock-only graph where a node has two prerequisites, one unlocked | `unlock-node` does nothing until both are |
| R11 | rename every node and edge | `hash64()` unchanged on a replayed tape |
| R12 | a choice node with no Control naming its graph | validation error |
| R13 | a traveller whose start isn't in the start node's room | validation error with the fix |
| R14 | a rule reading `event(option)` on a graph-backed Control | validation error naming `enter-node` |

**`graph-ends`**

| Case | Recipe | Expected |
|---|---|---|
| N1 | section 6's fragment, with the map pieces placed in the rooms and every room's reach shown | exact mode; `endings` all four; no dead end; `needs` for `bright` and `dim` lists the three map-piece templates; `ways` for `dim` has two sets that differ only in how the grate piece is got: the key, string, magnet and fishing line, or the cheese |
| N2 | N1 with the magnet removed from the level | `ways` for `dim` has only the cheese set; endings unchanged |
| N3 | N1 with the magnet and the cheese removed | `bright` and `dim` unreachable; the win goals Refuted, with a cut naming the grate piece |
| N4 | N1 without the cheese, with the string kept in the cellar, and a second `use` rule in the stacks that takes the key for nothing the story needs | a dead end once the key is used in the stacks; neither lose ending fires within the wait limit, so it's a trap; the trap-seeking bot's tape reaches it and the version is blocked |
| N5 | N1 with every id renamed and independent edges reordered | the same facts |
| N6 | N1 with the pick-up rule guarded by `chance(0.5)` | bound mode, coverage `graph-ends: possibly-true pick-up`; `endings` and `needs` still reported, dead ends as hints |
| N7 | N1 with the story written as rules with `go-to-node` instead of edges | the same endings and needs |
| N8 | a graph whose story state exceeds the cap | the provider declines with `graph-ends: state cap`; the goal falls to the generic search |

## 13. Changes needed elsewhere

These are the edits this spec asked of other files. They were made on 2026-12-25:

- **things-and-players.md:**
  - Section 2.1: `Thing.slots` becomes `SlotsOverride[]` (section 2.1 here); ownership comes from the Slots block's `on`.
  - Section 4.1: add the `event(<field>)` selector (section 3.3 here).
  - Section 4.3: `contents` returns items in put-in order, an exception to query order.
  - Section 7.1: add top-level `slots` and `graphs`, Slots `start` entries and graph nodes (for compiled indices only) to the ordered collections. The section now says graph nodes carry no rank, which conflicts with 7.6 step 6 once node indices are hashed (section 7.1 here). The same question applies to states inside a States block if their compiled index would otherwise follow ids.
  - Section 7.2: id hints for start entries and `SlotsOverride`.
- **rules.md:**
  - Section 2.1: add `slot-is-full`, `at-ending` and `node-unlocked` to the condition atoms, and `contents` to the set queries.
  - Section 4.1: phase 3 runs graph condition edges after machines; phase 7 runs event and choice edges as phase `first` entries after machine event transitions.
  - Section 4.2: rows for `slot-put`, `slot-taken`, `slot-combined`, `leave-node` and `graph-ended`, and the filters of `slot-full` and `enter-node` as section 3.2 and 5.5 here give them.
  - Section 5: point the slot-contents item at section 3.5 here.
  - Section 8: a bag-row entry's `slot` (a fraction of the way through the bag) shares its name with the Slots block; renaming it (for example to `pin`) would avoid the model confusing the two. Appendix A of engine-flexibility.md uses it.
  - Section 10.1: add the new events to the `skill: false` list.
- **ui-and-brand.md:**
  - Section 2.3: the `bag` scheme's `holder` selects the container's owner, with the default by owner kind (section 3.6 here); today it's limited to instances, which can't present the player-owned bag that things-and-players.md section 5.2 teaches. Add the graph-backed `choose` form and the panel's `graph` field (section 5.3 here).
  - Section 2.4: "slot item ids | graph node id" becomes template indices and a node index (section 8.3 here).
  - Section 2.5: the sentence that the Slots spec is still to be written can point here; the put-in order is kept as array order rather than a stored number, with the same behaviour.
- **engine-flexibility.md section 5.4:** add the new events (`slot-put`, `slot-taken`, `slot-combined`, `leave-node`, `graph-ended`), conditions (`slot-is-full`, `at-ending`, `node-unlocked`), the `contents` query, and the actions `move-to-slot`, `swap-slots` and `unlock-node`, with `spawn`'s `into`. **Section 5.3** and build-plan.md section 3.1 list "path networks" and "canal channels" under Graph; this spec treats physics path networks as spaces (kernel-contracts.md section 2.6) and Graph as story state only (section 4.1 here), so those rows should say so.
- **build-plan.md section 3.1:** the Slots and Graph rows point here with their shapes; the "Order is rank order" list adds top-level `slots` and `graphs`, Slots start entries and graph nodes. SCH-1's and SIM-6's tests can cite section 12 here.
- **kernel-contracts.md:** section 2.4 and 2.7: held instances have no body in collision, contacts or queries, and a `transfer` carries the holder's held items. `gen:rooms`' declared anchors (an `entry` per room, as section 6 here assumes) aren't specified anywhere yet; its registry entry should list them.
- **lumen-composed.md:** section 3.1 and 3.3: slot stocks and their edges, and `ActionEffects` gains `slots` and `graph` (section 9.1 here); section 5.1: normalise `graph-ended`, `at-ending` and `leave-node` (section 9.2 here); section 7.2: the `graph-ends` row can point at section 9.3 here for its facts, kinds and preconditions, where "exact" holds only in exact mode.
- **modules-and-blocks.md section 3.1:** `ctx.slot.items` returns put-in order; there's no graph need, so modules reach graphs only through events that edges or rules handle (section 14, item 27).
- **releases-and-turns.md section 2.3:** the `content` class may set node text; edge `text` (option text) should be settable in the same way.

## 14. Decisions adopted on 2026-12-25

Naib adopted all of these as written on 2026-12-25:

1. Slot contents are instances held off the field: live in selectors, with stats, machines and modules, but no body, contacts, spatial queries or behaviours (2.3).
2. No nesting: a holder can't be put into a container, and a held item's containers refuse puts (2.3).
3. Contents are a compact array in put-in order; taking an item closes the gap and putting it back appends it (2.4).
4. Capacity `Range(1, 16, 1)`; at most 16,384 item cells and 16 Slots blocks per recipe (2.5, 10).
5. `accepts` is an any-of tag filter, with no refuse list (2.5).
6. Template capacity overrides through `Thing.slots` as `SlotsOverride[]`, with ownership only from the Slots block's `on` (2.1).
7. Combine rules consume both inputs and make one item; the first match in rank order wins (2.6).
8. Slot start entries, created with their owner, raising no slot events (3.4).
9. The actions `move-to-slot` and `swap-slots`, and `spawn`'s `into` parameter (3.1).
10. A refused slot action raises no event; no `slot-refused` in the pilot (3.1).
11. The events `slot-put`, `slot-taken` (with `how`) and `slot-combined`, and that a combine raises no `slot-taken` or `slot-put` (3.2).
12. The conditions `slot-is-full` and the set query `contents`, with counts written as `count(contents(...))` rather than a count atom (3.3).
13. The `event(<field>)` selector for an event's instance fields (3.3).
14. A removed holder's contents are removed with it, in put-in order, as rules.md section 5 proposed (3.5).
15. The `bag` Control's `holder` selects the container's owner, defaulting by owner kind (3.6).
16. Graphs on any of the five owner kinds, each owner with a current node and an unlocked set (4.1, 4.4).
17. The first edge in rank order that can be taken is taken, skipping edges into locked nodes; at most one edge per owner per wave and per phase 3 (5.1).
18. Condition edges in phase 3 after machines; event and choice edges in the cascade as phase `first` entries after machine event transitions (5.2).
19. Which owners an event applies to: every event for a game graph, `self` for an instance graph, `self` or `instigator` for player and team graphs (5.2).
20. No `enter-node` for the start node (4.4).
21. Choice nodes answered through a `choose` Control that names the graph, whose options are the out-edges; the `choice` event carries no `option` for it, and the edge's `if` is checked again in wave 0 (5.3).
22. A panel may name a graph and show the current node's text (5.3).
23. `go-to-node` to the current node or a locked node does nothing (5.4).
24. `unlock-node` with no `lock-node`, so unlocks only accumulate in a round (5.4).
25. Unlock-only graphs, whose edges are prerequisites that must all hold (5.8).
26. Each room is its own space, and entering a room node transfers the travellers, with section 5.6's defaults and load checks (5.6).
27. Modules get no graph need in API v1 and reach graphs through events (13).
28. Ranks on top-level `slots` and `graphs`, Slots start entries, and graph nodes (for compiled indices only) (7.1).
29. Graph caps: 64 nodes and 256 edges per graph, 16 graphs per recipe (10).
30. `pick` on `contents` (oldest or newest matching item, at most one) as the way a rule names one item of a kind (3.3).
31. The slot and graph additions to the effect graph and to `ActionEffects` (9.1), and the goal normalisation of `graph-ended`, `at-ending` and `leave-node` (9.2).
32. `graph-ends` as defined in 9.3: the story state, the room-reach precondition, exact and bound modes, the fact kinds per mode, and the 65,536-state cap.

Still to measure:

- Whether the item-cell cap and the slot and graph tables fit the tier 3 play and review arenas beside a full game, against the B13 memory table (2.5).
- The work-unit costs of the new atoms and of graph edges per step, from the stress suite on the tier 3 profile once SIM-6b charges work units (10).
- `graph-ends`' state counts and time per version on the Night Library and the story and quiz corpus, in LUM-12L, and whether 65,536 states is the right cap (9.3).
- Whether models write graphs, choice nodes and slot rules reliably on first drafts, in the blocks spike (P0-8), which writes the twenty demos as block recipes by hand and runs the open prompts.
