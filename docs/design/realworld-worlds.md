# Realistic worlds: what the Codex 3D thread does, and how Wishbox could use it

Written 2026-12-24. This reviews the long Codex thread (GPT-6.3 Astra, thread "Create detailed Airbnb 3D tours", now "Build realistic Tokyo cat game") that built walkable house tours, city walks, a Tokyo cat game and a jungle tiger film, and sets out how its methods could become part of Wishbox. Sources: the thread's prompts and reports in `~/.codex/sessions/2026/12/13/`, and the two projects on this Mac, `~/Documents/code/TokyoNight` and `~/Documents/code/TigerJungle`. The house and city projects (VillaStudio, villa-core, TorontoStudio, BakuStudio, SFStudio, CityStudio) aren't on this Mac, and mbp wasn't reachable today, so those parts come from the thread's own reports rather than their code.

## 1. Summary

**There isn't a prompting system to lift.** Naib's prompts in the thread are short creative direction ("tiger's view through jungle with the most emphasis on realism and beauty", "make the eyes look around instead of being dead"). The quality comes from an agent writing a bespoke Three.js project for each scene, using open data and free scanned assets, and checking its own output with purpose-built measurement scripts. Each scene took hours of agent time and many review rounds.

**What's reusable is the method, not the prompts:** an evidence-first brief, real-world data and CC0 assets as ingredients, procedural animation with authored cues, a directed camera timeline kept apart from the playable scene, and automatic checks for the faults a person would otherwise catch (flicker, clipping, jerky cameras, dead eyes).

**For Wishbox, the right place for it is offline world building, not the kid's turn.** A kid's turn has to finish in seconds and stay deterministic and checkable; a Tokyo night block took the agent hours and is 2,148 lines of scene code. The proposal: run this pipeline (with Claude or Astra) ourselves to build **world packs**, realistic places kids can set any game in, packaged in the engine's own format with collision, anchors, looks and lighting. Kids then get studio-quality places through ordinary recipes. A later tier lets kids request a new world as a slow background build.

**Status, 2026-12-24.** Two parts of this proposal are now decided: packs are built offline by long-running sandboxed agent jobs whose loop we own ([background-builds.md](background-builds.md)), and realistic is one art style among many in a neutral Wishbox app (section 6). The pack format, its hashes, its collision and its 3D budgets are specified in [spec/world-packs.md](spec/world-packs.md). Which release gets which tier (section 4.3) follows the release definitions in [spec/releases-and-turns.md](spec/releases-and-turns.md) section 1, which are still pending Naib.

## 2. What the thread built

| Dates | Work | What it shows |
|---|---|---|
| Dec 13 | Airbnb cabin and Severn Villa tours from listing photos | Photos alone don't give geometry: 3 of 33 listing photos aligned in COLMAP. The agent models rooms by hand from photo analysis and asks the owner about room connections |
| Dec 13 | Research, then **Villa Core**: a reusable engine (Three.js, baked lighting, streaming, Rust/WASM navigation, a Gaussian splat test path) | One player loading several worlds from a scene compiler. Measured locally: 2.3 MB startup, 1.6 s to interaction, 60 fps on an M4 Pro |
| Dec 14 | Three review rounds, LinkedIn films, VillaStudio product demos | Smoothness is measured, not judged: peak camera turn cut from 385°/s to 112°/s, stair step per frame from 4.1 to 2.4 cm |
| Dec 15 | Muskoka Villa, then a review of why it needed so many rounds | 45 of Naib's corrections; the agent judged 18 could have been caught internally. Passing 552 route tests while the staircase was wrong was "false confidence from technical testing" |
| Dec 16 to 21 | Thorold and Mississauga houses; downtown Toronto, Baku and San Francisco in Blender | Cities from open data: Toronto's 3D massing set, then OpenStreetMap, Microsoft building footprints and terrain tiles for Baku (17,336 of 21,844 building heights estimated). Landmarks modelled by hand |
| Dec 23 to 24 | **YAKŌ**, a playable Tokyo night block from a cat's eye view, with two directed films | A real game loop: walk, run, guided jumps between authored landing targets, rain, neon light, follow and cat-eye cameras |
| Dec 24 | **Monsoon**, a jungle tiger tracking shot with an interactive version | A CC0 tiger mesh animated by custom vertex deformation, 106,000 fur strands, eye and head "attention" cues, a staged log jump with a clearance check |

## 3. How it actually works

### 3.1 The prompts

Naib's prompts set a goal and a bar, then correct by looking: "the upmost visual fidelity", "smooth transitions", "walking stairs is slightly too fast", "the eyes look dead". The agent turns them into its own plan. The thread's system instructions are Codex's standard agent instructions, with nothing scene-specific. So the reusable part is the agent's working method, which section 3.3 lists.

