# ADR 012: One renderer per page, with in-game widgets drawn in Rust

- **Status:** Decided (Naib, 2026-12-26)
- **Date:** 2026-12-26
- **Sources:** build-plan.md D10, G5, APP-9, REN-3, REN-7; ui-and-brand.md sections 2 and 7;
  console-release.md section 6 items 2 and 5; spec/abi-v1.md 7.2.

## Context

D10 settled that one renderer instance per page owns the only WebGL context and that simulations
send it compact frame lists. ui-and-brand.md section 2 then drew interactive widgets (choices,
panels, palettes, code locks, bags and the end card) as DOM overlays, mainly for accessibility.
The console work already moved text rendering into Rust (REN-3) and made widget data complete
(focus, order, placement and abstract navigation actions), so a native or console shell needs no
DOM.

## Decision

1. **One renderer per page** (D10, unchanged): it owns the only WebGL context, simulation
   instances write frame lists, and a CPU backend serves the server's look checks.
2. **Every in-game widget is drawn in Rust by the renderer**, decorative and interactive alike,
   from the frame's widget section. Hit-testing, focus, focus order and the navigation actions
   `move`, `confirm` and `back` are handled in Rust, and input still comes back as Pad or
   `choice` events, so the simulation side of ui-and-brand.md section 2 is unchanged.
3. **Accessibility through a mirror.** `packages/overlays` becomes a visually hidden DOM mirror
   built from the same frame data: each open widget appears there with its role, label, options
   and state, keeps focus in step with the renderer's focus, and announces changes through a live
   region. A screen reader or switch user acts on the mirror, and the mirror sends the same
   `choice` events. The G5 tests run against the mirror, and the widget tests of ui-and-brand.md
   section 7 run against both the drawn widget and the mirror.
4. Look checks on the server now see interactive widgets too, since the CPU backend draws them.

## Consequences

- A native or console shell draws the whole game with no DOM.
- The renderer grows (widget layout and drawing), so `render.wasm`'s size line will be set again
  when APP-9 lands.
- Two views of each widget must stay in step; the mirror is built only from frame data and is
  tested against the drawn widget, so it can't drift silently.
- App chrome outside the game (the builder, Nova, the grown-up pages) stays DOM in Solid.

## Alternatives considered

- **Interactive widgets as DOM overlays** (ui-and-brand.md section 2 as written). Accessible by
  default with crisp text, but every shell without a DOM would need its own widget layer.
- **A context per game.** Simplest, but browsers cap contexts and there would be no shared
  look-check path.
