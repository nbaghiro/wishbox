# Mechanics as code

How the model should express game mechanics the engine doesn't have yet. Written 2026-12-22
as a proposal, and updated 2026-12-24.

**Status: rationale.** This page is kept for the reasoning behind model-written modules, not as
a format. The proposal was to run TypeScript modules in QuickJS compiled to WebAssembly. Naib
decided otherwise (build-plan.md D3): the model writes a strict TypeScript subset against a
generated `.d.ts`, and we compile it to the engine's own bytecode, with no QuickJS. Sections 1,
2 and 4 below remain as rationale, as build-plan.md section 2.4 says. Sections 3, 5 and 6 are
rewritten to say what was decided and where the format now lives:

- **The module format** is build-plan.md section 3.5, as amended by
  [spec/modules-and-blocks.md](spec/modules-and-blocks.md): needs and bindings instead of a
  writes list, `attach: "instance" | "game"` with the owner in the recipe entry, handlers
  `onStep`, `onSteer`, `onInput`, `onContact` and `onEvent`, and probes as recipe data on the
  module's entry.
- **Where modules sit** is engine-flexibility.md section 5 and build-plan.md D20 and D21: most
  mechanics are combinations of the eleven generic blocks, and a module is the escape hatch for
  logic the blocks can't express.

Where this page and those disagree, they win.

## 1. The problem with the old rule language

The engineering design (eng section 5) gave the model one small language for traits:
parameters, state, event handlers and probes, with no loops, no recursion and no strings,
lowered to a bytecode that a Rust interpreter runs. The restrictions bought a lot. Every
handler had a worst-case cost known at compile time, declared writes were checked statically,
and the verifier was small.

They also capped what kids can ask for. The Y demo already hit it: the ice puzzle needs "keep
sliding until something stops you", which is a loop, and it had to be marked missing. Most of
the families in `game-taxonomy.md` that we hadn't built yet needed more of the same. Tower
defense needs pathfinding, puzzles need search, story needs strings, and grow and care needs
lists of things over time.

A custom language also works against the model. Code models do measurably worse on languages
with little training data than on Python, Java or TypeScript (Joel, Wu and Fard's survey;
Giagnorio et al., "No Silver Bullet"). A language we invent has no training data at all, so
everything the model knows about it comes from the prompt.

**Since then.** The generic blocks took over much of what this section asked modules for.
Pathfinding and flow fields are kernel queries, story is a Graph block, lists of things over
time are Slots, Stats and Schedules, and choice text is checked `VisibleText`. What's left for
modules is logic no block expresses, such as a loop ("slide until something stops you"), a
search, or a running average (modules-and-blocks.md section 8). The argument about training
data still holds for that remainder.

## 2. What the representation has to do

Eight requirements, in rough order of weight:

1. **Expressive.** Any mechanic a kid can describe should be writable: loops, functions,
   lists, small records, search.
2. **Fluent for the model.** It should be a language models already write well, with a spec
   format they read well.
3. **Checkable before it runs.** Mistakes come back to the model as precise errors it can fix
   in the same turn, before the kid sees anything.
4. **Safe.** Shared games run on other families' devices, so a module can touch only what it
   declares, and nothing outside the game.
5. **Deterministic.** The same inputs give the same game on every device and on the server.
   Lumen's verdicts, replays, versions, remixes and online play all depend on it.
6. **Bounded.** A module can't freeze a game, whatever it contains.
7. **Controllable from chat.** Every value a kid might want to change is a named parameter,
   so "make the goose slower" changes a number and recompiles nothing.
8. **Fast enough.** Mechanics run every step at 60 Hz on low-end tablets, and Lumen steps
   games many thousands of times per review.

The proposal listed strings under the first requirement. The decided subset has no run-time
strings: text on screen comes only from keys declared in the module header and checked like any
other `VisibleText` (build-plan.md E11).

## 3. What was decided: a TypeScript subset compiled to our bytecode

The model writes **mechanic modules** in a strict subset of TypeScript, against an API that the
engine describes in a generated declaration file. Three parts of the proposal survived, and the
runtime changed.

### The spec is a `.d.ts` generated from the engine

This part stands as proposed. The API registry in `crates/script` (names, argument types,
costs, capabilities) generates `wishbox-mechanics.d.ts` for each API major, with a doc comment
on every type and function. That one source serves as:

- **the model's reference:** the index goes in the prompt, and full declarations come through
  the `schema` tool;
