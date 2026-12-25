# The product, end to end

Written 2026-12-20. This note describes a short walk-through of the whole product, from the home page to a game that's ready to share. It's there so we can see and feel the experience before building it. The page is `.scratchpad/options/w-product/index.html` (direction W in the explorer, at `?d=w`). It builds on the talk-to-make direction ([talk-to-make.md](talk-to-make.md)) and the two starter games ([qa-starter-games.md](qa-starter-games.md)).

> **Superseded in part (2026-12-24).** The demo shows the template-era flow: a builder that can make two games, Boo and Lumen speaking, and cards for a platformer. The product now builds any game from blocks (engine-flexibility.md), a new game arrives in two versions (releases-and-turns.md section 3), the cards are block-backed widgets (ui-and-brand.md section 3), and the app is Wishbox-branded with the builder and playtester names in ui-and-brand.md section 6. The page stays as a feel-test of pacing, not a spec.

## What you can do with it

- **Watch a demo.** The button at the top right plays a scripted kid making Lantern Peaks, in about two minutes. Tapping either idea under the prompt plays that game's script instead. Reef Rush takes about 70 seconds.
- **Walk it yourself.** Type or say your own idea and press Enter. The same script runs, but it waits for you at each of the kid's turns. You tap the suggested line (or the microphone) to "say" it, tap one of Lumen's fixes yourself, and play the game with the keyboard. In this demo the builder can only make the two games. If your idea doesn't match either, Boo says so and builds the closer one.
- **Carry on after the script.** When it ends, a few things work by voice or typing: "let me play", "make it night", "jump higher" and "undo". Anything else gets an honest "I only understand a few things here".

The demo controls sit in a dark bar at the bottom, outside the product: pause, skip to the next step, and start again. `?demo=lantern-peaks` or `?demo=reef-rush` in the URL starts a demo straight away.

## What's real and what's scripted

Only the kid's words are scripted. Everything else is computed while you watch:

- the engine builds and runs the game;
- Lumen's review runs in a Web Worker, and its findings, fixes and numbers come from that review;
- Lumen's bot plays the level live on the stage, and the trace on its map is that run;
- a fix is the list of ops Lumen returned, applied to the spec as a new version;
- undo restores an earlier version.

There are three exceptions:

- **Boo's answers are written ahead.** In the product, Boo's model decides what to change and what to say. Here the script makes those choices, and the words-to-changes step after the script is a short list of phrases.
- **Lumen's first run is steered.** When the door can't be reached, the bot has no route to follow and would stand still at the start. For the live run on the stage, the demo points it at the last ledge it can reach, then has it try the jump it can't make. The finding on the card comes from the real review.
- **"Demo hands" play the game.** During the demo, the play step uses Lumen's bot for about 15 seconds, and a note on the stage says so. Pressing an arrow key hands control to you.

## The two scenes

**Home.** One question, "What game shall we make?", over Lantern Peaks being played live behind it. A large prompt box with a microphone and a send button sits in the middle, with two idea chips below it. While the box is empty, ideas type themselves into it as placeholder text. When the demo "speaks", a waveform shows and the words appear in the box as they're heard.

**Builder.** The home page blurs away. The sentence the kid said flies from the prompt box into the chat as their first bubble.

- **The game.** It sits in the middle and takes all the space the window allows at 16:9. A blurred, live copy of it fills the room around it.
- **The chat.** Boo's chat is a 420 px column on the right. It has the conversation, a row of suggested lines when it's your turn, and a text field with a microphone.
- **The top bar.** It holds the title, the version number, Lumen's status, Share and Play.
- **Play mode.** Play slides the chat away so the game gets nearly the whole window, with Stop and Esc to come back.

On a phone, the game sits across the top and the chat fills the rest.

## Cards in the chat

Boo and Lumen answer with short lines, and anything with substance comes as a card under the line. Each card is drawn from the game itself, so it always matches what's on the stage.

