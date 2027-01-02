# Things, instances and players

Written 2026-12-24 to resolve findings H3, M2 and M11 of [plan-review-2026-12-24.md](../plan-review-2026-12-24.md). It defines how a recipe names the objects in a game, who owns a stat, how a rule says which object it means, how players and teams appear in the recipe, how ops reach every field, and how layout provenance is stored. Nothing here is built. Each section marks what follows from Naib's decisions of 2026-12-24 ([engine-flexibility.md](../engine-flexibility.md) sections 5, 10, 11 and 13), and what is a proposal. Proposals that need a product choice are labelled "Proposed (pending Naib)" and repeated in the open decisions at the end.

Rule semantics belong to [rules.md](rules.md) (finding H2). The two specs share the definitions below, and each one is written the same way in both files:

- the stored selector form, an object with a `sel` field such as `{ "sel": "thing", "thing": "goose" }` (rules.md section 1.1, and section 4.1 here, which lists every selector);
- the stat reference `{ "stat": Ref<"stat">, "of"?: Selector }`, and the defaults that apply when `of` is left out (rules.md section 1.2, spelled out in section 3.2 here);
- the stored form of a stat's owner kind, `{ "kind": "player" }` and so on (rules.md section 12, and section 3 here);
- the condition tree and its text form, with stat reads written `apples of owner(other)`, the aggregates `count`, `sum`, `min` and `max`, and the quantifiers `any` and `all` (rules.md sections 2.1 and 2.2);
- the rule shape, with `if` beside `when` (rules.md section 3.1);
- the schema-assigned `rank` and the order it gives (rules.md section 3.2, and section 7.1 here, which says how ranks are allocated and changed);
- `self` and `other` per event kind, with touch matched in both directions (rules.md section 4.2);
- behaviour targets, which return at most one instance (rules.md section 6, and section 4.5 here);
- instance order by spawn key (rules.md sections 1.1, 4.2, 4.3 and 5), which sections 2.2 and 4.3 here define.

This page adds the player, team and owner selectors, the stat owner kinds, and the outcome model. Where another doc needs to change, section 11 lists it. Conditions in the examples are written in rules.md's text form for readability; the schema parses them into trees and stores the trees.

## Contents

1. Summary
2. Templates and instances
3. Who owns a stat
4. Selectors
5. Players and teams
6. Win, lose and outcomes
7. The op path model
8. Layout provenance
9. The goose two-player edit, done correctly
10. How it compiles
11. What other docs need to change
12. Open decisions

---

## 1. Summary

- **A thing is a template.** Instances exist only at run time. A template says how many instances it has: one named instance, one per seat, or any number made by spawners and actions.
- **Every stat has an owner kind:** the game, each player, each team, or each instance of a template or tag. A stat reference is a stat id plus a selector that picks the owner, never a dotted string like `hedgehog.apples`.
- **Selectors are typed and have a cardinality.** Each one returns instances, players or teams, and is known to return one, at most one, or many. A position that needs one value rejects a selector that can return many, so "which goose?" is a validation error and not a run-time guess.
- **`hero` means a player's controlled thing.** In a game with several seats it's a set, and validation flags every place that assumed it was one object.
- **Players are seats in the recipe**, with optional teams. Controls and stats can be per player. `win` and `lose` take a player or team, and an outcome model covers solo, together, each player and teams, with ranking and draws.
- **Every element of a keyed collection has an id**, generated deterministically by the schema when the model leaves it out (value sets, fixed tuples and the lists inside opaque values have none, section 7.1), and every element that runs or is drawn in order has a `rank` that fixes its order and keys its random stream. No string the model writes is ever an object key, every cross-reference is a `Ref` field, and nothing at run time reads an id. A fuzz test checks that every field can be reached by a path.
- **Layout provenance is stored** as `{ generator, version, seed, params }` beside the resolved output. Ops on provenance re-resolve, and every anchor reference is checked against the new output. Spawners that run during play pick positions with seeded queries inside the simulation.

## 2. Templates and instances

The Thing block ([engine-flexibility.md](../engine-flexibility.md) section 5.3) already describes a prototype: tags, a body, a look, starting stats, behaviours and slots. This spec makes that explicit. A `things` entry is a **template**. The objects that move, touch and get removed are **instances**, created at run time from a template.

### 2.1 How many instances a template has

Each template declares `count`:

| `count` | Instances | Created | Example |
|---|---|---|---|
| `"many"` (default) | zero or more | by spawners and the `spawn` action | apples, beetles, snowballs |
| `"one"` | exactly one, named by the template id | at load, at the template's `start` anchor | the goose, the nest, the spring in Ember Hill |
| `"per-seat"` | one for each joined seat listed in `seats` (default: every seat) | when the seat's join is applied (section 5.5), at that seat's point of the `start` anchor | the hedgehog in a two-player goose game, each player's kart |

A `"one"` template is a **named single instance**: its id is both the template id and the name of the instance, so the selector `goose` (stored `{ "sel": "thing", "thing": "goose" }`) means that one goose. This replaces the old split between `prototypes` and `entities` in build-plan.md section 3.1.

```ts
interface Thing {
    id: Id;
    rank: Rank;                                    // schema-assigned (section 7.1)
    count?: "many" | "one" | "per-seat";          // default "many"
    seats?: Ref<"seat">[];                         // per-seat only; default every seat
    start?: Placement;                             // required for "one" and "per-seat"
    tags: Ref<"tag">[];                            // a value set, fixed per template
    body: Body;
    look: Look;
    stats?: StatOverride[];                        // { id, stat: Ref<"stat">, start?, min?, max? }
    behaviours?: Behaviour[];
    slots?: SlotsOverride[];                       // { id, slots: Ref<"slots">, capacity? }
}
```

`slots` holds capacity overrides, not ownership. Which instances have a container comes from the Slots block's `on`, as for stats, and a template may override only a Slots block whose `on` covers it. Decided (Naib, 2026-12-25), slots-and-graphs.md section 2.1.

Rules for the three counts:

- `spawn` of a `"many"` template makes a new instance. The 2,000-instance cap and the population analysis in rules.md section 9.3 apply.
- `spawn` of a `"one"` or `"per-seat"` template is a validation error where the schema can see it. Per-seat instances come only from seat joins (section 5.5), so no rule ever spawns a player's hero. *Proposed (pending Naib):* `remove` on a named instance is allowed (a goose can be chased out of the garden). After that, selectors that name it return nothing, and a `respawn` action brings it back at its `start` anchor with its stats reset.
- Tags are fixed per template. The vocabulary has no action that adds or removes a tag at run time, and stat ownership by tag (section 3) is resolved at load. *Proposed (pending Naib):* keep it that way; a game that needs a changing mark uses a state or a stat.

### 2.2 Instance identity

At run time the kernel identifies an instance by its arena slot and generation, as now. Recipes never see those numbers. Each instance also has a **spawn key**: a number counted up across the whole round as instances are made, assigned when the instance is created and never reused within the round, even after a removal (rules.md section 5). It is simulation state, so it's in snapshots and the state hash.

The spawn key is the one ordering column for instances. rules.md's "spawn key sequence" and "spawn key order" (sets, query ties, contact pairs) mean this number, and so does the "stable key" that [kernel-contracts.md](kernel-contracts.md) sections 2.4 and 3.2 use to order body pairs and grid cell claims. Instance order (section 4.3) is spawn key order. build-plan.md's B11 frame-list key, which is built from recipe ids, is a drawing label and is never used to order anything in the simulation (section 11 lists the wording change).

Traces, tapes and Lumen reports name an instance by an **instance name**, which is readable:

- a named instance: its template id (`goose`);
- a per-seat instance: template id and seat (`hedgehog@p2`);
- a spawned instance: the id of what spawned it and a sequence number counted per source (`apples#7`, `spawn-snowball#3`).

Instance names are the same on every replay of the same tape, so a report like "apple 7 can't be reached" means the same apple on every device. They are labels for people and tools. They aren't references a recipe can store, and nothing in the simulation orders, hashes or seeds anything by them. Renaming a spawner changes the names in later traces and nothing else.

### 2.3 Instance ownership

An instance may have an **owner**, which is a player (a seat). Ownership is how per-player stats, `owner` and `instigator` work. An instance's owner is fixed when it's created and never changes, so it doesn't depend on which rule later reads it.

- A per-seat instance is owned by its seat.
- A named instance has no owner, unless its template lists one seat in `seats` (an asymmetric game where player 2 is the goose; section 5.3).
- *Proposed (pending Naib):* an instance made by the `spawn` action is owned by the owner of the spawning rule's `self` if it has one, otherwise by the `instigator` of the event the rule ran on, otherwise by nobody. A snowball thrown by player 2's hedgehog is owned by player 2. An instance made by a Spawner block has no owner unless the spawner sets `owner` to a player selector.

## 3. Who owns a stat

Every Stat block declares an owner kind in `on`. There is one copy of the stat per owner. `on` is an owner kind, stored as an object with a `kind` field, as in rules.md section 12. It isn't a selector, and it never names a selector such as `hero` or `self`.

| `on` (stored form) | Copies | Example |
|---|---|---|
| `{ "kind": "game" }` | one | the timer, the gravity stat, Ember Hill's hearts in a solo game |
| `{ "kind": "player" }` | one per joined seat | apples in the goose game, points in Pillow Fight |
| `{ "kind": "team" }` | one per team | a shared team score |
| `{ "kind": "thing", "thing": Ref<"thing"> }` | one per instance of that template | what the goose carries |
| `{ "kind": "tag", "tag": Ref<"tag"> }` | one per instance of every template carrying the tag at load | beetle health, shared by beetle, spark, shell and moth |

The type `OwnerKind` is the union of these five objects. A States block's `on` (section 7.3) uses the same owner-kind objects, limited to `game`, `thing` and `tag`. Scores, lives and inventories a player earns are player stats (section 5.2).

Templates can override the `start`, `min` and `max` of a stat they own through `stats` (M10 asks for this), so a shell beetle starts with more health than a spark without a second stat.

Stat ids are unique across the recipe. There is one `apples` stat, and its owner kind says whose apples exist; there's never a `hedgehog.apples` and a `goose.apples` side by side.

### 3.1 Stat references

A stat reference is the form rules.md section 1.2 uses:

```ts
interface StatRef {
    stat: Ref<"stat">;
    of?: Selector;          // selects owners of the stat's kind; 3.2 gives the defaults
}
```

