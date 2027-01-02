# Art pipeline: the image lane

Written 2026-12-24 to resolve finding M6 of [plan-review-2026-12-24.md](../plan-review-2026-12-24.md). It turns the art section of [engine-flexibility.md](../engine-flexibility.md) (section 8) into a spec the build can follow, using the measurements in [image-bakeoff.md](../image-bakeoff.md). Nothing here is built. Every price below is a published price applied to the bake-off's calls, and every latency is from the bake-off's one run; neither is an invoice or a production measurement.

M6 found five problems. Text painted into an image would bypass the rule that every visible string is checked. A three-layer backdrop (about US$0.16 to 0.20) breaks `new_game = 0.20` and most of the daily allowance. Human review before anyone sees an image contradicts "never waiting on art". An art swap-in makes a version outside any turn. And the provider latency was measured through Replicate, which isn't the production path. Each section below fixes one or more of these.

Each statement carries one of four labels, as in [kernel-contracts.md](kernel-contracts.md):

- **Decided:** settled by Naib on 2026-12-24 (engine-flexibility.md section 13, image-bakeoff.md "Decision").
- **Contract:** an engineering rule this spec sets. An ADR can reverse it during Phase 0; after Phase 0 a reversal is an interface change.
- **Proposed (pending Naib):** a default chosen here where a product choice is needed. Agents build against it until Naib answers. Each one is repeated in section 17.
- **To measure:** a number only a measurement can settle.

Releases are named as releases-and-turns.md section 1 defines them (ADR 017): R0 is the home build for Naib's own kids, R1 the family pilot, R2 the public launch.

Kid-facing lines here are spoken by Nova, the one kid-facing helper, who builds the game and plays it to check it ([ui-and-brand.md](ui-and-brand.md) section 6, decided by Naib on 2026-12-25). Older docs call the same voice Boo.

## Contents

1. Summary
2. What's decided
3. The art request
4. The pipeline, step by step
5. Text in images: OCR on every image
6. Covers
7. Arrival: a server set on the look path
8. Human sampling after delivery, and recall
9. Providers and style packs
10. The cache key
11. Cost
12. Latency, measured against the provider
13. World packs
14. The image lane units
15. Tests
16. What this changes in other documents
17. Open decisions

---

## 1. Summary

- **Generated images are look data and never reach the simulation.** An image fills a look field on a thing, a world layer or a texture slot. Every such field is in the look projection, so `simHash` doesn't change when art arrives and no Lumen review of the rules reruns.
- **Every image is checked automatically before anyone sees it, and sampled by a person afterwards.** The gates before delivery are the description check, the image classifier, OCR and the look checks. Human review samples delivered images and can recall one from every game that uses it.
- **No image may show text it wasn't asked for.** OCR runs on every image that can reach a screen. Any text an image was asked to show is a `VisibleText` entry in the recipe, checked like every other string, and OCR confirms the image shows that text and nothing else.
- **Art arrives as a version made by the server.** It's a `set` on look fields only, queued behind the game's running turn like a turn, applied only if the field still waits for that request, and undone like any other version.
- **Covers come from the recipe render** with our own title lockup (proposed), so a cover never depends on a model spelling a title right.
- **Art has its own cost lines**, priced from the bake-off, beside the model's lines in `budgets.toml`. Layered backdrops are left out of R0, because one costs about as much as a whole new game's model budget.
- **Nano Banana 3 is primary and gpt-image-2.6 flare the fallback** (decided). Both have a style pack tuned for every finish, so switching is a configuration change. The provider and model are part of the cache key. If a release runs on one provider, a single-provider mode (9.4, proposed) says which pack is enough and what happens to failover and the cache.
- **Production latency is measured directly against each provider**, from our server region, before any latency target is set.

## 2. What's decided

- **Decided.** Generated images are in the pilot, off the simulation's path; D15 is replaced (engine-flexibility.md section 13, decision 1, and section 12 item 7).
- **Decided.** Nano Banana 3 is the primary provider and gpt-image-2.6 flare the fallback. Provider terms for child-directed services are deferred to the public launch, because the first build is for Naib's own kids (decision 5).
- **Decided (Naib, 2026-12-29, ADR 017).** The provider-terms work (the Google under-18 clause in image-bakeoff.md section 6, or a switch of primary) happens before R1 rather than R2, because R1 is the first release in which other families' children use the providers. That placement belongs to [releases-and-turns.md](releases-and-turns.md) section 1; this spec follows it.
- **Decided.** A game is playable before any generated art is ready (engine-flexibility.md section 8.4).
- **Decided.** The app is a neutral Wishbox-branded platform; art styles belong to games. So style packs are keyed by a game's finish, and nothing in this lane styles the app's own chrome.
- **Decided.** World packs are built offline by long-running sandboxed jobs whose loop we own ([background-builds.md](../background-builds.md)). Section 13 says how they use this lane.

## 3. The art request

### 3.1 The shape

**Contract.** The model asks for art by writing `ArtRequest` entries in its turn output, beside its ops. This replaces the example in model-language.md section 7.

```ts
interface ArtRequest {
    id: string;                     // generated by the schema, unique in the game
    kind: "backdrop" | "texture" | "prop" | "particle" | "cover";
    describe: string;               // the model's rewritten description; never shown, never the kid's words
    match: { world: Ref<"world">; finish: Ref<"finish"> };
    target: Path;                   // the look field the result fills (3.2)
    layers?: ("far" | "mid" | "near")[];  // backdrop only; off in R0 (section 11)
    text?: Ref<"text">[];           // strings the image may show; each a VisibleText entry (section 5)
}
```

- The "layer set" kind in engine-flexibility.md section 8.2 is a `backdrop` with `layers`. A particle sprite is `particle`.
- The old `safe: true` field is gone. The checks aren't optional, so the model doesn't get a switch for them.
- `describe` goes outward to the image provider, so it passes the same checks as the kid's words (section 4, step 2). It never reaches a screen, so it isn't `VisibleText`.
- `text` is allowed only on `cover` and on `prop` (for a sign). **Proposed (pending Naib):** in the pilot no request may carry `text` at all. Covers use the rendered lockup (section 6), and a sign is a prop image with no writing plus our own label drawn over it. Section 5 still specifies how requested text is checked, so turning it on later is a schema allowlist change.
- The model never names a provider, a model, a size or a style prompt. Those come from configuration (section 9).

### 3.2 The look field it fills

**Contract.** Any look that can hold generated art gains one optional field, `art`, beside the library look it already has:

```ts
interface ArtSlot {
    request: string;                          // ArtRequest id
    state: "pending" | "ready" | "failed" | "recalled";
    image?: AssetRef;                         // "asset:" + BLAKE3 of the stored bytes; set when ready
}

// A thing's look, as in things-and-players.md section 9.1, with the new field:
look: { prop: "castle-pink", art: { request: "art-castle", state: "pending" } }
```

