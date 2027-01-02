# Plan review fixes, status 2026-12-24

This is the status of the fixes for [plan-review-2026-12-24.md](plan-review-2026-12-24.md). Each finding was fixed in the specs under `spec/` and the docs that cite them, then checked again by a separate verification pass. A finding counts as fixed only when that pass found no high or medium contradiction left. Low-severity nits found during verification are noted, but they don't keep a finding open.

## How we got here

1. **First pass.** 14 of the 25 findings were fixed and 11 were open.
2. **Second pass.** It closed the gaps the table named for those 11.
3. **Third and fourth passes.** A verification pass and a cross-document consistency check found more gaps in H2, H4 to H7, H11, H12, M1, M2, M4 to M8 and M10 to M13, and these passes closed them. They also fixed cross-document problems that belonged to no single finding: ranked `controls`, the refill spawner's `limit`, `Ref<"text">` text fields, stat overrides keyed by stat, id paths in validation errors, sensors and `grid` cells, bag item indices, the live-layer timing in engine-flexibility.md 12 item 8, and a bad section reference in lumen-composed.md.
4. **Test strategy fold-in.** The test additions the 2026-12-24 scope needs (block recipes as fixtures and the parity oracle, the open-prompt eval, two-client online play against workerd, the art pipeline, world packs, background builds and multi-seat tapes) now live in build-plan.md section 6. e2e-testing.md explains them in plain terms, says build-plan section 6 wins where the two differ, and its section 6 table says where each addition lives.
5. **Verification of 2026-12-24.** A separate pass checked all 25 findings against every doc, and a critic read across them. Its result was 17 fixed and 8 open (H5, H12, M1, M2, M4, M6, M7 and M10), plus four critic findings.
6. **Closing pass, 2026-12-24.** The edits the verification pass listed for the eight open rows and the four critic findings are now made. The table shows the result: **25 fixed.** The eight rows marked "Fixed (closing pass)" haven't been re-checked by a separate verification pass yet.

Nothing is built yet, so every fix is a document change, and every number in these docs is an estimate or a proposed default unless it says otherwise.

## Findings

