# ADR 022: Test strategy and model handling

- **Status:** Decided (Naib, 2026-12-26)
- **Date:** 2026-12-26
- **Sources:** build-plan.md D6, D27, sections 6.2, 6.6, 6.9 to 6.11; engine-flexibility.md
  section 12 item 9; releases-and-turns.md section 7.1.

## Context

The agents are the part of Wishbox the children talk to, and model behaviour changes under us.
Tests have to be fast and repeatable on every commit, yet still reflect what the real models do.

## Decision

- **Recorded real responses on every commit.** Cassettes of real model calls replay strictly in
  the commit tier; a miss fails with a re-record message. Model evals replay on cassettes there
  too and fail on a regression against the last approved baseline.
- **Live tiers.** A nightly live run re-records cassettes and runs a stratified live eval sample;
  the weekly tier runs every suite live, including the open-ended eval from P0-8's prompt set.
  Random simulations that need new turns call the live model under a cap. Every live run stays
  inside its `budgets.toml` `[cost_usd]` line, metered in API dollars.
- **A stand-in model only for fault injection** in the simulation harness, kept there by an import
  rule.
- **Subscriptions until R1** (D27): live calls go through `claude -p`, with `codex exec` as an
  independent judge; the API replaces both at the R1 switch.
- **Every turn traced** (section 6.11): evals score from traces as well as outputs, failing home
  turns become candidate eval items for founder approval, and a nightly report tracks the day's
  real turns.
- **Judges** are used only at Cohen's κ of at least `judge_kappa_min` against the founder's 100
  labels, with Claude and Codex agreement reported.

## Consequences

- Commits stay fast and deterministic; model drift shows up nightly, not mid-merge.
- Cassettes age, so the nightly re-record and its diff are watched like a test.
- Live runs share the founder's subscription limits with the build, so they are paced.

## Alternatives considered

- **A live sample on every commit.** Catches drift sooner, but it's slow, flaky and spends the
  subscription limits the build needs.
- **A deterministic stand-in model for most tests.** Fast and free, but tests would stop
  reflecting real model behaviour, which D6 rejected.