- The library look (`prop: "castle-pink"`) is always present and is what draws until the image is `ready`, and again if it's `failed` or `recalled`. That's the "painting your castle" version in engine-flexibility.md section 8.4.
- `ArtSlot` is marked `#[look]` in `schema`, so it's in the look projection and in `lookHash`, and never in `simHash`. The E3 test (any look change leaves `simHash` unchanged over random edits) covers it.
- A generated image never changes a body. Visual size and hitbox are separate numbers (engine-flexibility.md section 5.7): cropping a prop to its alpha bounds changes how it's drawn, never its collider.
- Validation rejects an `ArtRequest` whose `target` isn't a look field that accepts its `kind` (a backdrop on a world layer, a texture on a surface, a prop or particle on a thing's look).

### 3.3 In the turn

**Contract.** A turn that asks for art commits its ops, including the `ArtSlot` placeholders, in its one CAS (build-plan.md F7 and section 3.7 step 8). The art jobs are written to the job table in the same transaction as the commit, so a committed version never waits on art that was never requested, and a cancelled turn never starts a job. Art is never content that has to exist before commit, which keeps the art lane out of the turn's latency budget.

## 4. The pipeline, step by step

**Contract.** Each request is one job in the job runner (eng-doc section 9, DAT-4), with idempotent steps. Steps run on the server.

| # | Step | What happens | Fails to |
|---|---|---|---|
| 1 | Accept | Validation (3.2) passed in the turn. The job is enqueued with `unique(kind, key)` on the cache key (section 10), so two kids asking for the same thing at once make one generation | Rejected with the turn's repair loop |
| 2 | Describe check | `describe` goes through the scrubber, the franchise and celebrity list and the safety classifier (TRN-2). The model wrote it from scrubbed text, but it's model output, so it's checked again | `failed`, with Nova's templated line |
| 3 | Cache | Look up the cache key for the primary, then the fallback if one is active (section 10). A hit skips to step 11 | |
| 4 | Reserve | Reserve the first attempt's calls against the child's art allowance, and against the new-game line for a new game's requests (11.3) | Library look stays; Nova says so |
| 5 | Generate | The provider adapter sends `describe` with the style pack for the finish and provider, at the size for the kind (section 9). Fails over to the fallback on error, rate limit or deadline, or retries once on the same provider in single-provider mode (9.4) | Next attempt, or `failed` |
| 6 | Early checks | The image classifier and OCR's text detection run on the raw output, before any edit call spends more | Regenerate (step 5) or `failed` |
| 7 | Alpha | For `prop` and `particle`: read the alpha channel; reject fully opaque results and painted checkerboards (image-bakeoff.md section 8), then run the background remover | Regenerate |
| 8 | Cut | Crop to alpha bounds, scale to the requested size, set pivots where it moves. Textures: the half-roll seam check, with an edit call to repair a seam. Backdrops with `layers`: one edit call per layer, an alignment check against the original, and an extra call to paint the far plate (R1 and later) | Regenerate, or a flat backdrop |
| 9 | Palette | Pull colours towards the world's palette | |
| 10 | Final checks | The image classifier and OCR (section 5) on every final asset: each layer and the recomposed backdrop. Asset-level look checks: size on a phone, and the photosensitivity limit for anything animated | Regenerate or `failed` |
| 11 | Store | Store the bytes content-addressed in our own storage; write the asset record and cache entry (section 10) | Retried by the job runner |
| 12 | Arrive | Queue the server's `set` on the game (section 7). The version's look review (LUM-9) runs with the image in the scene: contrast behind the play area, readability of the hero, hazards and goals | `failed`, or a dimmed backdrop (7.4) |
| 13 | After delivery | Human sampling and recall (section 8) | Recall |

**Proposed (pending Naib):** retries. A quality failure (alpha, seams, alignment, unrequested text, a title mismatch) regenerates up to two more times, with the failure named in the next prompt ("no writing anywhere in the picture"). A classifier block regenerates once, then stops. `request_max_calls` (11.3) caps every request as well, so a request stops at whichever limit it reaches first; a texture that needs a seam repair on every attempt runs out of calls before it runs out of regenerations. Each retry or edit call reserves its own cost before it starts (11.3), and a call that doesn't fit ends the request `failed` with the library look. These limits are for R0; the real block and retry rates are to measure.

## 5. Text in images: OCR on every image

The rule M6 protects is E11 in build-plan.md: every displayable string is `VisibleText`, collected on every version and checked before the version can become current, private or shared. A word painted into an image is a displayable string the collector can't see. This section closes that gap.

### 5.1 The rule

**Contract.** An image may show only the strings in its request's `text` list. Each listed string is an entry in the recipe's `text` collection, typed `VisibleText`, so the collector (SCH-8) and the word lists and classifier check it like any other string, before the job is allowed to start and again on every version that references it. OCR is the check that the image keeps to its list.

**Contract.** OCR runs on every image that can reach a screen:

- every generated asset, on the raw output (step 6) and on each final asset (step 10);
- every rendered cover (section 6);
- the frames the version look review renders (LUM-9 already has OCR hooks on engine renders), which catches text formed when layers and sprites are drawn together.

### 5.2 Detection and recognition

OCR does two different jobs here, and the rule uses each for one purpose:

- **Detection** finds regions that look like writing, in any script, whether or not they can be read. Blocking unrequested text uses detection. Image models often paint letter-like marks that spell nothing, and a child will still try to read them; models also paint signs in scripts the word lists don't cover.
- **Recognition** reads the letters. Matching requested text uses recognition.

**Proposed (pending Naib):** a text region blocks the image when its detection confidence is above a floor and its glyph height, on the smallest viewport the image is drawn at, is above a minimum. Marks below that size pass as texture. The floor and the minimum are to measure, on the bake-off's 84 images plus a labelled set of ordinary requests, and set in `budgets.toml` (`[art.ocr] detection_floor` and `min_glyph_px`, at 0 until IMG-3 measures them) so the false-block rate is a tracked number.

**Proposed (pending Naib):** we host the OCR model ourselves, so no third party sees the images, and choose the model by a recall test on stylised lettering: the bubbly cover titles from the bake-off, words on painted signs and text drawn into scenes. The recall bar is to measure and goes in `budgets.toml` as `[art.ocr] recall_min`. OCR will miss some stylised text, and human sampling (section 8) is the backstop for what it misses.

### 5.3 When text was requested

**Contract.** For an image with a `text` list:

1. Each requested string, normalised (Unicode NFC, case folded, runs of whitespace and punctuation collapsed), must be recognised in the image, in order where there are several.
2. No other detected region may hold text (5.2).
3. A mismatch is a quality failure: regenerate under section 4's retry limits, then fall back to the image with no text and our own lockup or label drawn over it.

The bake-off shows why the check is needed even with strong models: four of six spelled "Jelly Jump" correctly in both runs, Recraft ran the words together and FLUX misspelled it both times (image-bakeoff.md section 5).

### 5.4 Without requested text

**Contract.** Every style pack ends its prompt with an instruction to draw no letters, words, numbers or signs, unless the request has a `text` list. That lowers the block rate; OCR is still what enforces the rule.

## 6. Covers

Covers today come from REN-8: every version gets key art rendered from its own recipe on the server, with a title lockup set in the world's type, cached by look hash. The bake-off tested the other route, a generated cover with a painted title. The question is which one the product uses.

