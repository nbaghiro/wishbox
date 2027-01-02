# Releasing Wishbox on consoles

Written 2026-12-25. This covers what it would take to ship Wishbox on PlayStation and the other closed platforms (Nintendo Switch and Switch 2, Xbox, Steam and Steam Deck, Apple TV and Android TV), and what to change in the v1 build now so the port stays cheap later. It draws on two pieces of work. The first is a web research pass with sources, in [design/console-research.md](design/console-research.md), where each claim is marked confirmed, inference or couldn't confirm. The second is an audit of our own design for web-only assumptions. Sony's TRC, Nintendo's guidelines and both platforms' rules on downloaded content are under NDA, so this doc can't settle them. They're listed in section 7.

Naib adopted all ten changes in section 6 on 2026-12-25.

## 1. The short answer

Drawing the game UI in the core is part of it, but the smaller part. In-game widgets are already plain data in each frame (ui-and-brand.md 2.4), so a console needs a second renderer for them, not a redesign. The bigger pieces are:

1. **A native build of the engine.** Consoles don't run WebAssembly, and they allow no JIT. Today the plan rules out a native build (A1, D1).
2. **Platform and product rules.** These decide what the console version can be at all: user-made content, generative AI and child accounts. They weigh more than the technology.
3. **The app shell.** The home screen, builder, chat and cards are Solid in the DOM. No console games can use the DOM.
4. **A few web-only pieces in the core and the client:**
   - glyphs drawn by the browser's Canvas 2D;
   - the online-play client logic, which is in TypeScript;
   - Web Audio;
   - grown-up and sharing flows that assume a browser and email links.

The good news is that the design's hardest choice already fits consoles. Mechanics are our own bytecode, interpreted, with no JIT and no native code downloaded. That's the pattern Roblox (Luau), Minecraft Bedrock add-ons (QuickJS without a JIT), Dreams and Fortnite islands already ship on PlayStation and Xbox.

## 2. What consoles allow

| Area | What the research found | What it means for us |
|---|---|---|
| Downloaded code | No JIT on any console (LuaJIT and Unity both document it). Interpreters running downloaded content have shipped on PS5 and Xbox. Microsoft Store Policy 10.2.2 forbids downloaded scripts that change the product's described function. Apple 4.7 allows mini games with filtering, reporting and age gating | Keep the in-house interpreter. Keep a strict boundary: mechanics never reach network, storage, platform services or UI outside the game |
| Rust | No official PS5 or Xbox targets; console targets are private ports under NDA. One vendor (Akaganite) sells a toolchain and says Xbox can ship, while PS5 is dev-preview only because Sony's approved-compiler list doesn't include it (vendor claim). Studios such as Chucklefish ran Rust on PS4, Switch and Xbox One privately | Rust is feasible, and PS5 is the main unknown. If Rust can't ship on PS5, the fallback is compiling our `sim.wasm` to C (wasm2c) with an approved compiler. That works only if the core stays free of platform calls |
| Web UI | The Xbox GDK has no WebView. PlayStation's WebMAF is for media apps; nothing says games may use it. Switch has nothing games can use, and Apple TV has no WebView. Shipped console games with HTML UIs license Coherent Gameface (Civilization VII), whose SolidJS support is only on its roadmap | The web app stays for browsers. The console UI is Rust, drawn by our renderer, or licensed middleware |
| Graphics | Xbox uses D3D12, PS5 uses AGC, Switch 2 uses NVN2 (Switch 1 also had Vulkan), Apple TV uses Metal. wgpu has no public console backends | A backend trait we keep small, with shaders compiled offline and never from recipes |
| Certification | Microsoft's rules are public and a good floor: controller-only navigation, the system keyboard for text, suspend and resume, save data, network errors, accessibility guidelines | Controller semantics belong in the core and the registry from v1 |
| Content and children | Xbox XR-018 and XR-045: honour each account's content and communication privileges (blocked by default on child accounts), with in-game reporting, published guidelines and a way to remove content. XR-013 and XR-014: check the age group before account linking. Store Policy 11.16 and Steam: disclose live generative AI and offer reporting. Sony and Nintendo have no public AI policy. Expect the IARC "Users Interact" descriptor | The console version starts as a player of games made elsewhere, or a builder that shares only within a family, depending on what Sony and Nintendo allow |
| Child privacy | COPPA's amended rule has applied in full since 22 April 2026. Nothing found says a platform family account meets our own consent duty, and the FTC's 2023 Xbox case says consent comes before any collection | Our own consent and data minimisation still apply on consoles. Grown-up flows stay on web or phone, and the console pairs with a code |
| Payments | Xbox (10.8.1), Steam and Apple require their own payment for digital goods | Plans become server-side entitlements fed by each store, never billing inside the app |
| Access and cost | ID@Xbox is free, and retail consoles can serve as dev kits. Sony loans kits to accepted partners. Switch 2 kits were scarce for small teams in 2025. Porting studios quote 3 to 9 months per platform for engines that already export to consoles, and more for a custom engine. Stores take about 30% | Apply early. The NDA answers in section 7 are worth more than any early code |

