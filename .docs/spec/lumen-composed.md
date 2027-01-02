# Lumen for composed games

Status: proposed spec, written 2026-12-24 to resolve finding H5 of [plan-review-2026-12-24.md](../plan-review-2026-12-24.md). Nothing here is built. It says what Lumen can prove about a game written in the eleven generic blocks, how it works out a game's goals and traps without a checker per game family, what it can only sample, and how much work that is.

What is settled comes from Naib's decisions of 2026-12-24 ([engine-flexibility.md](../engine-flexibility.md) sections 5 and 13): every game family is in scope, games are composed from generic blocks over a registered vocabulary, and there are no genre-specific fields, which means no genre-specific checkers either. Everything else here is a proposal. Product choices are marked **Proposed (pending Naib)** and repeated in the open decisions at the end. No number in this page is a measurement; the effort figures in section 10 are estimates, and the thresholds are design targets.

This spec builds on [rules.md](rules.md) (finding H2) and [things-and-players.md](things-and-players.md) (findings H3 and M2) and uses their names unchanged: the condition tree and its text form (rules.md sections 2.1 and 2.2), the cascade and `becomes` (rules.md sections 4.3 and 4.4), outcome claims and their resolution (rules.md section 4.5), the conserving `move-stat` (rules.md section 12), the event graph and the population graph (rules.md sections 4.3 and 9.3), stat owner kinds and stat references (things-and-players.md section 3), selectors (things-and-players.md section 4.1), sides and the outcome model (things-and-players.md section 6), and instance names in reports (things-and-players.md section 2.2). Seats, per-seat tapes and review configs come from [kernel-contracts.md](kernel-contracts.md) sections 4.4 and 4.5. The claim enum and card wording are build-plan.md section 3.6, and the existing Lumen rows are build-plan.md D1 to D16 (section 2.1, group D). A bare D number in this page means one of those rows; the plan's own decisions in build-plan.md section 1.2, which reuse the numbers D1 to D14, are always named as such. Module needs come from [modules-and-blocks.md](modules-and-blocks.md) section 3.

## Contents

1. Summary
2. Why per-atom facts and hand checks don't carry over
3. The effect graph
4. The checkable subset
5. Deriving goals, sub-goals and traps
6. What falls to Sampled
7. Fact providers, recognised by pattern
8. Parity with the twenty demos
9. Games with several seats
10. The Lumen lane, re-estimated
11. The goose game, fixed, and the new test cases
12. Changes needed elsewhere
13. Open decisions

---

## 1. Summary

- **Finishability is a property of the whole rule graph**, so Lumen derives goals and traps from that graph instead of reading them off goal names or presets.
- **The effect graph** records, for every stat and every template's instances, which rules, transitions, schedule rows, spawners, clocks and modules can change it, in which direction and by how much. It is built once per version from the parsed recipe, beside the event graph and the population graph rules.md already needs.
- **The checkable subset** is the part of a game where every write to the quantities a goal reads has a known sign and bound, and the goal is a threshold that a larger supply can never make false. Inside it, Lumen can compute an upper bound on what's still reachable, so it can refute impossible goals and find traps statically.
- **A trap** is a state where no win is reachable any more and the game won't end soon. In the goose game it's "apples held, plus apples carried by the goose, plus apples still on the ground, is under 10" while time is left.
- **Outside the subset**, the claim is Sampled, or Proved only where the search finds a winning tape on every served seed. Negative claims (Refuted, and a static no-trap) need the subset.
- **Fact providers** are registry entries matched by the shape of the blocks, never by a preset's name, so a preset copied and edited, and the same mechanic written from scratch, get the same facts.
- **Parity** with each demo means "the same claim class or better, and the same bot outcome", which needs no checker per demo.
- **Several seats** add per-seat finishability, a static symmetry check, sampled win shares over swapped seats, and checks for idle and leaving seats.
- **The Lumen lane** grows from 43 to about 119 working days (estimate), about 84 of them before the first wave of families opens.

## 2. Why per-atom facts and hand checks don't carry over

engine-flexibility.md section 9 proposed that each atom and block type would declare what Lumen can compute about it, and before this spec its section 12, item 6, asked each demo to reach "the same verdict" as its hand-written check. Two things break that.

**Facts about one atom don't compose into facts about a game.** The goose walkthrough (walkthrough-goose.md section 7) derives two facts by hand, and both are wrong:

- "The hedgehog's speed (220) is higher than the goose's flee speed (170), so a fleeing goose can always be caught on open ground." Those are the walkthrough's first-draft numbers in pixels a second; in world units they are 4.5 and 3.5 (kernel-contracts.md section 1.4), and the argument is the same. Speeds alone say nothing about walls, bushes or the `flee` behaviour's pull towards the nest. A goose that reaches the nest in two seconds is never caught, whatever the speeds. The comparison is a useful hint for the planner and the fix search, and it can't support a claim in either direction.
- "There are 12 apples and the target is 10, so at most 2 can be lost to the nest." Nothing limits how many apples the goose can stash. Once 3 are in the nest, 9 are left against a target of 10, the game can't be won, and the kid waits out the 90-second timer. That is the trap the no-trap finding (build-plan D1) exists for, and the walkthrough reports a clean pass.

Neither fact belongs to an atom. The margin depends on `pick`, `steal`, `catch` and `stash` together, and on the nest having no rule that gives apples back.