The text form is `apples of owner(other)`, which parses to `{ "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } }`. A bare stat name in a number position, such as `apples` in `apples >= 10`, is a stat reference with the default `of` (rules.md section 2.2). Actions that take one stat, such as `change-stat`, carry `stat` and `of` as two fields of the action: `{ "act": "change-stat", "stat": "apples", "of": { "sel": "owner", "of": { "sel": "self" } }, "by": 1 }`.

### 3.2 How a stat reference resolves

The schema resolves `of` when the recipe is validated, not at run time, so a missing or ambiguous owner is reported to the model inside the turn. These are the defaults rules.md section 1.2 lists, with the conditions spelled out:

1. **Game stat.** The owner is always the game, and writing `of` is a validation error.
2. **Instance stat** (owner kind `thing` or `tag`). `of` defaults to `self`. The default holds only where `self` is an instance, and every template `self` can be at that point is covered by the stat; otherwise `of` is required. So in the goose game, `carrying` in a rule whose `self` is the goose needs no `of`, while `kept` read from that rule is written `kept of nest`, and a HUD entry, which has no `self`, writes `carrying of goose`.
3. **Player stat.** `of` defaults to `owner`, the owner of `self`. The default holds when `self` is a player (a player's owner is the player, section 4.1), or when every template `self` can be is `"per-seat"` or a `"one"` template that lists one seat, so the schema can show it always has an owner. Otherwise `of` is required.
4. **Team stat.** `of` defaults to `team-of(owner)`, under the same condition as a player stat.

A rule with no instance or player as `self` (a timer on the game, a schedule event, a `becomes` without `each`) therefore always writes `of` for player, team and instance stats. Validation reports a missing `of` with the selectors that fit at that point, such as `self`, `owner(self)`, `instigator` or `each-player`.

The defaults depend on what `self` can be, so validation re-checks every defaulted reference whenever a seat, a template, a tag or a trigger changes. A reference whose default no longer resolves to an owner of the right kind becomes a validation error with a fix. It never quietly picks a different owner, which is the problem H3 describes.

`of`, written or defaulted, must select owners of the stat's kind: instances covered by the stat for `thing` and `tag` stats, players for player stats, and teams for team stats. Anything else is a type error.

The selector in `of` may return several owners. Actions apply to each in the set's order (section 4.3). Reads in conditions follow rules.md section 2.1, which gives the tree form: a stat read through a selector with several members is an error in a number position, except inside an aggregate. The aggregates are `sum`, `min` and `max` over a stat reference, `count` over a selector, and the quantifiers `any` and `all`, which evaluate a condition once per member with `self` bound to that member. "Either player has 2 apples" is `any(each-player, apples >= 2)` or `max(apples of each-player) >= 2`, "both players have 2" is `all(each-player, apples >= 2)`, and the total across players is `sum(apples of each-player)`. `apples of each-player >= 2` is a validation error that names `any`, `all`, `min`, `max` and `sum`.

## 4. Selectors

A selector picks instances, players or teams. Every action target, every `of`, every behaviour target and every `win` or `lose` argument is a selector.

### 4.1 The selectors

Every stored selector is an object with a `sel` field, and every id inside it is a `Ref` field, as in rules.md section 1.1. The text form follows rules.md's grammar (section 2.2): keywords, the prefixed forms `tag:<name>`, `player:<n>` and `team:<id>`, a bare thing id, and calls such as `owner(other)`, `hero(viewer)` and `nearest(hero, from: self)`. The text is parsed into the stored form and never stored.

| Text form | Stored form | Returns | Cardinality | Meaning |
|---|---|---|---|---|
| `self` | `{ "sel": "self" }` | instance, player, team or the game | one | the party the event kind names as `self`, or what a behaviour or state machine is attached to (rules.md section 4.2); a team for stat events on a team stat |
| `other` | `{ "sel": "other" }` | instance | at most one | the other party of a two-party event, such as the apple when a hedgehog touches it; nothing for one-party events |
| `owner`, `owner(<sel>)` | `{ "sel": "owner", "of"?: Selector }` | player | at most one per selected instance | the player who owns `self`, or each instance in `<sel>`; a player's owner is the player |
| `instigator` | `{ "sel": "instigator" }` | player | at most one | the player credited with the event (section 4.2) |
| `player:<n>` | `{ "sel": "player", "seat": Ref<"seat"> }` | player | at most one | seat n (`player:2` stores `"seat": "p2"`); nothing if the seat isn't joined |
| `each-player` | `{ "sel": "each-player" }` | players | many | every joined seat, in seat order |
| `team:<id>` | `{ "sel": "team", "team": Ref<"team"> }` | team | one | that team |
| `each-team` | `{ "sel": "each-team" }` | teams | many | every team, in rank order (section 4.3) |
| `team-of(<sel>)` | `{ "sel": "team-of", "of": Selector }` | team | at most one per player | the team of each selected player |
| `members(<sel>)` | `{ "sel": "members", "of": Selector }` | players | many | the players on each selected team |
| `hero`, `hero(<sel>)` | `{ "sel": "hero", "of"?: Selector }` | instances | see 4.4 | the controlled thing of the context player, or of each selected player |
| `<thing id>` | `{ "sel": "thing", "thing": Ref<"thing"> }` | instances | one if `count: "one"`, else many | the named instance, or every live instance of a template |
| `tag:<name>` | `{ "sel": "tag", "tag": Ref<"tag"> }` | instances | many | every live instance whose template carries the tag |
| `nearest(<among>, from: <sel>)` | `{ "sel": "query", "query": "nearest", "among": Selector, "from": Selector }` | instance | at most one | the nearest member of `among` to `from`; ties broken by instance order |
| per the query atom, such as `in-radius(<sel>, <r>, <among>)` | `{ "sel": "query", "query": Ref<"query-atom">, ...params }` | instances | many | any other set query in the registry, with its registry parameters |
| `game` | `{ "sel": "game" }` | the game | one | the game as a stat owner or event party |
| `viewer` | `{ "sel": "viewer" }` | player | one | the seat the device is drawing for; View block only (section 5.4) |
| `event(<field>)` | `{ "sel": "event", "field": "item" \| "with" }` | instance | at most one | the instance in that field of the triggering event, such as `with` on a bag `combine` choice; nothing when the event doesn't carry it. Decided (Naib, 2026-12-25), slots-and-graphs.md section 3.3 |

A selector is never stored as a bare string. `tag:beetle`, `player:2` and a bare id such as `goose` exist only as text.

`hero` is a reserved word. It can't be a tag or an id. The goose walkthrough's `tags: ["hero"]` becomes a migration case: a tag named `hero` is renamed to `hero-tag`, and every selector that used `{ "sel": "tag", "tag": "hero" }` is rewritten to `{ "sel": "hero" }`, which is what it meant.

### 4.2 Instigator

`instigator` is the player an event is credited to. The kernel computes it when it raises the event, from the event's parties and their owners, and stores it in the event's payload. It doesn't depend on any rule: rules.md binds `self` and `other` per rule (the party matching `a` is `self`), so two rules on the same touch can see the parties the other way round, but both read the same instigator.

- **Input, choice and place events:** the seat that acted.
- **Contact events** (`touch`, `hit`, `crushed`, `collect`, `hurt`), for the unordered pair the collision pass reports: if only one party has an owner, that owner. If both have owners, the owner of the party with the higher spawn key, the one made later. If neither has, nobody.
- **Events raised by an action** (`emit`, `removed`, `spawned`, and `stat-zero`, `stat-max` and `stat-changed` when an action made the change): the instigator of the event whose rule ran the action.
- **Stat events from clocks** (a `perSecond` change in step phase 2): the owner of the stat's holder, if it is a player or an owned instance; otherwise nobody.
- **Seat events** (`seat-join`, `seat-leave`): that seat.
- **Timer, schedule and other clock events:** nobody.

The contact rule credits the later instance because a thing made during play, such as a thrown snowball or a placed trap, is usually what acts on things that were already there. So a snowball owned by player 2 that hits player 1's hedgehog raises a `touch` whose instigator is player 2, whether a rule's trigger writes it as `a: hedgehog, b: snowball` or the other way round, and a rule awarding a point to `instigator` gives it to the thrower. *Proposed (pending Naib).* When both parties can be per-seat instances (two hedgehogs bumping), the later one is simply the higher seat, which says nothing about who caused the contact. Validation warns when a rule reads `instigator` on such a touch and suggests `owner(self)` or `owner(other)` instead.

### 4.3 Order and empty sets

Sets are iterated in a fixed order so that actions over several targets are deterministic:

- **Instances** in instance order, which is spawn key order (section 2.2). Spawn keys are handed out in the order instances are created. Named instances and start spawns are created at load (named instances in template rank order, then start spawns in spawner rank order and sequence); per-seat instances are created when their seat's join is applied, in seat order and then template rank order; spawns during play are created in the order the actions and spawners that make them run. This is rules.md's "spawn key sequence", stated exactly.
- **Players** by seat number.
- **Teams** in rank order (section 7.1). Canonical storage sorts collections without a rank by id, so "declaration order" would be id order after a round trip, and a rename could reorder `each-team` actions.
- **Query results** by distance, then spawn key. The one exception is `contents`, which returns a container's items in put-in order, oldest first, since contents have no distance (slots-and-graphs.md section 2.4).
- **Contact pairs** by the pair's lower spawn key, then its higher one (rules.md section 4.3, and the `(min, max)` pair order of kernel-contracts.md section 2.4).

Instance names (section 2.2) and recipe ids play no part in any of these orders. Removed instances are tombstoned until the end of the step (rules.md section 5) and never appear in a set.

A selector that returns nothing is defined behaviour, not a fault. An action with an empty target does nothing, a condition that reads through an empty selector is false, and a behaviour with an empty target idles. *Proposed (pending Naib):* Lumen counts actions that resolved to nothing during review and reports a rule whose action never had a target on any seed as a lint, since it usually means the model referred to the wrong thing.

### 4.4 `hero` in solo and multiplayer

`hero` means "this player's controlled thing". The context player is the `owner` of `self` if `self` has one, otherwise the event's `instigator`.

- In a rule or behaviour with a context player, `hero` is one instance.
- With no context player (the goose's behaviours, a timer rule), `hero` means `hero(each-player)`, the set of every player's controlled thing.
- In a recipe whose `players.seats` has one seat, that set has one element, and the schema treats it as one.

That last rule keeps solo recipes short and correct when a seat is added. When a kid asks for a second player, validation re-checks every position that needs at most one value. Each `hero` that was one object and is now a set is reported with a fix: an aggregate such as `any`, `max` or `sum` for reads, and `nearest(hero, from: self)` for behaviour targets, which must return at most one instance (section 4.5, and rules.md section 6). Section 9.2 shows the messages.

### 4.5 Where cardinality is checked

| Position | Needs |
|---|---|
| a stat read in a condition, outside an aggregate (`sum`, `min`, `max`, `count`, `any`, `all`) | at most one |
| `move-stat` source and destination | at most one each |
| behaviour targets (`seek`'s `target`, `flee`'s `from`, `follow`'s `target`, and any other behaviour parameter of domain `Selector`) | at most one instance, as rules.md section 6 says; a set is written `nearest(<set>, from: self)`, and an empty target idles |
| spawner `where.from` (`far-from`, `near`) | any; `far-from` maximises the distance to the nearest member and `near` minimises it |
| `set-state` on a machine | any; applies to each |
| `change-stat`, `remove`, `spawn` at, `play-effect`, `say` | any; applies to each |
| `win`, `lose` | players or teams; any |
| camera `follow` | at most one, per viewer |

## 5. Players and teams

### 5.1 The players section

Players are seats. *Proposed (pending Naib):* `players` is a top-level section of the recipe beside `spaces`, `look` and `text`, not a twelfth block. It holds the structure every game has, with no genre fields.

```ts
interface Players {
    seats: Seat[];                   // at least one; ids "p1" to "p8"
    teams?: Team[];                  // none means every seat plays for itself
    outcome: Outcome;                // section 6
    lateJoin?: boolean;              // default false; section 5.5
}

interface Seat {
    id: SeatId;                      // "p1", "p2", ...; also the seat number
    by?: "person" | "cpu" | "either";   // default "person"
    hero?: Ref<"thing">;             // the thing this seat controls; "one" or "per-seat"
}

interface Team {
    id: Id;
    seats: Ref<"seat">[];
    label: Ref<"text">;     // an id in the text table, like every text field (7.4)
}
```

- Seat ids are fixed names, `p1` to `p8`, so the selector `player:2` (stored `{ "sel": "player", "seat": "p2" }`) refers to `p2`. The recipe numbers seats from 1, as `player: 1` already does in the walkthrough; the ABI numbers them from 0, so `p1` is ABI seat 0 ([kernel-contracts.md](kernel-contracts.md) section 4.1), matching Rally's seat numbers.
- *Proposed (pending Naib):* recipes allow up to 4 seats in the pilot, and the ABI reserves 8 (H4's multi-seat pad, kernel-contracts.md section 4.1). Rally's seat range is 0 to 7, so 8 keeps the two aligned.
- `by: "cpu"` fills a seat with the seat's hero running its template's behaviours and States block instead of pad input. `"either"` lets the room fill an empty seat with a CPU player. CPU seats are seats, so per-player stats, outcomes and Lumen's fairness checks treat them the same way. This is how Pillow Fight's CPU opponents fit without a special case. *Proposed (pending Naib).*
- A seat's `hero` is the thing its controls drive by default and what `hero` selects for it. It must name a template that is `"per-seat"` and covers the seat, or a `"one"` template that lists only this seat.

### 5.2 Per-player controls and stats

A Control block's `player` is a `Ref<"seat">` or `"each"`. With `"each"`, the control exists once per joined seat, reads that seat's pad, and drives that seat's hero unless `thing` says otherwise. A solo recipe written with `player: "each"` needs no control change when a seat is added; the catalogue's examples use `"each"` for that reason.

Per-player stats are stats with `on: { "kind": "player" }` (section 3). The catalogue teaches that scores, lives and inventories a player earns belong to the player, not to the hero instance, because they survive a respawn and carry straight over to more seats.

### 5.3 Symmetric and asymmetric games

- **Symmetric:** both seats control a per-seat `hedgehog`. Each gets one instance at its seat's start point.
- **Asymmetric:** `p1` controls a `"one"` template `hedgehog` with `seats: ["p1"]`, and `p2` controls a `"one"` template `goose` with `seats: ["p2"]` and `by: "either"`. Solo, a CPU plays the goose with its States block; with a friend, the friend plays it.

### 5.4 Per-player views

The View block is in the look projection and never changes the simulation. It may use `viewer`, the seat the device draws for: the camera follows `hero(viewer)` and the HUD counter shows `apples of viewer`. A `scores` widget over `each-player` shows everyone's. `viewer` is a validation error anywhere in the simulation projection, so no rule can depend on who is watching. Where controls are relative to the camera, the camera rig per seat is simulation state; that decision is H4's (O10, kernel-contracts.md section 5), and this spec doesn't change it.

Interactive screens are split the same way (ui-and-brand.md section 2.3). The **Control** part, in the simulation projection, holds what decides play: the `choose` scheme's options with its `open` condition, the `place` scheme's palette, the `code` scheme's symbols and length, the `bag` scheme's Slots block, holder and verbs, the `graded` quiz mark on `choose`, which only validation reads (rules.md section 10.3), the `holds` flag on `choose`, `code` and `bag` (the schemes and fields are Proposed (pending Naib), ui-and-brand.md 2.3 and 2.6), and per seat the `selected` entry or bag item, which is simulation state and in the state hash because it decides what a later `place` or `combine` does (ui-and-brand.md 2.4). The **View** part, in the look projection, holds how an interaction is presented: the widget kind, its position and its pictures. That's all an overlay holds. The View also carries panel `when` conditions and the end card's `stars` conditions, which the simulation evaluates in an output-only pass and never acts on (ui-and-brand.md sections 2.3 and 2.4, build-plan.md section 3.1). A View widget points at its Control with a `Ref<"control">`; it never holds an option list, a palette or a selection of its own. `holds` only lets the host pause stepping in a one-seat game; no step passes while it's held, so it doesn't reach the state hash.

### 5.5 Joining and leaving

The kernel's side of joins and leaves is [kernel-contracts.md](kernel-contracts.md) section 4.3: `seat_event` applies a join or leave at the start of the next Input phase and raises `seat-join` or `seat-leave`, and seats present when play starts are recorded as joins at step 0. This section says what those events do to the recipe's players.

**A join creates the seat's per-seat instances.** When the kernel applies a seat's join, it creates one instance of every `"per-seat"` template that covers the seat, at that seat's point of the template's `start` anchor, and allocates the seat's player stat rows at their `start` values. This happens in the Input phase, before Movement, so the new hero moves and collides in the same step. Then the `seat-join` event reaches rules in wave 0, where a rule can greet the player or give a head start. No rule spawns the hero: that is the join's job, and `spawn` of a per-seat template stays a validation error (section 2.1). Step 0 joins work the same way, which is how every per-seat instance in a game comes into being.

**Joins after step 0.** *Proposed (pending Naib):* `players.lateJoin` defaults to false, and in the pilot every seat joins at step 0. With `lateJoin: false`, the kernel rejects a join after step 0 with an error status, so a tape can't contain one. A recipe that sets `lateJoin: true` gets the same creation on the join step; the joining seat's side starts `playing`, and the seat needs a free point in its `start` anchor (section 8.5). A seat that has left stays left for the rest of the round.

**A leave.** *Proposed (pending Naib), and the same in kernel-contracts.md section 4.3:* a player who leaves keeps their seat, their instances and their stats. The seat's pad reads as idle from the leave step, or a CPU takes over if the seat is `"either"`. The seat's result is `left`, and section 6.3 says how that affects its side and the ranking. Tapes record joins and leaves per seat (kernel-contracts.md section 4.4).

## 6. Win, lose and outcomes

`win` and `lose` take an argument saying who, and the recipe's `players.outcome` says how results combine into a finished round.

### 6.1 Sides

A **side** is what wins or loses:

| `outcome.sides` | Sides | Typical game |
|---|---|---|
| `"solo"` | the one seat | every game made by one kid alone |
| `"together"` | all seats as one side | co-op: two kids defending Ember Hill |
| `"each-player"` | each seat | a race, first to 10 apples |
| `"teams"` | each team | two against two in Pillow Fight |

### 6.2 The actions

```ts
type OutcomeAction =
    | { id: Id; rank: Rank; act: "win"; who?: Selector }     // players or teams
    | { id: Id; rank: Rank; act: "lose"; who?: Selector }
    | { id: Id; rank: Rank; act: "end" };                    // end the round now and rank who's left
```

`who` selects players or teams. A player selector under `"teams"` means each selected player's team. Defaults:

- `"solo"` and `"together"`: everyone. Writing `who` is allowed and ignored, so `who: self` in a solo recipe stays correct when seats are added.
- `"each-player"`: `instigator` if the rule's event has one, otherwise a validation error.
- `"teams"`: `team-of(instigator)`, with the same condition.

As rules.md section 3.1 says, `win` and `lose` record outcome claims rather than ending the game when they run.

### 6.3 When the round ends and how it ranks

```ts
interface Outcome {
    sides: "solo" | "together" | "each-player" | "teams";
    ends?: "first-win" | "last-standing" | "all-decided";   // default "first-win"
    rankBy?: { stat: Ref<"stat">; order: "high" | "low" };  // player or team stat
}
```

Outcome resolution runs in step phase 8, after the cascade and the `becomes` wave (rules.md sections 4.1 and 4.5). rules.md section 4.5 also settles a side marked both `won` and `lost` in the same step: *Proposed (pending Naib) there*, the win stands. This spec defines what happens between different sides. Each side is `playing`, `won` or `lost`.

- **`solo` and `together`:** the first `win` or `lose` ends the round for everyone. The `ends` field doesn't apply.
- **`first-win`:** the first step in which any side is marked `won` ends the round. Every side marked `won` in that step shares first place. The others are ranked by `rankBy` if it's set, otherwise they share last place.
- **`last-standing`:** a `lose` marks a side out. The round ends when one side is still playing, and it wins; if the last sides are all marked out in the same step, they share first place.
- **`all-decided`:** the round ends when every side is `won` or `lost`. Sides marked `won` rank above the others, ordered by `rankBy` within each group.
- **`end`:** sides still playing are ranked by `rankBy`, or share one place if there's no `rankBy`.
- **Draws.** Sides with equal rank values share a place. A round in which every side shares first place is a draw.

**Seats that left.** *Proposed (pending Naib), and the rule kernel-contracts.md section 4.3 defers to:*

- The seat's own row in the result always reads `left`, whatever happens after it leaves.
- Under `"each-player"`, the side is that seat. From the leave step it is out of contention: its `win` claims are ignored, it counts as decided for `all-decided` and as out for `last-standing`, and it is placed below every side that didn't leave. Sides that left share that last place. If the seat is `"either"`, the CPU keeps its hero playing so the others still have an opponent, but the side still can't win.
- Under `"together"` and `"teams"`, the side stays in the round while it has a seat that hasn't left, or a CPU that took over. Its result is decided by the seats still playing, and the leaver's row carries no place.
- If every seat leaves, the round ends in that step with no winner.

The result is a list per seat, `{ seat, side, place?, result: "won" | "lost" | "draw" | "left", step }`. It's part of the final state hash, it's what the `Session` object writes to Postgres through the outbox, and it's what Lumen reads. In a solo game it reduces to today's single win or lose, so Lumen's solo checks don't change. For games with several sides, Lumen's fairness check (engine-flexibility.md section 11.2) uses the win share per seat over mirrored and swapped starts.

## 7. The op path model

build-plan.md section 3.2 already has id-addressed paths: a string segment names a field, and `{ "id": "..." }` selects an element of a keyed collection. Finding M2 is that much of the block structure can't be reached that way. This section makes every field reachable, and keeps every run-time order off ids.

### 7.1 Ids, ranks and order

Every array in the schema is one of four kinds, and nothing else is allowed:

- **Keyed collections:** arrays of objects, each with an `id`, addressed by `{ "id": ... }`. This now includes elements that had no id: the states and transitions in a States block, the actions in a rule's `do`, behaviours on a thing or a state, HUD entries, overlays and panels, schedule rows and the entries of a bag row, the weighted list in a spawner, graph nodes and edges, slot combine rules and a Slots block's `start` entries, a body's `collide` list (kernel-contracts.md section 2.5), the options of a `choose` Control and the palette of a `place` Control, seats and teams, a module entry's params, bindings and probes (modules-and-blocks.md section 2), stat overrides (`StatOverride`, `{ id, stat, start?, min?, max? }`: a template's `stats`, a schedule row's per-row stat overrides and a bag entry's `stats`, rules.md section 8), and slots overrides (`SlotsOverride`, `{ id, slots, capacity? }`: a template's `slots`, slots-and-graphs.md section 2.1). The schema writes some keyed collections itself, with ids it assigns: a space's `resolved` arrays (walls, cells, scenery and anchors, whose ids the generator assigns, section 8.1), its `overrides` (each keyed by the resolved element id it moves, section 8.2), and a start spawner's stored `placed` positions (section 8.3).
- **Value sets:** arrays of unique scalars, such as a template's `tags` or `seats`, or a `bag` Control's `verbs`, kept sorted and addressed by the value itself (`{ "id": "fern" }` selects the element equal to `fern`). A `place` Control's palette isn't a value set: it's the keyed collection above (ui-and-brand.md section 2.3).
- **Fixed tuples:** arrays of numbers whose length the type fixes: a `Vec3` coordinate (`Free` coordinates in `resolved`, in `placed` and in `overrides`, build-plan.md section 3.1) and a two-number range `[min, max]` (a bag entry's `count` and `gap`, rules.md section 8). An op replaces one whole with a `set` on its field, as for an opaque value, and no path enters it. A range field also accepts a single number `v`, which the schema stores as `[v, v]`, so Appendix A's `count: 1, gap: 2.4` is valid. *Proposed (pending Naib):* fixed tuples as a kind, and the scalar shorthand for ranges.
- **Opaque values:** a field whose whole value is an expression or a script, stored as a tree. An op replaces it whole with a `set` on the field, and no path enters it. *Proposed (pending Naib):* this kind holds exactly the condition and `Num` trees of rules.md section 2.1 (so the operand lists of `and`, `or` and `math` are positional inside the tree), and a probe's `setup` op list, `tape` and `expect` (modules-and-blocks.md section 6). A module's declared `moves` (C9) aren't on this list because they aren't a recipe field: they live in the module's source and are replaced with it by the `module` op (modules-and-blocks.md section 7.2). Each opaque value is written as text by the model and parsed, so replacing it whole is how it's edited anyway, and the order inside it is part of its meaning. Every id inside an opaque value is still a `Ref` field or a selector object (section 7.4), so renames and validation reach it.

There are no positional arrays outside opaque values and fixed tuples, and no numeric indices. An element has two handles with different jobs:

- **`id`** is for paths and references. The model writes it or the schema generates it (section 7.2), and a `rename` op can change it.
- **`rank`** is for order. It's the field rules.md section 3.2 defines, and there is no separate `key` field. **Ordered collections**, whose elements all carry a rank, are: rules, the actions in a rule's `do`, transitions, behaviour entries, schedule rows, and the top-level `states`, `spawners`, `schedules` and `modules`, which are the ones rules.md lists (the module pass runs in rank order, and a module's random streams are keyed by its rank, modules-and-blocks.md section 2), plus things, stats, HUD entries, panels and the top-level `controls`, which need an order for compiled indices and drawing (the frame names a panel by its index in rank order, ui-and-brand.md section 2.4, and a `choice` seat event names its Control by its index in rank order among `controls`, ui-and-brand.md section 2.5 and kernel-contracts.md section 4.2, so a rename must not change it), and four collections whose run-time order would otherwise fall back to ids: teams (`each-team` iterates them), the entries of a bag row (the shuffle under `vary: "seed"` starts from their order, rules.md section 8), the weighted `make` list of a spawner or `spawn` (a draw picks an entry by walking the list), and slot combine rules (the first matching rule wins). **Decided (Naib, 2026-12-25), slots-and-graphs.md section 7.1:** graph edges carry a rank, so that when several edges out of a node can be taken the first in rank order is, and a choice node's options are listed in that order; the top-level `slots` and `graphs` carry a rank, since containers and graphs are hashed, snapshotted and stepped in a fixed order; and a Slots block's `start` entries carry a rank, since their items are created and take spawn keys in that order. **Ranks for compiled indices only.** Graph nodes and the states inside a States block carry a rank that fixes their compiled index and nothing else. The current node, a graph's unlocked bits and a machine's current state are stored as these indices in the state hash (spec/abi-v1.md section 9.2), so if the indices followed ids a rename would change `hash64()`, which section 7.6 step 6 forbids. No edge, choice, transition or event is ordered by node or state rank. Graph nodes are decided with slots-and-graphs.md section 7.1. States inside a States block take the same rule because their index is hashed the same way (the `machines` section); it follows from section 7.6 step 6 rather than from a separate decision. Seats need no rank: their ids are the fixed seat numbers `p1` to `p8`, which `rename` can't change, and they're ordered by seat number. The options of a `choose` Control and the palette entries of a `place` Control also carry a rank, because a `choice` seat event names an option by its index in rank order (ui-and-brand.md section 2.5), so a rename must not move it. A body's `collide` entries, stat overrides, slots overrides (`SlotsOverride`), the schema-written collections (`resolved`, `overrides`, `placed`), the entries of a module entry's `bind` and `params`, and its probes have no run-time order and carry no rank. Ranks are unique among the live elements of each collection, and validation rejects equal ranks.

**Order is rank order.** Rules run in `(phase, priority, rank)` order, and transitions, behaviour entries and schedule rows in rank order, as rules.md sections 3.2, 6, 7 and 8 say. The actions in a rule's `do` run in rank order, and HUD entries are drawn left to right in rank order. Compiled indices (the template index, the stat index, the Slots block, graph, node and state indices) also follow rank order. Canonical storage sorts every collection by `rank` where it has one and by `id` otherwise, so the stored bytes don't depend on the order the model wrote things. Every collection whose order matters at run time is in the ordered list above, so no run-time order ever reads an id. Teams iterate in rank order, bag entries are shuffled starting from rank order, weighted lists are walked in rank order, slot combine rules are tried in rank order, and a node's edges are tried, and its choices listed, in rank order.

**Rank is also the random stream key** that build-plan A2 asks for: a rule's `chance` draws from the stream keyed by the purpose tag `rule` and the rule's rank, a transition's from the States block's rank and its own, and a spawner's or schedule's from its own rank plus the spawn ordinal (rules.md section 3.2, and section 8.4 here).

**How ranks are set and changed.** The schema allocates every rank; the model never writes a rank value.

- An `add` op takes an optional `after`: `{ "op": "add", "path": ["rules"], "after": { "id": "pick" }, "value": { ... } }` puts the new rule straight after `pick`, `"after": null` puts it first, and leaving `after` out puts it last. This is the `after` rules.md section 3.2 refers to.
- Moving an element is a `set` on its `rank` whose value is a position rather than a rank: `{ "op": "set", "path": ["rules", { "id": "steal" }, "rank"], "value": { "after": { "id": "pick" } } }`. The schema replaces it with a fresh rank at that position. As rules.md says, this is a real edit: it can change the order and, for an element with a random stream, its draws.
- A rename never touches a rank, a remix keeps ranks, and copying a preset allocates ranks after the game's last rule in the preset's own order (rules.md section 3.2). A first draft gets ranks in the order its elements are written.
- *Proposed (pending Naib):* a rank is a short string compared byte by byte, with room between any two (fractional indexing). The schema computes a new rank only from the ranks of its two neighbours, with one fixed algorithm, so the client and the server allocate the same bytes. There is no `move` op and no whole-collection reorder: `after` on `add` and the position form of `set` cover both.

### 7.2 Ids generated deterministically

The model may leave ids out of nested elements. The schema fills them in when it parses the draft or applies an `add`, using only the element itself and the ids already in its parent collection:

1. Take the element kind's id hint from the registry: an action uses its `act` (`change-stat`), a behaviour its `use` (`seek`), or for a module behaviour entry the module's id (modules-and-blocks.md section 4.3), a transition `<from>-to-<to>`, a HUD entry `<widget>-<stat>`, a schedule row `at-<time>`, a bag-row entry and a weighted `make` entry the template it names (`beetle`), a graph edge `<from>-to-<to>` (`hall-to-cellar`, then `hall-to-cellar-2`), a slot combine rule `<item>-with-<item>` from its `a` and `b` (`string-with-magnet`; a tag gives its name), a Slots `start` entry the template it names, a `SlotsOverride` the Slots block it names, a `collide` entry the id its `with` selector names (`pillow` for `tag:pillow`), an overlay or panel its `widget`, a stat override the stat it names (`hp`), and a probe `probe`. Validation rejects two overrides of the same stat, or of the same Slots block, in one list, so a stat override's id is always its stat and a slots override's id its Slots block. The schema-written collections take ids from their writer: the generator names `resolved` elements, an override takes the id of the element it moves, and a start spawner's `placed` entries are `<spawner>-1` to `<spawner>-<count>`, cut to fit the grammar. Ids that come from somewhere else are never generated: a module entry's params and bindings take the names the source declares (modules-and-blocks.md section 2), and the elements of a machine binding's `states` list take the local state names its `need.machine` declares (modules-and-blocks.md section 3.2). A probe is recipe data on the module entry (modules-and-blocks.md section 6.1), so the model names it there, and the schema generates its id only when the model leaves it out.
2. Fit it to the id grammar (`^[a-z][a-z0-9-]{0,31}$`), cutting to 28 characters.
3. If the parent already has that id, append `-2`, `-3` and so on, counting in the order the elements were written.

So two `seek` behaviours on one thing become `seek` and `seek-2`, which fixes the collision M2 found. A generated id is stored like any other and never regenerated: if a later op changes a `change-stat` action into `set-stat`, its id stays `change-stat`. The same draft always gets the same ids and ranks, on the client and the server, which the schema's tests check by parsing every golden recipe twice in different worker orders.

Top-level blocks (things, stats, rules, states, schedules, spawners, slots, graphs, controls, modules, spaces), states inside a States block, graph nodes, teams, the options of a `choose` Control and the palette entries of a `place` Control keep model-written ids, because they're `Ref` targets (`Ref<"state">`, `Ref<"node">`, `Ref<"team">`, and `Ref<"option">`, which a `choice` rule's `option` filter and `event(option) == b` name, rules.md sections 2.1 and 4.2) and the names help the model; a draft that leaves one out fails validation with the path. Seat ids are the fixed `p1` to `p8`. Ids are unique per `Ref` kind across the recipe for top-level blocks, and unique within the parent for nested elements.

### 7.3 No user string as an object key

Object keys are always field names from the schema or parameter names from the registry. Anything the model names is an `id` value. The States block's map from state names to states becomes an array:

```ts
interface States {
    id: Id;
    rank: Rank;
    on: OwnerKind;                      // { "kind": "game" }, { "kind": "thing", ... } or { "kind": "tag", ... } (section 3)
    start: Ref<"state">;
    states: State[];                    // { id, behaviours, rules?, leaveAfter? }
    transitions: Transition[];          // { id, rank, from, to, on?, if?, after? }, run in rank order
}
```

The schema's validator rejects any record type whose keys aren't declared, so a map keyed by user strings can't come back through a later block or registry entry.

### 7.4 Every cross-reference is a `Ref` field

- References are typed by kind, `Ref<K>`, and the complete list of kinds with their scopes is rules.md section 1's table. This spec doesn't keep a second list. The kinds it uses most are `Ref<"thing">`, `Ref<"stat">`, `Ref<"tag">`, `Ref<"seat">`, `Ref<"team">`, `Ref<"state">` (scoped to a machine), `Ref<"node">` (scoped to a graph), `Ref<"anchor">` (scoped to a space) and `Ref<"event">`.
- No reference lives inside a string. Dotted ids (`hedgehog.apples`, `nest.kept`) are gone; condition text is parsed into trees whose leaves are `Ref` fields; selectors are stored as the objects in section 4.1. The stored recipe has no string that names a recipe element except in a `Ref` field.
- **Text fields hold `Ref<"text">` ids.** Every displayable string lives once, as a `VisibleText` in the recipe's top-level `text` table (`{ id, text }`), which is what E11's checks and the text collector read. Every field that shows text (`meta.title`, a stat's or rule's `label`, `say`'s `text`, an option's `text`, panel and end-card text) is typed `Ref<"text">` and stores a plain id into that table, with no prefix. In a draft the model may write a literal string in such a field (`label: "Apples"`): the schema adds a `text` entry with an id generated from the field (`<owner id>-<field>`, such as `apples-label`), or reuses an entry that holds exactly that string, and stores the id. A draft value that equals an existing text id is read as that id, so walkthrough-goose.md's `say` with `text: "honk"` names the `honk` entry. *Proposed (pending Naib):* literals in drafts, ids in storage.
- **Library look names are registry atom names, not references.** `look.part` (`"fruit.apple"`), `look.character`, `look.prop` and the `fx` of `play-effect` name entries in the art library's catalogues, which ship with the build. They're registry atom names, which the 7.6 walk allows, so they follow the catalogue's own naming, where a dot separates a group from an item, rather than the id grammar. No rename reaches them, and validation checks each against its catalogue with the nearest name as the fix. *Proposed (pending Naib):* library looks as atom names rather than new `Ref` kinds.
- Game-defined events (`stole`, `caught`, `pie-ready`) need ids to be referenced. *Proposed (pending Naib):* they're declared in a top-level `events` collection, `{ id, payload? }`, so `emit` and `on` are `Ref<"event">`. rules.md section 1 uses this same collection for `Ref<"event">`, so both specs place game-defined events here.
- Validation reports a dangling reference with the nearest existing id of the right kind, as E2 does for domains. Anchor references have their own check after re-resolution (section 8.5).
- *Proposed (pending Naib):* a model-only `rename` op, `{ op: "rename", kind, from, to }`, which the schema resolves into the `set` ops that rewrite every `Ref` to that id. Like `place`, it's never stored.

### 7.5 Paths, with examples

Changing one number in one action, which M2 says can't be done today:

```json
{ "op": "set", "path": ["rules", { "id": "pick" }, "do", { "id": "change-stat" }, "by"], "value": 2 }
```

Changing a behaviour inside a state:

```json
{ "op": "set", "path": ["states", { "id": "goose-mind" }, "states", { "id": "sneak" },
  "behaviours", { "id": "seek" }, "speed"], "value": 0.9 }
```

### 7.6 The reachability fuzz test

A test in SCH-2b checks that every field can be reached, and that reaching it changes only that field:

1. **Schema walk.** Walk the Rust type tree that `schema.wasm` is built from, `resolved`, `overrides` and `placed` included. Fail if any array is neither a keyed collection, a value set nor a fixed tuple and isn't inside an opaque value (section 7.1), if any opaque value is of a type not on 7.1's list, if any map has keys not declared by the schema or registry, or if any string field is neither an `Id`, a `Rank`, a `Ref`, an `Enum`, a registry atom name nor `VisibleText`.
2. **Generated recipes.** Generate random valid recipes covering every block kind, every optional field, and every registry atom with its parameters.
3. **Every leaf.** For each leaf field in each generated recipe, build its path from ids alone, apply a `set` with a legal value from the field's domain (the boundary values included; for `rank`, a position as in section 7.1; for an opaque value, a freshly generated valid tree or script; for a fixed tuple, a whole new tuple with each number in its domain, and for a range, `min` no greater than `max`), and check that the path resolves, the result validates, and the canonical diff against the original is exactly that path. `resolved` and the generated `at` of a `placed` entry are written only by the schema, so step 3 doesn't `set` their leaves: it reaches them through the fields that re-resolve them (`layout`, and a start spawner's `count` and `where`), where the diff is the provenance path plus the re-resolved output by design. A kid's drag is a studio `set` on an `overrides` entry or on a `placed` entry's `at`, and step 3 covers those leaves like any other.
4. **Every collection.** For each keyed collection whose ids the schema may generate, apply an `add` with an omitted id and a `remove`, and check that the generated id follows section 7.2, and nothing else changes. For each collection whose ids the model must write (section 7.2's last paragraph: top-level blocks, states inside a States block, graph nodes, teams, `choose` options and `place` palette entries), check instead that an `add` with an omitted id fails validation with the path, and that an `add` with an id and a `remove` change nothing else. Seats are fixed at `p1` to `p8` and aren't added this way. Module entries are included: every param and binding is reached by its declared name, a `set` on a binding's target validates against its need's kind, and removing each module entry in turn leaves a recipe that validates (modules-and-blocks.md section 5.4). For each ordered collection, also apply an `add` with no `after`, one with `after: null` and one after each existing element, and check that the new element lands in that position with a rank unique among its siblings.
5. **Order.** Shuffle the written order of every collection and check that the canonical form and every op's target are unchanged (E1's existing test). Move each element of an ordered collection with a `set` on its `rank` and check that run-time order follows the new position, ids are kept, and no other element's rank changes.
6. **Refs.** For each `Ref` field whose target the recipe declares, including those inside opaque values (anchors are named by the generator, so they're left out), rename the target with `rename`. Check that every reference followed it, and that replaying a short tape gives the same state hash (`hash64()`) at every step. This holds because nothing at run time reads an id: random streams are keyed by `rank` (rules.md section 3.2, and section 8.4 here), compiled indices and collection order follow ranks (section 7.1), and instances iterate by spawn key (section 4.3). The recipe's own `simHash` does change, because ids are part of the stored simulation projection, and so do instance names in traces (section 2.2), which are labels. The test checks both of those as expected differences.

The test runs per commit on a fixed seed set and nightly on fresh seeds.

## 8. Layout provenance

build-plan.md section 3.1 used to say "stored recipes contain resolved placement only; layout provenance is not stored", while the examples stored and edited `from` and `seed`. This section replaced that rule, and build-plan.md section 3.1 now stores provenance as described here.

### 8.1 What's stored

Every space made by a generator, and every placement resolved at op time, stores the provenance beside the output:

```ts
interface Space {
    id: Id;
    kind: SpaceKind;
    cell?: number;                      // tile spaces only: cell size in units, default 1 (kernel-contracts.md 1.1)
    layout?: {
        generator: Ref<"generator"> | Ref<"pack">;  // "gen:garden-yard", or "pack:tokyo-night"
        version: string;                // the generator build, or the pack's PackSimHash (M7)
        seed: number;                   // the layout seed; in a pack space it places start spawns only
        params: GeneratorParams;        // the generator's registry parameters: size, scatter, ...; {} for a pack
    };
    resolved: ResolvedSpace;            // walls, cells, scenery, anchors; Free coordinates
    overrides?: LayoutOverride[];       // kid drags, keyed by resolved element id
}
```

- `resolved` is what the simulation loads. It's in the simulation projection, so it's part of `simHash`. The provenance is also in the simulation projection, so two recipes with the same output but different seeds hash differently; that keeps "which seed produced this" honest in review caches.
- Every element of `resolved` has an id the generator assigns deterministically (`bush-7`, `wall-3`), and every anchor it declares is an id too (`open-ground`, `garden-centre`, `seat-starts`). Spawners and `start` placements refer to anchors as `Ref<"anchor">`, which answers M10's "anchors come from nowhere".
- The model never writes `resolved`. Free coordinates come only from generators, start-spawn placement (section 8.3) or a kid's drag, as now. The one exception is a CI fixture written before its generator is built: it stores a hand-written `resolved` under layout `version: "0"`, which validation accepts only in fixtures, and it's re-resolved once the generator exists (build-plan.md SCH-10 and TRN-5).
- `cell` is valid only on a `tiles` space, where it defaults to 1 unit, and validation rejects it on any other kind. It's in the simulation projection. A `set` on `cell` re-resolves the layout like a `set` on `layout.params`. Engine-flexibility.md Appendix A's slope stores `cell: 1.33`.
- *Proposed (pending Naib):* the global `pins.generators` is dropped, since every layout carries its own version.
- **A pack space** stores in `resolved` only the reference `{ pack: PackSimHash, space: Id }`, not the pack's geometry (world-packs.md section 3.3). The engine loads the pack's `sim.bin` beside the recipe, checks its hash against the reference, and builds the space from it, so the recipe's `simHash` covers the pack's simulation part through the hash without storing it.
- **Provenance of a pack space.** `layout.generator` and `layout.version` mirror `pins.worldPack.id` and `pins.worldPack.sim` (world-packs.md section 3.1). An op never sets them directly: a `set` on either is rejected with the fix "set `pins.worldPack`", and moving packs is a `set` on `pins.worldPack`, which updates every pack space's `generator`, `version` and `resolved` in the same op (world-packs.md section 3.5). `params` must be `{}`, and validation rejects any other value. `seed` doesn't change the pack's geometry; it's the seed the space's start spawns are placed with (section 8.3), so it does change play, and a `set` on it re-resolves those placements only. *Proposed (pending Naib).*

### 8.2 Ops on provenance re-resolve

A `set` on `layout.generator`, `layout.seed` or any of `layout.params` makes the schema run the generator and replace `resolved` in the same version. Lumen's `certified()` step may then move to the next seed the planner finishes, which is another `set` on `seed`.

- Re-resolution uses the current generator version and updates `version`. *Proposed (pending Naib):* old generator builds aren't kept for re-resolution, because a stored layout never needs its generator again to play; only an edit re-runs it, and an edit makes a new version whose tapes are replayed anyway.
- *Proposed (pending Naib):* a kid's drag is stored as an override on a resolved element id. Re-resolution re-applies each override whose element id still exists, drops the rest, and Nova says which moved pieces were reset.
- Every re-resolution also re-places every start spawner in that space (section 8.3), since their positions were resolved against the old layout and seed. A dragged start position is kept where it's still inside the new layout and clear, and reset otherwise, with Nova saying which were reset, as for overrides.
- Every re-resolution is followed by the anchor check in section 8.5, in the same op.
- A world pack space has `generator: "pack:<id>"` and the pack's sim part hash (`PackSimHash`) as `version`, so M7's `pins.worldPack` can be the same field, and a look-only pack rebuild changes neither (world-packs.md section 3.3). A `set` on a pack space's `generator` or `version` is rejected; moving packs goes through `pins.worldPack` (section 8.1).

### 8.3 Two seeds

There are two seeds, and they do different things:

- The **layout seed** is in the recipe, stored in `layout.seed`. It fixes the garden's walls and the apples placed at the start. Every round of a version has the same layout.
- The **round seed** is chosen per run and recorded on the tape. It drives the random streams: the goose's wandering, `chance`, and where run-time spawners put things. Lumen's "seeds 1 to 8" are round seeds.

A spawner with `at: "start"` is resolved at op time against the layout seed and stored, like the rest of the layout, so the kid sees the same starting apples every time and can drag them. *Proposed (pending Naib):* that split, rather than resolving start spawns in the simulation too.

The positions are stored on the spawner, in a schema-written keyed collection beside its `where`:

```ts
placed?: { id: Id; at: Vec3; dragged?: true }[];   // start spawners only; ids <spawner>-1 to <spawner>-<count>
```

- The schema writes `placed` when it applies the op that adds the spawner, and again whenever the spawner's `count` or `where` changes or its space is re-resolved (section 8.2). The model never writes it. It's in the simulation projection, so it's part of `simHash`, and at load the kernel spawns one instance per entry, in the order of the entries' numeric suffixes (`-1` first), which fixes their spawn keys.
- The placement draws from a stream keyed by the layout seed and the spawner's rank, so the same op on the same layout gives the same positions on every target (build-plan.md E4), and a pack space uses its `layout.seed` the same way (section 8.1).
- **Dragging a starting apple** is a studio `set` on its entry's `at`, which also sets `dragged: true`. Start-spawned apples are spawner output, not resolved elements, so they're addressed through `placed` rather than through the space's `overrides`. Re-placement keeps dragged entries where they're still valid, as section 8.2 says, and recomputes the rest.
- Changing `count` keeps the entries whose ids still exist and adds or drops entries at the end, so an add-more op never moves an existing apple (build-plan.md E4).

### 8.4 Spawners during play

A spawner that runs during play (on a rate, a schedule or a rule) chooses each position inside the simulation with a seeded query:

```ts
interface SpawnWhere {
    anchor: Ref<"anchor">;              // a region or point set declared by the space
    pick: "random" | "even" | "far-from" | "near";
    from?: Selector;                    // for far-from and near
    clearance?: Stops;                  // free space needed around the new instance
}
```

A Spawner's fields are `make` (a template or a weighted `make` list), `where` (a `SpawnWhere`, or for `at: "start"` the stored positions of section 8.3), its `when` (`at: "start"`, a schedule, a rule, or a rate written `every: <seconds>`), `count`, `limit` and `owner?`. `count` is the total the spawner makes in a round, and it's required for `at: "start"`. `limit` is the most of the spawner's own instances that may be live at once; a rate spawner at its limit makes nothing on that tick and raises no `spawn-blocked`, and starts again on the next tick after one of its instances is removed. A rate spawner with no `count` keeps making instances for the whole round, which Lumen bounds by its round budget (lumen-composed.md section 5.3). *Proposed (pending Naib):* `limit` counts the spawner's own instances rather than every instance of the template, and a tick at the limit is skipped rather than queued. The walkthrough's `more-apples` (`every: 4, limit: 6`) is written this way.

The query draws from the stream keyed by the round seed, the spawner's `rank` and the spawn sequence number, so the same tape gives the same positions on every device and on the `Session` object. Renaming the spawner changes nothing; moving it with a `set` on its rank changes its draws, as section 7.1 says. It tries a fixed number of candidates; if none is clear, the spawn is skipped and a `spawn-blocked` event is raised, which Lumen reports if it happens on review seeds. Its cost is charged to the per-step block budget in rules.md section 9.1.

### 8.5 Anchors after re-resolution

A new seed, new params, a new generator or a new pack version can produce a layout that no longer declares an anchor the recipe uses, or declares a point set with fewer points than the recipe needs. The schema checks this in the same op that re-resolves, so a version is never stored with a dangling anchor reference.

- **Generators declare their anchors.** A generator's registry entry lists the anchors it can declare, each with a kind (point, point set or region), and says whether it's declared for every parameter value or only some (a `pond` only when `water` is on). A world pack lists its anchors in its manifest. The model sees these lists, so it can avoid conditional anchors when it doesn't need them.
- **Every reference is checked.** After re-resolving, the schema checks every `Ref<"anchor">` in the recipe (thing `start`, spawner `where.anchor`, and any query parameter of that kind) against the new `resolved`. A reference to an anchor that's no longer declared, or that has a different kind, fails validation for that op. The error names the path, the missing anchor, and the anchors of the same kind the new layout does declare.
- **Repair.** In a model turn, the model fixes the references in the same draft with `set` ops. When the kid changed the layout directly in the studio, with no model turn, the fix search points each dangling reference at the declared anchor of the same kind whose centre is nearest the old anchor's centre, and Nova says which things or spawners moved. *Proposed (pending Naib).* If no anchor of that kind exists, the edit is refused and the studio says why.
- **Seat start points.** A point set used as the `start` of a per-seat template needs at least as many points as the recipe has seats. *Proposed (pending Naib):* a generator that declares a start point set such as `seat-starts` always makes 8 points, the ABI's seat maximum, ordered so that the first n points are a fair start for n seats (mirrored where the layout allows). Seat n uses point n. Adding a seat then never re-resolves the layout. Validation checks the count whenever a seat is added, the layout is re-resolved or a pack is pinned, and reports, for example, "seat-starts has 4 points and the recipe has 5 seats". A world pack with fewer start points can't be used with more seats than it has points.
- A `"one"` template whose `start` is a point set uses its first point, and validation warns, since a single point was probably meant.

## 9. The goose two-player edit, done correctly

### 9.1 The solo game under this model

The parts of the goose recipe ([walkthrough-goose.md](../walkthrough-goose.md) section 3) that this spec changes, written the way the catalogue teaches. Selectors and stat references are in their stored form; conditions are in rules.md's text form, which the schema parses into trees. Ids and ranks the schema would generate are left out, as the model would leave them out.

```ts
const game: Recipe = {
    players: {
        seats: [{ id: "p1", hero: "hedgehog" }],
        outcome: { sides: "solo" },
    },

    spaces: [{ id: "garden", kind: "free",
               layout: { generator: "gen:garden-yard", version: "3", seed: 4,
                         params: { size: "medium", scatter: ["bush", "flowerbed"] } },
               resolved: { /* written by the generator */ } }],

    things: [
        { id: "hedgehog", count: "per-seat", start: { anchor: "seat-starts" },
          tags: ["hedgehog"], body: { mode: "free2d", r: 0.4, speed: 4.5 },
          look: { character: "hedgehog" } },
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
        { id: "kept", on: { kind: "thing", thing: "nest" }, start: 0, min: 0 },
        { id: "time", on: { kind: "game" }, start: 90, min: 0, perSecond: -1, label: "Time" },
    ],

    events: [{ id: "stole" }, { id: "caught" }],

    states: [{
        id: "goose-mind", on: { kind: "thing", thing: "goose" }, start: "wander",
        states: [
            { id: "wander", behaviours: [{ use: "wander", speed: 0.6 }] },
            { id: "sneak", behaviours: [{ use: "seek", target: { sel: "hero" }, speed: 0.8 }] },
            { id: "flee", behaviours: [{ use: "flee", from: { sel: "hero" }, speed: 1.0,
                                         prefer: { sel: "thing", thing: "nest" } }] },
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
                              placed in open-ground with the layout seed (section 8.3) */ ] }],

    rules: [
        { id: "pick",
          when: { event: "touch", a: { sel: "thing", thing: "hedgehog" },
                  b: { sel: "tag", tag: "apple" } },
          do: [{ act: "change-stat", stat: "apples", by: 1 },
               { act: "remove", target: { sel: "other" } },
               { act: "play-effect", fx: "sparkle" }] },
        { id: "steal",
          when: { event: "touch", a: { sel: "thing", thing: "goose" },
                  b: { sel: "thing", thing: "hedgehog" } },
          if: "in-state(self, goose-mind, sneak) && apples of owner(other) > 0",
          do: [{ act: "move-stat",
                 from: { stat: "apples", of: { sel: "owner", of: { sel: "other" } } },
                 to: { stat: "carrying" }, by: 1 },
               { act: "emit", event: "stole" },
               { act: "say", text: "honk" }] },
        { id: "catch",
          when: { event: "touch", a: { sel: "thing", thing: "hedgehog" },
                  b: { sel: "thing", thing: "goose" } },
          if: "in-state(other, goose-mind, flee)",
          do: [{ act: "move-stat", from: { stat: "carrying", of: { sel: "other" } },
                 to: { stat: "apples" }, by: "all" },
               { act: "emit", event: "caught", self: { sel: "other" } },
               { act: "play-effect", fx: "feathers" }] },
        { id: "stash",
          when: { event: "touch", a: { sel: "thing", thing: "goose" },
                  b: { sel: "thing", thing: "nest" } },
          if: "in-state(self, goose-mind, flee)",
          do: [{ act: "move-stat", from: { stat: "carrying" },
                 to: { stat: "kept", of: { sel: "thing", thing: "nest" } }, by: "all" },
               { act: "set-state", machine: "goose-mind", to: "wander" }] },
        { id: "win",
          when: { event: "stat-changed", stat: "apples", of: { sel: "each-player" } },
          if: "apples of self >= 10",
          do: [{ act: "win", who: { sel: "self" } }] },
        { id: "lose", when: { event: "stat-zero", stat: "time" }, do: [{ act: "lose" }] },
    ],

    controls: [{ id: "move", scheme: "character", player: "each" }],
    view: { camera: { kind: "topDown", follow: { sel: "hero", of: { sel: "viewer" } }, angle: 0 },
            hud: [{ widget: "counter", stat: { stat: "apples", of: { sel: "viewer" } }, outOf: 10 },
                  { widget: "timer", stat: { stat: "time" } },
                  { widget: "counter", stat: { stat: "carrying", of: { sel: "thing", thing: "goose" } },
                    when: "carrying of goose > 0", icon: "goose" }] },
};
```

What resolves where, by the defaults in section 3.2:

- In `pick`, `self` is the hedgehog and `other` is the apple. `apples` is a player stat and every template `self` can be here is per-seat, so `of` defaults to `owner`, the player whose hedgehog touched the apple.
- In `steal`, `self` is the goose and `other` is the hedgehog it touched, whichever way round the contact was reported. The goose has no owner, so `apples` can't default and is written `apples of owner(other)`, the player who was robbed. `carrying` is a goose stat and `self` is the goose, so it defaults to `self`. This matches rules.md section 12, and the condition is the same text rules.md section 12 gives.
- In `catch`, `self` is the hedgehog, so `apples` defaults to `owner`, the player who made the catch, and `carrying` is written `of: other`, the goose.
- In `stash`, `carrying` defaults to `self`, the goose. `kept` is a nest stat and `self` is the goose, so its default doesn't apply and `of` names the nest.
- In `win`, the event is `stat-changed` on a player stat, so `self` is the player whose apples changed (rules.md section 4.2), and `who: self` credits that player. rules.md section 12 writes the same goal as a `becomes` rule with `each: each-player`; both are valid, and `becomes` fires only on the crossing.
- `time` is a game stat, so `lose` and the timer widget write no `of`. The HUD has no `self`, so `apples` and `carrying` name their owners.
- The goose has no owner, so it has no context player, and `hero` is `hero(each-player)`. With one seat that set has one member, so the transition's `apples of owner(hero)` reads one value, and `seek` and `flee` have the one hedgehog as their target.

This is a valid solo game. It still has the trap H5 found (after 3 apples are stashed, 9 are left against a target of 10). lumen-composed.md section 11 gives the fix, the `too-few-left` lose rule, and its test cases; walkthrough-goose.md section 7.1's fixture `goose-solo` carries it. Section 9.3 avoids the trap in the two-player version with a refill spawner. Lengths and speeds are in world units (kernel-contracts.md section 1.4), matching walkthrough-goose.md section 3, which is the canonical copy of this game (engine-flexibility.md section 13 item 16).

### 9.2 The naive edit, and what validation says

The walkthrough's version of the edit adds a second `hedgehog` thing, declares `apples` "per player" and makes the win rule "first to 10". Under this spec the model's first draft might be:

```json
[
    { "op": "add", "path": ["things"], "value": { "id": "hedgehog", "player": 2 } },
    { "op": "add", "path": ["players", "seats"], "value": { "id": "p2", "hero": "hedgehog" } }
]
```

`check(draft)` returns:

```
error: ["things", { "id": "hedgehog" }]: id already used. Things are templates; hedgehog is
       per-seat, so seat p2 gets its own hedgehog when it joins. Remove this add.
error: ["states", { "id": "goose-mind" }, "transitions", { "id": "wander-to-sneak" }, "if"]:
       apples of owner(hero) reads 2 values with 2 seats. Use any(each-player, apples >= 2)
       for "either player", all(each-player, apples >= 2) for "both players", or
       sum(apples of each-player) for the total.
error: ["states", { "id": "goose-mind" }, "states", { "id": "sneak" }, "behaviours",
        { "id": "seek" }, "target"]: hero is 2 instances with 2 seats, and a behaviour target
       needs at most one. Use nearest(hero, from: self).
error: ["states", { "id": "goose-mind" }, "states", { "id": "flee" }, "behaviours",
        { "id": "flee" }, "from"]: hero is 2 instances with 2 seats, and a behaviour target
       needs at most one. Use nearest(hero, from: self).
error: ["players", "outcome", "sides"]: sides is solo with 2 seats. Choose together,
       each-player or teams.
```

Each error names a path, in the same id-path form as ops (section 7.5, and walkthrough-goose.md section 3.1 prints the same form), the reason and a fix, so the model's second draft can be correct without guessing what "per player" means. The behaviour errors follow rules.md section 6: a behaviour's target returns at most one instance, so the recipe has to say which hedgehog the goose goes after, and validation suggests the nearest one.

### 9.3 The correct edit

"Play with my friend, first to 10 apples wins", applied to the canonical solo game, walkthrough-goose.md's fixture `goose-solo` (walkthrough-goose.md section 7.1), which carries the `too-few-left` lose rule:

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
      "value": { "sel": "query", "query": "nearest", "among": { "sel": "hero" },
                 "from": { "sel": "self" } } },
    { "op": "set", "path": ["states", { "id": "goose-mind" }, "states", { "id": "flee" },
                            "behaviours", { "id": "flee" }, "from"],
      "value": { "sel": "query", "query": "nearest", "among": { "sel": "hero" },
                 "from": { "sel": "self" } } },

    { "op": "remove", "path": ["rules", { "id": "lose" }] },
    { "op": "remove", "path": ["rules", { "id": "too-few-left" }] },
    { "op": "add", "path": ["rules"],
      "value": { "id": "time-up", "when": { "event": "stat-zero", "stat": "time" },
                 "do": [{ "act": "end" }] } },

    { "op": "add", "path": ["spawners"],
      "value": { "id": "more-apples", "make": "apple", "every": 4, "limit": 6,
                 "where": { "anchor": "open-ground", "pick": "far-from", "from": { "sel": "hero" },
                            "clearance": "small" } } },

    { "op": "add", "path": ["view", "hud"],
      "value": { "widget": "scores", "stat": { "stat": "apples", "of": { "sel": "each-player" } } } }
]
```

What each part does, and why nothing else changes:

- **Seat p2** gets its own hedgehog when its join is applied at step 0 (section 5.5), because `hedgehog` is per-seat, at the second point of the generator's `seat-starts` anchor, which always has 8 points (section 8.5). The `move` control is `player: "each"`, so p2 gets a control with no op.
- **`apples` needed no change.** It was already a player stat, so each seat has its own count, and `pick`, `steal`, `catch` and `win` already name the right player: `pick` and `catch` through the `owner` default, `steal` through `owner(other)` and `win` through `self`. A hedgehog that catches the goose gets the carried apples, whoever lost them. That's a choice in this game, not a rule of the platform; returning them to the player who lost them would need a per-player stat for what the goose carries.
- **The outcome** makes each player a side. The first player to reach 10 wins; if both reach 10 in the same step, they share first place. If time runs out, `end` ranks both by apples, and equal counts are a draw.
- **`too-few-left` goes**, like `lose`. Its `lose` names no `who` and has no instigator, which under `each-player` is a validation error (section 6.2). With two players, a round where 10 is out of reach still has a ranked `end` to play for, so lumen-composed.md section 9.4 treats that as an information finding rather than a trap, and the refill spawner and `time-up` take its place (lumen-composed.md section 11.1, case G9).
- **The goose** starts sneaking once either player has 2 apples. Its `seek` and `flee` now target `nearest(hero, from: self)`, so it chases and flees from whichever hedgehog is closer, with ties broken by instance order (section 4.3). In a one-seat recipe that selector returns the same hedgehog as `hero`, so the solo game plays the same.
- **More apples.** Twelve apples between two players would often leave neither able to reach 10, so "first to 10" would often end on time. It isn't impossible, because `steal` and `catch` move apples between players through `carrying`, so a player can still reach 10 after the other picks 3 (lumen-composed.md section 9.4); it's slow and depends on the goose. The new spawner keeps up to 6 of its apples on the ground (`limit: 6`, section 8.4), adding one every 4 seconds away from the hedgehogs. Its positions come from the round seed during play (section 8.4), so every device places them the same way.
- **The HUD** keeps the viewer's own counter and adds a score row for both players, drawn last because an `add` with no `after` puts the new entry last. The camera already follows `hero(viewer)`, so each kid's device follows their own hedgehog.

Lumen then plays both seats with its bots, swaps the seats, and checks each seat's win share is inside the fairness band. The `seat-starts` anchor gives mirrored starts, so a lasting difference in win share points at the layout, and the fix search can try the next layout seed.

## 10. How it compiles

A short note for the SCH and SIM units; the binary layout itself belongs to build-plan.md section 3.4.

- **Instance table:** the arena's structure of arrays gains an owner column (seat index, or none), a template index (templates indexed in rank order) and the spawn key (section 2.2), which is the column every instance order sorts by. The source index and per-source sequence number are kept per instance for instance names in traces.
- **Stats table:** one row per (stat, owner), where the owner is the game, a seat, a team or an instance slot. Game and team rows are allocated at load, player rows when the seat joins, and instance rows live with the instance and are freed on removal.
- **Selectors** compile to bytecode that produces either a single handle or a set iterator, with the cardinality checked at compile time as section 4.5 requires. Set iteration order is fixed as in section 4.3.
- **Instigator** is computed by the kernel when an event is raised (section 4.2) and carried in the event record.
- **Seat results** (`playing`, `won`, `lost`, `left`, and places once the round ends) are simulation state and part of the state hash.
- **Every op** is applied by `schema.wasm` on the client and server alike, including id and rank allocation, layout re-resolution and the anchor check, so both sides store the same bytes.

## 11. What other docs need to change

Status 2026-12-24: every edit below has been applied in the file it names, including build-plan.md sections 3.1 and 3.2 and B11. The list stays as the record of what this spec asked for, so its entries read as requests; none of them is still pending.

This page and rules.md now agree on the selector stored and text forms (`{ "sel": ... }`, `apples of owner(other)`, `tag:beetle`, `player:2`, `nearest(hero, from: self)`), the `of` defaults, the owner-kind objects, the aggregates and quantifiers, behaviour target cardinality, `rank` as the one ordering field, and spawn key order. The remaining edits to rules.md are small:

- **spec/rules.md section 1.1:** the sentence saying things-and-players.md section 4.1 gives only one stored example, and should carry the rest, can go; section 4.1 now lists every stored form.
- **spec/rules.md section 3.2:** point to section 7.1 here for how a rank is allocated, the `after` field on `add`, and the position value of a `set` on `rank`, and note that things, stats and HUD entries carry ranks too. Whether transitions and `combine: first` behaviours also need a `priority` like rules is open (section 12).
- **spec/rules.md section 13:** the items listed for this file are done: the stored form of every selector (4.1), the pointer to rules.md section 2.1 for aggregates and quantifiers (3.2), ordered collections and rank as the stream key (7.1), `if` beside `when` and the HUD's `when` written in full (9.1), outcome resolution in step phase 8 and the same-side tie (6.3), the `events` collection (7.4), and a team in the `self` row (4.1).
- **spec/kernel-contracts.md section 4.3:** the example "spawn the player's hero on join" contradicts section 2.1 here. The join itself creates the seat's per-seat instances (section 5.5), so the example should be something a rule can do, such as greeting the player or giving a head start. It should also say that joins after step 0 are rejected unless `players.lateJoin` is true, and its last leave bullet should say the seat's result is `left` (under `together` and `teams` the side plays on, section 6.3).
- **build-plan.md section 3.1:** `prototypes` and `entities` become `things` with `count`; add `players` and `events`; replace "layout provenance is not stored" with section 8; drop `pins.generators` if Naib agrees; the id and collection rules gain section 7.1's array kinds, ids and ranks (with `rank` and no `key`, as rules.md section 13 also asks).
- **spec/kernel-contracts.md sections 2.4, 2.9 and 3.2, and its coverage table:** "stable keys from B11" should read "spawn keys (things-and-players.md section 2.2)". B11's frame-list key is built from recipe ids, so ordering body pairs and grid claims by it would let a rename change the simulation; the spawn key is the column that pair order, grid claims and every other instance order already use.
- **build-plan.md B11:** the frame-list item key stays a drawing label (the instance name of section 2.2 here, or the spawn key), and should say that nothing in the simulation orders by it.
- **build-plan.md section 3.2:** paths reach nested elements by generated ids; `add` takes an optional `after`, and a `set` on `rank` with a position moves an element (section 7.1); the model-only `rename` op; SCH-2b's acceptance includes the reachability test in section 7.6.
- **engine-flexibility.md sections 5.3 and 5.4:** the Thing row says template, with `count`; the Stat row lists the owner kinds; the selector list becomes section 4.1, with `hero` meaning a player's controlled thing, and `tag:<name>` kept as the text form and stored as `{ "sel": "tag", "tag": ... }`.
- **walkthrough-goose.md sections 3, 4 and 9.6:** use the forms in section 9 (no dotted stat ids, the States array, `hero` as a selector rather than a tag, `if` beside `when`, resolved layout stored with its provenance), and replace the two-player bullets with section 9.3.
- **engine-flexibility.md section 6 (Ember Hill):** `bite` removes `self`, the beetle, under the convention that `self` is the party matched by `a`; the hearts stat becomes a game stat in solo and a `together` side in co-op.

## 12. Open decisions

Each of these is Proposed (pending Naib), with the default this spec uses, unless the item says it was decided:

1. **`players` is a top-level section**, beside `spaces`, `look` and `text`, not a twelfth block (section 5.1).
2. **Seat limit:** 4 seats per recipe in the pilot, 8 reserved in the ABI to match Rally's seat range (section 5.1).
3. **CPU seats:** a seat may be `by: "cpu"` or `"either"`, driven by its hero's behaviours and States block (section 5.1).
4. **Joining:** per-seat instances are created by the seat's join; `players.lateJoin` defaults to false, so in the pilot every seat joins at step 0 and later joins are rejected; a seat that left stays left (section 5.5).
5. **Leaving:** a leaving seat keeps its instances and stats, goes idle (or to a CPU for `"either"`), and its row reads `left`. Under `each-player` its side can't win and is placed below every side that stayed; under `together` and `teams` the side plays on with those who stayed (sections 5.5 and 6.3, matching kernel-contracts.md section 4.3).
6. **Named instances can be removed** and brought back with `respawn` (section 2.1).
7. **Tags are fixed per template**, and tag-owned stats are resolved at load (section 2.1).
8. **Owners of spawned instances:** inherited from `self`'s owner, then `instigator`; Spawner blocks set `owner` explicitly (section 2.3).
9. **Instigator of a contact:** the owner of the party created later, if both have owners; a warning when both parties can be per-seat instances (section 4.2).
10. **Empty selectors do nothing**, and Lumen reports actions that never had a target on any review seed (section 4.3).
11. **Game-defined events are declared** in a top-level `events` collection, which rules.md section 1 also uses (section 7.4).
12. **One ordering field, `rank`,** allocated by the schema and never written by the model as a value. `add` places a new element with an optional `after` (last by default), and a `set` on `rank` with a position `{ "after": ... }` moves one; there is no `move` op and no whole-collection reorder. A rank is a short string compared byte by byte, allocated between its neighbours by one fixed algorithm (section 7.1). rules.md section 3.2 and its open decision 15 use the same field and the same rules.
13. **Priority for transitions and behaviours:** whether transitions and `combine: first` behaviours get a `priority` like rules, so one can be moved ahead without rewriting the list. The default is no; to be settled with rules.md.
14. **A model-only `rename` op** that rewrites every `Ref` (section 7.4).
15. **`pins.generators` is dropped** in favour of a version per layout (section 8.1).
16. **Re-resolution uses the current generator version**; old generator builds aren't kept (section 8.2).
17. **Kid drags are overrides** keyed by resolved element id, re-applied after re-resolution where the element still exists (section 8.2).
18. **Start spawns are resolved at op time** against the layout seed and stored; only spawns during play use the round seed (section 8.3).
19. **Dangling anchors after re-resolution:** the model repairs them in the same draft; a direct studio edit is repaired by the fix search to the nearest anchor of the same kind, or refused if there is none (section 8.5).
20. **Seat start points:** generators that declare a start point set always make 8 points, ordered so the first n are fair for n seats (section 8.5).
21. **`hero` is reserved**, and existing `hero` tags are migrated (section 4.1).
22. **Ranks for teams, bag entries, weighted lists, slot combine rules and graph edges**, and the id hints for them; graph nodes and teams keep model-written ids (graph edges, top-level `slots` and `graphs`, Slots `start` entries and graph nodes were decided on 2026-12-25 with slots-and-graphs.md section 7.1), and seats keep the fixed ids `p1` to `p8` (sections 7.1 and 7.2).
23. **Opaque values** as a kind of array: condition and `Num` trees, and a probe's `setup`, `tape` and `expect`, replaced whole by ops and never entered by a path. A module's `moves` live in its source, not in the recipe (section 7.1).
24. **Keyed `collide` entries, overlays and panels**, with their id hints, and ranks on the top-level `controls`, a `choose` Control's options and a `place` Control's palette entries, so every index a `choice` seat event carries survives a rename. Options and palette entries take model-written ids, since rules name them as `Ref<"option">` (sections 7.1 and 7.2).
25. **Probe ids** written by the model on the module entry, generated as `probe` when left out; probes carry no rank (section 7.2, modules-and-blocks.md section 6.1).
26. **Spawner `limit`** counts the spawner's own live instances, and a rate tick at the limit is skipped (section 8.4).
27. **Fixed tuples** as the fourth kind of array (`Vec3` and `[min, max]` ranges), replaced whole by ops, with a single number accepted for a range and stored as `[v, v]` (section 7.1).
28. **Text fields** store `Ref<"text">` ids into the `text` table, and a literal in a draft is moved there by the schema (section 7.4).
29. **Stat overrides** as keyed collections whose id is the stat they name, one per stat per list (sections 7.1 and 7.2).
30. **Library look names** (`part`, `character`, `prop`, `play-effect`'s `fx`) as registry atom names rather than `Ref` kinds (section 7.4).
31. **Start-spawn positions** stored in the spawner's schema-written `placed` list, re-placed on re-resolution, with drags kept where still valid (sections 8.2 and 8.3).
32. **Pack-space provenance:** `params` is `{}`, `seed` places start spawns only, and `generator` and `version` follow `pins.worldPack` (section 8.1).

Still to measure or settle elsewhere:

- The tie policy for one side marked won and lost in the same step: rules.md section 4.5 proposes that the win stands, pending Naib. Outcome resolution sits in step phase 8 (rules.md section 4.1).
- Per-seat camera rigs as simulation state: H4 and O10, kernel-contracts.md section 5.
- The cost of selector fan-out and spawn queries in work units: rules.md section 9.1's budget, set from the stress suite on the tier 3 device profile once the block runtime (SIM-6a) charges work units. The blocks spike's throwaway interpreter charges none, so it doesn't measure this (releases-and-turns.md section 7.2).
- Whether models write the selector and stat-reference forms reliably, and how often validation's cardinality errors fire on the first draft: the blocks spike (P0-8, H6) measures both, on the named prompts of its plan, and reports the share of first drafts that validate, the errors by kind, and the repairs each draft needed. No pass mark is set here: releases-and-turns.md section 7 sets the spike's targets and what a miss does, and a miss reopens the selector forms before the schema freezes.
