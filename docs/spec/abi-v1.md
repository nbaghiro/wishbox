# ABI v1: byte layouts for `sim.wasm` and `review.wasm`

Written 2026-12-25. This spec fixes the bytes that cross the boundary of `sim.wasm` and `review.wasm`: the exported functions, the memory regions the host reads and writes, the status and result words, the Pad, seat events, the frame data, the presentation ring, queries, the state-hash stream, snapshots, Tape v1 and review output. It also states the float rule and the NaN rule. It answers item 8 of engine-readiness-2026-12-25.md section 2 (and the float half of item 7), and it's the layout that ADR 011 (seats, ABI v1, Tape v1 and cameras) freezes in Phase 0.

kernel-contracts.md section 4 owns the seat model and what Tape v1 holds; this spec owns how those are encoded. build-plan.md section 3.4 lists the exports; this spec defines each one exactly and adds the few that the listing needs but doesn't have (section 4.2). `render.wasm` and `schema.wasm` use wasm-bindgen and are out of scope, apart from the binary recipe header that `schema` writes and `sim` reads (section 13).

Nothing here is built. No size or cost in this document is a measurement. Where a size is given, it's a capacity chosen here or a formula over the recipe's caps.

Each statement carries one of four labels, as in kernel-contracts.md:

- **Decided:** settled by Naib. Here that means his answers of 2026-12-25 in engine-readiness-2026-12-25.md section 7, and his adoption on the same day of every proposal in this spec as written: ABI v1 and Tape v1 as kernel-contracts.md writes them, camera rigs as state, the `choice` seat event adopted before the freeze, f64 compute with f32 storage and table trig, NaN as a fault checked after every phase, 8 seats in the ABI and 4 per game, no late join.
- **Contract:** an engineering rule this spec sets. An ADR can reverse it in Phase 0; after Phase 0 a reversal is an interface change.
- **Proposed:** a default chosen here. Naib adopted every one as written on 2026-12-25, so each is now marked **Decided (Naib, 2026-12-25)** in place and listed in section 17.
- **To measure:** a number that only a Phase 0 or later measurement can settle.

## Contents

1. Conventions
2. The float rule and the NaN rule
3. Memory regions
4. Exports
5. Status, StepResult and faults
6. The Pad and seat events
7. Frame data, the presentation ring and ghost poses
8. Queries
9. The state stream and its hashes
10. Snapshots
11. Tape v1
12. Review
13. The binary recipe header
14. What freezes in Phase 0
15. Tests
16. Contradictions and changes needed elsewhere
17. Open decisions

---

## 1. Conventions

**Contract.**

- **Endianness.** Every multi-byte integer and float in every layout here is little-endian. WebAssembly memory is little-endian, so the host reads the regions through typed arrays or a `DataView` with `littleEndian = true`. The native host library (`engine/native.rs`, ADR 011 as amended on 2026-12-25) and `wbx`, which runs through it, build only for little-endian hosts (x86-64 and aarch64) and refuse to start on any other.
- **Types.** `u8` to `u64` and `i8` to `i32` are fixed-width integers. `f32` is IEEE 754 binary32. `[u8; n]` is n raw bytes. A **key** is a spawn key (things-and-players.md section 2.2), a `u32`. An **index** is a compiled index in rank order (things-and-players.md section 7.1): a template index, a stat index, a Control index, a rule index.
- **None.** "None" is the all-ones value of the field's width: `0xFF` for a `u8`, `0xFFFF` for a `u16`, `0xFFFF_FFFF` for a `u32`. A key of none means no instance (the game, static geometry or nothing, as the field says).
- **Reserved.** Every reserved field and every padding byte is written as zero and checked as zero by every decoder that reads untrusted bytes (tapes, snapshots, recipes). No layout has implicit padding: every byte is a named field or a reserved one.
- **Alignment.** Fixed-size records in memory regions are laid out so each field sits at a multiple of its own width, and each region starts at a multiple of 16 bytes. Tape v1 is a storage format and is packed with no alignment (section 11).
- **Wasm value types.** A `u32` parameter or result is a wasm `i32`, so JavaScript sees it as signed and the host reads it with `>>> 0`. A `u64` is a wasm `i64`, a `BigInt` in JavaScript. No export takes or returns a float.
- **Pointers** are byte offsets into the instance's linear memory. An export that takes a pointer checks that the whole range it reads or writes lies inside one region the host may use for that purpose (section 3), and otherwise returns `BadPointer` without touching memory.
- **Angles** are radians. **Lengths** are world units (kernel-contracts.md section 1). **Time** inside the simulation is whole steps at 60 Hz.

---

## 2. The float rule and the NaN rule

### 2.1 The rule

**Decided (Naib, 2026-12-25):** f64 compute, f32 storage, table trig, and NaN as a fault checked after every phase. The rest of this section says exactly what that means and how it's enforced; those details are **Contract** unless marked otherwise.

- **Storage is f32.** Every float that persists past the statement that computed it is stored as f32: every arena column, every table row, every module state block, every stored part of a camera rig, every recipe constant in the binary recipe, and every float in a region the host reads (frame data, the presentation ring, query output, review output). A "state write" is any write to the arena, including writes between substeps and between two rules in one wave.
- **Compute is f64.** Arithmetic in `sim`, `script` and `lumen` happens on f64 values. A stored f32 is widened to f64 on read, which is exact. A result is rounded to f32 once, when it's stored, with IEEE round-to-nearest-even (the f64 to f32 demotion WebAssembly and Rust both use).
- **Recipe constants are f32 too.** `schema` rounds every numeric stop and parameter to f32 when it writes the binary recipe, and `sim` widens it for compute. So a number has one value whether it lives in the recipe, in a stat or in a column. **Decided (Naib, 2026-12-25).**
- **Trig and the other transcendental functions** come only from `sim/src/math.rs`, which calls the pinned `libm` crate (A3), in its f64 forms (`libm::sin`, `libm::atan2`, `libm::exp` and so on). "Table trig" means build-plan.md A3 as written: pinned `libm`, with golden bit-pattern tables of inputs and expected output bits for every function in `math.rs`, checked on every target in the determinism matrix. There are no lookup tables for the functions themselves. **Decided (Naib, 2026-12-25).**

### 2.2 Why this rule

- **Precision where it accumulates.** Velocity channels are summed, drag is integrated with `exp`, oscillators and alignment rules use trig, and Lumen's envelopes compare small differences. Doing those in f64 keeps rounding error well below the contact tolerance (0.01 units) and the conversion test tolerances (kernel-contracts.md 1.6), while one rounding per write keeps every stored value an exact f32.
- **Memory and bytes where they're paid.** State is what the arena holds, what snapshots copy every confirmed step in a live session, what resyncs send in chunks and what the hash reads. f32 halves all of those against f64. kernel-contracts.md 1.5 already sizes the level bound (4,096 units) on f32 resolution.
- **Same speed.** Scalar f64 arithmetic in WebAssembly costs the same instructions as f32, and nothing here uses SIMD (2.4). The cost is in the `libm` f64 functions, which are larger and slower than the f32 ones. **To measure** at P0-6 (size) and in the SIM-1 benches (speed).
- **Determinism is unchanged.** Both widths are exact IEEE arithmetic in WebAssembly, and demotion is deterministic. What isn't deterministic is a NaN's bit pattern, which the NaN rule removes from state entirely.
- **It matches what three documents already say:** build-plan.md E10 and C4 and eng-doc section 5.3. The walkthrough's f32 `Vec3` is the one place that disagrees (section 16).

### 2.3 Types in `sim`

**Contract.** `sim/src/math.rs` defines two families of types, and nothing else in the sim crates declares a float field:

- **Compute types:** `Vec3` (three f64), and plain `f64`. They implement the arithmetic operators.
- **Storage types:** `S32`, a newtype over f32, and `SVec3`, three `S32` with `#[repr(C)]` and no padding (12 bytes). They implement no arithmetic. Their only methods are `load(self) -> f64` (or `-> Vec3`) and `store(x: f64, site: Site) -> Self`.

So adding two stored values without widening them doesn't compile, and every write passes through `store`, which is where the NaN rule (2.5) and the negative-zero rule live. The walkthrough's `Vec3` with f32 fields becomes `SVec3`, and its `Vec3` becomes the f64 type.

### 2.4 Enforcement

**Contract.** Four layers, each of which fails CI on its own:

1. **Types** (2.3): stored values can't take part in arithmetic.
2. **Clippy `disallowed_methods`**, in the root `clippy.toml`, for `f32::` and `f64::` methods outside `math.rs`:
   - transcendental functions: `sin`, `cos`, `sin_cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `sinh`, `cosh`, `tanh`, `asinh`, `acosh`, `atanh`, `exp`, `exp2`, `exp_m1`, `ln`, `log`, `log2`, `log10`, `ln_1p`, `powf`, `powi`, `cbrt`, `hypot`;
   - `mul_add`, because a fused multiply-add rounds once and the rest of the code rounds twice, so mixing them changes results between call sites;
   - `min`, `max`, `clamp`, `signum`, `rem_euclid` and `div_euclid`, because their handling of signed zeros or their implementation isn't pinned across targets; `math.rs` provides `min`, `max`, `clamp`, `sign` (returning 0 for either zero) and `rem` (through `libm::fmod`) with fixed results;
   - float-to-integer `as` casts are already denied by `cast_possible_truncation` (A8); `math.rs` provides `to_i32_sat` and `to_u32_sat`, which saturate and send NaN to 0.
   `sqrt`, `abs`, `copysign`, `floor`, `ceil`, `trunc`, `round_ties_even` and the four basic operators stay allowed, since IEEE 754 defines their results exactly.
3. **`tools/guard`** for what clippy can't see: the primitive type `f32` may appear in `crates/sim`, `crates/script` and `crates/lumen` only in `math.rs` and in `abi.rs`'s region writers. A planted `f32` field or `f32` arithmetic outside them fails the guard, beside the planted `f32::sin` that A8 already tests.
4. **Build flags.** `sim.wasm` and `review.wasm` are built without the `simd128` and `relaxed-simd` target features, and with no fast-math flags (Rust has none on stable codegen, and the pinned nightly must not enable any). The native `wbx` build uses the default target CPU, never `target-cpu=native`. **Decided (Naib, 2026-12-25):** `simd128` stays off in v1; turning it on later is a build change gated on P0-5's matrix passing with it. `relaxed-simd` is never used, since its results are allowed to differ by engine.

The golden bit-pattern tables for `math.rs` (A3, P0-5) cover every function in it, including `min`, `max`, `sign`, `rem` and the saturating casts, at ordinary arguments, at zeros of both signs, at subnormals and at the extremes of the level bound.

### 2.5 The NaN rule

**Decided (Naib, 2026-12-25):** NaN in state is a fault, checked after every phase. **Contract** for the mechanism:

- **`store` never lets a non-finite value or a negative zero into state.** If its f64 argument is NaN or infinite, or rounds to an infinite f32, `store` writes `+0.0` and records the first such write of the step in a sticky **finiteness flag**: the phase, the state section (9.2), and the record index. If the result is `-0.0`, it writes `+0.0` and records nothing. Subnormals are kept; WebAssembly doesn't flush them, and neither does the native build.
- **The step checks the flag at the end of every phase.** If it's set, `step` stops and returns the fault `NonFinite` (5.4), with the phase, section and index from the flag. The rest of the phase ran on `+0.0` instead of the bad value, so it couldn't make anything worse, and nothing from that phase reaches the next one.
- **The first fault wins, with one rule for ties.** If another fault (a budget, a cap) stops the step later in the same phase, and the flag was set before it, the step reports `NonFinite`. Both orders are deterministic; the rule just says which one the report names.
- **Inputs are checked when they arrive.** Every f32 in the binary recipe and the pack buffer is checked at `load` (`NonFiniteInput`, or `PackInvalid` for the pack), every f32 in a snapshot at `restore_from` (`SnapshotCorrupt`), and every float in query arguments at `query` (`BadQueryArgs`). Pads and seat events carry integers only.
- **Model-written arithmetic can't produce NaN.** Rule and module arithmetic (`Num` trees and the module bytecode) is totalised as C4 and eng 5.3 say: `x / 0 = 0`, results clamp to ±1e9, and `-0` becomes `+0`. Kernel arithmetic (movement, collision, rigs) isn't totalised, so a NaN there is an engine bug, and the fault turns it into a deterministic, reported failure instead of a silent divergence.
- **Output is never a fault.** The frame writer, the presentation ring and queries compute some values that are never stored (a facing angle, a frustum). They use `math.rs` helpers that map a non-finite result to `0.0` and set a diagnostics bit in their header (7.1, 7.4, 8.1). A frame is written only after the last step of a `step(n)` call, so a fault there would depend on how the host batches steps, which differs by device.

Why after the phase and not at the write: an infallible `store` keeps `Result` plumbing out of every physics loop, one branch per phase is cheap, and the fault still names the same step, phase, section and record on every target, because the first non-finite write is itself deterministic.

**What the fault does** is D12's: the step stops, the instance refuses further steps (5.2), and Lumen records `Claim::Fault { step, kind: NonFinite }`, which blocks the version.

**In test builds** the harness also scans every f32 in the arena after every phase and asserts that each is finite and not `-0.0`. That catches a write that bypassed `store` (through `abi.rs`, the only `unsafe` code), which the sticky flag can't see.

Because state never holds a NaN or a negative zero, the hash stream (section 9) needs no canonicalisation step: its bytes are the stored bits.

---

## 3. Memory regions

### 3.1 The regions

**Contract.** After `load` returns, linear memory never grows (M1, B12). Every byte the host reads or writes is in one of these regions, each with a capacity fixed when it's created. The host builds its typed-array views once after `prepare` and again after `load`, and never needs to again, though it still re-derives them if `memory.buffer` changes (eng 3.2's second line of defence).

| Id | Region | Created | Host | Capacity |
|---|---|---|---|---|
| 1 | `io` | `prepare` | writes and reads | `max(in_bytes, io_bytes)` from `prepare`, rounded up to 16 |
| 2 | `pads` | `load` | writes | `seat_capacity × 16` |
| 3 | `report` | instantiation (a static) | reads | 64 bytes (5.3) |
| 4 | `frame` | `load` | reads | the sum of the frame sections' capacities (7.1) |
| 5 | `pres` | `load` | reads | 32-byte header plus `PRES_CAPACITY × 48` (7.4) |
| 6 | `snapshot` | `load`, if `prepare` asked for it | writes and reads | the largest snapshot this recipe can produce at its caps (10.4) |
| 7 | `review` | `load` in `review.wasm` only | reads | `review_bytes` from `prepare` (12.1) |

The arena itself (columns, tables, module blocks, the static geometry layer, the dynamic grid, scratch) isn't a region. The host never reads it directly; it reads state through the frame, queries, snapshots and hashes. That keeps the arena's internal layout free to change between engine builds (section 14).

**How the host uses `io`.** Before `load`, the host writes the binary recipe and the pack's `sim.bin` into `io`. After `load`, `io` holds whatever the host passes by pointer: query arguments and output, a tape and its trace output, the review config, and snapshot bytes when there's no snapshot window. `load` copies what it needs from the staged bytes into the arena, so `io` can be reused straight away.

### 3.2 The region table

`regions_ptr()` returns the address of a table that's valid from instantiation. Before `prepare` it lists only `report`; after `prepare`, `io` too; after `load`, every region.

```
RegionTable (32-byte header, then region_count entries of 12 bytes)
  0   abi_version   u32      // 1
  4   abi_minor     u16      // additive revisions of v1 (section 14)
  6   region_count  u16
  8   build_id      [u8; 16] // the engine build, compiled in (10.2)
  24  reserved      u64

