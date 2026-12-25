# Worlds and the stage-first studio

Written 2026-12-20. This document covers two linked pieces of the studio: **worlds**, which let a kid make their own place and cast (sky, land, ground, hero, foes, treasures and weather) and reuse them across games, and a **stage-first studio** that gives the game as much of the screen as the window allows, in chrome that suits any game style. Both are built as a working prototype at `.scratchpad/options/u-stage/studio.html` (direction U in the explorer). It builds on [engine.md](engine.md) section 13 and [engine-review.md](engine-review.md) section 4.8.

> **Superseded in part, 2026-12-24.** The app no longer takes any of its look from the game. ui-and-brand.md section 5.2 (Decided) keeps the studio, the chrome and the play page in the Wishbox look on every game, and only the game's own content (the stage, its HUD and overlays, the pictures inside cards) takes the game's finish and palette. So the chrome tone "taken from the game" (sections 1 and 7.1, open question 1), "no brand colour in the studio's own surfaces" (7.1 principle 2), the room taking its light from the game (7.1 principle 3) and the tier 3 fallback to a flat colour from the game (section 5) are dropped; the tier 3 fallback is a flat Wishbox surface. The world model, how kids make a world and the safety rules still stand as background. The world fields are now build-plan.md E3's `WorldLook` (model-language.md section 5).

## Contents

1. Summary
2. What a world is
3. How kids make a world
4. How a world fits any game style
5. How worlds fit the engine
6. Safety
7. The stage-first studio
8. What the prototype does and doesn't do
9. Open questions

---

## 1. Summary

**A world is the look of a game, owned by the kid.** It holds a place (a sky, two layers of land and a ground material), a cast (a hero, foes and treasures) and weather. A world changes how a game looks and never how it plays: rules, sizes, timings and hitboxes stay with the recipe, so Lumen's review of the game still holds when the world changes.

**Every part can be made four ways.** A kid can pick from a set, build from parts, draw it, or describe it to Peaches. All four produce data the renderer draws, never free markup or free code, and Boo can make the same changes from chat.

**A world is drawn through the game's style.** The same world painted in Ink and wash gets a thin wobbly ink line; in Woodcut it gets a thick dark edge; in a soft style it gets none. A kid's world therefore sits naturally in whichever style the game uses, and a world can also keep the style's own sky and backdrop while changing only the cast.

**Worlds are saved and reused.** A kid saves a world to their library and can dress any of their games with it, which makes the hero and place something they come back to rather than something they rebuild for each game.

**The studio puts the game first.** On a 1440×900 window the game takes 42% of the screen while editing, against 33% in the current R studio; hiding the panel gives 76%, and playing gives 87%, with everything else hidden. The chrome is neutral (graphite, paper, or a tone taken from the game; superseded, see the note above), the space around the game is filled with a blurred copy of it (superseded), and the controls sit on glass, so the studio looks right around any game.

---

## 2. What a world is

```ts
interface World {
    name: string;
    sky: { own: true } | { top: Colour; bottom: Colour; light: "sun" | "moon" | "planet" | "rays" | "none"; stars?: boolean };
    far: { shape: LandShape; colour: Colour };      // hills, mountains, forest, city, dunes, sea, crystals, clouds, coral
    near: { shape: LandShape; colour: Colour };
    ground: GroundId;                                // grass, snow, sand, stone, wood, candy, cloud, crystal, coral
    hero: CastLook;                                  // a ghost, built from parts, drawn, or the style's own
    foe: CastLook;
    treasure: { kind: "skin" } | { kind: "shape"; shape: TreasureShape; colour: Colour } | { kind: "drawn"; image: AssetRef };
    weather: { kind: WeatherId; amount: number };    // snow, rain, leaves, petals, fireflies, bubbles, shooting stars
}
type CastLook =
    | { kind: "ghost"; ghost: GhostId }
    | { kind: "skin" }
    | { kind: "made"; parts: { body; eyes; ears; mouth; pattern; colour; whiskers? } }
    | { kind: "drawn"; image: AssetRef };
```

What a world can change: every colour and shape behind and around the play, what the characters and pickups look like, and cosmetic weather. What it can't change: where platforms are, how big anything is for collisions, how fast anything moves, or the rules. Visual size and collision size are separate numbers already (engine principle 10), so a drawn hero twice as wide as Boo still has Boo's hitbox.

**Scope.** A world lives in the kid's library and is copied into each game that uses it, content-addressed, the same way engine-review.md 4.7 stores generated traits. Editing a world in one game doesn't silently change another game; the kid can push the change to other games from the library if they want to.

---

## 3. How kids make a world

The World panel has six tabs: Place, Hero, Foes, Treasures, Weather and My worlds. Every change appears in the game straight away, and undo works across all of them.