| Id | Status | Where the fix lives | What remains |
|----|--------|---------------------|--------------|
| H1 | Fixed (verified) | build-plan.md header, 1.2, 1.4 (D20 to D26), 2.4, 3.1, 3.4, 4.2 (P0-1 ADRs), 5.3; build-workflow.js gate on P0-1; superseded banners on older docs | Nits: engine.md open decision 5 calls the split 3D build "lazily loaded", where rust-core-structure.md decision 2 says a game loads one of two complete builds. game-taxonomy.md line 87 and engine-flexibility.md 12 item 1 count `end` as a goal action, against D20 and rules.md 3.1. production-plan.md line 245 describes the old E9. |
| H2 | Fixed (verified) | spec/rules.md (1, 2.1, 2.2, 3, 4, 5, 9, 11, 12); things-and-players.md 7.4; build-plan.md 3.1 | Nits: rules.md open decisions print 26 before 25. rust-engine-walkthrough.md around 380 to 392 simplifies tombstones and leaves States transitions out of the cascade sketch. rules.md 3.1 could say outright that end-only rules don't make a goal game, since engine-flexibility.md 219 and lumen-composed.md 5.1 count `end` in goal records. |
| H3 | Fixed (verified) | spec/things-and-players.md (2 to 6, 9); rules.md 1.2 and 12 | Nit: things-and-players.md 9.2 describes the walkthrough's naive edit in the present tense; walkthrough-goose.md 9.6 now has the correct edit, so it should say "original version". |
| H4 | Fixed (verified) | spec/kernel-contracts.md 4 and 5; build-plan.md 3.4, SIM-3, SIM-7, ADR 011; 3d-readiness.md; eng-doc 02, 03, 11, 12, 14; design-doc 0, 6.2, 6.6 | Nits: build-plan.md O10 says camera-fixed seats include every 2D game (the spec only says the 2D pilot games). live-play.md 4.3 doesn't say how a client sends or receives seat events. build-plan.md 3.4's Tapes paragraph omits choice. eng-doc R10 and 7.7 give only the 2D viewport. kernel-contracts.md 4.3 states `lateJoin` as contract where things-and-players.md 5.5 labels it proposed. |
| H5 | Fixed (closing pass) | spec/lumen-composed.md (2, 3 to 8, 10, 11); rules.md 11; things-and-players.md 9.3; build-plan.md D1, D4, D10, O22, 3.6, LUM rows; walkthrough-goose.md 7 and 9.1; demo-gaps-2d.md; engine-flexibility.md Appendix A.2 | lumen-composed.md 2 now describes engine-flexibility.md 9's per-atom facts in the past tense, engine-flexibility.md Appendix A.2 cites lumen-composed.md 5.1 and 7.2, and case G7 is fixed (Critic findings 1). |
| H6 | Fixed (verified) | spec/releases-and-turns.md 7 and 8; modules-and-blocks.md "To measure"; mechanics-as-code.md; things-and-players.md 12; build-plan.md P0-8, TRN-11a and b, 4.3, 5.3.5; build-workflow.js | Nit: releases-and-turns.md 5.6 says "the spike" without naming P0-4 and P0-8, as build-plan.md line 1572 does. |
| H7 | Fixed (verified) | spec/releases-and-turns.md 2 to 6; engine-flexibility.md 7.1; build-plan.md 2.4, 3.7, TRN-4, TRN-7, TRN-8, ADR 018, budgets.toml; eng-doc 11.1 and 14 | Nits: engine-review.md 5.1 has no dated note pointing to releases-and-turns.md 3. production-plan.md line 118 keeps the `spec.write` sentence that releases-and-turns.md 9 says goes (it sits under a superseded banner). model-language.md 2 leaves new-game version 1 out of the no-tools classes, and 3 says version 2 is offered "when it passes review" rather than at the end of the round. |
| H8 | Fixed (verified) | spec/kernel-contracts.md 3; build-plan.md D9, D13, B8, ADR 010, SIM-11, LUM-2L; eng-doc 14 Q8 | Nits: engine-review.md has no banner pointing from its two-build Rapier plan to kernel-contracts.md 3. demo-gaps-3d.md 5 suggests Rapier with no pointer to the deferral. build-plan.md's cut 2 heading says "Rapier later", which reads as scheduled. |
| H9 | Fixed (verified) | spec/kernel-contracts.md 2; rules.md 4.1, 4.2, 10.1; engine-flexibility.md 5.4; things-and-players.md 4.2; engine.md 6.3; build-plan.md B7, D13, B8, SIM-5 | Nits: engine.md 6.3 says instances run in spawn key order within a phase, where kernel-contracts.md 2.3 moves bodies in slot order. engine-flexibility.md 5.2 says responses are per pair of modes, not classes. rules.md 4.3 and things-and-players.md 4.3 leave `kind` out of the contact sort key. |
| H10 | Fixed (verified) | spec/releases-and-turns.md 1; build-plan.md O7, O27, O28, D24, ADR 017, 5.3.5; engine-flexibility.md 7.2; live-play.md 2; art-pipeline.md 8 | Nits: build-plan.md O28 says D24 defers child-directed terms "for the home build only", which isn't D24's wording. platform.md lines 764 and 800 still give the old pilot ages under a general banner. releases-and-turns.md 9 says "G4 is the R1 gate" where it is one of eight. |
| H11 | Fixed (verified) | spec/live-play.md 2, 3, 8, 9, 10, 11; build-plan.md O1, O2, O7, O27, DAT-1, LIV-1 to LIV-5, ADR 009; eng-doc 9; kernel-contracts.md 7; build-workflow.js `UNITS` | None. engine-flexibility.md 11.3's "inputs and session state only" is a short summary of live-play.md 8.2 and points to it. |
| H12 | Fixed (closing pass) | build-plan.md 2.4 (Delivery plan row), 5.2 and 5.3 (draft ADR 020), O21, O24 to O28; game-taxonomy.md 5; engine-flexibility.md 12; build-workflow.js; design-doc 0, 1.2, 1.4 and 19 (src and design.html) | design-doc 1.2 and 19 carry superseded notices pointing to build-plan.md 5.3, and design-doc 0's list names them. design-doc 1.4 now says build-plan.md is the plan of record for scope and that the approved 46-week calendar stands until Naib accepts the re-baseline. build-plan.md 2.4's Delivery plan row names design-doc 1.2 and 19. The PDF was rebuilt with build.cjs on 2026-12-24 (71 pages). The wave 2 parity naming is fixed (Critic findings 2). Nit left: build-workflow.js has CON-7L depend on LUM-6L, which 5.2's row doesn't list. |
| M1 | Fixed (closing pass) | spec/kernel-contracts.md 1 (1.4, 1.5, 1.6 and decision 5); build-plan.md A9, 2.4 World unit row, 3.6, E9, E10, SIM-5, SIM-8, LUM-14, CON-1, SCH-1, SCH-9; releases-and-turns.md 7; engine-flexibility.md 13 item 8 and Appendix A; walkthrough-goose.md | build-plan.md A9 now gives the pointer as i32 in 1/256 of a unit and the 4,096-unit bound as coming from f32 precision (kernel-contracts.md 1.5). The 2.4 World unit row states the 48 px per unit conversion, as E10, SIM-8 and CON-1 already did. Nit left: kernel-contracts.md decision 5 words the 1% and 2% tolerances differently from 1.6. |
| M2 | Fixed (closing pass) | spec/things-and-players.md 1, 7, 9.2; rules.md 1, 2.1, 3.2, 8; modules-and-blocks.md 3.2, 6.1, 7; kernel-contracts.md 2.5; engine-flexibility.md 5.3; build-plan.md 3.1, 3.2, C9, E1, SCH-1, SCH-2; rust-engine-walkthrough.md 10 | rust-engine-walkthrough.md 10 is marked illustrative and points to build-plan.md 3.1 and 3.2. Its `Op` enum has the four stored ops (`Set`, `Add` with `after`, `Remove`, `Module`) and no numeric index; `apply` changes no id or rank beyond what the op itself allocates (things-and-players.md 7.1 and 7.2); `Recipe` has `format`, `meta`, `events` and `text` beside the blocks. The `Pins` comment now names the pack id, hash and sim hash (the M7 nit). |
| M3 | Fixed (verified) | spec/modules-and-blocks.md 3 to 8; things-and-players.md 7.1, 7.2; releases-and-turns.md 2.2, 2.3; kernel-contracts.md 4.4; build-plan.md B14, C2, C7, C10, C12, MEC-4 | Nits: modules-and-blocks.md 5.3's `mechanic` scope summary is shorter than releases-and-turns.md 2.3. Neither walkthrough-goose.md 9.4 nor rules.md 4.4 says whether the load-time `becomes` report applies to a probe's setup. eng-doc 5.5 and 5.6 still show the old probe form under the section 14 stale table. |
| M4 | Fixed (closing pass) | spec/live-play.md 4.2, 5.1, 5.3, 5.4, 9, 11; engine-review.md 7.3; world-packs.md 7.1; build-plan.md 6.8 `[rollback]`, B13, LIV-4; eng-doc 11.2 | The derivation in 5.3 puts `tier2@30` on tier 3's K and X, so 4.2, 5.3 and 9 were right. live-play.md 5.1 now takes the floor and P from the seat's profile, with a four-column table, and the D formula, 5.4, the section 9 tests and open decision 16 say profile. Both `[rollback]` blocks are keyed `tier1@60`, `tier2@60`, `tier2@30` and `tier3@30`, with `tier2@30` at floor 6, K and P 5 and X 12 ms. |
| M5 | Fixed (verified) | spec/live-play.md 6, 8.5 and 11; build-plan.md A5, 6.7, P0-4, P0-5, P0-6, SIM-9, HAR-6, LIV-3, ADR 009; eng-doc 02, 12 and 14; monorepo.md | The earlier world-packs.md citation nit is fixed. Nits: production-plan.md line 440 and eng-doc 13 (src and design.html) still say "all six targets". monorepo.md decision 6 reads as if P0-4's edit were outstanding. |
| M6 | Fixed (closing pass) | spec/art-pipeline.md 5, 7 to 12, 16, 17; build-plan.md D15, F2, 3.2, 3.3, ART lane, budgets.toml; engine-flexibility.md 8.2, 8.5; engine.md 13.3; engine-review.md; model-language.md 7 and 8 | art-pipeline.md 17's still-open items are 26 to 28 (Critic findings 4). Its 16.1 D15 row now matches build-plan.md's live D15, batch-mode sentence included, and says build-plan.md owns the row. model-language.md 7 and 8 say textures are R2 only for a kid's turn, with backdrops, props and particles in R0 and R1, and that pack builds may make them offline. |
| M7 | Fixed (closing pass) | spec/world-packs.md 1, 3, 4, 7, 8, 9; kernel-contracts.md 2.2 and 4.2; things-and-players.md 8.1 and 8.2; model-language.md 5; rules.md 1; build-plan.md 3.1, 3.3, 3.4, 3.8, 6.8, WPK-1; engine.md; background-builds.md 4 | background-builds.md 4's Performance row gives 16.7 ms on tiers 1 and 2 at 60 Hz and 33 ms on tier 3 at 30 Hz, as world-packs.md 7.3 does. The `Pins` nit in rust-engine-walkthrough.md is fixed. |
| M8 | Fixed (verified) | spec/ui-and-brand.md 2.1 to 2.8, 7, 9; kernel-contracts.md 4.2, 4.4, 4.6; rules.md 1, 4.1, 4.2; things-and-players.md 5.4, 7.1; lumen-composed.md 10.1; build-plan.md 3.1, 3.3, 3.4, APP-9, REN-1, REN-7, LUM-6, LUM-6L; engine-flexibility.md 5.3, 5.4, 9; game-taxonomy.md 5; model-language.md 2; rust-engine-walkthrough.md 9 | Nits: ui-and-brand.md 2.4 doesn't say how the host maps a u16 option index to an option id, or what `options` holds for `bag` and `code`. rust-engine-walkthrough.md's `OptionView` comment says "option id". things-and-players.md 5.4 leaves `alphabet` out of the `code` fields. |
| M9 | Fixed (verified) | spec/rules.md 10; modules-and-blocks.md 5.2; game-taxonomy.md 4; build-plan.md SCH-9, SCH-10, CON-4, step 6a | Nits: the `fiction` row in rules.md 10.3 doesn't say the checker confirms exactly one correct option. SCH-9's registry entry shape has no `random` flag, which rules.md 10.1 reads (no such atom exists yet). rules.md 10.3 has no duplicate-question check, which superseded platform.md had. |
| M10 | Fixed (closing pass) | engine-flexibility.md 5.4, 6, 12 item 6, 13 item 6, Appendix A; spec/rules.md 8; things-and-players.md 3, 7.1, 8.1, 8.5; kernel-contracts.md 2.1, 2.4, 2.5; ui-and-brand.md 2.3; lumen-composed.md 7.2; build-plan.md 2.4 closing paragraph, 3.1, SCH-1, SCH-9, SCH-10, SIM-6 | engine-flexibility.md 6, 12 item 6 and Appendix A's intro name the same three preconditions (registry entries in SCH-9, the `cell` field in SCH-1, the stored `resolved` under layout `version: "0"` in SCH-10), and 13 item 6 says the rules.md lines are in place. The precondition list no longer counts the `code` and `bag` schemes, which Appendix A doesn't use. Appendix A.1 prints `version: "0"` with a comment matching things-and-players.md 8.1. build-plan.md 2.4 now says Appendix A replaced an excerpt that hid the waves in an opaque atom. |
| M11 | Fixed (verified) | spec/things-and-players.md 8.1 to 8.5; world-packs.md 3.1, 3.5; build-plan.md 3.1, 3.2, 3.3, E4, SCH-1, SCH-2, TRN-5, SIM-6; model-language.md 4 | None blocking. things-and-players.md 8.3 doesn't say whether a `set` on a spawner's rank re-writes `placed`. |
| M12 | Fixed (verified) | spec/ui-and-brand.md 3 to 6 and 8; worlds.md; talk-to-make.md; product-walkthrough.md; production-plan.md 4.1, 5, 6; model-language.md 5, 8, 9; build-plan.md D26, ADR 019, O7, O24, 2.4, 3.4, SIM-7, CON-7, CON-7L; monorepo.md | The kid-facing names sweep waits on ui-and-brand.md decisions 10 and 12. Nits: art-brief.md still casts the eight ghosts as game-making roles with no banner. model-language.md 8 says "overlays" where ui-and-brand.md 8 says "panels". ui-and-brand.md 4.3 hasn't named the explore-and-find base game, which O24 puts in wave 1. |
| M13 | Fixed (verified) | spec/rules.md 3.1 and 11; lumen-composed.md 5.1; game-taxonomy.md 2; engine-flexibility.md 7.2 and 9; build-plan.md O19, O22, D4, D10 | None blocking. model-language.md 91 says "claims" where rules.md says "can claim". build-plan.md O19's last sentence still calls the ranked-end question open under O22. |

