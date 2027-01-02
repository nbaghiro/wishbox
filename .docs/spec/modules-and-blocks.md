# Modules and blocks: how mechanic modules connect to the recipe

Status: proposed spec, written 2026-12-24 to resolve finding M3 of `plan-review-2026-12-24.md`. Nothing here is built. It should be agreed before MEC-1 and SCH-1, because it changes the module header, the handler list, the probe format and the B14 rule that the bytecode and the verifier follow.

What is settled comes from Naib's decisions of 2026-12-24 (engine-flexibility.md sections 5 and 13): eleven generic blocks over a registered vocabulary, with modules as the escape hatch for logic the blocks can't express, plugged into the same stats, slots, events and movement commands. The module language itself stays as D3 and build-plan.md section 3.5 decided: a strict TypeScript subset compiled to bytecode, with declared state, fuel and probes. What this page adds is the joint between the two. Choices that are product calls are marked **Proposed (pending Naib)** and repeated in the open decisions at the end. No number here is a measurement; caps are design targets, and the ones that need measuring say so.

This spec uses the model of the other specs without restating it: templates, instances, owners, selectors and `hero` from things-and-players.md sections 2 to 4; ids, ranks and `Ref` fields from section 7 there; the step phases, the cascade, `self` and `other` per event, tombstones, work units and the safety lints from rules.md sections 4, 5, 9 and 10; world units and Tape v1 from kernel-contracts.md sections 1 and 4.4; and the `mechanic` request class, its scopes and the `probe` tool from releases-and-turns.md section 2.

## Contents

1. Summary
2. A module in the recipe
3. Needs: the module API for blocks
4. Where modules run in the step
5. What validation and Lumen read from a module
6. Probes
7. The tape macro grammar
8. The goose's lie-in-wait module, rewritten
9. A module that uses stats, slots and events
10. Changes needed elsewhere
11. Open decisions

## 1. Summary

The review found three gaps. engine-flexibility.md section 5.6 lets a module be "used as a rule's action", which means a rule would call into the interpreter in the middle of the cascade. That breaks B14 ("no kernel call ever enters the interpreter") and the per-phase batching the fuel model in C3 and C7 assumes. The goose module reads a state machine and writes a behaviour's target, and neither is in the module's reads and writes vocabulary. And its probe runs in a library scene that has no goose.

The fix has four parts:

- **A rule reaches a module only through an event.** The module binds an event with `on`, a rule emits that event, and the module's `onEvent` handles it in a fixed module pass inside the Rules phase (section 4.2). No rule action calls a module, and no module call runs a rule. There is no "module as an action".
- **Modules touch blocks through declared needs.** A module's header names what it needs (a stat, a slot, a machine, an event, a template, a selector), with the access it wants. The recipe binds each need to a block id with a `Ref` field. The validator joins the two into a table of reads and writes per block id, which the event graph, Lumen and the lints read (sections 3 and 5).
- **A module can steer like a behaviour.** A state's behaviour list can hold a module entry, whose `onSteer` returns a desired movement the way a behaviour atom does. This replaces "write a behaviour's target", which had no meaning.
- **Probes run on the current game,** once with the module and once with it removed, driven by a tape written in a small macro grammar (sections 6 and 7).

Section 8 rewrites the goose's lie-in-wait module under these rules, and section 9 shows a module that uses stats, slots and events together.

## 2. A module in the recipe

A module has two parts: its **source**, stored once in the `modules` table with its API major (build-plan.md section 3.5, Storage), and its **entry** in the recipe's top-level `modules` collection, which says where it runs and what it's bound to. The entry is plain recipe data, so ops, renames and the reachability test (things-and-players.md 7.6) cover it like any block.

```ts
interface ModuleEntry {
    id: Id;                     // in the mod: namespace (C10); Ref<"module"> points here
    rank: Rank;                 // order of the module pass and the module's random stream key
    source: SourceHash;         // canonical source, with its API major
    on: OwnerKind;              // { kind: "thing", thing } | { kind: "tag", tag } | { kind: "game" }
    params: ParamValue[];       // { id, value }, one per param the source declares
    bind: Binding[];            // { id, ...target }, one per need the source declares (3.2)
    probes: Probe[];            // section 6
}
```

- **`on`** uses the same owner-kind object as a States block (things-and-players.md 7.3). A module on a thing or a tag runs for each live instance of it; a module on the game runs once. It's what build-plan.md called `attach`; the source now only says whether it expects an instance or the game (`attach: "instance" | "game"`), and the recipe says which.
- **Params and bindings are keyed collections,** not objects keyed by the module's names, because no user string may be an object key (things-and-players.md 7.3). Their ids are the names the source declares (`memory`, `quarry`), and the schema checks that every declared name has exactly one element and that no extra one exists.
- **Source never names a recipe id.** The source refers only to its own params and needs. All recipe ids live in the entry's `Ref` fields, so a `rename` sweeps them and never edits source, and the same source can be bound into another game. C10's `module` op (`{ id, source }`) replaces the source and keeps params and bindings whose names and kinds still match; dropped ones are listed in the diff.
- **`modules` is an ordered collection,** with unique ranks, for the same reasons as rules: the module pass runs in rank order (4.2), and a module's random streams are keyed by its rank and the stream name. That's A2's link key for modules, restated the way rules.md section 3.2 restates it for blocks.
- **Removing an entry always leaves a valid recipe** (section 5.4), which is what lets probes and Lumen ablate it.

The cap of eight modules per game stays as a budget (engine-flexibility.md 5.6).

## 3. Needs: the module API for blocks

### 3.1 Declaring needs in the source

The header gains `needs`, a record of named needs. Each need has a kind, the access the module wants, and for writes a scope. These are literals, like every header field.

