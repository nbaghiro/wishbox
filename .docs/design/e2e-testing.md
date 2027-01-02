# Testing the real product, end to end

Written 2026-12-24. This walks through how Wishbox gets tested through its real product flows with as little mocking as possible. The test strategy itself is [build-plan.md](build-plan.md) section 6, and where this doc and that section differ, build-plan wins. This doc explains it in plain terms. Nothing here is built yet. The additions the 2026-12-24 scope needs (block recipes, online play, generated art, world packs, background builds) now live in build-plan section 6 too; section 6 below says where.

## 1. The rule: real by default

Every test runs against the real stack: the real server in all its roles, real Postgres, real object storage, the real job runner, and the same `sim.wasm`, `review.wasm` and `render.wasm` builds kids get. Mocking libraries (`vi.mock`, `jest.mock`, `sinon`, `mockall`, `msw`) aren't dependencies at all, and an import rule blocks them.

A stand-in is allowed only where we don't control the thing or it can't run deterministically, and every stand-in implements the same interface as the real one:

| Boundary | What tests use | Why it isn't a mock |
|---|---|---|
| Language models | **Cassettes**: real responses recorded from the real API, replayed by exact request hash. Live calls nightly | The bytes came from the real model; a cassette miss fails CI instead of inventing an answer |
| Image provider | Image cassettes: real generated images recorded with their request. Live nightly under a cap | Same idea as model cassettes |
| Speech | Recorded audio clips run through the real speech path | The recognition is real; only the microphone is replaced |
| Email | Mailpit, a real SMTP server we can read | Real mail, delivered to a local inbox |
| Consent provider | Its own sandbox | The provider's real API in test mode |
| Clock | Injected into the job runner and deadlines | So "share expires in 7 days" can be tested in seconds |
| Cloudflare live layer (new) | `workerd`, Cloudflare's own runtime, run locally | It's the production runtime, not an imitation |

One stand-in exists only to break things: a fault model that returns malformed JSON, invented ids, refusals, rate limits and cut streams. An import rule keeps it inside the fault tests, so it can't quietly replace the real model anywhere else.

## 2. Why the tests can be reliable

Three properties make end-to-end tests stable without mocks:

1. **The engine is deterministic.** The same recipe, seed and inputs give the same state hash on every device. A recorded play session (a tape) replays exactly, so "the kid won" is a fact a test can check, not a timing-dependent guess.
2. **Model calls are recorded.** Per commit, every model request is answered from cassettes keyed by (model, prompt pack version, exact request). The AI part of a flow is real model output, but it's repeatable.
3. **Every failure replays.** A failing run writes its seed, git SHA, wasm hashes and cassette set. `pnpm sim shrink` cuts it down to the smallest case, which is committed and replays on every commit after.

The live model is non-deterministic, so live runs are judged as rates over many sessions (validity, win rate, latency percentiles), never as a single pass or fail.

## 3. The four layers

### 3.1 Product flows in a real browser

`harness/flows` runs Playwright against the full stack started from `infra/compose.yaml`, with no route interception. Each flow runs at desktop and phone sizes, in Chromium per commit and in Chromium, WebKit and Firefox nightly. Every flow also checks accessibility (axe), a keyboard-only pass and touch target sizes.

The flows are the real things a kid or grown-up does: make a first game from the home prompt, change it by typing or speaking, select something on the stage and say what to change, have Lumen block a version and tap the fix, undo, share with a grown-up's approval, remix, sign up with consent, export and delete, hit the daily budget, go offline and reconnect, and race a sibling's ghost. There are twenty-two in build-plan 6.3, including the acceptance script of every open game family, an art request, a game in a world pack and two-client online play.

### 3.2 Simulated kids against the real stack

`harness/sim` runs many simulated kids and grown-ups at once. Each is an instance of `@wishbox/client`, the same headless client the web app is built on, and 1% of nightly sessions drive the full web app in headless Chromium instead. They build, play, share, switch devices, go offline and get interrupted, while the harness kills server replicas, drops the database connection, deploys a new engine version mid-session and moves the clock.

What they type comes from a seeded generator: game ideas across every family, edit kinds, age-band phrasing, misspellings, transcription noise, and planted personal details, franchise names and injection attempts.

After the run settles, **oracles** read Postgres, storage, logs and traces directly. Examples: no acknowledged version was lost; every Proved tape replays to a win; no string a kid saw failed the text check; no planted personal detail appears in any outbound model request; after a deletion, nothing with that family's id remains anywhere.

### 3.3 Kid personas that use the product naturally

The generator in 3.2 covers breadth. For natural, open-ended use, a model plays a kid of a given age, using the real web app in a browser through what's on screen and in the accessibility tree, with no internal APIs. It has a goal ("make a game where a dragon collects stars, then make it harder, then add your sister"), reacts to what Boo says, plays the game with the real controls, and gives up or asks for help the way a kid might.

A separate judge model then scores each session against its goal: did the game match the ask, did Boo's lines make sense, did anything confuse a reader of that age. These run nightly on the live model under the live sim cap in `budgets.toml`, and are reported as rates. A session that goes badly becomes a cassette-backed regression flow once the cause is fixed.

