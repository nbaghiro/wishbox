# Game taxonomy for Wishbox

How to classify the games kids will make, so that the builder, the engine, Lumen and the browse
shelves all agree on what a game is. Written 2026-12-22, after the Y, Z and Z2 demos, and
updated 2026-12-24 for Naib's decisions of that day (engine-flexibility.md section 13,
build-plan.md D20 to D26):

- every family is in scope, built from eleven generic blocks with no genre-specific fields;
- 2D and 3D are one platform, and dimension follows from the space, physics modes and camera
  a game uses;
- multiplayer is online, with friends a grown-up has approved, and never with strangers; two
  players on one device isn't planned for now, though it may come with a console release.

Families and facets stay what they were: words for shelves, starter ideas, intent and eval
coverage. They are never fields in the recipe. Choices this page makes that need Naib are
marked **Proposed (pending Naib)** and listed at the end.

## 1. What the existing taxonomies do

I went through the main public ones:

- **Wikipedia's list of video game genres** has 12 top-level groups (action, action-adventure,
  adventure, puzzle, role-playing, simulation, strategy, sports, MMO, other, by purpose,
  sandbox) and roughly 70 subgenres underneath them.
- **Roblox** has 17 genres and about 45 subgenres. It reworked them in 2024 to describe an
  experience's core loop rather than its theme, which is why horror isn't a genre there: it
  runs across survival, action and adventure.
- **itch.io** has 18 fixed genres plus about 170 free-form tags that can be stacked.
- **BoardGameGeek** keeps two separate lists: categories (what the game is about) and
  mechanics (how it plays, such as hand management or set collection).
- **Game research** points the same way. The Game Ontology Project (Zagal, Mateas and
  others) describes games by their interface, rules, goals, entities and the verbs players
  can perform, and Debus' work uses a faceted classification of game elements.
- **Scratch** has no official game types. Kids mostly make platformers, mazes, clickers,
  dodging and collecting games, space shooters, endless runners and copies of Flappy Bird
  and Geometry Dash. That comes from forums and teaching blogs, not usage data.

Three things carry over. Genre names mix up how a game plays with what it's about. A single
genre tree can't hold mashups, and kids ask for mashups all the time ("a racing game where
you solve puzzles"). And the more careful systems (Roblox's core loop, BGG's split, the
research ontologies) all separate the loop from the theme and describe games along several
independent facets.

## 2. The proposal: facets underneath, families on top

A Wishbox game is described by **facets**: a handful of independent choices that together
say how it plays. The world (see `worlds.md`, the world packs in `spec/world-packs.md`, and
direction Z) is the theme and is kept apart from the facets entirely, so a puppy world can
hold a race, a puzzle and a catch game.

**Families** are the kid-facing names on top: shelves, starter ideas, the words the builder
uses. A family is a common bundle of facet values, not a separate concept, so a game can sit
in two families and a mashup needs no new category.

### The facets

| Facet | Values | Decides |
|---|---|---|
| **Space** | side view, top-down, grid or board, single screen, lanes, rooms, menu or text, and 3D spaces (heightfields, rooms with depth, a planet) | the space kind, the camera, the level generator |
| **Control** | a character, a cursor or tap, placing things, choosing options, playing lanes, steering, aiming, nothing (a toy you watch) | the control scheme, what the kid's hand does |
| **Verbs** (one to three) | move, jump, fly, swim, collect, catch, dodge, throw or shoot, push, hide, search, build or stack, place, match or sort, slide, race, care, grow, trade, choose, answer, tap in time, draw | which behaviours, events and actions the recipe uses |
| **Physics** | none (grid steps), platformer, top-down free movement, forces (flight, swimming, rolling), vehicles, riding paths, projectiles, rigid stacking and rope, 3D characters; general rigid bodies (Rapier) later; soft bodies and fluids not planned | each thing's physics mode |
| **Goal** | reach a place, collect a number, survive a time, beat a score, defeat a boss, solve it, build to a target, care until something grows, reach an ending, none (sandbox) | the win and lose rules, and what Lumen can claim |
| **Pressure** | none, a timer, chasers, hazards, opponents, a draining resource | difficulty, and what Lumen's bot must handle |
| **Structure** | one screen, levels, an open map, endless or generated, rounds, waves, idle progress | schedules, graphs, saving, progression |
| **Players** | solo; online with approved friends, together, against each other or in teams; beat a friend's ghost run | seats, the outcome model, per-seat views |

