# ADR 003: The vocabulary registry and the `pilot` allowlist

- **Status:** Accepted (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** [build-plan.md](../build-plan.md) D20, D21, O7, resolutions E5 and E8, units
  SCH-2, SCH-6, SCH-9, SIM-6, CON-1 and CON-7; [engine-flexibility.md](../design/engine-flexibility.md)
  sections 5.4, 5.5, 12 items 2 and 5, and 13; [lumen-composed.md](../spec/lumen-composed.md)
  sections 3.3 and 7; [ui-and-brand.md](../spec/ui-and-brand.md) sections 2.3, 4.2 and 9;
  [rules.md](../spec/rules.md) sections 2.2, 9.1 and 10.1; [kernel-contracts.md](../spec/kernel-contracts.md)
  sections 1.6, 2.5, 2.6 and 5.3; [abi-v1.md](../spec/abi-v1.md) section 5;
  [slots-and-graphs.md](../spec/slots-and-graphs.md) (adopted as written, 2026-12-25).

## Context

Under D20 the blocks refer to atoms from fixed, registered lists, and the registry is where the
engine grows: a new event, query, behaviour or physics mode is a registry entry, never a new
recipe field. D21 puts every game family in the pilot, so O7's `pilot` allowlist can no longer
name families. It names the vocabulary entries that are ready to use. SCH-9 builds the registry,
SCH-2 enforces the allowlist, and the validator, the kernel, Lumen, codegen and the studio all
read the same entries, so the entry shape has to be fixed before any of them is written.

## Decision

### 1. What the registry holds

One registry, with these kinds: events, conditions, actions, behaviours, queries, widgets, control
schemes, physics modes, camera kinds, layout generators and presets. It also carries the tables
other specs assign to it: the response for each pair of body classes (kernel-contracts.md section
2.5), the mode and space table (section 2.6), the Pad layouts with their button bits (abi-v1.md
section 6) and the fact providers (lumen-composed.md section 7.1, decided in ADR 016).

- The entry types are in `crates/schema/src/registry.rs` and `atoms.rs`. The entries are data in
  `catalog/registry/`, and presets in `catalog/presets/` (monorepo.md).
- `wbx codegen` generates the model's slices, the `.d.ts`, the catalogue and the studio's controls
  from the registry (SCH-6, SCH-9).
- The module API registry is separate, in `crates/script`. Each `ctx` call maps to the vocabulary
  action it equals (modules-and-blocks.md section 10, ADR 005).

### 2. The entry shape

```rust
pub struct Entry {
    pub kind: RegistryKind,             // Event, Condition, Action, Behaviour, Query, Widget,
                                        // Scheme, Mode, Camera, Generator, Preset
    pub name: AtomName,                 // "change-stat", "in-radius", "gen:rooms"
    pub id: RegistryId,                 // explicit discriminant; frames and records carry it
    pub params: Vec<Param>,             // ordered: positional order in the text form
    pub label: TextKey,                 // kid-facing label
    pub cost: Cost,                     // work units
    pub random: bool,                   // true makes its node random for the reward lint
    pub lumen: LumenFacts,              // what Lumen can compute; Sampled when nothing
    pub detail: KindDetail,             // the declarations per kind, below
}

pub struct Param {
    pub name: String,                   // a registry parameter name, which may be an object key
    pub domain: Domain,                 // Stops, Range, Enum, Ref<K>, Selector, Cond, ... (ADR 002)
    pub quantity: Option<QuantityTag>,  // required on every numeric stop
    pub expr: bool,                     // accepts a Num expression where rules.md 2.1 allows
    pub label: TextKey,
}

pub struct Cost { pub base: u32, pub per_target: u32, pub per_candidate: u32 }
```

Per kind, `KindDetail` declares:

| Kind | Declares | Defined in |
|---|---|---|
| Action | `effects: ActionEffects` (stats with access, sign and most per firing; removes; spawns; slots; graph) | lumen-composed.md 3.3 |
| Event | its two parties (`self` and `other`), payload fields with their registry types (`Num`, `Ref<K>`, enum, instance), `skill: bool`, default false | rules.md 4.2 and 10.1 |
| Condition, Query | parameters and cost; a query says whether it returns a set or a number, and charges `per_candidate` | rules.md 2.1 and 9.1 |
| Behaviour | its targets, each returning at most one instance; writes no stats | rules.md 6 |
| Widget | interactive or decorative; an interactive widget presents exactly one scheme | ui-and-brand.md 2.2 and 2.3 |
| Scheme | its fields and, for discrete input, its verbs | ui-and-brand.md 2.3 and 2.5 |
| Camera | its yaw source, which classifies it as camera-fixed or camera-relative at load | kernel-contracts.md 5.3 |
| Mode | its body class for the pair table, its look-state list for frames, its motion preview | kernel-contracts.md 2, abi-v1.md 7 and 8 |
| Generator | its parameters (with `extent` tags), the anchors it declares with their kind (point, point set, region) and whether each is conditional | things-and-players.md 8.5 |
| Preset | a bundle of blocks, copied into a recipe with fresh ids and ranks | build-plan.md 3.1 |

Rules for entries:

- **Adding an entry never changes a schema type.** Recipes name entries through `Ref` fields of
  the registry kinds (`Ref<"action-atom">`, `Ref<"generator">` and the rest, rules.md section 1),
  and every parameter is checked against its entry's domain.
- **Numeric stops carry a quantity tag,** and each stop lies inside its tag's plausible range in
  units (kernel-contracts.md section 1.6, item 4), so a stop left in pixels fails CI.
- **Names.** Text-form calls resolve aggregates first, then selector functions, then registry
  atoms. The registry build checks that atom names don't overlap the built-in names, `code`
  included (rules.md section 2.2).
- **Numeric ids** are explicit discriminants (A7). Recipes store names; the binary recipe, frames
  and review records carry the numeric id (the event kind is a `u16`, the camera kind a `u8`,
  abi-v1.md section 7).
- **`skill` and `random` are set in registry review,** never by the model. A module's events are
  `skill: false` unless their registry entry says otherwise (modules-and-blocks.md section 2).
- **Retired and renamed entries** load through the catalogue's aliases and tombstones (SCH-5), so
  a stored recipe keeps loading.

### 3. Readiness and the allowlist

- **Enums and the registry carry the full set.** The `pilot` allowlist names the entries that are
  ready, across every kind: events, conditions, actions, behaviours, queries, widgets, control
  schemes, physics modes, camera kinds, layout generators and presets (O7).
- **An entry is ready** when its registry entry carries every field (parameters, domains, cost,
  `effects` and Lumen facts) and its tests are in (O7): a corpus case in SIM-6 for each atom, and
  the stops checked by SCH-9. `lumen: Sampled` is a valid declaration, for an atom Lumen can't
  reason about; leaving the field out isn't (engine.md section 5, principle 8).
- **Two checks, one list.** `schema.wasm` rejects a recipe that uses an entry outside the allowlist
  with a typed "not ready yet" error naming the kind and the entry (E8), and the turn pipeline
  returns it to the model like any validation error. `sim.wasm` checks again at `load` and returns
  `NotReadyYet` (`0x0108`, with the registry kind and id) for an entry outside its build's
  allowlist (abi-v1.md section 5). The allowlist ships with each engine build.
- **What answers "not ready yet" today:** `rapier2d` and `rapier3d`, which stay in the mode enum
  (kernel-contracts.md section 3.4), and the M4 modes `vehicle`, `forces`, `ballistic`, `rigid` and
  `rope` until SIM-10 and SIM-11 land.
- **Capability sets are separate.** The model's slices are keyed by schema version and capability
  set, list only what exists for that set, and the validator enforces the same set (E5). An entry
  can be allowlisted and still outside a surface's or band's capability set.

### 4. The family gate

- Every family is in scope (D21). The allowlist limits entries, not families.
- **A family's presets join the allowlist only when** its acceptance script passes (ui-and-brand.md
  section 4.2) and its Lumen providers pass (plan-review H12). CON-7 writes the scripts, each a table
  in `.docs/acceptance/<family>.md` beside a Playwright flow in `harness/flows/families/<family>.ts`
  with recorded responses in `harness/cassettes`.
