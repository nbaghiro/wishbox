# ADR 008: Hosting, observability and auth, home first

- **Status:** Decided (Naib, 2026-12-26)
- **Date:** 2026-12-26
- **Sources:** build-plan.md O1 to O3, D27, section 6.11; releases-and-turns.md section 1.4.

## Context

O1 planned AWS in `ca-central-1` from the start. D27 then put every live model call on the
Claude and Codex CLIs signed in on the founder's Mac until the public release, so the server has
to run where those CLIs are. The first users are the founder's own children at home.

## Decision

### Until R1: home first

The server, the job workers, Postgres 18, object storage and Mailpit run on the founder's Mac, or
another home machine the founder picks, from the same containers as the local stack (`infra/compose.yaml`).
Observability is OpenTelemetry to self-hosted Grafana, Tempo and Loki in the same stack (O2), so
no vendor receives child-adjacent data. Auth is O3 as written: grown-ups by email magic link
plus passkey, children by profile and picture code on a grown-up's device, with the device
pairing sign-in reserved. Devices on the home network reach the server over HTTPS on the local
network.

### At R1: AWS

With the API switch (D27), the same containers move to AWS in `ca-central-1` as O1 describes:
ECS Fargate, RDS Postgres 18, S3 with CloudFront and per-family KMS keys, staff on a separate
OIDC origin. "Hosting on AWS" joins the R1 gates in releases-and-turns.md section 1.4.

## Consequences

- No cloud bill before R1, and model calls stay on the subscriptions as D27 intends.
- The home machine has to be on for the children to play; a backup of its Postgres and storage
  runs nightly (OPS-6 starts as a home backup and restore drill).
- OPS-2 splits: a home deploy for R0, and the AWS deploy with a clean-account staging run before
  R1. Containers, migrations and config stay identical, so the move is a deploy, not a port.

## Alternatives considered

- **AWS from M1, as O1 was written.** Production-shaped from day one, but model calls would need
  a bridge from the Mac to the cloud, which is fragile and odd for home use.
- **A managed platform (Fly.io or Render).** Simpler than AWS, with the same bridge problem, and
  each provider would need to clear the provider-terms gate.
