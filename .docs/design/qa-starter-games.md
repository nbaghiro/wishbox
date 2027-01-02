# Starter games and the first QA run

Written 2026-12-20. Two long games now run on the prototype engine, Lantern Peaks and Reef Rush. They're bigger than anything the templates make, so they double as the engine's and Lumen's first real QA run. This note covers the games, how to run the QA, what it found, and what I changed in `engine.js` and `lumen.js` because of it.

The games live in `.scratchpad/games/games.js`. The QA script is `.scratchpad/games/qa.cjs`, and its last output is `.scratchpad/games/qa-report.md`. Run it from `.scratchpad` with `node games/qa.cjs`. It takes about ten seconds on this Mac.

## The two games

**Lantern Peaks.** A snow cat climbs a mountain at dusk. It's 5,600 px long (about seven screens) and has three parts: the Foothills (ground with pits and a few ledges), the Lantern caves (floating ledges over a long drop) and the Summit (a climb to the door). It has 22 platforms, 24 gems, two lantern checkpoints and seven snowmen. Three of the snowmen patrol ledges, not the ground. The door opens with 18 gems. There's also a draft version where the fifth Summit ledge is 130 px up, 18 px more than the cat can jump. The demo builds that version first so Lumen has something real to find.

**Reef Rush.** A fish swims through a reef in low gravity (1,100 against 1,800), so jumps are floatier and gaps are wider. It's 4,200 px long with three parts (the Shallows, the Kelp towers and the Wreck), 16 platforms, 20 gold coins, two buoy checkpoints and five crabs. One crab patrols the ship's mast above another on the deck.

Each game is a normal `wishbox/0.1` spec plus a world in the format from `options/u-stage/world.js`, so any studio direction can load them.

## What the QA run does

For each game, and for each version the demo produces, the script:

- builds the reach graph and counts reachable platforms and collectable treasures;
- runs Lumen's full review and prints every check;
- plays the level with Lumen's bot on five seeds, recording the result, hearts lost, treasures, checkpoints, how far the hero got and steps per second;
- checks an invariant every step: falling or standing, the hero's feet never end inside a platform;
- plays seed 3 twice and compares the traces;
- measures raw step speed with a fixed input and no bot.

## What it found

1. **Lumen's bot never loses a heart, so its difficulty check can't see foes.** A foe's position is a pure function of time, and the bot plans its jumps against exactly where each foe will be. Adding seven snowmen to Lantern Peaks, or making every crab in Reef Rush 40 faster, doesn't change its result: 23.6 s and no hearts lost either way. Lumen needs a second bot that reacts late and misjudges a little, the way a kid does, before "too hard" means anything for foes.

2. **The seed doesn't change a platformer run.** The bot and the physics don't use the random source (only the particles do), so the five seeds give five identical runs. Lumen's difficulty judgement rests on a single run. The same fix applies here: a kid-like bot with seeded reaction times.

3. **The bot heads straight for the door and only picks up treasures on its way.** When the door needs more treasures than that, the bot stands at the door until its ten-second stuck timer ends, and Lumen used to report "Lumen got stuck", which was wrong. Lumen now reports it as a note: "The door wants 18 of 24 gems. Lumen reached the door with 12 picked up on the way", with a "Need 12 instead" fix. A bot that plans routes through treasures is still to do.

4. **Two valid fixes lead to different results later.** Lumen offers two fixes for the draft's high ledge: lower the gravity to 1,500, or move the ledge down 20 px. Both make the level finishable. With the ledge fix, the bot later collects 18 gems on its way and passes the 18-gem door. With the gravity fix it collects 12 and stops at the door. I haven't traced which gems it skips. Fixes are checked against the level as it is now, not against the changes a kid makes next.

5. **Lumen offers the global fix first.** For one high ledge, its first suggestion is to change gravity for the whole game. For a kid, the local fix (move that ledge) is usually the better first offer, because it doesn't change how every other jump feels.

6. **Long levels need more time.** Lumen gave every platformer playtest 60 seconds. That's enough for these two games (the bot finishes in 21 to 24 s), but a level twice as long, or a more careful bot, would time out and be reported as stuck. The playtest now gets four times the time it takes to run the level's width, and never less than a minute.

7. **There were no checkpoints.** The engine kept a respawn point but never moved it, so a fall in the Summit sent the hero back to the start of a 5,600 px level. I added a `checkpoint` entity (details below). The bot passes both checkpoints in every run.

8. **Lumen's wording assumes the template.** It says "stars" for any treasure and "your ghost" for any hero ("All 24 stars can be collected"), and placed problems only as near the start, in the middle or near the door. The demo replaces the words. Lumen now names the part of the level when the spec has zones ("in the Summit"). The review should take the treasure and hero names from the spec too.

9. **The look check still uses the engine's built-in themes, not the world's sky.** This was already known from the worlds work. The demo uses `Worlds.checks` instead. It caught the first Reef Rush palette: red crabs on teal water scored below the contrast threshold, so the crabs are now coral pink and the fish yellow.

10. **Heroes pass up through ledges.** For 3 frames in Reef Rush, the hero is inside a ledge while jumping up through it from below. That's how one-way platforms work, so the invariant now ignores rising frames. It should stay an explicit rule when the engine moves to Rust.

## Speed and determinism

All of these numbers are from Node 24 on this Mac.

- **Determinism.** The same spec, seed and inputs gave identical traces in every case.
- **Raw stepping.** 340,000 to 530,000 steps a second, which is 5,600 to 8,800 times real time at 60 Hz.
- **Stepping with the bot.** 6,000 to 11,000 steps a second. The bot simulates candidate jumps before each move, and that planning costs far more than the physics.
- **Lumen's review.** 0.2 to 0.4 s when the level passes. On a blocked level it takes 1.3 s, because the fix search rebuilds the reach graph for every candidate gravity, ledge height and jump strength. That's long enough to freeze a page, so the demo runs the review in a Web Worker (`options/w-product/lumen-worker.js`).

## What I changed in the engine and Lumen

Both changes are backward compatible: a spec without checkpoints or zones behaves exactly as before, and every level shorter than about 3,300 px still gets 60 seconds.

**`engine.js`**

- **Checkpoints.** A new entity kind, `checkpoint`. It turns on when the hero stands on its platform at or past it, and after that, losing a heart respawns the hero there. It raises a `checkpoint` event. Skins can draw it with a new `checkpoint(ctx, x, y, on, env)` hook. There's a plain default flag, and the demo draws a lantern.
- **New exports.** `checkpointsOf(spec)`, and `simulate` now returns `needStars: true` when the run reached the door without enough treasures.

**`lumen.js`**

- **Zone names.** `where()` uses the spec's `zones` when it has them.
- **Longer playtests.** Platformer runs get `max(60, width / speed × 4)` seconds.
- **The treasure gate.** A run that stops at the door short of treasures becomes the "explore" note described in finding 3, with its fix.

## Next for QA

- A kid-like bot: reaction delay, small timing errors, seeded, and several runs per review. This fixes findings 1 and 2.
- A treasure-seeking route for the bot, for games with a treasure gate.
- Offer the local fix first, and re-check the fix the kid picks against the next change they make.
- Take Lumen's nouns from the spec.
- Move `qa.cjs` into CI once the Rust core exists, and run it against both engines so their traces can be compared step by step.
