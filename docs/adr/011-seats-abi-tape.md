# ADR 011: Seats, ABI v1, Tape v1 and cameras

- **Status:** Accepted (Naib, 2026-12-25)
- **Date:** 2026-12-25
- **Sources:** build-plan.md D23, O10, A9, A10, sections 2.4 and 3.4; engine-flexibility.md
  section 12 item 8; spec/kernel-contracts.md sections 4 and 5; spec/abi-v1.md (adopted as
  written, including the freeze list in section 14); ui-and-brand.md section 2.5 (`choice`);
  engine-readiness-2026-12-25.md sections 2, 3 and 7.

Naib adopted spec/abi-v1.md as written on 2026-12-25, with ABI v1 and Tape v1 as
kernel-contracts.md writes them, camera rigs as state, the `choice` seat event, 8 seats in the
ABI and 4 per game, and no late join. He also accepted that proof search runs on the client and
the server replays and samples. This ADR records those decisions and points to the spec section
that holds each layout. It doesn't restate the byte tables.

## Context

Multiplayer is online (D23): input relay with client rollback and server hash checks on
Cloudflare Durable Objects, with ghost runs first. The 2026-12-22 ABI had one Pad and tapes had
one input stream, which can't carry several players. With 3D in scope everywhere, camera-relative
controls need the camera on the deterministic side (A10, O10). And the byte layouts the host and
`trace` depend on weren't written down. All of this has to be fixed before Phase 0 freezes the
interface, because tapes are stored for good.

## Decision

### 1. Seats

kernel-contracts.md 4.1 and 4.3, abi-v1.md 6.2.

- A **seat** is an input slot: one 16-byte Pad written by the host each step, plus a controller,
  `pad` or `cpu`. Seat n drives player n + 1; recipe seat `p1` is ABI seat 0.
- `SEATS_MAX` = 8 in the ABI; pilot recipes declare at most 4 players. A single-player game has
  one seat, and there's no separate single-seat ABI.
- A `pad` seat is driven only by its Pad, so a kid here, a kid elsewhere and a Lumen bot give the
  same hashes. A `cpu` seat latches the all-zero Pad and runs its hero from the template's
  behaviours and States block.
- Seat state (empty, joined or left), controller, latched Pad and the stored part of the rig are
  in the snapshot and the state hash (section 15, `seats`).
- **Join** `arg` is the controller (0 `pad`, 1 `cpu`), checked against the seat's `by`. Seats
  present at the start are joins at step 0; the kernel never fills a seat at load. A join after
  step 0 is refused unless `players.lateJoin` is true (default false), and a seat that left can't
  rejoin in the round.
- **Leave** `arg` is the reason (0 `quit`, 1 `disconnect`, 2 `timeout`). The player keeps their
  seat, instances and stats. A `by: "person"` seat then reads layout 0; the seat's result is
  `left` (things-and-players.md 5.5 and 6.3 own the outcome model).
- **`choice`** (adopted 2026-12-25): kind 3, `arg` packs the Control index in rank order (bits 24
  to 31), the verb (16 to 23: 1 `select`, 2 `confirm`, 3 `pick`, 4 `use`, 5 `drop`, 6 `combine`)
  and a value (0 to 15). `CHOICES_PER_STEP` = 4 per seat per Input phase; a fifth returns
  `ChoiceQueueFull` and isn't queued. A well-formed choice for a closed interaction or disabled
  option is accepted, recorded and dropped at latch time.
- **Latch order** in the Input phase: seats in seat order; per seat, its one queued join or
  leave, then its choices in arrival order, each against the state the previous one left, then
  its Pad. Queued events are input, not state, and `restore_from` clears them.

### 2. ABI v1

The export list is abi-v1.md 4.1, as kernel-contracts.md 4.2 and build-plan.md 3.4 carry it:

```rust
// sim.wasm and review.wasm
fn abi_version() -> u32;  fn regions_ptr() -> u32
fn prepare(in_bytes: u32, io_bytes: u32, review_bytes: u32, flags: u32) -> u32
fn load(bin_ptr: u32, len: u32, pack_ptr: u32, pack_len: u32, seed: u64) -> Status
fn seat_capacity() -> u32;  fn pads_ptr() -> u32
fn seat_event(seat: u32, kind: u32, arg: u32) -> Status
fn step(n: u32) -> StepResult;  fn frame_ptr() -> u32
fn snapshot_len() -> u32;  fn snapshot_into(ptr: u32) -> Status
fn restore_from(ptr: u32, len: u32) -> Status
fn hash64() -> u64;  fn hash_groups(out_ptr: u32) -> Status;  fn hash256(out_ptr: u32) -> Status
fn query(kind: u32, args_ptr: u32, out_ptr: u32) -> Status
fn trace(tape_ptr: u32, len: u32, out_ptr: u32) -> Status
// review.wasm only
fn review_begin(cfg_ptr: u32) -> Status;  fn review_poll(units: u32) -> ReviewStatus
fn review_out_ptr() -> u32
```

`pad_ptr()` is removed. No export takes or returns a float. The rules an implementer needs:

| Topic | Rule | Spec |
|---|---|---|
| Conventions | Little-endian everywhere; "none" is all-ones; reserved bytes written and checked as zero; no implicit padding; pointers checked against one region, else `BadPointer` | abi-v1 1 |
| Regions | Ids 1 `io`, 2 `pads`, 3 `report`, 4 `frame`, 5 `pres`, 6 `snapshot`, 7 `review`; memory never grows after `load`; `io` is never freed; `prepare` is the only export that grows memory, and only before `load` | abi-v1 3 |
| Region table | 32-byte header (`abi_version`, `abi_minor`, `region_count`, 16-byte `build_id`), 12-byte entries | abi-v1 3.2 |
| Instance states | `fresh`, `loaded`, `ended`, `faulted`, `failed` in `report` byte 0; faults are terminal (D12) | abi-v1 4.3 |
| `Status` | u32: code in bits 0 to 15, detail in 16 to 31; codes grouped by high byte; never renumbered or reused | abi-v1 5.1 |
| `StepResult` | u32: `steps_run` in bits 0 to 15, `stop` in bits 16 to 23 (`Completed`, `Outcome`, `Ended`, `Fault`, `Refused`) | abi-v1 5.2 |
| `report` | 64 bytes, rewritten by every export that returns a status word | abi-v1 5.3 |
| Fault kinds | 1 `BlockBudget` to 12 `Internal`, `NonFinite` is 7 | abi-v1 5.4 |
| Pad v1 | 16 bytes: `layout` u8, reserved u8, `buttons` u16, four i8 axes, `pointer_x` and `pointer_y` i32 in 1/256 unit; layout 0 is "no input"; latch normalisation | abi-v1 6.1 |
| Frame | Output only, never hashed; header, section descriptors, version 1 records (`draw`, `rigs`, `hud`, `hud_items`, `interactions`, `options`, `panels`, `end`, `end_seats`) | abi-v1 7.1, 7.2 |
| Presentation ring | Found through the region table; 48-byte records with a 64-bit event key | abi-v1 7.4 |
| Queries | Kinds 1 `hit`, 2 `bounds`, 3 `region`, 4 `motion`, 5 `summary`, 6 `ray`; 16-byte output header; `QUERY_OUT_MAX` = 16 KiB; no query changes `hash64` | abi-v1 8 |
| Binary recipe | 48-byte header, magic `WBBR`, carrying `abi_version` and the recipe's `sim_hash`, which `sim` trusts | abi-v1 13 |

`render.wasm` and `schema.wasm` use wasm-bindgen and aren't part of ABI v1. All `unsafe` is in
`crates/engine/src/abi.rs`.

### 3. State hash and snapshots

- **Tag rule** for every `wishbox/...` tag: `H(tag, m) = HASH(u8 len(tag) ‖ utf8(tag) ‖ m)`,
  with BLAKE3-256 or XXH3-64 seed 0 as each use says (abi-v1 9.1).
- **The state stream** is sections 1 to 19 in id order, each with an 8-byte header (`id u16`,
  `version u16`, `len u32`): 1 `core`, 2 `instances`, 3 `transform`, 4 `motion`, 5 `commands`,
  6 `contacts`, 7 `modes`, 8 `stats`, 9 `machines`, 10 `schedules`, 11 `slots`, 12 `graphs`,
  13 `controls`, 14 `becomes`, 15 `seats`, 16 `outcome`, 17 `rng`, 18 `modules`, 19 `events`.
  It's exactly the snapshot body. The exclusions are in abi-v1 9.2.
