# Wishbox art brief: the cast's game-making roles

Written 2026-12-15. The Wishbox art set lives in `/Users/naib/Documents/code/art-gallery/ghosties/` (8 main characters in three finishes: soft toy, watercolour and print, with cutouts in `cutout/`). The scratchpad uses copies of these images in `.scratchpad/img/`. No images were generated for this phase.

The current poses were drawn for an office-teammates product, so each ghost holds an office prop. For Wishbox, each ghost takes a job in making a game. Some current props already fit; others need a new pose.

## Roles

| Ghost | Colour | Role | What they do in the product | Current pose | Fits as is? |
|---|---|---|---|---|---|
| Boo | Butter yellow | Builder | Turns an idea into a game and makes each change the kid asks for. The main voice in the studio. | Holding a coffee mug | Usable, but the mug says "office". Needs a builder pose. |
| Wisp | Mint green | Storyteller | Writes titles, the intro line, dialogue and quiz text; checks words are kind. | Glasses, pencil and notepad | Yes. The notepad reads as "writing a story". |
| Mallow | Sky blue | Helper | Answers questions, suggests what to try next, explains Lumen's notes. | Headset, waving | Yes. The wave and headset read as "here to help". |
| Peaches | Peach | Artist | Picks and recolours art; later draws sprites. | Holding a chart with a rising arrow | No. Needs a paintbrush or palette pose. |
| Fern | Leaf green, with a sprout | Level designer | Lays out platforms, paths and stars so the level can be finished. | Magnifying glass | Partly. The magnifier works for "inspecting a level" but a layout pose would be clearer. |
| Lumen | Lavender | Playtester | Plays every version, finds what's broken and suggests a fix. | Holding a lantern | Yes. The lantern reads as "looking for bugs in the dark". |
| Pages | Rose pink | Rule keeper | Checks there's a way to win and lose, and that the rules agree. | Stack of books | Yes. Books read as "the rule book". |
| Penny | Cream | Scorekeeper | Tunes points, timers and hearts so the game is fair. | Coin and a long receipt | Mostly. The coin works for points; the receipt says "expenses" and should go. |

## New poses needed

Each pose is needed in all three finishes (soft toy, watercolour, print), as a full figure on transparent background plus a head-and-shoulders crop for avatars, matching the current files' framing and size (roughly 650 to 700 px wide for the full figure).

### Priority 1: needed for the product to read correctly

1. **Boo, builder.** Holding a small toy hammer in one hand, with two or three building blocks (one with a star on it) stacked beside or in the other arm. Friendly, mid-action.
2. **Peaches, artist.** Holding a round paint palette with the cast's colours on it and a brush, a dab of paint on one cheek.
3. **Penny, scorekeeper.** Holding up a big gold star coin (keep the current coin style) with a small scoreboard or tally card in the other hand. No receipt.
4. **Fern, level designer.** Holding a rolled-out paper map or level plan with platforms drawn on it, sprout on head kept. The magnifier can stay tucked in the other hand.

### Priority 2: game-state poses for the main heroes

Kids pick any ghost as their game's hero, so each ghost needs a small set of game poses. Rigging (below) covers most motion, but these read badly without dedicated drawings:

| Pose | Use | Notes |
|---|---|---|
| Jump | Mid-air, arms up, hem flared | One drawing per ghost; rig handles squash on take-off and landing |
| Hurt | Eyes squeezed, small wobble | Gentle, never scary |
| Cheer | Both arms up, open smile, sparkles | Win screen |
| Thinking | One hand to chin, eyes up | When a ghost is working on a request in the studio |
| Pointing | Arm extended to one side | For tutorials and for Lumen pointing at a problem in the level |

### Priority 3: scene and UI art

- **Lumen with the lantern held forward, light cone visible.** For "Lumen marked the spot" in the studio, where Lumen points at a problem in the level.
- **The whole cast at work**, one illustration per finish, for the marketing hero: Boo building, Fern unrolling a level plan, Peaches painting a platform, Lumen testing, Pages reading the rules, Penny holding up the score, Wisp writing, Mallow waving at the viewer. The current site approximates this by standing the existing poses on platforms.
- **Grumbles.** The gentle enemy family the prototype draws in code (small plum blobs with little horns and cross eyebrows). They need proper art in the three finishes: idle, walk, squashed. They should look grumpy and silly, not frightening.
- **Collectibles and doors** in each finish: star, cookie, key, glowing door, checkpoint flag, heart.

## Rigging plan for existing art

To get motion without new drawings for every frame, split each figure into layers (see `platform.md`, section 8.1):

- Body (with the hem as a separate layer for the wave)
- Eyes (open and closed), mouth (smile, open, small "o"), cheeks
- Each arm, and the prop as its own layer so it can be swapped
- Accessory slots (head, neck, back) for hats, scarves and wings

The soft toy finish needs the most care when splitting because of its soft internal light; the print finish is the easiest because of its clean outlines.

## Style notes

- Keep each ghost's colour family and face exactly as now (eye spacing, blush, mouth). Kids will recognise them by face first.
- Props should be chunky and simple, readable at 40 px tall in a game.
- No weapons. Tools are toy-like (soft hammer, brush, lantern).
- The extra characters in the soft toy set (Biscuit, Dot, Fig, Hazel, Kiwi, Mabel, Mango, Nutmeg, Olive, Pogo, Puddle, Sage, Tango, Ziggy) could become extra heroes kids unlock by making games, but they aren't part of the core cast.
