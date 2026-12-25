# Talk to make

Written 2026-12-20. This note covers a chat-first, voice-first way to make a game: the kid starts on a blank page with Boo and a microphone, says what they want, and watches the game build itself. It replaces the panel-based studio ([worlds.md](worlds.md) section 7) as the main experience. The world model, the engine and Lumen stay as they are, and the panels become a tool for grown-ups and older kids. The prototype is `.scratchpad/options/v-talk/studio.html` (direction V in the explorer).

> **Superseded in part, 2026-12-24.** The app no longer takes any of its look from the game. ui-and-brand.md section 5.2 keeps the studio, the chrome and the play page in the Wishbox look on every game, and drops the blurred copy of the game around the stage. Section 4's lines about the room taking the game's colour are marked where they appear.

## Contents

1. Summary
2. The experience, step by step
3. Rules for Boo's side of the conversation
4. What's on the screen
5. Voice
6. How it maps to the engine and the agents
7. Safety
8. What the prototype does and doesn't do
9. Open questions

---

## 1. Summary

**Everything starts from something said.** The first screen is a blank page, Boo, and a large microphone button. There are no templates to browse and no panels to open. A kid says "a cat in the snow that collects gems" and the game appears on screen.

**The game builds itself in front of the kid.** Each part appears in order (sky, land, ground, hero, treasures, foes, door), and the camera sweeps along the level to the door and back. The building is how the kid sees that their words became the game.

**Boo asks one thing at a time, with three picture answers.** If the hero or the place is missing, Boo asks about it, and offers three answers with pictures. The kid can tap one, or say anything else. Boo never asks more than one question per turn and never more than three in a row before offering to play.

**A first playable comes first.** Boo builds a complete, playable game from the first sentence, filling anything missing with sensible defaults, then asks about the gaps. A kid can play after one sentence.

**Pointing works with talking.** Tapping something in the game (the hero, a foe, a treasure, the ground or the sky) selects it, and Boo asks what it should be, with three suggestions. "Make it purple" then applies to what was tapped.

**Lumen tries every version, and Boo passes it on.** A small Lumen badge on the stage shows what Lumen found. When something needs attention, Boo says it in plain words and offers the fix as a yes or no. Look problems, such as gems that blend into the sky, are fixed quietly without asking.

---

## 2. The experience, step by step

1. **Blank page.** Boo floats in the middle of the empty stage and says "Hi, I'm Boo! What game shall we make? Tell me about it." Three starter answers sit under the line: two ideas with pictures and "Surprise me".
2. **The first sentence.** The kid holds the microphone (or Space) and talks. Their words appear as they speak. When they stop, Boo answers ("Ooh! A cat hero, gems to collect and the snow. Watch!") and the game builds: about six seconds until the camera reaches the door.
3. **Filling gaps.** Boo asks about whatever wasn't said, in order: the hero, the place, then what to collect and what to avoid. Each question offers three answers with pictures. Anything the kid already said is skipped, so "a cat in the snow that collects gems" goes straight to the foes.
4. **Changing things.** From then on, the kid can say a change at any time: "make it night", "my hero is a dragon", "avoid grumpy robots", "jump higher", "make it easier", "call it Snow Dash". Only the changed parts rebuild, so a new hero pops in without repainting the sky.
5. **Playing.** "Let's play", the Play button or the answer chip hides everything except the game. Esc or Stop returns to building.
6. **After a game.** Boo asks how it went. After a win, the answers are "Too easy", "Just right, make more" and "Play again". After a loss, Boo offers to make it easier.
7. **Undo and start over.** "Undo", "go back" or the undo button reverses the last change. "Start over" asks first, and the old game stays saved.
8. **Coming back.** The game is saved as the kid goes. Next time, Boo says "Welcome back! Keep making Snowy cat hop, or start something new?"

---

## 3. Rules for Boo's side of the conversation

These are the rules the prototype follows, and the ones Boo's prompt should hold in the product.

- **Do first, then ask.** Make the change, show it, then ask the next question. Never ask permission for something the kid clearly asked for.
- **One question per turn, three answers.** Every answer is a complete sentence the kid could have said, so tapping it is the same as saying it. Free speech always works too.
- **Pictures on answers where they help.** Characters and places get pictures drawn in the game's style; actions ("Jump higher", "Let's play!") stay as words.
- **Always offer to play.** After the gaps are filled, one of the three answers is always "Let's play!".
- **Short lines.** One or two sentences, said aloud. Boo names what changed ("Done! A purple cat.") so the kid can link the words to what moved on the stage.
- **Honest about limits.** When Boo can't do something, it says so and offers what it can: "Peaches can't draw cookies yet, so they're apples for now." It never pretends.
- **Lumen speaks through Boo.** Lumen's findings reach the kid as one sentence with a yes-or-no fix, at most once per version.

---

## 4. What's on the screen

