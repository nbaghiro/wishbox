# ADR 018: Turn classes, the new-game path, the scopes, the before and after commit split, the fallback, and the latency lines

- **Status:** Decided (Naib, 2026-12-29)
- **Date:** 2026-12-29
- **Sources:** releases-and-turns.md sections 2 to 6, section 7 and section 10 items 9 to 16,
  18, 19 and 21 to 23; plan-review H7; build-plan.md 3.7, 6.8; reports/G0.md (P0-8).

## Context

Plan-review H7 found the turn pipeline still shaped for templates. The first game was Haiku
filling one of two templates, `probe` and `look` weren't model tools, a chat edit ran seven steps
in sequence with tuning and tape replay on top, and the fallback to the nearest golden game
dropped the mechanic the kid asked for. releases-and-turns.md sections 2 to 6 reshaped the
pipeline for block recipes as Contracts, and left the product choices inside it pending Naib.

## Decision

### The Contracts, kept

The Contracts of sections 2 to 6 stand as written, with none reversed: the `new-game` class and
its two versions (2.1, 3), hard handler deadlines, `probe` and `look` as model tools (2.2), the
scope table per block collection (2.3), the before and after commit split with the line writer
beside Lumen (4), the capped `difficulty` search before commit under `chat_edit` (2.1, 5.5), and
the fallback order with a server-computed `dropped` list (6).

### The defaults, adopted

- **Item 16, version 1 on a timeout.** The intent call has a 3.5 s deadline. Past it, the server
  picks a base by matching words against the base index, applies no ops, and Nova uses a
  templated line; version 2 writes the intent itself (3.1).
- **Item 9, rebasing version 2.** If the kid changed version 1 while version 2 was building, the
  server rebases with stale-base revalidation, then re-applies the kid's ops on version 2, and if
  both fail it drops version 2 with a plain line and offers to build again (3.2).
- **Item 10, tape replay cap.** The 20 most recent winning tapes per game are replayed after
  commit. A regression keeps the version current and Nova offers undo after the round (4).
- **Item 19, the quiz answer check.** A model other than the question's writer checks every graded
  choice with a `checked` or `fiction` source, beside Lumen in step 4, charged to the class's cost
  line (4). The `graded` mark stays out of every handler scope and is written only by the version 2
  plan step (2.3).
- **Item 21, art requests and scopes.** An art request's `target` is checked against the class
  scope like a `set` op, so `mechanic` may request art for a thing's look but not a backdrop
  (2.1, 2.3).
- **Item 22, the `difficulty` scope.** `set` on numeric fields only, pinned values excluded,
  module params with numeric domains included, and the `knob` column when the fallback runs (2.3).
- **Item 11, the latency lines.** `structural_edit = [7000, 20000]` and
  `full_build_offered = [30000, 100000]` join `[latency_ms]`, and `chat_edit` covers `knob`,
  `content`, `difficulty` and `explain` (5.2, 5.4, 5.5).
- **Item 18, `explain` latency.** Measured against `chat_edit` from `input.final` to the end of
  Nova's line (5.5).
- **Item 12, must-haves.** At most three per request: the cast the kid named and the things the kid
  said happen. Playful and look-only details are nice-to-haves (6).
- **Item 13, the fallback reserve.** The loop keeps 20% of its budget for one step down the ladder
  (6).
- **Item 15, version 2 in the slice.** Validated and run for 60 s only, offered behind a
  development flag to Naib and not to the children, because the full server review doesn't exist
  before M2 (8).
- **Items 14 and 23, the P0-8 spike.** The targets in 7.3 and the US$150 live spend cap, and the
  twenty demos hand-written as block recipes with about a dozen presets cut from them, demo
  prompts scored leave-one-out (7.1). P0-8 has already run against these defaults (below), so
  adopting them records the basis it ran on.

### What P0-8 measured

These are measurements from the G0 report, fourth live pass, 210 runs of each pipeline over 70
prompts on Naib's Mac through the signed-in CLIs. Version 1 was valid at the first try on 100% of
prompts, and version 2 within two repairs on 100% of demo and open prompts. Modules were needed on
2% of open prompts and "not yet" on 4%. Spend was US$82.30 over all four passes. Version 1's model
call took 6.6 s at p95 against the 2.8 s target, and version 2 ran in 12.2 s at p50; both latency
figures came through the CLI and aren't representative of the API path. The preset set grew from
12 to 16 during the spike. The 2.8 s target stands, the 3.5 s deadline and the word-match fallback
cover the gap, and TRN-11's slice measures the call on the API.

## Still to measure

None of these is decided by this ADR. Each per-step figure in sections 2 and 5 is an estimate until
measured, and `budgets.toml` is set from the measurements with the device and workload named.

- Every token, tool-call and latency figure in sections 2 and 5: the model calls from the spike,
  the rest from the slice, and version 1's call again on the API path.
- Whether the model's first numbers are good enough for a first round without tuning in front (4).
- How often the capped `difficulty` search reaches the band within 1.5 s (5.5). If the fallback is
  common, the cap comes down before the line changes.
- The server cost of tape replay and tuning per edit (4).
- The quiz answer check's latency and cost per question (4).

## Consequences

- The changes the spec's section 9 lists for build-plan.md 2.4, 3.7, 5.2 and 6.8, production-plan.md
  flow 1, engine-flexibility.md 7.1 and 7.3, and walkthrough-goose.md 3 and 3.1 are already applied;
  what changes now is that their "Proposed (pending Naib)" labels become decided, including the two
  new lines in `budgets.toml`.
- A structural edit now has its own, longer line, so the kid waits longer for those edits than
  `chat_edit` allowed. The acknowledgement still arrives under `first_words`.
- The model's first numbers are what the kid plays first, since tuning moved after commit, so they
  must come from the catalogue's stops for the band.
- Under the lane mapping in build-plan.md section 7.6 (itself proposed, pending Naib), TRN waits on
  017 and 018, so merging both releases the TRN lane.

## Alternatives considered

- **One build per new game, written in full.** Fewer moving parts, but the summed estimate for a
  full build (about 29 s at p50) is well above `first_playable`'s 8 s at p95.
- **Tuning and tape replay before commit.** The model would never guess a speed, but the estimated
  1.1 to 10.5 s they add pushes a chat edit past its line.
- **Keeping structural edits under `chat_edit`.** One line to report, but its estimated sum (19.6 s
  at p95) can't fit, so the line would be missed by design.
