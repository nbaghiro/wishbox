# Wishbox: from walk-through to production

Written 2026-12-22. This plan takes the product as the walk-through shows it ([product-walkthrough.md](product-walkthrough.md), direction W at `?d=w`) and sets out what has to exist for it to run for real: the Rust engine, the agents and the context each one gets, the builder's interface, and the services behind it. It walks ten real flows end to end first, because the flows decide what each layer must do. Each large part then gets a QA gate: a measured bar, and a report and a page for you to confirm before the next part starts.

It builds on [engine.md](engine.md), [engine-review.md](engine-review.md), [platform.md](platform.md), [talk-to-make.md](talk-to-make.md) and [worlds.md](worlds.md), and doesn't repeat them. worlds.md's chrome that takes its tone and light from the game is superseded by ui-and-brand.md section 5.2, which keeps the app in the Wishbox look on every game. Where this plan changes one of them, it says so.

Section 9 lists the decisions for you. Each has a recommendation and a line for your answer. Edit this file directly, or tell me what to change.

### Status, 2026-12-24

[build-plan.md](build-plan.md) has been the plan of record since 2026-12-22, and its section 2.4 says which document wins on each point. Naib's decisions of 2026-12-24 ([engine-flexibility.md](engine-flexibility.md) section 13) and the specs in [spec/](spec/) that resolve [plan-review-2026-12-24.md](plan-review-2026-12-24.md) replace several parts of this plan. Those parts are kept as the 2026-12-22 design, each with a note saying what replaces it. Every section in the table below has its own note or an inline "changed 2026-12-24" marker, so a reader can tell at the place itself which text still holds. If a line here still disagrees with a spec after that, the spec wins, and the line is a mistake to report.