**Place.** Nine skies to pick from (morning, bright day, sunset, dusk, night, space, candy, storm, under the sea), each with its own light (a sun, a moon, a ringed planet, light rays), plus two colour wells for the top and bottom of the sky. Two layers of land, far and close, each with a shape and a colour, scroll at different speeds behind the play. Nine ground materials colour the platforms. "The style's own" keeps the game style's painted backdrop.

**Hero and foes.** Four ways in:

1. **Pick.** One of the eight ghosts for the hero, or the style's own Grumbles for foes.
2. **Build.** Body (blob, round, tall, bean, square), eyes, ears or horns, mouth, pattern and colour. This is the constrained vector look from engine.md 13.3: a closed grammar of parts the renderer draws, which makes it cheap, consistent with the style and easy to check.
3. **Draw.** A drawing pad with a ground line, a small palette, three brush sizes, an eraser and undo. The drawing is cropped and given a white sticker edge so it reads on a dark sky as well as a light one.
4. **Describe.** The kid writes "a purple dragon with spots" and Peaches offers three options to choose from. In the product this is a model call that returns parts, not pixels, so the result is still a built character the kid can then adjust part by part.

Foes are drawn with grumpy eyebrows and a frown from the same parts, so a kid's foe reads as a foe without extra work.

**Treasures.** The style's own stars, six shapes (stars, gems, hearts, coins, flowers, apples) in any colour, or a drawing.

**Weather.** Snow, rain, leaves, petals, fireflies, bubbles or shooting stars, with an amount slider. The panel says plainly that weather only changes how things look.