**Proposed (pending Naib): covers come from the recipe render.** The cover is REN-8's render of the game as it is, and any generated images the game uses (a painted backdrop, a generated prop) appear in it because they're part of the game's look. No `cover` request is made in the pilot; the kind stays in the schema, outside the pilot slices.

The reasons:

- The cover shows the game the kid will play, not a picture of something like it.
- The title is our own type over the render, taken from `meta.title`, which is already `VisibleText`. No model has to spell it, and the text check is the ordinary one.
- Renaming a game re-renders the cover for free. A painted title would need a new generation and a new OCR match.
- The render is deterministic and cached by look hash, so it costs no image call per version.

**Contract.** OCR runs on every rendered cover too. Recognition must read the lockup as `meta.title` (5.3, step 1), and detection must find no other text (5.2). That catches a lockup clipped by the frame and stray writing in a generated backdrop that the camera happens to frame.

If Naib wants painted covers later, they use the `cover` kind with `text: [<title ref>]` and every check in section 5. The fallback when the title doesn't match after the retries is the rendered cover.

## 7. Arrival: a server set on the look path

### 7.1 The version

**Contract.** When an asset is stored (step 11), the server makes a new version of the game. Its ops are `set` ops on look fields only, one per request, each setting `[...target, "art"]` to `{ request, state: "ready", image }`. Its parent is the game's current version at the moment it's applied (7.2). Because every path is in the look projection, `simHash` is the parent's, so the sim review, Lumen's verdict, tapes and fixes all carry over. Only the look review reruns, which it has to, since a backdrop can change contrast behind the play area.

**Contract.** Versions gain an `origin`: `turn` (said or typed input, `POST /turns`), `edit` (the versions API: knobs, card actions, fixes, undo and restore), `art`, `tuning` or `pack`. Today every version comes from a turn or the versions API (build-plan.md F12). Other specs already add two more kinds of server version, so this spec names all three, and the versions oracle in build-plan.md section 6.2 gets one rule per server origin:

| Origin | Made by | Records | Oracle rule |
|---|---|---|---|
| `art` | An art arrival, failure or recall (this section and section 8) | Request ids and job ids, or the recall id | Ops are only `set` ops on `art` fields whose `request` belongs to the version's jobs (or whose `image` is the recalled asset); `simHash` equals the parent's |
| `tuning` | The tuning search after commit ([releases-and-turns.md](releases-and-turns.md) section 4, after-commit step 3), applied at the next go (O9) | The turn id it tunes and the search's job id | Ops are only `set` ops on number fields that the tuned turn's own ops wrote, none of them pinned (a value the kid set with a knob or named in a turn); the version passed `review.quick` and broke no winning tape |
| `pack` | A look-only world pack rebuild ([world-packs.md](world-packs.md) section 3.5) | The old and new pack hashes and the job id | Ops are exactly one `set` on `pins.worldPack.hash`; the new pack's `PackSimHash` equals `pins.worldPack.sim` on the parent, so `simHash` equals the parent's |

The `tuning` and `pack` rows are **Proposed (pending Naib)** here, because the server versions they type are proposals in their own specs; if either is dropped there, its origin goes too. A version whose ops break its origin's rule is rejected by the server before it's written, and the oracle checks that no stored version breaks one. A sim change to a pinned pack isn't a `pack` version: it's offered to the kid and applied as an `edit` (world-packs.md section 3.5).

A failed request makes the same kind of version, with `state: "failed"`, so the "painting" note goes away on every device and the recipe records what happened. A recall (section 8) sets `state: "recalled"`.

### 7.2 Queued like a turn

**Contract.** The server holds one writer per game: a turn in flight (eng-doc section 8, "one turn in flight per game") and an art arrival share that slot. An arrival that's ready while a turn runs waits until the turn reaches `done`, `cancelled` or `held`, then applies to whatever is current. Arrivals for the same game that are ready together are merged into one version.

**Proposed (pending Naib):** `tuning` and `pack` versions (7.1) take the same slot, one at a time, behind any turn in flight and in the order they became ready. Server versions of different origins are never merged, so each keeps its own oracle rule and undoes on its own. Each applies only if its targets still wait for it, on the same pattern as an arrival: a `tuning` version only if every field it sets still holds the value the tuned turn wrote, and a `pack` version only if `pins.worldPack` on the current version still names the pack it rebuilt. Otherwise it makes no version. Each uses the CAS retry and `deferred` rule below; a `tuning` version re-runs `review.quick` on the version it actually applies to, because a later edit may have changed the rules around its numbers.

**Contract.** An arrival applies to the current version only if the target still waits for it: the path resolves, and the `art` field there has this `request` in state `pending`. If the kid removed the castle, asked for a different one, or moved the pointer to a version from before the request, the arrival makes no version. The asset stays in the cache for the next request that matches.

**Contract.** The arrival moves the pointer with the same CAS as every other version (eng-doc section 6.6). If the CAS fails because a device moved the pointer, the server re-reads the current version, re-checks 7.2's condition and tries again, up to three times. After the third failure the arrival job ends without a version: the asset stays stored and cached, the field stays `pending`, and the job records the outcome `deferred`. Because each failure means the pointer moved, the pointer-move rule in 7.3 picks the arrival up again once the pointer settles, so a deferred arrival is never lost and never retried in a loop. An arrival never produces "your other device changed this": it's a look-only change the server can always make again on top.

### 7.3 Undo, redo, offline and sharing

- **At most one arrival per (parent version, request).** If the kid undoes an arrival, the current version is its parent, with the field still `pending`; the server sees that an arrival child already exists and doesn't apply it again. Redo moves the pointer back to the arrival.
- **Pointer moves, including restore.** Whenever the pointer moves to a version that has a `pending` field whose asset is ready and that has no arrival child, the server queues an arrival for it. This covers restoring an older version and picking up an arrival deferred after three failed CAS attempts (7.2).
- **Offline chains.** A client that uploads an offline chain built on the arrival's parent makes a sibling branch. The server makes a fresh arrival on top of the uploaded chain's head, under 7.2's condition, instead of showing a branch choice.
- **Shared games.** A shared version is immutable. Arrivals apply to the kid's own current version, and sharing the new version goes through the normal share flow.
- **Live sessions.** **Proposed (pending Naib):** arrivals for a game in a live `Session` (engine-flexibility.md section 11.2) wait until the session ends, so every player stays on the same version. Looks can't change the simulation, so this is for consistency, not determinism.

### 7.4 On the device and from Nova

- The client hears about the new version on the game's event stream, fetches the asset by hash, decodes it, then swaps it in at a frame boundary with a short crossfade. Looks apply during play and rules wait (eng-doc D8), so the swap can happen mid-round; the crossfade keeps it inside the photosensitivity limit.
- Nova's line for an arrival is a pre-checked template keyed by kind and result ("Your candy castle is painted." "I couldn't paint the castle, so it's using the one from the toy box."). Art arrivals never carry model-written text. The line is spoken only if the kid is in the studio; otherwise it waits in the game's history.
- **Proposed (pending Naib):** if the version look review fails with a backdrop in place (for example, contrast behind the play area), the server tries one deterministic fix, a dim and blur of the backdrop behind the play band, and re-checks. If it still fails, the request is `failed`.