## 3. How a console build would be shaped

```
platform shell (C++ or Rust, per platform, private under NDA)
  input, system keyboard, accounts, saves, suspend and resume, store entitlements
  |
wishbox native host (Rust, public)
  Game, Reviewer, LiveClient, the presentation ring, audio cues, frame hand-off
  |
engine crates (unchanged): schema, sim, script, lumen, art, render
  render backends: WebGL2 (web), then D3D12, AGC, NVN2 or Vulkan, Metal per platform
  in-core UI: game widgets, then the console app shell, drawn by render
```

The console app shell is controller-first:
- a home screen of your games and the family's games;
- play;
- a simple builder where a kid describes a game by voice or the system keyboard and watches it change.

Grown-up pages, consent and sharing approval stay on the web and phone. The console shows a pairing code or QR code.

## 4. Order of platforms

1. **Steam and Steam Deck.** No NDA and a native Rust build. It forces the same work consoles need: a native host, controller navigation, system keyboard text entry, suspend handling and an in-core UI. This is the rehearsal.
2. **Xbox.** The rules are public, retail consoles can be dev kits, and the Rust path is the easiest.
3. **PS5 and Switch 2.** These come once NDA access answers the compiler, downloaded-content and AI questions.
4. **Android TV and Apple TV.** Android TV could take a WebView shell, but WebGL2 plus wasm may be too much for low-memory TV boxes. Apple TV needs the native UI and Metal, so it follows the console work.

## 5. What's already right

- Mechanics are interpreted bytecode, with exact fuel and no JIT. That fits every console rule found.
- The simulation is deterministic and integer-hashed, so console players and web players can share games and tapes.
- In-game widgets are semantic data in the frame (ui-and-brand.md 2.4). Each platform redraws them; it doesn't redesign them.
- The Pad is neutral. Lumen's bots already act through it, so controller play needs bindings, not new mechanics.
- Audio leaves the core as cues in the presentation ring (abi-v1.md 7.4), not as Web Audio graphs.
- World packs are already glTF and KTX2, which console renderers read.
- Live play uses token-based WebSocket tickets, which port as they are.

## 6. Changes for v1

Decided (Naib, 2026-12-25): all ten are adopted for v1. Costs are estimates, where S is under 2 days, M is 3 to 5 days and L is 1 to 2 weeks. None of them slows the web release, and several close gaps the web build has anyway.