| Card | Who | What it shows | Drawn from |
|---|---|---|---|
| Plan | Boo | Title, one-line pitch, the three parts of the level, how to win, hearts, treasures | the game's zones and rules |
| Your hero | Boo | The hero large, speed, jump height and hearts as meters, three other heroes to tap | the world's character parts, the spec's numbers, the engine's jump calculation |
| Your world | Boo | A small scene of the world, and its colours with names | the world |
| Level map | Boo | The whole level squeezed into a strip: parts, ledges, treasures, checkpoints, foes and how far they patrol, the door | the spec |
| Lumen played vN | Lumen | Stuck, Played it or Note; a still of the problem with the ledge marked; Lumen's explanation; seconds, hearts lost and treasures; the map with Lumen's path; fix buttons | Lumen's review and the live run |
| Version N | Boo | What changed, before and after stills, the numbers that moved, Undo | the fix's ops and the spec before it |
| Foes | Boo | The foe large, how many and how fast, and where they are on the map | the world and the spec |
| Rules | Boo | Win, how many treasures open the door, how you lose | the spec's rules |
| Your run | Boo | Seconds, treasures and hearts lost, and your path on the map | the run that just ended |
| Share | Boo | A poster of the game, Lumen's checks, and "Ask a grown-up to share" | a still of the game and the review |

Sharing waits for a grown-up's yes, and the demo doesn't make a link.

## The Lantern Peaks script

| # | Step | What the kid says | What happens |
|---|---|---|---|
| 1 | Say the idea | "I want a snow cat who climbs lantern mountains and collects gems" | The words appear in the home prompt, then the page turns into the builder |
| 2 | Boo plans and builds | | Plan card. Sky, land, ledges, gems, lanterns and door build in, and the camera sweeps the 5,600 px level and back |
| 3 | Meet the hero | | The snow cat pops in. Hero card with two alternatives |
| 4 | The world and the map | | World card and level map |
| 5 | Lumen plays it | | Lumen plays at 2.5× speed, reaches the Summit and falls trying the high jump. Card: "I couldn't reach the door", 130 px against 112 px, two fixes |
| 6 | Pick a fix | "Move that ledge down" | The fix button is tapped. Version 2 card shows before and after, 130 px to 110 px |
| 7 | Lumen checks again | | Lumen plays the whole level at 3× speed and wins: 23.6 s, no hearts lost, 16 of 24 gems |
| 8 | Add snowmen | "Add some grumpy snowmen that slide around" | Seven snowmen pop in along a camera sweep. Foes card |
| 9 | Gems open the door | "The door should only open when you have 18 gems" | Rules card. Lumen's review: it reached the door with 18 gems |
| 10 | Play it | "Let me play!" | The chat steps aside. Demo hands play for 15 seconds, then a run card |
| 11 | Share it | | Share card |

Reef Rush runs a shorter version of the same script: build with crabs, hero and world, map, Lumen's live run (a pass), "make the crabs faster", play and share. Lumen's line after the faster crabs says what the QA run found: it can see where every crab will be, so the game may feel harder for a kid than it did for Lumen.

## Decisions this makes visible

- **The game is always the biggest thing, and the chat is a column beside it.** Cards give the chat room for pictures and numbers without panels on the stage. The cost is width: at 1440 × 900 the stage is about 965 px wide while building.
- **Lumen speaks for itself.** In V, Boo passed Lumen's findings on. Here Lumen has its own messages and its own status in the top bar, so it's clear who played the game and who changes it.
- **Versions are visible from the start.** Every change is a numbered version with a card and Undo, which is how Wishbox stores games anyway.
- **Sharing goes through a grown-up.** The share card shows Lumen's checks and asks for a grown-up's yes, so the safety rules are part of the experience.

## Limits

- Only two games, both platformers. The catch game and the other genres aren't in this walk-through.
- Speech recognition works where the browser has it (Chrome and Safari). Boo's and Lumen's voices use the browser's built-in voices, and the speaker button in the chat header turns them off.
- On phones the chat shares the screen with the game, and the cards are long. A phone version would need shorter cards or a sheet that pulls up over the game.
- I tested it in headless Chrome at 1440 × 900 and 390 × 844, in three ways: the demo for both games, the walk-through with your own words (including the gravity fix and playing with the keyboard), and the turns after the script. None of these runs raised page errors. Speech wasn't tested headless.

## Open questions

- Should the home page show games other kids made, or keep only the question?
- How much should Lumen say out loud? Its cards carry the detail, so its spoken line could be one short sentence.
- When Lumen offers two fixes, should Boo pick the local one and mention the other, rather than asking?
- Where does the version history live once a game has twenty versions: in the chat only, or also on a timeline under the stage?
