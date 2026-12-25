# 2D demo gaps

Which parts of the engine and which Lumen checks the 2D demo games exercise, what they leave
untested, and the set of ten that replaces them. Written 2026-12-22 against
`game-taxonomy.md`, sections 3 and 5 of `build-plan.md` and `mechanics-as-code.md`. The set
lives in `.scratchpad/options/g2-games/`.

> **Superseded in part, 2026-12-24.** Lumen no longer has checkers per goal or family. Goals
> come from the effect graph and facts from providers recognised by block pattern
> (spec/lumen-composed.md sections 5 and 7, build-plan.md D4). The "catch checker" below is now
> the `arrivals` provider, and the parity criterion for these demos is lumen-composed.md section
> 8.1. The gap analysis stands as background.

## 1. The demos as they were

Ten 2D games existed across three scratchpad directions:

- **Y mechanics** (`options/y-mechanics/games.js`): Egg Garden, Storm Kite, Moon Tower, Day and
  Night, Ice Push. Each has a bot and a `lumen()` that says what can be proved.
- **Willow Bend** (`options/z-worlds/willow/games.js`): Hide and seek, Don't touch the puddles,
  Apple catch. Each has a bot but no Lumen check.
- **W product** (`options/w-product/`): Lantern Peaks and Reef Rush, two specs for the shared
  platformer engine (`engine.js`), checked by `lumen.js` (reach graph, planner, bot runs) in a
  worker.

Candy Coast, the made-up catch game on the covers, is the studio's cookie catch template with a
different world, so it counts with Apple catch here.

### Facets

| Demo | Space | Control | Verbs | Physics | Goal | Pressure | Structure | Lumen check |
|---|---|---|---|---|---|---|---|---|
| Egg Garden | top-down | character | move, collect, hide | free2d on tiles | collect, then reach | chasers | one screen | tile BFS with key gates; chase sampled |
| Storm Kite | side | character, one button | fly, dodge, collect | forces | reach | hazards | auto-scrolling level | corridor through timed gaps |
| Moon Tower | single screen | placing | stack | resting contact and tipping | build to a target | none | one screen | sampled rate, 10 runs |
| Day and Night | side | character | jump, collect | plat2d | reach | hazards | level | reach graph with a day or night bit |
| Ice Push | grid | character | push | grid | solve it | none | one screen | exact search over block positions |
| Hide and seek | side | character | search, jump | plat2d (ground only) | find one spot | patroller | level | none |
| Don't touch the puddles | side | character | jump | plat2d | reach | hazards | level | none |
| Apple catch | single screen | character | catch, dodge | plat2d (ground only) | collect a number | timer, hazards | one screen | none |
| Lantern Peaks | side | character | jump, collect | plat2d | reach, gems gate the door | patrollers | level with checkpoints | reach graph, planner, bot runs |
| Reef Rush | side | character | swim, jump, collect | plat2d, low gravity | reach | patrollers | level with checkpoints | reach graph, planner, bot runs |

Every demo is solo. Six of the ten are side-view platformers or ground runners, and five of
those use the same reach check or none at all.

### Engine capabilities

An x means the game uses the capability in play, not only in its bot.

| Capability | Egg | Kite | Tower | Day/Night | Ice | Hide | Puddles | Apples | Lantern | Reef |
|---|---|---|---|---|---|---|---|---|---|---|
| Grid moves | | | | | x | | | | | |
| Platform physics | | | | x | | x | x | x | x | x |
| Top-down free movement | x | | | | | | | | | |
| Forces and wind | | x | | | | | | | | |
| Pushing | | | | | x | | | | | |
| Stacking | | | x | | | | | | | |
| Timers | | | | | | | | x | | |
| Spawners | | | x | | | | | x | | |
| Patrol and chase | x | | | x | | x | | x | x | x |
| Line of sight | | | | | | | | | | |
| Pathfinding (in play) | | | | | | | | | | |
| Inventory and keys | x | | | | | | | | | |
| Switches and doors | x | | | | | | | | x | x |
| Turn-based | | | | | x | | | | | |
| Score and combos | | | | | | | | score only | | |
| Checkpoints | | | | | | | respawn spot | | x | x |
| Day/night or state toggles | | | | x | | | | | | |
| Two players | | | | | | | | | | |
| Procedural levels | | | | | | | | | | |
| Text or story choices | | | | | | | | | | |
| Projectiles | | | | | | | | | | |
| Vehicles | | | | | | | | | | |
| Waves and economy | | | | | | | | | | |
| Audio timing | | | | | | | | | | |