| Area | What it holds |
|---|---|
| Top bar | The game's name (once it has one), undo, Boo's voice on or off, and Play |
| Stage | The game, as large as the window allows, with a small Lumen badge in the corner |
| Talk area | What the kid said, Boo's line, up to three answers, the microphone, and a keyboard button for typing |

On a 1440×900 window the stage measures 1052×592, about 48% of the window, and playing takes it to nearly the full window. On a phone, the stage runs across the full width at the top, with Boo, the answers and a larger microphone under it.

The room around the stage takes its colour from the game through the same blurred copy used in direction U, so it suits any game style. (Superseded 2026-12-24: the blurred copy is dropped, and the room around the stage stays in the Wishbox look on every game, ui-and-brand.md section 5.2.)

What's gone, compared with direction U: the icon rail, the panel, the World tabs, colour wells, parts pickers and sliders. They can come back as a "grown-up mode" for older kids who want precise control, but they're not part of the first experience.

---

## 5. Voice

- **Listening.** The prototype uses the browser's speech recognition (the Web Speech API, which in Chrome sends audio to Google's service). Tap the microphone or hold Space to talk; the words show live and the turn ends when the kid stops. If the microphone is blocked, Boo says so and the typing box opens.
- **Speaking.** Boo reads every line aloud with the browser's speech synthesis, and the line types out in sync for kids who are still learning to read. The speaker button turns Boo's voice off.
- **In the product,** speech-to-text should run through a service we control, with a children's privacy agreement, a short custom vocabulary (ghost names, game words), and no audio stored after transcription. Boo's voice should be a designed voice rather than the system one. Both are decisions for the voice spike in section 9.

---

## 6. How it maps to the engine and the agents

- **Boo turns words into a change list.** In the product, Boo's model call takes the kid's words, the current recipe, the world and what's selected, and returns the same data the panels would produce: template, world fields, character parts, rule changes, plus Boo's line and the next question with its three answers. The prototype's word list stands in for this call and returns the same shapes.
- **Peaches draws.** Characters are built from parts (worlds.md section 3), so "a purple dragon with spots" becomes parts the renderer draws in the game's style. Drawing new treasure shapes ("cookies") is Peaches' job in the product.
- **Fern lays out levels.** The prototype uses the two playable templates as they are. Requests about the level itself ("more jumps", "a longer level") are Fern's and aren't handled yet.
- **Lumen tests every version.** The full review runs after each change. The look checks from worlds.md run quietly: if the treasure or foe colour or the ground doesn't stand out, the colour or sky is adjusted before the kid sees it.
- **The build animation is renderer-only.** Parts appear through the skin hooks, and the camera sweep uses the engine's idle camera. Nothing about the build affects the simulation, so it carries over to the Rust core unchanged.

---

## 7. Safety

- **Every utterance goes through the text check** before Boo acts, and unkind words get a gentle redirect.
- **No real people.** Requests that name a real person or someone the kid knows ("my teacher", a famous name) get "I only make made-up characters" and three creature answers.
- **Voice data.** In the product, no audio is kept after transcription, and transcripts follow the same rules as typed text. A grown-up turns on the microphone the first time.
- **Answers keep kids on safe ground.** Because every suggested answer is something Boo can make, kids who tap rather than talk stay inside what's reviewed.

---

## 8. What the prototype does and doesn't do

It does:
- Builds from a blank page by voice or typing.
- Plays the build animation and camera sweep.
- Asks one question per turn with three picture answers.
- Handles tap-to-select with "make it purple".
- Changes the hero, foes, treasures, place, weather, ground, sky colour, jump, speed and difficulty, and renames the game.
- Supports undo, start over and play.
- Shows Lumen's badge and passes its offers through Boo.
- Fixes look problems quietly.
- Reads Boo's lines aloud.
- Saves the game and welcomes the kid back.
- Has a phone layout.
- Works with every game style in the explorer.

It doesn't:
- **Use a model.** It understands only the words in its list. A sentence outside the list gets "I'm not sure how to change that yet", with suggestions.
- **Build more than two kinds of game.** It knows a jumping game and a catching game.
- **Change level layout or draw new treasure shapes.**
- **Recognise speech outside Chrome or Safari.** In other browsers, typing replaces the microphone.

---

## 9. Open questions

1. **Push-to-talk or always listening.** The prototype uses tap or hold. Always-on listening while building would feel more natural, but it picks up background noise and other people in the room.
2. **Reading level.** Boo's lines are short, but some kids won't read them. Voice covers that, but the picture answers might need icons for actions too.
3. **How much to ask.** The prototype asks at most three gap questions. Testing with kids should show whether that feels like a conversation or a form.
4. **Grown-up mode.** Whether the panel studio (direction U) stays as an option for older kids, or the conversation grows to cover everything.
5. **Voice spike.** Speech-to-text and voice providers, children's privacy terms, latency on a school laptop, and cost per minute.