- Every script runs the eight steps of ui-and-brand.md section 4.2, from the first sentence to undo
  and the share card, and asserts that card numbers match the engine, axe reports nothing, the run
  completes with the keyboard only, overlays pass the contrast checks, and it passes at desktop and
  phone sizes.
- Which families open in which wave is ADR 020's (O24). A provider enters the registry only after
  lumen-composed.md section 7.3's three tests (rename and reorder, written two ways, near misses).

### 5. How the vocabulary grows

A request is met by a new combination of blocks, then new parameters on an existing atom, then a
module, and only then by a new atom that engineers add (engine-flexibility.md section 5.5). A new
atom is a registry entry, its implementation and its tests, and it joins the allowlist when it's
ready. Existing recipes don't change.

## Reasons

- One registry read by the validator, the kernel, Lumen, codegen and the studio means a parameter's
  range, cost and label can't disagree between them.
- Declaring `effects`, `skill`, costs and Lumen facts per entry lets Lumen and the lints work from
  the registry, never from atom names, so a module or a new atom slots into the same analysis.
- Keeping unready entries in the enums freezes discriminants once, and lets a recipe that uses one
  fail with a clear message rather than an unknown field.
- Gating families by acceptance script and providers lets every family stay in scope while
  nothing reaches a kid before it has been played end to end and checked.
- Checking the allowlist at `load` as well as in validation keeps an older client or a hand-made
  binary from running an entry the build doesn't support.

## What it rules out

- A recipe field, schema type or code path for one genre or family. Genres exist only as presets.
- An entry with a missing field, or a numeric stop with no quantity tag.
- The model setting `skill` or `random`, or naming an atom that isn't in its slice.
- An allowlist of families or goal names (the 2026-12-22 ADR 009 is gone).
- A family's presets reaching kids before its script and providers pass.
- Removing an entry's discriminant, or reusing one for a different entry.

## Tests and gates that check it