- **the type checker's input:** `tsc --strict` checks the module against it;
- **the compiler's and verifier's API table,** so the compiler, the verifier and the cost table
  can't disagree about what exists or what it costs;
- **documentation for engineers.**

Because it's generated, it can't drift from what the engine actually does. Type errors are
also the errors that matter: Mündler et al. (PLDI 2025) found that 94% of compilation errors
in model-written TypeScript were type errors. Type-constrained decoding cut compile errors by
more than half in their tests, which is an option later if we run our own decoding.

### A module

The ice slide, in the decided format. API names other than those in build-plan.md section 3.5
and modules-and-blocks.md (`ctx.grid.cellOf`, `ctx.grid.dirOf`, `ctx.move.busy`) are
illustrative; the registry defines them.

```ts
import { mechanic, param } from "@wishbox/mechanics";

export default mechanic({
    name: "ice-slide",
    about: "The hero keeps sliding until something stops it",
    attach: "instance",
    params: {
        speed: param.stops([4, 6, 8, 12], 8, "How fast you slide"),
    },
    needs: {},
    state: {},
    reads: [{ field: "grid", of: "self" }, { field: "position", of: "self" }],
    inputs: ["left", "right", "up", "down"],
    moves: {},
    random: [],
    says: {},

    onInput(ctx, self, action) {
        if (ctx.move.busy(self)) return;
        const dir = ctx.grid.dirOf(action);
        let cell = ctx.grid.cellOf(self);
        let cells = 0;
        while (ctx.grid.open(ctx.grid.step(cell, dir))) {
            cell = ctx.grid.step(cell, dir);
            cells = cells + 1;
        }
        if (cells > 0) ctx.move.moveCells(self, dir, cells, self.params.speed);
    },
});
```

The source never names a recipe id. Its entry in the recipe says what it runs on and holds its
probe as data (modules-and-blocks.md sections 2 and 6):

```json
{ "id": "ice-slide", "source": "<hash>", "on": { "kind": "thing", "thing": "penguin" },
  "params": [ { "id": "speed", "value": 8 } ],
  "bind": [],
  "probes": [ { "id": "slides-to-the-rock", "says": "probe-ice-slide",
                "tape": "mark start; tap right; wait 2s",
                "expect": "at(end, distance(penguin, mark:start) > 1.5)" } ] }
```

Without the module, one tap moves the penguin one cell, which is 1 unit (kernel-contracts.md
section 1.1), so the probe fails as ablation requires. With it, the penguin slides at least two
cells wherever the layout leaves room, which the model checks against the real layout with the
`probe` tool. The speed stops are in cells per second, which are units per second.

Every module has the same parts: whether it attaches to an instance or the game, named
parameters with stops and kid-facing labels, declared state with capacities, its needs (the
stats, slots, machines, events, templates, selectors, tags and anchors it uses, bound in the
recipe), the kernel fields it reads, the inputs and moves it declares for Lumen's search, its
named random streams, its text keys and its handlers. Most mechanics are 20 to 80 lines.
modules-and-blocks.md sections 8 and 9 have two full examples: a goose that learns where the
hedgehog goes, and a cauldron that scores by counting colours in a slot.

### The subset

build-plan.md section 3.5 and C1 to C8 define the subset. In short:

- **State is declared with capacities** and laid out in the module's fixed block in the arena.
  No module-level `let`, no closures kept between steps, no globals and no heap, so snapshots,
  rewind, replays, versions and rollback keep working.
- **No ambient world.** No `Math`, `Date`, timers, `fetch`, DOM, `eval`, classes, `try`,
  `async`, generators, `any` or imports other than the API. Randomness comes from named streams
  declared in `random`, and maths from `ctx.math`, which is `libm` through the kernel.
- **Blocks through needs, kernel fields through reads.** A module touches stats, slots, states
  and events only through needs bound in the recipe, each with an access and a scope, and the
  API checks every call. Every call that equals a vocabulary action behaves exactly as that
  action does in a rule (modules-and-blocks.md section 3.1).
- **Movement only through commands:** `impulse`, `channel`, `override`, `towards`, `teleport`,
  `tween` and `moveCells`, applied in the Movement phase with collision. There is no position
  write.
- **No run-time strings.** Text on screen is `ctx.say(key, vars)` with keys declared as
  literals in the header.
- **The slot-machine lint stays,** extended to blocks: a module with `random` can't call reward
  APIs from input handlers, and the path lint over rules treats it as a random node
  (rules.md section 10.1).