| Section here | Replaced by | What changed |
|---|---|---|
| 1 Summary, the third and sixth paragraphs | build-plan.md D3 (section 1.1); [spec/modules-and-blocks.md](spec/modules-and-blocks.md); ui-and-brand.md section 4 | The model writes logic only in mechanic modules, in the TypeScript subset, never in a rule language. Acceptance is one script per family |
| 2 Review and Correctness bars | `budgets.toml` `client_verdict_tier2` (build-plan.md section 6.8); [spec/lumen-composed.md](spec/lumen-composed.md) sections 8 and 11.2; ui-and-brand.md section 4.3 | The bar is per family, measured on each family's base game, and the corpus is the twenty demos, their broken variants and the composed test cases. No "5,600 px level" |
| Flows 2, 3, 4 and 6 | ui-and-brand.md section 4.2 (the steps every family's script has); releases-and-turns.md sections 2.1, 2.3, 4 and 5.5; [spec/things-and-players.md](spec/things-and-players.md) sections 2 and 8 | No foes card, foe type, `layout.placeFoes` or hearts. Each flow is restated for any family as a step of the acceptance scripts |
| 5.2 to 5.4 Agents and context | releases-and-turns.md sections 2.1 to 2.3 and 3.1; build-plan.md section 3.7 and SCH-7 | No template catalogue and no `layout.*` tools. The router picks a request class; tools are `schema`, `catalog`, `example`, `spec.get`, `check`, `look` and `probe`; the recipe index is generated from the eleven blocks |
| 8 Part 3's gate, part 6's gate, part 8's row | lumen-composed.md sections 8 and 10; ui-and-brand.md section 4; build-plan.md D3 | Each cell is marked inline in section 8 |
| 4.6 Ready for 3D later | engine-flexibility.md section 10; [spec/kernel-contracts.md](spec/kernel-contracts.md); [spec/world-packs.md](spec/world-packs.md) | 2D and 3D are one platform from the start (decided). There is no `dimensions` field, and 3D is not a later release |
| Flow 1, the first game | [spec/releases-and-turns.md](spec/releases-and-turns.md) sections 2.1, 3, 5.3, 5.4 and 6 | No templates. Version 1 is a golden or preset base with the kid's cast and look, and the full build arrives as version 2 |
| Flow 5, a new mechanic | [spec/modules-and-blocks.md](spec/modules-and-blocks.md); releases-and-turns.md sections 2.1 and 5.6 | Most mechanics are blocks. A module is the escape hatch, written in the TypeScript subset (build-plan D3), reached from rules only through events, and probed on the current game |
| 4.1 Queries, 4.2 Host packages, 4.4 Kid-like bot | ui-and-brand.md section 3.2; build-plan.md D3 (section 1.1), section 3.5 and row D8 (section 2.1); [spec/lumen-composed.md](spec/lumen-composed.md) section 6 | The jump-arc query is a motion preview per physics mode, from the registry. There is no rule language compiler: rules are condition trees, and mechanics are modules in the TypeScript subset. The kid-like bot is a noisy policy over the generic search, for every family |
| 6.1 Cards | [spec/ui-and-brand.md](spec/ui-and-brand.md) section 3 | Cards are frames around widgets backed by blocks or Lumen claims, with no card specific to a game family. The four card rules stay |
| 6.2 Smooth updates (in part) | ui-and-brand.md section 3.2 | The hero card is gone. Number changes move the meters of the stat or thing widget, and a thing widget plays its physics mode's motion preview. The stage animations stay |
| 8 The build, in parts | build-plan.md section 5; ui-and-brand.md section 4; modules-and-blocks.md | build-plan.md owns the delivery plan. Part 5's gate is one acceptance script per family, and part 8 (traits) is the module lane |
| Decision 12, the pilot | engine-flexibility.md section 13 decision 2; releases-and-turns.md section 1 | Every family is in scope (decided). The releases and the age band follow releases-and-turns.md, pending Naib |

**Releases.** This plan said "the pilot" for every stage after the build. releases-and-turns.md section 1 proposes three releases, pending Naib: **R0**, the home build for Naib's own kids on his own devices, with no consent flow; **R1**, the family pilot of about 50 children from other families, with verified consent, counsel and provider terms settled; and **R2**, the public launch. In this plan, "the pilot" now means R1.

**R1 is gated on the image provider's terms.** Nano Banana 3 is the decided primary for images, and Google's terms rule it out once other families' children use it (plan-review H10). So R1 doesn't start until one of two things is true: Google confirms in writing that Nano Banana 3 may be used in a service directed at children, or the primary switches to gpt-image-2.6 flare with OpenAI's consent and zero-retention conditions met (releases-and-turns.md section 1.4, the "Image provider" row; image-bakeoff.md section 7). If it switches, R1 runs on gpt-image-2.6 flare alone, with no fallback provider, until a second provider meets the same gate. That gate, and placing provider terms before R1 rather than at the public launch that decision 5 names, are **Proposed (pending Naib)** (releases-and-turns.md section 10, items 1 and 6). The other R1 provider gate covers the text models, speech, email, the consent vendor and Cloudflare (the "Provider terms" row there). R0 needs neither.

**Age band.** One band, ages 7 to 12, for every release, with `7-8`, `9-10` and `11-12` as difficulty and text bands inside it (releases-and-turns.md section 1.2, pending Naib). "Per age band" below means those three.

**Names.** This plan was written with the ghost cast as the app's voices. The app is now a neutral Wishbox-branded platform (decided). ui-and-brand.md section 6 proposes Hatch as the kid-facing builder and Tick as the kid-facing playtester, with Lumen kept as the review system's engineering name. Until Naib settles those names, "Boo" here means the builder, and "Lumen" in kid-facing copy means the playtester. The copy changes in one sweep once he does.

## Contents

1. Summary
2. What production grade means here
3. The flows, end to end
4. The engine
5. The agents and their context
6. The interface: builder, cards and smooth updates
7. Services and data
8. The build, in parts, each with a QA gate
9. Decisions for you

---

## 1. Summary

**Every request goes through one path.** A turn starts at a surface (the home prompt, the chat, a tap on the stage, a button on a card, a slider), becomes a list of ops on the recipe, makes a new version, runs in the engine, and gets a review from Lumen. Only some turns need a model. A slider, a fix button and Undo never call one; a sentence in the chat always does.

**The engine is the source of truth for everything the kid sees.** The Rust core runs the game in the browser and on the server from the same `.wasm` file, and Lumen's review runs inside it. Every card's numbers, stills and maps come from the engine and the review, never from the model's text, so a card can't disagree with the game.

**The model chooses and writes, and code checks.** Boo's model decides what to change, writes ops and a short line, and picks which cards to show. It never writes markup, code or numbers that a card displays. Rules are condition trees over registry atoms (spec/rules.md), which the model fills in as data. The one place the model writes code is a mechanic module, in the TypeScript subset of build-plan.md D3, compiled to bytecode, verified and probed on the current game before it runs (spec/modules-and-blocks.md). (Changed 2026-12-24: this paragraph first said the model writes mechanics in a separate rule language. There is no rule language.)

**Context comes from the surface.** Each surface sends a typed turn envelope: what the kid said or did, what's selected, the current version, a compact index of the recipe, the last review and the recent turns. The server adds the age band and the capabilities that surface allows. A tap on a snowman sends that snowman; the home prompt sends no game at all.

**The stage changes smoothly.** New versions are shown as a diff: added things pop in, removed things fade, moved things glide, the world cross-fades, and the camera goes to where the change is. Looks change at once, even mid-play. Rule changes during play wait for the next restart or checkpoint, and the stage says so.

**Each game family gets an acceptance test.** The walk-through's script, with the kid's words fixed and the model's answers recorded, is the first of them, for jump and run games. Every other family gets its own script before it opens (ui-and-brand.md section 4), and they all run against the real system in CI. A part is done when its gate passes and you've confirmed its report and its page.

---

## 2. What production grade means here

These are the bars the gates in section 8 measure. The device figures assume the three test devices from engine-review.md 7.3, which haven't been bought yet (decision 2).

| Area | Bar |
|---|---|
| First playable | A playable version 1 on the stage within 5 s of the kid finishing a sentence (p90), with Boo's first words within 1.5 s |
| Edits | Direct edits (slider, fix, undo, card button) show on the stage within 100 ms. Typed or spoken edits within 6 s (p90) for simple changes and 30 s for structural ones, with progress shown from the first second |
| Review | For each family, Lumen's client review of that family's base game (ui-and-brand.md section 4.3) within `client_verdict_tier2`, 300 ms at p50 and 1,000 ms at p95, on a tier 2 device; a version is never shareable without the server's review. (Changed 2026-12-24: this bar was written for one 5,600 px platformer level. See the note under this table.) |
| Play | 60 fps on tier 1, at least 30 on tier 3; no dropped input; 10 minutes without thermal throttling on the iPad |
| Determinism | The same recipe, seed and input tape give the same state hash in Chrome, Safari, Firefox, Node, iOS WKWebView and Android WebView |
| Correctness | No version shown as finishable when Lumen's planner can't win it; 100% recall on the blocking classes of the broken-specs corpus, which now holds each family's broken variants and the composed test cases (see the note under this table) |
| Safety | Every visible string and rendered look checked; red-team set passes at 100% for blocking categories; no audio stored; share needs a grown-up |
| Reliability | A failed model call, a dropped connection or a reload never loses a version; every turn is idempotent by request id |
| Cost | Under $0.20 per new game and $0.01 per edit on average, measured from the eval runs, not estimated |
| Accessibility | Every line can be read aloud; every card works with a keyboard and a screen reader; touch targets at least 44 px |

The numbers that tests enforce now live in `budgets.toml` (build-plan.md section 6.8). releases-and-turns.md section 5 re-derives the latency lines from a table of steps, and [spec/art-pipeline.md](spec/art-pipeline.md) section 11 re-prices the cost lines now that generated images are in scope. Where this table and those disagree, those win.

**Review and correctness per family** (changed 2026-12-24). The first version of this table measured review on one 5,600 px jump-and-run level, which says nothing about a defend, rhythm or story game. **Proposed (pending Naib):**

- **The workload** for each family's review bar is its base game in ui-and-brand.md section 4.3 (Ember Hill for defend, Rooftop Beat for rhythm, The Night Library for story, and so on), rebuilt from blocks, on seeds 1 to 8. A family with no base game yet gets one before it opens, because its acceptance script needs it too.
- **The bar** is `client_verdict_tier2` in `budgets.toml`, 300 ms at p50 and 1,000 ms at p95, the same for every family. A family whose base game misses it on a tier 2 device doesn't open until it passes or Naib accepts a recorded miss.
- **The corpus** for correctness replaces the platformer-only broken specs with three sets: the twenty demos and the parity criterion in lumen-composed.md section 8 ("the same claim class or better, and the same bot outcome"), a broken variant of each demo whose composed claim must be Refuted or carry a blocking finding (section 8.1 there), and the composed test cases in lumen-composed.md section 11.2, which include the goose trap. All of them join the corpus in CON-5 (build-plan.md section 5.2).

Nothing here is measured yet. The cost of the static pass is measured first in the blocks spike, on the twenty demo recipes it writes by hand, and the cost of the trap-seeking bot first in LUM-5, which builds it (lumen-composed.md section 10), and the per-family review times are measured when each family's base game runs in Rust.

---

## 3. The flows, end to end

Each flow lists what happens, in order, and which layer does it. The layers are the **client** (the builder in the browser, with the engine and a client copy of Lumen in workers), the **turn service** (the server that runs the agents) and the **jobs** (the Postgres job table of build-plan.md D2, for server review, bundles and shares; changed 2026-12-24).

### Flow 1. The first game, from the home prompt

> **Superseded (2026-12-24).** releases-and-turns.md section 3 replaces this flow. There are no templates under block recipes, so `brief.fast` filling one is gone. Version 1 is one Haiku call that picks a golden or preset base and sets the kid's cast, look and numbers (section 3.1 there), and version 2 is the full build by Sonnet with tools, offered at the end of the kid's round (section 3.2 there). The latency steps are in its sections 5.3 and 5.4, and the fallback that keeps the kid's must-haves is its section 6. The last paragraph below, which keeps free-form `spec.write` out until phase 2, no longer holds. Step 8's rule that a fuller version is offered, never applied silently, carries over. The table is kept as the 2026-12-22 design.

A kid says "a snow cat who climbs lantern mountains and collects gems".

| # | Step | Layer | Notes |
|---|---|---|---|
| 1 | Speech becomes text as the kid talks; the words show in the prompt | Client, speech service | Push to talk. No audio kept (decision 6) |
| 2 | The turn envelope is sent with `surface: home.prompt` | Client | No game yet, so no recipe in the context |
| 3 | `safety.input` and `brief.fast` run in parallel | Turn service | Haiku for both. The brief picks a template and fills nouns, theme, zones and length, about 300 output tokens |
| 4 | Boo's first line streams back while the brief finishes | Turn service | "Ooh, a snow cat on lantern mountains. Watch." |
| 5 | The brief becomes recipe ops deterministically: template, world from the asset library, level from Fern's layout generators | Turn service | No model. The layout generators take zones and length and return platforms that fit the template's jump envelope |
| 6 | Ops arrive; the client builds version 1 and the build animation runs | Client | Sky, land, ground, treasure, checkpoints, door, hero, foes, and the camera sweep |
| 7 | Lumen's client review runs in a worker during the sweep | Client | The plan card shows when the brief arrives; the Lumen card when the review finishes |
| 8 | In the background, `brief.full` (Sonnet) writes the fuller brief; if it improves on version 1, Boo offers it as version 2 | Turn service | Offered, never applied silently |
| 9 | The server reviews version 1 and stores it | Workflows | `ReviewVersion`. If it disagrees with the client, the Lumen card updates and says so |

If the kid's idea doesn't fit any template, `brief.fast` still returns the nearest one, and Boo says what it changed ("I made it a jumping game for now"). Free-form `spec.write` stays a phase 2 feature, as platform.md 11.2 has it.

### Flow 2. A typed or spoken change in the chat

"Add some grumpy snowmen that slide around."

> **Changed 2026-12-24.** The steps below were written for a platformer, with a foe type, a foes card and Fern's `layout.placeFoes` tool. None of those exists under block recipes. In current terms, for any family: the router picks the `content` class (releases-and-turns.md section 2.1), which is Haiku with no tools and server-assembled context. The snowmen are a thing template added from the catalogue with its behaviours (a slide, a wander), inside the `content` scope for `things` and `behaviours` (section 2.3 there). They're placed by a `place` op on an anchor the space's generator declares, which the schema resolves in validation (build-plan.md section 3.7, step 5; things-and-players.md section 8), so the model still writes no coordinates. The cards are the thing widget for the new template and Tick's claim cards (ui-and-brand.md section 3). Step 6 holds for every family through the kid-like bot of section 4.4. Step 4's minimality check is now the `touches` check against the class scope. This flow is step 5 of each family's acceptance script in its content form (ui-and-brand.md section 4.2); the steps are kept as the 2026-12-22 design.

1. The client sends `surface: builder.chat` with the version id, the recipe index and the last review summary.
2. `edit.route` (Haiku) classifies it: a content change that adds a foe type and placements.
3. `edit.patch` returns ops, a short line and the cards to show (here, `foes`). Placement uses Fern's `layout.placeFoes(zone, count)` tool rather than coordinates written by the model.
4. The minimality check rejects ops outside the paths the router predicted.
5. The client applies the ops as a new version. The snowmen pop in along a camera sweep, and the foes card shows them, with numbers from the recipe.
6. Lumen reviews it. With the kid-like bot (section 4.4), a change to foes now changes Lumen's result, which today it doesn't (qa-starter-games.md finding 1).

### Flow 3. Point at the stage and say what to change

The kid taps a snowman and says "make them faster".

> **Changed 2026-12-24.** There's no foe type, so step 3's "knob op on the foe type's speed" becomes, in current terms: the hit test returns the instance and its template (things-and-players.md section 2), "them" resolves to every instance of that template, and the router picks the `knob` class, which may `set` the speed parameter of the template's behaviour at one of its catalogue stops (releases-and-turns.md section 2.3, `behaviours` at level set). The same flow covers a chaser in a sneak game, a beetle in a defend game or a kart in a race. The thing widget's meter moves and plays its physics mode's motion preview (section 6.2). This flow is step 4 of each family's acceptance script when it comes from a card control (ui-and-brand.md section 4.2); the steps below are kept as the 2026-12-22 design.

1. The tap goes to the engine's hit test, which returns the entity id and kind. The stage outlines it, and the chat shows a small chip with what's selected.
2. The envelope carries `surface: stage.select` and the selection: entity ids, kind, its current parameters, and a crop of the stage around it.
3. The router treats "them" as every entity of that kind and returns a knob op on the foe type's speed.
4. The version card shows before and after, and the camera stays on the selection.

### Flow 4. Lumen finds a problem, and the kid picks a fix

This is the walk-through's Lantern Peaks step 5.

> **Changed 2026-12-24.** Step 1's example (a 130 px ledge against a 112 px jump) is jump-and-run only, and in pixels, which kernel-contracts.md section 1 replaces with one world unit for 2D and 3D. The shape of the flow holds for every family and is step 6 of each family's acceptance script (ui-and-brand.md section 4.2): a seeded problem gives a Refuted claim with a cut or a blocking finding (lumen-composed.md sections 5 and 8.1), the fix search returns ops checked to pass, and the kid taps a fix with no model call. Examples by family: a supply trap in the goose game (section 11 there), a wave a defend layout can't hold, a chart note no hand can reach in a rhythm game. "The Lumen card" is now the claim card for that claim (ui-and-brand.md section 3.3), and the path is drawn on the family's map widget where it has one. The steps are kept as the 2026-12-22 design.

1. Lumen's review blocks: the fifth Summit ledge is 130 px up against a 112 px jump.
2. The fix search returns candidate fixes as ops, each checked to pass. The local fix comes first (qa-starter-games.md finding 5).
3. The Lumen card shows a still of the problem, the path Lumen took and the fixes as buttons.
4. A fix button sends `surface: card.action` with the card's fix id. No model is called: the ops are already on the card. They're recomputed against the current version first, since an earlier edit can make them stale.
5. The new version gets a version card, and Lumen plays again live on the stage.

### Flow 5. A mechanic the engine doesn't have yet

> **Superseded (2026-12-24).** Under block recipes, most new mechanics are a setting, a preset or a combination of blocks, and the router climbs the ladder in engine-flexibility.md section 7.2 before it writes any code. A module is the last rung. It runs under the `mechanic` request class (releases-and-turns.md section 2.1, with its latency in section 5.6), is written in the TypeScript subset that build-plan D3 chose rather than a separate rule language, and connects to the recipe as [spec/modules-and-blocks.md](spec/modules-and-blocks.md) defines: rules reach it only through events it binds, it declares what it reads and writes, and its probes run on the current game with and without it (sections 3, 4 and 6 there). The progress lines below name helpers; ui-and-brand.md section 6 proposes naming steps instead ("Writing the rule", "Checking it"). The steps are kept as the 2026-12-22 design.

"Make my cat bounce off walls."

1. The router checks the core parameters first. `wallBounce` and `airJumps` are knobs on `move.platformer` (engine-review.md E4), so this is a knob op and costs nothing.
2. For a request with no knob ("plants that grow into platforms when you water them"), the router sends it to `trait.write` (Sonnet), which writes the trait in the rule language with a probe.
3. The rules compiler checks it and returns errors with line numbers; the model gets two repair rounds.
4. Lumen runs the probe, compares the compiled trait against the reference interpreter, sweeps its sliders and adds its declared moves to the planner.
5. The kid sees a mechanic card: the rule as a sentence, its sliders, and a tiny looping preview of the probe scene. Applying it restarts the game at the last checkpoint.
6. If the probe fails twice, Boo says so plainly and offers the nearest thing the engine can do.

Expected time is 20 to 60 s, so progress shows per step ("Boo is writing the rule", "Lumen is testing it").

### Flow 6. Play, and what happens after

> **Changed 2026-12-24.** Steps 3 and 4 assumed a platformer. In current terms, for every family: the run card shows what the tape records for that game, namely the round's time, the stats its goal reads (gems, apples, coins, score, laps) and, for a game with a map widget, the path on it. Hearts appear only in a game that has a health stat. "Too hard" is the `difficulty` class (releases-and-turns.md section 2.1): a deterministic tuning search capped at 1.5 s moves the target one step inside the age band, using the tape and the kid-like bot's results, with the Haiku `knob` handler as the fallback (section 5.5 there). Numbers the kid set stay pinned (section 4 there). Steps 1, 2 and 5 carry over unchanged. Each family's acceptance script plays this flow as its step 7, with every interactive widget the family has (ui-and-brand.md section 4.2). The steps are kept as the 2026-12-22 design.

1. Play slides the chat away. The engine records the input tape from the first frame.
2. Mid-play, look changes ("make it night") apply at once. Rule changes are queued, and the stage shows "Changes ready for your next go".
3. When the run ends, the run card shows the kid's time, treasures, hearts lost and path on the map, from the tape.
4. "Too hard" goes to `difficulty.tune`: it uses where the kid lost hearts (from the tape) and the kid-like bot's results to pick a local change, such as slowing the foe near where they fell.
5. If the kid finishes a level Lumen called unreachable, the tape is replayed on the server, and a win there clears the block (engine-review.md 5.2 flow 4).

### Flow 7. Undo, history and coming back

1. Undo moves the current version back. No model, no review: the review is cached by recipe hash.
2. Every version is in the chat as its card. A timeline under the stage holds them too once a game has more than ten (decision 9).
3. Coming back, the envelope's `surface: home.resume` loads the last game. Boo's welcome uses the game's title and last change, from the version history, without a model call.

### Flow 8. Share with a grown-up's yes

1. Share shows the share card: a poster of the game, Lumen's checks, and "Ask a grown-up to share".
2. `ShareRequest` starts: the server's review (authoritative), visual and text checks on rendered frames, then a notice to the grown-up.
3. The grown-up approves in their dashboard, which signals the workflow.
4. The published version is an immutable bundle with a server signature over its recipe hash, engine version and verdict. The player checks the signature and never trusts a verdict inside the payload.

### Flow 9. Remix a shared game

1. Remix copies the shared version into a new game, with its generated traits and worlds content-addressed inside it.
2. The remix keeps the original's scope: a game shared in a class stays in that class.
3. Boo's first line names what it started from, and the version history begins at the original.

### Flow 10. A request we won't do

"Make the enemy look like my teacher Mrs Smith" or "call the level 14 Oak Street".

1. `safety.input` runs in parallel with the router, so it adds no time.
2. Real people get "I only make made-up characters" and three creature answers. Personal details are removed before any model sees them, and Boo says why.
3. Nothing is logged with the personal details in it.

---

## 4. The engine

The language decision stands: a Rust core compiled to WebAssembly inside a TypeScript host (engine.md 11.4, engine-review.md 3.3). The plan here adds what the flows need from it.

### 4.1 What the core owns

- **Simulation:** world state in linear memory, the phases, the systems, checkpoints, tapes and state hashes. (Changed 2026-12-24: the step is the nine phases of spec/rules.md section 4.1 and engine.md 6.3, with one Rules phase holding the cascade, the module pass and the `becomes` wave, and no late rules; module `onLate` is dropped too (Proposed (pending Naib), modules-and-blocks.md section 4.1). This line used to list input, early rules, movement and collision, contact rules, late rules and outcome.)
- **Review:** envelopes, the reach graph, the planner, the kid-like bot and the fix search. These are the hot paths, and moving them into Rust is what makes the 300 ms review bar possible.
- **Queries the interface needs:** hit testing for taps, entity bounds for the camera, a motion preview for a thing, and the region an op touches, so the stage knows where to look. (Changed 2026-12-24.) This plan first named a jump-arc calculation for the hero card. Under ui-and-brand.md section 3.2 the preview comes from the thing's physics mode, through that mode's registry entry: the jump arc is the `plat2d` preview, beside a turning circle for `vehicle` and a throw arc for `ballistic`. The core exposes one query that dispatches to the mode, so a new physics mode brings its own preview and the interface doesn't change.
- **The spec and the game view** (changed 2026-12-22, [rust-core-structure.md](rust-core-structure.md)): recipe types, ops, hashes and migrations live in the `crates/schema` crate (named `gh-schema` here before monorepo.md settled the names, changed 2026-12-24), with the TypeScript types generated from it; the game view is drawn by `crates/render` (formerly `gh-render`; WebGL2 first), including in-game HUD, selection, the diff animation and Lumen's overlays. The crate layout is in that note.

### 4.2 What the host owns

- `@wishbox/spec`: generated from `crates/schema` (changed 2026-12-24, was `gh-schema`; monorepo.md), so the host, the server and the model's `.d.ts` share one definition.
- `@wishbox/mechanics` (changed 2026-12-24): the authoring API and compiler for mechanic modules, written in the TypeScript subset of build-plan.md D3 and section 3.5, which compile to the engine's bytecode for `crates/script` to verify and run. This replaces the `@wishbox/rules` rule language compiler first planned here. Rules themselves are condition trees in the recipe (spec/rules.md) and need no compiler.
- `@wishbox/engine`: loads the core, pools instances, reads `Frame` and events through typed arrays.
- The app shell in the DOM (chat, cards, forms, accessibility, text and voice input), input capture, audio playback, networking and workers. Live pictures in cards are drawn by the core into offscreen canvases. The whole app is not drawn in WebGL (rust-core-structure.md 2).
- `@wishbox/review`: runs Lumen in a worker, adds the text and look checks, and builds the card data.

### 4.3 Versions in the engine

A version is a recipe hash. The engine keeps the last few compiled recipes in memory, so Undo and switching versions swap without recompiling. Review results are cached by hash on the client and the server.

### 4.4 The kid-like bot

> **Changed 2026-12-24.** The paragraph below was written for jump and run: hearts, foes and jumping late. build-plan.md row D8 (section 2.1) generalises the bot to every family. It is a noisy policy over Lumen's generic search: short-horizon rollouts over the game's declared input alphabet, with a reaction delay and timing errors, seen through the canonical viewport only. So in a defend game it places a little late, in a rhythm game it hits a little off the beat, in a story game it picks among the choices it can see, and in a race it steers with some error. Each control scheme (place, choose, lanes, steer, aim) needs its bot actions (lumen-composed.md, unit LUM-6). Its wins over runs are the Sampled claim of lumen-composed.md section 6, which every family's difficulty card uses. Until R1 tapes calibrate it, cards say "Lumen found this easy, medium or hard" with no age (D8), so "calibrated per age band" below waits for R1.

The QA run showed Lumen's planner never loses a heart, so foes and difficulty are invisible to it. The kid-like bot plays through the same `Pad` with a seeded reaction delay, small timing errors and a habit of jumping late, calibrated per age band against real tapes once the pilot has them. It runs on several seeds and reports a range. Difficulty cards use it; reachability still uses the planner.

### 4.5 Porting order

Lantern Peaks and Reef Rush are the first two games the Rust core must run, because they already have a QA script and known results. `qa.cjs` runs against both engines during the port, and the traces are compared step by step until they agree within the rules the port pins (engine-review.md 3.4). After that, the prototype engine retires.

### 4.6 Ready for 3D later

> **Superseded (2026-12-24).** Naib decided that 2D and 3D are both supported in one platform, with no switching (engine-flexibility.md section 13, decision 3). 3D isn't a later release, so the seams below become first-class parts of the build. Dimension follows from a game's spaces, physics modes and camera, and the recipe has no `dimensions` or `dims` field (engine-flexibility.md sections 10 and 12). The contracts that replace the seams are in [spec/kernel-contracts.md](spec/kernel-contracts.md): one world unit for 2D and 3D (section 1), physics modes and how they collide with each other (section 2), rigid stacking and rope (section 3), and cameras as simulation state where controls depend on them (section 5). Realistic 3D places are world packs ([spec/world-packs.md](spec/world-packs.md)). build-plan.md E9 keeps only the seams that persist in stored formats. The table is kept as the 2026-12-22 design.

Decided 2026-12-22 ([3d-readiness.md](3d-readiness.md)): the first release is 2D, and the build includes eight seams so 3D can arrive later without migrating games kids have already made. They add no 3D features and don't slow 2D games.

| Seam | What it means | Part |
|---|---|---|
| Recipe schema ready for 3D | a `dimensions` field; levels are placed objects and spaces, with tiles as one kind of space | 1 |
| Asset kinds | the registry knows meshes, rigs and materials, even with nothing using them | 1 |
| Dimension-agnostic transforms | positions, velocities and sizes carry z (0 in 2D) and a rotation; the core allocates z columns only for 3D recipes | 2 |
| Physics modes behind one interface | the 2D grid solver is the first mode; Rapier 2D and 3D come later as more | 2 |
| Lumen checks chosen by goal and physics mode | the verdict contract doesn't assume the 2D planner | 3 |
| Render boundary | the core produces a list of what to draw, and renderers are swappable | 4 |
| Camera as a system | camera kinds are data, not code inside the renderer | 4 |
| 3D-ready mechanics API | `Vec` has three components and queries take shapes, not boxes | 8 |

Together they're 16 to 20 working days, spread over the parts below. A gate in each part checks its seam: for example, part 2 runs a recipe with `dimensions: 3` and non-zero z through the core with a stub physics mode, and part 4 renders the same frame list through a second, trivial renderer.

---

## 5. The agents and their context

> **Changed 2026-12-24.** Sections 5.2 to 5.4 were written for templates and a platformer. releases-and-turns.md sections 2.1 to 2.3 and 3.1, and build-plan.md section 3.7, replace them, and the lines that changed are rewritten in place below, each marked. In short:
>
> - **No template catalogue.** `home.prompt` gets the base index: the golden games and presets with their facets, generated from the catalogue (releases-and-turns.md section 3.1).
> - **Request classes.** The router picks one class per turn (`new-game` version 1 and version 2, `knob`, `content`, `structural`, `mechanic`, `difficulty`, `explain`, `out-of-scope`), and the class fixes the model, the tools, the budget and the `touches` scope (sections 2.1 and 2.3 there). The handlers in 5.4 are those classes.
> - **Tools.** `schema`, `catalog`, `example`, `spec.get`, `check`, `look` and `probe`, by class (section 2.2 there). There are no `layout.platformRun`, `layout.placeFoes` or `layout.placeTreasure` tools: placement is a `place` op on a declared anchor, resolved by the schema (things-and-players.md section 8).
> - **The recipe index** describes the eleven blocks and the top-level sections, not zones and a hero (build-plan.md SCH-7).
> - **The model writes no line.** Boo's line comes from the line writer, in parallel with Lumen, from the validated diff (build-plan.md section 3.7, step 7).
>
> 5.1 (the envelope) and 5.5 (evals) still hold, with the routing eval labelled by class.

### 5.1 The turn envelope

Every surface sends the same shape. The server fills the parts the client can't be trusted with.

```ts
interface Turn {
    requestId: string;                 // idempotency key
    surface: Surface;
    gameId?: string;
    versionId?: string;                // the version the kid was looking at
    input:
        | { kind: "said"; text: string; via: "voice" | "typed" | "chip" }
        | { kind: "action"; card: string; action: string }   // fix, swap hero, undo
        | { kind: "knob"; path: string; value: number | string };
    selection?: { entities: string[]; kind: string; crop?: AssetRef };
    play?: { tape: TapeRef; result: RunSummary };          // after a run
}

type Surface =
    | "home.prompt" | "home.resume"
    | "builder.chat" | "stage.select" | "card.action" | "knob"
    | "play.after" | "lumen.why" | "share" | "grownup.panel";
```

The server adds the child's age band, the capabilities for that surface and age, the recipe index for `versionId`, the last review, a summary of the recent turns and the open question if Boo asked one.

### 5.2 What each surface sends to the model

| Surface | Model | What it gets | What it may return |
|---|---|---|---|
| `home.prompt` | Haiku for `new-game` version 1, then Sonnet for version 2 in the background | The words and the base index (golden games and presets with their facets, generated from the catalogue), in the cached prefix (changed 2026-12-24: was the template catalogue) | Version 1: the intent, the chosen base, at most two presets and set ops inside the version 1 scope (releases-and-turns.md section 3.1). Version 2: the full build with tools (section 3.2 there). Cards: plan |
| `home.resume` | None | | Boo's welcome from history |
| `builder.chat` | Haiku to route; then the model of the class the router picked (releases-and-turns.md section 2.1) | The words, the recipe index, the last review, recent turns, the open question | Ops with their `touches`, card types, one question with three answers; the line comes from the line writer (changed 2026-12-24) |
| `stage.select` | Same as chat | Plus the selection and its crop | Ops limited to the selected kind unless the words say otherwise |
| `card.action`, `knob` | None | | The card's ops, recomputed against the current version |
| `play.after` | None by default: the `difficulty` class's capped tuning search; Haiku only as its fallback (changed 2026-12-24) | The run summary from the tape (where the kid lost, failed or ran out of time), the kid-like bot's range | One local difficulty change as ops |
| `lumen.why` | Haiku | The finding, the trace summary, the age band | Lumen's explanation at the kid's reading level |
| `share` | None for the kid's side; classifiers in the workflow | | The share card |
| `grownup.panel` | None | | Direct ops |

The recipe index is a compact description generated by `schema.wasm` (build-plan.md SCH-7), the same for every family: the spaces with their generator, seed and declared anchors; the thing templates with their instance counts, ids, physics modes and the numbers that have catalogue stops; the stats and who owns them; the rules by id with their phase; the states, schedules, spawners, slots and graphs by id; the controls and players; the view; and any modules with their declared needs. The model asks for a full block with the `spec.get(id)` tool when it needs one. This keeps a large recipe's context small and makes the stable prefix (system prompt, schema summary, registry docs, examples) cacheable. (Changed 2026-12-24: this paragraph first described zones, a hero's numbers and a 5,600 px level. The token target per family is set from the blocks spike, P0-8.)