RegionEntry
  0   id            u16      // the ids in 3.1
  2   flags         u16      // bit 0: the host may write it
  4   ptr           u32      // 16-byte aligned
  8   capacity      u32      // bytes
```

### 3.3 Memory cost

**Decided (Naib, 2026-12-25).** `io` is never freed. WebAssembly memory can't shrink, so the bytes staged before `load` stay allocated for the instance's life, and the B13 memory table counts them for each instance (`stage = recipe binary + sim.bin`, rounded up). world-packs.md section 3.4 says the pack buffer "can be reused or freed" after `load`; reused is right, freed doesn't return memory (section 16). The size of a typical recipe binary and pack `sim.bin` is **to measure**.

The `snapshot` window is optional so that it costs memory only where it's used. It's the same bytes as live-play.md 5.2's `rollback_snapshot` line, held inside the instance instead of in a host `ArrayBuffer`, which saves a copy on every confirmation: the client restores straight from the window (10.4). Outside a live session the host prepares without it and passes snapshots through `io`, or doesn't snapshot at all.

---

## 4. Exports

### 4.1 The list

**Decided** for the exports kernel-contracts.md 4.2 lists, with their names and parameters as written there. **Decided (Naib, 2026-12-25)** for the four marked new and for return values added to three that had none.

```rust
// sim.wasm and review.wasm
fn abi_version() -> u32                                    // 1
fn regions_ptr() -> u32                                    // new: the region table (3.2)
fn prepare(in_bytes: u32, io_bytes: u32, review_bytes: u32, flags: u32) -> u32
                                                           // new: creates io before load; returns io's ptr, or 0
