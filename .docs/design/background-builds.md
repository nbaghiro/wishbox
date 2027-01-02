# Background builds: long-running agents in a sandbox

Written 2026-12-24. Naib's direction: the platform runs long agent jobs in the background, in a sandbox, until a world pack (or other large piece) is fully made, with review rounds against set principles and quality thresholds. This doc designs that service. It builds on [realworld-worlds.md](realworld-worlds.md) (world packs, and the method from the Codex Astra thread) and [engine-flexibility.md](engine-flexibility.md) (the engine formats a build must produce). The Anthropic platform details come from the Claude API reference bundled with Claude Code, cached on 2026-11-03; check them against the live docs before building.

**Status, 2026-12-24.** Building packs offline with long-running sandboxed jobs whose loop we own is decided (engine-flexibility.md section 13 and the direction above). What a pack contains, how a recipe pins it and which checks it must pass before the store accepts it are now specified in [spec/world-packs.md](spec/world-packs.md); this doc owns the job that produces one. Generated images inside a build go through the image lane in batch mode ([spec/art-pipeline.md](spec/art-pipeline.md) section 13). Which release gets which kind of build follows [spec/releases-and-turns.md](spec/releases-and-turns.md) section 1.6, pending Naib: library packs made by hand with an agent CLI in R0, the job runner in R1, and custom worlds for kids no earlier than R2.

## 1. What runs here

Background builds are for work that takes minutes to hours and doesn't need a kid waiting:

| Job | Output | Who starts it |
|---|---|---|
| World pack | scenery, collision, anchors, light presets, a hero creature, in the format of world-packs.md section 2 | us, for the library |
| Custom world | the same, from a kid's or parent's request | a kid, no earlier than R2 (tier 3 in realworld-worlds.md section 4.3) |
| Hero character | rigged character with a gait, jump and look-around set, in 2D and 3D forms | us |
| Game movie | a short directed clip from a kid's winning tape | a kid, after a win, from R1 (proposed, question 6) |
| Big game upgrade | a large change that doesn't fit a turn ("make my game into a ten-level adventure") | a kid, no earlier than R2 (proposed, question 6) |

In R0 no kid starts a background job: every job is ours, and Naib starts and reviews them. A kid's normal turn never waits on a background build. A build only delivers when it has passed every gate, and the kid hears about it as a notification ("Your candy volcano is ready").

## 2. Shape of the service

```
 request ──▶ brief writer ──▶ job queue ──▶ build session (agent, sandbox) ──▶ gates ──▶ store ──▶ notify
             (safety, rewrite)     │            │   ▲                            │
                                   │            │   └──── review feedback ◀──────┤
                                   │            └── tools: engine CLI, renderer,  │
                                   │               Blender, asset mirror, images  │
                                   └── budgets: time, dollars, rounds ────────────┘
```

- **Brief writer.** Turns the request into a written brief: place, style (finish), mood, must-haves, things to avoid, size tier. Kid requests pass the safety check first, and only the rewritten brief goes to the build agent, never the kid's raw words (the same rule as the image pipeline). Real addresses and homes are refused here.
- **Job queue.** One job per request, with a priority (library work, then paid custom work, then the rest), its budgets and its state.
- **Build session.** One long agent session in its own sandbox, working through phases (section 3).
- **Gates.** Automated checks with fixed thresholds, plus a separate reviewer judging against written principles (section 4). The build agent never grades itself.
- **Store.** The passed pack, content-addressed, with its evidence (check results, renders, reviewer notes, licences) and every earlier round kept.

## 3. Phases

The phases come from the Muskoka lesson in the Codex thread: catch layout mistakes before spending time on detail. Each phase ends at a gate; a failed gate sends specific findings back to the agent for another round.

| Phase | The agent produces | Gate checks |
|---|---|---|
| 1. Brief and plan | a plan: areas, routes, landmarks, hero creature, asset list with sources and licences, open questions | the plan covers every must-have; every asset source is on the allowlist; size tier is realistic |
| 2. Blockout | a rough walkable space in the engine: grey shapes, collision, anchors, routes | Lumen: every anchor and route reachable, no falling through, no stuck spots; scale matches the hero; layout matches the plan |
| 3. Detail | materials, props, plants, buildings, baked lighting, LODs | size and frame budgets per device tier; flicker and z-fighting on rendered frames; no missing textures |
| 4. Life | weather, light presets, effects, ambient sound, the hero's animations | camera comfort limits; clearance of the hero against scenery; eyes and head move; effects within the photosensitivity limit |
| 5. Package | the pack in the format of world-packs.md section 2 (manifest, `sim.bin`, per-tier look folders), a cover, a 20-second fly-through, the evidence bundle | every build-time check in world-packs.md section 8 passes; a sample game (collect or chase) is generated in it and passes Lumen; reviewer sign-off |