## 2. What was untested

**Capabilities with no demo:** line of sight, pathfinding by an agent in play (Egg Garden's owls
fly straight at you; only its bot searches), combos, two players, procedural levels, text and
story choices, projectiles, vehicle physics, waves, an economy, and anything driven by audio
timing. Timers and spawners appear only in Apple catch, which has no Lumen check.

**Families with no demo:** blast and battle, race, defend, grow and care, story and quiz, music
and rhythm, sports and party, board and cards, and sandbox and toys. That is nine of the
sixteen, the same list as `game-taxonomy.md`.

**Lumen checks with no demo.** Section 2 of the build plan names checkers the demos never
exercise: the catch checker over a seed-fixed schedule (D4; now the `arrivals` provider, lumen-composed.md section 7.2), the null-tape and trivial-game
findings (D10), the generic engine search for turn and choice games (D2), and composite goals
(D4). The taxonomy adds checks for goals no demo has: beat a score, survive a time, reach an
ending, care or grow, and fairness between two players.

**Seeds.** No 2D demo varies with the seed except Apple catch, so "wins on seeds 1 to 8" means
eight identical runs for the rest.

**Duplicates.** Lantern Peaks, Reef Rush, Don't touch the puddles and Hide and seek all test the
platformer reach path that Day and Night already tests with a harder twist. Apple catch is the
only catch game, but its check was never written, and its schedule check is the same kind of
check a rhythm game needs.

## 3. The set of ten

Five Y games stay as they are: each tests a different physics mode and a different Lumen check,
and each already has one. The Willow and W games drop out as duplicates of the platformer
path. Five new games take the freed places, chosen so that each brings a family, a set of
capabilities and a Lumen check that nothing else in the set has.

| Game | Source | Family | Physics | What it adds | Lumen check |
|---|---|---|---|---|---|
| Day and Night | Y, kept | Jump and run | plat2d | platform physics, a state toggle that switches colliders | reach graph with a state bit |
| Storm Kite | Y, kept | Fly and float | forces | wind zones, auto-scrolling, one button | corridor through timed gaps |
| Egg Garden | Y, kept | Sneak and escape | free2d on tiles | chasers that wake, keys and a gate | tile BFS with monotone gates, chase sampled |
| Dune Loop | new | Race | vehicle on free2d, with grip and drift | vehicle physics, drift that charges a boost, a held item (sun jar), slipstream, a risky shortcut on its own surface, moving hazards, one new idea per lap, AI rivals, a ghost of the best lap, a track generated from the seed | track geometry, open sand never pays, the shortcut as a measured trade-off, a winning tape for gold, a steer-only tape that does clearly worse, and a null tape that loses |
| Moon Tower | Y, kept | Build and stack | resting contact and tipping | stacking spawned bodies | sampled rate (no proof) |
| Ice Push | Y, kept | Puzzle | grid | grid moves, pushing, turn-based steps | exact search for a solution |
| Ember Hill | new | Defend | free2d agents on a grid | flow-field pathfinding shaped by placing, three tower kinds with upgrades, line of sight, projectiles, area effects, enemies with different counters (armour, flying, splitting), a boss wave, an economy with a call-early choice | a winning placement tape, a path search after every placement, a null tape that loses, and two weaker tower mixes that lose |
| The Night Library | new | Story and quiz, as a puzzle adventure | none (walking on a floor line) | four connected rooms, inventory with combining, a light and shadow puzzle, a code lock, a book sequence, a map from torn pieces, a helper that changes how a puzzle is solved, a noise limit, a candle timer, four endings | every reachable puzzle state can still win, every ending planned and replayed in time, every clue necessary, and a null tape that loses |
| Rooftop Beat | new | Music and rhythm | none | four lanes, hold notes, chords, call and response from memory, a tempo that rises by section, a performance meter that changes the scene, a spendable score bonus, a chart generated from the seed, audio | playable gaps and holds, replies that match their calls, the exact best score by search, null and mash tapes that lose, and kid-bot runs with timing error |
| Pillow Fight | new | Sports and party, with blast and battle | projectiles with gravity on a court | two players on one device, charged throws, catches and ducks, power-ups, courts with one hazard each, CPU opponents with personalities, rounds and score | a mirrored court, fairness by self-play, a win against every CPU, and a null tape that loses |

