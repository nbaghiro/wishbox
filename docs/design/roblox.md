# Roblox: what Wishbox can learn

Written 2026-12-15. This is a close look at how Roblox works as a creation platform (engine, scripting, mechanics, templates, data, AI, testing, discovery, safety and learning), followed by what Wishbox should copy, adapt or avoid, and the changes to `platform.md` that would follow. Naib decides on those changes; `platform.md` hasn't been edited.

Every source below was checked on 2026-12-15 unless a line says otherwise. "(search snippet only)" means the claim came from search results and the page itself wasn't read. "(unconfirmed)" means sources disagreed or nothing first-hand was found. Roblox's own numbers (users, earnings, play-time gains, cost cuts) are company claims that haven't been checked independently.

Wishbox is web first, 2D, single-player for now and for 7 to 12 year olds, so the findings focus on what transfers to that setting. Roblox's 3D, multiplayer and networking choices are covered only where they explain a lesson.

## Contents

1. Findings by area
   1. Engine and data model
   2. Scripting model
   3. Game mechanics primitives
   4. Templates, the obby and the Creator Store
   5. Data and persistence
   6. AI features
   7. Testing and quality
   8. Discovery, engagement and economy
   9. Social and safety
   10. Learning path
2. What to learn, for Wishbox (ranked)
3. Proposed edits to platform.md
4. What couldn't be verified

## Summary

- Roblox's world is one tree of objects with properties, custom attributes and string tags. Its current advice is to tag objects and drive them from one behaviour module, rather than put a script in every part. That's the shape Wishbox already has (prefabs with tags and components), and it suggests adding per-entity attributes and tag-based events to the format.
- Roblox has spent 2026 retrofitting fixed-step simulation, named input actions and rollback to get closer to repeatable behaviour, and still calls mispredictions "unavoidable". Wishbox has determinism by design, and it's worth protecting as the format grows.
- Most of what beginners struggle with in Roblox is plumbing: touch events that fire several times, client and server code, unanchored parts, data that fails to save. A data format can make these impossible rather than teach workarounds.
- Obbies are the first game most Roblox kids make, and Roblox's own AI guide calls an obby "a great first project". Wishbox has no obby template; a 2D one is the obvious addition.
- Roblox Build (US since 8 Dec 2026, age-checked 9+) currently focuses on 2D and 2.5D genres according to its docs: clicker, arcade, collect-and-score, side-scroller and puzzle. That overlaps Wishbox directly, which `competitors.md` doesn't yet reflect.
- Roblox's playtest agent drives the character with a model, reports Pass, Fail, Inconclusive or Error, and Roblox warns about false passes. Build has no automated playtest yet. Lumen's deterministic planner is a stronger check; Roblox's "Inconclusive" verdict is worth borrowing.
- Roblox ranks games by play-through rate, first-play bounce and retention at D1, D2-7 and D8-28, measured per user. Those are useful fun signals for Wishbox' evals and a future gallery, used without the engagement-maximising feed.
- A 9-year-old's Roblox game isn't visible to other 9-year-olds by default: it starts at 16+, and reaching younger players needs an age check, two-step verification, a fee or subscription, a rating questionnaire and 100 engaged plays. Wishbox' family and class sharing fills exactly that gap.
- The Robux economy, paid random items, pay-for-faster-review and the lawsuits over child safety are clear "never" items, and they confirm rules `platform.md` already has.

---

## 1. Findings by area

### 1. Engine and data model

**The DataModel tree.** Every Roblox place is one tree of objects (Instances). The root holds services, and each service has a fixed job: `Workspace` holds the 3D world and is "the only container whose contents clients render"; `ReplicatedStorage` holds things shared by server and client; `ServerScriptService` and `ServerStorage` are never sent to clients; `StarterPlayer`, `StarterGui` and `StarterPack` are templates copied into each player when they join; `Lighting` and `SoundService` hold global environment settings. Folders and Models are only for grouping. Where an object sits in the tree decides whether it is rendered, whether it replicates and whether a script inside it runs.
Source: https://create.roblox.com/docs/projects/data-model (checked 2026-12-15).

**Properties, attributes and tags.** Every Instance has typed engine properties. On top of those:

- *Attributes* are custom key-value properties a creator adds to any Instance, in Studio or with `SetAttribute()`. `GetAttributeChangedSignal(name)` fires when one changes. Roblox's own examples use attributes for gameplay state such as a cooldown flag on a pickup. Source: https://create.roblox.com/docs/scripting/attributes, https://create.roblox.com/docs/scripting/debounce (checked 2026-12-15).
- *Tags* (CollectionService) are plain strings attached to Instances. `GetTagged("Lava")` returns every tagged object and `GetInstanceAddedSignal` fires when a new one appears. Roblox's documented pattern is to tag objects and drive them from one module, rather than copying a script into every part. Source: https://create.roblox.com/docs/reference/engine/classes/CollectionService, https://create.roblox.com/docs/scripting/locations (checked 2026-12-15). The CollectionService page does not state how tags replicate or any limits.

The older pattern, and the one most free models still use, is a script inside each part. The docs now advise against it: "Avoid attaching scripts directly to Workspace instances. Tag them and use CollectionService from a single ModuleScript instead." That shift, from per-object code to tags plus one behaviour system, is the same shape as Wishbox' prefabs with tags and components.

