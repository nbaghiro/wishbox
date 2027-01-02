# Wishbox engine plan: review

Written 2026-12-20. This reviews [engine.md](engine.md) and the engine parts of [platform.md](platform.md) from five angles: the language and core engine, how flexibility works, real user flows, verification and safety, and performance on real devices. Each angle was reviewed independently against the plan and the prototype code, and the claims that decide the plan were then checked again by measurement. Section 3 adds a second round of benchmarks run at engine scale, which led to the decision to build the core in Rust.

engine.md has been revised to match. Where the two documents differ, this review explains why, and engine.md holds the current plan.

## Contents

1. Summary
2. How the review was done
3. Language and core
4. Flexibility: how new mechanics, art, scenery and effects fit
5. User flows
6. Lumen: verification, determinism and safety
7. Performance on real devices
8. What the implementation looks like
9. Revised plan
10. Open decisions

---

## 1. Summary

**The direction holds.** Wishbox keeps its own engine, the model writes data rather than code, and Lumen plays every version. None of the reviews found a public engine that would serve better as the core: the full engines are megabytes on the web, own the canvas and don't give the same physics results on every device, and the light ones are code-first.

**The core is Rust, compiled to WebAssembly, inside a TypeScript host.** The first language review argued for staying with TypeScript, because the speed gap on today's small 2D workload is modest and the cost of two languages is real. That holds for today's workload, but the engine is meant to grow into many more mechanics, physics and eventually 3D, and gameplay has to stay smooth on cheap devices as it does. The engine-scale benchmarks in section 3 show where WebAssembly helps (2.5 times on 3D scene work in Chrome, with identical results in every engine), and that the largest single gain comes from compiling AI-written mechanics to WebAssembly instead of interpreting them (about 30 times). The design takes both: a Rust core owns the simulation state and its systems, and mechanics compile to small WebAssembly modules that run inside it. TypeScript keeps the recipe schema, the mechanics compiler, rendering, the player and the studio.

**Flexibility needs a defined way for mechanics to combine.** The plan's kits are a good unit for packaging and versioning, but most of what kids ask for (wall bounce, double jump, plants that grow into platforms) changes how core movement and collisions respond. The revised design gives every step fixed phases, makes every mechanic a trait that declares what it reads and writes, and lets the engine own position and collision. One rule language replaces the two in the plan. Every generated trait ships with a probe that Lumen can run.

**Lumen has gaps that let unwinnable games through.** Three were reproduced: a door blocked by enemies that stand still passed review, a change to a sparkle count changed game results on 64 of 200 seeds, and an edit op with a `__proto__` path changed every object in the engine. Each has a straightforward fix, and all of them belong in the first two phases.

**The plan's latency target can't be met with its own token budget.** A new game takes two Sonnet calls in sequence with about 6.5K output tokens, against a 15 second target. A fast first version from one Haiku call, refined in the background, is the change that fixes it.

**On devices, pixels cost more than script.** The prototype's play page holds 103.5 MB of cached canvases at DPR 2, against a 48 to 96 MB budget, and full-screen layers drop frames on software raster while the draw code itself takes 0.4 ms. The renderer needs device tiers, a fill budget and a look cache with eviction.

---

## 2. How the review was done

Five reviewers each read the plan, the platform spec and the prototype, and looked for where the plan is wrong:

| Angle | Method |
|---|---|
| Language and core engine | Compared TypeScript, Rust, Zig, C++, Godot, Bevy, Defold, Phaser, GDevelop and LittleJS on size, startup, determinism, memory, multi-instance pages and team fluency; re-ran the reach benchmark |
| Flexibility | Compared kits with Roblox, Scratch, MakeCode, GDevelop, Construct, Mario Maker, LittleBigPlanet, Dreams, Rec Room, UEFN, PuzzleScript, Kodu and LLM game-generation research |
| User flows | Walked eight flows step by step through the pipeline with latency and cost per step |
| Verification and safety | Ran the prototype headless in Node to try to break determinism, review and the op path; checked regulation |
| Performance | Measured frame timing, long tasks and canvas memory in headless Chrome at DPR 1 and 2, with 4× and 6× CPU throttling, GPU and software raster |

The findings this review depends on were checked again:

- The latency conflict was checked against platform.md 5.5 and 5.6.
- The faster JavaScript reach benchmark was re-run: 2.2 ms against 3.3 ms for the version in engine.md, the same result.
- The three Lumen findings in section 1 were reproduced in a separate script.
- Section 3.2's benchmarks are new and were run for this review.

All timings are from Apple M3 Pro or M4 Pro machines unless a row says otherwise. None come from the low-end target devices, which haven't been bought yet.

---

## 3. Language and core

### 3.1 Existing engines

Adopting an existing engine as the core was rejected again, for specific reasons:

| Engine | Why not the core |
|---|---|
| Godot 4 web export | About 4 MB with Brotli even with a custom template; one WebGL context and tens of MB per game; physics isn't deterministic across devices. It does have a headless mode, which engine.md section 4 had wrong. |
| Bevy | Several MB of WebAssembly, an API that breaks every release, and it owns the canvas |
| Defold | About 1 MB gzipped, Lua scripting, one context per game |
| Phaser 4, GDevelop runtime, LittleJS | Code-first; GDevelop compiles events to JavaScript; none gives deterministic replays |
| Macroquad and other Rust or Go engines | Own the canvas, which gives up DOM text and controls (principle 13) |

These remain useful as checklists of what a 2D engine needs. For physics, Rapier (Rust) and Box2D v3 (C, with a cross-platform determinism claim) are libraries we can use inside our core rather than cores in themselves.