| Need | Binds to | Access | API calls, and the vocabulary action they equal |
|---|---|---|---|
| `need.stat({ owner, access, sign?, most?, scope? })` | `Ref<"stat">` with that owner kind | `read`, `change`, `set`, `move` | `ctx.stat.get` (a condition's stat read); `change` is `change-stat`, `set` is `set-stat`, `move` is `move-stat`, atomic and conserving (rules.md 12) |
| `need.slot({ access, scope? })` | `Ref<"slots">` | `read`, `put`, `take`, `consume` | `ctx.slot.items` (in put-in order, oldest first), `count`, `has`; `put` is `put-in-slot`; `take` is `take-from-slot`; `consume` is `take-from-slot` followed by `remove` |
| `need.machine({ states, access, scope? })` | `Ref<"machine">`, plus one `Ref<"state">` per local state name | `read`, `set` | `ctx.machine.is` (`in-state`), `ctx.machine.timeIn`; `set` is `set-state` |
| `need.event({ dir, payload? })` | `Ref<"event">`, with trigger filters for `on` | `on` or `emit` | `on`: delivered to `onEvent`; `emit` is `emit`, called as `ctx.emit(need, payload, parties?)` |
| `need.thing({ access, limit? })` | `Ref<"thing">` | `read`, `spawn`, `remove` | `ctx.thing.all`, `count`; `spawn` and `remove` are the actions of those names |
| `need.selector({ returns, most?, access? })` | a stored selector (things-and-players.md 4.1) | `read`, `move` | `ctx.select(self, need)`, evaluated with `self` bound to the instance being handled; `move` allows movement commands on what it returns |
| `need.tags({ most })` | a value set of `Ref<"tag">` | `read` | `ctx.tag.indexIn(instance, need)` |
| `need.anchor()` | `Ref<"anchor">` | `read` | `ctx.anchor.points(need)` |

There is no graph need in API v1. A module reaches a Graph block only through events: it emits an event that a graph edge or a rule handles, or binds `enter-node`, `leave-node` or `graph-ended` with `on`. Decided (Naib, 2026-12-25), spec/slots-and-graphs.md sections 3.7 and 14 (item 27), which also give the order `ctx.slot.items` follows (section 2.4 there).

Rules for the calls:

- **Same semantics as the actions.** Every call that equals a vocabulary action behaves exactly as that action does in a rule: the same clamping, the same conservation for `move`, the same events raised (`stat-changed`, `stat-zero`, `stat-max`, `slot-put`, `slot-taken`, `slot-full`, `state-entered`, `removed`, `spawned`), the same tombstone rules (rules.md 5) and the same cost in work units (rules.md 9.1), charged to the module's fuel. A module that changes a stat is indistinguishable, to the rest of the game, from a rule that does.
- **Effects are immediate, events are queued.** A write is visible to whatever reads next, as in the cascade. The events it raises go into the wave given by section 4.1, never straight into a rule.
- **Instigator.** Events a module raises carry the instigator of the event it's handling in `onEvent`, `onContact` or `onInput`, as for an action (things-and-players.md 4.2). In `onStep` it's the owner of `self`, or nobody. Setting parties (next item) never changes the instigator.
- **Parties.** rules.md 4.2 gives every event kind its `self` and `other`, and where it says "the emitting rule's `self`" or "the rule whose action made the change", a module call reads as the handled instance: the handler's `self` for a module on a thing or a tag, and `game` for a module on the game. So:
  - Stat, slot, state, `removed` and `spawned` events raised by a call get their parties from rules.md 4.2 with the handled instance in the rule's place. Where the table gives `other` as "the rule's `self`, when that is an instance", a game module gives none.
  - A custom event raised by `ctx.emit` has `self` set to the handled instance (or `game`) and no `other`, unless the call passes `parties`. **Proposed (pending Naib).**
  - `parties` is `{ self?, other? }`. Each value must be an instance handle the handler already holds: its own `self`, a party of an event it's handling (`e.self`, `e.other`), an item from a slot read, or the result of a selector need with `returns: "instance", most: 1`. `self` may also be `game`. `other` must be an instance, as rules.md 4.2 requires; a player, team or game value faults, and the verifier rejects it where it can see it. A handle that is a tombstone is accepted, and the event is then dropped by the rule in 4.2.
  - In `onEvent`, each event the handler receives exposes `self`, `other` and `instigator` as read-only fields, bound as for a rule on that event.
- **Module events aren't skill events.** Any event a module raises has `skill: false` for the lint in rules.md 10.1, whatever it's named. Only a registry entry, set in registry review, can say otherwise.
- **`sign` and `most`** on a `change` need say which way the module may move the stat (`"up"`, `"down"` or `"any"`) and the most per call. The API enforces both; a call outside them faults. They exist so Lumen's "who changes this stat" graph (H5) can include module writes. `sign` defaults to `"any"`, which puts the stat outside Lumen's checkable subset. `sign` and `most` are only allowed on a `change` need; on any other access they're a validation error.
- **A `set` need** takes no `sign` or `most`, because a set can move the stat either way. It's read exactly as `set-stat` is (lumen-composed.md section 3.3): one create edge and one destroy edge, each bounded by the stat's `max - min` per call, after any template override. The stat stays trackable when it has both a `min` and a `max`; a stat with no `max` gives an unbounded create edge, so a goal that reads it is outside the checkable subset. A module that only ever raises or lowers a stat should still declare `change` with a sign, since that gives Lumen a one-way edge and a tighter bound. **Proposed (pending Naib).**
- **A `move` need** is read as `move-stat` is, with one difference: the graph can't see which way the bytecode moves stock, so it adds a conserving move edge in both directions between every pair of stats the module binds with `move`, for every owner each binding's scope allows (lumen-composed.md section 3.3). Move needs add no create or destroy edges.
- **A write whose owner is nobody.** Every write call names its owner, as `ctx.stat.change(score, e.instigator, ...)` does. When that owner is nobody (an `instigator` on an event that has none, `owner` of an unowned instance), the call does nothing and raises no events, exactly like an action whose target selector is empty (things-and-players.md 4.3). It isn't a fault, and it costs the call's base work units. Lumen's lint for actions that never had a target counts these calls too. An owner that exists but falls outside the scope is still a fault (3.2). **Proposed (pending Naib).**
- **`limit`** is required with `spawn` access: the most live instances of that template the module may hold at once. The population analysis (rules.md 9.3) uses it.

Kernel fields that aren't blocks stay in `reads`, each with a scope: `position`, `velocity`, `facing`, `contacts`, `grid`, `input`. There is no `writes` list for kernel fields any more, since C2 already removed the position capability; movement goes through the commands of build-plan.md section 3.5 (`impulse`, `channel`, `override`, `towards`, `teleport`, `tween`, `moveCells`), on `self` by default, or on what a selector need with `move` access returns.

### 3.2 Binding needs in the recipe

Each element of `bind` has the need's name as its `id` and a target of the need's kind:

```json
{ "id": "score", "stat": "score", "scope": { "sel": "instigator" } }
{ "id": "pot", "slots": "pot", "scope": { "sel": "self" } }
{ "id": "mind", "machine": "goose-mind",
  "states": [ { "id": "wait", "state": "wander" } ] }
{ "id": "stir", "event": "stir" }
{ "id": "hit", "event": "touch", "a": { "sel": "self" }, "b": { "sel": "tag", "tag": "pin" } }
{ "id": "quarry", "sel": { "sel": "query", "query": "nearest",
                           "among": { "sel": "hero" }, "from": { "sel": "self" } } }
```

- **Kinds are checked.** A stat need declared with `owner: "player"` must bind a player stat; a `selector` need with `returns: "instance", most: 1` must bind a selector of that cardinality (things-and-players.md 4.5). A mismatch is a validation error that names the need and the expected kind.
- **State names are bound too.** A machine need lists the local state names the source uses, and the binding's `states` list, a keyed collection whose ids are those local names, gives each one a `Ref<"state">` in that machine. The schema fills a missing element by matching the name, so the model can leave the list out when names agree, but the stored form is always explicit.
- **Event bindings with `on`** may carry the trigger filters of rules.md section 4.2 (`a`, `b`, `stat`, `of`, and so on). `self` is bound as in a rule on that event.
- **Scope** is a selector naming whose stat, slot or machine the module may write. Allowed forms: `self`, `owner`, `instigator`, `game`, `team-of(owner)`, a `count: "one"` thing id, `tag:<name>`, `hero`, and `each-player`. Each write's owner is checked against the scope at the call; outside it, the call faults (C2). The verifier also rejects calls it can see are outside the scope. A scope that can include a player's hero or a gate turns off negative claims for that game, as C2 says. A write to a stat a goal reads is tracked or untracked by its need (section 5.2, lumen-composed.md section 3.3), and doesn't by itself turn negative claims off.
- **Scopes that can be empty.** `owner`, `team-of(owner)` and `instigator` depend on the handler's context, so validation checks them the way things-and-players.md 3.2 checks a missing `of`. Since the validator can't see which handler uses which need (5.1), it treats every handler the source defines as able to write through every write need. For each such need it finds the contexts where the scope can resolve to nobody: an `on` event that can reach `onEvent` with no instigator, judged over the event graph by the rules of things-and-players.md 4.2 (a timer, schedule or clock event, a contact where neither party can have an owner, or an `emit` from a rule whose own event has none); and, for `owner` and `team-of(owner)`, an attached template that can be unowned, or a game module. In `onStep`, `instigator` is the owner of `self` (3.1), so it's empty when the attached template can be unowned. Any such context is a validation error that names the need, the scope, and the event or handler, and lists the fixes that fit: a scope that always resolves (`self`, `game`, `each-player`, a named thing), or a change to the rules so the event is only emitted with an instigator. The run-time rule in 3.1 (a write to nobody does nothing) is the backstop for what validation can't see, such as a handler passing `owner(item)` for an unowned item it read from a slot. **Proposed (pending Naib).**
- **Payloads** of emitted events must match the bound event's declared `payload` in the recipe's `events` collection (things-and-players.md 7.4): numbers, ids and enums only.

### 3.3 The access table

The validator joins the source's needs with the entry's bindings into one table per module, keyed by block id. This is the "declared reads and writes per block id" that the review asked for, and it's what everything in section 5 reads. For the module in section 9:

| Block | Access | Scope or bound |
|---|---|---|
| `slots/pot` | read, consume | `self` (the pot) |
| `stats/score` | change, up, at most 24 per call | `instigator` |
| `events/stir` | handled (`on`) | |
| `events/brewed` | emitted, payload `colours: int` | `self` the pot, no `other` (3.1) |
| `tags/red`, `blue`, `gold`, `green` | read | |

The studio shows this table on the module's card, in kid-facing words ("Changes your score. Uses what's in the pot."). Lumen's report names module writes by the same block ids.

## 4. Where modules run in the step

### 4.1 Handlers by phase

The step phases are those of rules.md section 4.1. Each handler is called at most once per step, with the module's live attached instances in spawn key order (C7's batching); the compiler wraps the author's per-instance handler in that loop.

