# ADR 007: Durable work on a Postgres job table

- **Status:** Decided (Naib, 2026-12-26)
- **Date:** 2026-12-26
- **Sources:** build-plan.md D2, section 6.2 (the harness oracles).

## Context

Reviews, world-pack builds, art, emails and deletions run in the background and must survive
restarts, retry safely and never run twice to different effect. The options were our own table in
the Postgres we already run, a library on top of it, or a workflow engine.

## Decision

Durable work uses a jobs table in Postgres: workers claim rows with `FOR UPDATE SKIP LOCKED`,
hold a lease with a deadline, retry with backoff up to a limit, and carry an idempotency key so a
retried job can't apply twice. A job is enqueued in the same transaction as the data change that
needs it. The harness tests the table directly (kill a worker mid-job, expire a lease, replay a
retry) through the oracles in build-plan.md section 6.2.

## Consequences

- Nothing new to host or operate, and no gap between a write and the job it needs.
- We write and test the claim, lease and retry code ourselves; it's small and the harness
  covers it.
- Long multi-step work is modelled as chained jobs with explicit state, not as one workflow.

## Alternatives considered

- **pg-boss.** The same design as a maintained library, with less code of our own, but another
  dependency with its own schema and upgrade path.
- **Temporal.** Strong for long workflows, but a separate service to host and run, which D2
  rejected for a product this size.
