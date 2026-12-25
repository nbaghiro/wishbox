# Engine readiness and the repo layout

Written 2026-12-25, after the 25 plan-review findings were closed. This is the check before settling the engine and creating the real repo. It comes from two read-only reviews (engine core, folder layout) plus spot checks against the docs. Nothing here is decided until Naib approves it; the build workflow stays off until he says go.

## 1. Where the engine stands

- **Decided:** D1 to D8 and D20 to D26 in build-plan.md section 1. The server runs the same wasm as the browser, mechanics are compiled to our own bytecode, the recipe is eleven generic blocks, every family is in scope, 2D and 3D are one platform, multiplayer goes online, and images stay off the simulation path.
- **Adopted, reversible by ADR:** D9 to D19. These are the four wasm builds, a separate renderer instance, y up, terminal faults, physics modes per body and the in-house `rigid` and `rope`.
- **Proposed, pending Naib:** O18 to O28, and about 130 smaller engine proposals across the specs (rules 32, things-and-players 31, kernel-contracts 27, lumen-composed 26, modules-and-blocks 15).
- **Unproven:** all of it. No Rust exists yet. The only running code is the JS prototype and the 3D spike in `.scratchpad`. Phase 0 is what proves it:

| Spike | What it proves |
|---|---|
| P0-4 mechanics | The TS-subset compiler, verifier and interpreter give equal hashes and fuel on every target, reject the hostile corpus, cost at most 1.5× in review, the model's pass rate, and the added size |
| P0-5 determinism | Equal per-step hashes on seven targets over 100,000 steps, and a reproducible build |
| P0-6 sizes | The four builds measured with every mode and both pipelines; whether one sim build can carry 2D and 3D |
| P0-8 blocks | Whether a model writes valid, finishable block recipes; the first cost figure for the static pass |

## 2. What to fix before building

**High**

1. **The start gate is too broad.** The workflow waits on all 22 ADRs (build-plan.md, the note at the top, and 7.6), including images, releases and brand. SCH-1, SCH-2 and SIM-1 need only ADRs 001 to 005, 010, 011 and the naming freeze. **Proposed:** split the gate so engine lanes start on the engine ADRs.
2. **The size gate can't fail.** Every `[size]` line in budgets.toml is "measurement plus 10%" (build-plan.md 6.8), and the rule for splitting the sim build is "split when the line fails" (rust-core-structure.md 5, item 1), which is circular. **Proposed:** set ceilings before P0-6 measures anything: `sim.wasm`, `render.wasm` and the first load on tier 3.
3. **P0-4 can't run as written.** Gate (d) needs a Lumen review of Lantern Peaks, but the planner is LUM-3 in M2. The ice slide and owl chase need movement and contacts, but SIM-4 and SIM-5 aren't built yet. **Proposed:** give it a named throwaway kernel, and measure gate (d) against the prototype `lumen.js` or move it to LUM-3.
4. **Lumen's search cost has never been measured.** P0-8 times only the static pass. The planner and trap search are first timed in M2, so the 300 to 1000 ms client verdict target and `work_units = 2000000` have nothing behind them. The 3D spike's Lumen only samples, so proving a `char3d` level is solvable is untested. **Proposed:** a new small spike: Lantern Peaks plus one `char3d` heightfield case, timed on a named device.
5. **Slots and Graph have no spec.** build-plan.md 3.1 says "the Slots spec is still to write". Graph is one table row (engine-flexibility.md 5.3). SCH-1 has to type all eleven blocks. **Proposed:** write both before SCH-1, or reserve them as "not ready yet" (see section 4). Closed on 2026-12-25 by spec/slots-and-graphs.md.

**Medium**