Dimension isn't a facet. A side-view platformer and its 3D version have the same facets except
the space and physics values, and a kid can ask for one to become the other (engine-flexibility.md
section 10). The 3D values above sit in the same lists as the 2D ones for that reason.

Two players on one device isn't a value of the players facet for now (decided). The blocks
don't rule it out: a split-screen View layout needs nothing extra from the kernel
(kernel-contracts.md section 5.3), so it can come back with a console release.

### How facets map to blocks

Every facet value maps to blocks and registry atoms, or to the missing list. This is the check
build-plan.md lang#37 asks for, and the eval coverage grid is generated from the same mapping.

| Facet | Where it lives in the recipe |
|---|---|
| Space | `spaces` (kind, generator or world pack) and the camera in `view` |
| Control | `controls` (scheme, and `player: "each"` or a seat) |
| Verbs | behaviour atoms on things and states, events, and the actions in rules |
| Physics | `body.mode` on each thing (kernel-contracts.md section 2.1) |
| Goal | rules that can claim `win` or `lose` (rules.md section 3.1); a rule that claims only `end` closes the round and doesn't make a goal game, so a timed toy with no `win` or `lose` is a sandbox and sets `meta.goal: "none"` (rules.md section 11) |
| Pressure | `states` on chasers and opponents, `spawners`, `schedules`, stats with `perSecond` |
| Structure | `schedules` (waves, charts, turns), `graphs` (rooms, levels, endings), the outcome model (rounds) |
| Players | the `players` section: seats, teams and the outcome (things-and-players.md section 5) |

"Defeat a boss", for example, is a stat on the boss with a `stat-zero` rule that claims `win`.

### What Lumen can claim for each goal

Goals are rules, so Lumen doesn't pick a checker by goal name. It builds the effect graph from
the rules and derives goals, sub-goals and traps from it, and fact providers matched by the
shape of the blocks add what a family needs ([spec/lumen-composed.md](spec/lumen-composed.md)
sections 5 and 7). The table says what that gives for a game of each kind, as a guide for
evals and for setting expectations, not as a list of checkers.

| Goal | What Lumen checks | Providers that usually match |
|---|---|---|
| Reach a place | a path exists and the bot can traverse it | the generic search; `course` for laps and checkpoints |
| Collect a number | enough items are reachable before any limit runs out, and nothing can trap the supply | `supply`, `arrivals`, `deadline` |
| Survive a time | the bot survives across sampled seeds; failure rate within a band | `deadline`, `pursuit` |
| Beat a score | the target score is reachable at a reasonable skill level | `beat-chart` for charts; otherwise sampled |
| Defeat a boss | the boss's health can reach zero within the limits | `rate-budget`, `wave-plan`; otherwise sampled |
| Solve it | a solution exists, with its length as difficulty | `state-search` |
| Build to a target | the target is reachable with the parts given | sampled, since rigid stacking is a chaotic mode |
| Care or grow | the loop pays out within a set number of sessions | `rate-budget` |
| Reach an ending | every branch ends and no choice leads to a dead end | `graph-ends` |
| None | nothing to finish; look and performance checks only, and no goal checks | none (build-plan.md O19) |

With several seats, Lumen also checks finishability per seat and fairness across swapped seats
(lumen-composed.md section 9).

### The families

Sixteen families cover what the public taxonomies list and what kids make, once the adult
and unsuitable genres are removed (section 4). Every family is in scope (decided).

