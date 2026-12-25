# Console release research (PlayStation, Switch/Switch 2, Xbox, Steam, Apple TV, Android TV)

Research date: 2026-12-25. Web sources only. Each item is tagged:

- **[Confirmed]**: stated in the cited source (date in brackets is the source's date where shown).
- **[Inference]**: my reading of the evidence, not stated by a platform holder.
- **[Couldn't confirm]**: public information doesn't answer it, usually because it sits behind a platform NDA (Sony TRC, Nintendo guidelines, console SDK docs).

A general caveat: Sony and Nintendo publish almost nothing about technical requirements. Microsoft is the exception: the Xbox Requirements (XRs), Microsoft Store Policies and Xbox Accessibility Guidelines are public. Where I lean on Xbox rules as a proxy for the others, it's marked as inference.

---

## 1. Toolchains: Rust, C/C++ interop, wasm, JIT and downloaded code

### Rust target status

- [Confirmed] The official rustc platform-support page lists no PS4, PS5 or Xbox targets. Console targets that exist are all Tier 3 (not built or tested by the Rust project, no official builds): `aarch64-nintendo-switch-freestanding` (no_std only), `armv6k-nintendo-3ds`, `armv7-sony-vita-newlibeabihf`, `mipsel-sony-psp`, `mipsel-sony-psx`, `powerpc64-sony-ps3`. https://doc.rust-lang.org/rustc/platform-support.html [fetched 2026-12-25]
- [Confirmed] Rust community position: no first-class console support, because console vendors would have to support it; NDA work can't be upstreamed. Chucklefish got Rust running on PS4, Switch and Xbox One internally but couldn't contribute it back; they later dropped Rust for Witchbrook for hiring reasons, not technical ones. Xbox console work needs the NDA-only GDKX. https://users.rust-lang.org/t/is-there-a-reliable-way-to-support-mainstream-console-including-std/64451 [Sept 2021]
- [Confirmed] Embark Studios opened "Console support (Xbox & PlayStation)" in 2019; their lead said console support "can't be open source unless Microsoft and/or Sony explicitly allows it". The issue never reported a public port. https://github.com/EmbarkStudios/rust-ecosystem/issues/18 [2019 to 2021]
- [Confirmed, vendor claim] Akaganite sells a managed Rust toolchain (rustup/cargo, std cross-compiled, adapted crates such as tokio, rustls, ring) for licensed console developers, invite-only alpha. It says Xbox is supported for shipping, but **PS5 is dev-preview only: you can build, run and profile on devkits but not ship retail, because the vendor's approved-compiler list doesn't include it**. It also claims it shipped Rust subsystems (networking, payments, audio) in retail PS5 and Xbox titles, unnamed. https://akaganite.com/ [undated, fetched 2026-12-25]
- [Confirmed] Bevy has no official console program. Informal plan: a private repo shared with developers who prove they've signed a console NDA (the Godot model). A community member reportedly experimented with a PS5 port. https://docs.rs/crate/switchbrew_bevy/0.2.0 ; Reddit thread on the Bevy Foundation, linked from search [Mar 2024]
- [Couldn't confirm] Any named, shipped PS5 or Switch title written mainly in Rust. Searches for Ready At Dawn talks on Rust and console turned up nothing usable (Ready At Dawn closed in 2024). Tiny Glade (Rust, custom engine) has no console release, and the developer ruled out Switch on spec grounds. https://insider-gaming.com/can-you-play-tiny-glade-on-nintendo-switch/
- [Inference] Rust on consoles is feasible but private: each studio (or a vendor like Akaganite) maintains a custom target that links against the platform SDK's C/C++ libraries through `extern "C"` FFI. Xbox is the easiest (the GDK is Windows-derived and MSVC-based). PS5 has an extra hurdle: Sony appears to keep an approved-compiler list for retail submissions. Switch has only a public no_std Tier 3 target. Plan for a thin C ABI layer between the Rust core and a small per-platform C++ shim that calls the SDK. Keep the engine core free of `std` dependencies you can't port easily (threads, filesystem, sockets should go through your own platform trait).

### C/C++ interop and the platform SDKs

- [Confirmed] Xbox console development needs GDK with Xbox Extensions (GDKX), only available to licensed partners; the public GDK can't build or deploy console games. https://docs.xbox.com/home/setup-install/retail-console-dev-kits.md [fetched 2026-12-25]
- [Confirmed] Engines handle the NDA by keeping console code in private forks: Defold forks its Switch and PlayStation code into private repos; FNA keeps its Switch material private; W4 Games' Godot console ports (PS5, Xbox Series, Switch, Switch 2) were donated to the Godot Foundation with source access restricted under NDA, general availability targeted for 2027. https://defold.com/2023/10/01/How-Defold-works-with-consoles/ ; https://fna-xna.github.io/docs/appendix/Appendix-B:-FNA-on-Consoles ; https://w4games.com/w4consoles [fetched 2026-12-25]
- [Couldn't confirm] The exact SDK language bindings on PS5 and Switch 2. Publicly they are known to be C/C++ SDKs; details are NDA.

### JIT, interpreters and executable memory

- [Confirmed] LuaJIT: "Due to restrictions on consoles, the JIT compiler is disabled and only the fast interpreter is built" (covers PS3, PS4, PS5, Vita, Xbox 360, Xbox One, Switch). FFI is disabled on consoles too. https://luajit.org/install.html [fetched 2026-12-25]
- [Confirmed] Unity: "Some platforms do not allow runtime code generation", and all consoles (PS4, Switch, Xbox One) are listed as AOT/IL2CPP-only; `System.Reflection.Emit` can't work there. https://docs.unity3d.com/2022.3/Documentation/Manual/ScriptingRestrictions.html
- [Confirmed, unofficial] Sony removed JIT from the PS5 web browser and Blu-ray player; JIT survives only in the PS2 emulator (a PS4 title). Source is a console-security write-up, not Sony. https://hn.jakechampion.name/reader/https://cturt.github.io/mast1c0re-2.html
- [Confirmed] Minecraft Bedrock's Script API (used by Marketplace add-ons on all platforms including consoles) runs on QuickJS, an interpreter with no JIT; some modules are platform-exclusive "due to capability restrictions". https://wiki.bedrock.dev/meta/scripting-editor-qna ; https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/
- [Confirmed] Roblox's Luau native codegen is server-side; unsupported CPU/OS combinations fall back to the interpreter. Roblox ships on PS4/PS5 and Xbox running downloaded experiences. https://create.roblox.com/docs/luau/native-code-gen ; https://www.playstation.com/en-us/games/roblox/parents-guide-to-roblox/
- [Inference] Writable-and-executable pages are not available to normal console titles, so no JIT. A pure interpreter over downloaded bytecode (data, never native code) is the established, shipped pattern: Roblox (Luau), Minecraft Bedrock (QuickJS), Dreams, Fortnite UEFN (Verse), Super Mario Maker. Our design (own bytecode, interpreted, no JIT) fits this pattern.

### Dynamic code loading rules

- [Confirmed] Microsoft Store Policy 10.2.2: products must not "fundamentally change or extend" described functionality "through any form of dynamic inclusion of code", for example "download a remote script and subsequently execute that script in a manner that is not consistent with the described functionality". Policy 10.2.5: Xbox console products and in-product offerings must be installed and updated only through the Store. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies [v7.20, published 2026-09-15, effective 2026-10-22]
- [Confirmed] Apple 2.5.2 bans downloading code that changes app features; 4.7 explicitly allows HTML5/JS mini games and requires filtering, reporting, blocking, an index of the software, and age gating of software above the app's rating. https://developer.apple.com/app-store/review/guidelines/ [fetched 2026-12-25]
- [Inference] Downloaded bytecode is defensible when it is clearly the product's described function (a game creation tool whose games are content), runs inside a sandboxed VM with no access to platform APIs beyond what the base game already exposes, and cannot change the shell's features. Keep a strict capability boundary: mechanics can't call network, storage, platform services or UI outside the game surface.
- [Couldn't confirm] Sony's and Nintendo's wording on downloaded interpreted content. Both platforms host Roblox/Minecraft/Dreams-style content, so the practice is permitted in some form, but the conditions are NDA.

### wasm runtimes on consoles

- [Couldn't confirm] Any shipped console title using wasmtime, wasm3 or WAMR. wasm3 is described as no longer actively maintained. https://www.moonbitlang.com/blog/wasm4-hardware
- [Confirmed] Microsoft Flight Simulator runs WASM add-ons on Xbox, shipped as a separate "Add-on Support" package, Marketplace-only, enabled from Sim Update 12 (March 2023). How the WASM is executed on Xbox (AOT, interpreter) is not public. https://forums.flightsimulator.com/t/wasm-on-xbox-update-3-24-2023/583368 ; https://www.xbox.com/en-US/games/store/microsoft-flight-simulator-add-on-support/9NZHN0V9FZLG
- [Inference] wasmtime's default Cranelift JIT is unusable on consoles; its AOT mode would need precompiling on our side and shipping native code, which collides with dynamic-code rules. An interpreter-mode runtime (WAMR classic/fast interpreter, wasmi in Rust, Pulley in wasmtime) is technically plausible, but our own bytecode interpreter is simpler to certify. Using wasm as the *engine's* compile target for the browser is fine and independent of consoles; on consoles the engine is compiled natively.

---

## 2. Web tech on consoles

- [Confirmed] PlayStation WebMAF exists and is used by streaming/media apps; third parties (Accedo, Bitmovin) target it. PS5 runs a Sony-maintained WebKit engine; full Bitmovin capabilities require being a PlayStation Partner. https://xdk-doc.apps.ps.accedo.tv/Readme/xdk-device-playstation-webmaf ; https://developer.bitmovin.com/playback/docs/getting-started-with-the-web-player-on-playstation-5 [updated 2026-02-10]
- [Couldn't confirm] Whether Sony allows WebMAF for games, and whether WebGL is exposed. No public statement. [Inference] Treat it as a media-app framework, not a game path.
- [Confirmed] Xbox: WebView2 was announced for Xbox apps in Nov 2023, but only for UWP; the GDK has no WebView2 integration and there is no Win32/GDK WebView2. https://blogs.windows.com/msedgedev/2023/11/01/webview2-for-xbox-announcement/ ; https://github.com/MicrosoftEdge/WebView2Feedback/discussions/4149
- [Confirmed] Construct (HTML5 engine) shipped an Xbox UWP (WebView2) export in Dec 2023, saying it lacks Xbox-specific features, that Win32 + GDK with a browser engine isn't possible, and calling on console makers to support HTML5 games. No PlayStation or Switch HTML5 export exists. https://construct.net/fr/blogs/ashleys-blog-2/construct-xbox-support-1873 [Dec 2023]
- [Confirmed] GDK repo: the GDK is not for the UWP-based Creators Program; Win32 + GDK via ID@Xbox is the supported game model. A Microsoft Q&A thread (Nov 2025) reports new UWP games no longer accepted, but this is user-reported, not an official notice. https://github.com/microsoft/GDK ; https://learn.microsoft.com/en-us/answers/questions/5630614/uwp-no-longer-accepted-for-xbox-game-submissions-i
- [Confirmed] Store Policy 10.2.1: web-browsing products must use Chromium or Gecko; on Xbox they must not allow downloading files. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies [v7.20]
- [Confirmed] Nintendo Switch has no user-facing browser; system "WebApplet" (NetFront NX, WebKit-based) exists for offline HTML such as manuals. Source is the homebrew wiki Switchbrew, not Nintendo. https://switchbrew.org/wiki/Internet_browser
- [Couldn't confirm] Whether Nintendo lets a game use the web applet for UI. [Inference] No.

### HTML/UI middleware used in console games

- [Confirmed] Coherent Gameface: HTML/CSS/JS UI middleware for desktop, console and mobile; "not a WebView and not based on WebKit/Chromium/Gecko/IE". https://docs.coherent-labs.com/cpp-gameface/what_is_gfp/overview/
- [Confirmed] Civilization VII (PS5, Xbox, Switch and PC) uses Gameface for its UI across platforms; Godfall (PS5) built most UI in React + Redux on Gameface. Coherent lists SolidJS compatibility as future roadmap. https://coherent-labs.com/blog/casestudies/firaxis-case-study/ [2025-06-17] ; https://www.pushsquare.com/news/2025/02/ps5-ps4-pc-players-cant-decide-who-civilization-7s-ui-was-made-for
- [Couldn't confirm] Gameface's JS engine and JIT behaviour on consoles, and its pricing (enterprise licensing, not public). [Inference] It must run JS interpreted on consoles.
- [Confirmed] NoesisGUI (XAML) lists PS5, Xbox Series, Xbox One and Switch as supported; Switch 2 not listed in the result. Community Rust bindings exist (`noesis_runtime`, `noesis_bevy`), console status of those crates unverified. https://www.noesisengine.com/noesisgui/ ; https://docs.rs/noesis_runtime
- [Couldn't confirm] Shipped console titles using RmlUi, egui or Slint. [Inference] egui and Slint are pure Rust/C++ and renderer-agnostic, so they're portable given a renderer backend; Slint offers commercial licences and embedded targets but no public console statement was found.

### What this means

- [Inference] There is no supported way to carry a Solid/DOM UI onto PS5 or Switch, and on Xbox only through the legacy UWP route that the GDK replaced. Options for console UI: (a) rewrite the in-game UI in a Rust immediate-mode or retained UI drawn by our own renderer, (b) license Gameface and keep HTML/CSS (Solid not yet officially supported), or (c) Noesis with XAML. Option (a) also serves Steam Deck and TV without licensing.

---

## 3. Graphics

- [Confirmed, secondary] PS5 uses Sony's low-level APIs (AGC, the successor to PS4's GNM/GNMX) with PSSL shaders; docs are NDA. https://en.wikipedia.org/wiki/PSGL ; https://gamedev.net/forums/topic/666961-x/5218982/
- [Confirmed] Switch 1 was Khronos-conformant for Vulkan 1.0, OpenGL 4.5 and GLES 3.2, alongside the native NVN. Switch 2 uses NVN2 (Ampere, DLSS and ray tracing per NVIDIA). https://blogs.nvidia.com/blog/nintendo-switch-2-leveled-up-with-nvidia-ai-powered-dlss-and-4k-gaming/ ; https://www.gamespark.jp/article/2016/12/20/70694.html
- [Couldn't confirm] Whether Switch 2 exposes a conformant Vulkan driver to developers.
- [Confirmed] Xbox uses Direct3D 12 (console variant); the programming guide is on docs.xbox.com. https://docs.xbox.com/build/gdk-and-engines/guides/directx-12-programming-guide.md
- [Confirmed] wgpu's public backends are Vulkan, Metal, DX12, GLES/WebGL; no console backends published, and no evidence of a public NDA fork. https://raw.githubusercontent.com/gfx-rs/wgpu/trunk/CHANGELOG.md
- [Inference] Porting a small WebGL2-style renderer means: a thin "GPU device" trait (buffers, textures, pipelines, draw, present) with backends for WebGL2 (today), D3D12 (Xbox and Windows), Vulkan (Steam Deck/Linux, Android TV, possibly Switch 1), Metal (Apple TV), AGC (PS5) and NVN2 (Switch 2). Shaders should be authored once (WGSL or HLSL) and cross-compiled offline (naga, DXC, SPIRV-Cross) with the console shader compilers run at build time; no runtime shader compilation from downloaded content. Moving the current renderer onto wgpu first gets D3D12/Vulkan/Metal/WebGPU for free, and leaves only PS5 and Switch 2 as private backends; the alternative is keeping our own abstraction and writing each backend. A 2D/simple-3D renderer is small next to the platform-services work (accounts, saves, cert); porting houses quote months per platform for whole games, not renderers.

---

## 4. Platform requirements (certification)

### Xbox (public)

From the Xbox Requirements, v16.10 [2026-11-17], https://learn.microsoft.com/en-us/gaming/gdk/_content/gc/policies/console/certification-requirements (archive; current home docs.xbox.com):

- [Confirmed] Suspend/resume: titles must resume without crash, hang, restart or progress loss; consoles suspend on Connected Standby or after 10 minutes out of focus (XR-001, XR-003, XR-074, XR-112).
- [Confirmed] Save data: updated builds must load old saves; saves roam across a console generation; no unintended data loss (XR-003, XR-130, XR-037).
- [Confirmed] Network loss: user-friendly errors; don't blame Microsoft services for partner-service failures; honour retry policies and Retry-After (XR-074, XR-132; Store Policy 10.13.7).
- [Confirmed] User model: set active user and controller pairing at launch, account picker entry point, revalidate on resume (XR-112).
- [Confirmed] Child accounts: call `XUserGetAgeGroup` before offering account creation or linking; for child and teen accounts, data collection is limited to age verification, parental consent and account linking, each with stated purpose (XR-013, XR-014).
- [Confirmed] Privileges (XR-045): titles must check and honour multiplayer, cross-network play, communications, UGC (247) and social sharing privileges; partial settings like "Friends only" count as blocked; show in-title messages where system UI can't; test cases use a child account with UGC and multiplayer blocked by default.
- [Confirmed] Communication (XR-015): check `CommunicateUsingText`/`CommunicateUsingVoice`, honour mute and block lists.
- [Confirmed] UGC (XR-018): restricted users shouldn't see others' UGC; provide in-product reporting or proactive filtering; publish UGC guidelines; filter forbidden terms from non-local players.
- [Confirmed] Achievements (XR-055, XR-057): 10 to 100 achievements totalling 1000G at launch, max 200G each, all achievable through gameplay, not unlockable by purchase.
- [Confirmed] Controller: consoles must be fully navigable with a controller, no menu dead ends (XR-003). Loading screens fail past 2 minutes without progress or 3 minutes with (Store Policy 10.4.2 via XR).
- [Confirmed] Store Policy 10.13.6: games using Xbox network with multiplayer, UGC or user communication must not allow gameplay until the user signs in, and must respect parental and service controls. 10.13.2: cross-player communication or synchronous network play on Xbox requires Xbox network via ID@Xbox. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies [v7.20]
- [Confirmed] Xbox Accessibility Guidelines (XAG 101 to 123: text display, contrast, subtitles, screen narration, input remapping, UI navigation, focus handling, error messages, time limits, photosensitivity, chat STT/TTS, etc.) are best practice, "not a compliance checklist"; Microsoft's accessibility testing service evaluates against them before cert. https://docs.xbox.com/build/game-principles/accessibility/xbox-accessibility-guidelines.md
- [Couldn't confirm in the XR excerpt read] Specific XR numbers for title safe area and virtual keyboard. [Inference] The GDK provides a system text-entry UI and platform string verification (`StringService` is named in XR-018); use them rather than a custom keyboard.

### PlayStation (TRC) and Nintendo (guidelines / lotcheck)

- [Couldn't confirm] Everything specific. Sony's TRC and Nintendo's guidelines are NDA documents on their partner portals. Searches returned nothing authoritative.
- [Inference] Expect the same categories as Xbox: controller-only navigation with no dead ends, system on-screen keyboard for text, safe area handling, suspend/resume (PS5 rest mode, Switch sleep), save data through the platform save API with corruption handling, trophies (PS5) and no achievement system on Switch, platform-specific error dialogs for network failure, account/user selection, honouring system parental controls for communication and UGC, and platform terminology.
- [Confirmed] Nintendo parental controls restrict "features that allow players to freely communicate with each other" at a console-wide restriction level, with per-game safelisting; restrictions don't cover GameChat. https://www.nintendo.com/my/parents/switch/online/communication.html
- [Confirmed] Switch 2 GameChat: under-16 and supervised users need parental controls set up through the app before using it; requires Nintendo Switch Online and a phone number. https://en-americas-support.nintendo.com/app/answers/detail/a_id/68384
- [Confirmed] PSN moderation: trained moderators review reports, automated detection alongside reports; Dreams content was moderated by Sony's moderation and safety team with in-game reporting. https://playstation.com/en-gb/support/safety ; https://www.gamesradar.com/dreams-creator-early-access

---

## 5. UGC and AI on consoles

### UGC rules and precedents

- [Confirmed] Microsoft Store Policy 11.12: UGC products must publish terms/code of conduct accessible in-product and on the web; provide in-product reporting for review and removal and/or proactive detection; respect safety, parental and content-privilege settings and degrade gracefully; remove UGC when Microsoft asks. Products enabling content that exploits children are removed immediately. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies [v7.20]
- [Confirmed] Store Policy: content that may exceed the product's rating (UGC or web content) must be opt-in via content filter or sign-in. Same source.
- [Confirmed] Fortnite: every published island needs an IARC rating via a questionnaire in the Creator Portal; Epic caps ratings per region (Teen in North America, PEGI 16 in Europe); unrated islands were delisted; parents can block islands above a rating and unlock with a PIN. https://dev.epicgames.com/documentation/en-us/fortnite/iarc-overview-and-faqs-in-fortnite-creative ; https://create.fortnite.com/news/iarc-ratings-in-fortnite-are-coming-soon-how-they-work-and-next-steps-for-creators
- [Confirmed] Roblox on PlayStation: chat is off by default until an age check and any required parental permission; under-13 restrictions by default; console parental controls apply in addition. https://www.playstation.com/en-us/games/roblox/parents-guide-to-roblox/ ; https://about.roblox.com/safety-by-age
- [Couldn't confirm] Published rules for Super Mario Maker 2, Fall Guys Creative and Minecraft Marketplace beyond in-game reporting. [Inference] All use first-party or publisher moderation plus in-game reporting; Nintendo runs Mario Maker's moderation itself.

### Generative AI policies

- [Confirmed] Microsoft Store Policy 11.16 "Live Generative AI Content" (covers Xbox-branded stores): products with dynamic content generated by AI in response to user input must disclose it in metadata and in Partner Center, ensure output complies with all Store Policies, and provide a way to report inappropriate content and act on reports. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies [v7.20, effective 2026-10-22]
- [Confirmed] Steam (2024): developers disclose pre-generated and live-generated AI content; for live-generated content, describe guardrails against illegal content; players can report via the Steam overlay; live-generated adult sexual content not allowed. Valve clarified in early 2026 that disclosure targets content consumed by players, not internal tools. https://www.theregister.com/2024/01/10/developers_steam_ai/ ; https://www.pcgamer.com/software/ai/steam-updates-ai-disclosure-form-to-specify-that-its-focused-on-ai-generated-content-that-is-consumed-by-players-not-efficiency-tools-used-behind-the-scenes/
- [Confirmed] Apple 1.2 now names "AI content creation apps" among UGC apps requiring filtering, reporting, blocking and contact info; 4.7.5 requires age gating of mini games above the app rating. https://developer.apple.com/app-store/review/guidelines/
- [Couldn't confirm] Any public Sony or Nintendo generative AI policy. Secondary aggregators say none is published. https://assetforgeindex.com/guides/platform-ai-policies
- [Inference] The reviewer stage plus in-game reporting plus server-side removal is the minimum every platform will want. Kid-made games shared with other players are UGC; generated mechanics/assets are live generative AI content under Microsoft's and Valve's definitions.

### Ratings

- [Confirmed] IARC is used by Nintendo eShop, Microsoft Store (2015) and PlayStation Store (2018) for digitally delivered games, plus Google Play, Epic and Meta. Digital-only IARC ratings are free. https://www.globalratings.com/milestones ; https://learn.microsoft.com/en-us/gaming/gdk/docs/store/policies/xr/xr017 ; https://www.esrb.org/ratings-guide/faqs/
- [Confirmed] ESRB interactive elements: "Users Interact" flags possible exposure to unfiltered user-generated content (chat, media sharing); "In-Game Purchases" for real-money digital goods; "(Includes Random Items)" since 2020. https://www.esrb.org/ratings/ratings-guide/in-game-purchases/ ; https://www.gamestop.com/ratings.html
- [Inference] A kid-facing game maker with sharing will carry "Users Interact" (and "In-Game Purchases" if it sells anything). Physical releases need a traditional ESRB rating (paid), digital ones can use IARC.

### Child privacy

- [Confirmed] Amended COPPA Rule: published 2025-04-22, effective 2025-06-23, full compliance by 2026-04-22; separate verifiable parental consent for disclosing children's data to third parties (including targeted ads); written security program required. FTC policy statement (2026-02-25) limits enforcement where data is collected solely for age verification. https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule ; https://www.davispolk.com/insights/client-update/ftc-prioritizes-coppa-enforcement-new-compliance-obligations-take-effect
- [Confirmed] FTC v. Microsoft (2023, $20M) over Xbox child data collection; the FTC found a violation despite Microsoft having a parental consent program, because collection preceded consent. https://www.esrb.org/privacy-certified-blog/coppa-battlegrounds-the-quest-to-uncover-the-secrets-of-the-ftcs-kids-privacy-actions/ ; https://news.xbox.com/en-us/2023/06/05/xbox-ftc-settlement-reimagining-future-
- [Confirmed] Store Policy 10.5.8: follow all children's privacy laws; if directed at under-13s, notify Microsoft and keep ads child-appropriate. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies
- [Couldn't confirm] Whether a third-party developer can rely on Xbox/PSN/Nintendo family-account consent to satisfy COPPA or GDPR-K for its own data collection. No public statement says so; compliance vendors say the developer remains responsible. [Inference] Platform accounts give you age group and parental-control signals (Xbox: `XUserGetAgeGroup`, privileges), but you still need your own consent basis for anything you collect, especially prompts sent to our AI servers. Design for data minimisation: platform user ID only, no free-text personal data stored, prompts treated as children's personal information.

---

## 6. Business

- [Confirmed] Xbox: register in the Xbox Partner Dashboard, sign NDA (usually within 20 minutes), Partner Center enrolment and verification, apply to ID@Xbox with a registered business number, sign Title Licensing and GDK agreements, register as a Microsoft supplier. ID@Xbox is free; "no fees to apply, submit, or publish". All ID@Xbox partners can turn retail consoles into dev kits (XRAD); physical dev kits for eligible partners via the Entertainment Developer Store. https://docs.xbox.com/home/onboarding.md ; https://docs.xbox.com/home/setup-install/retail-console-dev-kits.md ; https://developer.microsoft.com/en-GB/games/publish
- [Confirmed] PlayStation: register at partners.playstation.net; newly registered partners with an accepted concept get one PS5 dev kit and one test kit free on loan, returnable within 2 years. https://sonyinteractive.com/en/news/blog/complimentary-development-hardware/ [2022-07-26]
- [Confirmed] Nintendo: anyone of legal age can register on the Developer Portal; Switch access is a separate application, NDA, then publishing agreement, rating and Nintendo review before release. Switch 1 dev kit was about 50,000 yen (2017). Switch 2 kits were scarce for indies in 2025, prioritised for games that need Switch 2's power. https://developer.nintendo.com/the-process ; https://developer.nintendo.com/faq ; https://gamedeveloper.com/game-platforms/nintendo-switch-dev-kits-could-run-as-low-as-440 ; https://www.nintendolife.com/news/2025/06/nintendo-prioritising-switch-2-dev-kits-for-indies-needing-extra-oomph-say-devs [2025-06-23]
- [Couldn't confirm] Current Switch 2 dev kit price and whether a company entity is required for Switch approval.
- [Confirmed, secondary] Console revenue share is commonly 30%, set in each platform agreement; Microsoft cut PC game share to 12% (2021) but kept console unchanged. https://www.kitguru.net/gaming/matthew-wilson/microsoft-will-not-be-changing-revenue-split-for-games-on-xbox ; https://pcgamer.com/microsofts-new-pc-revenue-share-makes-things-weird-for-cross-buy-games
- [Confirmed] Microsoft Store Policy 10.8.1: games, and anything on Xbox consoles, must use Microsoft Store in-product purchase APIs for digital goods and services, and must not direct users to other purchase mechanisms; they may let users consume previously purchased content. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies [v7.20]
- [Confirmed] Steam: in-game purchases must use the Steam microtransaction API, paid from Steam Wallet. https://partner.steamgames.com/doc/features/microtransactions
- [Confirmed] Apple 3.1.1: subscriptions and in-game currencies must use in-app purchase. https://developer.apple.com/app-store/review/guidelines/
- [Couldn't confirm] Sony and Nintendo store rules on subscriptions. [Inference] Same as Xbox: platform commerce only, with entitlement sync to our servers ("consume previously purchased" is the common carve-out).
- [Confirmed] Porting timelines from porting studios and publishers: typically 3 to 9 months per port including certification; 4 to 6 months is a common quote; PS4 about 3 months, PS5 about 2, both about 4 in one producer's example; first-time submitters often fail cert more than once. Sources sell porting services. https://www.dreamloop.net/?p=1842 ; https://klabater.com/en/video-game-porting/ ; https://mcvuk.com/development-news/the-hidden-costs-of-self-publishing-on-consoles/
- [Inference] With a custom Rust engine, timelines are longer than for Unity/Unreal ports because the platform layer, renderer backend and toolchain must be built first. Porting houses that work with custom engines exist (for example those listed at https://www.lilachbullock.com/best-game-porting-companies/), but I haven't verified any of them on Rust.

---

## 7. Steam / Steam Deck, PC, Apple TV, Android TV

- [Confirmed] Steam Deck Verified: default controller config must reach all functionality; on-screen keyboard shown automatically for text input (`ShowFloatingGamepadTextInput`, `ShowGamepadTextInput`); glyphs match the controller; smallest text at least 9 px at 1280x800; launchers must be controller-navigable. Verified on Deck also means Verified on Steam Machine. https://partner.steamgames.com/doc/steamdeck/compat ; https://partner.steamgames.com/doc/steamdeck/recommendations
- [Inference] Steam is the best intermediate step: no NDA, no dev kit, the same controller/text-input/suspend problems as consoles, and it lets us ship a native Rust build (Windows plus Linux, or Windows only via Proton). A webview shell (Tauri/Electron) would run, but it defers the UI work consoles need anyway. Steam requires Steam Wallet for in-game purchases and asks for AI disclosure with guardrails.
- [Confirmed] Apple TV: no WKWebView or UIWebView on tvOS. Apps must be usable with the Siri Remote or third-party controllers; if a controller is required, say so in metadata (2.4.3). https://docs.rs/cacao/latest/cacao/webview/index.html ; https://medium.com/bpxl-craft/apple-tv-a-world-without-webkit-5c428a64a6dd ; https://developer.apple.com/app-store/review/guidelines/
- [Inference] Apple TV therefore also needs a native UI, with Metal rendering (wgpu covers that). Apple 4.7 (HTML5/JS mini games) is written around web tech; our interpreted bytecode is closer to 4.7 than to 2.5.2, but I couldn't confirm how review treats a non-JS VM.
- [Confirmed] Android TV: five-way D-pad navigation unless a game controller is declared required; touchscreen not required; no cut-off text (overscan); web content must use WebView only; games appear in the Games row; 64-bit and 16 KB pages from 2026-08-01. https://developer.android.com/docs/quality-guidelines/tv-app-quality [change notes to May 2026]
- [Inference] Android TV is the one living-room platform where a WebView shell around today's web app would be accepted, but low-RAM TV devices (TV-ME) may make WebGL2 plus wasm marginal.

---

## Open questions only NDA access can answer

1. Sony's approved-compiler policy for PS5 retail and whether a Rust toolchain can be approved.
2. Sony and Nintendo wording on downloaded interpreted content and UGC sharing for children.
3. Whether Nintendo accepts free-form UGC sharing for a kid-targeted title, and what reporting it requires.
4. Switch 2 graphics API options (NVN2 only, or Vulkan too) and dev kit price.
5. Sony/Nintendo rules on generative AI content.
6. Whether any platform's family-account consent can be relied on for COPPA/GDPR-K.