6. **Where proof search runs.** build-plan.md 2.4 says the server "doesn't rerun the client's proof search", but 3.7 step 6 and live-play.md 5.3 put review on the server. That decides whether the search and its 24 MB of arenas have to fit a tier 3 tablet.
7. **Float width and NaN.** E10 and C4 say f64 compute with f32 storage, but rust-engine-walkthrough.md 3 computes `Vec3` in f32. NaN as a fault is only in engine.md 9, and no SIM unit tests it. NaN bit patterns are the one non-deterministic part of wasm floats. Closed on 2026-12-25 by spec/abi-v1.md section 2, with the walkthrough updated.
8. **The ABI lacks byte layouts.** `Status`, `StepResult`, `ReviewStatus`, the frame list, the query kinds, the `hash_groups` order and snapshot versioning aren't defined (build-plan.md 3.4, kernel-contracts.md 4.2). The state-hash stream is still only in the stale eng-doc. The walkthrough's `FrameWidgets` uses `Vec`, which breaks the no-growth rule. Closed on 2026-12-25 by spec/abi-v1.md, with the walkthrough updated.
9. **The stale eng-doc is still cited** (`review_run`, `dimensions`, six phases). Its revision is gated only "before the workflow's first run".
10. **`rigid` at its 64-body cap** is unmeasured on tiers 2 and 3, and no unit owns that measurement. It's acceptable while SIM-11 stays in M4.
11. **The `choice` seat event** (ui-and-brand.md 2.5) changes Tape v1 and the ABI, which freeze in Phase 0. Decide it before the freeze. Adopted by Naib on 2026-12-25 (section 7).

## 3. Engine decisions to answer first

These are the ones the first units block on, each with its proposed default:

- **O18:** where a spec and build-plan disagree, the spec wins.
- **ADR 002 (players):** `players` as a top-level section, 4 seats per game and 8 in the ABI, `lateJoin` false, and ranks as order keys.
- **ADR 004 (rules):** 8 waves and 1,024 firings per step, breadth-first waves, `touch` fires once per contact, a win stands on a same-step tie, and `becomes` takes its first value at load.
- **ADR 010 (kernel):** 48 px per unit, a 4,096-unit level bound, 15 units/s per substep with up to 4 substeps, and one sim build until P0-6 says otherwise.
- **ADR 011 (formats):** ABI v1 and Tape v1 as written, camera rigs per O10, and adopt `choice` now or drop it before the freeze.
- **ADR 019 (name):** decided 2026-12-25: the project is Wishbox in code and formats (`@wishbox/*`, `wishbox/` hash domain tags, the `WBTP` tape magic, the `wbx` dev tool), set before anything freezes.
- **The seams:** `StepHooks` between `sim` and `script`, and `match` dispatch for modes and providers (monorepo.md, open decisions 5 and 7).
- **New: the float rule.** f64 compute and f32 storage (proposed), with NaN as a fault checked after every phase.
- **New: proof search.** It runs on the client, and the server replays tapes and samples (proposed, which keeps build-plan.md 2.4).

## 4. What R0's engine could leave out

The reviewer proposed these cuts. Some reverse earlier proposals, so they're Naib's call:

- **Slots, Graph and `choice`:** reserve them in the enums as "not ready yet". Wave 1 doesn't use them; wave 2 does.
- **3D characters:** move `char3d`, `toon3d` and the 3D cameras to wave 3, and keep `Vec3`, the rig fields and the mode ids so nothing breaks later. This reverses part of O24, and 3d-readiness.md 3 estimates character games at 8 to 12 weeks.
- **workerd:** run it nightly instead of on every commit, since live play comes after G4 (O27).
- **World packs:** keep `pack_len = 0` and defer WPK-1 (O26).
- **Multiplayer review:** keep the seat ABI shape but test one seat in M1.

## 5. The repo layout

### 5.1 What the layout review found

**Missing files and wrong homes**

- **`schema` needs four more files:**
  - `analysis.rs`, for SCH-10's static checks, which can't call `sim`.
  - `layout.rs`, because layout generators must be deterministic Rust (SCH-2 and TRN-5), not code in `packages/agents`.
  - `text.rs`, for SCH-8's visible-text collector.
  - `frame.rs`, so `sim` and `render` share one frame layout instead of two.