- `hash64` = `H_xxh3("wishbox/state/1", count ‖ (id, g_i)…)` over per-section XXH3-64 group
  hashes; `hash_groups` writes the `g_i`; `hash256` = `H_blake3("wishbox/state/1", body)`.
- **Snapshots** are a 96-byte header (magic `WBSN`, `build_id`, `sim_hash`, seed, step,
  `state_hash64`) and the state stream. They restore only into the same engine build, recipe and
  seed. `restore_from` validates everything before writing anything, then checks `hash64`. The
  optional snapshot window holds live play's rollback snapshot inside the instance (abi-v1 10).

### 4. Tape v1

kernel-contracts.md 4.4 for what a tape holds, abi-v1.md 11 for the bytes.

- One format: a packed 55-byte header (magic `WBTP`, `tape_version` 1, `abi_version`, `sim_hash`,
  `seed`, `seat_capacity`, `steps`), then one `SeatStream` per seat (9-byte event records
  `step u32, kind u8, arg u32`; 20-byte Pad records `step u32, pad [u8; 16]`), then an end
  (`end_flags`, optional `final_hash` = `hash256`, optional per-seat outcome).
- **Canonical form**, rules 1 to 8 of abi-v1 11.3, rejected with `TapeNotCanonical` and the rule
  number: known header; steps below `steps`; same-step events as one join or leave then up to
  four choices; well-formed `arg`; first event a join and at most one join and one leave per
  seat; Pad steps strictly ascending with no repeated Pad; Pads only inside the seat's Pad
  window; zero reserved bytes and nothing after the end.
- `tape_hash` = `H_blake3("wishbox/tape/1", tape)`, the `route_tape_hash` in the look review key.
- `trace`, certify and every replay reject a tape whose `sim_hash` differs from the loaded
  recipe's. Only the probe runner and Lumen's ablation **re-stamp**: new `sim_hash`, `end_flags`
  0, every seat stream byte-identical.
- Every decoder keeps every `tape_version` it ever shipped. Ghost runs use single-seat tapes.
- `trace` needs a fresh instance and writes `TraceOut` (56-byte header, then `hash64` per step);
  certify is `trace` plus its `flags` check (abi-v1 11.6, kernel-contracts.md 4.5).

### 5. Cameras (O10)

kernel-contracts.md section 5, confirmed here as build-plan.md 1.2 allows.

- Every seat has a **camera rig**: kind, target, yaw, pitch, pivot and the turn and alignment
  settings. **Framing** (distance, height, field of view, easing, shake, pull-in, pixels per
  unit) is look and never feeds back into the simulation.
- A seat's controls are **camera-relative** when its camera kind has a yaw source (a look axis
  in the seat's Pad layout that the kind reads, or an alignment rule). The schema works this out
  at load; no recipe flag sets it. Classification is per seat, from the table in kc 5.3.
- For a camera-relative seat, yaw and pitch are stored, hashed and snapshotted, updated in the
  Input phase through pinned `libm` before the controls read them. A camera-fixed seat stores no
  rig bytes, so every 2D pilot game pays nothing.
- The **pivot** is always derived from hashed state: the target's position at the end of the
  last Movement plus a constant offset, the nearest rail point for `rail`, or a constant for kinds
  with no target. It's never stored.
- Visibility in the simulation and review uses each seat's **canonical viewport**: 20 × 11.25
  units in 2D centred on the pivot and clamped to the space; in 3D a 16:9 frustum from the rig
  with fixed planes and a canonical vertical field of view per kind. Lumen's bot sees each seat
  through it.
- The pointer in 3D: the host casts a ray with query kind 6 and writes the hit point in world
  units, two coordinates in the control's plane. Tapes record world positions.
- Changing a framing field changes `lookHash` only; changing the kind or a turn setting changes
  `simHash`. No simulation or review code reads render camera state (A10).

### 6. Where proof search runs

