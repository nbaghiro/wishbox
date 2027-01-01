# ADR 016: Lumen over composed rules

- **Status:** Proposed (pending Naib)
- **Date:** 2026-12-31
- **Sources:** build-plan.md resolution D4 (section 2.1, group D), D5 and D14 in the same group,
  O19, O22, section 3.6, the LUM units in 5.2; engine-flexibility.md section 12 items 6 and 14
  and section 13; lumen-composed.md; rules.md section 11; slots-and-graphs.md section 9;
  plan-review H5.

## Context

Lumen is the review that tells a kid whether their game can be won. Its first design had a
checker per game family, keyed to four goal names. The decisions of 2026-12-24 (D20, D21) removed
goal names and genre fields: every family is in the pilot, built from eleven generic blocks, so a
checker per family has nothing to key on. Plan-review H5 found that catch and most goals had no
checker at all. lumen-composed.md works out what Lumen can prove about a composed game without one.
It is a proposed spec: nothing is built, its effort figures are estimates and its thresholds are
design targets.

## Decision

### What's already decided

- **No checker per family and no goal names** follow from D20 and D21, and build-plan.md's
  resolution D4 is written on that basis.
- **The three Graph rows** of the trigger normalisation table (`graph-ended` with and without a
  node filter, and `at-ending`) were decided by Naib on 2026-12-25 (slots-and-graphs.md section
  9.2, lumen-composed.md section 5.1).
- **Sampled statistics are computed on the server only** (D14), and zero wins is Unknown and
  blocks (resolution D5).
- **Games with no goal (O19) and ranked-`end`-only games (O22)** were approved by Naib on
  2026-12-31 as build-plan.md writes them. They're described below.

### What this ADR records, as the plan and the spec write it

- **Goals come from rules.** In a recipe that isn't a sandbox, every rule that can claim `win`,
  `lose` or `end`, following emit chains up to the cascade depth cap, gives one normalised goal
  record, so one goal written two ways gives one record (resolution D4, lumen-composed.md 5.1).
- **The effect graph** records which writers can change each stat and template supply, with sign
  and bound, built once per version beside the event and population graphs (section 3).
- **The checkable subset** is defined per goal: tracked quantities and monotone thresholds
  (section 4). Inside it Lumen computes a potential, can refute an impossible goal with a cut that
  names the quantities, and checks traps statically. Outside it the claim falls to Sampled, or to
  Proved where tapes win every served seed, and the review records why (section 6). Positive
  claims still need tapes (section 3.6 of the plan).
- **Fact providers are recognised by pattern** over the normalised recipe and effect graph,
  never by a preset's name, so a copied and edited preset gets the same facts (section 7). The old
  catch checker becomes the `arrivals` provider. Composite goals stay ordered sub-goals, and the
  verdict is the weakest part.
- **The parity criterion** for the twenty demos is "the same claim class or better, and the same
  bot outcome" on seeds 1 to 8, with no fault (engine-flexibility.md section 12 item 6,
  lumen-composed.md section 8.1). Doing nothing must lose, except in survive goals and sandboxes;
  this supersedes engine-flexibility.md section 12 item 6, which the archive keeps as written. It replaces "the same verdict", which
  would need each demo's own checker.
- **Games with no goal (O19).** A recipe is a sandbox when no rule can claim `win` or `lose`. It
  must set `meta.goal: "none"`, gets `Claim::NoGoal`, skips every goal check, and is shareable
  when the look checks, performance checks and fuzz tapes pass. A recipe with no `win` or `lose`
  rule and no `meta.goal: "none"` fails validation, so a forgotten goal is still caught
  (rules.md section 11).
- **A game whose only outcome is a ranked `end` (O22)** is a sandbox under O19. The model writes a
  competitive game with a `win` or `lose` rule and uses a ranked `end` only as the time-up
  ending. Ranked `end` in goal games stays as lumen-composed.md section 9.4 handles it.

### The defaults of lumen-composed.md section 13

Every item is adopted as written except 7, 8, 11, 16, 17 and 23, which have product weight, item
24 (Ember Hill) and item 21 (the goose fix, which belongs with the goose fixtures). Those stay
proposed under "For Naib" below, and agents keep building against them until Naib answers.

## Consequences

- The Lumen lane grows from 43 to about 119 working days (estimate), about 84 of them before wave
  1, with a planning range of 100 to 140 (lumen-composed.md section 10). build-plan.md counts 123,
  which adds LUM-2L's 4 days for the later modes. Parity finding design gaps rather than bugs is
  one of the things that would push the calendar later (build-plan.md 5.3.6).
- A family opens only when its providers pass, which is how cut 1 of ADR 020 gates the waves.
- Some games will only ever be Sampled, such as stacking games under `rigid`. A missing proof is
  shown as Unknown, never as "this can't be done" (section 6).
- `Review` gains a `coverage` field (proposed, section 6), so the harness can track how many
  generated games land in the subset.

## Alternatives considered

- **A checker per family.** Strong per-family proofs, but there are no family fields to key it on,
  and a preset copied under another name would escape it.
- **Sampling everything.** No subset to define, but no game could be refuted or shown free of a
  supply trap, as the goose game needs (lumen-composed.md section 11).

## Still to measure

None of these is decided by this ADR.

- The static pass's cost per version, first in P0-8, and the trap-seeking bot's, first in LUM-5.
- The baseline class of each demo, by running each prototype check on seeds 1 to 8 (section 8.2),
  which CON-8 does.
- How many open-prompt games land in the subset, from `coverage` over the open-ended eval.

## For Naib

1. **Item 7, traps.** Should a trap with a witness block the version like a Refuted claim?
2. **Item 8, outside the subset.** Should Refuted be ruled out there, so an unwinnable search
   gives Unknown?
3. **Item 11, the parity order.** Should a drop from Proved to Sampled count as a parity failure?
4. **Item 16, the fairness band.** Is `0.6/n` to `1.4/n` win share over 20 seed pairs the band
   to build against?
5. **Item 17, out-of-band fairness.** Should it block interchangeable recipes and only warn in
   asymmetric ones?
6. **Item 23, the lane estimate.** Do you accept about 119 working days for the Lumen lane (100
   to 140, estimate) as the planning figure?
7. **Item 24, Ember Hill's `coins` and `hearts`.** Should a stat nothing writes count as a
   constant per template, so those goals are tracked rather than Sampled?
8. **The goose fixtures** (engine-flexibility.md section 13 item 16, with lumen-composed.md item
   21's `too-few-left` fix): should `goose-solo-draft` and `goose-solo` be the fixtures parity
   cases G1 and G2 run on?
