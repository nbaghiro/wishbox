# Rule semantics: Rule, Behaviour, States and Schedule

Status: proposed spec, written 2026-12-24 to resolve findings H2, M9 (the rule and spawner lint, the text cap and quiz answers) and M13 of `plan-review-2026-12-24.md`. Nothing here is built. It has to be agreed before SCH-1, because the schema, the bytecode and Lumen's facts all follow from it.

What is settled comes from Naib's decisions of 2026-12-24 (engine-flexibility.md sections 5 and 13): eleven generic blocks over a registered vocabulary, with no genre-specific fields. The semantics below are the proposal that makes those blocks well defined. Choices that are product calls rather than engineering ones are marked **Proposed (pending Naib)** and repeated in the open decisions at the end. Every cap and budget number here is a design target, not a measurement; the ones that need measuring say so.

This spec builds on things-and-players.md (findings H3 and M2) and uses its model without restating it: a `Thing` is a template and the game holds instances of it; every stat has an owner kind (section 3 there); selectors are typed and have a cardinality (section 4 there); players, teams and the outcome model are in sections 5 and 6 there; element ids and ordering by `rank` are in section 7 there. Where the two specs meet, this page uses the same names, the same stored forms and the same text forms. Seats, and the `seat-join` and `seat-leave` events, come from kernel-contracts.md section 4.

## 1. References and selectors

There is one way to refer to anything in the stored recipe: a typed field holding an id. No stored string carries a path or an expression (`"hedgehog.apples"` and `"> 0"` both go). The model may write the text forms of selectors and conditions (`tag:beetle`, `apples of owner(other) > 0`); the schema parses them into the stored forms below, and the text is never stored (section 2.2). This is what lets validation, rename sweeps, the remix sweep and Lumen read every rule.

| Ref domain | Points at | Scope |
|---|---|---|
| `Ref<"thing">` | a thing template | recipe |
| `Ref<"stat">` | a stat | recipe |
| `Ref<"tag">` | a tag declared on at least one thing | recipe |
| `Ref<"seat">` | a seat, one of the fixed ids `p1` to `p8` | recipe |
| `Ref<"team">` | a team | recipe |
| `Ref<"rule">` | a rule | recipe |
| `Ref<"control">` | a Control block (a control scheme, ui-and-brand.md section 2) | recipe |
| `Ref<"option">` | an option of a `choose` Control, or a palette entry of a `place` Control (ui-and-brand.md section 2.3) | inside the Control named beside it |
| `Ref<"machine">` | a `States` block | recipe |
| `Ref<"state">` | a state | inside the named machine |
| `Ref<"slots">` | a Slots block | recipe |
| `Ref<"graph">`, `Ref<"node">` | a graph, and a node inside it | recipe, then graph |
| `Ref<"schedule">` | a schedule | recipe |
| `Ref<"space">` | a space | recipe |
| `Ref<"anchor">` | an anchor a space declares (things-and-players.md 8.1) | inside a space |
| `Ref<"event">` | a registered event, or a game-defined event in the recipe's top-level `events` collection (things-and-players.md 7.4) | registry plus recipe |
| `Ref<"text">` | an entry in the recipe's `text` table, which holds the `VisibleText` itself (ui-and-brand.md section 2). Every field that shows text stores one, a plain id with no prefix; a draft may write a literal, which the schema moves into the table (things-and-players.md 7.4) | recipe |
| `Ref<"module">` | a module entry, in the `mod:` namespace (modules-and-blocks.md section 2) | recipe |
| `Ref<"condition-atom">`, `Ref<"action-atom">`, `Ref<"query-atom">`, `Ref<"behaviour-atom">` | a vocabulary entry | registry |
| `Ref<"generator">` | a layout generator, in the `gen:` namespace | registry |
| `Ref<"pack">` | a world pack, in the `pack:` namespace (world-packs.md section 2) | library |
| `Ref<"world">`, `Ref<"finish">`, `Ref<"preset">` | a library world, a finish, and a creature preset (art-pipeline.md section 3, world-packs.md section 2); `look.world` holds a `Ref<"world">` or the pinned `Ref<"pack">` (world-packs.md section 1) | library |

This is the one list of `Ref` domains. things-and-players.md section 7.4 and build-plan.md section 3.1 cite it rather than repeating it, and a new kind is added here first. A field typed `Ref<K>` holds only an id of kind `K` in that scope, and validation reports a dangling one with the nearest existing id of the right kind (things-and-players.md 7.4).

### 1.1 Selectors

A **selector** names a set of instances, players or teams. The list, what each returns and its cardinality are defined in things-and-players.md section 4.1, and this spec uses that list unchanged. Every stored selector is an object with a `sel` field, and every id inside it is a `Ref` field:

| Text form | Stored form |
|---|---|
| `self`, `other`, `game`, `instigator`, `each-player`, `each-team`, `viewer` | `{ "sel": "self" }`, and so on |
| `owner`, `owner(<sel>)` | `{ "sel": "owner", "of"?: Selector }`; without `of`, the owner of `self` |
| `hero`, `hero(<sel>)` | `{ "sel": "hero", "of"?: Selector }`; without `of`, the context player's (things-and-players.md 4.4) |
| `team-of(<sel>)`, `members(<sel>)` | `{ "sel": "team-of", "of": Selector }`, `{ "sel": "members", "of": Selector }` |
| `player:<n>` | `{ "sel": "player", "seat": Ref<"seat"> }` |
| `team:<id>` | `{ "sel": "team", "team": Ref<"team"> }` |
| `<thing id>` | `{ "sel": "thing", "thing": Ref<"thing"> }` |
| `tag:<name>` | `{ "sel": "tag", "tag": Ref<"tag"> }` |
| `nearest(<among>, from: <sel>)`, `in-radius(<sel>, <r>, <among>)` and every other set query | `{ "sel": "query", "query": Ref<"query-atom">, ...params }`, with the parameters from the query's registry entry |

things-and-players.md section 4.1 lists the same stored forms, with each selector's return type and cardinality.

Rules for selectors in rules:

- **Order.** A selector with several members is iterated in the fixed order of things-and-players.md section 4.3: instances by spawn key sequence, players by seat number, teams by rank, and query results by distance and then spawn key. An action on such a selector runs once per member in that order.
- **Cardinality** is checked where things-and-players.md section 4.5 says. A position that needs one owner and gets a selector that can return many is a validation error that names the fix.
- **Empty sets** do nothing, as things-and-players.md section 4.3 defines.
- **Tombstones.** Removed instances are never members (section 5).
- **`viewer`** is allowed only in the View block. In a rule, transition, behaviour or schedule it's a validation error, so no simulation logic can depend on who is watching.

### 1.2 Stat references

A **stat reference** is `{ "stat": Ref<"stat">, "of"?: Selector }`. `of` is resolved when the recipe is validated, by the rules in things-and-players.md section 3.2, which this list copies:

1. **Game stat.** The owner is always the game, and writing `of` is a validation error.
2. **Instance stat** (owner kind `thing` or `tag`). `of` defaults to `self`. The default holds only where `self` is an instance, and every template `self` can be at that point is covered by the stat; otherwise `of` is required.
3. **Player stat.** `of` defaults to `owner`, the owner of `self`. The default holds when `self` is a player (a player's owner is the player, things-and-players.md section 4.1), or when every template `self` can be is `"per-seat"` or a `"one"` template that lists one seat, so the schema can show it always has an owner. Otherwise `of` is required.
4. **Team stat.** `of` defaults to `team-of(owner)`, under the same condition as a player stat.

A rule with no instance or player as `self` (a timer on the game, a schedule event, a `becomes` without `each`) therefore always writes `of` for player, team and instance stats. A read through a selector that can return several owners needs an aggregate (section 2.1). If this list and things-and-players.md section 3.2 ever differ, 3.2 is the definition.

## 2. Conditions

### 2.1 The tree

A condition is a typed expression tree in JSON. It is what the recipe stores and what compiles to bytecode. To ops it's an opaque value (things-and-players.md section 7.1): a `set` on the condition's field replaces the whole tree, and no path enters it, so the operand lists of `and`, `or` and `math` are ordered inside the tree and need no ids.

| Node | Shape | Type |
|---|---|---|
| Literal | a bare JSON number or boolean | `Num` or `Bool` |
| Stat | `{ "stat": Ref<"stat">, "of"?: Selector }`, where `of` selects at most one owner | `Num` |
| Aggregate | `{ "agg": "sum" \| "min" \| "max", "over": StatRef }`, where `over.of` may select many owners | `Num` |
| Count | `{ "agg": "count", "of": Selector }` | `Num` |
| Quantifier | `{ "agg": "any" \| "all", "of": Selector, "where": Bool }` | `Bool` |
| Event field | `{ "event": "<payload field>" }`, for a numeric field, for example `"by"` on `stat-changed`, or `option` on a rule whose trigger fixes it to a `code` Control (below) | `Num` |
| Code literal | `{ "code": [<symbol>, ...] }`, the answer to a code lock, one symbol index per position in entry order; only as the other side of `==` or `!=` with a `code` Control's `option` (below) | `Num` |
| Event match | `{ "match": "<payload field>", "is": <id or enum value> }`, for a field whose registry type is a `Ref<K>` or an enum, for example `{ "match": "option", "is": "b" }` on `choice` | `Bool` |
| Numeric query | `{ "query": Ref<"query-atom">, ...params }` where the query returns a number (`distance`, `path-length`) | `Num` |
| Condition atom | `{ "atom": Ref<"condition-atom">, ...params }`: `has-tag`, `in-slot`, `slot-is-full`, `in-range`, `can-see`, `in-state`, `at-node`, `at-ending`, `node-unlocked`, `schedule-done`, `schedule-idle`, `path-open`, `chance` (`schedule-idle` and `path-open` Proposed (pending Naib), engine-flexibility.md section 5.4; `slot-is-full`, `at-ending` and `node-unlocked` decided (Naib, 2026-12-25), slots-and-graphs.md sections 3.3 and 5.5) | `Bool` |
| Arithmetic | `{ "math": "add" \| "sub" \| "mul" \| "min" \| "max", "args": [Num, Num, ...] }`, at least two arguments | `Num` |
| Comparison | `{ "cmp": "lt" \| "le" \| "eq" \| "ne" \| "ge" \| "gt", "l": Num, "r": Num }` | `Bool` |
| Boolean | `{ "and": [Bool, ...] }`, `{ "or": [Bool, ...] }`, `{ "not": Bool }` | `Bool` |

These are the aggregates things-and-players.md section 3.2 names (`sum`, `min`, `max`, `any`, `all`, `count`). The boolean connectives are spelled `and` and `or` so they can't be confused with the quantifiers `any` and `all`. Operators are stored by name (`lt`, `le`, `eq`, `ne`, `ge`, `gt`; `add`, `sub`, `mul`), so no stored string holds an operator symbol; the text form in 2.2 keeps the symbols, and parsing and printing map one to the other (decided by Naib, 2026-12-30).

Rules for the tree:

- **Non-numeric event fields.** An event field whose registry type is a `Ref<K>` or an enum (`verb` and `control` on `choice`, `option` on `choice` when it comes from a `choose` or `palette` Control, `machine` and `state` on `state-entered`) is never a `Num`. It's read only through an event match, which is true when the field holds the value in `is`; `is` is checked against the field's domain like any `Ref` or enum field, so a dangling option id is a validation error with the nearest id. A field that holds an instance (`item`, `with`) is read through the selector `event(<field>)`, stored `{ "sel": "event", "field": "item" | "with" }`, which returns that instance, at most one, or nothing when the event doesn't carry it, and never through a match. Decided (Naib, 2026-12-25), slots-and-graphs.md section 3.3; things-and-players.md section 4.1 lists it. For bag verbs `other` is already the `item`, so the form is needed mainly for `with`. A field the triggering event can't carry (`option` on `verb: use`) is a validation error, as section 4.2 says.
- **`option` on `choice` takes its type from the Control's scheme.** It's the one event field whose registry type isn't fixed by the event kind. For a `choose` or `palette` Control it's a `Ref<"option">` and is read through an event match. For a `code` Control it's a `Num`, the packed code (ui-and-brand.md section 2.3). The rule's trigger decides which: a `control` filter names one Control, and that Control's scheme gives the type; with no `control` filter, `verb: confirm` gives `Num` (only `code` uses `confirm`) and `verb: select` gives `Ref<"option">` (only `choose` and `palette` use `select`). A rule on `choice` that reads `event(option)`, or filters on `option`, with neither a `control` nor a `verb` filter is a validation error that names the `control` filter as the fix. So a code lock's rule is `{ event: "choice", control: "vault-lock", verb: "confirm" }` with `if: event(option) == code(1, 2, 3, 4)`, and a quiz's rule is `{ event: "choice", control: "quiz-1" }` with `if: event(option) == b`.
- **Code literals.** A code is packed 4 bits per symbol into the lock's `length` nibbles, with the first symbol entered in the most significant one, so a 4-digit lock opened with 1, 2, 3, 4 sends `0x1234`, the number 4660, and a 3-symbol lock opened with 2, 0, 5 sends `0x205`. A rule never writes that number. It writes the code literal `code(1, 2, 3, 4)`, stored as `{ "code": [1, 2, 3, 4] }`, which the compiler packs by the same rule. Validation checks the literal against the Control named by the trigger: it has exactly `length` symbols, and each is below the lock's `alphabet`. A `code` Control's `option` may appear only as one side of `==` or `!=` whose other side is a code literal; a bare number there is a validation error that names `code(...)`, so `event(option) == 1234` can't produce a lock that never opens. The `option` trigger filter for a `code` Control takes a code literal too. Proposed (pending Naib), with the code lock itself (ui-and-brand.md sections 2.3 and 2.5); the packing order is on the tape, so it's fixed before any code tape is recorded.
- A rule's `if` must have type `Bool`. Every parameter of an atom has a domain from the atom's registry entry (`Ref<...>`, `Selector`, `Range`, `Stops`, `Enum`), checked like any other field.
- **Quantifiers.** `where` is evaluated once per member of `of`, with `self` bound to that member; `other` and the event fields keep their meaning. So in `any(each-player, apples >= 2)`, `apples` defaults to the owner of `self`, which for a player is the player (things-and-players.md 4.1). `any` is true when at least one member passes, and `all` when every member does. Proposed (pending Naib): the body can't reach the rule's own `self`; a condition that needs it is written with a query selector instead, such as `count(in-radius(self, 3, tag:beetle)) > 0`, where 3 is in world units (kernel-contracts.md section 1).
- **`in-state` on a template without that machine.** Proposed (pending Naib): `in-state(x, machine, state)` is false for an instance whose template carries no machine with that id, and validation rejects only a machine id that no possible template of `x` carries. So a condition that reads the `chill` machine over every beetle is false for a moth that carries `chill-air` instead, whatever order `and` evaluates its operands in (engine-flexibility.md Appendix A).
- **Container contents.** `contents(slot, of?, thing? | tag?, pick?)` is a set query over a Slots block's held items, returned in put-in order rather than by distance, so "three map pieces in the bag" is `count(contents(bag, tag: map-piece)) >= 3` and there's no count atom. Decided (Naib, 2026-12-25), slots-and-graphs.md section 3.3.
- **Empty sets.** `count` and `sum` of an empty set are 0, `any` over an empty set is false and `all` over an empty set is true. A `min`, a `max` or a stat read through an empty selector has no value, and the comparison that contains it is false, as things-and-players.md section 4.3 says.
- There is no division, so there is no divide by zero. Numbers use the engine's stat number type (engine.md), and arithmetic saturates at the type's bounds.
- `chance` draws from its rule's seeded stream, keyed by ranks (section 3.2), so a rename never changes a draw (A2).
- Conditions read state as it is at that moment in the cascade (section 4.3). They never write.
- Depth of the tree is capped (Proposed (pending Naib): 12 levels and 64 nodes per condition), so the cost of evaluating it is bounded before any selector fan-out.

**Numeric action parameters.** The same `Num` tree is the domain of an action's numeric parameters wherever the action's registry entry allows an expression: `by` on `change-stat` and `move-stat`, `to` on `set-stat`, and `count` on `spawn`. Proposed (pending Naib). The text form is parsed by the grammar in 2.2 in a `Num` position, so `by: "-1 * bite"` is stored as `{ "math": "mul", "args": [-1, { "stat": "bite" }] }`, with `bite`'s `of` defaulting by section 1.2, and `by: "bounty"` as `{ "stat": "bounty" }`. The expression is evaluated when the action runs, with the action's `self`, `other` and event fields bound as for the rule's condition, and it reads state as it is at that point in the cascade. A parameter whose registry entry doesn't allow an expression takes only a literal or a stop from its domain. `move-stat`'s `by` also accepts `"all"`, and an expression that evaluates below 0 moves nothing. How Lumen bounds an expression in `by` is lumen-composed.md section 3.3's rule: one that reads another stat or an event field is sign `any` and unbounded, unless engine-flexibility.md section 13 item 7 (stats that nothing writes are constants per template) is adopted.

### 2.2 The text form

The model and the studio may write a condition as text, in the same forms things-and-players.md uses. `schema.wasm` parses it into the tree, and the tree is what gets stored; the text is never stored. A printer turns any tree back into canonical text, so the model reads rules in the same form it writes them. Parse errors name the position and the nearest legal token.

Parsing has two stages. The grammar below builds an untyped syntax tree, and it has exactly one parse for every string it accepts. A resolution pass then gives each node its meaning from the position it sits in.

```
cond      = or ;
or        = and { "||" and } ;
and       = unary { "&&" unary } ;
unary     = "!" unary | compare ;
compare   = sum [ cmp-op sum ] ;
cmp-op    = "<" | "<=" | "==" | "!=" | ">=" | ">" ;
sum       = product { ( " + " | " - " ) product } ;
product   = term { "*" term } ;
term      = number | "true" | "false" | "(" cond ")"
          | keyword | prefixed | call | name [ " of " target ] ;
target    = keyword | prefixed | call | name ;
call      = ( name | "owner" | "hero" ) "(" [ arg { "," arg } ] ")" ;
arg       = [ name ": " ] cond ;
prefixed  = "tag:" name | "player:" int | "team:" name ;
keyword   = "self" | "other" | "game" | "owner" | "instigator" | "hero"
          | "each-player" | "each-team" | "viewer" ;
number    = [ "-" ] digit { digit } [ "." digit { digit } ] ;
int       = digit { digit } ;
name      = the id grammar, ^[a-z][a-z0-9-]{0,31}$, other than a keyword, "of", "true" or "false" ;
```

Lexical rules that keep it unambiguous:

- Names contain hyphens (`in-state`, `goose-mind`), so a binary minus must have a space on each side. A minus with a digit straight after it and no space is part of a number.
- `of` is a reserved word, and binds tightest: `apples of owner(other) > 0` is `(apples of owner(other)) > 0`.
- `tag:`, `player:` and `team:` are prefixes only with nothing between the colon and what follows (`tag:beetle`). A named argument always has a space after its colon (`from: self`), and the printer writes it that way.
- A `call` is a name, or `owner` or `hero`, followed directly by `(`. `owner` and `hero` without `(` are the plain keywords. A name without `(` is never a call, so recipe ids can't collide with function names.

Resolution:

1. **Calls** resolve by name, in this order: the aggregates (`count`, `sum`, `min`, `max`, `any`, `all`), the selector functions (`owner`, `hero`, `team-of`, `members`), then registry atoms (condition atoms, numeric queries and set queries). The registry build checks that atom names and built-in names don't overlap. `min` and `max` with one argument are aggregates over a stat reference; with two or more they are arithmetic. `code(<symbol>, ...)` is the code literal of 2.1, a built-in that the registry build also keeps clear of atom names. `event(<field>)` reads an event field; in a `Selector` position it's the event selector of 2.1 (`event(with)`), decided by position as step 3 says, so it doesn't collide with `event(option)` in a match. Otherwise the field's registry type comes from the event kind, except `option` on `choice`, whose type comes from the Control the trigger names (2.1). When the type is numeric it's a `Num`; for a `code` Control's `option` that `Num` may only be compared with `==` or `!=` against a code literal. When it's a `Ref<K>` or an enum, it may appear only as one side of `==` or `!=`, the other side resolves in that field's domain (so a bare name is an id of kind `K` or an enum value, never a stat), and the comparison is stored as an event match: `event(option) == b` is `{ "match": "option", "is": "b" }` and `event(option) != b` is `{ "not": { "match": "option", "is": "b" } }`. Any other use of a non-numeric field is an error that names the match form.
2. **Arguments** take positions in the order of the atom's registry parameters, or by name with `name: value`. Each position has exactly one domain, so each argument resolves by its domain, never by looking up which kinds of object happen to have that id.
3. **A bare name** means what its position's domain asks for. In a `Num` position (an operand of a comparison or arithmetic, or the argument of `sum`, `min` or `max`) it is a stat reference with the default `of` from section 1.2. In a `Selector` position it is a thing id. In a `Ref<"machine">`, `Ref<"state">`, `Ref<"schedule">` or other `Ref` position, it is an id of that kind. Anywhere else it's an error that lists the domain.
4. **`name of target`** is a stat reference with an explicit owner; `target` must be a selector.
5. **Keywords, prefixed forms and selector calls** are selectors. In a `Num` or `Bool` position they're an error, and the message suggests `count(...)`, `any(...)` or `<stat> of ...`.

Each tree node has exactly one canonical spelling. Some examples, all used in things-and-players.md or below:

| Text | Tree |
|---|---|
| `apples of owner(other) > 0` | `{ "cmp": "gt", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } }, "r": 0 }` |
| `in-state(self, goose-mind, sneak)` | `{ "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind", "state": "sneak" }` |
| `count(tag:beetle) == 0` | `{ "cmp": "eq", "l": { "agg": "count", "of": { "sel": "tag", "tag": "beetle" } }, "r": 0 }` |
| `max(apples of each-player) >= 2` | `{ "cmp": "ge", "l": { "agg": "max", "over": { "stat": "apples", "of": { "sel": "each-player" } } }, "r": 2 }` |
| `any(each-player, apples >= 2)` | `{ "agg": "any", "of": { "sel": "each-player" }, "where": { "cmp": "ge", "l": { "stat": "apples" }, "r": 2 } }` |
| `event(option) == b` | `{ "match": "option", "is": "b" }` |
| `event(option) == code(1, 2, 3, 4)`, on a rule filtered to a `code` Control | `{ "cmp": "eq", "l": { "event": "option" }, "r": { "code": [1, 2, 3, 4] } }` |
| `nearest(hero, from: self)` (a selector) | `{ "sel": "query", "query": "nearest", "among": { "sel": "hero" }, "from": { "sel": "self" } }` |

A partial condition such as a HUD entry's `when: "> 0"` isn't a condition in this grammar; it's written in full, `carrying of goose > 0`.

## 3. Rules

### 3.1 Shape

```ts
type Rule = {
    id: Id;                  // the reference handle; Ref<"rule"> points here
    rank: Rank;              // order key, assigned by the schema (3.2)
    label?: Ref<"text">;     // what the studio shows; a literal in a draft (things-and-players.md 7.4)
    phase?: "first" | "main" | "last";   // default "main"
    priority?: number;       // Range(-10, 10, 1), default 0; higher runs first
    when: Trigger;
    if?: Cond;
    do: Action[];            // an ordered collection: each action has an id and a rank (M2)
};

type Trigger =
    | { event: Ref<"event">; ...filters }       // filters per event kind, section 4.2
    | { every: Seconds; on: Selector }          // a timer per member of `on`
    | { becomes: Cond; each?: Selector };       // fires when the condition turns true (4.4)
```

`if` belongs to the rule, beside `when`, never inside the trigger.

Goals are rules whose actions include `win` or `lose`, as engine-flexibility.md section 5.3 says; a rule that claims only `end` closes the round and isn't a goal on its own (section 11). There is no separate goal type and no separate outcome block. `win` and `lose` take a `who` selector with the defaults in things-and-players.md section 6.2, and `end` closes the round there too. What this spec adds is that none of them ends the game when it runs: each records an **outcome claim**, and claims are resolved once per step after the cascade (section 4.5).

### 3.2 Order, ids and ranks

Rules use the identity and ordering scheme of things-and-players.md section 7, with no second scheme beside it. `id` is the reference handle, generated for nested elements by section 7.2 there. `rank` is the order key of an ordered collection, section 7.1 there. There is no separate `key` field.

- **Rules are an ordered collection.** Each rule carries a `rank`, which the schema assigns when the rule is added (at the end, or where the op's `after` says) and which a rename never touches. Rules run in the total order `(phase, priority, rank)`: `first` before `main` before `last`, higher priority first within a phase, then by rank.
- **The same order holds inside blocks.** Actions in `do` run in rank order. A machine checks its transitions in rank order. `combine: "first"` takes the first behaviour in rank order that returns a movement. Schedule rows due in the same step fire in rank order.
- **Ranks are unique** in every ordered collection. The complete list is things-and-players.md section 7.1's, and this spec doesn't keep a second one. The ones that matter most here are those that run or draw random numbers: rules, actions, transitions, behaviours, schedule rows, and the top-level `states`, `spawners`, `schedules` and `modules` (the module pass runs modules in rank order, modules-and-blocks.md section 4.2). The rest of 7.1's list carries ranks for compiled indices, drawing order, iteration and the indices a `choice` seat event carries: things, stats, HUD entries, panels, `controls`, teams, bag-row entries, weighted `make` lists, slot combine rules, `choose` options and `place` palette entries, graph edges, the top-level `slots` and `graphs`, a Slots block's `start` entries, and graph nodes and the states in a States block (for compiled indices only), as decided on 2026-12-25 (slots-and-graphs.md section 7.1). The schema never generates two equal ranks, and validation rejects equal ranks, so no run-time order ever falls back to an id. Ids only order canonical storage in collections that have no rank (things-and-players.md section 7.1).
- **How ranks are allocated** (an `add` with `after`, a `set` on `rank` with a position value) is things-and-players.md section 7.1.
- **Random streams.** `rank` does for blocks what `linkKey` does for mechanics in build-plan A2 and B2. A rule's `chance` draws from the stream keyed by the purpose tag `rule` and the rule's rank; a transition's from the States block's rank and the transition's rank; a spawner's or schedule's from its own rank, plus the spawn ordinal as A2 says.

Because of that:

- Renaming a rule changes its `id`, through the `rename` op that sweeps every `Ref` (things-and-players.md 7.4), and leaves its rank, so order and random draws stay the same. That is what the rename step of the reachability test (things-and-players.md 7.6) checks.
- The written order of rules, and the alphabetical order of their ids, mean nothing.
- Copying a preset into a game allocates ranks after the game's last rule, in the preset's own order, so the preset's internal order survives.
- A remix keeps ranks.
- Moving a rule is a `set` on its rank. That's a real edit: it can change the order and the rule's draws.

The model sets `phase` and `priority` only when the order matters. Validation warns when two rules in the same phase and priority write the same stat on the same event, since their order then rests on rank alone, which is the order they were added in.

## 4. One step

### 4.1 Where rules sit in the step

The step phases are those of walkthrough-goose.md section 5 (engine.md 6.3). This table is the source the other specs cite for the step order. Rules run in phase 7, and the cascade below replaces the old rule that emitted events wait for the next step. Module handlers (modules-and-blocks.md section 4.1) run at the points the table names.

| Step phase | Raises events delivered this step |
|---|---|
| 1. Input | Seat by seat in seat order, as the kernel latches them (kernel-contracts.md 4.2): the seat's queued join or leave (`seat-join`, `seat-leave`, kernel-contracts.md 4.3), then its queued choices in arrival order (`choice`, at most 4 per seat, ui-and-brand.md section 2.5; adopted 2026-12-25), then its Pad (`input`, `place`). After every seat is latched, module `onInput` handlers run for seats that pressed a declared input, and their events join wave 0 |
| 2. Clocks and stats | `timer` (from `every`), `stat-zero`, `stat-max`, `stat-changed` from per-second change, `state-timeout`, `schedule-entry`, `schedule-end`, `beat` |
| 3. States | condition transitions (`if`, `after`) run here; they raise `state-entered` and `state-exited`. Then graph condition edges: each graph in rank order, each owner row in owner order, takes at most one edge; they raise `leave-node`, `enter-node` and `graph-ended` (slots-and-graphs.md section 5.2) |
| 4. Behaviours | module `onStep` handlers at the start of the phase, whose events join wave 0; then behaviours, atoms and module `onSteer` alike, which only set desired velocity and raise nothing (section 6) |
| 5. Movement and collision | none |
| 6. Contacts | `touch`, `hit`, `crushed`, `collect`, `hurt` from the collision pass (kernel-contracts.md section 2.4); then module `onContact` handlers, whose events join wave 0 after the kernel's contact events |
| 7. Rules | graph event and choice edges run in each wave as phase `first` entries, after the machines' event transitions, ordered by graph rank and then edge rank (slots-and-graphs.md section 5.2); the cascade (4.3), then the module pass (modules-and-blocks.md section 4.2), which counts as one wave, then the cascade resumed from the pass's events, then the `becomes` wave (4.4) and the cascade it starts |
| 8. Outcome | outcome resolution (4.5) |
| 9. Frame | none |

### 4.2 `self` and `other` per event kind

Every event kind declares its two parties in its registry entry, and carries `instigator` in its payload by the rules of things-and-players.md section 4.2. The core set, with filters in text form:

| Event | Trigger filters | `self` | `other` |
|---|---|---|---|
| `touch` | `a: Selector`, `b: Selector` | the party matching `a` | the party matching `b` |
| `hit` | `by: Selector`, `on?: Selector` (Proposed (pending Naib), kernel-contracts.md section 2.4) | the Projectile | the body it hit; none for static geometry |
| `crushed` | `who: Selector`, `by?: Selector` (Proposed (pending Naib), kernel-contracts.md section 2.4) | the pinned body | the body pinning it; none when static geometry alone pins it |
| `collect` | `by: Selector`, `item: Selector` | the collector | the item |
| `hurt`, `defeat` | `who: Selector`, `by?: Selector` | the one hurt or defeated | the source, if any |
| `stat-zero`, `stat-max`, `stat-changed` | `stat: Ref<"stat">`, `of?: Selector` | the stat's owner (an instance, a player, a team or the game) | the `self` of the rule whose action made the change, when that is an instance; otherwise none |
| `removed` | `who: Selector` | the removed instance (a tombstone) | the `self` of the removing rule, when that is an instance; otherwise none |
| `spawned` | `who: Selector` | the new instance | the `self` of the rule whose `spawn` made it, when that is an instance; none for a top-level spawner or schedule row |
| `timer` (`every`) | `on: Selector` | the member whose timer fired | none |
| `seat-join`, `seat-leave` | `player?: Selector` | the seat's player | none |
| `input`, `place` | `player?: Selector` | the player's `hero`, or the placed instance for `place` | none |
| `choice` | `control?: Ref<"control">`, `verb?`, `option?`, `player?: Selector` (adopted 2026-12-25, with ui-and-brand.md section 2.5) | the player's `hero` | the item in `item` for bag verbs, when it's an instance; otherwise none |
| `state-entered`, `state-exited`, `state-timeout` | `machine`, `state` | the machine's owner | none |
| `slot-full` | `slot: Ref<"slots">`, `of?: Selector` | the container's owner | the item whose arrival filled it |
| `slot-put` | `slot`, `of?`, `item?: Selector` | the container's owner | the item put in |
| `slot-taken` | `slot`, `of?`, `item?` | the container's owner | the item taken out (a tombstone when it left by `remove` or `combine`); field `how`: `take`, `move`, `swap` or `remove` |
| `slot-combined` | `slot`, `of?`, `makes?: Ref<"thing">` | the container's owner | the new item |
| `schedule-entry`, `schedule-end`, `beat` | per kind | `game`, or the owner of the schedule | none |
| `enter-node`, `leave-node`, `graph-ended` | `graph: Ref<"graph">`, `node?: Ref<"node">`, `of?: Selector` | the graph's owner | none; `enter-node` carries `from` and `leave-node` carries `to` |
| custom (`emit`) | `event` | the emitting rule's `self`, unless the `emit` action sets `self`. A module's emit has the handled instance as `self`, or `game` for a module on the game, unless `ctx.emit` passes `parties` (modules-and-blocks.md section 3.1) | the emitting rule's `other`, unless the `emit` action sets `other` to a selector that returns at most one instance. A module's emit has no `other` unless `parties` sets one, which must be an instance |

The slot and graph rows are decided (Naib, 2026-12-25); slots-and-graphs.md sections 3.2 and 5.5 give the order one action raises them in, when `slot-full` fires and who the instigator is, and section 5.2 there says which owners a graph event applies to.

**`other` is always an instance.** This page uses things-and-players.md section 4.1 unchanged, where `other` returns an instance, at most one, and nothing for one-party events. So when the party that caused an event is a player, a team or the game (a rule whose `self` is the game draining a player's lives, a player stat that a clock changes), `other` is empty. The player who caused it is still reachable: `instigator` carries the credited player for every event raised by an action (things-and-players.md 4.2), and `owner(other)` gives the owner of an instance party. Validation type-checks a stat read through `other` as a read on an instance: `apples of other` needs `apples` to be an instance stat, and a player stat goes through `owner(other)` or `instigator`. An `emit` that sets `other` to a player, team or game selector is a validation error that names those two forms as the fix.

**`choice` fields.** The `choice` event kind is adopted (Naib, 2026-12-25); its fields follow ui-and-brand.md section 2.5, which owns the verb table. A `choice` event carries `control` (a `Ref<"control">`), `verb` (one of `select`, `confirm`, `pick`, `use`, `drop`, `combine`) and, by verb, `option` (a `Ref<"option">` for `select`, or for `confirm` on a `code` Control the packed code as a number, typed from the trigger's `control` or `verb` filter by section 2.1), `item` (a slot item, an instance), or `item` and `with` (the selected item and the second one, for `combine`). These are the event fields a condition reads with `event(...)`, and `control`, `verb` and `option` are also trigger filters, so `{ event: "choice", control: "quiz-1", option: "b" }` and `event(option) == b` both type-check against them, and a code lock's rule compares `event(option)` with a code literal, `code(1, 2, 3, 4)` (section 2.1). Validation rejects a filter or a field read that the verb can't carry, such as `option` on a rule filtered to `verb: use`. A rule on `choice` with `verb: use` is how a recipe says what using a bag item does, and validation flags a bag whose widget offers `use` when no rule reads it (ui-and-brand.md 2.5). The kernel raises a `choice` only for an interaction that is open for that seat and an option that is enabled; it drops the rest at latch time.

`seat-join` carries the seat's controller (`pad` or `cpu`) and `seat-leave` carries the reason (quit, disconnect or timeout), both readable as event fields. Their instigator is the seat's player. Seats present when play starts are recorded as joins at step 0 (kernel-contracts.md 4.3), so `seat-join` rules run in step 0's cascade for every starting seat.

**Touch is raised once per contact.** Decided (Naib, 2026-12-25, ADR 004 defaults): the collision pass raises `touch` for a pair in the step the two bodies start to overlap, and not again while they stay overlapped. Once they have separated, a new overlap is a new contact and raises `touch` again. A spawned instance's first step with contacts counts as a start, so a prize spawned on the hero raises one `touch` in its first step with contacts. `hit`, `crushed`, `collect` and `hurt` from the collision pass follow the same timing. The goose's steal and catch depend on this: right after a steal the goose and the hedgehog still overlap, and a `touch` on every step of overlap would fire `catch` at once (walkthrough-goose.md sections 5 and 6). A rule that needs "while touching" reads it as a condition, through `in-range` or a query, not as repeated `touch` events.

**Touch is matched both ways.** The collision pass reports each touching pair once per contact, as an unordered pair. A rule with `a: A, b: B` matches the pair `{x, y}` when `x` is in A and `y` is in B, or `y` is in A and `x` is in B, and `self` is always the one that matched `a`. So `{ event: "touch", a: tag:beetle, b: spring }` has the beetle as `self` whichever order the collision pass found them in, and Ember Hill's bite removes `self`, the beetle. When both orientations match (A and B overlap, as in "two snowballs touch"), the rule fires once, with `self` the one that comes first in spawn key order; validation warns about overlapping `a` and `b`. Proposed (pending Naib): once per pair rather than once per orientation.

### 4.3 The cascade

Events are delivered in **waves** within the same step:

1. Wave 0 holds every event raised in step phases 1 to 6 of this step, in phase order, and within a phase in the order the kernel raised them (contacts sorted by the pair's spawn key order, things-and-players.md 4.3), with events from module `onInput`, `onStep` and `onContact` handlers after the kernel's own events of that phase (4.1). It also holds module-bound events delivered late from the last step (below), which only the module pass reads.
2. For each wave, every rule runs in the total order of 3.2. For each rule, the wave's events that match its trigger are taken in wave order, `self` and `other` are bound, the condition is evaluated, and if it passes the actions run in rank order.
3. Actions take effect at once: a stat write is visible to the next rule in the same wave. Events raised by actions (stat crossings, `removed`, `emit`, `state-entered`) go into the next wave.
4. `stat-changed` is coalesced: one event per owner and stat per wave, carrying the value at the start of the wave and the new value. `stat-zero` and `stat-max` fire on the crossing (from above 0 to at or below 0, from below max to max), once per owner and stat per wave.
5. Event transitions in a `States` block (`on: <event>`) run in the cascade as if they were rules in phase `first`, ordered by the States block's rank and then the transition's rank. A machine takes at most one transition per wave and at most 4 per step (Proposed (pending Naib)).
6. The cascade ends when a wave is empty, or at the depth cap.
7. Then the **module pass** runs once (modules-and-blocks.md section 4.2): each module with pending bound events, in rank order, is called once with them. It counts as one wave. Events it raises go into a resumed cascade, which runs from step 2 until a wave is empty, and then the `becomes` wave of 4.4 runs.

**Depth cap.** Decided (Naib, 2026-12-25, ADR 004 defaults): 8 waves per step, counting the module pass as one wave and the `becomes` wave as one. Validation builds the event graph (which triggers can raise which events, through rules, transitions and modules' declared emits, with one node per module as modules-and-blocks.md section 5.1 defines) and rejects any cycle, and any chain longer than the cap, before the game runs. The run-time cap is a backstop: reaching it is a fault (B1), and the long fuzzed play in oracle O7 checks that admitted games never reach it.

**Late delivery to modules.** An event bound to a module that is raised in or after the module pass (by the pass itself, by the resumed cascade or by the `becomes` wave) reaches that module in the next step's module pass, ahead of that step's own events, as modules-and-blocks.md section 4.2 says. The depth check, which counts waves within one step, stops at a module node reached that way, and validation warns about every such path and names it. Cycle detection still follows paths across steps: a loop that returns to a module node across steps, a same-module self-loop included, is rejected like any other cycle, because each lap waits a step and nothing stops the next one.

Within one wave, everything is simultaneous. If a fern's spray brings a beetle to 0 health in the same wave in which that beetle touches the spring, the bite still fires, because the beetle is only removed in the next wave by `beetle-down`. If the game should prefer the spray, the bite rule says so with `if: hp > 0` (`hp` is a beetle stat, so `of` defaults to `self`). Proposed (pending Naib): keep breadth-first waves with this rule, rather than depth-first dispatch, because waves make the order of effects independent of which rule ran first and keep the cascade analysable.

**What is next-step.** Anything that needs physics or a fresh decision waits for the next step, as B14 says:

- `spawn` returns a pending instance. It is a member of selectors and `count` from the moment it is spawned, but it has no contacts and isn't seen by spatial queries until after the next Movement phase.
- `move` commands, and a new state's behaviours, take effect in the next step's Behaviours and Movement phases.
- Spatial queries (`nearest`, `in-radius`, `line-of-sight`) see positions as Movement left them this step.

### 4.4 `becomes` triggers

A `becomes` rule fires on the step its condition turns from false to true. After the cascade, the module pass and the resumed cascade are quiet, every `becomes` condition is evaluated once; those that turned true fire together as one more wave, in rule order, and anything they raise continues the cascade under the same cap. They are not re-evaluated in the same step, so they can't loop. This is the right trigger for goals that depend on several things finishing in any order ("the waves are over and no beetle is left").

- **Without `each`**, the condition is evaluated once, with `self` bound to `game`, so player and team stats in it name their owner (section 1.2).
- **With `each`**, Proposed (pending Naib): the condition is evaluated once per member of the selector, with `self` bound to the member, and the previous value is kept per member. When the member is a player, the event's instigator is that player, so `win` with its default `who` credits them. `{ becomes: "apples >= 10", each: each-player }` is "first to 10" for any number of seats.

**The previous value on the first step.** Decided (Naib, 2026-12-25, ADR 004 defaults): every `becomes` condition is evaluated once when the round is loaded, before step 0's Input phase, and that value is its previous value for step 0. A rule fires only on a change from false to true after that. A member that appears later (a spawned instance, a seat that joins) takes its first value at the `becomes` check of the step it appears in, without firing.

So a condition that is already true when the round starts doesn't fire until it has been false and turns true again. `count(tag:beetle) == 0` is true at load, before the first wave spawns; with this rule it can't win the round at step 0, and Lumen's doing-nothing check can't pass on a vacuous goal. Validation reports any goal (a `becomes` rule that claims `win` or `lose`) whose condition is true at load, since that is almost always a missing guard such as Ember Hill's `schedule-done(waves)`.

### 4.5 Outcome resolution

After the cascade, the module pass, the resumed cascade and the `becomes` wave, the step's outcome claims are resolved:

- No claims: play continues.
- A side with only `win` claims, or only `lose` claims, is marked `won` or `lost`.
- Both `win` and `lose` for the same side in the same step: **Decided (Naib, 2026-12-25, ADR 004 defaults): the win stands.** The kid met the goal within that step, and a loss on the same step (the last heart and the last beetle going together) reads as unfair to a child. Lumen records every seed where an outcome depended on this tie, so the studio can show it.
- Claims for different sides: things-and-players.md section 6.3 decides whether the round ends and how sides are ranked. Under `first-win`, every side marked `won` in the same step shares first place; `last-standing` and `all-decided` follow the rules there, as do `end`, `rankBy`, draws and `left`. This spec only settles the same-side tie above.

A game ends at most once. Claims made after the ending step don't exist, because no further step runs.

## 5. Tombstones

`remove` doesn't delete an instance. It marks it as a tombstone until the end of the step:

- It stops being a member of any selector, `count` or query at once, so `count(tag:beetle) == 0` is true in the same wave the last beetle is removed.
- An event already bound to it still runs, and its stats can still be read through `self` or `other`, so a rule on `removed` can read the beetle's reward value.
- Queued events in later waves that name it as a party, other than `removed` itself, are dropped. A dead beetle can't bite in a later wave or step.
- Actions that target it are no-ops, and a second `remove` does nothing.
- Things in its containers are removed with it, in put-in order, each raising `slot-taken` with `how: remove` and then `removed`. Decided (Naib, 2026-12-25), slots-and-graphs.md section 3.5.
- At the end of the step the instance is freed. Its arena generation and its spawn key aren't reused within a round.
- **The module pass follows these rules as a later wave** (modules-and-blocks.md section 4.2). A pending module event that names a tombstone as `self` or `other` is dropped, except `removed`, which is delivered to the removed instance's modules with the tombstone as the handler's `self`. `onEvent` may read a tombstone's stats, slots and machine but not write them, and `onStep`, `onInput` and `onContact` skip tombstones.

## 6. Behaviours

Behaviours run in step phase 4. A thing's active behaviours are its template's list plus those of each machine's current state. Each one reads the world (positions as last step's Movement left them, stats as the cascade left them) and returns a desired velocity, a facing and an aim. A behaviour entry may also be a module (`module: Ref<"module">`, modules-and-blocks.md section 4.3): its `onSteer` is read-only like any behaviour and returns a velocity only. Its facing follows that velocity, and is kept on `hold()`; it has no aim, so an aim comes from the thing's other entries, combined as below, or there is none. Proposed (pending Naib) there. Several combine by the thing's `combine` setting: `blend` (a weighted sum, normalised to the thing's speed) or `first` (the first entry in rank order that returns a movement). Behaviours never write position, stats or slots, and raise no events, so they can't take part in a cascade.

A behaviour's target is a selector that must return at most one instance (things-and-players.md 4.5). `seek` towards `hero` is valid in a one-seat recipe, where `hero` is one instance; with more seats validation reports it and the fix is `nearest(hero, from: self)`. Two entries using the same atom are fine, because each has its own id (`seek`, `seek-2`) and rank (M2).

## 7. States

A `States` block is a machine on an owner (`on`: the game, a thing template or a tag). Each state lists behaviours and may list rules that are active only while the machine is in that state. Transitions are an ordered collection, each with an id and a rank (things-and-players.md 7.3), and come in two kinds:

- **Condition transitions** (`if`, optionally `after: seconds` in the current state) are checked in step phase 3, in rank order. At most one fires per machine in phase 3.
- **Event transitions** (`on: Ref<"event">`, optionally with `if`) run inside the cascade (4.3), so the goose moves to `flee` in the same step it steals. A machine on an instance takes only events whose `self` is that instance; a machine on the game takes every matching event.

`set-state` is an action with the same effect as a transition. Entering a state resets time in state and raises `state-entered`; `leaveAfter` raises `state-timeout` in phase 2 once the time has passed. State names are `Ref<"state">` fields, and the states are an array of states with ids (M2).

## 8. Schedules

A schedule's rows are data: each row has an id and a rank, a time on its clock (`time` in seconds, `beat` on a declared beat clock, `turn` on a turn counter advanced by an event), and either an event to raise or a spawn to make, with optional `repeat` and per-row stat overrides (M10). Clocks count integer steps, so a row is due in exactly one step.

- Due rows fire in step phase 2, ordered by time and then rank, and their events are in wave 0 of the same step.
- `vary: "seed"` draws from the schedule's own stream once at the start of a round, so the round's plan is fixed and Lumen can read it as a fact.
- **Bag rows.** Proposed (pending Naib), engine-flexibility.md section 13 item 6. A row may spawn a **bag** instead of one template: a list of entries, each with a template, a `count` and a `gap` (seconds between spawns), both ranges `[min, max]`, and optional per-entry `stats` overrides (a keyed collection whose ids are the stats they name, things-and-players.md section 7.2) and a `where` that replaces the row's `where`. A single number is accepted as the one-value range and stored as `[v, v]`, so Appendix A's boss entry (`count: 1, gap: 2.4`) is valid (things-and-players.md section 7.1, proposed there). With `vary: "seed"`, the counts and gaps are drawn and the entries shuffled once at the start of the round from the schedule's stream, so the round's plan is fixed and Lumen reads it as a fact. An entry may carry `pin`, a fraction of the way through the bag (0 to 1), which pins it at that position after the shuffle. The field was called `slot` until 2026-12-25 and was renamed so it can't be confused with the Slots block. The bag's spawns follow on its own clock from the step the row is due, and the row **finishes** in the step its last spawn is made. A spawn that's blocked (`spawn-blocked`) is retried in the next step and still counts towards the row; a row whose spawns can't be made within the round never finishes, and validation warns when the population analysis (9.3) shows that can happen.
- `schedule-end` is raised in the step the last row finishes, after its spawns are made: for a plain row the step it fires, for a bag row the step its last spawn is made. `schedule-done(schedule)` is true from then on.
- `schedule-idle(schedule)` is true in any step where no bag row of the schedule is still spawning, so it's true between bag rows, before the first row is due and after the schedule is done. A plain row is never "still spawning". Proposed (pending Naib).
- Spawns from rows follow the spawn rules in 4.3 and count towards the population analysis (9.3).

## 9. Cost and population

walkthrough-goose.md line 170 says rules have no loops, so their worst case is known. That isn't true: selectors fan out over sets, events cascade, and spawns multiply. The model below bounds all three.

### 9.1 Work units

Every condition atom, action, query, behaviour and transition declares its cost in its registry entry as `base + perTarget × targets touched` (and `perCandidate` for queries, counting candidates tested). Aggregates and quantifiers count one target per member they visit. The unit is the same one module fuel uses (build-plan C3), so one table in `budgets.toml` calibrates both. Costs are charged exactly as they happen, in the same deterministic way on every target.

- **Per-step block budget.** Rules, transitions, behaviours, schedule rows and spawn queries share one budget per step, alongside each module's own fuel. The number has to come from the stress suite on the tier 3 device profile; none is set here.
- **Firing cap.** Decided (Naib, 2026-12-25, ADR 004 defaults): at most 1,024 rule firings per step, counting one firing per rule, event and passing condition. A firing that hits a selector of 100 targets is one firing and 100 targets' worth of work units.
- Exceeding either is a fault (B1). After admission it should never happen, which oracle O7 checks.

### 9.2 Admission

The validator computes a static worst case from the caps: the most live instances of each template (from spawner limits and the 2,000-instance cap), times the selectors each rule touches, times the most events per wave. If that fits the budget with a margin, the recipe is admitted. If it doesn't, the recipe goes through the same stress suite as modules (build-plan C5): every spawner filled to its cap, random kid input for the level's time cap, every parameter at its extremes. It is admitted only if the measured cost, extrapolated to the caps with a margin, fits. Rule-heavy recipes get no exemption, since rules are now the main path.

### 9.3 Population analysis

The validator builds a graph of what makes what: for each template, its sources (spawners, schedule rows and `spawn` actions) and its sinks (`remove`). A rule **multiplies** a template when it can be triggered by an event involving an instance of that template, or by events that one does, and it spawns more of that template than it removes. "Every apple you pick makes two more" is the simplest case.

- A multiplying loop with no limit is rejected. The finding goes to the fix search first, which adds a `limit` (most live instances) to the spawn, then to the model.
- A multiplying loop with a limit is a warning, and the stress suite runs it at the limit.
- Nova's line, when the kid asked for it: "Each apple you pick makes two more, so the garden would fill up and stop. I've set a limit of 30 apples."

## 10. Safety lints over blocks

The module lints in build-plan section 3.5 are extended to rules, spawners and schedules, because blocks can now build the mechanics game-taxonomy.md rules out.

### 10.1 No reward behind random input

Definitions, all computed from the event graph:

- **Random:** a `chance` condition, a spawner or `spawn` with a weighted `make` list, any registry atom marked `random: true`, or a module that declares `random` (modules-and-blocks.md section 5.2): the module's node is a random node, and every event it emits and every write through its needs is downstream of it. Seeded layout variation fixed at the start of a round, including a bag row's shuffle under `vary: "seed"`, is not random input.
- **Reward:** an increase to a stat owned by a player, a team or the game that a win rule, a `Control` cost or a HUD counter reads, an item put into a player's slot, an unlock in a graph, or a spawn of something tagged as collectable by a rule on `collect`.
- **Player-initiated:** a path that starts at `input`, `choice` or `place`, or at a rule that spends a player's stat.
- **Skill event:** an event whose result depends on how the player moves or aims. Each event kind's registry entry carries `skill: true` or `skill: false`, and the default is `false`. In the core set only `touch`, `hit`, `collect`, `hurt` and `defeat` are `skill: true`. Everything else is `skill: false`: `crushed` (a hazard outcome, not something a player achieves; Proposed (pending Naib) with the event itself), `input`, `choice`, `place`, `stat-zero`, `stat-max`, `stat-changed`, `removed`, `spawned`, `timer`, `seat-join`, `seat-leave`, `state-entered`, `state-exited`, `state-timeout`, `slot-full`, `slot-put`, `slot-taken`, `slot-combined`, `schedule-entry`, `schedule-end`, `beat`, `enter-node`, `leave-node` and `graph-ended` (the slot and graph events of slots-and-graphs.md sections 3.2 and 5.5). A module's event is `skill: true` only if its registry entry says so, and that flag is set in registry review, never by the model.

A skill-flagged event counts as a skill event on a path only when both of these hold:

1. It was raised by the kernel's collision pass (step phase 6), or it is a `defeat` raised by a `hurt` that was. The same kinds raised by an action (a rule that defeats or hurts something directly) don't count.
2. Neither party was put at or onto the other by an action on the same path: a `spawn` whose `at` resolves to the other party or its position, or a `move` or teleport to it. A projectile spawned at the shooter and sent across the level counts; a prize spawned on the hero, which touches it next step without the player doing anything, doesn't.

Custom events never count. An `emit` is `skill: false` whatever it is named, and so is `state-entered`, so a path can't pass a skill check by raising its own event. Both are transparent: a path that had a skill event upstream of the `emit` keeps it.

The event graph used here is the one in section 4.3, with one kind of edge added for this lint: from a `spawn` or `move` action to the contact events its instances can take part in. The lint finds every path from a player-initiated event, through a random node, to a reward, and judges each path on its own.

- **Rejected,** if either holds:
  - The path spends a player's stat anywhere before the random node. This is rejected even with a skill event in between, so pay coins, play a round, get a random prize is rejected the same way as pay coins, get a random thing. Proposed (pending Naib): paying for a chance is never allowed, whatever comes between.
  - The path starts at `input`, `choice` or `place` and no skill event sits between that start and the random node. That is the slot machine (`when: input, if: chance(0.1), do: coins +100`), the mystery box picked from a `choice`, and a button that spawns a random prize on the hero.

  Both apply whether the mechanism is written as rules, as a spawner with a weighted list, or as a schedule row.

- **Warning:** no stat is spent, and a skill event sits between the start and the random node, such as a random bonus when a beetle hit by a thrown spray is defeated. Proposed (pending Naib): allowed with a warning in the pilot, rejected once the game is shared.

Several paths can pass through the same random node. Each is judged on its own, and the strictest result applies to the recipe.

The lint covers declared randomness. Chance built from physics (a coin dropped through pegs for a prize) isn't caught by it; the interpret step's safety check reads the intent, and that limitation is stated here so nobody relies on the lint for it.

### 10.2 Text volume per age band

Dialogue, endings, choices and quizzes multiply model-written text. Every `VisibleText` already passes the word lists and the classifier (build-plan E11). On top of that, each band has a cap, counted by the text collector on every version:

| Band | Words per string | Words on screen at once | Words per recipe |
|---|---|---|---|
| `7-8` | 12 | 25 | 300 |
| `9-10` | 18 | 40 | 600 |
| `11-12` | 25 | 60 | 1,000 |

Proposed (pending Naib): these numbers are starting points to tune against the lines suite (build-plan section 6.6), not measurements. "On screen at once" is computed from the View: every widget and panel that can be visible in the same graph node or state. Over the cap, the fix search shortens nothing on its own; the finding goes back to the model with the counts.

### 10.3 Quiz answers

A **graded choice** is any `choice` event whose options can reach different rewards or penalties in the event graph (section 4.3), however the branching is built. That covers a choice node in a graph whose edges lead to different nodes, and equally a `Control` choice with rules or event transitions that read the chosen option (`event(option)` in a trigger filter or a condition). A **reward** is as defined in 10.1. A **penalty** is the reverse: a decrease to a stat a reward could increase, an item taken from a player's slot, a `lose` claim, or the removal of the player's `hero`. Validation computes this from the event graph, so a quiz written as rules gets the same check as one written as a graph, and the model can't skip the check by choosing one form over the other.

A `choice` the plan step read as a quiz is also graded, even when no option changes any stat (a question that only shows "That's right" or "Try again"). The plan step marks it with `graded: true`, stored as the `graded` field of the `choose` Control (ui-and-brand.md section 2.3) or of the graph's choice node, and the model can't clear the mark: no `touches` scope reaches that field (releases-and-turns.md section 2.3). Proposed (pending Naib): the plan-step mark, so a quiz graded only by feedback text still gets its answers checked.

Every graded choice records where its correct answer came from, stored with the version:

| Source | When | Record |
|---|---|---|
| `bank` | taken from a vetted question bank for the band | the bank id and item id |
| `computed` | the engine works it out (sums, counting, spelling against the word list) | the generator id and its parameters |
| `checked` | written by the model | a second model, run separately, answered the question unprompted and agreed with the marked answer and that no other option is also correct; the checker's model id and verdict |
| `fiction` | correctness comes from the game's own story ("the door with the key behind it") | the second model's check that the question needs no real-world knowledge |

A graded choice without a source, or whose check disagreed, fails validation. The fix search swaps in a bank item on the same topic when one exists; otherwise the question goes back to the model once and is then dropped, and Nova says plainly that a question was taken out. Proposed (pending Naib): the source list, and which model does the check.

Where these run: the source record is stored with the version in `answerSources`, outside the recipe (build-plan section 3.1), so the checker's verdict never changes `simHash`. The vetted bank is CON-4's, per band. The second-model check runs as a turn step beside Lumen, only when a version adds or changes a graded choice whose source is `checked` or `fiction`; releases-and-turns.md section 4 gives its model, latency and cost, and build-plan section 3.7 the step.

## 11. Games without a goal

The sandbox and toys family has no goal, which conflicts with engine-flexibility.md section 7.2 ("every game keeps one clear goal") and with "doing nothing must lose" in section 9. The rule here:

- A recipe with no rule that can claim `win` or `lose` is a sandbox. Proposed (pending Naib): it must also say so with `meta.goal: "none"`, which the plan step sets only when the request was read as a toy, so a goal the model forgot is still caught as an error.
- A rule that claims only `end` doesn't make a recipe a goal game. A toy that closes the round after a time limit, or ranks players with an `end` and `rankBy` but has no `win` or `lose`, is still a sandbox and still sets `meta.goal: "none"` (build-plan.md O19 and O22 follow this rule). "Can claim" follows emit chains, as lumen-composed.md section 5.1 does: a rule that emits an event whose handler claims `win` or `lose` can claim it.
- Validation fails a recipe that has a rule that can claim `win` or `lose` and sets `meta.goal: "none"`, and one that has no such rule and doesn't set it.
- Sandbox games skip every goal check: finishable, no trap, doing nothing loses, difficulty band, and the bots' win rates.
- They get the look checks and the performance checks: the budgets in section 9, the stress suite, and long fuzzed play with no fault. Validation and the safety lints in section 10 apply to every recipe, sandbox or not.

engine-flexibility.md section 7.2 and lumen-composed.md section 5.1 say the same: a sandbox has no derived goal, its end-only rules give no goal records, Lumen records `NoGoal`, and no goal claim is made. lumen-composed.md section 5.1 keys its validation sentence on rules that can claim `win` or `lose`, as this section does.

## 12. Worked example

The goose's steal and catch, and Ember Hill's bite, in the draft form the model writes, with conditions and selectors as the trees the schema stores. Rule ids are written by the model, as for every top-level block (things-and-players.md section 7.2). Action ids and every rank are left out: the schema generates the action ids and assigns ranks in written order when it stores the draft, and from then on the stored form carries both.

```json
{
  "stats": [
    { "id": "apples", "on": { "kind": "player" }, "start": 0, "min": 0, "label": "apples-label" },
    { "id": "carrying", "on": { "kind": "thing", "thing": "goose" }, "start": 0, "min": 0, "max": 3 },
    { "id": "kept", "on": { "kind": "thing", "thing": "nest" }, "start": 0, "min": 0 }
  ],
  "events": [ { "id": "stole" }, { "id": "caught" } ],
  "text": [ { "id": "apples-label", "text": "Apples" }, { "id": "honk", "text": "Honk." } ],
  "rules": [
    { "id": "steal",
      "when": { "event": "touch", "a": { "sel": "thing", "thing": "goose" },
                "b": { "sel": "thing", "thing": "hedgehog" } },
      "if": { "and": [
          { "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind", "state": "sneak" },
          { "cmp": "gt", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } },
            "r": 0 } ] },
      "do": [
          { "act": "move-stat",
            "from": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } },
            "to": { "stat": "carrying" }, "by": 1 },
          { "act": "emit", "event": "stole" },
          { "act": "say", "text": "honk" } ] },

    { "id": "catch",
      "when": { "event": "touch", "a": { "sel": "thing", "thing": "hedgehog" },
                "b": { "sel": "thing", "thing": "goose" } },
      "if": { "atom": "in-state", "of": { "sel": "other" }, "machine": "goose-mind", "state": "flee" },
      "do": [
          { "act": "move-stat", "from": { "stat": "carrying", "of": { "sel": "other" } },
            "to": { "stat": "apples" }, "by": "all" },
          { "act": "emit", "event": "caught", "self": { "sel": "other" } },
          { "act": "play-effect", "fx": "feathers" } ] },

    { "id": "win",
      "when": { "becomes": { "cmp": "ge", "l": { "stat": "apples" }, "r": 10 },
                "each": { "sel": "each-player" } },
      "do": [ { "act": "win", "who": { "sel": "self" } } ] }
  ]
}
```

In text form, `steal`'s condition is `in-state(self, goose-mind, sneak) && apples of owner(other) > 0`, the same text things-and-players.md section 9.1 uses.

How the owners resolve, by section 1.2: in `steal`, `carrying` is a goose stat, so it defaults to `self`, the goose; `apples` is a player stat read through `owner(other)`, the player whose hedgehog was robbed. In `catch`, `apples` defaults to `owner`, the player whose hedgehog made the catch. In `win`, `each` binds `self` to each player in turn, and a player stat's default `owner` of a player is that player (rule 3 of section 1.2), so `apples` is that player's count and `who: self` names them; in a solo recipe the default `who` is everyone anyway (things-and-players.md 6.2), and writing it keeps the rule correct when a seat is added.

What changed from the walkthrough's original recipe (walkthrough-goose.md now uses the same owner selectors, under "Owners, not dotted names"): the dotted `hedgehog.apples` and `goose.carrying` became stat references with an owner selector, so a second goose or a second player is a matter of selectors (H3); the conditions are trees; `kept` is declared (it was undeclared in the walkthrough); and `win` uses `becomes`, so it fires on the step the 10th apple arrives whichever rule delivered it. `caught` sets `self` to the goose, so the machine on the goose takes the event. things-and-players.md section 9.1 writes the same win as a rule on `stat-changed`; both are valid, and `becomes` fires only on the crossing.

**`move-stat` is atomic and conserving.** It moves `n = min(by, from - from.min, to.max - to)`, where `"all"` means everything above `from.min`. Both writes happen together, so the total is unchanged: if the goose is already carrying 3 (its max) and the hedgehog's player has 5, a steal moves 0 apples and the player keeps all 5, where the old clamping would have taken one and dropped it. When `n` is 0, nothing changes and no stat event is raised. The rest of the rule still runs, though: in this example a goose already carrying 3 still emits `stole`, says honk and flees with nothing. The `goose-solo` fixture keeps it that way, since the goose can only reach 3 by stealing and fleeing; a recipe that shouldn't flee empty-handed adds `carrying < 3` to `steal`'s condition. `by` must be 0 or more. Source and destination each select at most one owner (things-and-players.md 4.5). `move-stat` neither creates nor destroys stock. The writers that do are the create and destroy edges of Lumen's effect graph (lumen-composed.md sections 3.2 and 3.3): `change-stat`, `set-stat`, a stat clock's `perSecond`, `remove` with or without a harvest, and a module's `change` and `set` needs. That graph also tracks every `move-stat` as a move edge, so it's the one place that answers "who changes this stat" (H5).

**One step with a steal.** At 13.6 s the collision pass reports the pair {goose, hedgehog}. Wave 0: `steal` matches with the goose as `self` and `catch` matches with the hedgehog as `self`; `steal` passes (the goose is in `sneak`), `catch` fails (it isn't in `flee`). The steal moves 1 apple and emits `stole`. Wave 1: the goose's machine takes `on: stole` and enters `flee`; `stat-changed` fires for both stats. Wave 2: `state-entered`, which nothing listens to. The `becomes` check finds the player's apples below 10. The goose starts fleeing in the next step's Behaviours phase.

This version still has the trap H5 describes: once the goose has stashed 3 apples, 9 are left against a target of 10. lumen-composed.md section 11 gives the fix (the `too-few-left` lose rule) and the test cases, and walkthrough-goose.md's `goose-solo` fixture carries it; it's noted here so the example isn't read as finishable.

**Ember Hill's bite and the end of the game.** `hearts` and `coins` are game stats in solo, and `hp` is owned by `tag:beetle`. This excerpt simplifies engine-flexibility.md Appendix A on purpose: Appendix A pays each beetle's per-template `bounty` and costs `-1 * bite` through stat overrides, and here the amounts are the literals 1 and -1. Both are valid stored forms of the same rules; the literals keep the edges tracked, which lumen-composed.md case E2 relies on, and Appendix A's expressions are untracked unless engine-flexibility.md section 13 item 7 is adopted (lumen-composed.md section 7.2).

```json
{ "id": "beetle-down",
  "when": { "event": "stat-zero", "stat": "hp", "of": { "sel": "tag", "tag": "beetle" } },
  "do": [ { "act": "change-stat", "stat": "coins", "by": 1 },
          { "act": "remove", "target": { "sel": "self" } } ] },

{ "id": "bite",
  "when": { "event": "touch", "a": { "sel": "tag", "tag": "beetle" },
            "b": { "sel": "thing", "thing": "spring" } },
  "do": [ { "act": "change-stat", "stat": "hearts", "by": -1 },
          { "act": "remove", "target": { "sel": "self" } } ] },

{ "id": "lose",
  "when": { "event": "stat-zero", "stat": "hearts" }, "do": [ { "act": "lose" } ] },

{ "id": "win",
  "when": { "becomes": { "and": [
      { "atom": "schedule-done", "schedule": "waves" },
      { "cmp": "eq", "l": { "agg": "count", "of": { "sel": "tag", "tag": "beetle" } }, "r": 0 } ] } },
  "do": [ { "act": "win" } ] }
```

In text form, `win`'s condition is `schedule-done(waves) && count(tag:beetle) == 0`.

`self` in `bite` is the beetle, because it matched `a`, so the beetle is removed and the spring stays. The old `win` fired on `schedule-end` and checked the count then, so it never fired if the last beetle died after the last wave was sent; `becomes` fixes that. Its condition is false at load (the schedule hasn't run), so the first-step rule in 4.4 doesn't affect it; without `schedule-done`, `count(tag:beetle) == 0` would be true at load and validation would report it.

Suppose the last beetle reaches the spring with 1 heart left, after the schedule has ended. Wave 0: `bite` takes the heart and removes the beetle, which becomes a tombstone. Wave 1: `stat-zero` on `hearts` fires `lose`, which records a lose claim. The cascade is quiet; `win`'s condition was false at the end of the last step and is now true (the schedule is done and no live beetle remains), so it fires in wave 2 and records a win claim. Outcome: both claims for the one side in one step, so under the proposed tie policy the win stands, and Lumen records the tie for that seed. Under the old next-step delivery, the same chain took four steps and the result depended on which link arrived first.

`schedule-done` is a new condition atom, and needs a registry entry with `move-stat`, `stat-changed`, `state-timeout` and `schedule-end` (M10).

## 13. Changes needed elsewhere

Status 2026-12-24: the items below have been applied in the files they name, except where an item says otherwise. The list stays as the record of what this spec asked for.

These are edits to files this spec doesn't own:

- **things-and-players.md:**
  - Section 4.1: add the stored form of every selector from section 1.1 here, beside the one `owner` example it gives.
  - Section 3.2: point to section 2.1 here for the tree form of the aggregates and the rule that a quantifier binds `self` to each member.
  - Section 7.1: list rules, transitions, behaviours, actions, schedule rows and the top-level `states`, `spawners` and `schedules` as ordered collections, with ranks unique where they decide run order or random streams (section 3.2 here), and say that `rank` is also the stream key A2 asks for.
  - Section 9.1: put `if` at rule level beside `when`, not inside the trigger, and write the HUD's `when: "> 0"` in full, as `carrying of goose > 0`.
  - Sections 6.3 and 12: outcome resolution sits in step phase 8, after the cascade and the `becomes` wave, and the same-side tie is settled here (4.5, proposed).
  - Section 7.4: this spec uses the top-level `events` collection for game-defined events, so that open point can close.
  - Section 4.1: no change to `other`, which this spec now uses as written (an instance, at most one; section 4.2 here). The `self` row should list a team as well, because team stats raise `stat-zero`, `stat-max` and `stat-changed` with the team as `self`.
- **Registry (build-plan section 3.5):** every event kind's entry carries `skill: true | false`, default `false`, set in registry review (10.1).
- **walkthrough-goose.md:** line 170's claim about loops; section 5's "events are seen on the next step"; the recipe's string conditions, dotted stat ids and undeclared `nest.kept`.
- **engine-flexibility.md:** section 5.4's selector list becomes things-and-players.md section 4.1 (`tag:<name>` stays as the text form and is stored as a selector object); `count` in the query row of section 5.4 becomes the built-in aggregate of section 2.1 here; section 6's Ember Hill `bite`, `win` and string condition; and sections 7.2 and 9 for sandbox games.
- **build-plan.md:** section 3.1's rule records (with `rank` and no `key`); B14's "emits queue to the next step" (now: the next wave, same step); A2's stream keys for blocks (ranks, section 3.2 here); and SCH-1's tests (condition trees round-trip through text, every example in section 2.2 parses to the tree shown, a rename leaves the per-step state hash (`hash64()`) of a replayed tape unchanged while the recipe's `simHash` changes, as things-and-players.md section 7.6 step 6 expects, the cycle and multiplier checks, the `becomes` baseline, and the lints in section 10).
- **kernel-contracts.md:** its `seat-join` and `seat-leave` events are placed in sections 4.1 and 4.2 here, and its `hit` and `crushed` contacts (section 2.4 there) are registered in the same two sections (applied).
- **lumen-composed.md section 5.1:** sandbox recipes (section 11 here) have no derived goal; Lumen records `NoGoal` and makes no goal claim.
- **modules-and-blocks.md:** the module pass, late delivery and the handler points are in sections 4.1, 4.3 and 5 here; that spec's sections 4.1 and 4.2 remain the source for the handler contract.
- **releases-and-turns.md section 4:** the quiz answer check as a turn step, with its model, cost and latency (10.3).

## Open decisions

All Proposed (pending Naib):

1. Same-step win and lose for one side: the win stands (4.5).
2. Caps: 8 waves per step, 1,024 rule firings per step, 4 transitions per machine per step, 12 levels and 64 nodes per condition. The block budget itself waits for the tier 3 stress measurement.
3. Three rule phases (`first`, `main`, `last`) and priority as `Range(-10, 10, 1)`, higher first.
4. Breadth-first waves, so a beetle sprayed to 0 in the same wave as its bite still bites unless the rule checks its health (4.3).
5. A symmetric touch fires once per pair, not once per orientation (4.2).
6. The text form is never stored; the tree is canonical (2.2).
7. A removed thing's slot contents are removed with it (5). Decided (Naib, 2026-12-25) with slots-and-graphs.md section 3.5.
8. Random reward after a skill event: a warning in the pilot, rejected once shared (10.1).
9. The text caps per band in 10.2.
10. Quiz answer sources (`bank`, `computed`, `checked`, `fiction`) and the model that runs the second check (10.3).
11. Sandbox games opt in with `meta.goal: "none"` (11).
12. `becomes` takes its previous value from an evaluation at load, so a condition already true at the start doesn't fire until it has been false; validation reports goals that are true at load (4.4).
13. `becomes` with `each`, evaluated per member with `self` bound to it (4.4).
14. A quantifier's body binds `self` to the member and can't reach the rule's own `self` (2.1).
15. Rules, actions, transitions, behaviours, schedule rows, States blocks, spawners and schedules are ordered collections with unique ranks, and the rank is both the order key and the random stream key; there is no separate `key` field (3.2).
16. Paying a player's stat for a chance is rejected even when a skill event sits between the payment and the random node (10.1).
17. A `choice` the plan step reads as a quiz is marked `graded: true` and graded even when its options only change feedback text (10.3).
18. `touch` is raised once per contact, in the step two bodies start to overlap, and a spawned instance's first step with contacts counts as a start (4.2).
19. `in-state` on an instance whose template has no machine with that id is false; validation rejects only a machine id no possible template carries (2.1).
20. `choice` takes `control`, `verb` and `option` filters, with the fields and verbs of ui-and-brand.md section 2.5 (4.2).
21. Bag rows in schedules, when a bag row finishes, and `schedule-idle` (8).
22. A numeric action parameter whose registry entry allows it takes a `Num` expression, evaluated when the action runs (2.1).
23. The module pass counts as one wave toward the depth cap, module-bound events raised after it are delivered in the next step's pass, and a cross-step cycle through a module is rejected (4.3).
24. A module that declares `random` is a random node for the reward lint (10.1).
26. `option` on `choice` takes its type from the scheme of the Control the trigger names (`Num` for `code`, `Ref<"option">` for `choose` and `palette`); a rule that reads it needs a `control` or `verb` filter, and a code lock's answer is written as a `code(...)` literal, packed first symbol in the most significant nibble (2.1, 2.2).
25. The contact events `hit` (a Projectile blocked) and `crushed` (a body pinned), with their parties and filters in 4.2; `hit` is `skill: true` and `crushed` is `skill: false` (10.1; kernel-contracts.md section 2.4).