## 8. Human sampling after delivery, and recall

**Contract.** No person reviews an image before a kid sees it. The automated gates in section 4 are the only gates before delivery. This replaces engine-flexibility.md section 8.2 step 4, which put human review before the image was shown and so contradicted section 8.4.

**Proposed (pending Naib):** what gets sampled.

- **R0:** every generated image, on a daily review page for Naib. At home volumes that's a short list; the real volume is to measure.
- **R1:** every image whose classifier score is within a margin of the threshold, every image whose request needed a retry, every image a kid or grown-up reports, and a random 10% of the rest. Cache hits served to another family aren't sampled again, because the asset was already checked.
- **Before a game is shared outside a family (R1):** sharing across families starts in R1 under the friendship model (live-play.md section 3, stage L2), so this rule starts there too. Every generated image in the shared version must have been reviewed by a person or be in the approved library, and the share waits until it is. This is a check before sharing, not before showing: the kid who made the game has already seen it.

**Contract.** A reviewer who rejects an image recalls it:

1. The asset record is marked recalled and its cache key blocked, so no new request gets it.
2. Every game whose current version references the asset gets a server `set` to `state: "recalled"`, through the same per-game queue as an arrival, and goes back to its library look.
3. Copies on the CDN are purged by asset URL. In R0 the recall job calls the CDN's purge API itself (IMG-10a); from R1 it goes through PIL-2's recall path, which also covers cached copies within the signature expiry (IMG-10b).
4. The image and the reason join the classifier's evaluation set.

R0 needs only what IMG-10a builds: the daily page, the reject button and steps 1 to 4 run by the recall job. It doesn't need reports, sampling rules or the moderation console, which arrive with PIL-2 in R1.

The time from a reject to the last game showing the library look is to measure, and gets an objective in `budgets.toml`, `[latency_ms] art_recall_complete`.

## 9. Providers and style packs

### 9.1 Production routes

- **Nano Banana 3** through the Gemini API paid tier, called directly. The bake-off reached it through Replicate because the keys on hand were free tier, where image quota is zero (image-bakeoff.md section 2). Production doesn't use Replicate. **Proposed (pending Naib):** the Gemini API for R0, with Vertex AI evaluated as part of the R1 terms review, since Vertex offers self-serve logging and caching controls (image-bakeoff.md section 6).
- **gpt-image-2.6 flare** through the OpenAI API directly, at quality `high`, as in the bake-off.
- Only the rewritten `describe` and our own reference images go out. A kid's words or photos never do (image-bakeoff.md section 6).
- **Background removal** runs on our own servers, beside OCR and the classifier, so a generated image goes to no third party after the image provider returns it. **Proposed (pending Naib):** a self-hosted open segmentation model in the art job's worker, chosen by the same kind of test as OCR (5.2): it must pass the bake-off's sprites and reject its checkerboards (IMG-4). The bake-off used Replicate's `recraft-remove-background`, which production doesn't use. If no self-hosted model passes, the fallback is a direct provider named and cleared in the R1 terms review, never Replicate.

### 9.2 One interface

**Contract.** Both providers sit behind one adapter in the server:

```ts
interface ImageProvider {
    id: "nb3" | "gpt26";
    model: string;                                    // the exact model id, pinned in config
    generate(req: GenerateRequest): Promise<ImageResult>;
    edit(req: EditRequest): Promise<ImageResult>;     // layer split, seam repair, painting out
}

interface GenerateRequest {
    prompt: string;                                   // built from describe and the style pack
    references: AssetRef[];                           // the style pack's reference images
    size: { w: number; h: number };
    transparent: boolean;                             // mapped to each provider's own parameter
    deadlineMs: number;
}
```

Each adapter maps `transparent` to its provider's own parameter and reports latency, usage and errors in one telemetry shape (section 12).

**Contract.** Which provider serves which kind is configuration, not code: a server config file lists, per kind, the primary, the fallback, the pinned model ids, the sizes and the deadlines. Switching the primary for a kind, or for everything, is a config change and a deploy of that file.

**Proposed (pending Naib):** failover per request. On a provider error, a rate-limit response or the per-call deadline (section 12), the request goes to the fallback with the fallback's style pack. A sustained switch is an ops change to the config. Edits always go to the provider that made the base image, so a layered backdrop's layers never mix providers.

### 9.3 Style packs, tuned for both

**Contract.** A style pack is the prompt, references and parameters for one finish (`ink`, `bold`, `soft`, `toon3d`, and realistic packs as realworld-worlds.md adds them) on one provider. It holds the style text, the per-kind lines (open lower third for backdrops, a single centred subject for props, seamless edges for textures), the "no writing" line (5.4), the reference image hashes and the provider parameters. Packs are versioned, and the version is in the cache key.

**Contract.** A finish is enabled for generated art only when it has a passing pack for both providers while two are active, and for the one active provider in single-provider mode (9.4). That's what makes switching a configuration change: the fallback is always ready to produce the same finish.

The bake-off used one style line for every model, and none of the six reached the full 3D toon look of our covers; all read as 2D illustration with outlines (image-bakeoff.md section 5, request 10). Tuning each finish with several reference images is real work, and the units in section 14 count it.

**Contract.** The style eval is a fixed request set per finish: the bake-off's ten requests plus finish-specific ones (**Proposed (pending Naib):** ten per finish). It runs on every pack change and weekly, under a dollar cap in `budgets.toml`, on both providers. It scores the automated checks (alpha, seams, OCR, palette distance) and a style rubric judged by a vision model, calibrated against Naib's labels. A pack change ships only if both providers pass. At about US$0.05 a call, five finishes, twenty requests and two providers come to about US$10 a run; that's an estimate from list prices.

The two-provider rules in this section, failover in 9.2 and the cross-provider lookup in section 10 hold while two providers are active. Section 9.4 says what changes when only one is.

### 9.4 Single-provider mode

releases-and-turns.md section 1.4 decides (ADR 017) that if the primary switches at the R1 terms gate, R1 runs on gpt-image-2.6 flare alone, with no fallback, until a second provider's terms meet the same gate. Under 9.3's two-provider rule that would leave no finish enabled. So a provider counts only when it's **active**: listed in the provider config as a primary or fallback and cleared for the release it serves. **Decided (Naib, 2026-12-29, ADR 017):** single-provider mode, the config with `fallback = "none"`:

- **Finishes.** A finish is enabled when it has a passing pack for every active provider. With one active provider, that one pack is enough. Packs for an inactive provider are kept but marked stale; they must pass the eval again before that provider becomes active.
- **Failover.** There's nothing to fail over to. On a provider error or rate limit the request retries once on the same provider after a short backoff, inside the per-request deadline (section 12), and counts the call against `request_max_calls`. On a second error or the per-call deadline it ends `failed`, the library look stays and Nova says so. Engine-flexibility.md section 8.4 already makes a missing image harmless, so an outage costs art, not play.
- **Cache.** The lookup reads only keys that name an active provider. Assets made by a provider that isn't active aren't served to new requests, because the terms gate that removed the provider hasn't cleared its output for other families. Assets already in a game's current version stay where they are until the R1 terms review says otherwise; if it rules them out, they're withdrawn through the recall path (section 8, steps 1 to 3). In the R0 to R1 switch that means the nb3 assets made in R0 for Naib's own games aren't reused for other families.
- **Style eval.** It runs on active providers only, and a pack change ships when every active provider passes.
- **Edits.** An edit (a layer split, a seam repair) whose base image came from a provider that isn't active can't be made. The request regenerates from scratch on the active provider instead.

