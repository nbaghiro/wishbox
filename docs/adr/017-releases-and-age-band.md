# ADR 017: Releases R0, R1 and R2, the age band, and what each release gates

- **Status:** Decided (Naib, 2026-12-29)
- **Date:** 2026-12-29
- **Sources:** releases-and-turns.md section 1 and section 10 items 1 to 8, 17 and 20;
  plan-review H10; build-plan.md O7, O11, O27, O28, D24; ADR 008.

## Context

Plan-review H10 found three or four definitions of the first release. O7 described family
sharing with about 50 children aged 8 to 11, D24 said the first build is for Naib's own children,
and background-builds.md used ages 7 to 12. The privacy deferral in D24 depends on which of those
applies, and Google's terms rule out the primary image provider as soon as other families'
children use it. releases-and-turns.md section 1 proposed three releases and one band, and left
each choice pending Naib.

## Decision

Naib adopts the defaults of releases-and-turns.md section 10 that belong to releases. Each is
decided as the spec writes it, with the one reading of item 4 noted below.

### The three releases (item 17)

R0, R1 and R2 as the table in section 1.1 defines them. R0 is the home build for Naib's own
children on Naib's devices, with child profiles under Naib's grown-up account and no consent
flow. R1 is the family pilot for invited families, each with its own grown-up account and
verified consent. R2 is the public launch. Prototype sessions and the thin slice before R0 stay
test sessions, and nothing from them is kept as a game.

### The age band (item 3)

One band for every release, ages 7 to 12, with `7-8`, `9-10` and `11-12` inside it for difficulty,
the text caps and the kid-like bot (section 1.2). Ages 5 and 6 stay out (O11). Every R1 and R2
child account is under 13, so each needs verified consent.

### What each release gates

- **R0** ships on G3 and the five R0 checks of section 1.3: the safety suites at their blocking
  bars, Lumen's precision bars per family R0 ships, the latency lines measured on Naib's devices
  with device and workload named, the cost ledger with a daily cap Naib sets, and deletion of one
  child profile end to end. The two Contracts in 1.3 stand: the safety pipeline runs in full in
  R0, and nothing runs on Cloudflare until the hosting ADR (009) is merged.
- **R1** starts only when every gate in the section 1.4 table is met: G4, consent, counsel,
  provider terms, the image provider, model access on the API, hosting on AWS, the hosting ADR's
  cross-family coverage, cross-family play under the H11 model, and moderation.
- **R2** follows the six gates of section 1.5 (item 7), including an R1 report Naib approves and
  a billing decision, since O15 covers only the pilot.

### The other release defaults

- **Item 1, provider terms before R1.** Child-directed provider terms are an R1 gate, because R1
  is the first release in which other families' children reach the providers. This amends D24
  and engine-flexibility.md section 13 decision 5, which deferred them to the public launch.
- **Item 2, R1 size.** About 50 children, the number O7 already uses.
- **Item 4, R0 hosting, read with ADR 008.** The spec's default was the AWS default of O1. ADR 008,
  decided on 2026-12-26 after the spec was written, put R0 on a home machine and moves it to AWS
  at R1, and the spec's own R1 gate "Hosting on AWS" already assumes that move. So R0 hosting
  follows ADR 008, and the rest of item 4 is adopted as written: R0 has no live play.
- **Item 5, R0 data into R1.** It carries over inside the same family account, with Naib
  consenting through the R1 flow like any other grown-up. Nothing R0 made is visible outside the
  family before then.
- **Item 6, one image provider after a switch.** If the primary switches at the R1 gate, R1 runs
  on gpt-image-2.6 flare alone until a second provider passes the same terms gate. A failed image
  keeps the library look (engine-flexibility.md section 8.4), so an outage costs art, not play.
- **Item 8, packs, images and online play per release.** The table in section 1.6, which also
  answers realworld-worlds.md section 5 open question 1.
- **Model access switches at R1.** Live model calls run on Naib's signed-in subscriptions
  through R0 and the family playtests, and move to API keys under the company's own terms at the
  R1 gate, because R1 is the first release in which other families' children reach the models.
  This amends D27, which said "until the public release", to "until R1", and matches ADR 008 and
  ADR 022.
- **The hosting ADR (009) is late.** The spec has it merged before G0. G0 passed on 2026-12-28
  without it. The rule stands unchanged: nothing runs on Cloudflare until 009 is merged. 009 is
  now due before any LIV unit starts; it doesn't gate the thin slice.
- **Item 20, no live play in R0.** As build-plan.md O27 schedules it: LIV-3 to LIV-5 are built
  after G4, inside R1, and ghost runs within the family (LIV-2) are R0's only multiplayer feature.

## Consequences

- Every document names one release structure and one band. The changes section 9 of the spec
  lists for build-plan.md (O7, O11, section 1.1 and its "Releases" subsection, 2.4 "Age bands"),
  engine-flexibility.md section 13 decision 5, realworld-worlds.md section 5 and art-pipeline.md
  section 8 are already applied; what changes now is that their "Proposed (pending Naib)" labels
  become decided.
- O28 becomes founder work with no unit: Naib asks Google and OpenAI in writing during P0-7, and
  counsel reviews the provider-terms list alongside APP-8 in M4. If Google hasn't confirmed by
  G3, the primary switches before M4.
- R1 now carries a heavier gate list than D24 implied, so R1's start depends on legal and provider
  work that runs outside the build.
- Under the lane mapping in build-plan.md section 7.6 (itself proposed, pending Naib), merging
  017 releases the PIL lane, and TRN still waits on ADR 018.

## Alternatives considered

- **Provider terms at R2, as D24 reads.** Less founder work before the pilot, but R1 would send
  other families' children's data to providers whose terms don't permit it.
- **Separate bands per release (8 to 11 for the pilot).** Matches O7 as first written, but the
  catalogue, the text caps and background builds would carry two definitions.
- **R0 on AWS from the start (O1).** Production-shaped early, but superseded by ADR 008 for the
  reasons recorded there.
