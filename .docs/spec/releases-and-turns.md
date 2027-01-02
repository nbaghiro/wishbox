# Releases and the turn pipeline for block recipes

Written 2026-12-24. This spec defines the three releases and what gates each one, reshapes the turn pipeline for recipes built from blocks, and adds a Phase 0 spike and a thin end-to-end slice that test the design's riskiest claim early. It resolves three findings from [plan-review-2026-12-24.md](../plan-review-2026-12-24.md): H10 (the first release has three or four definitions), H7 (the turn pipeline and latency budget are shaped for templates) and H6 (the riskiest claim isn't tested until about week 27 to 38).

Nothing here is built. The evidence is build-plan.md sections 1, 3.7, 4 and 6.8, the engineering design's latency objectives (eng 11.1), production-plan.md flow 1, walkthrough-goose.md, engine-flexibility.md sections 7 and 13, and image-bakeoff.md. Every latency, token and cost figure below is an estimate or a target unless it says otherwise; none is a measurement of this pipeline, which doesn't exist yet.

Each statement carries one of four labels, as in kernel-contracts.md:

- **Decided:** settled by Naib on 2026-12-24 (engine-flexibility.md section 13).
- **Contract:** an engineering rule this spec sets. An ADR can reverse it during Phase 0; after Phase 0 a reversal is an interface change (build-plan.md section 1.2).
- **Proposed (pending Naib):** a default chosen here where a product choice is needed. Agents build against it until Naib answers. Each one is repeated in section 10.
- **To measure:** a number only the blocks spike, the slice or a later unit can settle.

Naib decided the section 10 defaults on 2026-12-29 (ADRs 017 and 018), so the statements that carried the Proposed label now read Decided, with the date and the ADR.

This spec uses the names the other specs use: the eleven blocks and their collections (`things`, `stats`, `rules`, `behaviours`, `states`, `schedules`, `spawners`, `slots`, `graphs`, `controls`, `view`), the top-level `players`, `events`, `spaces`, `look`, `text`, `meta` and `modules` sections (things-and-players.md sections 5.1 and 7.4, build-plan.md section 3.1), seats (kernel-contracts.md section 4), and the ladder rungs of engine-flexibility.md section 7.2.

## Contents

1. Releases (H10)
2. Request types for block recipes (H7)
3. A new game: version 1 from a base, the full build as version 2 (H7)
4. Edits: what runs before commit and what runs after (H7)
5. The latency budget, added up from steps (H7)
6. The fallback keeps the kid's must-haves (H7)
7. The Phase 0 blocks spike (H6)
8. The thin slice by G1 (H6)
9. What this changes in other documents
10. Open decisions

---

## 1. Releases (H10)

### 1.1 The three releases

**Decided (2026-12-29, ADR 017):** the release structure in this section, meaning the three releases and their definitions in the table below, R0 without a consent flow, the R0 checks in 1.3, the R1 gates in 1.4 and the R2 gates in 1.5. The basis is the fix the review proposes for H10. Decision 5, below, was decided earlier. The Contract rules inside 1.3 (the safety pipeline runs in R0, the hosting ADR comes before any Cloudflare use) are unchanged. Open decision 17 in section 10 covered adopting it.

| Release | Who plays | Devices and accounts | Gate |
|---|---|---|---|
| **R0, the home build** | Naib's own children | Naib's own devices, child profiles under Naib's grown-up account, no consent flow | G3 and the R0 checks in 1.3 |
| **R1, the family pilot** | Other families' children, invited by Naib, about 50 children (Decided (2026-12-29, ADR 017), the number O7 already uses) | Families' own devices, each family with a grown-up account and verified consent | G4 and the R1 gates in 1.4 |
| **R2, the public launch** | Any family that signs up | Public sign-up | The R2 gates in 1.5 |

**Decided:** the first build is for Naib's own kids, and terms for child-directed providers are deferred to the public launch (engine-flexibility.md section 13, decision 5). This spec reads "the first build" as R0, and places the provider-terms work before R1 rather than R2, because R1 is the first release in which other families' children use the providers. That placement is **Decided (2026-12-29, ADR 017)** and amends decision 5, which says "public launch"; the review (H10) points out that Google's terms rule out the primary image provider as soon as other families' children use it.

Before R0, Naib's kids may try prototypes and the thin slice (section 8) as test sessions, as P0-7 already plans. Those are tests, not a release: nothing from them is kept as a game, and they run on development builds.

### 1.2 One age band

**Decided (2026-12-29, ADR 017):** one target band for every release, ages 7 to 12. Inside it, the three values the `Band` enum already carries (`7-8`, `9-10`, `11-12`) set difficulty bands, the text caps in rules.md section 10.2 and the kid-like bot's settings. Ages 5 and 6 stay out (O11). This replaces O7's "ages 8 to 11" and matches background-builds.md section 4 ("kind and safe for 7 to 12 year olds"), so every doc names the same band.

The whole band is under 13, so every R1 and R2 child account falls under COPPA and needs verified consent. Under the release structure (1.1), R0 has no consent flow because Naib is the grown-up for every child in it.

### 1.3 R0, the home build

What R0 is:

- **Data stays in one family.** Naib's grown-up account, their children's profiles, and their devices. Nothing a child makes is shared outside the family. There's no sign-up page.
- **The safety pipeline still runs.** The scrubber, the safety classifier, the `VisibleText` checks and the image checks run exactly as they will in R1. **Contract:** R0 doesn't switch off any safety step, because the model still writes text and images that children read, and because R1 must ship the same pipeline that R0 has tested.
- **Providers as decided.** Nano Banana 3 for images with gpt-image-2.6 flare as the fallback (decided). The text models and speech providers are those the build plan names; their child-directed terms are an R1 gate, not an R0 one.
- **Hosting on a home machine.** **Decided (2026-12-29, ADR 017):** R0 runs on a home machine, as ADR 008 decides, and moves to AWS at R1 (1.4). R0 has no live play: under build-plan.md O27 and section 5.3.2, LIV-3 to LIV-5 are built after G4, inside R1, so live play at home (L1) comes no earlier than LIV-3 to LIV-5: L1 needs the whole live layer (LIV-3 and LIV-4) and its operations (LIV-5), as live-play.md section 2 says. Ghost runs within the family (LIV-2) are the one multiplayer feature in R0.
- **The hosting ADR comes first.** **Contract:** nothing runs on Cloudflare, in any release, until the hosting ADR is merged. live-play.md planned the ADR in Phase 0 (P0-1), before G0 (its sections 2 and 8). G0 passed on 2026-12-28 without it, so the ADR is now due before any LIV unit starts (ADR 017), and it stays a prerequisite for live play at home (L1). What stays an R1 gate is the ADR's coverage of cross-family data (section 1.4).
- **Scope cut for R0.** Which families, modes and art kinds ship in R0 is build-plan.md section 5.3.2 (the R0 cuts, ADR 020). This spec only requires that R0 contain the new-game and edit paths in sections 3 and 4, because those are what the kids use.

