# Unity and Unreal Engine for Wishbox

Written 2026-12-28 for Naib. This asks whether Wishbox should adopt Unity or Unreal Engine 5,
as the core engine or in a narrower role. Every web source was opened on 2026-12-28 unless a
line says otherwise. Each claim is marked as one of three kinds:

- **Sourced:** stated by an official page or a named document, cited inline.
- **Measured by someone:** a number a named person or vendor reported, with their setup.
- **Estimate:** my own judgement. Nothing here was measured for this report, and neither
  engine was installed.

## The answer

Keep the Rust engine. Neither Unity nor Unreal can be Wishbox's core without giving up the
three things the product is built on: bit-identical replays across browser, phone and server,
a first load in the hundreds of kilobytes, and a server that proves each game before a child
plays it.

Three facts decide it:

1. **Determinism across targets is not on offer from either engine.** Unity's own Web docs
   say physics in a Web build "aren't guaranteed to produce the exact same results as in the
   Unity Editor or on other platforms", because WebAssembly can't flush denormals the way
   Unity's native builds do ([Unity 6.7 Web technical limitations](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/technical-overview.md)).
   Burst's `FloatMode.Deterministic` covers only Burst-compiled code on 64-bit architectures
   and doesn't cover managed C# ([Burst float determinism](https://docs.unity.com/en-us/engine/6000.7/manual/programming-environment/script-compilation/burst/compilation/float-precision-determinism.md)).
   Unreal's networked physics corrects divergence by resimulating from the server's state,
   which assumes clients drift ([Physics in Unreal Engine](https://dev.epicgames.com/documentation/unreal-engine/physics-in-unreal-engine)).
   To meet our requirement inside either engine we would write our own deterministic
   simulation in it, which is the engine we already have.
2. **The browser download is one to two orders of magnitude over budget.** A former Unity
   engineer stripped an empty Unity 6.0.23 project to 2.0 MB Brotli, from 10.7 MB for the
   default URP template (measured by someone: [aras-p gist](https://gist.github.com/aras-p/740c2d4f9977ce92b7de72b1394dd365)).
   The first-load line for tier 3 is 470,557 bytes gzipped (`budgets.toml`
   `first_load_tier3`, set from P0-6's measurement and re-baselined at P0-4). Unreal's browser
   target shipped on 10 December 2026 as experimental, Chrome-first, with no published size
   ([UE 5.9 release post](https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274)).
3. **Neither runtime runs where Lumen runs.** Lumen runs `review.wasm` in Node workers today
   and the live layer runs `sim.wasm` in workerd. Unity and Unreal servers are native
   processes (Unity's Dedicated Server target, Unreal's source-built server target). They
   can't run in an isolate, and a native process per proof costs far more per run than a
   wasm instance in a worker.

What either engine would add is real but mostly beyond what a child's game needs now:
physically based lighting, a large asset and animation toolchain, and console ports through
existing platform support. The narrow uses worth keeping on the list are an optional export
of a kid's game into a professional engine for older kids (option e), and, if consoles become
a priority and our own native player hits a wall, a console shell. Both are later and both
are small. Section 5 has the conditions that would change this.

---

## Part 1. The engines as they stand

### 1.1 Versions

| | Unity | Unreal Engine |
|---|---|---|
| Current release | Unity 6.7 LTS, released 9 Dec 2026, the last Unity 6 release, with two years of support ([Unity blog](https://unity.com/blog/unity-6.7-lts-is-now-available)). Unity's releases page still lists 6.3 LTS as latest LTS, supported to Dec 2027 ([unity.com/releases](https://www.unity.com/releases)) | UE 5.9, released 10 Dec 2026 ([forum announcement](https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274)) |
| Next | Unity 7, "early 2027", moving the script runtime from Mono to CoreCLR ([Unity blog](https://unity.com/blog/unity-6.7-lts-is-now-available)). Docs for 7000.0 are already published. Unity 7 is an "Evaluation Version" under terms that let Unity "update its pricing or business model" at general availability ([Unity 7 Additional Terms](https://www.unity.com/legal/unity7-terms-of-service/software), dated 6 Oct 2026 per search summary) | UE 6 merges UE5 and UEFN, with Verse as the main gameplay language; early access is reported for the end of 2027 ([Epic, The road to UE 6](https://www.unrealengine.com/news/the-road-to-ue-6); timing from [GamesBeat](https://gamesbeat.com/how-epic-games-plans-to-unify-its-developer-and-creator-ecosystems-using-verse-lore-and-unreal-engine-6-exclusive/); both pages blocked automated fetch, so this is from search summaries) |

### 1.2 Architecture and features

| Area | Unity 6.x | Unreal Engine 5.9 |
|---|---|---|
| Core | C++ engine; game code in C# on Mono (editor) or IL2CPP (ahead-of-time C# to C++) on iOS, Web and consoles. Data-oriented stack (Entities, Burst, Jobs) alongside GameObjects | C++ engine with a reflection system; Actors and Components; editor and runtime built from one source tree |
| Rendering | URP (mobile and web) and HDRP. 6.7 adds Surface Cache GI to URP ([Unity blog](https://unity.com/blog/unity-6.7-lts-is-now-available)) | Nanite, Lumen GI (an Epic feature, unrelated to our Lumen), virtual shadow maps. The web target uses the mobile renderers and excludes Nanite, virtual shadow maps and ray tracing ([forum thread](https://forums.unrealengine.com/t/web-platform-experimental/2852880); [Cinevva summary](https://app.cinevva.com/news/2026-12-13-unreal-5-9-browser-export)) |
| Physics | PhysX (3D), Box2D (2D), Unity Physics and Havok for Entities. Havok leaves the Pro, Enterprise and Industry plans on 6.0 LTS in 2026 (search summary of [Unity pricing updates](https://unity.com/products/pricing-updates)) | Chaos |
| Scripting | C#; no runtime code generation on AOT targets: "Web is an AOT platform, so it doesn't allow dynamic generation of code using `System.Reflection.Emit`. This is the same on all other IL2CPP platforms, iOS, and most consoles" ([Unity Web limitations](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/technical-overview.md)) | C++ and Blueprints. Verse is UEFN-only until UE 6 (see 1.1). 5.9 expands Python and adds Unreal Assistant and Unreal MCP for coding agents ([release post](https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274)) |
| Runtime content | Addressables and AssetBundles, built in the Editor per platform; glTFast imports glTF at runtime without rebuilding bundles ([glTFast runtime import](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.9/manual/ImportRuntime.html)) | Pak files and IoStore containers, cooked by the editor per platform. UEFN's "Push Changes" packages, uploads and cooks every non-live edit ([UEFN playtesting docs](https://dev.epicgames.com/documentation/fortnite/playtesting-your-island-in-unreal-editor-for-fortnite)) |
| Headless and server | `-batchmode -nographics` on desktop players, and a Dedicated Server sub-target for Linux, macOS and Windows ([Unity Dedicated Server](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/dedicated-server/build.md)) | Dedicated server targets need a source build of the engine ([Epic dedicated server guide](https://dev.epicgames.com/documentation/unreal-engine/setting-up-dedicated-servers-in-unreal-engine)); `-nullrhi` for GPU-less runs (community reports) |
| Editor vs runtime | The Editor is a licensed desktop tool. Players are separate builds. Terms bar offering Editor functionality to end users as a service (1.4) | Editor and tools are part of the licensed technology; a product that ships them is an "Engine Product" (1.4) |
| AI | Unity CLI lets coding agents operate in a project (6.7). Unity AI generators and an assistant are in the Editor; a text-to-casual-game beta was announced for GDC 2026 ([PC Gamer](https://www.pcgamer.com/software/ai/unity-boss-who-once-called-out-the-idiocy-of-the-metaverse-now-says-his-companys-new-ai-tech-will-enable-developers-to-prompt-full-casual-games-into-existence-with-natural-language-only)) | Unreal Assistant, Unreal MCP and Unreal Canvas asset generation (5.9 release post; competitors.md section on UEFN v44.00) |

### 1.3 Web export

| | Unity Web | Unreal web (5.9) |
|---|---|---|
| Status | Supported. WebGL2 by default; WebGPU is listed as experimental in the 6.5 and 6.6 graphics docs (search summary) | Experimental, released 10 Dec 2026, "powered by WebAssembly and WebGPU". "It currently requires a source build and a C++ project, and Chrome offers the best experience" ([release post](https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274)). Preview 2 moved to 64-bit WebAssembly ([Wccftech](https://wccftech.com/unreal-engine-5-9-preview-2-brings-browser-based-gaming-to-blueprint-only-projects-enables-ai-workflows-by-default-and-improves-rendering/)) |
| Browsers | Desktop Chrome, Firefox, Safari, Edge; iOS Safari 15+, Chrome 58+ on Android; can be embedded in a WebView ([Unity browser compatibility](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility.md)) | Chrome recommended. Known issue UE-419831: on iOS 26.0.1 packaged games show no UI in any browser; "confirmed working on iOS 26.3, 26.5 and 27", fix planned for 5.9.1 (Epic staff in the release thread) |
| Hosting | Brotli recommended, over HTTPS | HTTPS, cross-origin isolation headers and byte-range requests (Cinevva, quoting Epic's packaging guide) |
| Download | Measured by someone, Unity 6.0.23, Brotli: default 3D URP template 10.7 MB; 2D built-in 7.7 MB; fully stripped empty project 2.0 MB (0.4 MB data, 1.5 MB code) ([aras-p](https://gist.github.com/aras-p/740c2d4f9977ce92b7de72b1394dd365)). A later commenter got a new 2D project to about 5 MB with the same steps | No published 5.9 figures found. For scale only: UE4's HTML5 target, removed after 4.23, had a minimal package around 27 MB compressed (forum report, UE 4.10). Estimate: a 5.9 web build will be in the tens of megabytes |
| Memory | An empty Unity 6000.0.41f1 release build used about 200 MB (forum report, [Unity discussions](https://discussions.unity.com/t/web-build-memory-consumption-on-unity-6/1613334)) | No figures published; 5.9 added support for heaps over 2 GB |
| Threads | No managed C# threads on Web; native engine code and Burst jobs can be multithreaded ([Unity Web limitations](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/technical-overview.md)) | Needs cross-origin isolation, which implies SharedArrayBuffer threads (inference from the hosting rule) |

**Pixel Streaming** runs an Unreal instance on a GPU server and sends video over WebRTC. By
default one instance serves one user, and each stream uses one GPU encoder session up to the
card's limit ([Epic hosting guide](https://dev.epicgames.com/documentation/unreal-engine/hosting-and-networking-guide-for-pixel-streaming-in-unreal-engine);
[Pixel Streaming reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-pixel-streaming-reference)).
Reported costs are vendor or anecdotal: about $1 per hour on an AWS g4dn in a 2022 forum
post, and "from $0.24 per hour" GPU instances from CoreWeave ([CoreWeave](https://www.coreweave.com/pixel-streaming)).

### 1.4 Licensing and terms

| | Unity | Unreal Engine |
|---|---|---|
| Fees | Seats, no runtime fee. The Runtime Fee announced in September 2023 was cancelled on 12 Sep 2024 ([Unity blog](https://unity.com/blog/unity-is-canceling-the-runtime-fee)). Personal is free to $200,000 of revenue and funding; Pro covers $200,001 to $24,999,999 ([terms update](https://unity.com/en/blog/terms-update-runtime-fee-cancellation)). Pro rose 5% from 12 Jan 2026, to about $2,310 per seat per year (search summary of Unity's pricing pages) | 5% royalty on lifetime gross revenue above $1M per product, "regardless of who collects it"; 3.5% under Launch Everywhere with Epic; Epic Games Store sales are royalty-free (Epic license page and FAQ via search summary; [PC Gamer](https://www.pcgamer.com/unreal-engine-games-no-longer-owe-royalties-on-their-first-dollar1m-in-revenue)). From 10 Dec 2026, companies under $10M revenue need no seat licence, and engine source may be shared publicly under the EULA ([GamingOnLinux](https://www.gamingonlinux.com/2026/12/epic-games-get-more-generous-with-the-new-unreal-engine-5-9-eula/)) |
| Runtime grant | "Unity grants you the right to distribute the Unity Runtime without royalty, revenue share, or a runtime fee... for any Projects created with Unity 6 or any earlier versions" (section 2.2, [Editor Software Terms](https://unity.com/legal/editor-terms-of-service/software), last updated 16 Nov 2026). Unity 7's terms are not settled (1.1) | Royalty applies to the product's revenue. For a subscription product like Wishbox, that is subscription revenue once a product passes $1M |
| Platforms and tools for end users | The grants "are primarily for creators creating first-party content"; a "service provider, Platform... may need a separate grant of rights" (section 2). Section 2.1: "You may not make available all or any part of the Unity Editor or its functionality, nor process data using the Unity Editor... through any cloud, hosting, application services provider... to or for End Users" | A product that includes the editors and tools, or is "designed or made available to enable others to create, build, package, or export their own Products", is an Engine Product. If it lets end users export content containing Licensed Technology, "that exported material is a separate Product", and "you must notify your end users... and require them to agree to be bound by this Agreement, including its royalty obligations". The October 2026 change log makes revenue from end-user sellers of in-game content royalty-bearing (EULA text via search summary; [EULA](https://www.unrealengine.com/eula/unrealengine) and [change log](https://www.unrealengine.com/eula-change-log/unreal) returned 403 to automated fetch) |
| Children's data | The Unity runtime itself is not addressed in the Editor terms. Unity Ads and Analytics have child-app designations that restrict to contextual ads ([Unity Ads child data laws](https://docs.unity.com/ads/manual/COPPACompliance)). Whether the player sends any telemetry by default, with every Unity service package removed, was not verified and would need a network capture | Epic's terms checked here don't address children's data in shipped games. Fortnite's own child protections are product features, not engine features (competitors.md) |

The rules that bind Wishbox regardless of engine:

- **Apple 1.3 (Kids Category):** apps "may not send personally identifiable information or
  device information to third parties" and "should not include third-party analytics or
  third-party advertising", with narrow exceptions ([App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)).
- **Apple 2.5.2:** apps may not "download, install, or execute code which introduces or
  changes features or functionality of the app".
- **Apple 4.7:** apps may offer "HTML5 and JavaScript mini apps and mini games" and
  streaming games, with filtering, reporting, blocking, an index with universal links (4.7.4)
  and age restriction (4.7.5).
- **COPPA:** the amended rule took full effect on 22 April 2026 and requires separate
  verifiable parental consent to disclose children's data to third parties for targeted
  advertising and other non-integral purposes ([Federal Register](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule);
  [Hunton](https://www.hunton.com/privacy-and-cybersecurity-law-blog/coppa-rule-amendment-compliance-deadline-approaches)).

---

## Part 2. Fit for Wishbox

### Q1. Instant, no-compile game creation from a recipe

Wishbox's turn is data. The model emits recipe ops over eleven generic blocks, plus optional
modules in a TypeScript subset that `packages/mechanics` compiles to our own bytecode and
`crates/script` interprets with exact fuel (build-plan.md D3, D20, section 3.5). Nothing is
compiled per game, and the chat-edit target is 2.5 s p50 (`budgets.toml`).

**Either engine could host the same model, but only as a data-driven runtime we write inside
it.** The engines' own content paths don't fit a turn of a few seconds:

- **Unity's content path is the Editor.** Addressables and AssetBundles are built in the
  Editor per platform. Section 2.1 of the Editor terms bars processing data with the Editor
  for end users through a hosted service, so building a bundle per kid's game in a cloud
  Editor is not allowed without a separate grant. What works at runtime is constructing
  objects from C# code, loading glTF through glTFast, and loading textures and audio from
  bytes. That is a recipe interpreter written in C#.
- **Unreal's content path is cooking.** UEFN, Epic's own creator product, still packages,
  uploads and cooks on every non-live change, and its forum has many reports of slow or
  failing pushes (Q5 precedents). A standalone UE game would need the same kind of runtime
  interpreter in C++.
- **Game logic would need an interpreter either way.** C# can't be generated at runtime on
  IL2CPP targets (Web, iOS, consoles), and Blueprints and C++ are compiled in the editor.
  The options are an embedded interpreter (a Lua or JavaScript interpreter in C#, an IL
  interpreter, or our own bytecode VM ported to C# or C++) or linking our Rust `script` crate
  as a native plugin. VRChat is the closest shipped precedent: Udon is a bytecode VM inside
  Unity that runs creator programs, and VRChat's docs say UdonSharp code is slower than C#
  and advise against large loops ([VRChat Udon VM](https://creators.vrchat.com/worlds/udon/vm-and-assembly);
  [performance tips](https://creators.vrchat.com/worlds/udon/udonsharp/performance-tips)).

**Cost (estimate).** Rewriting the recipe interpreter, the eleven blocks, the registry and the
module VM in C# or C++ is most of the engine work Wishbox has planned, done a second time in
a language the rest of the stack doesn't share. Linking the Rust crates as a native plugin
avoids the rewrite, which is option (b) in Q5.

### Q2. Determinism across browser, iOS, Android and server

The contract is f64 compute, f32 storage, pinned `libm`, NaN as a fault, one wasm build, and a
native host build on x86-64 and aarch64 that must hash equal (abi-v1.md section 2;
build-plan.md 6.7). This is checked per commit on Chromium, Firefox, WebKit, workerd and
native, and nightly on iOS WKWebView and Android WebView.

| Source of divergence | Unity | Unreal |
|---|---|---|
| Physics engine | PhysX "enhanced determinism" is for repeat runs given deterministic insertion order on one platform; a same-platform inconsistency report was closed Won't Fix ([UUM-7392](https://issuetracker.unity.com/issues/7584/physx-simulation-is-not-consistent-on-the-same-platform-with-the-same-input)). Box2D: "Cross-machine determinism is unreliable" ([Unity support](https://support.unity.com/hc/en-us/articles/360015178512-Determinism-with-2D-Physics)). Unity Physics and Havok: "deterministic per architecture", per Unity staff on the forum ([thread](https://forum.unity.com/threads/what-is-the-current-state-of-the-cross-platform-determinism-of-unity-physics.922055/)) | No official cross-platform determinism claim for Chaos found. Networked physics uses server-authoritative resimulation, which corrects divergence rather than ruling it out ([Physics in Unreal Engine](https://dev.epicgames.com/documentation/unreal-engine/physics-in-unreal-engine)) |
| Web vs native floats | Official: Web physics may differ from other platforms because Wasm can't set FTZ/DAZ ([Unity Web limitations](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/technical-overview.md)) | Not documented. Native builds and the Wasm build use different compilers and flags (estimate: same class of risk as Unity) |
| Compiler | Burst `FloatMode.Deterministic`: deterministic maths, no reordering, denormals flushed everywhere, "only supported on 64-bit architectures", "only applies to Burst-compiled code", NaN bit patterns not guaranteed ([Burst docs](https://docs.unity.com/en-us/engine/6000.7/manual/programming-environment/script-compilation/burst/compilation/float-precision-determinism.md)). IL2CPP turns C# into C++ compiled by each platform's toolchain; no cross-platform float guarantee is documented for it | MSVC, Clang and Emscripten per target; no engine-level float guarantee |
| Iteration order, time | Both engines run gameplay on a variable frame tick by default, with fixed-step physics options | Same |

**What it would take.** A simulation that is ours from end to end, fixed-step, with our own
maths and integer or pinned-float rules, running inside the engine and never touching its
physics. Community projects show the shape: a fork of Unity's DOTS physics with soft floats
claims cross-platform determinism ([Kimbatt/unity-deterministic-physics](https://github.com/Kimbatt/unity-deterministic-physics)).
That is our Rust kernel rewritten, or our Rust kernel linked in. In both cases the engine
supplies nothing to the deterministic part, and every engine build becomes another target in
the determinism matrix.

### Q3. Lumen-style proving on the server

Lumen steps `review.wasm` in isolated Node worker threads, reads envelopes and runs searches
against a work-unit budget of 2,000,000 per review, with a certificate target of 2 to 15 s
(`budgets.toml`; build-plan.md D1). Live sessions run the same `sim.wasm` in workerd.

- **Unity:** a Dedicated Server or `-nographics` Linux build is a full native process. It can
  step a scene headless, but it starts the engine, loads managed code and scenes, and holds
  memory per process. It can't run inside workerd. Running a proof per process, or a pool of
  long-lived processes that reload scenes, is possible (estimate: hundreds of megabytes per
  process and startup in the order of a second or more, against a fresh wasm instance in a
  worker in milliseconds; to measure if it ever matters).
- **Unreal:** a dedicated server needs a source build and is heavier than Unity's (estimate).
- **The proof only counts if the client runs the same simulation.** With either engine as
  core, the server's native Linux build and the browser's Wasm build would differ in float
  behaviour (Q2), so a certificate would prove the server's game, not the child's.

If the simulation stays in Rust, none of this applies: Lumen keeps running on `review.wasm`,
and the engine is only on the client.

### Q4. Browser delivery

| Budget (Wishbox) | Unity Web | Unreal web 5.9 |
|---|---|---|
| First load, tier 3: 470,557 bytes gz (`budgets.toml`) | 2.0 MB Brotli for a fully stripped empty project, 7.7 to 10.7 MB for the default templates (measured by aras-p, Unity 6.0.23). About 4 to 23 times the budget before any game content | No published size. Estimate: tens of megabytes |
| Memory, tier 3: about 65 MB across play arena, review arena, snapshots and renderer (`budgets.toml` `[memory_mb.tier3]`) | About 200 MB for an empty release build (forum report, 6000.0.41f1) | No figures; heaps over 2 GB supported |
| iPhone Safari and WKWebView | Supported on iOS Safari 15+ (Unity docs) | UI missing on iOS 26.0.1; works on 26.3 and later per Epic staff; Chrome is the recommended browser |
| Many games per page (previews) | One canvas and WebGL context per instance (estimate from the engine's design) | Same |
| Startup | Not measured here. Download, Wasm compile and managed-code initialisation scale with the sizes above | Not measured here |

Both would also need Unity's or Unreal's UI in place of our DOM overlay and the `render.wasm`
widget path (build-plan.md D10, ADR 012), or a bridge between them.

### Q5. The alternative architectures

**(a) Replace our engine entirely.** Fails determinism (Q2) and the server proof (Q3), and
the browser budget by a wide margin (Q4). It also moves the model's recipe and the module VM
into C# or C++, so the TypeScript service, the schema crate and the engine would no longer
share code. Estimate: 9 to 15 months of rework, and the result would still need our own
deterministic kernel inside the engine to keep Lumen.

**(b) Keep the Rust simulation and Lumen; use the engine only to draw.** This is technically
sound. `sim.wasm` already writes a compact frame list that a separate renderer reads
(build-plan.md D10), so a Unity or Unreal presentation layer could read the same list.
- In the browser, the Rust sim would be linked into the engine's Wasm module (for Unity, as a
  native plugin compiled with Emscripten), or run as our own `sim.wasm` beside it with frames
  copied across. The first adds an Emscripten build of the sim to the determinism matrix; the
  second keeps our build but duplicates the runtime overhead.
- The engine runtime's own weight (2 MB and up for Unity) stays, and replaces a renderer we
  are writing to fit the budget.
- On native iOS and Android it is a reasonable shape: the sim links as a static library and
  the aarch64 host build is already in the matrix.
Estimate: 3 to 5 months for a Unity presentation layer on one platform, plus ongoing
maintenance of two renderers if the web keeps ours.

**(c) A native app with Unity or Unreal as the runtime.** Download size stops mattering in
an app, and the engine's iOS, Android and console ports are mature. The constraints are
store rules and privacy:
- Apple 2.5.2 bars downloading code that changes the app's features. 4.7 permits "HTML5 and
  JavaScript" mini games with filtering, reporting, blocking, an index and age gates. Our
  recipes are data and our modules are interpreted bytecode, which is neither HTML5 nor
  JavaScript, so a native app would rely on the same reading that lets Roblox ship Luau
  experiences (inference; Apple's text doesn't name it). A Wishbox app that loads the web
  player in a WKWebView fits 4.7's wording directly.
- Kids Category 1.3 bars third-party analytics and advertising; every Unity Gaming Services
  and ads package would stay out, and the player's default network traffic should be
  checked by capture.
- The console notes already plan a native player of our own engine with a Rust or wasm2c
  sim and a small renderer trait (console-release.md sections 3 and 6). Unity or Unreal
  would replace the renderer and platform shell, not the sim.
Estimate: 2 to 4 months for a Unity iOS and Android shell around the Rust sim with our own
UI ported; consoles add platform work either way.

**(d) Stream frames from servers (Pixel Streaming).** By default each user holds one engine
instance and one GPU encoder session. At the reported $0.24 to $1 per GPU hour, an hour of
play a day costs about $7 to $30 per child per month (estimate from those figures, before
TURN relay and idle capacity). For comparison, `budgets.toml` sets the whole daily model
allowance at $0.30 per child. Streaming also sends a child's live input and video through a
GPU host as a processor, adds network latency to every jump, and can't play offline. Not
viable for this product.

**(e) Export a kid's game to Unity or Unreal for older kids.** This is the one option that
adds something without touching the core. A recipe is a closed schema, so an exporter can
write a project: scenes or levels from spaces, prefabs or Blueprints from Thing templates, and
C# or C++ classes from blocks and modules.
- **Unity:** we generate files; the user installs Unity under their own licence. Struckd,
  Unity's own kids' game maker, offered export into the Unity Editor when it shut down on
  1 August 2026 (competitors.md). Unity's account and age terms for the user were not
  checked here; the Student Plan requires age 16 (Editor terms section 4).
- **Unreal:** if the export contains Licensed Technology, the EULA treats it as a separate
  product and requires the end user to agree to the EULA and its royalties. A child can't do
  that, so this path is for grown-ups or for exports that contain only our files and assets.
  Counsel should read it before we ship anything.
- Determinism and Lumen's certificate would not carry over; the exported game is a starting
  point, not the same game.
Estimate: 6 to 10 weeks for a Unity exporter covering the 2D modes and `char3d` for wave 1
families, longer for modules. engine.md section 4 already names Phaser and GDevelop as
targets for older kids; Godot (MIT) is another open target with no licence question.

**Precedents.**

| Platform | Engine | What it shows |
|---|---|---|
| Roblox | Its own engine; Luau scripts interpreted | The largest kids' UGC platform built its own runtime and language. Its simulation is not deterministic, and replays record server snapshots (roblox.md) |
| Fortnite Creative and UEFN | Unreal, with Verse | Creation runs in a desktop editor; changes are cooked and pushed to a session; islands run inside Fortnite. Under-13 creation is gated by parental controls (competitors.md) |
| Core (Manticore) | Unreal | Templates in a Windows editor; dormant since late 2024 (competitors.md) |
| Dreams | Media Molecule's own engine on PS4 | Deep creation tools on a custom renderer (competitors.md) |
| Rec Room | Unity, with its own Circuits visual scripting ([Rec Room blog](https://blog.recroom.com/posts/2020/5/21/introducing-circuits-v2)) | UGC logic in a platform-owned language, not in C# |
| VRChat | Unity, with Udon, its own bytecode VM | Interpreted creator code inside Unity, with a documented speed cost |
| Struckd | Unity | Unity-owned kids' 3D maker, shut down on 1 Aug 2026 with export to the Unity Editor |
| Google Playground | Browser; "Unity Spark", a Unity runtime for 3D, in closed beta | 18+ only (competitors.md); a Google and Unity text-to-game platform was reported on 7 Oct 2026 ([Bloomberg Government](https://news.bgov.com/artificial-intelligence/google-unity-launch-platform-to-create-video-games-from-prompts), not read in full) |
| Exists | A fork of Unreal | Text-to-3D multiplayer, not kid-focused, status unverified (competitors.md) |

Every UGC platform on these engines put its own interpreted language between creators and
the engine (Udon, Circuits, Verse). None found ships a cross-platform deterministic replay
that a server proves before play.

### Q6. What would be gained, and what it costs

| Area | Gained with Unity or Unreal | What Wishbox keeps or loses | Does a child-facing product need it now |
|---|---|---|---|
| Graphics | PBR, real-time GI, post-processing, Unreal's high-end renderer (off on its web target) | `toon3d` and the 2D batcher are built for a painted, toon look within 24 MB of renderer memory on tier 3 | No. The art direction is stylised and generated art fills `ArtSlot`s; frame budgets on low-end devices matter more |
| Physics | Mature PhysX, Chaos, Havok, vehicles, ragdolls, cloth | Loses determinism and Lumen's proof. Our eleven modes are designed so Lumen can reason about them (envelopes, reachability) | No. A proved, finishable game matters more than richer physics that can't be checked |
| 3D | Full toolchain, animation, retargeting, navmesh | `char3d`, `vehicle`, `forces`, `rigid` and `rope` are in-house; 3d-readiness.md names 3D characters and rigs as the largest art job | Partly. Animation tooling would help 3D characters; it can be used offline to make assets without shipping the engine |
| Audio | Mixers, spatial audio | Web Audio reactions to semantic events | No |
| Tooling | Editors, profilers, asset pipelines, coding-agent hooks | Our tools are `wbx`, the studio and the explorer | The editor serves professionals; kids never see it. Useful offline for world packs (D25) |
| Platforms | Console and mobile ports, certification experience | console-release.md plans a native player of our own | Later. The strongest gain in the table |
| Iteration | Engine editors iterate in seconds for developers | Wishbox iterates in seconds for children, with no build | Wishbox's design already does this |

The block-and-module design keeps four things neither engine provides: every game is a JSON
document the model edits by ops, a closed vocabulary that Lumen can reason about, modules
that run only as verified bytecode with exact fuel, and a tape that replays forever on any
target.

### Q7. Recommendation and conditions

**Recommendation.** Don't adopt Unity or Unreal as the core or as the browser renderer. Keep
the Rust engine, `render.wasm` and the native host build on their current plan. Put two
small items on the later list:

1. **Export for older kids (option e), after R1.** A spike that writes a Unity project, or a
   Godot one, from a wave 1 recipe. Prefer a target with no end-user licence step. Have
   counsel read the Unreal export clause before considering it.
2. **Engines as offline tools.** Unity or Unreal (or Blender) can stay in the world-pack and
   art pipeline to author meshes and animation that we export to our formats, with no engine
   code shipped to children.

**What would change this.**

- **Determinism stops being a requirement.** If Lumen moved to server-only verdicts with
  sampled play and replays recorded as snapshots, Q2 and Q3 would lose their force. The
  browser budget would still rule out both engines on tier 3.
- **The browser stops being first.** If Wishbox became a native app first with consoles in
  scope, and our native player hit a hard block (for example Rust on PS5, console-release.md
  section 2), option (c) with our sim as a plugin would become worth a costed spike.
- **The first-load budget rises to several megabytes**, for example a tier-1-only product or
  an installed PWA that caches the runtime. Unity Web would then fit on size, though still
  not on determinism unless the sim stays ours (option b).
- **Unreal's web target matures**: production status, published sizes in single megabytes,
  and iOS WebKit parity. Nothing in the 5.9 release suggests this in 2027.
- **Licensing moves.** Unity 7's terms at general availability, and UE 6's terms for Verse
  and UGC, should be re-read if either option (b), (c) or (e) is taken up.

### Options compared

| Option | Determinism and Lumen | Browser budget | App store and COPPA | What it adds | Rough cost (estimate) | Verdict |
|---|---|---|---|---|---|---|
| (a) Replace our engine | Lost unless we rebuild our kernel inside the engine | Fails by 4 to 23 times (Unity, measured base) or more (Unreal, unmeasured) | Workable with third-party services removed | Rendering, physics, tooling | 9 to 15 months, and the kernel is still ours | No |
| (b) Engine as renderer over the Rust sim | Kept, with a new build in the matrix if linked into the engine's Wasm | Fails on the web; fine in native apps | Workable | Better 3D rendering, engine tooling | 3 to 5 months per platform, plus a second renderer to maintain | Not for the web; possible inside (c) |
| (c) Native app on the engine | Kept if the sim stays ours as a plugin | Not applicable | 2.5.2 and 4.7 need care; Kids Category bars third-party analytics | Mature mobile and console ports | 2 to 4 months for iOS and Android, more for consoles | Later, only if our native player is blocked |
| (d) Pixel Streaming | Kept on the server; client is video | Small client, but needs a GPU per player | A GPU host processes children's live input and video | High-end graphics on any device | 1 to 2 months to prototype; about $7 to $30 per child per month to run | No |
| (e) Export for older kids | Not carried into the export | Not applicable | Unreal's export clause needs the end user's agreement | A path into professional tools | 6 to 10 weeks for a Unity exporter, wave 1 families | Yes, after R1, as a spike |

---

## Sources

All opened on 2026-12-28. Pages marked "search summary" blocked automated fetch (HTTP 403)
and were read through search-result text; treat their wording as unverified until opened in
a browser.

**Unity**
- Unity 6.7 LTS announcement, 9 Dec 2026: https://unity.com/blog/unity-6.7-lts-is-now-available
- Unity releases page: https://www.unity.com/releases
- Web technical limitations (6000.7): https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/technical-overview.md
- Web browser compatibility (6000.7): https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility.md
- Optimize Web for mobile (6000.7): https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-optimization-mobile.md
- Burst float precision and determinism (6000.7): https://docs.unity.com/en-us/engine/6000.7/manual/programming-environment/script-compilation/burst/compilation/float-precision-determinism.md
- Dedicated Server build (6000.7): https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/dedicated-server/build.md
- glTFast runtime import: https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.9/manual/ImportRuntime.html
- Determinism with 2D physics: https://support.unity.com/hc/en-us/articles/360015178512-Determinism-with-2D-Physics
- PhysX same-platform inconsistency, Won't Fix: https://issuetracker.unity.com/issues/7584/physx-simulation-is-not-consistent-on-the-same-platform-with-the-same-input
- Unity Physics cross-platform determinism forum thread: https://forum.unity.com/threads/what-is-the-current-state-of-the-cross-platform-determinism-of-unity-physics.922055/
- Soft-float DOTS physics fork: https://github.com/Kimbatt/unity-deterministic-physics
- Web build sizes, aras-p (Unity 6.0.23): https://gist.github.com/aras-p/740c2d4f9977ce92b7de72b1394dd365
- Web build memory on Unity 6: https://discussions.unity.com/t/web-build-memory-consumption-on-unity-6/1613334
- Editor Software Terms, updated 16 Nov 2026: https://unity.com/legal/editor-terms-of-service/software
- Unity 7 Additional Terms (search summary): https://www.unity.com/legal/unity7-terms-of-service/software
- Runtime Fee cancellation, 12 Sep 2024: https://unity.com/blog/unity-is-canceling-the-runtime-fee
- Terms update and tiers, 10 Oct 2024: https://unity.com/en/blog/terms-update-runtime-fee-cancellation
- Pricing updates (search summary): https://unity.com/products/pricing-updates
- Unity Ads child data laws: https://docs.unity.com/ads/manual/COPPACompliance
- Unity AI text-to-game announcement: https://www.pcgamer.com/software/ai/unity-boss-who-once-called-out-the-idiocy-of-the-metaverse-now-says-his-companys-new-ai-tech-will-enable-developers-to-prompt-full-casual-games-into-existence-with-natural-language-only

**Unreal**
- UE 5.9 released, 10 Dec 2026, with Epic staff note on iOS: https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274
- Web Platform, experimental (forum): https://forums.unrealengine.com/t/web-platform-experimental/2852880
- UE 5.9 Preview 2 web details: https://wccftech.com/unreal-engine-5-9-preview-2-brings-browser-based-gaming-to-blueprint-only-projects-enables-ai-workflows-by-default-and-improves-rendering/
- UE 5.9 browser export summary: https://app.cinevva.com/news/2026-12-13-unreal-5-9-browser-export
- UE 5.9 EULA changes: https://www.gamingonlinux.com/2026/12/epic-games-get-more-generous-with-the-new-unreal-engine-5-9-eula/
- EULA (search summary): https://www.unrealengine.com/eula/unrealengine
- EULA change log (search summary): https://www.unrealengine.com/eula-change-log/unreal
- Royalty example: https://www.pcgamer.com/unreal-engine-games-no-longer-owe-royalties-on-their-first-dollar1m-in-revenue
- Physics in Unreal Engine: https://dev.epicgames.com/documentation/unreal-engine/physics-in-unreal-engine
- Dedicated servers: https://dev.epicgames.com/documentation/unreal-engine/setting-up-dedicated-servers-in-unreal-engine
- Pixel Streaming hosting guide: https://dev.epicgames.com/documentation/unreal-engine/hosting-and-networking-guide-for-pixel-streaming-in-unreal-engine
- Pixel Streaming reference: https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-pixel-streaming-reference
- CoreWeave Pixel Streaming pricing (vendor): https://www.coreweave.com/pixel-streaming
- UEFN playtesting and Push Changes: https://dev.epicgames.com/documentation/fortnite/playtesting-your-island-in-unreal-editor-for-fortnite
- The road to UE 6 (search summary): https://www.unrealengine.com/news/the-road-to-ue-6
- UE 6 timing, GamesBeat (search summary): https://gamesbeat.com/how-epic-games-plans-to-unify-its-developer-and-creator-ecosystems-using-verse-lore-and-unreal-engine-6-exclusive/

**Platforms, law and precedents**
- App Store Review Guidelines (1.3, 2.5.2, 4.7, 5.1.4): https://developer.apple.com/app-store/review/guidelines/
- Amended COPPA Rule, Federal Register, 22 Apr 2025: https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule
- COPPA compliance date summary: https://www.hunton.com/privacy-and-cybersecurity-law-blog/coppa-rule-amendment-compliance-deadline-approaches
- VRChat Udon VM: https://creators.vrchat.com/worlds/udon/vm-and-assembly
- UdonSharp performance tips: https://creators.vrchat.com/worlds/udon/udonsharp/performance-tips
- Rec Room Circuits V2: https://blog.recroom.com/posts/2020/5/21/introducing-circuits-v2
- Google and Unity text-to-game report (not read in full): https://news.bgov.com/artificial-intelligence/google-unity-launch-platform-to-create-video-games-from-prompts

**Wishbox documents read**
- docs/build-plan.md (sections 1, 3.4, 3.5, 6.7, 6.8)
- docs/spec/abi-v1.md (sections 1 and 2)
- docs/spec/kernel-contracts.md (sections 1 to 3, skimmed)
- docs/console-release.md (sections 1 to 3)
- docs/design/engine.md (sections 3 to 5), engine-review.md (section 3.1), platform.md, roblox.md, competitors.md, 3d-readiness.md, engine-flexibility.md (decisions as recorded in build-plan.md 1.4)
