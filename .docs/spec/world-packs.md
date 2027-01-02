# World packs: format, pins, hashes, collision and 3D budgets

Written 2026-12-24. This spec defines the world pack: a place built offline that any game can be set in, such as the Tokyo night block or the monsoon jungle. It resolves M7 in plan-review-2026-12-24.md: packs carry simulation data (collision, anchors, start points) but had no format, no version pin and no hash, realistic scenery is triangle meshes that no planned mode collides with, and there were no 3D budgets for low-end devices.

It builds on realworld-worlds.md (what a pack is for and the method it comes from), background-builds.md (the offline job that builds and gates a pack), spec/kernel-contracts.md (units, the static geometry layer, modes and spaces) and spec/things-and-players.md section 8 (layout provenance and anchors). Nothing here is built. The only 3D numbers we have are the spike's, measured in Chrome on this Mac at 1440 × 900 (demo-gaps-3d.md section 4), and the Codex thread's scenes, measured on an M4 Pro. No low-end device has been tested, so every budget below is a starting value to measure.

Each statement carries one of the four labels kernel-contracts.md uses:

- **Decided:** settled by Naib on 2026-12-24 (engine-flexibility.md section 13, realworld-worlds.md section 6, background-builds.md).
- **Contract:** an engineering rule this spec sets, reversible by ADR during Phase 0 and an interface change after it.
- **Proposed (pending Naib):** a default chosen here where a product choice is needed. Each one is listed in section 10.
- **To measure:** a number only a measurement can settle.

## Contents

1. What a pack is
2. The format
3. Pins and hashes
4. Collision
5. Anchors, start points, routes and navigation
6. Light presets and creatures
7. Levels of detail and 3D budgets
8. Build-time validation
9. What this changes in other documents
10. Open decisions

---

## 1. What a pack is

**Decided.** Packs are built offline by long-running sandboxed agent jobs whose loop we own (background-builds.md). A kid's turn never builds one; it only picks a pack and sets a game in it. Realistic is one art style among many, and the app stays a neutral Wishbox-branded platform, so a pack brings its own look and never restyles the app.

**Contract.** A pack has two parts, kept apart so that look changes never touch review:

- **The sim part:** the spaces, their static collision, anchors, start points, path lines, water regions and the navigation grid. The simulation loads it, so it decides verdicts and tapes. It's the same on every device tier.
- **The look part:** scenery meshes and textures at each tier's level of detail, baked lighting, light and weather presets, ambient sound, creature rigs and animations, the cover and the fly-through. Only the renderer reads it.

A pack is immutable. A rebuild, even a one-texture fix, is a new pack with a new content hash. Recipes pin the exact pack they were reviewed against (section 3).

In a recipe, a pack is a layout source like a generator. A space whose `layout.generator` is `pack:<id>` loads one of the pack's spaces, and the recipe's `look.world` holds the same `Ref<"pack">` id. `look.world` is typed `Ref<"world"> | Ref<"pack">` (model-language.md section 5), and validation requires it to equal `pins.worldPack.id` whenever a pack is pinned, so the look and the pin can't name different places. The rules, stats, things and spawners stay recipe data, written and checked like any other game. A kid asking for "a cat game in Tokyo where you collect fish on the rooftops" gets a recipe with a pack space and ordinary blocks.

## 2. The format

### 2.1 Files

**Contract.** A pack is a set of content-addressed files listed by one manifest:

```
manifest.json          the pack's identity, parts, anchors, credits and evidence pointer
sim.bin                the whole sim part, one canonical binary file
look/
  t1/  t2/  t3/        scenery per device tier: glTF 2.0 scenes, compressed geometry and textures
  light/<preset>/      baked lighting for each light preset, per tier
  creatures/<id>/      rigs, animation sets, per-tier meshes
  sound/               ambient beds
  cover.webp, flythrough.mp4
```

**Proposed (pending Naib):** glTF 2.0 for scenes, with meshopt geometry compression and KTX2 (Basis Universal) textures, so one file set decodes on WebGL2 across the three tiers. The renderer decides the final choice; the pack format only fixes that each tier has its own folder and its own size lines (section 7).

### 2.2 The manifest

```ts
interface PackManifest {
    format: "wishbox-pack/1";
    id: Ref<"pack">;                    // "pack:tokyo-night"
    title: VisibleText;                 // shown on the pack's card, checked like all visible text
    sim: PackSimHash;                   // BLAKE3 of sim.bin (section 3.2)
    look: PackLookHash;                 // BLAKE3 of the look file list (section 3.2)
    lookFiles: { path: string; hash: string; bytes: number; tier?: 1 | 2 | 3 }[];
    spaces: {
        id: Id;                         // "street", "rooftops"
        kind: "heightfield" | "free";   // recipe SpaceKind ids; "free" is the "free area" column (4.1)
        bounds: Box3;                   // world units, equal to the sim.bin header's bounds / 256
        anchors: { id: Id; kind: "point" | "point-set" | "region"; points?: number }[];
        routes: { id: Id; closed: boolean; points: number }[];   // every path line in sim.bin (5.3)
    }[];
    finish: Ref<"finish">;              // the finish the pack is built for
    lightPresets: { id: Id; label: VisibleText }[];
    creatures: { id: Id; preset: Ref<"preset"> }[];   // section 6.2
    tiers: { tier: 1 | 2 | 3; supported: boolean }[];
    credits: { asset: string; source: string; licence: string; attribution?: string }[];
    builder: { job: string; models: string[]; built: string };
}
```