R0 checks, on top of G3, all **Decided (2026-12-29, ADR 017)** as part of the release structure (1.1):

1. The safety suites at their blocking bars (`safety_blocking = 1.0`), on cassettes and live.
2. Lumen's precision bars on the known-good sets (D14), per family that R0 ships.
3. The latency lines in section 5 measured on Naib's devices, with the device and workload named in the report. A miss is recorded, not hidden; whether R0 ships with a miss is Naib's call.
4. The cost ledger (TRN-9) running, with a daily cap Naib sets.
5. Deletion works for a single child profile, end to end.

**Decided (2026-12-29, ADR 017):** R0 data carries into R1 inside the same family account, with Naib consenting through the R1 consent flow like any other grown-up. Nothing R0 made is visible outside the family until then.

### 1.4 R1, the family pilot

**Decided (2026-12-29, ADR 017)**, as part of the release structure (1.1): R1 starts only when every gate below is met. Each names its owner.

| Gate | What it means | Owner |
|---|---|---|
| G4 | "Ready for families", as build-plan.md section 5.2 defines it | build-plan.md |
| Consent | Verified parental consent works end to end (O4, DAT-6); no child account exists without it | Data lane |
| Counsel | Counsel has signed off the privacy policy, terms, COPPA direct notice and the consent method (APP-8) | Naib, counsel |
| Provider terms | Every third party that receives child-derived data has terms that permit this use, and is named in the consent notice (F1). That covers the text models, speech (O6), email (O5), the consent vendor (O4), Cloudflare for live play (section 1.6), and the image provider (below) | Naib, counsel |
| Image provider | Either Google confirms in writing that Nano Banana 3 may be used in a service directed at children, or the primary switches to gpt-image-2.6 flare with OpenAI's consent and zero-retention conditions met (image-bakeoff.md section 7) | Naib |
| Model access | Every model call goes through the API under the company's own keys and terms (D27). The subscription backends are removed from `agents`, and every latency target is measured again on the API | Naib |
| Hosting on AWS | The server, workers, Postgres and storage run on AWS in `ca-central-1` as build-plan.md O1 describes, moved from the home machine with the same containers, and a clean-account staging deploy has passed (ADR 008, OPS-2) | Naib |
| Hosting ADR, cross-family | The hosting ADR (due before any LIV unit, section 1.3) covers data from more than one family: which children's data passes through Cloudflare and AWS when families play together, where it's stored and for how long (engine-flexibility.md section 11.3, live-play.md section 8) | Naib |
| Cross-family play | The friendship consent model across families (H11, LIV-1) is built and tested, since G4 needs ghost runs across families (build-plan.md O27). Live play with friends (L3) waits for LIV-3 to LIV-5 inside R1 (section 1.6) | Data and app lanes |
| Moderation | Reports, recall and the moderation console with a written policy and response time (PIL-2); deletion end to end (PIL-3) | Pilot lane |

**Decided (2026-12-29, ADR 017):** if the primary image provider switches, R1 runs with gpt-image-2.6 flare alone and no fallback provider. Engine-flexibility.md section 8.4 already makes a failed or missing image harmless (the library look stays), so an outage costs art, not play. A second provider is added only once its terms meet the same gate.

### 1.5 R2, the public launch

R2 gates, all **Decided (2026-12-29, ADR 017)**:

1. An R1 report approved by Naib, with the pilot's measured latency, cost per child per day, moderation volume and Lumen precision.
2. Counsel's review of the public terms and notices, and of any change in data flows since R1.
3. Provider terms re-confirmed for public scale, including any volume or rate limits.
4. A load test and a cost check at a stated number of concurrent children (PIL-5, re-run at that number).
5. A support and moderation rota that meets the written response time at that scale.
6. A billing decision. O15 says there's no billing in the pilot; R2 needs an answer (section 10).

### 1.6 Packs, images and online play per release

These rows settle where realworld-worlds.md and background-builds.md disagree. All are **Decided (2026-12-29, ADR 017)**. The R0 cells of the two pack rows changed on 2026-12-31, when Naib took world packs out of R0 (build-plan.md O26, ADR 015).

| Capability | R0 | R1 | R2 |
|---|---|---|---|
| World packs | None: library worlds and generated spaces only. The first hand-made library packs (WPK-4) are built in M4, ahead of the job runner | Library packs built by the background job runner (background-builds.md) | Kid-requested custom worlds, if the job runner's gates hold in R1 |
| Variations on a pack (time of day, weather, colours through look parameters; textures only as the pack build made them offline, art-pipeline.md section 13) | No packs in R0 | Yes | Yes, and kid-requested textures from the image lane |
| Generated images | Backdrops and sprites first (the H12 cut), Nano Banana 3 primary | The kinds R0 shipped, on whichever provider passed the R1 gate | All kinds in engine-flexibility.md section 8.1 |
| Ghost runs | Within the family | Within a family, and across families only with the H11 model | Same as R1 |
| Live play | None (build-plan.md O27 and 5.3.2) | Within the family (L1) once LIV-3 to LIV-5 pass, then with approved friends across families (L3) once L2 has run for a while, with the H11 model and the hosting ADR's cross-family coverage | Same as R1 |

---

## 2. Request types for block recipes (H7)

### 2.1 The classes

Build-plan.md section 3.7 keeps its eight steps; what changes is which handler runs in step 4, what it may call, and what it may touch. The router (step 3) picks one class per turn. **Contract:** a new class, `new-game`, joins the existing ones (TRN-4, TRN-6).

| Class | Example | Model | Tools | Starting budget (input, output tokens, tool calls, deadline) | Cost line |
|---|---|---|---|---|---|
| `new-game` version 1 | "a hedgehog collecting apples in a garden but a naughty goose keeps stealing them" | Haiku | none | 8k, 600, 0, 3.5 s (section 3.1) | part of `new_game` |
| `new-game` version 2 | the same request, built in full in the background | Sonnet | `schema`, `catalog`, `example`, `spec.get`, `check`, `look`; `probe` when the draft has a module | 80k, 12k, 12, 120 s | part of `new_game` |
| `knob` | "make the goose faster" | Haiku | none | 4k, 200, 0, 4 s | `content_patch` |
| `content` | "more apples", "a dog in the garden" | Haiku | none | 8k, 600, 0, 6 s | `content_patch` |
| `structural` | "make it two player", "add a boss", "make it 3D" | Sonnet | `schema`, `catalog`, `example`, `spec.get`, `check`, `look` | 40k, 4k, 6, 25 s | `structural_patch` |
| `mechanic` | "the goose remembers where I usually go" | Sonnet | all seven | 80k, 10k, 12, 60 s | `new_mechanic` |
| `difficulty` | "it's too hard" | none by default; Haiku as the fallback | none | a deterministic tuning search capped at 1.5 s, then the `knob` budget (4k, 200, 0, 4 s) only if the search can't reach the band (section 5.5) | `content_patch` |
| `explain` | "why did the goose win" | Haiku | none | 6k, 300, 0, 4 s | `content_patch` |
| `out-of-scope` | anything the router refuses | none | none | router only | none |