**My worlds.** Save the current world with a name, apply a saved world, or start from one of seven starters (the style's own, Ink meadow, Snow globe, Candy coast, Night city, Under the sea, Starship). The starters show what the system can do and give younger kids a one-tap start.

**From chat.** Boo makes the same changes from words: "make it a night city with fireflies and my hero is a robot" changes the sky, both land layers, the ground, the weather and the hero in one turn, and Boo's reply lists what changed and what Lumen thought of it. Chips under the chat suggest a few requests for kids who don't know where to start.

**Lumen checks the look.** Under every World tab, Lumen reports whether treasures, foes and platforms still stand out from the sky, with one-tap fixes ("Use a brighter colour", "Darker foe", "Try stone"). This is the visibility check from engine-review.md 4.8, applied while the kid edits rather than at review. Every starter world passes it.

---

## 4. How a world fits any game style

A world is data, and the game style decides how it's drawn. The prototype uses three finishes:

| Finish | Styles | What it does |
|---|---|---|
| Ink | R Ink and wash, R2, R3, T Pencil and gouache | A thin, slightly wobbly dark line along land edges and around characters, with paper grain |
| Bold | S Woodcut, sticker-like styles | A thick dark edge and less grain |
| Soft | The plain engine and soft styles | No line, a soft gradient and light grain |

Everything a world doesn't override stays with the style: platforms are drawn by the style in the world's ground colours, and the door, HUD, particles and paper overlay are the style's own. A Snow globe world in Ink and wash and the same world in Woodcut look like two editions of the same book, which is the intent.

In the product, each style ships a finish definition (line, weight, wobble, grain, and later a wash treatment for skies) alongside its skin, so a new style works with every existing world.

---

## 5. How worlds fit the engine

Worlds sit entirely on the renderer side of the engine plan, so they add no work to the Rust core:

- **Kits.** The place is a scenery kit, each cast look is a look kit, and weather is an effect kit (engine.md 13.1). A world is a named bundle of these kits.
- **Painted once, drawn cheaply.** The sky and both land layers are baked into bitmaps when the world changes, and characters and treasures are baked into sprites, then frames are composed from those bitmaps (principle 11). In the renderer from engine.md section 7, they go into the look atlas with the tier's byte budget.
- **Weather is cosmetic by construction.** Particle positions are a pure function of time and index, with no random calls and no access to the simulation, which is the rule engine-review.md 4.8 set after the sparkle finding.
- **Data the core already has.** A world applies to the recipe as two fields the core reads (`world.platformColour` and `world.theme`, for HUD contrast) plus the world's name. Nothing else in the recipe changes, so a world change needs no new review of the game's rules.
- **Budgets.** Weather particle counts, the number of land layers and bake resolution follow the device tiers in engine-review.md 7.3. The prototype's ambient glow (section 7) is a 64×36 canvas behind a CSS blur; on tier 3 it should fall back to a flat colour taken from the game (superseded: a flat Wishbox surface, ui-and-brand.md section 5.2).

---

## 6. Safety

- **Drawings stay in the family** until a grown-up approves sharing, and the pad says so. Before any share they go through the image checks in engine-review.md 6.3 (OCR for letters and numbers, an image classifier), because a drawing can contain writing or a picture of a real person.
- **Describe makes made-up characters.** Descriptions that name a real person ("looks like my teacher", "Mrs Smith") get a kind redirect to an invented character, in both the Describe box and Boo's chat, and the text check runs on every description.
- **Built characters are safe by construction.** The parts grammar can't spell words or draw anything outside its parts, which is why Build and Describe produce parts rather than free paths.
- **Photos are out** at launch (engine-review.md 10, decision 2). A kid who wants their cat as the hero describes it.
- **Visibility is part of fairness.** Lumen's look checks stop a world from hiding foes or treasures against the sky, and heavy weather gets a warning because it can hide hazards on small screens.

---

## 7. The stage-first studio

### 7.1 Principles

1. **The game gets the space.** The stage is sized to the largest 16:9 rectangle that fits, recalculated on every resize, and the canvas resolution follows it so a large stage stays sharp.
2. **The chrome is neutral** (superseded: the chrome is Wishbox, ui-and-brand.md section 5.2). No brand colour in the studio's own surfaces: the game brings the colour. Three tones share one layout: graphite (default), paper, and a tone taken from the game's average colour.
3. **The room takes its light from the game** (superseded, ui-and-brand.md section 5.2). A small, heavily blurred copy of the game fills the space around the stage, so the edges of the studio pick up the game's colours whatever style it's in. This is the main reason one studio design can host every style.
4. **Controls float on glass.** Play, Lumen plays, the world chip and the expand button sit in one translucent pill under the stage, readable over any colour behind them.
5. **Playing hides everything else.** Play slides away the top bar, the rail and the panel, so only the game and a small Stop button remain. Esc returns to building.
6. **One panel at a time.** An icon rail (World, Boo, Tweaks, Lumen) opens one panel beside the stage; tapping the open one, or the expand button, hides the panel and gives its space to the game.

### 7.2 Measured stage size

Measured in headless Chrome against the current R studio, as the share of the window the game takes:

| Window | R studio | New, editing | New, panel hidden | New, playing |
|---|---|---|---|---|
| 1280×800 | 695×391 (27%) | 820×461 (37%) | 1152×648 (73%) | 1256×707 (87%) |
| 1440×900 | 873×491 (33%) | 980×551 (42%) | 1324×745 (76%) | 1416×797 (87%) |
| 1920×1080 | 1193×671 (39%) | 1460×821 (58%) | 1649×928 (74%) | 1877×1056 (96%) |

### 7.3 Layout by screen

- **Desktop and laptop:** top bar (name, saved state, undo, redo, Share, Play), the stage with its control pill, the icon rail, and a 344 px panel.
- **Tablet:** the same layout with a narrower panel.
- **Phone:** the stage across the full width at the top with its control pill, the panel under it, and the rail as a tab bar at the bottom. The start card shrinks to its title and buttons on a small stage. Playing hides the panel and shows large touch buttons over the game.

### 7.4 What the panels hold

- **World:** section 3.
- **Boo:** chat with suggestion chips; Boo's replies say what changed and what Lumen found.
- **Tweaks:** the template's sliders (speed, jump, gravity), with a note that tweaks change the rules, so Lumen plays again after each one, while world changes only change looks.
- **Lumen:** the game's findings with fixes, the look findings, and "Watch Lumen play". The rail shows Lumen's status as a badge.

---

## 8. What the prototype does and doesn't do

It does: every World tab, live in the game; the four ways to make a hero or foe; the drawing pad; saving and reusing worlds (in the browser's local storage); Boo making world and jump or speed changes from chat; Lumen's look checks with fixes; the three chrome tones; the six game styles; play mode; and the phone layout.

It doesn't:

- **Call any model.** Describe and Boo use a small word list as a stand-in for Peaches' and Boo's model calls, so they understand only the words in it.
- **Support the catch template.** It runs Star hop only.
- **Share anything.** Share shows a note that it asks a grown-up first.
- **Check drawings.** It doesn't run OCR or image classification.
- **Use the Rust core.** It runs on the prototype engine.

---

## 9. Open questions

1. **Default chrome tone.** Closed by ui-and-brand.md section 5.2: the chrome is Wishbox, light or dark as an app setting, and "From the game" is dropped. As first written: Graphite is the prototype's default and keeps the most contrast with light games; paper sits closer to the light watercolour styles. "From the game" is the most distinctive, but its colour moves as the game scrolls, which may distract.
2. **Worlds as a home.** Whether a kid's saved worlds also become their profile's home scene (where their games live), which would make the world library a place kids visit rather than a list.
3. **Sharing worlds.** Whether worlds can be shared on their own, like games, and remixed by friends. That needs the same approval ladder as games, and the drawings inside them make it a moderation cost.
4. **More of the world.** Music and sound sets, door and goal looks, and the HUD's frame are natural next parts. Moving platforms or a different level shape aren't world changes; they belong to Fern and the recipe.
5. **Test with kids.** The four ways to make a character are a guess at what 7- to 12-year-olds will use. A short session with a few kids would show which ones they reach for and where they get stuck.
