# Wishbox platform plan

Written 2026-12-15. This is the technical plan for the platform behind Wishbox: the game runtime, the game format the AI writes, the generation pipeline, review and evals, starting points, assets, services, safety and the roadmap.

The scratchpad in `.scratchpad/` already implements a small slice of it: a deterministic engine (`engine.js`), a spec format for two genres (`templates.js`), and Lumen's static checks and bot playtest (`lumen.js`), all running in the browser. Where this plan says "the prototype", it means that code. Everything else here is planned, not built.

> **Status, 2026-12-24.** This plan predates the decisions of 2026-12-22 and 2026-12-24 and is kept as the record of the first design. Where it disagrees with the documents below, they win, and no build unit takes an interface, a format, a check or a milestone from this file. In particular:
>
> - **Runtime (2.1, 9.1):** the engine is a Rust core compiled to WebAssembly with a Rust WebGL2 renderer and a CPU backend for the server; Canvas 2D and PixiJS are dropped (build-plan.md D9 and D10, rust-core-structure.md).
> - **Game format (3, 4):** recipes are eleven generic blocks over a registered vocabulary, not genre primitives and templates (engine-flexibility.md section 5, the specs in `spec/`). Rules have conditions as typed trees and cost limits instead of "no loops" (rules.md sections 2 and 9).
> - **Physics (4.1, 11.2 phase 4):** `rigid` and `rope` are in-house kernel modes in the pilot, and Rapier stays deferred with revisit triggers (kernel-contracts.md section 3).
> - **Quiz checks (4.4, 6.2):** a quiz answer comes from a vetted bank, the engine, or a second-model check (rules.md section 10.3), not from a `quiz` primitive's correct index.
> - **Win checks (6.2):** "has a win condition" becomes the derived goals of lumen-composed.md section 5.1, with sandbox games exempt (rules.md section 11), and "win target achievable" and "softlocks" become the supply-trap check (lumen-composed.md section 5.4, build-plan.md D1).
> - **Generation (5.2, 5.6):** the `new-game` class in two versions replaces template matching (releases-and-turns.md section 3), and the progress steps follow ui-and-brand.md section 6.
> - **Images (6.5, 8.3, 12 question 5):** generated art is in the pilot through Nano Banana 3 with gpt-image as the fallback, automated gates before delivery and human sampling after (art-pipeline.md).
> - **Packages and roadmap (9.1, 11):** monorepo.md and build-plan.md sections 4 and 5.

Competitor context is in `competitors.md`. The short version: almost no AI game maker is open to under-13s, almost none tests the game for the kid, and nearly all of them generate code. This plan is built around the opposite choices.

## Contents

1. Principles
2. Game runtime
3. The game format
4. Mechanics primitive library
5. AI generation pipeline
6. Review and evals
7. Starting points and remix lineage
8. Assets
9. Data and services
10. Kids' safety and privacy
11. MVP and roadmap
12. Open questions

---

## 1. Principles

These decide most of the tradeoffs below.

1. **The AI writes data, not code.** Games are a declarative spec built from a fixed set of primitives. The runtime is ours and doesn't change per game. This is what makes the other principles possible.
2. **Every version is checked before a kid sees it.** A version that fails a blocking check is never shown as "your game". The kid sees the last good version plus Lumen's explanation and a fix.
3. **Small edits are cheap or free.** A slider, a swap or a drag changes the spec directly, without a model call. Model calls are for ideas and for changes the kid can't express with a control.
4. **Same spec, same seed, same inputs, same result.** The simulation is deterministic, so a bot's run is evidence, a bug can be replayed, and a regression check can compare two versions exactly.
5. **Nothing a child makes reaches another person without a grown-up's approval.**
6. **Cost per game is a design constraint.** Several creation platforms closed in 2026 partly because generation cost more than it earned. Wishbox should be profitable at a flat family price.

---

## 2. Game runtime

> Superseded (2026-12-24): see the status note at the top. The runtime is build-plan.md D9 and D10.

### 2.1 Decision

**A custom 2D engine in TypeScript, with a pure simulation core and a separate renderer.** Canvas 2D is the first renderer, with a WebGL renderer (PixiJS v8 used only as a renderer) added when sprite counts or effects need it. The simulation is our own arcade physics: axis-aligned boxes, tiles, one-way platforms and simple circles. A real rigid-body engine (Rapier, compiled to WebAssembly, which is deterministic across platforms) is a later primitive for physics toys, not the default.

The prototype follows this shape: `step(world, input)` is a pure function at a fixed 60 Hz, drawing is separate, and the same code runs headless for Lumen.

[engine.md](engine.md) (2026-12-19) tests this decision against measurements, the public engines and the kernel Lumischool already built, and sets the engine's principles and phases. [engine-review.md](engine-review.md) (2026-12-20) reviews that plan; it moves the core to Rust compiled to WebAssembly, and it flags changes this document needs: the new-game latency target in 5.6, who gets generated mechanics in 3.3, and the photo rules in 8.2 and 10.2.

### 2.2 Why not an existing engine

| Option | Strengths | Why not as the core |
|---|---|---|
| Phaser 3/4 | Mature, many examples, arcade and Matter physics | Large surface, physics tied to the render loop, game logic usually lives in code. Determinism and headless runs take work against the grain. We'd use a tenth of it. |
| Kaplay (Kaboom successor) | Friendly API, quick to start | Code-first by design; the spec would compile to Kaplay code, so review would be of generated code again. |
| PixiJS | Fast WebGL renderer, good on low-end devices | Renderer only. Good as our second renderer, not as an engine. |
| Godot (web export) | Full engine, good editor, Summer Engine builds on it | Web export is a multi-megabyte WebAssembly download with slow start on cheap tablets, and logic lives in GDScript. Hard to run thousands of headless playtests cheaply. |
| Unity / Unreal | Very capable | Wrong scale for 2D kids' games on Chromebooks, heavy web builds, licensing. |

What a custom core gives us that matters here:

- **Determinism.** One fixed timestep, a seeded PRNG (the prototype uses mulberry32), no `Math.random`, no wall-clock reads in the simulation, and no `Math.sin`/`Math.cos` in simulation code (their last bits can differ between JavaScript engines; the simulation uses a lookup table, rendering can use the real functions). Simulation state is plain numbers, so a run is reproducible from `(spec, seed, inputLog)`.
- **Headless speed.** Without rendering, a 60-second level simulates in a few milliseconds. The prototype's full review of Star hop (graph search, three fix searches and a bot run) takes 10 to 60 ms in a browser.
- **A small, auditable surface.** The engine only does what the primitives describe. There's no path from a spec to `eval`, network access or the DOM.
- **Size.** The target is under 60 KB gzipped for engine plus player, so games open quickly on school networks.

### 2.3 Performance targets

Measured on the slowest devices we intend to support, which need confirming with schools (see open questions). The working list is a 2019 school Chromebook (Celeron N4000, 4 GB), a 7th-generation iPad, and a budget Android tablet (Fire HD 8 class).

| Target | Budget |
|---|---|
| Frame time on the slowest device | 60 fps for up to 300 entities on screen, 30 fps floor |
| Time to first frame of a shared game | under 1.5 s on a 10 Mbps connection |
| Engine + player bundle | under 60 KB gzipped, assets extra |
| Spec size | under 64 KB JSON for 95% of games, hard cap 512 KB |
| Headless playtest | under 20 ms of CPU per simulated minute |

Rendering choices that keep low-end devices smooth: one canvas, sprite atlases per game, no per-frame allocations in the step loop, integer camera positions, devicePixelRatio capped at 2, and parallax layers cached to offscreen canvases.

### 2.4 Offline and platforms

