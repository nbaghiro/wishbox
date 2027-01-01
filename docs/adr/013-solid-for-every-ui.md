# ADR 013: Solid for every UI

- **Status:** Decided (Naib, 2026-12-31)
- **Date:** 2026-12-31
- **Sources:** build-plan.md D5, section 5.1 (the APP lane), APP-1; monorepo.md "UI" and the
  package table; ADR 012; ADR 021; console-release.md sections 1 and 2.

## Context

D5, decided on 2026-12-22, made Solid the UI framework for the product app, the admin console
and the marketing site. Since then ADR 012 moved every in-game widget into the Rust renderer with
a hidden DOM mirror, and ADR 021 kept business rules out of the client, so it's worth writing
down what "every UI" now covers and what it doesn't.

In the repo today, `@wishbox/ui` depends on `solid-js` 2.0.6, `@wishbox/config` allows
`solid-js` ^2.0.0, and `ui`, `overlays` and `brand` each have an `index.tsx` entry file.
`apps/web` builds with Vite and doesn't depend on Solid yet. `apps/admin` and `apps/site` don't
exist yet; IMG-10a and APP-8 create them.

## Decision

- **Solid 2.** The UI is written against Solid's major version 2, which the repo already pins
  (`solid-js` 2.0.6 in `@wishbox/ui`, ^2.0.0 in `@wishbox/config`). Moving to another major
  version is a new decision.
- **"Every UI" means D5's three surfaces.** `apps/web` (home, builder, play, embed and the
  grown-up pages), `apps/admin` (the staff console on its own origin) and `apps/site` (marketing
  and legal) are written in Solid. A console or native shell isn't covered here and gets its own
  ADR when that work starts.
- **The site is prerendered.** `apps/site` is built as static pages with Solid's prerender, so
  the marketing and legal pages are plain HTML at deploy time and need no server. APP-8 builds it
  this way.
- **Solid for the shared UI packages.** `@wishbox/ui` (tokens, controls, card shell, accessible
  primitives), `@wishbox/overlays` and `@wishbox/brand` are Solid packages, as the APP lane in
  build-plan.md section 5.1 and APP-1 define them.
- **The game isn't drawn in Solid.** Inside the stage, the Rust renderer draws everything,
  interactive widgets included, and `@wishbox/overlays` is the visually hidden DOM mirror for
  assistive technology (ADR 012). App chrome outside the game, such as the builder, Nova and the
  grown-up pages, stays DOM in Solid. monorepo.md's layout and package table now describe
  `@wishbox/overlays` that way.
- **Solid holds presentation only.** Session state lives in `@wishbox/client`, which has no DOM,
  no business rules and no ops or hashes (ADR 021), so Solid components read that state and send
  actions, and the rules stay on the server and in `schema`.

## Consequences

- One component library serves the product, the admin console and the site, so tokens, the
  Wishbox mark and the accessible primitives exist once (APP-1).
- The site deploys as static files, so it adds no server to run.
- A native or console shell can't reuse the Solid layer. console-release.md section 2 found no
  console with a usable WebView, and the one middleware with HTML UI support lists SolidJS only on
  its roadmap. ADR 012 already keeps the game itself free of the DOM; the app shell for a console
  would be Rust or licensed middleware, and its ADR comes later.
- `apps/web` gains its Solid dependency when APP-1 and APP-3 build the app on it.

## Alternatives considered

None is recorded in the sources. D5 states the choice and cites plan#G7 (framework) as the
finding it settles; neither lists the options that were weighed.