This layer is the closest thing to a real kid before real kids, but a model persona isn't a child. Section 5 covers the real thing.

### 3.4 The engine on its own

Below the product, the engine has its own harness: property tests in each crate, fuzzing of recipes, ops and tapes, the determinism matrix (the same tapes and hashes across Node, the browsers, mobile WebViews and now `workerd`), and budgets as tests (frame time, memory, wasm size per device tier, from `budgets.toml`). Engine failures export `(recipe, seed, tape)`, which `wbx replay` runs anywhere.

## 4. When each runs

| Tier | When | What | Model |
|---|---|---|---|
| Commit | every push | unit and property tests, engine harness, all product flows in Chromium, the lockstep sim seeds, the fault tests | cassettes only, no network |
| Nightly | every night | flows in three browsers, concurrent sim sessions, the cassette re-record (as a PR with the diff), new live sessions, kid personas, the full parity corpus, online play across network profiles, the determinism matrix, a small flow set on the lab devices | live, under a cap |
| Weekly | once a week | long soak runs, the open-prompt eval set, a full background build of one small world pack once the job runner (WPK-5) exists, the full device-lab run | live, under a cap |
| Release | before each release | everything, plus real-device passes and the founder playtest | live |

Per-commit runs never touch the network, so they can't flake on a provider outage. Live problems surface nightly as a changed rate or a re-record diff.

## 5. Real devices and real kids

- **Device lab.** The budgets only mean something on the actual low-end devices: the three P0-7 orders, a Celeron N4000 Chromebook, a 7th-generation iPad and a Fire HD 8. Nightly, a small set of flows and the performance tapes run on them, with frame time and memory recorded against the tier budgets, and weekly the full device-lab run (frame, thermal, memory and determinism). Android phones are covered by the emulator in the determinism matrix unless a device cloud is added (question 1).
- **R0 home testing.** In the home build, Naib's kids are the first real users. With Naib's consent, their sessions can be kept as tapes and turn logs inside the family. Anything that went wrong becomes a committed regression case, with their words replaced by a paraphrase before it leaves the family's data.
- **R1 family pilot.** Real sessions from other families are covered by the consent notice, and only aggregate rates and kid-free regression cases (paraphrased, scrubbed) feed the test suite.

## 6. What the new scope adds

The 2026-12-24 scope added seven kinds of test. They now live in build-plan section 6, and this is where to find each one:

| Addition | In plain terms | Where it lives |
|---|---|---|
| Block recipes as fixtures | Every spec example and golden game compiles and runs as a block recipe, and the twenty demos rebuilt from blocks must reach parity with the hand-written versions. This is the acceptance test for the block design | 6.2, the fixtures and the Parity oracle; 6.9 per commit and nightly |
| The open-prompt eval | About 50 open kid prompts and the 20 demo prompts run through the whole pipeline weekly on the live model, as tracked numbers rather than a pass or fail | 6.6; 6.9 weekly |
| Online play with two real clients | Two browser sessions play one room against workerd, through a network shaper that adds latency, jitter and loss, and every side must agree on every confirmed step | 6.3 flow 22; 6.2 the Live play oracle; 6.7 workerd in the matrix |
| The art pipeline | An art request leaves the game playable at once, the image arrives as a new version after its checks, and the simulation doesn't change | 6.3 flow 20; 6.2 the Art and packs oracle |
| World packs | A small test pack is checked in; a game set in it plays and passes Lumen, and changing its collision changes the game's hash | 6.2 fixtures; 6.3 flow 21; 6.2 the Art and packs oracle |
| Background builds | Once the job runner exists, it builds one small pack weekly from a fixed brief with every gate running for real, reported as rates | 6.9, the weekly background build |
| Multi-seat tapes | Two-player games have a tape per seat, and Lumen's fairness checks (mirrored starts, swapped sides) run as oracles | 6.2 fixtures and the Multi-seat oracle; 6.7 |

The kid personas (3.3) and the device lab (5) are in build-plan 6.3 and 6.9 as well.

## 7. What this can't guarantee

- Live model behaviour drifts. Cassettes keep commits stable, but only the nightly and weekly live runs show what kids would actually get, and those are rates.
- A model persona isn't a child. It finds confusing flows and broken builds, not what a 7-year-old actually finds fun.
- Device clouds and physical labs differ from a kid's real device and network. The budgets are checked on representative devices, not every device.
- Image generation can't be made deterministic. Image cassettes keep commits stable, and the live nightly run measures the blocked rate and latency.

## 8. Open questions for Naib

1. Device lab: P0-7 orders the three reference devices for this desk. Should the lab also use a device cloud from the start, for example to add a mid Android phone, or stay with the three physical devices?
2. For R0, may the home build keep your kids' sessions as tapes and turn logs for regression testing, inside the family's data?
3. Should the kid personas also run on the cassettes per commit (cheap and stable), or only live nightly (closer to real)?