| Step phase | Handler | Runs for | Events it raises go to | Movement commands apply |
|---|---|---|---|---|
| 1. Input | `onInput(ctx, self, action)` | instances whose seat pressed a declared `inputs` action (C9), after every seat is latched | wave 0 | this step's Movement |
| 2. Clocks and stats | none | | | |
| 3. States | none | | | |
| 4. Behaviours | `onStep(ctx, self)` at the start of the phase | every attached instance | wave 0 | this step's Movement |
| 4. Behaviours | `onSteer(ctx, self)` | instances with an active module behaviour entry (4.3) | (none; read-only) | (returns a desired movement) |
| 5. Movement and collision | none | | | |
| 6. Contacts | `onContact(ctx, self, contacts)` after the collision pass | instances with at least one contact | wave 0, after the kernel's contact events | the next step's Movement |
| 7. Rules | `onEvent(ctx, self, events)` in the module pass (4.2) | instances with pending bound events | the next wave | the next step's Movement |
| 8. Outcome | none | | | |
| 9. Frame | none | | | |

**Proposed (pending Naib): `onLate` is dropped.** There's no phase after Outcome where a module could change anything that matters before the next step, and every use found so far fits `onEvent` or the next step's `onStep`. Keeping fewer handlers keeps the module pass the only place a module runs inside the cascade.

Modules can't claim `win` or `lose` directly. A module that decides the round emits an event, and a rule on that event claims the outcome, so every goal is still a rule that Lumen reads (engine-flexibility.md 5.3).

### 4.2 The module pass

Step phase 7 runs in this order:

1. **The cascade** of rules.md section 4.3, from wave 0 until a wave is empty.
2. **The module pass.** Each module, in rank order, that has pending events is called once: `onEvent` gets, for each attached instance, the events bound with `on` whose `self` is that instance (all of them, for a module on the game), in wave order and then raise order. Writes take effect at once, so a later module in the same pass sees them. Events the pass raises don't: they go into the resumed cascade in step 3, and none is delivered to any module in this pass, whether it's a later-ranked module or the one that raised it.
3. **The cascade resumes** from the events the pass raised, until a wave is empty.
4. **The `becomes` wave** and the cascade it starts (rules.md 4.4).

The pass counts as one wave against the cascade's depth cap (rules.md 4.3, proposed at 8 per step), so a chain from rules to a module and back is bounded by the same number.

**Tombstones in the pass.** Because the pass is a wave, rules.md section 5 applies to it as to any later wave. Deliveries are bound when each instance's call is made, so:

- A pending event that names a tombstone as `self` or `other` is dropped, except `removed` itself. The goose's `caught` never reaches a lie-in-wait module whose goose was removed earlier in the cascade.
- A `removed` event for an attached instance is delivered, with that tombstone as the handler's `self`. This is the only case where a handler is called with a tombstone; `onStep`, `onInput` and `onContact` skip tombstones, and so does `onEvent` for every other event.
- `onEvent` may read a tombstone's stats, slots and machine through `self` or an event's parties, as a rule on `removed` can (rules.md 5). Writes and movement commands on it are no-ops, as actions on a tombstone are, and it's no longer a member of any selector or `ctx.thing` result.
- An instance removed during the pass, by an earlier module or by an earlier instance of the same module, is a tombstone by the time its own call would be bound, so the same rules apply to it.

**Proposed (pending Naib).**