fn load(bin_ptr: u32, len: u32, pack_ptr: u32, pack_len: u32, seed: u64) -> Status
fn seat_capacity() -> u32
fn pads_ptr() -> u32
fn seat_event(seat: u32, kind: u32, arg: u32) -> Status
fn step(n: u32) -> StepResult
fn frame_ptr() -> u32
fn snapshot_len() -> u32
fn snapshot_into(ptr: u32) -> Status                       // was no return value
fn restore_from(ptr: u32, len: u32) -> Status
fn hash64() -> u64
fn hash_groups(out_ptr: u32) -> Status                     // was no return value
fn hash256(out_ptr: u32) -> Status                         // new: BLAKE3-256 of the state (9.4)
fn query(kind: u32, args_ptr: u32, out_ptr: u32) -> Status
fn trace(tape_ptr: u32, len: u32, out_ptr: u32) -> Status
// review.wasm only
fn review_begin(cfg_ptr: u32) -> Status
fn review_poll(units: u32) -> ReviewStatus
fn review_out_ptr() -> u32
```

`Status`, `StepResult` and `ReviewStatus` are each a `u32` (section 5). `query` and `trace` already returned `u32`; here that `u32` is a `Status`.

### 4.2 Why four exports are added

- **`prepare`.** world-packs.md 3.4 has the host "write `sim.bin` into the instance's memory the same way it writes the recipe binary", but nothing in the listing gives the host a place to write before `load`. `prepare` is the only export allowed to grow memory, and only before `load`.
- **`regions_ptr`.** One table for every region keeps the export list from growing a `_ptr` function per region, and it carries the build id and `abi_minor`. `pads_ptr` and `frame_ptr` stay because the listing has them; they return the same pointers the table does.
- **`hash256`.** Tape v1's optional end carries `final_hash [u8; 32]` (kernel-contracts.md 4.4), live-play.md 6.4 has clients send their final state hash, and certificates use BLAKE3-256 at the end of a replay (build-plan.md 3.3). `hash64` can't supply any of them.
- **A `Status` from `snapshot_into` and `hash_groups`.** Both write through a pointer the host passes, so both can fail on a bad pointer or a window that's too small, and the host needs to know.

The presentation ring had `pres_events_ptr()` in eng 3.4 and lost it in the 2026-12-24 listing; it's reached through the region table now (region 5).

### 4.3 The instance's states

The `report` region's first byte (5.3) holds the instance state:

| Value | State | Reached by |
|---|---|---|
| 0 | `fresh` | instantiation; `prepare` |
| 1 | `loaded` | a successful `load` |
| 2 | `ended` | a step whose outcome ends the round (things-and-players.md 6.3) |
| 3 | `faulted` | a fault in `step` or `trace`; a `restore_from` that fails after it started writing (10.5) |
| 4 | `failed` | a failed `load` or `prepare` |

**Contract.** In `failed` the host discards the instance, since a failed `load` may have grown memory part way. In `faulted` every export except the read-only ones (`abi_version`, `regions_ptr`, `seat_capacity`, `pads_ptr`, `frame_ptr`, `review_out_ptr`) returns `Faulted`, and `hash64` returns 0; D12's host path (show the last drawn frame, load the last good version in a fresh instance, upload the tape) is unchanged. In `ended`, `step` and `seat_event` return `RoundOver`, and the rest work, so the host can still hash, snapshot, query and draw the final state.

### 4.4 What each export does

- **`abi_version()`** returns 1. A host that doesn't support the returned major refuses the instance.
- **`prepare(in_bytes, io_bytes, review_bytes, flags)`** creates `io` with capacity `max(in_bytes, io_bytes)` and, in `review.wasm`, reserves `review_bytes` for the review region; `sim.wasm` requires `review_bytes = 0`. `flags` bit 0 asks `load` to create the snapshot window; the other bits are reserved. It may be called once, in `fresh`. It returns `io`'s pointer, or 0 with the reason in `report` (`OutOfMemory`, `BadArg`, `NotFresh`).
- **`load(bin_ptr, len, pack_ptr, pack_len, seed)`** reads the binary recipe at `[bin_ptr, bin_ptr + len)` and the pack at `[pack_ptr, pack_ptr + pack_len)`, both inside `io`. `pack_len = 0` means no pack and `pack_ptr` is ignored. It checks the recipe header (section 13) and every f32 in both buffers, sizes and builds the arena, creates the other regions, creates named instances and start spawns (things-and-players.md 4.3) and evaluates every `becomes` condition once (rules.md 4.4). It doesn't fill any seat: seats join through `seat_event` before step 0 (kernel-contracts.md 4.3). Load errors are in 5.1.
- **`seat_capacity()`** returns the number of seats the recipe declares, 1 to `SEATS_MAX` = 8, or 0 before `load`.
- **`pads_ptr()`** returns the `pads` region: `seat_capacity` Pads of 16 bytes, seat 0 first (section 6). The host writes them before each `step` call.
- **`seat_event(seat, kind, arg)`** queues a join, leave or choice for the seat's next Input phase (6.2). It either queues the event, which then belongs on the tape, or rejects it with a status and changes nothing.
- **`step(n)`** runs up to `n` steps, `n` from 0 to 65,535, and returns a `StepResult` (5.2). Every step it runs reads the same `pads` bytes, so a host that needs different Pads per step calls `step(1)` per step; queued seat events apply to the first step only. It stops early after a step whose outcome changed any side's status, and on a fault. After the last step it ran, it writes the frame (section 7). `step(0)` runs nothing and writes the frame for the current state, which is how the host gets the first frame after `load`.
- **`frame_ptr()`** returns the `frame` region.
- **`snapshot_len()`** returns the byte length a `snapshot_into` would write now (header plus body, section 10), or 0 before `load`.
- **`snapshot_into(ptr)`** writes the snapshot at `ptr`, which must lie in `io` or the snapshot window with `snapshot_len()` bytes of room.
- **`restore_from(ptr, len)`** replaces the state with the snapshot at `[ptr, ptr + len)` (10.5), clears every queued seat event and leaves `pads` and `frame` as they were.
- **`hash64()`** returns the xxh3-64 state hash of the current state (9.3). Live-play compares it per confirmed step (live-play.md 4.4).
- **`hash_groups(out_ptr)`** writes one hash per state section (9.3).
- **`hash256(out_ptr)`** writes the 32-byte BLAKE3-256 state hash (9.4).
- **`query(kind, args_ptr, out_ptr)`** answers a read-only question about the current state (section 8).
- **`trace(tape_ptr, len, out_ptr)`** replays a Tape v1 from the loaded state and writes a hash for every step (11.6).
- **`review_begin`, `review_poll`, `review_out_ptr`** run a review in slices (section 12).

None of these allocates after `load`. The counting allocator (B12) checks that on the corpus.

---

## 5. Status, StepResult and faults

### 5.1 Status

**Contract** for the shape, **Decided (Naib, 2026-12-25)** for the code list. A `Status` is a `u32`: bits 0 to 15 are the code, bits 16 to 31 are a short detail (a seat, a record index), zero when unused. 0 is `Ok`. Fuller detail goes in the `report` region's three detail words (5.3). Codes are grouped by their high byte. A code, once assigned, is never renumbered or reused; new codes are added with an `abi_minor` bump (section 14).

| Code | Name | Raised by | Detail words (a, b, c) |
|---|---|---|---|
| `0x0000` | `Ok` | all | |
| `0x0001` | `BadPointer` | any export taking a pointer | the bad address, the length |
| `0x0002` | `BadArg` | `prepare`, `step` (`n` over 65,535), others | which argument |
| `0x0003` | `NotFresh` | `prepare`, `load` called twice | |
| `0x0004` | `NotLoaded` | every export that needs a loaded instance | |
| `0x0005` | `Faulted` | every mutating export in `faulted` | |
| `0x0006` | `RoundOver` | `step`, `seat_event` in `ended` | the end step |
| `0x0007` | `OutOfMemory` | `prepare`, `load` | bytes requested |
| `0x0101` | `RecipeBadMagic` | `load` | |
| `0x0102` | `RecipeAbiMismatch` | `load` | the recipe's ABI |
| `0x0103` | `RecipeFormat` | `load`: unknown format version | the version |
| `0x0104` | `RecipeInvalid` | `load`: a record fails decoding or a range check | record kind, index |
| `0x0105` | `NonFiniteInput` | `load`: a NaN, infinity or `-0.0` in the recipe | record kind, index |
| `0x0106` | `CapExceeded` | `load`: the arena at the recipe's caps exceeds the build's limit | bytes needed |
| `0x0107` | `ModeSpaceIncompatible` | `load` (kernel-contracts.md 2.6) | template index, mode id, space kind |
| `0x0108` | `NotReadyYet` | `load`: a registry entry outside this build's allowlist | registry kind, id |
| `0x0109` | `PackInvalid` | `load` (world-packs.md 3.4) | record kind, index |
| `0x010A` | `PackMissing` | `load` | |
| `0x010B` | `PackUnexpected` | `load` | |
| `0x010C` | `PackSpaceMissing` | `load` | space index |
| `0x0201` | `BadSeat` | `seat_event`: seat ≥ `seat_capacity` | |
| `0x0202` | `BadKind` | `seat_event`: kind not 1, 2 or 3 | |
| `0x0203` | `BadEventArg` | `seat_event`: a reserved controller, reason, verb or Control index (6.2) | |
| `0x0204` | `ControllerNotAllowed` | `seat_event`: join controller against the seat's `by` | |
| `0x0205` | `LateJoinRefused` | `seat_event`: join after step 0 without `lateJoin` | |
| `0x0206` | `AlreadyJoined` | `seat_event` | |
| `0x0207` | `NotJoined` | `seat_event`: leave on a seat that isn't joined | |
| `0x0208` | `SeatLeft` | `seat_event`: any event on a seat that has left | |
| `0x0209` | `JoinLeaveQueued` | `seat_event`: a second join or leave for the same Input phase | |
| `0x020A` | `ChoiceQueueFull` | `seat_event`: a fifth choice (ui-and-brand.md 2.5) | |
| `0x020B` | `NotPadSeat` | `seat_event`: a choice for a seat that won't be a joined `pad` seat once its queued join or leave applies | |
| `0x0301` | `NoRoom` | `snapshot_into`, `hash_groups`, `hash256`, `query`, `trace`: the output doesn't fit | bytes needed |
| `0x0302` | `SnapshotBadMagic` | `restore_from` | |
| `0x0303` | `SnapshotVersion` | `restore_from` | the version |
| `0x0304` | `SnapshotBuild` | `restore_from`: another engine build (10.2) | |
| `0x0305` | `SnapshotRecipe` | `restore_from`: another `sim_hash` or seed | |
| `0x0306` | `SnapshotCorrupt` | `restore_from`: a section fails its checks (10.5) | section id, record index |
| `0x0307` | `SnapshotHashMismatch` | `restore_from`: the restored state doesn't hash to the header's value | |
| `0x0401` | `BadQueryKind` | `query` | |
| `0x0402` | `BadQueryArgs` | `query`: out of range or non-finite | field offset |
| `0x0501` | `TapeBadMagic` | `trace` | |
| `0x0502` | `TapeVersion` | `trace` | the version |
| `0x0503` | `TapeHeader` | `trace`: `abi_version`, `seat_capacity` or seed doesn't match the instance | which field |
| `0x0504` | `TapeSimHash` | `trace` (kernel-contracts.md 4.4) | |
| `0x0505` | `TapeNotCanonical` | `trace`: a rule in 11.3 broken | seat, record index, rule number |
| `0x0506` | `TapeTruncated` | `trace` | |
| `0x0507` | `TapeTrailing` | `trace`: bytes after the end | |
| `0x0508` | `TraceNotFresh` | `trace`: the instance isn't at step 0 with nothing queued | |
| `0x0509` | `TapeFinalHash` | `trace`: the tape's `final_hash` differs from the replay's | |
| `0x050A` | `TapeOutcome` | `trace`: the tape's outcome differs from the replay's | first differing seat |
| `0x0601` | `ReviewConfig` | `review_begin` | field offset |
| `0x0602` | `ReviewPoolTooSmall` | `review_begin`: the config needs more than `review_bytes` | bytes needed |
| `0x0603` | `ReviewNotStarted` | `review_poll` | |
| `0x0604` | `ReviewBusy` | `review_begin` while one is running | |

`seat_event`'s rejections are exactly the cases where the event isn't on the tape. A choice that is well formed but invalid for the current state (an interaction that isn't open, a disabled option, a verb the interaction kind doesn't take) is accepted with `Ok`, recorded, and dropped at latch time, as ui-and-brand.md 2.5 says.

### 5.2 StepResult

**Contract.** `step(n)` returns a `u32`:

| Bits | Field | Meaning |
|---|---|---|
| 0 to 15 | `steps_run` | steps completed in this call, 0 to `n` |
| 16 to 23 | `stop` | 0 `Completed` (ran all `n`), 1 `Outcome` (the last step changed some side's status and the round goes on), 2 `Ended` (the last step ended the round), 3 `Fault` (the step after the last completed one faulted), 4 `Refused` (ran nothing; the reason is `report.last_status`) |
| 24 to 31 | reserved | zero |

A step that faults isn't counted in `steps_run`. After `Fault` the instance is `faulted`; after `Ended`, `ended`. `step(0)` returns `Completed` with `steps_run = 0`.

### 5.3 The report region

**Contract.** 64 bytes, rewritten by every export that returns a `Status`, `StepResult` or `ReviewStatus`.

| Offset | Field | Type | Meaning |
|---|---|---|---|
| 0 | `instance_state` | u8 | 4.3 |
| 1 | reserved | u8 | |
| 2 | reserved | u16 | |
| 4 | `last_status` | u32 | the `Status` of the last call, `Ok` included |
| 8 | `detail_a` | u32 | 5.1 |
| 12 | `detail_b` | u32 | |
| 16 | `detail_c` | u32 | |
| 20 | `step` | u32 | steps completed in the round so far |
| 24 | `fault_kind` | u16 | 5.4; 0 when there's no fault |
| 26 | `fault_phase` | u8 | 1 to 9, rules.md 4.1's numbering |
| 27 | reserved | u8 | |
| 28 | `fault_step` | u32 | the step that faulted |
| 32 | `fault_a` | u32 | 5.4 |
| 36 | `fault_b` | u32 | |
| 40 | `work_units` | u32 | block work units spent by the last step run (rules.md 9.1) |
| 44 | `fuel` | u32 | module fuel spent by the last step run, all modules |
| 48 | `outcome_sides` | u16 | bit i set: side i's status changed in the last step run |
| 50 | `dropped_choices` | u16 | choices dropped at latch time during this call |
| 52 | `ignored_pads` | u16 | Pads read as layout 0 because their layout didn't match (6.1), during this call |
| 54 | reserved | u16 | |
| 56 | `frame_seq` | u32 | the frame header's `seq` after this call (7.1) |
| 60 | reserved | u32 | |

### 5.4 Fault kinds

**Decided (Naib, 2026-12-25)** for the numbering; the kinds come from B1, rules.md 4.3 and 9.1, C2, C3 and this spec.

| Kind | Name | `fault_a`, `fault_b` |
|---|---|---|
| 1 | `BlockBudget` | work units used, budget |
| 2 | `FiringCap` | rule index of the 1,025th firing |
| 3 | `WaveDepth` | wave number |
| 4 | `ModuleFuel` | module index (rank order), fuel used |
| 5 | `ModuleScope` | module index, the API call id (C2) |
| 6 | `ModuleNeed` | module index, the API call id: a call outside its declared need, `sign` or `most` |
| 7 | `NonFinite` | state section id (9.2), record index (2.5) |
| 8 | `EntityCap` | template index |
| 9 | `QueueOverflow` | which queue (1 commands, 2 late module events, 3 contacts), its capacity |
| 10 | `GenerationExhausted` | slot |
| 11 | `RngExhausted` | stream index (9.2, section `rng`) |
| 12 | `Internal` | an engine check id: a bug, reported instead of trapping |

A trap is still a bug in the core and the host discards the instance (eng 3.5). The fault-injection harness (B1) forces kinds 1 to 11 at random steps and phases and checks that every target reports the same step, phase, kind and detail.

---

## 6. The Pad and seat events

### 6.1 Pad v1

A9 sets 16 bytes with these fields. **Decided (Naib, 2026-12-25):** this field order, which puts the two i32 fields on 4-byte boundaries so the host can write them through an `Int32Array` and the kernel reads them with aligned loads. A9 lists the same fields in a different order (section 16).

| Offset | Field | Type | Meaning |
|---|---|---|---|
| 0 | `layout` | u8 | Pad layout id (A9); 0 is "no input" |
| 1 | reserved | u8 | zero |
| 2 | `buttons` | u16 | one bit per button, assigned by the layout's registry entry |
| 4 | `axis0_x` | i8 | first axis pair, -127 to 127, +x right |
| 5 | `axis0_y` | i8 | +y up (or forward), matching y up (D11) |
| 6 | `axis1_x` | i8 | second axis pair; the look axis where a layout has one (kernel-contracts.md 5.3) |
| 7 | `axis1_y` | i8 | |
| 8 | `pointer_x` | i32 | first coordinate in the control's plane, in 1/256 of a world unit (kernel-contracts.md 1.5, 5.5) |
| 12 | `pointer_y` | i32 | second coordinate in that plane |

**Latching (Contract).** In the Input phase the kernel copies each seat's 16 bytes and normalises them into the seat's **latched Pad**, which is state:

- an axis value of -128 becomes -127, so both directions have the same range;
- buttons the layout doesn't assign are cleared, and the reserved byte is set to 0;
- pointer coordinates are clamped to ±1,048,576 (the 4,096-unit level bound in 1/256 units);
- a `layout` the seat's control scheme doesn't accept is latched as the all-zero Pad (layout 0) and counted in `report.ignored_pads`;
- a `cpu` seat, an empty seat and a seat that has left latch the all-zero Pad whatever the host wrote (kernel-contracts.md 4.1).

The tape keeps the bytes as the host wrote them (11.3), so a recorded -128 and -127 replay the same way.

**Controllers.** Decided (Naib, 2026-12-25, console-release.md section 6 item 4): each Pad layout's registry entry carries a gamepad binding for its axes and button bits, and each pointer scheme carries a stick cursor spec (ADR 003 as amended, ui-and-brand.md 2.9). A host driving the pointer with a stick writes `pointer_x`, `pointer_y` and the tap button exactly as a stage tap does, so this layout, latching and Tape v1 are unchanged.

### 6.2 Seat events

**Decided** for the three kinds and kernel-contracts.md 4.2 and 4.3's argument meanings, including `choice` (adopted 2026-12-25). **Contract** for the numbers.

| `kind` | Event | `arg` |
|---|---|---|
| 0 | reserved | rejected with `BadKind` |
| 1 | `join` | the controller: 0 `pad`, 1 `cpu`; anything else is `BadEventArg` |
| 2 | `leave` | the reason: 0 `quit`, 1 `disconnect`, 2 `timeout`; anything else is `BadEventArg` |
| 3 | `choice` | the packed choice below |

**The `choice` argument** (ui-and-brand.md 2.5, adopted):

| Bits | Field | Values |
|---|---|---|
| 24 to 31 | Control index | the Control's index in rank order among the recipe's `controls`; an index ≥ the number of Controls is `BadEventArg` |
| 16 to 23 | verb | 1 `select`, 2 `confirm`, 3 `pick`, 4 `use`, 5 `drop`, 6 `combine`; 0 and 7 to 255 are `BadEventArg` |
| 0 to 15 | value | an option index in rank order, a slot item index in put-in order, or a packed code (first symbol in the most significant of the lock's `length` nibbles) |

`seat_event` rejects only what is malformed on its face or impossible for the seat (the codes in 5.1). Everything else is queued in arrival order: per seat and Input phase, at most one join or leave, then up to `CHOICES_PER_STEP` = 4 choices. The Input phase latches seat by seat in seat order, each seat's join or leave first, then its choices one at a time against the state the previous one left, then its Pad (kernel-contracts.md 4.2, rules.md 4.1). Queued events are input, not state: they aren't in the snapshot or the hash, and `restore_from` clears them.

---

## 7. Frame data, the presentation ring and ghost poses

### 7.1 The frame region

The frame is what the host copies to the renderer instance (D10) and what the DOM overlays read (ui-and-brand.md 2.4). It's output only, never hashed and never in a snapshot.

**Contract.** The frame region has a fixed header, a table of section descriptors and the sections. Every section has a capacity fixed at `load` from the recipe's caps, and each frame writes a count no larger than it. That replaces the walkthrough's `Vec` fields in `FrameWidgets`: in `sim` each section is a fixed-capacity buffer in the arena (an `ArenaList<T>` with `push` returning `false` when full), and nothing in the frame path allocates.

A section can't overflow in a correct build, because each capacity is the exact upper bound its formula gives. If one ever would, the writer keeps the first `capacity` records in its normal order, sets bit 0 of the header's `flags`, and the step goes on. A debug build asserts instead. A frame overflow is never a fault, for the reason in 2.5.

**When it's written (Contract).** `step(n)` writes the frame once, after the last step it completed (not after a faulting step, so the host still holds the last good frame, as D12 needs). The draw records carry both the position at the start and at the end of that last step, so the renderer interpolates with its own alpha, as `render`'s `frame(&FrameData, alpha)` (monorepo.md) and eng 4.7 expect. B11's "built once per drawn frame" becomes "built once per `step` call"; the host calls `step` once per drawn frame, so the two agree in practice (section 16).

**The output pass for panels and stars.** Panel `when` conditions and end-card `stars` conditions are evaluated in the Frame phase of every step, not only the last one, so each panel's `opened` step is exact (ui-and-brand.md 2.4, proposed there). The pass reads state, writes only the frame region, charges no work units and can't fault. After `restore_from`, `opened` values carry on from whatever the frame region held; re-simulation corrects them for every step it runs, so the only effect of a rollback is on panels that were already open at the restored step. **Decided (Naib, 2026-12-25).**

```
FrameHeader (24 bytes, then section_count descriptors of 16 bytes)
  0   frame_version  u16     // 1
  2   header_len     u16     // 24 + 16 × section_count
  4   step           u32     // steps completed when the frame was written
  8   seq            u32     // incremented on every write; the host compares it to see a new frame
  12  flags          u32     // bit 0 a section was truncated; bit 1 a non-finite output was replaced by 0;
                             // bit 2 the round has ended; others zero
  16  section_count  u16
  18  reserved       u16
  20  reserved       u32