Together the ten cover eleven of the sixteen families and ten different Lumen checks. Every
capability in the table in section 1 has at least one game, with the exceptions in section 5.

Two families lose their own game. Catch and dodge goes with Apple catch; its check, the best
count over a seed-fixed schedule, lives on in Rooftop Beat's chart check, which is the same
shape. Explore and find goes with Hide and seek; Egg Garden's egg hunt keeps the search part.
If either family needs a named demo, Apple catch is the one to bring back, with a Lumen check
written for it.

## 4. Results

From `node run.mjs` in `options/g2-games/`, run on 2026-12-23 on this Mac after the five new games were redesigned with real game mechanics: the bot plays each seed from 1 to 8, then Lumen's check runs on the same seed. Times are simulated seconds; the bot and check columns are wall-clock milliseconds per seed in Node.

| Game | Bot wins | Game time | Bot | Lumen check | Claim | Passes | Check |
|---|---|---|---|---|---|---|---|
| Day and Night | 8 of 8 | 20.1 s | 1 ms | reach-plat-state | proved | 8 of 8 | 0 ms |
| Storm Kite | 8 of 8 | 33.0 s | 2 ms | corridor | proved | 8 of 8 | 0 ms |
| Egg Garden | 8 of 8 | 37.3 s | 22 ms | reach-grid | proved | 8 of 8 | 0 ms |
| Dune Loop | 8 of 8 | 35.1 to 40.6 s | 27 ms | race | proved | 8 of 8 | 97 ms |
| Moon Tower | 8 of 8 | 18.7 s | 1 ms | sampled-build | sampled, 10 of 10 | 8 of 8 | 1 ms |
| Ice Push | 8 of 8 | 5.4 s | 1 ms | solve-search | proved | 8 of 8 | 2 ms |
| Ember Hill | 8 of 8 | 194.8 to 243.0 s | 51 ms | survive-waves | proved | 8 of 8 | 87 ms |
| The Night Library | 8 of 8 | 41.3 to 45.7 s | 89 ms | branches | proved | 8 of 8 | 795 ms |
| Rooftop Beat | 8 of 8 | 67.5 s | 3 ms | score-chart | proved | 8 of 8 | 66 ms |
| Pillow Fight | 8 of 8 | 18.6 to 47.3 s | 7 ms | fairness | sampled | 8 of 8 | 193 ms |

The five Y games take no seed, so their eight runs are identical, and they give the same results as before the redesign. The new games each vary something real with the seed: the track, wash and hazards; the pillars, waves and moth lanes; the codes, item spots and the X; the chart and calls; and the CPU opponent and court order.

### The new games

**Dune Loop.** A three-lap top-down kart race against three rivals. Holding Drift while turning charges a boost that fires on release, a sun jar can be held and popped, and riding behind a rival fills a slingshot. Each lap adds one idea: a sandy shortcut with rocks and rolling tumbleweeds on lap 2, a dust devil on lap 3. Finishing behind all three rivals loses; the podium places earn medals, and the best time and a ghost of the best lap are kept per seed. The race check proves the shortcut is a trade-off (slower than the track without a boost, fastest with one), that open sand never pays, that Boo's tape wins gold, that a steer-only tape does clearly worse (bronze on seven seeds, no medal on seed 4) and that the null tape finishes last.

**Ember Hill.** Beetles follow a flow field to the spring, and the player shapes it with stones and three tower kinds: ferns that need line of sight, snow lilies that slow, and geysers that burst over an area. Each beetle has a counter: shells ignore water unless chilled, moths fly a seeded lane over the walls, clumps split into cinders, and Old Cinder is the boss in the last of eight waves. Towers grow to level 3, and the economy pays for clearing a wave, for saving coins and for calling a wave early. Ten hearts run out and the game is lost. The survive-waves check replays Boo's tape, runs a path search after every placement to confirm the path stayed open, confirms the null tape loses in wave 2, and confirms that the same plan loses with ferns only and with ferns where the plan had lilies. Boo ends with 3 to 10 of 10 hearts.

