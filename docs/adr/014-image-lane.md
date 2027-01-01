# ADR 014: The image lane and its providers

- **Status:** Proposed (pending Naib)
- **Date:** 2026-12-31
- **Sources:** build-plan.md D15, D24, O28, section 5.1 (the IMG lane) and the IMG table in 5.2;
  engine-flexibility.md section 12 item 7 and section 13 decisions 1 and 5; art-pipeline.md;
  image-bakeoff.md; releases-and-turns.md sections 1.4 and 1.6; ADR 017.

## Context

D24 brought generated images into the pilot on 2026-12-24, with Nano Banana 3 as the primary
provider and gpt-image-2.6 flare as the fallback, chosen on quality and price from one bake-off.
art-pipeline.md turned that into a lane: how the model asks for art, the checks every image
passes, how it arrives in a game, what it costs and how latency is measured. ADR 017 then made
child-directed provider terms an R1 gate and decided what happens if the primary has to switch.

The bake-off's numbers come from one day, one request at a time, with Nano Banana 3 reached
through Replicate rather than the production route. They aren't production figures, and
art-pipeline.md section 12 requires a direct measurement before any latency target is set.

## Decision

### What's already decided

- **Images are look data and never reach the simulation** (D15, engine-flexibility.md section 13
  decision 1). An image fills only an `ArtSlot` on a look path, which is in `lookHash` and never
  in `simHash`, so art never changes a body, a rule or a Lumen verdict (art-pipeline.md sections
  1 and 3.2).
- **A game is playable before any art is ready.** The library look draws until an image is
  `ready`, and again if it fails or is recalled (engine-flexibility.md section 8.4).
- **Kinds per release** follow releases-and-turns.md section 1.6 (ADR 017): backdrops and
  sprites (`backdrop`, `prop`, `particle`) in R0 and R1, and the other kinds in R2.
- **Provider terms are an R1 gate** (ADR 017, O28). Naib asks Google and OpenAI in writing
  during P0-7, and if Google hasn't confirmed by G3, the primary switches to gpt-image-2.6 flare
  before M4 starts.
- **Single-provider mode** (art-pipeline.md section 9.4, decided in ADR 017): with one cleared
  provider, one passing style pack enables a finish, a failed call retries once on the same
  provider, and the cache serves no asset from a provider that isn't active.

### The lane's Contracts

These stand as art-pipeline.md writes them, and the ADR points to them rather than copying them:
the `ArtRequest` shape (3.1); art jobs written in the same transaction as the turn's commit, so
the lane stays out of the turn's latency (3.3); the thirteen job steps (4); OCR on every image
that can reach a screen (5); arrival as a server `set` on look fields, queued like a turn (7);
no person reviewing an image before a kid sees it, with sampling and recall afterwards (8); one
`ImageProvider` adapter, with which provider serves which kind kept in configuration (9.2);
style packs per finish and per provider (9.3); the provider and model in the cache key (10); and
a direct measurement run before any latency target (12).

The lane is IMG in build-plan.md, units IMG-1 to IMG-11, and art-pipeline.md section 14 now uses
the same names.

### The provider choice

D24's order stands: Nano Banana 3 is the primary and gpt-image-2.6 flare the fallback, and both
get style packs (IMG-9), so either can serve every enabled finish.

IMG-11 in M3 re-checks that order rather than choosing it. It runs the direct measurement of
art-pipeline.md section 12 against both providers from the production server region and reports
latency, error rate and price. Those figures fill the `budgets.toml` lines and the price table;
they don't switch the primary by themselves.

Google's written answer under O28 is what decides a switch. If Google hasn't confirmed
child-directed use in writing by G3, the primary moves to gpt-image-2.6 flare before M4 starts
(ADR 017). That switch applies from R1. R0 is the home build on Naib's devices and stays on Nano
Banana 3 (releases-and-turns.md section 1.6).

D24, engine-flexibility.md section 13 decision 5 and art-pipeline.md section 2 already record
this order, so none of them changes for it. Decision 5's last sentence still calls the timing
of the terms work pending; ADR 017 settled it, and the archive keeps the sentence as written.

### The defaults of art-pipeline.md section 17

Items 1 to 25 are adopted as written, except items 14 and 21, which stay proposed under "For
Naib" below. Items 15, 18 and 22 (the art cost lines, the deadlines and the reservation for an
unmeasured price) are starting values that IMG-11 replaces with measured ones, as section 12
already says.

Two choices are settled by measurement rather than named now:

- **The image safety classifier and its threshold** (item 27, steps 6 and 10 of section 4) are
  chosen at IMG-3, from the red-team set, by the measured false-pass rate: the share of images
  that should be blocked and aren't.
- **The background-removal fallback** (item 25, section 9.1) is chosen at IMG-4 the same way, by
  test, if no self-hosted model passes. Whatever it names joins the provider-terms list for the
  R1 review.

Item 26 is marked decided in art-pipeline.md, since ADR 017 placed the terms work before R1.
Section 14 now uses the IMG unit names of build-plan.md and lists the KTX2 copy that IMG-4 and
IMG-6 make.

Until IMG-11 reports, the cost and latency figures in art-pipeline.md sections 11 and 12 stay
list prices and bake-off measurements, and `art_arrival` in `budgets.toml` stays at 0.

## Consequences

- Switching the primary, for one kind or for everything, is a change to the provider config
  file and a deploy, with no code change (IMG-1's exit criterion).
- IMG-9's style packs on both providers are what make a switch under O28 cheap. They're also
  the largest IMG unit (5 weeks, estimate, plus Naib's labels).
- Both checks on the provider land around the end of M3: IMG-11 runs in M3, and O28's deadline
  for Google's answer is G3. Only the second can switch the primary.
- Cost lines for art (`[cost_usd.art]`) are planning prices until IMG-11 and the ledger replace
  them, so the heavy-day limits in art-pipeline.md section 11.3 are stated limitations, not
  guarantees.

## Alternatives considered

- **Choosing the primary from IMG-11's run.** It would base the choice on production-region
  figures rather than the bake-off, but the terms answer under O28 can override any measurement,
  and switching late costs only a config change, so the measurement re-checks the order instead.
- **Human review before an image is shown.** engine-flexibility.md section 8.2 first had it, but
  it contradicts "never waiting on art" (8.4), so art-pipeline.md section 8 replaced it with
  automated gates before delivery and sampling after.
- **Replicate in production.** It was the bake-off's route, but it's a reseller, so the Google
  terms still apply through it (image-bakeoff.md section 6), and art-pipeline.md section 9.1
  rules it out.

## For Naib

1. **Item 14, generated images when a child is deleted.** The default keeps the images in the
   shared cache and deletes only the game's link to them, to confirm with counsel at R1. Is that
   the default you want agents to build against?
2. **Item 21, the `tuning` and `pack` server origins.** The `pack` origin carries the look-only
   pack updates that ADR 015 still holds open, so should item 21 wait for that answer rather than
   be adopted here?