### 3.2 The scenes

Each scene is a small hand-written project:

- **YAKŌ** (`TokyoNight/src`, 11 files, 2,148 lines): `city.js`, `district.js`, `design.js` and `parts.js` build the streets, signs, instancing, collision boxes and landing targets; `light.js` and `engine.js` do local light selection, reflections, occlusion, bloom and grading; `play.js` has the camera, movement, gravity and guided jumps; `cat.js` is a procedural cat; `weather.js` and `splash.js` add rain and moths.
- **Monsoon** (`TigerJungle`, 1,897 lines): `forest.js` builds terrain and plants, `water.js` the river and waterfall, `tiger.js` deforms the mesh for gait and adds fur, `jump.js` choreographs the leap, `attention.js` holds timed gaze and blink cues, `film.js` the camera spline and grading.
- **Ingredients**: Three.js (MIT), Poly Haven surface scans (CC0), a CC0 tiger mesh, generated rain, foley and animal sounds, and open city data. All licences are recorded in each README.
- **Outputs**: a single self-contained HTML file (25 MB for YAKŌ, 58 MB for Monsoon), and films rendered from the engine at a fixed step with FFmpeg.

### 3.3 The method worth keeping

1. **Evidence first.** Inventory the references, list what they can't establish, and ask at most three questions before building (from the Muskoka review).
2. **Rough before detailed.** A walkable rough model is confirmed before materials and filming, because layout mistakes are the expensive ones.
3. **Measure the things a viewer notices.** Each fault Naib spotted became a script: flicker and z-fighting detection on rendered frames, camera turn and walking speed limits, stair movement per frame, paw and log clearance sampled at 120 Hz, wrist seam and planted-toe checks, side-by-side comparison against each reference photo.
4. **Separate the film from the game.** Films are a directed timeline (camera spline, time curve, cues) over the playable scene, with any staging overrides applied to the recording only.
5. **Authored cues for life.** Eyes, blinks and head turns come from a short list of timed cues with smooth easing, which replays deterministically.
6. **Keep every version.** Each change is a new file next to the old one, with a comparison player.

## 4. How it fits Wishbox

### 4.1 What doesn't fit as it is

- **Speed.** A kid's turn targets seconds. These scenes took hours of agent work and many rounds.
- **Code per scene.** Wishbox keeps the model to data and small modules (engine-flexibility.md section 5). A 2,000-line bespoke scene can't be type-checked, reviewed by Lumen or edited with ops.
- **Determinism and size.** The scenes use their own movement and timing outside our kernel, and weigh 25 to 58 MB. Wishbox games have to run on school Chromebooks and tablets, and replay identically for Lumen and multiplayer.
- **Hardware.** Everything was measured on an M4 Pro in desktop Chrome. Low-end devices weren't tested.
- **Real places.** Houses and addresses must never be built from what kids type. Public city centres and landmarks are fine; a kid's own street or home isn't.

### 4.2 What does fit

**World packs, built offline by us.** The main proposal. We run the thread's method as an internal pipeline, with Claude or Astra as the builder, and its output is a world pack in the engine's format rather than a standalone HTML file:

| Part of the pack | Engine concept |
|---|---|
| Static scenery (buildings, terrain, plants), baked lighting, LODs | Look layer: scenery for the world, in compressed meshes and textures with a size budget per device tier |
| Collision and walkable surfaces | A space of kind `free` or `heightfield` (world-packs.md section 4.1), which can hold streets, rooms and rooftops as shapes, whose collision is heightfields, boxes and convex hulls only, built from the scenery and checked at build time (world-packs.md section 4) |
| Landing targets, routes, hiding spots, start points | Anchors and regions, so the model's `place` ops and layout generators work in it (D16; world-packs.md section 5) |
| Light and weather presets (rainy night, monsoon sunrise) | World looks and effect graphs, swappable without changing rules |
| Hero creatures (a cat, a tiger) with gait, jump and attention cues | Characters with rigs and animation sets; gaze and blink cues become a `look-around` animation atom |

A kid then asks for "a cat game in Tokyo where you collect fish on the rooftops" and gets a recipe like any other (things, stats, rules, a spawner) set in the Tokyo pack. The rules stay ours and checkable; the place is studio quality. The recipe pins the exact pack it was reviewed against, and the pack's simulation part is part of the game's `simHash`, so a rebuilt pack can't change a verdict or a tape (world-packs.md section 3).

**Look checks for Lumen.** The thread's measurement scripts map directly onto Lumen's look review: flicker and z-fighting on rendered frames, camera comfort limits in degrees per second (important for kids prone to motion sickness), clipping and clearance of characters, and "does the hero read clearly". These apply to every game, including library-art ones.

