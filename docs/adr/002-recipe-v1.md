# ADR 002: Recipe v1

- **Status:** Accepted (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** [build-plan.md](../build-plan.md) D20, D22, sections 3.1 and 3.2, units SCH-1 to
  SCH-10; [engine-flexibility.md](../design/engine-flexibility.md) sections 5.3 and 12 item 1;
  [things-and-players.md](../spec/things-and-players.md);
  [slots-and-graphs.md](../spec/slots-and-graphs.md) (adopted as written, 2026-12-25);
  [rules.md](../spec/rules.md) section 1; [engine-readiness-2026-12-25.md](../design/engine-readiness-2026-12-25.md)
  section 7.

## Context

D20 makes the recipe eleven generic block types over a registered vocabulary, with no field for
one genre, and D22 drops the `dims` field. things-and-players.md works out templates, stat owners,
selectors, players, ids, ranks, paths and layout provenance, and slots-and-graphs.md defines the
last two blocks. SCH-1 types all of it in `crates/schema`, and ops, hashes, the binary layout
and codegen are built on those types, so they freeze in Phase 0. On 2026-12-25 Naib accepted the
ADR 002 defaults (`players` as a top-level section, 4 seats per game and 8 in the ABI, no late
join, ranks as order keys) and adopted slots-and-graphs.md as written.

## Decision

### 1. The Rust types are the source

The recipe is defined once, as Rust types in `crates/schema`: `recipe.rs` for the top level, one
file per block in `schema/src/blocks/`, and `ids.rs`, `refs.rs`, `expr.rs`, `units.rs`, `ops.rs`
and `layout.rs` beside them (monorepo.md). `wbx codegen` (SCH-6) generates the TypeScript, the JSON
Schemas and the model's slices from them. JSON exists only in `schema.wasm`. Fields marked
`#[look]` form the look projection, and everything else is the simulation projection (build-plan.md
section 3.3). Stored enums carry explicit discriminants, and schema types are never cfg-gated (A7).

The shape, abridged. The field lists are build-plan.md section 3.1's, and each block's fields are
in the spec section named in section 2 below.

```rust
pub struct Recipe {
    pub format: Format,                 // "wishbox/1"
    pub pins: Pins,                     // schema, engine_abi, api, compiler, world_pack
    pub meta: Meta,                     // title: Ref<Text> (#[look]), band, goal: Option<NoGoal>
    pub players: Players,               // a top-level section, not a twelfth block
    pub spaces: Keyed<Space>,
    pub things: Keyed<Thing>,           // Thing block: templates only
    pub stats: Keyed<Stat>,
    pub rules: Keyed<Rule>,
    pub states: Keyed<States>,
    pub schedules: Keyed<Schedule>,
    pub spawners: Keyed<Spawner>,
    pub slots: Keyed<Slots>,
    pub graphs: Keyed<Graph>,
    pub controls: Keyed<Control>,
    pub view: View,                     // #[look], except the camera rig fields
    pub events: Keyed<GameEvent>,       // game-defined events: { id, payload? }
    pub modules: Keyed<ModuleEntry>,
    #[look] pub look: WorldLook,
    #[look] pub text: Keyed<TextEntry>, // every VisibleText
}

pub struct Id(String);                  // ^[a-z][a-z0-9-]{0,31}$, or "mod:" plus that
pub struct Rank(String);                // schema-allocated; ordered byte by byte
pub struct Ref<K: RefKind> { id: Id, kind: PhantomData<K> }
pub struct Keyed<T>(Vec<T>);            // every element has `id`; addressed by { id }
pub struct ValueSet<T>(Vec<T>);         // unique scalars, kept sorted; addressed by value
pub type Vec3 = [f64; 3];               // world units, y up; a fixed tuple, replaced whole

#[repr(u8)]
pub enum SeatId { P1 = 0, P2 = 1, P3 = 2, P4 = 3, P5 = 4, P6 = 5, P7 = 6, P8 = 7 } // ABI seat index

#[repr(u8)]
pub enum OwnerKind { Game = 0, Player = 1, Team = 2, Thing { thing: Ref<ThingK> } = 3, Tag { tag: Ref<TagK> } = 4 }
#[repr(u8)]
pub enum Count { Many = 0, One = 1, PerSeat = 2 }

pub struct Thing {
    pub id: Id,
    pub rank: Rank,
    pub count: Count,                   // default Many
    pub seats: Option<ValueSet<Ref<SeatK>>>, // PerSeat, or a One played by one seat
    pub start: Option<Placement>,       // required for One and PerSeat
    pub tags: ValueSet<Ref<TagK>>,      // fixed per template
    pub body: Body,                     // physics mode per body (ADR 010)
    #[look] pub look: Look,
    pub stats: Keyed<StatOverride>,     // { id = stat, stat, start?, min?, max? }
    pub behaviours: Keyed<Behaviour>,
    pub slots: Keyed<SlotsOverride>,    // { id = slots, slots, capacity? }
}

pub struct Players {
    pub seats: Keyed<Seat>,             // 1 to 4 in a recipe; ids p1 to p8
    pub teams: Keyed<Team>,             // empty: every seat plays for itself
    pub outcome: Outcome,               // sides, ends, rank_by
    pub late_join: bool,                // default false
}

pub enum Selector {                     // stored as { "sel": ... }; Itself is `self`
    Itself, Other, Owner { of: Option<Box<Selector>> }, Instigator, Player { seat: Ref<SeatK> },
    EachPlayer, Team { team: Ref<TeamK> }, EachTeam, TeamOf { of: Box<Selector> },
    Members { of: Box<Selector> }, Hero { of: Option<Box<Selector>> }, Thing { thing: Ref<ThingK> },
    Tag { tag: Ref<TagK> }, Query { query: Ref<QueryAtomK>, params: AtomParams }, Game, Viewer,
    Event { field: EventField },
}

pub enum Seg { Field(String), Id(String) }  // "name" or { "id": "..." }; never an index
pub struct Path(Vec<Seg>);
pub enum After { Last, First, Id(Id) }  // `after` absent, null, or { id }
pub enum Op {                           // stored in versions
    Set { path: Path, value: Value },
    Add { path: Path, value: Value, after: After },
    Remove { path: Path },
    Module { id: ModuleId, source: String },
}
pub enum DraftOp {                      // model-only; resolved before validation, never stored
    Stored(Op),
    Place { thing: Ref<ThingK>, count: u32, r#where: SpawnWhere },
    Rename { kind: RefKind, from: Id, to: Id },
}
```

JSON numbers are f64 in `schema`, and the binary recipe rounds them to f32 (abi-v1.md section
2.1). The `Ref` kinds are rules.md section 1's table, the one list; a new kind is added there first.

### 2. Where each part is defined

| Part | Defined in |
|---|---|
| Top-level sections, the block table, ops | build-plan.md sections 3.1 and 3.2 |
| Templates, spawn keys, instance owners; stat owners and `of`; selectors and cardinality | things-and-players.md sections 2 to 4 |
| Players, seats, teams, joins and leaves, outcomes | things-and-players.md sections 5 and 6 |
| Ids, ranks, array kinds, generated ids, `Ref` fields, paths; layout provenance and anchors | things-and-players.md sections 7 and 8 |
| Slots and Graph blocks | slots-and-graphs.md sections 2, 4 and 7 |
| Rules, conditions and their text grammar; module entries | rules.md sections 2 and 3 (ADR 004); modules-and-blocks.md section 2 (ADR 005) |

### 3. Rules every implementer needs

- **Templates and instances.** A `things` entry is a template. `"one"` makes one named instance at
  load, `"per-seat"` one instance per joined seat it covers, made by the seat's join, and `"many"`
  zero or more from spawners and `spawn`. `spawn` of a `"one"` or `"per-seat"` template is a
  validation error. Instances are ordered by spawn key, a round-wide counter that's never reused.
  Instance names (`goose`, `hedgehog@p2`, `apples#7`) are labels for traces and never order, hash
  or seed anything.
- **Stat owners.** Every Stat, Slots and Graph block has an owner kind, and there is one
  copy per owner. Stat ids are unique across the recipe. `of` resolves at validation by
  things-and-players.md section 3.2 and is re-checked whenever a seat, template, tag or trigger
  changes; a default that stops resolving is an error with a fix, never a silent new owner.
- **Players.** `players` sits beside `spaces`, `look` and `text`. Seat ids are fixed, `p1` to `p8`,
  and `p1` is ABI seat 0. A recipe has 1 to 4 seats in the pilot; the ABI reserves 8.
  `late_join` defaults to false, so every seat joins at step 0, and the kernel refuses a later join
  with `LateJoinRefused` (abi-v1.md section 5). A seat that leaves stays left for the round. A
  seat's `hero` names a `"per-seat"` template covering it, or a `"one"` template listing only it.
- **Ids.** Ids match the grammar above and are checked against one reserved-word list, which holds
  `hero`. Top-level blocks, states, graph nodes, teams, `choose` options and `place` palette entries
  take model-written ids, because they're `Ref` targets; a draft that leaves one out fails with
  the path. Other nested ids are generated by things-and-players.md section 7.2 from the element
  kind's hint, deduplicated with `-2`, `-3`, stored, and never regenerated.
- **Ranks are order keys.** `rank` is the one ordering field. The schema allocates it and the model
  never writes a value. A rank is a short string compared byte by byte, with room between any two,
  computed from its two neighbours by one fixed algorithm, so client and server allocate the same
  bytes. The algorithm is SCH-1's to write, and it freezes with the schema. `add` takes `after`
  (absent for last, `null` for first, `{ id }`), and moving is a `set` on `rank` with
  `{ "after": ... }`. There is no `move` op and no whole-collection reorder. The ranked collections
  are listed in things-and-players.md section 7.1 and slots-and-graphs.md section 7.1. Compiled
  indices follow rank, and rank keys the random streams (A2). Canonical storage sorts by rank, or
  by id where there's no rank. A rename never changes a rank, and a remix keeps them.
- **Renames.** Nothing at run time reads an id. A rename leaves `hash64()` unchanged at every step of
  a replayed tape and changes `simHash`, because ids are in the stored simulation projection.
- **Arrays** are keyed collections, value sets, fixed tuples (`Vec3`, `[min, max]`) or positional
  lists inside an opaque value (condition and `Num` trees; a probe's `setup`, `tape` and `expect`),
  which ops replace whole. There are no other positional arrays, no numeric indices, and no
  model-written string is ever an object key. The validator rejects undeclared keys.
- **References** are `Ref` fields only: no dotted ids, selectors as stored objects, and every
  displayable string a `Ref<"text">` into the `text` table.
- **Domains.** Every field has one: `Stops` (each stop with a quantity tag, kernel-contracts.md
  section 1.6), `Range(min, max, step)`, `Enum`, `Ref<Kind>`, `Selector`, `Cond`, `Id`, `Rank`,
  `VisibleText` or `Free`. `Free` is only for coordinates from layout generators or a kid's drag.
  An error names the nearest legal value (E2).
- **Selectors** are typed by what they return and by cardinality, and a position that needs one
  value rejects a selector that can return many (things-and-players.md section 4.5). `viewer` is
  valid only in the View. With one seat, `hero` with no context player is one instance, and adding
  a seat re-checks every such position.
- **Paths and ops.** A path is field names and `{ id }` selectors. Every field is reachable, and an
  opaque value or a fixed tuple is reached as one field. The schema resolves `place` into an `add`
  of a start spawner and `rename` into `set` ops. Each turn's ops become one version with an
  `origin`, undo moves the version pointer, and validation runs on the whole document after every
  op has applied.
- **Layout provenance** is stored. `layout` (generator, version, seed, params) and `resolved` are
  both in the simulation projection. The model never writes `resolved`. A `set` on the generator,
  the seed or a param re-runs the generator in the same op, replaces `resolved`, re-places start
  spawns and checks every `Ref<"anchor">`, and a dangling anchor fails that op. A CI fixture may
  store a hand-written `resolved` under `version: "0"` until its generator exists.
- **Dimension isn't stored,** and a `dims` field is rejected (E9). **Caps:** 2,000 live instances,
  200 ops per version, 8 modules per game, 4 seats, and slots-and-graphs.md section 10's caps; the
  level bound and condition caps belong to ADR 010 and ADR 004.

## Reasons

- Generic blocks with owner kinds let one schema express every family, and adding a vocabulary
  entry never changes a type (D20, D21).
- Typed selectors with cardinality turn "which goose?" into a validation error inside the turn (H3).
- Ranks separate order from naming, so a rename can't reorder rules, shift a random draw or change
  the per-step hash. Paths with no indices stay valid when other elements change (M2).
- Stored provenance keeps review caches honest about which seed made a layout, and lets a kid's
  drag survive a re-resolution where it still fits.
- `players` holds what every game has, outside the genre-free blocks. Four seats keeps the pilot's
  fairness checks and live layer small, 8 in the ABI matches Rally's seat range so a later raise
  needs no ABI change, and with no late join every per-seat instance exists from step 0.

## What it rules out

- `prototypes`, `entities`, template-era goal names, a goal enum and a `dims` field.
- Dotted references, selectors or conditions stored as strings, maps keyed by user strings,
  numeric indices in paths, JSON Patch and a `move` op.
- Ordering anything at run time by id, label or instance name.
- A rule spawning a player's hero, a template's own list deciding which instances own a stat or a
  container, and run-time tag changes.
- More than 4 seats in a recipe, and joins after step 0, unless a later ADR opens them.
- A hand-written TypeScript recipe type, or JSON parsing in `sim.wasm`.

## Tests and gates that check it

- **SCH-1:** corpus recipes round-trip; a `dims` field is rejected; condition trees round-trip
  through text; a rename leaves `hash64()` of a replayed tape unchanged and changes `simHash`;
  Ember Hill, `goose-solo-draft` and `goose-solo` parse and round-trip; A7, E2 and E9 tests; every
  numeric stop has a quantity tag; the Slots and Graph shapes type as slots-and-graphs.md section
  11 says, and its rename cases S14 and R11 pass.
- **SCH-2:** hostile ids and `__proto__` rejected; fuzzed ops never yield an invalid recipe; the
  reachability fuzz test of things-and-players.md section 7.6 (every leaf, every collection, order,
  refs); a dangling anchor fails its op; E8.
- **SCH-3:** look-only ops never change `simHash` (E3). **SCH-5:** migration vectors, including the
  `hero` tag rename. **SCH-10:** Ember Hill and the goose fixtures compile under layout
  `version: "0"`.
- **SIM-2 and SIM-6:** spawn keys and stat rows per owner (B4); slots-and-graphs.md section 12's
  cases S1 to S17 and R1 to R14. **SIM-7:** one-seat and two-seat tapes replay equal on every
  target, and kernel-contracts.md section 4.7's tests refuse a join after step 0.
- **P0-8, the blocks spike,** measures how often models write the selector and stat-reference forms
  correctly and how often cardinality errors fire on first drafts. A miss under releases-and-turns.md
  section 7.3 reopens the selector forms before the schema freezes.

## Still open

Proposed (pending Naib) in things-and-players.md section 12 (numbered as its items) or build-plan.md
section 3.1, and not covered by the 2026-12-25 acceptance. Agents build against the default.

| Item | Default |
|---|---|
| 3. CPU seats | `by: "cpu"` or `"either"`, driven by the hero's behaviours and States block |
| 5. Leaving | Instances and stats kept, pad idle or a CPU for `"either"`, row reads `left`; under `each-player` the side can't win and ranks last (section 6.3) |
| 6 and 7. Named instances, tags | A named instance may be removed and brought back by `respawn` with stats reset; tags fixed per template |
| 8. Spawned owners | `self`'s owner, then `instigator`, then none; a Spawner sets `owner` explicitly |
| 9. Contact instigator | Owner of the later-made party; warn when both can be per-seat |
| 10. Empty selectors | Do nothing; Lumen lints an action that never had a target |
| 11. Game events | Declared in the top-level `events` collection |
| 13 and 14. Priority, `rename` | No `priority` on transitions or behaviours; `rename` is model-only, resolved into `set` ops |
| 15 to 17. Generators | `pins.generators` dropped; re-resolution uses the current build and old builds aren't kept; drags are overrides keyed by resolved element id |
| 18 and 31. Start spawns | Resolved at op time and stored in `placed`, re-placed on re-resolution, drags kept where valid |
| 19. Dangling anchors | The model repairs them in its draft; a studio edit moves to the nearest anchor of the same kind, or is refused |
| 20. Seat start points | Generators declaring a start set make 8 points, the first n fair for n seats |
| 21. `hero` | Reserved; `hero` tags migrated to `hero-tag` |
| 22. Remaining ranks | Teams, bag-row entries and weighted `make` lists are ranked, with section 7.2's id hints; seats keep `p1` to `p8` |
| 23 and 27. Array kinds | Fixed tuples as the fourth kind with the scalar range shorthand; opaque values are exactly condition and `Num` trees and a probe's `setup`, `tape` and `expect` |
| 24. More keyed collections | `collide` entries, overlays and panels keyed; ranks on `controls`, `choose` options and `place` palettes |
| 25 and 26. Probes, `limit` | Probe ids model-written or `probe`, no rank; a spawner's `limit` counts its own live instances, and a tick at the limit is skipped |
| 28 and 29. Text, overrides | Literals in drafts and `Ref<"text">` ids in storage; stat overrides keyed by their stat, one per list |
| 32. Pack spaces | `params` is `{}`, `seed` places start spawns only, `generator` and `version` follow `pins.worldPack` |
| Quiz `graded` and answer sources (build-plan.md 3.1) | As written there; owned by ADR 004 and ADR 018 |
| `meta.goal: "none"` for sandboxes (O19) | As rules.md section 11 says; owned by ADR 016 |

Item 30, library look names, is in ADR 003. Still to measure: selector fan-out and spawn-query
costs in work units (SIM-6 and the stress suite), and the model's first-draft accuracy (P0-8).