## Still open

None. The closing pass made the edits the verification pass listed for H5, H12, M1, M2, M4, M6, M7 and M10 (see their rows). A separate verification pass then checked those eight rows and the four critic items. It found two leftovers, both fixed: the build-plan.md 5.3.3 wave 2 row now names CON-8L and LUM-14L counted in M4, and background-builds.md section 4 now owns the pack frame-time lines instead of citing world-packs.md 7.3, which doesn't hold them. The design-doc PDF was rebuilt. Low and left as is: design-doc src/05-architecture.html and src/13-services.html still mention Temporal, covered by section 0's rule that build-plan.md wins (D2).

## Critic findings

The critic read across the docs after the verification pass. All four were medium severity, and all four are now fixed.

1. **Case G7 tested nothing** (lumen-composed.md 11.2; walkthrough-goose.md 7.1; engine-flexibility.md 13 item 16; things-and-players.md 9.1). G7 compared G1 with itself. Fixed: G7 is now G1 with things-and-players.md 9.1's `stat-changed` win, expected to give the same goal record as G1.
2. **Wave 2 parity units named two ways** (build-plan.md 5.3.3 wave 2 row and 5.3.5 calendar row). Fixed: both name CON-8L and LUM-14L and count them in M4.
3. **Temporal still stood in production-plan.md 7.** Fixed: the line now says a Postgres job table replaces Temporal (build-plan.md D2) and is marked as changed on 2026-12-24.
4. **Two decisions numbered 25 in art-pipeline.md 17.** Fixed: the still-open items are renumbered 26 to 28.