**Contract.** `title` and `lightPresets.label` are pack fields, not recipe fields, so they aren't in a recipe's `text` table and E11's collector over a recipe never sees them. The pack build runs the same checks on them instead: the word lists and the classifier that SCH-8 and E11 use, before the pack can be published. Both strings are in the manifest, so the manifest's hash (and the recipe's `pins.worldPack.hash`) covers exactly the strings that were checked, and a changed title is a new pack build that's checked again.

`kind` uses the same ids as a recipe's `SpaceKind` (things-and-players.md 8.1 writes `kind: "free"`), so `free` is the column kernel-contracts.md 2.6 calls "free area" and `heightfield` is the column of that name. The `mode-space-incompatible` check reads the pack space's kind straight from this field. In `anchors`, `points` is a point set's count and is absent for a point or a region. In `routes`, it's the path line's point count.

The anchor and route lists are what the model sees when it picks anchors in a pack (things-and-players.md 8.5 already says a pack lists its anchors in its manifest). The evidence bundle from the build (check results, renders, reviewer notes, every earlier round) is stored beside the pack, keyed by its hash, and isn't part of it, so re-reviewing a pack never changes its identity.

### 2.3 The sim part

**Contract.** `sim.bin` holds, for each space in the manifest:

| Section | Contents |
|---|---|
| Header | space id, kind, bounds, the space's tag table, cell size of the navigation grid |
| Heightfield | for `heightfield` spaces: samples per side, cell size, heights per sample, a hole mask and a surface tag per cell |
| Boxes | centre, half extents, a direction in the xz plane, surface tag |
| Convex hulls | vertices, faces as vertex index lists, one integer face plane per face, surface tag |
| Water regions | an id, one region shape, a surface height and a drag, read by `forces` (kernel-contracts.md 2.6) |
| Path lines | the space's declared paths, for `path` bodies and routes (section 5.3): an id, open or closed, and an ordered point list |
| Navigation grid | per cell, the heights a standing body can occupy, baked from the collision (section 5.4) |
| Anchors | each anchor's id, kind, and its point, its ordered point list or its region shapes |

A **region shape** is the one area shape the format has, used by water regions and region anchors: a vertical prism made of a convex polygon in the xz plane and a y range from a floor to a ceiling. A box rotated about y is a four-vertex prism, so no second shape kind is needed. A region anchor is a union of 1 to 16 prisms, which covers areas that aren't convex. **Proposed (pending Naib):** convex prisms only, with 3 to 32 vertices each, because containment is then an exact integer test with no polygon simplicity check.

Every length is in world units (kernel-contracts.md section 1). The encoding is in 2.4.

Surface tags come from a registered list, so rules and behaviours can read them like any vocabulary atom. **Proposed (pending Naib):** `ground`, `wall`, `roof`, `climbable`, `slippery` and `deep`. A tag never changes collision on its own; a mode or a rule reads it. A space uses at most 256 tags, the reach of its u8 index.

### 2.4 Encoding

**Contract.** `sim.bin` contains integers only. No field is a float, so the file has one byte form for a given content, and no float formatting or float arithmetic sits between the builder and the bytes. Floats appear only after load, inside the kernel, by the conversions at the end of this section.

Layout:

- All integers are little-endian, as in tapes (kernel-contracts.md 4.4). Fields are packed with no padding or alignment; the loader copies them into aligned arena columns.
- The file starts with the magic bytes `WBPS`, a u16 format version (1) and a u16 space count, then the spaces in id order.
- An id is a u8 byte length followed by its UTF-8 bytes. Ids sort by their bytes.
- Each space is its header followed by the seven sections in the table's order. Every section starts with a u32 record count and a u32 byte length for the records that follow, and is present even when empty (count 0, length 0). The heightfield section has 1 record in a `heightfield` space and 0 in a `free` space; the navigation grid section always has exactly 1.
- Records with an id (water regions, path lines, anchors) are sorted by id. Records without one (boxes, hulls) are sorted by their encoded bytes. Duplicates are rejected.
- Every record and field is written in the order the record layouts below list it, with nothing between them. Where a list's order carries meaning (path points, point set points, polygon vertices), the layout says so and the list is never re-sorted; every other list is sorted as stated.
- Unused bits in packed bit fields are zero, and nothing follows the last space.

Values:

| Value | Encoding |
|---|---|
| Coordinate, length, height, half extent, cell size, water surface height, prism floor and ceiling | i32 in 1/256 of a unit, the pointer's step (kernel-contracts.md 1.5) |
| Point | three i32: x, y, z |
| Space kind | u8: 0 is `free`, 1 is `heightfield`. These values belong to `wishbox-pack/1` and don't follow any registry ordering; other values are rejected |
| Anchor kind | u8: 0 is `point`, 1 is `point-set`, 2 is `region` |
| Bounds | six i32: min x, min y, min z, then max x, max y, max z, with each min strictly below its max |
| Box direction | two i32, x and z, not both zero, with a greatest common divisor of 1 and each at most 65,536 in magnitude. The direction is the content: no angle is stored, so no trigonometric function sits between the builder and the kernel |
| Hull face plane | normal as three i32 and offset as one i64, exact integers defined below |
| Water drag | u32 in 1/65,536 per second: the fraction of a body's velocity relative to the water that `forces` removes per second. **Proposed (pending Naib)**, since kernel-contracts.md doesn't give water drag a unit yet |
| Surface tag | u8 index into the space header's tag table, which lists the registered tag ids the space uses, sorted. So a cell's meaning doesn't depend on registry order |
| Heightfield | samples per side as two u16 (2 to 513 each); heights as one i32 per sample, row-major with x fastest; cells are one fewer than samples on each side; hole mask as one bit per cell, row-major, least significant bit first, each row padded to a whole byte; tags as one u8 per cell in the same order |
| Counts | u8 for hull vertices and faces, prism vertices, region prisms and navigation layers; u16 for tag tables, path points and point set points; u32 for section counts and byte lengths |

Header, in order:

- The space id.
- The space kind (u8).
- The bounds (six i32).
- The tag table: a u16 count (0 to 256), then that many registered tag ids, each in the id encoding, sorted by their bytes, with no duplicates.
- The navigation grid's cell size (i32, greater than zero).

Heightfield record: samples along x and along z (two u16), the cell size (i32), the heights, the hole mask and the tags, laid out as in the values table. Sample (i, j) sits at x = min x + i × cell size and z = min z + j × cell size, where min x and min z are the header's bounds, so the grid has no origin field of its own. The last sample on each side must lie within the bounds.

Box record: centre (point), half extents (three i32), direction (two i32), surface tag (u8). 33 bytes.

Region shape: a u8 vertex count (3 to 32), then the vertices as two i32 each (x, z), then the floor and the ceiling (two i32, floor strictly below ceiling). The vertices start at the one that is smallest by (x, z) and run so that for every edge from vertex a to the next vertex b, every other vertex w has (b.x − a.x)(w.z − a.z) − (b.z − a.z)(w.x − a.x) greater than zero, computed exactly in i64. That one test fixes the direction, makes the polygon strictly convex and simple, and rules out repeated and collinear vertices, so there's one valid order for a given polygon. Coordinates are at most 2^20 in magnitude, so the products stay within 2^43.

Water region record: the id, one region shape, the surface height (i32, above the floor and at most the ceiling) and the drag (u32).

Path line record: the id, a u8 closed flag (0 open, 1 closed), a u16 point count, then the points in path order. **Proposed (pending Naib):** 2 to 1,024 points for an open line and 3 to 1,024 for a closed one. The order is content: the first point is where the path's parameter is 0 and the order is the direction of travel, so points are never sorted or rotated. Consecutive points differ, and a closed line's last point differs from its first (the closing segment is implied).

Navigation grid record: cells along x and along z (two u16), each equal to the space's x or z extent divided by the header's cell size and rounded up, so the validator can check them. Cell (i, j) starts at the bounds' min x and min z plus (i, j) × cell size. Then one u8 layer count per cell, row-major with x fastest (0 means no body can stand in the cell). Then the heights: for each cell in the same order, one i32 per layer, the height a standing body's base rests at, strictly ascending within the cell. Layers let a street under a footbridge or a floor under a roof both be walkable. **Proposed (pending Naib):** at most 4 layers per cell. Heights on a sloped surface are rounded toward negative infinity to the 1/256 step, and the bake works in integers on the stored collision, so the rebuild in section 8 is an equality check.

Anchor record: the id, the anchor kind (u8), then by kind:

- `point`: one point.
- `point-set`: a u16 count (0 to 1,024; 0 is how a pack declares an empty `high-ground`), then the points. The order is content, because `seat-starts` is ordered for fairness (5.2), so points are never sorted; duplicate points are rejected.
- `region`: a u8 prism count (1 to 16), then the region shapes, sorted by their encoded bytes with no duplicates. The region is their union.

Hull records:

- A u8 vertex count (4 to 64), then the vertices as three i32 each, sorted by (x, y, z). Every vertex is a corner of the hull (an extreme point), so no vertex lies inside a face or an edge, and no three consecutive vertices of a face are collinear.
- A u8 face count (4 to 124), then each face as a u8 vertex count and its vertex indices, counter-clockwise seen from outside, rotated to start at its smallest index. Faces are sorted by their index lists.
- One plane per face, in face order. With v0, v1 and v2 the face's first three vertices, the normal is the cross product (v1 − v0) × (v2 − v0), computed exactly in integers and divided by the greatest common divisor of its three components. The offset is normal · v0, exact in i64. A hull is at most 64 units across (4.2), so edge components stay within 2^14 steps, normal components within 2^29 and offsets within 2^51, and none of this overflows.
- A u8 surface tag.

Because the plane is an exact function of the quantised vertices, there's no rounding rule to agree on: two builders that write the same vertices and faces write the same planes, byte for byte, and the validator's recomputation (section 8) is an equality check.

Load conversions, done once by `sim.wasm` into the arena:

- A coordinate k becomes the f32 k / 256. Inside the 4,096-unit level bound, |k| is at most 2^20, so the result is exact.
- A face plane becomes an f32 unit normal and an f32 offset in units: with n · n computed exactly as a u64 and converted to f64 once, then n / sqrt(n · n) and offset / (256 × sqrt(n · n)) computed in f64 and rounded once to f32. A box direction becomes an f32 unit vector the same way. Wasm float arithmetic, including sqrt and division, is IEEE 754 with round-to-nearest-even, so every target gets the same f32 values. Non-zero normals and directions keep every result finite.
- Bit fields and tags are expanded to whatever column layout the kernel uses; that layout isn't part of the format.

The determinism check in section 8 runs these conversions on two targets, so a difference would fail the pack.

## 3. Pins and hashes

### 3.1 `pins.worldPack`

**Contract.** A recipe that uses a pack pins it:

```ts
pins: {
    // schema, engineAbi, api and compiler as in build-plan.md section 3.1
    worldPack?: {
        id: Ref<"pack">;        // "pack:tokyo-night"
        hash: PackHash;         // content hash of the whole pack: its identity       #[look]
        sim: PackSimHash;       // content hash of the sim part                       sim projection
    };
};
```

`pins.worldPack.hash` is the pack's content hash, and it's what the host fetches by. `pins.worldPack.sim` is copied from that pack's manifest, and validation checks it matches. Every pack space in the recipe must have `layout.generator` equal to `pins.worldPack.id` and `layout.version` equal to `pins.worldPack.sim`, so one field can't drift from the other. `layout.generator` is typed `Ref<"generator"> | Ref<"pack">` (things-and-players.md section 8.1): a `gen:` id names a generator, and a `pack:` id names the pinned pack.

**Proposed (pending Naib):** one pack per recipe. A recipe can mix pack spaces with generated spaces (a Tokyo street plus a generated tile room for a puzzle), but not two packs. That keeps the pin a single value and the download a single set; a second pack can be added later as a list without changing the pack format.

### 3.2 How the hashes are made

**Contract**, in the style of build-plan.md section 3.3:

| Hash | Over | Algorithm |
|---|---|---|
| `PackSimHash` | the bytes of `sim.bin` | BLAKE3-256, domain tag `wishbox/pack-sim/1` |
| `PackLookHash` | JCS bytes of `lookFiles`, each entry carrying its own file hash | BLAKE3-256, tag `wishbox/pack-look/1` |
| `PackHash` | JCS bytes of the manifest, which contains both of the above | BLAKE3-256, tag `wishbox/pack/1` |

Every tag is applied by the rule of spec/abi-v1.md section 9.1, `H(tag, m) = HASH(u8 len(tag) ‖ utf8(tag) ‖ m)`, the same rule `wishbox/sim/1`, `wishbox/look/1` and the state hash use (decided 2026-12-25).

### 3.3 The sim part is in `simHash`

**Contract.** `pins.worldPack.sim` and each pack space's `layout.version` are in the recipe's simulation projection, so `simHash` covers the pack's sim part. Because the sim part is content-addressed, covering its hash covers its bytes. It follows that:

- A pack rebuild that changes collision, anchors, start points, paths, water or the navigation grid changes `simHash`. Verdicts, certificates, bot results and saved tapes from the old version are not reused for the new one, through the existing `sim_review_key`.
- A rebuild that changes only the look (a new texture, a better LOD, a new light preset) keeps the same `PackSimHash`. The recipe's `simHash` stays the same, and only `lookHash` and `versionHash` change, so verdicts and tapes carry over and only look checks run again.

`pins.worldPack.hash` is in the look projection for that reason, and the `look_review_key` gains the device tier it rendered at (section 7.4).

`resolved` for a pack space stores only the reference, `{ pack: PackSimHash, space: Id }`, plus nothing a kid can move (section 5.5). Storing a city's collision inside every recipe would multiply storage and make the recipe's JCS bytes, and therefore hashing, cost megabytes. The schema loads `sim.bin` by hash whenever it needs the anchors or the collision.

### 3.4 Loading

**Contract.** The host fetches `sim.bin` by its hash, and `schema.wasm`, which already carries BLAKE3 for `simHash`, checks the bytes against `pins.worldPack.sim` before `sim.wasm` sees them. A mismatch is a load error, never a fallback. `sim.wasm` takes the bytes at load as a second buffer beside the recipe binary and builds the space's static geometry layer from them (kernel-contracts.md 2.2).

**Contract.** `load` in ABI v1 (kernel-contracts.md 4.2, build-plan.md 3.4) gains the pack buffer:

```rust
fn load(bin_ptr: u32, len: u32, pack_ptr: u32, pack_len: u32, seed: u64) -> Status
    // pack_ptr and pack_len point at the whole sim.bin; pack_len is 0 when the recipe pins no pack
```

The host writes `sim.bin` into the instance's memory the same way it writes the recipe binary, in the `io` region that `prepare` creates before `load` (spec/abi-v1.md 3.1 and 4.4), and `load` copies what it needs into the arena, so the buffer can be reused afterwards and nothing grows after load (B12). It isn't freed: WebAssembly memory can't shrink, so the staged bytes stay allocated for the instance's life, and the B13 memory table counts them in a `stage` line per instance (abi-v1.md 3.3). `load` fails with `pack-invalid` as above, `pack-missing` when the recipe pins a pack and `pack_len` is 0, `pack-unexpected` when it pins none and `pack_len` isn't 0, and `pack-space-missing` when a pack space's id isn't in the buffer. A second buffer was chosen over appending the pack to the recipe binary because the two are hashed and fetched separately, and a framing inside one buffer would be a second format to keep canonical. `sim.wasm` doesn't recompute the hash; `schema.wasm` has already checked it. `sim.wasm` does decode and range-check the bytes as it copies them into the arena: every count, index and size against the caps in 4.2 and 4.3 (shapes per space, hull vertices and faces, heightfield samples, the minimum thickness, `sim_part_mb`), and every record against the encoding in 2.4. A record outside them fails `load` with `pack-invalid`; nothing is clamped or skipped. This is the "again at load" check of kernel-contracts.md 2.2, and it guards against a decoder bug or a malformed pack that passed its hash, which the hash alone can't catch. `review.wasm` exports the same `load`. Since nothing in ABI v1 is built yet, this is part of v1 rather than a v2.

The review instance and the `Session` object load the same bytes the same way. On Workers, the sim part is fetched from storage by hash at session start rather than bundled with the script, so it doesn't count against the script size limit that M5 raises; that has to be confirmed in the hosting ADR.

### 3.5 Upgrading a pinned pack

- **Contract.** A recipe never moves to a new pack on its own when the sim part differs. Moving is a `set` op on `pins.worldPack`, which re-resolves every pack space, runs the anchor check in things-and-players.md 8.5 in the same op, and produces a version that goes through review and tape replay like any other edit.
- **Proposed (pending Naib):** a look-only rebuild (same `PackSimHash`) is applied by the server as a `set` on `pins.worldPack.hash`, queued like an art arrival (M6), the next time the game is opened. A sim change is offered, never applied: Nova says the place has been updated, and the kid or a grown-up chooses whether to move.
- **Contract.** Every pack that a stored version pins is kept, both parts, for as long as that version exists, as the CDN already keeps every engine build a live share references (eng-doc 6.8). Pack files are shared across recipes by hash, so this costs one copy per pack version.

## 4. Collision

### 4.1 Space kinds

**Contract.** A pack space is one of two kinds from kernel-contracts.md 2.6:

- **`heightfield`:** terrain as a height grid, with boxes and hulls on top. The jungle, a snowy village, a reef floor.
- **`free`:** the "free area" column of the table, with a flat ground plane at the space's floor and boxes and hulls on it. A city block and its rooftops.

The manifest and recipes write the registry's `SpaceKind` ids, `heightfield` and `free`, so `mode-space-incompatible` looks the pair up in the table directly.

Pack spaces use the 3D rows of the mode and space table in kernel-contracts.md 2.6: `none`, `path` on declared paths, `char3d`, `vehicle`, `forces`, `rigid`, `rope` and `ballistic`, on either kind.

**Proposed (pending Naib):** the first packs are 3D only, and validation enforces it. A thing or spawner in a pack space with mode `plat2d` or `free2d` fails with `mode-space-incompatible`, naming the thing, the mode and the pack space, even though the table allows those modes in an ordinary free area. The turn pipeline returns it to the model as a repairable error, and the repair is to use a library world. Nova tells the kid the pack is 3D only for now.

A 2D game set in a pack (a side view along the Tokyo street, a top-down jungle map) needs a 2D slice of the space with its own 2D collision, which the pipeline could build later as an extra space in the same pack. When that exists, the slice is its own space in the manifest and the rule above applies only to the 3D spaces.

### 4.2 Three shapes only

**Contract.** Pack collision uses heightfields, boxes and convex hulls, and nothing else. Triangle meshes are look data only. This keeps the static layer to shapes every continuous mode already sweeps against or can with a small addition (hulls), and it keeps the cost of a sweep bounded per shape.

- **Heightfield:** one per space at most. **Proposed (pending Naib):** at most 513 × 513 samples, and a cell size of at least 0.25 units.
- **Box:** a centre, half extents and a rotation about y only, stored as a direction (2.4). A box tilted on another axis is written as a hull. **Proposed (pending Naib)**, to keep box sweeps as cheap as the spike's.
- **Convex hull:** at most 64 vertices, with face planes precomputed at build time so the kernel never builds a hull at load. A convex hull with V vertices has at most 2V − 4 faces and 3V − 6 edges, so 64 vertices allow at most 124 faces, 124 face planes and 372 face index entries. **Contract:** the format caps faces at 124 explicitly, so a hull record is at most 3,747 bytes and a sweep tests at most 124 planes. **Proposed (pending Naib)** at 64 vertices.

**Proposed (pending Naib):** at most 4,096 boxes and hulls together per space, and an extent of at most 64 units for any one shape, so the broad phase grid stays useful.

**Contract.** The minimum collider thickness, 0.25 units proposed in kernel-contracts.md 1.4, applies to boxes and hulls. A box's every half extent is at least 0.125 units. A hull's width along each of its face normals (the distance from the face plane to the farthest vertex behind it) is at least 0.25 units, checked exactly in integers. The heightfield has no thickness: the kernel treats everything below its surface as solid, and its limit is the cell size above.

**To measure:** the cost of a `char3d` sweep against a hull compared with a box on tier 2 and tier 3, and the step cost of a pack space at the shape cap.

### 4.3 The size of the sim part

**Contract.** `sim_part_mb` is the binding limit on the sim part. It caps both the bytes of `sim.bin` and the in-arena size the loader reports after the conversions in 2.4, whichever is larger, counted in units of 2^20 bytes. The shape caps above are per-shape and per-space ceilings, and a space can't reach all of them at once.

At the proposed caps, by arithmetic from the encoding in 2.4 rather than measurement:

| Part | Bytes |
|---|---|
| A 513 × 513 heightfield: heights, hole mask and tags | 1,347,588 |
| 4,096 boxes at 33 bytes | 135,168 |
| A hull of 16 vertices, at most | 867 |
| A hull of 64 vertices, at most | 3,747 |
| A 256 × 256 navigation grid with one layer per cell (the 513-sample heightfield's 128 units at 0.5-unit cells) | 327,684 |
| 4,096 hulls of 64 vertices | 15,347,712 |
| `sim_part_mb = 2.0` | 2,097,152 |

So a pack whose one space has the largest heightfield at its smallest cell size has about 750,000 bytes left for its shapes, water, paths, anchors and navigation grid. With a one-layer grid that leaves about 420,000 bytes, room for about 480 hulls of 16 vertices. A city block built from boxes fits easily; a space dense with detailed hulls reaches `sim_part_mb` long before the shape count. The grid grows by 4 bytes per extra layer per cell, so a layered city block's real grid size is the open number (5.4).

On tier 3 the sim part is loaded twice, once in the play arena and once in the review arena, and each instance has its own Wasm memory, so the copies can't be shared. At the cap that's 2 MB of each 8 MB arena (build-plan.md B13 table; MB here and in every `_mb` line means 2^20 bytes), a quarter of each before the recipe's own state. During a live session the review instance is released, as live-play.md proposes, which leaves one copy. **Contract:** the host drops its fetched copy of `sim.bin` once every instance that needs it has loaded. **To measure:** whether a quarter of the tier 3 play arena leaves enough for a full game. If it doesn't, the lever is a lower `sim_part_mb` for packs that support tier 3, rather than lower shape caps.

### 4.4 From scenery to collision

The builder writes the collision itself, from the scenery: boxes for buildings and walls, hulls from a convex decomposition of rocks, trees and props, and a heightfield sampled from the terrain mesh. The kernel never sees the meshes. A thin railing, a fence of separate posts or a tree's branches can be left without collision when the brief doesn't need them; build-time checks (section 8) then make sure the hero's body and the camera agree with what's drawn.

**Contract.** Collision is static. Anything a game changes during play (a door, a breakable crate, a rising bridge) is an entity in the recipe, in mode `none` with a solid shape, as kernel-contracts.md 2.2 requires. A pack may offer such things as presets (section 6.2), placed at its anchors, but they're recipe data once used.

## 5. Anchors, start points, routes and navigation

### 5.1 Anchors

**Contract.** A pack declares its anchors in the sim part and lists them in the manifest, with the three kinds from things-and-players.md 8.5: point, point set and region. They are `Ref<"anchor">` targets like a generator's, and the anchor check after re-resolution covers a pack pin change. The Codex thread's authored features map onto them: landing targets and hiding spots are point sets, start points and goal spots are points or point sets, and open areas are regions.

**Proposed (pending Naib):** every pack declares a standard set, so a game moved from one pack to another usually keeps its anchors:

| Anchor | Kind | Use |
|---|---|---|
| `seat-starts` | point set of 8 | per-seat starts (5.2) |
| `open-ground` | region | run-time spawners, scattered collectables |
| `high-ground` | point set | places reached by climbing or jumping: rooftops, ledges, branches |
| `hiding-spots` | point set | hide behaviours, hide-and-seek games |
| `goal-spots` | point set | finish lines, nests, delivery points |

A pack adds its own anchors beside these (`flame-towers`, `waterfall-pool`). A pack whose place has no high ground declares `high-ground` as an empty point set, and validation reports an empty anchor wherever a recipe needs at least one point.

### 5.2 Start points

**Contract.** `seat-starts` has 8 points, the ABI's seat maximum, ordered so the first n points are a fair start for n seats, as things-and-players.md 8.5 proposes for generators. The build gate checks the count and fairness (section 8). A respawn uses the seat's own start point. Every start point stands on walkable ground with room for the largest body in the creature presets, and has a clear route to `open-ground`.

### 5.3 Routes

Routes from the pack (a rooftop run, a river path, a racing line) are path lines in the sim part, which is the kernel's "declared paths" (kernel-contracts.md 2.6). `path` bodies can ride them, and behaviours such as `follow-path` take them as targets. **Contract.** "Route" is the manifest's name for a path line: every path line in a space's `sim.bin` section is listed in that space's `routes` in the manifest (2.2), with the same id, closed flag and point count, and nothing else is. A recipe refers to a route by that id, the same way it refers to an anchor.

### 5.4 The navigation grid

**Contract.** Each pack space carries a walkability grid baked at build time from its collision: which cells a standing body can occupy, and at which heights, with up to one height per layer where walkable surfaces stack (2.4). Spatial queries that need distances over the ground (`path-length`, `follow-flow`) and Lumen's bot use it. It's derived data, but stored rather than rebuilt at load, so load stays cheap on tier 3 and the bot's facts don't depend on a rebuild. The build gate rebuilds it from the collision and checks the stored grid is identical (section 8).

**Proposed (pending Naib):** a cell size of 0.5 units, with walkability judged for a body of radius 0.4 units, the size of the spike's walking characters. A thing with a much larger body uses the same grid, and Lumen reports routes it can't fit through.

**To measure:** grid size and bake time for a city block and for a jungle heightfield.

### 5.5 What a kid can change

**Proposed (pending Naib):** in the first version, pack scenery, collision and anchors can't be dragged. Kids place and move their own things on top, and those things are recipe entities as usual. Moving pack geometry would turn a shared, reviewed place into a per-game copy and lose the pack-level checks.

## 6. Light presets and creatures

### 6.1 Light and weather presets

**Contract.** A light preset (rainy night, monsoon sunrise) is look data: sky, sun or moon, ambient colour, fog, grading, the baked lighting for that preset, and a weather effect graph. The recipe picks one with `look.light`, which is in the look projection, so a kid can switch from day to night with no re-review of play. A preset never changes collision, friction or visibility in the simulation. Rain that makes roofs slippery is a recipe rule or stat, written as one, and the canonical viewport (kernel-contracts.md 5.4) doesn't depend on light.

**Proposed (pending Naib):** at most 4 light presets per pack, since each needs its own baked lighting per tier. Lumen's look review runs once per preset, because "does the hero read clearly" can pass at noon and fail at night.

### 6.2 Creatures

A pack's hero creature (the cat, the tiger) has two pieces, and only one of them is in the pack's look part:

- **Its look:** a rig, an animation set (gait, run, jump, land, idle), the `look-around` attention cues from realworld-worlds.md 4.2, and a mesh per tier. Animation is driven by simulation state (velocity, grounded, state names) and by the look's own random stream for gaze and blinks, never the simulation's stream (engine-flexibility.md 5.7).
- **Its body and numbers:** a preset in the catalogue (a `Thing` with a body mode, a shape and size in units, speed and jump stops, tags). When the model uses the creature, it copies the preset into the recipe as blocks, so the body is recipe data and the hitbox is set apart from the mesh, as every look is.

**Contract.** A creature never adds simulation data to the pack. Two games that use the tiger with different speeds are two recipes with different stats, and the same pack.

## 7. Levels of detail and 3D budgets

### 7.1 Per-tier detail

**Contract.** The look part carries a scenery set for each device tier in engine-review.md 7.3 (tier 1 laptops and recent iPads, tier 2 the iPad 7 and the N4000 Chromebook, tier 3 the Fire HD 8 class with software raster). Each tier's set has distance levels inside it, chosen by the renderer at draw time. Device tiers change only the look, so the sim part is identical on every tier and a game reviewed on one device plays the same on another (engine.md: tiers change only cosmetic budgets).

The tier set is chosen by the tier probe the renderer already runs, and steps down at run time as it does today. That's a look change only. In a live session the seat's frame rate and rollback profile stay fixed when its scenery set steps down, until the session ends (live-play.md section 5.3, proposed there). A pack that can't meet tier 3's lines can mark `supported: false` for tier 3 in its manifest; the studio then says so before a kid picks it on that device, and a game set in it shows its cover and an explanation there instead of starting. **Proposed (pending Naib)**, until tier 3 is measured.

### 7.2 The outline pass

The spike's toon look draws an ink outline as a back-facing copy of each outlined part (`.scratchpad/options/d3-spike/app.js`), so an outlined mesh costs about twice its triangles and draw calls. The budgets count outline geometry in the totals.

**Proposed (pending Naib):** a per-tier outline setting: `all` on tier 1, `near` on tier 2 (characters, props and scenery in the nearest distance level), `off` on tier 3. A realistic pack's finish may not want outlines at all; the setting is a ceiling, and the finish decides inside it.

### 7.3 Budget lines for `budgets.toml`

These are **starting values to measure**, set from the spike's desktop numbers and the tier table, not from any device run. The spike drew 25 to 673 draw calls and 18k to 283k triangles per frame on this Mac; those set the tier 1 scale and nothing below it. WPK-3 measures them on the resource profiles of build-plan.md 6.10 and replaces them with measurement plus a margin, with the first library pack and one game in it, as build-plan.md 6.8 does for size lines, checked on the family devices. They live here until then, and join `budgets.toml` (build-plan.md section 6.8) once those measurements are in; only the `pack_sim` memory row is in `budgets.toml` now. Every `_mb` line, here and in `budgets.toml`, counts in units of 2^20 bytes.

```toml
[render3d.tier1]            # per frame, everything drawn including outlines; to measure
triangles = 300000
draw_calls = 400
outline = "all"             # all | near | off
mesh_mb = 64                # decoded vertex and index data resident for the loaded pack, 2^20 bytes
download_mb = 32            # compressed pack look part for this tier, first view plus streamed, 2^20 bytes

[render3d.tier2]
triangles = 120000
draw_calls = 150
outline = "near"
mesh_mb = 24
download_mb = 16

[render3d.tier3]
triangles = 40000
draw_calls = 60
outline = "off"
mesh_mb = 8
download_mb = 6

[pack]                      # pack format limits; the sim part is the same on every tier
sim_part_mb = 2.0           # in 2^20 bytes; the binding limit on sim.bin and its in-arena size (4.3)
shapes_per_space = 4096     # boxes plus hulls
hull_vertices = 64
hull_faces = 124            # follows from 64 vertices; stated so the validator checks it
heightfield_samples = 513   # per side
nav_cell_units = 0.5
light_presets = 4
seat_starts = 8
scenery_share = 0.7         # share of each render3d line the pack's scenery may use alone
first_view_s = 3.0          # time to first playable frame on the reference connection
```

`scenery_share` leaves the rest of each line for the game's own things, effects and HUD, so a pack that passes its gate alone still has room for a game. Pack textures count against the tier's look cache (96, 48 and 24 MB of 2^20 bytes, engine-review.md 7.3) rather than a line of their own. The sim part is loaded into both the play and review arenas, so the B13 memory table needs a `pack_sim` row in each tier's `[memory_mb]` table; at the cap it is a quarter of each of tier 3's 8 MB (2^20 bytes) play and review arenas, which is the first thing to check (4.3).

**To measure:** each line on the resource profiles and the family devices (build-plan.md section 6.10), with the first library pack and one game in it, at 60 Hz on tier 1 and 2 and at 30 Hz on tier 3. Whether WebGL2 3D at any useful detail runs on tier 3's software raster at all is the largest open number in this spec.

### 7.4 Review across tiers

**Contract.** The `look_review_key` gains the tier, because each tier draws different geometry. Look checks (flicker and z-fighting, clearance against drawn scenery, the hero reading clearly) run on every supported tier and every light preset, at pack build time. A recipe's look review then reuses the pack's results for the scenery and checks only what the game adds. Level-of-detail switches are part of the flicker check: a scripted camera pass crosses every distance boundary.

## 8. Build-time validation

**Contract.** These run in the Package phase of a background build (background-builds.md section 3) and again whenever the pack store accepts a pack. A pack that fails any of them isn't stored, so a recipe can never pin it.

Format:

- The manifest validates against `wishbox-pack/1`, every listed file exists with the listed hash and size, and the three hashes recompute.
- `sim.bin` decodes under 2.4 with no bytes left over: every section's byte length matches its records, records are sorted with no duplicates, every value is in its range, unused bits are zero, and the file and its in-arena size are within `sim_part_mb` (4.3). The file holds no floats, so there is no −0 or NaN to check in it; the loader's f32 results are checked finite by running the loader.
- Every anchor in each manifest space's `anchors` is in that space's anchor section of `sim.bin` with the same kind and point count, every route in its `routes` is a path line there with the same closed flag and point count, and the other way round. Each manifest space's `kind` and `bounds` equal its `sim.bin` header.

Collision:

- Only heightfields, boxes and hulls appear; shape counts, sample counts, hull vertex and face counts, and extents are within `[pack]` and 4.2.
- Every face plane is recomputed from its face's vertices by the integer rule in 2.4 and equals the stored one exactly. Every hull is convex, checked exactly in integers: each face's own vertices satisfy normal · v = offset, every other vertex satisfies normal · v < offset, and the faces together form a closed surface in which each edge belongs to exactly two faces.
- No box or hull is thinner than the kernel's minimum collider thickness, measured as 4.2 defines it: half extents of at least 0.125 units, and a hull width of at least 0.25 units along each face normal. The heightfield is checked by cell size instead. Every shape and the heightfield fit inside the space's bounds and the 4,096-unit level bound (kernel-contracts.md 1.5).
- Coverage: every walkable surface drawn in the tier 1 scenery has collision under it, sampled on a grid, at 100%, the playability threshold in background-builds.md section 4. Drawn geometry that a hero could stand on with no collision under it fails.
- Clearance: the creature presets' bodies, moved along every route and every authored jump at 120 Hz sampling, don't intersect drawn scenery beyond a tolerance, so what the kid sees matches what collides.

Anchors and navigation:

- The standard anchors exist (5.1); `seat-starts` has 8 points on walkable ground with room for the largest creature preset.
- Every anchor point and every route is reachable from every `seat-starts` point on the navigation grid, and the bot reaches each in a scripted run (the blockout gate in background-builds.md section 3, run again on the final pack).
- Fairness: for n from 2 to 8, the first n start points have path lengths to `open-ground` and `goal-spots` within a band of each other. **Proposed (pending Naib):** within 10%.
- The stored navigation grid equals one rebuilt from the collision.

Determinism:

- Loading the pack in a clean engine build on two targets of the determinism matrix gives the same state hashes over a sample game's tape, which is the "determinism hash stable across two runs" check in background-builds.md section 4.

Look, per supported tier:

- The `render3d` lines at `scenery_share`, `mesh_mb` and `download_mb`, and the frame time thresholds in background-builds.md section 4.
- Flicker across a scripted camera pass, per light preset, including LOD boundaries.
- Every credit has a source and a licence on the allowlist. Packs built from OpenStreetMap carry the attribution its licence requires, and the pack's card shows it.

Places:

- A pack of a real place covers public centres and landmarks only, never a home or a private address, as background-builds.md section 2 already refuses at the brief.

## 9. What this changes in other documents

This spec doesn't edit them. These are the rows for the owners of those files. Status 2026-12-24: applied in the files named (build-plan.md, things-and-players.md section 8, kernel-contracts.md sections 2.2, 2.6 and 4.2, live-play.md section 6), with one exception: the `[render3d.*]` and `[pack]` sections stay in section 7.3 here until the resource profiles measure them (build-plan.md 6.10), and build-plan.md 6.8 says so; only the `pack_sim` row is in `budgets.toml` now. The table stays as the record.

| Where | Change |
|---|---|
| build-plan §3.1 | `pins` gains `worldPack?: { id, hash, sim }` (3.1); `look` gains `light` |
| build-plan §3.3 | `simHash` covers `pins.worldPack.sim` and pack spaces' `layout.version`; `pins.worldPack.hash` is look; `look_review_key` gains the tier; add the three pack hashes (3.2) |
| build-plan §6.8 | a `pack_sim` row in each memory table (applied); `[render3d.tier1]` to `[render3d.tier3]` and `[pack]` (7.3) join `budgets.toml` when the resource profiles measure them (build-plan.md 6.10), and until then 6.8 points here |
| things-and-players.md 8.1 | the `layout.version` comment in the `Space` type and the last bullet of 8.2 both say a pack space's version is "the pack's content hash"; they become the pack's sim part hash (`PackSimHash`), so look-only rebuilds don't change `simHash`, and `resolved` for a pack space is a reference (3.3). Applied; the two specs now agree |
| kernel-contracts.md 2.2 | hulls in the static layer have at most 64 vertices and 124 faces, with integer face planes converted to f32 at load by a fixed rule; boxes rotate about y only, stored as a direction (2.4, 4.2) |
| kernel-contracts.md 4.2, build-plan §3.4 | `load` takes a second buffer, `pack_ptr` and `pack_len`, for `sim.bin`, in `sim.wasm` and `review.wasm`; new load errors `pack-missing`, `pack-unexpected` and `pack-space-missing` (3.4) |
| B12 | the pack buffer is copied into the arena inside `load`, so the zero-allocation-after-load test covers pack recipes; add a pack recipe to its corpus |
| kernel-contracts.md 2.6 | the `free` space kind id is the "free area" column, which the table could say in its header; pack spaces are `heightfield` or `free`, and reject `plat2d` and `free2d` with `mode-space-incompatible` until 2D slices exist (4.1); water drag gets the unit in 2.4 |
| background-builds.md §3, §4, §8 | the Package gate runs section 8 of this spec; build order step 1 points here |
| realworld-worlds.md §5 | step 1, the pack format, is this spec; §7 question 1 is answered by H10 and H12 in plan-review |
| eng B13 and the memory table | `pack_sim` in play and review arenas; pack textures inside the look cache |
| Hosting ADR (M5) | the `Session` object fetches `sim.bin` by hash at session start; confirm Worker memory and fetch limits |
| Catalogue | creature presets, the surface tag list, and the standard anchors (5.1, 6.2) |

The review's calendar finding (H12) suggests building the first packs by hand with an agent CLI before the job runner exists. That fits this spec: a hand-built pack still has to pass section 8 before a recipe can pin it.

## 10. Open decisions

ADR 015 (2026-12-31) adopts items 1, 2, 7 to 9, 11 and 13 to 18 as written. Items 3 to 6, 10 and 12 stay Proposed (pending Naib), and agents build against them until Naib decides.

Proposed defaults agents build against until Naib decides:

1. **File formats.** glTF 2.0 with meshopt geometry and KTX2 textures (2.1).
2. **Surface tags.** `ground`, `wall`, `roof`, `climbable`, `slippery`, `deep` (2.3).
3. **One pack per recipe**, mixed with generated spaces if needed (3.1).
4. **Look-only pack updates** applied by the server at next open; sim changes offered, never applied (3.5).
5. **3D only at first, enforced by validation.** `plat2d` and `free2d` in a pack space fail with `mode-space-incompatible`; 2D slices of a pack come later; a 2D request in a pack gets a library world (4.1).
6. **Shape limits.** Heightfield at most 513 × 513 samples with cells of at least 0.25 units; boxes rotate about y only; hulls at most 64 vertices (so at most 124 faces); at most 4,096 shapes per space, each at most 64 units across (4.2). These are ceilings under `sim_part_mb`, which binds first (4.3).
7. **Water drag unit.** u32 in 1/65,536 per second, the fraction of relative velocity removed per second, until kernel-contracts.md defines one (2.4).
8. **Standard anchors.** `seat-starts` (8 points), `open-ground`, `high-ground`, `hiding-spots`, `goal-spots` in every pack (5.1).
9. **Navigation grid.** Cells of 0.5 units, walkability for a 0.4-unit body (5.4).
10. **No dragging pack geometry** in the first version (5.5).
11. **Light presets.** At most 4 per pack (6.1).
12. **Tier 3 support.** A pack may be marked unsupported on tier 3, and the studio says so (7.1).
13. **Outline per tier.** `all`, `near`, `off` for tiers 1, 2, 3 (7.2).
14. **The 3D budget lines and `[pack]` limits** in 7.3, all to measure.
15. **Start-point fairness band.** Path lengths within 10% (8).
16. **Region shapes.** Convex vertical prisms of 3 to 32 vertices, and region anchors as unions of 1 to 16 of them (2.3, 2.4).
17. **Path line length.** 2 to 1,024 points for an open line, 3 to 1,024 for a closed one (2.4).
18. **Navigation layers.** At most 4 walkable heights per grid cell (2.4).

Still open, owned elsewhere:

19. **Which places first** (realworld-worlds.md section 7, question 2).
20. **Who approves a library pack's last gate** (background-builds.md section 9, question 3).
21. **Decided (Naib, 2026-12-31, build-plan.md O26, ADR 015):** packs don't ship in R0, which uses library worlds and generated spaces. WPK-1 to WPK-4 are built in M4, ahead of the job runner.
22. **The realistic finish's name.** realworld-worlds.md section 6 makes it a finish beside `ink`, `bold`, `soft` and `toon3d` without naming it.

To measure in Phase 0 or the unit that builds it: every line in 7.3 on the resource profiles and the family devices (build-plan.md 6.10), hull against box sweep cost (4.2), step cost at the shape cap (4.2), navigation grid size and bake time (5.4), `sim.bin` size for a city block and a jungle (4.3), whether a quarter of the tier 3 play arena leaves room for a full game (4.3), whether 3D runs usefully on tier 3's software raster (7.3), and the build time and cost of the first pack (background-builds.md section 7).