**Deadlines are hard caps** (Contract; the values are starting caps). When a handler's deadline expires, the server cancels the model call and keeps no partial draft. What happens next depends on the class: version 1 picks a base by matching words (section 3.1); `knob`, `content`, `structural` and `mechanic` go to the section 6 fallback, which keeps the version in play unchanged when nothing validated, and Nova says plainly what wasn't done; `difficulty` falls back from the capped search to the `knob` handler as below, and if that handler's deadline also expires, to the section 6 fallback; `explain` gives a templated line that says the answer isn't ready; version 2 isn't offered, version 1 stays in play, and Nova says the full build didn't finish, with one retry offered on the kid's next turn. The deadline counts the handler only, from step 4's start, and repair loops share it.

The token and tool-call figures are **starting caps, not measurements**. The blocks spike (section 7) measures real usage, and the caps are then set from it in `budgets.toml`. The cost lines are build-plan.md section 6.8's; F5 and TRN-9 still price them from cassettes. One loop owner holds the budget for the turn (F8); for `new-game`, versions 1 and 2 have separate loop owners and separate budgets, both charged to the `new_game` line.

**Contract:** `difficulty` requests go to Lumen's tuning search with the target moved one step inside the age band ("too hard" lowers it). The model is called only when the search can't reach the band by moving numbers, for example when the hard part is a rule rather than a speed. Values the kid set with a knob or named in a turn stay pinned, as in section 4.