## Decisions for Naib

Each item below is a default labelled Proposed (pending Naib) in the file named. Agents build against these defaults until you answer (build-plan.md O20). Section numbers point to the full wording. The list was refreshed on 2026-12-24 against every doc that carries the label, and numbers follow each spec's own open decisions list.

### Most consequential

1. **Calendar re-baseline** (build-plan.md O21, ADR 020): about 71 weeks to R0 and about 91 to G4, against the approved 46, at O25's throughput of 2.5 unit-days per working day. The 46-week calendar stays the approved one until you approve this.
2. **Spec authority** (build-plan.md O18): where a spec and the build plan disagree, the spec wins.
3. **Three releases** (releases-and-turns.md 1, items 1 to 8 and 17): R0 for your own kids with no consent flow, R1 for about 50 children from other families with verified consent, R2 public launch. Provider terms become an R1 gate rather than an R2 one (item 1), and the age band is 7 to 12.
4. **Live play timing** (build-plan.md O27, live-play.md 1): no live play in R0; G4 needs ghost runs across families only; LIV-3 to LIV-5 come after G4.
5. **Family waves** (build-plan.md O24, game-taxonomy.md 1): wave 1 is jump and run, explore and find, catch and dodge, and sneak and escape, on the 2D modes and `char3d`.
6. **Kid-facing names** (ui-and-brand.md 10 to 16): Tick for the playtester, Hatch for the builder, Lumen engineering-only, Boo retired as an app voice. The project itself was renamed Wishbox in code and formats on 2026-12-25 (decided).
7. **Blocks spike targets and US$150 spend cap** (releases-and-turns.md 14).
8. **Sandbox opt-in with `meta.goal: "none"`** (rules.md 11, build-plan.md O19 and O22).