**Late delivery.** An event bound to a module that is raised in or after the pass (by the pass itself, or in step 3 or 4) is delivered in the next step's module pass, ahead of that step's own events. That covers module A emitting an event that a later module B binds, and A emitting one that A binds itself. Validation warns when the event graph allows any such path, and names it, so the model can restructure. A cycle through a module node is rejected like any other cycle (rules.md 4.3), and that includes a same-module self-loop, direct or through rules or other modules. Such a cycle never ends on its own, since each lap waits one step and nothing stops the next lap; per-step work belongs in `onStep`, which exists for it. **Proposed (pending Naib):** one module pass per step, rather than a pass after every wave, because it keeps each handler to one call per step (C7) and makes the cost of a module independent of how many waves the cascade happened to take.

### 4.3 Modules as behaviours

A behaviour entry on a thing or a state is either an atom (`use: Ref<"behaviour-atom">`) or a module (`module: Ref<"module">`), with the same generic fields `speed` (a fraction of the thing's speed) and `weight`. The generated id hint of a module entry is the module's id (things-and-players.md 7.2). An entry may name only a module whose `on` covers that thing; validation rejects the rest.

`onSteer` returns one of three things, through `ctx.steer`:

- `towards(point)` or `away(point)`: a desired velocity along that line at the entry's `speed`;
- `hold()`: zero velocity, which counts as a movement;
- `none()`: no movement, so `combine: "first"` moves on to the next entry and `blend` leaves it out.

rules.md 6 says a behaviour returns a desired velocity, a facing and an aim. A module entry gives only the velocity. Its facing follows that velocity, and on `hold()` it keeps the thing's current facing. It has no aim, so an aim comes from the thing's other entries, combined as rules.md 6 combines them, or there is none. A mechanic that needs to aim (a turret that leads its target) is a request for a later API major, not a field of `ctx.steer` in this one. **Proposed (pending Naib).**

`onSteer` is read-only, like every behaviour (rules.md 6). It can read the world, its params and its own state, and the verifier rejects any write, emit, movement command or state change inside it. State that steering needs is updated in `onStep`, which runs earlier in the same phase.

### 4.4 B14, restated

B14's resolution said emits queue to the next step; rules.md replaced that with the next wave. With modules, the full rule is:

- **No kernel call and no rule ever enters the interpreter.** The kernel calls a module only from the step loop, at the points in section 4.1, and the interpreter's call depth from the host is one.
- **A module never runs a rule.** Its writes and emits queue events, which the cascade delivers.
- Spawns, movement and queries follow rules.md 4.3 unchanged: a spawn is pending until the next Movement, and spatial queries see positions as this step's Movement left them (or last step's, in phases 1 to 4).

B14's existing harness ("modules that spawn, emit and query in cycles; depth never exceeds one") stays, extended with rules that emit module events in every wave.

### 4.5 Fuel

Each handler call is charged to the module's per-step fuel (C3). Calls that equal vocabulary actions charge the action's work units (rules.md 9.1), so one table in `budgets.toml` prices both. A module's fuel is separate from the block budget, and its events count towards the cascade's firing cap only through the rules they trigger. The pass adds one interpreter entry per module per step at most. **To measure:** the cost of the module pass on the tier 3 profile in the Phase 0 module spike (P0-4).

## 5. What validation and Lumen read from a module

### 5.1 The event graph

The event graph in rules.md section 4.3 gains a node per module. Its incoming edges are the events it binds with `on`, its inputs and its contacts; its outgoing edges are every event it binds with `emit`, plus the stat, slot and state events its write access can raise. The validator treats every handler as able to raise every declared event, since it can't read the bytecode's data flow. Cycle detection, the depth check and the late-delivery warning in 4.2 all run over this graph.

Any path that leaves a module node and reaches a module node again, the same one or another, directly or through rules and transitions, crosses into the next step, because its events are raised in or after the pass (4.2). So does a path into a module that starts from a `becomes` rule. For each such path:

- the late-delivery warning names it;
- the depth check, which counts waves within one step, stops where it reaches the module node;
- cycle detection still follows it, so a loop that returns to a module across steps, a same-module self-loop included, is rejected.

### 5.2 Stats, population and lints

- **Who changes this stat** (H5): the edges are the ones lumen-composed.md section 3.3 defines, restated here so the two specs agree. A `change` need with sign `up` is a create edge and with sign `down` a destroy edge, each bounded by `most` per call; sign `"any"` makes the stat untracked. A `set` need is a create edge and a destroy edge, each bounded by the stat's `max - min`, like `set-stat`. A `move` need adds a conserving move edge in both directions between every pair of stats the module binds with `move`, for every owner each binding's scope allows; it adds no create or destroy edges. A goal that reads an untracked stat leaves the checkable subset, and Lumen reports it as Sampled.
- **Removal:** a `thing` need with `remove` access is a destroy edge on the bound template's supply, with no bound per call (lumen-composed.md section 3.3). A goal that counts that template keeps its supply node, and the trap checks see the edge.
- **Population** (rules.md 9.3): a `spawn` need is a source of its template, bounded by `limit`. A module triggered by an event involving that template counts as a possible multiplier, bounded by the same `limit`.
- **No reward behind random input** (rules.md 10.1): a module that declares `random` is a random node in the path lint, and its write needs are reward edges where they reach a reward. So a rule that spends coins and emits to a module with `random` that adds score is rejected by the same path lint as a rule built from blocks. C8's check inside the module (no reward call from an input-triggered handler) stays as the verifier's local check.
- **Text** said by a module (`says` keys) is extracted into the recipe's `text` table and counted by the text caps per band (rules.md 10.2).

### 5.3 Renames and edits

Bindings are `Ref` fields, so `rename` sweeps them, and the access table follows. A `remove` of a block that a binding points at is a validation error naming the module and the need; the fix is to rebind or remove the module. The `mechanic` request class may edit the module's source, params and bindings, the stats the module binds and the rules that emit its bound events (releases-and-turns.md 2.3).

### 5.4 Removal is always valid

Nothing in the recipe may depend on a module except two things, and both have a defined meaning without it:

- module behaviour entries, which return `none()` when the module is absent;
- events the module emits, which are ordinary recipe events in the `events` collection, and are simply never raised.

So deleting the entry, and nothing else, gives a recipe that validates. This is the ablation that probes (section 6) and Lumen's in-game ablation (C12) both use, and it's checked as a property: SCH tests remove every module from every corpus recipe and validate the result.

## 6. Probes

### 6.1 Where they live

Probes move out of the source and into the module's recipe entry, as data. Two reasons: a probe has to name things in the current game (the goose, a spawner, an anchor), which source may not do (section 2), and data with `Ref` fields is swept by renames and readable by Lumen, which can then mutate a threshold for its adequacy checks (C12). **Proposed (pending Naib).**

