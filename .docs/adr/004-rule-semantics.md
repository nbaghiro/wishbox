# ADR 004: Rule semantics

- **Status:** Accepted (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** spec/rules.md (the definition); plan-review H2 (plan-review-2026-12-24.md);
  spec/slots-and-graphs.md sections 3 and 5, the slot and graph atoms (adopted as written);
  spec/abi-v1.md 5.4, 6.2 and 9.2 (adopted as written); build-plan.md B1, B2 and B14;
  engine-readiness-2026-12-25.md sections 3 and 7.

Naib accepted the ADR 004 defaults listed in engine-readiness section 7: 8 waves and 1,024
firings per step, breadth-first waves, `touch` once per contact, a win standing on a same-step
tie, and `becomes` taking its first value at load. Anything else still Proposed in the sources is
in "Still open".

## Context

The recipe is eleven generic blocks over a registered vocabulary (D20), so goals, stories, shops
and quizzes are all rules, and Lumen has to read every one. Plan-review H2 found rules had no
defined meaning: conditions were free strings in four forms, order fell back to model-written
ids, win and lose had no tie rule, and emitted events waited a step per link, so a dead beetle
could still bite. rules.md answers H2, and this ADR records it as the contract SCH-1, SCH-10,
SIM-3 and SIM-6 build against. Where this summary and the spec differ, the spec wins (O18).

## Decision

### 1. References and selectors

- Every stored reference is a typed `Ref<K>` field holding an id. No stored string carries a
  path or an expression. rules.md section 1 is the one list of `Ref` domains.
- Stored selectors are objects with a `sel` field (rules.md 1.1; return types and cardinality in
  things-and-players.md 4.1). They iterate in things-and-players.md 4.3's fixed order, empty sets
  do nothing, and tombstones are never members. `viewer` is valid only in the View block.
- A stat reference is `{ stat: Ref<"stat">, of?: Selector }`; a missing `of` defaults by owner
  kind as things-and-players.md 3.2 says.
- The selector `{ sel: "event", field: "item" | "with" }`, written `event(<field>)`, reads an
  event's instance fields (slots-and-graphs.md 3.3).

### 2. Condition trees

A condition is a typed JSON tree, the only stored form, and an opaque value to ops (a `set`
replaces the whole tree). Shapes are in rules.md 2.1:

| Type | Nodes |
|---|---|
| `Num` | literal, `{ stat, of? }`, `{ agg: "sum" \| "min" \| "max", over }`, `{ agg: "count", of }`, `{ event: <numeric field> }`, `{ code: [...] }`, `{ query: <numeric query> }`, `{ math: "+" \| "-" \| "*" \| "min" \| "max", args: [Num, Num, ...] }` |
| `Bool` | literal, `{ agg: "any" \| "all", of, where }`, `{ match: <field>, is }`, `{ atom: <condition atom>, ...params }`, `{ cmp, l, r }`, `{ and: [...] }`, `{ or: [...] }`, `{ not }` |

- A rule's `if` is `Bool`. Atom parameters take their domains from the registry entry.
- Non-numeric event fields (`Ref<K>` or enum) are read only through `match`.
- `count` and `sum` of an empty set are 0, `any` is false, `all` is true. A `min`, `max` or stat
  read through an empty selector has no value, and the comparison containing it is false.
- No division. Arithmetic saturates and is totalised (abi-v1.md 2.5), so it can't produce NaN.
- Conditions read state as it is at that point in the cascade and never write. `chance` draws
  from the rule's rank-keyed stream.
- The adopted slot and graph atoms: `in-slot`, `slot-is-full`, `at-node`, `at-ending`,
  `node-unlocked`, and the set query `contents(slot, of?, thing? | tag?, pick?)` in put-in order.
  Counts are `count(contents(...))`; there is no count atom.

### 3. The text form

The model and the studio may write conditions as text. `schema.wasm` parses it in two stages:
the grammar in rules.md 2.2 gives exactly one untyped parse per accepted string, then resolution
gives each node its meaning from its position's domain. A printer gives one canonical text per
tree. The text is never stored.

- Lexical rules: binary minus needs a space on each side (names contain hyphens); `of` is
  reserved and binds tightest; `tag:`, `player:` and `team:` are prefixes only with nothing
  after the colon; a named argument has a space after its colon; a call is a name directly
  followed by `(`.
- Calls resolve as aggregates, then selector functions, then registry atoms, and the registry
  build keeps the names apart. A bare name means what its position's domain asks for.
- Parse errors name the position and the nearest legal token.

### 4. Rule shape and order

```ts
type Rule = {
    id: Id;                              // Ref<"rule"> points here
    rank: Rank;                          // order key and random stream key, set by the schema
    label?: Ref<"text">;
    phase?: "first" | "main" | "last";   // default "main"
    priority?: number;                   // Range(-10, 10, 1), default 0, higher first
    when: Trigger;
    if?: Cond;                           // beside `when`, never inside it
    do: Action[];                        // ordered collection, each with id and rank
};
type Trigger =
    | { event: Ref<"event">; ...filters }       // filters per event kind, rules.md 4.2
    | { every: Seconds; on: Selector }
    | { becomes: Cond; each?: Selector };
```

- Rules run in the total order `(phase, priority, rank)`. Actions, transitions, `combine:
  "first"` behaviours and due schedule rows run in rank order. Ranks are unique in every ordered
  collection (things-and-players.md 7.1), so no run-time order falls back to an id. A rename
  changes the id and keeps the rank.
- Random streams are keyed by purpose tag and rank (A2).
- Validation warns when two rules in one phase and priority write one stat on one event.

### 5. One step

The nine step phases are rules.md 4.1's table, which the other specs cite. Events raised in
phases 1 to 6 form wave 0. Phase 3 runs condition transitions, then graph condition edges. Phase
7 runs: the cascade; the module pass, once, counting as one wave (ADR 005); the cascade resumed
from the pass's events; then the `becomes` wave and the cascade it starts. Phase 8 resolves
outcome claims.

- **The cascade.** For each wave, every rule in total order takes the wave's matching events in
  wave order, binds `self` and `other`, checks `if`, and runs its actions in rank order. Machine
  event transitions, then graph event and choice edges, run as phase `first` entries. Actions take
  effect at once; the events they raise go into the next wave.
- **Breadth-first.** Everything in one wave is simultaneous: a beetle brought to 0 health in the
  same wave as its bite still bites, unless the bite checks `hp > 0`.
- **Coalescing.** One `stat-changed` per owner and stat per wave. `stat-zero` and `stat-max` fire
  on the crossing, once per owner and stat per wave.
- **Machines and graphs.** A machine takes at most one transition per wave. A graph owner takes
  at most one edge in phase 3 and one per wave, the first in rank order that can be taken.
- **Caps.** At most 8 waves per step, the module pass and the `becomes` wave counting as one
  each, and at most 1,024 rule firings per step (one per rule, event and passing condition).
  Reaching either is a terminal fault (D12), `WaveDepth` or `FiringCap` (abi-v1.md 5.4).
  Validation builds the event graph (rules, transitions, graph edges, module nodes) and rejects
  any cycle and any chain longer than the cap, so the run-time cap is a backstop.
- **Next step.** A spawn is a member of selectors at once but has no contacts and is invisible
  to spatial queries until after the next Movement. Movement commands and a new state's
  behaviours apply next step. Spatial queries see positions as this step's Movement left them.

### 6. Events, `self` and `other`

Each event kind declares its parties in its registry entry; the core table is rules.md 4.2, with
slots-and-graphs.md 3.2 and 5.5. `other` is always an instance, at most one; a player party is
reached through `instigator` or `owner(other)`.

- **`touch` once per contact:** raised in the step two bodies start to overlap, and again only
  after they separate and overlap again. A spawned instance's first step with contacts counts as
  a start. `hit`, `crushed`, `collect` and `hurt` follow the same timing. The contact set is
  state (abi-v1.md 9.2 section 6). "While touching" is a condition, not repeated events.
- `touch` matches an unordered pair both ways, and `self` is the party matching `a`.
- One slot action raises `slot-taken`, `slot-put`, then `slot-full`; `combine` raises `removed`
  per input, then `spawned` and `slot-combined`; a refused slot action raises nothing.
- `choice` carries `control`, `verb` and, by verb, `option`, `item` or `item` and `with`
  (ui-and-brand.md 2.5, abi-v1.md 6.2).

### 7. `becomes`

A `becomes` rule fires once, in the `becomes` wave, on the step its condition turns from false
to true, and isn't re-evaluated within the step. Without `each`, `self` is `game`.

- **First value at load.** `load` evaluates every `becomes` condition before step 0, and that is
  step 0's previous value. A member that appears later takes its first value at the `becomes`
  check of its first step, without firing. Previous values are state (abi-v1.md 9.2 section 14).
- Validation reports a goal (a `becomes` rule claiming `win` or `lose`) that is true at load.

### 8. Outcome claims and ties

`win`, `lose` and `end` record claims; nothing ends mid-cascade. Phase 8 resolves them: no claims,
play continues; only `win` or only `lose` for a side marks it `won` or `lost`; **both for one side
in one step, the win stands**, and Lumen records every seed whose outcome depended on the tie.
Claims for different sides follow things-and-players.md 6.3. A game ends at most once. There is
no separate goal type or outcome block (D20).

### 9. Tombstones

`remove` makes a tombstone until the end of the step (rules.md 5). It leaves every selector,
`count` and query at once. An event already bound to it still runs and can read its stats; later
queued events naming it are dropped, except `removed`. Actions on it are no-ops. Its held items
are removed with it in put-in order, each raising `slot-taken` (`how: remove`) then `removed`.
It's freed at the end of the step, and its generation and spawn key aren't reused in the round.
The module pass follows the same rules as a later wave.

### 10. Cost and population

- **Work units.** Every atom, action, query, behaviour, transition and graph edge declares
  `base + perTarget × targets` (`perCandidate` for queries) in its registry entry, in the same
  unit as module fuel, charged exactly and equally on every target.
- **Block budget.** Rules, transitions, behaviours, schedule rows, graph edges and spawn queries
  share `[fuel] block_step`, which the tier 3 stress suite sets. Overrun is `BlockBudget`.
- **Admission.** A static worst case from the caps (live instances per template within the
  2,000 cap, times selector fan-out, times events per wave) admits the recipe if it fits with a
  margin; otherwise the C5 stress suite runs, and the measured cost extrapolated to the caps must
  fit.
- **Population.** The graph of what makes what: spawners, schedule rows, `spawn`, `into` and
  combine `makes` are sources; `remove` and combine inputs are sinks. A multiplying loop with no
  `limit` is rejected and goes to the fix search; one with a limit warns and is stress-run at it.
- **Safety lints** (rules.md 10.1 to 10.3) run in validation: no reward behind random input, the
  text caps per band, and quiz answer sources.

## Reasons

- Typed trees with `Ref` fields are the one form validation, renames, remixes and Lumen can all
  read, and text stays the authoring form, so the model reads and writes one notation.
- Ordering by rank keeps behaviour and random draws stable across renames.
- Same-step waves remove H2's per-link lag. Breadth-first waves make the order of effects
  independent of which rule ran first and keep the cascade analysable.
- Static cycle and depth checks mean an admitted game reaches the run-time caps only through an
  engine bug, which oracle O7 watches for.
- `touch` once per contact is what the goose's steal and catch need: the two still overlap after
  a steal, so a touch every step would fire `catch` at once.
- A win on a same-step tie reads as fair to a child, and the tie is recorded.
- Evaluating `becomes` at load stops a vacuous goal winning at step 0 and stops Lumen's "doing
  nothing loses" check passing on it.

## What it rules out

String conditions, dotted stat ids and partial conditions such as `"> 0"`; any run-time order
from ids or written order; B14's old next-step delivery; depth-first dispatch; a rule action that
calls a module; `touch` on every step of overlap; an outcome decided mid-cascade or a loss beating
a same-step win; division; unbounded spawn loops; and rule-heavy recipes skipping admission.

## Tests and gates

| Unit | What checks this ADR |
|---|---|
| SCH-1 | Trees round-trip through text; every rules.md 2.2 example parses to its tree; a rename keeps `hash64()` on a replayed tape and changes `simHash`; Ember Hill and `goose-solo` parse |
| SCH-2 | Fuzzed ops never yield an invalid recipe |
| SCH-10 | Cycle and depth checks, module nodes and cross-step paths included; cost admission; population analysis; the `becomes` baseline report; a slot machine built from blocks is rejected (M9); text caps and quiz sources |
| SIM-1 | Rank stream keys (A2) on every target |
| SIM-3 | B1 fault injection including `BlockBudget`, `FiringCap` and `WaveDepth`, same step and phase on every target; B2 permutation and rename hash tests; rules.md 4.3 wave and 5 tombstone tests |
| SIM-6 | Goose and Ember Hill fixtures run as written; one case per allowlisted atom; slots-and-graphs.md 12 cases S1 to S17 and R1 to R14 |
| MEC-1 | B14 harness with rules emitting module events every wave |
| MEC-5, LUM-5 | Oracle O7: long fuzzed play at the caps never faults |
| HAR-8 | Condition-text fuzz target clean for an hour nightly |

## Still open

Proposed (pending Naib) and not covered by their acceptance. Agents build against each default
until they answer. Numbers are rules.md's open decisions.

1. **Other caps (2):** 4 transitions per machine per step; 12 levels and 64 nodes per condition,
   as in `budgets.toml [rules]`.
2. **Phases and priority (3):** `first`, `main`, `last`; priority `Range(-10, 10, 1)`, higher first.
3. **Symmetric touch (5):** once per pair, `self` first in spawn key order, with a warning.
4. **Text never stored (6):** the tree is canonical.
5. **`becomes` with `each` (13):** per member, `self` bound to it, previous value per member, and
   a player member is the instigator.
6. **Quantifier `self` (14):** the body binds `self` to the member and can't reach the rule's own.
7. **`in-state` without the machine (19):** false; validation rejects only a machine id no
   possible template carries.
8. **Numeric action parameters (22):** `by`, `to` and `count` take a `Num` tree where the registry
   allows it, evaluated when the action runs.
9. **Cross-step module cycles (23):** the pass counting as one wave is decided and late delivery is
   fixed by abi-v1.md 9.2 section 19. Default: a loop back to a module across steps, self-loops
   included, is rejected, and each late path warns.
10. **Code literals (26):** packing is fixed by abi-v1.md 6.2. Default: `option` is typed by the
    named Control's scheme, reading it needs a `control` or `verb` filter, and a code compares
    only with a `code(...)` literal.
11. **`hit` and `crushed` (25):** registered as rules.md 4.2 gives; `hit` `skill: true`, `crushed`
    `skill: false`. Their kernel side is ADR 010's.
12. **Schedules (21):** bag rows with `count`, `gap` and `pin`, finishing with the last spawn, and
    `schedule-idle`; also the `path-open` atom (engine-flexibility.md 5.4). Default: as rules.md 8.
13. **Reward lint (8, 16, 24):** a random reward after a skill event warns in the pilot and is
    rejected once shared; paying a stat for a chance is always rejected; a module with `random` is
    a random node.
14. **Text caps (9):** the rules.md 10.2 table, tuned against the lines suite.
15. **Quizzes (10, 17):** sources `bank`, `computed`, `checked` and `fiction`, a second model
    checking the last two, and `graded: true` set by the plan step.
16. **Sandbox opt-in (11):** `meta.goal: "none"` required with no rule that can claim `win` or
    `lose`, forbidden otherwise. O19 and O22 are ADR 016's.

Still to measure: `block_step` and every atom's work-unit cost, from the tier 3 stress suite once
SIM-6 charges work units.