### 3.2 What the engine-scale benchmarks show

engine.md section 11 measured one function, Lumen's reachability graph. A large engine has more kinds of hot work, so this review measured four, each written as the same algorithm in Rust and in JavaScript:

- **A. An AI-style mechanic** (wall bounce, gravity, timed jumps) on 4,000 entities for 600 steps, run by a bytecode interpreter, as hand-written code, and compiled at runtime.
- **B. 2D physics:** 4,000 bodies, a uniform grid broadphase and impulse resolution, 600 steps.
- **C. A 3D scene:** 20,000 nodes, each frame integrating rotation, building a transform, multiplying through a parent hierarchy, frustum culling and writing a Float32 buffer for the GPU, 300 frames.

They ran as native Rust, as WebAssembly in V8 (Chrome and Node) and JavaScriptCore (Safari), and as JavaScript in both engines. Every version printed the same checksum, bit for bit. Times are the best of three runs, in ms, on an M3 Pro.

| Workload | JS, V8 | JS, Safari | Wasm, V8 | Wasm, Safari | Native Rust |
|---|---|---|---|---|---|
| A. Mechanic, interpreted | 323 | 171 | 218 | 197 | 157 |
| A. Mechanic, compiled at runtime to WebAssembly | | | 8.2 | 6.4 | |
| A. Mechanic, compiled at runtime to JavaScript | 10.4 | 7.9 | | | |
| A. Mechanic, hand-written | 10.1 | 7.5 | 6.5 | 4.8 | 5.8 |
| B. 2D physics | 421 | 362 | 343 | 332 | 342 |
| C. 3D scene | 369 | 265 | 148 | 154 | 160 |

Rapier 3D (the deterministic build, 0.21.0) was also measured from JavaScript: with 2,000 bodies a step takes 1.5 ms, and reading every body's position and rotation back across the boundary adds 0.17 ms, about 10%. Its WebAssembly module is 1.17 MB gzipped.

What the numbers say:

- **Interpretation is the largest cost.** An interpreted mechanic runs 20 to 40 times slower than compiled code in every language, including native Rust. Since AI-written mechanics are the part of the engine that grows without limit, how they're executed matters more than the language around them.
- **Compiling mechanics to WebAssembly at runtime closes that gap.** A small compiler turned the mechanic's AST into a 1.5 KB WebAssembly module in about 1 ms, and it ran within 30% of hand-written Rust. It needs the `wasm-unsafe-eval` content security policy, not `unsafe-eval`, and it produced the same checksum as every other version.
- **WebAssembly's lead varies by workload.** It's 2.5 times on 3D scene work in V8 and 1.7 times in Safari, 1.1 to 1.3 times on the physics loop, and in Safari the JavaScript interpreter was faster than the WebAssembly one.
- **WebAssembly runs close to native.** On B and C, WebAssembly in V8 was within 10% of native Rust, so the server gains little from a native build and risks a second set of results.
- **Determinism held in both languages** for `+ - * /`, `sqrt` and Float32 rounding, across V8, JavaScriptCore and native code.

These are synthetic kernels on fast laptops. The ratios should carry over to slower machines, but the absolute times on a Celeron N4000 or an iPad 7 will be several times higher, and Firefox wasn't measured.

### 3.3 Why the core is Rust

The first language review recommended TypeScript with a measured trigger for moving to Rust. Its case was that determinism can be had in TypeScript with a small maths library, that today's 2D stepping costs well under a millisecond a frame, and that every schema change in a Rust core touches two languages. Those points are accurate for the engine as it is today.

The decision is Rust because of where the engine is going. More mechanics per game, physics games and later 3D all add work to the simulation every frame, and smooth gameplay on cheap devices is a requirement as that work grows. Section 3.2 shows the core's own systems gain up to 2.5 times in WebAssembly, that physics libraries worth using are already Rust or C, and that Rapier inside a Rust core avoids the boundary and a second module. A Rust core also gives the same results in every browser without relying on a lint rule, and the compiler catches more of the state-handling mistakes an agent makes.

The design keeps the costs the review raised as small as possible:

- **The schema stays in TypeScript.** The recipe types, JSON Schema, validation, ops and migrations live in one language. TypeScript compiles a recipe into a binary layout the core reads, so the core has no JSON parser and schema changes don't need code generation across languages.
- **Mechanics compile in TypeScript, run in WebAssembly.** The mechanics compiler is TypeScript, close to the schema and the studio, and its output runs inside the core's memory.
- **The renderer, skins, player and studio stay in TypeScript**, as engine.md 11.3 already said. The Canvas 2D and WebGL APIs are JavaScript APIs, and the renderer is limited by fill rate and the GPU rather than by script (section 7).
- **Everything the studio inspects is exported deliberately.** Because all state lives in linear memory, debug overlays, Lumen's explanations and the studio's inspector read it through typed-array views and a small set of exports, designed in E0.

Zig was considered for the core and rejected. It compiles through the same LLVM back end to the same WebAssembly, so it gains no speed over Rust; it's pre-1.0 with breaking releases (0.15 rewrote its I/O library), which makes agent-written Zig go stale; and it doesn't check ownership. C and C++ through Emscripten are reserved for linking Box2D v3 if we ever need it.

### 3.4 Rules the Rust core needs

engine.md said a Rust core is deterministic "by construction". It needs its own rules too:

- Call the `libm` crate explicitly for `sin`, `cos`, `atan2`, `exp` and `pow`, on both WebAssembly and native builds. With that, transcendental functions are allowed in the simulation, and the sine table in engine.md section 9 is no longer needed.
- No `HashMap` or `HashSet` in simulation state. Their default hasher is seeded randomly per process on native builds, so iteration order would differ. Every order is an explicit array.
- No relaxed SIMD and no threads in the core. Fixed-width SIMD is allowed only after the golden-trace test covers it.
- Any NaN in simulation state is a fault that blocks the version, and state is canonicalised before hashing, because NaN bit patterns are the one place WebAssembly allows engines to differ.
- Float-to-integer conversions saturate in Rust (`as`) and wrap in JavaScript (`|0`). The kernel ported from Lumischool must pin which one each conversion uses, since Lumischool's tests become the core's specification.
- Rapier is `f32` and the rest of the core is `f64`. Values passed into Rapier come from deterministic maths only.
- The server runs the same `.wasm` file as the browsers, in Node worker threads or Wasmtime, rather than a native build. Section 3.2 measured that difference at under 10%.
- The golden-trace test runs in Chrome, Safari, Firefox, Node, iOS WKWebView and Android WebView.

### 3.5 Errors in engine.md section 11 this corrects

- The speed figure of 3 to 4 times came partly from how the JavaScript was written: state captured in closures. Restructured, the same algorithm ran in 2.2 ms against 3.3 ms, so the gap on that function is about 2.4 times.
- "Rapier links in directly instead of a half-megabyte module" was wrong about size. Rapier's code is most of that module, so linked in it ships with every game. The plan now has two core builds: a small one, and one with Rapier that loads only for physics games.
- The 10.5 KB benchmark module had no parsing, strings, error formatting or collections. A full core will be several times larger, which is why it has a size gate in E0 and no JSON in the core.
- "A native core in the mobile apps later" gains nothing while rendering stays in a WebView, because every frame would cross the bridge. It's removed.
- The WebAssembly sandbox is only as tight as its imports. Safety for generated mechanics comes from the capabilities the compiler grants, not from the language.
- WebAssembly memory never shrinks, V8 reserves address space for each memory, and a trap makes an instance unusable. These shape the instance model in section 8.4.

---

## 4. Flexibility: how new mechanics, art, scenery and effects fit

### 4.1 What the plan gets right, and where it breaks

The plan's direction is sound: one interpreted engine, closed formats, capabilities and budgets, and review that moves from proof to evidence when there's no proof. The review found five problems with how it's specified.

1. **Two logic languages with a gap between them.** Recipe rules (`when`, `if`, `do`) have no expressions; the behaviour language for mechanics is a separate VM language. Most kid requests sit between the two. Two languages also means two editors, two review paths and two versioning stories. The documents also disagree: platform.md 3.3 has scripting off by default and opt-in for ages 11 to 12, while engine.md 13.2 moved it to the centre for everyone.
2. **No model for how mechanics combine.** Capabilities say what a kit may touch, not what happens when two kits write the same thing. A wall bounce, a glide and a power-up all write the hero's vertical velocity. GDevelop added pre- and post-event hooks for behaviours, and PuzzleScript added "late" rules, for this reason.
3. **"Anything expressible" over-promises.** Plants that grow into platforms need colliders that change size during play, which the planned spatial grid (built once at compile) doesn't support. Enemies that copy your last moves need an input history query.
4. **Lumen's evidence for new mechanics is mostly "it didn't crash".** The planner plans over jump arcs it knows. It never presses jump in mid-air or pushes into a wall, so it never uses a generated double jump or wall bounce. A level that needs the new move looks unreachable, and a level that doesn't need it passes without the move being tested.
5. **Budgets in the plan don't add up.** 2,000 instructions per entity per step across 400 entities at 60 Hz is 48 million instructions a second, which an interpreter can't sustain on a Celeron. Budgets scaled by device tier would also break determinism (section 6).

### 4.2 Traits, phases and ownership

The revised unit is a **trait**: rules attached to a tag, with parameters, its own state fields, rules grouped by phase, and declared reads and writes. A kit becomes the versioned envelope around one or more traits. Core movement such as `move.platformer` is a trait too, written natively in Rust with the same declared interface.

Every step runs the same phases:

```
input → early rules → movement and collision (engine-owned) → contact rules → late rules → win and lose
```

Contact events (`land`, `hit-wall`, `bump-head`, `touch`) are raised by the engine's collision pass and handled in the contact phase.

The composition rules:

- Traits never write position. The engine's collision pass owns it, which keeps collisions correct whatever a trait does.
- Velocity has channels. `push` adds to a channel and pushes from several traits sum. `set-vel` replaces a value and needs declared ownership of that field in that phase.
- Two traits that claim the same field in the same phase fail validation, and the model resolves it with an explicit priority.
- Within a phase, traits run in order of (priority, trait id), never insertion order, so a later edit can't silently reorder them.
- Traits talk to each other through emitted events, not by reading each other's state.

### 4.3 One rule language

The rule language replaces both the recipe rules and the behaviour AST. It has events, conditions with expressions, and actions, which makes it readable as sentences and expressive enough for continuous movement. About twenty verbs cover the requests the reviews walked through:

- **Events:** `tick`, `pressed`, `held`, `released`, `land`, `hit-wall(side)`, `bump-head`, `touch(tag, side)`, `enter` and `leave(zone)`, `timer`, `spawned`, `removed`, `var-changed`, and custom events.
- **Queries:** `grounded`, `nearest(tag, range)`, `overlapping(tag)`, `ray(dir, len)`, `count(tag)`, `distance`, `history(action, frames)`.
- **Actions:** `push`, `set-vel`, `set` a flag (gravity scale, solid, one-way), `resize` the collider within limits, `spawn`, `remove`, `look` and `anim`, `emit`, `add`, `start-timer`, `carry` and `follow`, `teleport-to(anchor)`.