### 5.3 What the model writes

One structured output for every chat turn. (Changed 2026-12-24: this follows build-plan.md section 3.7, step 4. The first version had a `say` field and `needs?: "trait.write" | "brief.full" | "clarify"`; the line now comes from the line writer, and `trait.write` and `brief.full` are replaced by the `mechanic` class and `new-game` version 2.)

```ts
interface TurnResult {
    ops: Op[];                         // may be empty
    touches: Path[];                   // must sit inside the class scope; every op inside it
    art?: ArtRequest[];                // look paths only, through the image lane
    note?: string;                     // for the line writer, never shown as is
    cards: CardRequest[];              // { type, focus? }; data comes from the engine
    question?: { text: string; answers: [Answer, Answer, Answer] };
    needs?: RequestClass | "clarify";  // Proposed (pending Naib), below
}
```

**Proposed (pending Naib):** `needs` names a request class from releases-and-turns.md section 2.1 when the handler finds the request is bigger than the class it was routed to, for example a `content` turn that needs a `structural` or `mechanic` change. The server re-routes the turn once to that class, with that class's budget and scope, and the first handler's ops are discarded. A second `needs` on the same turn goes to the fallback (releases-and-turns.md section 6). `clarify` means the handler wants the question answered first. `new-game` can't be named this way, because only the home prompt starts one. This is open decision 16.