The client runs the proof search: Lumen's planner and generic search (`ReviewStatus` stages 2
and 3) in `review.wasm` on the device. The server replays tapes, runs look checks, computes
sampled statistics (D14) and runs the 10× planner retry on share (lumen#23, LUM-8). It doesn't
rerun the client's proof search. This keeps build-plan.md section 2.4 as written, and it means
the search and its arenas must fit a tier 3 tablet, which the new Lumen cost spike (Lantern
Peaks plus a `char3d` heightfield case, timed on a named device) has to show.

### 7. What freezes in Phase 0

ABI v1 freezes at the end of Phase 0 (abi-v1.md 14). Frozen, so a change needs `abi_version` 2
and an ADR:

1. Export names, parameters and result types.
2. The region table, the region ids and the `report` layout.
3. The `Status`, `StepResult` and `ReviewStatus` packing, and every assigned status code.
4. Pad v1.
5. The seat event kinds, their `arg` encodings and `CHOICES_PER_STEP`.
6. Tape v1's bytes and canonical rules (a change also needs a new `tape_version`, old decoders
   kept).
7. The hash rule `H`, the algorithms (XXH3-64, BLAKE3-256) and the tag strings.
8. The float rule and the NaN rule (ADR 010 section 8).
9. The snapshot header and section framing.
10. The state section ids 1 to 19.
11. The frame header, section descriptor and version 1 records.
12. The presentation ring header and record.
13. Query kinds 1 to 6 with their layouts.
14. The review config and output envelope.

**Additive** (an `abi_minor` bump and a matching `@wishbox/engine` release): new status codes,
fault kinds, query kinds, frame section ids, review record kinds, Pad layout ids, and state
section ids after 19. **Build-local** (an engine build, golden hashes re-recorded in the same
change): section contents and versions, the arena layout, capacity formulas, `PRES_CAPACITY`,
and the value of any hash for a given state. A new seat event kind or any Tape byte is breaking.

P0-3 also freezes `@wishbox/engine`'s TypeScript interface and commits the `cargo public-api` and
`api-extractor` snapshots. The camera contract of section 5 and the seat rules of section 1 are
Contract rows: reversible by ADR during Phase 0, an interface change after it.

## Reasons

- Seats from the start give one ABI and one tape format for solo, ghost and live play, and a
  simulation blind to who fills a `pad` seat lets Lumen play every seat with equal hashes.
- `choice` gives widget input a recorded path; adopting it now avoids a breaking ABI 2 later.
- Exact layouts let the host, `trace`, the `Session` and the determinism matrix agree on bytes
  without reading Rust, and group hashes name the section that diverged.
- Snapshots tied to one build let section layouts change with no migration; tapes are the
  durable record. Rigs as state only for camera-relative seats keep 2D games free of rig bytes.
- Client proof search keeps the server pool to replays and sampling, as build-plan.md 2.4 has it.

## What it rules out

- A single-Pad ABI, `pad_ptr()`, or a separate single-seat tape format.
- The kernel filling a seat at load, rejoining after a leave, or late joins without `lateJoin`.
- Any host decision outside the tape changing what a seat does.
- Floats in exports, implicit padding, and reading the arena directly from the host.
- A replay path that skips the `sim_hash` check, apart from re-stamping.
- Snapshots restored across engine builds.
- Simulation or review code reading the render camera, or framing feeding back into state.
- The server rerunning the client's proof search.

## Tests and gates

| Check | Unit |
|---|---|
| ABI-1 Pad, ABI-2 Tape, ABI-3 Tape rejects, ABI-21 Capacities, ABI-22 Seat events, ABI-25 Queries, ABI-27 Trace equals stepping; kernel-contracts.md 4.7 (1 to 8 seats, join and leave, `cpu` seats, takeover, split and merge, `sim_hash` rejection, `choice` cap) | SIM-7 |
| ABI-4 Snapshot, ABI-9 Groups, ABI-12 Restore, ABI-20 No growth; ABI-11 Exclusions, ABI-23 StepResult, ABI-24 Batching | SIM-2, SIM-3 |
| ABI-5 Hash rule vectors, equal in Rust and TypeScript | SIM-1 |
| ABI-6 Frame (SIM-7, REN-1); ABI-7 Review out (LUM-1); ABI-10 Final hash (SIM-7, LUM-8); ABI-26 Event keys (LIV-4) | as named |
| ABI-8 Per-step hashes on all targets | P0-5, HAR-6 |
| kernel-contracts.md 5.6 camera tests, simulation half; A10 import boundary | SIM-3 |
| kernel-contracts.md 5.6 camera tests, framing half | REN-4 |
| Server certifies a multi-seat tape and rejects a wrong winner; 10× retry | LUM-8 |
| One end-to-end test through web, server, worker and wasm; API snapshots committed | P0-3 |
| P0-3 recipe, the eight spike modules and a two-seat tape equal on seven targets over 100,000 steps; reproducible build | P0-5 |
| New Lumen cost spike: search time and memory on a named tier 3 device | no unit id yet |

