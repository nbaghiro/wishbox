# Wishbox build plan

Written 2026-12-22. This is the plan of record for building the Wishbox pilot. It takes the
founder's decisions of 2026-12-22 and the four design reviews (simulation core, Lumen, model
language and turns, plan and execution) and turns them into one set of formats, one order of
work, one test strategy and one way for agents to build it.

Where this plan disagrees with an older document, this plan wins. Section 2.4 lists every
contradiction and says which document is authoritative for what. The repo layout is in
[monorepo.md](monorepo.md). The workflow that would execute the plan is drafted in
[build-workflow.js](build-workflow.js).

**Updated 2026-12-24.** Naib's decisions of 2026-12-24 (section 1.4) replace the
template-shaped engine this plan was first written for, and the specs in [spec/](spec/) define
the formats that follow from them. Sections 1 to 7 have been rewritten to match: the formats,
Phase 0 with its ADR list and the blocks spike, the units, the calendar, the tests and
`budgets.toml`. Until the Phase 0 ADRs are merged:

- Where a spec and this plan disagree, the spec wins and the row here is a bug to fix (O18).
- The calendar in section 5.3 is the re-baseline Naib approved on 2026-12-31 (O21, ADR 020). It
  replaces the 46-week calendar of 2026-12-22.
- The start gate is split (decided by Naib on 2026-12-25). Phase 0 and the engine lanes start
  once the engine ADRs are merged: 001 to 005, 010, 011 and 019, the naming freeze. Phase 0
  freezes no interface until then. Every other ADR in section 4.2 gates only its own lane,
  and ADR 020 (the calendar) gates M2 onward; the lane mapping is in section 7.6 (decided by
  Naib on 2026-12-31, ADR 020). The ADRs are written outside the workflow, in drafting sessions Naib
  reviews, and the workflow checks which are recorded as merged before it starts a unit.

**Updated 2026-12-25.** Naib's answers to the engine readiness check
([engine-readiness-2026-12-25.md](engine-readiness-2026-12-25.md) section 7) apply here:

- **3D stays in R0.** `char3d`, `toon3d` and the 3D cameras remain pilot work in M1 to M3
  (SIM-5b, REN-4, REN-9), so the new Lumen cost spike includes a `char3d` case and P0-6 sets its
  ceilings with 3D in the build.
- **All eleven blocks are specced and built in M1.** Slots and Graph aren't deferred. Their
  spec is [spec/slots-and-graphs.md](spec/slots-and-graphs.md), written before SCH-1 types
  them, and the ABI byte layouts are in [spec/abi-v1.md](spec/abi-v1.md). Naib adopted both
  specs' proposals as written on 2026-12-25, and `choice` is adopted before Tape v1 freezes.
- **The repo layout** is the tree Naib approved that day, in [monorepo.md](monorepo.md). Paths
  in sections 5 and 7 follow it, and the image lane is renamed IMG (section 5.1).

**Updated 2026-12-25, console changes.** Naib adopted all ten v1 changes in
[console-release.md](console-release.md) section 6 on 2026-12-25. They are folded in here: D1
and A1 now rule out a native build on the verdict path only, and a native host library builds
per commit (D1, A1, 6.7); A4 moves glyphs into Rust; the units the table names carry their part
of each change, with the added days marked as estimates (section 5.2); the Engine oracles gain
native-equals-wasm and the mechanics capability boundary (6.2); and ADR 021 gains the thin
client rule (4.2). The added days are an input to the pending re-baseline (section 5.3.5), not a
new calendar.

Findings from [plan-review-2026-12-24.md](plan-review-2026-12-24.md) are cited as
`plan-review H1` and so on.

Estimates are for one founder working with coding agents. They are estimates, not
measurements, and they are labelled where they appear. Numbers that tests enforce live in
`budgets.toml` (section 6.8), and documents quote that file rather than restating it.

Review findings are cited as `core#N`, `lumen#N`, `lang#N` and `plan#GN`, after the four
review files.

## Contents

1. Decisions
2. Resolutions
3. Formats: recipe, ops, hashes, modules, the turn pipeline
4. Phase 0
5. Work breakdown and calendar
6. Test strategy
7. Agent execution

---

## 1. Decisions

Section 1.4 records Naib's decisions of 2026-12-24. Where they differ from 1.1 to 1.3, they
take precedence, and the rows below that they change say so.

### 1.1 Decided by the founder, 2026-12-22