**Movies of a kid's game.** The film method fits as-is on top of our engine, because Wishbox runs are already tapes. A "make a movie of my game" feature plays the kid's winning tape with a directed camera spline and the world's grading, and renders a short clip for sharing. No new gameplay code is involved. Proposed (pending Naib): kids can ask for movies from R1, and a movie is shared only where its game may be (background-builds.md section 9, question 6).

**Real cities as places.** The open-data method (OpenStreetMap, Microsoft footprints, terrain) can build city packs for public downtowns and landmarks: "a dragon race around Baku's Flame Towers". These would be built and reviewed by us, never from a kid's location.

### 4.3 Exposing it to anyone

Three tiers, in the order to build them. An earlier draft of this section marked the first two "pilot" while section 7 asked whether packs belong in the pilot at all. The release columns now follow the table in releases-and-turns.md section 1.6, which answers that question. It is **Proposed (pending Naib)**, like the releases themselves.

| Tier | What it is | R0, the home build | R1, the family pilot | R2, the public launch |
|---|---|---|---|---|
| 1. Library world packs | We build a set of packs, review them, and ship them as library worlds. Costs are ours, once per pack | A few packs made by hand with an agent CLI, each passing world-packs.md section 8, and reviewed by Naib | Packs built by the background job runner (background-builds.md) | Same as R1 |
| 2. Variations on a pack | Kids change time of day, weather, season and colours through look parameters. Seconds, no new geometry. Kid-requested textures from the image lane ([spec/art-pipeline.md](spec/art-pipeline.md)) arrive in R2; until then textures are the ones the pack build made offline (art-pipeline.md section 13). No generated image carries text, so signs are props with our own labels (art-pipeline.md decision 1) | Yes | Yes | Yes |
| 3. Custom world builds | A kid or parent asks for a new place ("a candy volcano island"), and it goes in a queue as a background build: the agent pipeline makes a pack, the automated checks run, a person or a strict automated review approves it, and the kid is told when it's ready | No | No | Only if the job runner's gates hold reliably in R1 |

Tier 3 stays last because it's worth doing only after cost and time per pack are measured in tier 1. Hand-built packs in R0 come from the calendar cut the review proposes (plan-review H12), so library packs don't wait for the job runner.

### 4.4 Choosing the builder model

The thread used GPT-6.3 Astra. To compare, give Claude and Astra the same written world spec (one small pack, such as a rainy night alley with five rooftops and a cat), the same tools, the same checks and the same time budget, and score the results on the checks plus a side-by-side review. Measure agent time, cost and the number of rounds needed to pass.

## 5. Proposed next steps

1. **The world pack format.** Done as a spec: [spec/world-packs.md](spec/world-packs.md) covers the files, the manifest, pins and hashes, collision, anchors, light presets, creatures and the per-tier budgets.
2. Port YAKŌ's block into a first pack by hand (with an agent), to find what the format is missing, and play one of our demo games (a collect game, then the goose walkthrough) inside it. This is also the first R0 pack under 4.3.
3. Lift the thread's check scripts into Lumen's look review: flicker, camera comfort, clearance, reference comparison.
4. Run the builder bake-off in 4.4 on one small pack.
5. Measure a pack on a low-end Chromebook and an older iPad before deciding the device budgets.

## 6. Art style and the app

Naib's direction (2026-12-24): a realistic world is one art style among many, like the lantern-lit picture-book look. Kids can make any world in any style, so the app itself shouldn't carry one game's art style. The app is a platform in the Wishbox brand, closer in spirit to Roblox: bold, simple, friendly chrome that frames whatever the kid made, with the games bringing their own styles. Realistic packs are a finish alongside `ink`, `bold`, `soft` and `toon3d`. The finish doesn't have a name yet (world-packs.md section 10, item 22). How the app's look and a game's look are kept apart is in [spec/ui-and-brand.md](spec/ui-and-brand.md) section 5.

## 7. Open questions for Naib

1. **Should world packs be in the pilot, or come after the core engine works with library art?** Answered in 4.3 from releases-and-turns.md section 1.6, pending Naib: a few hand-built packs in R0, packs from the job runner in R1, custom worlds no earlier than R2. Still yours to confirm, as part of the release structure (releases-and-turns.md section 10, items 8 and 17).
2. Which places first? YAKŌ and Monsoon exist; candidates for kids include a jungle, an underwater reef, a snowy mountain village and a city centre.
3. Can I read the VillaStudio and city project code on mbp when it's reachable? That would show how Villa Core's scene compiler and the Blender driving were done.