| # | Change | Why now | Cost | Where it goes |
|---|---|---|---|---|
| 1 | **A native host library.** The `engine` crate gets a Rust API plus a thin C ABI, and the wasm exports become a shim over the same functions. It builds per commit for x86-64 and aarch64, and the golden tapes run through it in the determinism matrix. A1 and D1 are rescoped to "no native build on the verdict path": verdicts still come only from the pinned wasm | It's cheapest while the ABI is being written. Keeping native and wasm hashes equal from day one is what makes cross-play possible later. It's also the wasm2c fallback's precondition | M | ADR 011 amendment; P0-2, P0-3, P0-5, SIM-9 |
| 2 | **Glyphs drawn in Rust.** `render` gets a `GlyphSource` trait with one bundled font set, rasterised in Rust. Canvas 2D stays as the web implementation only if the size check favours it | The server's CPU backend has no Canvas 2D, and covers and look checks need stable text (REN-6, REN-8), so this is a gap already | M, plus a size check | REN-3, REN-6 |
| 3 | **The online-play client logic in Rust.** A `LiveClient` in `engine` handles prediction, restore and re-simulation to the confirmed step, predicted and confirmed marking, de-duplication of the presentation ring and the outgoing `choice` queue. TypeScript keeps only the socket | Rollback logic written twice drifts. It also removes copies across the wasm boundary on the web | M to L | LIV lane (after G4, so no M1 cost) |
| 4 | **Controller semantics in the registry.** Every Pad layout has a gamepad binding, and every pointer scheme has a stick-driven cursor spec that writes the Pad's pointer fields (tapes unchanged). Validation records `pad_playable` per game | Lumen and the bots already play through the Pad. Recording this now means every game made from v1 on has a known controller story | S | SCH-9, SIM-5 |
| 5 | **Complete the widget data.** Each interaction in the frame carries a default focus, a focus order and placement hints. Overlays use abstract navigation actions (move, confirm, back) rather than DOM key names | The DOM becomes one renderer of the layout instead of its owner, and a native renderer can follow the same data | S | ui-and-brand.md 2, abi-v1.md 7, APP-9 |
| 6 | **Audio as data.** Each cue kind maps to an entry in a sound-asset table in a portable format. Look data holds no Web Audio graphs, and any synthesis runs in Rust and outputs PCM | It keeps the core's sound output portable at no cost to the web | S | REN lane, art-pipeline |
| 7 | **A platform-neutral protocol.** Turn events are defined apart from SSE, bearer tokens are accepted alongside cookies, a device-pairing sign-in is reserved in O3, and a KTX2 copy of each generated image is stored | Pairing and tokens let a console, a TV or a second device sign in with a code a grown-up approves on their phone | S | DAT-5, TRN-1, IMG lane |
| 8 | **Renderer hygiene.** No GL types in pipeline code, and shaders come from one source or stay few enough to rewrite. Decide between wgpu and our own WebGL2 knowing that console backends are private ports either way | It keeps the backend trait honest | S | REN-1 |
| 9 | **A thin client rule.** Business rules stay on the server, and ops and hashes stay in `schema`. `@wishbox/client` holds only session state, so a native shell re-implements little. An embedded interpreter (QuickJS or Hermes, no JIT) is recorded as an escape hatch, subject to platform policy | It costs nothing as a rule now and a lot to retrofit | S (a rule) | ADR 021, monorepo.md |
| 10 | **The capability boundary for mechanics, written down.** Modules can't reach network, storage, platform services or UI outside the game surface. That's already true; this makes it a tested invariant | It's the argument we'd make to Sony, Nintendo and Microsoft that games are content, not new product features | S | ADR 005, MEC-2 |

What waits for the port:
- the console app shell and builder;
- console GPU backends;
- platform text entry and voice;
- accessibility and parental-control integration;
- store entitlements;
- each platform's certification;
- pairing-based grown-up flows on the console side;
- same-device multiplayer, which D23 already defers.

## 7. Questions only platform access can answer

1. **Rust on PS5.** Can a Rust toolchain ship on PS5, or is the route wasm2c with Sony's approved compiler?
2. **Downloaded content.** Do Sony and Nintendo accept downloaded interpreted mechanics inside games that kids make, and under what conditions?
3. **AI disclosure.** What do Sony and Nintendo require for live generative AI (images and text), beyond what Xbox and Steam publish?
4. **Sharing on child accounts.** Can a child account share games beyond its family, and what moderation and reporting does that need?
5. **Consent.** Does a platform family account change our own consent duty in any market?
6. **Switch 2.** Which graphics API do small teams get, and can they get kits?

## 8. Recommendation

- Adopt the ten changes in section 6 in v1. Items 1, 2, 4, 5 and 7 touch the first units, so they go in before the build starts; the rest join their lanes when those start.
- Plan Steam and Steam Deck as the first non-web release, after the R1 pilot, as the rehearsal for consoles.
- Apply to ID@Xbox and PlayStation Partners once there's a demo worth showing, so the NDA questions in section 7 get answered before any console code is written.