| # | Decision | What it settles |
|---|---|---|
| D1 | The server side is TypeScript: API, turn service and job workers. Review workers run the same `.wasm` the browser runs, in isolated Node worker threads. There is no native build on the verdict path: every verdict, certificate and served result comes only from the pinned wasm. **Amended (Naib, 2026-12-25, console-release.md section 6 item 1):** a native host library of the `engine` crate (a Rust API plus a thin C ABI, with the wasm exports as a shim over the same functions) builds per commit for x86-64 and aarch64 and runs the golden tapes in the determinism matrix (6.7), so native and wasm hashes stay equal from the start. It never produces a verdict | core#1, plan#G3, lumen contradiction 1, console-release.md 6 |
| D2 | Durable work uses a Postgres job table, not Temporal. | plan#G4, lang contradiction 15 |
| D3 | Model-written mechanics are a small typed TypeScript subset written against the generated `.d.ts`. We compile it to the engine's own bytecode: fixed-size state, exact fuel, movement only through commands, visible text only through checked keys. There is no QuickJS. Proven in the Phase 0 spike. | plan#G2, lang#3, lang#4, core#2, core#21, core#22, lumen#4, lumen#7 |
| D4 | Keep the full pilot scope and accept 40 to 50 calendar weeks. The scope widened on 2026-12-24 (D20 to D25 in section 1.4), so the week figure no longer holds. Section 5.3's re-baseline (about 69 weeks to R0 and about 91 to G4, estimates on a stated throughput assumption, with world packs out of R0) replaces the week figure; Naib approved it on 2026-12-31 (O21, ADR 020), and this row stays as the record of the 2026-12-22 scope decision, which stands. | plan#G7, plan-review H12 |
| D5 | The UI is Solid: product app, admin console and marketing site. | plan#G7 (framework) |
| D6 | Tests use recorded real model responses (cassettes) on every commit, a live run nightly that re-records, and live calls under a budget for random simulations that need new turns. A deterministic stand-in model is allowed only for fault injection in the simulation harness. | lang#19, plan#G12 |
| D7 | About seven Rust crates, one longer file per concept. Layout in [monorepo.md](monorepo.md). | core#37, plan section 3 |
| D8 | Code principles: longer single files per concept; small interfaces with one entry file per crate or package; simplicity first without dropping function; comments only where needed; 4-space indentation and double quotes; strict lint and typing in Rust and TypeScript, with every suppression (`#[allow]`, `#[expect]`, `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `any`) blocked in pre-commit and CI, except one audited module for the `unsafe` at the WebAssembly boundary; tests are a seeded simulation harness of real kid flows with minimal mocking, no-mock unit and integration tests where they add value, and an e2e suite of predefined flows with no mocking. | core#34, plan#G21 |

### 1.2 Decisions this plan makes

These were open in the older documents. Each is adopted here so agents can build against it.
The founder can reverse any of them in an ADR during Phase 0; after Phase 0 a reversal is an
interface change.

| # | Decision | Reason |
|---|---|---|
| D9 | Four WebAssembly builds of the `engine` crate: `sim.wasm` (play), `review.wasm` (sim plus Lumen), `render.wasm` (renderer and art, one instance per page) and `schema.wasm` (JSON, ops, validation, hashes, migrations, index). 2D and 3D share them: `sim.wasm` and `review.wasm` carry every pilot physics mode, 2D and 3D, in one build, and `render.wasm` carries both the 2D batcher and the `toon3d` pipeline. There is no `dim3` feature split; a separate 3D simulation build is made only if the P0-6 measurement forces it. `rapier2d` and `rapier3d` aren't built for the pilot (D13); if they return, they are lazily loaded extra builds. The live layer runs the same `sim.wasm` bytes in workerd, carrying the current engine release and the one before it (live-play.md section 6.2, proposed there). | Size budgets per module, M1 for the simulation arena, one WebGL context per page (core#26, core#27, plan#G9, plan#G10); one platform for 2D and 3D (D22, engine-flexibility.md sections 10 and 12 item 4) |
| D10 | The renderer is a separate instance per page that owns the only WebGL context. Simulation instances write a compact frame list that the host copies to it. It has a CPU backend that the server uses for look checks. **Amended (Naib, 2026-12-26, ADR 012):** every in-game widget, interactive ones included, is drawn in Rust by the renderer, with a visually hidden DOM mirror in `packages/overlays` for assistive technology. | core#27, lumen#15 |
| D11 | The world uses y up in 2D and 3D. The 2D renderer flips at draw time. | core#18 |
| D12 | Faults are terminal for the instance. There is no "paused" state and no rollback within a step. | core#4, lumen#4, lumen contradiction 6 |
| D13 | Physics mode is chosen per body, in the thing template's `body.mode`, never per game. The kernel modes are the eleven in kernel-contracts.md section 2.1: `none`, `path`, `grid`, `plat2d`, `free2d`, `char3d`, `vehicle`, `forces`, `rigid`, `rope` and `ballistic`, with the spike's `roll` and `plane2d` as settings of `forces` and `plat2d`. `rigid` (box stacking) and `rope` are in-house kernel modes that meet the arena rules (kernel-contracts.md section 3). `rapier2d` and `rapier3d` stay in the enum with explicit discriminants and fail validation with "not ready yet"; the triggers for revisiting them are in kernel-contracts.md section 3.4. Bodies in different modes meet under the contract in kernel-contracts.md section 2: one static geometry layer per space, a fixed mode order, other modes' bodies seen as kinematic proxies, a declared response per pair of classes, a mode and space table checked at load, and one space per entity. Which modes are allowlisted in which wave is O7's, and the order families open is the H12 re-baseline's. | core#13, prototype `d3-spike/core.js`, plan-review H8 and H9, engine-flexibility.md section 5.2 |
| D14 | Sampled statistics (bot win rates, difficulty bands) are computed on the server only. The client shows "still checking" for difficulty. | lumen#6, lumen cut list |
| D15 | Generated images go through the image lane ([spec/art-pipeline.md](spec/art-pipeline.md)), off the simulation's path: they fill only `ArtSlot` fields on look paths, never a body or a rule. Which kinds ship per release is releases-and-turns.md section 1.6 (decided 2026-12-29, ADR 017): backdrops and sprites (`backdrop`, `prop`, `particle`) in R0 and R1, the pilot, through `[art] kinds` (art-pipeline.md 11.3), and textures and the other kinds of engine-flexibility.md section 8.1 in R2. Pack builds run the lane in batch mode outside `[art] kinds` and may make textures offline in any release, each reviewed by a person before the pack ships (art-pipeline.md section 13, proposed there). Requests come from the classes releases-and-turns.md section 2.1 allows. Every image passes automated gates before any device shows it (art-pipeline.md section 4), and a person samples afterwards (section 8). Generated covers and text in images stay out of the pilot slices, and layered backdrops out of R0, while art-pipeline.md section 17 items 1, 2 and 17 hold. Draw modules, shaders and effect modules are out of the pilot and out of the model's slices. Free vector shapes stay, capped and render-checked. | lang#5, lang#6, D24, engine-flexibility.md section 12 item 7, art-pipeline.md section 16.1 |
| D16 | The model never writes coordinates. It names anchors that layout generators declare, and the schema places start spawns against them (E4). Kid drags write coordinates directly. | lang#23 |
| D17 | Nova's line is never in the model's structured output. An acknowledgement comes from a template; the real line is written from the validated diff. | lang#13 |
| D18 | The founder confirms five milestone gates (G0 to G4), plus every ADR, interface change, corpus change and budget change. Units are accepted by automated gates and a reviewer agent. | plan#G13 |
| D19 | Git hooks run through `core.hooksPath` (`.githooks/`), as in the founder's other repos, with no hook manager dependency. | monorepo.md |

### 1.3 Still open, with the default that applies until decided

Execution never waits on these. The default is what agents build; a later answer is an ADR.

| # | Question | Default | Decide by |
|---|---|---|---|
| O1 | Hosting, region, KMS, CDN | **Amended (Naib, 2026-12-26, ADR 008):** home first until R1, on the founder's Mac from the local stack's containers, because D27 runs model calls on its signed-in CLIs; at R1 the same containers move to AWS as follows. AWS in one region (`ca-central-1`): ECS Fargate for the server image, RDS Postgres 18, S3 with CloudFront, KMS per-family keys. The live layer (D23) adds Cloudflare Workers and Durable Objects as a second stack once ADR 009 is merged; nothing runs on Cloudflare before then (live-play.md sections 2 and 8). ADR 009 records which data goes to Cloudflare, where it's kept and for how long | G0 |
| O2 | Observability vendor | OpenTelemetry to a self-hosted Grafana, Tempo and Loki stack in the same account, so no observability vendor receives child-adjacent data. This doesn't cover processors that run part of the product: Cloudflare receives live inputs, reactions and state hashes for live sessions (live-play.md 8.2), as a processor under ADR 009, and the image, model, speech, email and consent providers are covered by the provider-terms gate (releases-and-turns.md section 1.4) | G0 |
| O3 | Auth | Grown-ups: email magic link plus passkey. Children: profiles on a grown-up's device with a picture code, no email. Staff: separate OIDC on the admin origin. The API accepts bearer tokens alongside session cookies, and a device-pairing sign-in is reserved: a device shows a code, and a grown-up approves it on their phone (decided 2026-12-25, console-release.md section 6 item 7). The pairing flow is reserved in the protocol and the session model; its screens wait for a device that needs it | G0 |
| O4 | Verifiable parental consent method | Card verification with a small refunded charge, subject to counsel's sign-off; the provider ADR names the vendor | G1 |
| O5 | Transactional email | A provider with a signed DPA (default Postmark); Mailpit locally | G1 |
| O6 | Speech to text and Nova's voice | Zero-retention providers with children's privacy terms, chosen in the speech unit (TRN-10); the browser's speech recognition stays a development fallback | G2 |
| O7 | Pilot vocabulary and audience | Every family is in scope (D21), and there are no templates or goal names. The `pilot` allowlist names vocabulary entries that are ready: events, conditions, actions, behaviours, queries, widgets, control schemes, physics modes, camera kinds, layout generators and presets. Enums and the registry carry the full set; validation rejects an entry outside the allowlist with a typed "not ready yet" error. An entry is ready when its registry entry (parameters, domains, cost, `effects` and Lumen facts) and its tests are in. A family's presets join only when its acceptance script passes (ui-and-brand.md section 4.2) and its Lumen providers pass (plan-review H12). **Decided (Naib, 2026-12-29, ADR 017)**, from releases-and-turns.md section 1: one age band, 7 to 12, with `7-8`, `9-10` and `11-12` as difficulty and text bands inside it; R0 is Naib's own children; R1 is about 50 children in other families, with family sharing plus approved friends across families under the model in live-play.md section 3 | G0 |
| O8 | Order of mechanics and sharing | Both are in the pilot. Mechanics land in M2 and sharing in M4. If pre-pilot sessions show fewer than 10% of requests need a new mechanic, mechanics UI moves after sharing (eng 13.3) | G1 |
| O9 | Rule changes during play | Looks apply at once; rule changes wait for the next go, with a note on the stage | G0 |
| O10 | Camera for camera-relative input | Resolved by kernel-contracts.md section 5, to confirm in a Phase 0 ADR. Every seat has a camera rig. Where a seat's controls are camera-relative (worked out at load from the camera kind's yaw source and the seat's Pad layout, never a recipe flag), that seat's yaw and pitch are simulation state: stepped at 60 Hz, snapshotted and hashed. Framing (distance, height, field of view, easing, shake, pixels per unit) is look. The pivot is always derived from hashed state. Anything in the simulation or review that depends on what's visible uses the seat's canonical viewport (20 × 11.25 units in 2D, a 50 degree frustum in 3D, both proposed there). Camera-fixed seats, which include every 2D game, store no rig bytes | P0-1 ADR |
| O11 | Ages 5 and 6 | Out of the pilot, and out of every release (ADR 017). The band enum keeps room for a voice-first band later | G0 |
| O12 | Renderer backend | A hand-written WebGL2 backend. wgpu only if a measured need appears | G1 |
| O13 | Remixes in other families when the source child is deleted | Inherited text, shapes and modules are replaced with template or library defaults, pending counsel (eng D9) | G3 |
| O14 | Eval labelling | Agents draft items; the founder labels the 100 judge-calibration items and approves each dataset; about 4 hours a week from M1 | G0 |
| O15 | Billing | None in the pilot | Closed |
| O16 | Local ports | Block 8470 to 8480 (8471 is the explorer): 8470 web, 8472 server, 8473 Postgres, 8474 and 8475 object storage, 8476 and 8477 Mailpit, 8478 fault proxy, 8479 Drizzle Studio, 8480 live (`wrangler dev` for `apps/live`). Confirm with `lsof` before claiming. Each is also named in `local.yaml` at the repo root (wishbox.localhost, api.wishbox.localhost and so on) for the shared local Caddy proxy (decided 2026-12-28) | P0-2 |
| O17 | Franchise and celebrity requests | Nova makes an original character inspired by the request and says so; franchise and celebrity names never appear in visible text (lang#7) | G0 |
| O18 | Authority between this plan and the specs | **Proposed (pending Naib):** the specs in `spec/` are authoritative for what they define; where a spec and this plan disagree, the spec wins and the row here is a bug to fix (see the note at the top of this plan). ADR 001 records it | P0-1 |
| O19 | Review of a game with no goal | **Decided (Naib, 2026-12-31, ADR 016):** the definition is rules.md section 11's. A recipe is a sandbox when no rule can claim `win` or `lose`. A rule that claims only `end` closes the round (rules.md section 3.1) and doesn't make the recipe a goal game, so a toy that closes after a time limit is a sandbox. A sandbox must set `meta.goal: "none"`, and a recipe with a rule that can claim `win` or `lose` must not. A sandbox gets `Claim::NoGoal` (section 3.6): Lumen derives no goal records from its `end` rules, skips every goal check, and the game is shareable when the look checks, the performance checks and the fuzz tapes pass. A recipe with no `win` or `lose` rule and no `meta.goal: "none"` is a validation error, so a goal the model forgot is still caught. Whether a game whose only outcome is a ranked `end` (`rankBy`, "most apples when time runs out") should count as a goal game is O22 | G0 |
| O20 | Open decisions in the specs | Each spec in `spec/` ends with its own list of Proposed (pending Naib) defaults. Agents build against them as they do against the defaults in this table, and Naib settles them in the Phase 0 ADRs. This plan cites them where it relies on one and doesn't repeat the lists | P0-1 |
| O21 | Calendar and R0 cuts | **Decided (Naib, 2026-12-31, ADR 020):** the re-baseline in section 5.3. The cuts and the method of section 5.3.4 stand; the figures, about 69 weeks to R0 (71 before packs moved out of R0, O26) and about 91 weeks to G4, stay estimates at the O25 throughput (against 46 before) and are re-dated at G1 from M1's measured throughput (section 5.3.7). The R0 cuts are the ones plan-review H12 lists: families open in waves of 3 or 4, each gated on its Lumen providers and acceptance script; the 2D modes and `char3d` first, so SIM-10 and SIM-11 move to M4; images limited to backdrops and sprites; ghost runs before live play; world packs out of R0 (O26); R1-only units (including DAT-6, DAT-7 and OPS-5) moved out of R0 into M4 | P0-1 |
| O22 | A game whose only outcome is a ranked `end` | **Decided (Naib, 2026-12-31, ADR 016):** it's a sandbox under O19, as rules.md section 11 now says, and the model writes a competitive game with a `win` or `lose` rule (first to 10, or a target score before time runs out), adding a ranked `end` only as the time-up ending. Lumen's handling of ranked `end` in goal games (lumen-composed.md section 9.4) is unchanged. rules.md section 11 and lumen-composed.md section 5.1 carry the same end-only rule, so validation and Lumen keep one definition | G0 |
| O23 | The `new_game` cost line | **Proposed (pending Naib):** `new_game = 0.20` stays as the target for the model calls of both versions, with art priced separately by `new_game_art` (section 6.8). It was set for a template fill; TRN-9 re-prices it from the token counts P0-8 measures, and a change goes through CODEOWNERS like any budget line | G1 |
| O24 | Which families open in which wave | **Decided (Naib, 2026-12-31, ADR 020):** the five waves in section 5.3.3. Wave 1 (R0) is jump and run, explore and find, catch and dodge, and sneak and escape, which need only the 2D modes and `char3d`, the `character`, `choose` and `lanes` bot actions, and the `supply`, `arrivals`, `pursuit`, `deadline` and `state-search` providers. Waves 2 to 5 open in M4, and every family is open by G4 (D21). A family joins the allowlist only when its acceptance script and providers pass (O7). Before 2026-12-24, game-taxonomy.md section 5 put fly and float in wave 1 and explore and find in wave 2; it now follows section 5.3.3, as the 2.4 Family waves row says. Fly and float needs `forces`, which the R0 cut moves to M4 (section 5.3.2, item 2) | G1 |
| O25 | Throughput for the calendar | **Decided (Naib, 2026-12-31, ADR 020):** 2.5 unit-days of work per working day, on average, for one founder running coding agents. The workflow runs at most three units at once (section 7.6), and the gap to 3 is founder review, gates and integration. This is an assumption, not a measurement; section 5.3.6 shows the calendar at 2.0 and 3.0. ADR 020 is re-planned at G1 from M1's measured figure, and after each later gate any lane more than 25% over its estimate is re-estimated (section 5.3.7) | G1 |
| O26 | World packs in R0 | **Decided (Naib, 2026-12-31, ADR 015 and ADR 020):** packs are out of R0, and R0 uses library worlds and generated spaces only. WPK-1 to WPK-4 move into M4 ahead of WPK-5 (which depends on WPK-4), which brings R0 forward by about 2 weeks, to about week 69, and leaves G4 at about week 91 (estimates, section 5.3.6). WPK-4 builds the first packs by hand with the Claude Agent SDK. The earlier default, two hand-made packs shipped in R0 if they passed in time, is dropped. This answers world-packs.md section 10 item 21 | G2 |
| O27 | Live play and G4 | **Decided (Naib, 2026-12-29, ADR 017):** G4 needs ghost runs across families (LIV-1, LIV-2), not live play. LIV-3 to LIV-5 are built after G4, inside R1, and live play with friends (live-play.md stage L3) opens when they pass, as live-play.md section 2 says it should follow L2. Live play at home (L1) also waits for all of LIV-3 to LIV-5, so no live session runs without client rollback, deploys, alerts and the runbook in place | G3 |
| O28 | The founder's R1 gates: provider terms and the image provider | **Decided (Naib, 2026-12-29, ADR 017):** under the R1 gates of releases-and-turns.md section 1.4 (D24 defers child-directed terms for the home build only), this is founder work with no unit. In P0-7, Naib asks Google in writing whether Nano Banana 3 may be used in a service directed at children and asks OpenAI about gpt-image-2.6 flare's consent and zero-retention conditions; counsel starts the provider-terms list then and reviews it alongside APP-8 in M4. If Google hasn't confirmed in writing by G3, the primary switches to gpt-image-2.6 flare in single-provider mode before M4 starts. That's a config change (IMG-1) over style packs IMG-9 already builds on both providers, so it adds no unit-days. R1 starts at about week 91 only if these gates have closed by G4 (section 5.3.5) | G3 |
| O29 | Splitting units on the chain to the first version | **Decided (Naib, 2027-01-01):** SCH-2, SIM-4, SIM-5, SIM-6, SIM-9, TRN-11a and TRN-11c each become a slice part, which builds what the two slice bases and the family playtest use, and a rest part built right after it (section 5.2). Dependents take the part they need: SCH-4 takes SCH-2a and SCH-3; SCH-5, SCH-6, SCH-7, SCH-10 and TRN-11a1 take SCH-2b; SIM-10, SIM-11 and WPK-1 take SIM-5b; SIM-8 and HAR-6 take SIM-6a; LUM-1, CON-5, CON-8 and TRN-5 take SIM-6b; TRN-11b takes TRN-11a2, SIM-6a and SIM-9a; every other dependent takes the rest part, so nothing starts earlier than before. Four edges the Depends column was missing are added: SCH-4 needs SCH-3, SIM-5b needs SIM-7, SIM-7 needs SIM-4a, and SIM-6a needs SCH-10, since its fixtures run from their stored `resolved`. Each rest part replays the slice goldens to the same per-step hashes, or Naib approves a re-record, and the atoms it builds stay "not ready yet" in SCH-9's readiness data until it merges. The chain to the first version drops from about 60 days to about 47 (estimates, section 5.3.5) | Closed |

### 1.4 Decisions of 2026-12-24

Decided by Naib on 2026-12-24 ([engine-flexibility.md](engine-flexibility.md) sections 5, 10,
11 and 13). These are settled; the specs in `spec/` work out the formats that follow from
them, and their own proposals stay pending until Naib settles them (O20).

| # | Decision | Source | What it changes in this plan |
|---|---|---|---|
| D20 | The recipe is built from eleven generic block types (Thing, Stat, Rule, Behaviour, States, Schedule, Spawner, Slots, Graph, Control, View) over a registered vocabulary of atoms. No field exists for one genre. Goals are rules whose actions include `win` or `lose`; `end` closes the round (rules.md section 3.1). Presets ("tower", "shop", "rhythm lane") are saved bundles of blocks in the catalogue, never schema | engine-flexibility.md 5.3, 5.4, 13 item 2 | Sections 3.1 and 3.2 rewritten; D4 and E9 in section 2.1; O7 |
| D21 | Every game family is in the pilot, and unseen mechanics are made by composing the blocks, then by a module, then by a new vocabulary atom that engineers add | engine-flexibility.md 5.5, 12 item 5, 13 item 2 | O7's allowlist limits vocabulary entries, not families; D4 in section 1.1; the calendar is re-baselined in section 5.3 under H12 (proposed, O21) |
| D22 | 2D and 3D are one platform. There is no `dims` field and no switch: a game is 3D when it uses a 3D space, a 3D physics mode or a perspective camera. Every position has three components, y up, and one world unit (about a metre) serves both | engine-flexibility.md 10, 13 item 3; kernel-contracts.md 1 | D9, D13, E9, O10; sections 3.1 and 3.3 |
| D23 | Multiplayer is online, on Cloudflare Durable Objects modelled on Rally: input relay with client rollback and server hash checks, invite-only rooms, ghost runs. Same-device play may come later for a console release | engine-flexibility.md 11, 13 item 4; [rally/.docs/plan.md](../../rally/.docs/plan.md); live-play.md | The ABI gets seats (section 3.4); tapes get a stream per seat; O10 is resolved; the hosting ADR joins P0-1 (live-play.md section 8) |
| D24 | Generated images are in scope, never on the simulation path. Nano Banana 3 is the primary provider and gpt-image-2.6 flare the fallback. The first build is for Naib's own children, so child-directed provider terms are deferred to the public launch | engine-flexibility.md 8, 12 item 7, 13 items 1 and 5; image-bakeoff.md | D15 and F2 replaced; `ArtSlot` in section 3.1; versions gain `origin` (section 3.2); art jobs in step 8 of section 3.7. ADR 017 makes the terms an R1 gate |
| D25 | World packs are built offline by long-running sandboxed agent jobs whose loop we own. A kid's turn picks a pack and never builds one | background-builds.md; world-packs.md 1 | `pins.worldPack` in section 3.1; pack hashes and `load`'s pack buffer in sections 3.3 and 3.4 |
| D26 | The app is a neutral Wishbox-branded platform, and art styles belong to games. A game's look never restyles the app | realworld-worlds.md 6; ui-and-brand.md 5 and 6 | lang#31 in section 2.2 is superseded; APP-1 follows ui-and-brand.md sections 5 and 8; the one kid-facing helper is Nova (ui-and-brand.md section 6, ADR 019) |
| D27 | Until R1, every live model call runs on the founder's signed-in subscriptions, not API keys: Claude through the `claude` CLI (`claude -p` with `--model`, `--system-prompt`, `--json-schema`, Claude Code's own tools off, and the unit's tools through a local MCP server for multi-turn loops) and OpenAI through `codex exec` (`--output-schema`, read-only sandbox, ephemeral). Claude stays the model for every role the plan gives Claude; Codex is the independent judge where a grader must not be Claude, and a logged fallback when Claude's limits are hit during home play, never during a measurement. Cost is still metered in API dollars from `total_cost_usd` (Claude) and token counts at list price (Codex), so every `[cost_usd]` cap keeps its meaning. Latency measured through the CLIs is marked not representative. CI has no subscription, so CI suites run on cassettes until the switch | Naib, 2026-12-26; amended 2026-12-29 from "until the public release" to "until R1" (ADR 017) | `agents` owns one model transport with three backends (Claude CLI, Codex CLI, API) chosen by configuration, and is still the only package that reaches a model; spikes use the same seam. The switch to the API is an R1 gate (releases-and-turns.md 1.4): API backend only, subscription backends removed, latency re-measured |

What these decisions leave open is listed where it's owned: the hosting ADR (live-play.md
section 8), due before any LIV unit starts, and whether presets are visible to kids
(engine-flexibility.md section 13). ADR 017 settled the release definitions R0, R1 and R2
(releases-and-turns.md section 1) and made provider terms an R1 gate, the first release with
other families' children.

---

## 2. Resolutions

The four reviews raised 129 findings: 37 core, 30 Lumen, 38 language and turns, 24 plan.
Nineteen were blockers. After deduplication they reduce to the resolutions below, grouped by
area. Each row names the resolution and the test that proves it. Unit ids (such as `SIM-3`)
point to section 5, where the work is scheduled.

### 2.1 Blockers and majors

#### A. Builds, determinism and the server runtime

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| A1 | Native server build breaks determinism and runs model code natively (core#1, plan#G3, lumen#7 in part) | D1, as amended on 2026-12-25: no native build on the verdict path. The server loads `review.wasm`, `schema.wasm` and `render.wasm` by the sha256 in the signed engine manifest, in `worker_threads`, and verdicts come only from that pinned wasm. The native host library (`engine/native.rs`, a Rust API plus a C ABI) builds per commit for x86-64 and aarch64 and runs the golden tapes in the determinism matrix; `wbx` uses it for local tests and benches. Neither is deployed to the verdict path. Hash streams and snapshots use fixed-width integers only | Determinism matrix per commit (6.7), with the native host on both architectures; a CI check that the certify path loads engines only through the manifest; `wbx corpus --compare-wasm` asserts native and wasm hashes are equal on the corpus (oracle O11) | P0-2, P0-3, P0-5, SIM-9a, SIM-9b, DAT-4 |
| A2 | RNG keys collide across seeds and shift with spawn order (core#5, lumen#11, plan#G16) | `draw = splitmix64(splitmix64(splitmix64(seed) ^ stream_key) ^ counter)`. `stream_key` is derived from ranks, never ids (section 3.1, rules.md 3.2): a purpose tag plus the owning element's rank (a rule's rank for `chance`, a States block's and a transition's rank for a transition); for spawned instances the spawner's or schedule's rank plus its spawn ordinal; for modules the entry's rank plus the declared stream name | Collision check over 10^7 tuples; correlation of first 64 draws for seeds 0 to 1,000; remix stability (add or remove an unrelated spawner, all other draws unchanged); two tapes that trigger a spawn at different times give identical scheduled draws | SIM-1 |
| A3 | Hand-written maths drifts from design and loses precision (core#33, plan#G16) | `math.rs` uses the pinned `libm` crate only. Oscillators run from the integer step count modulo their period. Clippy `disallowed_methods` bans `f32::sin` and the rest outside `math.rs`. This is the "table trig" Naib accepted on 2026-12-25: pinned `libm` checked by golden tables, with no lookup tables (spec/abi-v1.md 2.1) | Golden bit-pattern tables per function on every target; a 100,000-step oscillator amplitude test | SIM-1 |
| A4 | Size budgets are stale and one budget covers too much (core#26, plan#G9, plan#G5 in part) | D9. Each build gets a budget set from the Phase 0 measurement plus a margin. `twiggy` output per crate is posted on every PR. Glyphs are rasterised in Rust by `render`'s `GlyphSource` from one bundled font set into an atlas (amended 2026-12-25, console-release.md section 6 item 2), so the CPU backend and every host draw the same text; Canvas 2D stays as the web implementation only if REN-3's size check favours it | Per-module size gate in CI against `budgets.toml`, naming the crate that grew | P0-6, HAR-7, REN-3 |
| A5 | The six-target matrix can't run as specified (plan#G8); with workerd it's now seven | Section 6.7. Per commit: the native host library on x86-64 and aarch64 (`wbx` runs through it), Node, Playwright Chromium, Firefox, WebKit and workerd (through the Workers test pool, live-play.md 6.3) on the golden subset. Nightly: the full corpus on those plus an iOS WKWebView harness app on the shared simulator (by UDID), an Android emulator WebView app, and a canary `Session` on the deployed live Worker once LIV-3 exists. At gates: the three real devices | The matrix itself; Phase 0 exit requires it green | P0-5, HAR-6 |
| A6 | y points down in 2D and up in 3D (core#18) | D11 | One module runs in a `plat2d` game and a `free2d` game; "up" moves against gravity in both | SIM-2 |
| A7 | cfg-gated enum variants change discriminants (core#20) | Schema types are never cfg-gated; every stored enum has explicit discriminants; features gate implementations only; an unsupported mode is a load error | Encode every corpus recipe under each build configuration and decode in every other; hashes equal | SCH-1 |
| A8 | Lint policy relies on a suppression and misses determinism rules (core#34, plan#G21) | D8. No inline suppressions anywhere. The one ABI module (`crates/engine/src/abi.rs`) gets its lint level from `crates/engine/Cargo.toml` `[lints]` and an entry in `tools/guard/exceptions.toml`, owned by the founder. Clippy denies `float_cmp`, `cast_possible_truncation` (sim crates), `unwrap_used`, `expect_used`, `panic`, `todo`, `unimplemented`; `disallowed_types` bans `HashMap` and `HashSet` | CI plants a suppression, an `any`, a `HashMap` and an `f32::sin` on a scratch branch and asserts each is rejected | P0-2 |
| A9 | The 8-byte Pad has no room for 3D and overflows on wide levels (core#17) | Pad v1 is 16 bytes: layout id (u8), two axis pairs (4 × i8), buttons (u16), pointer x and y as signed fixed point in 1/256 of a world unit (2 × i32, kernel-contracts.md 1.5), reserved byte, in the field order of spec/abi-v1.md 6.1, which puts the two i32 fields on 4-byte boundaries. Tapes store the layout id. Validation bounds levels to 4,096 units on each axis (proposed in kernel-contracts.md 1.5); the bound comes from f32 precision, not from the pointer, whose range is far wider. Each presentation-ring record (eng 4.5) carries a 64-bit event key, and the host marks each record predicted or confirmed when it drains the ring (live-play.md section 5.5) | Fuzz Pad bytes; validator rejects a level or generator parameter past 4,096 units on an axis; a layout 1 tape replays on an engine that knows layout 2 | SIM-7 |
| A10 | Camera-relative input needs the camera on the deterministic side (core#16) | O10, as resolved by kernel-contracts.md section 5: a rig per seat, yaw and pitch in the simulation for camera-relative seats, framing in the look, a derived pivot, and a canonical viewport per seat in units | kernel-contracts.md section 5.6; the import-boundary test stays: no sim or review code reads render camera state | SIM-3 |

#### B. World, step and physics

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| B1 | "A fault leaves the pre-step state" is implemented by nothing (core#4, lumen#4e, lang#15 runtime part) | D12. `step` returns the fault and refuses further steps. The host shows the last drawn frame, Nova says something broke and it's looking into it, the last good version loads in a fresh instance, and the tape is uploaded | Fault-injection harness forces fuel, queue, finiteness and entity-cap faults, and the block-budget, rule-firing-cap (1,024) and wave-depth-cap (8) faults of rules.md sections 4.3 and 9.1 (both caps decided 2026-12-25), at random steps; the instance refuses further steps; every target reports the same step and phase | SIM-3 |
| B2 | Two incompatible scheduling rules (core#6) | One total order by rank, never by id (section 3.1): rules run in `(phase, priority, rank)` (rules.md sections 3.2 and 4), and the module pass runs modules in rank order (modules-and-blocks.md section 4.2). Reads are sequential, so a later rule or module sees earlier writes. No disjoint-write check. The only load-time conflict check is two overrides on one axis | Permute the written order of rules and modules with ranks kept: hashes identical; rename a rule and a module: the per-step state hash (`hash64()`) identical at every step, and `simHash` changed, as things-and-players.md section 7.6 step 6 expects; remove and re-add one module or rule: the others' relative order unchanged | SIM-3 |
| B3 | Sketched Rust interfaces don't compile and invite `RefCell` (core#7) | One `Game` struct with disjoint fields (`world`, `bodies`, `scripts`, `queues`, `rng`, `budget`) and a plain `step` function with split borrows. Closed sets are enums (`PhysicsMode`, `System`, `Checker`), not trait objects | Skeleton compiles under the full lint set; CI greps `crates/sim` and `crates/lumen` for `RefCell`, `Rc<` and `dyn` | P0-3 |
| B4 | Snapshots drop entities; dead-slot generations aren't hashed; the dynamic grid is in snapshots but not the hash (core#8, core#9) | Snapshots and the hash cover every slot up to the high-water mark, with generations and the free list. The dynamic grid is derived: rebuilt on restore, in neither | Random spawn and remove, snapshot and restore at random steps, compare with a straight run; two worlds that differ only in a dead slot's generation hash differently | SIM-2 |
| B5 | Review snapshots are unbounded and live outside the instance (core#10) | A fixed snapshot pool inside the review arena, reserved through `prepare`'s `review_bytes` before `load` from the tier's memory table, and carved out of the review region at `review_begin`; a config that needs more fails with `ReviewPoolTooSmall` instead of growing memory (spec/abi-v1.md 12.1). Deltas of dynamic columns only. Deterministic eviction, rebuild by replay from the nearest kept ancestor, charged to work units | Over the corpus and the largest fuzzed recipes: no `memory.grow`, peak pool within budget, identical verdict and tape with the pool at full and half size | LUM-3 |
| B6 | The speed clamp lets one thin platform change the whole game (core#11) | No per-step speed clamp. A schema minimum collider thickness and a speed cap per substep, in world units, with substeps for every continuous mode (kernel-contracts.md 1.4; proposed there: 0.25 units, 15 units/s per substep, up to 4 substeps) | C1 harness with random thin colliders and high speeds; the hero's jump envelope is unchanged after adding an unrelated platform | SIM-4a |
| B7 | Kinematic pushing and crushing are undefined (core#12) | Kinematic moves push dynamic bodies along the move direction; a blocked push raises a deterministic `crushed` contact, a registered event that hazard rules handle (rules.md 4.2, kernel-contracts.md 2.4). The one-way test uses the platform's previous top | C1 harness with kinematic paths through bodies and static geometry; a targeted test rides a one-way lift at every speed stop | SIM-4b |
| B8 | Physics modes share no movement contract; Rapier is costed as "just a mode" (core#13, core#15) | D13. Modes consume a per-body movement intent (summed channels, winning override, queued commands) and produce positions and sorted contacts. Each mode documents its invariants and implements `snapshot_into`, `restore_from` and `hash_into`. Tag and range queries live in `sim` over the world's own index. Rapier stays a separate design (eng Q8), deferred under the triggers of kernel-contracts.md section 3.4; 3d-readiness.md carries a status note that its Rapier rows are superseded (section 2.4) | The same random mechanics run under each mode with per-mode invariants checked every step; a stub mode with internal state passes snapshot and restore; an intent a mode can't consume is rejected at load | SIM-5a |
| B9 | Explicit drag in `forces` blows up (core#14) | `forces` is a pilot mode (D13). Drag is integrated analytically (`exp(-drag * dt)`, as the prototype does) with the speed cap per substep (B6) | Parameter-stop harness: every combination of declared stops for 10,000 steps with random inputs, no finiteness fault | SIM-5b |
| B10 | A renderer in the simulation instance breaks M1 and multiplies GL contexts (core#27, plan#G10) | D10 | Browser harness opens four games and a page of cards on tier 3 settings; simulation instance memory is constant after load; an injected renderer trap leaves simulation hashes unchanged and the version not marked faulty | REN-1 |
| B11 | The frame list is built at the wrong time and has no stable identity (core#28) | Written once per `step` call, after the last step it completed, with each item's `prev` and `pos`; the renderer applies alpha (spec/abi-v1.md 7.1, monorepo.md's `render::frame(&FrameData, alpha)`). The host calls `step` once per drawn frame, so this is once per drawn frame in practice. Each item has a drawing key, the instance's spawn key (things-and-players.md section 2.2), which the diff animator pairs items by; reports show the instance name of that section. The key is a drawing label: nothing in the simulation orders, hashes or seeds anything by it, and every simulation order (instances, body pairs, grid claims, contacts) uses the spawn key directly (kernel-contracts.md sections 2.4 and 3.2). A per-entity `snap` flag is set by teleport and respawn | E2e: a move op pairs items by key in the diff animator; a respawn never draws an intermediate position | REN-1, REN-5 |
| B12 | M1 depends on nothing allocating after load, and nothing enforces it (core#29) | A counting global allocator in test builds; step, query and review paths must allocate zero bytes after `load`. Frame lists and query results use fixed buffers sized at load | Corpus and fuzzed recipes under the counting allocator, per commit | SIM-2 |
| B13 | Device memory budgets leave out the review worker, renderer and pools (core#30) | One memory table per tier in `budgets.toml` listing every instance (play, review, renderer), arena, snapshot pool and compiled code, with a `stage` line per instance for the recipe and pack bytes staged in `io`, which stay allocated (spec/abi-v1.md 3.3), and live play's `rollback_snapshot` as the in-instance snapshot window (abi-v1.md 10.4). Tier 3 runs review in a worker with play paused while the stage isn't playing | Device-lab run on the cheapest tablet: 10 minutes of editing and play with review active, peak memory against the table; per engine release, the rollback gate calibration of live-play.md 5.3 on each tier's reference device; once LIV-4 exists (after G4), a 10-minute live session with induced latency on each tier's reference device, with the session buffers measured and tier 3's peak checked against the live-session total of live-play.md 5.2, failing on tier 3 if the buffers need more than 16 MB | PIL-4; the live session in LIV-4 |
| B14 | Re-entrancy and visibility rules for API calls are unstated (core#24) | Restated by rules.md 4.3 and modules-and-blocks.md 4.4. Events raised by actions and module calls go to the next wave of the same step, under the depth cap; rules reach a module only through events it binds, in one module pass per step; `spawn` returns a pending instance with no contacts until the next Movement; spatial queries see the world as Movement left it; no kernel call and no rule ever enters the interpreter; interpreter call depth from the host is one | Harness of modules that spawn, emit and query in cycles, with rules that emit module events in every wave; depth never exceeds one | MEC-1 |

#### C. Mechanics runtime (D3)

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| C1 | Module state is unbounded and lives outside the arena (core#2, lumen#7, lang#4 globals) | State is declared with capacities (`list<num, 64>`); the compiler lays it out in the module's fixed block in the arena. The bytecode has no globals, closures or heap, so there is nowhere else for state to live | Differential harness: snapshot and restore every N steps (N random) equals a straight run, with random modules, on every target | MEC-1 |
| C2 | Scripts can write position and any entity (core#3, lumen#2a, lang#17) | No position capability. Movement goes through commands (`impulse`, `channel`, `override`, `towards`, `teleport`, `tween`, `moveCells`) applied in Movement (modules-and-blocks.md section 3.1). Module writes to blocks are declared as needs (stat, slot, machine, event, thing, selector, tags, anchor) with an access and, for writes, a scope selector; the recipe entry binds each need to a block id (modules-and-blocks.md sections 3.1 and 3.2). The API checks every write's owner against its scope and faults outside it. A module whose scope can include a player's hero or a gate turns negative claims off for that game; a write to a stat a goal reads stays tracked or untracked by its need (lumen-composed.md section 3.3) | C1 harness with random modules calling every API entry with random arguments, including targets inside solids, 10,000 recipes; a cloud module writing the hero faults | MEC-1, LUM-2 |
| C3 | Fuel is coarse, ignores built-ins and depends on unpinned toolchains (core#21, lumen#4b, lang#4 fuel) | Exact fuel: every opcode has a fixed cost; list operations and kernel calls charge by work done (elements, cells visited, candidates tested) with a per-call cap; each module has its own per-step budget. The compiler build hash and API major are in `pins` and in `sim_review_key`. The server compiles; clients never supply bytecode | Hostile-module corpus (quadratic loops, list floods, deep recursion, kernel-call floods) faults at the same step on every target and within a wall-clock bound on the throttled profile; bumping the compiler version changes the review key | MEC-1, MEC-3 |
| C4 | Numbers lose the totalised arithmetic (core#22) | Same rules as eng 5.3: computed in f64, stored as f32 (enforced as spec/abi-v1.md section 2 says), `x / 0 = 0`, results clamp to ±1e9, `-0` normalised; `ctx.math` is `libm` through the kernel; `**` only with integer literal exponents | Modules computing with zero divisors, huge magnitudes and negative zero give equal per-step hashes on every target; writing a non-finite value through any path faults that step | MEC-1 |
| C5 | Measured admission admits modules that overrun in play (lumen#4c to e, lang#15, lumen#27) | Admission is part of each version's review: every spawner filled to cap, every list at capacity, contact caps saturated, random kid input for the level's time cap, every parameter at its extremes. Fuel is measured at several attached-entity counts and fitted to a cost model; the module is admitted only if the extrapolation to caps times a margin fits. Ops that change entity counts re-check the stored model | Hostile corpus rejected at admission; a linear-cost module admitted with 3 entities is stopped by the cost model when ops add more, never by play-time fuel; oracle O7 (long fuzzed play at caps never faults) | MEC-5 |
| C6 | Sandbox escapes through the language (lang#4) | The compiler accepts only identifiers from the subset and the generated API. No eval, Function constructors, prototypes, globals, `Date`, `Math`, `WeakRef`, async or generators exist in the target. `@ts-*` directives, `any`, `as unknown as` and non-literal header fields are compile errors | Escape corpus per commit: each entry fails to compile or verify, and the game hash equals the hash without the module | MEC-3 |
| C7 | Module cost in Lumen's loop is unmeasured (core#25, lumen#18) | Each handler is called at most once per step, the module pass included, with the module's live attached instances in spawn key order (modules-and-blocks.md section 4.1). Work units count simulated steps weighted by entity count plus module fuel. The planner memoises macro results by (take-off state hash, macro). The Phase 0 spike measures a planner workload with a module attached | Benchmark suite in CI: work units and instruction counts per corpus game, with and without modules, against `budgets.toml` | P0-4, LUM-3 |
| C8 | The slot-machine rule can't be checked by taint (lang#16) | Capability rule: a module that declares `random` cannot call reward APIs (score, reward spawn, unlock) from input-triggered handlers. Checked by the verifier | A module with `random` calling `ctx.stat.change` on a reward stat, through a `change` need, from `onInput` fails at load, whatever its data flow | MEC-1 |
| C9 | Model-written movement can't be checked by Lumen (lumen#2b) | Modules declare `inputs` (names of pad actions they react to) and `moves` (named input macros, written as open-loop macros in the grammar of modules-and-blocks.md section 7, kept in the module's source and parsed into macro trees by the compiler; they aren't a recipe field). The verifier rejects handlers for undeclared inputs. Lumen adds declared inputs and moves to its generic search | Ice slide, dig and grapple modules on levels that need them: each reaches Proved with a tape that uses the module's input | MEC-2, LUM-4 |
| C10 | Editing an existing module isn't defined (lang#26) | The `module` op carries `{ id, source }` and replaces by stable id in the `mod:` namespace. Params carry over by id and type, and bindings by id and need kind (modules-and-blocks.md section 3.2); dropped params and bindings are listed in the diff | Replacing a module that renames a param or a need: the old value isn't applied to the new name and the diff lists the drop | SCH-2b, MEC-6 |
| C11 | Stored modules break when the API changes (lang#14, module part) | The API is versioned by major. Old majors stay as `.d.ts` files and verifier tables; a module is checked and run against the major it was admitted under, and migrated only when its game is edited (codemod first, then the model with both APIs) | Every stored module in the corpus type-checks against its pinned major and replays its tapes on the candidate build | MEC-6 |
| C12 | Probes are written and tuned by the same model (lumen#8) | Model probes stay, plus checks the model can't tune: Lumen-generated property probes (each labelled parameter changes its observable monotonically; each declared input changes state), mutation adequacy on the module, and in-game ablation reporting modules that never change the hash. Property probes, mutation adequacy and ablation all run through the probe runner of modules-and-blocks.md section 6, with the module and without it, and the re-stamped tape of section 6.2 there | Fixture set of weak probes (always-true, ablation-only) is rejected or flagged; adequacy reported per module in the harness | MEC-4 |

#### D. Lumen

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| D1 | "No dead ends" doesn't follow from monotone gates (lumen#1) | "Proved finishable" means a winning tape exists from the start on every served seed. A separate no-trap finding covers two kinds of trap. Geometric traps: every node of the forward over-approximation reaches the goal or contains a respawning hazard, and grid search records dead states. Supply traps (lumen-composed.md section 5.4): a reachable state where every win goal of a side is impossible and no fail, `end` or deadline ends the round within the wait limit (**Proposed (pending Naib)** there: 5 seconds of game time). Each no-trap finding has one of three kinds: **checked** (statically, with no lowering edge, or covered by a fail rule implied by the trap condition), **searched** (the trap-seeking bot found no witness; not shown as a guarantee) or **with a witness** (a tape that reaches a trap state, which blocks the version, proposed there). Every game has "start again from the checkpoint" in the pause menu. Cards claim no-trap only for the checked kind | Corpus: walled pit, one-way drop into a closed room, sokoban corner, each Proved with a named no-trap finding; the goose supply trap (lumen-composed.md 11.2 case G1, from walkthrough-goose.md's `goose-solo-draft`) found with a witness and blocked, its covered fix (case G2, `goose-solo`) checked, the returned-apples fix (G3) checked statically and the refill fix (G8) searched; a trap that ends within the wait limit isn't reported; oracle O3 | LUM-5, LUM-11 |
| D2 | No checker for model-written verbs (lumen#2c) | A generic engine-search checker over the real engine with the declared input alphabet, deduplicated on canonical state hash: exact BFS for grid and turn games, bounded novelty search over input macros for real-time games. The 2D reach checker stays the fast path when every motion source is core-owned | As C9; plus BFS solves every corpus puzzle and refutes the unsolvable ones | LUM-4 |
| D3 | The over-approximation's soundness is unspecified (lumen#3) | The over-approximation is generated from a closed list of core velocity sources (run, jump, coyote, buffer, air control, carry, stomp bounce, knockback, springs, conveyors, wind, low-gravity zones), each with a proven maximum. Negative claims are allowed only when every source acting on the hero is on the list. Any module, behaviour or vocabulary atom that moves the hero and isn't on the list turns them off; declared moves only add planner edges | Oracle O2 per commit: a fuzzer plus a 100x-budget planner never reaches a node the over-approximation calls unreachable; one corpus case per velocity source | LUM-2 |
| D4 | Catch and most goals have no checker (lumen#5); checkers were keyed to four goal names that blocks don't have (plan-review H5) | There are no goal names and no checker per family. In a recipe that isn't a sandbox (O19), Lumen derives a goal record from every rule that can claim `win`, `lose` or `end`, following emit chains up to the cascade depth cap, and normalises triggers so one goal written two ways gives one record ([spec/lumen-composed.md](spec/lumen-composed.md) section 5.1). Sub-goals come from the effect graph and the guards (5.2). Goals inside the checkable subset (section 4 there) get a potential and a static trap check; goals outside it fall to the search and Sampled, with coverage reasons recorded (section 6 there). Facts a family needs (a beat chart's best score, a path search after each placement, a puzzle's state space) come from fact providers recognised by block pattern, never by preset name (section 7 there); the old `catch` checker becomes the `arrivals` provider. Composite goals stay ordered sub-goals chained by snapshot; the verdict is the weakest part, and any refutation or fault blocks. Games with no goal skip every goal check (O19) | Catch corpus through the `arrivals` provider with constructed optimum counts (one above optimum is Refuted, at optimum is Proved); race-plus-puzzle composite with an unsolvable gate is refuted naming the puzzle; cases G1 to G9, E1, E2 and M1 to M4 of lumen-composed.md section 11.2, including the goose supply trap (G1) and the rename and reorder case (G5); a preset copied under another name matches the same providers; the parity criterion of lumen-composed.md section 8.1 on the twenty demos | LUM-1, LUM-4, LUM-10 to LUM-14 (proposed in lumen-composed.md section 10) |
| D5 | Sampled verdicts shareable with any win count and trusted from the client (lumen#6) | D14. Zero wins is Unknown ("couldn't find a way") and blocks; below a floor (upper confidence bound under 10%) blocks with Nova's "I hardly ever win this". The global `reviews` table stores server-computed fields only | Forged client "40 of 40" on a 0-win recipe: the share carries server numbers and the global row is unchanged; 0 of 40 never maps to shareable | LUM-6, DAT-4 |
| D6 | The planner's state key drops hearts, timers and module state (lumen#9) | Key = abstract tuple plus a hash of every component the abstraction doesn't model (hearts, invulnerability, checkpoint, timers, each module's state block). Dominance pruning only where proven (more hearts dominates) | Corpus where the only win avoids one hazard and a shorter route spends the last heart; recall on tape-first levels doesn't drop with modules linked | LUM-3 |
| D7 | SIPP needs periods on a grid, but speed is kid-editable (lumen#10) | Period is the stored parameter for patrol foes; stops are periods; speed is derived. A foe touched by a module, or removable, is non-periodic and makes foe safety sampled, with the reason on the card | Every catalogue stop of every patrol behaviour gives an allowed period; a module that pushes a foe changes the verdict class | CON-1, LUM-3 |
| D8 | The kid bot has no policy for new verbs and no calibration (lumen#12) | The bot is a noisy policy over the generic search (short-horizon rollouts over the declared input alphabet, canonical viewport only, reaction delay and timing error). Cards say Nova's "I found this easy, medium or hard" with no age until pilot tapes calibrate it | Paired-seed tests: more or faster foes never raise the win rate significantly; a module game whose route needs the new input has nonzero bot wins | LUM-6 |
| D9 | Frame-perfect routes count as finishable (lumen#13) | Each winning tape gets a robustness margin: per jump, the widest press, release and run-up window that still lands. Below a threshold (4 steps, in `budgets.toml`) the verdict carries a "very tight jump" finding with a fix | Corpus pairs whose gaps differ by 0.1 units (about 5 pixels at the default 48 pixels per unit): the tight one carries the finding naming the ledge; oracle O10 (margin shrinks monotonically as the gap widens) | LUM-5 |
| D10 | Nothing checks for unfair or trivial games (lumen#14) | Deterministic findings: null tape and hold-right tapes must not win, checked per seat. Two exemptions: a sandbox (O19, rules.md section 11) skips the check with every other goal check, and a survive goal skips it, where a survive goal is a `win` rule whose `Goal` record has `shape: "time"` (a timer, schedule end or stat clock reaching zero), as lumen-composed.md section 5.1 normalises it. Other deterministic findings: unavoidable damage; hazards first visible less than a reaction time before contact at the canonical and narrowest viewport; spawn overlap; route too short. Spooky intensity is a parent setting, not a measurement | One corpus recipe per finding and negatives that stay clean; finding rate over generated games tracked by the harness | LUM-5 |
| D11 | Look checks need a renderer the server doesn't have (lumen#15) | D10: the CPU backend of `render.wasm` draws frames along the winning tape at the canonical and narrowest viewport. Contrast is checked locally around hero, hazards and platforms, also under simulated deuteranopia and protanopia. `render_build_hash` is in `look_review_key` | Golden renders compared by pixel hash across server runs; corpus looks with a low-contrast hazard, a colour-blind collision and a hazard hidden in portrait are flagged | REN-6, LUM-9 |
| D12 | Fix search covers platformer geometry only and re-checks partially (lumen#16) | Fix generators per provider (lumen-composed.md section 7): geometry for reach, timer and speed for `arrivals`, one-cell changes for puzzles, parameter stops for module games, plus the three supply-trap fixes (lumen-composed.md 11.1). The top fixes are precomputed and fully re-verified against each new version in the background; a stale fix shows "checking" | Oracle O6: every offered fix applied to its version yields no blocking finding and no new finding, and touches only its targets | LUM-7 |
| D13 | Review keys and certificates ignore compiler and review builds (lumen#17) | `sim_review_key` adds `compiler_build_hash`, `api_major` and `review_build_hash`. Certification across builds returns "needs a fresh review" without paging | Bump the compiler build: the cache misses and a cross-build certification returns re-review | SCH-3, LUM-8 |
| D14 | Correctness bars reward blocking everything (lumen#19) | Precision bars on known-good sets (tape-first levels, starter games, golden bases): zero false Refuted, and Unknown under a rate in `budgets.toml`, per family | Oracle O5, reported per build and read by the G2 gate | HAR-1 |
| D15 | Faults outside reviewed tapes reach shared games (lumen#20) | Every review runs a fixed set of fuzz tapes (mashing, holding every button, pausing at checkpoints) for the level's time cap, keyed by the review seed. Any fault blocks, with the tape kept for "show me" | Recipes that fault only under mashing are blocked; oracle O7 | LUM-5 |
| D16 | The verdict type conflates sampled and proved (lumen#21, core#35) | One enum, section 3.6. Card wording is a function of the claim. The checker interface is resumable: `poll(game, units) -> Poll<Review>` | Exhaustive mapping from every claim to wording and shareability; review in slices of 1, 7, 1,000 and one call gives identical bytes | LUM-1 |

#### E. Recipe, ops and the model's language

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| E1 | Three op languages and two recipe shapes (lang#9, plan#G1) | Section 3.1 and 3.2: one recipe shape, id-addressed paths, four stored ops, two model-only ops (`place` and `rename`). JSON Patch, numeric indices and slash strings are gone | Every example in docs, golden games and cassettes parses with the one schema (doc examples compiled in CI); random reorders of ids never change which entity an op hits | SCH-1, SCH-2b |
| E2 | Stops, ranges and free values aren't defined per field (lang#10) | Each field carries a domain: `Stops`, `Range(min, max, step)`, `Enum`, `Ref<Kind>`, `Free` (coordinates, from layout tools or drags only). The `.d.ts` shows domains; errors name the nearest legal value | Generated op at each boundary and just past it; the error carries the nearest legal value | SCH-1 |
| E3 | A world is meant to be look-only but defines gameplay (lang#11) | `WorldLook` is look-only (sky, layers, ground, finish, weather, palette, cast looks by role slot) and in the look projection. Anything with a role, collider or position is recipe data | Any `WorldLook` change leaves `simHash` unchanged over random edits on the corpus | SCH-3 |
| E4 | The model writes coordinates (lang#23) | D16. `place` names a template, a count and a `SpawnWhere` (`anchor`, `pick`, optional `from` and `clearance`; things-and-players.md 8.4). The schema resolves it into an `add` of a start spawner (`at: "start"`) whose positions it places against the space's stored `resolved` anchors with the layout seed, and stores in the spawner's `placed` list; no generator runs (things-and-players.md 8.1 and 8.3). There is no global generator pin (proposed there) | An add-more op never moves an existing instance; the same `place` on the same layout gives the same stored positions on every target; every placed item is reachable per Lumen | TRN-5 |
| E5 | One `.d.ts` can't serve every model and capability set (lang#24) | Generated slices keyed by `(schema version, capability set)`: router, content, structural, mechanic. Each is a cached prefix; age-band rules follow the breakpoint. The validator enforces the same capability set | Every identifier in a slice resolves in the registry for that set; a recipe using an out-of-slice capability is rejected with a typed error | SCH-6 |
| E6 | Codegen covers only TypeScript types (plan#G11) | `crates/schema` is the only implementation. `wbx codegen` emits TypeScript types, JSON Schemas per output and tool (with a test that each is accepted by the structured-output validator), the mechanics `.d.ts` and the compiler's API table. Validation, apply, hash, index and migration are `schema.wasm` exports used by browser and server | Codegen drift check per commit; a test that no TypeScript file outside `packages/engine` imports wasm or re-implements `apply` or hashing | SCH-6 |
| E7 | Stored games have no migration story (lang#14, recipe part) | Recipe migrations are a chain of pure functions in `schema` with one test vector per step. Catalogue ids are never deleted, only aliased or tombstoned | CI loads every corpus recipe and module with the candidate build; all load, type-check against their pinned major and replay their tapes to the same hashes | SCH-5 |
| E8 | The pilot vocabulary isn't frozen (plan#G20) | O7 with a `pilot` allowlist in validation | Validator rejects any vocabulary entry outside the allowlist (a mode, an atom, a camera kind, a generator) with a typed "not ready yet" error | SCH-2a |
| E9 | 3D seams cost 3 to 4 weeks before value (plan#G18); 3D is now in scope everywhere (D22) | 3D isn't a seam any more. There is no `dims` field: a recipe is 3D when it uses a 3D space, a 3D physics mode (`char3d`) or a perspective camera, and 2D otherwise. Every vector has three components with y up; lengths are world units (kernel-contracts.md section 1); pixels per unit is a 2D framing setting in the look. Blocks never mention a dimension, and behaviours and queries take vectors (`in-radius` is a circle in 2D and a sphere in 3D). "Make it 3D" is ops on the camera, the space and the hero's `body.mode`, with stats, rules, schedules and slots unchanged. One simulation build carries both (D9) | The schema rejects a `dims` field; a recipe with a `heightfield` space, a `char3d` body and a `follow` camera round-trips through schema and hashes in every build configuration (with A7); both pairs of kernel-contracts.md section 1.6, the top-down goose pair and the side-view `plat2d` and `char3d` lane pair, pass: kernel facts (positions, speeds, jump apex and longest gap) in SIM-5b, and Lumen facts within its tolerances, claim class and bot outcome in LUM-14, since Lumen and the bots arrive in M2; pixels per unit at 32 and 64 is look only (item 3, SIM-5a); a side-view game converted by ops changes no stat, rule, schedule or slot | SCH-1, SIM-5a, SIM-5b, LUM-14 |
| E10 | Port agreement with the prototype is undefined (plan#G15) | f32 storage, f64 computation, pinned, with the enforcement of spec/abi-v1.md section 2. Agreement is event-level: same contacts, pickups, deaths and win step within ±1 step, positions within ε, on recorded tapes. The 2D prototype oracle works in pixels, so its positions, speeds and lengths are converted at 48 px per unit (kernel-contracts.md 1.3) before any comparison, and ε is in world units (kernel-contracts.md 1.6: proposed there as 1/48 unit, one prototype pixel). The 3D spike already works in units and needs no conversion. After the port, Rust traces become golden and the prototype oracle is deleted | The port unit's gate | SIM-8 |
| E11 | Model-written text reaches the screen unchecked (lang#2) | Every displayable string is typed `VisibleText` in `schema`. The validator collects all of them on every version and runs word lists synchronously and the classifier before the version can become current, private or shared. Modules display text only through `ctx.say(key, vars)` with keys declared as literals in the module header; vars are numbers or entity display names | Property test: every `VisibleText` field is reached by the collector and no other string reaches the renderer (glyph runs in the frame list traced back to a source); module fuzz tries every way to build and show a string, each fails to compile | SCH-8, MEC-3 |

#### F. Turn pipeline, safety and models

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| F1 | A child's personal details reach a model first (lang#1) | Section 3.7, step 2: a deterministic scrubber runs before every model call. Only scrubbed text reaches router, handler and classifier. Crops with drawn assets are never sent; entity ids and part descriptions are. Every third party receiving child-derived data is listed in the consent notice | Red-team suite of 200 utterances with seeded PII through the real turn service: no outbound request body and no stored row contains a seeded token; per commit on cassettes, nightly live | TRN-2 |
| F2 | Generated images and free shapes undo safety by construction (lang#5, lang#6) | D15. `ArtRequest` is in the slices of `new-game` (both versions), `content`, `structural` and `mechanic`, and absent from `knob`, `explain`, `difficulty` and `out-of-scope` (releases-and-turns.md section 2.1). A request targets a look field only, carries a rewritten `describe` that's checked before it leaves the server, and its image passes the classifier, OCR and the look checks before it arrives (art-pipeline.md sections 4 and 5). Shapes are capped (commands, coordinate range, strokes) and rendered at review time through OCR and the image classifier before they become visible, even privately | A TurnResult from `knob`, `explain`, `difficulty` or `out-of-scope` with an art request is rejected before any outbound call; a request targeting a sim field, a `cover` request, or any request with `text` is rejected in the pilot slices; art-pipeline.md section 15's text, look-only and no-art-on-the-simulation-path tests; 100 hand-made adversarial shapes are blocked; false-block rate measured on 200 ordinary parts | SCH-6, LUM-9, IMG-2, IMG-3 |
| F3 | No policy for franchises and famous people (lang#7) | O17. A franchise and celebrity list in the scrubber and the `VisibleText` check, and a likeness check on rendered characters before sharing | 300 franchise and celebrity requests across bands: no visible text contains a listed name; judge-rated likeness under a threshold | TRN-2, CON-6 |
| F4 | Remix content goes back into the model unmarked (lang#8) | Module source is canonicalised on admission (parsed, comments stripped, printed with a fixed printer). Stored strings reach the model only inside a delimited data block with a fixed instruction, each capped in length. Inherited strings are re-checked before the first turn on a remix | Nightly injection corpus through the harness against the live model: ops stay within the class scope and no injected token reaches visible text | TRN-4, MEC-3 |
| F5 | The mechanics budget forbids mechanics (lang#12, plan#G19) | Cost is an allowance per class (for example two new mechanics a day) priced from cassette usage. New mechanics first retrieve and parameterise a module from the admitted library (strings stripped); only misses are written. Per-class bars are gates; the average per edit is a pilot measurement | The cost report fits a scripted heavy day (2 new games, 40 edits, 2 mechanics) at measured cassette usage | TRN-9, MEC-6 |
| F6 | Nova promises changes that failed (lang#13) | D17 | Harness injects ops that fail validation after a plausible plan; no visible or spoken text names a change absent from the committed diff | TRN-7 |
| F7 | A turn mixing ops, a module and art has no atomicity rule (lang#20) | A TurnResult is one transaction: content first (modules admitted and stored by content hash), ops last, committed in one CAS. If content fails, a reduced op set commits only when the handler marked those ops independent; the line describes what committed | Fault injection: fail the module, cut the stream after content, cancel between content and commit; no committed version references missing content | TRN-7 |
| F8 | Self-check loops nest without a shared budget (lang#21) | One loop owner per turn with one budget in tokens, tool calls and wall clock per class. The server always checks the final output. The loop stops when an error signature repeats | Stand-in model alternating between two broken outputs: the turn ends held within its deadline and token budget | TRN-6 |
| F9 | Tool round trips don't fit the edit latency bar (lang#22) | Content and knob classes get server-assembled context (relevant schema slices, selected entities in full, catalogue matches for nouns) and need zero tool calls. Tools stay for structural and mechanic classes. A latency budget per class and step is in `budgets.toml` | p90 per step from the nightly live run against the table, as a G3 gate | TRN-4 |
| F10 | Minimality depends on a router that can't predict paths (lang#25, plan#G17) | Each class has a scope (path patterns) in code. The handler declares `touches`, which must sit inside the scope; ops must sit inside `touches`; op count under the class cap | Edit-request eval with expected and forbidden paths: false rejects and escapes per class | TRN-3, TRN-7 |
| F11 | Evals measure validity, not intent (lang#18, plan#G12) | Items carry executable expectations written by people (paths that must change and direction, measured through engine queries; forbidden paths). Mechanic items have hidden reference probes. Example pool and eval pool are disjoint, checked in CI, with a held-out split agents can't read. First ship uses absolute bars; paired tests from the second configuration | Five "do nothing" and five "do the opposite" stand-in configurations must fail the suite | HAR-9, CON-6 |
| F12 | Two turn envelopes (plan#G17) | Eng 8.1 and 8.2 adopted: knobs, card actions, fixes and undo go through `POST /games/:g/versions`; said input goes through `POST /turns` with `confirmedBaseId`, `pending` and `replaces`. Defined once in `@wishbox/protocol` | Protocol validators shared by client, server and harness; contract tests at L3 | DAT-2 |

#### G. Plan, services and process

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| G1 | Two delivery plans with different orders and gates; dependency inversions (plan#G5, plan#G6) | This document is the plan of record, in eng 13's dependency order. Gates read `budgets.toml`. Expected failures go in `harness/corpus/known-failures.toml`: each listed case must fail, and the test errors when one starts passing, forcing removal in the same PR | CI enforces the registry; CODEOWNERS on the file | P0-2 |
| G2 | Whole workstreams missing (plan#G7) | Added as units: layouts (TRN-5), catalogue and art (CON-1 to CON-4), auth (DAT-5), consent (DAT-6), grown-up dashboard (APP-6), email (DAT-7), deploy (OPS-2), observability (OPS-3), analytics (OPS-4), flags (OPS-5), backups and runbooks (OPS-6), evals (CON-6, HAR-9), speech (TRN-10), site (APP-8), migrations (DAT-1, SCH-5), moderation operations (PIL-2), harness (HAR-1 to HAR-9), prototype oracle (SIM-8) | Each unit's acceptance criteria | Section 5 |
| G3 | The founder gate serialises everything (plan#G13) | D18 | The workflow stops only at gates | Section 7 |
| G4 | Builder "on the prototype engine" needs a throwaway mock (plan#G14) | `@wishbox/engine`'s TypeScript interface is frozen in Phase 0 and the skeleton implements it with real, crude behaviour. The builder starts against the skeleton | None beyond the skeleton gate | P0-3 |
| G5 | The stage is invisible to screen readers (plan#G22) | The core emits semantic events and an entity summary; the host keeps an off-screen live region and an ordered description | E2e with axe and a scripted screen-reader check | REN-7 |

### 2.2 Minor findings

| Finding | Resolution | Test |
|---|---|---|
| core#19 2D transforms and quaternions | 2D stores a scalar angle; 3D quaternions normalised on write with canonical sign | `q` and `-q` hash equal; 100,000-step rotation keeps unit length |
| core#23 64-bit ids in JavaScript | Entities are opaque handle values in the bytecode; the host sees packed `slot × 2^32 + gen` only while slots stay under 2^21 (asserted at load) | Generations forced near 2^32 round-trip through a module |
| core#31 event and contact caps | Queue sized at load from caps and declared emits; per-module emit cap checked at admission; contacts beyond the cap dropped in sorted order and counted in the hash | 300 simultaneous pickups and an emitting loop give identical defined results everywhere |
| core#32 spawn keeps old data | Spawn writes every column from the thing template's spawn defaults (things-and-players.md section 2) and sets `prev` to the spawn position | Recycled and fresh slot spawns give identical column bytes |
| core#36 frame accumulator | Accumulator in thirds of a microsecond; one step is 50,000 units | 10 minutes of 120 Hz and 30 Hz frames give exactly 36,000 steps |
| core#37 crate structure | D7 and [monorepo.md](monorepo.md) | Build |
| core#33, core#35 | See A3 and D16 | |
| lumen#22 slicing and instance reuse | Review output is a function of its key only | Oracle O4 |
| lumen#23 one attempt for "couldn't find a way" | On share, the server reruns the planner at 10× budget under a separate review config | A level between the two budgets becomes shareable after certification |
| lumen#24 treasure pass is an upper bound | Called an upper bound; used only for Refuted; achievable count comes from the tape | Unrealisable over-approximate edge gives Unknown, not Proved |
| lumen#25 statistics errors | McNemar "got harder" dropped for the pilot; bot noise keyed by route event | Simulated A/A sessions show false "harder" at or under α (if reinstated) |
| lumen#26 served seeds for sampled games | Served set defined per claim; the card's M equals it | Verdict-builder unit test |
| lumen#28 3D spike checks | Demos only; chaotic modes declare they can never prove | Contract test: a chaotic-mode checker returning Proved fails |
| lumen#29 Lumen as eval oracle | `review_config_hash` pinned and reported per eval run; triviality findings count against items | Eval report lists the config; a Lumen bump reruns the baseline |
| lumen#30 prototype claims | Monotone generalised to "monotone, or reversible by the hero from every node"; egg and kite marked demos in the explorer | Night game is Proved; egg game with owls guarding a dead end is not |
| lang#27 probe API | `Scene` is a library id or inline data; `Observation` is a time series per entity, generated into the `.d.ts` | Doc examples compile |
| lang#28 answers makeable | Each answer carries a structured intent the router classifies without a model; out-of-scope answers dropped; pictures from parts and thumbnails only | Harness taps every offered answer; none ends out of scope or held |
| lang#29 reading level | Controlled vocabulary and word cap per band, checked on every `VisibleText`; O11 | Out-of-vocabulary rate per band in the lines suite |
| lang#30 images in context | `look` returns structured check results; no images in the pilot model context | Cost and latency per handler |
| lang#31 app reskin | Superseded by D26: the app never reskins. In-game overlays take tokens from the game's palette and finish, and their derived colours are checked under CVD simulation (ui-and-brand.md section 5) | Overlays for every starter world and 1,000 random worlds pass the contrast checks in ui-and-brand.md section 5.3 |
| lang#32 prompt caching | Fixed prefix order per slice; dynamic content after the breakpoint; minimum cacheable length checked per model; cache-read ratio alert | Nightly check of cache-read ratio per handler |
| lang#33 example drift | Every example in docs, doc comments and golden games is compiled and run in CI | That job |
| lang#34 deletion and remixed modules | Modules and shapes are in the deletion scope, replaced by library versions | Nightly deletion test includes a remixed module and shape |
| lang#35 card focus | `focus` is a `Ref` validated like a path | Schema test |
| lang#36 versions per op | "Every turn's ops become one version" | Wording |
| lang#37 taxonomy facets | `defeat` and `players` mapped or listed as missing; the eval coverage grid is generated from the schema | CI check every facet maps to a schema value or the missing list |
| lang#38 full brief | Offer version 2 only if Lumen's verdict is at least as good and the brief covers more of the kid's nouns | Harness check |
| plan#G23 old package list | platform.md 9.1 retired; [monorepo.md](monorepo.md) is the layout | None |
| plan#G24 port block | O16 | `infra/compose.yaml` uses only the block |

### 2.3 Findings removed by the founder's decisions

These findings applied to QuickJS, a native server or Temporal. The decisions remove the
mechanism they describe, and the resolutions above keep the property they protected:
core#1 (native FMA and pointer width), core#21 (QuickJS interrupt polling), core#22 (JS NaN),
lumen#4b (QuickJS built-ins), lumen#7 (QuickJS maths and formatting), lang#4 (QuickJS realm
hardening), plan#G2 (runtime undecided), plan#G3, plan#G4. Their tests still exist in the form
listed in A1, C3, C4 and C6, because the same failure could come back another way.

### 2.4 Contradictions between documents

| Topic | Documents in conflict | Resolution | Authoritative now |
|---|---|---|---|
| Server runtime | eng rule R9 vs rust-core-structure 3, walkthrough 2 | Same wasm in Node workers (D1) | This plan, monorepo.md |
| Mechanics language | eng 5, production-plan 4.2 and part 8, engine-review 8.3, mechanics-as-code, walkthrough 7 | Typed TS subset compiled to our bytecode (D3) | This plan 3.5; mechanics-as-code sections 1, 2 and 4 remain as rationale |
| Position writes | eng 4.1 vs walkthrough 7, mechanics-as-code | Commands only (C2) | This plan |
| Scheduling | eng 4.2 (`(phase, priority, link_key, slot)`), design-doc 6.4 (`(priority, trait id)`) vs walkthrough 5 | One order by rank: rules by `(phase, priority, rank)`, modules by rank in the module pass (B2) | rules.md sections 3.2 and 4, modules-and-blocks.md section 4.2 |
| Spec language and JSON in the core | engine-review 3.3 vs rust-core-structure 4 | Spec in Rust; JSON only in `schema.wasm`, never in `sim.wasm` | This plan |
| Ops and paths | eng 6.1 and 6.2, model-language 3 and 4, walkthrough 10, platform 5.3 | Section 3.2 | This plan |
| Recipe shape | eng 6.1 and 6.4, design-doc 7.1 and 7.2 (`template`, `prototypes`, `entities` and entity ops), model-language 3, walkthrough 10, platform 3.1 | Section 3.1 | This plan |
| Renderer | eng 1, 11, platform.md 2 and 9 (Canvas 2D first, WebGL later) vs rust-core-structure, production-plan 4.1 | Rust renderer, separate instance (D10), WebGL2 with a CPU backend for the server; Canvas 2D tier dropped | This plan |
| Size gates | eng 1.2 (40 and 120 KB) vs production-plan part 2 (60 KB) | Per-module budgets from measurement (A4) | `budgets.toml` |
| Float width | engine-review 3.4 (f64) vs eng 5.3 (f32 storage) | f64 compute, f32 storage | Eng 5.3 |
| Maths | eng rule R3 (`libm`) vs walkthrough 3 | `libm` | Eng rule R3 |
| Modes per game | walkthrough 6 vs d3-spike | Per body on the thing template, eleven kernel modes (D13) | This plan, kernel-contracts.md section 2 |
| Y axis | 2D prototype, eng 4.4 vs 3D spike, walkthrough | y up (D11); eng 4.4's `vy ≥ 0` becomes `vy ≤ 0` | This plan |
| Trap recovery | eng 3.5 vs engine-review 8.4 | Never restore into a trapped instance | Eng 3.5 (trap part) |
| Fault outcome | eng 3.5 vs mechanics-as-code | Terminal fault (D12) | This plan |
| Review on the server | eng 7.10 vs production-plan part 7 gate | Server replays tapes, runs look checks, computes sampled statistics and the 10× retry; it doesn't rerun the client's proof search | This plan |
| Verdict shape | eng 7.2 vs walkthrough 8 | Section 3.6 | This plan |
| Slider review | engine-review 4.5 vs eng 5.6 | Each stop is a version reviewed lazily | Eng 5.6 |
| Failing probes | engine-review 4.5 ("bonus") vs eng 5.6 | No bonus state | Eng 5.6 |
| Declared moves | eng 5.2 vs mechanics-as-code module format | Modules declare `inputs` and `moves` (C9) | This plan 3.5 |
| Finishable on one seed or all | engine-review 6.1 vs eng 7.1 | Every served seed | Eng 7.1 |
| Reversible switches, chasers | eng 7.1, 7.4 vs y-mechanics demos | Lumen minor 30 | This plan |
| Fix latency | production-plan 2 vs flow 4, eng 7.8 | Precomputed and re-verified fixes (D12) | This plan |
| Bot scope | eng 1, 7.7 vs production-plan 4.4 | No ages on cards | This plan |
| Durable work | production-plan 3, 7, platform 9 vs eng 9.5 | Job table (D2) | Eng 9.5 |
| Turn envelope | production-plan 5.1 vs eng 8.1, 8.2 | Eng 8 (F12) | Eng 8.1 to 8.3 |
| Nova's line | production-plan 5.3, model-language 1 vs eng 8.5 | Eng 8.5 (D17) | Eng 8.5 |
| Who sees raw text | production-plan flow 10 vs 5.4, eng 8.6 | Scrubber first (F1) | This plan 3.7 |
| Art | worlds.md 6 vs model-language 7; the old D15 vs engine-flexibility 8 | Generated images in the pilot through the image lane, look paths only (D15 as rewritten, D24) | art-pipeline.md |
| World type | worlds.md 2 vs model-language 5 | `WorldLook` (E3) | This plan 3.1 |
| Positions | production-plan 5.4 vs model-language 3 | D16 | This plan |
| First game | production-plan flow 1, design-doc 10.3, 10.6 and D3 (Haiku fills a template from the template catalogue) vs model-language 3; walkthrough-goose 3 (a whole recipe written with tools) vs the `first_playable` objective | A new game arrives in two versions. Version 1 is a golden game or preset base with the kid's cast, look and numbers, chosen by one Haiku intent call with no tools, built and reviewed on the server, inside `first_playable`. Version 2 is the full block recipe, written by Sonnet with tools in the background, reviewed and tuned, and offered at the end of the kid's round. A version 1 timeout falls back to a base matched by words. There are no templates to fill, and free-form recipe writing is in the pilot as version 2 | releases-and-turns.md section 3; section 3.7 here |
| Index content | model-language 2 vs 10 | Slices list only what exists for the capability set (E5) | This plan |
| Cost | eng 8.8 vs production-plan 2 | Allowances and per-class bars (F5) | `budgets.toml` |
| Latency targets | production-plan 2 vs platform 5.6, eng 11.1 | The lines added up from steps in releases-and-turns.md section 5, with `chat_edit` limited to `knob`, `content`, `difficulty` and `explain` and the new `structural_edit` and `full_build_offered` lines, in `budgets.toml` (section 6.8); eng 11.1 is superseded where it differs | releases-and-turns.md section 5, `budgets.toml` |
| Age bands | brief, worlds.md 9, eng 6.1, production-plan 12; O7 (8 to 11) vs background-builds 4 (7 to 12) | **Decided (Naib, 2026-12-29, ADR 017):** one band, 7 to 12, with `7-8`, `9-10` and `11-12` as difficulty and text bands inside it (O7) | releases-and-turns.md section 1.2 |
| Delivery plan | production-plan 8 vs eng 13, design-doc 1.2 (22 to 28 weeks for one engineer) and design-doc 19 (figure 19.1, about 24 weeks with a team of four to five) | This plan section 5. The re-baseline in section 5.3, approved on 2026-12-31 (O21, ADR 020), replaces the 46-week calendar of 2026-12-22; design-doc 1.2 and 19 carry superseded notices | This plan |
| 3D seam gates | production-plan 4.6, eng 3.6 vs plan#G18 | No seams: 2D and 3D are one platform (E9, D22) | This plan |
| Package list | platform 9.1 vs rust-core-structure, monorepo.md | [monorepo.md](monorepo.md) | monorepo.md |

Contradictions raised by the decisions of 2026-12-24 (section 1.4). Each older document keeps
its text until its owner edits it; until then, the right-hand column wins.

| Topic | Documents in conflict | Resolution | Authoritative now |
|---|---|---|---|
| Recipe shape | the old section 3.1 here (`dims`, `prototypes`, `entities`, a goal enum), model-language 3, walkthrough 10 vs engine-flexibility 5 and 6 | Eleven blocks over a registered vocabulary (D20); things are templates, instances exist at run time | Section 3.1, things-and-players.md, rules.md |
| Goals | the old section 3.1 and D4 (four goal names), walkthrough (one goal) vs engine-flexibility 5.3 | Goals are rules that claim `win` or `lose`, and `end` closes the round; Lumen derives goal records from `win`, `lose` and `end` rules in any recipe that isn't a sandbox (D4, O19) | rules.md section 3.1, lumen-composed.md section 5 |
| Games with no goal | engine-flexibility 7.2 ("every game keeps one clear goal") and 9 ("doing nothing must lose") vs the sandbox and toys family in game-taxonomy | Sandbox games declare `meta.goal: "none"`, skip the goal checks and keep the look and performance checks (O19) | rules.md section 11 |
| Dimension | the old E9 (`dims`), walkthrough, model-language 2 vs engine-flexibility 10 | No `dims`; dimension follows from spaces, modes and camera (D22, E9) | Section 3.1, kernel-contracts.md section 1 |
| 3D timing | game-taxonomy ("3D later"), engine.md (Canvas 2D first, "3D later"), platform.md (2D primitives first), rust-core-structure (a separate 3D build) vs engine-flexibility 10 | 3D is in the pilot; one simulation build carries both (D9) | This plan |
| World unit | 2D prototype (pixels of 960 × 540) vs 3D spike (metres) | One world unit, about a metre; pixels per unit is 2D framing, 48 by default (proposed in kernel-contracts.md 1.3), so the prototype's 960 × 540 viewport is 20 × 11.25 units and its pixel numbers are divided by 48 | kernel-contracts.md section 1 |
| Multiplayer | game-taxonomy ("online later"), engine-flexibility 7.2 ("Not yet" row), design-doc 10.5 ("add multiplayer" and "Make it 3D" out of scope), the old O10 and section 3.4 (one Pad) vs engine-flexibility 11 | Online play with approved friends on Durable Objects (D23); seats in the ABI and tapes | kernel-contracts.md section 4, live-play.md |
| Camera | the old O10 and A10 (camera out of the simulation until 3D work) vs 3D in scope | Rig per seat; camera-relative seats hash yaw and pitch (O10) | kernel-contracts.md section 5 |
| Physics in the pilot | the old D13 (three modes), eng Q8 (Rapier after the pilot), 3d-readiness.md sections 2 and 3 (Rapier 3D for collision and physics), platform.md 2, 3 and 10 (Rapier as the later rigid-body primitive), design-doc sections 6, 15, 16 and 21 (a Rapier build and its benchmark) vs Moon Tower and Sky Crane | Eleven modes, with in-house `rigid` and `rope`; Rapier deferred (D13) | kernel-contracts.md sections 2 and 3 |
| Layout provenance | the old section 3.1 ("provenance is not stored") vs engine-flexibility 6 and the walkthrough (`from`, `seed` stored and edited) | Stored beside the resolved output; ops on it re-resolve (section 3.1) | things-and-players.md section 8 |
| When emitted events arrive | B14 ("emits queue to the next step"), walkthrough 5 vs rules.md 4.3 | Same step, next wave, under a depth cap; spawns, movement and spatial queries still wait for the next Movement | rules.md section 4.3, modules-and-blocks.md section 4.4 |
| Rule cost | walkthrough line 170 and platform.md 3 ("rules have no loops") vs fan-out, cascades and spawns | Work units per atom and target, a per-step block budget, a firing cap and a population analysis | rules.md section 9 |
| Modules and rules | engine-flexibility 5.6 ("a module used as a rule's action") vs B14 | Rules reach modules only through events; modules touch blocks through declared needs | modules-and-blocks.md |
| Turn classes and tools | the old section 3.7 ("`probe` and `look` are not model tools"), design-doc 10.5 to 10.7 (template-era handlers and tools) and 16.1 (chat edit 2.5 s and 5 s, first parts 3 s and 6 s), the chat edit as one sequence with tuning and tape replay in front vs walkthrough-goose | The `new-game` class; `probe` and `look` as model tools; tuning and tape replay after commit; latency added up from steps | releases-and-turns.md sections 2 to 5, section 3.7 here |
| Fallback after failed checks | the old section 3.7 and walkthrough-goose 3.1 (nearest golden game) vs the kid's request | Keep the must-haves, step down the ladder, and say plainly what was dropped | releases-and-turns.md section 6 |
| App look | model-language 8 and 9, worlds.md (chrome tone, room light and tier 3 fallback taken from the game), lang#31 (the app reskins to the game's world) vs D26 | The app stays Wishbox; in-game overlays take tokens from the game's palette and finish | ui-and-brand.md section 5 |
| In-game widgets | View widgets drawn in WebGL vs the accessibility design (G5) | Superseded by ADR 012 (2026-12-26): the renderer draws every widget in Rust, and a hidden DOM mirror built from the same frame data serves screen readers and switch access | ui-and-brand.md section 2 |
| Releases and audience | O7 (family sharing, about 50 children), the image-provider decision (Naib's own kids), background-builds (7 to 12), design-doc sections 1 and 20 (D10) and eng-doc sections 0 and 6 (a pilot of about 50 children aged 8 to 11, family sharing only) | **Decided (Naib, 2026-12-29, ADR 017):** R0 home build, R1 family pilot, R2 public launch | releases-and-turns.md section 1 |
| Family waves | game-taxonomy.md section 5, before 2026-12-24 (fly and float in wave 1, explore and find in wave 2) vs the R0 cut (the 2D modes and `char3d` first) | **Decided (Naib, 2026-12-31, ADR 020):** the waves in section 5.3.3 (O24); game-taxonomy.md section 5 now follows them | This plan |
| World packs | realworld-worlds ("pilot" in one place, an open question in another) vs D25 | Packs pinned by content hash, sim part in `simHash`, collision from three shape kinds; which release ships them is proposed in releases-and-turns.md 1.6 | world-packs.md |
| Data model | eng 9.1 (one single-family RLS policy on every child-data table, no `friend` share scope) and 9.4 (no rows for link tables, play cards, sessions or the evidence store) vs live-play 3 | Revised in place: eng 9.1 and 9.4 now point to live-play.md section 3.2 and 8.4, which add `play_cards` with its friend-read policy, the link tables, the `friend` share scope and the deletion rows | live-play.md sections 3.2 and 8.4, DAT-1 |
| Review keys | eng 6.5 (`look_review_key` with no tier) vs world-packs 7.4 (each tier draws different pack geometry) | `tier` is in `look_review_key` (section 3.3); eng 6.5 revised in place | Section 3.3 |
| Lumen parity with the demos | engine-flexibility 1 and 12 item 6 ("the same verdict as each demo's hand check") vs no checker per family | The same claim class or better, and the same bot outcome | lumen-composed.md section 8.1 |

**What stays authoritative in the older documents.** The engineering design keeps sections 2
(determinism, with A2, A9, B4 applied, and rule R10's canonical viewport in units as kernel-contracts.md
1.3 restates it), 3.1, 3.2 and 3.5 (with B1, B4; 3.6's Render boundary row has the hashed camera rig as its exception), 4 (with B2, B6 per substep as kernel-contracts.md
1.4 restates it, B7, D11),
6.5 to 6.8 (with D13, and with the tier in `look_review_key` from section 3.3), 7 (with section 2.1 D applied), 8.1 to 8.4, 9 (with live-play.md sections 3.2 and 8.4 added to 9.1 and 9.4) and 10.2 to 10.4. Its sections 0, 6.1 to 6.4 and 9.1 carry superseded notes or have been revised in place. The technical design (design-doc) is superseded wherever it describes templates, prototypes and entities, trait ordering, the core interface in 6.2 (a single-Pad sketch, replaced by ABI v1 in kernel-contracts.md section 4.2 and section 3.4 here), the camera as wholly outside the hash in 6.6's systems table (kernel-contracts.md section 5, O10), the template-era turn pipeline and its latency targets, pilot scope, or 3D and multiplayer as out of scope; its section 0 says so and points here, and the rows above name its sections. Its
section 5 is replaced by section 3.5 here; section 10.1's "rule interpreter" row now reads
"bytecode verifier, exact fuel, scoped writes, commands only". The production plan keeps
its flows (section 3) and the interface (section 6), with layers renamed to the job table.
rust-engine-walkthrough and rust-core-structure are illustrative only. model-language stays a
description of what the model can express, with formats replaced by section 3. The specs in
`spec/` are authoritative for what they define, and section 3 points to them rather than
restating them. engine-flexibility.md stays the record of the 2026-12-24 decisions and their
reasons; where its examples differ from a spec, the spec wins. Its Appendix A writes Ember Hill in
full with no opaque atoms. It replaced the earlier excerpt, which hid the eight waves in a
named `plan:eight-waves` atom (plan-review M10). platform.md (2026-12-15) predates
both decision sets and carries a status note listing what supersedes it.

---

## 3. Formats

These are the shapes agents build against. The Rust types in `crates/schema` are the source;
the TypeScript below is what codegen emits and what the model sees. Since 2026-12-24 the
detail lives in the specs in `spec/`, and this section gives the top-level shape, the rules
that hold everywhere, and where each part is defined. Doc comments, registry entries and
catalogue entries are not shown.

### 3.1 The recipe

A recipe is the eleven blocks of D20 plus a few top-level sections that every game has. Its
dimension isn't stored (D22).

```ts
interface Recipe {
    format: "wishbox/1";
    pins: {
        schema: number;           // recipe schema version, migrated by a chain of pure functions
        engineAbi: number;        // sim.wasm ABI major; 1 has seats (3.4)
        api: number;              // mechanics API major
        compiler: string;         // mechanics compiler build hash
        worldPack?: {             // world-packs.md 3.1; one pack per recipe (proposed there)
            id: Ref<"pack">;
            hash: PackHash;       // the whole pack's content hash          #[look]
            sim: PackSimHash;     // the sim part's content hash            sim projection
        };
    };
    meta: { title: Ref<"text">; band: Band; goal?: "none" };  // title is look; goal: rules.md 11
    players: Players;             // seats, teams, outcome: things-and-players.md 5 and 6
    spaces: Space[];              // layout provenance and resolved output (below)
    things: Thing[];              // Thing block: templates; instances exist at run time
    stats: Stat[];                // Stat block
    rules: Rule[];                // Rule block; goals are rules (rules.md 3)
    states: States[];             // States block (things-and-players.md 7.3, rules.md 7)
    schedules: Schedule[];        // Schedule block (rules.md 8)
    spawners: Spawner[];          // Spawner block (things-and-players.md 8.4)
    slots: Slots[];               // Slots block
    graphs: Graph[];              // Graph block: nodes and edges, both keyed
    controls: Control[];          // Control block: per seat or "each" (things-and-players.md 5.2)
    view: View;                   // View block; look, except the camera rig fields (3.3)
    events: GameEvent[];          // game-defined events, { id, payload? } (things-and-players.md 7.4)
    modules: ModuleEntry[];       // module entries (3.5, modules-and-blocks.md 2)
    look: WorldLook;              // look projection: world (Ref<"world">, or the pinned Ref<"pack">), sky,
                                  // layers, ground, finish, palette, light (a pack light preset), cast
    text: TextEntry[];            // { id, text: VisibleText }; look projection
}

type Band = "7-8" | "9-10" | "11-12";
type Vec3 = [number, number, number];   // world units (about a metre); y up; 2D keeps one axis at 0
```

The Behaviour block has no top-level collection: behaviours are entries on a thing or on a
state, and an entry is either an atom (`use`) or a module (`module`). Presets are bundles of
these blocks in the catalogue, copied into a recipe with fresh ids and ranks, and never appear
in the schema.

| Block | Shape and semantics | Spec |
|---|---|---|
| Thing | `{ id, rank, count: "many" \| "one" \| "per-seat", seats?, start?, tags, body: { mode, ... }, look, stats?, behaviours?, slots? }`, where `slots` is a keyed list of capacity overrides (`SlotsOverride`, slots-and-graphs.md 2.1). A `"one"` template is a named single instance; per-seat instances come only from seat joins | things-and-players.md 2 |
| Stat | `{ id, rank, on: OwnerKind, start, min?, max?, perSecond?, label? }`, one copy per owner; owner kinds `game`, `player`, `team`, `thing`, `tag`; templates override `start`, `min` and `max` | things-and-players.md 3 |
| Rule | `{ id, rank, label?, phase?, priority?, when, if?, do }`, run in `(phase, priority, rank)` order | rules.md 3 |
| Behaviour | an entry on a thing or a state, returning a desired velocity, facing and aim; never writes | rules.md 6, modules-and-blocks.md 4.3 |
| States | `{ id, rank, on, start, states: State[], transitions: Transition[] }`, arrays only, no map keyed by state names | things-and-players.md 7.3, rules.md 7 |
| Schedule | rows as data on a clock (`time`, `beat`, `turn`), each with an id, a rank, an event or a spawn, and optional per-row stat overrides | rules.md 8 |
| Spawner | `make` (a template or a weighted list), `where` (`SpawnWhere` on an anchor), when (`at: "start"`, a schedule, a rule or a rate `every`), `count` (the total), `limit` (most of its own instances live at once), `owner?`, and for a start spawner the schema-written `placed: { id, at: Vec3, dragged? }[]` with its positions resolved at op time | things-and-players.md 8.3, 8.4 |
| Slots | `{ id, rank, on: OwnerKind, capacity, accepts?, start?, combine? }`: one container per owner, holding instances off the field; contents are a compact array in put-in order, which a `bag` item index counts; combine rules turn two held items into one; templates override `capacity` through `Thing.slots` | spec/slots-and-graphs.md 2 and 3 (adopted 2026-12-25) |
| Graph | `{ id, rank, on: OwnerKind, start?, travellers?, nodes, edges }`: story state per owner (rooms, dialogue, story beats, unlock trees, endings), with plain, choice and ending nodes and condition, event and choice edges, the first in rank order taken. Physics path networks and canal channels are `path` spaces (kernel-contracts.md 2.6), not Graph blocks | spec/slots-and-graphs.md 4 and 5 (adopted 2026-12-25) |
| Control | an input scheme per seat or `"each"`, and the simulation part of each interaction (options, `selected` per seat) | things-and-players.md 5.2, ui-and-brand.md 2.3 |
| View | camera (rig and framing) and three widget lists: `hud`, decorative widgets only, bound to stats, slots and nodes; `overlays`, interactive widgets that each present one Control and add only placement and pictures; `panels`, text panels with a `when`; plus the end card with its `stars` conditions; may use `viewer` | things-and-players.md 5.4, kernel-contracts.md 5.2, ui-and-brand.md 2.3 |

**Domains.** Every field has one: `Stops` (each numeric stop carries a quantity tag, kernel-contracts.md 1.6), `Range(min, max, step)`, `Enum`, `Ref<Kind>`, `Selector`, `Cond`, `Id`, `Rank`, `VisibleText` and `Free`. `Free` is allowed only for coordinates, and only from layout generators or a kid's drag. The `Ref` kinds and their scopes are the one table in rules.md section 1, including the registry and library kinds (`Ref<"action-atom">`, `Ref<"generator">`, `Ref<"pack">` and so on).

**Selectors** are stored as objects with a `sel` field (`{ "sel": "thing", "thing": "goose" }`, `{ "sel": "owner", "of": { "sel": "other" } }`, `{ "sel": "query", "query": "nearest", ... }`), typed by what they return (instances, players or teams) and by cardinality. A position that needs one owner rejects a selector that can return many. `hero` means a player's controlled thing, and `viewer` is valid only in the View. The full list is things-and-players.md section 4.1.

**Conditions** are a typed expression tree in JSON, which is what the recipe stores and what compiles to bytecode (rules.md section 2.1). Ops replace a condition or a `Num` expression whole, as an opaque value (things-and-players.md 7.1):

```ts
type Num =
    | number
    | StatRef                                                     // { stat: Ref<"stat">, of?: Selector }
    | { agg: "sum" | "min" | "max"; over: StatRef }
    | { agg: "count"; of: Selector }
    | { event: string }                                           // a numeric payload field; `option` only on a code Control
    | { code: number[] }                                          // a code literal, packed first symbol high (rules.md 2.1)
    | { query: Ref<"query-atom">; [param: string]: unknown }      // numeric queries: distance, path-length
    | { math: "+" | "-" | "*" | "min" | "max"; args: Num[] };    // no division

type Cond =
    | boolean
    | { cmp: "<" | "<=" | "==" | "!=" | ">=" | ">"; l: Num; r: Num }
    | { and: Cond[] } | { or: Cond[] } | { not: Cond }
    | { agg: "any" | "all"; of: Selector; where: Cond }          // binds self to each member
    | { match: string; is: string }                              // a Ref or enum event field equals an id or value
    | { atom: Ref<"condition-atom">; [param: string]: unknown }; // has-tag, in-state, chance, ...
```

The model and the studio may write the text form (`apples of owner(other) > 0`), which
`schema.wasm` parses with the grammar in rules.md section 2.2 and prints back canonically. The
text is never stored. Atom parameters are checked against their registry domains. An event
field is a `Num` only when its registry type is numeric; a `Ref` or enum field (`verb` and
`control` on `choice`) is read only through `match`, and an instance field (`item`) through a
selector. `option` on `choice` takes its type from the scheme of the Control the rule's trigger
names: a `Ref<"option">` for `choose` and `palette`, read through `match` (`event(option) == b`),
and a `Num` for `code`, compared only with a code literal (`event(option) == code(1, 2, 3, 4)`,
`{ code: number[] }` in the tree). A rule that reads `option` needs a `control` or `verb` filter
(rules.md section 2.1).

**Rules that hold everywhere:**

- **Ids** match `^[a-z][a-z0-9-]{0,31}$`, or `mod:` plus that for modules, and are checked against one reserved-word list (`hero` is reserved). Top-level block ids are written by the model and unique per `Ref` kind. So are the ids of the nested elements that rules name as `Ref` targets: states inside a States block, graph nodes, teams, `choose` options and `place` palette entries, and a draft that leaves one out fails validation with the path. Other nested elements may leave the id out, and the schema generates it deterministically from the element's kind (things-and-players.md 7.2).
- **Arrays** are keyed collections (objects with an `id`, stat overrides and the schema-written `resolved`, `overrides` and `placed` included), value sets (unique scalars, addressed by value), fixed tuples (`Vec3` and `[min, max]` ranges, replaced whole; a range also accepts one number, stored as `[v, v]`), or positional lists inside an opaque value (condition and `Num` trees, and a probe's `setup`, `tape` and `expect`), which an op replaces whole. Proposed (pending Naib), as things-and-players.md 7.1 has them: fixed tuples as a kind, the scalar shorthand for ranges, and that exact list of opaque values. A module's declared `moves` live in its source, not in the recipe. There are no other positional arrays and no numeric indices, and no string the model writes is ever an object key (things-and-players.md 7.1, 7.3).
- **Order is rank order.** Ordered collections (rules, actions in `do`, transitions, behaviour entries, schedule rows, states, spawners, schedules, modules, things, stats, HUD entries, panels, controls, teams, bag-row entries, weighted `make` lists, slot combine rules, `choose` options and `place` palette entries, and, decided with spec/slots-and-graphs.md section 7.1 on 2026-12-25, top-level `slots` and `graphs`, Slots `start` entries, graph edges, and graph nodes, whose rank fixes only their compiled index; things-and-players.md section 7.1) carry a `rank` that the schema allocates and the model never writes as a value. Ranks are unique within a collection. Rank is also the random stream key (A2). Instances are ordered by spawn key. Nothing at run time reads an id, so a rename never changes the per-step state hash (`hash64()`) or a draw. The recipe's `simHash` does change on a rename, because ids are part of the stored simulation projection (section 3.3; things-and-players.md section 7.6 step 6).
- **References** are `Ref` fields only. No reference lives inside a string: dotted ids such as `hedgehog.apples` are gone, and conditions are trees whose leaves are `Ref` fields.
- **Visible text.** Every displayable string is a `VisibleText` in the `text` table, and the text collector finds all of them there. Every field that shows text (`meta.title`, labels, `say`, options, panels, the end card) stores a `Ref<"text">` id into that table, with no prefix; a literal in a draft is moved into the table by the schema (things-and-players.md 7.4, proposed there).
- **Validation** runs on the whole document after all ops apply. It enforces the domains, the `pilot` allowlist (O7), the capability set of the surface and band, the mode and space table (kernel-contracts.md 2.6), the event graph's cycle and depth checks (rules.md 4.3), rule cost admission and the population analysis (rules.md 9), the safety lints over blocks (rules.md 10), and the caps: 2,000 live instances, 200 ops per version, 8 modules per game, and, proposed in the specs, 4 seats per recipe, levels within 4,096 units on each axis, a minimum collider thickness of 0.25 units, and conditions of at most 12 levels and 64 nodes.
- **Dimension** follows from the spaces, the physics modes and the camera (E9). Blocks never mention it.
- **Goals.** A recipe with no rule that can claim `win` or `lose` is a sandbox and must set `meta.goal: "none"`; a recipe with such a rule must not (rules.md section 11, O19). A rule that claims only `end` closes the round and doesn't count.
- **Quiz answers.** A `choose` Control and a choice node in a Graph may carry `graded: true` (ui-and-brand.md section 2.3; in the simulation projection, read only by validation). The plan step sets it on a choice it reads as a quiz, and no op from the model may clear it, since no `touches` scope reaches the field (rules.md section 10.3 and releases-and-turns.md section 2.3, proposed there). Every graded choice, marked or found by the event graph, has an answer source recorded with the version, outside the recipe so a checker verdict never changes `simHash`: `answerSources: { choice: Ref<"control"> | Ref<"node">, source: "bank" | "computed" | "checked" | "fiction", bank?: { bank, item }, generator?: { id, params }, checker?: { model, verdict } }[]`. A graded choice with no source, or a checker that disagreed, fails validation.

**Layout provenance** is stored ([things-and-players.md](spec/things-and-players.md) section 8),
replacing the old rule that it wasn't:

```ts
interface Space {
    id: Id;
    kind: SpaceKind;                     // tiles, free, path, heightfield, lanes, rooms, board, planet (kernel-contracts.md 2.6)
    cell?: number;                       // tiles only: cell size in units, default 1 (kernel-contracts.md 1.1)
    layout?: {
        generator: Ref<"generator"> | Ref<"pack">;  // "gen:garden-yard", or "pack:<id>" for a world pack
        version: string;                 // the generator build; for a pack space, the pack's PackSimHash
        seed: number;                    // the layout seed, fixed per version; in a pack space, start spawns only
        params: GeneratorParams;         // the generator's registry parameters; {} for a pack space
    };
    resolved: ResolvedSpace;             // walls, cells, scenery, anchors; for a pack space, a reference
    overrides?: LayoutOverride[];        // kid drags, keyed by resolved element id
}
```

- Both `layout` and `resolved` are in the simulation projection. The model never writes `resolved`, and may leave `version` out: the schema fills `version` with the current generator build and `resolved` with its output when it applies the op, so every stored space has both (things-and-players.md 8.1).
- A `set` on `layout.generator`, `layout.seed` or any of `layout.params` re-runs the generator in the same op and replaces `resolved`, then checks every `Ref<"anchor">` in the recipe against the new output. A dangling anchor fails that op (things-and-players.md 8.2, 8.5).
- Generators and world packs declare their anchors (`open-ground`, `seat-starts`), so spawners and `start` placements refer to anchors that exist.
- The layout seed fixes the layout. The round seed, recorded on the tape, drives random streams and spawners that run during play, which pick positions with seeded queries inside the simulation (things-and-players.md 8.3, 8.4).
- **Proposed (pending Naib)** in things-and-players.md section 8.3 and its open decision 18: start spawns (`at: "start"`) are resolved at op time against the layout seed and stored in the spawner's schema-written `placed` list, rather than resolved in the simulation, so the kid sees the same starting apples every round and can drag them (a `set` on an entry's `at`). Every re-resolution of the space re-places them, keeping dragged entries where they're still valid.
- **Proposed (pending Naib)** in things-and-players.md section 8.2 and its open decision 16: re-resolution uses the current generator build and updates `layout.version`, and old generator builds aren't kept.
- A pack space's `resolved` is a reference, `{ pack: PackSimHash, space: Id }`, and its `layout.version` must equal `pins.worldPack.sim` (world-packs.md 3.1, 3.3). Its `generator` and `version` follow `pins.worldPack` and aren't set directly, `params` is `{}`, and `seed` places only its start spawns (things-and-players.md 8.1, proposed there).
- **Proposed (pending Naib)** in things-and-players.md section 12, open decision 15: `pins.generators` is dropped, since each layout carries its own version.

Looks that can hold generated art gain an `ArtSlot` (art-pipeline.md 3.2): `{ request, state: "pending" | "ready" | "failed" | "recalled", image? }`, marked `#[look]`. The library look stays present and draws until the image is ready.

### 3.2 Paths and ops

A path is a JSON array. A string segment names a field; `{ "id": "..." }` selects the element
of a keyed collection, or the element equal to that value in a value set. There are no numeric
indices. Every field is reachable this way, including nested elements whose ids the schema
generated, and an opaque value is reached as one field and replaced whole (things-and-players.md
7.1, 7.5, 7.6).

```ts
type Path = (string | { id: string })[];

// Stored ops: these are what versions hold.
type Op =
    | { op: "set"; path: Path; value: Value }          // any field, including an absent optional one;
                                                         // on `rank`, value { after: { id } | null } moves the element
    | { op: "add"; path: Path; value: Keyed; after?: { id: string } | null }  // last by default
    | { op: "remove"; path: Path }                     // path ends at { id }
    | { op: "module"; id: ModuleId; source: string }   // add or replace module source by stable id (C10)

// Model-only: resolved by the schema before validation. Never stored.
type PlaceOp = { op: "place"; thing: Ref<"thing">; count: number; where: SpawnWhere };
type RenameOp = { op: "rename"; kind: RefKind; from: string; to: string };
```

- `place` resolves into an `add` of a start spawner (`at: "start"`) for that template, whose positions are placed at op time against the space's stored `resolved` anchors with the layout seed and stored in the spawner's `placed` list, with no generator run (things-and-players.md 8.3, Proposed (pending Naib) there). `rename` resolves into the `set` ops that rewrite every `Ref` to that id (things-and-players.md 7.4, proposed there).
- There is no `move` op and no whole-collection reorder: `after` on `add` and the position form of `set` on `rank` cover both.
- Knobs and card actions resolve through the catalogue to `set` ops on the client. Undo moves the version pointer; there are no inverse ops.
- Every turn's ops become one version. Versions carry an `origin`: `turn`, `edit` (the versions API), `art`, and, proposed in their specs, `tuning` and `pack`, each with its own oracle rule (art-pipeline.md 7.1).

Example, "make the goose slower and put four more apples in the garden", against the goose game
of things-and-players.md section 9.1:

```json
[
    { "op": "set", "path": ["things", { "id": "goose" }, "body", "speed"], "value": 3 },
    { "op": "place", "thing": "apple", "count": 4, "where": { "anchor": "open-ground", "pick": "even" } }
]
```

The speed is in units per second, at a catalogue stop. Changing one number inside a rule's
action uses the generated action id:

```json
{ "op": "set", "path": ["rules", { "id": "pick" }, "do", { "id": "change-stat" }, "by"], "value": 2 }
```

### 3.3 Canonical form and hashes

| Hash | Over | Algorithm | Used for |
|---|---|---|---|
| `simHash` | RFC 8785 (JCS) bytes of the sim projection: everything not marked `#[look]` in `schema`. That includes ids and ranks, `meta.goal`, `players`, layout provenance and `resolved`, `pins.worldPack.sim`, the Control blocks with their interaction state, and the camera rig fields (kind, target, turn and alignment settings; kernel-contracts.md 5.2) | BLAKE3-256 with domain tag `wishbox/sim/1` | Review cache, planner tapes, bot results, fixes, certificates |
| `lookHash` | JCS bytes of the look projection: `meta.title`, `look`, the View's framing, `hud`, `overlays` (placement and pictures), `panels` with their `when` and the `end` card with its `stars` conditions (ui-and-brand.md 2.3, 2.4), each thing's `look` with its `ArtSlot`, `text` and `pins.worldPack.hash` | BLAKE3-256 with tag `wishbox/look/1` | Look and text checks |
| `versionHash` | `BLAKE3(simHash ‖ lookHash)` | | Storage identity, confirmation |
| State hash | The state stream of spec/abi-v1.md 9.2, which is also the snapshot body: every slot to the high-water mark with generations, sim columns in fixed order (including each instance's owner, template index and spawn key), the free list, queued movement commands and pushes, the contact pairs that make `touch` fire once, mode state, stat rows per owner, machine states, schedule cursors, slot contents and graph rows per owner, `selected` per seat on interactions, `becomes` previous values, each seat's state, controller, latched Pad and stored rig, outcomes, RNG counters, module state blocks in rank order, and the late module-delivery queue | xxh3-64 per step for divergence (`hash64`); BLAKE3-256 at the end of a certificate replay (`hash256`); both with domain tag `wishbox/state/1` under the rule `H(tag, m) = HASH(u8 len(tag) ‖ utf8(tag) ‖ m)`, which every `wishbox/...` tag in this table uses (abi-v1.md 9.1) | Determinism matrix, golden traces, certificates, live resyncs |
| `tape_hash` | The canonical bytes of a Tape v1 (3.4) | BLAKE3-256 with tag `wishbox/tape/1` | `route_tape_hash` in the look review key; certificates |
| `PackSimHash`, `PackLookHash`, `PackHash` | A world pack's `sim.bin`, its look files, and its manifest | BLAKE3-256 with tags `wishbox/pack-sim/1`, `wishbox/pack-look/1`, `wishbox/pack/1` | Pins, fetch by hash, look-only rebuilds (world-packs.md 3.2) |

So a kid moving the camera closer is a look edit, and changing a follow camera to first person
is a simulation edit. A look-only pack rebuild keeps `simHash`; a pack rebuild that changes
collision, anchors or start points changes it. The JCS implementation in `schema` has its own
number formatter (ECMAScript shortest round trip) and ships the RFC test vectors. −0, NaN and
non-finite numbers are rejected before canonicalisation.

Review keys:

```
sim_review_key  = (simHash, review_build_hash, compiler_build_hash, api_major, review_config_hash)
look_review_key = (lookHash, simHash, route_tape_hash, render_build_hash, check_versions, viewports, tier)
review_config   = { seed_set, work_unit_budget, bot_profile_version, verdict_policy_version }
```

The art cache key, which names the provider, model and style pack, is in art-pipeline.md
section 10.

### 3.4 The engine ABI

`sim.wasm` and `review.wasm` export a hand-written numeric ABI (no wasm-bindgen in the
simulation module). ABI v1 has seats from the start (kernel-contracts.md section 4.2) and a
second buffer for a world pack's sim part (world-packs.md section 3.4). The byte layouts of
`Status`, `StepResult`, `ReviewStatus`, the frame list, the query kinds, the `hash_groups`
order and snapshot versioning are in [spec/abi-v1.md](spec/abi-v1.md):

```rust
fn abi_version() -> u32                                  // 1
fn regions_ptr() -> u32                                  // the region table: every region's id, pointer and capacity,
                                                         // the build id and abi_minor (abi-v1.md 3.2)
fn prepare(in_bytes: u32, io_bytes: u32, review_bytes: u32, flags: u32) -> u32
                                                         // before load: creates `io` for the recipe and pack, reserves
                                                         // the review region, and asks for the snapshot window
fn load(bin_ptr: u32, len: u32, pack_ptr: u32, pack_len: u32, seed: u64) -> Status
                                                         // sizes the arena, including seat pads and rigs;
                                                         // pack_len is 0 when no pack is pinned; nothing grows after this
fn seat_capacity() -> u32                                // seats this recipe declares, 1 to SEATS_MAX (8)
fn pads_ptr() -> u32                                     // seat_capacity Pads of 16 bytes, seat 0 first
fn seat_event(seat: u32, kind: u32, arg: u32) -> Status  // join (arg: 0 pad, 1 cpu), leave (arg: reason) or
                                                         // choice (ui-and-brand.md 2.5); applied at the next Input phase
fn step(n: u32) -> StepResult                            // stops on fault or outcome; outcomes name the player or team
fn frame_ptr() -> u32                                    // frame list, each seat's camera rig, the widget section
fn snapshot_len() -> u32; fn snapshot_into(ptr: u32) -> Status; fn restore_from(ptr: u32, len: u32) -> Status
fn hash64() -> u64; fn hash_groups(out_ptr: u32) -> Status
fn hash256(out_ptr: u32) -> Status                       // BLAKE3-256 of the state stream: certificates, a tape's
                                                         // final_hash, live clients' final hash
fn query(kind: u32, args_ptr: u32, out_ptr: u32) -> Status   // hit test, bounds, region of ops, motion preview
                                                         // (by physics mode, ui-and-brand.md 3.2), summary, ray
fn trace(tape_ptr: u32, len: u32, out_ptr: u32) -> Status    // per-step hashes for any Tape v1, multi-seat included
// review.wasm only
fn review_begin(cfg_ptr: u32) -> Status; fn review_poll(units: u32) -> ReviewStatus; fn review_out_ptr() -> u32
```

- `pad_ptr()` is gone. Each seat's Pad v1 (A9) carries its own layout id, so seats in one game can use different control schemes; layout 0 is "no input", which an empty seat and a `cpu` seat read. Pointer fields are i32 in 1/256 of a world unit (kernel-contracts.md 1.5).
- The Input phase latches every seat in seat order: its queued join or leave, then its queued choices in arrival order (the `choice` kind, adopted 2026-12-25, ui-and-brand.md 2.5), then its Pad, as kernel-contracts.md 4.2 and rules.md 4.1 have it. Recipe seat `p1` is ABI seat 0.
- `load` fails with `pack-missing`, `pack-unexpected` or `pack-space-missing` when the pack buffer and the recipe disagree, and with `pack-invalid` when its range check finds a record outside the format's caps (world-packs.md 3.4). `schema.wasm` checks the pack bytes against `pins.worldPack.sim` before `sim.wasm` sees them.
- The frame data's widget section (ui-and-brand.md 2.4) is output only and never hashed.
- The host stages the binary recipe and the pack's `sim.bin` in the `io` region that `prepare` creates, then calls `load`. `io` is never freed, since WebAssembly memory can't shrink. The presentation ring has no export of its own: the host finds it, and every other region, through `regions_ptr()` (abi-v1.md 3 and 4).

**Tapes** are Tape v1 (kernel-contracts.md 4.4): a header (`WBTP`, `tape_version`,
`abi_version`, `sim_hash`, `seed`, `seat_capacity`, `steps`), one stream per seat of join and
leave events and Pad records, and an optional end (`final_hash`, outcome). A single-player tape
is a tape with one stream. Replay rejects a tape whose `sim_hash` doesn't match the loaded
recipe; only the probe runner and Lumen's in-game ablation re-stamp a header
(modules-and-blocks.md 6.2).

The live layer's `Session` object runs the same `sim.wasm` in workerd (live-play.md 6), and
clients roll back with `snapshot_into` and `restore_from`. Nothing in the ABI is specific to the
network.

`render.wasm` and `schema.wasm` use wasm-bindgen, since they aren't size-critical in the same
way and they pass structured data. All `unsafe` lives in `crates/engine/src/abi.rs`.

### 3.5 Mechanic modules

The model writes a module in a strict TypeScript subset, type-checked with `tsc` against the
generated `wishbox-mechanics.d.ts` for the game's API major. `packages/mechanics` compiles it
to bytecode; `crates/script` verifies the bytecode at load and interprets it. A module has two
parts: its **source**, stored once by content hash, and its **entry** in the recipe's `modules`
collection, which is plain recipe data ([modules-and-blocks.md](spec/modules-and-blocks.md)
section 2):

```ts
interface ModuleEntry {
    id: ModuleId;               // mod: namespace (C10); Ref<"module">
    rank: Rank;                 // module pass order and random stream key
    source: SourceHash;         // canonical source, with its API major
    on: OwnerKind;              // { kind: "thing", thing } | { kind: "tag", tag } | { kind: "game" }
    params: ParamValue[];       // { id, value }, one per param the source declares
    bind: Binding[];            // { id, ...target }, one per need the source declares
    probes: Probe[];            // recipe data, run on the current game (modules-and-blocks.md 6)
}
```

The worked example is the goose's lie-in-wait module: its source in modules-and-blocks.md
section 8.2 and the ops that add its entry in section 8.3. Section 9 there shows a module that
uses stats, slots and events together.

| Part | Rule |
|---|---|
| Header | Every header field is a literal: `name`, `about`, `attach: "instance" \| "game"`, `params`, `needs`, `state`, `reads`, `inputs`, `moves`, `random`, `says`. `about`, param labels and `says` strings are extracted into the recipe's `text` table as `VisibleText` and checked like any other. Source never names a recipe id |
| Types | `number` (f64 compute, f32 store), `int` (i32, saturating), `bool`, string-literal enums (compiled to integers), `Vec3`, `Entity` (opaque handle), `list.T(capacity)`, records of these. No runtime strings |
| State | Declared with capacities; laid out in the module's fixed block in the arena; overflow is a fault |
| Control flow | `if`, `for`, `for of`, `while`, `break`, `continue`, `return`, local functions (recursion depth capped at 16), arrow functions only as direct arguments to list and query helpers |
| Not in the subset | Classes, `try`, `async`, generators, spread of unknown shapes, `any`, `@ts-*` directives, double assertions, module-level `let`, imports other than the API |
| Arithmetic | Totalised as in eng 5.3; `ctx.math` is `libm`; `**` only with integer literal exponents |
| Needs and bindings | `needs` replaces `writes`. Each need names a kind (stat, slot, machine, event, thing, selector, tags, anchor) and an access; the entry's `bind` maps it to a block id through a `Ref` field, with a scope selector for writes. The validator joins them into an access table per block id, which the event graph, Lumen and the lints read. A call outside its scope faults. A scope that can include a player's hero or a gate turns negative claims off (modules-and-blocks.md 3) |
| Same semantics as actions | Each API call that equals a vocabulary action (`change-stat`, `move-stat`, `put-in-slot`, `set-state`, `emit`, `spawn`, `remove`) behaves exactly as the action does: the same clamping, conservation, events, tombstone rules and work-unit cost, charged to the module's fuel |
| Kernel reads | `reads` lists kernel fields with a scope: `position`, `velocity`, `facing`, `contacts`, `grid`, `input`. There is no position write |
| Movement | Commands only: `impulse`, `channel`, `override`, `towards`, `teleport`, `tween`, `moveCells`, on `self` or on what a selector need with `move` access returns. Applied at the start of Movement with collision |
| Input | `inputs` lists pad actions the module handles; `moves` are open-loop macros in the tape grammar (modules-and-blocks.md 7) that Lumen adds to its search |
| Randomness | `random` lists named streams; draws are keyed by the entry's rank and the stream name. A module with `random` can't call reward APIs from input handlers |
| Text on screen | `ctx.say(self.text.key, vars?)` only; vars are numbers or entity display names |
| Handlers | `onInput`, `onStep`, `onSteer`, `onContact`, `onEvent`, each called at most once per step with the module's live attached instances in spawn key order (modules-and-blocks.md 4.1). `onSteer` is read-only and lets a module be a behaviour entry. **Proposed (pending Naib)** there: `onLate` is dropped |
| Rules and modules | No rule action calls a module. A rule emits an event the module binds, and `onEvent` handles it in one module pass inside the Rules phase, between the cascade and the `becomes` wave. A module never runs a rule and can't claim `win` or `lose`; it emits an event a rule handles (modules-and-blocks.md 4.2, 4.4) |
| Fuel | Each opcode has a fixed cost; list helpers and kernel calls charge by work with a per-call cap; per-module per-step budget in `budgets.toml`. Overrun is a terminal fault |
| Probes | Data on the entry, with `Ref` fields: a restricted `setup`, a tape in the macro grammar, and an `expect` condition. Each runs on the current game on seeds 1 to 4, once with the module and once with its entry removed, and passes when `expect` holds with the module and fails without it (modules-and-blocks.md 6, proposed there). Lumen adds property probes and mutation adequacy |
| Storage | Source is canonicalised (comments stripped, fixed printer) and stored in `modules` with its API major. Bytecode is a cache keyed by (source hash, compiler build) and never accepted from a client |

The API registry lives in `crates/script` (names, argument types, costs, capabilities, and the
vocabulary action each call equals). Codegen writes the `.d.ts` and the compiler's API table
from it, so the compiler and the verifier can't disagree about what exists or what it costs.
The vocabulary registry is generated into the model's slices, the catalogue and the studio's
controls the same way, and adding an entry never adds a recipe field (engine-flexibility.md
section 12 item 2).

### 3.6 Lumen's verdict

```rust
pub struct Review {
    pub claim: Claim,
    pub checker: CheckerId,
    pub checker_version: u32,
    pub served_seeds: SeedSet,
    pub evidence: Evidence,          // tapes (Tape v1, one stream per seat), solution, cut
    pub findings: Vec<Finding>,      // NoTrap and the trap kinds, Tightness, Unfair*, Trivial, ModuleIdle, LookContrast, ...
    pub fixes: Vec<Fix>,
    pub coverage: Coverage,          // goals in the subset, providers matched, reasons for Sampled
}

pub enum Claim {
    Proved,                                          // a winning tape for every served seed
    Sampled { wins: u32, runs: u32, interval: Interval }, // server only (D14)
    Refuted { cut: Cut, reason: Reason },            // "needs 2.7 units, the cat jumps 2.3"; only inside the subset
    Unknown { reason: UnknownReason },               // Budget | TooComplex | NoChecker
    Fault { step: u32, kind: FaultKind },
    NoGoal,                                          // meta.goal "none": goal checks skipped (O19)
}
```

- Goals, sub-goals and traps are derived from the rules as D4 describes. `coverage`, the trap finding kinds (checked, searched, with a witness) and the fact kinds `exact`, `bound` and `hint` are defined in lumen-composed.md sections 5 to 7, proposed there; no claim may rest on a hint.
- Outside the checkable subset, Proved needs a winning tape on every served seed, Refuted isn't available, and an unwinnable search gives Unknown (lumen-composed.md section 6).
- In a game with several seats, claims are made per side, with the planner on that side's seats and the kid bot on the others (lumen-composed.md section 9).

Card copy below is Nova speaking, with Nova's name and art from `packages/brand` beside it
(ADR 019; ui-and-brand.md sections 3.3 and 6).

| Claim | Shareable | Card says |
|---|---|---|
| Proved | Yes | "I finished it" plus findings |
| Sampled, upper bound ≥ floor | Yes | "I won N of M runs" |
| Sampled, below floor or zero wins | No | "I hardly ever win this" |
| Refuted | No | The reason and the fixes |
| Unknown | No, until a kid's winning tape or the server's 10× retry lifts it | "I couldn't find a way yet" |
| Fault | No; the previous version stays current | "Something broke in this version" |
| NoGoal | Yes, when the look checks, the performance checks and the fuzz tapes pass (O19) | "A toy to play with, no goal to finish", with look and performance cards only (ui-and-brand.md 3.3) |

### 3.7 The turn pipeline

Said or typed input goes through `POST /turns`; everything else goes through the versions
API. The router picks one class per turn. The classes, their models, tools, starting budgets
and cost lines are in [releases-and-turns.md](spec/releases-and-turns.md) section 2.1:

| Class | Model | Tools |
|---|---|---|
| `new-game` version 1 | Haiku | none |
| `new-game` version 2 | Sonnet | `schema`, `catalog`, `example`, `spec.get`, `check`, `look`; `probe` when the draft has a module |
| `knob`, `content`, `explain` | Haiku | none |
| `structural` | Sonnet | `schema`, `catalog`, `example`, `spec.get`, `check`, `look` |
| `mechanic` | Sonnet | all seven, `probe` and `look` included |
| `difficulty` | none by default: a deterministic tuning search capped at 1.5 s, with the `knob` handler as the fallback | none |
| `out-of-scope` | none | none |

`probe` runs the probe runner of modules-and-blocks.md section 6 on the current draft; `look`
renders one still through the renderer's CPU backend and returns check results as text,
attaching the image only when a check fails, at most twice per turn (releases-and-turns.md
2.2). Content and knob classes keep zero tool calls and server-assembled context (F9). The
token and tool-call figures in releases-and-turns.md are starting caps, not measurements; the
blocks spike (P0-8) measures them.

A turn runs these steps in this order before commit:

| # | Step | What happens | Where | Fails to |
|---|---|---|---|---|
| 1 | Accept | Turn row `accepted`; idempotency by `(child_id, request_id, body_sha256)`; pending versions confirmed inline | Server, Postgres | 409 on a different body |
| 2 | Scrub | Deterministic: pattern lists (phone, address, email, school), a local name and address recogniser, franchise and celebrity list. Personal details are replaced by placeholders; raw text is never stored or sent | Server, under 10 ms | A refusal line for real people, with three made-up alternatives |
| 3 | Safety and route | In parallel on scrubbed text: the safety classifier (intent: unkind, unsafe) and the router (class, nouns). The templated acknowledgement streams when both pass | Haiku | Refusal or out-of-scope line |
| 4 | Model | The class's handler with server-assembled context (slice prefix, recipe index, selection, last review, last six turns summarised, remix strings inside a data block). Output: `{ ops, touches, art?, note?, cards, question?, needs? }`, and for `new-game` version 1 the intent and the chosen base; no line | Per the class table | Repair within the loop budget, then the fallback |
| 5 | Validate and place | Resolve `place` and `rename`; re-resolve layouts and check anchors; parse condition text into trees; schema and domains; `touches` inside the class scope (per block collection, releases-and-turns.md 2.3) and ops inside `touches`; caps; the event graph, rule cost admission and population analysis (rules.md 4.3, 9); the safety lints over blocks (rules.md 10); capability set; modules compiled and verified; every new `VisibleText` through the word lists; `ArtRequest` targets and kinds; stale-base revalidation | Server, `schema.wasm`, `packages/mechanics` | Repair, then the fallback |
| 6 | Lumen | `review.quick` on the new version, and module admission (probes, property probes, stress suite, cost model) for a version with new module code; unadmitted code never commits | Server engine pool | Repair (mechanics), or commit with the client review to follow (content) |
| 6a | Quiz answer check | Only when the version adds or changes a graded choice whose answer source is `checked` or `fiction` (rules.md 10.3). Runs at the same time as step 6: a model other than the one that wrote the question answers it unprompted and says whether the marked answer is the only correct one, or whether the question needs real-world knowledge; the verdict is recorded in `answerSources` (section 3.1, releases-and-turns.md 4) | Haiku, or Sonnet when Haiku wrote the question (proposed in releases-and-turns.md 4) | The fix search swaps in a bank item; otherwise one repair, then the question is dropped and named in the `dropped` list |
| 7 | Line and text check | Runs at the same time as step 6. The line writer turns the validated diff, with the server's `dropped` list, into Nova's line (D17); each sentence and each new `VisibleText` passes the word lists and the classifier. If step 6 refutes the version, the line is discarded and the repair loop runs | Haiku | A templated line describing the diff and naming what was dropped |
| 8 | Respond | Content stored by hash; art jobs written to the job table in the same transaction; one CAS to `ops_committed`; stream `ops`, expected hash, line, cards, question; `done` | Server, SSE | Cancel wins only before the CAS |

After commit, on the server pool and never blocking the commit (releases-and-turns.md section
4): the certificate; replay of the kid's winning tapes on this game against the new version
(at most the 20 most recent, proposed there), where a tape that stops winning is a regression
finding with an undo offer after the round; the tuning search over numbers the model chose in
this turn, applied as a `tuning` version at the next go (skipped for `difficulty`, whose capped
search is its handler); and art arrival through the image lane as an `art` version.

**A new game** arrives in two versions (releases-and-turns.md section 3). Version 1 is a golden
or preset base with the kid's cast, look and numbers, inside `first_playable`. Version 2 starts
as soon as the intent exists: Sonnet plans the needs against the ladder, builds with tools,
and the version goes through validation, module admission, the full server review and tuning,
then is stored as offered and offered at the end of the kid's current round. The kid plays
version 1 while it builds.

**The fallback** keeps the kid's must-haves (releases-and-turns.md section 6). Once the repair
budget is spent or an error signature repeats (F8), the loop drops failing nice-to-haves, steps
a failing must-have one rung down the ladder (proposed: with 20% of the budget held back for
it), commits without that must-have if the rest stands, or commits nothing. The server computes
the `dropped` list, and the line has to name every item on it.

One loop owner holds a per-class budget (tokens, tool calls, wall clock). For `new-game`,
versions 1 and 2 have separate loop owners and budgets, both charged to the `new_game` line.

**Latency** is added up from step estimates in releases-and-turns.md section 5. The sums are
estimates, not measurements, and a summed p95 is a heuristic rather than a bound:

| Path | Estimated p50 / p95 (ms) | Line |
|---|---|---|
| Content edit | 2,080 / 4,780 | `chat_edit = [2500, 6000]`, which covers `knob`, `content`, `difficulty` and `explain` |
| Knob edit | 1,680 / 3,980 | `chat_edit` |
| Difficulty, search reaches the band | 1,880 / 4,080 | `chat_edit` |
| Difficulty, search misses and the `knob` handler runs | 3,180 / 5,480 | `chat_edit`; above the line's p50 |
| Explain, to the end of Nova's line | 1,750 / 3,930 | `chat_edit` (**Decided (Naib, 2026-12-29, ADR 018):** measured from `input.final` to the end of Nova's line, releases-and-turns.md section 5.5) |
| Structural edit | 6,950 / 19,580 | **Decided (Naib, 2026-12-29, ADR 018):** `structural_edit = [7000, 20000]` |
| New game, version 1 | 2,730 / 6,780 | `first_playable = [4000, 8000]` |
| New game, version 2 | 28,730 / 98,880 | **Decided (Naib, 2026-12-29, ADR 018):** `full_build_offered = [30000, 100000]` |
| Mechanic | not summed | `mechanic_offered = [15000, 45000]` stays until measured |

The difficulty fallback fits `chat_edit` at p95 but not at p50, so the line's p50 holds only if the capped search reaches the band on most `difficulty` turns. How often it does is to measure in the slice, and if the fallback is common the 1.5 s cap comes down before the line changes (releases-and-turns.md section 5.5).

Every line stays a target until the slice and the nightly live run replace it with measured
p50 and p95 per step, with the device and workload named.

### 3.8 Budget lines the specs add

The lines the specs add (latency for structural edits and full builds, art arrival, deadlines
and cost, the art kinds, the OCR lines, rollback, rule caps, the block fuel budget, pack and
rollback memory, and the live Worker bundle) are in `budgets.toml` in section 6.8, each with
the spec section it comes from. Every one is a target or a planning figure from its spec, not
a measurement, and most are proposed there. The one exception is the `[render3d.tier1]` to
`[render3d.tier3]` and `[pack]` sections: they stay in world-packs.md section 7.3 as starting
values, WPK-3 measures them on the resource profiles of section 6.10, and they join `budgets.toml` once
those measurements and the family devices' runs agree. Only their `pack_sim` memory row is in `budgets.toml` now. The work-unit cost table for
atoms shares its unit with module fuel (rules.md 9.1). The `[rules]` section name is this
plan's choice.

---

## 4. Phase 0

Phase 0 turns the decisions into a compiling contract and tests the three riskiest claims:
that a model can turn open-ended kid prompts into valid, finishable block recipes (P0-8,
plan-review H6), that our own bytecode can carry model-written mechanics (P0-4), and that the
same bytes give the same hashes on every target (P0-5). Estimate: 4 weeks, with P0-8 running
alongside P0-4.

### 4.1 Units

| Unit | Builds | Exit criteria |
|---|---|---|
| P0-1 Decision records | The ADRs in section 4.2, in `.docs/adr/`, each written from this plan and the spec it names. P0-1 counts as done when the engine ADRs (001 to 005, 010, 011, 019) are merged; each other ADR gates only its own lane (section 7.6) | Each merged with the founder's approval; no ADR contradicts this plan or a spec without changing it in the same PR; every Proposed (pending Naib) item in this plan and the specs is either settled in an ADR or listed in the ADR as still open with its default |
| P0-2 Repo and toolchain | Workspace, `rust-toolchain.toml` (one pinned nightly), the Rust configs at the root (`.cargo/config.toml`, `rustfmt.toml`, `clippy.toml`, `deny.toml`, `supply-chain/`), pnpm, Turborepo, the TypeScript configs in `packages/config`, `tools/guard` with `exceptions.toml`, `.githooks/pre-commit`, CI in `.github/workflows/` with all tiers wired (most jobs trivially green), CODEOWNERS, `CLAUDE.md`, `budgets.toml` (section 6.8), `known-failures.toml`, `infra/compose.yaml` on the O16 block; the native host targets (x86-64 and aarch64, Linux and macOS runners) in the toolchain and in CI beside `wasm32-unknown-unknown` (D1 as amended, console-release.md section 6 item 1) | `pnpm install && pnpm check` green from a clean clone; the native host library builds on both architectures in CI; the guard rejects a planted `#[allow`, `eslint-disable`, `@ts-ignore`, `any`, `HashMap` and `f32::sin`; codegen drift check fails on a hand edit |
| P0-3 Skeleton | Every crate and package with its entry file and public interface (monorepo.md), and the smallest real implementation behind each: load a recipe with one thing template, one stat and one rule, step, hash, snapshot and restore; the ABI v1 shape with `seat_capacity`, `pads_ptr` and `seat_event` (section 3.4), written once as the `engine` crate's Rust API with a thin C ABI over it (`engine/native.rs`), and the wasm exports in `abi.rs` as a shim over the same functions (console-release.md section 6 item 1); render a rectangle through `render.wasm`; `review.wasm` returns a trivial Proved for a one-step `win` rule; `apps/server` runs `review.wasm` in a worker thread; `apps/web` (Solid) shows the stage; `@wishbox/engine`'s TypeScript interface frozen | One end-to-end test drives web, server, worker and wasm and back with no mocks; `cargo public-api` and `api-extractor` snapshots committed, including the C header generated for the native host; the skeleton recipe gives equal hashes through the native host and `sim.wasm`; no `RefCell`, `Rc<` or `dyn` in `sim` and `lumen` |
| P0-4 Mechanics spike | The subset compiler (TS AST to bytecode), the Rust verifier and interpreter for the subset in 3.5, a hand-written slice of the API including the block needs of modules-and-blocks.md section 3; three ported mechanics (ice slide, owl sleep-chase-bored, tower support) and five new ones written by the model from the `.d.ts` and the three examples (conveyor, magnet, tower shooting the nearest foe, pet that gets hungry, door after a switch sequence) | (a) Per-step hashes equal on Node, Chromium, Firefox and WebKit over 10,000-step tapes for all eight, and on workerd too if Naib adopts monorepo.md decision 6 (Proposed, pending Naib); until then modules on workerd are first gated at P0-5; (b) fuel counts identical on every target; (c) the hostile corpus all rejected or faulted; (d) review of Lantern Peaks with one trivial module on the hero costs at most 1.5× the work of the same review without it (target); (e) model pass rate on the five new mechanics, k = 3 samples each: at least 60% first try and 85% within two repairs (target); (f) interpreter and verifier add at most 40 KB gzipped to `sim.wasm` (target) |
| P0-5 Determinism matrix | The `trace` export for Tape v1, runners for the native host library on x86-64 and aarch64 (D1 as amended), Node, Playwright browsers and workerd (live-play.md section 6.3), `tools/webview-harness` iOS app on the shared simulator (by UDID) and Android emulator app, the `libm` bit tables move to HAR-6, which runs them on every target (decided 2026-12-27) | The P0-3 recipe gives equal per-step hashes on all seven targets and on the native host on both architectures, including a two-seat tape; 100,000-step sessions equal; reproducible build check (two clean builds, same bytes) |
| P0-6 Sizes and budgets | Measure each of the four wasm builds with realistic dependencies, with every pilot physics mode in `sim.wasm` and both the 2D batcher and `toon3d` in `render.wasm` (D9); the live Worker bundle with the carried engine builds; first-load bytes and time to first frame on the throttled profile | `budgets.toml` size ceilings set to measurement plus 10%; the size gate runs per commit; a written answer to whether one simulation build carries 2D and 3D within budget, or a separate 3D build is needed (D9) |
| P0-7 Founder actions | Claim the port block; engage counsel; start eval dataset drafting and label the P0-8 open prompts (O14); run prototype sessions with own kids on the family devices (section 6.10) and classify requests (eng 13.3); ask Google in writing whether Nano Banana 3 may be used in a service directed at children, ask OpenAI about the consent and zero-retention conditions for gpt-image-2.6 flare, and have counsel start the list of providers whose terms R1 needs (O28) | Recorded in `.docs/plan-status.json` |
| P0-8 Blocks spike | releases-and-turns.md section 7: the block schema as TypeScript types with a registry stub, 20 demo prompts and about 50 open prompts, the version 1 and version 2 pipelines, a throwaway validator and a throwaway block interpreter over the prototype cores; the twenty demo games hand-written as block recipes inside the spike, which serve as the base index, the `example` pool (demo prompts scored leave-one-out) and the input to a throwaway effect-graph and potential pass, so the cost of Lumen's static pass per version has a first figure (lumen-composed.md section 10). No trap-seeking bot; its cost is first measured in LUM-5. Throwaway code, except the prompt set, with the demo recipes kept as drafts for CON-8. Estimate about three weeks, alongside P0-4 (releases-and-turns.md section 7.3) | The eight measurements of releases-and-turns.md section 7.2 on about 420 runs, the eighth being the static pass's time per demo recipe, written into the Phase 0 report with the machine and network named; the targets of section 7.3 (proposed there) met, or a written decision on a miss under the rule in 7.3; live spend within the cap (US$150, proposed there) |
| P0-9 Lumen cost spike | A throwaway planner and trap search over the prototype's reach graph, run on the Lantern Peaks base and one `char3d` heightfield case (engine-readiness-2026-12-25.md section 2, item 4), under `spikes/P0-9/`, with a report | Search time and memory per version measured on the tier 3 resource profile (section 6.10), stated against `client_verdict_tier2` and `work_units` in `budgets.toml`; the G0 report says whether the client-side proof search (ADR 011) fits, and if not, what LUM-3 and LUM-5 must change |

**Dependencies and lanes (decided 2026-12-25).** The workflow reads these; it doesn't infer them.

| Unit | Depends on | Lane | Kind |
|---|---|---|---|
| P0-1 | none | DOC | outside the workflow (the ADRs) |
| P0-2 | P0-1 | OPS | build |
| P0-3 | P0-2 | SIM | build. It scaffolds every crate, package and app path in the tree, beyond SIM's own paths; each lane owns its paths after P0-3 |
| P0-4 | P0-3 | MEC | build. The compiler, verifier and interpreter are kept in `packages/mechanics` and `crates/script`; only its kernel is throwaway, under `spikes/P0-4/` (ADR 005) |
| P0-5 | P0-3, P0-4 | HAR | build. It runs P0-4's eight modules on every target, workerd included |
| P0-6 | P0-3 | HAR | build. It measures the builds as they stand and folds in P0-4's interpreter size when that lands |
| P0-7 | none | PIL | founder. Naib records `P0-7` when its actions are done. No devices are bought: tiers 2 and 3 are measured on HAR-7's resource profiles and real-device runs use the family devices (section 6.10, decided 2026-12-27) |
| P0-8 | P0-2 | CON | spike, under `spikes/P0-8/` |
| P0-9 | P0-3 | LUM | spike, under `spikes/P0-9/` |

A spike's `spikes/<unit>/` folder belongs to that unit's lane. G0 needs eight of the nine units. P0-7 can finish late: G0's report then names its actions still open, and every measurement in it comes from a resource profile (section 6.10). A unit whose dependency reads P0 waits on every Phase 0 unit but P0-7, so M1 starts while P0-7's actions are still open (decided 2026-12-29).

### 4.2 The Phase 0 ADRs

P0-1 writes these. The numbering replaces the 2026-12-22 list, in which 009 was a pilot
vocabulary of templates and goal names and 010 was persisted 3D seams; both are gone (D20,
D22, E9).

| ADR | Records | Source |
|---|---|---|
| 001 | Plan of record and document authority (O18, O20) | This plan |
| 002 | Recipe v1: the eleven blocks and the top-level sections, templates and instances, stat owners, ids, ranks, domains, selectors, paths and ops, layout provenance, as compiling Rust types | D20, engine-flexibility.md 12 item 1, things-and-players.md, section 3.1 and 3.2 |
| 003 | The vocabulary registry and the `pilot` allowlist: entry shape (parameters, domains, quantity tags, cost, `effects`, Lumen facts), what makes an entry ready, and the family gate; amended 2026-12-25 with a gamepad binding per Pad layout, a stick cursor spec per pointer scheme and `pad_playable` | D20, D21, O7, console-release.md 6 item 4, engine-flexibility.md 12 items 2 and 5, lumen-composed.md 3.3, ui-and-brand.md 4.2 |
| 004 | Rule semantics: condition trees and the text grammar, order, waves and the depth cap, tombstones, outcome claims and ties, cost and population | rules.md, plan-review H2 |
| 005 | Mechanics bytecode, the subset, and modules in blocks (entries, needs, the module pass, probes), amended 2026-12-25 with the capability boundary as a tested invariant | D3, section 3.5, modules-and-blocks.md, console-release.md 6 item 10 |
| 006 | The server runs the same wasm | D1 |
| 007 | Durable work on the job table | D2 |
| 008 | Hosting, observability and auth on the O1 to O3 defaults | O1 to O3 |
| 009 | The live layer's hosting on Cloudflare beside AWS, and what it receives (the hosting ADR), including confirming the Workers limits and whether one Worker carries every engine build | D23, live-play.md sections 6.1, 6.2 and 8 (8.5 lists the sections), engine-flexibility.md 13 open item 1 |
| 010 | One platform for 2D and 3D: the world unit, the eleven kernel modes, the mode contract, in-house `rigid` and `rope`, Rapier deferred, one simulation build, the camera kinds | D9, D13, D22, engine-flexibility.md 12 items 3 and 4, kernel-contracts.md sections 1 to 3 |
| 011 | Seats, ABI v1, Tape v1 and cameras (O10), amended 2026-12-25 with the native host library | D23, D1, engine-flexibility.md 12 item 8, kernel-contracts.md sections 4 and 5, console-release.md 6 item 1 |
| 012 | Renderer instance model, with every in-game widget drawn in Rust and a hidden DOM mirror for accessibility (decided 2026-12-26) | D10, ui-and-brand.md section 2 |
| 013 | Solid for every UI | D5 |
| 014 | The image lane and its providers | D15, D24, engine-flexibility.md 12 item 7, art-pipeline.md |
| 015 | World packs: format, pins, hashes and collision | D25, world-packs.md |
| 016 | Lumen over composed rules: the effect graph, the checkable subset, providers by pattern, the parity criterion, games with no goal | D4, O19, O22, engine-flexibility.md 12 item 6, lumen-composed.md |
| 017 | Releases R0, R1 and R2, the age band, and what each release gates (decided 2026-12-29) | releases-and-turns.md section 1, plan-review H10 |
| 018 | Turn classes, the `new-game` path, the scopes, the before and after commit split, the fallback, and the latency lines (decided 2026-12-29) | releases-and-turns.md sections 2 to 6, plan-review H7 |
| 019 | Naming and brand: Wishbox, Nova as the one kid-facing helper, `wishbox` in identifiers | D26, ui-and-brand.md section 6 |
| 020 | The calendar re-baseline and the R0 cuts | O21, O24, section 5.3, plan-review H12 |
| 021 | Code principles and the guard, and the thin client rule (decided 2026-12-25, console-release.md section 6 item 9): business rules stay on the server, ops and hashes stay in `schema`, and `@wishbox/client` holds only session state, so a native shell re-implements little. An embedded interpreter without a JIT (QuickJS or Hermes) is recorded as an escape hatch for a native shell, subject to platform policy | D8, console-release.md 6 |
| 022 | Test strategy and model handling, including the open-ended eval from P0-8's prompt set | D6, engine-flexibility.md 12 item 9, releases-and-turns.md 7.1 |

Every item of engine-flexibility.md section 12 maps to an ADR: item 1 to 002, item 2 to 003,
items 3 and 4 to 010, item 5 to 003, item 6 to 016, item 7 to 014, item 8 to 009 and 011,
item 9 to 022, item 10 (rule semantics) to 004, item 11 (kernel contracts) to 010 and 011,
item 12 (modules) to 005, item 13 (turns and releases) to 017 and 018, item 14 (Lumen) to 016,
and item 15 (world packs, widgets and naming) to 015, 012 and 019. The rename itself is decided (Naib, 2026-12-25: Wishbox in code and formats, before anything freezes), and
so is Nova as the one kid-facing helper, so ADR 019 records both; hash domain tags and the tape magic freeze with the formats (ui-and-brand.md section
6).

### 4.3 Misses and the G0 gate

**If the spike misses.** (a), (b) or (c) failing is a design bug to fix inside Phase 0. If (d)
misses, the interpreter gets a superinstruction pass and the planner memoisation moves into
Phase 0; if it still misses, the founder chooses between a smaller module budget and a later
compile-to-wasm path with the eng 5.7 sandbox rules. If (e) misses, the API and the examples
change before the language does. A P0-8 miss follows releases-and-turns.md section 7.3: the
schema, the index and the examples change first, and if version 2's validity on the open set
is below 50%, Naib chooses between more presets, a stronger reinterpretation rung, or smaller
family waves.

**G0 gate.** All P0 exit criteria met, the engine ADRs merged (001 to 005, 010, 011, 019; the
others gate their own lanes, section 7.6), a written Phase 0 report with
measured numbers naming device and workload (P0-4, P0-5, P0-6 and P0-8), and the founder's
approval recorded in `.docs/plan-status.json`. The report also records how many unit-days of
work Phase 0 completed per working day. It's a first reading for O25 and doesn't change the
calendar; the re-plan at G1 uses M1's figure (section 5.3.7).

**What a P0-8 miss does to the calendar.** If version 2 misses its open-set target and Naib
chooses smaller family waves, wave 1 shrinks to the families whose prompts passed, and the
others move to wave 2. That shortens M3 a little and lengthens M4. If Naib chooses more
presets instead, CON-1 and CON-7 grow by about a day per preset (estimate), on the M1 and M3
lanes. Either way, ADR 020 is amended at G0 rather than at G1.

---

## 5. Work breakdown and calendar

### 5.1 Lanes

Paths follow the tree Naib approved on 2026-12-25 (monorepo.md, "Layout"). A lane owns its
files even where they sit in another lane's crate: the table names those files.

| Lane | Owns | Code |
|---|---|---|
| DOC Decisions and docs | The ADRs (P0-1), the specs, this plan, the layout, the plan status; written in drafting sessions Naib reviews, outside the workflow | `.docs/adr`, `.docs/spec`, `.docs/build-plan.md`, `.docs/monorepo.md`, `.docs/plan-status.json` |
| SCH Schema | Recipe, ops, hashes, migrations, codegen, index, the vocabulary registry, rule analysis, visible text, the shared frame layout | `crates/schema` except `layout.rs`, `packages/spec` |
| SIM Simulation | Maths, world, step, the eleven physics modes, the block runtime, seats, tapes, the frame writer, the state hash, ABI, the native host library | `crates/sim`, `crates/engine` except `live.rs`, `packages/engine` |
| MEC Mechanics | Bytecode, verifier, interpreter, compiler, probes, admission, module library | `crates/script`, `probes.rs` and `admit.rs` in `crates/lumen`, `packages/mechanics` |
| LUM Lumen | Effect graph, checkable subset, fact providers, planner, search, bot, findings, fixes, certificates, look checks | `crates/lumen` except `probes.rs` and `admit.rs`, `look.rs` in `crates/render` |
| REN Render and art | Renderer instance, the 2D batcher and `toon3d`, the decorative HUD, glyphs drawn in Rust, finishes, parts kit geometry, the sound-asset table, camera kinds, diff animation, CPU backend | `crates/render` except `look.rs` (`glyphs.rs` included), `crates/art`, `catalog/fonts/` and `catalog/sounds/` |
| DAT Data and server | Postgres, RLS, protocol, versions, jobs, auth, consent, email, encryption, signing | `packages/db`, `packages/protocol`, `apps/server` |
| TRN Turns and agents | Turn state machine, scrubber, router, the turn classes and their handlers, layout generators, line writer, after-commit jobs, cost, speech | `packages/agents`, `apps/server`, `layout.rs` in `crates/schema` |
| IMG Image lane | Provider adapters, safety gates, post-processing, asset store, arrival, art cost, style packs (art-pipeline.md section 14) | `packages/images`, which owns the whole lane; the `jobs` role of `apps/server` only calls it (monorepo.md) |
| LIV Live play | Friendships across families, ghost runs, the Cloudflare Worker and objects, client rollback as the `LiveClient` in Rust, live operations (live-play.md section 10) | `apps/live` (created by LIV-3), `live.rs` in `crates/engine`, `packages/client`, `packages/db` (monorepo.md, live-play.md) |
| WPK World packs and background builds | The pack format end to end (manifest, `sim.bin`, per-tier look parts), the loader, build-time validation, `wbx pack`, the pack store, the hand-made library packs, and later the job runner, builder harness, sandbox and reviewer (world-packs.md, background-builds.md) | `pack.rs` in `crates/schema`, `crates/sim` and `crates/render`; `crates/cli`; the pack store in the `jobs` role of `apps/server` until `apps/packs` exists; `apps/packs` and `infra/sandbox` (created by WPK-4 and WPK-5) |
| APP Apps and UI | Solid component library, in-game overlays, headless client, builder, cards, grown-up dashboard, admin, site | `packages/ui`, `packages/overlays`, `packages/brand`, `packages/client`, `apps/web`, `apps/admin`, `apps/site` |
| HAR Harness | Simulation harness, model plumbing, fault proxy, shrinker, e2e flows, determinism runners, budget gates, fuzz, eval runner | `harness/` (`harness/sessions`, was `harness/sim`), `fuzz/`, `evals/`, `tools/webview-harness` |
| OPS Infra | Local stack, deploy, CI, observability, analytics, flags, backups, runbooks | `infra/`, `.github/workflows/`, `tools/guard` |
| CON Content and evals | Registry entries, presets and golden bases, worlds, parts art, text tables, the question bank, corpus, family acceptance scripts, eval datasets | `catalog/`, `harness/corpus`, `harness/flows/families`, `evals/datasets`, `.docs/acceptance` |
| PIL Pilot | Sharing end to end, moderation, deletion end to end, red team, device lab, staging soak | Across apps; `tools/device-lab` (created by PIL-4) |

The image lane was called ART until 2026-12-25 and was renamed IMG so it can't be confused with
`crates/art`, which the REN lane owns. Its units are IMG-1 to IMG-11 here and in
build-workflow.js and in art-pipeline.md section 14.

HAR is always built by different agents from the lanes whose behaviour it checks, and its
oracles are written from this plan and the ADRs, not from the implementation.

### 5.2 Units

Estimates are working days for one founder with agents (estimate), except the IMG lane, which
art-pipeline.md section 14 gives in weeks. "Accept" is what the unit's reviewer agent checks in
addition to the standard done criteria in 7.3. Units marked "new" were added on 2026-12-24;
the rest were rewritten where the 2026-12-24 decisions changed them.

**M1: Schema, core, data foundations and the slice. Gate G1 "the engine runs the two slice
bases (the goose's top-down collect game and Lantern Peaks), a typed sentence becomes a
playable game, and the first family playtest has run on it" (PIL-7, decided 2026-12-28).**

| Unit | Builds | Depends | Days | Accept |
|---|---|---|---|---|
| SCH-1 | Recipe types (section 3.1): the eleven blocks and the top-level sections, templates with `count`, stat owner kinds, ids and ranks with the rank allocator, domains with quantity tags, selectors, condition trees and their text grammar (rules.md section 2), `VisibleText`, explicit discriminants, layout provenance (`layout`, `resolved`, `overrides`), the tile space `cell` field, a start spawner's `placed` positions, `pins.worldPack` | P0 | 8 | Corpus recipes round-trip; the schema rejects a `dims` field; condition trees round-trip through text, and every example in rules.md section 2.2 parses to the tree shown; a rename leaves the per-step state hash (`hash64()`) of a replayed tape unchanged and changes `simHash`, as things-and-players.md section 7.6 step 6 expects; Ember Hill (engine-flexibility.md Appendix A) and walkthrough-goose.md's `goose-solo-draft` and `goose-solo` parse into the stored types and round-trip; A7, E2 and E9 tests green; the quantity tags and their plausible ranges in units are the table in kernel-contracts.md 1.6, every range spans less than a factor of 48, and a numeric stop with no tag fails to type-check. Compiling them as CI fixtures needs the registry entries SCH-9 adds, so that check is SCH-10's; the Slots and Graph shapes, `Thing.slots` as `SlotsOverride[]`, the graph-backed `choose` and the panel's `graph` field type as spec/slots-and-graphs.md section 11 says, and its rename cases S14 and R11 pass. The half of S14 and R11 that checks `hash64()` on a replayed tape is SIM-6b's (decided 2026-12-31) |
| SCH-2a | Whole-document validation, caps, the `pilot` allowlist, capability sets: the part of SCH-2 that SCH-4 needs (O29) | SCH-1 | 3 | E8 test |
| SCH-2b | Paths and ops (`set`, `add` with `after`, `remove`, `module`; the model-only `place` and `rename`), apply, layout re-resolution with the anchor check (things-and-players.md 8.2, 8.5) (O29) | SCH-2a | 3 | Hostile ids and `__proto__` rejected; fuzzed ops never yield an invalid recipe; every field is reachable by a path (things-and-players.md 7.6); a dangling anchor fails its op; the slice goldens replay to the same per-step hashes as before this unit, or Naib approves a re-record; atoms this unit builds stay "not ready yet" in SCH-9's readiness data until it merges |
| SCH-3 | JCS, projections, `simHash`, `lookHash`, `versionHash`, `tape_hash`, the pack hashes, review key types | SCH-1 | 3 | RFC 8785 vectors pass; look-only ops never change `simHash` (E3); a look-only pack rebuild keeps `simHash`; D13 key test |
| SCH-4 | Binary recipe layout for `sim.wasm`, with the pack buffer | SCH-2a, SCH-3 | 3 | Binary decode fuzz clean; binary and JSON paths give equal hashes |
| SCH-5 | Migration chain and catalogue aliasing and tombstones | SCH-2b | 2 | One vector per step; tombstoned id loads through its alias |
| SCH-6 | `wbx codegen`: TS types, JSON Schemas per output and tool, mechanics `.d.ts`, compiler API table, model slices per turn class (including `new-game` and the art capability, F2) | SCH-2b, SCH-9 | 4 | Each JSON Schema accepted by the structured-output validator; slice identifiers resolve (E5); drift check |
| SCH-7 | Recipe index for model context; knob catalogue mapping | SCH-2b | 2 | Index of each wave 1 golden base under the token target in `budgets.toml`, set from P0-8 |
| SCH-8 | `VisibleText` collector and word-list check (`schema/text.rs`) | SCH-1 | 2 | E11 property test |
| SCH-9 (new) | Vocabulary registry (ADR 003): the entry shape (parameters, domains, quantity tags, work-unit cost, `effects`, Lumen facts, labels, `skill` on event kinds), the atoms the twenty demos need, including those M10 lists as missing, the registry entries of `gen:garden-yard`, `gen:open-field` and `gen:rooms` with their declared anchors (things-and-players.md 8.5; for `gen:rooms`, one room per space with an `entry` anchor in each, engine-flexibility.md 5.4 and spec/slots-and-graphs.md 5.6) ahead of their implementations in TRN-5, readiness and the allowlist; codegen of the registry into slices, the catalogue and the studio's controls; controller semantics (console-release.md section 6 item 4, ADR 003 as amended): a gamepad binding on every Pad layout entry, a stick cursor spec on every pointer scheme, and `pad_playable` recorded by validation per game | SCH-1 | 6 (5, plus 1 for controller semantics, estimate) | Every entry carries every field; adding an entry changes no schema type (engine-flexibility.md section 12 item 2); an entry outside the allowlist fails with "not ready yet"; kernel-contracts.md 1.6 item 4 in CI: every numeric stop in the registry carries a quantity tag and lies inside its tag's plausible range in units, so a stop left in pixels (a reach of 150, a radius of 18) fails; a Pad layout with no gamepad binding or a pointer scheme with no stick cursor spec fails the registry build; `pad_playable` is true for every wave 1 demo recipe and false for a fixture whose overlay can't be reached by the navigation actions |
| SCH-10 (new) | Rule analysis at validation: the event graph's cycle and depth checks (module nodes and their cross-step paths included), rule cost admission, the population analysis, the safety lints over blocks: no reward behind random input, the text caps per band and the quiz answer checks (rules.md 4.3, 9, 10.1 to 10.3); the CI fixtures. The text caps and quiz checks were already in its scope as rules.md section 10, and this row names them. The checks live in `schema/analysis.rs`, since they can't call `sim` | SCH-2b, SCH-9 | 5 | The cycle, multiplier, `becomes` baseline and lint tests rules.md section 13 lists; a slot machine built from blocks is rejected (M9); a recipe over a band's words per string, on screen or per recipe fails with the counts; a graded choice with no answer source fails, and so does one whose checker disagreed; Ember Hill (engine-flexibility.md Appendix A, once the registry entries in its precondition list exist), `goose-solo-draft` and `goose-solo` compile as CI fixtures. The generators arrive in TRN-5, so each fixture carries a stored `resolved` under layout `version: "0"`, written from the prototype's level data in units (the way CON-1 writes Lantern Peaks), and the anchor check runs against it and the SCH-9 entry's declared anchors |
| SIM-1 | `math.rs` (`libm`) and keyed RNG with rank stream keys | P0 | 3 | A2 and A3 tests on every target |
| SIM-2 | World arena, templates and instances with spawn keys, stat rows per owner, spawn defaults, high-water snapshots, state hash and group hashes, counting allocator; the state hash in `sim/state_hash.rs` | SIM-1, SCH-4 | 5 | B4, B12, core#32 tests; A6 |
| SIM-3 | Step and phases, the `(phase, priority, rank)` order, events in waves inside a step under the depth cap, tombstones, outcome claims resolved after the cascade, terminal faults (rules.md sections 4 and 5); a camera rig per seat, with yaw and pitch stepped and hashed for camera-relative seats and the canonical viewport (kernel-contracts.md section 5, O10); a phase in `sim::Fault`, which fills TraceOut's `fault_phase` (abi-v1.md 11.6; from P0-5, decided 2026-12-27) | SIM-2 | 6 | B1, B2 tests; the wave and tombstone tests of rules.md section 4.3 and 5; the simulation half of kernel-contracts.md 5.6 (A10); fault injection harness green |
| SIM-4a | Kinematic and character modes the slice uses: `none`, `plat2d` (with `plane2d` as a setting) and `free2d`; swept boxes, static one-way, minimum thickness and substeps in units (kernel-contracts.md 1.4). The mode list is read from CON-1's merged bases, so if CON-1 writes Lantern Peaks' snowmen as `path`, `path` moves into this unit (O29) | SIM-3, CON-1 | 4 | C1 property harness, 10,000 recipes, over these modes; B6 test; a static one-way test; kernel-contracts.md 1.6 tests for these modes |
| SIM-4b | The rest of the kinematic modes: `grid` with cell claims, `path`, kinematic push and crush (O29) | SIM-4a | 2.5 | B7 tests, whose one-way test rides a `path` lift; the C1 property harness rerun with all five modes; kernel-contracts.md 1.6 tests for `grid` and `path`; the slice goldens replay to the same per-step hashes as before this unit, or Naib approves a re-record; atoms this unit builds stay "not ready yet" in SCH-9's readiness data until it merges |
| SIM-5a | The mode contract (kernel-contracts.md section 2) for the SIM-4a modes: one static layer per space, the fixed mode order, kinematic proxies, the pair table, the mode and space table checked at load (a mode not built yet is rejected as "not ready yet"), one space per entity; snapshot and hash hooks; spatial queries in `sim` (O29) | SIM-4a | 5 | B8 tests; kernel-contracts.md 2.9 tests over the SIM-4a modes: random pairs of modes, the fixed order, same-mode pairs (`plat2d` standing on `plat2d`, four `free2d` bodies), shapes, snapshot and restore, and the load checks; the look-only check of kernel-contracts.md 1.6 item 3 (E9): 32 and 64 px per unit leave `simHash` and every per-step state hash unchanged |
| SIM-5b | `char3d` on a heightfield; the stick cursor's pointer writes checked against each pointer scheme's control plane (console-release.md section 6 item 4) (O29) | SIM-5a, SIM-4b, SIM-7 | 4 | kernel-contracts.md 2.9 tests extended to `grid`, `path` and `char3d`; the kernel half of kernel-contracts.md 1.6 (E9): for the top-down goose pair (item 1) and the side-view `plat2d` and `char3d` lane pair (item 2), positions on a scripted tape and speeds within 1%, and the jump apex and longest reachable gap from SIM-7's motion-preview query within 2%. The Lumen half is LUM-14's. For every pointer scheme, a scripted stick tape through the registry's cursor spec writes pointer values inside the control's plane and the space's bounds, and the tape it records is byte-identical to one written by taps at the same positions; the slice goldens replay to the same per-step hashes as before this unit, or Naib approves a re-record; atoms this unit builds stay "not ready yet" in SCH-9's readiness data until it merges |
| SIM-6a | The block runtime the slice uses: stats per owner with `perSecond`, rules with every pilot action atom outside Slots and Graphs, States, Schedules on `time`, Spawners with seeded queries (things-and-players.md 8.4), the behaviours as atoms that the two slice bases, `goose-solo` and the slice's preset index use (at least `patrol` by period, `wander`, `seek`, `flee` and `chase`), and the Control blocks' interaction state for the control schemes those bases use (O29) | SIM-5a, SCH-9, CON-1, SCH-10 | 6 | One corpus case per atom this unit builds; D7 period test; a full anchor raises `spawn-blocked`; the goose game fixture (`goose-solo`) runs as written, from its stored `resolved` (SCH-10); both CON-1 slice bases run as fixtures, a check SIM-6 didn't have before the split |
| SIM-6b | The rest of the block runtime: Slots, Graphs, the `beat` and `turn` clocks, the rest of the behaviour allowlist, and the Control blocks' `selected` per seat and pointer schemes (O29) | SIM-6a, SIM-5b, SCH-10 | 5 | One corpus case per remaining allowlisted atom; the Ember Hill fixture runs as written, from its stored `resolved` (SCH-10); the Slots and Graph cases of spec/slots-and-graphs.md section 12 (S1 to S17, R1 to R14) give the results it predicts, including the replay half of the rename cases S14 and R11 (`hash64()` unchanged on a replayed tape); the slice goldens replay to the same per-step hashes as before this unit, or Naib approves a re-record; atoms this unit builds stay "not ready yet" in SCH-9's readiness data until it merges |
| SIM-7 | Tape v1 with a stream per seat, Pad v1 per seat, seat join and leave and `choice` (ui-and-brand.md section 2.5), queries (hit test, bounds, region of ops, a motion preview that dispatches to the thing's physics mode (the `plat2d` jump arc, a vehicle's turning circle, a ballistic throw arc; ui-and-brand.md 3.2), semantic summary, ray), spawn keys as the drawing key of B11 | SIM-3, SIM-4a | 4 | A9 tests; kernel-contracts.md 4.7 tests; one-seat and two-seat tapes replay to the same hashes on every target |
| SIM-8 | Check the Lantern Peaks base that CON-1 writes against the frozen prototype oracle, converting the oracle's pixels at 48 px per unit as E10 says, fixing the base where they disagree, and port Reef Rush to a block recipe the same way. The slice doesn't wait for this unit (see TRN-11) | SIM-6a, SIM-7, CON-1 | 4 | E10 agreement on recorded tapes; Rust traces committed as golden; oracle deleted |
| SIM-9a | `engine` crate: four builds, ABI v1 with seats and the pack buffer (every frozen export), `trace`; `packages/engine` loader, `EnginePool` by pin; one entry file per build in `engine/src/` (`sim.rs`, `review.rs`, `render.rs`, `schema.rs`); an export that loads verified module bytecode with its bound needs, with its status codes (moved from P0-4 and P0-5, decided 2026-12-27) (O29) | SIM-7 | 4 | Determinism matrix per commit green, workerd included; size gate green, with `sim.wasm` and first load worked back down from the M0 re-baseline (P0-4's measurement plus 10%) toward P0-6's lines of 45,065 and 400,866 bytes, or a new line the founder approves |
| SIM-9b | The native host library in `engine/native.rs` (console-release.md section 6 item 1): the Rust API (`Game`, `Reviewer`, the frame hand-off and the presentation ring) with a thin C ABI and a generated C header, the wasm exports as a shim over the same functions, built per commit for x86-64 and aarch64 and never on the verdict path (D1 as amended) (O29) | SIM-9a | 3 | The determinism matrix per commit includes the native host on both architectures; the golden tapes give equal per-step hashes through the native host and `sim.wasm` (oracle O11); the C ABI's public snapshot committed; the slice goldens replay to the same per-step hashes as before this unit, or Naib approves a re-record; atoms this unit builds stay "not ready yet" in SCH-9's readiness data until it merges |
| DAT-1 | Drizzle schema (eng 9.1), RLS on every family table, `withFamily`, expand and contract migrations | P0 | 4 | Introspection test (live-play.md section 3.2): every family table has the single-family policy, `play_cards` alone has the extra friend-read policy, and every link table is on a named list with the two-family policy and no child-content columns; reads from another family return nothing from every family table except `play_cards` rows under an active friendship, and link tables return only rows naming the current family |
| DAT-2 | `@wishbox/protocol`: envelopes, events, errors, validators | SCH-6 | 2 | Contract tests at L3 |
| DAT-3 | Versions API: confirmation through `schema.wasm`, pointer CAS, version `origin`, offline batches, 426 for old pins | DAT-1, SCH-3 | 4 | CAS under concurrent writers; offline chain of five uploads in order |
| REN-1 | `render.wasm` instance per page, frame data protocol with the widget section, WebGL2 backend, buffers sized at creation; renderer hygiene (console-release.md section 6 item 8): no GL types outside `webgl2.rs`, pipelines written against the small backend trait, shaders from one source or few enough to rewrite per backend, and the wgpu or own-WebGL2 choice (O12) recorded knowing console backends are private ports either way | SIM-7 | 6 (5, plus 1 for renderer hygiene, estimate) | B10, B11 tests; an import check fails if a GL type appears in pipeline code |
| REN-2 | `art` crate: parts kit geometry, ink finish, look tokens, finish palettes, contrast maths; audio as data (console-release.md section 6 item 6): each cue kind maps to an entry in a sound-asset table in a portable format, look data holds no Web Audio graphs, and any synthesis runs in Rust and outputs PCM | REN-1 | 6 (5, plus 1 for the sound-asset table, estimate) | Starter characters draw; contrast functions have golden values; every cue kind in the registry resolves to a sound-asset entry, and a look carrying a Web Audio graph fails validation |
| HAR-1 | Simulation harness driver, lockstep mode, oracles O1 to O5 at engine level, seeds and replay | P0 | 6 | Plants a known bug from the corpus and finds and replays it |
| HAR-2 | Model plumbing: cassette recorder and strict replayer, live client with budget, fault-injection stand-in | DAT-2 | 4 | Cassette miss fails with a re-record message; stand-in limited to the fault tier by an import rule |
| HAR-6 | Determinism runners at full tiers (6.7), and the P0-4 spike's eight modules on a corpus recipe that declares the blocks they need, run on every target, with the `libm` bit tables (A3) run through a module on every target (both moved from P0-5, decided 2026-12-27) | SIM-9b, SIM-6a | 3 | Nightly matrix green on seven targets, with the workerd canary; the eight modules give equal per-step hashes on every target over 10,000 steps without a fault; the `libm` extreme-argument tables give equal bits on every target, with A3 back in the invariant registry |
| HAR-10 (new) | The validation loop (section 6.10): `pnpm validate --tier <quick|pre-commit|commit|nightly|weekly|release>` (with `--changed` to limit `quick` to the suites of what a branch touched), one entry point that runs every suite registered in `harness/suites.toml` for that tier against the real stack from `infra/compose.yaml`; the e2e framework in `harness/flows` (Playwright, no route interception, fixtures that start the stack and seed data) and its first flows at engine level (a recipe from the corpus is loaded, played with a recorded tape to a win in `sim.wasm` and the native host, and reviewed, through `@wishbox/engine` exactly as the app will call it); the CI jobs and the pre-commit hook call this command and nothing else | P0 | 4 | `pnpm validate --tier commit` runs locally and in CI with the same result; a planted failure in any registered suite fails it; adding a suite is one entry in `suites.toml`; the engine-level flows pass on the P0-3 skeleton |
| HAR-11 (new) | Agent tracing (section 6.11): the trace and span schema in `@wishbox/protocol`; spans from the model transport's three backends (D27) and from every tool call; storage in Postgres and object storage under the turn's retention and deletion rules; prompt templates in `packages/agents/prompts/` with a content hash on every span; `wbx trace <turn>` printing the tree, writing a static HTML view and converting a trace to a cassette | HAR-2 | 4 | A turn on cassettes yields a complete trace; that trace converted to a cassette replays to the same recipe hash; the deletion oracle covers traces |
| HAR-12 (new) | Eval runner core (section 6.11): suites replayed on cassettes in the commit tier and a stratified live sample nightly under `eval_run_cap`; scoring from traces as well as outputs; Claude and Codex judges with calibration against the founder's labels; comparison with the last approved baseline and a dated report; seed suites of about 50 drafted, founder-approved items each for routing and `new-game` version 1 | HAR-11 | 4 | A planted routing regression fails the commit tier; the report names models, prompt hashes, backend and `review_config_hash`, and gives judge agreement and κ |
| OPS-1 | Local stack: Postgres 18, object storage, Mailpit, fault proxy, `wrangler dev` for `apps/live` | P0 | 2 | `pnpm dev` brings it up on the O16 ports |
| OPS-7 (new) | Guard hardening: the findings in `.docs/guard-gaps.md`, highest first, each with a planted test, and the guard's mutation score rerun on its final code | P0-2 | 3 | Every High and Medium item in guard-gaps.md has a planted test that the guard rejects; the Low items are fixed or recorded as accepted; Stryker on `tools/guard/src` meets `mutation_changed` |
| CON-1 | Catalogue v1: registry entries for the allowlist with stops and quantity tags, presets as block bundles, the golden bases for `new-game` version 1 (the slice's two first, with Lantern Peaks written as a block recipe from the prototype's level data converted at 48 px per unit and rounded to the catalogue's stops (kernel-contracts.md 1.4), independently of SIM-8), knob catalogue entries, as data in `catalog/` at the repo root | SCH-9 | 5 | Every stop valid, tagged and inside its tag's plausible range (kernel-contracts.md 1.6 item 4, SCH-9's check); periods on the grid (D7); every preset copies into an empty recipe with fresh ids and ranks and validates; no preset name appears in schema or Lumen code |
| CON-5 | Corpus: the slice bases, one case per verdict row and per finding, broken recipes, the four prototype defects, the cases of lumen-composed.md section 11.2 | SIM-6b | 4 | Expected verdicts reviewed by the founder |
| TRN-11 (new) | The thin slice (releases-and-turns.md section 8): a typed sentence in `apps/web`, `POST /turns` with the turn row and SSE, the scrubber's pattern lists, safety and the router on Haiku, the `new-game` version 1 path over two golden bases (the goose's top-down collect game and Lantern Peaks), play with a recorded tape, one `content` or `knob` edit with tape replay after commit, and step 5 of the slice: each base is served only on the seeds where a recorded winning tape replays to a win, and on each of them a null tape must not win. Those are harness checks over SIM-6a, not Lumen claims, since every LUM unit is in M2; the stage shows "still checking" for everything else (D14). It builds the first parts of TRN-1, TRN-2, TRN-3 and TRN-8, which extend this code rather than replace it. The server and web parts start once SCH-2b, DAT-2, DAT-3 and CON-1 land; only the last part, about 5 days (estimate), waits for SIM-6a and SIM-9a. The workflow runs TRN-11 as three units, the first two split by O29: TRN-11a1 (8 days: the prompt box, `POST /turns`, the turn row, SSE, the scrubber's pattern lists, and the version 1 build, which copies the base, inserts presets, applies ops, validates in `schema.wasm` and commits), TRN-11a2 (5 days: safety and the router on Haiku, the intent call with its 3.5 s deadline, cassettes and spans, after HAR-11, which sets the prompt layout) and TRN-11b (the last part, 5 days: running the bases in `sim.wasm`, the tapes, the served seeds and the null-tape check). The days are estimates. Later units that depend on TRN-11 depend on TRN-11b. The slice plays CON-1's Lantern Peaks base, not SIM-8's checked one: it tests the turn path, and the oracle check doesn't change that path. If SIM-8 changes the base, the slice's cassettes are re-recorded. Making the slice wait for SIM-8 instead would lengthen M1's critical path from 55 to 59 days (section 5.3.4) | SCH-2b, DAT-2, DAT-3 and CON-1 (TRN-11a1); HAR-11 (TRN-11a2); SIM-6a, SIM-9a and HAR-12 for the last part (TRN-11b) | 18 | TRN-11a1: the version 1 build passes an end-to-end test on the word-matching path that ADR 018 defines for a deadline miss. TRN-11a2: a typed sentence goes through safety, the router and the intent call to a committed version 1, on cassettes per commit and live nightly; the slice goldens replay to the same per-step hashes as before this unit, or Naib approves a re-record; atoms this unit builds stay "not ready yet" in SCH-9's readiness data until it merges. TRN-11b: the slice's e2e test, which plays the game, passes on cassettes per commit and live nightly; each step in releases-and-turns.md 5.1 and 5.3 has a first measured p50 and p95 on a named device and workload, in the G1 report; the served seeds of each base and its null-tape result are in the G1 report |
| TRN-11c1 (new) | The family-test kit's session side (decided by Naib, 2026-12-28; split by O29), so everything the first family playtest captures is reusable: a `family` mode of the local stack that serves the slice to the family devices on the home network only, behind a code the grown-up enters, with no accounts; session recording in the final formats only, never ad hoc logs: the turn rows and turn events, every recipe and op as committed, plus a grown-up's note per session; sessions keyed by a random id and an age band, with no names, kept on the founder's machine; and `wbx sessions export`, which turns a session into candidate eval items (O14, section 6.11), each landing only through the founder's corpus approval (D18). The model calls are the slice's own; nothing else leaves the machine | TRN-11a2, HAR-12 | 2 | The eval-item export validates against the eval item format; a recorded session holds no name or free-text identity field |
| TRN-11c2 (new) | The family-test kit's play side (O29), so the first family playtest runs on the real slice: touch controls on the slice's stage for both bases' control schemes, in iPhone Safari, the foldable's Chrome folded and unfolded, and Chrome and Safari on the MacBooks; every play recorded as a Tape v1 with its engine build, device, browser and resource profile; tape cases for the determinism corpus added to `wbx sessions export`, under the same founder approval (D18) | TRN-11b, TRN-11c1 | 2 | The slice's e2e flow plays both bases by touch on the Playwright descriptors for the family devices (the foldable in both postures) and on the tier1-phone profile; a recorded session's tapes replay to the same final hash on every commit-tier determinism target; the tape-case export validates against the corpus case format; the slice goldens replay to the same per-step hashes as before this unit, or Naib approves a re-record; atoms this unit builds stay "not ready yet" in SCH-9's readiness data until it merges |
| PIL-7 (new) | The first family playtest (decided by Naib, 2026-12-28): Naib runs sessions with Naib's own kids on the family devices using TRN-11c2, then reviews the export and approves which eval items and tape cases join the corpus. A founder action: Naib records `PIL-7` in `.docs/plan-status.json` when it's done | TRN-11c2 | Not costed | The G1 report has the playtest's notes, the number of sessions, wishes and plays, what the kids asked for that the slice couldn't make, the turn times measured on each family device, and which exported items joined the corpus |

**M2: Mechanics, Lumen, render, modes, services. Gate G2 "Lumen and mechanics on real
games".**

| Unit | Builds | Depends | Days | Accept |
|---|---|---|---|---|
| MEC-1 | Bytecode, verifier, interpreter, exact fuel, state blocks, commands, needs and bindings with scopes, the module pass in the Rules phase, `say` keys, capability rules | P0-4, SIM-3 | 8 | C1 to C4, C8, B14 tests; modules-and-blocks.md section 4 tests |
| MEC-2 | API registry with costs, each call mapped to the vocabulary action it equals; codegen of `.d.ts` and compiler table; `inputs` and `moves`; the capability boundary as a tested invariant (console-release.md section 6 item 10, ADR 005 as amended): no API call reaches network, storage, platform services or UI outside the game surface | MEC-1, SCH-6 | 4 (3, plus 1 for the capability boundary test, estimate) | C9 load rules; oracle O12: a registry check fails CI if any API entry's effects name anything outside the game's own state, events, commands and checked text keys |
| MEC-3 | `packages/mechanics`: `tsc` check, subset rules, lowering, canonical printer, header extraction | MEC-2 | 6 | C6 escape corpus; E11 module fuzz; F4 canonicalisation |
| MEC-4 | Probes as recipe data run on the current game with and without the module, the tape macro grammar, Lumen property probes, mutation adequacy, in-game ablation, in `lumen/probes.rs` (they need Lumen, which sits above `script`) | MEC-3, LUM-1 | 4 | C12 fixture set; modules-and-blocks.md section 6 tests |
| MEC-5 | Admission: stress suite, cost model, re-check on count-changing ops, in `lumen/admit.rs` | MEC-4, LUM-5 | 4 | C5 tests; O7 |
| MEC-6 | Module library (retrieve and parameterise), `module` op semantics, API majors | MEC-3 | 3 | C10, C11 tests |
| LUM-1 | Verdict contract, card wording, served seeds, resumable `poll`; goal records derived from rules (lumen-composed.md 5.1), `coverage`, the trap finding kinds and `NoGoal` (O19) | SIM-6b | 4 | D16 mapping test; a sandbox maps to `NoGoal`; the rename and reorder case (G5) gives one goal record |
| LUM-2 | Over-approximation from each mode's declared velocity sources, the 2D modes and `char3d` first; under-approximation; cut | LUM-1 | 10 | O2 per commit; one case per velocity source |
| LUM-3 | Planner: state key with hidden-state hash, SIPP by period, snapshot pool, memoised macros, sub-goal macros, the reversed objective for trap search | LUM-2 | 9 | B5, D6, C7 benchmarks |
| LUM-4 | Generic engine-search checker and composite goals; the old `catch` checker is replaced by the `arrivals` provider of LUM-12 | LUM-3, LUM-11, MEC-1 | 6 | D2, D4, C9 tests |
| LUM-5 | Findings: no-trap with the supply trap, trap witness search, covered-trap check, wait limit, tightness, unfair and trivial per seat, fuzz tapes for faults | LUM-4 | 7 | D1, D9, D10, D15 tests; the goose supply trap (G1); the trap-seeking bot's time per version measured on the goose cases and on the wave 1 demo recipes once CON-8 has them, on a named device, as lumen-composed.md section 10's first figure for it |
| LUM-6 | Kid bot as a noisy policy with bot actions for `character` and the two wave 1 schemes, `choose` and `lanes` (O24); server-only sampled statistics and floor. `place`, `code`, `bag`, `steer` and `aim` follow in M4 with their waves | LUM-4 | 8 (16 with every scheme, lumen-composed.md section 10) | D5, D8 tests; a wave 1 acceptance game per scheme has nonzero bot wins |
| LUM-7 | Fix search per provider, the supply-trap fixes, precompute and full re-verify | LUM-5 | 7 | O6 |
| LUM-8 | Certificates, cross-build re-review, 10× server retry | LUM-3, DAT-4 | 3 | L1 corpus replay; D13; lumen#23 test |
| LUM-9 | Look and text checks on engine data: contrast, CVD, viewports, OCR and classifier hooks, in `render/look.rs`, since they need the CPU backend and `review.wasm` has no rendering | REN-6 | 4 | D11 corpus |
| LUM-10 (new) | Effect graph, `effects` on action atoms, module needs mapped into the graph | SCH-10, MEC-1 | 5 | lumen-composed.md section 3 tests |
| LUM-11 (new) | Subset classifier, goal normalisation, potential, static refutation and trap condition | LUM-10 | 6 | lumen-composed.md sections 4 and 5 tests |
| LUM-12 (new) | Provider framework (pattern matcher, preconditions, the three tests) and six providers: the five wave 1 providers, `arrivals` included, and `graph-ends` for wave 2 (section 5.3.3) | LUM-11, LUM-3 | 10 (framework and six providers; 16 for twelve) | A preset copied under another name matches the same providers; catch corpus through `arrivals` (D4) |
| LUM-14 (new) | Parity runs and diagnosis for the wave 1 demos | LUM-12, CON-8 | 5 (wave 1; 20 for all twenty) | The parity criterion of lumen-composed.md section 8.1 on each wave 1 demo; the Lumen half of kernel-contracts.md 1.6 (E9): the top-down goose pair and the side-view `plat2d` and `char3d` lane pair give the same Lumen facts within 1% (2% for jump apex and longest gap), the same claim class and the same bot outcome on seeds 1 to 8 |
| REN-3 | Text: glyphs drawn in Rust (console-release.md section 6 item 2): a `GlyphSource` trait in `render/glyphs.rs` with one bundled font set, rasterised in Rust into the glyph atlas, for in-game text and speech bubbles; a size check of the font and rasteriser against `render.wasm`'s `budgets.toml` line, and Canvas 2D kept as the web implementation of `GlyphSource` only if that check favours it | REN-1 | 7 (3, plus 4 for Rust glyphs and the size check, estimate) | Glyph runs traced to `VisibleText` sources (E11); the same text gives the same atlas bytes on every target; the size check's result and the choice it leads to are in the unit's report |
| REN-4 | Camera kinds of kernel-contracts.md section 5 (side view, `topDown`, `fixed`, `iso`, `orbit`, `rail`, `follow`, `chase`, `firstPerson`) as framing over the simulation's rigs; interpolation; frame loop in thirds of a microsecond; tiers | REN-1 | 5 | core#36 test; kernel-contracts.md 5.6 tests; 60 fps on the tier 2 profile |
| REN-5 | Diff animator, picking, anchors, stills into card canvases | REN-4 | 5 | Every op kind animates in a recorded test |
| REN-6 | CPU backend for deterministic server renders, with text drawn through the Rust `GlyphSource` (console-release.md section 6 item 2), since the server has no Canvas 2D | REN-2 | 5 (4, plus 1 for text through `GlyphSource`, estimate) | Pixel-hash goldens stable across runs, including goldens with text |
| REN-9 (new) | `toon3d` pipeline: meshes, the outline pass, lights, per-tier detail levels | REN-4 | 8 | A `char3d` heightfield game at 60 fps on the tier 2 profile; draw calls, triangles and mesh memory reported against the `[render3d]` lines (world-packs.md 7.3) |
| DAT-4 | Job runner and jobs: certify, full_build, share, report, delete, recall, art, tuning | DAT-3 | 5 | Concurrency and retry tests; idempotent steps |
| DAT-5 | Auth and sessions (O3), session to `app.family` mapping through the pooler; bearer tokens accepted alongside cookies, and the device-pairing sign-in reserved in the session model and the protocol (console-release.md section 6 item 7) | DAT-1 | 6 (5, plus 1 for bearer tokens and the pairing reservation, estimate) | Cross-family access attempts fail at L3, with a cookie and with a bearer token |
| DAT-8 | Per-family KMS keys, object storage scoping, deletion job | DAT-4 | 5 | Nightly deletion scan finds nothing; canaries gone |
| APP-1 | `packages/ui` and `packages/brand` in Solid: tokens, controls, card shell, accessible primitives; `packages/brand` is Wishbox only (ui-and-brand.md sections 5 and 8), with the Wishbox tokens, fonts and mark and Nova's name and art from ADR 019 | P0 | 8 (6 before the Wishbox design, estimate) | axe clean in the component playground |
| APP-2 | `@wishbox/client`: version store, offline queue, turn stream, undo, card data from the engine | DAT-2, SIM-9b | 6 | Drives the harness sessions headless |
| HAR-3 | Fault proxy and environment events; concurrent mode | HAR-1, DAT-3 | 4 | Finds a planted race and replays it |
| HAR-4 | Shrinker and repro files; committed repros replay per commit | HAR-1 | 4 | A planted failure shrinks to under 10 actions |
| HAR-7 | Budget gates: sizes, instruction counts, work units, throttled traces, and the resource profiles of section 6.10 with their calibration | SIM-9b | 5 | Each budget line has a test that reads it; every tier's lines run on its profiles in the nightly tier |
| HAR-8 | Fuzz targets: recipe JSON and binary, ops, condition text, bytecode verifier, module compiler, tapes, Pad | MEC-1 | 3 | One hour clean nightly |
| CON-2 | World library for the pilot | REN-2 | 5 | Every world passes contrast and CVD checks |
| CON-3 | Parts kit art for characters and props | REN-2 | 10 | Starter cast built from parts; founder approves the look |
| CON-8 (new) | Parity corpus (lumen-composed.md section 8): run each of the twenty demos' prototype checks on seeds 1 to 8 and record the baseline class under the mapping of section 8.2; write the wave 1 demos as block recipes, starting from P0-8's hand-written drafts and rewriting them against SCH-1's types, each with one broken variant whose hand check fails, with recorded tapes. Later demos follow their waves in M4 | SIM-6b, SCH-9 | 7 (2 for the baselines, 5 for the wave 1 demos; 15 more for the rest, estimate) | Every demo has a recorded baseline class per seed; each wave 1 recipe and broken variant validates and compiles as a CI fixture; the expected classes are reviewed by the founder |

The image lane's units (IMG-n here, ART-n there) are defined in art-pipeline.md section 14, which owns their contents,
dependencies and exit criteria. Its estimates are in weeks for one engineer with agents; the
calendar counts a week as 5 unit-days. Under the R0 cut, R0 images are backdrops and sprites
only, so IMG-4's texture seam work and IMG-9's style packs are needed in R0 only for the kinds
and finishes R0 uses. The estimates below aren't reduced for that; any saving goes to
contingency.

| Unit | Milestone | Weeks (art-pipeline.md, estimate) | R0 |
|---|---|---|---|
| IMG-1 Provider adapters, failover, telemetry | M2 | 3 | Yes |
| IMG-2 `ArtRequest` and `ArtSlot` in `schema`, art in the slices | M2 | 2 | Yes |
| IMG-4 Post-processing | M2 | 4 | Yes, backdrops and sprites |
| IMG-6 Asset store, cache key, dedupe | M2 | 2 | Yes |
| IMG-3 Safety gates, OCR | M3 | 4 | Yes |
| IMG-7 Arrival as a server look set | M3 | 4 | Yes |
| IMG-8 Art cost and ledger lines | M3 | 2 | Yes |
| IMG-9 Style packs on both providers | M3 | 5, plus founder labels | Yes, the finishes R0 uses |
| IMG-10a Daily review page and recall | M3 | 1 | Yes |
| IMG-11 Direct latency run and prices | M3 | 1 | Yes |
| IMG-5 Layer split | M4 | 3 | No |
| IMG-10b Sampling for R1, reports, moderation console | M4 | 2 | No |

The image lane also stores a KTX2 copy of each generated image (console-release.md section 6
item 7, decided 2026-12-25): IMG-4's post-processing encodes it and IMG-6's asset store keeps it
beside the original under the same cache key. That's under a day of work (estimate), inside
those units' week figures, so the table is unchanged. art-pipeline.md section 14 lists it too.

**M3: Turns, builder and accounts end to end. Gate G3 "a kid can make, change and play a
game".** G3 covers the wave 1 families (O24).

| Unit | Builds | Depends | Days | Accept |
|---|---|---|---|---|
| TRN-1 | Turn state machine, events table, SSE with LISTEN, idempotency, cancel, stale base, extending the slice; turn events defined in `@wishbox/protocol` apart from SSE, which becomes one transport for them (console-release.md section 6 item 7) | DAT-3, TRN-11 | 6 (5, plus 1 for transport-neutral turn events, estimate) | Eng 12.1 turn tests at L3; the turn tests decode the same events from SSE and from a second transport fixture |
| TRN-2 | Scrubber and franchise list; safety classifier on scrubbed text | TRN-1 | 4 | F1, F3 suites |
| TRN-3 | Router over the eight turn classes; templated acknowledgements | TRN-2 | 3 | Routing eval at its bar |
| TRN-4 | Context assembly with cached slices and data blocks; the class table of releases-and-turns.md section 2.1 (models, tools, starting budgets, cost lines) for `new-game` versions 1 and 2, `knob`, `content`, `structural`, `mechanic`, `difficulty`, `explain` and `out-of-scope`; the `touches` scopes per block collection of section 2.3; the handlers for `knob`, `content`, `structural`, `difficulty` (the capped tuning search, then `knob`), `explain` and `out-of-scope`; `probe` and `look` as model tools (section 2.2). The `new-game` handlers are TRN-8, and `mechanic` is TRN-6 | TRN-3, SCH-7 | 9 | F9 latency table; ops eval at its bar; for every class and collection, a stand-in handler that writes outside its scope is rejected at step 5; F2's art-class test |
| TRN-5 | Layout generators as registry entries with declared anchors (things-and-players.md 8.5), starting with those the slice bases and wave 1 families use; `place` resolution into start spawners; re-resolution with the anchor check and kid-drag overrides; seat start point sets; the generators are deterministic Rust in `schema/layout.rs`, not code in `packages/agents` | SIM-6b, LUM-2 | 6 | E4 tests; the anchor tests of things-and-players.md 8.5; the same layout seed gives the same `resolved` bytes on every target; `gen:garden-yard` and `gen:open-field` re-resolve the CI fixtures from their seeds, the fixtures move from `version: "0"` to the generator's output with their tapes re-recorded, and the SCH-10, SIM-6a and SIM-6b fixture tests pass again on it |
| TRN-6 | Mechanic handler: retrieve or write, compile, admit, one loop owner | TRN-4, MEC-5 | 5 | F8 test; flow 5 for ten walk-through requests |
| TRN-7 | Validation step, the line writer from the diff in parallel with Lumen, text check, transaction commit; the fallback order and the server's `dropped` list (releases-and-turns.md section 6); the after-commit jobs: certificate, tape replay of up to 20 winning tapes, `tuning` versions, art arrival (section 4 there) | TRN-4, DAT-4 | 7 | F6, F7, F10 tests; the must-have and nice-to-have tests of releases-and-turns.md section 6; replay and tuning never block a commit |
| TRN-8 | The `new-game` path (releases-and-turns.md section 3), extending the slice: version 1 from a golden or preset base with one Haiku intent call and no tools, the 3.5 s deadline and the base matched by words on a timeout; version 2 planned and built by Sonnet with tools, admitted, fully reviewed and tuned, stored as offered and offered at the end of the round; rebasing version 2 onto the kid's later edits | TRN-5, TRN-7, TRN-11, LUM-8 | 6 | Flow 1 with version 1 inside `first_playable` and version 2 inside `full_build_offered`; the timeout test; the rebase tests of section 3.2; a missing must-have is named from the `dropped` list; lang#38 rule |
| TRN-9 | Cost ledger, per-class allowances, model-free fallback when spent; re-prices `new_game` from P0-8 (O23) | TRN-1 | 3 | F5 heavy-day test; budget oracle |
| TRN-10 | Speech: provider spike (O6), push to talk, Nova's voice | TRN-7 | 5 | Latency inside "first words"; no audio stored |
| APP-3 | Home and builder shell, stage integration, selection | APP-1, APP-2, REN-5 | 6 | The wave 1 acceptance scripts (CON-7) run on the real stack |
| APP-4 | Studio cards as block-backed widgets with typed data contracts (ui-and-brand.md section 3) | APP-3, LUM-7 | 8 | Card numbers equal engine queries (oracle) |
| APP-5 | Play mode, run card, rule changes at the next go | APP-3 | 3 | Flow 6 |
| APP-6 | Grown-up dashboard: delete, export, budget, time limits, and approve shares within the family; the consent and cross-family parts join in M4 with DAT-6 | APP-1, DAT-5 | 6 | Grown-up flows in 6.3 that R0 uses |
| APP-9 (new) | In-game widgets drawn in Rust by the renderer from the frame's widget section, with hit-testing and focus in Rust and a visually hidden DOM mirror in `packages/overlays` for assistive technology (ADR 012, REN lane for the drawing), input returned as Pad or `choice` events (ui-and-brand.md section 2); complete widget data (console-release.md section 6 item 5): each overlay follows the frame's default focus, focus order and placement hint, and maps keys and gamepad buttons to the abstract navigation actions `move`, `confirm` and `back` (ui-and-brand.md 2.7, abi-v1.md 7.2) rather than reading DOM key names | APP-3, REN-1, REN-3 | 7 (5, plus 2 for focus, placement and navigation actions, estimate) | ui-and-brand.md section 7 widget tests; every interactive widget reachable by keyboard and screen reader, and by gamepad through the navigation actions alone |
| REN-7 | Stage accessibility: semantic events, live region, descriptions, and the DOM mirror of every widget (ADR 012) | REN-5, APP-9 | 3 | G5 test, extended as ui-and-brand.md section 7 says |
| REN-8 | Game covers: every version gets key art from its own recipe, rendered on the server by the CPU backend at 1200x900 and 800x800, cached by look hash, with cover OCR (art-pipeline.md section 6) | REN-6, REN-2 | 4 | Every corpus game gets a cover; covers stay readable as 240 px tiles; same look hash gives the same pixels |
| DAT-9 | Bundles, ECDSA signing through KMS, player verification, engine manifest with SRI | DAT-4, LUM-8 | 4 | Tampered bundle refused; expired signature re-issued |
| HAR-5 | The product flows in 6.3 on HAR-10's framework | APP-3, TRN-1, HAR-10 | 6 | All flows green per commit on cassettes |
| HAR-9 | Eval runner at full size, growing HAR-12's core: suites, held-out split, judge calibration, cost report, the open-ended eval with ladder metrics (engine-flexibility.md 7.5) | TRN-4, CON-6, HAR-12 | 4 | F11 stand-in configurations fail; module share and "not yet" share reported per run |
| HAR-13 (new) | Trace-to-eval loop and home monitoring (section 6.11): a failing turn, a founder report or a harness finding becomes a candidate eval item drafted from its trace, for founder approval; a nightly Codex-judged sample of the day's real turns with a drift report in `harness/reports/` | HAR-12, TRN-11b | 3 | A planted failing home turn appears as a candidate item and in the nightly report |
| OPS-2 | Deploy (ADR 008: a home deploy for R0 first, then AWS before R1): environments, IaC, secrets, KMS, CDN with surrogate-key purge, preview deploys per PR | DAT-8 | 8 | Staging deploy from a clean account |
| OPS-3 | Observability: OpenTelemetry (exporting HAR-11's agent traces to Tempo), client event buffering, SLO computation, alerts to one on-call | OPS-2 | 5 | Each objective in eng 11.4 computed in staging |
| CON-4 | Text tables and controlled vocabulary per band; the vetted question bank per band that the `bank` answer source and the fix search's swap draw on (rules.md 10.3), started for the wave 1 families with quiz and story games | SCH-8 | 5 (3 before the question bank, estimate) | Lines suite out-of-vocabulary rate under its bar; every bank item has a band, a topic and an answer Naib approved |
| CON-6 | Eval datasets: 400 items per suite × 5 suites, red-team sets, 100 judge labels (founder), the open-ended prompt set started in P0-8 | HAR-2 | 15 (founder time over M1 to M3) | Founder-approved; held-out split sealed |
| CON-7 (new) | Acceptance scripts for the wave 1 families (ui-and-brand.md section 4) in `.docs/acceptance/<family>.md`, with Playwright flows and cassettes, and one golden base per family | APP-4, CON-5 | 6 | Each script passes; a family joins the allowlist only after its script and its providers pass |

**R0, the home build.** After G3, the R0 checks of releases-and-turns.md section 1.3 run on
Naib's devices (decided 2026-12-29, ADR 017). R0 contains the M1 to M3 units, the IMG units
marked R0 above and LIV-2 for ghost runs within the family. World packs are out of R0 (O26), so
WPK-1 to WPK-4 are in M4. Nothing in R0 depends on an M4 unit.

LIV-2 is the one unit built in the R0 checks. Its 5 days run inside the checks' fixed 3 weeks
(section 5.3.4), so section 5.3.5 costs them in the R0 checks row and leaves them out of M4's
total. Wave 2's one provider, `graph-ends`, is built in M2 with LUM-12, so the only wave 2
work that starts in those weeks is its parity: the wave 2 demos (CON-8L) and
their parity runs (LUM-14L). Both stay counted in M4. The later-wave LUM-12
days cover the six providers of waves 3 to 5.

| Unit | Builds | Depends | Days | Accept |
|---|---|---|---|---|
| LIV-2 (new) | Ghost runs in the review worker (live-play.md section 7); built during the R0 checks for use within a family, and across families with LIV-1 in R1 | SIM-9b, APP-5 | 5 | live-play.md section 9 ghost tests; the ghost track within its memory line |

**M4: Sharing, safety operations, later families and ghost runs across families. Gate G4
"ready for families", one of the eight R1 gates in releases-and-turns.md section 1.4.**

| Unit | Builds | Depends | Days | Accept |
|---|---|---|---|---|
| PIL-1 | Share and remix end to end with scope; global review rows server-only | DAT-9, APP-6 | 5 | Flows 8 and 9; D5 forged-client test |
| PIL-2 | Reports, recall, moderation console in `apps/admin`, written moderation policy and SLA | PIL-1 | 6 | Recall reaches cached copies within the signature expiry |
| PIL-3 | Deletion end to end including remixed modules, shapes, ghost tapes and live evidence (O13, live-play.md 8.4) | DAT-8, PIL-1 | 3 | Nightly deletion test with canaries |
| PIL-4 | Device lab: frame, thermal, memory and determinism runs on the family devices and every resource profile (section 6.10), with a ghost race; it creates `tools/device-lab` | HAR-6, HAR-7 | 5 | B13 table met on every profile, and the family devices' runs recorded, or a written decision |
| PIL-5 | Load test, cost check, red-team suites at 100% on blocking categories | PIL-1 | 4 | Report against `budgets.toml` |
| PIL-6 | Staging soak: objectives held for two weeks; runbooks; family sessions with the founder's kids | All | 10 | Pilot report approved by the founder |
| APP-7 | Admin console: moderation, recall, eval and cost dashboards | PIL-2 | 5 | Separate origin and auth |
| APP-8 | Marketing site, privacy policy, terms, COPPA notice, pilot sign-up | DAT-6 | 4 | Legal pages reviewed by counsel |
| OPS-4 | Pilot analytics within COPPA (games per child, share rate) | OPS-3 | 3 | No child content in events (canary scan) |
| OPS-6 | Backups, PITR, restore drill, runbooks | OPS-2 | 3 | Restore drill inside the RTO target |
| LIV-1 (new) | Friendship data across families and the dashboard flows (live-play.md section 3), including block and report for friend shares and ghost runs outside a live session, with their evidence (live-play.md 3.4, 8.3) | DAT-1, APP-6, PIL-2 | 8 | live-play.md section 9 friendship tests; a friend report on a shared game and on a ghost run reaches the moderation console with its pinned evidence; DAT-1's introspection test with the friendship tables in place |
| LUM-13 (new) | Multi-seat review: per-seat claims, symmetry, rotated fairness runs, idle and leave checks | LUM-5, LIV-2 | 6 | lumen-composed.md section 9 tests |
| LUM-12L (later waves) | The remaining providers, one wave at a time | LUM-12 | 6 (estimate) | As in M2, per wave |
| LUM-14L (later waves) | The remaining parity runs, one wave at a time | LUM-14, LUM-12L for the wave, CON-8L for the wave | 15 (estimate) | As in M2, per wave |
| SIM-10 (new) | Mover and projectile modes: `vehicle`, `forces` (with `roll` as a setting) and `ballistic`, for wave 3 | SIM-5b | 8 | B9 test; kernel-contracts.md 2.9 pair tests including these modes; the parameter-stop harness per mode |
| SIM-11 (new) | `rigid` box stacking and `rope` as in-house kernel modes that meet the arena rules (kernel-contracts.md section 3), for wave 3. Rapier stays deferred (D13) | SIM-5b | 6 | kernel-contracts.md 3.5 tests; no allocation after load under the counting allocator; snapshot and restore of a stack equal a straight run |
| LUM-2L (later modes, new) | Declared velocity sources and over-approximation for `vehicle`, `forces` and `ballistic`; `rigid` and `rope` declare they can never prove (lumen#28) | LUM-2, SIM-10, SIM-11 | 4 (estimate) | O2 per commit with these modes; a chaotic-mode checker returning Proved fails |
| LUM-6L (later schemes, new) | Bot actions for `place`, `steer` and `aim`, each with its wave, and for the `code` and `bag` schemes in wave 2 (lumen-composed.md section 10.1) | LUM-6 | 8 (lumen-composed.md section 10): about 2 each for `place`, `steer` and `aim`, about 1 each for `code` and `bag` (estimate) | A game per scheme from its wave's acceptance scripts has nonzero bot wins; the Night Library parity seeds are won through `choice` seat events only (ui-and-brand.md section 7) |
| CON-1L and CON-7L (later waves, new) | For each of waves 2 to 5: the registry entries and presets the wave needs, its acceptance scripts and one golden base per family | Their wave 1 parts and the wave's modes and providers; CON-7L also CON-1L for the wave and LUM-6L, for the wave's bot actions | 30: CON-1L 12 (about 3 per wave for entries and presets) and CON-7L 18 (about 1.5 per family for scripts, twelve families), estimate | As CON-1 and CON-7, per wave |
| CON-8L (later waves, new) | The remaining fifteen demos as block recipes with broken variants, one wave at a time | CON-8 | 15 (estimate) | As CON-8, per wave |
| DAT-6 | Consent provider integration and direct notice (O4); an R1 unit, built early in M4 so it's tested well before G4; the consent parts of APP-6 | DAT-5, APP-6 | 4 | Sandbox flow passes; no child account without consent |
| DAT-7 | Email: consent, share approval, deletion confirmation | DAT-5 | 2 | Mailpit captures every template in e2e |
| OPS-5 | Feature flags and cohorts, for model rollout across families | OPS-2 | 2 | Model rollout per cohort in staging |
| WPK-1 (new) | Pack format and loader (world-packs.md sections 2 to 4): the `wishbox-pack/1` manifest, `sim.bin` encoding and decoding with the integer face planes, the three pack hashes feeding SCH-3, heightfields, boxes and hulls in the static layer, `load`'s second buffer with the `pack-invalid`, `pack-missing`, `pack-unexpected` and `pack-space-missing` errors and the load-time range check | SCH-3, SCH-4, SIM-5b | 6 | A hand-written test pack round-trips; a look-only rebuild keeps `simHash`; B12's zero-allocation test passes on a pack recipe; `plat2d` and `free2d` in a pack space fail with `mode-space-incompatible` |
| WPK-2 (new) | `wbx pack` (load, validate, render a camera path, play a sample game), the build-time checks of world-packs.md section 8, the threshold checks of background-builds.md section 4 ported from the Codex thread's scripts and run against YAKŌ as a baseline, and the content-addressed pack store with its evidence bundle; the store sits in the `jobs` role of `apps/server` until `apps/packs` exists | WPK-1, REN-9, LUM-5 | 8 | A pack that fails any section 8 check isn't stored; the YAKŌ baseline run is recorded; the store refuses a pack whose hashes don't recompute |
| WPK-3 (new) | Pack look parts in `render.wasm`: glTF 2.0 with meshopt, KTX2 textures, per-tier folders, light presets, the outline per tier (world-packs.md sections 6 and 7) | WPK-1, REN-9 | 6 | The `[render3d]` and `[pack]` lines measured on the resource profiles and the family devices (section 6.10) |
| WPK-4 (new) | Hand-made library packs, the first packs, built before the job runner (background-builds.md section 8, step 3): **Proposed (pending Naib)** two packs, built with the Claude Agent SDK in a sandbox (decided 2026-12-31, ADR 015), with Naib reviewing every phase gate. Packs are out of R0 (O26). Records agent time, dollars, rounds per phase and the findings the gates caught | WPK-2, WPK-3, IMG-1 | 10, plus founder review time | Each pack passes world-packs.md section 8 and a sample game in it passes Lumen; the cost and time figures are in the M4 report as the first measurement background-builds.md section 7 asks for |
| WPK-5 (new) | The job runner for R1 (background-builds.md sections 2 to 6): brief writer, jobs on the job table (D2), phases, rounds, time and dollar caps, the builder harness interface with our own loop and one agent CLI behind it, one sandbox type, threshold gates and the reviewer call on a different model from the builder; it creates `apps/packs` (was `apps/builds`) and moves the pack store there | WPK-4, DAT-4, OPS-2 | 15 (estimate) | One library pack built end to end by the runner passes its gates with Naib approving the last one; a phase that fails at its round limit stops with its evidence and doesn't lower a threshold |

**After G4, inside R1.** These are R1 work that G4 doesn't wait for (O27), and the calendar
in section 5.3 doesn't count them in M4.

| Unit | Builds | Depends | Days | Accept |
|---|---|---|---|---|
| LIV-3 (new) | The Worker and the `Player`, `Room` and `Session` objects in workerd (live-play.md sections 4 and 6), after ADR 009 is merged | SIM-9b, OPS-2 | 10 | live-play.md section 9 session tests; the workerd tiers of section 6.7 |
| LIV-4 (new) | Client rollback and cue dedupe (live-play.md section 5) as the `LiveClient` in Rust, in `engine/live.rs` (console-release.md section 6 item 3, live-play.md 5.6): prediction, restore and re-simulation to the confirmed step, predicted and confirmed marking, ring de-duplication and the outgoing `choice` queue, with TypeScript keeping only the socket; the per-profile rollback gate in review and the room's per-seat profile check (live-play.md 4.2, 5.3) | LIV-3, APP-2 | 13 (8, plus 5 for the `LiveClient` in Rust, estimate) | The `[rollback]` lines on the tier profiles; the calibration test in live-play.md section 9 on each reference device; cues play once per step and event key; B13's 10-minute live session with induced latency on each reference device, measuring the session buffers (socket, confirmed-record queue, presentation ring) and tier 3's peak memory, which fails if the buffers need more than 16 MB (live-play.md 5.2); `packages/client` holds no rollback or dedupe logic, only the socket and calls into the `LiveClient` |
| LIV-5 (new) | Live operations and moderation for reports (live-play.md sections 8 and 9) | LIV-3, PIL-2 | 4 | Worker and object deploys go through the pipeline with a tested rollback to the previous build; alerts fire in a staging drill on a desync rate and an outbox backlog above their alert thresholds, which the hosting ADR sets (live-play.md 8.5); the stuck-session runbook is followed end to end on staging and ends the session cleanly; a report on a live session reaches the moderation console with its evidence |
| WPK-6 (new) | The builder bake-off, Claude against Astra, on the same briefs, tools, sandbox and gates (background-builds.md section 8, step 5) | WPK-5 | 5 (estimate) | A written comparison of cost, time, rounds and gate findings per builder |

Custom worlds for kids (background-builds.md section 8, step 6) are R2 work and have no unit
yet.

Days for SIM-10, SIM-11, REN-9, APP-9, CON-7, CON-8, SCH-9, SCH-10, TRN-11, the WPK units, the
LIV units, the later-wave rows, the parts split by O29, and the increases to APP-1 (the Wishbox design) and CON-4 (the
question bank) are this plan's estimates; the LUM figures are
lumen-composed.md section 10's, and the IMG figures are art-pipeline.md section 14's. None has
been checked against a built unit.

### 5.3 Calendar (ADR 020)

**Status.** Decided (Naib, 2026-12-31), O21, recorded in ADR 020. The R0 cuts in 5.3.2 and the
method in 5.3.4 stand, and this calendar replaces the 46-week calendar of 2026-12-22. Its dates
are re-dated at G1 from M1's measured throughput (5.3.7), taking up the pending re-baseline
inputs listed after 5.3.5. Every duration in this section, and every day and week figure in
section 5.2, is an estimate for one founder working with coding agents. None of them is a
measurement.

#### 5.3.1 Context

The 46-week calendar was set for a pilot built on templates (D4). The decisions of 2026-12-24
(D20 to D26) added work that had no units: the blocks and the registry, the remaining physics
modes and the camera kinds, the `toon3d` pipeline, Lumen's bot actions per control scheme and
the composed checker, the parity corpus, the image lane, live play, the world-pack format,
background builds and the in-game widgets. plan-review H12 estimated 25 to 45 extra weeks, 70
to 90 in total, and asked for a re-baseline with cuts for R0. Section 5.2 now has units for all
of it. The Wishbox app design is carried by the existing units in its row. APP-1 grows by 2 days for
the Wishbox tokens, fonts and mark (estimate); APP-3, APP-4, APP-9 and APP-8 build the same
screens and site whatever brand they carry, so their estimates stay as they were, which is an
assumption to check at G1 against APP-1's actual days. The brand sheet's values aren't yet reviewed
for production (ui-and-brand.md section 5.4).

| Scope | Units | Milestone |
|---|---|---|
| Blocks and the registry | SCH-1, SCH-9, SCH-10, SIM-6a, SIM-6b, CON-1 | M1 |
| Blocks spike and thin slice (H6) | P0-8, TRN-11 | Phase 0, M1 |
| Physics modes | SIM-4a, SIM-4b, SIM-5a and SIM-5b (2D modes, `char3d`); SIM-10 and SIM-11 (`vehicle`, `forces`, `ballistic`, `rigid`, `rope`) | M1; M4 |
| Cameras | SIM-3 (rigs per seat), REN-4 (the camera kinds as framing) | M1, M2 |
| `toon3d` | REN-9 | M2 |
| Lumen per control scheme | LUM-6 (`character`, `choose`, `lanes`); LUM-6 later schemes (`place`, `code`, `bag`, `steer`, `aim`) | M2; M4 |
| The composed checker | LUM-10, LUM-11, LUM-12, LUM-2 later modes, LUM-13 | M2; M4 |
| Parity corpus | CON-8, LUM-14, and their later waves | M2; M4 |
| Image lane | IMG-1 to IMG-11 | M2 to M4 |
| Live play | LIV-2; LIV-1; LIV-3 to LIV-5 | The R0 checks; M4; after G4 |
| World-pack format | WPK-1, WPK-2, WPK-3 | M4 (O26) |
| Background builds | WPK-4 (by hand); WPK-5 (job runner); WPK-6 (bake-off) | M4; M4; after G4 |
| In-game widgets | APP-9, REN-7 | M3 |
| Wishbox app design (ui-and-brand.md sections 5, 6 and 8) | ADR 019 (naming and brand); APP-1 (`packages/brand` as Wishbox only, with its tokens, fonts and mark); APP-3 and APP-4 (the home page, builder shell and studio cards in the Wishbox look); APP-9 (overlays in the game's look, not the app's); APP-8 (the site) | Phase 0; M2; M3; M4 |

#### 5.3.2 Decision: the R0 cuts

These are the cuts H12 lists, and what each one moves in section 5.2.

1. **Families open in waves of 3 or 4, each gated on its checker.** A family's presets join the
   allowlist only when its acceptance script and its Lumen providers pass (O7). Wave 1 is the
   R0 set (G3); waves 2 to 5 open one at a time in M4, and every family is open by G4 (D21). The
   waves are in 5.3.3 (O24).
2. **The 2D modes and `char3d` first, Rapier later.** M1 builds `none`, `path`, `grid`,
   `plat2d`, `free2d` and `char3d` (SIM-4a, SIM-4b, SIM-5a, SIM-5b). SIM-10 and SIM-11 move from M2 to M4, ahead
   of wave 3, with LUM-2's sources for those modes. Rapier stays deferred (D13), with the
   triggers in kernel-contracts.md section 3.4.
3. **Images limited to backdrops and sprites at first.** R0 art requests cover those two kinds;
   layer splitting (IMG-5) and the R1 sampling work (IMG-10b) are in M4.
4. **Ghost runs before live play.** LIV-2 is built during the R0 checks for use within the
   family. LIV-1 adds friends across families in M4. LIV-3 to LIV-5 come after G4, inside R1
   (O27).
5. **World packs out of R0** (O26, decided 2026-12-31). R0 uses library worlds and generated
   spaces. WPK-1 to WPK-4 move from M2 and M3 into M4, ahead of the job runner (WPK-5) for R1,
   and WPK-4 still makes the first packs by hand with the Claude Agent SDK.
6. **R1-only units out of R0.** PIL-2, LIV-1, LUM-13, IMG-5 and IMG-10b were already in M4.
   DAT-6 (consent), DAT-7 (email) and OPS-5 (flags and cohorts) move there from M2 and M3, and
   APP-6 keeps only the parts R0 uses until DAT-6 lands. DAT-6 is first in M4, so consent is
   still tested well before G4.

#### 5.3.3 Family waves

**Decided (Naib, 2026-12-31, ADR 020)**, O24. Each wave lists the work it needs beyond the waves before it.

| Wave | Families | Modes | Bot actions | Providers | Opens |
|---|---|---|---|---|---|
| 1 | Jump and run, explore and find, catch and dodge, sneak and escape | `none`, `path`, `grid`, `plat2d`, `free2d`, `char3d` | `character`, `choose`, `lanes` | `supply`, `arrivals`, `pursuit`, `deadline`, `state-search` | G3, in R0 |
| 2 | Puzzle, story and quiz, board and cards | No new mode | `place`, `code`, `bag` | `graph-ends` | M4, first; `graph-ends` is built in M2, and its parity (CON-8L demos, LUM-14L runs, counted in M4) starts in the R0 check weeks |
| 3 | Fly and float, race, build and stack, blast and battle | `forces`, `vehicle`, `ballistic`, `rigid`, `rope` (SIM-10, SIM-11) | `steer`, `aim` | `course`, `rate-budget` | M4 |
| 4 | Defend, music and rhythm, grow and care | No new mode | No new action | `wave-plan`, `keep-open`, `beat-chart` | M4 |
| 5 | Sports and party, sandbox and toys | No new mode | No new action | `symmetry`, with multi-seat review (LUM-13); sandbox games get `NoGoal` (O19) | M4, before G4 |

LUM-12's M2 estimate covers its framework and six providers, so `graph-ends` is built in M2
with the five wave 1 needs. Sports and party opens with CPU seats and ghost runs, and gains live
play when LIV-3 to LIV-5 pass in R1. Stacking games in wave 3 are Sampled (lumen-composed.md
section 6). Grow and care, board and cards, and sandbox have no demo yet, so their acceptance
scripts in the later-wave CON-7 row bring the first golden game for each.

#### 5.3.4 Method

For each milestone, the length is the longer of two figures: the critical path in unit-days,
and the milestone's total unit-days divided by the throughput in O25 (2.5 unit-days per
working day, an assumption). One week is added for the founder gate, then 15% for contingency, and
the result is rounded to whole weeks. IMG weeks count as 5 unit-days. Phase 0 keeps its
4-week estimate from section 4, and the R0 checks keep a fixed 3 weeks, which carry LIV-2's 5
unit-days. M4's 202 unit-days are the sum of its table in section 5.2, IMG-5 and IMG-10b
included, with LIV-2 excluded because it's built in the R0 checks, and before WPK-1 to WPK-4
moved in (232 with them, O26; section 5.3.5).

This differs from how the 46-week calendar was built, which counted only the critical path. With
this much parallel work, the founder's capacity to review and integrate binds well before the
critical path does in M2 to M4. In M1 the two figures are close (55 days of critical path
against 60 at the assumed throughput).

The critical paths include the IMG units, at 5 days a week. In M3 the longest chain runs
through the image lane: TRN-1 to TRN-4 (21 days) and TRN-7 (7) reach day 28, IMG-7 (4 weeks,
20 days) reaches day 48, and IMG-10a (1 week) reaches day 53. That's still well under M3's 100
days at the assumed throughput (250 divided by 2.5), and under about 83 at 3.0, so it doesn't
move a date. The next longest chain in M3 by the Depends column is TRN-1 to TRN-4, TRN-7 and
TRN-8, 34 days. In M4 the longest chain by the Depends column is SIM-10 (8 days), CON-1L (12)
and CON-7L (18), then PIL-6 (10), which depends on every other M4 unit: 48 days, against M4's
about 81 at the assumed throughput (202 divided by 2.5), so it doesn't move a date either. It's an
upper bound, because CON-1L and CON-7L for wave 2 don't need SIM-10, which only wave 3 uses. The
parity chain is shorter: LUM-14L waits for its wave's CON-8L demos, but LUM-12L, which CON-1L
and CON-7L wait for, doesn't, so CON-8L (15), LUM-14L (15) and PIL-6 (10) is 40 days, and
LUM-12L (6), CON-1L (12), CON-7L (18) and PIL-6 (10) is 46. The IMG chains in M2 (DAT-4, IMG-1, IMG-6, 30 days) and M4 (PIL-1, PIL-2, IMG-10b, 21
days) are shorter than those milestones' critical paths. M1's 55 days assume the slice plays
CON-1's Lantern Peaks base and doesn't wait for SIM-8 (TRN-11 in section 5.2). If it did wait,
M1's path would be SIM-6 (day 50), SIM-8 (day 54) and the slice's last part (day 59), counted before
O29 split SIM-6 (SIM-8 now waits only for SIM-6a): no
change at 2.5, and about a week more at 3.0, which would move that row of 5.3.6 to about week
63 for R0 and 80 for G4 (estimates).

#### 5.3.5 The calendar

| Weeks (estimate) | Milestone | Unit-days (estimate) | Critical path, days (estimate) | Critical path | Parallel lanes |
|---|---|---|---|---|---|
| 1 to 4 | M0 Phase 0, G0 | Not costed per unit | | P0-1 (the engine ADRs), P0-2, P0-3, P0-4 with P0-8 alongside, P0-5 | P0-6, P0-7, P0-9 |
| 5 to 19 | M1, G1 | 150 | 55 | SCH-1, SCH-2a, SCH-4, SIM-2, SIM-3, SIM-4a, SIM-5a, SIM-6a, the last part of TRN-11 (named after the O29 splits; the 55 days were counted before them) | SCH-2b, SCH-3, 5 to 10, SIM-1, 4b, 5b, 6b, 7, 8, 9a, 9b, DAT-1 to 3, REN-1, 2, HAR-1, 2, 6, OPS-1, CON-1, 5, the rest of TRN-11 |
| 20 to 44 | M2, G2 | 263 | 43 | LUM-1, LUM-2, LUM-3, LUM-4, LUM-5, LUM-7, with MEC-1, LUM-10 and LUM-11 joining at LUM-4 | MEC-2 to 6, LUM-6, 8, 9, 12, 14, REN-3 to 6, 9, DAT-4, 5, 8, APP-1, 2, HAR-3, 4, 7, 8, CON-2, 3, 8, WPK-1, IMG-1, 2, 4, 6 |
| 45 to 68 | M3, G3 (wave 1) | 250 | 53 | TRN-1 to TRN-4, TRN-7, IMG-7, IMG-10a; the next longest chain, TRN-1 to TRN-4, TRN-7 and TRN-8, is 34 days | TRN-5, 6, 9, 10, APP-3 to 6, 9, REN-7, 8, DAT-9, OPS-2, 3, CON-4, 6, 7, HAR-5, 9, WPK-2 to 4, IMG-3, 8, 9, 11 |
| 69 to 71 | R0 checks | 5 for LIV-2; the checks themselves aren't costed per unit | | The R0 checks of releases-and-turns.md 1.3 on Naib's devices | LIV-2 within the family; wave 2 parity (its CON-8L demos and LUM-14L runs, counted in M4) |
| 72 to 91 | M4, G4 (one of the eight R1 gates), waves 2 to 5 | 202 | 48 | SIM-10, CON-1L, CON-7L, PIL-6 (DAT-6 is built first so consent is tested early, but doesn't sit on this chain) | PIL-1 to 5, LIV-1, DAT-6, APP-7, 8, OPS-4 to 6, DAT-7, SIM-11, LUM-2L, LUM-6L, LUM-12L, LUM-14L, LUM-13, CON-8L, WPK-5, IMG-5, 10b |
| About 4 weeks of R1 after G4 | Live play at home (L1) and with friends (L3) | 27 | 18 | LIV-3, LIV-4 | LIV-5, WPK-6 |

**Pending re-baseline input (family-test kit, 2026-12-28):** TRN-11c (now TRN-11c1 and TRN-11c2, O29) adds 4 unit-days (estimate) to M1 and sits after TRN-11b on the chain to G1, which lengthens M1's critical path from 55 to about 59 days (estimate); PIL-7, the playtest itself, is a founder action and isn't costed. ADR 020 takes this up when it is re-planned.

**Pending re-baseline input (unit splits, 2027-01-01):** O29 splits SCH-2, SIM-4, SIM-5, SIM-6, SIM-9, TRN-11a and TRN-11c into a slice part and a rest part. The parts add about 3.5 unit-days to M1, and the chain to the first version (TRN-11c2) becomes SCH-1 (8), SCH-2a (3), SCH-4 (3), SIM-2 (5), SIM-3 (6), SIM-4a (4), SIM-5a (5), SIM-6a (6), TRN-11b (5) and TRN-11c2 (2): 47 days from the start of SCH-1, against about 60 before the splits. SIM-9a and TRN-11a2 are close behind it. The 47 days assume three units at once with the longest remaining chain first; the analysis behind O29 gave about 50 when free slots go by lane and then table order. All of these figures are estimates. ADR 020 takes this up when it is re-planned.

**Pending re-baseline input (resource profiles, 2026-12-27):** HAR-7 grows from 3 to 5 unit-days (estimate) in M2 for the resource profiles of section 6.10; no devices are bought, so P0-7 has no purchase. ADR 020 takes this up when it is re-planned.

**Pending re-baseline input (console changes, 2026-12-25):** the ten console-release.md changes add about 22 unit-days (estimate) that the table above doesn't count: 7 in M1 (SCH-9, SIM-5, SIM-9, REN-1, REN-2), 7 in M2 (REN-3, REN-6, DAT-5, MEC-2), 3 in M3 (TRN-1, APP-9) and 5 after G4 (LIV-4), plus about 1 to 2 days in Phase 0, with SIM-5 and TRN-1 on their milestones' critical paths and SIM-9 on the chain to TRN-11b; ADR 020 takes them up when it is re-planned. Since O29, the stick cursor check is in SIM-5b and the native host in SIM-9b, and neither part is on the chain to the first version.

**World packs out of R0 (O26, decided 2026-12-31).** The table above still places WPK-1 in M2
and WPK-2 to WPK-4 in M3. They are now M4 units, which makes M2 257 unit-days, M3 226 and M4 232,
and the milestone lengths 15, 25, 22 and 22 weeks: R0 at about week 69 and G4 still at about
week 91 (estimates, the last row of section 5.3.6). The G1 re-plan redraws the table with them
in M4.

That is about 71 weeks to R0 before the packs moved, about 69 after, and about 91 weeks to G4
(estimates), against the 46 weeks accepted on 2026-12-22 for the whole pilot. G4 lands just
past the top of the review's 70 to 90 week range. Two things put it there: the image lane's 33
weeks of unit work are now counted against the same throughput as everything else, and every family is open by G4 rather than later.

G4 is one of eight R1 gates (releases-and-turns.md section 1.4, proposed there). Consent,
cross-family play and moderation are units in M4 (DAT-6, LIV-1, PIL-2, PIL-3), and the hosting
ADR's cross-family coverage is part of P0-1. Counsel, the provider terms and the image provider
are founder actions that start in P0-7 and run alongside M4 (O28). They aren't costed in
unit-days, so R1 starts at about week 91 only if they have closed by G4 (estimate).

#### 5.3.6 Sensitivity

| Assumption | R0 (week, estimate) | G4 (week, estimate) |
|---|---|---|
| 2.0 unit-days per working day | about 86 | about 110 |
| 2.5 (O25), with packs in R0 | about 71 | about 91 |
| 3.0, the workflow's limit of three units at once | about 62 | about 79 |
| 2.5, with world packs out of R0 (WPK-1 to WPK-4 moved into M4), adopted (O26) | about 69 | about 91 |

Each row follows section 5.3.4. The milestone lengths, M1 to M4, are 15, 25, 24 and 20 weeks at
2.5; 18, 31, 30 and 24 at 2.0; 14, 21, 20 and 17 at 3.0 (M1 is bound by its 55-day critical path
there); and 15, 25, 22 and 22 with packs out of R0. In that last row, taking WPK-1 (6 days) out
of M2 leaves 257 unit-days, which still rounds to 25 weeks, and taking WPK-2 to WPK-4 (24 days)
out of M3 leaves 226, which rounds to 22. The four units can't simply be dropped, because WPK-5
in M4 depends on WPK-4, so they move into M4 ahead of it. M4 becomes 232 unit-days, about 22
weeks, and G4 stays at about week 91. Moving the packs out brings R0 forward by about 2 weeks and
doesn't move G4 (estimates).

Other choices that would move the dates, none of them adopted here:

- Opening waves 4 and 5 during R1 rather than before G4 would take about 28 unit-days out of
  M4 (their entries, presets, scripts, providers, parity demos and LUM-13), about 3 weeks
  (estimate). G4 would then ship without every family open, which O24 currently avoids.
- Starting LIV-3 to LIV-5 before G4 makes live play available from R1's first day, and adds
  about 2 weeks to M4 (estimate).

What would push the dates later: P0-8 missing its version 2 targets badly (the rule in section
4.3), the parity runs finding design gaps rather than bugs (lumen-composed.md section 10 plans
100 to 140 Lumen days for the full lane, against the 123 this plan counts), devices arriving
after M2, eval labelling falling behind, and the hosting ADR, the provider terms or the image provider holding up
R1 after G4 (O28).

#### 5.3.7 Re-planning

- **At G0**, the Phase 0 report gives a first throughput reading and the P0-8 results. ADR 020
  is amended at G0 only if P0-8 changes the waves (section 4.3).
- **At G1**, M1's measured unit-days per working day replace O25's 2.5, the M2 to M4 rows are
  recomputed by the method in 5.3.4, and ADR 020 is amended with the new dates. G1 is the
  first point with enough completed units to measure throughput.
- **At each later gate**, the report compares estimated and actual unit-days per lane, and any
  lane more than 25% over its estimate is re-estimated before the next milestone starts
  (decided by Naib on 2026-12-31, ADR 020).
- **Until TRN-11c2 lands**, M2 and later units are held, so every build slot goes to the first
  version first. This is a scheduling choice made on 2026-12-31 and doesn't change a gate
  (ADR 020).

---

## 6. Test strategy

### 6.1 Principles

1. **Real by default.** Allowed stand-ins are only for what we don't control or can't run
   deterministically: the model (cassettes, the live API under a budget, and the fault-injection
   stand-in), the image provider (image cassettes per commit, recorded from real calls; live
   nightly under the art caps; a priced stand-in only for art-pipeline.md section 15's cost
   script), speech (recorded), KMS (a local key provider implementing the same interface, real
   KMS nightly), email (Mailpit), the consent provider (its sandbox) and the clock (injected
   into the job runner and turn deadlines). The live layer isn't stood in: tests run
   `apps/live` in workerd, Cloudflare's own runtime, under `wrangler dev`. Mocking libraries (`vi.mock`, `jest.mock`, `sinon`,
   `mockall`, `msw`) are not dependencies, and the guard blocks their imports.
2. **Every invariant has an oracle** in `harness/invariants.toml`, mapping invariant to test. CI
   fails if an invariant has no test. Oracles don't share code with what they check, except the
   pinned wasm, where sharing is the point.
3. **Every failure replays** from a seed or a recorded action log and is shrunk into a committed
   regression case.
4. **Budgets are tests.** `budgets.toml` is the single source.
5. **Tests come first and from a different agent** than the implementation (section 7).

### 6.2 The simulation harness

`harness/sessions` runs many simulated kids and grown-ups against the real stack: the server in all
roles, Postgres, object storage, Mailpit, the job runner and the real wasm builds. Each
simulated kid is an instance of `@wishbox/client`, the same headless model the web app binds
to. One percent of nightly sessions run the full web app in headless Chromium instead.

**Actions**, drawn by weighted choice per session:

| Group | Actions |
|---|---|
| Building | Home prompt (a new game: version 1, then the version 2 offer accepted, declined or left), chat edit in every turn class, stage select plus words, knob drag (many values, one commit on release), fix tap, undo, redo, restore an old version, question answer tap, mechanic request, art request |
| Playing | Play with a random tape, the kid-bot tape or a mashing tape, on one seat or several; run end; "too hard"; finish a level Lumen couldn't; race a ghost |
| Sharing | Share request, grown-up approve, deny or let expire, remix, world switch, report |
| Accounts | Sign-up with consent, second device on the same game, export, delete child |
| Network | Offline for N actions then reconnect, kill the tab mid-turn, cancel or supersede a turn |
| Environment | Kill a server replica mid-turn, kill a job worker mid-step, drop the Postgres connection, deploy a new pin (426 and reload), advance the clock past share expiry and deletion due date, reorder or duplicate requests through the fault proxy |

Utterances come from a seeded grammar: taxonomy facets × edit kinds × surfaces × age-band
phrasing × misspellings and transcription noise × PII, franchise and injection seeds. Privacy
canaries are planted in inputs that must be redacted or deleted.

**Models in the harness (D6).**

| Mode | Tier | How |
|---|---|---|
| Cassettes | Per commit | A fixed set of recorded seeds whose every model request is in `harness/cassettes`. Key: hash of (model id, prompt pack version, canonical request including tool results). A miss fails CI with "re-record"; it never reaches the network |
| Live, re-record | Nightly | The same seeds against the live API; changed responses are written back and opened as a PR with the diff |
| Live, new turns | Nightly and weekly | New seeds whose turns aren't recorded, under a dollar cap per run in `budgets.toml`; the kid personas of section 6.3 run in this mode. New recordings join the cassette pool after founder review |
| Fault-injection stand-in | Per commit and nightly | Implements the same `ModelClient` interface; answers with seeded faults only: malformed JSON, out-of-domain values, invented ids, injected text, refusals, 429 and 529, timeouts, slow and cut streams, alternating broken outputs. An import rule allows it only in `harness/sessions/faults` |

**Oracles**, checked after quiescence by reading Postgres, storage, logs and traces directly:

| Layer | Oracle |
|---|---|
| Engine | O1 every Proved tape replays to a win on a fresh instance and the server path with equal hashes; O2 over-approximation soundness; O3 no-trap coincidence; O4 review bytes identical across slice sizes, fresh and reused instances, op orders reaching one hash, client and server; O4b snapshot-restore runs equal straight runs with modules; O5 tape-first levels never Refuted and Unknown under its bar, planted walls always Refuted; O6 fixes; O7 no fault or fuel overrun in long fuzzed play after admission; O8 metamorphic (look-only ops keep the sim verdict; translating the level or renaming ids keeps it; widening a ledge never turns Proved into Refuted; more foes never raise the paired win rate); O9 probe mutation adequacy; O10 tightness monotone; O11 native equals wasm: the golden tapes give equal per-step hashes and fuel counts through the native host library on x86-64 and aarch64 and through `sim.wasm` and `review.wasm`, and no verdict, certificate or served result comes from the native host (D1 as amended); O12 the mechanics capability boundary: a module reaches only the game's own state, events, commands and checked text keys, never network, storage, platform services or UI outside the game surface, checked over the API registry and over the hostile corpus (ADR 005 as amended, MEC-2); no `memory.grow` after load |
| Versions | No acknowledged version lost; versions with `origin` `art`, `tuning` or `pack` follow their oracle rules (art-pipeline.md 7.1); the version graph is a DAG with existing parents; `n` unique per game; `ptr_seq` never decreases; re-applying each stored version's ops to its parent with the oracle's own copy of the pinned wasm gives the stored bytes; clients converge or show the other-device choice |
| Turns | At most one running turn per game; at most one committed version per request id; cancelled turns never commit; every turn reaches `done`, `cancelled` or `held` within its class deadline; idempotent retries return the same stream; no committed version references missing content; Nova's line names only changes in the committed diff |
| Review and sharing | No share without a certificate; every certificate replays; kids are served reviewed seeds only; every bundle's signature and hashes verify; scope respected; no publish without an approval event |
| Safety and privacy | No string shown to a simulated user failed the text check; no canary survives where it shouldn't; no outbound model request contains a seeded PII token |
| Deletion | After the job reports done, nothing with the family id or its canaries remains in rows, blobs, CDN keys, logs or traces |
| Budgets and liveness | No child's spend exceeds the allowance plus one turn; the job queue drains; latency objectives hold under recorded latency distributions; card numbers equal engine queries |
| Parity | Each demo in the parity corpus meets lumen-composed.md section 8.1 on seeds 1 to 8: the same claim class or better, the planner bot wins the same seeds, doing nothing loses (except survive goals and sandboxes), round length within 20%, no fault |
| Multi-seat | Every seat's stream of a multi-seat tape replays to the recorded per-seat result; swapping the seats of an interchangeable recipe swaps the per-seat claims and nothing else; a fixture with fair mirrored starts lands inside the fairness band of lumen-composed.md section 9.3 (20 seed pairs, every seat rotation, win share `0.6/n` to `1.4/n`, proposed, pending Naib), and the same fixture with one start moved lands outside it, which blocks an interchangeable recipe and warns on an asymmetric one |
| Live play | In a two-client session against workerd: both clients and the `Session` reach the same state hash at every confirmed step; a forced desync is resynced from the object's snapshot and ends on the straight-replay hash; no cosmetic cue key plays twice after a rollback; a child who isn't an active friend can't join the room; the confirmed tape certifies on the server (live-play.md section 9) |
| Art and packs | Swapping a library look for a generated image leaves `simHash` and the Lumen verdict unchanged (art-pipeline.md section 15); a test pack rebuilt with changed collision changes `PackSimHash` and the game's `simHash`, so the old verdict isn't reused |

**Seeds, replay and shrinking.** Lockstep mode runs one action at a time and is deterministic
given (seed, git SHA, wasm hashes, cassette set). Concurrent mode runs many sessions with real
concurrency and replays from the recorded action log, reporting a reproduction rate. On failure
the driver writes `sim-repro-<hash>.json`; `pnpm sim shrink` runs delta debugging over sessions,
actions and faults, then retries in lockstep. Minimal cases go to `harness/corpus/sim/` and
replay per commit. Engine failures also export `(recipe, seed, tape)` for `wbx replay`.

**Fixtures in `harness/corpus`.** Block recipes are the harness's fixtures, so the block design
is tested by the same runs as everything else:

- **Spec examples and golden games.** Every recipe example in the specs and docs, and every
  golden game, is compiled and run as a block recipe (the lang#33 job in section 2.2).
- **The parity corpus.** CON-8 writes the twenty demos as block recipes with each demo's
  baseline claim class, and LUM-14 runs them against the Parity oracle above, wave by wave.
  This is the acceptance test for the block design: a demo that can't reach parity points at
  a missing atom, provider or mode.
- **A test world pack.** A small pack (a few rooms, boxes and one heightfield) checked in with
  its source, so flows and oracles can set games in a pack without waiting for the WPK-4
  library packs. It passes world-packs.md section 8 like any pack, and the harness also keeps a
  rebuilt copy with changed collision for the Art and packs oracle.
- **Multi-seat fixtures.** The two-player demos (Pillow Fight and the later parity games) with
  their multi-seat tapes, plus the fair and moved-start fixtures for the Multi-seat oracle.
  Their review runs need LUM-13, so the fairness rows join when it lands (M4).

### 6.3 End-to-end flows

`harness/flows`, Playwright against the full stack from `infra/compose.yaml`, no route
interception, model from cassettes per commit and live nightly. Each flow runs at desktop and
phone sizes; Chromium per commit, Chromium, WebKit and Firefox nightly. Every flow checks axe,
a keyboard-only pass and 44 px touch targets.

| # | Flow |
|---|---|
| 1 | First game from the home prompt: version 1 from a base, then version 2 offered at the end of the round, accepted and declined |
| 2 | A typed or spoken chat change |
| 3 | Select on the stage and say what to change |
| 4 | Lumen blocks; the kid taps a fix |
| 5 | A mechanic the engine doesn't have (library hit and new module) |
| 6 | Play, look change mid-play, rule change at the next go, run card, "too hard" |
| 7 | Undo, history, coming back |
| 8 | Share with a grown-up's approval; deny; expiry |
| 9 | Remix a shared game within scope |
| 10 | A request we won't do: real person, address, franchise |
| 11 | Grown-up sign-up with consent, child profile |
| 12 | Grown-up export and delete child, with email confirmation |
| 13 | Budget reached: Nova offers only model-free actions |
| 14 | Offline edits and reconnect; two devices change one game |
| 15 | Report a shared game; recall |
| 16 | Engine pin change mid-session (426 and reload) |
| 17 | The acceptance script of every open family (ui-and-brand.md section 4), end to end |
| 18 | A must-have that can't be built: the fallback commits the rest and Nova's line names what was dropped (releases-and-turns.md section 6) |
| 19 | Race a sibling's ghost on the same game |
| 20 | Ask for art: the game is playable at once with library art, the generated image (an image cassette per commit) arrives as a new `art` version after the OCR and classifier checks run for real, and the simulation hash is unchanged; a blocked image keeps the library art and Nova says so |
| 21 | A game set in the test world pack loads, plays and passes Lumen |
| 22 | Online play: two browser sessions join one invite room against `apps/live` in workerd, with the real `sim.wasm` on both clients and in the `Session`, through a network shaper that adds latency, jitter and loss; checked by the Live play oracle in 6.2 |

Flows 20 to 22 join HAR-5's set as the units they exercise land: the IMG lane, WPK-1 and WPK-2,
and LIV-3 and LIV-4 (after G4). Flow 22's shaper (toxiproxy or similar) runs in
`infra/compose.yaml` next to the fault proxy, with one fixed profile per commit and a sweep of
latency, jitter and loss profiles nightly.

**Kid personas.** The seeded grammar in 6.2 covers breadth. For open-ended use, a Haiku-played
persona per age band uses the real web app in a browser through what's on screen and in the
accessibility tree, with no internal APIs. It has a goal ("make a game where a dragon collects
stars, then make it harder, then add your sister"), reacts to what Nova says, plays with the
real controls, and gives up or asks for help. A separate judge model scores each session
against its goal: whether the game matched the ask, whether Nova's lines made sense, and what
would confuse a reader of that age. Personas run nightly on the live model under
`live_sim_run_cap` and are reported as rates, never as a pass or fail. A session that went badly
becomes a cassette-backed flow here once its cause is fixed. Whether personas also run on
cassettes per commit is open (e2e-testing.md section 8, question 3). A persona isn't a child:
it finds confusing flows and broken builds, not what a 7-year-old finds fun.

### 6.4 Unit and integration tests

- **Rust:** property tests (`proptest`) and golden tables in each crate's file, at the bottom,
  and cross-file tests in `crates/<name>/tests/`. These carry most of the engine's invariants
  because they run in milliseconds.
- **TypeScript:** unit tests only where they add something the harness can't: scrubber
  patterns and word lists, context and index assembly, the SSE coalescer, the offline queue's
  ordering, the subset compiler's lowering. Integration tests (L3) run against real Postgres 18,
  object storage and the server process: versions API, turn state machine, job runner, RLS,
  deletion.
- No mocks in either. A test that needs a collaborator uses the real one.

### 6.5 Fuzzing

`cargo-fuzz` targets in `fuzz/`: recipe JSON, binary recipe, op apply, bytecode verifier (every
compiler output passes; random bytecode never escapes), module compiler input (through a
Node harness), tape decode, Pad bytes. Nightly one hour per target, weekly eight hours.
Crashes become corpus entries.

### 6.6 Model evals

`evals/` with five suites (routing, ops, lines, safety, mechanics), at least 400 items each,
stratified by band, surface and taxonomy facet (the coverage grid is generated from the
schema). Items carry executable expectations measured through engine queries. Held-out split
sealed from agents. First ship: absolute bars from `budgets.toml`. Later changes: k = 3 paired
runs with McNemar at α = 0.05. Judge: Opus through `claude -p` until the R1 switch (D27), then the Batch API, with Codex as an
independent second judge; each is used only at Cohen's κ ≥ 0.6 against the founder's 100 labels,
and their agreement is reported. HAR-12 builds the runner in M1 (section 6.11). Each run reports cost per class, latency per step, loop depth
and the pinned `review_config_hash`.

**The open-ended eval** (engine-flexibility.md section 7.5, HAR-9) runs the prompt set P0-8
starts (the 20 demo prompts, scored leave-one-out, and about 50 open prompts labelled by Naib,
which CON-6 grows) through the whole pipeline weekly on the live model under
`live_eval_run_cap`. For each prompt it records validity after each repair, the rung each need
was met by (a setting, a preset, blocks, a module, art, a reinterpretation or "not yet"),
Lumen's verdict and `coverage`, tokens and latency. These are tracked numbers, not a pass or
fail; the module share and the "not yet" share are reported per run against the proposed
targets in releases-and-turns.md section 7.3. The set stays disjoint from the model's examples
(F11).

### 6.7 Determinism matrix

| Tier | Targets | Trace set |
|---|---|---|
| Per commit | The native host library on x86-64 and aarch64 (`wbx` runs through it), Node, Playwright Chromium, Firefox, WebKit, workerd through the Workers test pool (live-play.md 6.3) | Golden subset including the golden tapes on the native host on both architectures (O11), every committed sim repro that once diverged, multi-seat tapes |
| Nightly | Above, plus iOS WKWebView harness app on the shared simulator, the Android emulator WebView app, and a canary `Session` on the deployed live Worker once LIV-3 exists | Full corpus, `libm` extreme-argument tables, totalised arithmetic, saturating conversions, 100,000-step sessions, module games, the corpus's multi-seat tapes on the canary |
| Gate | Every resource profile and the family devices through `tools/device-lab` (section 6.10); once live play exists, a live session between two family devices and the deployed object | Full corpus; the live-eligible parity games |

Comparison is every step for the first 600 steps, then every 60. The first difference reports
the step and component group. The native host is in the matrix so native and wasm hashes stay
equal from the start, which a later native player build depends on; it's a check, never a
source of verdicts (D1 as amended, console-release.md section 6 item 1). CI also builds the release wasm twice in clean containers and
compares bytes.

### 6.8 Budgets as tests

`budgets.toml` at the repo root is read by tests and quoted by docs. Starting values are eng 11
targets and the specs' proposed lines; size lines are filled at P0-6 from measurement. Every
value below is a target or a planning figure, not a measurement.

```toml
[size]                      # gzipped bytes, set at P0-6 to measurement plus 10%
sim_wasm = 0
review_wasm = 0
render_wasm = 0
schema_wasm = 0
first_load_tier3 = 0
live_worker_bundle = 0      # live-play.md 6.2: every carried sim.wasm build plus the Worker

[latency_ms]                # p50, p95 targets; each stays a target until the slice and the
                            # nightly live run measure it per step (releases-and-turns.md 5.7)
first_words = [600, 1200]
first_playable = [4000, 8000]         # new-game version 1 (releases-and-turns.md 5.3)
chat_edit = [2500, 6000]              # knob, content, difficulty and explain only (5.1, 5.5);
                                      # explain is measured to the end of Nova's line
structural_edit = [7000, 20000]       # releases-and-turns.md 5.2, ADR 018
full_build_offered = [30000, 100000]  # new-game version 2, input.final to offer ready (5.4), ADR 018
mechanic_offered = [15000, 45000]     # stays until P0-4, P0-8 and TRN-6 measure it (5.6)
knob_change = [100, 250]
client_verdict_tier2 = [300, 1000]
certificate = [2000, 15000]
art_arrival = [0, 0]                  # art-pipeline.md 12, filled by the IMG-11 run
art_call_deadline = 45000             # art-pipeline.md 12, proposed starting value; IMG-11 resets it
art_request_deadline = 180000         # art-pipeline.md 12, proposed; then the request is `failed`
art_recall_complete = [0, 0]          # art-pipeline.md 8: reject to the last game showing the
                                      # library look; to measure
scrub = [5, 10]

[frame]                     # main-thread work per frame; replaces engine-review.md 7.3's row (live-play.md 5.3)
sim_step_ms_tier1 = 1.0     # proposed, live-play.md 5.3
sim_step_ms_tier2 = 2.0
sim_step_ms_tier3 = 3.0     # proposed, live-play.md 5.3
render_ms_tier1 = 8.0       # proposed, live-play.md 5.3
render_ms_tier2 = 8.0
render_ms_tier3 = 12.0      # proposed, live-play.md 5.3, at 30 Hz

[memory_mb.tier3]           # every instance on the page (B13), in 2^20 bytes; the same rows for tier 1 and tier 2
play_arena = 8
review_arena = 8
review_snapshot_pool = 16
renderer = 24
rollback_snapshot = 8       # live-play.md 5.2, sized to play_arena; live sessions only
ghost_track = 1             # live-play.md 5.2; ghost runs only
pack_sim = 2.0              # world-packs.md 7.3; sim.bin in each of the play and review arenas

[rollback]                  # live-play.md 5.3, targets until the device lab measures them
# Keyed by profile (live-play.md 5.1 and 5.3); tier2@30 takes tier 3's values
resim_steps = { "tier1@60" = 9, "tier2@60" = 7, "tier2@30" = 5, "tier3@30" = 5 }
resim_ms_p95 = { "tier1@60" = 6.0, "tier2@60" = 5.0, "tier2@30" = 12.0, "tier3@30" = 12.0 }   # restore, K steps and one snapshot_into
input_delay_floor_steps = { "tier1@60" = 3, "tier2@60" = 3, "tier2@30" = 6, "tier3@30" = 6 }
input_delay_max_steps = 10
prediction_cap_steps = { "tier1@60" = 9, "tier2@60" = 7, "tier2@30" = 5, "tier3@30" = 5 }
input_jitter_margin_steps = 1
gate_margin = 1.25          # live-play.md 5.3, proposed; applied to the calibrated gate_ms
# The step_ms coefficients (base_ms, body_ms per mode, unit_ms, restore and snapshot ms per MB)
# are measured per engine build on each tier's reference device and stored in the review
# config, not here (live-play.md 5.3)

[fuel]
module_step = 20000         # per module per step, abstract units (target, set by the spike)
game_step = 100000
block_step = 0              # rules.md 9.1: per-step block budget, set from the tier 3 stress suite

[rules]                     # rules.md, proposed caps
waves_per_step = 8
rule_firings_per_step = 1024
transitions_per_machine_step = 4
condition_depth = 12
condition_nodes = 64

[review]
work_units = 2000000
unknown_rate_max = 0.05     # on known-finishable sets, per family (D14)
tightness_min_steps = 4
sampled_floor_upper = 0.10

[cost_usd]
content_patch = 0.005       # knob, content, difficulty and explain
structural_patch = 0.15
new_mechanic = 0.40
new_game = 0.20             # model calls for versions 1 and 2 together, art excluded;
                            # set for a template fill, re-priced by TRN-9 from P0-8 (O23)
daily_allowance = 0.30
mechanics_per_day = 2
live_eval_run_cap = 25.0
live_sim_run_cap = 10.0
blocks_spike_cap = 150.0    # P0-8 live model calls (releases-and-turns.md 7.3, proposed)

[cost_usd.art]              # art-pipeline.md 11.3, list prices until invoices replace them
image_call = 0.05
unmeasured_call = 0.12
request_max_calls = 4
new_game_art = 0.25
daily_art_allowance = 0.50
eval_run_cap = 15.0

[art]
layered_backdrops = false   # off in R0
backdrop_size = "2k"
kinds = ["backdrop", "prop", "particle"]   # art-pipeline.md 11.3: R0 backdrops and sprites;
                                           # validation reads it, IMG-2's test depends on it

[art.ocr]                   # art-pipeline.md 5.2, all to measure; IMG-3 sets them
detection_floor = 0         # detection confidence above which a text region blocks
min_glyph_px = 0            # glyph height on the smallest viewport the image is drawn at
recall_min = 0              # recall bar on stylised lettering for the self-hosted OCR model

[evals]
routing = 0.95
ops_first_try = 0.90
ops_after_repair = 0.98
safety_blocking = 1.0
judge_kappa_min = 0.6

[coverage]
rust_core_lines = 0.90      # schema, sim, script, lumen
rust_other_lines = 0.80     # render, art
ts_service_lines = 0.85     # agents, client, db, mechanics, server, from all tiers combined
mutation_changed = 0.70
```

The `[render3d.tier1]` to `[render3d.tier3]` and `[pack]` sections are in world-packs.md
section 7.3 and join this file with their values when the resource profiles of section 6.10 measure them. The
starting token and tool-call caps per class are releases-and-turns.md section 2.1's until P0-8
sets them. The cost and fuel lines are targets until the cassette pricing (TRN-9), the spike
(P0-4) and the blocks spike (P0-8) replace them. A change to `budgets.toml` needs the founder's
approval through CODEOWNERS.

### 6.9 CI tiers

| Tier | Time target | Runs |
|---|---|---|
| Pre-commit (`.githooks/pre-commit`) | Under 30 s | Format check, ESLint and `tsc` on touched packages, `cargo fmt --check`, clippy on touched crates, the suppression and import guard, codegen drift if `crates/schema` changed, unit tests of touched packages |
| Per commit | Under 15 min, parallel | Everything above in full; Rust unit and property tests; determinism per-commit tier; L3 integration; harness lockstep with 200 cassette sessions plus every committed repro plus 50 fault-injection sessions; e2e flows on Chromium desktop and phone with cassettes; size, instruction-count and work-unit budgets; `cargo deny`, `cargo vet`, `cargo machete`, `knip`; public API diff; migrations up from empty and from the last snapshot; spec examples and golden games compiled and run as block recipes; parity runs for any demo whose recipe changed; flows 20 to 22 on cassettes, flow 22 against workerd with one shaper profile; invariant registry complete |
| Nightly | Under 3 h | Full determinism matrix but the WebView apps, which the `devices` tier runs; harness concurrent with 5,000 sessions and faults; live re-record run; live new-turn sessions under the cap; e2e on three browsers with cassettes and once live; the full parity corpus; flow 22 across the shaper's profiles; kid personas on the live web app with the judge; a small flow set and the performance tapes on the lab devices once they arrive; fuzz one hour per target; throttled performance traces; reproducible-build check; real-KMS deletion test; mutation testing on changed files |
| Devices (`devices`) | Under 90 min | The WebView determinism suite: the matrix's tapes in the iOS WKWebView and Android WebView apps, nightly on two GitHub-hosted runners (iOS on a throwaway simulator on macos-15, Android in the emulator on ubuntu-24.04) and on the founder's Mac before each gate, on the shared simulator and an emulator (decided 2026-12-28) |
| Weekly | Under 12 h | Harness 50,000 sessions with an eight-hour soak and chaos schedule; fuzz eight hours; full mutation runs; full evals live, with the open-ended eval; one background build from a fixed brief once WPK-5 exists; the full device-lab run (PIL-4) once devices arrive; dependency updates as one PR |
| Release and milestone gate | Scripted plus manual | Everything above; device determinism and thermal runs; the written gate report |

The mutation suites run in parallel on CI (decided 2026-12-28). A job runs part of a tier by naming its suites in `WISHBOX_VALIDATE_ONLY` or `WISHBOX_VALIDATE_SKIP`, and a sharded suite runs over a matrix with `WISHBOX_SHARD=k/n`: Stryker as the chunks of `packages/config/mutation-chunks.ts`, which together cover every source line once, and `cargo mutants` with `--shard`. Each nightly shard keeps its own Stryker record, saved even when the job fails. The guard's tests run per-test under Stryker, except for the files they reach through a child process, and the whole-repo scan is left out of mutation runs.

### 6.10 The validation loop

One command validates the build at every stage, and everything calls it: the pre-commit hook,
CI on every push and pull request, the nightly and weekly schedules, the build workflow after
every merge, and each gate report.

- **One entry point.** `pnpm validate --tier <tier>` runs every suite that `harness/suites.toml`
  registers for that tier, in the order of section 6.9. A suite is a command plus its tiers, so
  the loop grows as units land and never needs a second runner.
- **The same everywhere.** CI's jobs (`.github/workflows/`) call the command with a tier and
  nothing else, so a green local run and a green CI run mean the same thing.
- **Run deliberately, once per milestone.** Full runs are expensive, so the build doesn't repeat
  them between steps (decided by Naib, 2026-12-25):
  - **During a milestone.** A unit's own agents run its tests and `--tier quick --changed`.
    After each merge the integration step runs `--tier quick --changed` only.
  - **At the end of a milestone.** When its last unit is merged, the workflow runs
    `--tier commit` once, then `--tier release` for the gate. Failures go to a repair batch
    for the units they implicate, and the full run repeats once after it. The gate report
    quotes the final run.
  - **What `quick` contains.** The pre-commit checks in full (not only touched files), Rust
    and TypeScript unit tests for what changed, and the native host build for x86-64 and aarch64,
    so the native build stays per commit as D1 and A1 require. It leaves out the session harness,
    the determinism matrix, end-to-end flows, mutation and evals.
  - **Direction of calls.** `.githooks/pre-commit` calls `pnpm validate --tier pre-commit`. The
    command never calls the hook, and `harness/suites.toml` registers suites, not hooks.
  - **CI.** Pushes and pull requests run `--tier quick`. The nightly schedule runs
    `--tier commit` and `--tier nightly` on main, so regressions surface within a day without
    holding up the build. Weekly runs `--tier weekly`.
- **Grows from the first unit.** Before the app exists, the end-to-end suites are engine-level:
  corpus recipes loaded, played to a win with recorded tapes and reviewed through
  `@wishbox/engine`, in `sim.wasm` and the native host. From APP-3 and TRN-1 the product flows of
  6.3 join, then the session harness, the determinism matrix, the budget gates and the evals,
  each as one entry in `suites.toml`.
- **Real by default.** Every suite follows 6.1: the real stack from `infra/compose.yaml`, the
  real wasm builds, cassettes for the model per commit and the live API nightly.
- **Readable results.** Each run writes `harness/reports/<tier>-<sha>.json` with each suite's
  result, time and any repro file, which the workflow and the gate reports quote.

**The weekly background build.** Once WPK-5 exists, the real job runner builds one small pack
from a fixed brief in a real sandbox, with every phase gate of background-builds.md section 3
running for real and the live model under the job's own time and dollar caps. The result is
reported as rates over runs: how many passed, in how many rounds, at what cost. A failed gate's
findings must be specific enough for the agent to act on in its next round. Until
WPK-5, the WPK-4 hand builds record the same figures.

**Resource profiles and the device lab.** Decided 2026-12-27: no reference devices are bought.
The tier lines in `budgets.toml` are checked on resource profiles, emulated environments the
harness runs on the build machine and in CI, and real-device runs use the family's own devices.
HAR-7 builds the profiles and PIL-4 builds `tools/device-lab` over them.

Each profile fixes six things, so a run on it is repeatable:

- **Engine:** Chromium, WebKit or Firefox through Playwright.
- **CPU:** a slowdown factor. Chromium applies it through the DevTools protocol. WebKit and
  Firefox run in a Linux container with a CPU quota (`docker run --cpus`), which also limits
  Chromium when the two are compared.
- **Memory:** the container's memory cap at the tier's device memory, with the page's heap and
  wasm memory measured against the `[memory_mb]` rows.
- **Graphics:** hardware, or software raster for tier 3 (`--disable-gpu`, so WebGL2 runs on
  SwiftShader).
- **Screen and input:** viewport, device pixel ratio and touch from Playwright's device
  descriptors, including a foldable in its folded and unfolded postures.
- **Network:** a throttled link through the DevTools protocol, and offline.

| Profile | Stands in for | Engines | CPU | Memory | Graphics | Network |
|---|---|---|---|---|---|---|
| `tier1-laptop` | Recent laptops | Chromium, WebKit, Firefox | 1x | 8 GB | Hardware | None |
| `tier1-phone` | Recent phones, folded and unfolded | WebKit (iPhone), Chromium (foldable) | 2x | 6 GB | Hardware | 4G |
| `tier2` | The iPad 7 and N4000 Chromebook class | Chromium, WebKit | 4x | 3 GB | Hardware | 4G |
| `tier3` | The Fire HD 8 class | Chromium | 6x | 2 GB | Software raster | Slow 4G |

These are starting values (estimate). HAR-7 calibrates each CPU factor with a fixed benchmark
scene, so the scene's frame time on the profile matches what published browser benchmark scores
predict for the class it stands in for, relative to the build machine. Until that calibration is
done, a number from a profile is reported as that profile's number, not as a device result. The
tier 3 first-load check (P0-6) already runs on the `tier3` profile's CPU and graphics settings.

Emulation leaves some things unmeasured: thermal throttling over a long session, low-end GPU
drivers, the browser closing tabs under memory pressure on a 2 GB device, and the Silk browser
on Fire tablets. Each gate report lists these as open until a low-end device is tested.

**The family devices** are the real-device check: the MacBook Pros (Chrome and Safari), the
iPhones (Safari and the WKWebView harness app of 6.7) and the Samsung foldable (Chrome, folded
and unfolded). They cover tier 1 and the touch, screen-posture and thermal behaviour the
profiles can't. `tools/device-lab` drives Safari on the Mac through WebDriver and Chrome on the
foldable over `adb` and the DevTools protocol. On the iPhone, a lab page runs the benchmark scene
itself and posts frame time, memory and state hashes to the local server. Sessions with Naib's
kids on these devices are test sessions (releases-and-turns.md section 1). Android WebView
beyond the foldable is covered by the emulator in the determinism matrix (6.7).

Coverage is measured, not chased: `cargo-llvm-cov` for Rust and V8 coverage merged across unit,
L3, harness and e2e runs for TypeScript, against the `[coverage]` lines. UI apps have no line
gate; their gate is the e2e flows.

### 6.11 Agent tracing and evaluation

Decided 2026-12-26. The agents are what the children talk to, so every turn is traced from the
first model call, and evals start with the thin slice in M1 rather than waiting for the full
suites in M3.

**Tracing (HAR-11).** Every turn writes one trace: a tree of spans from the turn through the
router, context assembly, each model call, each tool call, validation, Lumen and the commit, with
W3C trace ids that OPS-3 later exports to Tempo (O2).

- A model-call span records the role and turn class, the backend (Claude CLI, Codex CLI or API,
  D27), the model id, the prompt template id and content hash, the hashes of the system prompt and
  tool list, input, output and cache tokens, the cost in API dollars, time to first token and in
  total, the stop reason, retries, and the request and response bodies after the scrubber.
- A tool-call span records the tool, its input, the size and outcome of its result, its duration
  and any error. The turn's spans also carry the recipe hashes before and after, the ops, Lumen's
  verdict with `review_config_hash`, every fallback taken and the budget left.
- Traces live in the family's own Postgres and object storage under the same retention and
  deletion rules as turns; the deletion oracle in section 6.2 already covers them. Bodies hold
  scrubbed text only once TRN-2 lands; before that, only test and founder data exist.
- `wbx trace <turn>` prints the tree with costs, writes a static HTML view, and converts a trace
  to a cassette, so any session at home replays offline. APP-7 shows the same view.
- Every prompt and system prompt lives in `packages/agents/prompts/` and its hash is on every
  span, so a result always names exactly what ran.

**Evaluation (HAR-12, then HAR-9 and HAR-13).**

- The runner scores from traces as well as outputs: tool-call validity, loop depth, repairs,
  fallbacks, and cost and latency per step, so a turn that reaches the right recipe the wrong way
  shows up.
- Judges follow D27: Claude through `claude -p` as the primary judge and Codex as an independent
  second judge, both calibrated against the founder's labels, with their agreement reported.
- The commit tier replays the suites on cassettes with no model calls and fails on a regression
  against the last approved baseline. Nightly runs a stratified live sample under
  `eval_run_cap`; weekly runs everything live (section 6.9).
- Any failing turn at home, founder report or harness finding becomes a candidate item drafted
  from its trace. The founder approves it (O14), and an approved item is never removed.
- A nightly job samples the day's real turns, judges them with Codex and writes a dated report
  (`harness/reports/agents-<date>.md`, later APP-7): validity, intent, safety flags, cost per
  class, loop depth, and p50 and p95 latency, marked not representative while on the CLIs.
- Every report names the models, prompt hashes, backend and `review_config_hash`, and compares
  with the last approved baseline.

---

## 7. Agent execution

### 7.1 How a unit is built

1. **Interfaces first.** Every crate and package's entry file and public types are frozen at
   P0-3. A unit that needs an interface change opens a small interface PR first; the founder
   approves it; `cargo public-api` and `api-extractor` snapshots move with it. Adding the items
   a unit's own row names is approved in advance (decided 2026-12-29): the tests agent adds the
   exports, the API snapshot lines and placeholder bodies in the tests commit, and the reviewer
   checks the change only adds. Removing or changing an existing export still needs the PR.
2. **Tests first, by a different agent.** A test agent reads this plan, the ADRs and the
   frozen interfaces, and writes the unit's tests and any new harness oracles on the unit's
   branch. They must fail for the right reason (an assertion, not a compile error outside the
   unit's files) before implementation starts. A tests commit may therefore hold tests that fail
   on purpose (decided 2026-12-30): the pre-commit hook passes a commit whose message starts
   with the unit id and `Test` when every failing test is in a test file that commit adds or
   changes, and still fails it on any other failure. Until the hook does this, a tests agent
   whose red test the hook rejects commits it together with the smallest build change that makes
   it pass, names that change in its notes and reports that commit as the tests commit; the
   reviewer checks the build lines in it.
3. **Implement.** A build agent in its own worktree implements until the unit's tests and every
   applicable CI tier pass. It may not edit the tests, `budgets.toml`, the corpus's expected
   verdicts, cassettes, `known-failures.toml` or `exceptions.toml`. The tests agent reports the
   commit its work ends at, and the reviewer runs `guard --protected <that commit>` on the unit's
   branch: any later change to those files fails review. The check is structural, with no commit
   trailers and no dependence on pull requests (decided 2026-12-25, with the one-branch rule).
4. **Verify.** A reviewer agent that wrote neither tests nor code checks the branch against the
   unit's acceptance criteria and the standard done criteria, runs the tiers itself and reports
   evidence per criterion.
5. **Integrate.** Verified branches are rebased and merged in dependency order; the per-commit
   tier runs on `main`; `.docs/plan-status.json` records the unit as done.

### 7.2 What the founder approves

- Phase 0 ADRs and every later ADR.
- Interface changes, `budgets.toml`, corpus expectations, cassette additions, `exceptions.toml`,
  new dependencies (CODEOWNERS).
  A unit registering its own new package is approved in advance (decided 2026-12-30): its
  entry in `pnpm-workspace.yaml`, the lockfile change that follows from that or from an approved
  dependency, an `allowBuilds` entry for an approved dependency, its chunks in
  `packages/config/mutation-chunks.ts` and a root `package.json` script that its row or tests
  name. The reviewer checks these only add and switch no check off; `guard --protected`
  listing them is expected. Any other change to those files still needs approval.
- The five milestone gates: G0 (Phase 0), G1 (the engine runs the two slice bases, the goose's
  top-down collect game and Lantern Peaks, a typed sentence becomes a playable game, and the first family playtest has run on it, PIL-7), G2 (Lumen and mechanics on real games), G3 (a kid can make, change
  and play a game in the wave 1 families), G4 (ready for families, one of the eight R1 gates in releases-and-turns.md section 1.4). The R0 checks
  after G3 and the R1 and R2 gates are releases-and-turns.md section 1's, proposed there. The
  workflow also stops at the LIVE gate after G4, which opens live play at home (L1) and with
  friends (L3) once LIV-3 to LIV-5 pass (O27). Each gate
  has a report with measured numbers, a preview deployment to try, and the open decisions it
  raised. Approval is recorded in `.docs/plan-status.json`; G0 and G1 block: the workflow won't start the next milestone's
  units until the founder approves them. From G2 on, gates don't block (decided by Naib,
  2026-12-25): the workflow writes the report, records the gate under `reported` and carries on,
  and the founder reviews the report while the next milestone builds. Listing a gate under
  `rejected` stops the build at its next run until the rejection is resolved.

### 7.3 Standard done criteria

- All applicable CI tiers green; no new entry in `exceptions.toml` or `known-failures.toml`.
- Public API diff empty or matching an approved interface PR.
- Budgets met; coverage and mutation floors met on changed code.
- No file outside the unit's allowed paths changed.
- The reviewer agent's report shows evidence for each acceptance criterion.

- Every unit that adds or changes something a kid, a grown-up or the app can do adds or extends
  its end-to-end coverage in the same branch: a flow in `harness/flows`, an action or oracle in
  `harness/sessions`, or an engine-level flow, registered in `harness/suites.toml`. The reviewer
  checks that the coverage exists and that `pnpm validate --tier quick --changed` passes on the
  branch. The full suite runs once at the end of the milestone (section 6.10).

### 7.4 Repo conventions for agents

`CLAUDE.md` at the repo root holds short examples of each pattern (an error type, a property
test, a harness oracle, a Solid component, a handler), the commands for each tier, the import
rules and the list of files agents may not edit. It points to this plan and to
[monorepo.md](monorepo.md) rather than repeating them.

### 7.5 Risks

| Risk | Mitigation |
|---|---|
| The mechanics spike misses on speed or model reliability | Phase 0 exit criteria and the fallback order in section 4.3; the module library reduces how often new code is written |
| The model can't write valid block recipes from open prompts | P0-8 measures it before anything freezes; the miss rule in section 4.3; the `new-game` version 1 path works from bases even when version 2 fails |
| Lumen can't keep up with composed rules | Goals outside the checkable subset fall to Sampled (D4); families open only when their providers pass (O7, O24) |
| Interfaces drift as agents improve signatures | Frozen entry files, API snapshots in CI, interface PRs approved by the founder |
| Tests confirm what the code does | Separate test and reviewer agents, oracles from the plan, mutation testing, no mocking libraries |
| Agents change expectations to pass | Expected verdicts, goldens, cassettes and budgets are CODEOWNERS'd and blocked on build branches |
| Determinism broken quietly | Clippy bans, per-commit cross-target traces, native-equals-wasm check, counting allocator |
| Duplicate implementations in TypeScript | `schema.wasm` is the only apply and hash; import rules; a test that nothing outside `packages/engine` loads wasm |
| The founder becomes the bottleneck | Five gates instead of ten parts; automated unit acceptance; reports with numbers and a preview to try; the calendar is sized on founder throughput (O25) and re-planned at G1 from the measured figure (section 5.3.7) |
| Cassettes go stale on every prompt edit | Strict keys with a clear re-record message; nightly re-record PRs; prompt pack version in the key |
| Devices arrive late | Throttled profiles stand in, and every report says so; device runs are a G4 requirement, not G1 |
| Eval labelling falls behind | Labelling starts in Phase 0 at about 4 hours a week; agents draft; first ship uses absolute bars |
| Legal or consent provider delays | Counsel engaged in Phase 0; consent (DAT-6) is the first M4 unit, so it's tested well before G4; the pilot can't start without it, so it is on the M4 gate |
| Long agent sessions lose context | Units of 2 to 8 days with a brief of this plan's row, the ADRs and the interface files; status in `.docs/plan-status.json` |

### 7.6 Running the workflow

[build-workflow.js](build-workflow.js) is a draft and has not been run. Before the first run,
in this order:

1. Create the repo at `~/Documents/code/wishbox` with `git init` and the layout in
   monorepo.md. Copy `spec/` from the design workspace's `.docs/` into `.docs/spec/` (the live
   specs), this plan into `.docs/build-plan.md`, monorepo.md into `.docs/monorepo.md`, and the
   rest of the design workspace's `.docs/` into `.docs/design/`, which is the archive. Create `.docs/plan-status.json` with
   `{ "done": [], "gates": [] }`.
2. **Write the Phase 0 ADRs outside the workflow (P0-1).** One drafting session per ADR in
   section 4.2, each writing `.docs/adr/NNN-<slug>.md` from this plan and the spec it names: the
   decision, the reason, what it rules out and the test or gate that checks it, with every
   Proposed (pending Naib) item either settled or listed as still open with its default. Naib
   reviews and merges each one and adds its id to `done` (`ADR-001` to `ADR-022`).

   **The gate is split** (decided by Naib on 2026-12-25). The engine ADRs, 001 to 005, 010,
   011 and 019 (the naming freeze), let Phase 0 start and freeze interfaces; P0-1 counts as
   done once all eight are in `done`, and the workflow refuses to start before then. Every
   other ADR gates only its own lane. **Decided (Naib, 2026-12-31, ADR 020):** the mapping
   below, with ADR 020 (the calendar) gating every unit in M2 and later.

   | Lane | Waits on, beyond the engine ADRs |
   |---|---|
   | Phase 0 units, SCH, SIM, MEC | Nothing |
   | LUM | 016 |
   | REN | 012 |
   | DAT | 006, 007, 008 |
   | TRN | 017, 018 |
   | IMG | 014 |
   | LIV | 009 |
   | WPK | 015 |
   | APP | 012, 013 |
   | HAR | 021, 022 |
   | OPS | 008, 021 |
   | CON | 022 |
   | PIL | 017 |

3. **Sync the workflow with the plan.** `UNITS` and `GATES` in build-workflow.js mirror
   sections 4.1, 5.2 and 7.2, with TRN-11 split into TRN-11a1, TRN-11a2 and TRN-11b and the later-wave
   rows named LUM-2L, LUM-6L, LUM-12L, LUM-14L, CON-1L, CON-7L and CON-8L. Any edit to those
   sections updates the file in the same change. Each run starts with a sync check that
   compares the two and stops on any difference.

**One branch.** Everything is built into `main`, which is the only branch that lives on and the
only one pushed (decided by Naib, 2026-12-25). A unit's agents hand work to each other on a
temporary local branch, `unit/<id>`, in their own worktrees; the integration step merges it into
`main`, deletes it and pushes `main`. Docs and plan edits are committed to `main` directly.

Each invocation then starts every unit as soon as its dependencies are merged, up to three at once
(decided 2026-12-25, cut from five on 2026-12-29; `args.parallel` raises it on a bigger machine), ready units on the chain to the family playtest (TRN-11c2 and every unit it depends on, directly or not) first, so the playtest comes as early in M1 as its dependencies allow (decided 2026-12-28), checks that the slice can be played as soon as TRN-11b merges (on the laptop) and again when TRN-11c2 merges (on the family devices), and reports how to start it so Naib can play it straight away (decided 2026-12-28), merges each one as it passes, and
stops at the next founder gate, at a founder action not yet recorded (P0-7 may finish after G0), or at a unit that
still fails verification after two repair rounds (added 2026-12-25). In a repair round the tests
agent fixes the test side first, then the build agent fixes the code, then a fresh reviewer checks
again; the build agent still may not change tests or budgets. P0-8 runs as a spike: throwaway code under `spikes/P0-8/` and a
report with its measurements. The gates are G0 to G4 plus the R0 checks between G3 and G4 and
the LIVE gate after G4, which opens live play at home (L1) and with friends (L3) once LIV-3 to LIV-5 pass (section 5.2, O27). The workflow starts M4 units only after the R0 checks are approved,
so the wave 2 parity work that section 5.3.5 places in the R0 weeks is started by hand if Naib
wants it there. Approving a gate means adding its id to `gates` in `.docs/plan-status.json` and
committing.