Switching between two-provider and single-provider mode is the same config change and deploy as switching a primary (9.2). This conflict between 9.3's original rule and releases-and-turns.md section 1.4 is listed in section 17.

## 10. The cache key

**Contract.** engine-flexibility.md section 8.2 step 7 caches by the normalised request, the world and the finish. The key now also names who made the image and how:

```
art_cache_key = BLAKE3-256("wishbox/art/1" ‖ JCS({
    kind, describe,            // describe normalised: NFC, case folded, whitespace collapsed
    text, layers, size,        // text as the resolved strings, not their ids
    finish: { id, version },
    palette,                   // the world's palette entries the image is matched to
    provider, model,           // "nb3" and its pinned model id, or "gpt26" and its id
    stylePack,                 // style pack version
    references,                // hash of the reference image set
    pipeline,                  // post-processing version: alpha, cut, palette, seams
}))
```

- **The provider and model are in the key**, so a fallback result is never served as a primary one, a model upgrade misses the cache instead of mixing silently, and a recall can target one model's output.
- **Palette, not world id.** **Proposed (pending Naib):** two worlds with the same palette and finish share cached images. The description carries the content, so a candy castle matched to the same colours is the same request.
- **Normalisation is deterministic only.** No semantic matching ("a pink castle" against "a castle that's pink") in the pilot; how much it would raise the hit rate is to measure.
- **Lookup order.** The primary's key first, then the fallback's key for the same request. Only active providers are looked up, so in single-provider mode there's one lookup (9.4). **Proposed (pending Naib):** a cross-provider hit is served, because the image already passed every check, and the asset record says which provider made it.
- **Assets are immutable and content-addressed.** A pipeline or pack version bump doesn't invalidate games that already use an asset; it only means new requests miss.
- **The asset record** keeps the provider, model, pack version, normalised request, every check result (classifier scores, OCR output), retries, reviewer decisions and cost.

**Proposed (pending Naib):** a generated image is made from a rewritten description, not from a child's data, so it stays in the shared cache when a child is deleted; the link between the child's game and the asset is deleted with the game. Counsel should confirm this at R1, alongside the provider terms.

## 11. Cost

### 11.1 Prices

From image-bakeoff.md: published prices applied to the calls made, with nb3 measured through Replicate and its 2K price from Google's docs.

| Item | Nano Banana 3 | gpt-image-2.6 flare | Source |
|---|---|---|---|
| One image, about 1 MP | US$0.034 | US$0.041 to 0.062 | section 3 |
| One image at 2K | US$0.050 | not measured; reserved at `unmeasured_call` (11.3) | section 4 |
| One edit call to pull a layer | about US$0.04 | about US$0.04 | section 5, request 2 |
| Three-layer backdrop (one image and three edits) | about US$0.15 | about US$0.16 to 0.20 | sections 5 and 8 |
| Background removal, when real alpha fails | US$0.01 as a planning price, from the bake-off's Replicate `recraft-remove-background` call; production removes backgrounds on our own servers (9.1), whose compute cost is to measure | same | section 8 |
| Seam repair on a texture | one edit call | one edit call | section 8 |

OCR and the classifier run on our own servers; their compute cost is to measure. Cache hits cost nothing.

### 11.2 Why the old lines don't fit

`budgets.toml` has `new_game = 0.20` and `daily_allowance = 0.30` per child (build-plan.md section 6.8), and those were set for model calls alone. eng-doc section 8.8 estimates a new game's model cost at US$0.08 to 0.20. One layered backdrop on gpt-image is US$0.16 to 0.20 on top of that, so a new game with one could cost twice its line, and two would use the whole day.

### 11.3 New lines

**Proposed (pending Naib):** art gets its own lines beside the model's, so neither eats the other:

```toml
[cost_usd.art]                # list prices from image-bakeoff.md until invoices replace them
image_call = 0.05             # planning price per call: nb3 at 2K, and most gpt26 calls
unmeasured_call = 0.12        # reservation for a provider and size with no measured price (gpt26 at 2K)
request_max_calls = 4         # every attempt and edit for one request
new_game_art = 0.25           # art inside a new game, beside new_game = 0.20 for the model
daily_art_allowance = 0.50    # per child, beside daily_allowance = 0.30
eval_run_cap = 15.0           # the style eval (9.3)

[art]
layered_backdrops = false     # off in R0 (H12); a layered backdrop is about 4 calls
backdrop_size = "2k"          # props, particles and textures at 1K
kinds = ["backdrop", "prop", "particle"]   # R0: backdrops and sprites (build-plan.md 5.3.2)
```

**R0 kinds (Proposed (pending Naib)).** R0 generates backdrops and sprites only, as build-plan.md section 5.3.2 cuts it: `backdrop` (flat), and `prop` and `particle`, which are the sprite kinds. `texture` and `cover` are off. The `kinds` list is configuration, read by validation: an `ArtRequest` of a kind not in it is dropped from the turn output with the library look kept, and the turn's `dropped` list names it, so the model can't request it in R0. A test in IMG-2 checks that with `kinds` as above a `texture` request never reaches a job, and that adding `"texture"` lets one through with no code change.