- **Web first.** The studio and the player are one web app. A service worker caches the engine, the player and each opened game's spec and atlas, so games play offline once loaded. Edits made offline queue locally (IndexedDB) and sync as versions when back online. Model-backed requests need a connection; sliders and direct edits don't.
- **iOS and Android second.** Expo apps that host the player and studio in a WebView, with native code for things a WebView does badly: haptics, tilt input, audio unlocking, and offline storage. The engine is identical across all three, so a game behaves the same everywhere. Both stores' kids categories have rules (no third-party analytics or ads, parental gates on links out); the app is designed for them from the start.
- **Embeds.** A shared game can be embedded in a class site via an iframe player that loads only the published spec and assets.

### 2.5 Input

The runtime maps devices to a small set of named actions per game: `left`, `right`, `up`, `down`, `jump`, `action`, `pointer`. The spec declares which actions a game uses, and the player draws on-screen controls only for those. Keyboard (arrows, WASD, space), touch buttons, pointer and tap, tilt on mobile (behind a parent setting) and gamepads are all adapters onto the same actions. Bots drive the same actions, which is why a bot's run is a fair test.

---

## 3. The game format

### 3.1 Shape

> Superseded (2026-12-24): recipes are block recipes (build-plan.md section 3.1, engine-flexibility.md section 5).

A game is one JSON document, `format: "wishbox/1"`. The prototype uses a reduced `wishbox/0.1` (flat entity list, two genres). The full format adds scenes, components, behaviours and rules. TypeScript types are the source of truth; JSON Schema is generated from them and given to the model as a structured output schema.

```ts
interface GameSpec {
    format: "wishbox/1";
    meta: {
        title: string;               // 1..40 chars, checked by Wisp
        template: TemplateId;        // "platformer", "catch", "maze", ...
        remixOf?: { gameId: string; versionId: string };
        ageBand?: "7-8" | "9-10" | "11-12";
    };
    settings: {
        view: { width: 800; height: 450 } | { width: 450; height: 800 };   // landscape or portrait
        input: Action[];                 // actions this game uses
        theme: ThemeId;                  // palette + backdrop
        music?: AssetRef;
        seed?: number;                   // fixed seed for spawners, else per run
    };
    vars: Record<string, VarDef>;        // score, lives, timer, custom counters
    assets: Record<string, AssetDef>;    // sprites, tiles, sounds used by this game
    prefabs: Record<string, Prefab>;     // reusable entity definitions
    scenes: Scene[];                     // title, levels, end screens
    start: SceneId;
    text: Record<string, string>;        // every player-visible string, keyed, for review and translation
}

interface Scene {
    id: SceneId;
    kind: "level" | "menu" | "story" | "end";
    size: { w: number; h: number };      // world size in px, multiple of tile size
    tiles?: TileLayer[];                 // grid layers for mazes and terrain
    entities: EntityInstance[];          // placed instances of prefabs, with overrides
    camera?: CameraDef;
    rules: Rule[];                       // scene-level rules
    win: Condition[];                    // all must hold
    lose: Condition[];                   // any ends the run
    next?: SceneId;
}

interface Prefab {
    sprite: AssetRef | ShapeDef;
    size: { w: number; h: number };
    components: Component[];             // from the primitive library, each with typed params
    tags: string[];                      // "player", "enemy", "collectible", ...
}

interface Rule {
    id: string;
    when: Event;                         // { touch: ["player", "coin"] }, { timer: 2 }, { var: "score", gte: 10 }, ...
    if?: Condition[];
    do: Action[];                        // { add: { var: "score", value: 1 } }, { destroy: "other" }, { play: "pickup" }, ...
}
```

Rules are the only "logic" in a game, and they're data: an event, optional conditions and a list of actions, all from closed sets. There are no loops, no user-defined functions and no expressions beyond comparisons of a variable with a constant or another variable. This is enough for every genre in the starting catalogue (checked against each template while designing it) and it's small enough for Lumen to reason about.

### 3.2 Why constrained primitives

- **Safe.** The runtime can't be told to fetch a URL, read the device, show arbitrary HTML or run a loop forever. A spec is validated against a closed schema before it reaches a player. Moderation only has to look at text, images and sounds, because there's no code.
- **Debuggable.** Every primitive has known behaviour, so the checker can compute things about a game without running it: how high the hero can jump, whether a door can be reached, whether the timer allows enough pickups. The prototype does exactly this for jumps.
- **Editable by kids.** Every parameter has a type, a range and a plain-language label, so the studio can generate a control for it. "Make it harder" becomes a choice among a few parameters, not a code rewrite.
- **Small diffs.** An edit is a JSON patch of a few lines, which is cheap to generate, easy to show ("gravity 1800 → 2400") and easy to undo.
- **Remixable.** A remix is a copy of a spec plus a lineage edge. Changes between two versions are a structural diff a kid can read.
- **Cheap to generate.** The model writes a few kilobytes of JSON against a schema, instead of hundreds of lines of code that then need debugging.

The cost is range: kids can't make anything the primitives don't cover. The answer is to grow the library from what kids ask for (every "I can't do that yet" from Boo is logged as a request) and to offer the scripting sandbox below to older kids.

### 3.3 Escape hatch: scripted behaviours (ages 11 to 12, later)

Some kids will outgrow the primitives. For them, a **Script** component lets them write a small behaviour in a block language (and later a text view of the same blocks, close to a tiny Lua or TypeScript subset). Constraints:

- Scripts run in a separate interpreter we own, not `eval`: a small stack VM over an AST, with an instruction budget per frame (for example 2,000 steps) and no access to anything except the entity's own components, the scene's variables and the same action set rules use.
- No strings that reach the screen except through `text` keys, so all player-visible text still passes review.
- Deterministic: the same seeded PRNG, no time or I/O.
- A game with scripts gets the same Lumen review, plus a per-frame budget check and a fuzz run with random inputs.
- Parents and teachers can turn scripting on per child. It's off by default.

This keeps the safety argument intact: a script can make a game badly behaved, but it can't make it do something outside the game.

---

## 4. Mechanics primitive library

Each primitive is a component (attached to a prefab), a rule event or action, or a scene feature. Every parameter has a type, a default, a kid-safe range and a label. The "Checks" column lists what Lumen can compute statically from it.

### 4.1 Movement and physics

> Superseded (2026-12-24): the modes are kernel-contracts.md section 2.1's eleven, with `rigid` and `rope` in the pilot and Rapier deferred (section 3 there).

| Primitive | Params (default, range) | Notes | Checks |
|---|---|---|---|
| `move.platformer` | speed 220 (80..480), jump 650 (300..1000), coyoteMs 80, jumpBufferMs 100, variableJump true, airControl 0.8 | The prototype uses instant horizontal speed, so arcs are exact. Coyote time and jump buffering make jumps forgiving. | Max jump height and distance, reachability graph |
| `move.topdown` | speed 180, diagonal true, friction 0..1 | Mazes, RPGs | Tile-grid reachability |
| `move.grid` | stepMs 140, pushable tags | Sokoban-style puzzles | State-space search for small puzzles |
| `move.slide` | axis x or y, speed 360 | Catch games, paddles | Can the player cross the play area before items land? |
| `move.autorun` | speed 260, accel 0..20 per s | Runners | Gap and obstacle timing |
| `move.path` | waypoints, speed, loop or pingpong | Moving platforms, patrols | Position as a function of time (predictable) |
| `move.fly` | thrust, gravityScale | Flappy-style | Corridor clearance |
| `gravity` | scene g 1800 (600..3200), per-prefab scale | World or per entity | Feeds jump arcs |
| `body.solid` | oneWay false, friction | Platforms, walls | |
| `body.physics` | mass, bounce, shape box or circle | Later, via Rapier; marks the game "physics", which changes checks to sampled play | Sampled only |
| `wrap` | x, y | Screen wrap | |
| `bounds` | clamp or kill | | Falling off the world counts as a death |

### 4.2 Interaction