```ts
interface Probe {
    id: Id;                     // written by the model on the entry; generated as `probe` if left out
    says: Ref<"text">;          // what it shows, in words; checked as VisibleText
    setup?: Op[];               // restricted, 6.3; an opaque value, replaced whole
    tape: Macro[];              // section 7; written as text, stored as a tree; an opaque value
    expect: ProbeCond;          // 6.4; an opaque value
}
```

Probes carry no rank: each probe runs on its own and its result doesn't depend on the others, so they have no run-time order (things-and-players.md section 7.1). `setup`, `tape` and `expect` are opaque values there: an op replaces each one whole, and the `Ref` fields inside them are still swept by renames.

### 6.2 The runs

A probe runs on the recipe of the version being checked, with `setup` applied, in `review.wasm`. For each probe seed (**Proposed (pending Naib):** seeds 1 to 4):

1. **Run A, with the module.** The tape's macros are expanded step by step against this run (section 7.3), producing a concrete Tape v1 (kernel-contracts.md 4.4).
2. **Run B, without it.** The same recipe and setup with the module's entry removed (section 5.4), replaying run A's concrete tape. Run B never re-expands the macros, so both runs get identical inputs and differ only by the module.

**The tape header in run B.** Tape v1's header carries `sim_hash` (kernel-contracts.md 4.4), and run B's recipe has a different `simHash`, since the module entry is part of the simulation projection. Replay keeps its strict check: a header whose `sim_hash` doesn't match the loaded recipe is a load error. The probe runner doesn't relax it. It derives run B's tape from run A's by re-stamping the header, setting `sim_hash` to run B's `simHash` and clearing the optional `end` fields, and leaves `abi_version`, `seed`, `seat_capacity`, `steps` and every seat stream byte for byte unchanged. The runner checks that equality before run B starts. Only the probe runner and Lumen's in-game ablation (C12), which removes a module the same way, may re-stamp a tape, and the stored probe result keeps both headers so a replay of either run checks cleanly. **Proposed (pending Naib).**

The probe passes when `expect` is true on run A for every seed and false on run B for every seed. A probe true on both shows nothing about the module and is rejected, as eng 5.6's ablation rule says. A failing probe goes back to the model with both traces, at most twice, then the module is rejected (eng 5.6). If a closed-loop macro can't complete in run A (a `go` that times out), the probe reports a tape error, not a module verdict.

A run that reaches an outcome before its tape ends stops there, as any run does, and `expect` sees the shortened series. Other modules in the game stay in both runs; only the module under test is removed.

**When probes re-run.** When a version changes the module's source, params or bindings, or any block a binding points at. Otherwise the stored result stands, keyed by the version's simulation hash with the review build. Lumen's in-game ablation (C12) runs on every review regardless.

**Proposed (pending Naib):** at most 4 probes per module, and at most 60 seconds of simulated play (3,600 steps) per run. **To measure:** the wall time of a probe (2 runs × 4 seeds at these caps) on the server pool. releases-and-turns.md section 2.2 estimates 0.3 to 2 s per `probe` call; that's an estimate, and this cap sets the worst case it has to cover.

### 6.3 Setup

`setup` exists so a probe can isolate the module in a busy game: a goose that steals would otherwise interfere with a probe about where it waits. It's limited to `set` ops on two kinds of field, applied identically to both runs:

- a stat's `start`, `min` or `max`;
- a spawner's `count` or `limit`.

Any other op is a validation error. Setup can't touch rules, states, modules or the module's own params, so a probe can't switch off the part of the game it's meant to be tested in. Lumen's own property probes (C12) run with no setup at all.

### 6.4 Expectations

`expect` is a condition tree in the grammar of rules.md section 2, read with `self` bound to `game`, plus:

- **places** as numeric-query arguments, in the forms of section 7.1 (`frac(0.2, 0.2)`, `anchor:nest-spot`, `mark:a`), so `distance(goose, frac(0.2, 0.2))` is a number in world units;
- three **time forms**: `at(<time>, <cond>)`, `always(<from>, <to>, <cond>)` and `sometime(<from>, <to>, <cond>)`, where a time is seconds from the start of the run (`12s`) or `end`, the last step the run reached.

Like any condition, `expect` is stored as a tree and printed back as canonical text. It reads observed state only.

## 7. The tape macro grammar

A probe's tape, and a module's declared `moves` (C9), are written as short macro scripts. A probe's tape is recipe data on the module entry: the schema parses it into a stored list of macro nodes, whose places and targets are `Ref` and selector fields, and the text is never stored, as for conditions (rules.md 2.2). Declared moves live in the module's source instead (7.2), and the compiler parses them into the same macro nodes; the `module` op replaces them with the source, and no recipe path reaches them (things-and-players.md 7.1).

### 7.1 Grammar

```
script    = line { NEWLINE line } ;
line      = [ seat ": " ] step { "; " step } ;
seat      = "p" digit ;                                  (a seat the recipe declares; default p1)
step      = wait | hold | tap | stick | point | go | circle | mark | repeat | call ;
wait      = "wait " ( duration | "until " cond [ " max " duration ] ) ;
hold      = "hold " action " " duration ;
tap       = "tap " action ;
stick     = "stick " dir [ " " fraction ] " " duration ;
point     = "point " place [ " press" ] ;
go        = "go " place [ " within " length ] [ " max " duration ] ;
circle    = "circle " place " radius " length " for " duration ;
mark      = "mark " name ;
repeat    = "repeat " int " { " step { "; " step } " }" ;
call      = "move " name ;                               (a move the module declares)
place     = "frac(" num ", " num [ ", " num ] ")"        (fractions of the space's bounds, in its plane)
          | "pos(" num ", " num ", " num ")"             (world units)
          | "anchor:" name | "mark:" name
          | target ;                                     (a selector returning at most one instance)
dir       = "up" | "down" | "left" | "right" | "up-left" | "up-right" | "down-left" | "down-right" ;
duration  = number ( "s" | " steps" ) ;
length    = number ;                                     (world units)
fraction  = number ;                                     (0 to 1, of full stick)
action    = an action name from the seat's control scheme, such as jump, throw or stir ;
cond      = rules.md section 2.2's cond ;
```

Lexical rules are rules.md's: names follow the id grammar, a binary minus has spaces, and named arguments have a space after the colon.

### 7.2 Meaning