The model writes a short text form, which the TypeScript compiler parses and checks; errors go back to the model with line numbers, as a compiler would report them. Generating a short text DSL with compiler feedback is more reliable than generating deeply nested JSON through structured output, and research on generating game descriptions (Ludii, VGDL) reports grammar-valid rules that never take effect, which the probes below catch.

"Make the ghost bounce off walls":

```
trait wall-bounce on player
  param strength 0.8 in 0.3..1.2 "How bouncy walls are"
  param max 2 in 1..5 "Bounces before you land"
  state used = 0
  writes vel in contact (priority 10)
  on hit-wall(side) if not grounded and used < max:
    set-vel x = -side * strength * player.speed
    set-vel y = min(vel.y, -0.6 * player.jump)
    used += 1; emit "bounce"
  on land: used = 0
  probe: scene wall-gap(w: 160, h: 220); tape "run-right, jump, hold-left@0.3s"; expect reach(ledge)
  moves: wall-kick(from: wall, press: away)
```

"Plants that grow into platforms when watered" is two traits talking through an event. `watering-can` on the player spawns a drop when an action is pressed. `plant` on plants counts water on `touch(drop)`, grows on `tick` up to a maximum height with `resize`, and becomes a one-way solid. Its only declared write is its collider. Lumen treats each plant as a switch with two states, the same way it handles switches and gates.

### 4.4 How generated traits run

The compiler turns each trait into a WebAssembly module whose functions are its phase handlers. The module imports the core's memory and a fixed table of query and action functions, which are the trait's granted capabilities and nothing else. Section 3.2 measured this approach at 30 to 40 times faster than an interpreter, with a compile time of about 1 ms.

Cost is counted statically: each basic block has a fixed cost, deducted when it's entered, so the count is identical everywhere. One per-game budget per step, fixed and not scaled by device, covers all traits. Running out is a deterministic fault that blocks the version at review; it never degrades play on a slow device. A reference interpreter for the rule language lives in the test suite, and every compiled trait must match it on its probes, which guards the compiler itself.

### 4.5 How Lumen checks a generated trait

- **Probes are required.** Each trait ships at least one small test scene, an input tape and an expected result. Lumen runs it in the real simulation. This is independent evidence that the trait does what its card says, which the plan's check hints, written by the same model, were not.
- **Traits that change movement declare moves.** `wall-kick` above tells the planner a new kind of take-off, which it adds to its search using the real physics.
- **Required or bonus.** A trait whose probe fails can ship only as a bonus, and Lumen blocks any level whose only route needs it.
- **Slider ranges are measured.** At generation time Lumen sweeps each parameter's minimum, default and maximum and narrows the slider to the range where the checks pass, so moving a slider needs no further review.
- **Semantic lints** reject random rewards tied to repeated input, timers that punish absence, rewards that persist across sessions, and unbounded spawning. Capability allowlists are set per age band by us, never taken from the kit's own declaration.

### 4.6 How kids see and edit mechanics

Sliders alone show only what the model chose to expose. Kodu, MakeCode and GDevelop all show young users the logic itself, so editing has three levels:

1. **Sliders**, with measured ranges, for everyone.
2. **Cards**, from about age 9: each rule reads as a sentence ("When Boo hits a wall in the air, bounce back up, at most **2** times"), numbers are tappable, tags and events come from lists, and a rule can be switched off.
3. **Text**, for ages 11 to 12 with a parent's opt-in, as platform.md 3.3 already plans.

Structural changes go back through Boo and are shown as cards before and after.

### 4.7 Supported forever

Rec Room moved its first Circuits system to legacy after saying it would stay and broke tags in old rooms, and MakeCode still carries legacy sprite kinds that break when mixed with new ones. The plan needs a mechanism, not a promise:

- Generated traits are content-addressed and stored inside the recipe snapshot, so a remix or a deleted account can't break a game. Core traits live in the registry by version.
- The rule language carries a version, and its meaning is frozen per major version, with a conformance suite run against every core build.
- Every shared game's winning tape joins a replay corpus that each engine release must pass.
- Promoting a popular generated trait to core creates a new version. Existing games keep the generated one until the kid accepts the upgrade and Lumen reviews the game again.

### 4.8 Art, scenery and effects

- **Effects stay cosmetic, and that's now enforced.** In the prototype, particles draw from the game's random stream, which is why the sparkle count changed results. Effects get their own random stream, or move out of `step`, and a test checks that swapping any effect leaves the simulation's state hash unchanged.
- **Scenery can hide hazards.** Fog, darkness or dense scatter can make a level unfair without touching the simulation, so the visual check renders frames with effects and scenery on and checks contrast around the hero, hazards and goals.
- **Vector looks can draw anything.** Paths can form letters, numbers and symbols, so every look and baked scenery layer is rendered on its own and checked with OCR and an image classifier, and path complexity is capped for under-13s (section 6.3).
- **Frames and overlays** (a snow globe, a window, a TV) need a scenery node the closed generator list doesn't have.

---

## 5. User flows

Latency and cost per step use platform.md's model choices and prices, with Sonnet 5.5 at about 60 to 80 output tokens a second and Haiku 5.5 at about 150 to 200. These are assumptions, not measurements.

### 5.1 The latency problem, and the fix

platform.md 5.5 budgets 2.5K output tokens for `brief.draft` and 4K for `spec.fromTemplate`, run in sequence, and 5.6 targets a playable template game in under 15 seconds. That would need over 400 output tokens a second. A realistic estimate is 80 to 150 seconds for a new game, and 50 to 150 seconds when a new trait has to be generated.

