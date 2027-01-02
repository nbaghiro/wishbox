# 3D demo games: what they test and what they don't

The 3D spike in `.scratchpad/options/d3-spike/` started with five games. This note checks those five against the facets in `game-taxonomy.md` and the engine capabilities a 3D Wishbox needs, picks five more games to cover the biggest gaps, and lists what is still untested with all ten in place.

Every game sits on the same core (`core.js`): a world of plain entities, a fixed step, physics modes behind one interface, camera kinds the renderer resolves, and a Lumen check registered per goal and mode. A game file has make, step, bot, input, frame, hud, end and card copy, and no game-specific code goes in the core.

## 1. The first five against the checklist

The first five are Lane runner, Marble run, Tiny planet, Glider and Pond swim.

| | Lane runner | Marble run | Tiny planet | Glider | Pond swim |
|---|---|---|---|---|---|
| Family | Jump and run | Puzzle (tilt) | Explore and find | Fly and float | Explore and find |
| Physics mode | plane2d | roll | character3d | flight | swim |
| Camera | follow | topDown | follow, orbit at end | chase, orbit at end | follow, orbit at end |
| Goal | reach | reach | collect | reach (hoops) | collect |
| Lumen check | reach-end/plane2d | reach-goal/roll | collect-all/character3d | hoops/flight | collect-all/swim |
| Players | solo | solo | solo | solo | solo |
| Time of day | day | day | day | day | underwater day |

Here is the capability checklist. "Yes" means at least one of the five games exercises it.

| Capability | Covered by the first five? |
|---|---|
| Rigid bodies and stacking | no |
| Vehicles and steering | no |
| Character on uneven terrain | partly: Tiny planet walks on a sphere, not a heightfield |
| Gravity fields | yes: Tiny planet |
| Flight | yes: Glider |
| Swimming | yes: Pond swim |
| Physics puzzles: levers, pressure plates | no |
| Moving platforms | no |
| Ropes or springs | no |
| Destruction | no |
| Projectiles | no |
| First person or over the shoulder | no |
| Isometric or fixed camera | partly: Marble run's top-down view |
| Split screen or two players | no |
| Procedural terrain | yes: Glider's valley comes from a function |
| Day and night lighting | no: every game is daytime |
| Goal: collect | yes |
| Goal: race | no |
| Goal: reach | yes |
| Goal: survive | no |
| Goal: build | no |
| Goal: sort | no |
| Goal: timing | no |

The five cover movement well (lanes, rolling, round gravity, flight, swimming), but they are all solo, all daytime, all follow-cameras, and all "reach" or "collect". Nothing collides with anything that moves back, nothing breaks, and Lumen only ever checks reachability.

## 2. The five new games

I picked each one to add a different physics mode, camera kind and Lumen goal, so no two of the ten share all three. Every new game has its own hero and setting (no puppies), and they cover evening, morning, dusk, dawn and night.