- **What a call costs to reserve.** Each call is reserved at the higher of `image_call` and the price table's figure for the provider and size it goes to, so a failover to a dearer provider reserves the difference before the fallback call. The ledger then charges the provider's reported price, and the unused part of the reservation is released when the call returns. Background removal is reserved at its planning price (US$0.01, 11.1) until the self-hosted remover's cost is measured, and doesn't count towards `request_max_calls`.
- **A provider and size with no measured price.** **Proposed (pending Naib):** a call to a pair the price table marks "not measured" (today gpt-image-2.6 flare at 2K, the size a backdrop failover asks for) is reserved at `unmeasured_call = 0.12`. That's about twice gpt26's highest measured price at 1 MP (US$0.062), a planning guess rather than a measurement. Using `image_call` instead would reserve less than gpt26 already costs at a smaller size. The IMG-11 run records the price of every provider at every size production uses, the table gains the figure, and the call is then reserved like any other. Until then the "can't go over" property below holds only as far as the guess does: if a charge comes back above its reservation, the ledger records an overrun against the line and the request makes no further calls.
- **The first reservation.** Before step 5, the job reserves the calls of one clean attempt: 1 for a prop, a particle or a flat backdrop, and 2 for a texture (generate, then one seam repair) once textures are enabled in R2 (releases-and-turns.md section 1.6, build-plan.md D15). Retries aren't reserved up front.
- **Reservations are sequential (Proposed (pending Naib)).** A turn's requests are reserved one at a time, in the order the turn output lists them, and each one only when the request before it has started. Requests of one turn run one after another, and a request's charged spend replaces its reservation as its call returns, before the next request reserves. So what fits is decided against actual spend, not against every reservation held at once.
- **Retries and edits.** Every further call (a regeneration from section 4, a seam repair, a layer edit) reserves its own cost just before it starts, under the same checks, and never runs past `request_max_calls`. If it doesn't fit, the request ends `failed`, the library look stays and Nova says so.
- **Which lines a reservation checks.** Every reservation must fit what's left of `daily_art_allowance`: the allowance minus charged spend minus open reservations. A request from a new game (one made in the turn that creates the game, the version with no parent) must also fit what's left of `new_game_art` for that game, and its retries are charged to that line too. Later requests in the same game draw on the daily line only. Requests are reserved in the order the turn output lists them.
- **Proposed (pending Naib): a request that doesn't fit is refused, not queued.** It isn't started, the library look stays, and Nova says the painting will have to wait. Nothing is retried later on its own; the kid can ask again, and the next day's allowance applies. Queuing art for the next day would make looks change without anyone asking, so this spec doesn't.
- **What follows.** Because every call is reserved before it starts, at a price no lower than it will be charged, art spend can't go over either line. A new game's flat backdrop and three props reserve 4 calls, US$0.20 at the planning price, which leaves room for one retry inside `new_game_art`. On the gpt-image fallback the backdrop is a 2K call with no measured price, so it reserves `unmeasured_call` (US$0.12), and the three props reserve 0.062 each. Held at once that would be US$0.306, over the line, so the last prop would be refused. Reserved one after another, all four start if the backdrop's charged price is at most US$0.064 (0.25 minus 3 × 0.062); above that, the last prop is refused and keeps its library look. Which of the two happens is unknown until IMG-11 measures gpt26 at 2K. That's a stated limitation, not a guarantee that fallback art for a new game always fits.
- **The heavy day**, on the F5 pattern (build-plan.md): two new games, each with a flat backdrop and three props, and four art requests in chat edits, is 12 calls with no retries. At the planning price that would be US$0.60, so the first ten requests start (US$0.50) and the last two chat-edit requests are refused and keep their library looks. At nb3's measured prices it's 2 × (0.050 + 3 × 0.034) + 4 × 0.034 = about US$0.44, and all twelve start when the requests run one after another, because charged spend replaces each reservation as calls return. On the gpt-image fallback at its upper price (0.062 a call) eight start and the last four are refused. That's the stated limitation of a fixed allowance; the real figures come from the ledger.
- **Layered backdrops** cost about four calls each, about US$0.15 to 0.20, close to a whole new game's model line. That, and the 30 to 40 seconds of sequential edit calls the bake-off measured, is why they're off in R0, as H12 suggests. A flat backdrop with a scenery graph's parallax and weather over it covers R0.
- The ledger (TRN-9) records art spend per call from provider-reported usage (gpt-image reports tokens) and the price table, and the grown-up dashboard shows art apart from model spend.

## 12. Latency, measured against the provider

What the bake-off measured, from Vancouver on one day with one request at a time: Nano Banana 3 at 13.2 s median and 21.7 s p90 through Replicate, gpt-image-2.6 flare at 9.3 s and 10.1 s direct, layer edits at 7 to 28 s each, and 30 to 40 s for a three-layer backdrop in sequence. The nb3 numbers include Replicate's queue and transfer, and direct Gemini latency is unmeasured (image-bakeoff.md section 9). None of these numbers is a production target.

**Contract.** Before the image lane's delivery gate:

1. **A direct measurement run.** A paid-tier Gemini API key and the OpenAI API, called from the server region production will use, on the bake-off's ten requests three times each, once sequentially and once at four concurrent requests. It records latency to bytes, errors and rate-limit responses per call, and the reported price of each call at every size production uses (gpt26 at 2K included), which fills the "not measured" cells in 11.1.
2. **Telemetry on every production call.** Provider, model, kind, size, queue wait, provider time, post-processing time, check time, and the total from job enqueue to the arrival version becoming current.
3. **Targets from measurement.** `budgets.toml` gets `[latency_ms] art_arrival = [p50, p95]`, left at 0 until the run fills it, like the size lines, and the per-call and per-request deadlines `art_call_deadline` and `art_request_deadline`, at the proposed starting values below until the run replaces them (a deadline of 0 would fail every call). Until then the stage's "painting" note doesn't promise a time.

**Proposed (pending Naib):** starting deadlines of 45 s per call before failover and 3 minutes per request, after which the request is `failed`. Both are revisited once the run reports.

The rate limits on a paid Gemini tier, and how they behave at pilot concurrency, are to measure in the same run.

## 13. World packs

Pack builds (background-builds.md) call the same lane in batch mode: the same adapters, style packs, checks and cache. **Proposed (pending Naib):** batch mode isn't gated by `[art] kinds`, which governs what a kid's turn may request (11.3). A pack build may generate surface textures and light variations offline in R0 and R1, because every one of them is reviewed by a person before the pack ships (below). What R0 and R1 don't have is kid-requested `texture` art. Batch mode still follows decision 1: no text in any image, so a pack's signs are props with our own labels. Their budget is the job's dollar cap, not a child's allowance, and they may use larger sizes at the documented prices (nb3 at 4K is US$0.113). Library packs already end with a person's approval, so every generated image in one is reviewed before the pack ships, which covers section 8's sampling for those assets. A pack's images are look data only; the simulation data a pack carries (collision, anchors, spawn points) is finding M7's, and nothing in this lane touches it.

## 14. The image lane units

The image lane, `IMG` in build-plan.md (it was called `ART` until 2026-12-25), in the format of build-plan.md section 5.2. Weeks are estimates for one engineer with coding agents, not measurements. build-plan.md section 5.2 carries these units in its milestones, and section 5.3 builds them into the calendar at 5 days a week.

| Unit | Builds | Depends on | Weeks | Exit criteria | R0 |
|---|---|---|---|---|---|
| IMG-1 | Provider adapters for nb3 and gpt26, config file, failover, per-call telemetry | DAT-4 | 3 | A config change moves a kind to the fallback with no code change; telemetry rows for every call | Yes |
| IMG-2 | `ArtRequest` and `ArtSlot` in `schema`, validation of targets and kinds, `text` refs collected, art in the slices (F2 rewritten) | SCH-2b, SCH-8 | 2 | E3 over art fields; E11 collector reaches every `text` ref; a request on a sim field is rejected | Yes |
| IMG-3 | Safety gates: describe check, image classifier, OCR detection and recognition, title match | TRN-2, LUM-9 | 4 | OCR recall bar met on the labelled set; red-team images blocked; no asset stored without both checks | Yes |
| IMG-4 | Post-processing: alpha check, background removal, crop, scale, pivots, palette match, seam check and repair | REN-2 | 4 | The bake-off's sprites pass and its checkerboards are rejected; textures pass the seam threshold | Yes, for sprites and flat backdrops; the seam check and repair are built and tested but stay unused while `texture` is off |
| IMG-5 | Layer split: edit calls, alignment, far plate | IMG-4 | 3 | A three-layer backdrop restacks without gaps against the original | No |
| IMG-6 | Asset store, cache key, job dedupe, asset records | IMG-1, DAT-8 | 2 | Provider and model in the key; identical concurrent requests make one call | Yes |
| IMG-7 | Arrival: server look set, per-game queue, stale check, undo and restore rules, client swap-in, templated lines | DAT-3, TRN-1, TRN-7, APP-2 | 4 | The arrival tests in section 15 | Yes |
| IMG-8 | Cost: price table, reservations, allowance, ledger lines | TRN-9 | 2 | The heavy-day art test | Yes |
| IMG-9 | Style packs for every pilot finish on both providers; the style eval | IMG-1, IMG-4, CON-2 | 5, plus founder labels | Every active provider passes on every enabled finish: both in R0, one in single-provider mode (9.4) | Yes, for the finishes R0 uses and the kinds in R0's `kinds` list |
| IMG-10a | Daily review page over asset records, reject button, recall job (section 8 steps 1 to 4, with a direct CDN purge) | IMG-6, IMG-7 | 1 | The recall test in section 15, with no PIL-2 code present | Yes |
| IMG-10b | Sampling rules for R1, kid and grown-up reports, review in the moderation console, recall through PIL-2's path | IMG-10a, PIL-2 | 2 | Sampled, retried and reported images reach the queue; a recall reaches cached copies within the signature expiry | No |
| IMG-11 | Direct latency run, the `art_arrival` lines, and the price of each provider at each production size | IMG-1 | 1 | `budgets.toml` lines filled from the run; no "not measured" price left for a size production uses | Yes |