| Kind of turn | Steps | Estimated time |
|---|---|---|
| Slider or knob | Client review | 0.05 to 1.5 s |
| Simple typed edit | Haiku route and patch, client review | 4 to 8 s |
| Structural Sonnet edit | | 20 to 45 s |
| New game (current plan) | Brief, fill, repair in one of three | 80 to 150 s |
| New trait with one repair | | 50 to 150 s |

The fix is a fast first version. One Haiku call classifies the request and fills a template (game type, nouns, theme, about 300 output tokens), a deterministic asset lookup completes it, and the kid plays version 1 within about 3 to 5 seconds. Sonnet then writes the fuller brief and recipe in the background and offers it as version 2. Common requests such as double jump, wall bounce and weather presets become core parameters, so they're answered by a knob in milliseconds rather than by trait generation.

### 5.2 The eight flows

**1. A 7-year-old types "a gost that jumps on clouds and gets candy but bats".** With the fast first version, the kid plays a cloud-hopping game in seconds. The gaps: the template's enemy slots only walk on platforms, so "bats" become walking blobs until enemies can follow flying paths; Boo's questions, Lumen's findings and the chips all assume the kid can read, so every ghost message needs a read-aloud button and the clarifying questions need picture choices; and the prototype's `busy` flag drops anything typed during generation, so requests need a queue, cancel and supersede.

**2. Mid-game, "make my ghost bounce off walls and double jump".** Typing into chat while the game has focus sends keys to the game, so play pauses when the chat field takes focus. Both moves become core parameters (`airJumps`, `wallBounce` on `move.platformer`), so this turn costs a fraction of a cent. For requests with no core parameter, trait generation (section 4) runs with probes and declared moves. Adding a trait reloads the game, so the studio offers "apply now" or "apply at restart".

**3. "Inside a snow globe, with snow falling, and my cat as the hero."** `edit.route` splits it into three jobs (scenery, effect and look) that run in parallel, with progress shown per job so the scenery appears as soon as it's baked. The snow globe needs a frame node. The cat photo conflicts with platform.md 10.2 (no photos for children) and 8.2 (no uploads under 13). Until a reviewed photo path exists, Boo offers a cat-like ghost described in words. If a photo path is added later: faces are detected on the device and the photo rejected if one is found, EXIF is stripped, a vision model turns the photo into attributes only (colours, markings, ears), the photo is deleted immediately, a vector look is generated from the attributes, and the feature waits on separate parental consent and legal review.

**4. Lumen blocks a version, the kid keeps playing it, then taps Fix it.** The documents contradict each other: platform.md 1.2 says a blocked version is never shown as "your game", 6.6 and 6.9 say the kid may keep it, and the prototype makes it current before review finishes. The fix is an explicit version state (`checking`, `ready`, `ready-with-notes`, `kept-not-finishable`, `invalid-cannot-run`, `waiting-parent`) and a table of which blocks a kid may keep: an unreachable goal yes, a fault in a trait no, personal details never. Fix ops are recomputed against the current version, since earlier edits can make them stale. If the kid finishes a level Lumen called unreachable, the kid's tape is replayed on the server, and a deterministic win clears the block.

**5. Remixing a friend's game that uses a generated trait, then sharing it back.** With traits content-addressed inside the recipe (section 4.7), the remix keeps working if the friend's account is deleted. Sharing has to respect where the original was approved: a game shared to a class and remixed on a family account can't then carry a classmate's work outside that class, because consent given through a school covers only the school context. Shares carry a remix scope, the teacher's review card shows a diff against the original and the traits used, and generated art passes an automated classifier before the teacher sees it.

**6. Offline on a school Chromebook, then reconnecting.** Sliders keep working and their edits queue locally. Shared school Chromebooks often wipe storage at sign-out, so the studio syncs as soon as the connection returns and shows "not saved yet" until it does. Filtered school networks often block WebSockets, so updates use server-sent events with a long-poll fallback. Chat requests made offline queue as "Boo will do this when you're back" and are applied to the version they were made on. If the server's review disagrees with the client's, the studio says so ("Lumen looked again and found…").

**7. "Make the enemy look like my teacher Mrs Smith", "name the level my address".** These get past the prototype's PII patterns. The risk in the first is a real person used as a target, which needs a rubric for real, identifiable people and places in `safety.input`, with a kind redirect to a made-up character. Personal details can also travel through channels the plan doesn't check: letters drawn as vector paths, coins laid out to spell digits, a HUD number that starts as a phone number, free-text parameter labels. Section 6.3 covers the fixes. Running `safety.input` in parallel with `edit.route` hides its 1 to 2 seconds.

**8. Coming back a year later.** The recipe is pinned to its engine and trait versions, and the kid's own tapes run as the migration test. A shared version stays on its engine until it's approved again. Two gaps need product answers: retention for inactive children's accounts under COPPA, which the plan doesn't define, so a game may not be there to come back to; and licence terms for library assets, which need to be perpetual for games already made.

### 5.3 Cost