SectionDescriptor
  0   id             u16     // the ids below; a host skips ids it doesn't know
  2   version        u16     // 1 for every section here
  4   record_size    u16     // bytes per record
  6   reserved       u16
  8   offset         u32     // from the start of the frame region, 8-byte aligned
  12  capacity       u32     // records
  // the count for this frame is the u32 at `offset`; records start at offset + 8
```

Each section starts with an 8-byte count block (`count u32`, `reserved u32`) followed by `capacity` record slots. Records past `count` hold stale bytes and the host ignores them.

**Decided (Naib, 2026-12-25)** for the section list and the record layouts below.

| Id | Section | Record | Capacity |
|---|---|---|---|
| 1 | `draw` | `DrawItem`, 64 bytes | the entity cap |
| 2 | `rigs` | `RigView`, 48 bytes | `seat_capacity` |
| 3 | `hud` | `HudValue`, 16 bytes | Σ over HUD entries of (`seat_capacity` if the entry reads `viewer`, else 1) |
| 4 | `hud_items` | `HudItem`, 8 bytes | Σ over HUD entries bound to a Slots block of that block's largest capacity, times the same copies |
| 5 | `interactions` | `Interaction`, 24 bytes | number of Controls × `seat_capacity` |
| 6 | `options` | `OptionView`, 16 bytes | Σ over Controls of (its options, its palette entries, its bag's largest capacity, or for a graph-backed `choose` the most out-edges of any choice node in its graph) × `seat_capacity` |
| 7 | `panels` | `PanelView`, 12 bytes | number of panels × `seat_capacity` |
| 8 | `end` | `EndView`, 8 bytes | 1 |
| 9 | `end_seats` | `EndSeat`, 8 bytes | `seat_capacity` |

The frame region's size is the header plus each section's `8 + capacity × record_size`, rounded up to 8. At the pilot cap of 2,000 entities the `draw` section is 128,008 bytes; the rest depends on the recipe.

### 7.2 Frame records

```
DrawItem (64 bytes): one per live or pending instance, in spawn key order
  0   key            u32     // spawn key: the drawing key of B11
  4   template       u16     // template index
  6   flags          u16     // bit 0 snap (teleported or respawned this step: draw at `pos`, don't interpolate);
                             // bit 1 pending (spawned, not yet moved); bit 2 grounded; bit 3 sensor;
                             // bit 4 has a shape; bit 5 held in a container (slots-and-graphs.md 2.3: not drawn
                             // on the stage unless the look says how); others zero
  8   owner          u8      // seat, or none
  9   space          u8      // space index
  10  mode           u8      // ModeId (rust-engine-walkthrough.md 6)
  11  anim           u8      // the mode's look state, from the mode's registry list (idle, move, rise, fall, ...)
  12  machine_state  u16     // state index in the template's first States block by rank, or none
  14  reserved       u16
  16  pos            f32 × 3 // at the end of the last step
  28  prev           f32 × 3 // at the start of the last step
  40  half           f32 × 3 // collider half extents; the look's size is the renderer's
  52  facing         f32 × 3 // unit vector

RigView (48 bytes): one per seat, seat 0 first (kernel-contracts.md 5)
  0   seat_state     u8      // 0 empty, 1 joined, 2 left
  1   controller     u8      // 0 pad, 1 cpu
  2   camera         u8      // camera kind registry id
  3   class          u8      // 0 camera-fixed, 1 camera-relative
  4   target         u32     // spawn key of the rig's target, or none
  8   yaw            f32
  12  pitch          f32
  16  pivot          f32 × 3 // derived (kernel-contracts.md 5.4)
  28  view_a         f32     // 2D: canonical viewport half width (10 units); 3D: vertical field of view
  32  view_b         f32     // 2D: half height (5.625 units); 3D: 16:9 aspect
  36  space          u8
  37  reserved       u8 × 3
  40  hero           u32     // spawn key of the seat's hero, or none
  44  reserved       u32

HudValue (16 bytes): one per HUD entry (and seat, for entries that read `viewer`), in rank order
  0   entry          u16     // HUD entry index in rank order
  2   seat           u8      // the viewer seat, or none for an entry that doesn't read `viewer`
  3   kind           u8      // 0 number, 1 slot contents, 2 graph node
  4   flags          u32     // bit 0: `b` holds a max
  8   a              u32     // number: f32 bits of the value; slot: first index into `hud_items`; node: node index
                             // in rank order, or none when the owner has no current node
  12  b              u32     // number: f32 bits of the max; slot: item count; node: zero

HudItem (8 bytes): one per held item of a HUD entry bound to a Slots block, in put-in order (slots-and-graphs.md 8.3)
  0   key            u32     // the item's spawn key
  4   template       u16     // template index, for the host to pick the item's look
  6   reserved       u16

Interaction (24 bytes): one per open interaction per seat, seat order then Control index
  0   seat           u8
  1   control        u8      // Control index in rank order
  2   kind           u8      // 1 choose, 2 palette, 3 code, 4 bag
  3   flags          u8      // bit 0 holds (ui-and-brand.md 2.6); bit 1 graph-backed `choose` (slots-and-graphs.md 5.3)
  4   opened         u32     // step
  8   selected       u16     // palette entry index or bag item index, or none
  10  option_count   u16
  12  option_first   u32     // index of the first OptionView in `options`
  16  focus_default  u16     // the `option` value (OptionView offset 0) that takes focus when the overlay opens;
                             // none means the first enabled option; always none for `code`
  18  focus_order    u8      // this interaction's place in the seat's navigation order, 0 first; unique per seat
  19  placement      u8      // placement hint: 0 auto, 1 at `anchor`, 2 top, 3 bottom, 4 centre, 5 start side, 6 end side
  20  anchor         u32     // placement 1: spawn key of the thing the overlay sits against; otherwise none

OptionView (16 bytes)
  0   option         u16     // option or entry index in rank order; for a graph-backed choose, the out-edge index
                             // among the current node's out-edges in rank order; for a bag, the item index in put-in order
  2   flags          u8      // bit 0 enabled
  3   reserved       u8
  4   text_id        u32     // id in the version's string table (an edge's option text for a graph-backed choose), or none
  8   item           u32     // bag: the item's spawn key; otherwise none
  12  template       u16     // bag: the item's template index; otherwise none
  14  reserved       u16

PanelView (12 bytes): panels whose `when` holds, seat order then rank order
  0   seat           u8
  1   panel          u8      // panel index in rank order
  2   reserved       u16
  4   opened         u32     // first step of the current run of steps in which `when` held
  8   text_id        u32     // a panel bound to a graph: the text id of the viewer's owner's current node
                             // (slots-and-graphs.md 5.3); otherwise none

EndView (8 bytes): count 0 until the round ends
  0   step           u32     // the step the round ended
  4   reserved       u32

EndSeat (8 bytes): seat order
  0   result         u8      // 0 playing, 1 won, 2 lost, 3 draw, 4 left
  1   place          u8      // 1-based, or none
  2   side           u8      // side index
  3   stars          u8      // the first `stars` row whose condition holds for this seat's side, or none
  4   reserved       u32
```

**Slot and graph widgets** (slots-and-graphs.md 8.3): a HUD entry bound to a container writes a `HudValue` of kind 1 and one `HudItem` per held item in put-in order; a HUD entry bound to a node writes kind 2 with the node index; a graph-backed `choose` writes an `Interaction` with flag bit 1 while the owner's current node is a choice node, and one `OptionView` per out-edge of that node in rank order, with the edge's text id and whether it's enabled; a panel bound to a graph writes the current node's text id in its `PanelView`, and is listed while that owner has a current node with text. Held items keep their `DrawItem`, with flag bit 5 set, so a look can draw them on their holder.

**Focus and placement.** Decided (Naib, 2026-12-25, console-release.md section 6 item 5): each interaction carries a default focus, a focus order and a placement hint. **Contract:** the four fields and their values above. They complete the widget data, so the DOM overlays become one renderer of the layout and a native renderer can follow the same data. They come from the View's overlay entry (ui-and-brand.md 2.3), which is look projection, so they change `lookHash` only and never touch state. `focus_default` resolves the entry's `focus` option id to the index space `OptionView.option` uses, or none when the entry names none or the named option is disabled this frame. `focus_order` ranks the seat's open interactions by the entry's `order`, then by Control index. `placement` 1 is written only while the View's `at` selector resolves to one live instance, whose spawn key goes in `anchor`; when it resolves to none, the record falls back to the entry's fallback hint (0 when it has none). The section version stays 1, since the layout freezes with the rest of section 7 in Phase 0 and nothing has been built against the 16-byte record. The navigation actions that move between interactions and options (`move`, `confirm`, `back`) are host input and never reach the frame or the tape (ui-and-brand.md 2.7).

Two things differ from ui-and-brand.md 2.4's sketch, and section 16 lists them: a HUD number is an f32, not an i32, because stats with `perSecond` and timers are fractional and this spec stores them as f32; and the end card's `stars` is per seat, because ui-and-brand.md defines it per viewer's side. The code lock has no option records: its symbols, alphabet and length are Control data the host already has from the recipe, and only `opened` and the open state change during play.

### 7.3 Reading the frame

The host reads `seq` before and after copying; if they differ, it copies again. In practice the host calls `step` and copies on the same thread, so this only guards against a mistake. A host that knows only frame version 1 rejects any `frame_version` it doesn't know, and ignores section ids it doesn't know (section 14).

### 7.4 The presentation ring

The ring carries every event the host may want for sounds, particles, `say` bubbles, haptics and the live region (eng 4.5, live-play.md 5.5). It's lossy, not hashed and not in snapshots.

**Decided (Naib, 2026-12-25):** `PRES_CAPACITY` = 1,024 records (4 steps × 256), 48 KiB plus the header, the size eng 4.5 gives. At most 256 records are written per step; the rest of that step's records are dropped and counted, which never affects the simulation.

```
PresHeader (32 bytes)
  0   write_count    u64     // records ever written; record i is at slot i mod capacity
  8   capacity       u32
  12  record_size    u16     // 48
  14  version        u16     // 1
  16  step_cap       u32     // 256
  20  dropped        u32     // records dropped by the per-step cap, ever
  24  reserved       u64

PresRecord (48 bytes)
  0   key            u64     // event key, below
  8   step           u32
  12  kind           u16     // event kind registry id, or a custom event index with bit 15 set
  14  source_kind    u8      // 0 kernel, 1 rule action, 2 module
  15  flags          u8      // bit 0 outcome event (live-play.md 5.5 item 6)
  16  source         u32     // kernel: a kernel source id; rule: rule index << 16 | action index; module: module index
  20  self           u32     // spawn key, or none for the game
  24  other          u32     // spawn key, or none
  28  instigator     u8      // seat, or none
  29  reserved       u8 × 3
  32  args           u32 × 4 // per kind; `say`: text id, var count, then up to two vars (f32 bits, or a spawn key for a name)
