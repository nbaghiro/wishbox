# 3D: game ideas and what to prepare now

Which simple 3D games kids could make in Wishbox, what the core would need to support them,
and which of those choices are cheap now and expensive later. Written 2026-12-22. The
estimates are mine, for one engineer, in the same terms as the delivery plan in the
engineering design. Nothing here has been measured except where it says so.

> **Status, 2026-12-24.** Naib decided that 2D and 3D are one platform (engine-flexibility.md
> section 13, decision 3), and kernel-contracts.md now fixes the world unit, the modes and
> collision between them. Where this note plans Rapier 3D for collision and physics, it's
> superseded: `char3d`, `vehicle`, `forces`, `ballistic`, `rigid` and `rope` are in-house
> kernel modes, and Rapier stays deferred with the revisit triggers in kernel-contracts.md
> section 3.4 (build-plan.md B8 and D13). The game ideas and the "cheap now" list still stand
> as background, with two more exceptions in the "Seams to build" table: there is no
> `dimensions` field (build-plan.md D22; dimension follows from spaces, modes and the camera),
> and the camera isn't wholly outside the deterministic state, since a camera-relative seat's
> yaw and pitch are hashed simulation state (kernel-contracts.md section 5, O10).

## 1. Simple 3D games kids would make

Two kinds of 3D game behave very differently in the engine. In **3D look, 2D rules** the game
plays on a plane, a track or a grid, and only the camera and the art are 3D. In **true 3D** the
game needs 3D movement, collision and physics.

| Idea | Kind | Family | What it needs |
|---|---|---|---|
| Lane runner: dodge and collect down a garden path | 3D look, 2D rules | catch and dodge | lanes and a forward scroll; the logic is a 2D runner |
| Snowball arena seen from above at an angle | 3D look, 2D rules | blast and battle | top-down movement on a plane, 3D characters |
| Sliding-block puzzle on a little island | 3D look, 2D rules | puzzle | the ice demo's grid, drawn as a diorama |
| Toy-box town: place houses, trees and people | 3D look, 2D rules | sandbox and toys | placing on a grid, picking things with a tap |
| Marble run: tilt the board, roll the marble to the hole | true 3D | jump and run, puzzle | rigid-body physics, one ball |
| Mini golf on a course the kid built | true 3D | sports and party | ball physics, aiming, ramps |
| Block tower: stack until it reaches the moon | true 3D | build and stack | rigid-body stacking (the tower demo in 3D) |
| Kart race around a track | true 3D | race | vehicle physics, a track spline, a chase camera |
| Paper plane through rings | true 3D | fly and float | flight forces in 3D, a follow camera |
| Jump course (obby) | true 3D | jump and run | character controller, third-person camera, 3D jumping |
| Hide and seek in a house | true 3D | explore and find | character controller, rooms, line of sight |

The 3D-look games are most of the value for the least work: they reuse the 2D simulation,
Lumen's checks and most mechanics, and change only rendering, camera and art. Among the true
3D games, the ball and vehicle games are much easier than character games. Their movement is
physics the kid steers, rather than a character that must jump, climb and be checked for
reachability in three dimensions.

## 2. What changes in the core for 3D

| Part | Today's plan (2D) | What 3D needs | Size of the change |
|---|---|---|---|
| Positions and maths | x and y | x, y, z and rotations | small if planned now, large later (below) |
| Collision and physics | swept boxes against a static grid, axis by axis | Rapier 3D, deterministic build (already benchmarked: 2,000 bodies in 1.5 ms on an M3 Pro, 1.17 MB gzipped) | a new physics mode, not a rewrite, if physics modes are pluggable |
| Rendering | WebGL2 sprite batcher | a 3D renderer, likely an existing WebGL library loaded only for 3D games | contained, if the core hands the renderer a description of the scene and never calls it directly |
| Camera | follows the hero in 2D | third person, chase, fixed angle, with collision so it doesn't pass through walls | real design work, kids find 3D cameras hard |
| Touch input | arrows and buttons | a stick for moving and some way to turn, or games that avoid needing both | design work, and a reason to favour fixed-camera games |
| Art | parametric 2D characters drawn in ink and wash | 3D characters with rigs and animation, plus a shader that keeps the hand-drawn look (outlines and soft shading) | the largest piece of work |
| Level format | rows, tiles and layers | placed objects with 3D positions, tracks and volumes | small if the schema allows it from the start |
| Lumen | 2D reachability graphs, jump envelopes, safe-interval planning | track and sampling checks for ball and vehicle games; a navigation mesh and 3D jump links for character games | moderate for ball and track games, large for character games |
| Mechanics API | 2D queries | the same queries with a third coordinate: rays, overlaps, nearest | small if the types are dimension-agnostic now |
| Builder by chat | "put a platform above the gap" | spatial words in 3D ("behind the castle"), tap to pick in 3D, a camera for building | design work |
| Bundle size | small | renderer and 3D physics loaded only when a game is 3D | contained with lazy loading |