Rough first also keeps cost down: the expensive phases only start once the layout has passed.

The blockout's collision uses the same three shapes the final pack may use (heightfields, boxes and convex hulls, world-packs.md section 4.2), so a layout that passes phase 2 doesn't have to be re-collided from the detailed scenery later. world-packs.md section 8 runs its checks again on the final pack, whichever phase produced the data.

## 4. Review: thresholds and principles

Two kinds of review, kept separate.

**Thresholds** are measured and pass or fail with no judgment. They're the checks the Codex thread wrote one at a time, made standard:

| Area | Check | Starting threshold (to tune) |
|---|---|---|
| Performance | frame time on the reference low-end device profile | the per-tier frame time at p95, set here for packs (16.7 ms on tier 1 and tier 2 at 60 Hz, 33 ms on tier 3 at 30 Hz, the tiers of world-packs.md section 7.1) |
| Size | pack download and mesh memory per device tier | the starting lines in world-packs.md section 7.3, set after measuring the first pack |
| Startup | time to first playable frame | under 3 s on the reference connection |
| Stability | flicker score across a scripted camera pass | below the threshold set on YAKŌ's passed recording |
| Comfort | camera turn rate and acceleration on routes and in the fly-through | under 120°/s turn (the thread settled at 112°/s) |
| Playability | anchors and routes reachable from every start point, collision coverage on walkable surfaces (world-packs.md section 8) | 100% |
| Clearance | hero body against scenery on authored jumps | no intersection at 120 Hz sampling |
| Format | the pack validates and loads; state hashes over a sample game's tape match on two targets of the determinism matrix (world-packs.md section 8) | must pass |

**Principles** are written down and judged by a reviewer agent with its own context, which sees renders, the fly-through, the plan and the brief but not the build agent's reasoning. Each principle is a criterion it scores on its own:

1. It matches the brief: every must-have is present and the mood reads.
2. It's kind and safe for 7 to 12 year olds, the single age band every release uses (releases-and-turns.md section 1.2, pending Naib): nothing frightening beyond the brief's mood, no brand names, logos or real people.
3. It's original: no recognisable copy of an existing game, film or franchise place.
4. It belongs to its finish: realistic, toon or picture-book, consistently, with no mixed styles.
5. The hero, the paths and the goals read clearly at phone size.
6. It's interesting to play in: several routes, places to jump to, things worth finding.
7. Every asset has a recorded source and licence that allows our use.

A build can't trade a principle for a threshold: a beautiful pack that's too heavy fails, and a light pack that ignores the brief fails.

**Rounds and stopping.** Each phase gets a maximum number of rounds (3 to start), and the job has a time cap and a dollar cap. If a phase still fails at its limit, the job stops with its evidence and goes to a person, rather than lowering a threshold. Library packs always end with a person's approval; custom builds for kids can ship on automated review once the pass rate is measured to be trustworthy.

## 5. The sandbox

- **One sandbox per job**, created fresh and thrown away at the end, holding a copy of the engine CLI, the renderer, headless Chrome, Blender and the asset mirror.
- **GPU.** Rendering checks, baking and fly-throughs need a GPU, so build workers run on GPU machines we control.
- **Network.** Closed by default. Allowed: the model API, the image provider, and our own mirror of approved asset sources (Poly Haven scans, CC0 models, open map extracts). No open web, so a build can't pull an asset with an unknown licence.
- **Secrets** stay outside the sandbox where the platform allows it, and never in files the agent writes.
- **Outputs** leave only through the gate step, as a pack plus evidence. Nothing in the sandbox reaches the kid directly.

## 6. Who runs the agent loop

We run it ourselves. Managed Agents was the first idea, but it ties the loop to one provider and keeps the loop's internals out of our hands, and this service needs control over models at every step:

- **Per-phase models.** A cheap fast model for the plan and the asset list, the strongest model for blockout and detail, a vision model for comparing renders, a different provider as the reviewer.
- **Several providers.** Claude, Astra (GPT-6.3) and Gemini in the same job, chosen per phase by the bake-off, and switched without rebuilding the service. Managed Agents runs Claude models only.
- **Our own limits.** Budgets in dollars and time per phase, retries, timeouts, context handling and when to start a fresh session, all decided by our code.
- **Our own data rules.** Zero data retention where providers offer it, our own logs, and deletion of kid-request jobs on our schedule. Managed Agents isn't currently eligible for zero data retention and keeps session history until deleted.
- **Fair comparison.** The same brief, tools, sandbox and gates for every builder, so the bake-off measures the model, not the platform.

