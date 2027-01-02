# ADR 021: Code principles, the guard and the thin client

- **Status:** Decided (Naib, 2026-12-26)
- **Date:** 2026-12-26
- **Sources:** build-plan.md D8, sections 7.1 and 7.2, OPS-7; console-release.md section 6
  item 9; .docs/guard-gaps.md; CLAUDE.md.

## Context

Coding agents write most of Wishbox. Rules that only live in a document get bent when an agent
is chasing a green tier, so D8's principles are enforced by `tools/guard` in pre-commit and CI.
P0-2's reviews showed the guard can still be bypassed in ways listed in .docs/guard-gaps.md.

## Decision

- **D8 as written:** one longer file per concept, one entry file per crate or package, strict
  lint and typing in Rust and TypeScript, and no suppressions of any kind, with one audited
  module for the `unsafe` at the wasm boundary. Tests use real code, with no mocks.
- **The guard blocks** in pre-commit and CI at every milestone, with no override flag. OPS-7
  closes the gaps in .docs/guard-gaps.md during M1, highest first, and the per-unit reviewer reads
  the full diff in the meantime.
- **The thin client:** business rules stay on the server, ops and hashes stay in `schema`, and
  `@wishbox/client` holds only session state, so a native shell re-implements little. An
  embedded interpreter without a JIT (QuickJS or Hermes) is recorded as an escape hatch for a
  native shell, subject to platform policy.

## Consequences

- Agents can't merge work that weakens a check without it showing in review.
- Some fixes take longer, because the code has to change instead of a rule being switched off.
- Offline editing waits for a server, which is acceptable for home use on one network.

## Alternatives considered

- **The guard advisory after G1.** Faster merges, but it removes the check agents are most
  likely to route around.
- **A fatter client for offline editing.** More for any native shell to re-implement, and two
  places where rules could drift.