```

The host keeps its own read counter. If `write_count - read > capacity`, it lost records, and it can tell how many. During rollback it steps one step at a time and drains after each (live-play.md 5.5 item 3).

**The event key (Contract).** `key = XXH3-64` of the tag `wishbox/event-key/1` (9.1) followed by `step u32 ‖ kind u16 ‖ source_kind u8 ‖ 0 u8 ‖ source u32 ‖ self u32 ‖ other u32`, all little-endian. live-play.md 5.5 builds it from the rule id and the action id; the simulation holds compiled indices, not ids, and within one version an index names the same element on every pass, so the key is the same on every re-simulation (section 16 lists the wording change).

### 7.5 Ghost poses

live-play.md section 7 leaves the 32-byte ghost pose to "A9 with the presentation ring". It never crosses the wasm boundary: the review worker builds it from the `DrawItem` of the ghost seat's hero after each step and writes it into the `ghost_track` ring buffer. **Decided (Naib, 2026-12-25).**

```
GhostPose (32 bytes)
  0   step           u32
  4   template       u16
  6   anim           u8
  7   flags          u8      // DrawItem flags bits 0 to 2, and bit 7 set when the hero doesn't exist this step
  8   pos            f32 × 3
  20  facing         f32 × 3
```

---

## 8. Queries

### 8.1 How a query works

**Contract.** `query(kind, args_ptr, out_ptr)` reads the arguments at `args_ptr` and writes its answer at `out_ptr`, both inside `io`; the output needs up to `QUERY_OUT_MAX` = 16 KiB of room (**Decided (Naib, 2026-12-25)**), and the query returns `NoRoom` before doing any work if there's less. A query reads state and writes nothing else: no state, no RNG draw, no work units, no frame. It works in `loaded` and `ended`. Spatial queries see positions as the last Movement phase left them. A query kind is a frozen id with a frozen argument and output layout; a new layout is a new kind (section 14).

Every output starts with the same 16-byte header:

```
QueryOutHeader
  0   kind           u16
  2   version        u16     // 1
  4   count          u32     // records written
  8   total          u32     // records that matched, before truncation to the kind's maximum
  12  flags          u32     // bit 0 a non-finite output was replaced by 0
```

Records follow at offset 16. **Decided (Naib, 2026-12-25)** for the kinds and layouts below; build-plan.md 3.4 and SIM-7 name the six.

### 8.2 The kinds

**1, `hit`: what's under a tap.** The host turns the tap into a world point (2D, through the framing) or a ray from the render camera (3D) first, as kernel-contracts.md 5.5 does for the pointer.

```
HitArgs (40 bytes)
  0   space          u8
  1   form           u8      // 0 point, 1 ray
  2   filter         u8      // bit 0 include sensors; bit 1 include bodies with no shape (by position and radius)
  3   reserved       u8
  4   origin         f32 × 3 // the point, or the ray's origin
  16  dir            f32 × 3 // ray only, unit length; zero for a point
  28  radius         f32     // pick radius around the point or along the ray
  32  max_dist       f32     // ray only
  36  reserved       u32

HitRecord (24 bytes), at most 32, sorted by distance, then spawn key
  0   key            u32
  4   template       u16
  6   mode           u8
  7   flags          u8      // bit 0 sensor; bit 1 pending
  8   distance       f32
  12  point          f32 × 3
```

**2, `bounds`: a box for the camera.**

```
BoundsArgs (8 bytes)
  0   target         u8      // 1 instance, 2 template, 3 space, 4 seat's hero, 5 every instance in a space
  1   space          u8      // for 3 and 5
  2   reserved       u16
  4   index          u32     // spawn key, template index or seat

BoundsRecord (32 bytes), one
  0   count          u32     // instances inside; 0 gives an empty box
  4   reserved       u32
  8   min            f32 × 3
  20  max            f32 × 3
```

**3, `region`: where an op lands.** The host gets an op's touched paths from `schema.wasm`'s `apply` and maps them to compiled targets with the recipe index (`index()`, monorepo.md), then asks `sim` for the box and the instances to outline.

```
RegionArgs: a u32 count, then that many 12-byte targets, at most 64
  0   kind           u8      // 1 instance, 2 template, 3 spawner, 4 anchor, 5 space element (wall, cell, scenery), 6 stat owner
  1   space          u8
  2   reserved       u16
  4   index          u32     // spawn key, template index, spawner index, anchor index, resolved element index, or owner key
  8   sub            u32     // anchor point index, or none for all

Output: one BoundsRecord over every target, then up to 256 u32 spawn keys to outline (count and total in the header)
```

**4, `motion`: the motion preview.** It dispatches to the template's physics mode registry entry, so a new mode brings its own preview without a new kind (production-plan.md 4.1). It moves a scratch body with the template's stats at their start values, or an existing instance's current values, for `samples` steps, and never touches state. kernel-contracts.md 1.6 reads the jump apex and longest gap from it.

```
MotionArgs (32 bytes)
  0   template       u16
  2   space          u8
  3   variant        u8      // mode-defined: plat2d 0 tap, 1 held jump; vehicle 0 left, 1 right; ballistic the aim stop index
  4   env            u8      // 0 empty space, 1 against the space's static layer
  5   reserved       u8 × 3
  8   instance       u32     // spawn key to take stats from, or none for the template's start values
  12  from           f32 × 3
  24  heading        f32     // yaw
  28  samples        u16     // at most 240
  30  stride         u16     // steps between samples, at least 1

MotionRecord (40 bytes), one, then `count` samples of f32 × 3 (positions)
  0   mode           u8
  1   variant        u8
  2   reserved       u16
  4   reserved       u32
  8   scalars        f32 × 8 // by mode: plat2d [apex height, longest gap on flat ground, time to apex, airtime];
                             // vehicle [turn radius, top speed, stopping distance]; ballistic [range, apex, flight time];
                             // unused entries zero
```

**5, `summary`: the semantic summary for screen readers** (G5). The host builds the ordered description from it, naming each entry from its template's text id and its instance name parts.

```
SummaryArgs (8 bytes)
  0   seat           u8
  1   scope          u8      // 0 the seat's canonical viewport, 1 the seat's whole space
  2   max            u16     // at most 256
  4   reserved       u32

SummaryRecord (32 bytes), sorted by distance from the seat's hero, then spawn key
  0   key            u32
  4   template       u16
  6   source         u16     // instance name source index (things-and-players.md 2.2)
  8   seq            u32     // instance name sequence number
  12  owner          u8
  13  flags          u8      // bit 0 inside the canonical viewport; bit 1 a seat's hero; bit 2 pending
  14  reserved       u16
  16  pos            f32 × 3
  28  distance       f32
```

**6, `ray`: where to place in 3D** (kernel-contracts.md 5.5).

```
RayArgs (32 bytes)
  0   space          u8
  1   filter         u8      // 0 static geometry only, 1 static geometry and solid bodies
  2   reserved       u16
  4   origin         f32 × 3
  16  dir            f32 × 3 // unit length
  28  max_dist       f32

RayRecord (40 bytes), one
  0   hit            u8      // 0 none, 1 static geometry, 2 a body
  1   reserved       u8 × 3
  4   key            u32     // the body's spawn key, or none
  8   element        u32     // the static element index, or none
  12  distance       f32
  16  point          f32 × 3
  28  normal         f32 × 3