- **Loops, local functions, lists and records are allowed.** That was the point of the change,
  and it survived the move to our own bytecode.

### Running it

The kernel (Rust in WebAssembly) keeps everything heavy: physics, collision, spatial queries,
pathfinding, rendering, audio. Modules make coarse calls into it, such as "nearest foe within
3 units", "cast a ray" or "find a path", so time spent crossing the boundary stays small.

`packages/mechanics` compiles the module to bytecode on the server, and `crates/script` verifies
the bytecode at load and interprets it inside `sim.wasm`. Clients never supply bytecode; it's a
cache keyed by the source hash and the compiler build. This is what replaced the proposal's
QuickJS runtime:

- **One build everywhere.** The interpreter is part of the same `sim.wasm` on every browser, in
  Node on the server and in workerd for live play, so determinism doesn't depend on a second
  JavaScript engine.
- **Exact fuel.** Every opcode has a fixed cost, and list helpers and kernel calls charge by
  the work they do, against a per-module budget per step (C3). The proposal counted
  instructions in QuickJS's interrupt handler, which was coarse and missed built-ins.
- **Faults are terminal** for the instance (D12). The proposal paused a module that ran out of
  fuel; the decided design ends the run and the builder says so in plain words.
- **Admission is measured** (C5). A module is admitted with its version's review: every spawner
  filled to cap, every list at capacity, every parameter at its extremes and random kid input
  for the level's time cap, with fuel fitted to a cost model. The play-time fuel limit stays as
  the hard stop.

The review findings that applied only to QuickJS (interrupt polling, NaN handling, built-ins,
maths and formatting, realm hardening) went with it (build-plan.md section 2.3). Their tests
still exist in the forms listed in C3, C4 and C6, because the same failures could come back
another way.

### What happens on a chat turn

1. The kid asks for something the blocks can't express: "the penguin slides until it hits
   something". The plan step marks the need as a module, after checking parameters, presets and
   new combinations of blocks (engine-flexibility.md section 7.2).
2. The router picks the `mechanic` class (releases-and-turns.md section 2.1). The model looks up
   the API pieces it needs and writes the source and the recipe entry, with its probes.
3. `check` runs the type check, the subset lint and the verifier. Errors go back to the model.
4. `probe` runs each probe on the current draft with and without the module. A probe counts
   only if it passes the first run and fails the second (modules-and-blocks.md section 6.2).
   A failing module goes back to the model at most twice, then it's rejected.
5. Lumen reviews the version, with the module's writes in its effect graph through their needs
   (lumen-composed.md section 3.3), and admission measures fuel.
6. The kid sees the change. Its parameters appear as card lines and as things the kid can
   change by asking, and the source is stored with the version like any other part of it.

Most turns never reach step 2. Changing a value, a look or a level is an op on data, and most
new mechanics are new combinations of blocks.

## 4. Why not the alternatives

This section is the rationale as written on 2026-12-22, with one row added for the proposal
itself.