- **Seats run in parallel, steps in sequence.** Each seat's lines are concatenated in order and start at step 0. A seat with no line holds a neutral Pad. Seats are the recipe's starting seats; a probe has no joins or leaves.
- **`wait`, `hold`, `tap` and `stick` are open-loop:** they write fixed Pad values for a fixed time. `tap` is one step. `stick` directions are screen directions for a camera-fixed seat and camera-relative for a camera-relative seat (kernel-contracts.md section 5).
- **`go`, `circle`, `point` on a target, and `wait until` are closed-loop:** they read the run's state each step and write the Pad. `go` steers the seat's hero along the kernel's path query for its space and mode (the route `path-length` measures), and ends when the hero is within `within` (default 0.5 units) or after `max` (default 10 s), which is a tape error. `circle` steers towards a point moving round the circle at the hero's walking speed. For `cursor` and `place` schemes, `go` and `point` move the pointer instead.
- **`mark`** records the seat's hero position as a named place, usable later in the tape and in `expect`.
- **Places in `frac`** are fractions of the space's bounds in its movement plane (x and y for a side view, x and z for top-down, kernel-contracts.md 1.2), so a probe still makes sense when the layout is re-resolved with another seed.
- **`move <name>`** expands a move the module declares. Declared moves may only use open-loop steps, so they never name a recipe id and can live in source.

**Proposed (pending Naib):** a tape expands to at most 3,600 steps per seat, the same cap as a probe run.

### 7.3 Expansion

Closed-loop macros are expanded once, during run A, into Pad records; the result is an ordinary Tape v1 with one stream per seat. That concrete tape, with its header re-stamped as section 6.2 describes, is what run B replays, what's stored with the probe result, and what `trace` and the determinism matrix use. A tape and a seed give the same Pad records on every device, because the expander only reads simulation state, which is deterministic.

## 8. The goose's lie-in-wait module, rewritten

The request, from walkthrough-goose.md section 9.4: "the goose should remember where I usually go and wait there". Nothing in the vocabulary keeps a running average of where the hero has been, so this is still a module.

### 8.1 What was wrong

- **It steered a behaviour that wasn't running.** It called `ctx.behaviour.target(self, "seek", …)` while the goose was in `wander`, but `wander` lists only the `wander` behaviour. `seek` runs in `sneak`. So the module changed nothing in play, and an honest ablation would have shown that.
- **It wrote a behaviour's target,** which isn't in the write vocabulary and has no defined meaning when two behaviours share an atom.
- **It read a state machine by string names** (`"goose-mind"`, `"wander"`) that no rename would update.
- **`ctx.find("hero")`** names a tag the game no longer has (things-and-players.md 4.1 reserves `hero`), and is ambiguous with two seats.
- **It ran at once.** On the first step the remembered spot was the hedgehog itself, so the goose would head straight for the hero before it had learned anything.
- **Its probe ran in a library scene with no goose,** used an undefined macro (`circle top-left 300`) and pixel coordinates.

### 8.2 The source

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

`spot` is an exponential average of the quarry's position with a time constant of `memory` seconds. `samples` saturates (the `int` type, build-plan.md 3.5), so the warm-up check stays correct in a long round. Until `memory` seconds have passed the module returns `none()`, and the goose wanders as before. After that it walks to the spot and holds within `near` units of it. Lengths are world units (kernel-contracts.md 1.1), so `near: 1` is one tile.

### 8.3 What the model adds to the recipe

The module entry, then two ops on existing blocks:

```json
[
  { "op": "add", "path": ["modules"], "value": {
      "id": "lie-in-wait", "source": "<hash>", "on": { "kind": "thing", "thing": "goose" },
      "params": [ { "id": "memory", "value": 6 }, { "id": "near", "value": 1 } ],
      "bind": [ { "id": "quarry",
                  "sel": { "sel": "query", "query": "nearest",
                           "among": { "sel": "hero" }, "from": { "sel": "self" } } } ],
      "probes": [ { "id": "waits-where-you-go", "says": "probe-lie-in-wait",
                    "setup": [ { "op": "set", "path": ["spawners", { "id": "apples" }, "count"],
                                 "value": 0 } ],
                    "tape": "circle frac(0.2, 0.2) radius 1.5 for 20s\ngo frac(0.8, 0.8); wait 3s",
                    "expect": "at(20s, distance(goose, frac(0.2, 0.2)) < 2) && at(22s, distance(goose, frac(0.2, 0.2)) < distance(goose, frac(0.8, 0.8))) && always(0s, end, in-state(goose, goose-mind, wander))" } ] } },

  { "op": "add", "path": ["states", { "id": "goose-mind" }, "states", { "id": "wander" }, "behaviours"],
    "after": null, "value": { "module": "lie-in-wait", "speed": 0.6 } },

  { "op": "set", "path": ["things", { "id": "goose" }, "combine"], "value": "first" }
]
```

The tape and expectation are shown in text form, as the model writes them; the schema stores their trees. The text `probe-lie-in-wait` ("The goose goes to where you've been, and waits there") goes into the `text` table.

What each part does:

