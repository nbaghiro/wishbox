# ADR 020: The calendar re-baseline and the R0 cuts

- **Status:** Decided (Naib, 2026-12-31)
- **Date:** 2026-12-31
- **Sources:** build-plan.md section 5.3 and the pending re-baseline inputs after 5.3.5, O21,
  O24, O25, O26, D4, sections 4.3 and 7.6; plan-review H12; lumen-composed.md section 10;
  reports/G0.md "Throughput".

## Context

The 46-week calendar accepted on 2026-12-22 (D4) was built for a pilot on templates. The
decisions of 2026-12-24 (D20 to D26) added work it didn't cover: the blocks and the registry, the
remaining physics modes and cameras, `toon3d`, Lumen per control scheme and the composed checker,
the parity corpus, the image lane, live play, the world-pack format, background builds and the
in-game widgets. Plan-review H12 estimated 70 to 90 weeks in total and asked for a re-baseline
with cuts for R0. Section 5.3 of the plan now has units for all of that work and proposed both.

## Decision

Naib approves the R0 cuts and the method of section 5.3 as written, and on 2026-12-31 also the
five-wave table of section 5.3.3 (O24), the re-estimate rule of section 5.3.7, the lane mapping
of section 7.6, and taking world packs out of R0 (O26, ADR 015). The week figures they produce
are estimates on an assumed throughput, and they are re-dated at G1 from M1's measured figure.

### The R0 cuts (section 5.3.2)

1. **Families open in waves of 3 or 4**, each gated on its acceptance script and its Lumen
   providers. Wave 1 is the R0 set at G3; waves 2 to 5 open one at a time in M4, and every family
   is open by G4 (D21). The families in each wave are section 5.3.3's (O24): wave 1 is jump and
   run, explore and find, catch and dodge, and sneak and escape; wave 2 puzzle, story and quiz,
   and board and cards; wave 3 fly and float, race, build and stack, and blast and battle; wave 4
   defend, music and rhythm, and grow and care; wave 5 sports and party, and sandbox and toys.
2. **The 2D modes and `char3d` first.** M1 builds `none`, `path`, `grid`, `plat2d`, `free2d` and
   `char3d`. SIM-10 and SIM-11 move from M2 to M4, ahead of wave 3. Rapier stays deferred (D13).
3. **Images limited to backdrops and sprites at first.** Layer splitting (IMG-5) and the R1
   sampling work (IMG-10b) are in M4.
4. **Ghost runs before live play.** LIV-2 is built during the R0 checks for the family, LIV-1 in
   M4, and LIV-3 to LIV-5 after G4, inside R1 (O27).
5. **World packs out of R0** (O26, decided 2026-12-31, ADR 015). R0 uses library worlds and
   generated spaces. WPK-1 to WPK-4 move into M4 ahead of WPK-5, the job runner for R1, which
   depends on WPK-4. WPK-4 still makes the first packs by hand, with the Claude Agent SDK, before
   the job runner exists.
6. **R1-only units out of R0.** DAT-6 (consent), DAT-7 (email) and OPS-5 (flags and cohorts)
   move into M4, joining PIL-2, LIV-1, LUM-13, IMG-5 and IMG-10b. APP-6 keeps only what R0 uses
   until DAT-6 lands, and DAT-6 is first in M4 so consent is tested well before G4.

### The method (section 5.3.4)

Each milestone's length is the longer of its critical path in unit-days and its total unit-days
divided by the throughput. One week is added for the founder gate, then 15% for contingency, and
the result is rounded to whole weeks. IMG weeks count as 5 unit-days. Phase 0 keeps its 4-week
estimate, and the R0 checks a fixed 3 weeks that carry LIV-2.

### The throughput (O25)

2.5 unit-days of work per working day, on average, for one founder running coding agents. This
is an assumption, not a measurement. The workflow runs at most three units at once, and the gap
to 3 is founder review, gates and integration.

### The calendar, as estimates

At 2.5 the method gives about 71 weeks to R0 and about 91 weeks to G4 (section 5.3.5), against
46 weeks for the whole pilot before. At 2.0 they become about 86 and 110, and at 3.0 about 62 and 79 (section 5.3.6). R1 starts at about week
91 only if the founder's R1 gates (counsel, provider terms, the image provider) have closed by
G4, and those aren't costed in unit-days.