**Parts and physics.** The world is made of Parts with physical flags: `Anchored`, `CanCollide`, `CanTouch`, `CanQuery`, `Massless`, `CollisionGroup` (https://create.roblox.com/docs/reference/engine/classes/BasePart, checked 2026-12-15). Parts joined by welds or joints form an *assembly*, which the solver treats as one rigid body with a root part. Anchoring the root anchors the whole assembly, and "anchoring all parts is actually less performant, as it creates more assemblies" (https://create.roblox.com/docs/physics/assemblies, checked 2026-12-15). Constraints (hinges, springs, ropes, prismatic joints) give doors, vehicles and swings without code. Anchored is the first property beginners learn, because an unanchored floor falls away when the game starts.

**Network ownership.** To keep physics responsive, the engine hands simulation of unanchored parts near a player to that player's client. Anchored parts always stay on the server. The cost is trust: "Roblox can't verify physics calculations on client-owned parts", and `Touched` can be fired by the owning client even when the server sees no contact, so damage on touch must be checked on the server. Source: https://create.roblox.com/docs/physics/network-ownership (checked 2026-12-15).

**Client/server split and RemoteEvents.** Each game runs a server plus one client per player. Clients can't talk to each other; they send `RemoteEvent`s (one-way, reliable, ordered), `UnreliableRemoteEvent`s (may drop, payloads over 1,000 bytes may be discarded) or `RemoteFunction`s (request and reply) through the server. Functions and metatables don't cross the boundary, and objects that exist on only one side arrive as `nil`. Roblox's guidance is that "the server has to be the source of truth" and a client should only request actions. Source: https://create.roblox.com/docs/scripting/events/remote (checked 2026-12-15). Getting this split wrong (changing something in a LocalScript and wondering why other players don't see it, or trusting a client's "I earned 1,000 coins") is one of the most common intermediate mistakes.

**StreamingEnabled.** Instance streaming loads and unloads Workspace content around each player. It is on by default for new places, with a minimum radius of 64 studs that never streams out and a target radius of 1,024. Models can stream atomically or persistently. The catch for scripts is that a client can't assume a part exists, so code must use `WaitForChild` and tolerate parts disappearing. Source: https://create.roblox.com/docs/workspace/streaming (checked 2026-12-15).

**Determinism, or the lack of it.** Roblox's simulation has historically not been deterministic. Character movement runs on the client with a variable time step, and community replay systems record server snapshots instead of replaying inputs (https://devforum.roblox.com/t/is-character-movement-deterministic/2455855, search snippet only, checked 2026-12-15). Two 2026 changes move towards repeatability without promising determinism:

- `RunService:BindToSimulation(callback, frequency)` runs game logic at a fixed rate (1 to 60 Hz) on every device, and `UseFixedSimulation` moves animation, Humanoid logic and controllers to a fixed rate. The stated reason is that behaviour currently depends on frame rate, so games differ between fast PCs and phones. Posted 29 Apr 2026, opt-in. Source: https://devforum.roblox.com/t/full-release-bindtosimulation-rolling-out-usefixedsimulation/4605516 (checked 2026-12-15).
- *Server Authority* (client beta, 8 May 2026) has the client predict, the server decide, and the client roll back and re-simulate when they disagree. Roblox says mispredictions are "100% unavoidable", partly from floating-point differences in physics, and compares positions with a 0.1-stud tolerance. Re-simulation is "the primary reason why Server Authoritative games require more CPU on the client". Input must go through InputActions. Source: https://devforum.roblox.com/t/server-authority-tech-deep-dive-engineering-insights/4624565 (checked 2026-12-15).

So Roblox is spending real engineering effort in 2026 to get partway to what Wishbox has from day one by design: fixed steps, the same code on every device, and named input actions as the only input.

**Input actions.** Roblox's Input Action System maps devices to named actions (`InputContext` → `InputAction` → `InputBinding`), with Bool, Direction1D, Direction2D and other action types, and recommends a binding for gamepad, keyboard and touch on every action. `PreferredBinding` follows the player's current device. Source: https://create.roblox.com/docs/input/input-action-system (checked 2026-12-15). This is the same idea as Wishbox' `left`, `right`, `jump`, `action`, arrived at late.

### 2. Scripting model

**Luau.** Roblox's language is Luau, derived from Lua 5.1, released to Roblox developers in August 2019 and open-sourced under MIT on 3 Nov 2021 (https://luau.org/2021/11/03/luau-goes-open-source.html; https://en.wikipedia.org/wiki/Luau_(programming_language), search snippets, checked 2026-12-15).

- *Types.* Gradual typing with three per-script modes, `--!nocheck`, `--!nonstrict` (only annotated types enforced, unannotated values are `any`) and `--!strict`. A project default is set with `Workspace.LuauTypeCheckMode`. Source: https://create.roblox.com/docs/luau/type-checking (checked 2026-12-15).
- *Sandboxing.* `io`, `dofile`, `loadfile` and bytecode loading are removed, `os` and `debug` are cut down, built-in libraries and globals are read-only so they can't be monkey-patched, and each script has its own global table. CPU limits use an interrupt that fires at calls and loop iterations; Studio's watchdog stops a script after 10 seconds. By default there is no memory limit. Source: https://luau.org/sandbox (checked 2026-12-15).
- *Performance.* A tuned bytecode interpreter (about 16 KB of hot code), fast paths for common builtins, inline caches for table fields, a native vector type, an incremental GC, and optional native code generation for functions the developer marks. Source: https://luau.org/performance (checked 2026-12-15).

**Script, LocalScript, ModuleScript.** A `Script` runs on the server (or the client, depending on `RunContext`), a `LocalScript` runs only on the client from Starter containers, and a `ModuleScript` is a library loaded with `require`. Current guidance is one server Script, one client Script, and as much logic as possible in modules. Source: https://create.roblox.com/docs/scripting/locations (checked 2026-12-15). Most tutorials and free models predate this and put a script in every part, which is what beginners copy.

**Event-driven style.** Roblox code is mostly "connect a function to a signal": `part.Touched:Connect(...)`, `player.CharacterAdded`, `humanoid.Died`, `prompt.Triggered`, `GetAttributeChangedSignal`. There's no main loop for beginners to write. The model is easy to start with and hard to reason about at scale, because behaviour is spread across many handlers that can fire in any order.

**What kids script first, and the classic bugs.** From the official tutorials and the patterns they warn about (I didn't find a survey):

- *Kill brick:* `Touched` → find a Humanoid in the parent → set Health to 0. This is usually the first script.
- *Colour-changing or disappearing platform:* a loop with `wait()` and `Transparency`.
- *Leaderstats coin counter:* a `leaderstats` folder with an `IntValue` (see 3).
- *Checkpoints:* SpawnLocations plus `Player.RespawnLocation`, or a Stage value.
- *Door with a button or prompt.*

The bugs Roblox's own docs single out:

- `Touched` "fires multiple times in quick succession" for one contact, so a trap hits several times. The fix is a *debounce*: a flag (Roblox now suggests an attribute), a cooldown, then reset. Source: https://create.roblox.com/docs/scripting/debounce (checked 2026-12-15).
- Two anchored parts "will never fire the Touched event on each other", so a moving anchored platform doesn't detect touches the way kids expect (https://create.roblox.com/docs/reference/engine/classes/BasePart.md, checked 2026-12-15).
- Client-only changes that other players can't see, and trusting the client (see 1).
- Parts that haven't streamed in yet (see StreamingEnabled).
- Forgetting to anchor, so the map falls apart at Play.

Each of these is a mechanic that should just work, and in Roblox it only works once the kid has learned a workaround.

### 3. Game mechanics primitives: built in versus community-built

**Built in.**

| Primitive | What it gives | Source (checked 2026-12-15) |
|---|---|---|
| Humanoid | Health and MaxHealth, `TakeDamage`, `Died`, states (`HumanoidStateType`), `MoveTo` for NPCs, walk speed 16 studs/s, jump power 50 (or jump height 7.2 studs), passive regeneration of 1% of MaxHealth per second via a default script | https://create.roblox.com/docs/reference/engine/classes/Humanoid.md |
| SpawnLocation | Spawn points, optionally per team (`TeamColor`, `Neutral`, `AllowTeamChangeOnTouch`), a spawn forcefield (`Duration`). Checkpoints are spawns the player touches | https://create.roblox.com/docs/reference/engine/classes/SpawnLocation |
| Teams | Team objects with colours, tied to spawns | same page (samples) |
| leaderstats | A folder named exactly `leaderstats` under a Player, holding `IntValue`/`NumberValue`/`StringValue` objects, is drawn automatically as an in-game scoreboard. `IsPrimary` and `Priority` control order. Global and friends boards use an ordered data store instead | https://create.roblox.com/docs/players/leaderboards |
| Tools | Items in the Backpack (from StarterPack), with a `Handle` part, `Equipped` and `Activated` events. Input fires on the client, so most tools need a LocalScript plus a RemoteEvent to the server | https://create.roblox.com/docs/players/tools |
| ProximityPrompt | "Press E to open" prompts with `ActionText`, `ObjectText`, `HoldDuration`, range and line-of-sight. They show the right key, button or tap target for each device | https://create.roblox.com/docs/ui/proximity-prompts |
| ClickDetector | Click or tap on a part (older, simpler than prompts) | (unconfirmed: page not read) |
| TweenService | Animate any property over time with an easing style (default Quad, Out) and a `Completed` event | https://create.roblox.com/docs/ui/animation |
| Constraints | Hinges, springs, ropes, motors, so doors and vehicles need no code | https://create.roblox.com/docs/physics/assemblies |
| Sound, particles, lighting, camera, ScreenGui | All built in; ScreenGui under StarterGui is copied into each player's PlayerGui and reset on respawn | https://create.roblox.com/docs/projects/data-model |

The leaderstats convention is worth noticing: a naming convention (a folder called `leaderstats`) turns into UI with no UI code. It is probably the most-used piece of Roblox UI, because it costs a beginner four lines.

**Community-built.** Almost every genre mechanic is not in the engine: checkpoints with a Stage counter, obby stage systems, round systems, shops, inventories, pets, tycoon droppers and conveyors, simulators' "click to gain, sell, rebirth" loops, admin commands, data saving with session locking, and hit detection for combat. These come from free models, tutorials and open-source modules (ProfileService and similar for saving). That's where the range comes from, and also where most beginner breakage and malware comes from (see 4).

### 4. Templates, the obby and the Creator Store

**Studio templates.** Studio offers 23 starting templates. The current list: https://create.roblox.com/docs/resources/templates.

| Group | Templates | What they include |
|---|---|---|
| Blank | Baseplate | A SpawnLocation and a grid floor |
| Blank | Classic Baseplate | The same, with the old stud texture |
| Blank | Flat Terrain | A flat terrain floor |
| Courses | Classic Obby | Checkpoints, fast pads, jump pads, hazards |
| Courses | Platformer | Double jump, dash, moving platforms, coins, a tower course |
| Courses | Line Runner | An infinite side-scroller |
| Courses | Racing, Classic Racing | A working car and a modular track |
| Competitive | Team/FFA Arena, Capture the Flag | Teams; Capture the Flag adds a 5-minute timer |
| Competitive | Laser Tag, FPS System | Shooter setups |
| Competitive | Combat | Sword, pistol and health pack |
| Places | Modern City, Village, Castle, Suburban | Ready-built settings |
| Places | Pirate Island | Destructible ship and cannons |
| Showcases | Concert, Move It Simulator, Mansion of Wonder | Roblox's "high-quality" examples |
| Other | Starting Place | For learning parts and terrain |
| Other | UGC Homestore | A store for avatar items |

Most templates are places to build in rather than playable games with a goal. Classic Obby, Platformer and Line Runner are the exceptions. The official beginner scripting tutorials are "Deadly lava", "Fading trap" and "Score points", and the core curriculum builds a coin-collecting 3D platformer (https://create.roblox.com/docs/tutorials).

**Why obbies dominate first creations.** An obby (obstacle course) is the one genre a beginner can make almost entirely by placing parts:

- Platforms are anchored parts.
- A kill brick is the first script most kids copy.
- Checkpoints are SpawnLocations.
- Progress is a `Stage` value in leaderstats.

The common pattern (numbered checkpoint parts, a leaderstats `Stage`, respawn at the current stage on `CharacterAdded`, kill bricks via `Touched`) comes from community tutorials rather than official docs (https://devforum.roblox.com/t/how-to-create-an-obby-part-1-checkpoints-system-and-lava-bricks/874825, search snippet only). Roblox's own AI guide starts from "a new Baseplate" and calls an obby "a great first project". Its example plan includes checkpoint, kill-brick, moving-platform and win scripts (https://create.roblox.com/docs/ai/build-with-assistant; the "great first project" wording is from a search snippet).

Obbies also play well. Tower of Hell, a randomly assembled tower with no checkpoints, has about 22 billion visits according to a third-party tracker (https://www.pockettactics.com/tower-of-hell/visits, search snippet only). Obby Creator, an in-game obby builder released in 2019, has about 576 million visits (https://www.rotrends.com/game/1053132402/Obby-Creator, search snippet only). That second one matters for Wishbox: a whole hit game exists only to let kids build obbies inside Roblox without Studio. Its January 2026 update ties extra part limits to playtime and likes (same source). No reliable data on the share of first games that are obbies was found.

**Toolbox and Creator Store.** Creators insert models, scripts, meshes, audio and plugins from the Toolbox, which searches the Creator Store. Free models are how most beginners get mechanics they can't script. They have also been the main route for malware:

- **How the malware works.** Backdoors hide `require(assetId)` calls to remote modules, wrap them in `getfenv` so a search for "require" misses them, and obfuscate or `loadstring` code. A backdoor gives the author admin control of any game that inserts the model (https://devforum.roblox.com/t/backdooring-explained-megathread/845508, search snippet only).
- **What Roblox changed:**
  - Removed closed-source third-party modules in February 2019 (https://devforum.roblox.com/t/removing-support-for-third-party-closed-source-modules/207932, search snippet only).
  - On 17 May 2022, banned `getfenv`/`setfenv`, `require(assetId)` and obfuscated code in public Marketplace assets. Admin systems such as HD Admin and Adonis were pre-approved (https://devforum.roblox.com/t/creator-marketplace-improving-model-safety/1795854).
  - Relaunched the Marketplace as the Creator Store on 23 Jan 2024. Search now shows assets from ID- or phone-verified creators by default, and Roblox added upload rate limits, automated malicious-code detection and human review covering over half of insertions. Roblox cites 47 million malicious or copied assets removed since 2022, spam down over 90% and "99.99% of 2023 Studio insertions" confirmed safe (https://devforum.roblox.com/t/introducing-the-new-creator-store/2805975).
- **Rules today:**
  - Distributing an asset needs an age check or government ID ("cannot verify with a phone number").
  - Unverified accounts can upload 10 models and 2 plugins per 30 days; verified accounts can upload 200 models and 10 plugins.
  - Sellers must be 18+, or 13 to 17 with parental consent.
  - Inserted objects can have scripts disabled (https://create.roblox.com/docs/production/creator-store).
  - Plugins must ask for permission per web domain and before modifying scripts (https://devforum.roblox.com/t/introducing-plugin-script-modification-permissions/877312, search snippet only).

The lesson is that a shared library of *code* needs years of scanning, verification and review to become mostly safe. A shared library of *data* that can only use the engine's own primitives can't carry a backdoor in the first place.

### 5. Data and persistence

**DataStores.** Persistent key-value storage per experience, server-side only. `SetAsync` overwrites, `GetAsync` may return cached values, `UpdateAsync` reads then writes (recommended when several servers write the same key), `IncrementAsync` for counters. Every key carries `CreatedTime`, `UpdatedTime` and `Version` metadata, and ordered data stores give sorted reads for leaderboards. Studio can't reach data stores by default, and the docs warn that enabling it "can be dangerous for live games". Every call should be wrapped in `pcall`. Source: https://create.roblox.com/docs/cloud-services/data-stores (checked 2026-12-15). Key versions are kept for a limited time (I believe 30 days, not confirmed on this page). Lost progress from bad saving code is a long-running DevForum theme, which is why community modules for session locking exist.

**MemoryStores.** Fast, temporary, cross-server data (sorted maps, queues, hash maps) for matchmaking, global leaderboards and trading. Quota is 64 KB plus 1.2 KB per user, items up to 32 KB, expiry up to 45 days. Source: https://create.roblox.com/docs/cloud-services/memory-stores (checked 2026-12-15).

**Version history, Team Create, Collaborative Editing and drafts.** Studio autosaves places to the cloud every four minutes and keeps place versions that can be restored. Scripts are edited live by default (everyone's cursor in the same script); *Drafts mode* lets a creator edit and test scripts locally, then *Commit*, with "Compare With Server" and "Merge From Server" for conflicts. Every script change is in its history. Team Create now requires an age check, and by default pairs only compatible ages (for example 13 to 15 with 9 to 17); trusted friends or parental permission widen that. Source: https://create.roblox.com/docs/projects/collaboration (checked 2026-12-15).

**Packages.** A package is a reusable group of objects with versions, a diff viewer and restore. Each copy has a `PackageLink`; with `AutoUpdate` on, copies pull new versions when their place opens in Studio, and mass updates can push a new version to every place in a game. Editing a copy marks it *modified*, which stops auto-update so local work isn't overwritten. Nested packages must be published bottom-up. Permissions are Use & View or Edit. Source: https://create.roblox.com/docs/projects/assets/packages (checked 2026-12-15).

### 6. AI features

**Roblox Assistant (Studio).** Assistant "combines a large language model (LLM) with a run-command system that can act directly on your data model" (https://create.roblox.com/docs/assistant/guide). It can:

- write and edit scripts across objects, explain and fix code, and diagnose pasted errors;
- create and delete objects;
- search the Creator Store and present options "before anything is placed in your workspace";
- capture the viewport in Edit and Play modes.

Its generation commands:

- `/generate_mesh` makes a mesh from text or an image, capped at 10,000 triangles by default.
- `/generate_procedural_model` makes parametric models with adjustable attributes such as shelf count, up to 8 parts each and 50 per rolling 24 hours. They "automatically integrate with engine features like undo/redo".
- `/generate_material` makes materials.
- `segment_mesh` is an early preview.

Sources: https://create.roblox.com/docs/ai/build-with-assistant, https://create.roblox.com/docs/assistant/guide.

- **How changes are applied.** When Assistant first gained the ability to modify places (August 2024 beta), it generated Luau and ran it like the command bar. "Almost all Assistant actions are undoable"; actions that can't be undone, such as `Destroy()`, raised a warning and needed a manual Run click (https://devforum.roblox.com/t/expanding-assistant-to-modify-place-content-beta/3107464). How undo works today isn't documented (unconfirmed).
- **Planning Mode** (April 2026) turns a request into an editable plan, asks clarifying questions or suggests a smaller scope, and keeps a task manifest. "Plans never auto-execute or time out into acceptance"; the creator clicks Build (https://create.roblox.com/docs/assistant/guide, https://about.roblox.com/newsroom/2026/04/roblox-studio-going-agentic).
- **Playtest agent** (beta, 9 Apr 2026). A subagent spawns a test character, reads code and logs, drives the character and reports Pass, Fail, Inconclusive or Error with a list of actions and observations. It runs on a separate Roblox-hosted model. Roblox's stated limits:
  - false passes ("Don't rely solely on the playtest subagent");
  - a 50-turn abort and a daily cap;
  - no real-time reflexes, so steering and hard combat fail.

  Testers reported it teleporting instead of walking, failing to use a menu, and claiming to have started a playtest while still in edit mode (https://devforum.roblox.com/t/studio-beta-studio-assistant-mcp-playtest-agent/4566767).
- **Usage and quality.** 44% of the top 1,000 creators used Assistant or third-party AI through MCP between 6 Mar and 7 Apr 2026 (https://about.roblox.com/newsroom/2026/04/roblox-studio-going-agentic). The docs say generated scripts "might not function flawlessly" and recommend playtesting after every change (https://create.roblox.com/docs/assistant/guide).

**Older generative tools.** Code Assist does inline code completion (https://devforum.roblox.com/t/code-assist-full-release-ai-powered-code-completion/2848978, search snippet only). Material Generator is open to everyone (https://devforum.roblox.com/t/material-generator-is-now-available-for-everyone/3145555, search snippet only). Texture Generator and Avatar Auto Setup were announced in March 2024, and Auto Setup, trained only on humanoid characters, reached production release (https://devforum.roblox.com/t/avatar-auto-setup-production-release/3294214, search snippet only).

**Cube 3D and 4D.** Cube 3D is a text-to-shape model with open weights:

| Version | Date | What changed |
|---|---|---|
| v0.1 | March 2025 | First release |
| v0.5 | July 2025 | Bounding-box conditioning |
| CubePart | May 2026 | Takes a mesh plus a parts schema and returns one mesh per part |

Source: https://github.com/Roblox/cube. The licence name differs between sources (unconfirmed).

Cube 4D (open beta, 4 Feb 2026) generates objects that *work*. A *schema* splits the object into named parts and attaches behaviour:

- **Car-5** needs five MeshParts (body and four wheels) that scripts spin and steer.
- **Body-1** is any single mesh.
- A retargeting step adjusts the scripts to each generated object's size.

In one game, Wish Master, players generated over 160,000 objects, and players who used 4D averaged 64% more play time (Roblox's figures). Players often asked for things no schema supported (https://about.roblox.com/newsroom/2026/02/accelerating-creation-powered-roblox-cube-foundation-model).

In-game generation goes through `GenerationService`, with a limit of 5 generations per minute per experience and a "Moderation failed" error for flagged prompts (https://create.roblox.com/docs/reference/engine/classes/GenerationService, search snippet only).

**Moderation of generated content.** "All content inputs and outputs go through moderation" for Roblox-served models. Violating output isn't served, and players aren't penalised for violating output from a harmless prompt. Roblox-served models target an All Ages rating. If a creator uses third-party AI, the creator is responsible for everything it shows (https://create.roblox.com/docs/generative-AI).

Rules for AI conversations in games (https://create.roblox.com/docs/generative-AI, https://devforum.roblox.com/t/beta-introducing-text-generation-api/3556520):

- They must carry an "AI-powered conversation" notice.
- Untimed AI chat as a game's main purpose, or AI with memory across sessions, needs a Restricted (18+) rating.
- The `TextGenerator` API (beta from March 2025) is English only, keeps the last 20 messages, and moderates input and output.

**Roblox Build.** Timeline and reach:

- Announced 16 Jul 2026, alpha from 28 Jul in New Zealand, Canada, Singapore, Serbia and Thailand, US rollout from 8 Dec 2026, global in 2027.
- Over 1.3 million players used it in the alpha and published over 300,000 games.

Sources: https://about.roblox.com/newsroom/2026/07/build-without-limits-on-roblox, https://about.roblox.com/newsroom/2026/12/scaling-build-for-the-us-and-beyond, https://techcrunch.com/2026/12/08/roblox-brings-its-ai-game-creation-tool-build-to-the-us/.

How it's built:

- **Who can use it.** Creation is open to age-checked users aged 9 and up, from a Build tab in the Roblox mobile app (https://create.roblox.com/docs/ai/build).
- **Agents.** A lead agent plans the game, starts generating models and images, then hands a brief to specialists for scripting, 3D scenes and UI, which run in parallel. Each specialist gets only the context and skills its role needs.
- **Models and evals.** Models are tiered: a light model for asset generation and retrieval, a balanced one for scripting, the most capable for 3D scenes. Roblox builds "dedicated evaluations for each role" and tunes each specialist separately. It claims cost per prompt fell about 90% between 18 Sep and 7 Dec 2026 (https://about.roblox.com/newsroom/2026/12/scaling-build-for-the-us-and-beyond).

What it makes:

- **Outputs.** The world, 3D assets, music, sound effects, animations, gameplay logic, achievements and thumbnails.
- **Genres.** The docs say Build currently focuses on **2D and 2.5D games (clicker, arcade, collect-and-score, side-scroller, puzzle)**, with 3D listed as future (https://create.roblox.com/docs/ai/build). Roblox's December post shows survival and building examples without mentioning this, so the restriction may be loosening.
- **Code or data.** No source says whether gameplay logic is Luau, though opening a Build game in Studio permanently converts it to a normal Studio game, which suggests it is (unconfirmed).

How it's checked and shared:

- **Validation.** Publishing is one tap with a "quick safety check" and "no approval process and no waiting period". Requests can be declined under the Community Standards, the account's age settings, or copyright and IP rules.
- **Reach.** Published games are 16+ by default; reaching younger players means applying to Roblox Select, which adds a content review.
- **Testing.** There is no automated playtest in Build yet. Kids test their own games and can share a private test link with up to 10 friends. The docs elsewhere say playtesting is "coming soon" (https://create.roblox.com/docs/ai/build).
- **Quality control.** Roblox's answer to "AI slop" is discovery: "If no one plays it, no one can find it" (https://about.roblox.com/newsroom/2026/07/build-without-limits-on-roblox).

Pricing and limits:

- A daily allowance of free prompts; each message is one prompt; extra prompts are bought with Robux. The free count isn't published.
- One creator per game, no co-editing.

Reaction and roadmap:

- **Reaction.** Response on X to the US launch was largely negative ("Roblox Slop") per Dexerto, which cites no developer critics or concrete examples (https://www.dexerto.com/roblox/roblox-faces-backlash-over-ai-tool-that-lets-players-create-games-with-text-prompts-3435204/).
- **Roadmap.** Pointing at objects, sketching layouts, reference images, voice, and memory of a creator's goals (TechCrunch, above).

**AI access from outside Studio.**

- **Built-in MCP server.** Studio can run as an MCP server for Claude Code, Claude Desktop, Cursor, Codex and others. Its tools cover:
  - reading and editing scripts;
  - generating meshes, materials, procedural models, animations and avatars;
  - searching and inserting assets;
  - inspecting the object tree and running arbitrary Luau (`execute_luau`);
  - starting and stopping play, reading console output and capturing the screen (including video);
  - simulating keyboard, mouse and character navigation;
  - opening and saving places.

  Roblox warns that clients can read and modify any place the user can open (https://create.roblox.com/docs/studio/mcp). The earlier open-source `studio-rust-mcp-server` was archived in April 2026 in favour of this (https://github.com/Roblox/studio-rust-mcp-server).
- **Open Cloud Luau Execution.** Runs a script against a place from an API call and returns its result as JSON, with at most 10 incomplete tasks per place (https://create.roblox.com/docs/cloud/reference/features/luau-execution, search snippet only).

**What the AI generates, in short.** Assistant and Build generate *code* (Luau run against the object tree) plus *assets* (meshes, materials, images, audio) and *scenes* (placed objects). Guardrails are moderation of text and assets, an undo history, plans that need a click, and, for publishing, the same age gates and reviews as any game. Validation of whether the game works rests on the creator, with the playtest agent as a beta helper.

### 7. Testing and quality

**Play modes.** Play (spawn the avatar), Play Here (spawn at the camera), Run (simulate with no avatar), and Server & Clients with up to eight simulated clients. Device Simulator and Controller Emulator preview phones, tablets and gamepads; Network Simulator adds latency and packet loss. `StudioTestService`, `StudioDeviceSimulatorService` and `VirtualInput` (simulated mouse, keyboard and pointer) let a plugin or build pipeline drive tests, but only inside Studio. Source: https://create.roblox.com/docs/studio/testing-modes (checked 2026-12-15).

**Test frameworks.** TestEZ (BDD-style, from Roblox) is archived, and Jest Lua, a Lua port of Jest that Roblox uses internally, is the usual replacement, run from the command line through `run-in-roblox`. Sources: https://github.com/Roblox/TestEZ, https://jsdotlua.github.io/jest-lua, https://devforum.roblox.com/t/you-yes-you-need-more-tests/3622442 (search snippets, checked 2026-12-15). Unit tests cover code, not whether a level can be finished; there is no built-in way to ask "can a player reach the end of this obby?".

**MicroProfiler.** A per-frame timeline of engine work across the main, worker and render threads, with frame budgets (16.67 ms for 60 fps, 33.33 ms for 30 fps). Opened with Ctrl+F6 on desktop, or via a browser on the same network for mobile. Source: https://create.roblox.com/docs/studio/microprofiler (checked 2026-12-15).
### 8. Discovery, engagement and economy

**How Roblox ranks games now.** On 15 Jun 2026 Roblox removed "qualified play-through rate" (qPTR, engaging plays divided by impressions, introduced in March 2025) and replaced it with plain play-through rate plus *first-play bounce rate*. It also widened the retention window from 7 to 28 days, measured at D1, D2-7 and D8-28. The reason given was that short-term engagement had favoured games with click-grabbing thumbnails "that lacked lasting value" (https://devforum.roblox.com/t/recommended-for-you-algorithm-improvements-that-better-value-long-term-retention/4684575, https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441).

The Discovery FAQ (https://create.roblox.com/docs/discovery-faq) ranks the signals:

| Weight | Signals |
|---|---|
| Most important | Play-through rate; first-play bounce, a negative signal bucketed at under 60 s and 61 to 180 s; play days per user at D1, D2-7 and D8-28; playtime per user |
| Also important | Intentional co-play days (playing with friends by invite or join, not matchmaking); qualified play sessions; spend days; Robux spent per user |

How the signals are applied:

- Signals are per-user averages "not total values", so small games aren't penalised for size.
- Only players who arrived from Recommended For You count; players bought with ads don't.
- Playtime was capped at 60 minutes per user per game per day in the 2025 version.
- New games are shown to small groups daily, and "Early signals kick in immediately."
- "There is no single signal that determines ranking."

**Sorts, charts, thumbnails and experiments.**

- *Home sorts.* Continue Playing, Friends, Sponsored, Curated, Standout Games and Live Events (https://create.roblox.com/docs/discovery).
- *Charts.* "Top Playing Now" ranks by concurrent players (https://devforum.roblox.com/t/introducing-hot-right-now-on-charts/3529809).
- *Standout Games.* Hand-picked, favouring novel games; copies of popular games are "a hard sell" (https://create.roblox.com/docs/creator-programs/todays-picks-home).
- *Thumbnails.* Thumbnail personalisation uses a multi-armed bandit per user group and reported about 8.5% higher play-through on average (https://devforum.roblox.com/t/live-now-personalize-your-thumbnails-to-attract-more-users/3257233, search snippet only).
- *Experiments.* In-game A/B tests (`ConfigService`) run 14 to 60 days against retention, playtime and revenue goals, and games under about 1,000 daily users "might struggle to get useful data" (https://create.roblox.com/docs/production/experiments).
- *Funnels.* Funnel events (`LogOnboardingFunnelStepEvent`, `LogFunnelStepEvent`) track where players drop off. The docs call onboarding "where most users are typically lost" (https://create.roblox.com/docs/production/analytics/funnel-events).

**How low-quality games are ranked down.** Since December 2024, games whose thumbnail, title, description or place file closely resemble existing games lose priority, as do games that imply Robux giveaways or whose metadata doesn't match their content. Creators see a banner and can dispute it (https://devforum.roblox.com/t/improving-user-experience-by-reducing-exposure-of-low-quality-content/3299107). No page describes handling of technically broken games specifically. In practice a broken game shows up as high bounce and low play-through, and sinks.

**Robux, DevEx and monetisation.**

- **Robux and DevEx.** Players buy Robux. Creators cash out through DevEx at age 13+ with at least 30,000 earned Robux, at $0.0038 per Robux, so 30,000 Robux is $114. A higher rate of $0.0054 applies to sales to US players verified as 18+ (https://create.roblox.com/docs/production/monetization/developer-exchange).
- **What creators sell.** Game passes (one-time) and developer products (repeatable) pay the creator 70% (https://create.roblox.com/docs/get-started/monetization, search snippet only). Subscriptions start at 49 Robux or $2.99 a month (https://create.roblox.com/docs/production/monetization/subscriptions).
- **Creator Rewards.** These replaced Premium Payouts on 24 Jul 2025. They pay 5 Robux per day when an "Active Spender" plays a game for at least 10 minutes (https://devforum.roblox.com/t/introducing-creator-rewards-earn-more-by-growing-the-community/3777628).
- **Paid random items.** Loot boxes must show numerical odds and offer alternatives where `PolicyService` restricts them (https://create.roblox.com/docs/production/monetization/paid-random-items).
- **Creator earnings.** Over $1.5 billion in 2025 (from $923 million in 2024), over 42,000 creators in DevEx, and a median DevEx creator payout of about $1,500 for the 12 months to June 2026 (https://about.roblox.com/newsroom/2026/09/global-impact-of-creation-on-roblox).

**What the economy does to young creators.**

- *Criticism.* People Make Games' 2021 video argued that young developers keep a small share, need a top-200 game to earn real money and must reach a high cash-out threshold, and compared Robux to "company scrip". Roblox didn't answer directly (https://www.gamedeveloper.com/business/roblox-faces-criticism-for-exploiting-young-game-developers).
- *Teen developers' own view.* A CHI 2025 study of 18 teen Roblox developers aged 14 to 19 found fun was the main motivator and money second. It also found commissions without contracts, underpayment and plagiarism were common; one team got about 2,000 Robux a month from a game earning "hundreds of thousands" (https://arxiv.org/html/2502.18120v1).
- *Clone waves.* Clone waves around hits ("Steal a Brainrot" in 2026) are a recurring pattern (https://www.bloomberg.com/news/articles/2026-03-24/roblox-s-hit-game-steal-a-brainrot-battles-its-many-imitators, search snippet only). Roblox's own look-alike demotion exists because of them.

**Non-money motivators.** The visible rewards for a Roblox creator are visits and concurrent players, likes and favourites, followers, group membership, being featured, and badges they award to players. Badges cost nothing for the first 5 per game per day, and each shows a rarity (the share of players who earned it in the past day) (https://create.roblox.com/docs/production/publishing/badges). The CHI study also found recognition mattered to teens. Visits, likes and followers weren't researched in depth here.

### 9. Social and safety

**Age checks.** Roblox announced facial age checks for chat on 19 Nov 2025 and made them required worldwide in early January 2026.

How the checks work:

- **Vendor and data.** Persona runs the estimation and deletes images after processing. Users 13+ can use ID instead.
- **Age groups.** There are six: under 9, 9 to 12, 13 to 15, 16 to 17, 18 to 20 and 21+. By default you can chat with your own group and the groups next to it, which is designed to keep under-16s from talking to adults.
- **Accuracy.** Roblox cites a mean absolute error of 1.4 years for under-18s from UK certification testing. "Tens of millions" of daily users had checked by January.
- **What stays unencrypted or banned.** "All chat is monitored, and communication is not encrypted." Image and video sharing in chat isn't allowed.

Sources: https://about.roblox.com/newsroom/2025/11/roblox-requires-age-checks-limits-minor-and-adult-chat, https://about.roblox.com/newsroom/2026/01/roblox-age-checks-required-to-chat, https://about.roblox.com/age-estimation. Users reported misestimates at rollout (https://www.notebookcheck.net/Roblox-s-mandatory-facial-recognition-centric-age-verification-rolls-out-as-users-raise-accuracy-concerns.1168739.0.html, search snippet only).

**Account tiers (2026).** Roblox announced the tiers on 13 Apr 2026 and rolled them out globally in mid-June 2026. Users move up automatically at 9 and 16, and parents can block specific games, manage chat and approve games outside the child's tier until 15. Social hangouts, free-form drawing and "sensitive issues" games are excluded from Kids and Select by default (https://about.roblox.com/newsroom/2026/04/introducing-roblox-kids-and-select-accounts).

| Tier | Ages | Games | Communication |
|---|---|---|---|
| Roblox Kids | 5 to 8 | Only Minimal or Mild games that pass selection | Off by default |
| Roblox Select | 9 to 15 | Up to Moderate | Default chat settings |
| Roblox | 16+ | All | Unchanged |

**Maturity labels.** A creator fills in a questionnaire that produces both a Roblox label and an IARC rating, and must redo it when content changes (https://create.roblox.com/docs/production/promotion/content-maturity). Unrated games became unplayable to the public after a 30 Sep 2025 deadline (https://devforum.roblox.com/t/important-updates-unrated-experiences-and-changes-to-experience-pages/3899317).

| Label | Content | Who sees it |
|---|---|---|
| Minimal | Occasional mild violence | Kids and Select |
| Mild | Repeated mild violence, mild fear | Kids and Select |
| Moderate | Moderate violence or fear, unplayable gambling content | Select and 16+ |
| Content May Vary | Varies | Age-checked 16+ only |
| Restricted | Strong violence, romance, alcohol | Verified 18+ |

**Publishing to children (from 19 May 2026).** "Personal use" publishing is open to anyone. Reaching all ages (Kids and Select) requires:

- an age check, ID verification for adults (facial estimation for creators under 18) and two-step verification;
- a Plus or Premium subscription, or a refundable 1,000 Robux fee per game;
- a content questionnaire;
- an evaluation: a trial with age-checked 16+ players and "100 unique plays by highly engaged, age-checked users within a 60-day window" plus a safety review.

An expedited review costs a refundable 50,000 Robux. Roblox admits this "can lengthen the time it takes for new games without an existing audience" (https://create.roblox.com/docs/production/publishing/kids-and-select, https://devforum.roblox.com/t/new-publishing-requirements-evaluation-process-for-games/4573166). A DevForum launch post gives different figures (500 engaged players, 100,000 Robux); which is current is unconfirmed.

For Wishbox the point is simple: a 9-year-old who makes a Roblox game can't, by default, share it with their 9-year-old classmates.

**Chat, parental controls and moderation.**

- *Parental controls.* Since November 2024 parents link accounts, see the friends list, set daily screen-time limits and spending limits, and remotely manage settings. Under-13s have no platform DMs outside games (https://about.roblox.com/newsroom/2024/11/major-updates-to-our-safety-systems-and-parental-controls).
- *Text filtering is a creator obligation.* Any displayed text "that you don't have explicit control over" (typed input, random words, stored names such as pet names) must go through `TextService:FilterStringAsync` on the server. There's a broadcast variant for text everyone sees and a per-viewer, age-dependent variant. A game that skips this is removed until it's fixed (https://create.roblox.com/docs/en-us/ui/text-filtering).
- *Moderation models.* Roblox has open-sourced several, mainly to ROOST:
  - Sentinel scans chat in one-minute snapshots across over 6 billion messages a day. Roblox says it found about 70% of detected child-endangerment cases in the year to August 2026.
  - The PII classifier v2 covers 189 languages.
  - The voice classifier v3 has 61% recall at 1% false positives.

  Sources: https://about.roblox.com/newsroom/2025/08/open-sourcing-roblox-sentinel-preemptive-risk-detection, https://about.roblox.com/newsroom/2026/08/roblox-open-source-safety-models-roost.
- *Audio uploads.* These wait in a moderation queue visible only to the uploader (https://create.roblox.com/docs/audio/assets, search snippet only). Image and mesh moderation details weren't found (the docs page returned 404).

**Lawsuits and criticism.**

- *Short seller report.* Hindenburg (8 Oct 2024) disclosed a short position, alleged inflated user metrics and called the platform a "pedophile hellscape". Roblox called it the work of short sellers with an agenda (https://fortune.com/2024/10/09/roblox-hindenburg-research-report-pedophile-hellscape/, search snippet only).
- *State attorneys general.* These states sued in 2025 and 2026, all search snippet only: Louisiana (August 2025), Kentucky (October 2025), Texas (November 2025), Florida (December 2025), Tennessee and Iowa (December 2025), Nebraska (March 2026), Oklahoma (May 2026) and Arkansas (June 2026). Links: https://www.texastribune.org/2025/11/07/texas-roblox-lawsuit-ken-paxton/, https://www.tn.gov/attorneygeneral/news/2025/12/18/pr25-60.html, https://oklahoma.gov/oag/news/newsroom/2026/may/drummond-files-lawsuit-against-roblox-for-endangering-children-and-deceiving-parents.html.
- *Settlements.*
  - Nevada (15 Apr 2026): $12.5 million plus terms that all users be age-verified, adults and under-16s chat only with "trusted friends", and under-13 trusted friends need parental consent (https://ag.nv.gov/News/PR/2026/Attorney_General_Ford_Announces_Legal_Agreement_with_Roblox/).
  - Alabama: $12.2 million (https://www.alabamaag.gov/attorney-general-marshall-announces-12-2-million-settlement-with-roblox-to-ensure-child-safety/, search snippet only).
  - South Dakota: $15 million (https://atg.sd.gov/OurOffice/Media/pressreleasesdetail.aspx?id=3111, search snippet only).
- *Federal cases.* Private child-exploitation suits were centralised as MDL No. 3166 in the Northern District of California in December 2025 (https://www.jpml.uscourts.gov/sites/jpml/files/MDL-3166-Transfer_Order-12-25.pdf, search snippet only). "Hundreds" of suits are reported pending, and a Senate subcommittee opened an investigation in August 2026 (https://www.thestar.com.my/tech/tech-news/2026/11/23/roblox-faces-another-lawsuit-alleging-failures-to-protect-minors).
- *Gambling.* Colvin v. Roblox (2023) targets Robux casino sites, and rulings in 2024 treated Robux as a "thing of value" (https://techcrunch.com/2023/08/18/roblox-children-gambling-class-action-lawsuit-robux/amp, search snippet only; current status unknown).
- *Child labour.* The "child labour" criticism is People Make Games' (see 8), not a legal finding.

**What Roblox changed in response, in order:**

1. Parental controls and content labels (November 2024).
2. Unrated games blocked for under-13s (December 2024).
3. Private-space hangouts moved to 17+ and automated shutdown of servers showing violating scenes (August 2025, https://devforum.roblox.com/t/strengthening-our-safety-policies-and-tools/3882864).
4. Unrated games blocked for everyone (September 2025).
5. Age checks for chat (January 2026).
6. Age checks for Team Create (2026).
7. Kids and Select tiers and publishing gates (May and June 2026).
8. Social links 16+ only (June 2026).
9. Moving to IARC ratings (late 2026).

Almost every change is a restriction added after the fact to an open platform. That pattern is the main safety lesson.

### 10. Learning path

**The usual progression.** No official or survey data describes the path, so this is drawn from the sources above and is a pattern, not a measurement:

1. A kid plays.
2. They build an obby, often inside Obby Creator before Studio, or in Studio by placing parts and inserting free models.
3. They copy a kill-brick or checkpoint script from a tutorial.
4. They learn leaderstats, tools and GUIs.
5. They hit the client/server split and data saving.
6. Those who continue join communities, take commissions and work in teams.

The CHI 2025 study of teen developers found about 40% of one participant's learning came from communities. Its barriers: invite-only Discords, judgemental answers to newcomers, school load and the stigma of Roblox as "childish" (https://arxiv.org/html/2502.18120v1).

**Roblox Education.**

- *Educator resources.* education.roblox.com now redirects to about.roblox.com/education. The Creator Hub offers educator onboarding, free lessons (computer science, digital citizenship, entrepreneurship) and a directory of learning games (https://create.roblox.com/docs/education).
- *Learning Hub.* An in-app Learning Hub launched in July 2025 under More → Learn, with partner content such as BBC Bitesize and Sesame Street (https://about.roblox.com/newsroom/2025/07/roblox-learning-hub-for-educational-experiences, search snippet only).
- *Coding courses.* Official courses ("Coding fundamentals") start from Luau basics (https://create.roblox.com/docs/tutorials/fundamentals/coding-1, search snippet only).
- *Outside courses.* Paid courses fill the gap between placing parts and writing Luau. Code Kingdoms (ages 8 to 14) moves from drag-and-drop to typed Lua (https://codekingdoms.com/roblox/, search snippet only), and CodaKid teaches Luau from 8+ (https://codakid.com/roblox-coding/, search snippet only).

**Why kids stall.** A new developer's DevForum thread lists the barriers: nested menus, a confusing Model tab, templates that are "extremely overwhelming", unexplained terms (DataStore, SurfaceAppearance), not knowing where to start, and months of YouTube tutorials. Replies note the hard part is the engine, not Lua (https://devforum.roblox.com/t/make-roblox-development-easy-to-learn/715270).

Putting that together with the template list and the beginner bugs in section 2, the stalls are:

- *The empty baseplate.* Most templates are a world without a game.
- *Studio is a professional 3D tool.* Many panels, 3D camera control, properties for everything.
- *Luau plus engine plumbing.* The language is the smaller part; replication, events and persistence are the larger part.
- *Free models that work by magic.* Kids get a mechanic but can't read or change it, and some models are malicious.

Roblox's answer in 2026 is AI (Assistant, then Build). That removes the empty canvas but also skips the learning, which is what the "AI won't teach you anything" reaction to Build is about (Dexerto, section 6).

---

## 2. What to learn, for Wishbox

Ranked by expected impact on whether kids make working games they're proud of and whether parents say yes. Each lesson is tagged **MVP**, **later** or **never**. Section numbers in "How it maps" refer to `platform.md`.

### 1. Start every kid from a game that already works, and make the first one an obby (MVP)

- **Take:** The obby is the first game Roblox kids make, the genre Roblox's own AI guide recommends first, and a big enough draw that an in-game obby builder is a hit in its own right (section 4). It works for beginners because every piece is a placed object with one obvious behaviour: platform, kill brick, checkpoint, jump pad, moving platform, finish line. Progress is a visible stage number.
- **Avoid:** Roblox's default of an empty baseplate, and templates that are places rather than games (section 10).
- **How it maps:**
  - Add a 2D obby template to 7.1 for the MVP, for example "Cloud climb": a vertical or sideways stage course with checkpoints, kill tiles, jump pads, moving and fading platforms, and a stage counter in the HUD. Its knobs are stage count, difficulty and theme.
  - This is different from Rooftop run (an auto-runner): the player controls pace, and checkpoints make long, hard courses fair.
  - Add the missing primitives to 4.2: `pad.jump` (strength), `pad.speed` (boost, duration), `platform.fade` (visible and hidden ms, Roblox's "Fading trap"), `conveyor` (speed), and `checkpoint` with an optional `stage` var.
  - Lumen's reachability graph already covers this genre. Checkpoints add one check: "distance between checkpoints vs difficulty", which 4.2 already lists.

### 2. Give the format a small, explicit signal model: tags, per-entity attributes, and named events (MVP)

- **Take:** Roblox moved from "a script in every part" to "tag the parts and drive them from one module" (CollectionService), with attributes as per-object state and `GetAttributeChangedSignal` and `Touched` as events (section 1). The useful idea is the trio: *what kind of thing is this* (tags), *what does this one know* (attributes), *what just happened* (events).
- **Avoid:** Roblox's free-for-all signal graph, where any script can listen to anything and handlers fire in unclear order. That's what makes Roblox games hard to reason about (section 2).
- **How it maps:**
  - In 3.1, add `attrs?: Record<string, number | boolean>` to `EntityInstance` and to `Prefab`, so one door can be locked and another open, and one enemy can have 2 hits left. Rules read and write them with `{ attr: "hits", of: "self", lte: 0 }` and `{ add: { attr: "hits", of: "other", value: -1 } }`.
  - Allow events to match tags as well as prefabs, which 3.1 implies but doesn't state.
  - Write down the closed event list in one place in section 4: `touch.enter`, `touch.stay`, `touch.exit`, `stomp`, `interact`, `tap`, `timer`, `var.changed`, `attr.changed`, `hero.landed`, `hero.jumped`, `hero.hurt`, `hero.died`, `scene.start`, `spawned`, `destroyed`.
  - Define the order in which rules fire within a step: by rule order in the scene, after physics. Then the same spec always behaves the same and Lumen can reason about it.
  - Hero states as events borrow from Humanoid's `StateChanged` and `Died`.

### 3. Make Roblox's classic beginner bugs impossible by construction (MVP)

- **Take:** The bugs Roblox's own docs warn about are plumbing, not game design (section 2):
  - touch events that fire many times per contact, which is why Roblox needs a debounce page;
  - anchored parts that never report touches to each other;
  - parts left unanchored that fall at Play;
  - client changes others can't see;
  - code that assumes parts have streamed in;
  - data stores that lose progress.
- **Avoid:** Teaching workarounds. Each of these costs a Roblox beginner an afternoon and teaches nothing about games.
- **How it maps:**
  - In 4.2, give `collide` explicit `enter` / `stay` / `exit` phases, where `enter` fires once per contact and an optional `cooldownMs` covers repeated hits. Hazards already have `invulnMs` in `health`; make the default debounce visible in the primitive's docs.
  - Moving platforms (`move.path`) must report touches correctly; add a golden test for it.
  - Everything is "anchored" unless it has a movement or `body.physics` component.
  - There's no client/server split in a single-player game, and saving is the platform's job, not the game's.
  - Add a short "things that can't go wrong" list to 3.2 so the team protects these properties as the format grows.

### 4. Let kids share with kids their own age, safely (MVP)

- **Take:** Roblox's 2026 rules mean a 9-year-old's game reaches other 9-year-olds only after age checks, two-step verification, a subscription or fee, a questionnaire, 100 engaged plays from 16+ players and a review (section 9). Roblox Build games also start at 16+. Kids who make something want to show friends their own age, and Roblox has made that hard.
- **Avoid:** Roblox's route there: an open platform first, restrictions added under lawsuits. Also avoid paid fast-track review (50,000 Robux) and sharing gated on engagement from strangers.
- **How it maps:** Nothing new in the format. 10.2's sharing ladder (family, then class, then a reviewed gallery) already does this. Add one line to `competitors.md` and the positioning: Wishbox lets a child share a working game with their class the same day, with a teacher's approval. That's a concrete difference from Roblox Build.

### 5. Treat model-driven playtests as a supplement and borrow "Inconclusive" (MVP)

- **Take:** Roblox's playtest agent drives the character with a language model and reports Pass, Fail, Inconclusive or Error. Roblox warns about false passes, caps it at 50 turns and says it fails at anything needing reflexes (section 6). Build has no automated playtest at all yet. Lumen's deterministic planner and bots are the stronger design. The verdict vocabulary is worth taking: a run that couldn't decide is different from a pass.
- **Avoid:** Making a model-driven agent the main check, or counting "didn't find a problem" as "works".
- **How it maps:**
  - In 6.3, add `inconclusive` to `PlaytestRun.result` (the bot hit its cap without winning or getting stuck, or the genre has no planner). Inconclusive never counts towards a pass, and a version whose only results are inconclusive is shown as "Lumen couldn't finish testing this" rather than "works".
  - If a model-driven explorer is added later (for story or quiz genres), it reports findings only and never blocks or passes.

### 6. Measure fun with play-through, first-play bounce and return visits, without an engagement feed (MVP to instrument, later for the gallery)

- **Take:** Roblox's most important ranking signals, after a decade of tuning, are play-through rate, first-play bounce (players who leave within 60 seconds), play days at D1, D2-7 and D8-28, and playtime, all as per-player averages so small games aren't penalised. In June 2026 it dropped a short-term signal because it rewarded games with click-grabbing thumbnails (section 8). These are the best public evidence of what "a game kids like" looks like in numbers.
- **Avoid:** Using them to maximise time on the platform. Avoid an algorithmic feed for children, playtime as a creator reward, and thumbnail optimisation.
- **How it maps:**
  - In 6.7 and 6.8, add real-play signals collected in the pilot from family and class plays: first-play bounce (closed within 60 s), finish rate, replay rate, and "played again on another day".
  - Use them to calibrate Lumen's heuristics (for example, does "too hard for `kid-9`" predict high bounce?) and as ground truth next to the 3-face fun scale.
  - Per-game, per-player averages, no cross-child profiling, and no data used for ranking in under-13 contexts without counsel's review.
  - In a later public gallery, use them only to pick the curated set staff review, never to order an infinite feed.

### 7. Turn "leaderstats" into a zero-effort HUD and add creator-made achievements (MVP for the HUD, later for achievements)

- **Take:** In Roblox, a folder named `leaderstats` becomes an on-screen scoreboard with no UI code. It's probably the most-used piece of Roblox UI because it costs four lines. Roblox badges give players something to find, and Build generates "achievements" automatically (sections 3 and 6).
- **Avoid:** Badge rarity across all players, global leaderboards of children, and anything that ranks kids against strangers.
- **How it maps:**
  - In 4.4, `var.show` already exists. Make every var with `show: true` appear in a standard HUD with an order field (like `Priority`), plus a `stage` display for obbies.
  - Add a later `achievement` primitive: a name from `text`, a condition (the same `Condition` type as `win`), and an icon from the library. Achievements are local to the player's device or family, shown on the end screen.
  - Kids can make them ("Found the secret cloud"), which is a design act in itself.

### 8. Add an `interact` primitive modelled on ProximityPrompt, and `tap` for pointer games (MVP)

- **Take:** ProximityPrompt gives "Press E to open" with an action label, an optional hold time and range, and it shows the right key, button or tap target for each device. ClickDetector covers tapping an object (section 3). Both remove whole categories of input code.
- **Avoid:** Per-device input code in games. Roblox's Input Action System arrived late for the same reason (section 1).
- **How it maps:**
  - Add `interact` to 4.2 with params `label` (a `text` key), `holdMs` (0..2000) and `range`. The player draws the prompt for the current device and fires an `interact` event when the `action` input is used in range.
  - Add a `tap` event for entities in pointer games (clickers, puzzles).
  - Lumen's static checks gain "every interact is reachable", which the reachability graph already supports.

### 9. Show rules as readable sentences, and make that the first rung of a learning ladder (MVP for the view, later for editing)

- **Take:** Roblox kids stall at the jump from placing parts to writing Luau plus engine plumbing, and paid courses exist to bridge it (section 10). Roblox's AI now removes the empty canvas but, as critics say, skips the learning. Wishbox' rules are already `when / if / do` data, which can be shown as sentences a 9-year-old can read: "When the hero touches lava, lose a heart."
- **Avoid:** Hiding the recipe behind the chat, so kids can only ask Boo and never see how their game works. Also avoid dropping kids straight into a text language.
- **How it maps:**
  - In 7.1 or the studio section, the MVP recipe view renders each rule as a sentence with the changed parts highlighted after each edit.
  - Later, the same sentences become editable with dropdowns (pick the event, the condition, the action from the closed sets), which is a step before 3.3's block scripting.
  - A suggested ladder for the plan: play → knobs → ask Boo → read rules → edit rules → blocks (11 to 12).

### 10. Keep the crew's specialist structure, and give each role its own evals and a plan card for big changes (later)

- **Take:** Roblox Build uses a lead agent and parallel specialists for scripting, scenes and UI. Each gets only the context its role needs, models are tiered by job, and each role has "dedicated evaluations" (section 6). That matches Wishbox' crew closely and supports the plan. Assistant's Planning Mode, where "plans never auto-execute", is a good pattern for big changes.
- **Avoid:** Plans as a gate on every edit; kids won't read them. Avoid generating code in any specialist.
- **How it maps:**
  - In 6.8, split the golden sets per role (Fern's layouts scored on reachability and spacing, Penny's tuning on hitting the difficulty band, Wisp's text on safety and reading level), not only end to end.
  - In 5.3, for structural edits only ("add a second level", "make it a racing game"), Boo shows a two- or three-line plan card the kid taps to build. Knob and content edits stay instant.

### 11. Build a shelf of vetted parts, with links back to their source like packages (later)

- **Take:** Free models are how Roblox kids get mechanics they can't build, and Packages show a clean way to reuse things across projects: a version history, a link on each copy, updates that stop when a copy is modified, and permissions (sections 4 and 5).
- **Avoid:** Shared *code*. Roblox spent 2019 to 2024 fighting backdoors in free models with bans, scanning, verification and human review. Also avoid silent auto-update into a child's game.
- **How it maps:**
  - A later "parts shelf" in section 8 or 7: staff-made prefabs plus their rules (a "spinning lava bar", a "locked door with key", a "boss that patrols") that a kid or Boo can insert.
  - Each inserted part records `{ partId, version }`. If the source gets a new version, the studio offers "Lumen can update this part" only when the copy is unmodified, and the update goes through normal review.
  - Kids' own parts can be shared within a family or class later, with the same approval as games. Because parts are spec data, they can't carry code.

### 12. Generate art into fixed part schemas, the way Cube 4D generates working cars (later)

- **Take:** Cube 4D makes generated objects *functional* by generating into a schema with named parts that existing scripts drive, and a retargeting step fits the scripts to the object's size (section 6). Players asked for things outside the schemas, which shows where the limits are.
- **Avoid:** Free-form generated objects with no rig, which can't move or be checked.
- **How it maps:**
  - In 8.3, Peaches' constrained vector sprites should target schemas that match 8.1's rig: `ghost-1` (body, face, arms, hem), `critter-1`, `item-1`, `platform-1`.
  - A generated hero then animates with the existing rig, and its hitbox is derived from the schema for Lumen.
  - Out-of-schema requests are logged like "I can't do that yet".

### 13. Derive a content descriptor from the spec instead of a questionnaire (later)

- **Take:** Roblox's questionnaire produces maturity labels and IARC ratings, and unrated games became unplayable (section 9). Parents understand short descriptors ("cartoon stomping, mild spooky").
- **Avoid:** Asking a child to fill in a rating form, or a label the system can't check.
- **How it maps:**
  - In 6.5, Lumen computes descriptors from primitives and assets: `stomp` or `projectile` present gives "cartoon action"; spooky theme assets give "mild spooky".
  - Text descriptors come from Wisp's classifier.
  - Shown on the parent page and with every share request, and checked again when a new version is shared.

### 14. Text the player sees never comes from runtime input (MVP, already mostly in place)

- **Take:** Roblox makes creators filter any displayed text "that you don't have explicit control over", and removes games that don't (section 9). Wishbox' `text` table, reviewed by Wisp, is a stronger version of the same rule.
- **Avoid:** Any later primitive that shows typed player input (name entry, signs, chat bubbles) without the same checks.
- **How it maps:** State it as a schema rule in 3.2 and 4.6: player-visible strings come only from `text` keys. A future "type your name" primitive picks from the generated nickname list for under-13s.

### 15. Protect determinism as the format grows (MVP, already planned)

- **Take:** Roblox spent 2026 adding fixed-rate simulation, named input actions and rollback with a 0.1-stud tolerance, and still calls mispredictions "100% unavoidable" (section 1). Wishbox' principle 4 is the property Roblox is working back towards.
- **Avoid:** Small leaks that break it later. Examples: a "random" primitive reading `Math.random`, a timer reading wall-clock time, the 3.3 script VM exposing time, or a WebGL renderer feeding back into simulation.
- **How it maps:** 11.3's cross-browser golden traces already cover this. Add a CI rule that every new primitive ships with a golden trace, and a lint that bans `Math.random`, `Date`, `performance.now` and trig functions in `@wishbox/engine` simulation code.

### 16. Offer an MCP or tool interface to the spec, review and engine for staff and the crew (later)

- **Take:** Roblox exposes Studio to Claude Code, Cursor and others through a built-in MCP server (read and edit, run, playtest, screenshot, simulate input), and runs Luau remotely through Open Cloud (section 6).
- **Avoid:** Arbitrary code execution (`execute_luau`) as a tool. Wishbox' tools should be the same closed operations the studio uses.
- **How it maps:** In 9.1, an internal MCP server over `@wishbox/spec` and `@wishbox/review`: `spec.validate`, `spec.patch`, `review.run`, `playtest.run`, `render.frame`. Staff use it to author templates with Claude Code, and the same tools back the crew's pipeline.

### 17. Never: a creator economy, paid visibility, random paid rewards, or engagement-ranked feeds (never)

- **Take:** What motivates Roblox creators apart from money: people playing their game, likes, badges, being featured and recognition from peers (section 8). Wishbox can give the safe versions: plays and preset reactions from family and class, Lumen's "finished it" stamp, remix counts, and occasional staff features.
- **Avoid:**
  - Robux-style currencies and cash-out.
  - Paid fast-track review.
  - Ads to buy players.
  - Paid random items, even with odds shown.
  - Follower counts for children, public creator leaderboards.
  - Rewards tied to playtime.
  - Algorithmic feeds.

  These produced clone waves, exploitative teen work arrangements and a run of lawsuits (sections 8 and 9).
- **How it maps:** Add these to 4.6 and 10.2 as explicit product rules, with Roblox as the stated reason, so they aren't reopened later.

---

## 3. Proposed edits to platform.md

Not applied. In order of priority:

- **3.1 The game format.**
  - Add `attrs` on `Prefab` and `EntityInstance`, and rule conditions and actions that read and write them on `self` and `other`.
  - State that events can match tags.
  - Define rule firing order within a step.
- **4.2 Interaction.**
  - Split `collide` into `touch.enter`, `touch.stay` and `touch.exit`, with once-per-contact by default and `cooldownMs`.
  - Add `interact` (label, holdMs, range), `tap`, `pad.jump`, `pad.speed`, `platform.fade`, `conveyor`, and `checkpoint` with an optional `stage` var.
- **4 (new 4.7) Events.** One closed list of rule events, including hero state events (`hero.landed`, `hero.jumped`, `hero.hurt`, `hero.died`), `var.changed` and `attr.changed`.
- **7.1 Template catalogue.** Add a 2D obby template ("Cloud climb" or similar) to the MVP, with stage count, difficulty and theme knobs.
- **11.1 MVP.** Add the obby template, `interact`, the new pads and platforms, and the rule sentences in the recipe view.
- **6.3 Automated playtesting.** Add `inconclusive` to `PlaytestRun.result`, never counted as a pass. Say that any model-driven explorer reports findings only.
- **6.7 and 6.8 Fun heuristics and evals.**
  - Add real-play signals from family and class plays (first-play bounce under 60 s, finish rate, replay rate, return on another day) as ground truth for the heuristics.
  - Add per-role golden sets for Fern, Penny and Wisp.
- **4.4 Rules, scoring and flow.** Standard HUD ordering for shown vars (a `Priority`-like field) and a `stage` display. Add `achievement` as a later primitive.
- **5.3 Edits.** A plan card for structural edits only.
- **6.5 Content safety.** A content descriptor computed from primitives, assets and text, shown to parents with share requests.
- **3.2, 4.6 and 10.2 Product rules.**
  - Player-visible text only from `text` keys.
  - No paid visibility or review, no follower counts or creator leaderboards for children, no playtime-based rewards, no algorithmic feed.
  - Note Roblox as the reason.
- **7 or 8 (later).** A vetted parts shelf with `{ partId, version }` links and update offers for unmodified copies.
- **8.3 Generated assets.** Generate sprites into fixed rig schemas (`ghost-1`, `critter-1`, `item-1`).
- **9.1 Stack (later).** An internal MCP server over spec, review and playtest tools for staff template authoring.
- **11.3 What to build first.** Every new primitive ships with a golden trace; lint bans non-deterministic calls in simulation code.
- **12 Open questions.** Add one: Roblox Build's docs say it currently focuses on 2D and 2.5D genres (clicker, arcade, collect-and-score, side-scroller, puzzle) for age-checked kids 9+, which overlaps Wishbox. Should the positioning in `competitors.md` be updated, and does it change the family-versus-school priority?

---

## 4. What couldn't be verified

- **Build:**
  - whether its gameplay logic is generated as Luau;
  - what its "quick safety check" covers;
  - how many free prompts it gives;
  - whether its 2D and 2.5D focus still holds (the docs and the December post differ).
- **Assistant:** how undo works today (only the 2024 beta wording was found).
- **Kids and Select publishing:** which threshold is current, 100 unique plays and a 50,000 Robux expedited fee (docs) or 500 engaged players and 100,000 Robux (an earlier DevForum post).
- **Discovery:** the definition of a "qualified" or "engaging" play; how technically broken games are treated beyond bounce and play-through.
- **Obbies:** any data on the share of first games that are obbies; visit counts for Tower of Hell and Obby Creator come from third-party trackers.
- **Creator Store:** whether a script warning appears when inserting a Toolbox model; whether "Endorsed" models still exist.
- **Moderation:** image and mesh moderation details (the docs page returned 404); current voice chat age rules.
- **Data stores:** how long key versions are kept (30 days is likely but not confirmed on the page read).
- **Lawsuits:** the state suits, Hindenburg figures, People Make Games quotes and the MDL were seen through press and search snippets only; total settlement counts come from a secondary tracker.
- **Engine:** CollectionService tag replication and limits; Touched behaviour for anchored parts moved by CFrame beyond "two anchored parts will never fire the Touched event on each other".
- **Company claims:** Roblox's own metrics (Build's 90% cost cut and 1.3 million alpha players, Cube 4D's 64% play-time gain, Sentinel's 70% share, creator earnings) haven't been checked independently.