| Family | Typical facets | Public names it covers | Demos so far |
|---|---|---|---|
| Jump and run | side view, character, jump, platformer, reach a place | platformer, obby, runner, Geometry Dash and Flappy-style games | Lantern Peaks, night and day, puddles; Day and Night |
| Explore and find | top-down or side, search and collect, open map | adventure, scavenger hunt, hidden object, metroidvania-lite | hide and seek; Volcano Temple |
| Sneak and escape | top-down, hide and dodge, chasers | stealth, escape, 1 vs all, chase | egg rescue; Egg Garden |
| Catch and dodge | single screen, catch and dodge, survive or score | arcade, catcher, dodger, endless | apple catch |
| Fly and float | side view, fly, forces | flight, Flappy-style, glider | kite; Storm Kite |
| Blast and battle | any space, throw or shoot, opponents | shoot 'em up, arena, beat 'em up, fighting | Snowball Fort |
| Race | top-down or side, vehicle physics, race, opponents or a timer | racing, kart, time trial | Dune Loop, Toy Kart Race |
| Build and stack | single screen, place and stack, rigid bodies, build to a target | physics stacking, construction toys | tower; Moon Tower, Sky Crane |
| Puzzle | grid, push, slide, match, solve | sokoban, sliding blocks, match three, logic, physics puzzles | ice slide; Ice Push, Volcano Temple, Lantern Canal |
| Defend | top-down, place, opponents in waves, survive | tower defense | Ember Hill |
| Grow and care | menu or top-down, care, grow, trade, idle | pet care, garden, tycoon, idle and incremental | none yet |
| Story and quiz | menu or text, choose and answer, reach an ending | interactive fiction, visual novel, quiz, trivia | The Night Library |
| Music and rhythm | single screen, lanes, tap in time, score | rhythm | Rooftop Beat |
| Sports and party | single screen, two or more players, rounds, score | sports, minigames, childhood games | Pillow Fight |
| Board and cards | grid or board, turns, place and match | board game, card game, auto battler-lite | none yet |
| Sandbox and toys | any, no goal, draw, build | sandbox, physics sim, colouring, dress-up | none yet |

The demo column lists the eight earlier demos first and then the twenty demos in
engine-flexibility.md section 3, after the semicolon. The twenty cover twelve of the sixteen
families, plus five short 3D courses (Runner, Marble, Planet, Glider, Pond); with the earlier
set, catch and dodge is covered too. Grow and care, board and cards, and sandbox have no demo
yet.

## 3. How each part of the system uses it

- **The builder** turns a kid's sentence into facet values first, then writes the recipe
  (engine-flexibility.md section 7.1). "A race where you solve puzzles to open the gates"
  becomes race plus puzzle: vehicle physics, a reach-a-place rule, and gate rules that wait
  for a puzzle node in a Graph. No genre has to exist for it.
- **The engine** never sees a facet or a family. Facet values map to blocks and atoms (the
  table in section 2), and a value the engine can't supply yet goes on the missing list
  instead of failing silently.
- **The model's prompt** carries the golden games and presets with their facets in the cached
  prefix of the version 1 `new-game` intent call (releases-and-turns.md section 3.1), in the
  `new-game` slice of the index (model-language.md section 2). Presets and golden games are the examples
  the model looks up for each family; presets are bundles of blocks, never schema.
- **Lumen** reads the rules, not the facets (section 2). Families matter to Lumen only as the
  waves it opens in: a family's presets join the allowlist when its providers pass
  (build-plan.md O7).
- **Kids** see families as shelves and starter ideas, and never see the facet names.
- **Evals** use the facet table as a coverage grid: every family and every physics and goal
  value needs kid prompts and golden games, and the gaps show where to build next. The open
  prompt set in the blocks spike spans the grid, including two-player, 3D and "not yet"
  requests (releases-and-turns.md section 7).

## 4. What I'd leave out

Some public genres don't belong in a game maker for children, and some need a decision:

- **Out:** casino and gambling, loot boxes and gacha, shopping, battle royale, any online play
  with strangers, and gore or graphic horror. Blocks could build some of these (a rule that
  pays out on chance behind an input is a slot machine), so the safety lints over rules,
  spawners and modules reject them (rules.md section 10).
- **Kept but reframed:** fighting and shooting stay as cartoon play (bubbles, snowballs,
  water balloons, bonks). Spooky stays as a mood within any family, at a level parents can
  set.
- **In scope now, which earlier versions of this page had as later:** 3D, as part of the one
  platform, and online play with friends a grown-up has approved, by invitation, with preset
  reactions and no free text chat ([spec/live-play.md](spec/live-play.md)). Online play
  starts with ghost runs, which need no live connection, and live rooms follow (live-play.md
  section 2).
- **Not for now:** two players on one device. It may return with a console release.
- **Later, outside the sixteen families:** large open-world RPGs and 4X or real-time
  strategy. Small versions can be built from stats, slots and schedules today; large open
  worlds and many units at once may need kernel work that hasn't been scoped, so requests for
  them go on the missing list.