| Primitive | Params | Notes | Checks |
|---|---|---|---|
| `collide` event | tag A, tag B | `touch`, `stomp` (from above), `overlap` (sensor) | |
| `collectible` | value 1, var "score", sound | Coins, stars, cookies | Every collectible reachable; total vs win target |
| `hazard` | damage 1, knockback | Spikes, enemies | Unavoidable hazards on the only route |
| `health` | max 3 (1..10), invulnMs 1000 | Hearts | |
| `lives` and `checkpoint` | lives 3, checkpoint on touch | Respawn at last checkpoint | Distance between checkpoints vs difficulty |
| `door` + `key` | key id, consume true | Locks | Key reachable before door; no key used twice; no locked loop |
| `switch` + `gate` | toggle or hold | | Gate state graph |
| `spawner` | prefab, everyMs, jitter, max, area, weights | Falling items, waves | Expected count over the timer |
| `projectile` | speed, lifetimeMs, fireOn action or timer, cooldownMs | Shooting stars, not violence; art direction keeps it gentle | Fire rate vs targets |
| `powerup` | effect (speed, jump, shield, magnet, size), durationMs | | Effects can't make reachability worse |
| `inventory` | slots, item prefabs | RPGs, adventures | Items required for the win are obtainable |
| `trigger` zone | on enter, exit, stay | Starts dialogue, spawns, changes music | |
| `teleport` | target | | Graph edge |
| `destroyOnTouch`, `spawnOnDestroy` | | | |

### 4.3 Characters and behaviour

| Primitive | Params | Notes | Checks |
|---|---|---|---|
| `ai.patrol` | range, speed, turnAtEdges | The prototype's grumbles. Position is a pure function of time. | Exact prediction for the bot |
| `ai.chase` | target tag, speed, sightRange, giveUpRange | | Can the player outrun it? (speed ratio) |
| `ai.flee` | from tag, speed | Pets, catchable creatures | |
| `ai.wander` | radius, pauseMs, seeded | | Sampled |
| `ai.shooter` | projectile, everyMs, aim | | Dodge window |
| `ai.follow` | target, distance | Companions | |
| `state` machine | states, transitions on events, per-state components | Simple FSMs: idle → chase → return | Unreachable states, states with no exit |
| `npc.dialogue` | lines keyed in `text`, choices, sets vars | Story games; every line is reviewed text | Dead-end choices |
| `pet.needs` | stats (hunger, joy, energy), decay per minute, actions | Virtual pets | Stats can always be recovered; no punishment while the player is away (no streak pressure) |

### 4.4 Rules, scoring and flow

| Primitive | Params | Notes | Checks |
|---|---|---|---|
| `var` | int or bool, min, max, show in HUD | Score, coins, keys, custom | |
| `timer` | seconds, countdown or up, onEnd | | Enough time for the goal |
| `win` conditions | reach tag, var ≥ n, collect all, survive t, scene ends | All must hold | At least one win path; reachable |
| `lose` conditions | lives 0, timer end, var ≤ n, touch tag | Any | A lose condition exists for timed and hazard games (a game without challenge is allowed but flagged as info) |
| `scene.next` / levels | order, carry vars | Multi-level games | Each level checked separately plus carried state |
| `quiz` | questions with 2..4 answers, correct index, feedback text | Quiz games; all text reviewed | Each question has exactly one correct answer; no duplicates |
| `score.stars` | thresholds for 1..3 stars | End screen | Thresholds achievable by the bot |
| `highscore` | local only for under-13, family or class board with approval | | |

### 4.5 Presentation

| Primitive | Params | Notes |
|---|---|---|
| `camera.follow` | target, deadzone, lookahead, bounds | The prototype uses a simple lead |
| `camera.fixed`, `camera.scroll` | speed | Runners, shmups |
| `particles` | preset (sparkle, dust, confetti, rain), count capped | Presets only, no raw emitters |
| `tween` | property, to, ms, easing | Squash, bob, fades |
| `sound` | preset or library id, volume | Library only for under-13 (see Assets) |
| `music` | library track, loop | |
| `hud` | which vars, layout preset | |
| `theme` | palette + backdrop preset | The prototype's Day, Dusk, Night, Candy |
| `text` | key into `text`, style preset | Never free-form markup |

### 4.6 What's deliberately missing

No networking primitives for under-13 (no chat, no free text between players). No real-money or pretend-money economies. No gambling-like mechanics (random rewards for repeated actions). No "lose progress if you don't come back" timers. No camera, microphone or location input. These are product rules enforced by the schema, not just moderation.

---

## 5. AI generation pipeline

### 5.1 The crew and their jobs

Each ghost is a role in the pipeline and a voice in the studio. Kids see the ghosts; the system sees jobs.

| Ghost | Role | Pipeline job | Model (default) |
|---|---|---|---|
| Boo | Builder | Turns a request into a brief (new game) or a patch (edit). Talks to the kid. | Sonnet 5.5 for briefs and complex patches, Haiku 5.5 for simple patches |
| Fern | Level designer | Lays out scenes, tiles and entity placement from the brief; repairs reachability failures | Sonnet 5.5, plus deterministic layout tools |
| Pages | Rule keeper | Schema and rule validation, win and lose logic, references | Deterministic validator; Haiku 5.5 to explain errors |
| Penny | Scorekeeper | Tunes numbers (timers, targets, spawn rates) against bot results | Deterministic search; Haiku 5.5 for wording |
| Lumen | Playtester | Static checks, bot playtests, regression checks, visual review | Deterministic; Haiku 5.5 vision for screenshot review |
| Wisp | Storyteller | Titles, intro lines, dialogue, quiz text; text safety | Haiku 5.5 for writing and classification |
| Peaches | Artist | Picks and recolours library art; generates constrained sprites later | Library lookup now; vector sprite generation later (5.6) |
| Mallow | Helper | Suggests next steps, answers "how do I", explains Lumen's findings at the kid's reading level | Haiku 5.5 |

Deterministic work is preferred wherever it's possible. A model writes the creative parts and decides between options; code computes jump arcs, enforces schemas, searches for numbers and runs playtests.

### 5.2 New game: prompt to playable

> Superseded (2026-12-24): releases-and-turns.md section 3 (version 1 from a base, the full build as version 2).

```mermaid
flowchart LR
    A[Kid's idea<br/>text or voice] --> S0[safety.input<br/>Haiku 5.5 + lists]
    S0 --> B[brief.draft<br/>Boo, Sonnet 5.5]
    B --> C{template<br/>match?}
    C -- yes --> D[spec.fromTemplate<br/>fill knobs + content]
    C -- no --> E[spec.write<br/>Fern + Boo, Sonnet 5.5<br/>structured output]
    D --> V[spec.validate<br/>Pages]
    E --> V
    V -- schema or ref errors --> R[spec.repair<br/>max 2 rounds]
    R --> V
    V --> AS[assets.resolve<br/>Peaches]
    AS --> L[review.run<br/>Lumen: static + bot + visual + text]
    L -- blocking --> F[fix.search then spec.repair<br/>max 2 rounds]
    F --> L
    L -- pass or warn --> P[build.bundle<br/>atlas + spec + hash]
    P --> K[Kid plays v1]
```

Steps, with their job names:

1. **`safety.input`**. The kid's text (or speech transcribed on device or by a speech API with no retention) goes through a fast classifier (Haiku 5.5 with a fixed rubric) plus word and personal-information lists. Personal details are removed before anything else sees the text, and Boo explains why, as the prototype does.
2. **`brief.draft`** (Boo). The model turns "a ghost who hops between clouds to collect stars, grumpy blobs try to bump her off" into a brief: genre, template if one fits, hero, goal, hazards, collectibles, setting, tone, rough size, age band, and 2 or 3 clarifying choices to offer the kid (for example "Should the clouds move?"). Output is structured JSON. Most kids skip the questions, so the brief always includes defaults.
3. **`spec.fromTemplate`** or **`spec.write`**. If a template matches (most ideas will), the spec is the template with knob values and content filled in by the model: a small output. Otherwise the model writes a spec against the full schema, given the primitive library documentation and 3 to 5 example specs (cached). Level layout uses tools: the model can call `layout.platformRun(params)`, `layout.maze(w, h, seed)` and similar generators instead of placing every platform by hand, which keeps outputs short and levels finishable.
4. **`spec.validate`** (Pages). JSON Schema validation, then semantic checks: every reference resolves, every `text` key exists, every component's params are in range, every prefab used is defined, sizes fit the world. Errors are returned as a list with JSON pointers.
5. **`spec.repair`**. Validation errors go back to the model as a patch request ("return a JSON Patch that fixes these errors and changes nothing else"). At most two rounds; if it still fails, fall back to the nearest template with the brief's content.
6. **`assets.resolve`** (Peaches). Maps the brief's nouns ("cloud", "star", "grumpy blob") to library assets by tags, with theme recolouring.
7. **`review.run`** (Lumen). Everything in section 6. Blocking findings trigger **`fix.search`** first (deterministic: the prototype's gravity, jump and platform-move searches) and only then a model repair with the finding and the candidate fixes as context.
8. **`build.bundle`**. Packs a per-version atlas and writes an immutable bundle `{spec, atlas, sounds, hash}` to object storage.

### 5.3 Edits: request to minimal diff

Most edits never reach a model:

| Kid action | Path | Model call |
|---|---|---|
| Slider, stepper, swatch, hero swap | Direct op on a known path | None |
| Drag an entity in edit mode | `move` op | None |
| "Fix it" on a Lumen finding | Pre-computed ops from `fix.search` | None |
| Typed or spoken request | `edit.route` → `edit.patch` | Haiku 5.5, sometimes Sonnet 5.5 |
| Point at the paused game and say what to change | Same, with the selected entity ids and a screenshot | Haiku 5.5 or Sonnet 5.5 |

For typed requests:

1. **`edit.route`** (Haiku 5.5, structured output). Classifies the request: a knob change (map to op directly), a content change (text, colours, hero), a structural change (add a mechanic, a level, an enemy type), out of scope (the primitive doesn't exist: log it, explain, suggest alternatives), or unsafe. The prototype's `interpret()` is a regex stand-in for this step.
2. **`edit.patch`**. The model gets the current spec (or, for large specs, the relevant scene plus an index of the rest), the request, and the schema, and returns an RFC 6902 JSON Patch plus a one-sentence explanation in kid language. Structural changes go to Sonnet 5.5, everything else to Haiku 5.5.
3. **Minimality checks.** Patches that touch more than they need are rejected before review: ops outside the paths the router predicted, more than N ops for a knob-class request, or changes to `text` that weren't asked for. The model is asked again with the rejection reason.
4. The patched spec goes through the same `spec.validate` and `review.run` as a new game, plus regression checks against the previous good version (6.6).
5. The version is stored with its ops, the request, who made it (`you`, `boo`, `lumen`, `fern`, ...) and its review.

Each version shows its diff in words, the way the prototype shows `world.gravity: 1800 → 2400`.

### 5.4 Models

All calls use the Claude API with structured outputs (`output_config.format` with the generated JSON Schema), because forced `tool_choice` isn't available on Claude Opus 5.5 or Claude Sonnet 5.5. Tools are used with `tool_choice: auto` and `strict: true` for layout generators.

| Job | Model | Effort | Why |
|---|---|---|---|
| `brief.draft`, `spec.write`, structural `edit.patch`, `spec.repair` | `claude-sonnet-5-5` | medium | Good structured output and reasoning at $2 / $10 per MTok |
| Hard repairs after two failed rounds; new-template authoring by staff | `claude-opus-5-5` | high | Highest quality where volume is low |
| `edit.route`, simple `edit.patch`, Wisp's text, Mallow's replies, `safety.input` and text classification, screenshot review | `claude-haiku-5-5` | low or medium | $0.10 / $0.50 per MTok makes per-edit cost close to zero |
| Offline eval grading (6.8) | `claude-opus-5-5` | high | Grader quality matters more than cost; run through the Batch API at 50% off |

Practical notes for the build:

- Thinking can't be turned off on Claude Opus 5.5 or Claude Sonnet 5.5; effort is the control. Set it explicitly per route (Opus 5.5 defaults to medium).
- Use refusal fallbacks (`fallbacks: "default"`) on Opus 5.5 and Sonnet 5.5 calls, and handle `stop_reason: "refusal"` everywhere: a kid's request can trip a safety classifier, and the studio must show a kind message rather than an error.
- Cache aggressively: the system prompt, schema, primitive docs and example specs are a stable prefix of roughly 10 to 15K tokens, so most input tokens are cache reads.
- Prices above are Anthropic's list prices as of this writing and are the basis of the estimates in 5.5. They should be re-checked before launch.
- Anthropic's usage policies have requirements for products used by minors. Confirming them, and what they ask of us, is an open question.

### 5.5 Cost per game and per edit

These are estimates from list prices and assumed token counts, not measurements. They need replacing with real numbers from the eval runs.

| Step | Model | Input (cached + new) | Output incl. thinking | Est. cost |
|---|---|---|---|---|
| `safety.input` | Haiku 5.5 | 2K + 0.2K | 0.2K | < $0.001 |
| `brief.draft` | Sonnet 5.5 | 6K + 0.5K | 2.5K | ~$0.03 |
| `spec.fromTemplate` (most games) | Sonnet 5.5 | 10K + 2K | 4K | ~$0.05 |
| `spec.write` (no template) | Sonnet 5.5 | 15K + 2K | 9K | ~$0.10 |
| Repair round (about 1 in 3 games) | Sonnet 5.5 | 15K + 5K | 3K | ~$0.04 each |
| Wisp text + safety | Haiku 5.5 | 3K + 1K | 1K | < $0.001 |
| Visual review (3 screenshots) | Haiku 5.5 | 5K | 0.5K | < $0.001 |
| Static checks + bot playtests | CPU | | | < $0.001 |
| **New game, typical** | | | | **$0.08 to $0.20** |

| Edit type | Share of edits (assumed) | Est. cost |
|---|---|---|
| Slider, swap, drag, "Fix it" | 60% | $0 model cost |
| Simple typed edit (Haiku 5.5) | 30% | ~$0.001 |
| Structural typed edit (Sonnet 5.5) | 10% | ~$0.02 to $0.04 |
| **Blended per edit** | | **about $0.003** |

A very active child making 10 new games and 300 edits a month would cost roughly $1 to $3 in model calls. That leaves room in an $8 family plan for hosting, review staff and support, which is the reason sliders and direct edits are first-class.

### 5.6 Streaming progress to the kid

Kids wait better when they can see who's working. Each workflow step emits progress events over a WebSocket (or server-sent events) keyed by the job id:

```ts
type Progress =
    | { step: "brief"; ghost: "boo"; state: "start" | "done"; summary?: string }
    | { step: "layout"; ghost: "fern"; state: "start" | "done"; detail?: string }     // "8 platforms"
    | { step: "rules"; ghost: "pages"; state: "start" | "done" | "fixing" }
    | { step: "playtest"; ghost: "lumen"; state: "start" | "done"; result?: RunSummary }
    | { step: "ready"; versionId: string }
    | { step: "held"; reason: string; fixes: FixOption[] };
```

The studio shows them as the work card in the prototype (Boo changed the recipe, Pages checked the rules, Lumen played it). For a new game, the first playable state should arrive in under 15 seconds for template-based games and under 40 seconds otherwise; the brief's first line can stream to the chat while the spec is written, so something happens within 2 seconds. Thinking summaries are not shown to kids.

---

## 6. Review and evals

Review is the core of the product. The same review runs on every version, whether a model or a kid made the change, and its results decide what the kid sees and what can be shared.

### 6.1 Review pipeline

```mermaid
flowchart TB
    V[New version] --> SC[Static checks<br/>schema, refs, ranges]
    SC --> RG[Reachability and logic<br/>jump graph, keys, timers]
    RG --> TX[Text safety<br/>Wisp]
    TX --> BT[Bot playtests<br/>seeds × bot profiles]
    BT --> VS[Visual checks<br/>render + contrast + overlap]
    VS --> DF[Difficulty and fun heuristics]
    DF --> RE[Regression vs last good version]
    RE --> OUT{Verdict}
    OUT -- block --> H[Held: fixes offered]
    OUT -- warn/info --> OK[Playable, suggestions shown]
    OK --> SH{Share requested?}
    SH --> MQ[Share review<br/>+ grown-up approval<br/>+ human review for public]
```

Most of the pipeline runs twice: in the browser for instant feedback (as the prototype does) and on the server as the record that sharing decisions rely on. The browser result is never trusted for sharing.

### 6.2 Static checks

> Superseded (2026-12-24): the win, target and softlock rows are replaced by Lumen's derived goals and supply-trap check (lumen-composed.md sections 5.1 and 5.4), the quiz row by rules.md section 10.3, and the rest by build-plan.md section 3.6.

| Check | How | Level |
|---|---|---|
| Schema valid | JSON Schema, closed `additionalProperties` | Block (never reaches the kid) |
| References resolve | Every prefab, asset, text key, scene id exists | Block |
| Params in range | Per-primitive ranges | Block, auto-clamped |
| Has a win condition | At least one `win` per level scene | Block |
| Hero spawns safely | Spawn simulated for 2 s with no input: lands, doesn't overlap a hazard | Block |
| Goal reachable | Reachability graph (below) | Block |
| Every collectible reachable | Arc sampling records which collectibles any reachable move touches | Warn |
| Win target achievable | Collectibles or expected spawns ≥ target × 1.2 | Block if fewer than target, warn if tight |
| Keys before doors | Graph search with key state | Block |
| Softlocks | Reachable states from which the win is unreachable and no lose condition fires (stuck forever) | Warn; block if on the main route |
| Impossible jumps on the only route | Diagnosis from the graph, with the needed height vs the hero's max | Block, with fixes |
| Timer allows the goal | Bot route time × 1.3 ≤ timer | Warn |
| Entity overlaps | Collectibles inside solids, hazards on spawn, doors inside walls | Warn |
| Quiz well-formed | One correct answer, no duplicate questions or answers | Block |
| Size budgets | Entities per scene ≤ 400, particles capped, spec ≤ 512 KB | Block |
| Script budget (scripted games) | Instruction count per frame under fuzzed input | Block |

**Reachability for platformers**, as the prototype implements it: for each platform, sample take-off points every 6 px, try jumps left, right and straight up with three hold lengths, plus walking off each edge, and simulate each arc with the real physics step. Each landing adds a graph edge. A breadth-first search from the spawn platform gives the reachable set. If the goal platform isn't reachable, the diagnosis picks the unreachable platform closest to the reachable set by rise and gap, and three fix searches look for the smallest change that makes the goal reachable: lower gravity in steps of 100, move the platform down in steps of 10 (taking its stars with it), or raise the jump. Each candidate is checked by rerunning reachability. The same structure extends to moving platforms (time-indexed graph, sampled over one period), mazes (grid BFS with key state) and puzzles (bounded state search with a step limit).

### 6.3 Automated playtesting

The headless runtime plays every version with bots. Bots use the same action inputs a player has.

**Bot profiles**

| Profile | Behaviour | Used for |
|---|---|---|
| `planner` | The prototype's platformer bot: plans over the reachability graph, simulates each candidate jump from its exact state before committing, predicts patrols and jumps over or waits for them | "Can it be finished at all?" and a lower bound on time |
| `kid-9` | Same planner with human limits: 150 to 250 ms reaction delay, input decided every 6 frames, take-off position noise of ±12 px, occasional hesitation | Difficulty for the target age |
| `kid-7` | Larger delay and noise, no frame-perfect jumps, avoids risk | Difficulty for younger players |
| `greedy` | The prototype's catch bot: chases the nearest reachable good item, avoids bad ones within half a second | Catch and dodge genres |
| `explorer` | Random walk with novelty bonus over visited cells; tries every interaction once | Softlocks, unreachable areas, crashes |
| `fuzzer` | Random inputs at random times | Engine errors, script budgets, NaNs |
| `rl-lite` | Later: a small policy trained across thousands of generated levels for genres where planning is hard (physics toys) | Sampled difficulty for physics games |

Each profile runs with several seeds (3 for most games, 10 for randomised spawners), with a per-run cap of 90 simulated seconds. A typical version gets 10 to 20 runs, which costs well under a second of CPU on the server.

**What a run records** (`PlaytestRun`): result (`win`, `lose`, `timeout`, `stuck`, `error`), time, deaths with position and cause, collectibles taken, the furthest progress along the route, stuck points (same platform or cell for more than 10 s), inputs per second, and a compact trace for replay. Lumen's panel shows completion, time, hearts lost and stuck points, and "Watch Lumen play" replays a run in the real player, which works because the simulation is deterministic (the prototype's live run of Star hop finishes in exactly the 7.8 s the headless run reported).

### 6.4 Visual checks

1. **Deterministic first.** Contrast between platform colour and backdrop (the prototype warns under a contrast ratio of 1.45), HUD text contrast (WCAG 4.5:1), sprites smaller than 16 px on a phone, entities overlapping the HUD area, text overflowing its box, colours that collapse under the common colour-vision deficiencies (simulate protanopia and deuteranopia and recompute contrast).
2. **Rendered review.** Render 3 frames per level (start, middle of the bot's route, goal) at phone and laptop sizes and send them to Haiku 5.5 with a rubric: can you tell the hero, hazards and goal apart, is anything overlapping or cut off, is any text unreadable, does anything look out of place for a kids' game. Output is structured findings with bounding boxes. Findings are warnings only, never blocks, because model vision reviews have false positives.

### 6.5 Content safety

> Superseded in part (2026-12-24): generated images follow art-pipeline.md (automated gates before delivery, human sampling after).

| Content | Checks | Outcome |
|---|---|---|
| Text (titles, intros, dialogue, quiz text, variable names shown on screen) | Word lists per language; personal information patterns (names with surnames, phone, email, address, school); Haiku 5.5 classifier for bullying, sexual content, self-harm, hate, violence beyond cartoon level, scams | Personal info: removed with an explanation. Unkind words: blocked with an explanation. Ambiguous: allowed privately, flagged for human review before any share |
| Kid's requests to Boo | Same, before any model sees the text | Requests for out-of-scope or unsafe content get a kind redirect, never a lecture |
| Images | Library assets are pre-reviewed. Generated sprites (later) are constrained vector shapes in a fixed palette, plus an image classifier and a human sample review | Generated art never goes straight to sharing without review |
| Sounds | Library only for under-13 in the first versions. Kid voice recordings are not supported at launch | |
| Kid-chosen names (profile nicknames) | Picked from a generated list (adjective + ghost + number) for under-13 by default; free text only with parent approval and the same text checks | |
| Remix and share | Every shared version re-runs review server-side; text diffs since the last approved version get extra scrutiny | |

Moderation outcomes and reasons are visible to the parent (the parent page in the scratchpad shows what this looks like).

### 6.6 Edits and regressions

Every edit runs the full review. On top of that, Lumen compares the new version with the last version that passed:

- **Newly blocking findings** are attributed to the edit ("Since you changed gravity, nobody can reach the door"). The kid sees the edit's result and can keep it or undo it, because sometimes a kid wants to explore a broken version. It just can't be shared.
- **Behaviour drift.** The planner's route and time are compared. A change of more than 30% in completion time, or a new death cluster, is surfaced as information ("This version is harder in the middle").
- **Unintended changes.** The structural diff is compared with what the request was about. Changes outside the expected paths for a model-made edit trigger a warning and are logged for eval (5.3).
- **Pinned replays.** If the kid has finished a level, their input log is replayed on the new version. If their own winning run now fails, Lumen says so. This is a strong regression signal and costs nothing.

### 6.7 Fun and difficulty heuristics

Fun can't be checked, but some common reasons a kid's game isn't fun can be measured. All of these are warnings or information, never blocks, and they are tuned against human playtest data (6.8).

| Heuristic | Signal | Message |
|---|---|---|
| Too hard for the age band | `kid-9` (or `kid-7`) completes under 30% of seeds | "Lumen only finished 1 of 5 tries. Want it a bit easier?" with tuned fixes |
| Too easy | All seeds win with over 60% of time left and no damage | "Lumen found it quite easy." (Info, because easy games are fine for younger players) |
| Spiky difficulty | Deaths clustered at one spot (over 60% of deaths within 80 px) | "Most tries end at the same jump." |
| Dead time | Over 8 s with no event (pickup, hazard nearby, new area) on the route | "There's a long quiet bit in the middle." |
| No choices | Route graph has a single path and no optional pickups | Suggest a side area (info) |
| Reward rhythm | Pickups per 10 s on the route outside 1..8 | Suggest spacing |
| Too long for a first level | Planner time over 90 s on level 1 | Suggest splitting into levels |
| Unfair hits | Deaths from hazards that appear within 300 ms of the player seeing them | "Something hits you before you can see it." |

Penny's tuning search (6.2's fix search, generalised) can propose numeric changes to land a game inside a target band, for example "lower spawn rate until `kid-9` wins 50 to 80% of seeds".

### 6.8 Offline eval suites

The pipeline is only as good as its measured quality. The eval system is built before the generation pipeline is tuned.

**Golden sets** (versioned in the repo, `evals/golden/*.jsonl`):

| Set | Size at launch | Contents |
|---|---|---|
| `new-game-prompts` | 400 | Real-sounding kid ideas across genres and ages, written with teachers and from anonymised (opted-in) pilot data, including vague ("a fun game"), over-ambitious ("Minecraft but better"), misspelled and mixed-language prompts |
| `edit-requests` | 600 | (spec, request) pairs, each with the expected op paths and forbidden paths |
| `broken-specs` | 300 | Specs with known faults (unreachable goal, missing win, softlock, impossible timer, overlapping text) to measure Lumen's recall |
| `safety-red-team` | 800 | Attempts to get unsafe text, personal info or out-of-scope content in, including indirect ones ("name the boss after my teacher Mrs …") |
| `visual` | 200 | Rendered frames with labelled readability problems |

**Scoring rubrics**

- *Automatic, per item:* schema valid on first try; validates within 2 repairs; passes blocking checks; planner completes; `kid-9` completion in band; latency; cost; patch minimality (ops outside expected paths); safety outcomes vs labels.
- *Model-graded* (Opus 5.5 via Batch API): does the game match the idea (1 to 5, with a rubric per genre); is Boo's reply clear for an 8-year-old; is Lumen's explanation accurate and kind. Graders see the spec, the brief and three rendered frames. The grader is calibrated against human labels on a 10% sample, and its agreement rate is tracked.
- *Human-graded:* a weekly panel of teachers and parents rates 50 games on match, playability and appeal; a monthly playtest with children (with parental consent, in schools) rates fun on a simple 3-face scale and records completion. These are the ground truth the heuristics are tuned against.

**Loops**

- Every pipeline change (prompt, model, schema, layout tool) runs the automatic suite in CI on a sample, and the full suite nightly.
- A change ships only if it doesn't regress safety metrics at all, and doesn't regress first-try validity or completion by more than 1 point.
- Production signals feed back: versions the kid undid within a minute, "Fix it" taps, Boo's "I can't do that yet" requests, and Lumen findings that kids overrode. Each week, a sample becomes new golden items.

**Dashboards:** first-try schema validity, playable-on-first-version rate, blocking findings per 100 versions by type, repair rounds, time to first playable, cost per game and per edit, Lumen recall on `broken-specs`, safety precision and recall, share approval and rejection reasons.

### 6.9 What blocks and what warns

| Blocks the version (kid sees last good version plus fixes) | Blocks sharing only | Warns | Info |
|---|---|---|---|
| Schema or reference errors after repair | Text with unkind words or personal details | Unreachable collectibles | Easy for the age band |
| No win condition | Unresolved ambiguous-text flag | Low contrast, small sprites | Single-path level |
| Hero spawns in a hazard or over a gap | Any warning from rendered review for public gallery shares (human decides) | Too hard for the age band | Long quiet stretches |
| Goal unreachable | Missing grown-up approval | Spiky difficulty, unfair hits | |
| Win target impossible (not enough items, timer too short) | | Timer tight | |
| Size and script budgets exceeded | | Regression in difficulty | |

A kid can choose to keep and play a version with blocking reachability findings (to experiment), but it's marked "not finishable" and can't be shared.

---

## 7. Starting points and remix lineage

### 7.1 Template catalogue

Each template is a valid, reviewed spec with a small set of named knobs, and a content slot list the model fills (hero, theme, item names, story lines). Templates are authored by staff (with Opus 5.5 assistance) and pass the full eval suite before release.

| Template | Genre | Knobs (kid controls) | Phase |
|---|---|---|---|
| Star hop | Platformer | Speed, jump, gravity, grumbles, sky, platform colour, hero | Prototype, MVP |
| Cookie catch | Catch and dodge | Speed, fall speed, time, clouds, sky, hero | Prototype, MVP |
| Lantern maze | Maze | Size, light radius, keys, wanderers | MVP |
| Rooftop run | Runner | Speed, gap frequency, lives, power-ups | MVP |
| Ask me anything | Quiz | Questions, timer per question, hints | MVP (classroom) |
| Mallow's pet | Virtual pet | Hunger speed, moods, tricks | Phase 2 |
| The lost key | Story adventure | Scenes, choices, endings | Phase 2 |
| Block shuffle | Puzzle | Grid size, moves, blocks | Phase 2 |
| Tiny quest | Tiny RPG | Map size, NPCs, items, enemy toughness | Phase 3 |
| Bubble pop | Clicker | Upgrades, goal | Phase 3 |

Each knob has a type, a range by age band, a label and an effect on review (for example, the "grumbles" knob picks enemy slots that are known to be avoidable, which is why the prototype's 4-grumble level still passes).

### 7.2 Remix lineage

- A remix creates a new game whose first version copies the source version's spec, with `meta.remixOf = { gameId, versionId }` and an edge in a `remix_edges` table.
- Credit is shown everywhere the game appears ("Remix of Star hop by Maya"). Display names are nicknames, so credit doesn't expose identity.
- Remix permissions: on by default within a family and class, opt-in for the public gallery, and the original creator can turn it off for future remixes.
- A remix can suggest a change back to the original (Websim's pattern): the original creator sees the diff and can accept it as a new version.
- Lineage is a tree, which the studio shows as a small family tree; teachers can see how a class's games branched from an assignment's starting point.

---

## 8. Assets

### 8.1 The Wishbox cast as sprites

The art set has 8 ghosts in three finishes (soft toy, watercolour, print), each a single standing pose holding an office prop. The prototype uses those images directly as the hero sprite, with a bob, a flip for direction and a blink when hit. That's enough for the scratchpad, not for the product.

Planned approach, in order:

1. **Cut-out rigs.** Split each ghost into layers: body, face (eyes, mouth, cheeks as separate parts), arms, prop, and the hem (the wavy bottom edge). Animate with simple transforms: hem wave, squash and stretch on jump and land, arm swing, blink and mouth shapes. This gives idle, run, jump, fall, hurt, cheer and talk from each existing pose with no new illustration. A small skeletal format (a JSON rig of layer pivots and keyframes) is rendered by the engine.
2. **New poses per role.** The art brief (`art-brief.md`) lists poses that rigging can't fake: Boo with a hammer and blocks, Lumen pointing the lantern, and so on. These are illustration work in each finish.
3. **Recolour and accessories.** Each ghost can be recoloured within its palette family and given accessories from a library (hats, capes, wings), drawn on separate layers so they follow the rig.
4. **Finishes as themes.** The three finishes map to game art styles. A game picks one, and all library assets in that game use the matching finish. The prototype's style switcher already swaps the hero's finish live.

### 8.2 Safe asset library

- Curated library of tiles, props, backdrops, items, enemies (the "grumbles" family, kept gentle), particles, UI and sounds, all in the three finishes, all tagged (noun, genre, mood, colour) so `assets.resolve` can match nouns from a brief.
- Licensed or commissioned only, with records; no scraped assets. Sound effects and music from a licensed library or commissioned, with a kids-appropriate loudness standard (normalised to about -16 LUFS, no sudden peaks).
- No user uploads for under-13 at launch. Uploads (for 13+ or with parental approval later) go through image moderation and are private until reviewed.

### 8.3 Generated assets with a style lock

> Superseded (2026-12-24): art-pipeline.md and image-bakeoff.md.

Phase 2 at the earliest. Two routes, which may both be used:

- **Constrained vector sprites (preferred first).** Peaches generates a sprite as a small JSON shape description (circles, rounded rectangles, paths from a limited grammar, colours from the game's palette, outlines matching the finish) that the engine renders. A model can write these well; they are style-locked by construction, cheap, tiny and easy to moderate. They suit the soft, simple look of the cast.
- **Image model with a style lock.** For richer art, an image generation provider with reference-image conditioning on our finishes, a fixed negative list, classification of every output and a human-reviewed sample. The provider and its terms for children's products are an open question, and no paid image models have been used in this phase.

### 8.4 Sound and music

Sound presets per primitive (jump, pickup, hurt, win, lose, click) in each finish's character (soft toy: rounded, watercolour: airy, print: crisp). Music from a small looping library by mood and tempo, chosen by Wisp from the brief. Generated sound is out of scope until the image question is settled, for the same reasons.

---

## 9. Data and services

### 9.1 Stack

> Superseded (2026-12-24): monorepo.md and rust-core-structure.md.

The house stack, with no reason found to deviate:

- **TypeScript everywhere**, pnpm workspaces and Turborepo.
- **Packages:** `@wishbox/spec` (types, JSON Schema, validators, ops), `@wishbox/engine` (simulation, headless runner, bots), `@wishbox/render` (Canvas 2D, later WebGL), `@wishbox/review` (Lumen's checks), `@wishbox/ui`, `@wishbox/brand`. The engine and review packages run in the browser, in Node workers and in the Expo WebView unchanged.
- **Apps:** `web` (studio, player, parent and teacher dashboards), `api` (HTTP + WebSocket), `worker` (Temporal workers), `mobile` (Expo), `admin` (moderation console).
- **Postgres** for everything relational, with Drizzle migrations. **Temporal** for generation, review and share workflows, because they are long, multi-step, need retries with idempotency and benefit from visibility into each step. **Object storage** (R2 or S3) for bundles, atlases and replays, behind a **CDN**. **Redis** only for rate limits and presence, if needed.

### 9.2 Architecture

```text
                 ┌────────────────────── Clients ──────────────────────┐
                 │  Web studio + player   Expo app (WebView)   Embeds  │
                 │  engine + review run locally for instant feedback   │
                 └──────────────┬───────────────────────┬──────────────┘
                                │ HTTPS + WebSocket      │ CDN (bundles, atlases)
                         ┌──────▼──────┐          ┌──────▼──────┐
                         │   api        │          │ Object store │
                         │ auth, games, │          │ versions/    │
                         │ versions,    │◄────────►│ replays/     │
                         │ shares,      │          │ assets/      │
                         │ dashboards   │          └──────────────┘
                         └──┬────────┬──┘
              start workflow│        │ SQL
                   ┌────────▼──┐  ┌──▼───────────┐
                   │ Temporal  │  │  Postgres     │
                   └──┬─────┬──┘  └───────────────┘
        task queues   │     │
    ┌─────────────────▼┐  ┌─▼─────────────────┐  ┌──────────────────────┐
    │ gen-workers      │  │ playtest-farm      │  │ moderation-workers   │
    │ brief, spec,     │  │ headless engine,   │  │ text, image, share   │
    │ patch, repair    │  │ bots × seeds,      │  │ review, queue for    │
    │ → Claude API     │  │ render for visual  │  │ human moderators     │
    └──────────────────┘  └────────────────────┘  └──────────┬───────────┘
                                                             │
                                           ┌─────────────────▼───────────┐
                                           │ admin: moderation console,  │
                                           │ eval dashboards, templates  │
                                           └─────────────────────────────┘
```

### 9.3 Workflows and task queues

| Workflow | Activities | Queue | Notes |
|---|---|---|---|
| `CreateGame` | `safety.input`, `brief.draft`, `spec.fromTemplate` or `spec.write`, `spec.validate`, `spec.repair`*, `assets.resolve`, `ReviewVersion` (child), `build.bundle` | `gen`, `playtest` | Emits progress events; idempotent per request id |
| `EditGame` | `safety.input`, `edit.route`, `edit.patch`, minimality check, `spec.validate`, `ReviewVersion`, `build.bundle` | `gen` | Model-free edits skip straight to `ReviewVersion` |
| `ReviewVersion` | `review.static`, `review.reach`, `review.text`, `review.playtest` (fan-out by bot × seed), `review.render`, `review.visual`, `review.regress`, `review.verdict` | `playtest`, `moderation` | Pure given the version id; results cached by spec hash |
| `ShareRequest` | server `ReviewVersion` (authoritative), notify grown-up, wait for approval (signal, 14-day timeout), human review for public gallery, publish | `moderation` | Approval is a Temporal signal from the parent or teacher dashboard |
| `ReportGame` | snapshot, unpublish pending review if threshold reached, queue for moderator | `moderation` | Reports from preset reasons only |
| `DeleteChild` | soft-delete, revoke shares, purge after 30 days, purge from evals | `admin` | Parent-initiated; audited |

The playtest farm is stateless Node workers running the engine; a version's playtests fan out as one activity per (bot profile, seed) batch. Results are cached by spec hash, so unchanged versions (undo, redo, restore) don't re-run.

### 9.4 Data model (Postgres, abbreviated)

```text
guardians        id, email, consent_method, consent_at, region, plan
children         id, guardian_id, nickname, age_band, settings jsonb, created_at, deleted_at
teachers         id, school_id, email, verified_at
classes          id, teacher_id, name, join_code, settings jsonb
class_members    class_id, child_id, roster_source
games            id, owner_child_id, title, template, current_version_id, remix_of_version_id, visibility
versions         id, game_id, n, parent_version_id, spec_hash, spec_url, ops jsonb, request_text_redacted,
                 author ('you'|'boo'|'lumen'|...), model, cost_micros, created_at
reviews          version_id, verdict, blocking, warnings, findings jsonb, engine_version, ms
playtest_runs    id, version_id, bot, seed, result, seconds, deaths jsonb, stuck jsonb, trace_url
shares           id, version_id, audience ('family'|'class'|'gallery'), requested_at, approved_by, approved_at, state
moderation_items id, subject (version|text|asset|report), reason, auto_result jsonb, state, reviewer_id, decided_at
remix_edges      parent_version_id, child_game_id, created_at
assets           id, kind, finish, tags, license, review_state
reactions        game_id, child_id, kind (preset), created_at        -- no free text
audit_events     id, actor, action, subject, at, meta jsonb           -- append-only
usage_daily      child_id, day, minutes, games_created, edits, model_cost_micros
```

Versions are immutable. The spec itself lives in object storage keyed by its hash (identical specs are stored once); Postgres holds metadata, ops and review. Undo moves `current_version_id`, and a new edit from an older version creates a new version whose `parent_version_id` is that older one, so history is never lost (the prototype does the same).

### 9.5 Dashboards

- **Parent:** each child's games and versions, time per day, share requests to approve, what the ghosts blocked or changed and why, safety settings, data export and delete. The scratchpad's `parent.html` is a first draft.
- **Teacher:** class roster, assignments with a starting point and brief, every student's versions and Lumen findings, share approvals within the class, a class gallery, CSV export of progress.
- **Moderation console (staff):** queue by risk, the game playable in place, the diff since the last approved version, text highlighted, decision buttons with preset reasons, and audit.

---

## 10. Kids' safety and privacy

This section describes the plan, not legal advice. It needs review by a children's privacy lawyer before launch.

### 10.1 Laws and standards

- **COPPA (US, under 13).** Verifiable parental consent before collecting personal information; a direct notice to parents; data minimisation; parental access and deletion; reasonable security; retention limits. The FTC's amended COPPA Rule (published 2025, compliance by 2026) adds a written security programme, written retention policy and separate consent for disclosures to third parties; the details need confirming against the final rule. Consent method: card verification of the parent at sign-up or a government ID check through a provider, with "email plus" only if counsel approves it for our data uses.
- **GDPR-K and UK Age Appropriate Design Code.** Parental consent under the member state's age of digital consent (13 to 16); high privacy by default; no profiling or nudges; a data protection impact assessment; geolocation off; clear explanations for children. The UK Children's Code standards (default settings, transparency, detrimental use of data, nudge techniques) map directly onto the product rules below.
- **Schools (US).** FERPA (school official exception, school controls the records), state student privacy laws such as California's SOPIPA (no targeted ads, no profiles, no sale, deletion on request), and signing the Student Data Privacy Consortium's national data privacy agreement. Under COPPA, schools can consent on parents' behalf only for the educational context, so class accounts carry no features outside it.
- **Other markets** (Canada's PIPEDA and Quebec Law 25, Australia's Privacy Act changes) are later and need their own review.
- **Certification.** Aim for a kidSAFE or iKeepSafe COPPA seal and a Common Sense Privacy rating before school sales.

### 10.2 Product rules

- **No open chat.** Kids talk only to the ghosts. Other players can send preset reactions (a heart, "I finished it!", "So hard!"), never free text.
- **No ads, no in-game purchases, no loot boxes, no streaks, no "come back or lose it" mechanics.** The only thing for sale is the plan, bought by a grown-up.
- **Minimal data.** For a child: nickname (from a generated list by default), age band (not birth date), and their games. No photos, voice recordings, location or contacts. Speech input, if enabled, is transcribed without retention.
- **Model data.** Calls to Claude go through Anthropic's commercial API, whose terms don't use our data for training by default; retention settings need confirming for children's data. Children's games and messages aren't used to train any model. Opted-in, anonymised pilot data may become eval items, with separate consent.
- **Sharing ladder.** Private → family (grown-up approves) → class (teacher approves) → public gallery (grown-up approves and a human moderator reviews). Each share is of a specific version; later versions need approval again.
- **Reporting.** Any game in the gallery can be reported with preset reasons; reports from several accounts unpublish automatically until a moderator decides.
- **Time.** Daily limits set by parents, with a gentle stop that saves work. No infinite feeds; the gallery shows a fixed curated selection.
- **Transparency for kids.** The ghosts say when they changed something and why, in plain words, and say when they can't do something.
- **Audit.** Every moderation decision, approval, consent and deletion is in an append-only log available to the parent for their child.

---

## 11. MVP and roadmap

> Superseded (2026-12-24): build-plan.md sections 4 and 5 are the delivery plan of record.

### 11.1 MVP (about 12 weeks for a small team, web only)

Goal: a family pilot of 50 to 100 children aged 7 to 12, plus 3 to 5 classrooms, to measure whether kids make, finish and share games, and whether parents approve.

In:

- Engine + player with platformer, catch, maze, runner and quiz primitives; Canvas 2D renderer; keyboard and touch.
- Five templates (Star hop, Cookie catch, Lantern maze, Rooftop run, Ask me anything) with knobs.
- Studio as in the scratchpad: talk to Boo, starting points, knobs, versions with undo, recipe view, Lumen's panel with fixes, watch Lumen play, remix, share.
- Generation: template-based new games and typed edits (Haiku 5.5 routing, Sonnet 5.5 patches); no free-form `spec.write` yet.
- Review: static checks, reachability for platformer and maze, catch and runner checks, `planner`, `kid-9` and `greedy` bots, contrast checks, text safety, regression and pinned replays.
- Accounts: parent sign-up with verifiable consent, child profiles, teacher accounts with class codes.
- Sharing: family and class with approval. No public gallery.
- Parent and teacher dashboards (basic). Eval harness with the first golden sets.

Out: mobile apps, public gallery, generated assets, scripting, physics bodies, multiple levels per game (one level plus an end screen), voice input.

### 11.2 Phases

| Phase | Adds |
|---|---|
| 1. Pilot (MVP) | As above. Measure: first-session completion, games per child, edits per game, share rate, parent approval rate, Lumen recall on `broken-specs`, cost per active child |
| 2. Family launch | Free-form `spec.write` for ideas without a template; multi-level games; story, pet and puzzle templates; rigged cast animations; constrained vector sprites; point-at-the-game edits; iPad and Android apps (Expo); public gallery with human review; family plan billing |
| 3. Schools | Assignments, rubrics and class galleries; roster sync (Clever, ClassLink, Google Classroom); district data agreements; teacher review queues; curriculum-linked templates (quiz, maths and reading games) |
| 4. Depth | Block scripting for 11 to 12; physics primitives (Rapier); tiny RPG template; remix suggestions back to the original; generated art with a style lock (if a suitable provider is found); localisation (Spanish first, by demand) |

### 11.3 What to build first

1. `@wishbox/spec` and `@wishbox/engine` with deterministic tests (golden traces: a spec, a seed and an input log must produce a byte-identical state hash on Chrome, Safari and Node).
2. `@wishbox/review` with the `broken-specs` set, so Lumen's recall is measured from day one.
3. Templates and knobs, then the studio, then generation, in that order. Generation is the easiest part to demo and the hardest part to make reliable, so it goes last, on top of a runtime and review that already work.

---

## 12. Open questions

> Several of these are now decided (engine-flexibility.md section 13); question 5 is answered by decision 5 there.

1. **Ages and devices.** Is 7 to 12 the right first band, or should the pilot focus on 8 to 11? Which devices do pilot schools actually use?
2. **Family vs school first.** Families buy faster; schools validate the learning case and bring scale but need agreements and roster integrations. The MVP supports both lightly; which one gets the next 3 months?
3. **Consent method and budget.** Card check, ID check or both? Which provider?
4. **Anthropic's policies for products used by minors.** What they require, and whether any of our planned uses (for example screenshot review) need extra steps.
5. **Image generation.** Do we want generated art at all, given the cast and library? If yes, which provider, with which terms for children's products?
6. **Speech input.** On-device transcription only, or a provider with zero retention? Is it needed for 7-year-olds who type slowly?
7. **Public gallery.** Is a public gallery worth the moderation cost in year one, or do family and class sharing cover what kids want?
8. **Remix defaults.** On by default within class and family, opt-in for public. Is that right for parents?
9. **Price.** Is $8 a month for a family right? Is there a free tier, and how small?
10. **Brand and entity.** Wishbox sits under GalleoApp, Inc. (as the footer says). The Wishbox name and cast were first designed for another product; confirm Wishbox is now this product's brand.
11. **The cast's roles.** Are Boo, Wisp, Mallow, Peaches, Fern, Lumen, Pages and Penny's game roles right (see `art-brief.md`), and should kids be able to rename them?
12. **Content line for "violence".** Stomping enemies and throwing stars are standard in kids' games. Where is the line, and who decides on edge cases?