### Art is the hardest part

The 2D style works because characters are built from parts and drawn through one finish. The
same approach carries over to 3D: characters built from simple parametric shapes (capsule
bodies, sphere heads, ear and tail parts) with standard rigs, rendered through outline and
soft-shading shaders. That gives consistent, animatable characters on day one.

Generated 3D models from text or images (TRELLIS, Hunyuan3D, Meshy and others) are improving
quickly. They still produce meshes that need cleanup, rigging and style matching before they
can be animated in the same world as everything else. I'd treat them as a later research
track and start from parts.

## 3. Prepare now or retrofit later

The core stores games as versioned, hashed recipes, mechanics are modules written against a
typed API, and shared games are signed bundles. That makes some 3D decisions expensive to
change later, because changing them touches everything kids have already made.

### Seams to build into the first version

| Seam | What it means | Cost now |
|---|---|---|
| Dimension-agnostic transforms | positions, velocities and sizes carry a z that defaults to 0; rotation is a field from the start | 2 to 3 days |
| Recipe schema ready for 3D | levels are placed objects and spaces, with tiles as one kind of space; a `dimensions` field on the game (superseded: D22 removes it, and dimension follows from spaces, modes and the camera) | 2 days |
| Physics modes behind one interface | the 2D grid solver is the first mode; Rapier 2D and 3D can be added as more | 3 days |
| Render boundary | the core produces a list of what to draw; renderers are swappable and stay outside the deterministic state (true for effects and the camera's framing; superseded for the camera rig, whose yaw and pitch for a camera-relative seat are hashed simulation state, kernel-contracts.md section 5) | 3 to 5 days |
| Camera as a system | camera kinds are data, not code inside the renderer | 1 to 2 days |
| Mechanics API with 3D-ready types | `Vec` has three components, and queries take shapes rather than boxes | 2 days, mostly in the generated `.d.ts` |
| Lumen checks chosen by goal and physics mode | the verdict contract doesn't assume the 2D planner, so other checkers can plug in | 2 days |
| Asset kinds | the asset registry knows about meshes, rigs and materials, even if nothing uses them yet | 1 day |

That comes to 16 to 20 working days, about **3 to 4 weeks** in the first build, most of it
decisions and interfaces rather than features. It adds no 3D features and doesn't slow 2D games.

### What retrofitting costs without those seams

- **Schema migration.** Every recipe, version hash, signature and remix chain would change. We
  would have to migrate everything already made and keep old hashes resolvable, or keep two
  schemas forever.
- **Breaking the mechanics API.** Every module written by the model or by us would need
  rewriting or a compatibility layer.
- **Renderer entanglement.** If the 2D batcher is called directly from game code, it has to be
  pulled out first.
- **Lumen's contract.** If verdicts assume the 2D planner, every caller changes when another
  checker arrives.

My estimate is **4 to 8 extra weeks** of rework, plus the risk of breaking games families have
already shared. That risk is the main reason to prepare now rather than later.

### The 3D work itself, later

With the seams in place, 3D can arrive in steps, each usable on its own:

| Step | Gives kids | Estimate |
|---|---|---|
| 1. 3D look, 2D rules | lane runner, arena, puzzle island, toy-box town | 5 to 7 weeks: renderer, cameras, ink-style shaders, parametric 3D parts kit |
| 2. Ball, block and vehicle games | marble run, mini golf, block tower, kart race | 6 to 8 weeks: Rapier 3D, determinism tests, ball and vehicle controllers, sampling checks in Lumen |
| 3. Character games | obby, hide and seek in a house, explore | 8 to 12 weeks: character controller, third-person camera, touch controls, navigation mesh and 3D planner |
| 4. Generated 3D art | kids' own 3D characters from a description or drawing | research track, 6 weeks or more, depends on model quality |

## 4. Recommendation

- Build the eight seams in the first version, about 3 to 4 weeks. Decided 2026-12-22: they are
  now part of the production plan (4.6 and section 8) and the engineering design (3.6 and
  13.2).
- Keep the first release 2D. That's where the demos, Lumen's proofs and the art style already
  work, and our own kids can start there.
- When 3D starts, do step 1 first. It reuses the most and shows quickly whether kids want 3D
  enough to justify steps 2 and 3.
- Run a small spike before step 1: one lane runner and one marble run, rendered with an
  existing WebGL library and our ink-style shading, to check the look and the frame rate on a
  low-end tablet.