Where the line sits on fighting and spooky content is a decision for Naib, ideally with input
from parents in the first family tests.

## 5. Build order this suggests

Every family is in scope, so the question is the order they open in. Families open in waves
of three or four, each gated on its Lumen providers and its acceptance script
(ui-and-brand.md section 4.2). The waves are build-plan.md section 5.3.3 (O24, **Proposed
(pending Naib)**), which this section follows; an earlier draft here put fly and float in wave 1
and explore and find in wave 2, and the R0 cut to the 2D modes and `char3d` reversed that.

1. **Wave 1, in R0 (G3):** jump and run, explore and find, catch and dodge, sneak and escape.
   Modes `none`, `path`, `grid`, `plat2d`, `free2d` and `char3d`; bot actions for `character`,
   `choose` and `lanes`; the `supply`, `arrivals`, `pursuit`, `deadline` and `state-search`
   providers.
2. **Wave 2, first in M4:** puzzle, story and quiz, board and cards. No new mode; the `place`,
   `code` and `bag` bot actions and the `graph-ends` provider.
3. **Wave 3:** fly and float, race, build and stack, blast and battle. `forces`, `vehicle`,
   `ballistic`, the in-house `rigid` and `rope` (SIM-10, SIM-11); `steer` and `aim`; `course`
   and `rate-budget`. Stacking games are Sampled, as lumen-composed.md section 6 says.
4. **Wave 4:** defend, music and rhythm, grow and care. `wave-plan`, `keep-open` and
   `beat-chart`.
5. **Wave 5, before G4:** sports and party, sandbox and toys. `symmetry` with multi-seat review
   (LUM-13), and `NoGoal` for sandbox games. This wave is smaller because both families need
   checks the others don't: per-seat fairness for one, and no goal checks at all for the other.

Sports and party opens with CPU seats and ghost runs, which need no live layer, and gains live
play with friends when LIV-3 to LIV-5 pass in R1, after G4 (build-plan.md O27, live-play.md
section 2). The seat model itself is in the ABI from Phase 0 (kernel-contracts.md section 4),
so no family waits on it.

The next demos I'd make are one game for each family that has none: grow and care, board and
cards, and sandbox, since each exercises a different part of the blocks (stats over sessions,
turns on a board, and a game with no goal).

## 6. Open decisions

**Proposed (pending Naib):**

1. The wave order in section 5, as an input to the H12 re-baseline.
2. Sports and party opens with CPU seats and ghost runs, before live play (section 5).

**Still Naib's, carried over:**

3. Where the line sits on fighting and spooky content (section 4).
4. Whether presets are visible to kids as starting points ("start from a tower game") or only
   to the model (engine-flexibility.md section 13, still open item 2). Families as shelves
   work either way.

**Owned elsewhere, used here:** sandbox games declare `meta.goal: "none"` (rules.md section 11,
build-plan.md O19), and the friendship and live-play defaults in live-play.md section 11.

## Sources

- [Wikipedia, List of video game genres](https://en.wikipedia.org/wiki/List_of_video_game_genres)
- [Roblox Creator Hub, Experience genres](https://create.roblox.com/docs/production/publishing/experience-genres)
  and [the 2024 genre update](https://devforum.roblox.com/t/introducing-improved-genres-and-new-subgenres/3173148)
- [itch.io directory](https://itch.io/directory) and [tags](https://itch.io/tags)
- [BoardGameGeek, categories](https://boardgamegeek.com/wiki/page/category) and
  [an ontology built from its mechanics](https://ludes.cos.ufrj.br/wp-content/uploads/2017/11/Game_Mechanics_Ontology.pdf)
- [Zagal et al., Towards an Ontological Language for Game Analysis (DiGRA 2005)](https://www.eng.utah.edu/~zagal/Papers/OntologyDIGRA2005.pdf)
- [Data-Driven Classifications of Video Game Vocabulary (arXiv 2303.07179)](https://arxiv.org/pdf/2303.07179)
- Scratch game types: [Scratch forum](https://scratch.mit.edu/discuss/topic/850734/?page=1),
  [Codingal](https://www.codingal.com/coding-for-kids/blog/popular-scratch-game-ideas-for-kids-with-basics/)
