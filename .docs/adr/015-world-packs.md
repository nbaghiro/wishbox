# ADR 015: World packs: format, pins, hashes and collision

- **Status:** Proposed (pending Naib)
- **Date:** 2026-12-31
- **Sources:** build-plan.md D25, O26, sections 3.1, 3.3 and 3.4, the WPK units in 5.2;
  world-packs.md; background-builds.md; kernel-contracts.md sections 2.2 and 2.6;
  releases-and-turns.md section 1.6; plan-review M7.

## Context

D25 decided on 2026-12-24 that world packs are built offline by long-running sandboxed agent
jobs whose loop we own, and that a kid's turn picks a pack and never builds one. Plan-review M7
then found that packs carry simulation data (collision, anchors, start points) with no format, no
version pin and no hash, that realistic scenery is triangle meshes no planned mode collides with,
and that there were no 3D budgets for low-end devices. world-packs.md answers M7. Nothing in it is
built, and its only 3D numbers come from the spike in Chrome on one Mac and the Codex thread's
scenes on an M4 Pro.

## Decision

### What's already decided

- **Packs are built offline, never in a turn** (D25, world-packs.md section 1).
- **Packs per release** follow releases-and-turns.md section 1.6 (ADR 017), as amended below:
  library packs from the background job runner in R1, and kid-requested custom worlds in R2 only
  if the runner's gates hold in R1.
- **Hash domain tags** use the rule of abi-v1.md section 9.1, decided on 2026-12-25.

### Packs are out of R0 (O26)

Decided by Naib on 2026-12-31. R0 ships no world packs: its games use library worlds and
generated spaces. WPK-1 to WPK-4 move into M4, ahead of WPK-5, which depends on WPK-4. This
changes the R0 cells of the two pack rows of releases-and-turns.md section 1.6, which ADR 017
had set to a few hand-made packs, and closes world-packs.md section 10 item 21. The calendar
effect, R0 about 2 weeks sooner (estimate), is recorded in ADR 020.

### How WPK-4 builds the first packs

WPK-4 builds the hand-made library packs with the Claude Agent SDK in a sandbox, with Naib
reviewing every phase gate, ahead of the job runner (background-builds.md section 8, step 3). It
records agent time, dollars, rounds per phase and the findings the gates caught, as the first
measurement background-builds.md section 7 asks for.

### The defaults of world-packs.md section 10

Items 1, 2, 7 to 9, 11 and 13 to 18 are adopted as written. Items 3 to 6, 10 and 12 have product
weight and stay proposed under "For Naib" below; agents keep building against them until then.
Item 14 means the `[render3d.*]` and `[pack]` lines of section 7.3 stay out of `budgets.toml`
until the resource profiles measure them (build-plan.md section 6.10).

How the live `Session` object on Cloudflare fetches `sim.bin` by hash (section 3.4) belongs to
ADR 009, which decides it in M3, and isn't settled here.

### The format's Contracts

These stand as world-packs.md writes them, and this ADR points to them rather than copying them:

- **Two parts.** The sim part (spaces, static collision, anchors, start points, paths, water and
  the navigation grid) is one canonical `sim.bin`, the same on every device tier. The look part
  (scenery per tier, lighting, creatures, sound, cover) is read only by the renderer (sections 1
  and 2.1).
- **Immutable and content-addressed.** A rebuild, even a one-texture fix, is a new pack with a
  new hash (section 1).
- **The pin.** A recipe that uses a pack pins it in `pins.worldPack` with its id, its `PackHash`
  and its `PackSimHash`, and each pack space's `layout.generator` and `layout.version` must match
  the pin (section 3.1).
- **Three hashes.** `PackSimHash` over `sim.bin`, `PackLookHash` over the look file list, and
  `PackHash` over the manifest that holds both, each BLAKE3-256 with its own domain tag
  (section 3.2).
- **Only the sim part reaches review.** `PackSimHash` is in the recipe's simulation projection,
  so a change to collision, anchors or navigation changes `simHash` and old verdicts and tapes
  aren't reused. `PackHash` is in the look projection, so a look-only rebuild keeps verdicts and
  tapes and reruns only the look checks (section 3.3).
- **Loading.** `schema.wasm` checks `sim.bin` against the pin before `sim.wasm` sees it, `load`
  takes it as a second buffer, and a mismatch or malformed record is a load error, never a
  fallback (section 3.4).
- **Moving to a new pack** whose sim part differs is a `set` op on `pins.worldPack` that goes
  through review like any edit, and every pack a stored version pins is kept while that version
  exists (section 3.5).
- **Collision** uses heightfields, boxes and convex hulls only; triangle meshes are look data;
  collision is static, and anything a game changes during play is a recipe entity (sections 4.2
  and 4.4). `sim_part_mb` is the binding size limit (4.3).
- **Build-time validation** (section 8) runs when a pack is built and again when the pack store
  accepts it. A pack that fails any check isn't stored, so no recipe can pin it.

## Consequences

- Look fixes to a pack are cheap for every game set in it: only look checks rerun.
- A recipe stores a reference to a pack space, not its collision, so recipe hashing stays small
  (section 3.3).
- On tier 3 the sim part is loaded in both the play and the review arena. At the proposed cap
  that's a quarter of each 8 MB arena, and whether enough is left for a full game is still to
  measure (section 4.3).
- The WPK lane builds this in M4: the format and loader in WPK-1, the tools and store in WPK-2,
  the look parts in WPK-3 and the first packs by hand in WPK-4, then the job runner in WPK-5. The
  bake-off, WPK-6, comes after G4.
- With no packs in R0, no R0 recipe pins a pack. The harness's test world pack and flow 21
  (build-plan.md sections 6.2 and 6.3) need the loader and `wbx pack`, so they join with WPK-1
  and WPK-2 in M4.

## Alternatives considered

- **Two hand-made packs in R0, shipped if they pass in time** (O26's earlier default). R0 would
  have had packs, but WPK-1 to WPK-4 would sit in M2 and M3 and R0 would land about 2 weeks later
  (estimate, build-plan.md section 5.3.6).

- **The pack appended to the recipe binary.** One buffer, but the two are hashed and fetched
  separately, and a framing inside one buffer would be a second format to keep canonical
  (section 3.4).
- **A pack's version as its whole content hash.** things-and-players.md first said so, but then a
  look-only rebuild would change `simHash`; the sim part hash replaced it (section 9).
- **Triangle-mesh collision.** It would match realistic scenery directly, but no planned mode
  collides with meshes, and a sweep's cost per shape would be unbounded (section 4.2).

## For Naib

1. **Item 3, one pack per recipe.** Should a recipe pin at most one pack, mixed with generated
   spaces if it needs more?
2. **Item 4, pack updates.** Should look-only pack updates be applied by the server at next
   open, with sim changes only offered to the kid or a grown-up?
3. **Item 5, 3D only at first.** Should packs be 3D only, with a 2D request in a pack sent to a
   library world?
4. **Item 6, the shape caps.** Are the heightfield, box, hull and per-space shape limits the
   ones to build against, under `sim_part_mb`?
5. **Item 10, pack geometry.** Should kids be unable to drag pack geometry in the first version?
6. **Item 12, tier 3.** May a pack be marked unsupported on tier 3, with the studio saying so?
7. **Item 19, owned by realworld-worlds.md.** Which places come first?
8. **Item 20, owned by background-builds.md.** Who approves a library pack's last gate?
9. **Item 22, owned by realworld-worlds.md.** What is the realistic finish called?
