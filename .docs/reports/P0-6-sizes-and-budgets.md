# P0-6: sizes and budgets

This report measures the four wasm builds of `crates/engine`, the live Worker bundle and the play
page's first load, and sets each `[size]` line in `budgets.toml` to its measurement plus 10%,
rounded up (build-plan.md 4.1, A4, D9). The size gate in `harness/budgets` checks the shipped
builds against those lines in the commit tier.

Device: MacBook Pro, Apple M3 Pro, 18 GB, macOS 26.7.3, Node 24.22.3, Playwright 1.64.1 with its
Chromium headless shell.
Workload: the four release builds of `crates/engine` as P0-3 left them (`node build.ts` in
`packages/engine`), and the play page of `apps/web` showing the starter game, served by
`apps/server`.
Profile: the throttled tier 3 stand-in until P0-7's devices arrive, 6x CPU throttling through the
DevTools protocol and software raster (`--disable-gpu`), no network throttling.

## Measurements and lines

Wasm sizes are gzipped at the highest level, as the size gate measures them. The raw build sizes
are 111,059 bytes for `sim.wasm`, 136,525 for `review.wasm`, 30,805 for `render.wasm` and 211,781
for `schema.wasm`.

| Line | Measured | Ceiling |
|---|---:|---:|
| `sim_wasm` | 58,842 | 64,727 |
| `review_wasm` | 66,116 | 72,728 |
| `render_wasm` | 12,527 | 13,780 |
| `schema_wasm` | 90,017 | 99,019 |
| `first_load_tier3` | 427,779 | 470,557 |
| `live_worker_bundle` | 124,750 | 137,225 |

`node harness/budgets/measure.ts <first-load bytes>` prints these rows again after an engine
build.

### Re-baseline at P0-4

P0-4 added the module interpreter to the simulation build, which took four lines past their P0-6
ceilings. On 2026-12-27 the founder re-baselined those four at P0-4's measurements plus 10%, and
SIM-9 in M1 works `sim.wasm` and first load back down toward the P0-6 lines. The table above holds
the re-baselined rows; P0-4's report gives how each was measured. The P0-6 measurements were
`sim_wasm` 40,968, `review_wasm` 48,095, `first_load_tier3` 364,423 and `live_worker_bundle`
81,936, with ceilings of 45,065, 52,905, 400,866 and 90,130.

### Re-baseline at SCH-1

SCH-1 added the full recipe validator to the schema build, which took `schema_wasm` past its
P0-6 ceiling. On 2027-01-01 the founder set that line by the same rule, the measurement plus 10%
rounded up. `schema.wasm` as SCH-1's branch builds it (`node build.ts` in `packages/engine`, on
the device above) measured 220,731 raw bytes and 90,017 gzipped, giving the ceiling of 99,019 in
the table. The P0-6 measurement was 82,144, with a ceiling of 90,359.

## How each line was measured

`first_load_tier3` is the byte count Chromium reports on the wire for the play page, summed over
every response, as `harness/flows/tests/first-load.spec.ts` counts it. Three runs gave the same
364,423 bytes. Two things make it larger than the wasm lines suggest. `apps/server` sends its
static files without compression today, so the line holds raw bytes rather than gzipped ones. The
page also fetches `schema.wasm` beside `sim.wasm` and `render.wasm`, which is 211,781 of those
bytes. Once the server compresses its responses, or the page stops loading the schema build up
front, the measurement should drop to roughly 140 KB and the line should be set again.

Time to first frame on the same profile, from navigation to the stage showing and the network
going idle, was 721, 623, 626 and 626 ms over four runs. There's no budget line for it yet; the
`[latency_ms]` targets cover later steps.

`live_worker_bundle` is two carried `sim.wasm` builds gzipped, the current release and the one
before it (live-play.md 6.2, proposed). The live Worker's own script and the BLAKE3 check it
bundles aren't written yet, so they count as zero here and only the 10% margin, about 8 KB, is
left for them. The unit that writes the Worker has to measure the real bundle and ask for a new
line.

## Limits of these numbers

The builds are P0-3's skeleton. `sim.wasm` contains the pilot physics modes and `render.wasm`
contains both the 2D batcher and `toon3d`, but each of those is a short stub, and P0-4's
interpreter and verifier haven't landed. The lines are therefore tight to today's code: real mode
code, the interpreter (its target is at most 40 KB gzipped on `sim.wasm`) or glyph rasterising in
`render` (REN-3) will cross them. That is the gate working as intended, and each of those units
asks for a new line through the founder with its own measurement.

## One simulation build for 2D and 3D (D9)

Answer: one simulation build.

`sim.wasm` carries every pilot mode, 2D and 3D, in one build at 40,968 gzipped bytes, and the live
Worker holds two of them in 81,936. That's within the older single-module lines of 60 KB
(production-plan part 2) and 120 KB (eng 1.2), with room for the 40 KB interpreter target. The
answer holds for the modes as they stand, which are stubs. If the full `char3d` mode makes
`sim.wasm` grow past its line, the size gate names the build in that unit, and the separate 3D
build that D9 allows is the change to weigh then.