**Hand checks are written per game.** The prototypes key their checks by goal and mode (`registerCheck("collect-all", "swim", ...)` in the 3D spike's `core.js`) or write one `lumen(seed)` per game. Before this spec, build-plan D4 keyed checkers to four goal names (`reach`, `collect`, `catch`, `solve`). Under the generic blocks there are no goal names, and a checker per family is the kind of special case Naib's rule forbids. So parity has to be stated as something every game can be measured against (section 8), and checks have to come from the blocks (sections 5 and 7).

## 3. The effect graph

The effect graph is built by `schema.wasm` from the parsed recipe, in the same pass that builds the event graph (rules.md section 4.3) and the population graph (rules.md section 9.3). It's one graph with three kinds of edge, and the three uses read different edges of it. **Proposed (pending Naib):** build it in `crates/schema` and store it as derived data keyed by the version's `simHash`, so the validator, Lumen and the fix search read the same graph.

### 3.1 Nodes

| Node | One per | Value at a state |
|---|---|---|
| **Stock** | stat and owner (a row of the stats table, things-and-players.md section 10) | the stat's current value |
| **Supply** | template | live instances, plus the most that can still be spawned (section 3.3) |
| **Slot stock** | Slots block, owner and item template (one per holder template for `"many"` holders) | how many items of that template the owner's container holds; its `max` is the container's capacity |
| **Source** | the outside world | creates stock: `change-stat` with a positive `by`, `perSecond` above 0, `set-stat` |
| **Drain** | the outside world | destroys stock: `change-stat` with a negative `by`, `perSecond` below 0, clamping at `min` or `max` |

Slot stocks are decided (Naib, 2026-12-25) with spec/slots-and-graphs.md section 9.1, which also gives their edges below. Graph state isn't a stock; it's read through node goals and the `graph-ends` provider (section 7.2).

Stocks are per owner, so `apples` has one node per seat and `carrying` one per goose instance. For templates with `count: "many"` the graph keeps one stock node per template and stat, standing for every instance, and sums them where a quantity reads a set.

### 3.2 Edges

Every edge comes from one action, one stat clock or one module write, and carries what that writer does:

| Edge | From the recipe | Label |
|---|---|---|
| **Move** | `move-stat` from stock A to stock B; a module's `move` stat needs (section 3.3) | conserving; the amount is `by`, or `"all"` |
| **Harvest** | a rule whose action list removes an instance of template T (`remove other`, `remove self`) and adds `k` to stock S, under the same trigger and condition | yield `k` per instance |
| **Create** | `change-stat` with `by > 0`, a stat with `perSecond > 0`, `set-stat`; a module's `change` need with sign `up`, or `set` need | the amount per firing, and the rate if it's a clock |
| **Destroy** | `change-stat` with `by < 0`, `perSecond < 0`, `set-stat`, `remove` with no harvest; a module's `change` need with sign `down`, `set` need, or `remove` thing need | the amount per firing |
| **Spawn** | a spawner, a schedule row or a `spawn` action making template T; a module's `spawn` thing need | the limit, the rate or the row count (rules.md section 9.3); the need's `limit` |
| **Slot edges** | `put-in-slot` and `take-from-slot` (a conserving move between a template's loose supply and a slot stock), `move-to-slot` and `swap-slots` (moves between slot stocks), `combine` (a destroy on one `a` and one `b` stock and a create on the `makes` stock), `spawn` with `into` (a spawn into the slot stock), `remove` of a held item (a destroy); a module's `need.slot` access maps to the same edges | as slots-and-graphs.md section 9.1 gives them |

Each edge keeps a reference to the rule, transition, row or module need it came from, and its guard (the rule's trigger and `if`). The analysis in section 5 treats every guard as possibly true. That over-approximates what can happen, which is the safe direction for an upper bound. A module's handlers are guarded by nothing the graph can read, so their edges are always possibly true.

### 3.3 What each writer declares

The graph can only be built if every writer says what it writes. Actions and modules say it in the same terms, so the graph treats a module write exactly like the action it equals (modules-and-blocks.md section 3.1).

**Action atoms.** Each action atom's entry in the vocabulary registry (engine-flexibility.md section 12, item 2) gains an `effects` field. It uses the access and sign names of a module's stat need:

```ts
interface ActionEffects {
    stats?: {
        param: string;                    // the parameter that names the stat: "stat", "from", "to"
        access: "change" | "set" | "move";
        sign?: "up" | "down" | "any";     // for "change"; defaults to "any"
        most: { param: string } | { literal: number } | "all" | "unbounded";   // per firing
    }[];
    removes?: string;                     // the parameter naming what it removes
    spawns?: string;                      // the parameter naming what it makes
    slots?: {
        param: string;                    // the parameter that names the Slots block
        access: "put" | "take" | "move" | "consume" | "combine";
    }[];
    graph?: { param: string; access: "go" | "unlock" };   // the parameter that names the graph
}
```

`slots` and `graph` let the effect graph and the `graph-ends` provider find every writer of slot and graph state from the registry, never from atom names. Decided (Naib, 2026-12-25), spec/slots-and-graphs.md section 9.1.

- `change-stat` has sign `up` or `down` when its `by` is a literal or a number field with a one-signed `Range`, and `any` when `by` is an expression whose sign the validator can't fix. A `by` that reads an event field or another stat is `any` with `most: "unbounded"`.
- `move-stat` is `move`, and conserves stock (rules.md section 12).
- `set-stat` is `set`, whether its `to` is a literal or a `Num` expression (rules.md section 2.1): the value written is clamped into `[min, max]`, so either way it creates or destroys up to the stat's `max - min`, and it's both a create and a destroy edge. Unlike `by` on `change-stat`, an expression in `to` that reads another stat or an event field doesn't make the stat untracked on its own; only a missing `min` or `max` does. The bound needs both ends. A stat with no `max` gives an unbounded create edge (and one with no `min` an unbounded destroy edge), so the stat is untracked and a goal that reads it is outside the checkable subset (section 4.1). This is the rule modules-and-blocks.md section 3.1 gives for a `set` need, and the subset classifier (LUM-11) applies it to both. In the goose game, `kept` has `min: 0` and no `max`, so a `set-stat` or `set` need on it would make it untracked. Only `stash` writes it, with `move-stat`, and no goal reads it, so the goose's goals stay in the subset.
- Behaviours write no stats (rules.md section 6), and conditions never write (rules.md section 2.1), so neither needs `effects`.

**Modules.** A module's header declares `needs`, and the recipe binds each one to a block id (modules-and-blocks.md sections 3.1 and 3.2). The effect graph reads the joined access table (modules-and-blocks.md section 3.3):

- A `change` need carries `sign` (`up`, `down` or `any`, default `any`) and `most`, the most per call. The module API enforces both and faults on a call outside them, so Lumen can rely on them. Sign `up` is a create edge and `down` a destroy edge, each with `most` per call. Sign `any` makes the bound stat untracked (section 4).
- A `set` need is a create and a destroy edge, bounded by the stat's `max - min`, like `set-stat`. On a stat with no `max` the create edge is unbounded and the stat is untracked, as above.
- A `move` need is a move edge. The graph can't read which way the bytecode moves stock, so a module with `move` access on several stats gets a move edge in both directions between every pair of those stats, for every owner its scope allows. That's an over-approximation, and it's the safe direction: the static trap check in section 5.4 depends on seeing every move out of a contributing stock. `move` needs add no create or destroy edges. modules-and-blocks.md sections 3.1 and 5.2 state the same rule.
- A `remove` thing need is a destroy edge on that template's supply. A `spawn` need is a spawn edge; its `limit` caps the instances the module holds at once, not how many it makes in a round, so for the potential it's an unbounded spawn unless the template's total is bounded some other way. A module that removes an instance and raises a stat in the same handler is a destroy edge plus a create edge, never a harvest, because the graph can't see that the two calls are paired.

**Module writes and negative claims.** A module that writes a stat a goal reads doesn't turn negative claims off by itself. Its write enters the graph through its need, exactly as the equal action would, and the stat stays tracked when the need is `change` with a sign other than `any`, `set` on a stat with both `min` and `max`, or `move`. A `change` need with sign `any`, or a `set` need on a stat with no `max`, makes the stat untracked, and that goal falls to Sampled (section 6). What turns negative claims off for the whole game is a module whose scope can include a player's hero or a gate (build-plan C2), because the reachability over-approximation (LUM-2) can't see those writes. **Proposed (pending Naib):** this is the rule both specs use. modules-and-blocks.md section 3.2 has been edited to match: it no longer lists "a stat a goal reads" among the scopes that turn negative claims off, and says a goal-stat write is tracked or untracked by its need, so the two specs now agree.

Take the module in modules-and-blocks.md section 9: it changes `score` with sign `up`, at most 24 per call, scoped to `instigator`, so it's a create edge into every player's `score`. With a goal `score >= c`, the goal is in the subset and Refuted is available in principle. The handler runs on every `stir`, and the graph doesn't tie those to a bounded supply, so the potential is unbounded: Lumen never refutes the goal and finds no supply trap through `score`, which is the sound answer. A `down` need on the same stat would be a lowering edge, so the no-trap result would come from the search (section 5.4).

A spawn's bound is the spawner's `count` (the total it makes), its `limit` (the most of its instances live at once, things-and-players.md section 8.4) for the live supply, the number of schedule rows, or the population analysis's limit. A spawn with no bound makes its template's supply unbounded, which rules.md section 9.3 already reports. A spawner with a known rate and no `count` is bounded by its rate over the round (section 5.3).

## 4. The checkable subset

The subset is defined per goal, not per game. One game can have a goal inside it and another outside, and the composite verdict is the weakest part, as build-plan D4 already says.

### 4.1 Tracked quantities

A **quantity** is what a goal's condition reads: a stat read, a `count` of a selector, an aggregate over either, or a clock fact (`schedule-done`, a game stat with a `perSecond`).

A quantity is **tracked** when every edge into or out of its stock or supply nodes in the effect graph has a known sign and a known bound. In practice:

- every action that writes it is a registered atom whose `effects` give a sign other than `any` and a `most` other than `unbounded`;
- every module `change` need bound to it has a sign other than `any` (section 3.3);
- every `set-stat` or module `set` need that writes it is on a stat with both a `min` and a `max` (section 3.3);
- every template its `count` reads, or whose harvest feeds it, has bounded spawns, or spawns with a known rate and a deadline (section 5.3);
- no physics mode or kernel event can change it outside an action (true for stats, since only actions and clocks write them).

### 4.2 Monotone threshold goals

A goal condition is **monotone** when raising the supply of what it reads can never turn it from true to false. Formally, after normalisation (section 5.1), the condition is built only from:

- thresholds `Q >= c` or `Q > c`, where `Q` is a sum of tracked quantities with non-negative literal multipliers (the tree's `+`, `*` by a literal, `sum`, `max` and `min` over a stat reference), and `c` is a literal;
- downward thresholds `Q <= c`, `Q < c`, and `count(...) == 0`, with the same shape of `Q`;
- `and` and `or` of those, and `schedule-done(...)`;
- in a quantified form, `any(each-player, ...)` or `all(each-player, ...)` over the same.

Each quantity must appear in one direction only across the whole condition. `not`, `!=`, `chance`, comparisons between two varying quantities (`apples > apples of player:2`), and multiplication of two varying quantities fall outside. Spatial conditions (`in-range`, `can-see`, `distance`) and state conditions (`in-state`, `at-node`) aren't thresholds; section 5.2 says how they're treated.

This is the precise meaning of the review's "goals as thresholds that only move one way". The stat itself can go both ways: the goose takes apples and the hedgehog takes them back. What has to be one-way is the goal's dependence on it, so that an upper bound on the stock gives an upper bound on whether the goal can still be met.

### 4.3 What the subset buys

For a goal inside the subset, Lumen can:

- compute the **potential** of each quantity: an upper bound on the largest value it can still reach from the current state (section 5.3);
- **refute** the goal when its potential at the start is below the target, with a cut that names the quantities ("there are 9 apples and you need 10"), as build-plan section 3.6's `Refuted { cut, reason }` asks;
- state a **trap condition** (section 5.4) that is exact for supply traps, check it **statically** where the graph shows the potential can never fall below the target, and otherwise search for a witness;
- give the planner **sub-goals** (section 5.2), which is what usually turns Sampled into Proved.

Positive claims still come from tapes. "Proved" keeps its meaning from build-plan section 3.6: a winning tape for every served seed. The subset makes negative claims possible and makes the search for positive ones directed.

## 5. Deriving goals, sub-goals and traps

### 5.1 Goals

**Sandbox games.** A recipe with `meta.goal: "none"` (rules.md section 11) has no rule that can claim `win` or `lose`, by definition. It may still close the round on an `end`, as a timed toy does; those end-only rules give no goal records and no deadline facts in a sandbox. Lumen records `NoGoal` as its claim and makes no goal claim: no finishable, no-trap, "doing nothing must lose", difficulty band or bot win-rate check runs, and its card says it's a toy rather than showing "still checking". The look and performance checks, the stress suite and long fuzzed play still run. A recipe that has a rule that can claim `win` or `lose` and sets `meta.goal: "none"`, or has no such rule and doesn't set it, fails validation before Lumen sees it. A rule that claims only `end` doesn't count either way (rules.md section 11, build-plan.md O19).

Lumen finds goals by reading rules, not names. In a recipe that isn't a sandbox, a rule is a **goal rule** when its action list contains `win`, `lose` or `end`, or when it emits an event whose handling rule does, followed through the event graph up to the cascade depth cap (rules.md section 4.3). **Proposed (pending Naib):** emit chains are followed, and the goal's condition is the conjunction of the guards along the chain.

Each goal rule is normalised into one record:

```ts
interface Goal {
    rule: Ref<"rule">;                 // for reports; the record never depends on the id's text
    claim: "win" | "lose" | "end";
    side: Selector;                    // who, with the defaults of things-and-players.md 6.2
    shape: "threshold" | "contact" | "node" | "state" | "time" | "opaque";
    condition: Cond;                   // the normalised condition tree
    guards: Cond[];                    // conjuncts that order sub-goals, such as schedule-done(waves)
}
```

Triggers normalise to conditions so that the same goal written two ways gives the same record:

| Trigger and condition | Normalised |
|---|---|
| `becomes: C` | `C` |
| `stat-changed S` with `if: C`, where C is a threshold on `S of self` | `C`, the same record as `becomes: C`; rules.md section 4.4's at-load report applies to both |
| `stat-zero S` | `S <= S.min` |
| `stat-max S` | `S >= S.max` |
| `touch`, `collect` or `hurt` between `a` and `b`, with `if: C` | a contact goal: some instance of `a` meets some instance of `b` while `C` holds |
| `enter-node`, `state-entered`, `at-node`, `in-state` | a node or state goal on that graph or machine |
| `graph-ended` with a `node` filter | the node goal on that ending |
| `graph-ended` without one, or `at-ending` | the node goal on any ending of that graph, with any `if` as a guard |
| `leave-node` | a node goal on the nodes reachable from the one left |
| `timer`, `schedule-end`, or a stat clock reaching zero | a time goal: it fires at a known time unless the round has ended |
| anything else | `opaque` |

The three graph rows are decided (Naib, 2026-12-25), spec/slots-and-graphs.md section 9.2; sub-goals for node goals come from `graph-ends`' paths.

So rules.md section 12's `win` (`becomes` with `each: each-player`) and things-and-players.md section 9.1's `win` (`stat-changed` with `if`) both normalise to `apples >= 10` per player, with the player as the side.

Lose rules give **fail conditions** in the same form. A time goal on a lose rule or on an `end` rule gives the round's **deadline**: in the goose game, `time` starts at 90 with `perSecond: -1` and `lose` fires on `stat-zero`, so the deadline is 90 seconds, and in the two-player version (things-and-players.md section 9.3) `time-up` ends the round on the same `stat-zero`, so the deadline is still 90 seconds. An `end` rule is otherwise not a fail condition: it closes the round and ranks the sides (things-and-players.md section 6.3). A time goal on a win rule is a survive goal, where the work is in avoiding the fail conditions, and the "doing nothing must lose" check (build-plan D10) doesn't apply to it, nor to a sandbox. A game whose fail and `end` rules read no clock has no deadline: Ember Hill loses on `hearts` and wins when its schedule is done, so `deadline` doesn't match it.

### 5.2 Sub-goals

Sub-goals tell the planner what to aim for, and give the composite verdict its parts. They come from the effect graph and the guards:

- **Threshold goals.** For `Q >= c`, every node with a path to `Q`'s stock is a source of progress. A supply node behind a harvest edge gives one sub-goal per live instance ("pick `apple#4`"). A stock behind a move edge gives a recovery sub-goal guarded by that edge's rule ("touch the goose while it's in `flee`"). For `count(tag:beetle) == 0`, every live instance is a sub-goal to remove, through whichever destroy or harvest edges reach it.
- **Guards** order sub-goals. Ember Hill's `schedule-done(waves) && count(tag:beetle) == 0` gives "survive until the schedule ends" and then "remove what's left".
- **Contact goals** give a reach sub-goal to the nearest live member of the other party. Where the hero's physics mode has a closed list of velocity sources (build-plan D3), LUM-2's over-approximation decides reachability; otherwise the reach sub-goal is searched.
- **Node and state goals** give a path through the graph or machine. Edge and transition conditions on the path become sub-goals in turn (a key in a slot, a stat above a threshold).

Sub-goals are chained by snapshot, as build-plan D4 already describes for composite goals: the planner reaches the first, snapshots, and searches for the next from there.

### 5.3 Potential

The potential of a tracked stock `Q` at a state is computed on the effect graph with every guard taken as possibly true:

- the current value of `Q`;
- plus, for every stock with a path of move edges to `Q`, its current value;
- plus, for every supply with a path of harvest and move edges to `Q`, its live instances and remaining spawn bound, times the largest yield along a path;
- plus, for every create edge on such a path, the most it can still add: its amount per firing times the most times it can still fire, which is unbounded unless its firings are tied to a bounded supply (as a harvest's are) or to a clock;
- and unbounded if any of those is unbounded.

**Rates are counted over the whole round.** A spawner with a known rate and no `count`, or a stat clock with `perSecond > 0`, contributes its **round budget**: its rate times the round's deadline (section 5.1), minus what it has already made or added this round. Counting rate times the time left would make the potential fall as the clock runs, even when nothing was lost, and then every timed game would look trapped near its end. With the round budget, a spawn moves one unit from the budget to the live supply, and a clock tick moves one unit from the budget to its stock, so neither changes the potential. A rate with no deadline gives an unbounded budget, and the quantity is untracked (section 4.1). Running out of time is the deadline's job: a state where the goal can no longer be met only because too little time is left isn't a supply trap, and it's left to the forward over-approximation and the search, as for any timed game (D1). **Proposed (pending Naib):** the round budget, and leaving time-only impossibility out of the supply-trap check.

Stocks with no path to `Q` don't count, whatever they hold. The potential is an upper bound because it ignores drains, guards, clamping at `max`, and competition between seats. For a downward threshold `Q <= c` the same walk in reverse gives a lower bound (the **floor**): the current value minus everything that destroy, harvest and outgoing move edges could still take out of it. A supply with any possible removal edge has a floor of 0; a supply with none has a floor of its live instances.

For the goose game (things-and-players.md section 9.1), solo:

| Node | Path to `apples of p1` | Counts |
|---|---|---|
| `apples of p1` | itself | yes |
| `carrying of goose` | move edge in `catch` | yes |
| supply of `apple` | harvest edge in `pick`, yield 1 | yes, 12 at the start |
| `kept of nest` | none: `stash` moves into it and no rule moves out | no |

So the potential is `apples + carrying + live apples`, which is 12 at the start against a target of 10.

### 5.4 Traps

A **trap** for a side is a state, reachable from the start, where:

1. every win goal of that side is impossible (for a threshold goal, its potential is below the target; for a downward goal, its floor is above it; for a node goal, no path remains; under a ranked `end`, playing on for rank still counts, section 9.4), and
2. no fail condition, `end` or deadline will end the round within the **wait limit**. **Proposed (pending Naib):** 5 seconds of game time.

The second part is what makes it a trap and not a loss. A kid who loses because the goose took too many apples has lost; a kid who has lost but has to keep playing for another minute is stuck, and that's the case D1's no-trap finding is for.

For each monotone goal, Lumen writes the impossibility as a condition tree in the same language the recipe uses. For the goose game it is:

```
sum(apples of each-player) + carrying of goose + count(tag:apple) < 10
```

With several win goals, the side's trap condition is the `and` of each goal's impossibility, since the side is stuck only when every way to win is gone, together with more time left than the wait limit.

Lumen checks traps in three ways, strongest first:

- **Statically.** When the effect graph has no **lowering edge**, the potential can't fall, and a trap that isn't there at the start can't appear. That is a no-trap finding of the **checked** kind. For a threshold `Q >= c`, a lowering edge is any of these, with every guard taken as possibly true:
  - a move edge from a contributing node to one that doesn't contribute;
  - a destroy edge on a contributing stock or supply, including a `remove` with no harvest and a `set`;
  - a harvest edge from a contributing supply whose yield into contributing stocks is less than the yield the potential counts for that supply (section 5.3). A harvest into a stock that doesn't contribute has yield 0 there, so it always lowers: a rule where the goose touches an apple, removes it and adds 1 to `kept` is a lowering edge;
  - a harvest or create edge into a contributing stock whose `max` is below `c`, since the clamp can drop what the edge adds before the goal is met. A `max` at or above `c` can only clamp once that stock alone meets the target, given that stocks in a goal sum have `min` 0 or more.

  Spawns and clock ticks counted by their round budget (section 5.3) never lower the potential, so a rate doesn't by itself rule out the static path. For a downward threshold `Q <= c` the check is the mirror: the floor can't rise while no create, spawn or move edge adds to a contributing node that has no removal path. Adding a rule that gives nest apples back would make the goose game pass this way.
- **Covered.** When a fail rule's condition is implied by the trap condition and the fail fires within the wait limit, every trap state ends the round. Lumen checks the implication on the normalised trees: the fail condition must be the trap condition, or weaker in the monotone order. This is also **checked**.
- **By search.** Otherwise Lumen runs a **trap-seeking bot**: the planner with the objective reversed, driving the potential down (in the goose game: pick two apples so the goose starts sneaking, let it steal, and don't chase it). A tape that reaches a trap state is a **witness**, and the finding names the quantities and replays the tape ("If the goose takes 3 apples to its nest, there aren't enough left to reach 10"). If the search ends without a witness, the finding is **searched**, which cards don't present as a guarantee.

**Proposed (pending Naib):** a trap with a witness blocks the version, like a Refuted claim, and the fix search offers the fixes in section 11. A searched result doesn't block.

Traps outside the subset (a hero stuck in a pit, a sokoban corner) are still found by D1's forward over-approximation and the grid search, as now. This section adds the supply traps that geometry can't see.

## 6. What falls to Sampled

Outside the subset, Lumen has no potential and no static trap check, and it falls back to sampled play (engine.md section 13.6, engine-flexibility.md section 9). The cases, and what the review records for each:

| Cause | Example | Coverage reason |
|---|---|---|
| A goal reads an untracked quantity | a stat bound to a module `change` need with sign `any`; a `change-stat` whose `by` reads another stat; a `set-stat` or `set` need on a stat with no `max` | `untracked: <stat>, written by <rule or module>` |
| A goal isn't monotone | `apples > apples of player:2`; `not in-state(...)`; `chance` in a goal | `not-monotone: <node>` |
| A goal is `opaque` | a win on a custom event raised only by a module | `opaque-trigger` |
| Spatial facts need a chaotic mode | `rapier2d`, `rapier3d`, `rigid` stacking (Moon Tower, Sky Crane) | `chaotic-mode: <mode>`, as lumen#28 requires |
| Spawns with no total bound and no known rate feed the goal, or a known rate has no deadline | a `spawn` action on every touch; a refill spawner in a game with no timer | `unbounded-supply: <template>` |
| A module's scope can include a player's hero or a gate | any C2 hero or gate write | negative claims off for the game, as build-plan C2 and D3 already say. A module write to a goal stat isn't on this row; it's tracked or not by its need (section 3.3) |

The claims, in each case:

- **Proved** stays available. If the generic search (build-plan D2) finds a winning tape on every served seed, the claim is Proved, because a tape is evidence whatever the rules look like. **Proposed (pending Naib):** this is allowed outside the subset.
- **Sampled** is the default: the kid bot's wins over runs, server-only, with the floor of build-plan D5.
- **Refuted** isn't available. A goal outside the subset that the search can't win is Unknown, never Refuted, so a missing proof is never shown to a kid as "this can't be done".
- **No-trap** is searched at best.

A refill spawner with a known rate in a game with a deadline isn't in this table: its round budget (section 5.3) keeps the goal in the subset, and the review records it as `round-budget: <spawner>, <n> over the round`, a coverage note rather than a reason for Sampled. The static trap check still applies to such a goal, and when another edge lowers the potential, the no-trap result comes from the search as usual (section 11.1, fix 3).

Every review records which goals were in the subset, which providers matched (section 7), and the coverage reasons above. **Proposed (pending Naib):** `Review` (build-plan section 3.6) gains a `coverage` field with that list, so the harness can track the share of generated games that land in the subset, and a parity failure can be traced to the missing piece.

## 7. Fact providers, recognised by pattern

Sections 3 to 6 are generic: they work on any recipe and need nothing per family. Some families need more than a potential: an exact best score for a beat chart, a path search after each placement in a defence game, an exhaustive search of a puzzle's states. Those are **fact providers**.

### 7.1 The shape of a provider

A provider is a registry entry, versioned like any other (engine.md section 13.6), with:

```ts
interface FactProvider {
    id: Id;
    version: number;
    match: Pattern;                 // a pattern over the normalised recipe and effect graph
    requires: Precondition[];       // e.g. every quantity the pattern touches is tracked
    facts: { name: string; kind: "exact" | "bound" | "hint" }[];
    macros?: PlannerMacro[];        // planner actions the pattern makes useful
    fixes?: FixGenerator[];         // per build-plan D12
}
```

- **`match`** is written over the normalised recipe: rule shapes, effect edges, block kinds, physics modes and atoms. It never reads ids as text, `label`s, `meta`, or which preset the blocks came from. A preset is a starting point the model copies and edits (engine-flexibility.md section 5.3), and once copied it's just blocks.
- **`requires`** lists what must hold for the facts to be sound. When the pattern matches and a precondition fails, the provider declines and the coverage list records why ("`wave-plan` matched, but beetle damage comes from a module `change` need with sign `any`").
- **Fact kinds.** `exact` facts are computed from data fixed at the start of the round, such as a seed-fixed schedule. `bound` facts are sound over-approximations and may support Refuted and no-trap. `hint` facts order the search and rank fixes, and never decide a claim. **Proposed (pending Naib):** every fact carries one of these three kinds, and the verdict builder rejects a claim that rests on a hint. The goose's speed ratio is a hint.

### 7.2 The first providers

The list below is what the twenty demos need, read from the prototype checks in `.scratchpad/options`. Each is a pattern, so it applies to any game with that shape, whatever it's called.

| Provider | Pattern | Facts (kind) | Demos it serves |
|---|---|---|---|
| `supply` | harvest edges from a template to a tracked stat that a threshold goal reads | potential, margin, trap condition (bound); collect sub-goals; the pigeonhole split count for stalemate search, only without moves between seats (hint, section 9.4) | goose, Egg Garden, Storm Kite, Planet, Pond, Day and Night |
| `arrivals` | `supply` where every spawn comes from a seed-fixed schedule or spawner, with a deadline | the best collect count over time (exact), by dynamic programming over arrival times and travel bounds | catch games; replaces D4's catch checker |
| `pursuit` | a machine on a thing with a state whose behaviour flees from a selector that includes `hero`, and a rule on contact with `hero` guarded by that state | a catch sub-goal and chase macro; the speed ratio and the distance to the flee target (hint) | the goose; any chase-to-recover mechanic |
| `deadline` | a game stat with `perSecond < 0` and a fail or `end` rule on `stat-zero`, or a fail or `end` rule on a `timer` or `schedule-end` (section 5.1) | the deadline (exact) | most demos, and the two-player goose game |
| `rate-budget` | create and destroy edges with known rates on a stock a goal or a `Control` cost reads | income against spend over a horizon (bound): the deadline when there is one; otherwise, when every rate is tied to a seed-fixed schedule, the schedule's length; with neither, no fact | Toy Kart's wind against keys, Snowball Fort's ammo against refills, Ember Hill's coins |
| `wave-plan` | schedule rows spawning tagged things with a tracked health stat, removed on `stat-zero`, with damage from placed things | total health per wave against the best damage over time (bound), arrival times (exact) | Ember Hill, Lantern Canal |
| `keep-open` | a grid or path space, things that follow a flow field to a target, and a `place` control that can block cells | a path exists after each placement (exact, by search) | Ember Hill |
| `state-search` | a grid, board or graph space where every move is discrete and every quantity tracked, with a bounded state count | every reachable state, dead states, shortest solution (exact) | Ice Push, the Night Library's puzzles, Volcano Temple's block rooms |
| `graph-ends` | a Graph block with ending nodes that a goal rule reads (spec/slots-and-graphs.md section 9.3) | reachable endings, unreachable nodes, dead ends, the items each ending needs and the sets that suffice, shortest paths. Exact only in exact mode, when the spec's preconditions hold (every guard and trigger followed exactly by the story state, every room's reach shown, no module writing what the abstraction reads, bounded item supply); otherwise bound mode, where `endings`, `unreachable` and `needs` are bounds and dead ends and sufficient sets are hints. Shortest paths are hints in both modes. At most 65,536 abstract states, a design target | The Night Library |
| `beat-chart` | a schedule on a beat clock raising events that rules score by timing window | gaps, chords and the best score (exact) | Rooftop Beat |
| `course` | ordered contact goals on checkpoints with a lap count | a lower bound on lap time from path length and top speed (bound, where the mode's velocity sources are closed); tightest bend against turning circle (hint) | Dune Loop, Toy Kart Race, Runner, Glider |
| `symmetry` | more than one seat (section 9.2) | seat interchangeability (exact), start-point distance balance (bound) | Pillow Fight, every multi-seat game |

Providers can overlap. Ember Hill matches `wave-plan`, `keep-open` and `rate-budget` (over the wave schedule's length, since it has no deadline), and its verdict combines them with the generic floor on `hearts`, the quantity its fail condition reads. **Proposed (pending Naib):** the schedule's length as the `rate-budget` horizon when a game has no deadline.

Under section 3.3 as written, Ember Hill's `coins` and `hearts` are untracked: `bounty` and `bite` are read by a `by` expression, which makes the edge sign `any` and unbounded. So `rate-budget` gives Ember Hill a fact only if engine-flexibility.md section 13 item 7 is adopted (a stat nothing writes is a constant per template). Until then Ember Hill's coin and heart goals are Sampled, with the coverage reason `untracked: coins` and `untracked: hearts`. That is open decision 24.

### 7.3 How a provider is tested

Each provider is admitted to the registry with three tests:

- **Rename and reorder.** Every id in the matching recipes is renamed through the `rename` op, and the ranks of rules that don't interact are permuted. The facts must be the same. This is what "by pattern, not by name" means in practice.
- **Written two ways.** For each demo it serves, a version copied from the preset and a version written from scratch by a different agent must match the provider with the same facts.
- **Near misses.** A recipe one edit away from the pattern (a damage rule that reads a random amount, a flee state without the guarded touch) must make the provider decline with the right reason, not produce a wrong fact.

## 8. Parity with the twenty demos

### 8.1 The restated criterion

Before this spec, engine-flexibility.md section 1 and section 12, item 6, asked each demo, rebuilt from blocks, to give "the same verdict" as its hand-written check. Matching another program's verdict needs that program's checker, per family. The criterion becomes:

> **The same claim class or better, and the same bot outcome.**

For each demo and each of seeds 1 to 8:

- **Claim class.** For a demo whose hand check passes, the composed version's claim must be at least as strong, in the order Proved, then Sampled at or above the floor, then Unknown. A hand check that was Sampled may become Proved; a hand check that was Proved must not drop to Sampled. Refuted and Fault are never acceptable for a demo whose hand check passes. For a broken variant whose hand check fails, the composed claim must be Refuted with a cut, or a blocking finding, naming the same quantity or the same place.
- **Bot outcome.** The planner bot wins the same seeds, doing nothing loses (unless the goal is survive, or the game is a sandbox with no goal to win), and the round length is within 20% of the demo's, as engine-flexibility.md section 12, item 6 (the parity corpus), says.
- **No fault** on any seed or fuzz tape.

**Proposed (pending Naib):** the order above, and the rule that a drop from Proved to Sampled is a parity failure. A drop is the signal that a provider is missing, and the coverage list (section 6) names what didn't match.

kernel-contracts.md section 1.6 already uses this wording for the 2D and 3D goose pair.

### 8.2 The baseline per demo

The prototypes report their verdicts in different words: the g2 games say `proved`, `refuted`, `unknown` or `sampled`; the y-mechanics games say `finishable`, `blocked` or `sampled`; the 3D spike returns `ok` with a sentence. **Proposed (pending Naib):** map `finishable`, `proved` and a passing `ok` to Proved, `sampled` to Sampled, and `blocked`, `refuted` and a failing `ok` to Refuted. Some prototype checks are geometric and record no tape; under build-plan section 3.6 the composed version still needs a winning tape per served seed to be Proved, so for those demos parity asks for more than the prototype showed. The table below is read from the prototype source; the expected classes need confirming by running each demo's check on seeds 1 to 8, which hasn't been done.

| Demo | Prototype check | Baseline class | Providers expected to reach it |
|---|---|---|---|
| Day and Night | every gap within jump reach, including platforms that exist in one phase only | Proved (needs a tape; the prototype check is geometric) | `supply`, contact goal with LUM-2 |
| Storm Kite | gap slopes, gap heights, and climb and sink in a gust | Proved (needs a tape; the prototype check is geometric) | `supply`, `course` |
| Egg Garden | eggs, key and nest reachable by BFS | Proved (needs a tape; the prototype check is a search) | `supply`, `state-search` on the grid |
| Moon Tower | sampled, 10 runs | Sampled | none beyond generic; chaotic mode |
| Ice Push | exact solver | Proved | `state-search` |
| Dune Loop | track facts and the builder agent's tape | Proved | `course`, `rate-budget` |
| Ember Hill | path open after each placement, tape, null tape | Proved | `wave-plan`, `keep-open`, `rate-budget` (if open decision 24 is adopted) |
| The Night Library | every puzzle state searched, each ending planned | Proved | `state-search`, `graph-ends`, `deadline` |
| Rooftop Beat | chart checks, exact best score | Proved | `beat-chart` |
| Pillow Fight | mirror check, win share 0.3 to 0.7 | Sampled | `symmetry`, section 9 |
| Runner | a passable lane in every row | Proved (needs a tape; the prototype checks lanes only) | `course` |
| Marble | sampled bot run | Sampled | generic |
| Planet | apples within jump height, bot run | Proved | `supply` |
| Glider | energy envelope, bot run | Proved | `course` |
| Pond | dive beats float, bot run | Proved | `supply` |
| Toy Kart Race | bend radius, keys against wind, bot run | Proved | `course`, `rate-budget` |
| Sky Crane | crate height and wind push, bot run | Sampled (rigid, chaotic) | `rate-budget` for crate supply; generic |
| Volcano Temple | both rooms solved, jet timing, bot run | Proved | `state-search`, `deadline` |
| Snowball Fort | throw reach, ammo against refills, bot run | Proved | `rate-budget`, `deadline` |
| Lantern Canal | routes to stalls, gate timing, bot run | Proved | `wave-plan`, `state-search` on the path graph |

Sky Crane's prototype returns `ok` from a bot run in a rigid mode. Under lumen#28 a chaotic mode can never prove, so its baseline is Sampled; a tape still wins the seed it was recorded on.

## 9. Games with several seats

The outcome model is things-and-players.md section 6; the per-seat tapes and review config are kernel-contracts.md sections 4.4 and 4.5. This section says what Lumen claims and checks with more than one seat. A seat filled by a CPU (`by: "cpu"`) is played by its own behaviours and isn't checked for finishability; it's part of the game Lumen plays against.

### 9.1 Finishability per seat

- **`solo`:** unchanged.
- **`together`:** one side. Searching every seat's inputs jointly multiplies the input alphabet per seat, which is out of any budget we'd set. **Proposed (pending Naib):** Lumen plans one seat at a time with the other seats on the kid bot (build-plan D8), rotating which seat it plans, and the claim names the configuration (Nova's card says "I finished it with one careful player and one younger one").
- **`each-player` and `teams`:** the claim is per side. **Proposed (pending Naib):** a side is Proved when, on every served seed, there's a tape where that side wins with the planner on its seats and the kid bot on every other seat. Every side must reach the same claim class, or the difference is a fairness finding.

Winning tapes are multi-seat tapes (kernel-contracts.md section 4.4), and each bot sees the game through its seat's canonical viewport (kernel-contracts.md section 5).

### 9.2 Static symmetry

A recipe's seats are **interchangeable** when permuting seat ids leaves the normalised recipe unchanged: no `player:<n>` in the simulation projection, every seat-owned template `per-seat` and covering every seat, every control `player: "each"`, teams of equal size, and a start anchor whose first `n` points the generator declares fair (things-and-players.md section 8.5). The `symmetry` provider checks this exactly.

When seats are interchangeable, the only remaining asymmetry is the layout. The provider computes, for each seat's start point, the path distance to the nearest supply instances and to the shared targets, and compares the seats. **Proposed (pending Naib):** sums within 10% of each other, otherwise a finding, and the fix search tries the next layout seed.

Asymmetric games (one seat is the goose, things-and-players.md section 5.3) skip this check and rely on the sampled one below.

### 9.3 Sampled fairness

As in the Pillow Fight demo and engine-flexibility.md section 11.2: the same bot profile in every seat, mirrored starts, and seats rotated so that each seat plays each start. Unfinished rounds count against fairness.

- **Proposed (pending Naib):** 20 seed pairs, each played with every rotation of seats (40 rounds for 2 seats), computed on the server only, as the plan's decision D14 (build-plan.md section 1.2) requires and Lumen row D5 applies.
- **Proposed (pending Naib):** each seat's win share must lie between `0.6/n` and `1.4/n` for `n` sides, which is Pillow Fight's 0.3 to 0.7 for two.
- Out of band in an interchangeable recipe blocks sharing as unfair. **Proposed (pending Naib):** out of band in an asymmetric recipe is a warning, since a kid may want the goose to be hard to beat.

### 9.4 Other multi-seat checks

- **An idle seat doesn't win.** "Doing nothing must lose" (D10) applies per seat under `each-player` and `teams`: a seat that never touches its pad never wins, except in survive games. Sandbox games have no win, so the check doesn't run (section 5.1).
- **Needs everyone.** Under `together`, Lumen checks whether the side can still win with one seat idle. **Proposed (pending Naib):** if it can't, that's an information finding ("This needs both players") rather than a block, since some co-op games are meant that way.
- **Leaving.** Fuzz tapes include a seat leaving at a random step. The round must still end without a fault, and under `together` and `teams` the remaining seats must still be able to win (sampled), following things-and-players.md section 6.3.
- **The round always ends.** A **stalemate** is a trap for every side at once, by the definition in section 5.4: every side's potential is below its target, and nothing ends the round within the wait limit. Lumen finds stalemates with the same per-side trap conditions and the same three checks, run for every side together. There's no separate stalemate rule.

  The pigeonhole count is only a **hint** for that search (section 7.1). Under `first-win` over a shared supply of `S`, with `n` sides and target `c`, a split where every side holds at most `c - 1` needs `S <= n × (c - 1)`. The `supply` provider offers it, and only when no move edge connects the stocks of different sides, directly or through a shared stock. Then a side's stock can't be taken by another, and the trap-seeking bot can aim for an even split. When moves between seats exist, a split isn't a stuck state: in the goose game, `steal` and `catch` move apples from one player to the other through `carrying`, so each side's potential is 12 minus `kept`, and a 6 and 6 split with no `end` is still winnable while fewer than 3 apples are in the nest. In either case, no count of supply certifies a winner. Apples can stay on the ground or go to a sink, and a potential such as a round budget is an upper bound, so a supply above `n × (c - 1)` never rules a stalemate out. **Proposed (pending Naib):** the pigeonhole count is a hint, offered only without moves between seats.

  In the two-player goose game with 12 apples and no refill, the stalemate comes through the supply trap: once the goose has stashed 3 apples, both players' potential is 9 against a target of 10. Without an `end`, `lose` or deadline, that's a stalemate with a witness (test M1).

  A ranked ending changes what "stuck" means. **Proposed (pending Naib):** when the round closes on an `end` and the outcome model ranks sides (`rankBy`, things-and-players.md section 6), playing on for rank counts as a way to win in condition 1 of section 5.4, so a side whose threshold goal has become impossible isn't trapped. Lumen reports it as an information finding ("Nobody can reach 10 now. Most apples when time runs out wins"), and a timed-out round is ranked, or a draw when every side shares first place. With `time-up` ending the round, the 3-apple state above is that finding, not a trap (test M2). things-and-players.md section 9.3 adds the refill spawner and the ranked `time-up` ending, so neither a trap nor this finding is expected there (test G9).

## 10. The Lumen lane, re-estimated

Before this spec, build-plan.md section 5.2 gave LUM-1 to LUM-9 a total of 43 working days for one founder with agents. All figures below are estimates in the same unit, not measurements, and assume the schema has the parsed rule IR (SCH-1), the registry carries `effects` (section 3.3), and multi-seat tapes exist (kernel-contracts.md section 4.4).

| Unit | Change | Old | New (estimate) | Before wave 1 (estimate) |
|---|---|---|---|---|
| LUM-1 | Verdict contract, plus `coverage`, trap finding kinds and the goal record | 3 | 4 | 4 |
| LUM-2 | Over-approximation; each physics mode declares its velocity sources, starting with the 2D modes and `char3d` | 6 | 10 | 10 |
| LUM-3 | Planner, plus sub-goal macros from section 5.2 and the reversed objective for trap search | 7 | 9 | 9 |
| LUM-4 | Generic search and composite goals; the catch checker is replaced by `arrivals` | 6 | 6 | 6 |
| LUM-5 | Findings, plus trap witness search, covered-trap check, wait limit | 5 | 7 | 7 |
| LUM-6 | Kid bot, plus bot actions for each control scheme: about 2 days each for place, choose, lanes, steer and aim, and about 1 each for code and bag (10.1) | 4 | 16 | 8 (two schemes) |
| LUM-7 | Fix search per provider, plus the generic supply-trap fixes | 5 | 7 | 7 |
| LUM-8 | Certificates and re-review | 3 | 3 | 3 |
| LUM-9 | Look and text checks | 4 | 4 | 4 |
| LUM-10 (new) | Effect graph, `effects` on action atoms, module `needs` (`sign`, `most`, `move`) mapped into the graph | 0 | 5 | 5 |
| LUM-11 (new) | Subset classifier, goal normalisation, potential, static refutation and trap condition | 0 | 6 | 6 |
| LUM-12 (new) | Provider framework (pattern matcher, preconditions, the three tests), about 4 days, plus 12 providers at about 1 day each | 0 | 16 | 10 (framework and 6 providers) |
| LUM-13 (new) | Multi-seat review: per-seat claims, symmetry, rotated fairness runs, idle and leave checks | 0 | 6 | 0 (after ghost runs, per H11) |
| LUM-14 (new) | Parity runs and diagnosis for the twenty demos, about 1 day each | 0 | 20 | 5 (the first wave's demos) |
| **Total** | | **43** | **119** | **84** |

The range I'd plan with is 100 to 140 days (estimate). The uncertain parts are the provider count (the twenty demos may need fewer than twelve, or more once open prompts arrive) and LUM-14, which depends on how often parity finds a design gap rather than a bug. "Before wave 1" assumes H12's cut: families open in waves of 3 to 4, each gated on its providers, and live multiplayer follows ghost runs. build-plan.md section 5.2 now carries these numbers: the "before wave 1" column in M2, the rest in the later-wave rows LUM-12L, LUM-14L and LUM-6L in M4, plus LUM-2L (4 days) for the later modes' velocity sources, which this table doesn't list. The calendar in build-plan.md section 5.3 is built on them.

What's measured, and when: the static pass's cost per version (effect graph, potential, trap condition) gets a first figure in the blocks spike (P0-8, H6), from a throwaway pass over the twenty demo recipes the spike writes by hand (releases-and-turns.md section 7.1). The spike builds no trap-seeking bot, so the bot's cost per version is first measured in LUM-5, which builds it, on the goose cases and the wave 1 demo recipes. Until then, no latency claim is made for either.

### 10.1 Bot actions for the code lock and the bag

The Night Library's parity seeds (section 8.2) need the bot to open a code lock and use a bag, and ui-and-brand.md section 7 requires it to do both through `choice` seat events only. **Proposed (pending Naib):** two bot actions, built in LUM-6L with wave 2, where story and quiz games open:

- **`code`.** One action, `confirm` with a packed code. The planner doesn't try every code (up to 16^4 for the largest lock). Its candidates are the code literals (`{ "code": [...] }`, rules.md section 2.1) that rules on that Control's `confirm` compare `event(option)` with, read from their condition trees and packed the way the overlay packs them, plus one code that matches no rule, so a wrong code is also explored. The kid bot keeps those candidates and adds its usual timing error.
- **`bag`.** `pick`, `use`, `drop` and `combine` over the slot's current contents, limited to the verbs the scheme lists (ui-and-brand.md section 2.3). `combine` candidates are the pairs that some combine rule of the Slots block matches, plus one pair that matches none. `use` candidates are the items that a rule on `{ verb: "use" }` can read. Every action follows the verb table in ui-and-brand.md section 2.5, so `combine` is planned only after a `pick`.

Both actions read only what the recipe stores (rules, combine rules and slot contents), so they need no provider of their own. The estimate is about 1 day each (section 10's LUM-6 row), and the first test is the Night Library's parity run.

## 11. The goose game, fixed, and the new test cases

### 11.1 The fix

The solo goose game in things-and-players.md section 9.1 keeps the trap. The fix search has three generic fixes for a supply trap, each made from the derived trap condition and the effect graph:

1. **End the round when it can't be won.** Add a fail rule whose condition is the trap condition. Every trap state then ends the round at once, and Lumen's covered check (section 5.4) passes.
2. **Give the sink a way out.** Add a move edge from the stock that doesn't contribute back to one that does, such as a rule that lets the hedgehog take apples back from the nest. The potential can then never fall, and the static check passes.
3. **Add supply.** Add a spawner that keeps apples on the ground, such as things-and-players.md section 9.3's `more-apples` (one every 4 seconds, up to 6 on the ground). Its round budget (section 5.3) is at most 23 apples over 90 seconds, rounding up, so the potential at the start is 12 + 23 = 35 against a target of 10, and the goal stays in the subset with the coverage note `round-budget: more-apples, 23 over the round`. `stash` is still a lowering edge, so the static check doesn't pass, and no fail rule covers the trap condition. The verdict comes from the trap-seeking bot: a witness blocks as in section 5.4, and without one the result is a **searched** no-trap, which doesn't block and isn't shown as a guarantee. This spec predicts no witness, since the goose would have to stash 26 apples in 90 seconds; that's a prediction, tested by G8. Fix 3 is the weakest of the three, because it never gives a checked result while the sink has no way out.

**Proposed (pending Naib):** for the goose walkthrough, fix 1, because it keeps the walkthrough's rule that stashed apples are gone for the round and turns the stuck wait into a clear loss. The rule, in the form rules.md and things-and-players.md use:

```ts
{ id: "too-few-left",
  when: { becomes: "sum(apples of each-player) + carrying of goose + count(tag:apple) < 10" },
  do: [{ act: "lose" }] }
```

With 12 apples at load the condition is false, so the at-load baseline of rules.md section 4.4 doesn't fire it. When the third stashed apple brings the potential to 9, it fires in the same step, and the end card can say why ("The goose hid too many apples in its nest"). The two-player version in things-and-players.md section 9.3 doesn't add it: its refill spawner is fix 3, and `time-up` closes the round with a ranked `end`, so a threshold that becomes impossible there is an information finding rather than a trap (section 9.4, G9).

**Proposed (pending Naib):** the fix search offers fix 1 first for any supply trap, then 2, then 3, with Nova naming the trade-off of each.

### 11.2 Test cases

These go into the corpus (CON-5) and the LUM-11 and LUM-12 tests. Expected results are what this spec predicts; none has been run.

| Case | Recipe | Expected |
|---|---|---|
| G1 | walkthrough-goose.md's fixture `goose-solo-draft` (section 7.1 there; things-and-players.md section 9.1 is the same game in stored form) | Proved, with a winning tape on each of seeds 1 to 8; trap finding with a witness tape; blocks. If the planner misses a seed, the claim is Sampled and the case fails |
| G2 | walkthrough-goose.md's fixture `goose-solo`, which is G1 plus `too-few-left` | no trap, covered |
| G3 | G1 plus a rule moving `kept` back to the hedgehog's owner on touch | no trap, checked statically |
| G4 | G1 with 9 apples | Refuted at the start, cut "9 apples, 10 needed" |
| G5 | G1 with every id renamed and independent rules reordered | the same facts, goals and trap condition as G1 |
| G6 | G1 with the goose at 5 and the hedgehog at 4.5 units a second (the stop above the hedgehog's speed, walkthrough-goose.md section 9.1) | no claim from the speed ratio; the claim comes from the search: Proved, Sampled or Unknown, never Refuted on speed alone |
| G7 | G1 with its win written as things-and-players.md section 9.1's `stat-changed` form (`when stat-changed`, `if apples of self >= 10`) instead of `becomes` | the same goal record as G1 |
| G8 | G1 plus things-and-players.md section 9.3's `more-apples` spawner | trap condition with the round budget, potential 35 at the start; coverage `round-budget: more-apples, 23 over the round`; static check fails on `stash`; no-trap searched, with no witness predicted; doesn't block |
| G9 | the two-player game of things-and-players.md section 9.3 (`each-player`, `first-win`, `more-apples`, `time-up` ending the round) | per side: potential 35 at the start (the 90-second deadline comes from `time-up`, an `end` rule on `stat-zero` of `time`, section 5.1), since both players' apples and `carrying` move to either side through `steal` and `catch`; no trap and no stalemate, because the round closes on a ranked `end` (section 9.4); the information finding only if the search reaches a state where 10 is out of reach, which isn't predicted. The pigeonhole hint isn't offered, since `steal` and `catch` move apples between seats, and 35 is an upper bound, so it certifies no winner |
| E1 | Ember Hill as in rules.md section 12, with `bite` and `beetle-down` both removed, so no rule removes a beetle | trap with a witness: the floor of `count(tag:beetle)` is 1 once the first beetle spawns, and with `bite` gone nothing lowers `hearts`, so `lose` never ends the round; blocks |
| E2 | Ember Hill as in rules.md section 12 | no supply trap for `count(tag:beetle) == 0`, checked statically: `bite` and `beetle-down` are removal edges on every beetle template, with every guard taken as possibly true, so the floor is 0 and spawns can't raise it. A beetle no tower can damage still reaches the spring and costs a heart, which the bot runs show as a loss, not as a trap. This holds for rules.md section 12's excerpt |
| E3 | Ember Hill in full, engine-flexibility.md Appendix A, once its precondition entries exist | the win goal is outside the subset with `unbounded-supply: hot-spark` (`boss-drop` keeps open-ended drops, Appendix A.2), so no static no-trap: the no-trap result is searched; `coins` and `hearts` untracked unless open decision 24 is adopted; Proved by tapes on served seeds if the planner wins each. If engine-flexibility.md section 13 item 13's `total` on `spawn` is adopted instead, the case becomes checked like E2 |
| M1 | goose for two, first to 10, 12 apples, no refill, no `end` | stalemate with a witness, found as a supply trap for both sides at once: once the goose has stashed 3 apples, each side's potential is 9. A 6 and 6 split with fewer than 3 stashed isn't reported, since it's still winnable; blocks |
| M2 | M1 with `time-up` ending the round, ranked by `apples` (its `stat-zero` on `time` gives the 90-second deadline, section 5.1) | no trap; information finding with a witness once 3 apples are stashed (section 9.4); doesn't block |
| M3 | a symmetric two-seat game where `player:1` gets a faster hero | symmetry check fails; win share out of band; blocks |
| M4 | asymmetric goose against hedgehog, goose side winning most rounds | warning, not a block |

## 12. Changes needed elsewhere

Status 2026-12-24: the edits below have been applied in the files they name. The list stays as the record of what this spec asked for.

Edits for whoever owns each file; this spec doesn't make them.

- **build-plan.md:**
  - D1: the no-trap finding gains the supply-trap definition (section 5.4), its three kinds (checked, searched, a witness), and the wait limit.
  - D4: checkers are no longer keyed by `reach`, `collect`, `catch` and `solve`. Goals are derived (section 5.1), and the catch checker becomes the `arrivals` provider. Composite goals keep "weakest part" and snapshot chaining.
  - D10: "doing nothing must lose" applies per seat.
  - D12: fix generators are per provider, plus the three supply-trap fixes (section 11.1).
  - Section 3.6: `Review` gains `coverage`; findings gain the trap kinds; fact kinds `exact`, `bound` and `hint`.
  - Section 5.2: the LUM rows as in section 10 here, and the new units LUM-10 to LUM-14.
- **engine-flexibility.md:**
  - Section 12, item 2: action atom entries in the vocabulary registry gain `effects` (section 3.3 here), with the access and sign names of module needs.
  - Section 9: "facts per atom and block" becomes the effect graph plus providers matched by pattern; add the subset and the fall-back to Sampled.
  - Section 1 and section 12, item 6: the parity criterion in section 8.1 here.
- **walkthrough-goose.md section 7:** drop the speed fact as a guarantee (it's a hint) and the "at most 2 can be lost" margin; report the trap and the fix in section 11.1; the "make the goose faster" passage in section 9.1 should say that "never caught" comes from the search, not the speed stop.
- **spec/rules.md section 12** and **spec/things-and-players.md section 9.1:** the notes that the trap remains can point here for the fix.
- **spec/modules-and-blocks.md:**
  - Section 3.2, the scope bullet (done): "or a stat a goal reads" is gone from the scopes that turn negative claims off, so it reads "A scope that can include a player's hero or a gate turns off negative claims for that game, as C2 says", and it says that a write to a stat a goal reads is tracked or untracked by its need, as in section 3.3 here.
  - Section 5.2: list a `remove` thing need as a destroy edge on its template's supply. The `move` and `set` wording there and in section 3.1 already matches section 3.3 here (done).
- **spec/kernel-contracts.md section 4.5:** "how finishability is claimed per player" is section 9.1 here.
- **engine.md section 13.6:** unchanged in substance; sampled evidence stays the general path, and this spec says where proofs are available.

## 13. Open decisions

ADR 016 (2026-12-31) adopts every item below as written except 7, 8, 11, 16, 17, 21, 23 and 24, which stay Proposed (pending Naib). Agents build against all of them until Naib decides those.

1. The effect graph is built in `crates/schema`, shared with the validator, and stored keyed by `simHash` (section 3).
2. Module writes enter the effect graph through their `needs` as modules-and-blocks.md section 3.1 defines them: a `change` need's `sign` (`up`, `down` or `any`, default `any`) and `most`, enforced by the module API, give create and destroy edges, and sign `any` makes the stat untracked. A `set` need, like `set-stat`, is bounded by `max - min`, and on a stat with no `max` it makes the stat untracked. A `move` need adds move edges in both directions between every pair of stats the module can move, within its scope; modules-and-blocks.md sections 3.1 and 5.2 already say so (section 3.3).
3. A module write to a stat a goal reads keeps the goal in the subset when its need is tracked; only a scope that can include a player's hero or a gate turns negative claims off for the game. modules-and-blocks.md section 3.2 now says the same (section 3.3).
4. Goal derivation follows emit chains up to the cascade depth cap (section 5.1).
5. The trap wait limit is 5 seconds of game time (section 5.4).
6. Rates are counted by their round budget (rate times the deadline, minus what's been made), and a state that is unwinnable only because too little time is left isn't a supply trap (section 5.3).
7. A trap with a witness blocks the version like a Refuted claim; a searched result doesn't block (section 5.4).
8. Outside the subset, Proved is allowed when tapes win every served seed; Refuted isn't, and an unwinnable search gives Unknown (section 6).
9. `Review` gains a `coverage` field (section 6).
10. Every fact is `exact`, `bound` or `hint`, and no claim may rest on a hint (section 7.1).
11. The parity order Proved, then Sampled at or above the floor, then Unknown, with a drop from Proved to Sampled counted as a parity failure (section 8.1).
12. The mapping of prototype verdict words to claim classes for the baseline (section 8.2).
13. `together` games are planned one seat at a time with the kid bot on the others, rotating (section 9.1).
14. A side under `each-player` or `teams` is Proved when the planner on its seats wins against the kid bot on every other seat, on every served seed (section 9.1).
15. Start-point distance sums within 10% for interchangeable seats (section 9.2).
16. Fairness runs of 20 seed pairs with every seat rotation, and a win-share band of `0.6/n` to `1.4/n` (section 9.3).
17. Out-of-band fairness blocks in interchangeable recipes and warns in asymmetric ones (section 9.3).
18. "Needs everyone" in a `together` game is an information finding (section 9.4).
19. The pigeonhole split count is a hint for stalemate search, offered only when no move edge connects different sides' stocks, and no supply count certifies a winner (section 9.4).
20. Under a ranked `end`, playing on for rank counts as a way to win, so an impossible threshold is an information finding rather than a trap (section 9.4).
21. The goose walkthrough's fix is the `too-few-left` lose rule (section 11.1).
22. The fix search offers supply-trap fixes in the order: end when unwinnable, give the sink a way out, add supply (section 11.1).
23. The Lumen lane at about 119 working days, 84 before wave 1, with a planning range of 100 to 140 (section 10), as carried into build-plan.md section 5.2.
24. Ember Hill's `coins` and `hearts`: tracked only if engine-flexibility.md section 13 item 7 is adopted (stats nothing writes are constants per template, so a `by` that reads one is bounded by the largest start value with its sign). The default here is section 3.3 as written, so they're untracked and Ember Hill's coin and heart goals are Sampled (section 7.2).
25. With no deadline, `rate-budget` uses a seed-fixed schedule's length as its horizon (section 7.2).
26. Sandbox recipes record `NoGoal` and skip every goal check (section 5.1, rules.md section 11).
27. Bot actions for the `code` and `bag` schemes, with candidates read from the recipe's rules and combine rules, built in LUM-6L with wave 2 (section 10.1).

Still to measure:

- The cost of the static pass per version, first in the blocks spike (P0-8, H6), and of the trap-seeking bot per version, first in LUM-5 (section 10).
- The baseline class of each demo, by running each prototype check on seeds 1 to 8 (section 8.2).
- How many open-prompt games land in the subset, from the `coverage` field over the open-ended eval (engine-flexibility.md section 7.5).