## Still open

Proposed (pending Naib) in the sources and not covered by his acceptance. Agents build against
the default until he answers.

| # | Item | Default | Source |
|---|---|---|---|
| 1 | Automatic takeover | Every `by: "either"` seat that leaves switches to `cpu` in the leave step, derived from the recipe and the recorded leave, with no extra tape record | kc 4.3, 7 item 11; things-and-players 5.5 |
| 2 | 3D canonical field of view | 50 degrees vertical, per camera kind | kc 5.4, 7 item 12 |
| 3 | Empty camera target | The pivot falls back to the seat's hero spawn anchor | kc 5.4, 7 item 15 |
| 4 | Deleting one child's inputs from a shared tape | That child's seat stream and every combined tape that includes it are deleted; the other family keeps its own stream and result, no longer replayable as a full session. ADR 009 owns it | kc 7 item 20; live-play 8.4 |
| 5 | Finishability per player in multi-player games | As proposed in lumen-composed.md 9.1. ADR 016 owns it | kc 7 item 21 |
| 6 | `review.quick` before commit | build-plan.md 3.7 step 6 and releases-and-turns.md still put `review.quick` on the server pool before commit, which section 6 doesn't settle. Default, proposed here: the server's `review.quick` runs every stage except the planner and generic search, and the client's search result follows as step 6's "client review to follow" path. ADR 016 or 018 should settle it | build-plan 3.7; engine-readiness 2 item 6 |
| 7 | The Lumen cost spike's unit | It has no row in build-plan.md 4.1. Default: it runs after P0-4 and before P0-5, per engine-readiness section 6 step 5 | engine-readiness 2 item 4, 6 |

Split screen isn't decided for the pilot; the kernel needs nothing extra for it.

To measure: tape size per minute for one to four seats; `hash64` cost per step at the entity
cap on tier 3 (SIM-2); snapshot length at the caps against the 8 MB rollback line (SIM-2);
staged bytes per instance (P0-6); rollback cost on low-end devices (LIV-4).

## Amended 2026-12-25

Decided (Naib, 2026-12-25, console-release.md section 6 item 1): a native host library.

- The `engine` crate gets a Rust API (`Game`, `Reviewer`, the frame hand-off and the
  presentation ring) and a thin C ABI over it, in `engine/native.rs` (monorepo.md). The wasm
  exports in section 2 become a shim over the same functions, so the export list, the regions and
  every byte layout in spec/abi-v1.md are unchanged. The `unsafe` pointer handling for both stays
  in `abi.rs`.
- It builds per commit for x86-64 and aarch64, and the golden tapes run through it in the
  determinism matrix (build-plan.md 6.7). Native and wasm must give equal per-step hashes and fuel
  counts (build-plan.md oracle O11), so cross-play between a native player and the web stays
  possible later, and the wasm2c fallback in console-release.md section 2 keeps its precondition.
- build-plan.md D1 and A1 are rescoped to "no native build on the verdict path": verdicts,
  certificates and served results still come only from the pinned wasm. Section 6's split between
  client search and server replay is unchanged.
- Units: P0-2 (targets and CI), P0-3 (the skeleton written once as the Rust API, with the wasm
  shim), P0-5 (the native runners in the matrix), SIM-9 (the full library and its C header).
- ABI-8 in spec/abi-v1.md section 15 adds the native host on both architectures to its targets.

## Decided 2026-12-25

Still open item 6 (`review.quick` before commit): decided by Naib on 2026-12-25. The server's `review.quick` runs every stage except the planner and generic search, and the client's search result follows as build-plan 3.7 step 6's "client review to follow" path. Every other still-open item here keeps its written default.