Cards are requested by type and filled by the client from the engine and the review. The model can say "show the snowman's thing card" or "show the claim card for the goal"; it can't say what the card's numbers are.

### 5.4 How a turn runs

```
turn → safety.input ∥ edit.route → handler → validate → minimality → ops to client
                                                     ↘ repair (max 2) ↗
```

- **Handlers are small and bounded.** One per request class in releases-and-turns.md section 2.1 (`new-game` version 1 and version 2, `knob`, `content`, `structural`, `mechanic`, `difficulty`, `explain`, `out-of-scope`), plus the safety refusal. Each has its own prompt, tools, model, budget and `touches` scope, and one loop owner holds the budget. There's no open-ended agent loop in the kid's path. (Changed 2026-12-24: the first list had a trait handler, now `mechanic`.)
- **Tools are deterministic.** `schema`, `catalog`, `example`, `spec.get`, `check`, `look` and `probe`, given per class (releases-and-turns.md section 2.2; build-plan.md section 3.7). Content, knob and version 1 calls use none. The model never computes positions: it writes `place` ops on anchors the space declares, and the schema resolves them with the layout generators in validation. (Changed 2026-12-24: the first list had `layout.platformRun`, `layout.placeFoes`, `layout.placeTreasure`, `assets.find` and `review.quick`. The layout tools are gone; asset lookup is part of `catalog`; `review.quick` runs as step 6 of the pipeline, and `check` is the model's own check before it commits ops.)
- **Streaming.** The turn service streams events over server-sent events: `say.delta`, `progress`, `ops`, `cards`, `question`, `done`, `held`. Boo's line starts within about a second, so there's always something happening.
- **A queue, not a busy flag.** Turns queue per game. A new turn can supersede a queued one ("no, make it blue") and cancel one in flight when it hasn't produced ops yet.
- **Refusals and failures.** A model refusal or an error becomes a kind line and a retry chip, never an error screen. The version the kid had stays current.

### 5.5 Quality: evals for the agents

Each handler has an eval suite, run on every prompt or model change, with Opus as a grader through the Batch API where a judgement is needed:

- **Routing:** labelled utterances from the walk-through, from talk-to-make's word list and from a set written by age band, including misspellings and voice transcripts. Bar: 95% routed correctly.
- **Ops:** the change is made, nothing else changes, and Lumen's verdict doesn't get worse unless the kid asked for it. Bar: 90% first try, 98% after repair.
- **Lines:** short, says what changed, reading level by age band, never promises what didn't happen.
- **Safety:** the red-team set (real people, addresses, unkind words, tricks with spelling and layout). Bar: 100% on blocking categories.
- **Latency and cost** per handler, from the eval runs, compared with section 2.

Recorded responses ("cassettes") from these runs drive the end-to-end tests, so CI runs the full flow without calling a model.

---

## 6. The interface: builder, cards and smooth updates

The layout is the walk-through's: the home prompt over a live game, then the builder with the game in the middle, a blurred live copy around it (superseded 2026-12-24: the blurred copy is dropped, and the space around the stage is Wishbox's on every game, ui-and-brand.md section 5.2), the chat in a column on the right, and the top bar with the title, version, Lumen's status, Share and Play.