**The Night Library.** A four-room puzzle adventure by candle light. The last page of a storybook is at the X on a map torn into three pieces, each behind a puzzle: a book sequence from a pinned note, a lamp slid until its light shows a lock code, and a piece down a grate that a fishing line (string and magnet combined) or Pip the mouse can fetch. The candle burns down in 240 s, and three wrong guesses wake the librarian. Four endings give up to 3 stars. The branches check searches every reachable puzzle state (10,000 to 21,000 per seed) and finds none stuck, plans each ending on the room layout and replays it in the real game in 38 to 46 s, shows each clue is necessary and that the grate has exactly two ways in, and shows the null tape loses.

**Rooftop Beat.** Four chimney-pot lanes with hold notes and two-pot chords. In Coo's calls a pigeon plays a phrase and the player repeats it from memory for double points. Seven sections add one idea each as the tempo rises from 92 to 120 bpm. A street meter fills on hits and drains on misses and stray presses; it lights windows, brings out neighbours and a washboard player, and losing it all ends the song. Once the meter is high, the player can spend part of it on a street party that doubles points for ten notes. The score-chart check proves the chart is playable (gaps, chords, holds), that every reply matches its call, and the exact best score by searching every party timing, confirmed by a perfect tape; null and mash tapes lose, a tape that misses one note in four still finishes, and 20 kid-bot runs with timing error must finish at least 18 times.

**Pillow Fight.** A charge-and-release throwing game across a net, best of five rounds. A short press lobs; a full charge throws flat but leaves the thrower open. Players duck, step away or catch, and a catch scores and gives a golden throw. Power-ups drop on alternate sides, and courts rotate with one hazard each: wind gusts, bounce clouds, drifting platforms. The seed picks one of three CPU opponents with readable habits (Bramble catches, Zip lobs, Hop jumps), and the CPU sharpens each round. The fairness check proves the court mirrors around the net, samples 40 self-play matches with sides swapped against a 30 to 70 percent band, and checks that Boo beats all three CPUs and that standing still loses.

### What the checks found while the games were built

- **Dune Loop:** diagonal cuts across open sand were 5 to 21 percent faster than the track until sand was slowed. The slingshot let the steer-only tape win gold with 16 to 20 slingshots a race, so it now fills more slowly and has a cooldown. The first shortcuts cut straight across the infield with right-angle turns; the finder now needs gentle entry and exit angles.
- **Ember Hill:** two pillars on a diagonal could seal a corridor once walls went up, so the map generator now rejects them. The first version took 368 to 421 s; fewer, shorter waves bring it to about 3 to 4 minutes. Replacing geysers with ferns still wins on 6 of 8 seeds, because a lily next to a fern is a second answer to shells by design, so the check does not require that variant to lose.
- **The Night Library:** the state search now covers guesses as well as correct moves; about 2,000 states per seed wake the librarian, and none is a dead end. The check costs about 0.8 s per seed, so the gallery pauses briefly when it opens this game.
- **Rooftop Beat:** with the party cheap, the score search started one every 12 notes, so there was nothing to decide. It now needs more meter, costs more and lasts 10 notes, and the search spaces parties out.
- **Pillow Fight:** rough kid-level policies over 24 seeds won 6 to 22 times depending on the opponent, so every CPU is beatable; Zip is the easiest.

## 5. Still untested

- **Grow and care**, **board and cards** and **sandbox and toys** have no game. Grow and care is
  the most important of the three, since it needs time across sessions and saving, which no
  demo touches.
- **Line of sight against the player.** Ember Hill's ferns need a clear line to fire, but nothing
  sees the hero. A stealth game with vision cones would test the same query from the other side.
- **Patrol by period on a grid** (D7) and the timed safety check that goes with it.
- **Composite goals**, such as a race with a puzzle gate, and a check that chains sub-goals.
- **Mechanic modules.** Every game here is written directly in JavaScript. None is expressed as
  a module against the generated engine API, so the admission path (type check, probes, fuel)
  isn't exercised.
- **Look checks** (contrast, colour blindness) run on none of the new games.
- **Online play**, soft bodies, fluids and side-view vehicles remain out of scope for the pilot.