Taking packs out of R0 (O26) moves WPK-1's 6 unit-days out of M2 and WPK-2 to WPK-4's 24 out of
M3, all into M4. By the method above, that brings R0 forward by about 2 weeks, to about week 69,
and leaves G4 at about week 91 (estimates, the last row of section 5.3.6). The milestone lengths
become 15, 25, 22 and 22 weeks. The calendar table in section 5.3.5 still shows the earlier
placement; the G1 re-plan redraws it.

### Scheduling until TRN-11c

M2 and later units are held until TRN-11c, the family-test kit, lands, so every build slot goes
to the first version first. This is a scheduling choice for the build workflow, made
on 2026-12-31. It doesn't change any gate: merging this ADR still lifts the calendar gate on M2,
and the held units start once TRN-11c is merged and their own dependencies and lane ADRs are in
place.

### Re-planning (section 5.3.7)

- **At G1**, M1's measured unit-days per working day replace 2.5, the M2 to M4 rows are
  recomputed by the method above, and this ADR is amended with the new dates.
- **At each later gate**, the report compares estimated and actual unit-days per lane, and a
  lane more than 25% over its estimate is re-estimated before the next milestone starts. Naib
  approved this rule on 2026-12-31.
- **At G0** this ADR would have been amended only if P0-8 changed the waves (section 4.3). The G0
  report found version 2's open-set validity at 100%, so no G0 amendment is needed.

### Pending inputs for the G1 re-plan

These were added after the calendar table and aren't counted in it. The G1 re-plan takes them up.
All figures are estimates.

- **Console changes (2026-12-25):** about 22 unit-days: 7 in M1 (SCH-9, SIM-5, SIM-9, REN-1,
  REN-2), 7 in M2 (REN-3, REN-6, DAT-5, MEC-2), 3 in M3 (TRN-1, APP-9) and 5 after G4 (LIV-4),
  plus about 1 to 2 days in Phase 0. SIM-5 and TRN-1 sit on their milestones' critical paths, and
  SIM-9 on the chain to TRN-11b.
- **Resource profiles (2026-12-27):** HAR-7 grows from 3 to 5 unit-days in M2. No devices are
  bought, so P0-7 has no purchase.
- **Family-test kit (2026-12-28):** TRN-11c adds 4 unit-days to M1 after TRN-11b on the chain to
  G1, which lengthens M1's critical path from 55 to about 59 days. PIL-7, the playtest, is a
  founder action and isn't costed.

## Consequences

- The 46-week calendar of 2026-12-22 is no longer the approved one, and D4's week figure is
  superseded by this re-baseline. D4's scope decision, the full pilot, stands.
- Merging this ADR lifts the calendar gate on every unit in M2 and later. Each unit still waits
  on its own lane's ADRs under the mapping in build-plan.md section 7.6, decided with this ADR,
  and the M2 units also wait for TRN-11c as a scheduling choice (above).
- The lines that called the calendar pending (the note at the top of build-plan.md, the D4 row,
  the "Delivery plan" row of section 2.4, the heading of section 5.3 and ADR 001's calendar
  bullet) now point here.
- G0's throughput reading can't support a figure: Phase 0's code units ran in four calendar days
  against a four-week estimate, the plan has a day estimate only for P0-8, and part of Phase 0's
  scope moved to M1. G1 is the first point with enough completed units to measure.
- The pending inputs add work to M1, M2 and M3, so the re-plan at G1 is likely to move the dates
  later as well as recompute them. How far depends on the measured throughput.

## Alternatives considered

The first two are in section 5.3.6, and neither is adopted:

- **Opening waves 4 and 5 during R1.** About 28 unit-days, about 3 weeks, out of M4 (estimate),
  but G4 would ship without every family open.
- **Starting LIV-3 to LIV-5 before G4.** Live play from R1's first day, for about 2 more weeks in
  M4 (estimate).
- **Two hand-made packs in R0, shipped if they pass in time** (O26's earlier default). R0 would
  have had packs, at about week 71 rather than about 69 (estimate). ADR 015 records the
  decision.