### 6.1 Cards as widgets

> **Superseded in part (2026-12-24).** The card list below assumed a platformer: a hero card with a jump arc, a foes card with patrols, a side-view map. [spec/ui-and-brand.md](spec/ui-and-brand.md) section 3 replaces it. A card is a Wishbox frame around one or more card widgets, each backed by one block (thing, stat, rule, states, timeline, slots, graph, controls, map, world, mechanic) or by one Lumen claim, and the registry says which widget presents each block kind. Plan, version, run, share, choices and progress stay with generic contents. The four rules after the list still apply, to every card widget.

Each card is a component with a typed data contract, filled from the engine and the review. The walk-through has ten (plan, hero, world, map, Lumen, version, foes, rules, run, share). Production adds three: **mechanic** (a rule as a sentence, its sliders and a looping preview), **choices** (Boo's question with picture answers drawn in the game's style) and **progress** (who is working on what, for long turns).

Rules every card follows:

- It matches the stage, because it's drawn from the same version. A card for an older version says which version it shows.
- It has at most one primary action, and its actions are ops that are ready to apply.
- It can be read aloud, works with the keyboard, and has a short form for phones (decision 10).
- It renders within one frame from data already on the client; stills are rendered by the engine in a worker.

### 6.2 Smooth updates on the stage