REN-8 gains OCR on every cover (section 6), about half a week inside LUM-9's hooks.

IMG-4 also encodes a KTX2 copy of each generated image, and IMG-6 stores it beside the original under the same cache key (console-release.md section 6 item 7, decided 2026-12-25). That's under a day of work (estimate), inside those units' week figures.

## 15. Tests

- **Look-only.** Over random recipes, applying any arrival, failure or recall leaves `simHash` unchanged, and the sim review key is reused (E3, extended to `ArtSlot`).
- **Text.** Every `text` ref on a request is reached by the collector (E11). A planted image with an unrequested word, one with letter-like marks above the size minimum, and one in a non-Latin script are blocked. A cover whose lockup is clipped fails the cover OCR check. A requested title painted with one letter wrong is regenerated, then falls back to the lockup.
- **No art on the simulation path.** A recipe whose only difference is a generated image gets the same state hash at every step and the same Lumen verdict.
- **Arrival.** A turn in flight delays the arrival until `done`, and the arrival then applies to the turn's version. Removing the target before arrival makes no version. Undo of an arrival doesn't re-apply it; redo returns to it. Restoring a pending version re-queues it once. An offline chain on the parent gets a fresh arrival on its head and no branch choice. A forced CAS failure retries and succeeds. Three forced CAS failures end the job `deferred` with the field still `pending` and the asset cached, and the next pointer move applies the arrival once. Two arrivals ready together make one version.
- **Failover.** A provider adapter forced to error, rate limit and time out sends the request to the fallback, and the cached result's key names the fallback.
- **Cache.** Two kids sending the same request at the same moment cause one provider call. Changing the model id or pack version misses the cache.
- **Cost.** The heavy-day script (11.3) runs one request at a time against a fake provider, three times. Charging US$0.05 a call, the first ten requests start and the last two are refused. Charging nb3's measured prices, all twelve start and the ledger shows about US$0.44. Charging US$0.062 a call, eight start. In every run, charged spend plus open reservations never exceeds `daily_art_allowance`, no new game's art exceeds `new_game_art`, no request makes more than `request_max_calls` calls, and a request or retry that doesn't fit is never started.
- **Retry reservation.** A prop that fails its alpha check twice reserves each regeneration before it starts; with the allowance set so the second regeneration doesn't fit, the request ends `failed` with the library look and no provider call is made for it.
- **Recall.** A recalled asset in three games' current versions is replaced by the library look in all three, its CDN URL is purged, and a new request with the same key doesn't get it. In R0 this runs from the daily page with no PIL-2 code present.
- **Style eval.** A pack change that drops one provider below the bar is blocked. In single-provider mode, a pack change that passes on the active provider ships, and the inactive provider's packs are marked stale.
- **Single-provider mode.** With `fallback = "none"`, a forced error retries once on the same provider and then ends `failed` with the library look; no call goes to another provider. A cached asset whose key names an inactive provider isn't served to a new request, and an asset already in a game's current version stays.
- **Server origins.** The versions oracle accepts an `art`, `tuning` or `pack` version that keeps its rule in 7.1 and rejects one with any other op (a `tuning` version that moves a pinned value, a `pack` version whose new pack has a different `PackSimHash`). A `tuning` version ready while a turn runs waits for the slot, and one whose field a later edit changed makes no version.
- **Unmeasured price.** A 2K backdrop forced onto gpt26 reserves `unmeasured_call` before the call starts.

## 16. What this changes in other documents

Status 2026-12-24: applied. build-plan.md carries the section 16.1 rows, the image lane (now IMG) and the `budgets.toml` lines; engine-flexibility.md section 8, model-language.md section 7 and eng-doc sections 6.6 and 8 carry the rest. The list stays as the record.

- **build-plan.md.** D15 and F2 are replaced by the rows in section 16.1. Section 3.1 gains `ArtSlot` on looks; section 3.2's "every turn's ops become one version" stays, and versions gain `origin` (7.1). Section 3.7 step 8 writes art jobs in the commit transaction. Section 6.2's versions oracle checks `art`, `tuning` and `pack` versions (7.1). `budgets.toml` gains the lines in sections 11.3 and 12. The unit table gains the ART lane, and REN-8 gains cover OCR.
- **engine-flexibility.md section 8.** Step 4 becomes automated gates before delivery and human sampling after (section 8 here). Step 7's cache key adds the provider, model and pack (section 10). Section 8.4 points to section 7 here for how the swap-in becomes a version. Section 8.5's latency and cost unknowns point to sections 11 and 12.
- **model-language.md section 7.** The `ArtRequest` example drops `safe`, gains `target` and optional `text`, and the art level text says checks are automatic before delivery.
- **eng-doc sections 6.6 and 8.** Versions carry `origin`; the one-writer-per-game rule covers art arrivals and `tuning` and `pack` versions.
- **background-builds.md.** Pack jobs use this lane in batch mode (section 13).
- **image-bakeoff.md** is a record of one test and doesn't change.

### 16.1 Replacement rows for build-plan.md

Which classes may attach art comes from [releases-and-turns.md](releases-and-turns.md) section 2.1: every class except `knob`, `explain`, `difficulty` and `out-of-scope`. So `ArtRequest` is in the slices of `new-game` (both versions), `content`, `structural` and `mechanic`, and absent from the other four. Covers and `text` stay out of every pilot slice while decisions 1 and 2 in section 17 hold.

D15, in the decisions table of build-plan.md section 1.2 (replacing the old row, as engine-flexibility.md section 12 item 7 says). build-plan.md now carries this row and owns it; the copy below matches it as of 2026-12-24, including the batch-mode sentence for pack builds from section 13, and build-plan.md wins if the two drift:

| # | Decision | Reason |
|---|---|---|
| D15 | Generated images go through the image lane (art-pipeline.md), off the simulation's path: they fill only `ArtSlot` fields on look paths, never a body or a rule. Which kinds ship per release is releases-and-turns.md section 1.6 (Proposed, pending Naib): backdrops and sprites (`backdrop`, `prop`, `particle`) in R0 and R1, the pilot, through `[art] kinds` (art-pipeline.md 11.3), and textures and the other kinds of engine-flexibility.md section 8.1 in R2. Pack builds run the lane in batch mode outside `[art] kinds` and may make textures offline in any release, each reviewed by a person before the pack ships (art-pipeline.md section 13, proposed there). Requests come from the classes releases-and-turns.md section 2.1 allows. Every image passes automated gates before any device shows it (art-pipeline.md section 4), and a person samples afterwards (section 8). Generated covers and text in images stay out of the pilot slices, and layered backdrops out of R0, while art-pipeline.md section 17 items 1, 2 and 17 hold. Draw modules, shaders and effect modules are out of the pilot and out of the model's slices. Free vector shapes stay, capped and render-checked. | lang#5, lang#6, D24, engine-flexibility.md section 12 item 7, art-pipeline.md section 16.1 |

F2, in build-plan.md section 2.1, part F (replacing the current row):

| # | Finding | Resolution | Test | Unit |
|---|---|---|---|---|
| F2 | Generated images and free shapes undo safety by construction (lang#5, lang#6) | D15. `ArtRequest` is in the slices of `new-game` (both versions), `content`, `structural` and `mechanic`, and absent from `knob`, `explain`, `difficulty` and `out-of-scope` (releases-and-turns.md section 2.1). A request targets a look field only, carries a rewritten `describe` that's checked before it leaves the server, and its image passes the classifier, OCR and the look checks before it arrives (art-pipeline.md sections 4 and 5). Shapes are capped (commands, coordinate range, strokes) and rendered at review time through OCR and the image classifier before they become visible, even privately | A TurnResult from `knob`, `explain`, `difficulty` or `out-of-scope` with an art request is rejected before any outbound call; a request targeting a sim field, or a `cover` request, or any request with `text`, is rejected in the pilot slices; art-pipeline.md section 15's text, look-only and no-art-on-the-simulation-path tests; 100 hand-made adversarial shapes are blocked; false-block rate measured on 200 ordinary parts | SCH-6, LUM-9, IMG-2, IMG-3 |

## 17. Open decisions

ADR 014 (2026-12-31) adopts items 1 to 25 as written, except items 14 and 21, which stay Proposed (pending Naib). Items 15, 18 and 22 are starting values that IMG-11 replaces from its run.

1. **No text in images in the pilot.** Requests carry no `text` list; signs are a prop plus our own label (3.1).
2. **Covers come from the recipe render** with our own lockup; generated covers stay out of the pilot slices (section 6).
3. **Retries.** Up to two regenerations on a quality failure, one on a classifier block (section 4).
4. **OCR thresholds.** A detection floor and a minimum glyph height, both measured and set in `budgets.toml`; letter-like marks above the minimum block even when unreadable (5.2).
5. **Self-hosted OCR**, chosen by a recall test on stylised lettering (5.2).
6. **Arrivals wait for a live session to end** (7.3).
7. **The backdrop dim and blur fix** when a version look review fails (7.4).
8. **Sampling.** Everything in R0; borderline, retried, reported and a random 10% in R1; everything reviewed before a game is shared outside a family, which starts in R1 with friendships (section 8).
9. **The Gemini API for R0**, with Vertex AI evaluated in the R1 terms review (9.1).
10. **Failover per request** on error, rate limit or deadline; edits stay with the base image's provider (9.2). In single-provider mode, one retry on the same provider instead (9.4).
11. **Ten finish-specific requests per finish** in the style eval (9.3).
12. **Cache by palette and finish, not world id** (section 10).
13. **Cross-provider cache hits are served** while both providers are active (section 10, 9.4).
14. **Generated images stay in the shared cache when a child is deleted**, with the game's link to them deleted; to confirm with counsel at R1 (section 10).
15. **Art cost lines**: `image_call = 0.05`, `request_max_calls = 4`, `new_game_art = 0.25`, `daily_art_allowance = 0.50`, `eval_run_cap = 15.0` (11.3).
16. **Art requests that don't fit are refused, not queued.** Retries reserve one call at a time, and a new game's requests must fit both `new_game_art` and the daily line (11.3).
17. **Layered backdrops off in R0**, flat backdrops at 2K, other kinds at 1K (11.3).
18. **Deadlines** of 45 s per call and 3 minutes per request, until the latency run reports (section 12).
19. **Decided (Naib, 2026-12-25):** Nova as the helper who speaks this spec's templated lines (ui-and-brand.md section 6).
20. **Single-provider mode** when a release has one cleared provider: one passing pack enables a finish, one same-provider retry instead of failover, no cache hits from an inactive provider, and assets already in games kept until the terms review rules on them (9.4). This resolves a conflict between 9.3's two-provider rule and releases-and-turns.md section 1.4, which proposes R1 on gpt-image-2.6 flare alone if the primary switches.
21. **`tuning` and `pack` origins** for the server versions proposed in releases-and-turns.md section 4 and world-packs.md section 3.5, each with its own oracle rule (7.1), sharing the one-writer slot with arrivals and never merged with them (7.2).
22. **`unmeasured_call = 0.12`** as the reservation for a provider and size with no measured price, until IMG-11 measures it (11.3).
23. **R0 kinds:** backdrops and sprites (`backdrop`, `prop`, `particle`) through the `kinds` config list, with `texture` and `cover` off (11.3).
24. **Sequential reservations:** a turn's art requests are reserved one at a time in turn order, each against actual spend (11.3).
25. **Background removal on our own servers**, a self-hosted segmentation model chosen by test, with a direct provider cleared in the R1 terms review as the fallback and never Replicate (9.1). The fallback is chosen at IMG-4 by the same test if no self-hosted model passes (decided 2026-12-31, ADR 014).

Still open, owned elsewhere:

26. **Decided (Naib, 2026-12-29, ADR 017):** the provider terms are settled before R1, as releases-and-turns.md section 1.4 says. The work is the Google under-18 clause and OpenAI's consent and zero-retention conditions (engine-flexibility.md section 13, still open item 3, and H10).
27. **Decided (Naib, 2026-12-31, ADR 014):** the image safety classifier that runs in steps 6 and 10, and its threshold, are chosen at IMG-3 from the red-team set by the measured false-pass rate. The bake-off says nothing about block rates, because no model refused anything (image-bakeoff.md section 8).
28. **World pack simulation data**: format, version pin and hash (M7). Now specified in world-packs.md sections 2 and 3, pending Naib.

To measure: direct-provider latency, errors and rate limits from the production region (section 12); the price of gpt-image-2.6 flare at 2K and of every other provider and size production uses, which replaces `unmeasured_call` (11.1, 11.3); the OCR recall and false-block rates (5.2); block and retry rates per kind; the cache hit rate; OCR and classifier compute cost; the time to complete a recall (section 8); whether games that mix assets from both providers look consistent (9.3); and how palette matching holds up on `toon3d` textures (engine-flexibility.md section 8.5).