### spec/rules.md
1. Same-step win and lose for one side: the win stands.
2. Caps: 8 waves, 1,024 firings and 4 transitions per machine per step; 12 levels and 64 nodes per condition.
3. Rule phases `first`, `main`, `last`, and priority `Range(-10, 10, 1)`, higher first.
4. Breadth-first waves.
5. A symmetric touch fires once per pair.
6. The condition text form is never stored.
7. A removed thing's slot contents go with it.
8. Random reward after a skill event: warning in the pilot, rejected once shared.
9. Text caps per age band (10.2).
10. Quiz answer sources and the second-check model.
11. Sandbox opt-in with `meta.goal: "none"`.
12. `becomes` takes its previous value from load.
13. `becomes` with `each`, per member.
14. A quantifier body binds `self` to the member.
15. Ordered collections with unique ranks, rank as both order key and random stream key.
16. Paying a stat for a chance is rejected even with a skill event between.
17. A quiz-like `choice` is marked `graded: true`.
18. `touch` raised once per contact, at the start of overlap.
19. `in-state` on a template without that machine is false.
20. `choice` takes `control`, `verb` and `option` filters.
21. Bag rows in schedules and `schedule-idle`.
22. Numeric action parameters may take `Num` expressions.
23. The module pass counts as one wave; a cross-step cycle through a module is rejected.
24. A module declaring `random` is a random node for the reward lint.
25. `hit` and `crushed` as registered contact events.
26. `option` on `choice` takes its type from the Control's scheme (`Num` for `code`, `Ref<"option">` for `choose` and `palette`), and a code answer is a `code(...)` literal.

### spec/things-and-players.md
1. `players` is a top-level section, not a twelfth block.
2. 4 seats per recipe in the pilot, 8 reserved in the ABI.
3. CPU seats (`by: "cpu"` or `"either"`).
4. All seats join at step 0; no late joins in the pilot.
5. A leaving seat keeps its instances and its row reads `left`.
6. Named instances can be removed and respawned.
7. Tags fixed per template.
8. Owners of spawned instances inherited from `self`, then `instigator`.
9. Instigator of a contact is the owner of the later-created party.
10. Empty selectors do nothing.
11. Game-defined events declared in a top-level `events` collection.
12. One ordering field, `rank`, allocated by the schema.
13. No `priority` for transitions and behaviours.
14. A model-only `rename` op.
15. `pins.generators` dropped.
16. Re-resolution uses the current generator build only.
17. Kid drags stored as overrides.
18. Start spawns resolved at op time and stored.
19. Dangling anchors repaired by the model, or by the fix search for studio edits.
20. Generators make 8 fair-ordered seat start points.
21. `hero` reserved and existing tags migrated.
22. Ranks and id hints for teams, bag entries, weighted lists, combine rules and graph edges.
23. Opaque values as a kind of array (module `moves` live in source).
24. Keyed `collide` entries, overlays and panels; ranked Control options and palette entries.
25. Probe ids written on the module entry.
26. Spawner `limit` counts the spawner's own live instances; a tick at the limit is skipped.
27. Fixed tuples (`Vec3`, ranges) as the fourth kind of array, with a scalar shorthand for ranges.
28. Text fields store `Ref<"text">` ids; a draft literal moves into the `text` table.
29. Stat overrides keyed by the stat they name.
30. Library look names as registry atom names.
31. Start-spawn positions in the spawner's `placed` list.
32. Pack-space provenance (`params` empty, `seed` for start spawns only).

