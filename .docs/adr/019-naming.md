# ADR 019: Naming and brand

- **Status:** Decided (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** build-plan.md D26 (section 1.4) and section 4.2; ui-and-brand.md sections 5, 6
  and 9; engine-readiness-2026-12-25.md sections 3 and 7; spec/abi-v1.md sections 9.1, 10, 11,
  12, 13 and 14; world-packs.md sections 2.4 and 3.2; art-pipeline.md section 10; monorepo.md;
  realworld-worlds.md section 6.

Naib decided on 2026-12-25 that the project is Wishbox in code and formats, set before anything
freezes, and that Wishbox has one kid-facing helper, Nova. What isn't settled yet is listed under
"Still open".

## Context

The docs were written for a product codenamed Ghosties, with a cast of eight ghosts who each had
a job (Boo builds, Lumen playtests, Fern lays out levels). The product is Wishbox: a neutral
platform where art styles belong to games (D26). Names in code and formats matter more than
names in copy, because hash domain tags and the tape magic freeze with ABI v1 in Phase 0 and
tapes are stored for good. Renaming after the freeze would change every hash and need a new tape
version.

## Decision

### 1. Wishbox everywhere in code and formats

The product, the app, the brand and the project are all Wishbox. Ghosties was the codename until
2026-12-25. The identifiers:

| Kind | Identifier | Where it's defined |
|---|---|---|
| Repo | `~/Documents/code/wishbox`, root folder `wishbox/` | monorepo.md |
| Package scope | `@wishbox/*`: `config`, `spec`, `engine`, `protocol`, `mechanics`, `client`, `agents`, `db`, `ui`, `overlays`, `images`, `brand` | monorepo.md "Packages and apps" |
| Dev tool | `wbx`, the native binary in `crates/cli` (`codegen`, `replay`, `trace`, `corpus`, `minimise`, `bench`, `pack`) | monorepo.md "Crates" |
| Mechanics types | `wishbox-mechanics.d.ts`, generated into `@wishbox/spec` | build-plan.md 3.5 |
| Recipe hashes | `wishbox/sim/1`, `wishbox/look/1` (BLAKE3-256) | build-plan.md 3.3 |
| State and replay hashes | `wishbox/state/1`, `wishbox/tape/1`, `wishbox/snapshot/1`, `wishbox/event-key/1` | abi-v1.md 9.1 |
| Pack hashes | `wishbox/pack-sim/1`, `wishbox/pack-look/1`, `wishbox/pack/1` | world-packs.md 3.2 |
| Art cache key | `wishbox/art/1` | art-pipeline.md 10 |
| Binary magics | `WBTP` (Tape v1), `WBSN` (snapshot), `WBBR` (binary recipe), `WBCF` (review config), `WBRV` (review output) | abi-v1.md 10 to 13 |

Every tag is applied by the one rule of abi-v1.md 9.1,
`H(tag, m) = HASH(u8 len(tag) ‖ utf8(tag) ‖ m)`. A new tag follows the pattern
`wishbox/<name>/<version>`, and a new magic starts with `WB`.

### 2. When the names freeze

The rename happened before any format froze, so it changed no stored hash or tape. The tag
strings, the hash rule and the magics in Tape v1, the snapshot header and the review envelope
freeze with ABI v1 at the end of Phase 0 (ADR 011 section 7). The pack tags freeze with the pack
format (ADR 015) and the art tag with the image lane (ADR 014). The package scope and `wbx` are
names in the repo, not formats, and can still change by ADR, though every rename after P0-3
also changes the committed API snapshots.

### 3. What Ghosties is now

- The name Ghosties survives only as the name of the ghost cast, an art set. It isn't the
  product, a package, a tag, a magic or a folder.
- The archived design-doc and eng-doc snapshots in `.docs/design/` keep the old name, including
  their PDF file names. They're the record of what was written then and aren't edited.
- Every live doc (build-plan.md, monorepo.md and `.docs/spec/`) was renamed on 2026-12-25.

### 4. A neutral Wishbox platform (D26)

- The app carries the Wishbox brand. Art styles belong to games, and a game's look never
  restyles the app (ui-and-brand.md 5).
- `packages/brand` is Wishbox only: tokens, fonts and the mark (APP-1). Finish palettes live in
  `crates/art`, not in `brand` (ui-and-brand.md 5.4).
- Wishbox colours can't leak into games: `overlays` imports neither `@wishbox/ui` nor
  `@wishbox/brand`, and nothing in `crates/render`, game code or overlay styling imports
  `@wishbox/brand` (monorepo.md "Rules").

### 5. One kid-facing helper, Nova

Wishbox has one kid-facing helper, Nova, who builds the game and plays it to check it. Nova
replaces Boo (the builder voice in older docs) and the two names proposed on 2026-12-24, Hatch
for the builder and Tick for the playtester.

- Kid-facing findings read as Nova speaking: "I played it, and the last jump is too high." Claim
  cards use the same voice ("I finished it", "I won 7 of 10 runs"), as build-plan.md section 3.6
  lists.
- Lumen stays the internal engineering name of the review system: the `lumen` crate, the LUM
  units, verdicts and claims in docs. It never appears in kid-facing copy.
- Specs say Nova where they mean the helper's line in the UI. Where they mean the internal turn
  agent or the review system, they use role words ("the builder agent", "Lumen").
- `packages/brand` holds Nova's name and art. Every kid-facing string that names the helper reads
  it from there, so a change after the trademark check is one value, not copy across the app.
- The ghost cast (Wisp, Mallow, Peaches, Fern, Pages, Penny and the rest) stays only as an art set
  games can use. None of the ghosts appears in the app, and the progress card names steps rather
  than helpers.

## Reasons

- One name in code, formats and copy avoids a second rename, which after the freeze would mean
  new tag versions, a new tape version and every golden hash re-recorded.
- Short, uniform tags and magics make the bytes self-describing and easy to check in both Rust
  and TypeScript.
- Keeping the ghosts as an art set keeps their value as characters without implying the app has
  a ghost style.
- One helper who builds and checks gives the chat one voice, so a kid doesn't have to work out
  who is talking or why two characters disagree.
- Reading Nova's name from `packages/brand` keeps the trademark check cheap to act on.

## What it rules out

- Ghosties, `ghosties` or a `GH` or `GP` prefix in any package, crate, tag, magic, folder or
  kid-facing string.
- Editing the archived snapshots to the new name.
- A second kid-facing helper, and Boo, Hatch, Tick, Lumen or any ghost name in kid-facing copy.
- Hard-coded helper names in kid-facing copy.
- Wishbox brand tokens inside a game's look or its overlays.

## Tests and gates

| Check | Unit |
|---|---|
| ABI-5: `H` test vectors for every `wishbox/...` tag in abi-v1.md 9.1, equal in Rust and TypeScript | SIM-1 |
| ABI-2 and ABI-3: Tape v1 fixtures with the `WBTP` magic; a wrong magic is `TapeBadMagic` | SIM-7 |
| ABI-4: snapshot fixtures with `WBSN`; a wrong magic is `SnapshotBadMagic` | SIM-2 |
| ABI-7: review output with `WBRV` | LUM-1 |
| Brand imports: the import guard rejects `@wishbox/brand` from `crates/render`, game code and overlay styling (ui-and-brand.md 7) | P0-2, APP-1 |
| `packages/brand` is Wishbox only, axe clean in the component playground | APP-1 |
| `cargo public-api` and `api-extractor` snapshots under the `@wishbox` scope | P0-3 |

No unit checks for a leftover Ghosties identifier. See "Still open", item 3.

## Still open

Proposed (pending Naib) or still to be done, not covered by their decisions of 2026-12-25. Agents
build against the default until they answer.

| # | Item | Default | Source |
|---|---|---|---|
| 1 | Trademark, domain and app-store name checks | Needed for Wishbox and Nova before the public launch; none is recorded yet | ui-and-brand 6, 9 item 16 |
| 2 | Brand sheet colours and display face as production tokens | Used once reviewed; APP-1 builds 6 of its 8 days before the Wishbox design lands (estimate) | ui-and-brand 5.4, 9 item 17 |
| 3 | A guard for leftover Ghosties identifiers | Proposed here: `tools/guard` (P0-2) rejects `ghosties` in any path or file outside `.docs/design/`, case ignored | this ADR |
| 4 | The pack `sim.bin` magic | world-packs.md 2.4 still gives `GPSB`, which looks like a leftover of the old name. Proposed here: `WBPS`, fixed before WPK-1 freezes the pack format | world-packs.md 2.4 |
| 5 | `@wishbox/review` | ui-and-brand.md 6 used to name it, but the approved tree has no such package; review runs in `crates/lumen` through `@wishbox/engine`. Default: no `@wishbox/review` package. ui-and-brand.md 6 was corrected on 2026-12-25 | ui-and-brand 6; monorepo.md |