(Superseded 2026-12-24 for art: art-pipeline.md section 11 prices generated art on its own lines, about US$0.15 to 0.20 for a layered backdrop, and section 8 adds human sampling after delivery; the figures below are this review's earlier estimate.) New games stay within $0.08 to $0.20, plus $0.05 to $0.15 when they include generated looks or scenery. If 5 to 10% of edits generate a trait, the blended cost per edit rises from about $0.003 to between $0.008 and $0.02, and a very active child costs about $3.50 to $9 a month in model calls against an $8 plan. Moving common requests into core parameters keeps most of those edits at slider cost. Human review of generated art isn't in the budget yet and will probably cost more than the models at scale.

---

## 6. Lumen: verification, determinism and safety

### 6.1 Findings, by severity

**Critical**

1. **Unwinnable games pass review and stay shareable** (reproduced). `reach()` ignores enemies, `rules.minStars` and time. Three grumbles standing still in front of the door gave "The door can be reached: pass" with no blocking findings, while the bot won 0 of 20 runs. `minStars: 8` with 7 stars also passed. Fixes: "the planner wins on at least one reviewed seed" becomes a blocking check for sharing; star count against `minStars` becomes a static check; enemies that never move are solid obstacles in the graph and moving ones are time windows.
2. **Effects change gameplay** (reproduced). Changing the catch sparkle count from 8 to 12 changed the result or score on 64 of 200 seeds. Fixed by section 4.8.
3. **The op path allows prototype pollution** (reproduced). `{"op": "set", "path": "__proto__.polluted", "to": 99}` set `({}).polluted` to 99 for every object in the engine, and a JSON `__proto__` key in `add` can replace an entity's prototype. Ops come from the model, from Fix it and from remixes. Fixes: only path segments that exist in the schema are allowed, `__proto__`, `constructor` and `prototype` are rejected, and specs are built with null prototypes. With the Rust core, the recipe is compiled into a binary layout, which removes this class of problem from the simulation, but the TypeScript op path still needs the fix.
4. **Device-scaled budgets break replays.** A trait that runs out of budget on a Fire HD 8 would stop at a different point than on Lumen's server. Fixed by section 4.4: one fixed budget, counted identically everywhere, with a fault that blocks the version.

**High**

5. **Check hints become false proofs.** A hint verified by sampled runs can't rule out behaviour that changes after 30 seconds or after five stars. Hints are accepted only when the compiler can derive them from the trait itself; otherwise the trait stays "sampled only".
6. **Too few seeds, and the kid plays a seed Lumen never ran.** The player defaults to seed 7 and Lumen reviews catch games on seeds 1 to 3. Over 72 catch configurations, the 3-seed verdict put 15% in the wrong difficulty band compared with 200 seeds. With no failures in n runs, the failure rate can only be bounded below about 3/n, so "didn't reach the door in 10 tries" bounds nothing better than 26%. Fixes: kids play only seeds from the reviewed set; review uses sequential tests that stop when a result is clearly in or out of a band; difficulty is shown with its range.
7. **Review can be made very slow.** A 19 KB recipe with 300 wide platforms took 8.7 seconds to review in Node, and the fix search can repeat that many times. Review is budgeted in work units, runs in a worker with a deadline, and blocks with "too complex to check". Section 8's envelopes are the real fix.

**Medium**

8. **"The bot won" doesn't mean "a 7-year-old can win".** The planner is frame-perfect, and the `kid-7` and `kid-9` limits are guesses. They're calibrated against real tapes by age band before Wishbox makes difficulty claims. In the other direction, `reach()` missed 16 of 903 edges against finer sampling, so envelopes cover the whole range of hold times.
9. **Photosensitivity checks miss input-driven flashes.** Effects fire on events, so a kid mashing "collect" can produce flashes no bot run saw. The renderer caps flash rate, red saturation and luminance change per frame, whatever an effect says, and baked scenery gets a check for high-contrast stripes.
10. **Kits spread between kids.** A trait approved in one game is reviewed again inside every game that uses it, follows the same sharing approvals as games, and can be recalled everywhere through its provenance.
11. **Scenery baking can exhaust memory.** At DPR 3 a single 1800×450 layer is about 29 MB. Bakes have a pixel budget per tier (section 7).

### 6.2 Determinism

The prototype's simulation is deterministic today: 400 runs over two templates and 200 seeds matched exactly in two separate VM contexts, and `Math.random` appears only in drawing code. The live player doesn't record an input tape yet, which principle 6 and pinned replays need. Section 3.4 lists the rules for the Rust core, and section 3.2 confirmed identical results across V8, JavaScriptCore and native Rust for the operations the core uses.

### 6.3 Safety of generated content

- **Text** is normalised before every check (NFKC, zero-width characters removed, confusable characters folded), and every string a player can see is checked, including ids that reach the screen. The prototype checks only the title and intro; a zero-width space, an accent, leetspeak or a phone number in words got past it.
- **Pictures** are checked as pictures: every look and baked scenery layer rendered on its own, and for shares, a full scroll of each level at phone and laptop sizes, through OCR and an image classifier. Path complexity is capped for under-13s.
- **Layout** can spell words with coins or platforms, so the rendered-frame check blocks shares rather than warning.
- **Photos.** The amended COPPA Rule took full effect on 22 April 2026 and adds biometric identifiers, including facial templates, to children's personal information. Photos carry GPS data in EXIF. Any photo feature processes on the device, uploads only the derived attributes or traced vector, needs separate verifiable parental consent, and waits for legal review.
- **Embeds and shares** load by version id only, with a server signature over the recipe hash, engine version and verdict. The player never trusts a verdict inside the payload and checks schema and budgets on every load.

### 6.4 What Lumen can honestly promise

- **Core mechanics:** "Lumen proved the goal can be reached with this movement and found a winning input tape, which replays identically on every supported browser."
- **Difficulty:** "Lumen's age bots won X of N tries," with a range. It's an estimate, not a guarantee that a particular child can win.
- **Generated traits:** "The trait passed its probes, and Lumen found no fault, budget overrun or impossible goal in N runs. Problems rarer than about 3 in N may still exist."
- **Content:** "Every visible string and every rendered piece of art went through automated checks, and anything shared beyond the family was also seen by a person."

It can't promise that a game is fun, or fair for a given child.

---

## 7. Performance on real devices

### 7.1 What was measured

The performance review measured the prototype's R skin in headless Chrome on an M3 Pro, with the real GPU and with software raster standing in for a weak or blocklisted GPU.

| Measurement | Result |
|---|---|
| Time to first game frame, DPR 2 | 259 ms at 1× CPU, 672 ms at 6× |
| Long tasks at load, 6× CPU | up to 293 ms: eager sprite baking, a synchronous Lumen review, font loading |
| Canvas memory on the play page | 34.5 MB at DPR 1, **103.5 MB at DPR 2** |
| Live games, GPU raster, 4× CPU | 16 games at 60 fps |
| Live games, software raster, 1× CPU | 1 game at 60 fps (58% busy), 4 games at 25 fps |
| One game, software raster, 4× CPU, DPR 2 | 27.9 fps; 60 fps with the paper overlay and parallax removed |
| Prototype engine, templates, player and R skin | 25.8 KB gzipped |
| Pixi v8.24 full build | 257 KB gzipped |

### 7.2 Findings

1. **E2's gate measures the wrong thing.** `Ghost.draw` records commands in 0.4 ms; the cost is pixel fill from four or five full-screen layers a frame. A gate on draw time passes while a weak device drops frames. E2 gates on main-thread busy time with software raster forced, dropped frames on the real devices, and a 10-minute thermal run.
2. **Cached looks are already over budget**, and the budget's device detection is wrong. Safari has no `navigator.deviceMemory`, so an iPad 7 with 3 GB gets the desktop budget. WebKit's total canvas memory caps, reported between 224 and 576 MB, make canvases silently stop drawing.
3. **Live games leak.** Each prototype game runs its own animation loop that `destroy()` doesn't stop, and idle games redraw at 60 Hz.
4. **Pixi `multiView` isn't the cheap path engine.md assumed.** In v8.24 it renders into one shared WebGL canvas and copies the result into each view's 2D canvas every frame, and it's marked experimental. A small WebGL2 sprite batcher, started from Lumischool's `map-gl.ts`, replaces it as the second backend.
5. **None of the target devices will get WebGPU soon.** The iPad 7 stays on an older Safari, as far as the reviewer could tell; this should be confirmed before buying test devices. Effect graphs use WebGL2 and Canvas 2D as their main paths.
6. **The WebAssembly core isn't a startup risk.** A module of this size compiles in one streaming pass in a few milliseconds (3.3 ms in Node and 4.9 ms in JavaScriptCore for the 30 KB benchmark module), which is small next to fonts and baking.
7. **Gaps:** there's no adaptive quality, no 30 fps mode, no rendering only on change while idle, and no pause off-screen. Audio needs unlocking on iOS and measuring per device. Touch input is sampled late. Per-step allocations in effects will show up as GC pauses on a Celeron.

### 7.3 Device tiers

The tier is set by a short probe during the ready gate (frame intervals while drawing the first screen), plus user agent, screen size, `hardwareConcurrency` and `deviceMemory` where present. It steps down at runtime if more than 10% of frames drop over 3 seconds. (2026-12-24: live-play.md section 5.3 proposes that a step-down during a live session lightens only the look, and leaves the seat's frame rate and rollback profile as the session set them until it ends.)

| | Tier 1: laptops, recent iPads | Tier 2: iPad 7, N4000 Chromebook | Tier 3: Fire HD 8 class, software raster |
|---|---|---|---|
| Render scale cap | 2 | 1.5 | 1 |
| Frame rate target / floor | 60 / 60 | 60 / 30 | 30 |
| Full-screen layers per frame | 5 | 3 | 2, with parallax flattened |
| Look cache and backing stores | 96 MB | 48 MB | 24 MB |
| Live games per page | 4 | 2 | 1 |
| Particles per frame | 400 | 150 | 50 |
| Main-thread work per frame | under 6 ms | under 6 ms | under 10 ms |

The main-thread row was the Canvas 2D renderer's draw budget. It's superseded by the `[frame]` lines in build-plan.md section 6.8 and the per-tier frame table in live-play.md section 5.3, which add up render, the simulation steps, rollback in a live session and the host's own work within each tier's frame.

Tiers change only cosmetic budgets: render scale, layers, particles and bake resolution. The simulation and its budgets are the same on every device, so replays match.

---

## 8. What the implementation looks like

### 8.1 Packages

```
core/ (Rust → wishbox_core.wasm, and wishbox_core_physics.wasm with Rapier)
  world        all simulation state in linear memory, structure of arrays; a snapshot is a copy
  detmath      libm functions and the seeded random streams (simulation, effects)
  phases       input → early → movement and collision → contact → late → outcome
  systems      walker (ported from Lumischool), slide, top-down, grid, autorun, path, fly;
               collision grid with incremental updates; patrol, chase, spawners, pickups,
               hazards, keys and doors, switches, goals
  traits       the host side of compiled traits: query and action functions, budgets
  fx           particle simulation on its own random stream
  review       envelopes, reachability, the planner's search, the fuzz driver
  physics      Rapier, deterministic build, only in the physics build
  scene3d      transforms, hierarchy and culling, when 3D lands

packages/ (TypeScript)
  @wishbox/spec       recipe types, JSON Schema, validation, ops with allowlisted paths,
                       migrations; compiles a recipe into the core's binary layout
  @wishbox/rules      the rule language: parser, checks, lints, compiler to WebAssembly,
                       reference interpreter for conformance tests
  @wishbox/engine     loads the core, instance pool, typed-array views of Frame and events,
                       tape recording
  @wishbox/review     orchestrates Lumen: bot profiles, sequential seed tests, probes,
                       verdicts; runs in a Worker in the browser and worker threads on the server
  @wishbox/render     Canvas 2D and a WebGL2 batcher; look atlas with LRU; tiers; fill budget
  @wishbox/player     one scheduler for every game on the page, input, sound,
                       accessibility, embed API
```

### 8.2 One frame

1. The player samples input in `pointerdown` and key events with timestamps and writes the `Pad` into core memory.
2. The core runs the fixed 60 Hz steps due since the last frame. Each step runs the phases in order and calls compiled traits in their declared phase and priority order.
3. The core writes the `Frame` into a reused buffer in its memory (look ids, positions, sizes, flags) and semantic events into a ring buffer, as small integer codes.
4. TypeScript reads both through typed-array views with no copying. Sound and accessibility text react to events; the renderer draws the `Frame` from cached looks.

### 8.3 A generated trait, end to end

1. Boo's model writes the trait in the text form.
2. `@wishbox/rules` parses and checks it, rejects unknown verbs, capability overreach and the semantic lints, and returns errors to the model.
3. The compiler emits a WebAssembly module with the trait's phase handlers and a static cost per block. It imports the core's memory and only the query and action functions the trait was granted.
4. The trait is stored, content-addressed, inside the recipe snapshot.
5. Lumen runs the probes, checks the compiled trait against the reference interpreter on those probes, sweeps the parameter ranges, adds the trait's declared moves to the planner and reviews the game.
6. The kid gets the new version with its cards and sliders.

### 8.4 Instances and memory

- One compiled `WebAssembly.Module` per page, shared by every game.
- A small pool of instances, sized by the tier's live-game budget (one to four). Galleries show posters and short video loops; they never start the engine.
- Each live game gets an instance it can throw away. Instances are recycled when a game closes or passes a memory threshold, because linear memory never shrinks. A trap restarts the instance from the last snapshot, so one bad trait can't take down another game.

### 8.5 Size

The engine budget in platform.md 2.3 is 60 KB gzipped for engine and player. The core avoids JSON, string formatting and panic messages, and E0 measures it against a gate of 60 KB gzipped for the core alone and 40 KB for the TypeScript player and renderer. If the core can't meet its gate, the budget is revisited in E0 with measurements rather than assumed. The physics build loads only for games that use physics.

### 8.6 Server

The playtest farm runs the same `.wasm` files in Node worker threads, or in Wasmtime if Node's overhead shows up in cost. Section 3.2 measured WebAssembly within 10% of native on these workloads, so one build for browsers and server is the safer choice. Compiled traits run on the server exactly as they do in the browser.

---

## 9. Revised plan

The phases from engine.md section 10 change as follows. engine.md holds the full text.

- **E0. Core and contract (2 weeks).** Rust workspace and core crate; world layout; `detmath` and random streams; `Pad`, tapes and the walker ported from Lumischool with its tests as the specification; the phases; the binary recipe layout compiled from `@wishbox/spec`; registries and trait versioning; the op path hardened; effects on their own random stream; seeds the kid plays are reviewed seeds. Gates: both templates run from the same `.wasm` in Node and the browser; tapes replay to identical hashes in Chrome, Safari, Firefox, Node, iOS WKWebView and Android WebView; core size gate.
- **E1. Envelopes and the fast Lumen, in Rust.** Blocking on "the planner wins on a reviewed seed", enemies in the graph, `minStars`, work-unit budgets, review in a worker.
- **E2. Renderer.** Look atlas with LRU and byte budgets, device tiers, fill budget with the paper grain baked in, baking in a worker. Gates on main-thread busy time with software raster, and on the real devices.
- **E3. Player.** One scheduler, visibility gating, render on change while idle, instance pool, posters and video loops, self-hosted fonts, the review result delivered with the published game.
- **E4. Primitive library.** Includes `airJumps` and `wallBounce` on `move.platformer` and enemies that follow flying paths.
- **E5. The rule language and traits.** Parser, compiler to WebAssembly, reference interpreter, probes, declared moves, lints, cards and sliders in the studio. This moves ahead of generated art because new mechanics are the core of what kids can make.
- **E6. Generated looks and scenery**, with the frame node, OCR and image checks, and bake budgets.
- **E7. Effect graphs and generated images**, with the renderer's flash limiter.
- **E8. Promotion** of popular traits to core versions.
- **E9. Physics games** on the Rapier build.
- **E10. 3D**, with the `scene3d` systems in the core and a choice of 3D renderer made then.

The fast first version (section 5.1) is a pipeline change in platform.md 5.6, alongside E0.

---

## 10. Open decisions

1. **Who gets generated mechanics.** Recommended: every age through chat, where the model writes the trait and kids see cards and sliders; the text view for ages 11 to 12 with a parent's opt-in. platform.md 3.3 needs updating either way.
2. **Photos.** Recommended: no photos at launch, as platform.md 10.2 says, and the attributes-only path in section 5.2 later, after legal review.
3. **Lumischool.** Lumischool keeps its TypeScript kernel. Wishbox ports the kernel to Rust and shares Lumischool's patterns (the contract, pilots, tapes, envelopes) and its WebGL batcher.
4. **Target devices.** Buy a Celeron N4000 Chromebook, an iPad 7 and a Fire HD 8 class tablet before E2. Every device budget in this review is unproven until they're measured.
5. **When 3D arrives**, and whether its renderer is our own or an existing WebGL library loaded lazily.