### spec/kernel-contracts.md
1. 48 pixels per unit; 2D viewport 20 by 11.25 units.
2. Restated stops in units (1.4).
3. Thickness 0.25 units, 15 units/s per substep, up to 4 substeps, terminal fall 30 units/s.
4. Level bound 4,096 units per axis.
5. Conversion test tolerances 1% and 2%, and E10's ε of 1/48 unit against the pixel prototype.
6. Contact tolerance 0.01 units.
7. A `collide` list on the body.
8. Rigid body cap of 64 per space.
9. Revisit Rapier above 5% of the "not yet" share.
10. 8 seats in the ABI, 4 per pilot game.
11. CPU seats and takeover on leave.
12. 3D canonical field of view 50 degrees.
13. Quantity tag ranges.
14. Same-mode resolution rules.
15. Empty camera target falls back to the hero spawn anchor.
16. Body shapes (`r`, `shape: "cell"`, `sensor`).
17. `grid` against continuous bodies.
18. The `choice` seat event and `ChoiceQueueFull`.
19. Water drag unit, u32 in 1/65,536 per second.
20. Deleting one child from a shared tape (proposed in live-play.md 8.4).
21. Finishability per player (proposed in lumen-composed.md 9.1).
22. `hit` and `crushed` as registered events.
23. `sticky` on `ballistic` bodies.

### spec/lumen-composed.md
1. Effect graph built in `crates/schema`, keyed by `simHash`.
2. Module writes enter through `needs` (`sign`, `most`).
3. Module writes to goal stats keep the goal in the subset when tracked.
4. Goal derivation follows emit chains to the depth cap.
5. Trap wait limit of 5 seconds.
6. Rates counted by round budget.
7. A trap with a witness blocks like a Refuted claim.
8. Outside the subset, Proved allowed from tapes; Refuted not.
9. `Review` gains `coverage`.
10. Facts are `exact`, `bound` or `hint`; no claim rests on a hint.
11. Parity order Proved, Sampled, Unknown.
12. Prototype verdict word mapping.
13. `together` games planned one seat at a time.
14. Proved for a side under `each-player` or `teams`.
15. Start-point distance within 10%.
16. Fairness runs of 20 seed pairs, win-share band `0.6/n` to `1.4/n`.
17. Out-of-band fairness blocks in symmetric recipes, warns in asymmetric.
18. "Needs everyone" is an information finding.
19. Pigeonhole split count as a hint only.
20. Under ranked `end`, playing on for rank counts as a way to win.
21. Goose fix is the `too-few-left` lose rule.
22. Supply-trap fix order.
23. Lumen lane about 119 working days, 84 before wave 1.
24. Ember Hill `coins` and `hearts` tracked only if constant stats are adopted.
25. `rate-budget` horizon with no deadline.
26. Sandboxes record `NoGoal`.
27. Bot actions for the `code` and `bag` schemes, in LUM-6L with wave 2.

### spec/modules-and-blocks.md
1. `onLate` dropped.
2. One module pass per step, between the cascade and the `becomes` wave.
3. The module pass counts as one wave.
4. Probes are recipe data on the module entry.
5. Probe seeds 1 to 4, pass and fail rule.
6. At most 4 probes per module, 60 seconds per run.
7. Probe `setup` limited to `set` ops on starts, bounds and spawner counts.
8. Closed-loop macros expand once.
9. `go` defaults: 0.5 units, 10 seconds.
10. Write scopes limited to the 3.2 selector forms.
11. `change` sign defaults to `"any"`.
12. Module events are `skill: false`.
13. Module emit parties.
14. `set` and `move` needs as effect-graph edges.
15. Tombstone handling in the module pass.
16. Module behaviour returns a velocity only.
17. Strict replay `sim_hash` with re-stamped ablation tapes.
18. A write to an empty owner does nothing; validation rejects scopes that can be empty.
19. `most` held by the run-time fault and the stress suite.