- **`sim` has no frame writer.** Add `sim/frame.rs`.
- **`render` has no HUD file.** Add `render/hud.rs`.
- **Look checks are in the wrong crate.** `lumen/look.rs` needs the CPU renderer (LUM-9 depends on REN-6, D11), but `review.wasm` has no rendering. Move it to `render/look.rs`.
- **Module probes and admission are in the wrong crate.** MEC-4 and MEC-5 need Lumen, but they're filed under `script`, which sits below `lumen`. Move them to `lumen/probes.rs` and `lumen/admit.rs`.
- **The crate graph is incomplete.** `render` needs `schema`, so it should read `schema` ← `art` ← `render`.
- **Missing root files:** `.github/workflows/`, `.cargo/config.toml`, `deny.toml` and `supply-chain/`. clippy doesn't search `.config/`, so its config moves to the root.
- **Missing folders:** `spikes/`, `docs/acceptance/` and `harness/flows/families/`.

**Rules that contradict each other**

- **Wishbox colours can leak into games.** `overlays` may not import `brand`, but `ui` exports Wishbox tokens, so `overlays` → `ui` → `brand` gets around the rule. `overlays` must import neither `ui` nor `brand`.
- **"No folder deeper than `src/`" doesn't fit everywhere.** It would forbid crate tests, Solid routes, asset folders and the harness's fault folder. It also leaves `sim` as 37 flat files.

**Names that collide**

- `harness/sim` sounds like `crates/sim`.
- `apps/builds` sounds like the wasm builds.
- The ART work lane sounds like `crates/art`.
- `docs/design/` is called the archive but holds the live specs.

### 5.2 Proposed tree for the first scaffold

```
wishbox/
  Cargo.toml  rust-toolchain.toml  .cargo/config.toml  deny.toml  supply-chain/
  rustfmt.toml  clippy.toml  package.json  pnpm-workspace.yaml  turbo.json
  budgets.toml  CLAUDE.md  CODEOWNERS  .githooks/pre-commit  .github/workflows/
  crates/
    schema/src/  lib recipe ops hash migrate binary index units ids refs expr
                 registry atoms pack layout analysis text frame
                 blocks/  things stats rules behaviours states schedules spawners
                          slots graphs controls view
    sim/src/     lib math rng world step seats rig spaces refs tape query cost
                 state_hash frame pack
                 modes/   collide none path grid plat2d free2d char3d
                 blocks/  stats rules behaviours states schedules spawners slots
                          graphs controls outcome view
    script/src/  lib bytecode verify interp api needs pass
    lumen/src/   lib verdict effects subset goals providers reach planner search
                 sample bot seats findings fix certify probes admit
    art/src/     lib parts shapes finish palettes tokens overlay contrast
    render/src/  lib frame framing webgl2 cpu ink2d toon3d mesh pack text hud
                 diff pick look
    engine/src/  lib abi sim review render schema
    cli/src/     main
  catalog/       registry presets bases worlds parts text bank
  fuzz/
  packages/      config spec engine protocol mechanics client agents db
                 ui overlays images brand
  apps/          web server
  harness/       sessions flows determinism corpus cassettes invariants.toml
  evals/
  tools/         guard webview-harness
  infra/         compose.yaml Dockerfile
  spikes/
  docs/          adr spec design acceptance reports build-plan.md monorepo.md
                 plan-status.json
```

**Changes from monorepo.md:**

- **Folders inside `src/`:** one feature folder is allowed per crate (`modes/`, `blocks/`), so the closed families group together. Data, assets and tests are exempt from the depth rule.
- **Paired names:** `sim`'s `selectors`, `widgets` and `hash` become `refs`, `blocks/view` and `state_hash`, so each schema and sim pair has the same name and the two hashes can't be confused.
- **The engine crate:** one entry file per wasm build, so the four builds are visible files.
- **The catalogue:** `catalog/` moves to the top, since it's content and assets, not Rust.
- **The harness:** `harness/sim` becomes `harness/sessions`.
- **The docs:** `docs/spec/` is promoted out of `docs/design/`, which becomes the archive. `docs/acceptance/` is added.
- **Created by their units, not the scaffold:**

| Folder or files | Created by | When |
|---|---|---|
| `apps/live` | LIV-3 | R1 |
| `apps/admin` | ART-10a, with the daily art review page | M3 |
| `apps/packs` (was `apps/builds`) and `infra/sandbox` | WPK-4 and WPK-5 | M3 to M4 |
| `apps/site` | APP-8 | M4 |
| `tools/device-lab` | PIL-4 | M4 |
| The M4 sim modes (`vehicle`, `forces`, `ballistic`, `rigid`, `rope`) | SIM-10 and SIM-11 | M4; their ids answer "not ready yet" until then |
| `apps/mobile` | none | later |