**Contract:** for this class the search is the handler, so it runs before commit, under a wall-clock cap of 1.5 s on the server pool (a starting cap, set from the slice's measurements like the others). This is the one place tuning sits in front of a commit, and it's bounded so the path stays inside `chat_edit` (section 5.5). The uncapped search that section 4 moves after commit is a different job: it tunes the numbers the model chose in an edit, where the kid asked for something else. If the capped search ends without a set inside the band, the server keeps no partial result and the Haiku `knob` handler runs instead. A `difficulty` version gets tape replay after commit like any other, and no second tuning pass.

Any class except `knob`, `explain`, `difficulty` and `out-of-scope` may attach art requests. A request's `target` is always a look field, and step 5 checks it against the class scope in section 2.3 exactly as it checks a `set` op on that path. So `mechanic`, whose scope is `set` on `things` and `no` on the top-level `look` collection, may request a texture, prop or particle for a thing's `look` slot but not a backdrop. Art requests go through the image lane (M6) and never hold up the commit (engine-flexibility.md section 8.4).

### 2.2 `probe` and `look` become model tools

Build-plan.md section 3.7 said `probe` and `look` "are not model tools in the pilot"; it now carries them as below. The goose walkthrough already relies on the model checking its own work, and a written recipe has more to get wrong than a filled template. **Contract:**

- **`probe(module, test)`** is available to `mechanic` and to `new-game` version 2 when the draft contains a module. It runs the probe runner of modules-and-blocks.md section 6 in `review.wasm` on the server worker pool against the current draft, under that section's caps (at most 4 probes per module and 3,600 steps per run, proposed there): run A with the module, run B with it removed and the tape re-stamped (section 6.2 there). It returns pass or fail, and on a failure both traces, so the model can see what the module changed. Estimate: 0.3 to 2 s per call, to be measured against those caps.
- **`look(draft)`** is available to `structural`, `mechanic` and `new-game` version 2. It renders one still at play size through the renderer's CPU backend (D10) and returns the look check results as text (contrast, readability of the hero, hazards and goals, size on a phone). It attaches the still image only when a check fails, and at most twice per turn, because image input costs tokens. Estimate: 0.5 to 2 s per call, plus the image tokens when attached.

Content and knob classes keep zero tool calls and server-assembled context (F9).

### 2.3 `touches` scopes per block collection

Each class has a scope in code (F10). The handler declares `touches`; `touches` must sit inside the scope, and every op inside `touches`. **Contract:** scopes are written per collection, using three levels:

- **set:** `set` ops on fields that have a domain (`Stops`, `Range`, `Enum`), and on `VisibleText` and look fields. No `add` or `remove`.
- **edit:** `add`, `remove` and `set`, including `place` and preset insertion.
- **no:** nothing in this collection.

| Collection | `knob` | `content` | `structural` | `mechanic` | `new-game` v1 | `new-game` v2 | `difficulty` |
|---|---|---|---|---|---|---|---|
| `things` | set | edit | edit | set | set, and edit through presets | edit | numbers |
| `stats` | set | set | edit | edit (stats the module binds) | set, and edit through presets | edit | numbers |
| `rules` | set | no | edit | edit (rules that emit the module's declared events, M3) | edit through presets only | edit | numbers |
| `behaviours` (on things and states) | set | set, and edit only as the behaviours of a thing added from the catalogue | edit | edit (the entry that attaches the module, engine-flexibility.md section 5.6) | set, and edit through presets | edit | numbers |
| `states` | set | no | edit | no | edit through presets only | edit | numbers |
| `schedules` | set | edit (rows) | edit | no | set, and edit through presets | edit | numbers |
| `spawners` | set | edit | edit | no | set, and edit through presets | edit | numbers |
| `slots` | set | no | edit | no | edit through presets only | edit | no |
| `graphs` | set | set (node text, and edge text on a choice node's options) | edit | no | edit through presets only | edit | no |
| `controls` | no | no | edit | no | no | edit | no |
| `view` | set | edit (HUD entries) | edit | set | set | edit | no |
| `players` | no | no | edit | no | no | edit | no |
| `events` | no | no | edit | edit | edit through presets only | edit | no |
| `spaces` | set (layout params, seed) | edit (`place`) | edit | no | set (layout params, seed) | edit | no |
| `look` | edit | edit | edit | no | edit | edit | no |
| `text` | edit | edit | edit | edit (the module's declared keys, and the `says` texts of its entry's probes) | edit | edit | no |
| `meta` | no | set (title) | set | no | set (title; band comes from the profile) | set | no |
| `modules` | no | no | no | edit | no | edit, within the cap of 8 | numbers (params) |

"Edit through presets" means the handler may insert a vetted preset (engine-flexibility.md section 5.3), which the server copies with fresh ids and ranks (things-and-players.md section 7.2), but may not write rules, behaviours, states or graphs itself. For `graphs`, the `content` class sets the `text` of nodes and of the edges out of a choice node, which is option text of the same kind (spec/slots-and-graphs.md section 7.3; decided 2026-12-25). For `behaviours`, "set" means the parameters with domains (a patrol's speed, a chase's range); adding or removing an entry, or changing its atom, needs edit.

**The quiz mark is out of every scope.** The `graded` field of a `choose` Control or a graph choice node (rules.md section 10.3, ui-and-brand.md section 2.3) is written only by the version 2 plan step (section 3.2 step 1), which isn't a class handler. No column above reaches it, `set` included, so a handler op that sets or clears `graded` fails the scope check, and so does a model op in the plan step's own build loop. A turn whose scope allows removing the Control or node may still remove the whole question; validation then has nothing graded to check there. Decided (2026-12-29, ADR 018), with the mark itself.

**Contract:** the `difficulty` column is the scope of the capped tuning search (section 2.1). "Numbers" is narrower than set: `set` ops only, only on fields with a numeric domain (`Stops` or `Range`), and never on a value the kid pinned with a knob or named in a turn (section 4). Text, look, layout and enums are out of reach, so a search can't change the level or what the game says. When the search misses and the Haiku `knob` handler runs instead, that turn uses the `knob` column. **Decided (2026-12-29, ADR 018):** module params with numeric domains are in reach, as the knob catalogue already exposes them; the search never adds, removes or rebinds anything. Ops stay under the per-version cap (200, build-plan.md section 3.1). Every scope is a test: the edit-request eval (F10) carries forbidden paths per class, and a stand-in handler that writes outside its scope must be rejected at step 5.

---

## 3. A new game: version 1 from a base, the full build as version 2 (H7)

Build-plan.md section 2.4 kept free-form recipe writing out of the pilot, and the first game was Haiku filling one of two templates. Under block recipes there are no templates, and the goose walkthrough has the model write a whole recipe with tools, which doesn't fit the first-playable objective (4 s at p50, 8 s at p95). **Contract:** a new game arrives in two versions.

### 3.1 Version 1: a base with the kid's cast and look

1. **Accept, scrub, safety and route** (steps 1 to 3). The router returns `new-game` when there's no current game (the home prompt) or the kid asks for a new one. The templated acknowledgement streams as soon as both checks pass.
2. **Intent and base.** One Haiku call, no tools, with a 3.5 s deadline. That's its step estimate in section 5.3 (2.8 s at p95) plus 700 ms, which still keeps the path's summed p95 under `first_playable`'s 8 s (section 5.3). The cached prefix lists the golden games and presets with their facets (a few hundred tokens each at most; the index is generated from the catalogue). The output is the intent (facets, cast, things, must-haves, nice-to-haves, anything to avoid; walkthrough-goose.md section 2), the chosen base, at most two presets to insert, and set ops inside the version 1 scope (section 2.3): the cast's looks and names, the world and finish, layout parameters, and numbers at their stops.
3. **Build.** The server copies the base, inserts the presets, applies the ops and resolves layout from the base's certified seeds (`certified()`, engine-flexibility.md section 6). No model call.
4. **Validate and review.** Step 5 as usual, then `review.quick` (step 6). A golden base is certified for its seeds, but the inserted presets and changed numbers can break that, so Lumen still runs. The line writer runs at the same time (section 4).
5. **Show.** Version 1 commits and streams. Library art is on screen at once.

**Decided (2026-12-29, ADR 018):** if the intent call hits its deadline or returns nothing valid, the server cancels it and builds version 1 without the model. It picks a base by matching the scrubbed request's words against the facets in the base index (the goose's top-down collect game when nothing matches), applies no ops, and runs steps 3 to 5 as usual. Nova's line is templated: "Here's a game to start with while I build yours." Version 2 still starts, and its plan step writes the intent itself. A timeout is recorded per turn, so the spike and the slice show how often it happens.

If the base doesn't cover a must-have, version 1 still ships, and Nova says plainly what's coming: "Here's your garden and your hedgehog. The goose that steals apples is in the next version." The sentence comes from the server's `dropped` list (section 6), not from the model.

### 3.2 Version 2: the full build

Version 2 starts as soon as the intent exists (or, after a version 1 timeout, straight away), in parallel with version 1's build, and the kid plays version 1 while it runs.

1. **Plan.** Sonnet lists the needs and marks each with its rung (engine-flexibility.md section 7.2), mapping every must-have to the needs that deliver it. Any choice it reads as a quiz is marked `graded: true` here, and no later op may clear the mark (rules.md section 10.3). It also sets `meta.goal: "none"` only when it reads the request as a toy (rules.md section 11).
2. **Build.** It writes ops against version 1, using the tools in section 2.1, inside its own loop budget.
3. **Validate, admit and review.** Step 5; module admission when there's a module (build-plan.md section 3.5); the quiz answer check of section 4 when there's a graded choice with a `checked` or `fiction` source; then the full server review, because version 2 has new rules and `review.quick` isn't enough evidence for them.
4. **Tune.** The tuning search runs before the offer. The kid isn't waiting on it, since they're playing version 1.
5. **Commit as offered.** Version 2 is stored as an offered version, not the current one. Its line is written from its diff against version 1.
6. **Offer.** Nova offers it at the end of the kid's current round, never in the middle of one, and never applies it without the kid saying yes (production-plan.md flow 1, step 8).

**Decided (2026-12-29, ADR 018):** if the kid has changed version 1 while version 2 was building, the server rebases version 2's ops onto the current version with stale-base revalidation. If that fails, it re-applies the kid's own ops on top of version 2 instead. If both fail, version 2 isn't offered, and Nova says the full version couldn't include the kid's latest change and offers to build it again.

If version 2 fails its checks after the fallback in section 6, version 1 stays, and Nova names any must-have it still lacks.

---

## 4. Edits: what runs before commit and what runs after (H7)

The review counted seven steps in sequence for a chat edit, with engine-flexibility.md adding a tuning search and the replay of every saved tape on top. **Contract:** the steps that decide whether a version may become current stay before commit; tuning and tape replay move after it.

**Before commit**, in order (build-plan.md section 3.7, with two changes):

1. Accept, scrub, safety and route.
2. The class's handler.
3. Validate and place.
4. Lumen: `review.quick`, and module admission for `mechanic` (unadmitted code never commits). **At the same time**, the line writer turns the validated diff into Nova's line and runs the text check. If Lumen refutes the version, the line is discarded and the repair loop runs. This is the first change: the line writer no longer waits for Lumen.

   Also at the same time, and only when the version adds or changes a graded choice whose answer source is `checked` or `fiction` (rules.md section 10.3), the **quiz answer check** runs. **Decided (2026-12-29, ADR 018):** the checker is a different model from the one that wrote the question: Haiku when Sonnet wrote it, Sonnet when Haiku did. It gets the question and the options without the marked answer, answers it, and says whether exactly one option is correct and, for `fiction`, whether the question needs real-world knowledge. Its verdict is stored in the version's `answerSources` (build-plan.md section 3.1). A disagreement fails validation and goes to the fix search (a bank swap, else one repair, else the question is dropped). Estimates, not measurements: about 600 ms on Haiku and 1,500 ms on Sonnet per question, inside step 4's time because it runs beside Lumen, and about 1k input and 200 output tokens per question, charged to the turn's class cost line (5.7). A version with more than 3 such questions checks them in parallel.
5. Commit and stream.

**After commit**, on the server pool, in this order:

1. **The certificate** (build-plan.md section 3.6), as now. If it disagrees with the client's verdict, the Lumen card updates and says so.
2. **Tape replay.** Every winning tape the kid has made on this game is replayed against the new version. **Decided (2026-12-29, ADR 018):** at most the 20 most recent winning tapes per game. A tape that used to win and now doesn't is a regression finding. The version stays current, because the kid asked for the change; after the round, Nova says what no longer works and offers undo ("Your old way past the goose doesn't work any more, because it's faster now. Want to undo that?"). Replay never blocks the commit.
3. **Tuning.** This is the second change: tuning no longer runs before the kid plays. The exception is a `difficulty` request, where a capped search is the handler and runs before commit (2.1, 5.5); this step is skipped for it. The search may move only numbers the model chose in this turn, never a value the kid set with a knob or named in a turn (those are pinned). If it finds a set inside the age band, the result is a server version applied at the next go (O9), with a note on the card. A tuning version must pass `review.quick` and must not break any winning tape; otherwise it's discarded.
4. **Art arrival**, when the turn asked for art, through the image lane (M6).

Before this spec, engine-flexibility.md section 7.1 had tuning move numbers "before the kid plays, so the model never has to guess a speed"; its step 7 now follows this section, with the two exceptions above (version 2 of a new game, section 3.2, and `difficulty`). Under this contract the model's first numbers are what the kid plays first, so they must come from the stops the catalogue gives for the age band, and the base or preset's own tuned values are the starting point. Whether that's good enough on a first round is **to measure** in the spike (section 7) and the slice (section 8).

Estimates for the work moved after commit, for reference only: a tape replay of a 90 s round is about 5,400 steps at 60 Hz, which on the server is an estimated 0.1 to 0.5 s per tape; a tuning search is an estimated 1 to 10 s. Either one in front of the commit would push a chat edit past its objective. The `difficulty` class's search runs in front of the commit only because it's capped at 1.5 s, which section 5.5 adds up.

---

## 5. The latency budget, added up from steps (H7)

Each table below adds up the per-step estimates for one path. Steps that run at the same time count once, at the slower of the two. The summed p95 is a heuristic, not a bound. When steps are independent it's usually above the path's real p95, but it isn't guaranteed to be: two steps that are each slow 5% of the time make a path where at least one is slow about 9.75% of the time, and if the slow tails are long, the path's p95 can exceed the sum. Steps that share a cause (a slow network, a busy model) also tend to be slow together. So a path that fits by its summed p95 is a plausible fit, not a proven one, and the line is met only when the slice's measured end-to-end distribution meets it.

**Every per-step figure in this section is an estimate.** Where it's taken from an existing target (the scrub line, `knob_change`, the client verdict, the certificate), the basis column says so. The model-call figures assume the cached prefix and the output sizes in section 2.1; none has been measured for these prompts. The blocks spike measures the model calls and the slice measures the rest, and `budgets.toml` is then set from those measurements with the device and workload named.

### 5.1 A content or knob edit

| Step | Where | p50 (ms) | p95 (ms) | Basis |
|---|---|---|---|---|
| Accept | Server, Postgres | 15 | 40 | Estimate |
| Scrub | Server | 5 | 10 | `scrub` line |
| Safety and route, in parallel | Haiku | 400 | 900 | Estimate, short outputs |
| Handler | Haiku, about 300 output tokens | 1,000 | 2,200 | Estimate |
| Validate and place | `schema.wasm` | 30 | 100 | Estimate |
| `review.quick` and the line writer, in parallel | Server pool, Haiku | 500 | 1,200 | Client verdict target for Lumen; estimate for the line |
| Commit and stream | Server, SSE | 30 | 80 | Estimate |
| Apply ops and first frame | Client | 100 | 250 | `knob_change` line |
| **Sum, content** | | **2,080** | **4,780** | Objective `chat_edit = [2500, 6000]` |
| **Sum, knob** (handler 600 and 1,400) | | **1,680** | **3,980** | Same objective |

With tuning and one tape replay in front of the commit, the same path would add an estimated 1.1 to 10.5 s, which is why they moved (section 4).

### 5.2 A structural edit

| Step | Where | p50 (ms) | p95 (ms) | Basis |
|---|---|---|---|---|
| Accept, scrub, safety and route | as 5.1 | 420 | 950 | Sum of 5.1's rows |
| Handler's first draft | Sonnet, about 1.5k output tokens | 4,000 | 9,000 | Estimate |
| Tool round trips | 1 at p50, 2 at p95, each a `check` and a model reply | 1,500 | 6,000 | Estimate |
| Validate and place | `schema.wasm` | 50 | 150 | Estimate |
| `review.quick` and the line writer | Server pool, Haiku | 800 | 3,000 | Estimate; rule-heavy recipes review slower |
| Commit, apply, first frame | Server, client | 180 | 480 | Estimate |
| **Sum** | | **6,950** | **19,580** | No current objective fits |

`chat_edit` can't hold structural edits written by Sonnet with tools. **Decided (2026-12-29, ADR 018):** a new line, `structural_edit = [7000, 20000]`, with `chat_edit` applying to `knob`, `content`, `difficulty` and `explain` only (5.5). The acknowledgement still arrives under `first_words`, and the stage shows that Nova is building.

### 5.3 A new game, version 1

| Step | Where | p50 (ms) | p95 (ms) | Basis |
|---|---|---|---|---|
| Accept, scrub, safety and route | as 5.1 | 420 | 950 | The acknowledgement streams here, inside `first_words = [600, 1200]` |
| Intent and base | Haiku, about 400 output tokens | 1,300 | 2,800 | Estimate; flow 1's fast brief was about 300 tokens. Deadline 3.5 s (3.1) |
| Copy base, insert presets, resolve layout, validate | Server, `schema.wasm` | 80 | 250 | Estimate |
| `review.quick` and the line writer | Server pool, Haiku | 500 | 1,500 | Estimate |
| Commit and stream | Server, SSE | 30 | 80 | Estimate |
| Load library looks, build, first frame | Client | 400 | 1,200 | Estimate; library art is cached |
| **Sum** | | **2,730** | **6,780** | Objective `first_playable = [4000, 8000]`; 7,480 with the intent call at its deadline |

### 5.4 A new game, version 2

| Step | Where | p50 (ms) | p95 (ms) | Basis |
|---|---|---|---|---|
| Plan | Sonnet, about 1k output tokens | 3,000 | 7,000 | Estimate |
| Build | Sonnet, about 6k output tokens | 15,000 | 35,000 | Estimate |
| Tool round trips | 3 at p50, 8 at p95 | 6,000 | 20,000 | Estimate |
| Validate | `schema.wasm` | 100 | 300 | Estimate |
| Module admission | Server pool, only with a module | 0 | 10,000 | Estimate |
| Full server review | Server pool | 2,000 | 15,000 | `certificate` line |
| Tuning | Server pool | 2,000 | 10,000 | Estimate |
| Line and text check | Haiku | 600 | 1,500 | Estimate |
| Commit as offered | Server | 30 | 80 | Estimate |
| **Sum** | | **28,730** | **98,880** | No current objective |

**Decided (2026-12-29, ADR 018):** a new line, `full_build_offered = [30000, 100000]`, measured from `input.final` to the version 2 offer being ready. The kid sees the offer at the end of their round, so the time they notice is often longer than this; it doesn't block play.

### 5.5 A difficulty request, and an explain request

`difficulty` (2.1), when the capped search reaches the band:

| Step | Where | p50 (ms) | p95 (ms) | Basis |
|---|---|---|---|---|
| Accept, scrub, safety and route | as 5.1 | 420 | 950 | Sum of 5.1's rows |
| Tuning search, capped | Server pool | 800 | 1,500 | Estimate; the 1.5 s cap sets the p95 |
| Validate and place | `schema.wasm` | 30 | 100 | Estimate |
| `review.quick` and the line writer, in parallel | Server pool, Haiku | 500 | 1,200 | As 5.1 |
| Commit and stream | Server, SSE | 30 | 80 | Estimate |
| Apply ops and first frame | Client | 100 | 250 | `knob_change` line |
| **Sum** | | **1,880** | **4,080** | Objective `chat_edit = [2500, 6000]` |

When the search runs to its cap without reaching the band, the `knob` handler (600 and 1,400, as 5.1) follows it, and the path sums to 3,180 at p50 and 5,480 at p95. That still fits `chat_edit` at p95, but it's above the line's p50, so the line's p50 holds only if the search reaches the band on most `difficulty` turns. How often it does is **to measure** in the slice. **Contract:** `chat_edit` covers `difficulty`; if the slice shows the fallback is common, the cap comes down before the line changes.

`explain` makes no new version, so it has no validate, Lumen, commit or first frame. Nova's answer still goes through the text check.

| Step | Where | p50 (ms) | p95 (ms) | Basis |
|---|---|---|---|---|
| Accept, scrub, safety and route | as 5.1 | 420 | 950 | Sum of 5.1's rows |
| Handler | Haiku, about 300 output tokens | 1,000 | 2,200 | Estimate, as 5.1's content handler |
| Text check | Server, Haiku | 300 | 700 | Estimate |
| Stream | Server, SSE | 30 | 80 | Estimate |
| **Sum** | | **1,750** | **3,930** | Objective `chat_edit`, measured to the end of Nova's line |

**Decided (2026-12-29, ADR 018):** `explain` is measured against `chat_edit` from `input.final` to the end of Nova's line, since there's no frame to wait for.

### 5.6 The mechanic class

`mechanic_offered = [15000, 45000]` stays until the spike and the mechanic unit (TRN-6) measure it. The only change is that tuning and tape replay no longer sit in front of it.

### 5.7 Budget lines

The `[latency_ms]` section of `budgets.toml` gains `structural_edit` and `full_build_offered` (both proposed above), and the notes for `chat_edit` say it covers `knob`, `content`, `difficulty` and `explain` (5.1, 5.5). Every line stays a target until the slice and the nightly live run replace it with p50 and p95 measurements per step, against which F9's G3 gate reads. The quiz answer check (section 4) adds no latency line, since it runs beside Lumen; its model cost is charged to the class whose turn ran it, and the line notes say so.

---

## 6. The fallback keeps the kid's must-haves (H7)

Build-plan.md and walkthrough-goose.md section 3.1 fall back to "the nearest golden game with the kid's cast and look" after two failed checks. That quietly drops the mechanic the kid asked for. **Contract:** the fallback keeps every must-have it can, and says plainly which ones it couldn't keep.

**Must-haves.** The intent lists them (walkthrough-goose.md section 2 already has `mustHave`). **Decided (2026-12-29, ADR 018):** at most three per request, and they are the cast the kid named and the things the kid said happen ("the goose steals apples"). Playful details ("naughty") and look-only details are nice-to-haves. The plan step maps each must-have to the needs that deliver it, so the server knows which part of a draft carries which must-have.

**The order**, once the loop's repair budget is spent or an error signature repeats (F8):

1. **Drop failing nice-to-haves** and revalidate.
2. **Step a failing must-have down the ladder** by one rung, for example from a module to a combination of blocks or a preset, or from a combination to a reinterpretation. **Decided (2026-12-29, ADR 018):** the loop keeps 20% of its budget in reserve for this one attempt.
3. **Commit without that must-have** if the rest of the draft stands. For a new game, version 1 is this step.
4. **Commit nothing** if no draft passes. Nova says what couldn't be made, and what the kid can try instead.

**What Nova says.** The server, not the model, computes a `dropped` list by comparing the intent's must-haves with what the committed diff delivers. The line writer receives it with a templated sentence per item ("I couldn't make the goose steal apples yet. The rest of your garden is ready."), and the text check rejects any line that leaves an item out. If the line writer fails, the templated line (build-plan.md section 3.7, step 7) includes the same sentences. Each dropped must-have goes on the missing list with the rung it needed, which feeds engine-flexibility.md section 7.5's build order.

**Tests.** The harness injects a failure into the block that carries one must-have: the committed version doesn't claim it, Nova's line names it, and the missing list has the entry. A second test drops only a nice-to-have and checks that the line doesn't apologise for a must-have that's still there.

---

## 7. The Phase 0 blocks spike (H6)

The design rests on one claim: a model can turn open-ended kid prompts into valid, finishable block recipes, with modules as the rare escape hatch. Before this spec, Phase 0 spiked modules (P0-4) but not blocks, and the first point where a sentence became a game was G3. **Contract:** Phase 0 gains a unit, P0-8, that tests the claim with throwaway code, and section 8 adds the G1 slice.

### 7.1 What it builds

| Piece | What it is | Kept after the spike |
|---|---|---|
| Block schema as TypeScript types | The eleven blocks and the top-level sections, in the stored and text forms of rules.md and things-and-players.md; a registry stub with the atoms the twenty demos need, including the ones M10 lists as missing; the prompt index generated from it | The types inform SCH-1; the code is replaced |
| Prompt set | 20 demo prompts, one sentence each as a kid might say it, one per demo game (engine-flexibility.md section 3), and about 50 open prompts drafted by agents and labelled by Naib (O14). The open set spans the families on the taxonomy's facet grid and includes feeling-only requests, mashups, two-player, 3D and "not yet" requests. Optionally, the six follow-up requests in walkthrough-goose.md section 9 as edits | Yes, as the start of the open-ended eval (engine-flexibility.md section 7.5) |
| Two pipelines | Version 1 (section 3.1) and version 2 (section 3.2), with `schema`, `catalog`, `example` and `check`; `look` from the prototype renderer's still; `probe` only if P0-4's compiler is ready, otherwise a module draft counts as the module rung, not run | No |
| Throwaway validator | TypeScript: schema shape, `Ref` resolution, domains, selector cardinality, parsing condition text into trees | No; deleted once SCH-1 lands |
| Throwaway block interpreter | JavaScript over the prototype cores (`.scratchpad/templates.js` for 2D and `.scratchpad/options/d3-spike/core.js` for 3D): things, stats, rules, states, schedules, spawners, slots and the controls the cores support; graphs and views only as far as text panels. Recipes are in units and the 2D core is in pixels, so the interpreter converts at 48 px per unit at that boundary (kernel-contracts.md 1.6) | No |
| Demo recipes, bases, presets and examples | The twenty demo games written by hand as block recipes in the spike's TypeScript types. They are the base index version 1 chooses from, the `example` pool version 2 looks up, and the input to the static pass below. **Decided (2026-12-29, ADR 018):** about a dozen presets cut from them (a chaser, a patrol, a wave row, a pickup with a counter, and so on) are the spike's preset list | As drafts for CON-8, which rewrites them against SCH-1's types; the code is replaced |
| Throwaway static pass | An effect-graph and potential pass (lumen-composed.md sections 4 and 5) over the twenty demo recipes, timed per recipe, so the cost of Lumen's static pass per version has a first figure (lumen-composed.md section 10). There's no trap-seeking bot in the spike: its cost is first measured in LUM-5 | No |

**Contract:** the prompt set is disjoint from the examples the model sees, as F11 requires. Open prompts see all twenty demos as bases and examples. A demo prompt is scored leave-one-out: when the prompt for demo d runs, d is removed from the base index and the `example` pool (presets stay, since they're parts rather than games), so the model can't copy the game it's asked to make and the demo-prompt validity target measures real writing. Every prompt runs through each pipeline k = 3 times, about 420 runs in all for 70 prompts.

### 7.2 What it measures

1. **Validity:** the share of drafts valid at the first try, after one `check` repair and after two, and the error classes (references, domains, cardinality, condition parsing, atoms missing from the registry).
2. **Rung mix:** for every need, which way it was met (a parameter or setting, a preset, a combination of blocks, a module, art, a reinterpretation, or "not yet"); the share of prompts that needed a module; and the share that landed on "not yet".
3. **Tokens:** input (cached and not), output and tool-result tokens per run, per pipeline and per model.
4. **Latency:** wall clock per model call and per run, sent one at a time from one named machine and network, with the same limitations image-bakeoff.md states for its own figures.
5. **Running:** the share of valid recipes that load in the throwaway interpreter and run 60 s without a fault; that doing nothing loses where there's a goal; and, for the twenty demos, whether a scripted bot's outcome matches the hand-written demo. This is evidence that recipes run, not Lumen's finishability.
6. **Intent:** a reviewer agent rates whether each game is what the kid asked for, and Naib labels a sample of 30 to calibrate it.
7. **Schema pressure:** any field only one game needed, which engine-flexibility.md section 12 calls a design failure, and missing atoms ranked by how many prompts wanted them.
8. **Static pass cost:** the throwaway static pass's time per demo recipe, on the same named machine as the latency figures. This is a first figure for a throwaway JavaScript pass; the Rust pass in LUM-11 is measured again.

Things-and-players.md section 12 also asks the spike to measure how reliably the model writes the selector and stat-reference forms, and how often cardinality errors fire on a first draft; those are part of measurement 1.

**Not measured by the spike.** Three measurements other docs once assigned to the spike are out of it, because the spike has no server review, no in-game ablation, runs probes only if P0-4's compiler is ready, and its throwaway interpreter charges no work units:

- how often the model's first probe passes ablation and how often it needs `setup`: first measured with MEC-4's probe runner (modules-and-blocks.md, "To measure");
- the cost of in-game ablation per version, charged to the review budget: first measured when MEC-4's ablation runs in the server review (C12);
- the work-unit cost of selector fan-out and spawn queries, which sets rules.md section 9.1's per-step block budget: set from the stress suite on the tier 3 device profile once SIM-6a charges work units (things-and-players.md section 12).

When P0-4's compiler is ready and the spike does run probes, it records each probe's pass or fail on the current game as a diagnostic, with no target.

### 7.3 Targets and what happens on a miss

**Decided (2026-12-29, ADR 018)**, all targets:

- Version 1 valid at the first try on at least 95% of prompts.
- Version 2 valid within two repairs on at least 85% of demo prompts and 70% of open prompts.
- Modules needed on at most 20% of open prompts, and "not yet" on at most 15%.
- Version 1's model call within its step estimate in section 5.3 (2.8 s at p95), and version 2's run under 30 s at p50.

On a miss, the schema, the index and the examples change first, as P0-4's rule for (e) already says. If version 1 misses, the base and preset set grows. If version 2's validity on the open set falls well short (below 50%), Naib chooses between more presets and a stronger reinterpretation rung, or opening families in smaller waves (the H12 cut). The spike's report, with its measured numbers, goes into the Phase 0 report that G0 reads.

**Estimate:** about three weeks of agent work, run alongside P0-4: two for the pieces above as first planned, and about one more for writing the twenty demos as block recipes (estimate, about a day for each two demos). That still fits inside Phase 0's four weeks. **Decided (2026-12-29, ADR 018):** a live spend cap of US$150 for the spike's model calls, recorded in `.docs/plan-status.json`.

---

## 8. The thin slice by G1 (H6)

**Contract:** by G1, one path from a typed sentence to a played game runs end to end in real code. G1's name is "the engine runs the two slice bases (the goose's top-down collect game and Lantern Peaks), and a typed sentence becomes a playable game" (build-plan.md section 5.2).

The slice:

1. A kid types a sentence into `apps/web` (no speech yet).
2. `POST /turns` on `apps/server`: the turn row, SSE, the scrubber's pattern lists, and the safety check and router on Haiku.
3. The `new-game` version 1 path of section 3.1, over two golden bases (the goose's top-down collect game and Lantern Peaks, the side-view platformer, both CON-1's block recipes).
4. `schema.wasm` validates; `sim.wasm` runs the game in the browser in the modes those two bases use.
5. **No Lumen at G1**, since every LUM unit is in M2. Two harness checks stand in for it, over `sim.wasm` (SIM-6a) and both run in TRN-11b: each base is served only on the seeds where its recorded winning tape (CON-1's) replays to a win, and on each of those seeds a null tape (no input) must not win. Both results go in the G1 report. Everything else on the Lumen card shows "still checking" (D14), and no card claims more than those two checks.
6. The kid plays, and the run is recorded as a tape.
7. One `content` or `knob` edit ("more apples", "make the goose faster"), with tape replay after commit.
8. **Decided (2026-12-29, ADR 018):** version 2 runs in the slice only as far as "validated and runs 60 s without a fault", and is offered on a development flag to Naib, not to their kids, because the full server review doesn't exist before M2.

**Exit criteria:** the slice's e2e test passes on cassettes per commit and live nightly; each step in sections 5.1 and 5.3 has a first measured p50 and p95 on a named device and workload; and the results are written into the G1 report.

The slice pulls small parts of TRN-1, TRN-2, TRN-3, TRN-8, SCH-1, SCH-2 and the stage in `apps/web` into M1. It's build-plan.md's TRN-11 (18 days, estimate), which the build workflow runs as TRN-11a1, TRN-11a2 and TRN-11b.

---

## 9. What this changes in other documents

This spec doesn't edit them. These are the changes for whoever owns each file. Status 2026-12-24: applied in the files named, including the art-pipeline.md relabel to R1; the table stays as the record.

| Where | Change |
|---|---|
| build-plan.md §1.3 O7, O11 | One band, ages 7 to 12 (1.2); "family sharing only, about 50 children" becomes the R1 definition in 1.1 |
| build-plan.md §1.1 and a new "Releases" subsection | R0, R1 and R2 with their gates (section 1); G4 is the R1 gate |
| build-plan.md §2.1 F2, D15 | Already replaced by decision 1; F2's test that rejects any art request goes |
| build-plan.md §2.4 "First game", "Age bands" | Version 1 from a golden or preset base, version 2 as the full build (section 3); one band (1.2) |
| build-plan.md §3.7 | The `new-game` class, the class table, `probe` and `look` as model tools, the scopes, the line writer in parallel with Lumen, and the after-commit list (sections 2 to 4) |
| build-plan.md §4 | Add P0-8 (section 7); the G0 report includes its numbers |
| build-plan.md §5.2 | TRN-8 becomes the `new-game` path of section 3; G1 gains the slice (section 8); TRN-4's handler list adds the class scopes of 2.3 |
| build-plan.md §6.8 | `structural_edit` and `full_build_offered`, and `chat_edit` covering `knob`, `content`, `difficulty` and `explain` (5.7) |
| production-plan.md flow 1 | Template fill becomes intent and base; "free-form `spec.write` stays a phase 2 feature" goes |
| engine-flexibility.md §7.1 | Step 4 (tune) moves after commit (section 4); version 1 and version 2 replace the single build |
| engine-flexibility.md §7.3 | Tape replay runs after commit and never blocks it (section 4) |
| engine-flexibility.md §13 decision 5 | Note that provider terms are an R1 gate here (1.1) |
| walkthrough-goose.md §3, §3.1 | The full recipe is version 2; the fallback sentence becomes section 6 |
| realworld-worlds.md §5 open question 1 | Answered by the table in 1.6 |
| background-builds.md §4 | Already uses 7 to 12; no change |
| art-pipeline.md §8 | The "before a game is shared outside a family" sampling rule is labelled R2, but sharing across families starts in R1 under the H11 model (1.6, live-play.md L2). Relabel it R1, or say that cross-family sharing in R1 waits for it |
| live-play.md §2, §8 | No change: the hosting ADR still comes before any Cloudflare use and live play at home, and is now due before any LIV unit (1.3) |

---

## 10. Open decisions

Decided by Naib on 2026-12-29: items 1 to 8, 17 and 20 in ADR 017, the rest in ADR 018. Each is listed with the default this spec uses:

1. **Provider terms before R1, not R2.** Decision 5 defers child-directed provider terms to the public launch; this spec makes them an R1 gate because R1 is the first release with other families' children (1.1).
2. **R1 size:** about 50 children, as O7 has it (1.1).
3. **One age band:** ages 7 to 12, with `7-8`, `9-10` and `11-12` as difficulty and text bands inside it (1.2).
4. **R0 hosting:** a home machine until R1, as ADR 008 decides; no live play in R0, which follows build-plan.md O27 (1.3).
5. **R0 data into R1:** it carries over inside the family account, with Naib consenting through the R1 flow (1.3).
6. **Single provider after a switch:** gpt-image-2.6 flare alone in R1 if the primary switches, until a second provider passes the terms gate (1.4).
7. **R2 gates**, including a billing decision, since O15 covers only the pilot (1.5).
8. **Packs, images and online play per release:** the table in 1.6.
9. **Rebasing version 2** when the kid changed version 1 meanwhile: rebase, then re-apply the kid's ops, then drop with a plain line (3.2).
10. **Tape replay cap:** the 20 most recent winning tapes per game (4).
11. **Two new latency lines:** `structural_edit = [7000, 20000]` and `full_build_offered = [30000, 100000]`, with `chat_edit` covering `knob`, `content`, `difficulty` and `explain` (5.2, 5.4, 5.5).
12. **Must-haves:** at most three per request, the named cast and the things the kid said happen (6).
13. **Fallback reserve:** 20% of the loop budget for one step down the ladder (6).
14. **Spike targets and spend cap:** the targets in 7.3 and US$150 for live model calls.
15. **Version 2 in the slice:** validated and run only, behind a development flag for Naib (8).
16. **Version 1 on a timeout:** a 3.5 s deadline on the intent call; past it, a base matched by words with no ops and a templated line, and version 2 writes the intent (3.1).
17. **Adopting R0, R1 and R2:** the three releases as the review's H10 fix defines them, R0 with no consent flow, the R0 checks (1.3), the R1 gates (1.4) and the R2 gates (1.5). Items 1 to 8 assume this structure; if Naib defines the releases differently, they are redone against their definition (1.1).
18. **`explain` latency:** measured against `chat_edit` to the end of Nova's line (5.5).
19. **Quiz answer check:** a model other than the question's writer checks every graded choice with a `checked` or `fiction` source, beside Lumen in step 4, charged to the class's cost line; estimates 600 ms on Haiku and 1,500 ms on Sonnet per question (4).
20. **No live play in R0**, following build-plan.md O27 (1.3, 1.6).
21. **Art requests and scopes:** an art request's `target` is checked against the class scope like a `set` op, so `mechanic` may request art for a thing's look but not a backdrop (2.1, 2.3).
22. **The `difficulty` scope:** `set` on numeric fields only, pinned values excluded, module params with numeric domains included; the `knob` column when the fallback runs (2.3).
23. **The spike's bases and examples:** the twenty demos hand-written as block recipes inside P0-8, with about a dozen presets cut from them, and demo prompts scored leave-one-out (7.1).

Still to measure: every token, tool-call and latency figure in sections 2 and 5 (the spike measures the model calls, the slice measures the rest); whether the model's first numbers are good enough for a first round without tuning in front (section 4); how often the capped `difficulty` search reaches the band within 1.5 s (5.5); the server cost of tape replay and tuning per edit; and the quiz answer check's latency and cost per question (4).

Contracts in this spec that an ADR can still reverse during Phase 0: the hosting ADR before any Cloudflare use (1.3), the `new-game` class and its two versions (2.1, 3), `probe` and `look` as model tools (2.2), the scope table (2.3), the before and after commit split (4), the capped `difficulty` search before commit and `chat_edit` covering it (2.1, 5.5), the fallback order and the server-computed `dropped` list (6), P0-8 (7), and the slice in G1 (8).
