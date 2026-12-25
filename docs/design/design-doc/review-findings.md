## engine

Lumen verification review (sections 8, 9.6, 14.2). I read chapters 00 to 21, engine.md, engine-review.md and qa-starter-games.md, and checked claims against .scratchpad/engine.js and lumen.js. No files were edited. There are 13 findings, most severe first.

1. "Finishable" is defined too weakly for what the cards promise (8.1, 8.4, 8.6)
- The rule is: "finishable only if the planner wins on at least one reviewed seed", and "a child never plays a configuration Lumen never ran". There are three ways this fails.
- (a) Seed mismatch. The reviewed seed set can include seeds where the planner did not win. A child served one of those may get a level that cannot be finished.
- (b) The RNG depends on input. If a spawner draws from the one simulation stream when an event fires (touch, pressed, a trait's `spawn`), then which draw goes to which spawn depends on the order of events, which depends on the player's inputs. A child's run on seed s therefore visits configurations Lumen never ran. "Seed" fixes the starting state, not the configuration.
- (c) Dead ends. One winning tape from the start shows that a path exists. It says nothing about states a child can reach and then never finish from. Examples: an irreversible switch, a key used on the wrong door, treasure that can be destroyed or that a timer removes, a spawner that is already at its cap, a plant watered into a position that blocks the route.
- Fix (a): the served seed set is defined as the seeds that have a winning tape. Store one tape per served seed.
- Fix (b): use counter-based randomness. Each draw is `splitmix64(hash(seed, entity_id, stream_tag, draw_index))`, so the k-th draw of a spawner does not depend on any other draw.
- Fix (c): make every gate primitive monotone as an engine invariant. Keys and counters only go up, doors only open, treasure cannot be destroyed, and losing a heart respawns the hero with gate state kept. Then any state reachable in the abstract graph still has the goal reachable, so a dead end is impossible by construction.
- Anything non-monotone (generated traits, timed treasure, consumable keys) gets a "may soft-lock" finding. In that case the planner also has to show the goal is reachable from each irreversible transition it saw, or the claim is downgraded to "sampled".

2. The treasure-gate verdict contradicts the blocking rule, and orienteering is the wrong tool (8.4, 8.9, 14.2)
- 14.2 says "planner collects 12 of 18 → Verdict: note". 8.9 lists "Treasure gate higher than the route collects" as a Note. But if the planner cannot collect 18, it never reaches the goal, so under 8.4 the version is not finishable and must Block.
- "Plans the cheapest tour" is prize-collecting TSP on a directed, time-dependent graph, which is NP-hard. 24 gems means 2^24 subsets times 24 nodes for exact DP, which does not fit 300 ms. No heuristic and no optimality bound is named.
- Lumen does not need the cheapest tour, only the largest number of treasures that can be collected on any walk from start to goal. With monotone gates (finding 1) that number is exact and fast:
  - Attach each treasure to the node, or to the jump edge, that collects it.
  - Compute strongly connected components (SCCs) of the reach graph. Within one SCC every node can reach every other, so all of its treasure is collectible.
  - Run a longest-path DP over the condensation DAG, weighted by treasure per component.
  - Repeat until nothing changes, adding edges as each gate's count is met.
  - This runs in O(V+E) per pass. The planner then orders pickups within each SCC with a greedy nearest-neighbour and confirms the run in the simulation.
- Verdict rule:
  - If even the over-approximate graph (finding 3) can collect fewer than K treasures, Block with "only M can be reached".
  - If the graph allows K or more but the planner fell short, Block with "Lumen couldn't find a way", with a budget note.
  - A Note is only for "the gate needs most of the treasure".
- "Lower the gate to what the planner collected" should use M, the true maximum, not a heuristic's count.

3. The reach graph is neither sound nor complete as written, and the doc doesn't say which one it needs (8.3)
- The doc says the envelope is "the region a jump can reach…; connected if the target's surface intersects the envelope without passing through a solid collider."
- An (x, y) region loses which trajectory produced which point, so "without passing through a collider" is not well defined. If the envelope region overlaps a collider:
  - Rejecting the edge loses real paths that go around it.
  - Accepting it creates edges no single trajectory can make.
- Things the envelope has to handle that the doc doesn't mention:
  - Run-up speed is limited by how much runway the source surface has.
  - Coyote time moves the take-off point past the edge.
  - Air control makes reachability a set over (x, y, vx, vy) states, not (x, y) points.
  - A low ceiling cuts the rise short.
- Evidence: engine.md's own measurement found reach() missed 16 of 903 edges against finer sampling.
- Fix: keep two graphs with stated roles.
  - Over-approximation, used only to prove a negative. Take maximum run-up, the full hold range and coyote time, and only count colliders that block the whole cross-section. If the goal is unreachable even here, the verdict "unreachable: needs 130 px, the cat jumps 112" is sound.
  - Under-approximation, used as the planner's edges. These are concrete input macros (run-up frames r, hold frames h, air-steer pattern a), each one checked in the simulation from a set of take-off x positions on a grid.
  - Anything between the two is "couldn't find a way", never "unreachable". The wording in 8.9 and the cards has to follow this split.

4. Treating moving foes as time windows makes the state space explode, and chasers don't fit the model at all (8.3)
- With windows on edges, the planner state has to include time modulo the hyperperiod lcm(p_i) of all foe periods. Seven foes with unrelated frame periods can give a hyperperiod of around 1e9 or more. "Searched lazily" doesn't bound positions × gates × phases.
- 6.6 also says foes "chase within a range". A chaser's position depends on the hero, so it is not a function of time and has no time window.
- Fix:
  - Make foe interaction local. For each edge, only foes whose swept area overlaps the edge's trajectory corridor matter, usually 0 to 2.
  - Use safe-interval path planning (SIPP). The state is (node, gate bitset, safe-interval index). Waiting on a platform is allowed while that platform is safe. The number of states is bounded by the sum of safe intervals per node, not by the hyperperiod.
  - Limit foe periods to a fixed set of frame counts (multiples of 30) so that local hyperperiods stay small.
  - Exclude chasers and foes driven by traits from the graph. The planner handles them only by search in the simulation, and their findings are "sampled".
  - State a hard cap on gate bits (for example 16 gates per level). Above it, review falls back to sampling.

5. The planner algorithm is not specified (8.4)
- The doc says it "searches over graph edges, executing each candidate jump in the real simulation from a snapshot, and stops at the first complete winning run". Missing:
  - Search order (best-first on graph distance to the goal? A*?).
  - How concrete states are de-duplicated. Simulation states are continuous floats, so without a canonical key, for example (node, quantised landing x, gate bits, collected set, safe-interval index), the search revisits near-identical states without limit.
  - Whether the planner may spend hearts. Some valid levels require taking damage, but 8.5 says it "never loses a heart".
  - How tapes are composed across snapshots.
  - Memory: a snapshot copies the whole world, about 100 KB or more at 2,000 entities, times thousands of expanded nodes.
- Determinism of the review itself is not covered. 6.7 forbids hash maps in simulation state, but the planner's open and closed sets also decide which tape comes out. Rust's default HashMap seeds its hasher randomly per process, so tapes and budget-limited verdicts would differ between runs.
- Fix:
  - Weighted A* over abstract states with the key above.
  - Tie-breaking on (f, g, node id, insertion sequence).
  - Only ordered or fixed-hasher collections in review code.
  - Snapshots kept at frontier nodes only, with interior states rebuilt from the tape prefix.
  - Termination is by work units only, and the doc should say so.

6. Client and server verdicts have no defined relationship, and the cache key is incomplete (8.10, 13, 17)
- The server deliberately uses more seeds and a larger budget than the client, so verdicts will legitimately differ. Yet 13 keys reviews by "recipe hash and engine version". That key lets client and server results, made with different seed sets and budgets, overwrite each other. 17 also sets a 99% agreement target over results that aren't comparable.
- Fix:
  - The client uploads its winning tape with the version, and the server replays it first. Replay is deterministic and cheap.
  - This gives an invariant: a client pass can never become a server block on finishability. If it does, that is a determinism bug and should page someone, not just be logged.
  - The expected disagreements are client "still checking" or "couldn't find" turning into a server pass, and difficulty bands moving. These are not bugs.
  - Key reviews by (recipe hash, engine build hash, rules-language version, review-config hash). The review-config hash covers seed set, budgets and bot-profile versions.
  - Measure the 99% target only on finishability, after tape replay.

7. The 300 ms client budget doesn't add up (8.2, 8.10, 1.2, 16.1)
- The doc says "the client runs the whole pipeline in a worker… within 300 ms on a tier 2 device".
- Kid-like bot runs (prototype numbers):
  - One run of Lantern Peaks is about 1,400 steps. The prototype's bot stepped at 6k to 11k steps a second, so a run took about 130 to 230 ms.
  - Even at 10 times faster in Rust, a sequential test that needs 10 to 40 runs is 0.13 to 0.9 s.
- Fix search: it re-runs the full pipeline for every candidate. The prototype's fix search took 1.3 s.
- Image classifier and OCR: these can't run on the client within that budget.
- Fix: the client tier is static checks, the graph, the planner (with tape) and the analytic fix proposals. Bots, re-verifying fixes and the look and picture checks run on the server or incrementally. 1.2 and appendix question 35 should be reworded to match.
- Also: the budget is in work units, so a tier-3 device takes longer in wall-clock time. Say explicitly that wall-clock only decides when to show "still checking" and never cuts the computation short with a different result.

8. Kid-bot statistics are underspecified (8.5, 8.6, 8.1)
- Stopping rule. "Sequential test until clearly inside or outside a band" is not defined. SPRT tests two point hypotheses, not bands. A true win rate near a band edge never stops.
  - Fix: use an anytime-valid confidence sequence on the win rate, for example a betting confidence sequence, or Clopper-Pearson with alpha spending.
  - Stop when the interval sits inside one band. At the budget cap (for example n=40, which gives about ±15% at 95%), report a two-band range.
- Comparing versions. Every edit re-runs the bots, so "hard for age band" warnings will flip on and off from noise.
  - Fix: use common random numbers, meaning the same bot-noise seeds for every version of a game, so differences between versions are paired.
  - Only raise "got harder" when a paired McNemar test passes at a corrected alpha, for example α/m across the warnings shown in a session.
- Scope of "1 in 13". The rule of three bounds failures under the bot-and-seed distribution, not under children's play. The cards say "problems rarer than about 1 in 13 may still exist", which overstates it. State the distribution.
- Viewport. "Partial view: sees only what is on screen" makes bot results depend on viewport size, but the camera is presentation (6.6) and screen sizes vary.
  - Fix: one canonical review viewport, pinned in the review config.

9. Trusting a generated trait's declared moves makes graph claims wrong (9.6, 8.3, 9.2)
- `moves:` is written by the model. A trait that writes or pushes `vel` on the player without declaring a move (a jetpack on `held`, say) makes the over-approximate graph claim "unreachable" when the goal can be reached. That gives a false Block, and the fix search then edits geometry for no reason.
- "Lumen treats each plant as a switch with two states" is also asserted, not derived. Growth is continuous, intermediate heights matter, and watering depends on a spawned drop reaching the plant.
- "Blocks any level whose only route needs [a bonus trait]" means running the planner twice, with and without the trait, and the doc doesn't count that cost.
- Fix:
  - If any linked trait declares a write to hero velocity, or a push, negative graph claims are turned off for that game, and the verdict can only be "found a way" or "couldn't find".
  - Build the envelope for a move by simulating its declared input pattern, never from its description.
  - Two-state abstraction only for core primitives. Generated entities are handled by simulation search.

10. The slider sweep doesn't support its claim and contradicts per-version review (9.6)
- The doc says: "sweeps each parameter's minimum, default and maximum… so a child moving a slider never needs a new review."
- Three points don't cover the values in between. Jump arcs hitting ceilings and wall-bounce strength can fail in the middle of a range.
- Two sliders interact, so 3+3 points don't cover the 2-D space.
- The sweep runs against the game as it is at generation time, and later edits invalidate it.
- Every slider value is a new recipe hash, so 7.4 and 8.10 review it anyway.
- Fix: quantise sliders to 5 to 7 stops. Each stop is a version reviewed lazily and cached by hash. Drop the "never needs a new review" claim. The sweep only sets the slider's outer bounds.

11. Fix search: how candidates are generated, ranked and re-verified is unspecified, and 14.2 reverts the child's request (8.7, 14.2)
- Generation:
  - Derive candidates from the cut. These are the edges from the reachable set to the nodes that block the goal, in the over-approximate graph.
  - Solve each one analytically, as engine.md planned: bisect on the envelope for the minimum ledge drop, the minimum gap reduction, or the jump strength needed.
  - Do not enumerate edits and run the full pipeline on each.
- Cost: re-verify only the top k (for example 4) with the planner and static checks. Bots and look checks on a chosen fix run afterwards, asynchronously.
- Ranking:
  - Add a penalty for undoing ops from the current turn. In 14.2, "Need 12 instead" directly undoes the "18 gems" the child just asked for, yet "local first, smallest" ranks it first.
  - Add a tiebreak that keeps other measured properties the same. QA finding 4 shows two valid fixes giving different treasure counts.
- Staleness: "ops recomputed against the current version" has no defined meaning when the child has edited the target. Store a fix as intent: generator, target ids and the constraint (for example "edge 5→6 feasible"). Run that generator again on the current version, re-verify, and drop the card if nothing passes.

12. Cache keys mix look and logic, and leave out review inputs (7.1, 7.5, 8.10)
- 7.1 says "a look change can never invalidate a review". But the version hash covers the whole recipe, `world` included, so any look edit misses the review cache. The contrast check does depend on looks.
- Fix: split the review in two.
  - Logic review, keyed by the hash of the recipe without world, looks and meta text, together with the engine build, rules version and review config.
  - Look review, keyed by the hash of world, looks, cast and the canonical viewport.
- Envelope cache: key by movement parameters, the engine build, and the set of linked traits that write hero velocity. Movement parameters alone are not enough.
- Bot-profile recalibration after the pilot must invalidate difficulty results through the profile version in the key.

13. Running out of budget has no verdict, and server determinism is not stated (8.9, 8.10)
- The verdict table has no row for the planner exhausting its budget. The client shows "still checking", but the server must give an answer too. engine-review.md had "too complex to check → block", and it was dropped.
- Fix:
  - Add a Block verdict "too complex for Lumen", with the recovery path (simplify the level, or the child's own winning tape replayed on the server).
  - Pin the server budget in the review config so the server verdict is a pure function of its key.
  - Have the static checks reject recipes whose graph size (nodes × gate bits × safe intervals) exceeds a cap before search starts. This closes the "300 wide platforms took 8.7 s" problem in engine-review.md.

## lumen

ANGLE: whole-design coherence and simplification. 16 findings, most severe first. All sections are in docs/design/design-doc/src/.

1. The server re-runs Lumen when it only needs to check the client's proof. The "playtest farm" can be removed. (5.1, 5.4, 8.2, 8.10, 13.1 ReviewVersion, 17.1)
- The claim: 5.4 says "The server's review, in the playtest farm, is the one stored". 8.2 says the server "repeats it with more seeds". 17.1 sets an SLO of "Server reviews that agree with the client verdict 99%".
- Failure: if the server uses more seeds or a bigger work budget, it should disagree whenever the extra work finds something. So the 99% SLO mixes up expected differences with bugs, and 17.2's "the disagreement is a bug report" is false. If the server instead uses the same seeds and budget, determinism (6.7) means its result is identical by construction, and re-running the planner, bots and fix search on every version is wasted work.
- Fix: treat finishability as a certificate. The server replays the winning tape for (recipe hash, engine version, seed) and compares the final state hash and the win event. That costs O(steps), milliseconds. It also replays the child's own winning tape (12.4). It runs the checks the client cannot run (text and picture classifiers). Difficulty stays a client-side note and is never a trust input.
- Run all of this at share time and on a version's confirm, inside the API's worker-thread pool. There is then no separate farm, and no "more seeds" disagreement class. 17.1's SLO becomes "certificate replays that verify: 100%". Any miss is a determinism bug.

2. The client review cannot do what 8.2 assigns to it within 300 ms, and Appendix B states the 300 ms as fact. (8.2, 8.8, 8.10, 15.3, App. B, 16.1)
- The claim: 8.2 says "The client runs the whole pipeline in a worker within a work-unit budget". That pipeline includes kid-bot sequential tests, fix search, OCR, an image classifier (8.8) and a Haiku meaning classifier (15.3).
- The evidence: the only measurement is from the JS prototype on an M3 Pro: review 224 ms, fix search 2,441 ms (engine.md). Tier 2 is a Celeron N4000, unmeasured. Appendix B still answers "The client review runs in a worker in about 300 ms".
- Fix: define the client review as only static checks, the reach graph and the planner tape. That is the only part with a 300 ms target. Bots and fix search run asynchronously with their own budgets. Look and text checks run on the server only. Restate Appendix B as a target until D2's devices measure it.
- A second defect: 8.5's bot "sees only what is on screen". Viewport size and DPR differ per device and per tier (12.6), and the camera is outside the hash (6.6). So bot results, and therefore client verdicts, differ by device. Fix: pin a canonical logical viewport, for example 960x540 world units, for every bot and review computation.

3. The version hash covers the look, so a look change invalidates the review. 7.1 claims the opposite. (7.1, 7.5, 13.2, 8.8)
- 7.1 says looks are separated "so a look change can never invalidate a review". But 7.5 hashes the whole canonical recipe, including world, meta.title and look ops, and reviews are keyed by that hash (13.2). "Make it night" therefore misses the cache and triggers a full review.
- In the other direction, 8.8's contrast and OCR checks do depend on the look.
- Fix: use two content hashes. playHash covers template, physics, level, prototypes without look ids, entities, rules and traits, and keys the planner, bot and fix results. lookHash covers world, look ids and strings, and keys the contrast, OCR and text checks. The version hash is H(playHash, lookHash). This is also what D8 needs: looks apply during play and rules wait.

4. Undo, card actions and conflicts are specified in three incompatible ways. (1.2, 5.2, 7.4, 10.2, 13.4, 13.5, 14.2, 14.5)
- (a) Undo. 1.2 and 5.2: "a sentence, a tap, a slider and an undo all become ops ... which make a new immutable version". 7.4 and 14.5: "undo moves the game's current pointer back ... no new review". 13.5 has no endpoint for moving the pointer.
- (b) Card actions. 10.1 and 14.2 say the card's ops "come with the request", but the Turn envelope's `{kind:"action"; card; action}` has no ops field. It is also unspecified whether the fix's ops are "recomputed on current version" on the client or the server.
- (c) Conflicts. 13.4 says "accepts the first version on a given base and returns a conflict for the second". That contradicts the version tree in 7.4, where several children of one parent are legal (branching after undo), and it breaks offline (12.8): two offline edits from the same base on two devices are both valid branches.
- Fix: versions are insert-only and never conflict. The client generates an id, n is assigned by the server, and the version is keyed by (game, parent, hash). The only contended state is `games.current_version`: update it with compare-and-swap (`expected_current`). Undo and restore are CAS pointer moves through a `PUT /games/:id/current` endpoint.
- Every client-originated change (knob, card, undo, offline) goes through POST /versions and never through /turns. Model turns are the only /turns path, and there the server creates the version itself and streams ops plus the expected hash. That removes the round trip in which the server sends ops, the client applies them, and the client POSTs them back to be re-applied.

5. "The turn service is stateless" contradicts per-game queues, resumable streams and idempotency. (5.3, 11.1, 11.2, 16.4)
- One queue per game, supersede and cancel, "the turn finishes and its result waits; the client resumes by sequence number", and "a retried request returns the same result" all need shared durable state. The design names no store for it, and no per-game owner when there are N replicas.
- Fix: a `turn_events(request_id, seq, payload)` table in Postgres for resume. Serialise per game with a `pg_advisory_xact_lock(game_id)` or a row lock on `games`. Idempotency through a unique `requestId` in `turns`. Supersede through a `superseded_by` column that the running handler checks between steps. For the pilot, one instance is enough. State that, and delete the "stateless, scales on concurrent streams" claim.

6. `link_trait` cannot be a core export, and the trait sandbox claim depends on the compiler, not on Wasm. (6.2, 9.4, 15.6)
- A Wasm module cannot compile or instantiate another module. `link_trait(game, module_ptr, len)` must be the host calling `WebAssembly.instantiate`, then placing the handlers in a funcref table the core exports, which the core calls via `call_indirect`.
- The interface leaves out (a) the exported table and slot allocation, (b) the metering counter, which must be a mutable global shared across modules or a memory cell (it is not in "world memory", so 6.3's "a snapshot is a copy of world memory" misses globals), and (c) what happens to the table and globals on `restore`.
- 15.6 says "a trait can write only its own state fields" while 9.4 says the module "imports the core's memory". Wasm has no protection below the memory level, so with imported memory that guarantee comes only from compiler correctness. It is checked only on probes against the interpreter.
- Fix: either (a) traits import no memory and use only capability host calls (get and set field by slot), which is a true sandbox and costs some speed, or (b) keep shared memory, and have the compiler emit every store as `base_of_own_columns + (idx & mask)` with the region asserted by a post-compile verifier pass over the emitted Wasm (not only probe agreement). State which, and remeasure the 30% figure under it.

7. Sliders: "a child moving a slider never needs a new review" is false, and it produces a flood of versions. (9.6, 5.2, 13.1)
- The sweep tests only min, default and max. Finishability is not monotone in movement parameters: a higher jump can bonk a ceiling or overshoot a one-way platform, and a lower gravity changes which arcs land.
- Each slider value is also a new recipe hash, which by 5.2 means a new version, and by 13.1 a ReviewVersion workflow.
- Fix: a slider commits one version on release, not per tick. Review the committed value, which is cheap with envelopes cached by movement parameters. Either drop the "never needs a new review" claim, or quantise each slider to K stops (for example 5), review each stop at generation time, and allow only those stops.

8. The cost arithmetic is wrong, the limits do not enforce the cost goal, and the risk is mislabelled. (2.1, 2.3, 2.4, 16.3, 17.4, 20.2)
- 16.3 says "three games a week with forty edits each would cost under a dollar a month". The section's own numbers give about 13 games x $0.08 to $0.20 = $1.04 to $2.60, plus 520 edits x $0.003 = $1.56, for $2.60 to $4.16.
- 17.4's defaults allow 200 turns a day x 30 x $0.003 = $18 a month (up to $36 at the 400 cap), plus 10 mechanics a day x $0.03 to $0.08 x 30 = $9 to $24. That breaks 2.1's "inside an $8 plan for a very active child".
- engine-review.md already computed $3.50 to $9 a month for a very active child once 5 to 10% of edits write traits. 20.2 still rates the cost risk "Low".
- Fix: enforce a per-child monthly dollar budget, not turn counts. The turn log already records cost per turn, so this is a running sum with soft and hard thresholds. Correct 16.3's numbers, and raise the 20.2 risk to Medium.

9. The delivery plan reuses one engineer's serial estimate as a team estimate, and its dependencies are out of order. (1.2, 19.1, 19.2, 20.3 D2 and D7, 20.4)
- 1.2 says "22 to 28 weeks for one engineer working with coding agents". 19.1 says "About 24 weeks with a team of four to five". The part sizes in production-plan.md (1 to 2, 2 to 3, 2, 2 to 3, 2 to 3, 3 to 4, 2, 3 to 4, 3, 2) sum to exactly 22 to 28 serial weeks for one engineer. The scope has since grown: Temporal, regions, the farm, OCR, the classifier, two renderers, a moderation console.
- Ordering problems:
  - Part 5's gate ("latency budgets met ... live") needs version storage and loading by version id (10.2), which is Part 7.
  - The layout tools and review.quick (10.7) need Part 3's envelopes on the server.
  - Part 3's gate needs tier 2 devices, but D2 buys them "before part 4".
  - Part 10's "Service levels met for two weeks in staging" plus family recruitment cannot fit in about 2 weeks.
  - D9's counsel review gates consent, and consent gates every pilot account, yet it sits in Part 9.
  - 20.4 says "if children rarely ask for new mechanics in the pilot, part 8 moves after sharing", but the pilot starts after both parts are built, so the pilot cannot reorder them.
- Fix: publish a dependency graph with a critical path: spec, then core, then envelopes and planner, then server-side engine host (tools and review.quick), then turn handlers, then builder. Move version storage early, start legal review in week 0, give per-person lanes, and replace the 20.4 item with a pre-pilot signal such as a request-log study from the prototype.

10. Delete these for a 50-family pilot. (5.1, 5.5, 6.11, 13.1, 13.6, 15.7, 19.2 Part 7)
- Temporal: six workflows, and ReviewVersion sits on the per-edit path. A Postgres job table (`SELECT ... FOR UPDATE SKIP LOCKED`, or pg-boss) with jobs made idempotent by (kind, key) covers durability, the 14-day share wait (a row with a `due_at` sweep) and the DeleteChild deadline.
- Multi-region (13.6): the pilot is one region. Keep a `region` column and the DPIA for the EU, and remove "regions" from the Part 7 gate.
- The physics build and Rapier (5.5, 6.11, 15.7, 16.2): out of pilot scope by 1.4.
- The separate API gateway (one Node service is enough).
- The playtest farm (see finding 1).
- Templates and movement traits outside D10: maze, runner, quiz, move.grid, move.topdown, move.autorun. Part 2's gate still says "five starter games".
- What is left: a client (TS host, Rust core, review worker), one Node service (SSE turns, versions API, embedded core in a worker-thread pool for layout tools, review.quick, probes and certificate replay, plus a job runner), Postgres, and object storage with a CDN.

11. The age bands disagree across sections, and uncalibrated per-age bots are built before there is data to calibrate them. (1.4, 8.1, 8.5, 9.8, 10.4, 15, Glossary, 19.2 Part 3, 20.4)
- Ages appear as: 7 to 12 (15), pilot 8 to 11 (1.4, D10), bands 7 to 8 / 9 to 10 / 11 to 12 (Glossary), bot profiles 7, 9 and 11 (8.5), "ages 8 to 10" (10.4 index), and text rules "11 and 12" (9.8).
- 8.1 and 10.4 show "kid-9 bot won 7/10", while 8.5 forbids age labels before calibration. Part 3's gate still requires per-age bots.
- Fix: one band enum, used everywhere. For the pilot, ship one parameterised noisy bot labelled "Lumen won N of 10" (20.4's own fallback). Record pilot tapes, and fit age profiles afterwards.

12. Claims stated as measured that are estimates or extrapolations. These break 00's own convention.
- 16.2: "Rapier measured 1.5 ms a step for 2,000 bodies, so physics games fit the same budget" on tier 2. That was measured on an M3 Pro from JS. A Celeron N4000 is several times slower single-threaded, against a 2 ms simulation budget.
- 6.12: "WebAssembly measured within 10% of native Rust on these workloads". That held only for B and C. Workload A, hand-written, is 6.5 ms against 5.8 ms (about 12%), and none of these are farm workloads.
- 6.1 and 1.2: "identical results on every supported platform". Measured only on V8, JavaScriptCore and native, only for + - * / sqrt and f32 rounding. Firefox, the Android WebView and libm were not measured.
- 6.1: "within 30% of hand-written Rust". 8.2 ms against native 5.8 ms is 41%; the 30% holds only against the Wasm baseline.
- 6.11: "a few milliseconds" streaming compile: not measured.
- App. B: "about 300 ms": a target.
- Fix: tag each number as measured (device, workload) or as an estimate.

13. Latency requirements are defined three times, with different numbers and percentiles. (2.1, 2.3, 16.1, 11.1)
- First words: 1.5 s (2.3, no percentile), against 1.0 s p50 / 2.0 s p95 (16.1).
- Simple edit: 6 s p90 (2.3), against 2.5 s p50 / 5 s p95 (16.1). The p95 is stricter than the p90.
- Client review: 300 ms (2.3), against 1 s p95 (16.1).
- First playable: 5 s p90 (2.3), against "first parts on stage" 3 s / 6 s (16.1), which is a different event.
- Fix: one SLO table, with an exact start and end trace event for each row (for example "end of STT final transcript" to "first frame of v1 rendered"), referenced from the other sections. State whether speech-to-text time is included.

14. "Ghosts as roles" puts UI personas into the architecture and adds no interfaces. (00 Conventions, 10.9, 11.1 progress, 14.3)
- 00 says "In the system each is a role". But Pages is "validation and the rules compiler" (10.9), while 14.3 shows "Pages is writing a rule", which is the Sonnet trait writer (Boo's handlers by 10.9). Fern and Wisp are libraries or classifiers, not components.
- Fix: remove the ghosts from the architecture sections. Keep one presentation mapping: an `actor` enum on the `progress` event, mapped to a ghost in the UI.

15. Trap recovery loops. (6.10, 17.2)
- "A trap restarts the instance from the last snapshot". Simulation is deterministic, and a held input often repeats, so restoring a snapshot taken a few steps earlier will usually trap again. 17.2 tells the child "The game restarts from a moment ago".
- Fix: on a trap, mark the version faulty, upload its tape, and move the current pointer back to the last version without a fault. Never resume the faulty version. Also say how a trap is possible after review (only on input the review did not cover), because the gates should treat that as a bug class.

16. Missing interfaces and non-functional requirements a principal will ask for.
- (a) The turn service must host the engine (layout.* "fit the hero's jump envelope", review.quick, trait probes in 14.3), but Fig. 5.1 and 5.3 do not show it. Define the server engine-host interface and its pool size.
- (b) Memory budget per instance and per tier (a Fire HD 8 has 2 to 3 GB of RAM, and Wasm memory never shrinks), plus a cap on linked trait modules per game.
- (c) A browser and WebView support matrix with minimum versions for the Wasm features and the wasm-unsafe-eval CSP.
- (d) RPO and RTO, and backups, for Postgres and object storage.
- (e) A maximum review work-unit budget per recipe and the "too complex to check" verdict (engine-review.md had it; 8.9 dropped it).
- (f) An auth model for /play/:bundle and family invites.
- (g) A `place` op generator version pin, so that a re-resolved place on the server cannot differ from the client's resolution.

No files were edited.

## rules

ANGLE: agents, turn runtime, services, data consistency (sections 5, 10, 11, 13, 14, 16, 17). Read 00 to 21. Pricing below is current Claude API list pricing: Haiku 5.5 $0.10/$0.50 per MTok, Sonnet 5.5 $2/$10 (cache read $0.10), Opus 5.5 $4/$20.

1. [Critical] The client-writes/server-confirms protocol rests on fragile hash equality and loses offline work (7.5, 13.4, 12.8, 2.3 Durability)
Claim: "On a mismatch it rejects the version, the client rolls back to the server's last confirmed version."
Failure: bit-identical TS output on both sides is not enough. The hash also depends on code that can skew between a cached client bundle and the deployed server: @ghosties/spec defaults and migrations, Fern's `place` generators (7.2 resolves them before a version exists), and the @ghosties/rules compiler, whose emitted .wasm bytes are content-addressed inside the recipe (9.x). Any deploy while a child has the builder open gives systematic mismatches. Offline is worse: v4 to v9 are made offline, v4 mismatches, and the rollback throws away five versions. That breaks "No version lost".
Fix: make the server authoritative for content, not just a checker. The client sends `{baseId, ops, clientHash, specVersion}`. The server applies the ops with the spec package named by `specVersion`. Keep the last N spec packages loaded, or return 426 and force a reload. The server stores the result under the server hash and returns it. The client adopts the server recipe whenever the hashes differ. A mismatch becomes a telemetry event with both canonical byte streams attached, not a rejection. Use RFC 8785 (JCS) as the canonical form instead of a bespoke one. JCS already fixes ES shortest round-trip numbers and UTF-16 key ordering, and it rejects -0, NaN and non-finite values. Put `specVersion` and `rulesCompilerVersion` in the hashed recipe.

2. [Critical] The conflict model contradicts the version tree; only the current pointer needs concurrency control (7.4, 13.4, 14.1, 14.5)
Claim: "The server accepts the first version on a given base and returns a conflict for the second; the second device then rebases its ops."
Failure: versions are immutable nodes in a tree that already allows branches, so two children of v3 are not a conflict. Rebasing is also ill-defined: `remove snowman-3` meets a sibling `move snowman-3`, `move by` deltas compound, and `place` re-resolution is non-deterministic relative to the new base. Undo/restore ("the pointer moves") is the actually contested mutable state, and the doc specifies no write protocol for it, offline or across devices. BuildFull has the same gap: it is "offered as v2" with parent v1 after the child has already reached v5, and nothing says whether accepting it discards v2 to v5.
Fix: drop rebasing. Accept every valid version as a node and give it a client-generated UUIDv7 id. Concurrency applies only to the pointer: `UPDATE games SET current_version=$new, ptr_seq=ptr_seq+1 WHERE id=$g AND ptr_seq=$expected`. On failure, the client shows "your other device changed this" with both branches. Assign `n` on the server; the client shows a provisional number. Upload offline chains in one batch in topological order. BuildFull results become a sibling branch from v1. Accepting one moves the pointer and leaves v2 to v5 reachable.

3. [High] "One queue per game" has no implementation across stateless replicas, and supersede has races (11.2)
Gaps: where the queue lives; how replica B learns that replica A is running game G's turn; what "cancelled if it hasn't produced ops yet" means atomically when the cancel arrives on another replica; whether cancelling aborts the upstream model HTTP stream (tokens are billed anyway); and what context the superseding turn gets. "No, make it blue" has no object unless the cancelled request's text is included.
Simpler design: no server queue. The client allows one in-flight turn per game. Supersede is client-side: cancel, then send a new turn whose `input` includes the superseded text. The server enforces correctness with a turn state machine in Postgres and the pointer CAS from finding 2.
Concretely: `turns(id, game_id, state)` with a partial unique index `ON turns(game_id) WHERE state IN ('running')`. Transitions are single-row CAS updates: `running→ops_emitted`, `running→cancelled`. Whichever commits first wins. The `ops` event is emitted only after the `ops_emitted` CAS succeeds. Cancel aborts the model fetch via AbortController and is delivered through the event log (finding 5) or a `LISTEN/NOTIFY` on the turn id.

4. [High] A chat turn right after a local edit references a version the server doesn't have (10.2, 13.4)
Claim: "The client never sends the recipe itself; the server loads it by version id."
Failure: a knob change makes v4 locally in about 100 ms, and the confirm POST is in flight (or queued offline). The child speaks, and the turn arrives with `versionId=v4`. The turn service can't load it, or worse, falls back to v3 and writes ops against a stale base. This is the normal fast path (knob then talk), not an edge case.
Fix: the envelope carries `{confirmedBaseId, pendingOps: Op[], pendingHash}`, and POST /turns confirms the pending chain inline before assembling context. This is one round trip and closes the race. The ownership check moves to `confirmedBaseId`.

5. [High] The SSE event log, idempotency store and the "result waits" buffer are not designed (11.1, 11.2, 11.3, 13.2)
Claims: "a reconnecting client resumes where it left off"; "A retried request returns the same result"; "the turn finishes and its result waits".
Gaps: no table or stream holds events, so a reconnect to replica B has nothing to read from A's in-memory stream. Undefined cases:
- a duplicate POST /turns arriving while the first is still running on another replica;
- the same requestId with a different body;
- the retention period for a held result;
- what happens when a held result's base is stale by the time the child returns.

Fix: `turn_events(turn_id, seq, kind, payload, created_at)` in Postgres. Coalesce `say.delta` into about 100 ms or sentence chunks so writes stay around 10 to 20 per turn, not 150 per second. Fan out with `LISTEN/NOTIFY turn_<id>`. Redis Streams with XADD/XREAD BLOCK also work if you accept a second store. Add `UNIQUE(child_id, request_id)` plus a `body_sha256` column: same id with the same body attaches to the existing stream, same id with a different body returns 409. TTL is 24 h, and this table is in DeleteChild's scope. A result whose base is no longer current on resume is re-validated under the 11.2 rule before its ops are applied.

6. [High] Boo's line streams and is spoken before ops are validated and before the output safety check (10.1, 11.1, 12.5, 15.2)
Claims: "Line as it is written, then ops"; "Speech starts with the first words of a streamed line"; 15.2 layer 4: "Every string … checked again". The Lines eval also requires "no false claims".
Failure: with structured output, `say` is generated before the tool steps and the ops. If the ops then fail validation or minimality, Boo has already said "I added seven snowmen" aloud. Model-written words also reach TTS before Wisp's output check, which contradicts the layered safety model for a 7-year-old audience.
Fix: split the line in two.
(a) An immediate acknowledgement templated from the router class and the extracted nouns. It is deterministic, pre-vetted and gives sub-second first words.
(b) The real line, released only after ops validate. Release it sentence by sentence through the output check (word lists synchronously, then a Haiku classifier on each sentence, about 150 ms). Alternatively generate it after validation from the validated ops diff, which also makes "says what changed" true by construction.
Update the 16.1 "Boo's first words" budget to point at (a).

7. [High] The cost numbers do not hold for Sonnet paths, and count-based caps don't protect the $8 plan (16.3, 17.4, 2.1)
Haiku 5.5 is cheap: a 4-step content patch is roughly 5 calls × (8k cached + 2 to 4k uncached) + about 800 output, around $0.002. So the "$0.003 blended" holds as long as structural and mechanic turns are rare.
Sonnet 5.5 is a different scale. A structural patch is 8 tool steps with growing uncached tool results: about 40k uncached × $2/MTok plus 3 to 5k output and thinking × $10/MTok, so $0.10 to $0.15. Thinking can't be disabled on Sonnet 5.5 (`between_tools` is the floor), and it is billed as output. The trait writer at high effort with two repairs plausibly costs $0.15 to $0.40, not $0.03 to $0.08.
The caps:
- 10 mechanics a day × 30 × $0.08 (the doc's own upper bound) = $24 a month.
- 400 turns a day (the grown-up maximum) × 30 × $0.003 = $36 a month.
Both are well over the $8 plan and the $3 a month pilot target (2.4).
Fix: enforce a per-child rolling cost budget in dollars from the turn log (for example $0.15 a day, with per-class sub-caps), not turn counts. Price each handler from cassette replays with real `usage` (including thinking and cache reads) before part 5's gate. Use a 1 h cache TTL or pre-warming for low-traffic handler prefixes. At pilot volume, the trait-writer and structural prefixes will usually be cold at a 5-minute TTL, and caches are model-scoped, so fallback-model calls always start cold.

8. [High] The latency budget assumes things the model path doesn't do; the repair ladder contradicts itself (11.1, 11.3, 11.4, 16.1)
The route call has to finish its structured JSON before the handler starts, so first words cost two serial calls (route time-to-last-token + handler TTFT). Haiku 5.5 runs adaptive thinking by default at medium effort, which adds thinking tokens before any visible output. The doc never sets thinking off or effort low for the router. The "150 to 200 tok/s" figure ignores thinking tokens.
Repair ladder: 11.4 says "Opus … hard repairs after Sonnet fails twice", while 11.3 says "Invalid ops after two repairs → out-of-scope line". New mechanic: Sonnet at high effort × 3 attempts + probes + a possible Opus attempt does not fit a 30 s p95.
Fix:
- Haiku 5.5 router with thinking disabled (allowed at effort high or below) and `max_tokens` around 64.
- For builder.chat, run the content handler speculatively in parallel with the router and discard it if the class differs. Or fold routing into one Haiku call that either returns ops or `needs: "structural"|"trait.write"` for escalation.
- One ladder with a hard turn deadline, for example: attempt, then repair, then repair, then held. Opus only in offline eval, or only when the time budget left exceeds the measured Opus p95.

9. [High] The review cache key is incomplete, and look changes invalidate reviews despite 7.1 (7.1, 7.5, 8.10, 13.2)
Claims: "a look change can never invalidate a review"; reviews are "keyed by recipe hash and engine version".
Failure: the hash covers the whole canonical recipe, including `world` and text. "Make it night" therefore produces a new hash, a cache miss and a full farm review. The key also omits the review package version (bot calibration and verdict policy live in TS @ghosties/review, not in the engine), the rules-language version, the seed set and the work-unit budget. After a bot recalibration, cached verdicts are silently stale.
Fix: two hashes per version. `simHash` covers the simulation projection (physics, level, entities, rules, traits, prototypes minus look ids). `lookHash` covers world, looks and text. The reach, planner and bot results key on `(simHash, engineVer, rulesVer, reviewPolicyVer, seedSetId, budget)`. The contrast and text checks key on `(simHash-route-tape, lookHash, checkVer)`. The client cache uses the same tuple.

10. [Medium] Every version gets a server review, which is wasteful, and the hash check happens in two places (13.1, 13.4, 16.4, 17.4)
Slider drags, knob nudges and undo churn each create a version, and each starts ReviewVersion in the farm. 13.4 says the server checks the hash synchronously in POST /versions and starts ReviewVersion on a match. 13.1 lists "Re-apply ops and check the hash" as ReviewVersion's first step. One of these is redundant, and if they disagree the version state is ambiguous. The limit of 60 requests per family per minute collides with slider confirm traffic.
Fix: create a version only when a gesture commits (slider release, not per value). Confirm synchronously in POST /versions and drop that step from the workflow. Run server review lazily: on a share request, and for the current pointer after about 10 s idle, coalesced per game so that only the newest pending version is reviewed. Exempt confirms from the per-minute turn limit and batch them.

11. [Medium] Temporal is overkill for the pilot and adds a store that holds child data (5.1, 13.1)
All six workflows are short state machines with a few steps and timers. ShareRequest's 14-day wait is one row with `expires_at`. At 50 children, the cost is real: a Temporal cluster or Temporal Cloud bill, a separate SDK determinism discipline, and workflow histories that keep inputs (ops with child text, game ids) for the namespace's retention period. That puts histories inside DeleteChild's 30-day obligation, and the doc never mentions it.
Simpler: a Postgres job queue on the existing primary (pg-boss or graphile-worker, `FOR UPDATE SKIP LOCKED`), with `run_at` for timers, idempotent steps keyed by `(workflow_id, step)`, and status columns on `shares` and `deletion_requests`. Revisit at family launch.
If Temporal stays: use a payload codec with per-family keys (see finding 12), set namespace retention to 7 days or less, and add histories to the deletion inventory.

12. [Medium] Content-addressed blobs, remixes and backups conflict with COPPA deletion (7.7, 13.2, 13.3, 14.5, 15.4)
Claims: "Recipes are stored in object storage by hash"; parts are "copied into each recipe… a deleted account can't break a game"; DeleteChild "removes data everywhere within 30 days".
Gaps:
- Global dedupe means a recipe blob is shared across families, and "while any version references them" needs a reference index plus mark-and-sweep. Neither is specified.
- A remix in another family carries the deleted child's title, text and drawn looks. 7.7 and DeleteChild contradict each other on this.
- Postgres point-in-time recovery, object versioning, CDN caches, eval cassettes and traces all retain data past 30 days.

Fix:
- Scope blobs per family: key them as `fam/<familyId>/<hash>`. Dedupe within a family only, and share only verdict rows, which hold no content, globally.
- Encrypt each family's blobs and child-data columns under a per-family data key held in KMS. DeleteChild destroys the key (crypto-shredding), which covers backups and replicas. It then runs prefix deletes and CDN purges by surrogate key.
- GC is mark-and-sweep from `versions` and `version_blobs`, not refcounts.
- Remix policy needs a decision for counsel. The engineering default: remixes outside the family get the inherited text and looks replaced with template defaults when the source child is deleted.

13. [Medium] The data model is missing tables, tenancy and indexes that the described flows need (13.2)
- Tenancy: `family_id` (and `region`) on every child-data table. Postgres row-level security keyed on the session's family, so a bad `versionId` can't cross families.
- Missing tables:
  - `turn_events` (finding 5);
  - idempotency fields on `turns`: `request_id`, `body_sha256`, `state`, `base_version_id`;
  - `games.ptr_seq` (finding 2);
  - `version_traits(trait_hash, version_id)` plus `version_blobs`. RecallTrait "find every game using a trait by its hash" can't query recipes that live in object storage;
  - `deletion_requests(id, family_id, requested_at, due_at, state)`.
- Indexes:
  - `versions(game_id, n)` unique;
  - `versions(game_id, created_at)`;
  - `versions(sim_hash)`;
  - reviews primary key on the tuple from finding 9;
  - `turns(game_id, created_at)`;
  - `turns(child_id, created_at)` for daily cost caps;
  - `shares(state, expires_at)`;
  - `reports(state, created_at)`.
- Size: `versions.ops` as jsonb can reach 200 ops. Specify the threshold for inlining small recipes (for example 16 KB, TOAST-compressed) and whether the inline copy is canonical bytes, so the hash can be re-verified.

14. [Medium] The eval methodology can't support the gates it is used for (11.6, 17.5)
The bars (95%, 90%/98%, 80%/95%) give no item count, confidence interval or age-band stratification. With n=200, a 95% bar has a CI of about ±3 points, so a prompt change can't be shown not to regress. Model output is non-deterministic, so "suite passes" needs k samples per item and a paired comparison against the current prompt (McNemar on the per-item pass/fail table), not an absolute threshold. The Opus judge for Lines has no stated calibration against human labels (report Cohen's κ on a 100-item human set). The "nothing else changes" part of the Ops eval is enforced by the validator, so the eval measures the validator, not the model.
The canary is underpowered. At pilot scale (about 50 children, a few thousand turns a day), 5% of turns is around 150 a day. That can't detect a 0.5-point rise in error rate within days. Replace it with shadow replay: run the candidate prompt on the last N days of the turn log offline, then do a staged per-cohort flip.

15. [Medium] Several SLOs can't be measured as defined (17.1)
- "Turns meeting the p95 latency limit: 95%" restates a p95. It needs to be per moment and per class (the first-words and chat-edit limits differ), and it needs to say who measures. First words and stage times are client-observed, which needs client telemetry with an offline buffer, and the turn trace can't see them.
- "Turns that complete without error": define the good and valid events. Do refusals, held turns, out-of-scope answers, successful fallback-model turns and client-cancelled turns count as errors or as excluded?
- "Server reviews that agree with the client verdict: 99%" conflicts with the design. The client has a smaller budget, can return "still checking", and samples fewer seeds, so disagreement is expected. Restrict the SLO to blocking-class verdicts where the client returned a final verdict, and require the client to send its verdict and budget with the confirm.
- "Deletion requests completed in time: 100%, Always" is an invariant, not an SLO. Measure it as the age of the oldest open `deletion_requests` row, alert at 7 days, page at 20.
- "Client-made versions confirmed: 99.9%": exclude pointer-CAS conflicts and offline-expired uploads, or after finding 1 redefine it as "server hash equals client hash".

Files reviewed: docs/design/design-doc/src/00 to 21 (mainly 05-architecture.html, 07-recipes.html, 10-agents.html, 11-runtime.html, 13-services.html, 14-flows.html, 16-performance.html, 17-operations.html). No files were edited.

## systems

ENGINE CORE REVIEW (sections 6, 7.5, 7.6, 12.6, 16.2, App. C). 16 findings, most severe first. I checked the claims against .docs/engine-review.md §3.2/§8 and .scratchpad/engine.js.

1. [Correctness, ABI] §6.2 `link_trait(game, module_ptr, len)` cannot exist as a core export, and §9.4's sandbox claim is false as written.
- Why it fails: a wasm instance cannot compile or instantiate another module. Only the embedder (JS `WebAssembly.instantiate`, Wasmtime) can do that, so the core has no way to call a trait's handlers unless an ABI connects them. That ABI isn't specified.
- Isolation: §9.4 and engine-review §8.3 say the trait "imports the core's memory". A module that imports the core's memory can load and store anywhere in it: position columns, other traits' state, the allocator. So "never writes position" and "one trait never reads another's state" are enforced only by our compiler being correct. The wasm sandbox doesn't enforce them.
- Fix, ABI: the core exports a `funcref` Table and a mutable `budget` global. The host instantiates each trait with imports {core query/action exports, budget global}. It writes the trait's phase-handler exports into the table at slots the core assigns, and the core dispatches with `call_indirect` (direct wasm-to-wasm, no JS trampoline). `link_trait` becomes the host-side op `register_trait(game, table_base, n_handlers, state_words) -> TraitHandle`.
- Fix, isolation: either (a) do not share memory. Every read and write goes through imported accessors taking (entity, field), and the core checks the field against the trait's declared reads/writes. Or (b) give each trait its own small memory for its state, and have the core copy that state in and out for snapshots. Option (a) is simpler, and the measured compiled-mechanic cost has headroom for it. Either way, add a post-compile byte-level validator in CI and at load: no memory import, imports only from the allowlist, no `memory.grow`, no `call_indirect`.
- Also re-measure App. C row A in the real shape: per-entity cross-instance calls plus host-function queries. The benchmark was one self-contained loop.

2. [Underspecified, determinism] §6.4 trait-to-trait event delivery has no defined semantics, and §6.9 puts semantic events in one ring with no overflow policy.
- Unanswered: are events emitted in phase p delivered in the same phase, the next phase, or the next step? What happens with cascades (A emits, B handles and emits, A handles)? How is order defined among events from multiple emitters?
- The A↔B cycle has no bound. If sim-relevant events share the host-facing ring and the ring wraps, game behaviour depends on buffer capacity.
- Fix: two channels.
  - Sim queue: lives in world memory and in the snapshot. Events emitted in phase p are appended in emission order and delivered at the start of the next handler phase that subscribes, within the same step. Delivery is breadth-first in rounds with a fixed max of 4 rounds. Exceeding the max, or the queue capacity, is a deterministic fault, counted like a budget overrun.
  - Presentation ring: lossy, not in the hash. It carries a write counter so the host detects drops. Size it at 4 steps × the per-step cap, because up to four steps run per frame (finding 12).

3. [Correctness] §6.4 velocity channels plus "set-vel ownership per (field, phase)" doesn't prevent cross-phase clobbering.
- Example from §9.2: wall-bounce owns vel.x in contact (after movement). move.platformer writes vel.x in early rules of the next step, before the bounce velocity is ever integrated. Ownership is per phase, so the validator accepts it, and the bounce silently does nothing or lasts one frame.
- Unspecified: whether channels persist across steps (knockback decay) and whether gravity is a channel.
- Fix: give each trait its own persistent velocity channel per axis. Effective v = Σ channels, summed in (priority, trait id) order (fixed order, since float addition isn't associative). `push` adds to the trait's own channel. `set-vel` becomes an `override(axis, value, until)` with a single winner per axis per step, chosen by priority, that suppresses the sum.
- Validation then checks override conflicts across all phases, not per phase.
- Pin trait id ordering to a stable recipe-local index, not a content hash. Otherwise a trait version bump reorders the sum.

4. [Correctness] The §6.5 invariant "feet never end a step inside a solid" is broken by the design's own example.
- `resize`, `spawn`, `teleport-to` and flag changes (`solid`, `one-way`) run in contact or late rules, after movement. A plant that grows (§9.2) under or into a standing hero ends the step overlapping it.
- Moving platforms (`move.path`) iterated in slot order: if the hero's slot is before the platform's, the hero resolves against the platform's old position. It jitters or falls through.
- Fix:
  - (a) Structural writes from rules are queued and applied at the start of the next movement phase.
  - (b) Movement runs two passes: kinematic bodies (paths, platforms, resizes) first, then dynamic bodies. Riders get carry from their ground contact.
  - (c) A resize that would overlap a dynamic body either pushes that body up (one-way, from below) or is clamped to the free extent.
  - Make (a) to (c) part of the invariant's property tests.

5. [Correctness] §6.5 collision has no anti-tunnelling rule and no one-way definition.
- The prototype caps fall at 1500 px/s (25 px per step) and sweeps only landings on y. Traits can `push` without a bound, and autorun ramps speed. One-way platforms are usually zero or thin thickness, so discrete overlap tests miss them.
- Fix:
  - Per-axis swept AABB against grid cells along the path (x then y). Rasterise cells covered by the swept box.
  - A global speed clamp per axis of min_collider_thickness × 60 per second, enforced after the velocity sum.
  - One-way rule: collide iff `prev_bottom <= top + ε && vy >= 0 && !drop_through`. This needs a previous-position column in the snapshot.
- Contact order: cell lists built incrementally have insertion-history order. Sort contact pairs by (min id, max id, side) before raising events, so order is independent of grid internals and of snapshot or restore paths.
- Specify cell size (≥ the largest dynamic collider) and how colliders larger than one cell are handled.

6. [Correctness, host ABI] §6.2/§6.9 zero-copy typed-array views are invalidated by `memory.grow`.
- After a grow, every JS view over the old buffer is detached. Reads return `undefined` or length 0 and nothing throws.
- Snapshots (`snapshot -> SnapHandle`, stored in linear memory), spawns, trait registration and undo history can all grow memory mid-session. The bug is silent and only shows up under load.
- §6.10's "recycle when memory passes a threshold" loses the running game unless it is serialised first.
- Fix: compute a fixed arena at `load` from recipe budgets (≤ 2,000 entities, spawner caps, event queue, K snapshot slots). Set initial memory to that size and forbid growth after load (a debug assert on `memory.grow`).
- Keep undo and planner snapshots in host-side ArrayBuffers, or in a fixed ring of K slots, not unbounded handles.
- In the host, re-derive views whenever `memory.buffer !== cached`, as a belt-and-braces check.
- This also removes the threshold-recycling path.

7. [Gap, numbers] §6.3 "snapshots are a memory copy, restored in microseconds" isn't sized, and the planner multiplies it.
- At 2,000 entities × ~30 columns × 8 B ≈ 480 KB, plus grid, trait state and queues. That's tens of µs on an M3 but roughly 100 to 300 µs on a Celeron N4000.
- §8.4: the planner restores before every candidate jump. Several thousand restores fit easily in a 300 ms tier-2 budget only if snapshots copy the live prefix (n_live × columns), not capacity.
- Fix: put the length in the snapshot header and copy only live ranges per column plus dirty static regions. The collision grid's static part is immutable after load, so exclude it and snapshot only dynamic cells.
- For the planner, add a "hero-local rollout" mode that steps only the hero, the dynamic foes in range and the triggers, from a snapshot. Its fidelity is checked by replaying the final winning tape on the full world.
- State the measured bytes and restore µs per tier in the doc.

8. [Correctness, numbers] App. C contradicts the language argument in §6.1/§20.4, and §6.8 contradicts §9.4.
- Compiled-to-JS against compiled-to-wasm: 10.4/8.2 = 1.27× (V8) and 7.9/6.4 = 1.23× (Safari). Physics B: 421/343 = 1.23×. That is already below the §20.4 revisit trigger of 1.5×, and the trigger's determinism condition also held ("same checksum" for compiled JS).
- The 20 to 40× figure is interpreter against compiled within the same language (native Rust interpreted is 157 ms), so it doesn't argue for Rust.
- "Within 30% of hand-written Rust": 8.2 against 5.8 native is +41%. The figure is +26% only against hand-written wasm.
- §6.8 says rules are "compiled bytecode tables" that the core reads, i.e. interpreted in the core. That is the 20 to 40× slow path the doc argues against, and it gives one language two execution paths.
- Fix: compile rules and traits through the same wasm path, or state that bytecode rules run only on events (not per entity per step) and bound their cost.
- Restate the Rust rationale honestly: safety for the state-handling code, 2.5× on 3D-scene work, Rapier and Lumen in one module, and wasm determinism without lint rules. Then either move the 20.4 trigger or note that it's already met on M3, with the tier-2 re-run being what decides.

9. [Gap, determinism] §6.7 evidence and NaN policy.
- Evidence: per engine-review §3.2, tests covered only `+ - * /`, `sqrt` and f32 rounding, on V8, JSC and native. SpiderMonkey, Wasmtime, Android WebView and the libm functions were not tested, yet §6.7 asserts six targets.
- Scalar wasm f32/f64 is deterministic except for NaN sign and payload bits, so the risk sits in a few specific places:
  - (a) NaN or ±inf at the point of hashing.
  - (b) NaN laundered into ordinary values: Rust `f64::max(NaN, 0.0) = 0.0`, which is deterministic but hides the fault.
  - (c) `-0.0` against `0.0`, which affects `atan2`, `1/x` and `copysign`.
  - (d) Host-computed inputs: analog sticks and touch positions depend on device pixel ratio.
- "Canonicalise before hashing" isn't enough if the policy is "NaN is a fault", because NaN must be detected where it is created.
- Fix: check finiteness at every action that writes state (push, set-vel, resize, spawn position) and after integration. On failure, take a deterministic fault with a step number, the same path as a budget overrun.
- Quantise Pad input in the host before it is written: axes as i8, buttons as a bitmask. Record that in tapes.
- Normalise −0 to +0 at the recipe compile boundary.
- Add libm-heavy and NaN-producing cases to the golden traces. Run Firefox and Wasmtime before the E0 gate, not nightly-only.
- Relaxed SIMD and threads are already excluded. Fixed-width SIMD128 is also deterministic apart from NaN bits, so the "only after the suite covers it" caveat can be narrowed to that.

10. [Underspecified] §6.2 `hash(game) -> u64` has no canonical definition.
- Hashing "world memory" includes dead slots' stale data, capacity tail, struct padding, the free-list layout, grid cell order and presentation state (camera, effects). Two equal games then hash differently, or, if the hash skips things behaviour depends on, two different games hash the same.
- Fix: hash = xxh3/BLAKE3 over a defined stream:
  - for live slots in slot order: (slot, generation, each sim column with canonical NaN and +0);
  - then the free-list contents in order, the RNG state of the sim stream, step count, rule and trait state, and the sim event queue.
- Explicitly excluded: camera, effects, presentation ring, static grid.
- Also hash per component so the golden-trace failure can name the diverging component, as §6.7 promises.
- Use a 64-bit hash for divergence checks. For anything adversarial (server confirming client work), use BLAKE3-256.

11. [Correctness] §7.5 recipe hash canonicalisation and server re-application.
- "Keys sorted, numbers in shortest round-trip": `JSON.stringify` maps −0 to "0", NaN and ±Infinity to null, and sorts by UTF-16 code unit. So distinct recipes collide, and other implementations would sort differently.
- Generated traits are stored as compiled module bytes inside the recipe. The server re-applies ops and compares hashes (§5.4), but if the server's `@ghosties/rules` compiler version differs from the client's, the module bytes differ, the hash mismatches, and offline versions (§12.8) get rejected.
- Fix: adopt RFC 8785 (JCS) exactly, and reject −0, NaN and Inf at validation.
- Make trait source text plus the compiler version the hashed identity, and treat module bytes as a derived cache keyed by (source hash, compiler version). Or, alternatively, ship module bytes inside the op and have the server validate the bytes (finding 1's validator) rather than recompile them.
- Pin the compiler version in `pins`.

12. [Underspecified] §6.4/§12.6 fixed-step accumulator.
- Unspecified:
  - (a) What happens to the remainder when the cap of 4 hits. It must be dropped (acc = min(acc, 4·dt)), or the game spirals. The prototype caps dt at 0.1 s (6 steps), not 4.
  - (b) Edge input. A press and release inside one frame with N steps due must be latched and delivered to the first step. Held state applies to all N. The tape records per-step Pad.
  - (c) 120 Hz ProMotion iPads (tier 1) alternate 0 and 1 steps per frame, so motion judders without interpolation. The frame needs previous and current positions, and render lerps by acc/dt.
  - (d) Hidden tab or rAF stall: clamp and pause rather than catching up.
  - (e) Tier 3 runs 2 steps per frame, and the event ring must hold all of them (finding 2).
- Fix: specify `acc` as an integer count of microseconds to avoid float drift in long sessions, plus the four rules above.

13. [Underspecified] §6.3 generational ids and structural changes.
- A 32-bit id split into index and generation (e.g. 20/12) wraps after 4,096 reuses of one slot. With a LIFO free list, a spawner that fires every step reuses the same slot, so a stale handle (a trait's `follow` target, a foe's chase target) validates again after about 68 s.
- Not specified: spawn or remove during iteration of a phase.
- Fix: FIFO free list. Retire a slot permanently when its generation saturates (cap reached → deterministic fault), or use 64-bit ids.
- Removes are deferred to the end of the phase. Spawns are appended and first run on the next step.
- Iteration uses an alive bitset. The free list lives in the snapshot and the hash.

14. [Simpler design] §9.5 per-basic-block metering is unnecessary, and §6.10 trap recovery loops.
- The language has no loops and no recursion, so each handler's worst-case cost is a static max path cost computed at compile time. Only invocation count and variable-cost host calls (`nearest`, `count`, `overlapping`, `ray`, `spawn`) are dynamic.
- Fix: charge static_max_cost per invocation in the core's dispatcher, and have each host function charge its own O(n) cost. No instrumentation in the generated code, smaller modules, and the same determinism.
- Overrun returns a fault status from the dispatcher; it does not trap.
- "A trap restarts the instance from the last snapshot": traps are deterministic, so replaying from the snapshot traps again. A trap that unwinds through Rust frames also leaves non-snapshotted state (allocator, statics) undefined.
- Fix: on trap, discard the instance, mark the version faulty, and load the previous version into a fresh instance (as §8.9 already says). Never resume.

15. [Numbers, Rapier] §6.11, §16.2, App. C Rapier claims don't hold up.
- (a) The benchmark was Rapier 3D (likely the -compat package with base64 wasm, which inflates size). Ghosties is 2D, so measure rapier2d with `enhanced-determinism` as raw wasm.
- (b) §16.2 "1.5 ms for 2,000 bodies, so physics fits the budget" is an M3 figure. A Celeron N4000 is several times slower single-threaded, so it does not fit a 2 ms sim budget at that scale. Set a body cap per tier from a device measurement.
- (c) §16.5's 150 KB player budget "with the engine" is violated by any physics game. Declare the exception and its load budget.
- (d) Rapier's cross-platform determinism needs the same Rapier version, the same insertion and removal order, no SIMD and no parallel. Its state (broad phase, contact manifolds, warm-start impulses, islands) lives outside the SoA world. That breaks "snapshot = memcpy", the state hash and the planner's restore loop. Snapshots then need serialisation (ms, not µs), or the state must be kept in the arena.
- (e) The phase model doesn't say who owns position for Rapier bodies, how trait pushes map to impulses, or how Lumen's envelope reach graph applies to physics games at all.
- Fix: leave Rapier out of the doc's scope until an E9 design covers (d) and (e), and state that it is unspecified.

16. [Numbers, simplification, hidden input] §6.11 size, §6.6 camera, §7.6 pins.
- 60 KB gzip core: the benchmark module was 10.5 KB with no allocator, no panics and no Lumen. The core adds 6 movement traits, systems, the grid, the recipe reader, the trait dispatcher, libm, and the whole of Lumen (envelopes, A*, bots, orienteering).
  - Bounds-check panics pull in `core::fmt` unless you build on nightly with `-Zbuild-std` and `panic_immediate_abort`. Say so.
  - Simpler: build two modules from one crate, `play.wasm` (sim only) and `review.wasm` (sim plus Lumen). The float semantics are identical because LLVM never contracts without fast-math, so determinism isn't affected, and the play path roughly halves. Gate each separately.
- Camera: "presentation, outside the hash", but kid-like bots use "partial view" (§8.5), and common rules (activate when on screen) would read it. The viewport aspect is device-dependent.
  - Fix: sim never reads the camera. Bots and any on-screen trigger use a canonical fixed logical viewport.
- Pins (§7.6): "a shared version stays on its pinned engine" means that every historical core stays on the CDN, the TS host must speak every old core ABI, and the current recipe compiler must emit every old binary format. Old pins also need golden traces forever.
  - Fix: the bundle stores the compiled binary recipe plus trait module bytes produced at review time. Players load (engine.wasm@pin, binary blob) and never recompile with a newer compiler.
  - Version the ABI with an `abi_version()` export and a host adapter per major.
  - A page mixing pins compiles one Module per pin, so count that against the memory and instance budget.

## simplify

ANGLE: rule language, generated mechanics, sandbox security (sections 9, 15.6, 15.7, 7.2, 7.3; plus 6.2, 6.4, 6.8, 6.10 and Appendix C where they bear on it). I edited no files. I checked claims against the prototype folder /bench/bigbench/codegen.js (the benchmark the compile numbers come from) and the prototype folder /templates.js (the prototype op path).

15 findings, most severe first.

---

1. CRITICAL. Importing the core's memory means WebAssembly does not keep a trait inside "its own state fields". Only our compiler does.
- Where: 9.4 says "The module imports the core's memory ... it has no other imports, so a trait can't do anything its capabilities don't grant". 15.6 says "a trait can write only its own state fields and the fields it owns in a phase" and "Memory access is through offsets the core validates".
- Why it's wrong: a module that imports a memory can `i32.store`/`f64.store` to any address below `memory.size`. Wasm bounds checks only stop it writing past the end of the memory. The core's world columns, the slot/generation table, the RNG state, the Rust allocator's metadata and, in the review instance, Lumen's own working state and `review(out_ptr)` output all sit in that one memory. The benchmark we measured (codegen.js) does exactly this: it imports `e.m` and stores at computed addresses. "Offsets the core validates" contradicts direct imported memory: either the trait calls the core for every access (slow, and not what was measured) or it loads and stores directly (fast, and nothing validates it). The sandbox protects the browser and the host from a trait. It does not protect core state or the verdict from a trait. Any compiler bug, or any path that accepts module bytes we didn't compile (finding 2), can forge a verdict. The server farm runs the same bytes, so a server review gives no defence here.
- Fix: say plainly in 15.6 that the core and Lumen are protected by compiler correctness, then make that small enough to check.
  (a) Fixed handler ABI: `handler(slot: i32, state_ptr: i32, ev_a: f64, ev_b: f64)`.
  (b) The trait's own state is read and written only as `load/store (local.get state_ptr) offset=k`, where k is a constant below the trait's state size.
  (c) Entity properties are read through direct loads at link-time constant column bases plus `slot*stride`, with `slot` taken only from the parameter. Every write to anything that isn't the trait's own state goes through an imported action, which checks the running trait's declared writes at runtime (cheap: the core knows which trait it dispatched).
  (d) Add a separate bytecode verifier of about 200 lines, independent of the compiler, that scans the code section and rejects any store whose address isn't `local.get 1` plus an in-range constant, any `memory.grow`, `call_indirect` or global, and any import outside the ABI list. It runs on client and server before instantiation.
  Don't reach for multi-memory. It isn't on every target listed in 6.7 at the versions we pin, Rust can't easily emit a second memory, and it would break "a snapshot is one memory copy" (6.3).

2. CRITICAL. The design never says who compiles a trait or which artifact is trusted. As written, a modified client can upload arbitrary wasm.
- Where: 5.3 puts "the rules compiler" in the TypeScript host (client). 9.4 says "the module is stored by content hash inside the recipe". 7.7 says traits are "copied into each recipe". 13.2 `traits` has "compiled module ref". 13.4 says the server confirms a version by re-applying ops and comparing hashes. 9.8 lets ages 11 and 12 edit text.
- The scenario: the client sends `link` ops plus a trait whose hash covers module bytes. The server re-applies the ops, the hashes match because the client supplied both, and the farm instantiates attacker-chosen wasm inside the review instance. With finding 1, that wasm rewrites the verdict and the version becomes shareable. A second, quieter bug: two compiler patch versions emit different bytes, so recipe hashes differ between a stale client and the server, and 13.4 rejects legitimate versions as "mismatch, logged as a bug".
- Fix:
  - The canonical artifact is trait source text (normalised) plus the rules-language version. The recipe hash covers source, never bytes.
  - Compiled bytes are a cache keyed by `H(source, compiler_build_id)` and excluded from the recipe hash.
  - The server always compiles from source and never accepts bytes from a client. The client may compile for offline or instant use, but its bytes only ever run locally.
  - Shared bundles carry server-compiled bytes covered by the signature (finding 13).
  - The trait's param labels and card sentences are kid-visible strings, so they go through the 15.3 text checks at compile time.
  - Answer explicitly: on a link op, does the server recompile and re-probe, or use the `traits` row keyed by source hash? Recommend the row, with compile and probe done once per (source hash, compiler build).

3. HIGH. `link_trait(game, module_ptr, len)` can't work as written, and the linking, snapshot and recycle story is missing.
- Where: 6.2 `link_trait(game, module_ptr: u32, len: u32) -> TraitHandle`. 6.10 "A trap restarts the instance from the last snapshot".
- Why: a wasm module can't compile or instantiate another module. Only the embedder (JS, or the Wasmtime host) can. The core also can't call a function in another instance except through a funcref table the host fills.
- Fix: specify the real protocol.
  1. The host compiles the module (cached by key).
  2. The host instantiates it with imports `{ghosties_abi_v1: core exports, mem: core memory}`.
  3. The host writes its handler exports into a core-exported `funcref` table (`table.set`).
  4. The host calls `link_trait(game, table_base, meta_ptr)`, where meta holds the state size, a phase-by-event dispatch map, per-handler costs and declared writes.
  5. The core dispatches with `call_indirect` and a fixed type index, which gives a signature check for free.
  Invariants: trait modules have no globals, no memory and no tables of their own. That makes them stateless, so a snapshot of world memory is complete and restore needs no relink. On instance recycle or trap restart, relink from the cache. Version the import namespace (`ghosties_abi_v1`) separately from the rules SemVer, because a core build must keep serving old import signatures for as long as 7.6 keeps old games running. Also say that a trap mid-step leaves the Rust heap inconsistent, so the instance is discarded, not just its world restored (6.10 is ambiguous).

4. HIGH. Event semantics are undefined: phase of delivery, same-step delivery, ordering and termination.
- Where: 9.3's event list (`var-changed`, `spawned`, `removed`, `timer`, `enter/leave`, custom events). 9.2 `emit "bounce"`. 6.4 "Traits talk through events". 15.6 "no loops or recursion".
- Failure modes:
  - Trait A `on x: emit y` with trait B `on y: emit x` is an unbounded cascade inside one step.
  - `on var-changed(v): v += 1` loops.
  - `on spawned: spawn` grows without bound.
  So the language does have recursion, through events. The doc also never says which phase handles `timer`, `enter`/`leave`, `spawned` or custom events, or whether an event emitted in phase 2 is seen in phase 5 of the same step.
- Fix (simplest correct):
  - (a) Publish a table mapping each event to the phase that handles it. Engine contact events go to Contact, as now. Timers and zone events go to Late.
  - (b) Custom events, `var-changed`, `spawned` and `removed` go into a double-buffered queue and are delivered at the next step's Early phase. A handler can never observe an event from its own step, so cascades terminate by construction and each step's work is bounded.
  - (c) Queue order is the total order (emitting phase, priority, link key, slot, emit index). The interpreter and the compiled code must produce the same order.
  - (d) Cap the queue per step (for example 256 events), with defined overflow behaviour (finding 7).
  The cost is 16 ms of latency on chained mechanics, which no child will notice. The alternative, same-step delivery with static cycle detection on the emit graph plus a depth bound, is more complex and still needs the cap.

5. HIGH. Structural actions run during iteration, and four actions contradict "traits never write position".
- Where: 6.4 and Figure 6.1 "Traits ... never write position ... movement and collision ... owns position". 9.3 actions `teleport-to`, `carry`, `follow`, `resize`, `spawn`, `remove`. 6.5 invariant "feet never end a step inside a solid collider".
- Failures:
  - `teleport-to`, `carry` and `follow` write position.
  - `resize` in Late grows a plant into a hero standing above it, and the invariant breaks with no movement pass left in the step to resolve it.
  - `follow` cycles (A follows B, B follows A) have no defined result.
  - `spawn` and `remove` during slot-order iteration: a freed slot reused within the same phase gets handlers run on a newborn entity, or skips one, depending on iteration details the interpreter may not replicate.
- Fix: every structural or positional action records a command into a per-phase command buffer, applied at phase end in queue order.
  - `spawn` allocates its slot at apply time and becomes active from the next phase.
  - `remove` is applied at phase end.
  - `teleport`, `carry`, `follow` and `resize` become requests the Movement phase resolves with collision. `resize` is denied or the entity is pushed out. `follow` and `carry` form a forest: reject cycles at link time, and break runtime cycles by lowest id.
  - Restate the invariant as "position is written only in Movement".

6. HIGH. The ownership and ordering rules contradict each other and are defined at the wrong granularity.
- Where: 6.4 "Two traits claiming the same field in the same phase are rejected, and the model resolves it with an explicit priority". 6.4 "Within a phase, traits run by (priority, trait id), so a later edit can't silently reorder them". 9.2 `writes vel in contact (priority 10)`.
- Problems:
  - Rejected versus resolved by priority: pick one.
  - For generated traits, trait id is the content hash. Editing a slider default or a typo changes the hash and silently reorders traits with equal priority, which is exactly what the rule claims can't happen.
  - Traits attach to tags and an entity can carry several tags, so a conflict exists per prototype (the set of traits on one entity), not per trait pair globally.
  - `push` versus `set-vel` in one phase has no combination formula, and "channels" are never defined.
  - Reads within a phase are unspecified: does trait B see trait A's `set-vel` from the same phase, or the value at phase start?
- Fix:
  - Ownership is checked per prototype. For each (prototype, phase, field), at most one `set` owner is allowed unless the owners have distinct priorities, in which case all run and the last writer in order wins.
  - Order key = (priority, link_key), where link_key is a monotonically assigned integer stored in the recipe when the `link` op is applied. It's stable across edits to the trait body.
  - Velocity per phase is `v = (owner_set ?? v_phase_start) + Σ push[channel]`, summed in order key order, with channels enumerated (self, environment, carrier).
  - Reads are sequential (they see earlier writes in the same phase). That's cheap and deterministic given the total order, and the interpreter must match it.
  - Flags (`gravity scale`, `solid`, `one-way`) and `resize` are owned fields under the same rule.
  - Cross-phase interference with native traits (`move.platformer` cutting vel.y on jump release next step) needs a stated priority between native and generated traits.

7. HIGH. Per-block metering is the wrong tool. Handler cost is a compile-time constant; the real unbounded terms are fan-out and query cost. "Never degrades play" is false, because review can't cover play inputs.
- Where: 9.5 "Each basic block has a fixed cost, deducted on entry ... Running out is a fault ... Lumen finds it at review ... never degrades play". 6.7 "Fixed budgets". 7.3 Budgets runs before Compile but needs compiled cost.
- Why:
  - With no loops and no recursion, every handler is an acyclic control-flow graph. Its worst-case cost is the longest path, computed once at compile. Instrumenting each block (a local decrement plus branch, as in codegen.js) buys nothing.
  - What varies at runtime is how many times handlers are invoked (entities with the tag × events: `touch` fires per contact pair) and what the imported queries cost (`nearest`, `overlapping`, `count`, `ray` and `history` depend on world contents).
  - Budget use depends on play input. A child who presses "water" 40 times spawns 40 drops, each touching plants, so the overrun occurs in play and not on Lumen's reviewed tapes. "A trap restarts from the last snapshot" then replays into the same fault: a trap loop.
- Fix:
  - Remove fuel from emitted code.
  - The core charges `wcet(handler)` at dispatch, plus a deterministic cost for each query computed from its own work (grid cells visited plus candidates tested).
  - Clamp query arguments: `range` and `len` to the level size, `history` frames to 60 at most.
  - Admission is static. Compute `Σ wcet × max_invocations` from the entity caps per tag, contact caps per entity (for example 8 per step), the event-queue cap and the spawn caps the engine enforces. Reject at compile if the bound exceeds the budget. In practice overruns then can't happen.
  - If you keep a runtime budget anyway, define deterministic degradation, not a trap: stop dispatching for the rest of the step in order key order, raise a `budget` event, record a fault on the version, and show it to the child.
  - Move the trait-cost budget check in 7.3 after trait compile, or use the cached per-handler costs.

8. HIGH, plus simplification. There are three implementations of the language's semantics, which contradicts "one compiler". The interpreter as reference is placed and used too weakly.
- Where: 9.1 "One language means one compiler". 6.8 "rules as compiled bytecode tables" (game rules interpreted by the Rust core). 9.4 compiles traits to wasm. 5.5 puts the reference interpreter in `@ghosties/rules` (TypeScript). 9.5 "Every compiled trait must match the interpreter's results on its probes".
- Problems:
  - Rules run as bytecode in Rust, traits as wasm, and the reference as a TS interpreter. Three semantics to keep equal across versions forever (9.9).
  - A TS interpreter can't run "in the real simulation" without the core calling out to JS per handler, and the doc doesn't say how.
  - Comparing probe pass/fail is a weak oracle. A miscompiled trait can still reach the ledge.
  - Appendix C doesn't support "within 30% of hand-written Rust": compiled 8.2 ms against native 5.8 ms is +41% (it's +26% against hand-written wasm). That benchmark also ran the whole entity loop inside one module with direct memory access, not one dispatched handler call per entity per event through imports, so the real ABI is unmeasured.
- Simpler design:
  - One IR: the checked bytecode the core already needs for rules.
  - One interpreter, in Rust inside the core. That is the reference, and it runs natively in the real simulation.
  - Wasm compilation is an optional backend for the same IR.
  - Differential test: run the full server review (planner and bot tapes, not just probes) twice, interpreted and compiled, and compare the state hash every step. On a mismatch, ship interpreted and file a compiler bug.
  - Measure the interpreter on the real ABI first. At about 90 ns per entity-step (218 ms / 2.4M entity-steps in Appendix C), 50 trait entities cost about 5 µs a step, which is fine for play. Compile only if the client review budget (8.10) misses on tier 2. That could defer the wasm compiler, CSP changes, cross-instance linking and findings 1 to 3 out of part 8 entirely.

9. MEDIUM-HIGH. The type system and numeric semantics are unspecified, and the doc relies on "NaN is a fault" instead of making faults impossible.
- Where: 9.3 "Numbers ... arithmetic ... no strings". 6.7 "NaN is a fault", "Float-to-integer conversions saturate". 9.6 says sliders never need new review.
- Gaps:
  - Is the number type f32 or f64? If columns are f32 and expressions f64, the rounding points (every store) must be identical in the compiled code, the Rust interpreter and any TS tooling (`Math.fround`).
  - Division by zero gives Inf, then NaN, which blocks a version based on a slider value.
  - `nearest(tag, range)` returns nothing: what does `.x` of nothing mean?
  - `-side * strength * player.speed`: is `side` an enum or a number?
  - Integer state (`used`) versus float.
- Fix:
  - Types: `num` (f64 compute, f32 stored, with the rounding rule stated), `int` (i32 with saturating arithmetic), `bool`, `side` (an enum, with `sign(side)` explicit), `tag` and `event` (interned to ints at compile), and `entity?`, which must be narrowed with `if let e = nearest(...)` before field access.
  - Totalise arithmetic so x/0 = 0 and results clamp to ±1e9, and compile with saturating float-to-int conversion only. NaN is then unreachable by construction and needs no fault.
  - Run interval analysis over the param ranges to warn on degenerate outputs.
  - Put `random(a, b)` in the vocabulary, drawn from the simulation stream in dispatch order (15.6 mentions the seeded stream, but 9.3 has no random operation).

10. MEDIUM-HIGH. Probes aren't independent evidence, the outcome of a failed probe contradicts itself across sections, and undeclared movement makes the reach graph wrong.
- Where: 9.6 "A probe is independent evidence ... which a description written by the same model is not". 9.4 "Failures at ... probing go back to the model". 9.6 "A trait whose probe fails can ship only as a bonus". 8.9 "Trait fault ... Block".
- Problems:
  - The same model writes the trait, the probe scene and the expectation. `expect reach(ledge)` in a scene where the ledge is reachable without the trait passes even if the trait does nothing.
  - On a failing probe the doc says repair, ship as bonus and block, in different places.
  - A trait that writes vel or gravity but declares no `moves` changes reachability unseen by the envelopes in 8.3. The reach graph then prunes real routes and the version is falsely blocked, or Lumen's explanations are wrong.
- Fix:
  - Probes must be ablation-checked: the expectation must fail with the trait unlinked and pass with it, otherwise reject the probe.
  - Add system probes: for each declared move, Fern generates a scene where that move is required (gap wider than the base envelope) and the planner must use it.
  - Make the outcome one rule: a failing probe goes to repair (two at most), then is rejected. Drop "bonus" unless there's a product need.
  - Any trait whose declared writes include movement fields without declared moves marks the game "sampled-only" for finishability.

11. MEDIUM. Sweeping a slider at min, default and max doesn't establish a safe range. "A child moving a slider never needs a new review" is false.
- Where: 9.6.
- Problems: pass at 0.3, 0.8 and 1.2 says nothing about 0.5. Reachability isn't monotone in bounce strength (a stronger bounce can overshoot a ledge). With k params, the corners don't cover the product space. A slider change is an op, so it gives a new recipe hash and a review cache miss anyway (7.5).
- Fix (simplest): sliders snap to 5 discrete stops per parameter and change one parameter per op. Each resulting version is reviewed like any other: the client review is 300 ms (8.10) and the result is cached by hash. Drop the "never needs review" promise. The pre-sweep becomes a warm-cache optimisation, not a guarantee.

12. MEDIUM. The op path hardening covers the wrong place. Dynamic keys, null-prototype decay and unvalidated knob paths are the real holes.
- Where: 7.2 "Each path segment must exist in the schema ... `__proto__`, `constructor` and `prototype` rejected ... null-prototype objects". 7.1 `prototypes: Record<ProtoId, Prototype>`. 10.2 `{kind: "knob"; path: string; value: number | string}`.
- Problems:
  - Schema-checking segments already excludes `__proto__` for fixed fields. The hole is map keys (ProtoId, entity ids, zone ids), which are user- or model-chosen.
  - Null-prototype objects decay the first time code does `{...x}`, `JSON.parse`, `structuredClone` or `Object.assign({}, x)`. The prototype's `apply` does `JSON.parse(JSON.stringify(spec))` (templates.js:108).
  - A naive id grammar `[a-z]+` admits `constructor`.
  - Dotted paths (`"physics.gravity"`) are ambiguous once ids contain dots. 7.3 already reports errors as JSON Pointers, so there are two path syntaxes.
  - The knob surface takes a raw path from the client.
- Fix:
  - Keyed collections become arrays of `{id, ...}`, or `Map` in memory, with canonical serialisation sorted by id.
  - Ids match `^[a-z][a-z0-9-]{0,31}$`, and a reserved-word list is checked in one place.
  - Paths are segment arrays (JSON Pointer) everywhere.
  - Knob paths are validated against the knob catalogue, not the schema.
  - Validation runs on the resulting document after all ops, not per op (a `move` delta can't be range-checked otherwise).
  - Add a fuzz test that runs every op through spread, clone and JSON round trips.

13. MEDIUM. Signatures: what's signed, who is trusted, and rotation, expiry and recall are all unspecified. Engine hash pinning conflicts with per-game engine pins.
- Where: 15.7 "signed with a key held in a cloud key service. The player verifies the signature and the engine version", "engine .wasm ... hash pinned in the player; a mismatch refuses". 7.6 "A shared version stays on its pinned engine". 5.4 says the signature covers "recipe hash, engine version and verdict". 13.1 ReportGame "unpublish".
- Gaps:
  - Trait module bytes and world assets are separate content-addressed objects. Unless the player verifies each one against hashes inside the signed payload, they're unsigned.
  - There's no key id, no trusted key set, no rotation and no compromise procedure.
  - A signature with no expiry keeps verifying after recall: any cached or saved copy stays playable.
  - One pinned engine hash can't coexist with games pinned to older engines.
  - It isn't stated that only the ShareRequest worker, after reading the stored server review, may use the key.
- Fix:
  - Signed payload: `{kid, game_id, version_id, recipe_hash, engine_version, engine_wasm_hash, trait_module_hashes[], asset_manifest_hash, verdict, scope, issued_at, expires_at}`. Use ECDSA P-256 so WebCrypto verifies it on every target, including older WebKit.
  - Use short expiry (for example 7 days), re-signed on fetch while the share is live. Recall is then "stop re-signing" plus a CDN purge.
  - The player ships a signed engine manifest (version to wasm hash) and loads by SRI.
  - IAM restricts `Sign` to the signer role, and every signature is logged.
  - Rotate yearly with two trusted kids overlapping.

14. MEDIUM-LOW, simplification. The capability model and the lints are mostly product policy, and some lints guard against things the language can't express.
- Where: 9.5 "Capabilities are granted ... per age band". 9.7 lints. 15.1 "Generated code escaping its sandbox: ... granted capabilities".
- Problems:
  - Capabilities gate in-game actions (teleport, spawn). They aren't a security boundary: the import table and the verifier (finding 1) are.
  - Whose age band applies is undefined: the author at compile time, a 7-year-old remixer, or a family player.
  - Lint 2 ("timers that punish being away") and lint 3 ("rewards that persist across sessions") can't happen. Simulation time pauses when the game isn't running, and there's no persistent storage import. Lint 1 targets randomness, but there is no random operation in 9.3.
  - "Unbounded spawning" is a lint, but it must be an engine-enforced cap.
- Fix:
  - One capability set for v1. Record a trait's used capabilities at compile, and re-check them only at remix against the remixer's band, if bands differ at all.
  - Delete the impossible lints and state why they're impossible (no wall clock, no storage).
  - Implement the slot-machine lint as dataflow taint: a value from `random` reaching a condition that guards `add` on a scored variable or `spawn` of a reward tag, inside a handler triggered by `pressed`.
  - Make `spawn` fail (return none) at the per-trait and per-game caps in the core, whatever lints say.

15. LOW-MEDIUM. Supply chain: the trusted code is understated, and the security-critical compiler sits in the least controlled ecosystem.
- Where: 15.7 "the Rust core has a small, reviewed dependency list (libm, Rapier for physics)", "built reproducibly".
- Problems:
  - Rapier brings parry, nalgebra, simba, num-traits, approx and others: dozens of transitive crates, not two.
  - The code that actually guarantees the sandbox is `@ghosties/rules` (compiler and verifier), which is TypeScript on npm.
  - Reproducible Rust-to-wasm builds need more than a pin: a pinned toolchain (`rust-toolchain.toml`), `--remap-path-prefix`, `codegen-units=1`, and a pinned `wasm-opt`/binaryen version, or hashes drift.
  - `wasm-unsafe-eval` is needed for the core's own compile too, so it isn't a trait-specific cost.
- Fix:
  - `@ghosties/rules` and the verifier have zero runtime dependencies (they emit bytes by hand, as codegen.js already does).
  - Run `cargo-deny` and `cargo-vet` on the core, with the full transitive list written down. The default build excludes Rapier.
  - CI rebuilds twice in clean containers and compares hashes.
  - Turborepo remote cache stays off for release builds.
  - CSP is `script-src 'self' 'wasm-unsafe-eval'` with no `unsafe-eval`. Trait text is never put through `new Function`.