| Option | What it gets right | Why not the main path |
|---|---|---|
| The eng 5 rule language | static cost bounds, small verifier | no loops or strings, and no training data, so unplanned mechanics can't be written |
| QuickJS in WebAssembly (this page's original proposal) | real JavaScript semantics, an existing interpreter, interrupt-based metering | replaced by D3: coarse fuel, state outside the arena, NaN and built-in behaviour to pin, and a second runtime to harden. Our own bytecode gives exact fuel and fixed-size state |
| Free JavaScript (how most AI game makers work today) | anything goes, models write it fluently | no determinism, no sandbox, no versions as data, nothing for Lumen to check, and later edits tend to break earlier ones |
| Luau | built for sandboxed UGC at Roblox scale, fast interpreter, gradual types | models write less of it than TypeScript, it has no declaration-file equivalent, and the WebAssembly builds are early (a C++ build or the new pure-Rust ulua). The strongest fallback |
| Rust modules | fastest, same language as the kernel | models are less reliable in it, and compiling takes seconds to minutes per turn |
| AssemblyScript | TypeScript-like and compiles straight to WebAssembly | its types and semantics differ from TypeScript in ways that trip models. Better as a later compile target for proven modules |
| Hardened JavaScript (SES) in the browser's own engine | JIT speed | no instruction metering, so an endless loop can only be stopped by killing the worker; its docs say compartments don't protect against memory exhaustion; and behaviour can vary between engines |

## 5. How modules fit the rest of the system now

- **Blocks first.** A module is the fourth thing the model tries, after a parameter, a preset
  and a new combination of blocks (engine-flexibility.md section 7.2). The cap of eight modules
  per game stays as a budget.
- **Rules reach modules only through events.** A rule emits an event the module binds, and the
  module's `onEvent` runs in a fixed module pass inside the Rules phase. No rule calls a module,
  no module runs a rule, and a module never claims `win` or `lose` (modules-and-blocks.md
  section 4).
- **A module can steer like a behaviour.** A state's behaviour list can hold a module entry,
  whose `onSteer` returns a desired movement (modules-and-blocks.md section 4.3).
- **Removing a module always leaves a valid recipe,** which is what probes and Lumen's in-game
  ablation rely on (modules-and-blocks.md section 5.4).
- **Lumen** reads module writes through their needs: a `change` need with a sign and a bound
  keeps a goal in the checkable subset, and sign `any` makes the stat untracked, so the claim
  is Sampled (lumen-composed.md sections 3.3 and 6). Declared inputs and moves join Lumen's
  search (C9).
- **The recipe** stores module source and the API major. The compiled output is a cache, and
  the server never accepts it from a client.
- **Graduation.** When a module turns up in many games, an engineer can promote it into the
  vocabulary as a new atom, rewritten in Rust with the same parameters
  (engine-flexibility.md section 5.5, item 4). This is how the engine grows from what kids
  actually make.
- **Art** doesn't follow this pattern in the pilot. Draw modules, effect modules and shaders are
  out of the pilot and out of the model's slices (build-plan.md D15).

## 6. What still needs measuring

The proposal's two unknowns were the speed of QuickJS against V8 and how reliably the model
writes modules. The first is moot, since QuickJS is gone. What has to be measured now:

1. **Interpreter cost.** The Phase 0 mechanics spike (build-plan.md P0-4) builds the subset
   compiler, the verifier and the interpreter, ports three demo mechanics (the ice slide, the
   owl's sleep, chase and bored states, and the tower's support) and measures per-step hashes
   across Node and three browser engines, fuel counts on every target, the cost of a module in
   a Lumen review, and the size the interpreter adds to `sim.wasm`. modules-and-blocks.md
   section 4.5 adds the cost of the module pass on the tier 3 profile.
2. **Model reliability.** P0-4 also has the model write five mechanics we don't have (a conveyor, a
   magnet, a tower that shoots the nearest foe, a pet that gets hungry, and a door that opens
   after a sequence of switches) from the `.d.ts` and the three examples, and records how
   many pass on the first try and within two repairs. The blocks spike (releases-and-turns.md
   section 7) measures the other half: how many open-ended requests need a module at all. How
   often the model's first probe passes ablation isn't a spike measurement, since the spike has
   no ablation and runs probes only if P0-4's compiler is ready; it's first measured with
   MEC-4's probe runner (modules-and-blocks.md, the "To measure" list after section 11).

If the model struggles with modules, the problem is in the API design or the examples first,
and that's cheaper to fix than a language. If the blocks spike shows that many requests need
modules, the answer is more blocks, atoms and presets, since modules are meant to be rare.

## Sources

- [Mündler et al., Type-Constrained Code Generation with Language Models (PLDI 2025)](https://arxiv.org/abs/2504.09246)
- [Joel, Wu and Fard, A Survey on LLM-based Code Generation for Low-Resource and Domain-Specific Programming Languages](https://arxiv.org/html/2410.03981v3)
- [Giagnorio et al., Enhancing Code Generation for Low-Resource Languages: No Silver Bullet](https://arxiv.org/html/2501.19085v1)
- [Shopify, JavaScript in WebAssembly for Shopify Functions](https://shopify.engineering/javascript-in-webassembly-for-shopify-functions) and [instruction limits](https://shopify.dev/docs/apps/build/functions/optimize-instruction-counts)
- [Svix, moving transformations from V8 to QuickJS](https://www.svix.com/blog/improving-transformations/)
- [quickjs-wasi](https://socket.dev/npm/package/quickjs-wasi)
- [Luau sandboxing](https://luau.org/sandbox), [Luau performance](https://luau.org/performance), [ulua](https://users.rust-lang.org/t/ulua-pure-rust-implementation-of-the-luau-language-with-jit-and-webassembly/142724)
- [SES / Hardened JavaScript](https://github.com/endojs/endo/blob/HEAD/packages/ses/README.md) and [MetaMask Snaps execution environment](https://docs.metamask.io/snaps/concepts/execution-environment)