### 6.1 The split

```
 job runner (ours)        phase state, budgets, gates, model choice per phase, logs
      │
      ├── phase session ──▶ builder harness (pluggable) ──▶ sandbox tools
      │                     · our loop on each provider's API
      │                     · or Claude Agent SDK / Codex CLI run inside the sandbox
      │
      └── gate ──▶ threshold checks (ours, deterministic)
                └▶ reviewer (a model call with the rubric, a different model from the builder)
```

- **The job runner owns the outer loop.** Phases, rounds, budgets, gates and the handoff between phases are plain code. Each phase is a fresh agent session that starts from files the previous phase left (the plan, the pack so far, the findings to fix), so no session has to hold hours of context, and any phase can use a different model.
- **The builder harness owns the inner loop** inside one phase, behind one interface: start with a brief and tools, stream events, stop on done or on budget. Two kinds of builder plug in:
  - **Our own loop** on each provider's API, with the same small tool set (shell in the sandbox, read and write files, engine CLI, render, look at an image). Full control and the same tools for every model.
  - **An existing agent CLI** run inside the sandbox (Claude Agent SDK, Codex CLI). Less control, but a strong harness for free, and it's how YAKŌ and Monsoon were built. Useful in the bake-off as a baseline.
- **The reviewer is one structured call per criterion**, or a short review session, from a different model than the builder, with the renders, the brief and the rubric. We collect its scores, not the provider's grader.

### 6.2 What this costs us

We maintain the harness: tool definitions, context handling, retries and the event log. That's real work, but it's small next to the engine, and it's the part that decides cost and quality per job. Managed Agents stays an option for a single phase if it turns out to be the best Claude harness for that phase, since a phase builder is a plug-in.

## 7. What a job costs and how long it takes

Unknown until measured. The Codex thread gives rough evidence for one agent and one person: Muskoka took about 6 hours with many correction rounds, and Codex set itself a 3-hour target for the next house. World packs for games have no exact real-world reference to match, which should make them faster, but they need collision, anchors and performance budgets the films didn't. The first library pack is the measurement: agent time, dollars, rounds per phase, and how many findings the gates caught before a person looked.

## 8. Build order

1. The pack format ([spec/world-packs.md](spec/world-packs.md)) and the engine CLI commands a build uses (load, validate, render a camera path, run Lumen on a sample game).
2. The threshold checks, ported from the Codex thread's scripts and run against YAKŌ as a baseline, alongside the build-time checks in world-packs.md section 8.
3. The first library packs made by hand with an agent CLI (Claude Agent SDK or Codex CLI) and a person reviewing every gate, before the job runner exists. These are the R0 packs, and they measure cost and calibrate the thresholds and the rubric.
4. The job runner with one sandbox type, budgets and the phase gates, for R1.
5. The builder bake-off (Claude and Astra).
6. Custom builds for kids, no earlier than R2, once library builds pass their gates reliably.

Step 3 moved ahead of the job runner on 2026-12-24, following the calendar cut the review proposes (plan-review H12). A hand-built pack still has to pass world-packs.md section 8 before a recipe can pin it.

## 9. Open questions for Naib

1. GPU workers: our own machines (this Mac or mbp to start), or rented cloud GPUs from the beginning?
2. Should custom worlds for kids be free, limited per month, or part of a paid plan, given each one has a real cost?
3. For library packs, who approves the last gate: you, or a reviewer you name? (world-packs.md section 10, item 20, points here.)
4. **Hand-built packs before the job runner.** Proposed (pending Naib): the first library packs are made with an agent CLI and reviewed by you at every gate, ahead of the job runner (section 8, step 3). The default follows releases-and-turns.md section 1.6.
5. **Custom worlds no earlier than R2.** Proposed (pending Naib): kid-requested builds wait for the public launch and for library builds that pass their gates reliably in R1 (releases-and-turns.md section 1.6). Question 2 above, on how they're paid for, is answered before then.
6. **When kids can start jobs.** Proposed (pending Naib): no kid-started job in R0. Game movies from R1, because a movie replays a tape the kid already won and adds no gameplay code (realworld-worlds.md section 4.2), so its review is the subset of section 4 that applies to a clip: the comfort thresholds on the camera spline, and principles 2 and 3 (kind and safe, original) judged on the rendered clip. A movie is shared only where the game itself may be shared in that release (production-plan.md decision 14). Big game upgrades no earlier than R2, with custom worlds, because they change a kid's game at a size no turn's review covers and need the job runner's gates to have held through R1. releases-and-turns.md section 1.6 doesn't cover either job yet, and should gain these two rows if you agree.