### spec/releases-and-turns.md
1. Provider terms before R1.
2. R1 size about 50 children.
3. One age band, 7 to 12.
4. R0 on AWS with no live play.
5. R0 data carries into R1.
6. Single provider after a switch.
7. R2 gates, including billing.
8. Packs, images and online play per release (1.6).
9. Rebasing version 2.
10. Replay cap of 20 winning tapes.
11. `structural_edit` and `full_build_offered` latency lines.
12. At most three must-haves.
13. 20% fallback reserve.
14. Spike targets and US$150 cap.
15. Version 2 in the slice behind a development flag.
16. Version 1 timeout at 3.5 s.
17. Adopting R0, R1 and R2.
18. `explain` latency measured to the end of the line.
19. Quiz answer check by a second model.
20. No live play in R0.
21. Art request targets checked against class scope.
22. The `difficulty` scope.
23. The spike's bases and examples.

### spec/live-play.md
1. When live work starts (O27).
2. Friendship rules: both grown-ups approve, no search.
3. Invite codes: 8 characters, single use, 72 hours.
4. "Ask a grown-up to add a friend" note.
5. Friend shares need the sharing grown-up, with optional auto-approve.
6. Ghosts across families follow the same rule.
7. Play names up to 16 characters.
8. Reports: fixed reasons, every report blocks, 48-hour close.
9. Dashboard notes for blocks and reports.
10. Presence off by default.
11. Eight reactions with rate limits.
12. Rooms as invitations, no typed codes.
13. No friends of friends in a room.
14. 20-minute round cap, 15-second rematch window.
15. "Time's up" end card at the cap.
16. Input delay, prediction and deadline rules.
17. "Catching up" and "Waiting for your friend" overlays.
18. 5 seconds without input is a leave.
19. Rollback gate targets, the 1.25 gate margin and per-profile results.
20. Releasing review on tier 3 during a session.
21. Cue timings.
22. Carry the current and previous engine builds.
23. No cache of sim bytes on Cloudflare.
24. Outcomes agreed by end hash, seat 0 reference.
25. Evidence kept 30 days, up to 90 under a report.
26. Deleting one child from a shared session.
27. New units LIV-1 to LIV-5.
28. No R2 match logs on Cloudflare.
29. Workers logs kept 7 days.
30. 256 KiB snapshot chunks, a checkpoint every 60 seconds.
31. Ghosts show the hero only.
32. A live seat's profile is fixed for the session.
33. Evidence for reports outside a session.

### spec/art-pipeline.md
1. No text in images in the pilot.
2. Covers from the recipe render.
3. Retry limits.
4. OCR thresholds.
5. Self-hosted OCR.
6. Arrivals wait for a live session to end.
7. Dim and blur fix on a failed look review.
8. Sampling for human review.
9. Gemini API for R0.
10. Failover per request.
11. Ten finish-specific requests per finish in the style eval.
12. Cache by palette and finish.
13. Cross-provider cache hits served.
14. Images stay in the shared cache when a child is deleted (counsel at R1).
15. Art cost lines.
16. Art requests that don't fit are refused.
17. Layered backdrops off in R0.
18. Deadlines of 45 s per call, 3 minutes per request.
19. Hatch in templated lines.
20. Single-provider mode.
21. `tuning` and `pack` version origins.
22. `unmeasured_call = 0.12`.
23. R0 kinds: backdrop, prop, particle.
24. Sequential reservations.
25. Background removal on our own servers, never Replicate (9.1). The still-open items after it are numbered 26 to 28.

### spec/ui-and-brand.md
1. The `choice` seat event.
2. Choice verbs and selection.
3. Code lock limits: 4 symbols, up to 10 digits or 16 colours or shapes, no letters.
4. Holding the game in single-seat games.
5. One announcement per HUD widget every 2 seconds.
6. No free text in games.
7. At most three claim cards per turn.
8. Acceptance tables in `docs/acceptance/<family>.md`.
9. One overlay font per finish.
10. Tick as the playtester.
11. Lumen engineering-only.
12. Hatch as the builder.
13. Boo retired as an app voice.
14. Decided 2026-12-25: Wishbox everywhere, Ghosties retired.
15. Other six ghost helpers not shown.
16. Trademark and domain checks before public launch.
17. Brand sheet colours and display face as tokens.
18. Up to four choices per seat per step.
19. Panels show text only.
20. Panel and end-card conditions in an output-only pass.
21. The `code` and `bag` Control schemes and their pairing with overlay widgets.