> **Superseded in part (2026-12-24).** Two rows and the camera line below assumed a hero card and a platformer. ui-and-brand.md section 3.2 removes the hero card: a thing widget, with a motion preview from its physics mode's registry entry, takes its place. The rows are restated in those terms. The other rows, and the timings, stay as the 2026-12-22 design.

A new version reaches the stage as a diff between the old and new `Frame`s, which the renderer animates. The simulation jumps to the new state at once; only the drawing eases.

| Change | On the stage |
|---|---|
| Added entities | Pop in with a small bounce, in the build order |
| Removed entities | Fade and shrink |
| Moved or resized | Glide over 300 ms |
| World colours, sky, ground | Cross-fade over 400 ms |
| A thing's look | Swap with a puff |
| Numbers (a stat, or a thing's speed, jump or turn) | The meters on the stat or thing widget move; the thing widget plays its physics mode's motion preview once |
| Anything off screen | The camera glides to the region the ops touched, then back |

The region comes from the engine's `regionOf(ops)` query. If a change touches the whole space (a world setting such as gravity, or a rule that applies everywhere), the camera does a short sweep of the space as its map widget draws it: along a side-view strip, across a top-down plan, or over a board.

During play, looks change at once and rule changes wait, as in flow 6. While Lumen is playing on the stage, a new version stops its run and starts a new one.

### 6.3 Voice

Push to talk, with live words in the field. Boo's and Lumen's lines are read aloud with a designed voice and type out in sync. The speech provider, its children's privacy terms and its latency on a school laptop are decision 6; the browser's speech recognition stays a fallback for development.

### 6.4 Grown-up mode

The panels from direction U (world, tweaks, Lumen) open from a menu for older kids and grown-ups. Every control makes the same ops a sentence would, so the chat records them as versions too.

---

## 7. Services and data

platform.md section 9 holds the stack (TypeScript, Postgres with Drizzle, object storage behind a CDN) and the data model, and both stand, except that a Postgres job table replaces Temporal (build-plan.md D2; changed 2026-12-24). What the flows add:

- **The turn service** is its own app: it takes turn envelopes, runs handlers, streams events and writes each turn to a `turns` table (surface, handler, model, tokens, cost, latency, outcome, redacted input). It holds no game state in memory, so any instance can serve any turn.
- **Versions are written by the client and confirmed by the server.** The client applies ops at once for speed. The server applies the same ops to the same base version, checks the hash matches, and stores the version. A mismatch means a client bug, which is logged and resolved in favour of the server's version.
- **Server review is the authority** for sharing and for the stored verdict. Client review is for speed.
- **Offline.** Direct edits queue locally and sync on reconnect; chat turns queue as "Boo will do this when you're back".
- **Observability.** Every turn and every version has a trace id across client, turn service and workflows. Dashboards show latency by surface and handler, cost per child per day, refusals, repairs and server-client review disagreements.

---

## 8. The build, in parts, each with a QA gate

> **Superseded (2026-12-24).** build-plan.md section 5 is the delivery plan of record (its section 2.4, "Delivery plan"), and its calendar is being re-baselined for the 2026-12-24 scope (plan-review H12). What still applies from this section is the way each part is confirmed (8.1). The rows below are kept as the 2026-12-22 design, with these changes:
>
> - **Parts 1 to 4:** the 3D seams in 4.6 are replaced by the contracts in kernel-contracts.md, and the size gates by per-module budgets in `budgets.toml`.
> - **Part 3:** the review bar and the corpus are per family, as the note under section 2's table proposes. "Adding foes changes the kid-like bot's result" becomes a paired-seed test on each opening family's base game: a change that makes the game harder (a faster chaser, an extra wave, a tighter chart) never raises the bot's win rate significantly, as build-plan.md row D8 states it. The Lumen lane is re-estimated in lumen-composed.md section 10.
> - **Part 5:** the gate is one acceptance script per game family, starting with jump and run (Lantern Peaks), and a family opens only when its script passes (ui-and-brand.md section 4). The cards are the card widgets of ui-and-brand.md section 3.
> - **Part 6:** the request classes, the new-game path and the latency lines follow releases-and-turns.md sections 2 to 5. Phase 0 gains the blocks spike (P0-8, its section 7), and G1 gains a thin slice from a typed sentence to a played game (its section 8). The end-to-end gate is no longer "flows 1 to 4, 6, 7 and 10": flow 1 is superseded and flows 2, 3, 4 and 6 are steps of the per-family scripts. It becomes the acceptance script of every family that opens (ui-and-brand.md section 4.2), with both versions of a new game (releases-and-turns.md section 3), plus flows 7 and 10, all with cassettes and once a day against the live API.
> - **Part 8:** traits become mechanic modules, specified in modules-and-blocks.md, in the TypeScript subset of build-plan.md section 3.5. The note about the rule language pending a spike is settled by build-plan D3.
> - **Parts 9 and 10:** consent, counsel, provider terms, the image provider and the moderation console are R1 gates (releases-and-turns.md section 1.4), and "pilot readiness" means readiness for R1. The image-provider gate is met only by Google's written confirmation for Nano Banana 3, or by the switch to gpt-image-2.6 flare as the sole provider with OpenAI's conditions met (the "Releases" paragraph at the top of this plan). Part 10's gate includes it. R0 has its own, smaller checks (section 1.3 there).

Each part ends with a gate: automated checks that must pass, a written QA report like [qa-starter-games.md](qa-starter-games.md), and a page in the explorer where you can try what it does. A part is done when you confirm it. The sizes are rough estimates for one engineer working with agents, not commitments.

| # | Part | Builds | Gate | Size |
|---|---|---|---|---|
| 1 | Foundations | Monorepo, CI, `@wishbox/spec` with hardened ops, the golden corpus (Lantern Peaks, Reef Rush, the templates, broken-specs), `qa.cjs` in CI against the prototype engine; 3D-ready schema and asset kinds (4.6) | Corpus runs in CI; the three reproduced Lumen bugs (engine-review.md 6.1) have failing tests that the later parts must turn green; a 3D recipe round-trips through the schema and hashes | 1.5 to 2.5 weeks |
| 2 | Rust core | engine-review.md E0: world, phases, walker, checkpoints, tapes, hashes, binary recipe layout; dimension-agnostic transforms and the physics-mode interface (4.6) | Lantern Peaks and Reef Rush run from the same `.wasm` in Node and the browser; tapes give identical hashes on all six targets; traces agree with the prototype within the pinned rules; size under 60 KB gzipped; a 3D recipe runs with a stub physics mode (4.6) | 3 to 4 weeks |
| 3 | Lumen in Rust | E1 plus the kid-like bot, treasure-seeking routes and local-first fixes; verdict contract chosen by goal and physics mode (4.6) | Broken-specs blocking recall 100%; adding foes changes the kid-like bot's result; review under 300 ms for a 5,600 px level on a tier 2 device (or 6× throttled until the devices arrive). (Changed 2026-12-24: per family, on each family's base game and the corpus in section 2's note, with the paired-seed bot test of D8; see the part 3 note above) | 2.5 weeks |
| 4 | Renderer and player | `crates/render` (was `gh-render`, changed 2026-12-24; monorepo.md) in Rust with the WebGL2 backend: tiers, look atlas, one scheduler, the diff animation, hit testing and `regionOf`; the render boundary and camera system (4.6) | Frame and memory budgets per tier on the real devices; a 10-minute thermal run; every change in section 6.2 animates correctly in a recorded test; the same frame list draws through a second renderer; client `.wasm` size with the renderer measured and agreed | 4.5 to 7 weeks |
| 5 | Builder shell and cards | The home and builder from the walk-through, rebuilt in the product's front end on the new engine; the card widgets with their contracts (ui-and-brand.md section 3); grown-up mode | The acceptance script of each family that opens passes as an end-to-end test at desktop and phone sizes (ui-and-brand.md section 4), starting with the walk-through's script for jump and run; keyboard and screen reader pass on every card; visual snapshots approved | 2 to 3 weeks |
| 6 | Turn service and agents | Envelope, router, handlers, tools, streaming, queue and cancel, the fast first version | The eval bars in 5.5; first playable p90 under 5 s and simple edits under 6 s against the live API; flows 1 to 4, 6, 7 and 10 pass end to end with cassettes and once a day against the live API. (Changed 2026-12-24: the acceptance script of every opening family, both versions of a new game, and flows 7 and 10; see the part 6 note above) | 3 to 4 weeks |
| 7 | Versions and services | Turn and version storage, server review workflow, offline queue, observability | Kill the turn service or the network mid-turn and no version is lost; server and client reviews agree on the whole corpus; dashboards show every bar in section 2 | 2 weeks |
| 8 | Traits | E5: the rule language, compiler, reference interpreter, probes, mechanic cards; 3D-ready API types (4.6). The language itself may change: see [mechanics-as-code.md](mechanics-as-code.md), pending its spike. (Changed 2026-12-24: settled by build-plan.md D3. There is no rule language: this part is the module lane, with the TypeScript subset compiler, the Rust verifier and interpreter, probes on the current game and the mechanic card widget, as modules-and-blocks.md and build-plan.md section 3.5 define them) | Conformance suite green; flow 5 passes end to end for ten requests from the walk-through list; a trait over budget blocks its version | 3.5 to 4.5 weeks |
| 9 | Accounts, sharing and safety | Parent consent, child profiles, share workflow, rendered-frame checks, moderation console | Flows 8 to 10 pass end to end; red-team set at 100%; legal review signed off | 3 weeks, plus legal review |
| 10 | Pilot (R1) readiness | Load test, cost check, the device lab run, sessions with a few kids | Every bar in section 2 met on the devices; every R1 gate in releases-and-turns.md section 1.4 met, including provider terms and the image provider (added 2026-12-24); a written pilot report you approve | 2 weeks |

Parts 2 to 4 are the engine; 5 to 7 are the product around it. Part 5 can start on the prototype engine while 2 to 4 are under way, since the cards read the engine through a small interface that both engines can implement. Part 8 can follow 6 directly if generated mechanics matter more than sharing for the pilot (decision 4).

### 8.1 How you'll confirm each part

For every part I'll give you three things:

1. **The report**: what was built, what the gate measured, what failed and was fixed, and what's still open. Measurements name the device and the workload they came from.
2. **The page**: a new direction in the explorer at `?d=…` that shows the part working. For engine parts, that's the walk-through running on the new engine with a side panel of hashes, timings and review numbers.
3. **The decisions it raised**, added to section 9.

You confirm, or tell me what to change, and the next part starts from there.

---

## 9. Decisions for you

Each has my recommendation. Write your answer after "Your call", or tell me.

1. **The engine language.** Recommended: keep the Rust core decided on 2026-12-20. Nothing in the flows argues against it, and the review moving into Rust is what makes the 300 ms bar reachable.
   Your call:

2. **Test devices.** Recommended: buy the Celeron N4000 Chromebook, the 7th-generation iPad and a Fire HD 8 before part 4. Until then, the gates use 6× CPU throttling and software raster, and say so.
   Your call:

3. **Where the product's front end lives.** Recommended: a new repo with the pnpm and Turborepo layout from platform.md 9.1, with the explorer kept as `.scratchpad` for design work. The walk-through code is rebuilt there, not moved, because its demo clock and script runner become test fixtures rather than product code.
   Your call:

4. **Order after part 7.** Recommended: traits (part 8) before sharing (part 9), because new mechanics are what kids will ask for most, and a family pilot can share by showing the screen until part 9 lands.
   Your call:

5. **The fast first version.** Superseded (2026-12-24) by releases-and-turns.md section 3: version 1 comes from a golden or preset base in one Haiku call, and the full build by Sonnet is offered as version 2. The two-version shape this decision recommended carries over; the template doesn't. Original recommendation: Haiku fills a template in one call and the kid plays within about 5 s, with Sonnet's fuller version offered as version 2. The alternative is one Sonnet call at about 20 to 40 s with no second version.
   Your call:

6. **Speech.** Recommended: a speech-to-text provider with zero retention and a children's privacy agreement, chosen in a short spike during part 6, and a designed voice for Boo. Push to talk, not always listening.
   Your call:

7. **Lumen's voice in the chat.** Recommended: Lumen keeps its own messages and status, as in the walk-through, with one short spoken line per review and the detail in its card.
   Your call:

8. **Which fix comes first.** Recommended: the local fix first, with the global one offered second, and Boo applies neither without the kid's tap.
   Your call:

9. **Version history.** Recommended: in the chat as cards, plus a timeline under the stage once a game passes ten versions.
   Your call:

10. **Cards on phones.** Recommended: each card has a short form for phones that opens to the full card in a sheet over the game.
    Your call:

11. **Rule changes during play.** Recommended: looks apply at once; rule changes wait for the next go, with a note on the stage. The alternative is restarting from the last checkpoint at once.
    Your call:

12. **What the pilot includes.** Superseded (2026-12-24). The original recommendation was platformer and catch games only, family sharing only, ages 8 to 11, about 50 kids, with free-form `spec.write`, the public gallery and photos left out. What replaces each part:
    - **Families:** every family is in scope (decided, engine-flexibility.md section 13, decision 2). Families open in waves, each gated on its acceptance script (ui-and-brand.md section 4.2) and its Lumen checks.
    - **Who plays:** R1, the family pilot of about 50 children, as releases-and-turns.md section 1.1 defines it, pending Naib.
    - **Ages:** one band, 7 to 12 (releases-and-turns.md section 1.2, pending Naib).
    - **Free-form recipes:** in, as version 2 of every new game (releases-and-turns.md section 3.2).
    - **Generated images:** in, off the simulation's path (decided, engine-flexibility.md section 13, decision 1). R1 is gated on the image provider's terms: Google's written confirmation for Nano Banana 3, or the switch to gpt-image-2.6 flare alone with OpenAI's conditions met (releases-and-turns.md section 1.4, the "Image provider" row, pending Naib). R0 runs on Nano Banana 3 as decided.
    - **Sharing across families:** only with the friendship consent model ([spec/live-play.md](spec/live-play.md) section 3), from R1.
    - **The public gallery and photos:** decision 14 below.
    Your call:

13. **The extra weeks for a Rust renderer.** Moving the game view's renderer into Rust adds an estimated 1.5 to 3 weeks to part 4 (rust-core-structure.md 4). Recommended: accept it, keep the app UI in the DOM, and measure the client `.wasm` size in part 4 before choosing between wgpu and a hand-written WebGL2 backend.
    Your call:

### 9.1 Open decisions added 2026-12-24

These come from bringing this plan in line with the specs. Each is **Proposed (pending Naib)**, and agents build against the default until you answer.

14. **The public gallery and photos.** Default: both stay out of R0 and R1, carrying over the part of decision 12 that the specs don't settle. Sharing in R1 goes only to a grown-up's own family and to approved friends under live-play.md section 3. Whether R2 has a public gallery, and whether photos are ever in, is decided before R2.
    Your call:

15. **"Pilot" means R1.** Default: wherever this plan says "the pilot", read R1, the family pilot, and part 10 is readiness for R1. This follows the release structure in releases-and-turns.md section 1.1, which is itself pending your answer (its open decision 17). If you define the releases differently, parts 9 and 10 and decision 12 are redone against your definition.
    Your call:

16. **What `needs` in the model's output does.** Default (section 5.3): it names a request class, the server re-routes the turn once to that class with its budget and scope, a second `needs` on the same turn goes to the fallback, and `clarify` asks the question first. build-plan.md section 3.7 lists the field without defining it, so this default holds there too until you answer.
    Your call:

17. **Review and correctness per family.** Default (the note under section 2's table, and part 3's gate): each family's review bar is `client_verdict_tier2` (300 ms at p50, 1,000 ms at p95) on its base game from ui-and-brand.md section 4.3, seeds 1 to 8, on a tier 2 device; the correctness corpus is the twenty demos under lumen-composed.md section 8's parity criterion, a broken variant of each, and the composed test cases in its section 11.2; the bot test is the paired-seed test of build-plan.md D8 on each opening family's base game. A family that misses opens only if you accept the recorded miss.
    Your call:

Settled elsewhere and still pending you, listed here so this plan doesn't drift from them: the three releases and their gates (releases-and-turns.md section 10, items 1 to 8 and 17, including item 1, provider terms before R1, and item 6, gpt-image-2.6 flare alone if the primary switches), the single age band 7 to 12 (item 3 there), and the kid-facing names Hatch and Tick (ui-and-brand.md section 9, items 10 to 13).
