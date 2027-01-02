# Interface and brand: in-game widgets, studio cards, acceptance scripts and naming

Written 2026-12-24 to resolve findings M8 and M12 of [plan-review-2026-12-24.md](../plan-review-2026-12-24.md). It defines how a game's interactive screens reach the kid without going through WebGL, how the studio's cards stop assuming a platformer, how each game family gets an acceptance script, how the app's look separates from the game's look, and what each product name means.

Nothing here is built. The evidence is the product walkthrough ([product-walkthrough.md](../product-walkthrough.md)), production-plan.md section 6, model-language.md sections 5, 8 and 9, build-plan.md rows E11, G5 and lang#31, the Wishbox brand sheet in `.scratchpad/options/wb-wishbox/` (round 14), and the other specs in this folder. No number here is a measurement.

Each statement carries one of four labels, as in [kernel-contracts.md](kernel-contracts.md):

- **Decided:** settled by Naib on 2026-12-24 ([engine-flexibility.md](../engine-flexibility.md) section 13, and [realworld-worlds.md](../realworld-worlds.md) section 6). The only naming decision in those sources is that the app is Wishbox-branded; every other name in section 6 is proposed.
- **Contract:** an engineering rule this spec sets. It can be reversed by an ADR during Phase 0; after Phase 0 a reversal is an interface change.
- **Proposed (pending Naib):** a default chosen here where a product choice is needed. Agents build against it until Naib answers. Each one is listed in "Open decisions".
- **To measure:** a number only a measurement can settle.

## Contents

1. Summary
2. Widgets in the game (M8)
3. Studio cards as block-backed widgets (M12)
4. One acceptance script per family (M12)
5. The app's look and the game's look (M12)
6. Naming and brand ADR (M12)
7. Tests
8. What other documents need to change
9. Open decisions

---

## 1. Summary

- The simulation never draws an interactive screen. It emits **interaction state** as data: which choice panels, palettes, code locks and bags are open for each seat, and which options are enabled. The host draws those as DOM overlays over the stage, and they return input as Pad writes or as a new `choice` seat event. WebGL draws only decorative HUD, and every HUD value is mirrored into the stage's accessible description.
- Studio cards stop being a fixed list of thirteen platformer cards. A card is a Wishbox frame around widgets, and each widget is backed by a block (a thing, stat, schedule, slot, graph or control) or by one of Lumen's claims. A defend game gets a schedule card for its waves for the same reason a rhythm game gets one for its chart: both have a Schedule block.
- Each family gets one acceptance script when it opens, and a family isn't allowlisted until its script passes.
- The rule that the app's colours come from the game's world is dropped. The app is Wishbox everywhere outside the game; the game's own content, including its overlays, takes the game's look. Finish palettes move from `packages/brand` to `crates/art`.
- Wishbox is the product and the project name in code and formats (decided; the codename Ghosties was retired on 2026-12-25). Wishbox has one kid-facing helper, Nova, who builds the game and plays it to check it (decided, 2026-12-25). Lumen is the review system's engineering name only, and the ghost cast is an art set that stays out of the app.

---

## 2. Widgets in the game (M8)

### 2.1 The problem

Before this spec, engine-flexibility.md section 5.3 put choice panels, the tool bar, the code lock and the bag in the View block, and the renderer drew the View in WebGL. engine-flexibility.md 5.3 now follows section 2.3 here. A screen reader can't reach anything drawn into a canvas, keyboard focus can't land on it, and there's no way to type into it. production-plan.md section 2 requires every card to work with a keyboard and a screen reader, and build-plan G5 already gives the stage a live region and an ordered description. Interactive game screens need the same.

### 2.2 Interactive and decorative widgets

**Amended (Naib, 2026-12-26, ADR 012).** The renderer draws every widget below in Rust, interactive ones included; where the table says "DOM overlay", read "drawn in Rust, with a hidden DOM mirror". `packages/overlays` builds that mirror from the same frame data for screen readers and switch access, keeps its focus in step with the renderer's, and sends the same `choice` events. The split into interactive and decorative still decides which widgets the mirror carries and what input they return.

**Contract.** Every widget atom in the registry (engine-flexibility.md section 5.4) is marked `interactive` or `decorative`, and the mark decides who draws it.

| Widget | Kind | Drawn by | Input it returns |
|---|---|---|---|
| `counter`, `meter`, `hearts`, `timer`, `label`, `scores` | decorative | WebGL HUD | none |
| `preview` (next item), `minimap`, `lanes` | decorative | WebGL HUD | none (lane play comes through the Pad) |
| `choices` | interactive | DOM overlay | `choice` seat event |
| `panel` | interactive | DOM overlay | none; its text is read in the DOM. Proposed (pending Naib), open decision 19: a panel has no buttons, so a panel that asks something sits beside a `choices` overlay over a `choose` Control, which returns the `choice` |
| `palette` | interactive | DOM overlay | `choice` seat event to select an entry; the placement itself is a Pad pointer and button, which raises `place` |
| `code` (new) | interactive | DOM overlay | one `choice` seat event carrying the whole code |
| `bag` (new) | interactive | DOM overlay | `choice` seat event per action: pick, use, drop, combine |
| end card | interactive | DOM overlay | host actions only (play again, back to the studio), never the simulation; what it shows comes from the frame's `end` section (2.4) |

`code` and `bag` are new registry entries. `scores` is already used in things-and-players.md section 9.3. **Contract:** a widget that accepts input, or that shows text longer than a short label, is interactive, so a story `panel` with no buttons is still DOM and readable. A decorative widget never accepts input: the render pick path is used only to turn stage taps into Pad pointer positions (kernel-contracts.md section 5.5).

### 2.3 Which part is simulation and which is look

things-and-players.md section 5.4 keeps the View block in the look projection. An interactive widget needs a piece of the simulation as well, because whether a choice can be made decides what happens next. The split:

- **The Control block (simulation projection)** owns the interaction: a `choose` scheme with its options, which events the options raise, the code's symbols and length, the palette's entries, and which Slots block a bag presents. Whether an interaction is open follows from simulation state the recipe already has (the current graph node, a state, a slot's contents, a condition).
- **The View block (look projection)** owns the presentation: which widget kind draws the interaction, where it sits, how it's styled, and the pictures beside each option.

So changing how a panel looks changes `lookHash` only. Changing an option, or what it does, changes `simHash`, and Lumen reviews it again.

**Where each widget goes in the View (Contract; the list names Proposed (pending Naib)).** The View block has three lists, and each widget kind belongs to exactly one:

- `hud`: decorative widgets only (the rows of 2.2 drawn by the WebGL HUD). Each binds a stat, slot or node.
- `overlays`: interactive widgets that present a Control (`choices`, `palette`, `code`, `bag`). Each names its Control with `control: Ref<"control">` and adds only placement and pictures; it never holds options, entries or a selection (things-and-players.md section 5.4).
- `panels`: text panels, which are interactive by the rule in 2.2, each with a `when` condition over simulation state, read through the look projection.

Validation rejects an interactive widget in `hud`, a decorative one in `overlays`, and an overlay whose `control` has a scheme the widget can't present (a `palette` over a `choose` control). That keeps "who draws it" a property of the list, which the renderer and the overlay host each read without looking at the widget kind.

**The Control schemes behind the overlays (Contract for the pairing; the new fields are Proposed (pending Naib)).** Each interactive overlay presents exactly one Control scheme, and each of those schemes is presented by exactly one overlay widget:

| Overlay widget | Control scheme | What the scheme stores (simulation projection) |
|---|---|---|
| `choices` | `choose` | exactly one of `options`, an ordered keyed collection `{ id, rank, text: Ref<"text">, if?: Cond }` with model-written ids (things-and-players.md 7.2), where an option is enabled while its `if` holds, and `graph: Ref<"graph">` with an optional `owner?: Selector`, the graph-backed form, whose options are the out-edges of the owner's current choice node in rank order (slots-and-graphs.md section 5.3, decided 2026-12-25); `open?: Cond`; `holds?: bool`, default true; `graded?: bool`, default false, the quiz mark of rules.md section 10.3, which only the plan step writes (releases-and-turns.md section 2.3). `graded` is on the Control, so it marks the whole question. It's in the simulation projection and `simHash` like every field not marked look, though nothing at run time reads it: validation does |
| `palette` | `place` | `palette`, an ordered keyed collection of entries `{ id, rank, builds, if? }`; `cells`, `spend` and `refuse` (engine-flexibility.md section 5.4) |
| `code` | `code` (new) | `symbols`, one of `digits`, `colours` or `shapes`; `alphabet`, how many symbols the lock offers: `Range(2, 10, 1)` for `digits` (0 to 9) and `Range(2, 16, 1)` for `colours` and `shapes`, each a fixed registry list of 16 in a fixed order, of which the lock offers the first `alphabet`; symbol n packs as the value n, so the digit 7 is 7, and the first symbol entered takes the most significant of the `length` nibbles (a 4-digit 1, 2, 3, 4 is `0x1234`, rules.md section 2.1); `length`, `Range(1, 4, 1)`; `open?: Cond`; `holds?: bool`, default true |
| `bag` | `bag` (new) | `slots: Ref<"slots">`, the Slots block it presents; `holder?: Selector`, whose container, which selects the container's owner, at most one per seat, with a default by the block's owner kind: the seat's player for a player container, `team-of` the seat's player for a team container, the game for a game container, and the seat's `hero` for a thing or tag container (slots-and-graphs.md section 3.6, decided 2026-12-25); `verbs`, a value set from `pick`, `use`, `drop` and `combine`, default all four; `open?: Cond`; `holds?: bool`, default false |

Every scheme here also has the `id` and `player` fields of any Control (things-and-players.md section 5.2). Every `open` defaults to true, and the kernel drops a `choice` for a control whose `open` is false for that seat (2.5). The answer to a code lock isn't a field of the scheme: a rule on `{ event: "choice", control: <the lock>, verb: "confirm" }` compares `event(option)` with a code literal, `event(option) == code(1, 2, 3, 4)`, which the schema packs into the number the overlay sends. `option` is a `Num` here because the rule's `control` filter names a `code` Control; rules.md section 2.1 gives that typing rule and the packing order, and rejects a bare number in that comparison. So what a right or wrong code does is ordinary rules, and Lumen reads it from the condition tree. The bag's `verbs` decide which buttons the overlay shows, and the kernel drops a `choice` with a verb the scheme doesn't list. A `bag` whose `holder` can select several owners for one seat is a validation error that names the owner-kind default as the fix.

**Focus, order and placement on an overlay entry.** Decided (Naib, 2026-12-25, console-release.md section 6 item 5): each interaction carries a default focus, a focus order and placement hints. **Contract:** the field forms below. Each entry in `overlays` carries three look fields, so the overlay's layout is data any renderer can follow:

- `focus?`, the id of the option or palette entry of the overlay's Control that takes focus when the overlay opens. Left out, focus goes to the first enabled option. A bag focuses its first item and a code lock its first symbol, so neither takes `focus`.
- `order?`, a whole number giving the overlay's place in the seat's navigation order when several are open at once, lowest first. Ties and left-out values follow Control index.
- `place?`, a placement hint: one of `auto` (the default: the host picks), `top`, `bottom`, `centre`, `start` and `end` (the sides, by reading direction), or `{ at: Selector, else?: <one of those> }` to sit against one thing, falling back to `else` while the selector resolves to none.

The simulation copies them into each `Interaction` record (2.4, abi-v1.md 7.2), resolving `focus` to an option index and `at` to a spawn key. They're look projection, so changing one changes `lookHash` only. Validation rejects a `focus` that names no option of the overlay's Control and an `at` selector that can resolve to more than one instance.

**Panels bound to a graph (Decided, Naib, 2026-12-25, slots-and-graphs.md section 5.3).** A panel may name `graph: Ref<"graph">` (and `owner?`, defaulting through `viewer` as for a graph-backed `choose`) in place of `text`, and then shows the text of the owner's current node. A panel with its own `text` and `when: at-node(...)` stays valid.

### 2.4 What the simulation emits

**Contract.** The frame data (`frame_ptr()`, kernel-contracts.md section 4.2) gains a widget section. It's output only and never part of the state hash. The sketch below is the shape; the byte layout is spec/abi-v1.md section 7 (decided 2026-12-25), where every list is a fixed-capacity section and nothing allocates.

```
FrameWidgets
  hud:          [(widget_key, value f32 | slot item template indices | graph node index)]
                                         // every stat, slot and node the View binds; per viewer seat for entries that read `viewer`
  interactions: per seat, [Interaction]
  panels:       per seat, [(panel u8, opened step u32)]   // the panels whose `when` holds this step, in rank order
  end:          none | { step u32, results: per seat (playing | won | lost | left, place u8 | none, stars u8 | none) }

Interaction
  control:  u8             // index of the Control in rank order among the recipe's `controls` (things-and-players.md 7.1)
  kind:     choose | palette | code | bag
  options:  [(option u16, text_id u32, enabled bool)]   // graph-backed choose: the current node's out-edges in rank order
  selected: u16 | none     // the palette entry or bag item currently picked (2.5)
  opened:   step u32
  focus:    option u16 | none          // default focus, from the View's `focus` (2.3)
  order:    u8                         // place in the seat's navigation order
  place:    auto | at(key u32) | top | bottom | centre | start | end   // placement hint
```

**Decided (Naib, 2026-12-25, with spec/abi-v1.md 7.1), open decision 20: who evaluates panel and end-card conditions.** A panel's `when` and the end card's `stars` conditions read simulation state, which the host can't see, so the simulation evaluates them. It does so in the Frame phase of every step, as an output-only pass like the `hud` values (abi-v1.md section 7.1), so `opened` is exact even when a host runs several steps per call: it reads state and writes nothing, and the results aren't part of the state hash. `panel` is the panel's index in the View's `panels` list (rank order), and `opened` is the first step of the current run of steps in which its `when` held, so the host can tell a panel that has just opened from one that has stayed open. `end` is set from the step the round ends (rules.md section 4.1, phase 8): the seat results come from the outcome model (things-and-players.md section 6), and `stars` is the first `stars` row whose `if` holds for that seat's side, so it's one value per seat. The conditions live in the look projection, so changing one changes `lookHash` only, which is safe because they never write simulation state.

The simulation holds no ids at run time, so the frame carries compiled indices: a HUD value is an f32 (stats with `perSecond` and timers are fractional), a container is the template index of each held item in put-in order, and a node is its index in rank order (slots-and-graphs.md section 8.3, abi-v1.md section 7.2).

**Contract: pictures are joined by the host.** The Interaction record carries no pictures, because pictures are look data (2.3) and the simulation carries none. The host joins each option to its picture from the View's overlay entry by option id, the same way it places an overlay by anchor key.

`selected` decides what a later `place` or `combine` does, so it's simulation state: the Control holds it per seat, and it's in the state hash. The widget section only reports it.

Text goes through ids into the version's string table, so the simulation holds no runtime strings, the same rule build-plan.md section 3.5 sets for modules. Every string in the table is a `VisibleText` that has passed E11's checks before the version can be played, so the overlay never shows text that wasn't checked.

The host reads `interactions` for the seat it draws (`viewer`, things-and-players.md section 5.4), and places each overlay from its placement hint: with the renderer's `anchor(key)` rectangle for the key in an `at` hint, or at the screen edge or centre the hint names otherwise. The DOM overlays are one renderer of this layout; a native renderer reads the same records and needs no other source (console-release.md section 6 item 5).

### 2.5 What the overlays send back

There are two paths, and both are on the tape.

**Pad writes.** Anything that is continuous or spatial stays on the Pad: movement, aiming, playing a lane, and placing on the stage. A palette selects an entry with a `choice`, then the kid taps the stage, and the host writes the pointer and the place button to the Pad as it does today.

**Choice seat events.** Anything discrete goes through `seat_event` with a new kind, `choice`, applied at the next Input phase like a join or leave (kernel-contracts.md section 4.3). **Decided (Naib, 2026-12-25):** `choice` is adopted, and kernel-contracts.md sections 4.2 to 4.4 and spec/abi-v1.md sections 6.2 and 11 carry it:

```
seat_event(seat, kind = choice, arg)
  arg bits 24..31  control index, in rank order among `controls` (u8)
  arg bits 16..23  verb: select | confirm | pick | use | drop | combine (u8)
  arg bits  0..15  value: option index, slot item index, or a packed code (u16)
```

- The tape's `SeatStream.events` gains the `choice` kind, so `trace`, certify and review replay choices exactly like joins.
- In the Input phase the kernel latches a seat's choice after its join or leave and before its Pad, and raises a `choice` event with fields `control`, `verb`, and `option`, `item` or `item` and `with` as the verb table below sets, which rules read as in rules.md section 4.2.
- A choice for an interaction that isn't open for that seat, or for a disabled option, is dropped by the kernel and counted in diagnostics. Dropping is deterministic, so a replay matches whatever the host sent.

**Several choices in one step.** A fast pick then combine, or a batch of inputs relayed by the online `Session`, can put more than one choice in front of a seat before the next step. **Decided (Naib, 2026-12-25)**, with spec/abi-v1.md:

- **Queue.** Each seat has one queue per Input phase: at most one join or leave, as kernel-contracts.md section 4.2 has it, then up to `CHOICES_PER_STEP` = 4 choices in the order `seat_event` received them. Four covers the longest sequence one overlay sends in a single tap (a `pick` then a `combine`) with room for a palette `select` in the same step.
- **Latch.** The kernel latches a seat's queued choices one at a time, in arrival order, after that seat's join or leave and before its Pad. Each choice is checked against the state the previous one left: a `pick` sets `selected`, and a `combine` queued behind it in the same step reads that value. Each accepted choice raises its own `choice` event, in the same order, and each invalid one is dropped on its own without affecting the rest.
- **Over the cap.** A fifth choice for the same seat and step is rejected by `seat_event` with a `ChoiceQueueFull` status. It isn't queued and isn't on the tape, so the simulation never sees it. The host keeps rejected choices in its own outgoing queue and sends them again, in order, after the step runs. A choice the kernel drops at latch time is different: it was queued, so it's on the tape and replay drops it the same way.
- **Online.** The `Session` object applies the same cap when it stamps steps (kernel-contracts.md section 4.6): it stamps at most four choices per seat per step in arrival order and moves the rest to the following steps, still in order. Clients call `seat_event` in exactly the order the `Session` relayed and never reorder or merge, so no client should ever see `ChoiceQueueFull` for a confirmed input, and the client and the server latch the same sequence.
- **Tape.** `SeatStream.events` steps become non-decreasing instead of strictly ascending. Records that share a step keep latch order: at most one join or leave first, then at most four choices in arrival order. The encoder writes them in that order, which keeps the encoding canonical, and a decoder rejects a tape whose same-step records break any of those three rules.
- **A code** is up to 4 symbols from an alphabet of up to 10 digits or up to 16 colours or shapes, the `code` scheme's `length` and `alphabet` (2.3), packed 4 bits each into `value`, first symbol in the most significant nibble of the lock's `length`. The recipe writes the answer as a code literal (`code(1, 2, 3, 4)`) that the schema packs the same way, and compares it with `event(option)` as a number (rules.md section 2.1), so no string reaches the simulation. **Proposed (pending Naib):** the 4-symbol and 16-symbol limits.
- **A bag** is a Slots block named by a `bag` Control (2.3) and presented by a `bag` widget. Its actions raise `choice` events, and a "bag" preset carries the rules that turn them into existing actions. It needs no new action types, but it does need the verbs and the `selected` rules below.

**Decided (Naib, 2026-12-25):** what each verb means. Every accepted choice raises one `choice` event; the table says what `value` holds and what happens to `selected`. An item index counts positions in the slot's contents in the order the items were put in, oldest first, and the kernel resolves it to an instance when it latches the choice. Slot contents are run-time instances, which have spawn keys and no ranks (things-and-players.md 7.1). The container keeps them as a compact array in put-in order, so the array order is the sequence and no sequence number is stored; taking an item out closes the gap, and an item taken out and put back counts as new and goes to the end. That order is on the tape, so it's fixed before any bag tape is recorded. spec/slots-and-graphs.md section 2.4 defines it, and state section 11 of spec/abi-v1.md stores it.

| Interaction | Verb | `value` | `selected` | Event fields |
|---|---|---|---|---|
| `choose` | `select` | option index, in rank order (2.3) | not used | `option` |
| `palette` | `select` | entry index, in rank order (2.3) | set to the entry; selecting the entry that's already selected clears it | `option` |
| `code` | `confirm` | the packed code | not used | `option` (the packed code, a `Num` by rules.md section 2.1) |
| `bag` | `pick` | item index | set to the item; picking the selected item again clears it | `item` |
| `bag` | `use` | item index | cleared if the item leaves the slot | `item` |
| `bag` | `drop` | item index | cleared if it was the dropped item | `item` |
| `bag` | `combine` | the second item's index | must hold the first item; cleared afterwards | `item` (the selected one) and `with` (the one in `value`) |

- `confirm` is used only by `code`: the kid enters symbols in the overlay, which the simulation never sees, and confirming sends the whole code at once. `select` on `choose` is final, with no separate confirm step.
- `select`, `pick` and `confirm` with any other interaction kind are dropped like any invalid choice. So is a `combine` while nothing is selected, or with `value` equal to the selected item.
- `selected` is also cleared when the interaction closes, when the selected entry becomes disabled (a tower the kid can no longer afford), and when the selected item leaves the slot for any reason. It stays set after a `place`, so a kid can put down several towers of the same kind.
- The bag preset's default rules (slots-and-graphs.md section 3.6): `drop` becomes `take-from-slot` with the item placed at the holder's position (for a player container, the seat's hero), and `combine` becomes the `combine` action with `with: event(with)` and the Slots block's combine rules. If no combine rule matches the pair, nothing changes and the event is still on the tape, so the overlay can show that the two don't go together. `use` has no default rule, because what using an item does depends on the game (a key opens a door, a snack fills a stat); the recipe writes rules on `choice` with `verb: use`, and validation flags a bag whose widget offers `use` when no rule reads it.

Lumen's bots for the `choose` scheme act through the same seat events (engine-flexibility.md section 9), so a reviewed tape and a kid's tape have the same shape. In online play, choices travel to the `Session` object as seat events, like every other input.

### 2.6 Holding the game while a choice is open

**Proposed (pending Naib):** in a game with one seat, the host stops stepping the simulation while an interaction declared `holds` is open, and starts again after the choice. The simulation doesn't know it was held: no step passes, so timers don't run down and the tape is unchanged. `holds` is a field of the `choose`, `code` and `bag` schemes (2.3). It's on by default for `choose` and `code`, and off by default for `bag`, so a kid can open the bag while the game runs; a quiz with a time limit sets it off. In a game with more than one seat, nothing holds, since the host can't pause other players, and validation warns on a `holds: true` the game can never use.

### 2.7 Keyboard, screen readers and touch

**Navigation actions.** Decided (Naib, 2026-12-25, console-release.md section 6 item 5): overlays use abstract navigation actions rather than DOM key names. There are three actions, and each input device maps to them (**Contract** for the table):

| Action | What it does | Keyboard (web) | Gamepad (the Pad layout's binding, ADR 003 as amended) |
|---|---|---|---|
| `move(direction)` | Moves focus to the next option in that direction; past the last option, to the next open interaction in `focus_order` | Arrow keys; Tab and Shift+Tab step through `focus_order` | D-pad or left stick |
| `confirm` | Selects the focused option, enters the focused symbol, or presses the focused button | Enter or Space | The layout's confirm button |
| `back` | Closes an overlay that can be closed, or clears a code lock's last symbol | Escape | The layout's back button |

The mapping sits in one place in `@wishbox/overlays`, so a native host maps its own devices to the same three actions. They're host input: they never reach the simulation or the tape, and only the `choice` events they lead to do (2.5).

**Contract.** When an interaction opens for the seat the kid controls:

- Focus moves to the interaction's default focus (`focus` in its record, else the first enabled option), and the stage's key capture stops writing the Pad until the overlay closes. With several open, the first in `focus_order` takes focus. `move`, `confirm` and `back` work as the table above says.
- Each option is a real button with an accessible name from its text id and the picture's alt text. Panels use headings and paragraphs, and the live region announces that a panel opened.
- Touch targets are at least 44 px. On phones, an overlay that doesn't fit over the stage opens as a sheet below it, still in the game's look (section 5).
- When the overlay closes, focus returns to the stage.

**Contract.** Decorative HUD in WebGL is `aria-hidden`, and its values are mirrored into the stage's ordered description (G5). Changes are announced through the live region for widgets the registry marks `announce` (hearts, a goal counter, a timer passing a threshold). **Proposed (pending Naib):** at most one announcement per widget every 2 seconds, so a fast counter doesn't flood the screen reader.

### 2.8 Text input and the IME path

Kids type in three places: the home prompt, the chat and the code lock. There's no free text entry inside a game.

- **Home prompt and chat** are ordinary DOM text fields, so the browser's input method editor (for Japanese, Chinese, Korean and accented Latin input) works without special handling. The send handler ignores Enter while `event.isComposing` is true or `keyCode` is 229, so committing a composed word doesn't send a half-written message.
- **The stage's key capture** listens on the stage element rather than the window, and ignores every key event while a text field has focus or a composition is in progress. A kid typing in the chat never moves the hero.
- **The code lock** takes taps on its symbol buttons. A `digits` lock also takes the digit keys, normalised with NFKC first, so full-width digits from an IME (`１`) count as `1`. `colours` and `shapes` locks take taps and arrow-key focus with Enter, since there is no letter symbol set in the pilot and no key maps to a colour or a shape. Symbols outside the lock's alphabet are ignored.
- **Free text inside a game** ("type a name for your pet") isn't supported. **Proposed (pending Naib):** in-game naming picks from a vetted list, or the kid asks in the chat ("call my dog Rex"), which becomes an op on a `VisibleText` and is checked like any other text. If free text entry is added later, it's a DOM input that commits on `compositionend` and on submit, the text is checked before anyone sees it, and it's stored as look data, never in the simulation.

### 2.9 Controllers and the stick cursor

Decided (Naib, 2026-12-25, console-release.md section 6 item 4): every Pad layout in the registry has a gamepad binding, every pointer scheme (a control scheme that writes the Pad's pointer fields, such as `place`) has a stick cursor spec, and validation records `pad_playable`. **Contract:** what a cursor spec holds, which is the stick that drives it, its speed in units per second and acceleration, its snapping (to cells in a grid space, to the scheme's targets otherwise) and the button that acts as a tap. ADR 003's amended section defines the entries.

- The host draws the cursor on the stage and moves it in the control's plane (kernel-contracts.md 5.5). On the tap button it writes the pointer and the button to the Pad exactly as a stage tap does, so the Pad, the tape and every hash are unchanged.
- The cursor is look and host state. Nothing about it is in the simulation, and Lumen's bots keep writing the Pad's pointer fields directly.
- Validation records `pad_playable` on each version: true when every seat's layout has a binding, every pointer scheme has a cursor spec, and every overlay can be driven by `move`, `confirm` and `back` alone. It's a fact for cards and later native builds, never a reason to reject a recipe.

---

## 3. Studio cards as block-backed widgets (M12)

### 3.1 What changes

production-plan.md section 6.1 lists thirteen cards, and several only make sense for a platformer: the hero card shows a jump arc, the foes card shows patrols, and the map is a side-view strip. A defend, rhythm, story or race game has none of those, and has waves, a chart, rooms or laps instead.

**Contract.** A card is a Wishbox frame around one or more **card widgets**. Each card widget is backed by one block, or by one claim from Lumen's review, and is filled from the engine and the review exactly as production-plan.md section 1 requires: the model never writes a card's numbers. The registry entry of each block kind and each atom says which card widget presents it, in the same way the studio's controls are generated from the registry (engine-flexibility.md section 12, item 2). No card is specific to a family.

### 3.2 The card widgets

| Backed by | Card widget | What it shows | Replaces or covers |
|---|---|---|---|
| Thing | thing | the template drawn in the game's finish, how many instances, its stats as meters, its behaviours and States as sentences, its slots, and a **motion preview** supplied by its physics mode's registry entry | hero, foes; the jump arc becomes the `plat2d` preview, beside a turning circle for `vehicle` and a throw arc for `ballistic` |
| Stat | stat | min, max, start, change per second, and which rules change it, from the "who changes this stat" graph | hearts, coins, timers, the street meter |
| Rule | rule | the rule as a sentence from its condition tree's text form (rules.md section 2.2) | rules |
| States | states | the machine as a small diagram, states named in the kid's words | the owl's moods, CPU habits |
| Schedule, Spawner | timeline | rows on the schedule's clock: seconds, beats or turns | waves, a rhythm chart, fire jets on a timer, turn order |
| Slots | slots | each container with its capacity, filters and contents | the bag, tower cells, stalls |
| Graph | graph | nodes and edges, with each ending or room marked reachable or not from Lumen's facts | rooms, dialogue, endings, unlocks |
| Control | controls | how each seat plays, with the keys and touch areas | "how to play" for every scheme |
| Space and layout | map | the level drawn by the space's kind: a strip for a side view, a plan for top-down, a room graph, lanes, a board | the level map |
| World and finish | world | a small scene and the palette with names | your world |
| Lumen claim | claim | see 3.3 | Lumen played vN |
| Module | mechanic | the rule as a sentence, its sliders and a looping preview, as now | mechanic |

The cards that aren't about one block stay, with generic contents:

- **Plan:** the title, the pitch, the win and lose rules as sentences, the goal stats, and a map thumbnail.
- **Version:** what changed, before and after stills, the numbers that moved, Undo.
- **Run:** from the tape: time, the final values of the goal stats, and the path on the map.
- **Share, choices and progress:** as in production-plan.md section 6.1. The choices card's picture answers are drawn in the game's style inside a Wishbox frame.

`CardRequest { type, focus? }` (production-plan.md section 5.3) takes a card widget type and a `Ref` to the block it should focus on, such as `{ type: "timeline", focus: schedule:waves }`. The model chooses which cards to show; the client fills them.

### 3.3 One card per Lumen claim

**Contract.** The review returns a list of claims: one per win or lose rule (so composite goals give several), one per side in a game with several players, and the standard checks (doing nothing loses, no trap, fair for both sides). Each claim gets its own card, showing:

- the claim as a sentence generated from its rule in Nova's voice ("I can reach the door before the timer runs out");
- its class from build-plan.md section 3.6 (Proved, Sampled, Refuted, Unknown, Fault, and NoGoal for a sandbox) and the kid-facing line for that class;
- the evidence: a still with the spot marked, the path, and a button to watch the tape;
- the findings, and fix buttons whose ops are ready to apply.

**Proposed (pending Naib):** a turn shows at most three claim cards, failing claims first, and the rest collapse into one "more checks" row that opens them. A game with no goal (sandbox and toys, M13) gets claim cards for look and performance only.

**Decided (Naib, 2026-12-25):** claim card copy is Nova speaking in the first person ("I finished it", "I won N of M runs", "I played it, and the last jump is too high"), with Nova's name and art from `packages/brand` beside the line. build-plan.md section 3.6 carries the copy. **Proposed (pending Naib):** the share card, which people outside the family see, names Nova in the third person ("Nova finished it").

### 3.4 Rules every card widget follows

The four rules of production-plan.md section 6.1 apply to every card widget unchanged: it matches the stage's version, it has at most one primary action and its actions are ready ops, it can be read aloud and used with a keyboard and has a short form for phones, and it renders within one frame from data already on the client.

---

## 4. One acceptance script per family (M12)

### 4.1 Why

production-plan.md section 8, part 5, uses the walkthrough's Lantern Peaks script as the end-to-end acceptance test. It covers a platformer only. Every family is in scope (decided), and H12 proposes opening them in waves of three or four.

### 4.2 The gate

**Contract.** A family is added to O7's allowlist only when its acceptance script passes, in addition to the Lumen checker gate H12 proposes. Each script is a table in the style of the Lantern Peaks script, kept beside a Playwright flow in `harness/flows/families/<family>.ts` with recorded model responses in `harness/cassettes`. **Proposed (pending Naib):** the table lives in the repo at `.docs/acceptance/<family>.md`.

Every script has these steps, adapted to the family:

1. A kid's sentence on the home prompt makes the first version.
2. The plan card and the family's main block cards appear, filled from the engine.
3. Nova plays it; one claim card per claim.
4. A number change through a card control, with no model call.
5. A structural change through the chat.
6. A seeded problem gives a finding, and the kid picks a fix button.
7. The kid plays a run with the kid-bot tape, using every interactive widget the family has, once with the keyboard only and once with the scripted screen-reader check.
8. Undo, then the share card.

Each script asserts that card numbers match the engine, that axe reports nothing on the cards and overlays, that the run completes with the keyboard only, that overlays pass the contrast checks in section 5.3, and that it passes at desktop and phone sizes.

### 4.3 What each family's script exercises

| Family | Base game | What its script must cover beyond the common steps |
|---|---|---|
| Jump and run | Lantern Peaks (the existing script, rewritten on blocks) | `plat2d` motion preview, side-view map strip |
| Explore and find | to write when the family opens | map of an open space, collect counters |
| Sneak and escape | Egg Garden | states card for the chasers, line-of-sight finding |
| Catch and dodge | apple catch | spawner timeline, survive or score claim |
| Fly and float | Storm Kite | `forces` preview, distance goal |
| Blast and battle | Snowball Fort | `ballistic` throw arc, ammo stat, first-person camera |
| Race | Dune Loop | `vehicle` preview, lap counter, ghost lap |
| Build and stack | Moon Tower | palette placing (DOM palette plus Pad pointer), height claim |
| Puzzle | Ice Push | grid map, Proved by search |
| Defend | Ember Hill | palette with costs, waves timeline, coin stat card |
| Grow and care | to write when the family opens | stats with change per second, slots |
| Story and quiz | The Night Library | `panel` and `choices` overlays, `bag`, `code` lock, graph card with endings reachable, quiz answer checks (rules.md section 10.3) |
| Music and rhythm | Rooftop Beat | beat-clock timeline, lanes HUD, best-score claim |
| Sports and party | Pillow Fight | two seats, per-seat controls card, fairness claim per side |
| Board and cards | to write when the family opens | turn-order timeline, board map, `choose` scheme |
| Sandbox and toys | to write when the family opens | no goal claims, look and performance claims only (M13) |

---

## 5. The app's look and the game's look (M12)

### 5.1 The rule that's dropped

model-language.md section 5 says the app's colours are derived from the world, section 8 lists "a whole new look for the app" as something a world provides, section 9 says the app's look comes from the world, and build-plan lang#31 applies the reskin to the stage frame. Naib's direction (realworld-worlds.md section 6) is the opposite: the app is a neutral platform in the Wishbox brand that frames whatever the kid made, and art styles belong to games. **Decided.** The reskin rule is dropped.

### 5.2 Where the line sits

**Contract.**

- **The game's content takes the game's look.** That's the stage, its HUD, its overlays (section 2), the stills and pictures inside cards, and the choices card's picture answers. They're drawn in the game's finish and palette.
- **Everything else is Wishbox and never changes per game.** That's the top bar, the chat, card frames and their text, the home page, the play page around the stage, the grown-up pages and the site. A kid can make any world in any style and the studio around it looks the same.
- **No blurred copy of the game around the stage.** The earlier designs (worlds.md principle 3, talk-to-make.md section 4, production-plan.md section 6) filled the space around the stage with a heavily blurred live copy so the room picked up the game's colours. That copy is dropped: it isn't game content, and the space around the stage is Wishbox's surface colour on every game, in the studio and on the play page.

The Wishbox theme can be dark or light (the brand sheet has both) as an app setting, independent of any game.

### 5.3 Overlay styling

**Contract.** `crates/art` derives a small set of overlay tokens (panel fill, text, accent, outline, and the finish's font) from the world palette and finish, and checks them before a version can be played: 4.5:1 for text and 3:1 for controls and focus rings, under normal vision and under the colour-vision simulations in `art::simulate_cvd`. If the derived set fails, the finish's own neutral overlay set is used instead. The check keeps lang#31's test, rescoped: every starter world and 1,000 random worlds produce overlay tokens that pass. **Proposed (pending Naib):** each finish offers one overlay font from a short vetted list, chosen for legibility at small sizes.

### 5.4 Finish palettes move out of `packages/brand`

**Contract.** monorepo.md used to put "the finishes' palettes" in `packages/brand`. They're in `crates/art`, which already owns `finish.rs` and `tokens.rs`, and reach TypeScript through `wbx codegen` into `@wishbox/spec` like every other catalogue type. The host reads overlay tokens from there.

`packages/brand` then holds only Wishbox: colour tokens, fonts, the mark and app icons, and Nova's name and art. The colour tokens from the brand sheet are Ink `#0B0C0F`, Spark `#FFC82E`, White `#FFFFFF`, Surface `#1D2027`, Mist `#F2F3F5`, Line `#DADDE3`, Red `#C9252C` (errors only) and Green `#13803F` (things Nova has checked), and the display face is Unbounded. These are the values in the design direction, not yet reviewed for production. An import rule keeps game code and the renderer from importing `@wishbox/brand`, so no game can pick up the app's colours by accident.

---

## 6. Naming and brand ADR (M12)

**Status.** Decided (Naib, 2026-12-25), and recorded in ADR 019. A trademark and app-store name check for Nova is still needed before the public launch.

**Context.** The docs were written for a product called Ghosties, with a cast of eight ghosts who each had a job: Boo builds, Lumen playtests, Fern lays out levels, and so on (art-brief.md). The product is now Wishbox, a neutral platform where art styles belong to games. An earlier brand sheet drew two helpers, Hatch (a box robot who builds) and Tick (a round robot who checks), and this section proposed them on 2026-12-24. Naib chose one helper instead, Nova, who does both jobs.

**Decision.**

| Name | What it is | Where it appears | Status |
|---|---|---|---|
| Wishbox | The product, the app and the brand | everything kids, parents and the site see; `packages/brand` | Decided |
| Nova | The one kid-facing helper. Nova talks with the kid, builds the game and makes each change, then plays every version first and says what got in the way ("I played it, and the last jump is too high") | the chat, the home page, claim cards, the play page, the share card; name and art in `packages/brand` | Decided (Naib, 2026-12-25); trademark and app-store name check pending |
| Lumen | The engineering name of the review system: the `lumen` crate, the LUM work units, verdicts and claims in docs. Nova's findings come from Lumen's claims, but the kid never sees the name | code and docs only, never kid-facing copy | Decided (Naib, 2026-12-25) |
| Boo, Hatch, Tick | Retired. Boo was the builder voice in older docs, and Hatch and Tick were the proposed builder and playtester. Docs that say "Boo says" mean Nova | archived docs in `.docs/design/` | Decided (Naib, 2026-12-25) |
| Wishbox | The product and the project name everywhere: the repo, the `@wishbox/*` package scope, and format identifiers (the tape magic `WBTP`, hash domain tags such as `wishbox/tape/1`, `wishbox-mechanics.d.ts`). Ghosties was the codename until 2026-12-25 and survives only as the name of the ghost cast, an art set | everywhere | Decided (Naib, 2026-12-25) |
| The ghost cast | Wisp, Mallow, Peaches, Fern, Pages, Penny and the rest are only an art set that games can use for heroes and characters, in their three finishes, like any other cast. None of them is shown in the app, and the progress card names steps ("Writing the rule", "Checking it") rather than helpers | inside games only | Decided (Naib, 2026-12-25) |

**Consequences.**

- Kid-facing copy has one helper, so the chat has one voice. Nova says what it changed and what it found when it played, and both read as the same helper's work. Section 8 lists the docs whose quoted UI copy ("Lumen finished it", "Boo says something broke") changed subject to Nova; the meaning didn't change.
- The pipeline behind Nova still has two parts: the builder agent that writes a version and Lumen that reviews it. Specs keep those role words for engineering and say Nova only for what the kid sees or hears.
- The rename to Wishbox happened before any format froze, so it changes no hash or tape. The identifiers freeze with the formats in Phase 0.
- The ghost cast keeps its value as art, and stops implying that the app has a ghost style.
- This spec doesn't record a trademark, domain or app-store name check for Wishbox or Nova. One is needed before the public launch.
- Kid-facing strings read Nova's name from `packages/brand`, so a change after that check is one value, not copy across the app.

---

## 7. Tests

| Test | Checks |
|---|---|
| Look only | Changing any View widget's kind, position or style, or the overlay tokens, leaves `simHash` and every per-step state hash unchanged |
| Choice replay | Tapes with `choice` events replay with identical hashes on every target in the determinism matrix (build-plan.md section 6.7), including choices for closed interactions and disabled options, which are dropped the same way everywhere |
| Choice order | A seat that queues `pick` then `combine` in one step gets two `choice` events in that order, with the combine using the picked item; a fifth choice in one step returns `ChoiceQueueFull` and leaves the tape unchanged; a tape with a choice before a join at the same step, or five choices at one step, fails to decode; a `Session` fed eight choices for one seat in one batch stamps them over two steps in arrival order, and client and server state hashes match |
| No WebGL input | No decorative widget has a hit target; a property test over the corpus finds no input that reaches the simulation except through the Pad or a seat event |
| Overlay access | Every interactive widget in the corpus has an accessible name and is reachable by keyboard; axe and the scripted screen-reader check pass (extends G5) |
| Navigation actions | Every overlay in the corpus can be completed with `move`, `confirm` and `back` alone, from a keyboard and from a gamepad fixture; focus opens on the record's `focus` and steps through `focus_order`; `@wishbox/overlays` reads no DOM key name outside its one mapping (APP-9) |
| Placement | An `at` overlay follows its thing's `anchor(key)` and falls back to `else` when the thing is removed; changing `focus`, `order` or `place` changes `lookHash` only |
| Controllers | Every Pad layout has a gamepad binding and every pointer scheme a cursor spec (SCH-9); a stick cursor tape and a tap tape at the same positions record identical bytes (SIM-5b); `pad_playable` is recorded for every corpus game |
| No unchecked text | Every string in an overlay traces back to a `VisibleText` that passed E11 (extends E11's property test to the overlay path) |
| IME | With a Japanese and a Chinese input method, Enter during composition doesn't send a chat message, typing in the chat doesn't move the hero, and full-width digits open the code lock |
| Overlay contrast | Every starter world and 1,000 random worlds give overlay tokens that pass 5.3, or fall back to the finish's neutral set |
| Bots use the same path | Lumen's bot actions for `choose`, `code` and `bag` (lumen-composed.md section 10.1) win the Night Library parity seeds through `choice` seat events only |
| Scheme pairing | Every overlay in the corpus names a Control whose scheme matches its widget by the table in 2.3; a `code` overlay over a `bag` Control, a `bag` with a `holder` that can select two instances, and a `choice` with a verb the `bag` scheme doesn't list are each rejected or dropped as 2.3 says |
| Brand imports | The import guard rejects any import of `@wishbox/brand` from `crates/render`, game code or overlay styling |
| Family gate | O7's allowlist can't include a family without a passing script (section 4.2) |

---

## 8. What other documents need to change

These are for the owners of those files; this spec doesn't edit them. Status 2026-12-24: the items below have been applied in the files they name, and the kid-facing names sweep was applied on 2026-12-25, after Naib named the helper Nova. production-plan.md carries the changes as superseded notes rather than rewritten sections, and model-language.md was rewritten on 2026-12-24 to match. The list stays as the record.

- **engine-flexibility.md Appendix A:** Ember Hill's `palette` and `choices` move from `hud` to `overlays` (2.3).

- **kernel-contracts.md sections 4.2 to 4.4:** the `choice` seat event kind, its `arg` layout, its place in the Input phase latch order, the per-seat queue of up to four choices per step with the `ChoiceQueueFull` status, the `choice` kind in `SeatStream.events`, non-decreasing event steps with same-step records in latch order, and the `Session` stamping cap in 4.6 (section 2.5). Frame data gains the widget section (2.4).
- **rules.md section 4.2:** the `choice` event's fields `control`, `verb`, `option`, `item` and `with`, and the verb table in section 2.5.
- **The Slots and Control block schema:** per-seat `selected` on palette and bag interactions as simulation state in the state hash, with the clearing rules in 2.5, and the bag preset's default rules.
- **things-and-players.md section 5.4 and the block schema:** the split between the Control (simulation) and View (look) parts of an interaction (2.3), the `code` and `bag` schemes, and the `holds` field on `choose`, `code` and `bag` (2.3, 2.6).
- **engine-flexibility.md section 5.4 and model-language.md section 2:** add the `code` and `bag` Control schemes; list `choices` with the interactive widgets, not the HUD widgets.
- **lumen-composed.md section 10 and build-plan.md LUM-6L:** bot actions for `code` and `bag`.
- **engine-flexibility.md section 5.4:** add `code`, `bag` and `scores` to the widgets, and mark each widget interactive or decorative.
- **build-plan.md:** rewrite lang#31 as the overlay token check (5.3); extend G5 and E11 as in section 7; change the claim table's card copy to Nova (3.3); APP-1 builds `packages/brand` as Wishbox only; add the family gate to O7.
- **production-plan.md:** replace section 6.1's card list with section 3 of this spec; change part 5's gate from the Lantern Peaks script to the family scripts.
- **model-language.md:** remove the last paragraph of section 5, change section 8's "a whole new look for the app" row to "a whole new look for the game, including its panels", and change section 9's first bullet to say the app's look is Wishbox's and in-game overlays take tokens derived from the game's palette and finish.
- **monorepo.md:** move finish palettes from `packages/brand` to `crates/art`, and add the brand import rule.
- **Kid-facing names, as a sweep (applied 2026-12-25 to build-plan.md, monorepo.md and `.docs/spec/`).** Every live doc that quotes or describes kid-facing copy with Boo, Hatch, Tick or Lumen as the speaker changes its subject to Nova. Where a doc means the internal turn agent or the review system, it uses role words ("the builder agent", "Lumen"). Engineering uses of Lumen (the crate, verdicts, LUM units) stay. A search for `\bBoo\b` and for "Lumen" followed by a verb of speech or play finds them. The ones in current specs and plans at the time of writing:
  - **spec/releases-and-turns.md** sections 3, 4, 5 and 6: "Boo says", "Boo offers", "Boo's line", "Boo is building".
  - **build-plan.md:** D17, O6, O17, B1 ("Boo says something broke and Lumen is looking"), F6, the conflict table's "Boo's line" row, the claim table in section 3.6 ("Lumen finished it", "Lumen won N of M runs", see 3.3), step 7 of the turn pipeline, TRN-10, the turns invariant and the budget row 13.
  - **production-plan.md** sections 1, 2, 3, 5, 6, 7 and 9, including the progress line "Boo is writing the rule", "Lumen is testing it", which section 6's ADR replaces with step names.
  - **spec/rules.md** sections 9.3 and 10.3, **spec/art-pipeline.md** section 4 and 7.4, **spec/lumen-composed.md** sections 8 and 11, and **model-language.md** section 1.
  - **product-walkthrough.md and art-brief.md:** note the name mapping in section 6 when they're next edited.
  - Older material (platform.md, talk-to-make.md, walkthrough-goose.md and the HTML in `design-doc` and `eng-doc`) changes only if it's revived.
- **worlds.md (applied):** its chrome tone "taken from the game", the room taking its light from the game and the tier 3 fallback to a colour from the game follow the reskin direction section 5.1 drops. It carries a superseded note pointing to section 5.2, and open question 1 is closed.

---

## 9. Open decisions

1. **Decided (Naib, 2026-12-25):** the `choice` seat event as the path for discrete widget input, with its `arg` layout (control, verb, value), now in kernel-contracts.md 4.2 to 4.4 and spec/abi-v1.md 6.2 (2.5).
2. **Decided (Naib, 2026-12-25), with spec/slots-and-graphs.md:** choice verbs and selection: what each verb means, `combine` taking its first item from `selected`, when `selected` is set and cleared, a palette entry staying selected after a place, the bag preset's default rules, and bag item indices counting the slot's contents in put-in order, and the `bag` `holder` defaulting by owner kind (2.3, 2.5).
3. **Code lock limits:** up to 4 symbols, from up to 10 digits or up to 16 colours or shapes, and no letter set in the pilot (2.3, 2.5, 2.8).
4. **Holding the game** while a choice or code is open, in single-seat games only, with `holds` on by default for `choose` and `code`, off by default for `bag`, and off for timed quizzes (2.6).
5. **Announcement rate:** at most one live-region announcement per HUD widget every 2 seconds (2.7).
6. **No free text inside games** in the pilot; naming comes from a vetted list or through the chat (2.8).
7. **Claim cards per turn:** at most three, failing first, the rest under "more checks" (3.3).
8. **Where acceptance tables live:** `.docs/acceptance/<family>.md` in the repo (4.2).
9. **Overlay fonts:** one per finish, from a short vetted list (5.3).
10. **Decided (Naib, 2026-12-25):** Nova plays every version to check it, and claim card copy is Nova speaking ("I finished it") (3.3, 6). Tick is retired.
11. **Decided (Naib, 2026-12-25):** Lumen as the review system's engineering name only, never kid-facing (6).
12. **Decided (Naib, 2026-12-25):** Nova as the one kid-facing helper, who also builds the game. Hatch is retired (6).
13. **Decided (Naib, 2026-12-25):** Boo retired as an app voice, and the ghost cast kept only as an art set for games (6).
14. **Decided (Naib, 2026-12-25):** the project is Wishbox in code and formats too; the Ghosties codename is retired (6).
15. **Decided (Naib, 2026-12-25):** no ghost is shown in the app (6).
16. **Trademark, domain and app-store name checks** for Wishbox and Nova before the public launch (6).
17. **The brand sheet's colours and display face** as production tokens, once reviewed (5.4).
18. **Several choices in one step:** a seat queues up to four choices per step, latched in arrival order after its join or leave with `selected` updated between them; a fifth is rejected with `ChoiceQueueFull` and resent by the host after the step; the `Session` stamps overflow onto later steps; tape records sharing a step keep latch order (2.5).
19. **Panels without buttons:** a panel only shows text, and a question beside it is a `choices` overlay over a `choose` Control (2.2).
20. **Decided (Naib, 2026-12-25):** panel and end-card conditions evaluated by the simulation in an output-only pass in every step's Frame phase, reported in the frame's `panels` and `end` sections (2.4).
21. **The `code` and `bag` Control schemes** and their fields, and the one-to-one pairing of overlay widgets with schemes (2.3).