- **`char3d` and `toon3d`:** they stay in the tree. If Naib takes the 3D cut in section 4, they become wave 3 files.
- **Rule edits that go with the tree:**
  - `overlays` imports neither `ui` nor `brand`.
  - `schema` ← `art` joins the crate graph.
  - The image lane is renamed IMG.
  - `packages/images` owns the whole image lane.
  - The pack store sits in the server's `jobs` role until `apps/packs` exists.
- **Edits elsewhere once approved:** monorepo.md, rust-core-structure.md 3, build-plan.md 5.1 and 7.6, and the paths and lanes in build-workflow.js.

## 6. Proposed order once approved

1. Update monorepo.md and the other docs to the approved tree, then write the Slots and Graph specs and the ABI byte layouts (section 2, items 5 and 8).
2. Revise the stale eng-doc sections, or put a stale banner on each.
3. Write the engine ADRs (001 to 005, 010, 011, the naming freeze), with the section 3 defaults Naib accepts.
4. Create the repo with the scaffold, toolchain, CI, guard and hooks (P0-2 and P0-3). The crates start empty but compile.
5. Run the spikes in this order: P0-6 (with ceilings set first), P0-4 (with its throwaway kernel), the new Lumen cost spike, P0-5, and P0-8 alongside.
6. Read the spike results and settle the 3D split and the R0 cuts. Only then start the build workflow, on Naib's go.

## 7. Naib's answers (2026-12-25)

- **3D stays in R0.** `char3d`, `toon3d` and the 3D cameras remain pilot work, so the new Lumen cost spike must include a `char3d` case and P0-6 must set its ceilings with 3D in the build.
- **All eleven blocks in M1.** The Slots and Graph specs are written before SCH-1, and `choice` is decided before Tape v1 freezes.
- **The start gate is split.** Engine lanes start on ADRs 001 to 005, 010, 011 and the naming freeze. The other ADRs gate only their own lanes.
- **The tree:** approved by Naib on 2026-12-25, as section 5.2 with the root renamed `wishbox/`.
- **The name:** the project is Wishbox, not Ghosties. Every live doc was renamed on 2026-12-25 (`@wishbox/*`, `wishbox/` domain tags, `WBTP`, `wbx`). The archived design-doc and eng-doc snapshots keep the old name.
- **Engine defaults accepted (Naib, 2026-12-25):** every default in section 3 as listed to him: O18 (specs win), ADR 002 players (top-level `players`, 4 seats per game and 8 in the ABI, no late join, ranks as order keys), ADR 004 rules (8 waves, 1,024 firings per step, breadth-first, `touch` once per contact, win stands on a same-step tie, `becomes` starts from its load value), ADR 010 kernel (48 px per unit, 4,096-unit levels, up to 4 substeps, one sim build until P0-6 says otherwise), ADR 011 formats (ABI v1 and Tape v1, camera rigs as state, `choice` adopted before the freeze), the `StepHooks` seam and `match` dispatch, f64 compute with f32 storage and table trig, NaN as a fault checked after every phase, and proof search on the client with the server replaying and sampling.
- **Table trig (Naib, 2026-12-25):** this means build-plan.md A3 as written: pinned `libm`, with golden bit tables checked on every target, and no lookup tables. spec/abi-v1.md section 2.1 says so, and its open item on this (section 16, item 15) is closed.
- **The two new specs (Naib, 2026-12-25):** he adopted the proposals of [spec/slots-and-graphs.md](spec/slots-and-graphs.md) and [spec/abi-v1.md](spec/abi-v1.md) as written, `choice` included. The other live docs were brought into line with them the same day (each spec's section listing changes elsewhere), and the stale eng-doc sections carry banners pointing to the docs that win. That completes steps 1 and 2 of section 6, apart from the ADR drafts. Their caps and costs are still design targets, and each spec lists what's still to measure.
- **Go:** Naib asked to create the repo and start the build once the docs and ADR drafts are done.