```

---

## 9. The state stream and its hashes

### 9.1 Domain tags

**Decided (Naib, 2026-12-25)**, as one rule for every `wishbox/...` tag. build-plan.md 3.3 and world-packs.md 3.2 name tags but don't say how a tag is applied, so this rule should cover them too (section 16):

```
H(tag, m) = HASH( u8 len(tag) ‖ utf8(tag) ‖ m )
```

`HASH` is BLAKE3-256 or XXH3-64 with seed 0, as each use says. The length byte makes every prefix unambiguous, and the same rule works for both algorithms and in both Rust and TypeScript without keyed modes. Tags used by this spec:

| Tag | Algorithm | Over |
|---|---|---|
| `wishbox/state/1` | XXH3-64 for `hash64`, BLAKE3-256 for `hash256` | the state stream (9.3, 9.4) |
| `wishbox/tape/1` | BLAKE3-256 | a whole Tape v1 (kernel-contracts.md 4.4) |
| `wishbox/snapshot/1` | BLAKE3-256 | a whole snapshot, for live-play.md 4.6's transfer check |
| `wishbox/event-key/1` | XXH3-64 | the event key tuple (7.4) |

### 9.2 The sections

**Contract** for the framing, the rule that the stream is exactly the snapshot body, and the inclusion rules. **Decided (Naib, 2026-12-25)** for the section list and their contents.

The state stream is a sequence of **sections** in ascending id order. Each is an 8-byte header (`id u16`, `version u16`, `len u32`) followed by `len` bytes of fixed-size little-endian records, zero-padded so `len` is a multiple of 8. Every float is the f32 that `store` wrote, so there's no canonicalisation step (2.5).

The same bytes are the snapshot body (10.3), so a state is in the snapshot exactly when it's in the hash. That makes "restore, then hash, equals the straight run" (B4) true by construction once restore is correct, and gives every section a test from both sides.

**What's in it.** Everything that one step reads from the step before, and nothing else.

| Id | Section | Contents, in order |
|---|---|---|
| 1 | `core` | `step u32`, `seat_capacity u8`, `round u8` (1 playing, 2 ended), reserved `u16`, `seed u64`, `high_water u32`, `next_spawn_key u32`, `end_step u32` (none while playing), `free_count u32`, then the free list as `u32` slots in FIFO order, head first |
| 2 | `instances` | `high_water` records of 24 bytes: `generation u32`, `flags u16` (bit 0 alive, bit 1 pending), `template u16`, `spawn_key u32`, `owner u8`, `space u8`, `mode u8`, reserved `u8`, `source u16`, `source_kind u8`, reserved `u8`, `seq u32`. A free slot is all zero except `generation` |
| 3 | `transform` | `high_water` records of 36 bytes: `pos`, `half` and `facing`, each `f32 × 3`. Zero for a free slot |
| 4 | `motion` | `high_water` records of 24 bytes: `vel f32 × 3`, `flags u16` (grounded and the mode's contact flags), `support_kind u8` (0 none, 1 ground, 2 static element, 3 body), reserved `u8`, `support u32`, reserved `u32`; then a `u32` count and the movement intent records (velocity channels and overrides with their expiry steps, B8), 24 bytes each, sorted by slot then channel id |
| 5 | `commands` | a `u32` count, then queued commands for the next Movement phase in queue order, 32 bytes each: movement commands (C2), `set-mode`, `transfer`, and pushes queued on other modes' bodies (kernel-contracts.md 2.4) |
| 6 | `contacts` | a `u32` count, then the pairs that were in contact at the end of the step, 16 bytes each (`a u32`, `b u32` or none, `element u32` or none, `kind u8`, reserved `u8 × 3`), sorted by `(min key, max key, kind)`; this is what makes `touch` fire once per contact (rules.md 4.2) |
| 7 | `modes` | for each mode id in ascending order that has internal state: `mode u8`, reserved `u8 × 3`, `len u32`, then that mode's `hash_into` bytes (B8), such as `rigid`'s support ids and `rope`'s anchors and lengths |
| 8 | `stats` | a `u32` count, then every allocated stat row, 16 bytes each (`stat u16`, `owner_kind u8`, reserved `u8`, `owner u32`, `value f32`, reserved `u32`), sorted by stat index, owner kind (game, team, player, instance) and owner index |
| 9 | `machines` | a `u32` count, then each States block's state per owner, 16 bytes each (`block u16`, `owner_kind u8`, reserved `u8`, `owner u32`, `state u16`, reserved `u16`, `entered u32`), sorted by block index then owner |
| 10 | `schedules` | a `u32` count, then schedule cursors, spawner counters and ordinals, `every` timers, beat clocks and turn counters, 24 bytes each, sorted by record kind, index and owner |
| 11 | `slots` | a `u32` block count, then for each Slots block in rank order: a 16-byte block header (`block u16`, `owner_kind u8` (0 game, 1 team, 2 player, 3 instance), reserved `u8`, `cells u16`, reserved `u16`, `row_count u32`, `free_count u32`); for an instance container, the free list of rows as `free_count` `u32` row indices, head first, zero-padded to 8 bytes; then `row_count` row records of `16 + cells × 8` bytes: `owner u32` (none for the game, team rank, seat, or the owner's arena slot), `row u32` (the row index), `len u16`, reserved `u16`, reserved `u32`, then `cells` item handles (`slot u32`, `generation u32`) in put-in order, unused cells zero. Rows are in owner order: the game; teams by rank; seats by seat number, every reserved seat included; instance rows in their owner's arena slot order. Put-in order is the array order, so no sequence number is stored. The held flag is derived and left out (slots-and-graphs.md 8.2) |
| 12 | `graphs` | a `u32` graph count, then for each graph in rank order: a 16-byte header (`graph u16`, `owner_kind u8` as in 11, `flags u8` (bit 0 unlock-only), `row_count u32`, `free_count u32`, reserved `u32`); for an instance graph, the free list of rows as in 11; then `row_count` records of 24 bytes: `owner u32` (as in 11), `node u8` (current node index in rank order, or none in an unlock-only graph), reserved `u8 × 3`, `entered u32` (the step the owner entered `node`, zero when none), reserved `u32`, `unlocked u64` (bit i is node index i). Rows in the owner order of 11 (slots-and-graphs.md 4.4, 8.2) |
| 13 | `controls` | per Control and seat, 8 bytes: `control u8`, `seat u8`, `selected u16` (none when empty), `selected_key u32` (a bag item's spawn key, or none) |
| 14 | `becomes` | the previous value of every `becomes` condition (rules.md 4.4), 8 bytes each: `rule u16`, `value u8`, reserved `u8`, `member u32` (spawn key, seat, or none for `game`), sorted by rule then member |
| 15 | `seats` | `seat_capacity` records of 32 bytes: `state u8` (0 empty, 1 joined, 2 left), `controller u8`, `result u8`, `place u8`, `leave_reason u8`, `flags u8` (bit 0 the seat's rig is stored), reserved `u16`, `join_step u32`, `leave_step u32` (none), latched Pad `[u8; 16]`; then, for each seat whose rig is stored, 16 bytes: `seat u8`, reserved `u8 × 3`, `yaw f32`, `pitch f32`, reserved `u32`. A camera-fixed seat adds no rig bytes (kernel-contracts.md 5.6) |
| 16 | `outcome` | per side, 8 bytes: `side u8`, `status u8` (0 playing, 1 won, 2 lost, 3 out), `place u8`, reserved `u8`, `decided_step u32` |
| 17 | `rng` | a `u32` count, then the counter of every fixed stream as `u32`, in stream-table order (compiled at load from the purpose tag and owner rank, A2); then `high_water` `u32` counters for per-instance streams, zero for a free slot |
| 18 | `modules` | for each module entry in rank order: `module u16`, reserved `u16`, `block_len u32`, `owners u32`, then per attached owner (the game, or instances in slot order) its slot as `u32` and its state block of `block_len` bytes, laid out by the compiler (C1) |
| 19 | `events` | a `u32` count, then the late module deliveries waiting for the next step's module pass (rules.md 4.3, modules-and-blocks.md 4.2), 32 bytes each: `kind u16`, `module u16`, `self u32`, `other u32`, `instigator u8`, reserved `u8 × 3`, `payload u32 × 4`, in delivery order |

**What's not in it**, with the reason:

| Left out | Why |
|---|---|
| `prev` positions | copied from `pos` at the start of every step, so no step reads last step's value; they're in the frame for interpolation |
| the static geometry layer | immutable after load (kernel-contracts.md 2.2); covered by `simHash` and `PackSimHash` |
| the dynamic grid | derived, rebuilt on restore (B4) |
| per-step counters: work units, module fuel, firing count, wave count, transitions per machine this step | reset at the start of every step |
| tombstones | freed at the end of the step they were made in (rules.md 5), so none exists between steps |
| the `pads` region and queued seat events | input for the next step; the latched Pad is in `seats` |
| the frame region, panel `opened` steps, the presentation ring | output only |
| framing and look | not simulation (kernel-contracts.md 5.2) |
| review state and its snapshot pool | not the game's state |

So eng-doc section 2.4's "pending next-step events" queue is gone: rules.md 4.3 delivers events in waves inside the step, and the only events that cross a step boundary are late module deliveries, in section 19. eng 2.4 also hashed only live slots, which B4 replaced with every slot to the high-water mark.

**Why the sections are split this way.** Each is a group `hash_groups` reports (9.3), so a divergence names what differed: an instance table, a position, a stat, a seat. The split follows the owners of the data, so a section changes when its owner's spec changes and no other section does.

**Sections 11 and 12** carry the per-owner rows of slots-and-graphs.md sections 2.5, 4.4 and 8.2. Nothing in either reads an id: blocks, graphs and nodes are by rank, owners by seat number, team rank and arena slot, so renames leave `hash64()` unchanged (slots-and-graphs.md test cases S14 and R11).

### 9.3 `hash64` and `hash_groups`

**Contract.**

```
g_i     = XXH3-64( header_i ‖ bytes_i )                       // section i, its 8-byte header included
hash64  = H_xxh3("wishbox/state/1", u16 count ‖ for each section: id u16 ‖ g_i u64)
```

`hash_groups(out_ptr)` writes a `u32` count, a reserved `u32`, then for each section in id order 16 bytes: `id u16`, `version u16`, reserved `u32`, `g_i u64`. `hash64` is computed from the same `g_i`, so a client that hashes every step for the first 600 steps (live-play.md 4.4, build-plan.md 6.7) gets the group hashes in the same pass, and can keep them for the step it sent if the `Session` asks which group differed.

The hash is computed on demand from the arena; nothing maintains it incrementally. Its cost per step at the entity cap on tier 3 is **to measure**, in SIM-2's benches.

### 9.4 `hash256`

**Contract.** `hash256 = H_blake3("wishbox/state/1", body)`, where `body` is the whole state stream, every section header and byte included, exactly as `snapshot_into` writes it after its header. It's the hash a certificate replay ends with (build-plan.md 3.3), the tape's `final_hash`, and the final hash live clients exchange (live-play.md 6.4). `hash256(out_ptr)` writes the 32 bytes at `out_ptr`.

---

## 10. Snapshots

### 10.1 The format

**Contract.** A snapshot is a 96-byte header and the state stream of 9.2 as its body.

| Offset | Field | Type | Meaning |
|---|---|---|---|
| 0 | `magic` | `[u8; 4]` | `WBSN` |
| 4 | `snapshot_version` | u16 | 1: the container format in this table |
| 6 | `header_len` | u16 | 96 |
| 8 | `abi_version` | u32 | 1 |
| 12 | `flags` | u32 | zero |
| 16 | `build_id` | `[u8; 16]` | the engine build that wrote it (10.2) |
| 32 | `sim_hash` | `[u8; 32]` | the loaded recipe's `simHash` (section 13) |
| 64 | `seed` | u64 | |
| 72 | `step` | u32 | the same value as the `core` section's |
| 76 | `section_count` | u16 | |
| 78 | reserved | u16 | |
| 80 | `body_len` | u32 | |
| 84 | reserved | u32 | |
| 88 | `state_hash64` | u64 | `hash64` of this state |

### 10.2 Versioning

**Contract.** A snapshot restores only into the engine build that wrote it, the recipe it was taken from and the seed it ran with. `build_id` is 16 bytes compiled into the engine from its release's source tree hash, the same for every target of one build, and reported in the region table. Snapshots are short-lived (rollback, resync, checkpoints, the scrub store) and a live session runs exactly one build on every client and in the object (live-play.md 6.2), so portability across builds isn't needed, and refusing it means a section's layout can change in any build without a migration.

`snapshot_version` versions the container: the header and the section framing. Each section's `version` (9.2) versions its records. A build that changes a section's records bumps that section's version, and its golden hashes are re-recorded in the same change, as golden traces already require.

### 10.3 Size

`snapshot_len()` is 96 + `body_len` for the current state. The body grows with `high_water` and the number of rows, so a snapshot early in a round is smaller than one at the caps. A live transfer compresses it before chunking (live-play.md 4.6); compression is the host's.

### 10.4 The snapshot window

**Decided (Naib, 2026-12-25).** If `prepare` set flag bit 0, `load` creates the snapshot window, sized to the largest snapshot the recipe can produce: every section at its capacity, with `high_water` at the entity cap. `snapshot_into(window)` and `restore_from(window, len)` then move the state without any copy through JavaScript. A live client keeps its one confirmed snapshot there (live-play.md 5.2) and copies it out only to send or store it. A received resync snapshot is written into the window and restored from it.

### 10.5 Restore

**Contract.** `restore_from(ptr, len)` runs in two passes:

1. **Validate, writing nothing.** The header: magic, `snapshot_version`, `header_len`, `abi_version`, `build_id`, `sim_hash` and `seed` against the instance, `body_len + 96 = len`. Every section: ids ascending, each id known and its version equal to this build's, each `len` a multiple of 8 and within the section's capacity, every reserved byte zero, every f32 finite and not `-0.0`, every enum in range, every index and key in range (slots below the cap, templates below the template count, seats below `seat_capacity`), the free list consistent with the alive flags, and `high_water` at most the cap. A failure returns its status and leaves the instance unchanged.
2. **Copy and rebuild.** Copy every section into the arena, rebuild the derived structures (the dynamic grid, each mode's body lists, selector indices), clear the seat event queues, recompute `hash64` and compare it with `state_hash64`. A mismatch here means a bug in restore, so the instance becomes `faulted` and the status is `SnapshotHashMismatch`.

A snapshot taken at step k and restored gives the same `hash64` and `hash256` as the straight run at step k, and the same hashes at every later step (B4, kernel-contracts.md 2.9, 3.5 and 4.7).

---

## 11. Tape v1

### 11.1 Encoding

**Decided** for the fields (kernel-contracts.md 4.4, with `choice` and non-decreasing event steps adopted 2026-12-25). **Contract** for the byte encoding. Tape v1 is packed: no alignment, no padding, every integer little-endian.

```
TapeHeader (55 bytes)
  0   magic          [u8; 4]   // "WBTP"
  4   tape_version   u16       // 1
  6   abi_version    u32       // 1
  10  sim_hash       [u8; 32]
  42  seed           u64
  50  seat_capacity  u8        // 1 to 8
  51  steps          u32       // the tape covers steps 0 to steps - 1

then seat_capacity SeatStreams, seat 0 first:
  event_count        u32
  events             event_count × 9 bytes:  step u32, kind u8, arg u32
  pad_count          u32
  pads               pad_count × 20 bytes:   step u32, pad [u8; 16]