- **The binding** is `nearest(hero, from: self)`. In the solo game `hero` is the one hedgehog; with two seats it's the nearer hedgehog, which is the fix things-and-players.md 4.4 gives for behaviour targets. The source didn't change for that.
- **The behaviour entry** goes first in `wander`'s list, ahead of the `wander` atom. With `combine: "first"`, the module steers once it's warmed up, and `wander` takes over whenever the module returns `none()`. The States block alone decides when the module steers: it doesn't run in `sneak`, `flee` or `dazed`, so the module never reads the machine and never has to know its state names. The goose's other states each list one behaviour, so `combine: "first"` changes nothing there.
- **The probe** removes the apples so the goose stays in `wander` (with no apples the `sneak` transition can't fire), has the hedgehog circle one corner for 20 seconds, then walk to the opposite corner and wait there. With the module, the goose should be near the first corner at 20 s, and still closer to it than to the opposite corner at 22 s. With `memory` at 6, the spot moves at most `1 - e^(-t/6)` of the way towards the hedgehog in the `t` seconds since it left: about 28 percent at 2 s, against the halfway point at about 4.2 s (`6 ln 2`). The goose trails the spot, so at 22 s it is clearly on the first corner's side. A check at the end of the walk would be borderline, because the walk plus a short wait takes about as long as the spot needs to pass halfway. The `wait 3s` after `go` makes every run last at least 23 s, so the 22 s check always falls inside it. Without the module the goose only wanders, so the first part fails on every seed unless the wander happens to end at that corner; if it does on one seed, the probe is rejected and the model tightens it. The threshold of 2 units and the timings are the model's choices for this garden; the `probe` tool lets it check them against the real layout before saving. The last clause checks that the setup did what it was for.

The probe shows that the goose goes to where the hedgehog has been and stays there. It doesn't on its own show that "usually" is measured over `memory` seconds; that's what Lumen's property probe on a labelled parameter checks (C12: moving `memory` from 6 to 12 should leave the goose closer to the first corner at the end).

### 8.4 How it runs in one step

- Phase 3: `goose-mind` is in `wander`.
- Phase 4: `onStep` runs for the goose, reads the nearest hedgehog's position and updates `spot`. Then the goose's behaviours run: the module entry calls `onSteer`, which returns `towards(spot)` at 0.6 of the goose's speed, so `combine: "first"` takes it and the `wander` atom isn't used.
- Phase 5: `free2d` moves the goose by that desired velocity, sliding along walls, exactly as for any behaviour.
- Phases 6 to 8: the module has no `on` events and no `onContact`, so it has nothing to do in the cascade.

The module raises no events and writes no stats, slots or states. Its access table is two position reads, and its only effect is a steering output that the kernel combines like any behaviour's. So collision, the steal and catch rules, and Lumen's facts about speeds work as before. Lumen reports the game as Sampled where the goose's route matters, because the module's steering isn't a fact it can compute.

### 8.5 The card, and a follow-up

The params become card lines: "The goose remembers where you go for **6** seconds" and "It waits **close** to that spot". "Make it remember longer" is a `set` on `params/memory`, with no new code, and re-runs the probe because a param changed.

A follow-up shows the event path. "When I catch the goose it should forget where I go" is a change to the module, through the `mechanic` class:

- The source gains `forget: need.event({ dir: "on" })` and a handler, `onEvent(ctx, self, events) { self.state.samples = 0; }`.
- The entry gains a binding, `{ "id": "forget", "event": "caught" }`.

The existing `catch` rule already emits `caught` with `self` set to the goose (rules.md 12), so no rule changes. In the step of a catch: the cascade runs `catch`, which queues `caught`; the goose's machine takes it and enters `dazed`; then the module pass calls `onEvent` once for the goose, which resets `samples`. The goose wanders again after `dazed`, and only starts waiting once it has relearned for `memory` seconds. No rule called the module, and the module ran at its fixed point in the step.

## 9. A module that uses stats, slots and events

"A cauldron where you drop in ingredients, and when you stir it you get more points the more different colours you used." Counting distinct tags among a slot's contents is a loop with a small set, which no condition atom expresses, so it's a module. The pot is a named thing with a `pot` slot; dropping things in is ordinary `put-in-slot` rules.

```ts
import { mechanic, param, list, need } from "@wishbox/mechanics";

export default mechanic({
    name: "rainbow-brew",
    about: "Stirring the pot scores more for more different colours",
    attach: "instance",
    params: {
        per: param.stops([1, 2, 3], 2, "Points for each different colour"),
    },
    needs: {
        pot: need.slot({ access: ["read", "consume"] }),
        colours: need.tags({ most: 8 }),
        score: need.stat({ owner: "player", access: ["change"], sign: "up", most: 24 }),
        stir: need.event({ dir: "on" }),
        brewed: need.event({ dir: "emit", payload: { colours: "int" } }),
    },
    state: { seen: list.bool(8) },
    reads: [],
    inputs: [],
    moves: {},
    random: [],
    says: {},

    onEvent(ctx, self, events) {
        for (const e of events) {
            for (let i = 0; i < 8; i++) self.state.seen[i] = false;
            let n = 0;
            for (const item of ctx.slot.items(self, self.needs.pot)) {
                const c = ctx.tag.indexIn(item, self.needs.colours);
                if (c >= 0 && self.state.seen[c] === false) { self.state.seen[c] = true; n = n + 1; }
            }
            if (n === 0) continue;
            ctx.stat.change(self.needs.score, e.instigator, n * self.params.per);
            ctx.slot.consume(self, self.needs.pot);
            ctx.emit(self.needs.brewed, { colours: n });
        }
    },
});
```

The recipe side:

```json
{ "id": "rainbow-brew", "on": { "kind": "thing", "thing": "pot" },
  "params": [ { "id": "per", "value": 2 } ],
  "bind": [ { "id": "pot", "slots": "pot", "scope": { "sel": "self" } },
            { "id": "colours", "tags": [ "blue", "gold", "green", "red" ] },
            { "id": "score", "stat": "score", "scope": { "sel": "instigator" } },
            { "id": "stir", "event": "stir" },
            { "id": "brewed", "event": "brewed" } ] }
```

```json
{ "id": "stir-pot", "when": { "event": "input", "action": "stir" },
  "do": [ { "act": "emit", "event": "stir", "self": { "sel": "thing", "thing": "pot" } } ] }

{ "id": "show-brew", "when": { "event": "brewed" },
  "do": [ { "act": "play-effect", "fx": "bubbles" }, { "act": "say", "text": "brew-done" } ] }
```

Its access table is the one in section 3.3. In one step: the stir input is in wave 0, `stir-pot` emits `stir` with the pot as `self`, the cascade goes quiet, and the module pass calls `onEvent` for the pot. It counts colours, adds to the instigator's score (the player who stirred, by things-and-players.md 4.2), consumes the pot's contents and emits `brewed`. The call passes no `parties`, so `brewed` has the pot as `self` and no `other` (3.1), and its instigator is the stirring player, carried over from `stir`. The resumed cascade runs `show-brew`, along with any rule on `stat-changed` for `score` and `removed` for the ingredients.

What validation sees: a path from `input` through the module to a score increase, with no random node, so the lint in rules.md 10.1 has nothing to reject. If the model later added `random` to the module (for "sometimes it makes a bonus"), the same path would be input, random node, reward, and it would be rejected like the block-built slot machine. `most: 24` (8 colours at the top stop of 3) and `sign: "up"` let Lumen keep `score` in its checkable subset: it knows the stat only rises, and by at most 24 per stir.

The validator can't check `most: 24` against the params, because it can't read that the amount is `n * per` (5.1). Two things hold it instead. At run time, the API faults on any call above 24 (3.1), which is a B1 fault in play. At admission, the stress suite of build-plan C5 runs the game with every param at its extremes and random kid input, and any fault rejects the version. So if a later op raises `per`'s top stop to 4 without raising `most`, a stir of seven or more colours would exceed 24. In this game, which binds four colours, it can't: the most is 16, nothing faults, and the declared bound is loose but true. In a game that binds seven or more, the stress suite rejects the version when one of its runs stirs a pot holding that many. That isn't guaranteed on every run, since it depends on what the random input puts in the pot, so the run-time fault stays the guarantee and the stress suite is the early check. The model's fix is to raise `most` with the stop, which the `mechanic` class allows in the same turn.

The `score` binding's scope is `instigator`, and validation checks that it always resolves (3.2): `stir` is emitted only by `stir-pot`, whose `input` event always has the stirring seat as its instigator. If the model later added a timer rule that also emits `stir`, that path would reach `onEvent` with no instigator, and validation would reject the binding and suggest `each-player` or a rule change.

## 10. Changes needed elsewhere

Status 2026-12-24: the items below have been applied in the files they name. The list stays as the record of what this spec asked for.

These are edits to files this spec doesn't own:

- **build-plan.md section 3.5:**
  - The header loses `writes` and gains `needs` (3.1); `attach` becomes `"instance" | "game"`, with the owner in the recipe entry's `on` (2).
  - The Handlers row becomes section 4.1: `onStep`, `onSteer`, `onInput`, `onContact` and `onEvent`, with `onLate` dropped (proposed).
  - The Reads and writes row becomes needs, bindings and scopes (3.2), with the access table (3.3).
  - The Probes row points to section 6: probes are recipe data on the module entry, run on the current game with and without the module, with tapes in the grammar of section 7.
  - The example module's `attach: { tag: "cloud" }` moves to the entry's `on`; its probe moves to the entry and uses a tape macro and a current-game run.
  - The `modules` top-level collection in section 3.1 gets the `ModuleEntry` shape (2).
- **build-plan.md B14:** restated as section 4.4. **C2:** write scope is the binding's scope selector (3.2). **C7:** each handler is called at most once per step, including the module pass. **C9:** `moves` are open-loop macros in the grammar of section 7. **C10:** params and bindings carry over by id and kind. **C12:** Lumen's property probes and mutation adequacy run through the probe runner in section 6.
- **engine-flexibility.md section 5.6:** "used as a rule's action" goes; a module is attached to an owner kind, can be a behaviour entry, and is reached from rules only through events it binds. Section 5.5 item 3 can say "through the same stats, slots, states, events and movement commands as rules, declared as needs".
- **spec/rules.md:** section 4.1's table gains the module handlers of section 4.1 here; section 4.2's custom (`emit`) row adds that a module's emit takes the handled instance (or `game`) as `self` and no `other` unless it passes `parties` (3.1 here); section 4.3 says the module pass counts as one wave and sits between the cascade and the `becomes` wave, and that events raised in or after the pass reach modules only in the next step's pass; section 4.3's event graph includes module nodes and their cross-step paths as in section 5.1 here; section 5 says the module pass follows the tombstone rules as a later wave, with `removed` delivered to a removed instance's modules (4.2 here); section 6 says a behaviour entry may be a module, which is read-only and returns a velocity only, with facing following it and no aim (4.3 here); section 10.1 treats a module with `random` as a random node and its write needs as reward edges.
- **spec/kernel-contracts.md section 4.4:** state that replay rejects a tape whose `sim_hash` doesn't match the loaded recipe, and that the probe runner and Lumen's in-game ablation derive the ablated run's tape by re-stamping `sim_hash` and clearing `end`, with seat streams unchanged (6.2 here).
- **spec/things-and-players.md:** section 7.1 lists `modules` as an ordered collection, and module params, bindings and probes as keyed collections; section 7.4 adds `Ref<"module">`; section 7.6's reachability test covers module entries, and removes each module and validates the rest (5.4 here).
- **spec/releases-and-turns.md section 2.2:** the `probe(module, test)` tool runs the probe runner of section 6 here, and returns both traces on a failure.
- **walkthrough-goose.md section 9.4:** replace the module, the probe and the paragraph after it with section 8 here.
- **Registry:** `ctx.steer`, `ctx.select`, `ctx.stat`, `ctx.slot`, `ctx.machine`, `ctx.thing`, `ctx.tag`, `ctx.anchor` and `ctx.emit` are API registry entries in `crates/script`, each mapped to the vocabulary action it equals, so the compiler, the verifier and the cost table can't disagree.

## 11. Open decisions

All Proposed (pending Naib):

1. `onLate` is dropped from the handler list (4.1).
2. One module pass per step, between the cascade and the `becomes` wave; module events raised in or after it, including by the pass itself, wait for the next step's pass, with a validation warning, and no module sees an event raised in the same pass (4.2, 5.1). Any loop that returns to a module across steps, a same-module self-loop included, is rejected as a cycle.
3. The module pass counts as one wave against the cascade's depth cap (4.2).
4. Probes are recipe data on the module entry, not part of the source (6.1).
5. Probe seeds 1 to 4; a probe passes when `expect` holds on every seed with the module and fails on every seed without it (6.2).
6. At most 4 probes per module and 60 seconds (3,600 steps) per run and per tape (6.2, 7.2).
7. Probe `setup` is limited to `set` ops on stat starts and bounds and on spawner counts and limits (6.3).
8. Closed-loop macros expand once, in the run with the module, and the run without it replays that concrete tape (7.3).
9. `go` defaults: within 0.5 units, at most 10 seconds, and a timeout is a tape error rather than a module failure (7.2).
10. Write scopes are limited to the selector forms listed in 3.2.
11. A `change` need's `sign` defaults to `"any"`, which puts the stat outside Lumen's checkable subset until the module declares a sign (3.1).
12. Every event a module raises is `skill: false` (3.1).
13. A module's emit has the handled instance (or `game`) as `self` and no `other` by default; `ctx.emit` may set either through `parties`, limited to handles the handler holds, with `other` always an instance (3.1).
14. A `set` need is read like `set-stat`: a create edge and a destroy edge, each bounded by the stat's `max - min`, so a stat with both bounds stays trackable; `sign` and `most` are allowed on `change` only (3.1, 5.2). A `move` need adds move edges both ways between every pair of its stats, for every owner in scope, as lumen-composed.md 3.3 sets out.
15. The module pass follows rules.md 5 as a later wave: events naming a tombstone are dropped except `removed`, which is delivered with the tombstone as `self`, and `onEvent` may read but not write it (4.2).
16. A module behaviour entry returns a velocity only; its facing follows the velocity (kept on `hold()`) and it has no aim (4.3).
17. Replay keeps a strict `sim_hash` check, and the probe runner and Lumen's in-game ablation re-stamp the header of the ablated run's tape instead of skipping the check (6.2).
18. A module write whose owner resolves to nobody does nothing and isn't a fault, like an action with an empty target; validation rejects a write need whose `owner`, `team-of(owner)` or `instigator` scope can be empty in any handler context, as it rejects a missing `of` in a rule (3.1, 3.2).
19. A `change` need's `most` is held by the run-time fault and by the C5 stress suite at param extremes, not by a static check against params (section 9).

To measure:

- The cost of the module pass on the tier 3 profile, in the Phase 0 module spike (4.5).
- The wall time of a probe at the caps in 6.2 on the server pool, against releases-and-turns.md's estimate of 0.3 to 2 s per call.
- How often the model's first probe passes ablation, and how often it needs `setup`. The blocks spike (P0-8) doesn't measure this: it runs no server review and no ablation, and runs probes only if P0-4's compiler is ready (releases-and-turns.md 7.1 and 7.2). It's first measured with MEC-4's probe runner, on the module prompts of the model evals (build-plan.md section 6.6).
- The cost of in-game ablation per version (each module removed in turn and its re-stamped tapes replayed on the review seeds, 6.2 and C12), which adds one replay per module per seed to the server review. It's first measured when MEC-4's in-game ablation runs in the server review (C12), and charged to the review budget; the blocks spike has no server review, so it doesn't measure it.