| Game | Hero and setting | Family | Mechanic | Physics mode | Camera | Lumen check |
|---|---|---|---|---|---|---|
| Toy kart race (`kart`) | Tock, a wind-up tin robot, and Bun, a knitted rabbit, on a playroom rug in the evening | Race | Two players on one keyboard; each kart runs on a spring that driving unwinds; golden keys wind it back; marbles roll across the track from lap two | vehicle (bicycle model, grip, wall and kart collisions), with the marbles as moving colliders | two chase cameras in split screen, orbit on the winner | race/vehicle: the tightest bend is at least 1.5 times the kart's turning circle, the keys on a lap give back more wind than a lap uses, each marble is off the track more than half the time, doing nothing loses, and the bot wins |
| Sky crane (`crane`) | Puff, a cloud lamb in flying goggles, on a floating island in the morning | Build and stack | Three airships dock higher and higher, each waiting only so long, while the wind grows; perfect drops earn spare crates and time | rope while hooked, rigid once dropped (box stacking, friction, overhangs slide off) | rail camera that rises with the stack | build/rigid: the crates can reach the top dock, the strongest wind pushes a still crate less than half the narrowest crate's width, doing nothing loses, and the bot loads all three airships |
| Volcano temple (`temple`) | Cinder, a fire newt in a stone helmet, in a temple over lava at dusk | Puzzle | Two block rooms (the second with fire jets a block can shield), a lever and raft over lava, a turning fire bar, then a steam vent up to the crystal before the volcano erupts | character3d on a heightfield, with solids it stands on, rides and bounces off | isometric (orthographic), input relative to the camera | solve/character3d: a BFS solves both rooms, every jet leaves time to cross its row, the fire bar leaves a gap from the landing to the vent, the vent clears the ledge, doing nothing loses, and the bot wins |
| Snowball fort (`snowball`) | Tilly, a goat kid in a red scarf, on a snowy ridge at dawn | Blast and battle | Send three sprites home with two hits each; they only pop up to throw, so time the throw or knock their forts down; four snowballs at a time from a snow pile; a golden snowball sends one home at once | ballistic (thrown snowballs and broken chunks) with character3d for Tilly | first person, with view-model hands | survive/ballistic: every snowball takes at least 1.3 s to land, Tilly's throw can reach every fort, the pile can make enough snowballs, doing nothing loses, and the bot wins |
| Lantern Canal (`market`) | Pango, a pangolin who sells paper lanterns, at a canal market from dusk into night | Sort | Walk the quay to flip three gates, work a lock and raise a lift bridge for tall boats, so each boat reaches the stall of its colour, over five busier waves | flow (bodies ride a graph of paths and switch at junctions) | fixed camera | sort/flow: every colour has a route, a search finds an order in which Pango can make every gate and bridge change with 0.6 s to spare, doing nothing loses, and the bot finishes all five waves |

What the core gained, all behind the existing interfaces:

- **Physics modes:** `vehicle`, `rigid`, `rope`, `ballistic` and `flow`.
- **Character mode extras:** `character3d` now stands on, rides and bounces off box solids. A solid with a velocity is a moving platform, and one with a spring launches the character.
- **Terrain:** a data heightfield (`makeTerrain`, `terrainAt`) for uneven ground.
- **Cameras:** `firstPerson`, `iso` (orthographic), `rail` and `fixed`.
- **Split screen:** a frame can return several views instead of one camera.
- **Renderer:** draws instanced props for repeated dynamic items (crates, snowballs, chunks, boats, sky lanterns), with per-item size and tint.

The heroes live in `heroes.js`. The game renderer and the cover kit both build them, so a cover shows the same character as the game.

### What the ten cover together

| Capability | Covered by |
|---|---|
| Rigid bodies and stacking | Sky crane |
| Vehicles and steering | Toy kart race |
| Character on uneven terrain | Volcano temple, Snowball fort (heightfields), Tiny planet (sphere) |
| Gravity fields | Tiny planet |
| Flight | Glider |
| Swimming | Pond swim |
| Levers and pressure plates | Volcano temple |
| Moving platforms | Volcano temple (the raft) |
| Moving hazards | Volcano temple (fire jets, fire bar), Toy kart race (marbles), Lantern Canal (boats) |
| Ropes or springs | Sky crane (rope), Volcano temple (steam vent) |
| Destruction | Snowball fort |
| Projectiles | Snowball fort |
| First person | Snowball fort |
| Isometric or fixed camera | Volcano temple (iso), Lantern Canal (fixed), Marble run (top-down) |
| Split screen and two players | Toy kart race |
| Procedural terrain or track | Glider, Toy kart race (seeded track), Volcano temple (seeded puzzle) |
| Day and night lighting | Lantern Canal (dusk to night), Snowball fort (dawn to morning), Volcano temple (the sky reddens as the eruption nears) |
| Goals | collect, reach, race, build, solve, survive, sort; timing in Sky crane, Volcano temple and Lantern Canal |
| Lumen check types | reachability, collect, race feasibility and resource balance, build height and wind margin, puzzle search and hazard gaps, throw reach and dodge time, scheduling search, and an idle run that must lose |

## 3. The five as games

