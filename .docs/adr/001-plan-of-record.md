# ADR 001: Plan of record and document authority

- **Status:** Accepted (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** [build-plan.md](../build-plan.md) (the notes at the top, section 1.3 rows O18 and
  O20, section 2.4, section 4.1 row P0-1, sections 4.2, 7.1, 7.2 and 7.6);
  [engine-readiness-2026-12-25.md](../design/engine-readiness-2026-12-25.md) sections 2 (item 9)
  and 7; [rust-core-structure.md](../design/rust-core-structure.md) section 4 and open
  decision 4; [monorepo.md](../monorepo.md), "Decided".

## Context

The design of Wishbox is spread over about forty documents written between 2026-12-15 and
2026-12-25. The older ones describe the template engine of 2026-12-22 (templates, prototypes and
entities, one physics mode, 2D first), and several still disagree with the specs written since.
Agents build from these documents, so they need one rule for which document to follow when two
disagree, and one place where each open decision and its default is kept.

build-plan.md already says the spec wins where the two disagree (O18), and that each spec keeps
its own open decisions (O20). Both were proposals. Naib accepted O18 on 2026-12-25 with the
engine defaults (engine-readiness section 7), and this ADR records it with the rest of the order.

## Decision

### 1. What each document is for

| Document | Authoritative for |
|---|---|
| `.docs/adr/NNN-<slug>.md` | The decisions Naib has merged, each with its reasons, what it rules out, its tests and what's still open |
| `.docs/spec/*.md` | The formats and semantics each one defines: abi-v1, art-pipeline, kernel-contracts, live-play, lumen-composed, modules-and-blocks, releases-and-turns, rules, slots-and-graphs, things-and-players, ui-and-brand, world-packs |
| `.docs/build-plan.md` | The plan of record: the decision tables (D1 to D26, O1 to O28), the resolutions in section 2, the top-level formats in section 3 and where each part is defined, Phase 0, units and gates, the test strategy and agent execution |
| `.docs/monorepo.md` | The repo layout Naib approved on 2026-12-25, the crate graph, package and import rules, the toolchain |
| `.docs/design/rust-core-structure.md` | What lives in Rust and why, and the crate responsibilities; code in it is illustrative |
| `budgets.toml` (created by P0-2) | Every number a test enforces. Documents quote it and don't restate it |
| `.docs/plan-status.json` | Which ADRs, units and gates are done |
| The rest of `.docs/design/` | The archive: rationale and history. engine-flexibility.md is the record of the 2026-12-24 decisions and their reasons, and engine-readiness-2026-12-25.md section 7 records Naib's answers of 2026-12-25 |
| `.docs/design/eng-doc/`, `.docs/design/design-doc/` | Snapshots, kept under the old name. Not a reference where they carry a stale or superseded notice |

### 2. The order when documents disagree

1. The specs in `.docs/spec/`, for what they define.
2. build-plan.md.
3. monorepo.md.
4. rust-core-structure.md.
5. The rest of `.docs/design/`, the archive.
6. The engineering design (`eng-doc/`) never wins a disagreement.

How the order is applied:

- **A spec and build-plan.md disagree.** The spec wins, and the build-plan row is a bug, fixed
  in build-plan.md (O18). build-plan.md section 3 gives top-level shapes and pointers, and the
  detail lives in the spec it names.
- **A document assigns a topic to another.** That assignment holds, because it's the higher
  document speaking. build-plan.md section 2.4's "Authoritative now" column is the main case:
  the package list belongs to monorepo.md, enforced numbers to `budgets.toml`, release
  definitions to releases-and-turns.md.
- **Two specs disagree.** The spec named as owning the topic wins, whether the other spec or
  build-plan.md section 2.4 names it: rules.md for rule semantics (things-and-players.md says so
  in its opening), abi-v1.md for byte layouts (slots-and-graphs.md section 11), kernel-contracts.md
  section 1 for the world unit (build-plan.md section 2.4). A disagreement with no named owner is
  still open (below).
- **The archive.** A dated decision record wins over the older documents it supersedes, but loses
  to every live document above it. engine-flexibility.md's examples lose to a spec where they
  differ (build-plan.md section 2.4).
- **The engineering design.** build-plan.md section 2.4 keeps some of its sections (2, 3.1,
  3.2, 3.5, 4, 6.5 to 6.8, 7, 8.1 to 8.4, 9 and 10.2 to 10.4) with the plan's resolutions applied. Those
  parts may be used where nothing above them speaks to the point. Where any live document
  disagrees, that document wins. A section with a "Stale, 2026-12-25" banner isn't a reference at
  all: no unit takes an interface, a phase order, an event-delivery rule, a claim model, a budget
  or a milestone from it (rust-core-structure.md section 4).
- **The walkthrough.** rust-engine-walkthrough.md is illustrative. Its code shows a shape and
  never sets one.

### 3. ADRs, decisions and defaults

- **An ADR changes what it contradicts.** An ADR that disagrees with a spec or build-plan.md edits
  that document in the same PR (P0-1's exit criterion). So a merged ADR and the documents it
  touches always agree, and the order above never has to choose between them.
- **How decisions are marked.** A decision Naib has made is written "Decided (Naib, date)" or
  "Adopted (Naib, date)" where it applies. A default they haven't settled is written "Proposed
  (pending Naib)". "Contract" in a spec marks a rule that follows from a decision and needs no
  separate answer.
- **Open decisions live in their spec (O20).** Each spec ends with its own list of proposed
  defaults. build-plan.md cites them where it relies on one and doesn't copy the lists. Agents
  build against each default exactly as they do against the defaults in build-plan.md section
  1.3, and execution never waits on one.
- **Each ADR lists what's still open in its area,** with the default, so every Proposed (pending
  Naib) item is either settled by an ADR or listed in one (P0-1). An item another ADR owns is
  listed there, not repeated.
- **A later answer is an ADR.** The founder can reverse a build-plan 1.2 decision in an ADR during
  Phase 0. After Phase 0, a reversal is also an interface change (build-plan.md section 1.2), and
  founder approval covers ADRs, interface changes, `budgets.toml`, corpus expectations and new
  dependencies (section 7.2).
- **A spec that changes other documents lists the edits** in its "changes needed elsewhere"
  section, and they're made with it. slots-and-graphs.md section 13 and abi-v1.md section 16 are
  the pattern.

### 4. The gate and the record

- ADRs are written outside the build workflow, in drafting sessions Naib reviews, as
  `.docs/adr/NNN-<slug>.md` for the 22 records in build-plan.md section 4.2.
- **The start gate is split** (Naib, 2026-12-25). The engine ADRs are 001 to 005, 010, 011 and
  019, the naming freeze. P0-1 is done when all eight ids (`ADR-001` and so on) are in
  `done` in `.docs/plan-status.json`. The workflow refuses to start before then, and Phase 0
  freezes no interface before then. Every other ADR gates only its own lane.
- Approving an ADR or a gate means adding its id to `.docs/plan-status.json` and committing.
- `build-workflow.js` mirrors build-plan.md sections 4.1, 5.2 and 7.2. Any edit to those sections
  updates it in the same change, and each run starts with a sync check that stops on a
  difference (section 7.6 step 3).
- **The calendar.** Section 5.3's re-baseline is the approved calendar since Naib approved ADR 020
  on 2026-12-31 (O21). It replaced the 46-week calendar of 2026-12-22.

## Reasons

- The specs were written after build-plan.md, at the level of detail an implementer needs, and
  each was checked against Naib's decisions. build-plan.md section 3 already points to them.
  Fixing the plan row when they disagree keeps one definition of each format.
- monorepo.md sits above rust-core-structure.md because it holds the tree Naib approved on
  2026-12-25, and rust-core-structure.md's crate layout already follows it.
- The engineering design was written for the template engine. Ranking it last, and making its
  stale sections unusable, means no agent inherits the six-phase step, next-step event delivery,
  the single Pad or one goal per game.
- Keeping each open decision in one place, with one default, lets agents build without waiting,
  and lets Naib settle items in batches without hunting for copies.
- Splitting the gate lets the engine lanes start on the eight engine ADRs instead of waiting for
  images, releases and brand (engine-readiness section 2, item 1).

## What it rules out

- Following build-plan.md over a spec on a point the spec defines.
- Copying a spec's shapes, caps or proposal lists into build-plan.md or an ADR as a second
  definition. ADRs give exact pointers instead.
- Restating a number a test enforces anywhere but `budgets.toml`.
- Taking anything from a stale eng-doc section, from the design-doc's template-era sections, or
  from the walkthrough's code as a definition.
- Merging an ADR that contradicts a document without editing it in the same PR.
- Holding a unit for an open decision. The default applies until Naib answers.

## Tests and gates that check it

- **P0-1's exit criteria** (build-plan.md section 4.1): each ADR merged with Naib's approval; no
  ADR contradicts the plan or a spec without changing it in the same PR; every Proposed (pending
  Naib) item settled in an ADR or listed in one with its default.
- **The workflow's start check** refuses to start before the eight engine ADR ids are in `done`,
  and its sync check stops when `build-workflow.js` and build-plan.md sections 4.1, 5.2 and 7.2
  differ (section 7.6).
- **SCH-1 and SCH-2, resolution E1:** every example in the docs, golden games and cassettes parses
  with the one schema, with doc examples compiled in CI. A spec example that drifts from the
  types fails the build.
- **P0-2 and SCH-6:** the codegen drift check fails on a hand edit, so generated TypeScript
  can't become a second source.
- **Per-unit verification** (section 7.1): the test agent reads this plan, the ADRs and the frozen
  interfaces, and the reviewer agent checks each branch against its acceptance criteria, which
  cite the specs.
- **CODEOWNERS** (P0-2) puts `budgets.toml`, corpus expectations and interface snapshots behind
  Naib's approval (section 7.2).

## Still open

Each item has a default that agents build against until Naib answers.

1. **The lane mapping** for the split gate (build-plan.md section 7.6 step 2, Proposed (pending
   Naib)). Default: the table there. LUM waits on 016, REN on 012, DAT on 006 to 008, TRN on 017
   and 018, IMG on 014, LIV on 009, WPK on 015, APP on 012 and 013, HAR on 021 and 022, OPS on 008
   and 021, CON on 022, PIL on 017, and Phase 0, SCH, SIM and MEC on nothing beyond the engine
   ADRs. ADR 020 gates every unit in M2 and later.
2. **The eng-doc rewrite** (rust-core-structure.md open decision 4, Proposed (pending Naib)). The
   proposal is that the stale sections are rewritten to the specs before the workflow's first
   run, with a stale banner on each as the fallback. The fallback was applied on 2026-12-25.
   Default: the banners stand in for the rewrite, the workflow doesn't wait for it, and section 2
   of this ADR keeps the bannered sections out of use. The rewrite stays tracked P0-1 work, and
   build-plan.md section 2.4's list of kept eng sections shrinks when it lands.
3. **Two specs that disagree with no named owner.** No source settles this. Default: neither
   wins. The unit that finds it records the contradiction in both specs' "changes needed
   elsewhere" sections and raises it with Naib, and builds nothing that depends on the point
   until they answer.

Open items in the areas of other ADRs, such as the calendar (O21, ADR 020) and the releases
(ADR 017), are listed in those ADRs.

## Decided 2026-12-25

Still open item 3 (two specs that disagree with no named owner): decided by Naib on 2026-12-25 as the default reads. Neither wins, the unit records the clash and asks Naib, and builds nothing that depends on that point until they answer. Every other still-open item here keeps its written default.