### spec/world-packs.md
1. glTF 2.0 with meshopt and KTX2.
2. Surface tags.
3. One pack per recipe.
4. Look-only updates applied at next open; sim changes offered.
5. Packs 3D only at first.
6. Shape limits.
7. Water drag unit.
8. Standard anchors.
9. Navigation grid of 0.5-unit cells.
10. No dragging pack geometry.
11. At most 4 light presets.
12. Tier 3 can be marked unsupported.
13. Outline `all`, `near`, `off` per tier.
14. 3D budget lines and `[pack]` limits.
15. Start-point fairness within 10%.
16. Region shapes.
17. Path line lengths.
18. At most 4 navigation layers per cell.
21. Packs in R0 (still open in world-packs.md, owned by build-plan.md O26).

### build-plan.md
- O18 spec authority; O19 sandbox definition; O21 calendar; O22 ranked-`end` games as sandboxes; O23 `new_game = 0.20`; O24 family waves; O25 throughput; O26 world packs in R0; O27 live play and G4; O28 provider terms and the image provider as R1 founder gates.
- Section 2.4: one age band 7 to 12; family waves.
- Section 3: start spawns, re-resolution and `pins.generators` (as in things-and-players.md).
- Section 6.8: `structural_edit`, `full_build_offered` and `explain` latency lines.
- WPK-4 hand-made packs; the 25% lane overrun rule for re-estimating.

### engine-flexibility.md (section 13)
4. Voice chat as the online "not yet" example.
5. Vocabulary additions for Appendix A.
6. Bag rows in schedules.
7. Unwritten stats as constants per template.
8. Appendix A at 48 px per unit.
9. Accepted differences between Appendix A and the prototype.
11. When `touch` is raised.
12. `in-state` on a template without the machine.
13. Ember Hill `boss-drop` stays open-ended.
14. How bodies take up space.
15. `choice` trigger filters.
16. walkthrough-goose.md as the canonical goose game.

### engine.md
2. Generated mechanics for every age through chat; text view for 11 to 12 with a parent's opt-in.
3. No photos at launch.
5. One `sim.wasm` unless its measured size fails the budget line.
6. 3D modes land in the family waves, `char3d` in wave 1.
7. `StepHooks` as the module seam.

### Other docs
- **model-language.md 11:** a real place with no pack uses the nearest pack or a matching generator and says so.
- **game-taxonomy.md 6:** the wave order; sports and party open with CPU seats and ghost runs before live play.
- **monorepo.md:** `apps/live` and `apps/builds` in this repo; `packages/overlays`; `packages/images`; one block as two files; `StepHooks`; workerd in P0-4's gates.
- **rust-core-structure.md 5:** split threshold; one sim build per game if split; `StepHooks`; eng-doc revision before the workflow runs; `match` dispatch.
- **production-plan.md 9.1:** gallery and photos out of R0 and R1; "pilot" means R1; what `needs` does; review bar per family.
- **background-builds.md 9:** hand-built packs before the job runner; custom worlds no earlier than R2; no kid-started jobs in R0, game movies from R1.
- **walkthrough-goose.md 11:** the trap fix; when `touch` is raised; later requests start from section 7; "make it 3D" keeps the space; canonical copy and fixtures; how bodies take up space.

## Spec files

- [spec/rules.md](spec/rules.md): condition trees, rule ordering, event timing, outcomes, cost, safety lints and sandbox games.
- [spec/things-and-players.md](spec/things-and-players.md): templates and instances, stat ownership, selectors, seats, teams, outcomes, ids and layouts.
- [spec/kernel-contracts.md](spec/kernel-contracts.md): world units, cross-mode collision, `rigid` and `rope`, the multi-seat ABI and tapes, and cameras.
- [spec/lumen-composed.md](spec/lumen-composed.md): the effect graph, derived goals and traps, fact providers, parity and multi-seat review.
- [spec/modules-and-blocks.md](spec/modules-and-blocks.md): module needs and bindings, the module pass, probes and lints.
- [spec/releases-and-turns.md](spec/releases-and-turns.md): R0, R1 and R2, turn classes and tools, the new-game versions, latency, fallback, the blocks spike and the thin slice.
- [spec/live-play.md](spec/live-play.md): friendships and consent, sessions, rollback, Durable Object limits, ghost runs and data handling.
- [spec/art-pipeline.md](spec/art-pipeline.md): image requests, text checks, covers, art versions, review, providers, cache and cost.
- [spec/world-packs.md](spec/world-packs.md): pack format, version pin and hash, collision shapes, anchors, per-tier detail and validation.
- [spec/ui-and-brand.md](spec/ui-and-brand.md): in-game widgets and accessibility, claim cards, per-family acceptance scripts, Wishbox and naming.