The first versions showed the engine but had little to play: one room with two blocks, one stack, one race with no decisions. I reworked each into a short game a 7 to 12 year old would want to replay, keeping its hero, setting and engine coverage. Each now has rising pressure, something to read ahead, a risk worth taking, a failure that comes from the player's own choices, and seeds that change the round.

- **Lantern Canal.** Boats come down the canals in five waves of 6 to 10. Pango walks the quay with ← and →, and Space flips the nearest gate, works the lock or raises the lift bridge. A "Next" chip shows the colour of the next boat. Stalls open one by one, then tall boats arrive that need the bridge up, then fast and golden boats. Each boat at its own stall adds to a chain that multiplies its lanterns. A tall boat that hits the bridge or a boat at the wrong stall is a mix-up, and three mix-ups close the market. On touch screens, tapping the left or right third walks and the middle acts.
- **Volcano temple.** Cinder has 2:40 before the eruption. The entry hall teaches one block and one plate. The second hall has two of each and dragon-head fire jets on a timer, and a block in a row shields the cells past it. Outside, a lever starts the raft over the lava, a fire bar turns on the far bank, and the steam vent throws her up to the crystal. Embers off the main path reward exploring. Fire and lava cost a heart and send her back to the last door; three hearts are lost, or the eruption, ends the round.
- **Toy kart race.** Driving unwinds a kart's spring, and a run-down kart slows to under half speed. Golden keys sit off the racing line, so taking one costs a little line for a lot of wind; arrow pads give speed but use some wind; stopping and holding ↓ winds by hand. From lap two glass marbles roll across the track, with one more on the last lap, and a kart that hits one spins out. The rivals don't steer for keys and are a little slower in bends, so a player who manages wind and reads the marbles wins.
- **Sky crane.** Three airships dock one after another, each higher, and each waits only as long as its crates should take at a steady pace. The wind grows with each airship. A crate set down within 16 cm of the centre of the one below is a perfect drop, and three in a row earn a spare crate and six seconds. The next two crates wait on a pallet beside Puff, so the player can plan which way up the stack goes.
- **Snowball fort.** Three sprites need two hits each before the sun is over the ridge. A sprite peeks before it pops up to throw, so a throw has to be timed to arrive while it's up, or the fort in front of it has to be knocked down first. Tilly carries four snowballs and turns her back on the forts to make more at the pile. A golden snowball appears every 18 seconds somewhere on her side of the wall. Each sprite sent home makes the others throw faster, and the last one throws two at a time.

The renderer views were rebuilt to match: the canal has lit stalls, walkers, light strings and water; the temple has carved floors, statues, braziers, falling ash and a sky that reddens toward the eruption; the kart shows a wind gauge and winding key; the crane has gulls, a windsock, wind streaks and a ring that marks each perfect drop; the meadow has falling snow, fort flags, a snowman and rabbits. Repeated props are instanced or merged, so every new game ran at 60 fps in the measurements below.

## 4. Results

**Bots.** The bots ran headless in Node on seeds 1 to 8. W means the bot won, followed by its time in seconds.

| Game | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| runner | W39.4 | W39.4 | W39.4 | W39.4 | W39.4 | W39.4 | W39.4 | W39.4 |
| marble | W32.5 | W32.5 | W32.5 | W32.5 | W32.5 | W32.5 | W32.5 | W32.5 |
| planet | W21.2 | W24.9 | W24.8 | W20.0 | W20.0 | W21.3 | W19.1 | W16.5 |
| glider | W71.6 | W70.9 | W70.5 | W72.1 | W70.0 | W71.6 | W71.5 | W70.9 |
| pond | W39.8 | W36.9 | W42.2 | W43.3 | W36.2 | W40.5 | W38.3 | W41.1 |
| kart | W45.7 | W52.4 | W46.0 | W44.6 | W44.6 | W47.9 | W44.2 | W47.9 |
| crane | W27.7 | W28.7 | W22.2 | W23.2 | W22.6 | W21.0 | W21.7 | W21.2 |
| temple | W41.9 | W43.1 | W46.9 | W43.4 | W46.5 | W54.0 | W45.4 | W42.6 |
| snowball | W50.0 | W46.3 | W59.5 | W34.8 | W29.1 | W47.6 | W26.0 | W37.0 |
| market | W182.9 | W184.5 | W178.8 | W171.9 | W177.0 | W174.0 | W183.3 | W185.5 |