then the end:
  end_flags          u8        // bit 0 final_hash present; bit 1 outcome present; others zero
  final_hash         [u8; 32]  // if bit 0: hash256 after the last step
  outcome            seat_capacity × 8 bytes, if bit 1, seat order:
                       result u8 (1 won, 2 lost, 3 draw, 4 left), place u8 (1-based, or none),
                       side u8, reserved u8, step u32 (the step the seat's result was decided)
```

`kind` and `arg` use the numbers of 6.2. A tape whose round didn't end has no outcome. `tape_hash` is `H_blake3("wishbox/tape/1", the whole tape)`.

### 11.2 Re-stamping

A re-stamped tape (kernel-contracts.md 4.4, modules-and-blocks.md 6.2) has the ablated recipe's `sim_hash`, `end_flags` = 0 with no end fields after it, and every seat stream byte-identical.

### 11.3 Canonical form

**Contract.** A tape has one byte form, so equal input histories give equal `tape_hash` values. Encoders write it and decoders reject anything else (`TapeNotCanonical`, with the seat, the record and the rule number):

1. `magic`, `tape_version` and `abi_version` are known; `seat_capacity` is 1 to 8.
2. Every event and Pad record has `step < steps`.
3. Within a seat, event steps are non-decreasing. Records sharing a step are at most one join or leave, which comes first, then at most four choices in latch order.
4. Each event's `kind` is 1, 2 or 3 and its `arg` is well formed by 6.2 (a join's controller 0 or 1, a leave's reason 0 to 2, a choice's verb 1 to 6). Whether a choice's Control index exists is checked against the recipe when `trace` replays it, with the same `BadEventArg` the live `seat_event` gives.
5. A seat's first event, if it has any, is a join, and there's at most one join and at most one leave per seat, since a seat that left can't join again in the round (kernel-contracts.md 4.3).
6. Pad record steps are strictly ascending, and each record's 16 bytes differ from the Pad in effect before it (the all-zero Pad before the first record). A repeated Pad is never written, which is what the `Session`'s "last confirmed Pad repeated" (live-play.md 4.3) produces.
7. A Pad record's step lies inside its seat's **Pad window**: at or after a join whose controller is `pad`, and before that seat's leave step, if any. Pads outside it are never read (6.1), so a canonical tape doesn't carry them.
8. `end_flags` bits other than 0 and 1 are zero, every reserved byte is zero, and no byte follows the end.

Pad bytes are kept as the host wrote them, without the latch normalisation of 6.1.

### 11.4 Versions

**Contract.** `tape_version` changes when any byte of this layout changes, and every decoder keeps every version it ever shipped, because tapes are stored for good: ghost runs, certificates, golden traces and Lumen's evidence. `abi_version` in the header names the engine ABI the tape was recorded on; a newer ABI replays an older tape through the old layouts (A9's "a layout 1 tape replays on an engine that knows layout 2" is the Pad case of this).

### 11.5 Size

A Pad record is 20 bytes and appears only when a seat's Pad changes, so tape size depends on how often input changes. Tape size per minute for one to four seats stays **to measure** in Phase 0 (kernel-contracts.md section 7).

### 11.6 `trace`

**Contract.** `trace(tape_ptr, len, out_ptr)` needs a freshly loaded instance: step 0, no queued seat events, no steps run (`TraceNotFresh` otherwise). It decodes and checks the whole tape first (header, canonical form, `sim_hash`, seed and `seat_capacity` against the instance), and checks that `out_ptr` in `io` has room for `56 + 8 × steps` bytes. Then it replays: for each step it queues each seat's events for that step in record order, writes each seat's Pad in effect, runs one step and records `hash64`. It stops at the tape's last step, at a fault or at the round's end. If the tape has a `final_hash` or an outcome, it computes `hash256` and the seat results and compares them.

```
TraceOut (56-byte header, then steps_run hashes)
  0   status         u32       // the same Status trace returns
  4   steps_run      u32
  8   stop           u8        // as StepResult's stop field
  9   flags          u8        // bit 0 final_hash checked and equal; bit 1 outcome checked and equal
  10  fault_kind     u16
  12  fault_step     u32
  16  fault_phase    u8
  17  reserved       u8 × 7
  24  final_hash     [u8; 32]  // hash256 after the last step run
  56  hashes         u64 × steps_run   // hash64 after each step, step 0 first
```

`trace` writes the hashes it has even when it returns `TapeFinalHash` or `TapeOutcome`, so the determinism matrix can name the first differing step. It leaves the instance at the tape's end, so the host can also snapshot or query the final state. Certify (kernel-contracts.md 4.5) is `trace` plus a check of `flags`.

---

## 12. Review

`review.wasm` exports everything `sim.wasm` does plus the three review functions. The review runs over the loaded game; build-plan.md 3.6 owns what it decides and lumen-composed.md owns how. This section fixes the bytes. **Decided (Naib, 2026-12-25)** throughout, apart from the slicing rule, which is D16's.

### 12.1 Memory

B5 sizes the review snapshot pool "at `review_begin` from the work-unit budget", which comes after `load`, when memory may no longer grow. Here `prepare`'s `review_bytes` reserves the review region at `load`, from the tier's memory table (`review_snapshot_pool` plus room for the output), and `review_begin` carves the pool and the output buffer out of it. A config that needs more fails with `ReviewPoolTooSmall` instead of growing memory (section 16).

### 12.2 The config

`review_begin(cfg_ptr)` reads this from `io`:

```
ReviewConfig (72-byte header, then seed_count u64 seeds)
  0   magic          [u8; 4]   // "WBCF"
  4   version        u16       // 1
  6   seat_count     u8        // equal to seat_capacity
  7   flags          u8        // bit 0 server: sampled statistics allowed (D14); bit 1 fairness runs; others zero
  8   work_units     u64       // the work-unit budget
  16  seed_count     u16
  18  rotations      u16       // fairness seed pairs (lumen-composed.md 9.3), 0 off the server
  20  bot_profile_version   u32
  24  verdict_policy_version u32
  28  out_capacity   u32       // bytes of review output to reserve
  32  pool_bytes     u32       // snapshot pool (B5)
  36  reserved       u32
  40  seats          8 × 4 bytes: bot_profile u16, flags u16 (bit 0 planner seat, bit 1 kid bot, bit 2 idle)
  72  seeds          seed_count × u64
```

The host derives these bytes from `review_config` (build-plan.md 3.3), so `review_config_hash` covers them.

### 12.3 ReviewStatus

`review_poll(units)` runs at most `units` work units and returns a `u32`:

| Bits | Field | Meaning |
|---|---|---|
| 0 to 7 | `state` | 0 idle, 1 running, 2 done, 3 failed (the reason is `report.last_status`) |
| 8 to 15 | `stage` | 1 static pass, 2 planner, 3 generic search, 4 sampled play, 5 fuzz tapes, 6 fairness, 7 look inputs |
| 16 to 31 | `progress` | work units used, in thousandths of the budget, capped at 1,000 |

A review that runs out of budget is `done` with `Claim::Unknown { Budget }`; `failed` is for a bad config or a bug. Slicing never changes the result: a review polled in slices of 1, 7, 1,000 or in one call writes identical output bytes (D16).

### 12.4 The output

`review_out_ptr()` points at the output in the review region, valid once the state is `done`. Every record is tagged and length-prefixed, so new record kinds can be added without breaking a reader that skips them.

```
ReviewOut (32-byte header, then records)
  0   magic          [u8; 4]   // "WBRV"
  4   version        u16       // 1
  6   flags          u16       // bit 0 complete; bit 1 output truncated at out_capacity
  8   record_count   u32
  12  bytes          u32       // header and records
  16  units_used     u64
  24  reserved       u64

Record: kind u16, version u16, len u32, then len bytes, zero-padded to 8
```

| Kind | Record | Body |
|---|---|---|
| 1 | `Claim` | 48 bytes: `goal u16` (the goal record's rule index, or none for a sandbox), `side u8` (or none), `class u8` (1 Proved, 2 Sampled, 3 Refuted, 4 Unknown, 5 Fault, 6 NoGoal), `checker u16`, `reason u16` (the Refuted reason or `UnknownReason`: 1 Budget, 2 TooComplex, 3 NoChecker), `checker_version u32`, `served_seeds u16`, reserved `u16`, `wins u32`, `runs u32`, `interval_lo u32` and `interval_hi u32` (parts per million), `fault_step u32`, `fault_kind u16`, reserved `u16`, `evidence u32` and `cut u32` (record indices, or none) |
| 2 | `Finding` | 36 bytes: `kind u16` (registry id: NoTrap, the trap kinds, Tightness, Unfair, Trivial, ModuleIdle, LookContrast and the rest), `severity u8`, reserved `u8`, `subject_kind u8`, reserved `u8 × 3`, `subject u32` (an index or a spawn key), `witness u32` (a Tape record index, or none), `param_count u8`, reserved `u8 × 3`, `params f32 × 4` (the numbers in its sentence, such as "needs 2.7 units, the cat jumps 2.3") |
| 3 | `Fix` | `finding u32`, `edit_count u16`, reserved `u16`, then 16-byte edits: `target_kind u8`, reserved `u8`, `field u16` (registry field id), `index u32`, `value_kind u8` (1 stop index, 2 f32, 3 u32), reserved `u8 × 3`, `value u32` |
| 4 | `Tape` | a whole Tape v1 (section 11) |
| 5 | `Coverage` | `goal u16`, `in_subset u8`, `reason_count u8`, `providers u16`, reserved `u16`, then `reason_count` × 8 bytes (`code u16`, reserved `u16`, `subject u32`), then `providers` × `u16` provider ids |
| 6 | `Cut` | 24 bytes: `step u32`, `space u8`, reserved `u8 × 3`, `point f32 × 3`, `subject u32` |

A `Fix` names its edits by compiled index and registry field, not by op path, because the review build holds no ids or strings. The host turns each edit into an op with `schema.wasm` and the recipe index, so the ops a fix button applies are built by the one implementation of `apply` (E6).

---

## 13. The binary recipe header

`schema`'s `to_binary` owns the binary recipe format (monorepo.md). `sim` needs three things from its header to keep the checks in this spec, so every binary recipe starts with this header (**Decided (Naib, 2026-12-25)**):

```
BinaryRecipeHeader (48 bytes)
  0   magic          [u8; 4]   // "WBBR"
  4   format         u16       // the binary format version, owned by schema
  6   reserved       u16
  8   abi_version    u32       // the ABI this binary was written for
  12  body_len       u32
  16  sim_hash       [u8; 32]  // the recipe's simHash, written by schema
```

`sim` can't compute `simHash` (it doesn't have the JCS form), so it trusts the header's value, which `schema.wasm` wrote and checked. It's what `trace` compares a tape's `sim_hash` with and what snapshots record. Every numeric constant in the body is f32 (2.1).

---

## 14. What freezes in Phase 0

**Contract.** ADR 011 freezes ABI v1 at the end of Phase 0. After that, a change falls into one of four kinds.

| Kind of change | What it covers | What it takes |
|---|---|---|
| Frozen | export names, parameters and result types; the region table, the region ids and the `report` layout; the `Status`, `StepResult` and `ReviewStatus` packing and every assigned code; Pad v1; seat event kinds, their `arg` encodings and `CHOICES_PER_STEP`; Tape v1's bytes and canonical rules; the hash rule `H`, the algorithms (XXH3-64, BLAKE3-256) and the tag strings; the float rule and the NaN rule; the snapshot header and section framing; the state section ids; the frame header, section descriptor and version 1 records; the presentation ring header and record; query kinds 1 to 6 with their layouts; the review config and output envelope | |
| Additive | new status codes, fault kinds, query kinds, frame section ids, review record kinds, Pad layout ids, state section ids appended after 19 | an `abi_minor` bump, a matching `@wishbox/engine` release; old hosts ignore what they don't know |
| Breaking | any change to a frozen row, including a new seat event kind or any Tape byte | `abi_version` 2, an ADR, and for tapes a new `tape_version` with every old decoder kept (11.4) |
| Build-local | the contents and versions of state sections; the arena's internal layout; capacity formulas; `PRES_CAPACITY`; the value of any hash for a given state | an engine build, with golden hashes re-recorded in the same change; certificates across builds already return "needs a fresh review" (D13) |

**What was to be settled before the freeze:** the proposals of section 17 that land in the frozen row (the Pad field order, the code and kind numbering, the frame records, the query layouts, the tag rule, the snapshot window and `prepare`), and the records of state sections 11 and 12. Naib adopted all of them on 2026-12-25, so none is still open. The state section records are build-local, like every section's contents, and can move after the freeze.

---

## 15. Tests

Each test names the unit that builds it (build-plan.md section 5.2).

**Golden byte fixtures** (in `harness/corpus/abi/`, each a file of bytes and its expected hash):

| Test | Checks | Unit |
|---|---|---|
| ABI-1 Pad | Pad v1 bytes for every layout in the registry, and the latched form after normalisation (-128, unassigned buttons, a non-zero reserved byte, an out-of-range pointer, a wrong layout) | SIM-7 |
| ABI-2 Tape | one-seat, two-seat, join and leave mid-round, an `"either"` takeover, two choices and a join in one step, an outcome end and a `final_hash` end; their `tape_hash` values; a re-stamped copy with identical streams | SIM-7 |
| ABI-3 Tape rejects | one fixture per canonical rule in 11.3 (a choice before a join at one step, five choices, a repeated Pad, a Pad outside its window, a second join, a non-zero reserved byte, trailing bytes, a truncated stream), each rejected with its rule number | SIM-7 |
| ABI-4 Snapshot | the P0-3 recipe's snapshot at steps 0, 1 and 600, byte-identical on every target; one fixture per restore check in 10.5, each rejected before anything is written | SIM-2 |
| ABI-5 Hash rule | `H` test vectors for every tag in 9.1 with XXH3-64 and BLAKE3-256, equal in the Rust and TypeScript implementations | SIM-1 |
| ABI-6 Frame | the frame region of a two-seat recipe with a `choose` overlay, a bag and a panel, at a fixed step: header, descriptors and records byte-identical on every target; the `Interaction` focus and placement fields match the View's overlay entries, an anchored overlay whose thing is removed falls back to its hint, and a look-only change to `focus`, `order` or `place` leaves `simHash` and every state hash unchanged | SIM-7, REN-1, APP-9 |
| ABI-7 Review out | the P0-3 trivial Proved review's output bytes, and the same bytes when polled in slices of 1, 7 and 1,000 units | LUM-1 |

**Cross-target hash checks** (the determinism matrix, build-plan.md 6.7):

| Test | Checks | Unit |
|---|---|---|
| ABI-8 Per-step hashes | `trace` output equal on the native host library on x86-64 and aarch64, Node, Chromium, Firefox, WebKit, workerd, the iOS WKWebView app and the Android WebView app, for every golden tape, every step for 600 steps and every 60th after | P0-5, HAR-6 |
| ABI-9 Groups | `hash_groups` equal on every target; changing one field of one section in a test build changes that group's hash and no other | SIM-2 |
| ABI-10 Final hash | `hash256` after a certificate replay equal on every target and equal to the tape's `final_hash` | SIM-7, LUM-8 |
| ABI-11 Exclusions | changing framing, pixels per unit, the frame region, the presentation ring, `pads` bytes after the last step, or queued seat events that are then cleared by `restore_from` leaves every state hash unchanged; rebuilding the dynamic grid leaves it unchanged | SIM-2, SIM-3 |
| ABI-12 Restore | snapshot at a random step, restore, run to the end: every later `hash64` equals the straight run's, on every target, including into and out of the snapshot window | SIM-2 |

**Float and NaN rule:**

| Test | Checks | Unit |
|---|---|---|
| ABI-13 `math.rs` tables | golden bit patterns for every function in `math.rs`, including `min`, `max`, `sign`, `rem` and the saturating casts, at signed zeros, subnormals and the level bound | SIM-1 |
| ABI-14 Store rounding | `store` rounds f64 values at f32 tie points to even, turns `-0.0` into `+0.0`, keeps subnormals, and turns NaN and both infinities into `+0.0` with the flag set | SIM-1 |
| ABI-15 Planted violations | CI plants an `f32` field in `sim`, an `f64::sin`, an `f64::mul_add`, an `f64::min` and a float `as` cast on a scratch branch; clippy or the guard rejects each (extends A8) | P0-2 |
| ABI-16 NaN injection | a fault-injection hook writes NaN through `store` in each of the nine phases: `step` returns `NonFinite` with that phase, section and record on every target, and the instance refuses further steps | SIM-3 |
| ABI-17 Fault order | a NaN write followed by a budget fault in the same phase reports `NonFinite` | SIM-3 |
| ABI-18 Inputs | a recipe, a pack and a snapshot each carrying a NaN, an infinity and a `-0.0` are rejected with their status; a query with NaN arguments returns `BadQueryArgs` | SIM-2, SIM-7 |
| ABI-19 Arena scan | the harness's after-every-phase scan finds no non-finite or negative-zero f32 over the corpus and the fuzzed recipes | SIM-3 |

**Exports, regions and status:**

| Test | Checks | Unit |
|---|---|---|
| ABI-20 No growth | after `load`, `memory.buffer.byteLength` never changes over the corpus, and the counting allocator sees zero bytes from step, query, snapshot, restore, trace and review paths (B12) | SIM-2 |
| ABI-21 Capacities | the region sizes match their formulas for every corpus recipe; at the recipe's caps no frame section sets the truncation flag and `snapshot_len()` fits the window | SIM-7 |
| ABI-22 Seat events | every rejection in 5.1's `0x02xx` rows, from a fixture, returns its code and leaves the tape and the next step's hash unchanged; a well-formed choice for a closed interaction is accepted, recorded and dropped at latch time | SIM-7 |
| ABI-23 StepResult | `step(4)` that hits an outcome at its second step returns `steps_run = 2` and `Outcome` or `Ended`; a fault returns `Fault` with the step not counted; any step after a fault is `Refused` with `Faulted` | SIM-3 |
| ABI-24 Batching | `step(2)` and two `step(1)` calls with the same Pads give the same hashes; the frame after either has the same `draw` records | SIM-3 |
| ABI-25 Queries | each kind's output on a fixture, byte-identical on every target; no query changes `hash64`; a too-small output returns `NoRoom` before work | SIM-7 |
| ABI-26 Event keys | in a session with forced rollbacks, every presentation record's key is the same on each re-simulation of its step | LIV-4 |
| ABI-27 Trace equals stepping | `trace` output equals `hash64` read after each of the same steps run with `seat_event` and `step(1)`; `trace` on an instance that has stepped returns `TraceNotFresh` | SIM-7 |

---

## 16. Contradictions and changes needed elsewhere

These are the places that disagreed with this spec or with each other when it was written. The live docs were brought into line on 2026-12-25; the archived eng-doc carries stale banners instead (items 4 to 6).

**Contradictions**

1. **rust-engine-walkthrough.md section 3:** `Vec3` holds f32 and computes in f32, against the decided f64 compute (build-plan.md E10, C4; engine-readiness section 7). Under 2.3 it becomes `SVec3` for storage and an f64 `Vec3` for compute. Its `Rng::next_u32` mixes `seed ^ (stream << 32) ^ counter` with one `splitmix64`, against A2's three nested `splitmix64` calls with a rank-derived `stream_key`; and `range` returns f32 instead of f64.
2. **rust-engine-walkthrough.md section 9:** `FrameWidgets`, `Interaction` and `EndView` use `Vec`, which breaks M1 and B12. Section 7 here replaces them with fixed-capacity sections.
3. **rust-engine-walkthrough.md section 5:** "The host keeps the state from before the step" contradicts D12 and B1 (faults are terminal; nothing implements a pre-step state). The same section's "the scheduler checks at load that no two systems in one phase write the same field" contradicts B2 ("No disjoint-write check").
4. **eng-doc section 2.4 (02-determinism.html):** hashes "live slots in slot order" (B4: every slot to the high-water mark) and a "pending next-step events" queue (rules.md 4.3: events go in same-step waves; only late module deliveries cross a step, section 19 here). Its group list (transform, velocity, gates, traits, queue) is replaced by 9.2. Rule R4 gives the pointer as i16 (A9: i32 in 1/256 unit) and R6 gives a different RNG formula from A2.
5. **eng-doc section 3.5 (03-core.html):** "the state is left as it was at the start of that step" contradicts D12 and B1. Section 3.3 there puts "the event queue and the dynamic cells of the collision grid" in snapshots (B4: the grid is derived and in neither). Section 3.4 names `review_run`, now `review_poll`.
6. **eng-doc section 4.5 (04-step.html):** the simulation queue is double-buffered with next-step delivery and a 256 capacity, against rules.md 4.3's waves.
7. **build-plan.md section 3.3, State hash row:** lists "the sim event queue", which should read "the late module-delivery queue", and leaves out queued movement commands and pushes, the contact pairs that make `touch` fire once, and `becomes` previous values, which 9.2 adds. It gives no domain tag for the state hash; 9.1 proposes `wishbox/state/1`.
8. **build-plan.md section 3.4 and kernel-contracts.md section 4.2:** the export listing has no way to stage the recipe and pack before `load` (world-packs.md 3.4 assumes one), no BLAKE3 state hash although Tape v1's end and live-play.md 6.4 need one, no return value on `snapshot_into` and `hash_groups`, no region a host-side snapshot can be written into, and no pointer to the presentation ring (eng 3.4 had `pres_events_ptr`). Section 4.2 here adds `prepare`, `regions_ptr` and `hash256` and the two return values. Both still say "if adopted" for `choice`, which Naib adopted on 2026-12-25.
9. **build-plan.md B5:** the review snapshot pool is "sized at `review_begin`", after `load`, when M1 says memory no longer grows. Section 12.1 reserves it at `prepare` instead.
10. **ui-and-brand.md section 2.4:** the HUD value is `i32`, but stats with `perSecond` and timers are fractional; 7.2 makes it f32. `FrameWidgets.end.stars` is one value, but the same section defines stars "for the viewer's side", so 7.2 gives one per seat.
11. **live-play.md section 5.5, item 1:** the event key hashes "the rule id and action id"; the simulation has compiled indices, not ids (7.4).
12. **live-play.md section 5.2:** `rollback_snapshot` is "a host ArrayBuffer"; 10.4 proposes the same bytes as the snapshot window inside the instance. Section 4.6 there calls a snapshot "the used part of the arena"; it's the state stream of 9.2, which is smaller than the arena and has a defined layout.
13. **world-packs.md section 3.4:** the pack buffer "can be reused or freed afterwards"; reused, yes, but WebAssembly memory can't shrink, so the staged bytes stay allocated (3.3).
14. **build-plan.md B11:** the frame list is "built once per drawn frame from `prev`, `cur` and alpha". Here it's written once per `step` call with `prev` and `pos`, and the renderer applies alpha, which is what monorepo.md's `render::frame(&FrameData, alpha)` and eng 4.7 already do.
15. **engine-readiness-2026-12-25.md section 7, "table trig":** closed on 2026-12-25. Naib meant build-plan.md A3 as written: pinned `libm` with golden bit tables checked on every target, so A3 and engine.md section 9 stand and 2.1 here says so.

**Changes other documents carry** (made 2026-12-25)

| Where | Change |
|---|---|
| build-plan.md 3.4, kernel-contracts.md 4.2 | the export list of 4.1, with `prepare`, `regions_ptr`, `hash256` and the `Status` returns; `choice` as adopted |
| build-plan.md 3.3 | the state hash row: the sections of 9.2, the tag `wishbox/state/1`, the rule `H` for every tag |
| build-plan.md A9 | the Pad field order of 6.1 |
| build-plan.md B5 | the pool reserved through `prepare` (12.1) |
| build-plan.md E10, C4 | point to section 2 here for the float rule's enforcement |
| kernel-contracts.md 4.4 | the byte encoding and canonical rules of section 11, the outcome encoding, the numeric kinds |
| world-packs.md 3.2, build-plan.md 3.3 | the hash rule `H` applied to `wishbox/sim/1`, `wishbox/look/1` and the pack tags |
| ui-and-brand.md 2.4 | the frame records of 7.2, the f32 HUD value and per-seat stars |
| live-play.md 5.2, 5.5, 7 | the snapshot window (10.4), the event key from compiled indices (7.4), the ghost pose (7.5) |
| rust-engine-walkthrough.md 3, 9 | `SVec3` and f64 `Vec3`; fixed-capacity frame sections |
| eng-doc 2.4, 3.3 to 3.5, 4.5 | a stale banner pointing here |
| build-plan.md B13, `budgets.toml` | a `stage` line per instance (3.3); `rollback_snapshot` as the in-instance window |
| this spec, 9.2 | the records of state sections 11 and 12, from slots-and-graphs.md 8.2 (filled in 2026-12-25) |

---

## 17. Decisions adopted on 2026-12-25

These were the proposed defaults. Naib adopted every one as written on 2026-12-25. The ones marked **(freeze)** are in the frozen row of section 14 and go into ADR 011 as written.

1. **Recipe constants as f32** in the binary recipe, so a number has one value wherever it lives (2.1).
2. **`simd128` off** in v1's `sim.wasm` and `review.wasm`, revisited only with P0-5 green; `relaxed-simd` never (2.4).
3. **The `prepare` export** for staging the recipe and pack, with `io` kept for the instance's life and counted in the memory table (3.3, 4.2). **(freeze)**
4. **The region table** and the region ids (3.2). **(freeze)**
5. **`hash256` and `Status` returns** on `snapshot_into` and `hash_groups` (4.1). **(freeze)**
6. **Status codes and fault kinds** as numbered in 5.1 and 5.4. **(freeze)**
7. **Pad v1 field order** for alignment, and the latch normalisation (6.1). **(freeze)**
8. **Frame sections and records** of 7.1 and 7.2, including the f32 HUD value and per-seat stars, and the 24-byte `Interaction` with default focus, focus order and a placement hint, added on 2026-12-25 (console-release.md section 6 item 5). **(freeze)**
9. **Panel and stars pass every step**, with `opened` carried across a restore (7.1).
10. **Presentation ring** at 1,024 records of 48 bytes, 256 per step (7.4); the record layout **(freeze)**, the capacity build-local.
11. **Ghost pose** layout (7.5).
12. **Query kinds and layouts**, and `QUERY_OUT_MAX` at 16 KiB (section 8). **(freeze)**
13. **The tag rule** `H(tag, m) = HASH(len ‖ tag ‖ m)` for every `wishbox/...` tag, and the new tags `wishbox/state/1`, `wishbox/snapshot/1` and `wishbox/event-key/1` (9.1). **(freeze)**
14. **The state sections** 1 to 19 and their contents (9.2); the ids **(freeze)**, the contents build-local.
15. **`hash64` over group hashes** rather than over the raw stream (9.3). **(freeze)**
16. **Snapshots tied to one engine build** through `build_id` (10.2).
17. **The snapshot window** inside the instance, holding live play's one rollback snapshot (10.4).
18. **Tape v1 canonical rules** 5 to 7: one join and one leave per seat, no repeated Pads, Pads only in a seat's Pad window (11.3). **(freeze)**
19. **The review encoding:** config, status packing and output records, with fixes as compiled edits that `schema.wasm` turns into ops (section 12). The envelope **(freeze)**; record kinds additive.
20. **The review region reserved through `prepare`** instead of sized at `review_begin` (12.1).
21. **The binary recipe header** with `sim_hash` (section 13).
22. **"Table trig"** is build-plan.md A3 as written: golden bit tables over pinned `libm`, checked on every target (2.1, section 16 item 15). Confirmed by Naib on 2026-12-25.

To measure in Phase 0 or the unit that builds it: the size and speed cost of the f64 `libm` functions against the f32 ones (P0-6, SIM-1), `hash64`'s cost per step at the entity cap on tier 3 (SIM-2), the staged bytes per instance for typical recipes and packs (P0-6), snapshot length at the caps against live-play.md 5.2's 8 MB line (SIM-2), and tape size per minute for one to four seats (kernel-contracts.md 7).