- **SCH-9:** every entry carries every field; adding an entry changes no schema type; an entry
  outside the allowlist fails with "not ready yet"; every numeric stop carries a quantity tag
  inside its tag's range.
- **SCH-2:** the allowlist in whole-document validation (E8).
- **SCH-6:** every identifier in a slice resolves in the registry for that capability set, and a
  recipe using an out-of-slice capability is rejected with a typed error (E5); the drift check.
- **SCH-5:** a tombstoned id loads through its alias.
- **SIM-6:** one corpus case per allowlisted atom. **CON-1:** registry entries for the allowlist
  with stops and quantity tags.
- **CON-7 and ui-and-brand.md section 7's family gate test:** the allowlist can't include a
  family's presets without a passing script and passing providers.
- **LUM providers:** lumen-composed.md section 7.3's three admission tests per provider.

## Still open

Proposed (pending Naib) in the sources and not covered by the 2026-12-25 acceptance. Agents build
against the default.

1. **The atoms Appendix A needs** (engine-flexibility.md section 13 item 5): the `schedule-idle` and
   `path-open` conditions, the `filter` query, the `place` scheme's `builds` (with `onto`) and
   `refuse`, and the `choose` scheme's `open` and `holds`. Default: registry entries as section 5.4
   writes them. Appendix A compiles as a fixture once they exist.
2. **The new events `hit` and `crushed`** (engine-flexibility.md section 5.4), with `crushed` as
   `skill: false` (rules.md section 10.1). Default: as written.
3. **The `code` and `bag` schemes** and the one-to-one pairing of overlay widgets with schemes
   (ui-and-brand.md section 9, item 21), with the code lock limits (item 3: up to 4 symbols, from up
   to 10 digits or 16 colours or shapes, no letters) and `holds` on by default for `choose` and
   `code` and off for `bag` (item 4). Default: as written in section 2.3. The `bag` holder default
   and the `choice` event are already decided.
4. **Library look names** (things-and-players.md section 12, item 30): `look.part`,
   `look.character`, `look.prop` and `play-effect`'s `fx` are registry atom names, checked against
   the art library's catalogues with the nearest name as the fix, not new `Ref` kinds. Default: as
   written.
5. **Where acceptance tables live** (ui-and-brand.md section 9, item 8). Default:
   `.docs/acceptance/<family>.md`, which the tree Naib approved on 2026-12-25 already includes.
6. **Whether presets are visible to kids** as starting points, or only to the model
   (engine-flexibility.md section 13, open item 2). The source gives no default. Default here:
   presets are catalogue data for the model and for `new-game` version 1 bases, and no kid-facing
   preset picker is built until Naib answers.
7. **O7 itself** has "decide by G0". The mechanism above is its default. Its age band and audience
   (one band, 7 to 12) belong to ADR 017, which decided them on 2026-12-29.

Owned elsewhere: fact kinds and providers (ADR 016), `Num` expressions in action parameters
(rules.md open decision 22, ADR 004), `in-state` on a template with no such machine (ADR 004), how
a body takes up space (ADR 010), and the family waves (ADR 020).

## Amended 2026-12-25

Decided (Naib, 2026-12-25, console-release.md section 6 item 4): controller semantics live in the
registry, so every game made from v1 on has a known controller story. Lumen and the bots already
play through the Pad, so this adds bindings and a validation record, not mechanics. The decision
is the four rules below; the entry fields they name (stick, speed, snapping, buttons) are a
contract SCH-9 can refine without an ADR.

- **A gamepad binding on every Pad layout entry.** Each layout (abi-v1.md 6.1) maps its axis
  pairs to the left and right sticks (with the d-pad as a digital copy of the first pair) and each
  assigned button bit to a standard gamepad button. A layout entry with no binding fails the
  registry build.
- **A stick cursor spec on every pointer scheme.** A pointer scheme is a control scheme whose
  input includes the Pad's `pointer_x` and `pointer_y` (`place`, and any scheme that aims or
  taps on the stage). Its entry gives the cursor's stick, speed in units per second, acceleration
  and snapping (to cells for a grid space, to the scheme's targets otherwise), and which button
  acts as the tap. The host moves the cursor in the control's plane and writes the Pad's pointer
  fields exactly as a tap does, so tapes, the Pad and every hash are unchanged. A pointer scheme
  with no cursor spec fails the registry build.
- **Navigation actions.** Overlays take the abstract actions `move` (a direction), `confirm` and
  `back` (ui-and-brand.md 2.7). Each layout's binding names the gamepad buttons for them, and the
  web host maps keys to the same actions.
- **`pad_playable` per game.** Validation records, as a fact on the version and never as a
  rejection, whether the game can be played with a gamepad alone: every seat's Pad layout has a
  binding, every pointer scheme has a cursor spec, and every overlay can be driven through the
  navigation actions. Cards and later console builds read it.
- **Unit:** SCH-9, with SIM-5 checking that the cursor's pointer writes stay in each scheme's
  control plane and the space's bounds.

## Decided 2026-12-25

Presets: decided by Naib on 2026-12-25 as the default reads. They are catalogue data for the model and for `new-game` version 1 bases, with no kid-facing picker. Every other still-open item here keeps its written default.