- I also ran the new bots on seeds 1 to 40. Kart, crane, temple and market won all 40, and snowball won 39 (seed 14 runs out of time).
- Doing nothing loses every new game: the kart rivals finish first (46 s on seed 1), the first airship leaves (24 s), the volcano erupts (160 s), the sprites knock Tilly out (6 s) and the market closes after three mix-ups (34 s).
- The original five give byte-identical bot runs before and after all of this work (the same sha1 over every run), and their files are unchanged.
- Every Lumen check passes on seeds 1 to 8.
- I played a full round of each new game through Playwright with keyboard input, steered by the bot's decisions: all five won, with no page errors.
- The kart track generator now draws again from the same seed when its tightest bend is too tight. Before, the check failed on seeds 3 to 8 because spacing the points evenly brought back a sharp bend the smoothing had removed.

**Performance.** Measured in Chrome on this Mac at 1440 by 900, a few seconds into each game. Script time covers the rules and the draw calls, not GPU time.

| Game | fps | Draw calls | Triangles | Script ms per frame |
|---|---|---|---|---|
| runner | 60 | 673 | 69k | 1.8 |
| marble | 60 | 25 | 18k | 0.6 |
| planet | 60 | 135 | 95k | 1.3 |
| glider | 60 | 270 | 283k | 1.8 |
| pond | 60 | 232 | 82k | 1.6 |
| kart | 60 | 430 | 144k | 0.8 |
| crane | 60 | 236 | 164k | 1.6 |
| temple | 60 | 209 | 76k | 0.7 |
| snowball | 60 | 123 | 63k | 1.5 |
| market | 60 | 470 | 167k | 1.4 |

Kart draws the scene twice for split screen, which is most of its 430 calls; each kart's body and wheels are merged per material to keep that down. The canal's stalls are merged the same way and its boats, walkers and props are instanced. Kart and crane dipped to 53 to 57 fps in some single samples during a race, so they are the ones to watch on slower machines.

## 5. Still untested with all ten

- **Rotating rigid bodies.** The rigid mode is axis-aligned boxes: an overhang slides off instead of tipping. Real rotation and stacking of mixed shapes needs a proper solver (Rapier, as the readiness note suggests).
- **Physics we haven't built.** Soft bodies, cloth, fluids and buoyant floating objects other than the hero.
- **Cameras.** No over-the-shoulder camera with collision against walls.
- **Navigation.** No navmesh or pathfinding over 3D terrain. The temple bot uses a grid BFS, the canal bot a search over its job list, and the others steer directly.
- **Families with no 3D demo yet.** Defend (waves and placement), grow and care, story and quiz, board games, and rhythm or music timing.
- **Multiplayer.** Online play, and more than two local players.
- **Touch controls.** Lantern Canal takes taps (left third, middle, right third). The other nine were tested with the keyboard only.
- **Performance on other hardware.** The numbers above are from this Mac. A low-end tablet or Chromebook is untested.
- **Kids building these.** No 3D game here was made through the Wishbox editor or by the AI. These are hand-written games that show what the core can carry.

## 6. Where things are

| What | Where |
|---|---|
| Games | `options/d3-spike/{kart,crane,temple,snowball,market}.js`, registered in `logic.js` |
| Heroes | `options/d3-spike/heroes.js` |
| Renderer | `options/d3-spike/app.js` |
| Game picker | `#games` in `index.html`; the picker has a cover thumbnail for each game |
| Cover recipes | `assets/covers/covers-3d-extra.js` |
| Cover scenes | `assets/covers/scenes3d-extra.js` |
| Render page | `assets/covers/render-3d.html` |
| Render script | `assets/covers/render-3d-extra.mjs` |
| Cover manifest | `assets/covers/covers-3d-extra.json` |
| Cover images | `assets/covers/img/d3-*` |
