# Live play: friendships, ghost runs and online sessions

Written 2026-12-24. This spec covers how kids in different families become friends, how they play each other's games through ghost runs and live sessions, and what the live layer on Cloudflare Durable Objects needs from the engine and the hosting plan. It resolves four findings from plan-review-2026-12-24.md: H11 (cross-family data and safety), M4 (rollback on low-end devices), M5 (running `sim.wasm` in a Durable Object) and the live side of H4 (seats and tapes in a network session).

It builds on [kernel-contracts.md](kernel-contracts.md), which owns the ABI, the seat model and the tape format (sections 4 and 5), and on [things-and-players.md](things-and-players.md) and [rules.md](rules.md), which own players, outcomes and the step. The live layer follows Rally's design (`rally/.docs/plan.md`, summarised in engine-flexibility.md section 11.1), with the differences called out where they matter.

Nothing here is built, and nothing has been measured on tier 2 or tier 3 devices (eng 11.3). Every latency, cost and memory number below is a target or an estimate. Statements carry the same labels as kernel-contracts.md:

- **Decided:** settled by Naib on 2026-12-24 (engine-flexibility.md section 13).
- **Contract:** an engineering rule this spec sets, reversible by ADR during Phase 0.
- **Proposed (pending Naib):** a default chosen here where a product choice is needed. Agents build against it until Naib answers. Each one is listed in section 11.
- **To measure:** a number only a measurement can settle.
- **To confirm against current Cloudflare docs:** a platform limit stated from memory. None of these may be relied on until the hosting ADR records the confirmed value and its source.

## Contents

1. What's decided and what this adds
2. Sequencing
3. Friendships across families (H11)
4. Sessions on Durable Objects
5. Rollback on the client (M4)
6. Running `sim.wasm` in a Durable Object (M5)
7. Ghost runs
8. The hosting ADR outline
9. Tests
10. Changes needed elsewhere
11. Open decisions

---

## 1. What's decided and what this adds

**Decided:** multiplayer is online, on the model of Rally's Durable Objects (engine-flexibility.md section 13, decision 4). Kids play with people they know, by invitation from a grown-up-approved friend list, with no public matchmaking and no free text chat (engine-flexibility.md section 11.2). game-taxonomy.md already rules out online play with strangers.

What the plan didn't have, and this spec adds:

- A friendship model across families: the data, the grown-up approval on both sides, block, report and revoke, and a list of exactly which data crosses from one family to another.
- An order of work that ships ghost runs before any live layer, and live play only after the G3 gate.
- The live protocol: input relay, confirmation, hash checks, rollback, and how sounds and effects behave when a step is replayed.
- The Durable Object constraints that decide how engine builds are deployed, and the determinism matrix row for workerd.
- The outline of the hosting ADR, including what data Cloudflare holds and for how long.

The release names R0, R1 and R2 are those proposed in the H10 fix: R0 is the home build for Naib's own kids, R1 the family pilot with consent and counsel, R2 the public launch. If the release definitions change, the gates in section 2 follow them.

---

## 2. Sequencing

Live play is the last part of multiplayer to build, because it's the only part that needs a new hosting stack. Each stage below needs only what the stages before it built.

| Stage | What kids can do | Needs | Data crosses families | Earliest |
|---|---|---|---|---|
| L0. Ghost runs at home | Race a sibling's recorded run on the same game | Single-seat tapes, the ghost player (section 7) | No | R0, from the R0 checks (LIV-2) |
| L1. Live play at home | Two of Naib's kids play one game on two devices | The live layer (sections 4 to 6), the hosting ADR merged | No | R1, after G4, once LIV-3 to LIV-5 pass, so live sessions never run without rollback, deploys, alerts and the runbook (build-plan.md O27) |
| L2. Friends and ghost runs across families | Add an approved friend, share a game with them, race their ghost | The friendship model (section 3), consent, counsel, the hosting ADR's cross-family coverage | Yes, the items in 3.5 | R1 |
| L3. Live play with friends | Play a shared game live with an approved friend | L1 and L2, moderation for reports | Yes | R1, once LIV-3 to LIV-5 pass and L2 has run for a while (build-plan.md O27) |

**Decided (Naib, 2026-12-29, ADR 017, item 20), as build-plan.md O27 schedules it:** no live work unit starts before G3 is approved, since until then the engine, tapes and ABI are still settling. LIV-2 (ghost runs) is built during the R0 checks, LIV-1 (friendships) in M4 for G4, and LIV-3 to LIV-5 (the live layer) after G4, inside R1. G4 needs ghost runs across families, not live play. So R0 has no live play, and L1 comes no earlier than LIV-3 to LIV-5: L1 needs the whole live layer in sections 4 to 6 (LIV-3 and LIV-4), and LIV-5 carries the live layer's operations (8.5), which a session at home needs as much as one with friends. The one piece of live work that comes earlier is the hosting ADR, which H11 asks for before G0, because it changes O1 and O2 and must be agreed before Phase 0 freezes the plan.

**Contract**, the same rule as releases-and-turns.md section 1.3: nothing runs on Cloudflare, in any release, until the hosting ADR is merged. The ADR was planned for P0-1, before G0; G0 passed on 2026-12-28 without it, so it's now due before any LIV unit starts (ADR 017), which still puts it in place before L1. What stays an R1 gate is the ADR's coverage of data from more than one family (releases-and-turns.md section 1.4), which L2 and L3 need and L1 doesn't.

Ghost runs need no live layer at all: a ghost is a tape replayed on the kid's own device, in the review instance's worker (section 7). So the first multiplayer a kid sees costs no Cloudflare work.

L3 waits for L2 so that the friendship, block and report paths are exercised by ghost runs, where nothing happens in real time, before two children are connected live.

---

## 3. Friendships across families (H11)

The data plan isolates families: every child-data table carries `family_id` with row-level security (DAT-1, eng 9.1), observability sends nothing to third parties (O2), and before this spec the pilot was family sharing only (O7, which now adds approved friends for R1, 3.7). A friendship is the first deliberate path from one family's data to another's. This section keeps that path narrow: it's a separate set of tables with named columns, approved by a grown-up on each side, and everything that crosses is listed in 3.5.

### 3.1 Rules for the model

**Proposed (pending Naib)** as a whole, since each is a product choice:

1. **A friendship is between two children, approved by a grown-up of each child.** A child can't add a friend, accept one or find one. There is no search, no directory, no suggestions and no "friends of friends".
2. **Friendships start outside the app.** Two grown-ups who know each other exchange a one-time invite code (3.3). The app never shows a child a list of children they could add.
3. **Either side can end it at any time,** without telling the other side why. A child can block; a grown-up can block or revoke.
4. **Nothing a child writes or says crosses families in real time.** Players communicate only with preset reactions (3.6). Kid-written game text crosses only inside a game that went through the share flow, which already checks it (build-plan F4, the share job in eng 9.5).
5. **Friends see a play card, not the child.** A play card is a name the grown-up approves and an avatar built from parts. Real names, ages, age bands, photos, location and voice never cross.

### 3.2 Data model

These extend eng 9.1. Tables marked "link" aren't family tables: they hold two families' ids and are visible to both. Every other new table is an ordinary family table under the existing policy.

```sql
-- Family table. What a friend sees; encrypted with the owning family's key like other child data.
play_cards(child_id pk, family_id, play_name_enc, avatar jsonb, approved_by, approved_at, updated_at)
  -- RLS: the single-family policy, plus one read policy: a family with an active
  -- friendship naming child_id may read the row. The API decrypts the play name for it.

-- Family table. One-time code a grown-up creates for one of their children.
friend_invites(id pk, family_id, child_id, code_hash, created_by, created_at, expires_at, used_at)
  unique(code_hash)

-- Link table. One row per pair of children, a < b by id.
friendships(id pk, child_a, family_a, child_b, family_b,
            state,                 -- pending | active | ended
            approved_a_by, approved_a_at, approved_b_by, approved_b_at,
            ended_at, ended_reason,  -- revoked | blocked | reported | deleted
            created_at)
  unique(child_a, child_b) where state <> 'ended';  index(child_a, child_b);  index(family_a);  index(family_b)
  -- RLS: family_a = current family OR family_b = current family
  -- Ended rows are kept as history. A new invite between the same pair makes a new row,
  -- unless either child has a blocks row for the other (3.4).

-- Family table. Who this child has blocked. Never visible to the blocked side.
blocks(family_id, child_id, blocked_child_id, by, at)   pk(child_id, blocked_child_id)

-- Link table. Reports about a friend, from a child or a grown-up.
friend_reports(id pk, reporter_family, reporter_child, subject_family, subject_child,
               session_id null, reason,      -- fixed list, 3.4
               guardian_note_enc null, state, decision, moderator, created_at, closed_at)
  index(state, created_at)
  -- RLS: reporter_family only; the subject's family never reads it

-- Link table. One row per live round (section 4); the result per seat.
sessions(id pk, room_id, game_version_id, engine_build, input_delay_steps, confirm_deadline_steps,
         started_at, ended_at, end_reason)
session_seats(session_id, seat, family_id, child_id, friendship_id null, result jsonb)   pk(session_id, seat)
  -- RLS: a family sees sessions where it has a seat, and every seat row of those sessions,
  -- with family_id hidden on seats that aren't its own.
  -- friendship_id: for a seat in another family, the friendship that let it join (4.2).
```

Shares (eng 9.1) gain one scope:

```sql
shares.scope   -- adds 'friend', with shares.friendship_id naming the friendship
```

A game becomes playable by a friend only through a share with scope `friend`, so the share job's checks and approval apply unchanged. What counts as approval for a friend share is in 3.3.

**Contract: how a family shows the other seats.** A seat in the same family is shown by its own profile. A seat in another family is shown by its play card, which the family can read while that friendship is active (the `play_cards` read policy above). Child ids are random and carry nothing, and the family already sees its friends' child ids in `friendships`, so showing `child_id` on the seat row gives away nothing new. Once the friendship ends, the play card stops resolving and the seat shows as "a friend", as in 8.4.

**Proposed (pending Naib):** every pair of seats in a room is either in one family or an active friendship. A child can't be put in a room with a friend of a friend, which keeps rule 1 of 3.1 true for live play. The AWS API checks this before issuing tickets (4.2).

**Contract:** link tables carry ids, states, times and fixed-list reasons only. The one free-text column, `guardian_note_enc`, is written by a grown-up, encrypted with the reporter family's key and readable only by that family and moderators. DAT-1's introspection test changes from "every family table has a policy" to "every family table has the single-family policy, `play_cards` alone has the extra friend-read policy, and every link table is on a named list with the two-family policy and no child-content columns".

### 3.3 Making a friendship

1. Grown-up A opens the grown-up dashboard (APP-6), picks child a, and creates an invite. The app shows a code of 8 characters from an unambiguous alphabet and a QR form of it. **Proposed (pending Naib):** codes expire after 72 hours and work once.
2. Grown-up A gives the code to grown-up B in person or by their own messaging. The app has no way to send it.
3. Grown-up B enters the code in their dashboard, picks child b, and sees child a's play card. Approving creates the friendship as `pending` with B's approval.
4. Grown-up A sees "B's grown-up wants to connect b with a", with b's play card, and approves or declines. Approval makes the friendship `active`.
5. Both children see the new friend's play card in their friends list the next time they open it.

Both approvals are explicit, so neither family is connected by the other family's action alone. **Proposed (pending Naib):** a child can tap "Ask a grown-up to add a friend", which only puts a note on their own grown-up's dashboard; it sends nothing to anyone else.

**Sharing a game with a friend.** **Proposed (pending Naib):** each share to a friend needs the sharing child's grown-up to approve it, as family sharing does today, and the dashboard offers a per-friendship setting, off by default, that approves shares to that friend automatically. The receiving family doesn't approve each game; their approval of the friendship covers receiving shared games from that friend.

**Play cards.** The play name defaults to the child's display name and the grown-up can change it before approving the card. It goes through the same text check as visible game text. **Proposed (pending Naib):** play names are free text checked by the safety pipeline, up to 16 characters, rather than picked from a list.

### 3.4 Block, report and revoke

| Action | Who | What happens at once | What the other side sees |
|---|---|---|---|
| **Revoke** | Either child's grown-up | Friendship `ended` (`revoked`). Shares through it are withdrawn, ghosts from it are hidden, any open room or session with that friend ends (4.5). | The friend is gone from the list. No reason is shown. |
| **Block** | The child, or their grown-up | As revoke, plus a `blocks` row, so the same pair can't be connected again by a new invite unless the blocking family removes the block. The child's grown-up gets a dashboard note (Proposed, below). | The same as revoke. Blocking isn't shown as blocking. |
| **Report** | The child, or their grown-up | A `friend_reports` row, and a block. What it's about is kept as evidence: for a report on a live session, that session's evidence (8.3); for a report raised outside a session, the item it names (the shared game's version, or the ghost run's tape and the version it ran on) with its reactions, pinned under the report like session evidence (8.3). The report goes to the moderation queue (PIL-2). LIV-1 owns reports raised outside a live session, and LIV-5 owns reports on a live session. The grown-up gets a dashboard note and can add a written note (Proposed, below). | The same as revoke. |

A revoke ends the friendship row (`ended`, `revoked`) but writes no block, so the two grown-ups can connect the pair again later with a new invite, which makes a new `friendships` row (3.2).

**Proposed (pending Naib):**

- When a child blocks or reports, their grown-up gets a dashboard note saying which friend and when, and for a report, the reason the child picked. A block or report by the grown-up themselves adds no note.
- A child's report needs no text. The child picks a reason from a short fixed list with icons: "was unkind", "made me feel bad", "cheated", "something else". Grown-ups see the same list plus the note field.
- A report always blocks. A child shouldn't have to take a second step to stop seeing someone.
- Moderators close reports within 48 hours. A confirmed report against a child can end every friendship that child has and suspend live play for their family, with a dashboard message to their grown-up. What moderators can do beyond that needs counsel before R1.
- Blocking during a live session ends it for everyone, writes no result for that round and shows "The game ended." to the other child.

In R0 every player is in one family, so block and report exist in the code but have nobody outside the family to act on.

### 3.5 What crosses families

This is the complete list. Anything not on it stays in its family's storage under its family's key. The hosting ADR repeats this table for the Cloudflare side (section 8).

| Data | Crosses to | When | Notes |
|---|---|---|---|
| Play card (play name, avatar parts) | An active friend's family | While the friendship is active | Removed from the friend's view on revoke, block or deletion |
| Friendship state | Both families | Always | Ids, states and times only |
| A shared game version (recipe, look, text, modules) | The friend | After an approved `friend` share | The same bundle family sharing serves, checked by the share job |
| The friend's ghost tapes for that game | The friend | When the child shares a run and, across families, their grown-up approves it (section 7) | Inputs and hashes only |
| Live inputs, reactions and state hashes | The other seats in a session | During a session | Through the `Session` object (section 4); never stored by the other family |
| Session result | Each seat's family | After the round | Places and results per seat; the other seat is shown by play card |
| Presence ("online now") | Active friends | Only if the grown-up turns it on | **Proposed (pending Naib):** off by default |

Never crossing: real names, display names other than the approved play name, ages and age bands, photos, voice, typed text, location, device details, IP addresses, turn history, conversations with Nova, and games that weren't shared.

### 3.6 Reactions

**Decided:** players communicate with preset reactions only, with no free text chat.

**Proposed (pending Naib):**

- Eight reactions, each an icon with a short label from the text table: "Nice", "Again", "Wait for me", "Oops", "Ha ha", "Good game", "Look", "Help". The labels are fixed copy, localised like the rest of the interface. The list is a registry entry, so changing it is a content change, not a schema change.
- A reaction is a one-byte id sent on the session socket beside inputs (section 4.3). It isn't part of the Pad, the tape or the state hash, so reactions can never change a game or its replay.
- Each seat may send one reaction per second and five per ten seconds; the `Session` object drops extras.
- A child can mute reactions in a session, and a grown-up can turn them off for their child.
- Reactions appear on the receiving screen for 2 seconds near the sender's hero or play card, and they're logged only in the session's evidence (8.3).

### 3.7 What this changes in O2, O7 and DAT-1

- **O7** said "family sharing only" before this spec. For R1 it became "family sharing, and sharing with grown-up-approved friends through the friendship model in live-play.md section 3". R0 needs no change, because it's one family.
- **DAT-1's** test changes as 3.2 says. "Cross-family reads return nothing" stays true for every family table except `play_cards`, whose friend-read policy (3.2) returns a friend's card while the friendship is active and nothing otherwise, and a new test checks that link tables return only rows naming the current family and never a column outside their allowed list.
- **O2** stays as a rule about observability: no observability vendor receives child-adjacent data. It doesn't cover processors that run part of the product. Cloudflare is one for the live layer, and receives live inputs, reactions and state hashes (8.2); the hosting ADR records what it receives and what is logged (section 8). build-plan.md O2 now says this.
- **eng 9.4 deletion** gains rows for link tables, play cards, sessions and evidence (8.4).

---

## 4. Sessions on Durable Objects

### 4.1 The objects

The Worker and objects follow Rally's layout, with fewer objects and less data in them.

| Object | Key | Holds | Rally equivalent |
|---|---|---|---|
| `Player` | a random per-child live id, not the child id | the child's socket while the app is open, which friends are online (if presence is on), pending invitations, the active session | `Player` |
| `Room` | room id (uuidv7) | the invited seats, ready flags, the game version, the current session | `Room` |
| `Session` | session id (uuidv7) | the sim binary, seed, engine build, per-seat confirmed input streams, the hash log, the result and its outbox | `Duel` |

There's no `Queue`, because there's no matchmaking.

**Contract: the Cloudflare side never sees a child id, a family id or a name.** The AWS API issues each live connection a signed ticket (Ed25519, as Rally's guest tokens) that names the live id, the room, the seat and an expiry of a few minutes. The Worker verifies it and forwards the live id to objects in a header, as Rally does. Friendship checks happen on the AWS side before a ticket is issued, so the objects don't need the friendship tables. Clients fetch play cards from the AWS API, not through the objects.

**Proposed (pending Naib):** rooms are invitations, not typed codes. A child picks an active friend and a shared game, the friend's app shows the invitation if it's open, and accepting opens the room. Rally's room codes become internal ids, and there's no screen where a child types one.

### 4.2 A live round, end to end

1. **Invite.** Child a picks friend b and a game shared with b. The AWS API checks the friendship is active, every pair of seats is one family or an active friendship (3.2), the share is approved, the game version has a passing review that covers every seat, that review has a passing rollback gate result on at least one profile (5.3), and its engine build is one the live layer carries (6.2). The device tiers aren't known until the room (step 2), so the per-seat gate check happens there. It creates the room through a signed call to the Worker, and issues tickets. The room-create call carries the game version id, the engine build, the sim binary's hash, the pinned world pack's `sim.bin` hash if the game uses one (world-packs.md sections 2.3 and 3.4), and a short-lived signed URL for each (6.2).
2. **Room.** Both apps open `/v1/rooms/:id`. Each app's ready message carries its device tier, as the app's ready-gate probe set it (engine-review.md 7.3). `Room` waits for both to mark ready and then checks each seat against the version's rollback gate results (5.3), which the room-create call in step 1 carries: a tier 1 or tier 3 seat needs `tier1@60` or `tier3@30` to pass; a tier 2 seat takes `tier2@60` if it passes, otherwise `tier2@30`, and then plays on the tier 3 profile. If any seat has no passing profile, the room closes before a `Session` exists, and both apps offer a ghost run of the same game. Otherwise `Room` creates a `Session` with the seats, each seat's profile, the seed, the game version and the fetch grants from step 1. A seat on a 30 Hz profile sets the session's delay floor to 6 steps (5.1).
3. **Load.** `Session` fetches the sim binary and any pack `sim.bin` from the signed URLs, checks each against its hash, and instantiates the engine build with them (6.2). Clients load the same version through the normal player path, which checks the signature and pins the engine by its manifest hash (A1).
4. **Clock.** `Session` runs three clock-sync pings per client, as Rally does, which also measure each client's one-way latency, then fixes the session's input delay and confirmation deadline (5.1) and sends a start time 3 seconds ahead. Every seat joins at step 0 with its controller (kernel-contracts.md 4.3, things-and-players.md 5.5).
5. **Play.** Clients stamp and send inputs (4.3), `Session` confirms steps and relays them, and each client runs the game with rollback (section 5).
6. **End.** The round ends at the step the confirmed simulation ends it (things-and-players.md 6.3). `Session` sends the result, writes it through its outbox to the AWS API with the session id as the idempotency key, and appends it to the confirmed tape.
7. **Sleep.** After a confirmed write and a short rematch window, `Session` deletes its storage. **Proposed (pending Naib):** the rematch window is 15 seconds, as in Rally, and a rematch is a new session.

**Proposed (pending Naib):** a round is capped at 20 minutes of steps. The kernel has no host-side "end now" call, so the `Session` enforces the cap the way it handles a leave: at the cap, every seat gets a `leave` with reason `timeout`, and the round ends with no winner (things-and-players.md 6.3, "if every seat leaves"). Every seat's result row then reads `left`, as things-and-players.md defines for a leave. **Proposed (pending Naib):** the end card doesn't show "left" for a timeout; it shows "Time's up" and no winner, from the leave reason, which the `Session` sends with the result. Recipes that want a shorter round already have timers.

### 4.3 Input relay and confirmation

**Contract.** The tape is the protocol. Everything the `Session` object relays is either a tape record (a seat's Pad for a step, or a join or leave) or something outside the simulation (reactions, pings, hashes).

- **Client to object:** `inputs { seat, from_step, pads[] }`. A client sends its own seat's Pad for each step it has stamped, at its input delay (5.1). Each message repeats every stamped step the object hasn't acknowledged, so a reconnect loses nothing.
- **Stamping cap.** The object applies the kernel's per-seat queue limit when it stamps seat events: at most one join or leave and, if the `choice` kind is adopted (ui-and-brand.md section 2.5), four choices per seat per step, in arrival order. Extra choices move to the following steps, still in order, and clients call `seat_event` in exactly the relayed order (kernel-contracts.md section 4.6).
- **Object to clients:** `confirmed { through_step, records[] }`, the confirmed Pad records of every seat since the last message, in seat order.

The object **confirms** a step once it holds every joined `pad` seat's input for it, or once that step's **deadline** passes. A seat with no input by the deadline gets its last confirmed Pad repeated for that step, and a late input for a confirmed step is dropped.

**Contract: the deadline is derived from P, per session.** A confirmation has to reach every client before that client reaches its prediction cap P (5.1), or the client stalls waiting for it. So at session start the object sets the deadline, in steps after the step is due at its clock, to

`deadline = min over seats of (P_seat - down_seat) - 1`

where `down_seat` is the measured one-way latency from the object to that seat, rounded up to whole steps, and the subtracted step is the confirmed step itself, which the client re-simulates too. A confirmation sent at the deadline then reaches every client no later than the step at which it reaches its cap, and rounding latency up to whole steps leaves the margin. Section 5.1 gives worked numbers. The deadline is recorded in the session row with D. The object is the only authority on what each seat did in each step, so every client converges on the same tape, and no client ever rolls back past the deadline window.

`cpu` seats send nothing; the kernel ignores their Pads (kernel-contracts.md 4.1).

The confirmed stream is exactly kernel-contracts.md's tape v1: one stream per seat, each Pad record holding until the next. So the confirmed tape is a valid certificate input (kernel-contracts.md 4.5), and the per-seat layout lets each family's copy hold only its own seat (8.4).

### 4.4 Hash checks and resync

- Clients send `hash64()` for confirmed steps at the matrix cadence (build-plan 6.7): every step for the first 600 steps, then every 60th.
- `Session` steps its own instance on the confirmed inputs (section 6) and compares. **Contract:** the object's hash is the reference.
- On a mismatch, the object takes a snapshot of its own instance at its latest confirmed step and sends it to the client in chunks (4.6). The client can't recover by replaying from its own snapshot, because its own state is the one that diverged. It restores the assembled snapshot and replays forward with rollback. **Proposed (pending Naib):** the client shows nothing for a resync under 250 ms; above that it shows "Catching up" over the stage. The same overlay covers a reconnect (4.5).
- Every mismatch is logged as a determinism incident with the session id, engine build, step and the differing hash group (`hash_groups`), and the confirmed tape is kept as a repro (8.3). A desync between two kids is a determinism bug, so it's handled like a failed certificate replay (eng 7.10).

If the object can't step the simulation (section 6.4), the comparison runs between clients instead, and seat 0's client is the reference: seat 0 sends its snapshot to the object in the same chunks, and the object relays them to the client that diverged without storing them.

### 4.5 Joins, leaves and reconnects

- Every seat joins at step 0 in the pilot (`players.lateJoin` false, things-and-players.md 5.5).
- A dropped socket reconnects through `partysocket`, as in Rally. On reconnect the client sends `resume { through_step }`, the last confirmed step it holds a snapshot for. **Contract:** if the client still has that snapshot (the socket dropped but the app kept running, the usual case), the object sends only the confirmed records since `through_step`, which are small tape records, and the client replays them from its own snapshot. Only a client that lost its state (the app was reloaded) gets a chunked snapshot at the object's latest confirmed step (4.6), plus the records since. This catch-up can be longer than P steps, so it isn't a rollback and isn't held to the gate in 5.3: the client steps it over as many frames as it needs, at no more than the tier's K steps per frame, under the "Catching up" overlay (4.4).
- **Proposed (pending Naib):** a seat with no input for 5 seconds is given a `leave` with reason `disconnect` at the next confirmable step. Its hero then idles, or a CPU takes over for an `"either"` seat (kernel-contracts.md 4.3), and its result is `left`. Under `lateJoin: false` it can't rejoin the round.
- A child who quits sends a `leave` with reason `quit`.
- A revoke, block or report during a session (3.4) ends it at once with `end_reason` set, and no result is written.

Rally forfeits after 20 seconds of total disconnection. Wishbox uses a single 5-second gap instead, because the other kid's game is waiting on that seat's inputs.

### 4.6 Moving snapshots within platform limits

A snapshot is sized to the play arena, up to 8 MB on tier 3 (5.2), and the WebSocket message cap and the Durable Object storage value cap are, from memory, both well below that (6.1, to confirm against current Cloudflare docs). So a snapshot is never sent as one message or written as one value.

**Contract: chunked snapshots.**

- A snapshot is the state stream of spec/abi-v1.md section 9.2 behind its 96-byte header (abi-v1.md 10.1), which is smaller than the arena and has a defined layout. It's sent compressed, then split into chunks no larger than the confirmed WebSocket message cap minus a header, with a margin. **Proposed (pending Naib):** 256 KiB per chunk until the cap is confirmed.
- Each transfer opens with `snapshot_begin { step, chunks, bytes, blake3 }`, then `snapshot_chunk { step, index, bytes }` messages in order, sent at a paced rate so input relay for the other seats isn't delayed behind them. The client checks the BLAKE3 hash of the assembled bytes (tag `wishbox/snapshot/1`, abi-v1.md 9.1) before restoring, and on a mismatch or a missing chunk asks again with `resync`.
- While a transfer is in flight the object keeps confirming and relaying steps as usual. The client queues the confirmed records that arrive, restores the snapshot, then replays the queue under the "Catching up" overlay (4.4).
- The object makes a resync snapshot from its live instance on demand, so a resync doesn't read storage.

**Contract: checkpoints in storage.** The object keeps its storage so it can recover from an eviction or a deploy (6.1, Deploys) without ending the round.

- The confirmed tape is appended to storage in batches, each batch one value under the storage value cap.
- A checkpoint snapshot is written in chunks under the same cap, each its own key, with a manifest key (step, chunk count, BLAKE3 hash) written last in the same transaction, so a half-written checkpoint is never read. The previous checkpoint is deleted after the new manifest is written. **Proposed (pending Naib):** one checkpoint every 60 seconds of steps.
- An object that restarts loads the latest checkpoint and replays the stored confirmed tape since it, so recovery replays at most 60 seconds of steps. In the fallback where the object doesn't step the simulation (6.4) there's nothing to checkpoint, and it keeps the tape only.

**To measure:** the compressed size of a typical game's used arena per tier, the time to send it at the paced rate on a home connection, and the storage write cost per checkpoint. If chunked transfer turns out too slow for a resync, the alternative is to let the client replay the confirmed tape from step 0 in its own instance, which avoids the transfer but costs up to a whole round of steps.

---

## 5. Rollback on the client (M4)

### 5.1 Delay, prediction and the deadline

**Contract.**

- Every seat stamps its inputs for `current_step + D`, where D is the session's **input delay**, the same for every seat. The object fixes D at session start (below) and records it in the session row, not in the tape, since the stamped steps already say when each input applies.
- For a step whose input from another seat hasn't arrived, the client predicts that seat's Pad by repeating its last confirmed Pad, pointer included. A camera-relative seat's look axis is predicted the same way, and its rig is corrected on rollback because the rig is in the snapshot (kernel-contracts.md 5.3).
- **Every time confirmation advances**, whether or not the confirmed records differ from the prediction, the client restores the snapshot at its last confirmed step, re-simulates to the new confirmed step, takes a new confirmed snapshot there (5.2), and re-simulates forward to the current step. With one snapshot this is the only way to have a state at the new confirmed step, because the client stepped past it while predicting. So a rollback of the on-time depth (the "Depth on time" column below, 1 to 8 steps in the worked rows) runs on nearly every frame of a live session, and the cost in 5.3 is a steady per-frame cost, not an occasional one. A mismatch changes what the re-simulated steps compute, not how many there are.
- A client never predicts more than **P** steps past its last confirmed step, and **P equals K**, the depth the rollback gate certifies (5.3). Every rollback restores the last confirmed snapshot and re-simulates at most to the current step, which is never more than P past it, so the gate covers the deepest rollback the client can do. At P the client stops stepping and keeps drawing. **Proposed (pending Naib):** after 250 ms stopped, it shows "Waiting for your friend" over the stage.
- If a client is ahead of the slowest seat by more than D plus 2 steps, it slows down by holding one step every 10 frames until it's back, so rollback depth stays even between seats rather than piling onto one device.

**How D and the deadline are set.** The clock sync in 4.2 gives the object each seat's one-way latency, up (seat to object) and down (object to seat), rounded up to whole steps. Then:

- `deadline = min over seats of (P_seat - down_seat) - 1`, in steps after the step is due (4.3). It can be zero or negative, which means the object confirms a step before it's due, as long as every input is in.
- `D = max(the largest profile floor among the seats, the largest up_seat - deadline + 1)`, so an input sent on time reaches the object at least one step before the deadline. That step is the margin for jitter.
- If D comes out above **D_max**, the session isn't started and Nova offers a ghost run instead.

Two things follow. A confirmation sent at the deadline reaches every client by the time it reaches its cap, so a late input from one seat doesn't stall the others. And the rollback depth a client sees, counted as the steps it re-simulates, is set by the trip through the object: an input is stamped D steps ahead, travels up to the object, waits at most until the deadline, and travels down. On time, that's the sending seat's up plus this seat's down, minus D, plus the confirmed step itself. Late, it's the deadline plus down plus one, which the deadline formula makes at most P.

**The floor and P come from the seat's profile, not its device tier.** A seat plays on the profile the room check in 4.2 picks (`tier1@60`, `tier2@60`, `tier2@30` or `tier3@30`, 5.3), and P_seat and its floor are that profile's. `tier2@30` is a tier 2 device on the tier 3 profile, so it takes tier 3's floor of 6 steps and P of 5, the same as `tier3@30`. Taking them from the device tier would give that seat a floor of 3 and a P of 7, and a re-simulation of 7 steps inside a 30 Hz frame is deeper than the K of 5 the gate certified for the profile.

**Proposed (pending Naib)** starting values, to be replaced by the gate in 5.3:

| | `tier1@60` | `tier2@60` | `tier2@30` | `tier3@30` |
|---|---|---|---|---|
| Input delay floor | 3 steps (50 ms) | 3 steps (50 ms) | 6 steps (100 ms) | 6 steps (100 ms) |
| Prediction cap P, and the depth K the gate checks | 9 steps | 7 steps | 5 steps | 5 steps |

D_max is 10 steps (167 ms) for every profile. In the worked rows below, "tier 1", "tier 2" and "tier 3" mean `tier1@60`, `tier2@60` and `tier3@30`. D is per session rather than per seat because rollback depth on a client depends on the other seats' delay, not its own: a tier 3 device rolls back less only when the inputs it's waiting for were stamped further ahead.

Worked examples at 60 Hz (16.7 ms a step), using the review's estimate that a friend in another city is 80 to 150 ms away through the object, so 40 to 75 ms each way. These are estimates until the network and device runs exist.

| Seats | Up and down per seat | Deadline | D | Depth on time | Depth when late |
|---|---|---|---|---|---|
| Tier 1 and tier 1 | 3 steps (40 ms) | 9 - 3 - 1 = 5 | max(3, 3 - 5 + 1) = 3 | 3 + 3 - 3 + 1 = 4 | 5 + 3 + 1 = 9, P on tier 1 |
| Tier 1 and tier 1 | 5 steps (75 ms) | 9 - 5 - 1 = 3 | max(3, 5 - 3 + 1) = 3 | 5 + 5 - 3 + 1 = 8 | 3 + 5 + 1 = 9, P on tier 1 |
| Tier 1 and tier 3 | 3 steps (40 ms) | min(6, 2) - 1 = 1 | max(6, 3 - 1 + 1) = 6 | 3 + 3 - 6 + 1 = 1 | 1 + 3 + 1 = 5, P on tier 3 |
| Tier 1 and tier 3 | 5 steps (75 ms) | min(4, 0) - 1 = -1 | max(6, 5 + 1 + 1) = 7 | 5 + 5 - 7 + 1 = 4 | -1 + 5 + 1 = 5, P on tier 3 |
| Tier 2 and tier 2 | 5 steps (75 ms) | 7 - 5 - 1 = 1 | max(3, 5 - 1 + 1) = 5 | 5 + 5 - 5 + 1 = 6 | 1 + 5 + 1 = 7, P on tier 2 |

The cost of a slow seat is input delay for everyone: in the fourth row, the tier 1 child plays with 117 ms of delay. That suits the slow-paced games most kids make, and it's a measurement whether it suits faster ones.

### 5.2 Snapshots and the memory table

Rollback needs one snapshot: the state at the last confirmed step. **Decided (Naib, 2026-12-25, with spec/abi-v1.md 10.4):** the client keeps exactly one rollback snapshot, overwritten each time confirmation advances, in the snapshot window inside the instance, which `load` creates when `prepare` asks for it and sizes to the largest snapshot the recipe can produce. `snapshot_into` and `restore_from` use the window directly, so no copy passes through JavaScript; the client copies it out only to send or store it, and writes a received resync snapshot into it before restoring. The new snapshot is taken during the re-simulation of 5.1, at the new confirmed step, so `snapshot_into` runs once per confirmation, which is about once per frame, and its cost is inside the gate in 5.3. The alternative is a ring of P + 1 snapshots, one per predicted step, which would let a client skip the re-simulation when the confirmed records match its prediction. On tier 3 that's 6 × 8 MB, which the memory table can't hold, so it isn't adopted; it stays an option for tiers 1 and 2 if the device lab shows the steady re-simulation costs more than the memory. It's separate from the scrub and rewind store (eng 11.2), which live play doesn't use.

The line added to each tier's memory table (B13, `budgets.toml`):

```toml
[memory_mb.tier3]
rollback_snapshot = 8       # the snapshot window, at most play_arena; live sessions only
ghost_track = 1             # the ghost's pose ring buffer, section 7; ghost runs only
```

with the same lines under tier 1 and tier 2, `rollback_snapshot` at their play arena size. A ghost run adds no instance or arena: it reuses the review instance (section 7), so `ghost_track` is its only line. **The tier 3 total** is the sum of the rows that can be live at the same time outside a live session: `play_arena` (8), `review_arena` (8), `review_snapshot_pool` (16), `renderer` (24) and `ghost_track` (1), which is 57 MB with the rows as proposed. `pack_sim` is held inside the two arenas (world-packs.md section 7.3), so it isn't added again; the row says how much of each arena it takes. Tier 3 keeps one instance running at a time, since review runs in a worker while play is paused (B13, eng 11.2), but both arenas stay allocated, so both count. **Proposed (pending Naib):** on tier 3, the review instance and its snapshot pool are released for the length of a live session, since nobody edits during one. That frees 24 MB, of which `rollback_snapshot` takes 8, leaving 16 MB for the session buffers (socket, confirmed-record queue and presentation ring), so a live session's peak is `play_arena` + `renderer` + `rollback_snapshot` + the session buffers, inside the same total. The session buffers' size is **to measure** in LIV-4; if they need more than 16 MB, the release above isn't enough and the device-lab run fails on tier 3. The device-lab run in B13 gains a 10-minute live session with induced latency, run in LIV-4's acceptance, since live play exists only from LIV-3 on (build-plan.md B13 and LIV-4).

**To measure:** `snapshot_into` and `restore_from` time for an 8 MB arena on each tier, and how much of the arena a typical game's snapshot actually covers (kernel-contracts.md lists tape size per minute for one to four seats as a Phase 0 measurement).

### 5.3 The rollback gate

**Contract.** A game is offered for live play on a tier only if that tier's reference device can restore one snapshot, re-simulate K steps of that game at its entity caps, and take one `snapshot_into` of the arena, all within X ms at p95. That's the work 5.1 does on nearly every frame, so X is a steady share of the frame, budgeted beside render, the frame's normal steps and the host's own work. The gate runs per game version as part of review, from the measured step cost of the stress run (C5), and per engine release on the reference devices.

**From the stress run to milliseconds (Contract; every coefficient to measure).** Review runs on the server, not on the reference devices, so the per-version gate needs a conversion from what the stress run counts to time on each tier. The stress run (C5) records, for its heaviest steps, two numbers per step: the **work units** spent (block work units and module fuel, which share one unit, rules.md section 9.1) and the **body load**, the number of live bodies with a shape, counted per physics mode, since kernel movement and collision aren't charged in work units. It also records the arena's **snapshot bytes** at the stress run's peak. Each engine release then runs a fixed calibration corpus on each tier's reference device (the device-lab run, build-plan.md B13) and fits, per tier and per mode, the p95 coefficients of:

```
step_ms(tier)  = base_ms[tier] + sum over modes of body_ms[tier][mode] × bodies[mode] + unit_ms[tier] × work_units
gate_ms(tier, K) = restore_ms_per_mb[tier] × snapshot_mb + K × step_ms(tier) at the stress run's p95 step
                 + snapshot_ms_per_mb[tier] × snapshot_mb
```

The version passes on a profile when `gate_ms × gate_margin ≤ X` for that profile's K and X. The coefficients are stored per engine build in the review config (so they're part of `review_config_hash` and a recalibration re-runs the gate), never written by hand. **Proposed (pending Naib):** `gate_margin = 1.25`, to cover the fit's error until the device lab has measured it. The calibration corpus is the golden corpus's heaviest recipe per mode at its caps, plus the stress recipes of C5. The fit's error against direct runs of the corpus on each device is reported per release, and a release whose error is above the margin fails its device-lab run. Until the first device-lab run (build-plan.md 6.10), no version has a gate result, and live play isn't offered, which costs nothing because live play starts after G4 (section 2).

The review stores the result per **profile**, not only per tier: `tier1@60`, `tier2@60`, `tier2@30` (a tier 2 device on the tier 3 profile, with tier 2's coefficients and tier 3's K, X, delay floor and P) and `tier3@30`. That's what the invite check in 4.2 reads, and a seat reads its profile's values from the `[rollback]` block below. In the targets table, `tier2@30` takes the Tier 3 row.

**Proposed (pending Naib)** targets, all estimates:

| Tier | Frame | Render | Normal steps | Rollback X (restore, K steps, snapshot) | K | Left for host work |
|---|---|---|---|---|---|---|
| Tier 1 | 16.7 ms at 60 Hz | 8 ms | one, 1 ms | 6 ms | 9 | 1.7 ms |
| Tier 2 | 16.7 ms at 60 Hz | 8 ms (`render_ms_tier2`) | one, 2 ms (`sim_step_ms_tier2`) | 5 ms | 7 | 1.7 ms |
| Tier 3 | 33.3 ms at 30 Hz | 12 ms | two, 3 ms each | 12 ms | 5 | 3.3 ms |

Every frame's main-thread work is the sum of its row: render, the normal steps, the rollback and the host's own work (input, overlays, audio, the frame list copy). The tier 2 render and step figures are build-plan.md section 6.8's `[frame]` lines; the tier 1 and tier 3 figures are **Proposed (pending Naib)** and added there, all of them targets until the device lab measures them. engine-review.md 7.3's "main-thread work per frame" row (under 6 ms on tiers 1 and 2, under 10 ms on tier 3) was the Canvas 2D renderer's draw budget; it's replaced by these lines, and its note there says so.

No row passes at its own per-step target. K steps at the `[frame]` step figure are more than X on every tier: tier 1 is 9 × 1 ms = 9 ms against 6 ms, tier 2 is 7 × 2 ms = 14 ms against 5 ms, and tier 3 is 5 × 3 ms = 15 ms against 12 ms. The step figures are ceilings for the frame's normal steps, not costs a live game can run at. A game at its caps passes a profile only if its real step cost, from the gate's fit, is under about X / K less the restore and snapshot time: about 0.67 ms on tier 1, 0.71 ms on tier 2 and 2.4 ms on tier 3, and lower once restore and snapshot are counted. That's plausible for the slow-paced games most kids make, but it's a measurement, not a known, and every row needs it. **To measure:** whether games at their caps meet those step costs on each reference device, and whether a tier 3 device passes `tier3@30` at all; if few do, the levers are fewer steps per rollback (a lower K, with the longer delay that P = K brings), a larger X with less left for render, or no live play on that tier. If a game fails `tier2@60` and passes `tier2@30`, a tier 2 seat plays it on the tier 3 profile (30 Hz frames and the longer delay) for the whole session, which tier 2's 30 Hz frame floor allows (engine-review.md 7.3); that needs a real step cost under about 2.4 ms on the tier 2 device, which is the same open measurement. The choice is made once, in the room check of 4.2, never during a session. If both fail, the game isn't offered live on that device, and Nova offers a ghost run instead.

Because P equals K (5.1), a client that passes the gate never has to re-simulate more steps in one frame than the gate measured. If a frame still overruns in practice (a slow device, thermal throttling), the client finishes the re-simulation on the next frame and draws the last predicted frame again in between. This costs one frame of visible delay, never changes the result, and is counted in the session's telemetry so the gate's targets can be corrected. Catching up after a reconnect or a resync is longer than P and is handled separately, over as many frames as it needs (4.5).

```toml
[rollback]                  # targets until the device lab measures them
# Keyed by profile (tier and presentation rate); a seat reads its profile's entry, so a
# tier 2 seat on tier2@30 takes tier 3's K, X, floor and P
resim_steps = { "tier1@60" = 9, "tier2@60" = 7, "tier2@30" = 5, "tier3@30" = 5 }
resim_ms_p95 = { "tier1@60" = 6.0, "tier2@60" = 5.0, "tier2@30" = 12.0, "tier3@30" = 12.0 }   # restore, K steps and one snapshot_into
input_delay_floor_steps = { "tier1@60" = 3, "tier2@60" = 3, "tier2@30" = 6, "tier3@30" = 6 }
input_delay_max_steps = 10
prediction_cap_steps = { "tier1@60" = 9, "tier2@60" = 7, "tier2@30" = 5, "tier3@30" = 5 }   # equals resim_steps
input_jitter_margin_steps = 1      # the deadline and D are derived per session (5.1)
gate_margin = 1.25                 # proposed; applied to the calibrated gate_ms
# The step_ms coefficients (base_ms, body_ms per mode, unit_ms, restore and snapshot ms per MB)
# are measured per engine build on each tier's reference device and stored in the review
# config, not here
```

This block and build-plan.md section 6.8's `[rollback]` block have the same keys and values; only the comments differ, since 6.8's point back here. 6.8 is the copy in `budgets.toml`.

**The profile is fixed for the session.** **Proposed (pending Naib):** engine-review.md 7.3's runtime step-down (a tier drops when more than 10% of frames are dropped over 3 seconds) doesn't change a seat's frame rate or rollback profile while it's in a live session, because the delay floor, K and P were set for the profile chosen in 4.2. The renderer may still drop to a lighter look set (world-packs.md 7.1), which changes nothing in the simulation. A seat that would have stepped down keeps its profile, finishes any re-simulation on the next frame as below, and is counted in the session's telemetry; the step-down applies again once the session ends. Ghost runs and solo play step down as usual.

### 5.4 Tier 3 at 30 Hz

**Contract:** the simulation steps at 60 Hz on every device and in the `Session` object, so a session's hashes don't depend on who's playing. "30 Hz" is tier 3's frame rate and input rate, not its step rate.

- A tier 3 device renders at 30 Hz and runs two steps per frame, as eng 4.7 already says.
- Its seat writes one Pad record per frame, so each record holds for two steps. The tape format already allows this (a record holds until the next).
- A session with a seat on a 30 Hz profile (`tier3@30`, or `tier2@30` for a tier 2 device) has an input delay of at least 6 steps (5.1). That delay applies to every seat, so the inputs the tier 3 device waits for were stamped far enough ahead that its rollback stays within K = 5.
- The other seats pay for this with the same delay on their own controls. That's the tradeoff for keeping rollback within what the slowest device can re-simulate.

### 5.5 Predicted and confirmed host events

When a client re-simulates a step, the kernel raises that step's events again. Without a rule, sounds, particles and `say` bubbles would play twice, and some would play for things that didn't happen once confirmed.

**Contract.**

1. **Every presentation-ring record carries an event key**: a 64-bit hash of (step, event kind, the compiled rule index and action index that produced it, or the kernel source for kernel events, or the module index, the `self` spawn key, the `other` spawn key), laid out in spec/abi-v1.md section 7.4. The simulation holds compiled indices, not ids, and within one version an index names the same element on every pass. Spawn keys are never reused within a round (things-and-players.md 2.2), and re-simulation is deterministic, so the same happening produces the same key on every pass.
2. **Every record is marked predicted or confirmed** by the host, from whether its step is past the last confirmed step when it's drained. The kernel doesn't know; the host does.
3. **During rollback the host steps one step at a time and drains the ring after each**, so the ring (sized for 4 steps, eng 4.5) never overflows during re-simulation.
4. **Cosmetic cues play once per event key.** The host keeps the set of keys it has played for every step newer than the last confirmed step minus P. A cue whose key it has already played is skipped. A new key plays at once, even if late.
5. **A predicted cue whose key doesn't appear after confirmation** is left to finish if it's shorter than 300 ms (a sound effect, a burst of particles). Longer cues (a `say` bubble, a looping sound, a camera shake) fade out over 100 ms. **Proposed (pending Naib)** values.
6. **Outcomes are confirmed only.** `win`, `lose`, `end`, the end card and anything that leaves the stage are shown only for confirmed steps, and only once the result agrees with the `Session` object's. A kid never sees "You won" taken back. In the fallback where the object doesn't step the simulation (6.4), the object has no result of its own, so the agreement is between clients instead, as 6.4 says.
7. **The HUD reads state, not events**, so counters and meters correct themselves after a rollback without any event handling.

| Kind | Examples | Predicted | Confirmed |
|---|---|---|---|
| Cosmetic cue | `play-effect`, sounds, particles, `say`, haptics, score pop-ups | Plays once per key | Skipped if already played |
| Outcome | `win`, `lose`, `end`, end card | Never | Shown once, after the object agrees |
| HUD | counters, meters, hearts | Drawn from current state | Drawn from current state |
| Logs and analytics | turn log, Lumen inputs | Never | Recorded once |

This adds a field to each presentation-ring record (A9 or eng 4.5 owns the layout). In solo play nothing is ever predicted, so the dedupe set stays empty.

### 5.6 The `LiveClient` in Rust

**Decided (Naib, 2026-12-25, console-release.md section 6 item 3).** The client side of sections 5.1 to 5.5 is one Rust type, `LiveClient`, in `crates/engine/src/live.rs` (monorepo.md), compiled into `sim.wasm` and the native host library and built by LIV-4. Wherever this section says "the client" or "the host" does something to the simulation, the `LiveClient` does it:

- prediction: repeating each other seat's last confirmed Pad, and the cap at P (5.1);
- on every confirmation, restoring the one rollback snapshot, re-simulating to the new confirmed step, taking the new snapshot and re-simulating forward (5.1, 5.2);
- marking each presentation-ring record predicted or confirmed, stepping one step at a time during rollback and draining the ring after each, and the once-per-key cue set (5.5);
- the outgoing `choice` queue: choices rejected with `ChoiceQueueFull` are kept in order and sent again after the step runs (ui-and-brand.md 2.5), and confirmed choices are applied in exactly the order the `Session` relayed.

TypeScript keeps only the socket: `partysocket`, the message encoding, the clock-sync exchange and the "Waiting for your friend" and "Catching up" overlays. It passes confirmed records and acknowledgements into the `LiveClient` through `@wishbox/engine` and takes outgoing inputs and drained cues back out. `packages/client` holds no rollback, prediction or dedupe logic (the thin client rule, ADR 021).

Why it's in Rust: rollback logic written twice drifts, keeping it beside the simulation removes copies of snapshots and ring records across the wasm boundary on the web, and a native host runs the same code (ADR 011 as amended). The `Session` object in workerd steps confirmed inputs only and doesn't use the `LiveClient`.

---

## 6. Running `sim.wasm` in a Durable Object (M5)

### 6.1 Constraints to confirm

Each line below is to confirm against current Cloudflare docs before the hosting ADR is accepted. The values given are from memory and may be wrong or out of date.

| Constraint | What we expect | Why it matters here |
|---|---|---|
| Runtime WebAssembly compilation | Workers don't allow compiling WebAssembly from bytes at run time (`WebAssembly.compile` or `instantiate` on an ArrayBuffer); modules must be uploaded with the script and imported | Every engine build a live session can use must be bundled at deploy (6.2) |
| Script size | A compressed size cap per Worker that depends on the plan, with every bundled `.wasm` counting towards it | Caps how many engine builds one Worker can carry |
| Memory | A per-isolate cap (about 128 MB), possibly shared by several objects in one isolate | An 8 MB arena per session fits, but the number of sessions per isolate needs checking, with a world pack's `sim.bin` held beside it |
| Outbound fetches | Subrequest count and response size limits per request or event, and whether a fetch at session start counts against the CPU limit | `Session` fetches the sim binary and any pack `sim.bin` at load (6.2) |
| CPU time | A per-request or per-event CPU limit, and how WebSocket messages and alarms count against it | Stepping the simulation in bursts as confirmations arrive must fit |
| Timers and hibernation | Alarm and `setTimeout` resolution, and whether a pending alarm or timer prevents hibernation (Rally's plan notes that an alarm blocks it) | Deadlines (4.3) need a timer; the object should be idle between bursts |
| WebSocket limits | Message size, messages per second per object, and how messages are billed. From memory, the message cap is around 1 MiB, far below an 8 MB snapshot | 60 small input messages a second per seat is the expected load. Snapshots for a resync or a reconnect after a reload go in chunks under the cap (4.6) |
| Durable Object storage | The size cap per value (key-value storage) or per row (SQLite-backed storage), the total per object, the writes per transaction, and how writes are billed. From memory, a value is capped at around 128 KiB on key-value storage, far below 8 MB | Checkpoints and the stored confirmed tape are written in chunks under the value cap (4.6); the chunk size and checkpoint cadence follow the confirmed values |
| Deploys | What happens to running objects and open sockets on a new deploy, and whether gradual deployments keep a session on one version | A deploy mid-round must look like a reconnect, not a lost game |
| Placement and data location | Where an object is created, location hints, and which jurisdictions can be restricted (Canada may not be one) | The hosting ADR's data-location statement |
| Logs | What Workers logging, tail and Logpush record by default, and their retention | O2: logs must carry ids, not content |
| Pricing | Requests, duration, WebSocket message ratio and storage | The cost per session minute (to measure, with Rally's cost model) |

### 6.2 Engine builds the live layer carries

Because the object can't compile an engine it receives at run time (to confirm), the Worker can only run engine builds that were bundled when it was deployed.

**Contract:**

- A live session runs exactly the engine build the game version pins (A1), on every client and in the object.
- The live Worker bundles a fixed set of `sim.wasm` builds, listed in its deploy manifest by sha256. **Proposed (pending Naib):** the current release and the one before it.
- Live play is offered only for game versions pinned to a carried build. A game pinned to an older build is upgraded first: the normal engine upgrade path makes a new version on the current build, which is reviewed and certified like any version, and the live session uses that.
- Ghost runs aren't affected. They run on the client, which loads any build in the engine manifest.
- Rapier builds aren't carried while Rapier is deferred (kernel-contracts.md 3.4), so games that use it aren't offered live.
- The object loads only the **sim binary**, the compiled sim projection of the recipe, and the **sim part of a pinned world pack** (`sim.bin`, world-packs.md sections 2.3 and 3.4) if the game uses one. The look, the text table and the module source stay on the clients. The sim projection holds text ids, not strings, so no kid-written visible text reaches Cloudflare. **Contract**, to check against the schema's projections when SCH-1 lands.

**Where the object gets those bytes.** **Contract:** the engine builds are bundled with the Worker, but the per-game bytes are fetched at session start, so they don't count against the script size cap.

- When the AWS API creates a room (4.2), it puts in the room-create call the sim binary's hash, the pinned `sim.bin` hash if any, and a signed URL for each that expires in a few minutes. The sim binary's URL reads the version blob from S3 under the owning family's prefix; the `sim.bin` URL reads the pack from the CDN, where every pinned pack is kept (world-packs.md section 3.5).
- `Session` fetches both once, checks each against its hash with the same BLAKE3 check the schema uses (bundled with the Worker beside the carried builds), and refuses to start the session on a mismatch, as world-packs.md treats a mismatch as a load error.
- The bytes are held in the `Session`'s memory and storage for the session only and deleted with the rest of its storage (8.2). **Proposed (pending Naib):** there's no cache across sessions, in R2 or elsewhere, so a rematch fetches again. If fetch cost or start time turns out to matter, a cache keyed by hash is the change to make, and the hosting ADR would have to record it.
- This is the one read from Cloudflare to AWS, and it reads only those two blobs by URL. The live layer still has no database connection and no credentials of its own for AWS storage (8.1).

If two builds don't fit the script size cap, the fallback is one Worker per engine build, each with its own `Session` class, with the room routing to the Worker that matches the game's pin. Whether objects in several Workers can be addressed that way is to confirm against current Cloudflare docs.

The size line for this goes in `budgets.toml` once `sim.wasm` is measured at P0-6:

```toml
[size]
live_worker_bundle = 0      # all carried sim.wasm builds plus the Worker, against the confirmed cap
```

### 6.3 workerd in the determinism matrix

The object's hash decides resyncs (4.4), so the object's runtime has to be in the matrix like any browser.

| Tier | Change to build-plan 6.7 |
|---|---|
| Per commit | Add workerd, running `sim.wasm` through the Workers test pool (as Rally tests its objects), on the golden subset and every committed repro |
| Nightly | Add a canary `Session` on the deployed live Worker that replays the full corpus's multi-seat tapes and reports hashes, since the deployed runtime may be a newer V8 than the workerd version in CI |
| Gate | A live session between two lab devices and the deployed object, with induced latency, for every game in the parity set that is live-eligible |

Comparison follows the existing rule: every step for the first 600 steps, then every 60th, reporting the first differing step and group.

### 6.4 If the object can't run the simulation

If the constraints in 6.1 rule out stepping `sim.wasm` in the object (CPU, memory or cost), the fallback keeps everything except the server-side hash:

- The object still relays, confirms and owns the tape (4.3), so every client still converges.
- Hash checks compare clients with each other, and seat 0's client is the reference for resyncs.
- **What confirms an outcome.** **Proposed (pending Naib):** each client sends the object its final state hash and result for the end step. The object shows the end card to everyone once every client's hash and result agree. If they disagree, seat 0's client is the reference, as for resyncs: the others resync to it and the end card shows seat 0's result.
- The result is still certified, later: the AWS certify job replays the confirmed tape on the pinned build (kernel-contracts.md 4.5) before the result is written as final. Until then the result screen shows the clients' agreed result. If the certify job disagrees, the certified result is the one stored and shown in history, and the session is logged as a determinism incident (4.4). The end card a child already saw isn't changed, so in this mode "You won" can be corrected later in history, which is the one place rule 6 of 5.5 is weaker.

This is weaker only against a modified client, which matters little between approved friends, and it moves the simulation cost off Cloudflare entirely. **To measure:** object CPU per session minute for the parity set at two and four seats.

---

## 7. Ghost runs

A ghost run is a friend's or sibling's recorded run replayed beside the kid's own, as Rally's ghosts are. It needs no live layer.

- **A ghost is a single-seat tape** (kernel-contracts.md 4.4) for one game version, plus the result. It holds inputs and hashes only.
- **It replays in the review instance, ahead of the kid's run**, on the client (engine-flexibility.md 11.2). **Contract:** a ghost run adds no second play instance and no arena. Nobody edits during a race, so review is paused, and its instance, which already runs in a worker on every tier (engine-review.md section 8), is loaded with the ghost's game version and pinned engine build. It replays the ghost's tape off the main thread and writes the ghost's pose for each step into a ring buffer, the `ghost_track` line in 5.2. The stage draws the ghost from that buffer. The main thread steps only the kid's run, so the frame budget and the tier 3 step count are unchanged, and the B13 memory table gains only the ring buffer. When the race ends, the review instance reloads the kid's draft and review resumes.
- **The worker stays ahead of the stage.** The race starts once the buffer holds 2 seconds of the ghost's steps, and the worker keeps filling it while the kid plays. The worker runs on its own thread and only has to step the ghost at the game's normal rate, one step per step of the race, so it competes with nothing on the main thread. If the buffer runs dry (a slow device, throttling), the ghost freezes in place until it refills, and the kid's run carries on. The ghost's result comes from its stored result, so a frozen ghost never changes who finished first. **To measure:** whether tier 3's worker keeps a 2-second lead at the game's caps.
- **The replay checks its hashes.** The worker compares the tape's hashes as it replays. On a mismatch the ghost fades out, the race carries on solo, and the mismatch is logged as a determinism incident, as in 4.4.
- **Proposed (pending Naib): the ghost shows its hero only.** The ring buffer holds the ghost's hero pose, animation state and facing per step, not the rest of its world, so the ghost is drawn as a translucent hero over the kid's stage. The two runs never interact, so it works for any game with one seat. At a 32-byte pose and a 10-second buffer, the track is about 19 KB at 60 Hz, which the 1 MB line rounds up. The pose layout is spec/abi-v1.md section 7.5's `GhostPose`, built by the review worker from the hero's frame record; it never crosses the wasm boundary.
- **The kid chooses to share a run.** After a finished run, the end card offers "Let friends race this". Within a family (L0) that's all it takes. Across families (L2) the run is shared only to friends who already have the game through a `friend` share.
- **Proposed (pending Naib): a ghost shared across families needs a grown-up.** The child's tap puts the run on their grown-up's dashboard, and it reaches friends only once the grown-up approves it, as for a game shared with a friend (3.3). The same per-friendship auto-approve setting covers ghosts, so a grown-up who already trusts a friendship approves once. This keeps every flow that sends something to another family behind a grown-up, as in 3.1 to 3.3. A ghost holds no text, voice or image, so the risk is lower than a game share; if Naib prefers, the child's tap alone could be enough for friends who already have the game.
- **Storage stays in the owner's family.** The tape is a version blob under the owner's family prefix and key, served to friends through the share. Revoking the friendship or deleting the child removes access at once and the blob through the normal deletion path.
- **A ghost needs the same version.** If the friend's game has moved on, the ghost is offered only on the version it was recorded on, which the player can open from the share.

---

## 8. The hosting ADR outline

H11 asks for this ADR before G0, and engine-flexibility.md section 13 lists it as open. This is its outline; the ADR itself was planned for Phase 0 (P0-1, alongside ADR 008 on hosting, observability and auth) and is now due before any LIV unit starts (ADR 017). Nothing runs on Cloudflare before it's merged (section 2). Its sections on data from more than one family (8.2 to 8.4 as they apply to friends) are reviewed again as an R1 gate (releases-and-turns.md section 1.4).

### 8.1 Decision to record

- Accounts, recipes, versions, tapes, shares, friendships and results stay on the O1 stack (AWS, `ca-central-1`, Postgres with per-family keys).
- The live layer (Worker, `Player`, `Room`, `Session`) runs on Cloudflare, as in Rally. Unlike Rally, it has no database connection: no Hyperdrive, no Postgres. It talks to AWS through three paths only: signed tickets and room-create calls inbound, a fetch of the sim binary and any pack `sim.bin` by signed URL at session start (6.2), and the outbox outbound.
- **Proposed (pending Naib):** no R2 match logs. Rally keeps them for 12 months; Wishbox keeps the confirmed tape on AWS under the retention in 8.3, so nothing from a session outlives it on Cloudflare.

### 8.2 What goes to Cloudflare

| Data | Held where | How long |
|---|---|---|
| Live id per child (random, not the child id) | `Player` storage | While the child has live play enabled; rotated on request |
| Signed ticket claims (live id, room, seat, expiry) | Memory | The connection |
| Room membership, ready flags, game version id | `Room` storage | Until the room closes |
| Sim binary (no visible text, no names), seed, engine build id | `Session` memory and storage | Until the session's result is written |
| World pack `sim.bin` (collision and anchors, no child data), fetched by hash (6.2) | `Session` memory and storage | Until the session's result is written |
| Signed fetch URLs for those two blobs | `Room` and `Session` memory | Minutes, until they expire |
| Per-seat confirmed inputs, reactions, state hashes, checkpoint snapshots | `Session` storage, as Rally's `Duel` checkpoints, written in chunks under the storage value cap (4.6) | Until the result is written, then deleted |
| Result per seat | `Session` outbox | Until the AWS API confirms the write |
| Client IP addresses, connection metadata | Cloudflare's network | Whatever Cloudflare retains by default, to confirm; we don't log them |
| Logs | Workers logging, if enabled | Ids and error codes only. **Proposed (pending Naib):** kept 7 days; the retention Cloudflare actually offers is to confirm |

**Contract:** play cards, child ids, family ids, display names, ages, the look, the text table and module source never go to Cloudflare.

### 8.3 What comes back to AWS, and retention

- **Session row and seat results** (3.2): kept with the families' other data, and deleted with them.
- **Each family's own seat stream** of the confirmed tape, as a version blob under that family's prefix: kept like the family's other tapes.
- **Evidence for a report outside a session**: the reported version and, for a ghost run, its tape, copied into the same evidence store keyed by report id and pinned until the report closes, at most 90 days, under the same rule as below. The reporting family's copy isn't needed, since the item is the other family's.
- **The combined multi-seat tape and the reaction log**, in a cross-family evidence store keyed by session id. **Proposed (pending Naib):** kept for 30 days for reports and determinism repros, then deleted. A report pins that session's evidence until the report closes, and at most 90 days. A determinism incident keeps the tape only after it's stripped to inputs and hashes, which it already is.

### 8.4 Deletion

This settles kernel-contracts.md open decision 20 (deleting one child's inputs from a shared tape). **Proposed (pending Naib):**

- Deleting a child or family deletes their seat streams with their other blobs, their session seat rows, their play card, live id, invites, blocks they made and friendships they were in.
- Any combined tape in the evidence store that includes the child is deleted at once, even inside the 30 days, unless it's pinned by an open report about that child, in which case it's deleted when the report closes.
- The other family keeps its own seat stream and result. Their session row shows the deleted seat as "a friend" with no play card, and their seat stream can't be replayed as a full session any more, which is acceptable because it's no longer needed for certification once the result is written.
- Cloudflare holds nothing that outlives a session, so deletion has nothing to reach there beyond the live id, which the deletion job removes from the `Player` object.

### 8.5 Other sections the ADR needs

- **Processor terms:** Cloudflare's DPA and subprocessor list, and how that fits O2 and the consent notice for R1. To confirm against current Cloudflare docs and with counsel.
- **Data location:** where objects run and whether that matters for the consent notice, given that session data is short-lived.
- **Operations:** an ops unit for the live layer (deploys, alerts on desync rate and outbox backlog, a runbook for a stuck session), which H11 noted was missing. It's LIV-5 in build-plan.md, whose acceptance tests each of the three, and L1 waits for it (section 2).
- **Cost:** the cost model per session minute from Rally's method, with the measurement from 6.4.
- **Platform limits:** every row of 6.1 confirmed against current Cloudflare docs (runtime WebAssembly compilation, script size, memory, outbound fetches, CPU time, and the WebSocket message and storage value caps that set the snapshot chunk size in 4.6), and the answer to whether one Worker carries every engine build or there is one Worker per build (6.2). Each confirmed value replaces its line in 6.1 and its `budgets.toml` line, and a limit that doesn't hold sends the ADR to 6.4's fallback.
- **Exit:** what moves if Cloudflare stops fitting. Rally keeps the door open to a Node server; here the protocol is the tape, so a Node relay running `sim.wasm` in worker threads (D1) is a direct replacement.

---

## 9. Tests

- **Friendship model:** a friendship needs both approvals; an expired or used code fails; a blocked pair can't be reconnected by a new invite; revoke withdraws shares and hides ghosts at once; a report blocks; link tables pass the extended DAT-1 test; the subject of a report can't read it.
- **Reports outside a session:** a report on a friend's shared game and one on a friend's ghost run each reach the moderation console (PIL-2) with the item they name pinned as evidence, and the reporting grown-up's dashboard shows the note. This is LIV-1's test, and it's part of the L2 integration test below.
- **What crosses families:** an integration test plays a full L2 and L3 flow between two test families and checks every row and blob the second family can read against the table in 3.5, failing on anything else. In the L2 part, the second family reports the first family's shared game and ghost run, and the test checks both reports reach the moderation console with their evidence.
- **Cloudflare payloads:** a test captures every message and storage write in the objects during a session and fails if any contains a child id, family id, play name or text-table string.
- **Relay:** two and four seats with random latency, jitter, drops and reconnects converge on one confirmed tape, byte for byte, and that tape certifies on the server.
- **Chunked snapshots:** a resync and a reconnect after a reload, for a game whose used arena is larger than one message, send chunks no larger than the configured size, assemble to the object's BLAKE3 hash and end with the same hash as a straight replay; a dropped chunk triggers a new `resync`; the other seats' confirmations keep flowing during the transfer.
- **Reconnect without a snapshot:** a client that kept its state receives only confirmed records after `through_step`, and no snapshot.
- **Checkpoints:** no storage write in a session exceeds the configured value size; an object restarted mid-round recovers from its latest manifest and stored tape with the same hash as an uninterrupted run; a checkpoint interrupted before its manifest is ignored.
- **Ghost runs:** a ghost replays in the review instance with no second play instance created; the ghost's poses match a straight replay of its tape; a starved buffer freezes the ghost without changing the kid's run or the ghost's result; a planted hash mismatch fades the ghost and logs an incident; review resumes on the draft after the race.
- **Deadline:** an input arriving after its deadline is dropped, the seat's last Pad is repeated, and every client's tape agrees.
- **Rollback:** for every game in the parity set that is live-eligible, a session with random late inputs ends with the same final hash as a straight replay of its confirmed tape.
- **`LiveClient`:** the rollback, cue and choice-queue tests run against the Rust `LiveClient` through both `sim.wasm` and the native host library with the same hashes, and a guard check finds no rollback, prediction or dedupe code in `packages/client` (5.6).
- **Cues:** in a session with forced rollbacks, every cosmetic cue's key plays at most once; no outcome is shown before it's confirmed; a predicted cue that's contradicted fades within the set time.
- **Tier 3 profile:** a session between a tier 1 and a tier 3 profile has identical hashes on both, with the tier 3 seat's Pad records held for two steps.
- **Rollback gate:** the gate in 5.3 runs per game version in review and stores a result per profile; a game over a profile's X isn't offered on it; a tier 2 seat whose version fails `tier2@60` and passes `tier2@30` plays at 30 Hz with the session's delay floor at 6 and its own P and K at 5, and a room with a seat that passes no profile closes before a `Session` exists.
- **Calibration:** on each reference device, the fitted `gate_ms` for the calibration corpus is within the gate margin of a direct measurement of restore, K steps and `snapshot_into`; changing the coefficients changes `review_config_hash`.
- **Engine builds:** the live Worker refuses a session for a version pinned to a build it doesn't carry, and the upgrade path produces a version it does.
- **Sim bytes:** `Session` fetches the sim binary and a pack `sim.bin` by signed URL, refuses to start on a hash mismatch or an expired URL, and holds nothing from them after its storage is deleted.
- **Deadline and delay:** for random up and down latencies per seat, the derived deadline and D keep every late-input rollback at or under P on each seat's profile, including a tier 2 seat on `tier2@30` at P = 5, and a session whose D would pass D_max isn't started.
- **Friendships:** a revoked pair can be friended again with a new invite; a blocked pair can't; a family resolves another seat's play card only while that friendship is active.
- **Fallback outcomes:** with simulation off in the object, the end card waits for every client's end hash to agree, and a certify disagreement replaces the stored result.
- **workerd:** the per-commit determinism tier includes workerd and fails on a planted divergence.
- **Deletion:** after deleting one child, nothing with their ids remains in sessions, seat streams, the evidence store, play cards, friendships or `Player` storage, and the other family's result still loads.

---

## 10. Changes needed elsewhere

This spec doesn't edit other files. These are the rows the build-plan rewrite (H1) and the owners of the other docs should carry. Status 2026-12-24: every row has been applied in the file it names; rows marked Applied say how.

| Where | Change |
|---|---|
| engine-flexibility.md 7.2 | Applied 2026-12-24: the "Not yet" example is online voice chat, and online play with an approved friend is in scope from R1 (this spec, section 2) |
| engine-flexibility.md 11.2, 11.3, 13 | Point to this spec for the friendship model, the protocol and the hosting ADR outline |
| build-plan O1, O2 | The hosting ADR in section 8 adds the Cloudflare live layer beside AWS and records what it receives |
| build-plan O7 | Applied: every family is in scope (D21), and the friend scope for R1 is in 3.7 here and in O7's R1 audience |
| build-plan DAT-1, eng 9.1, 9.4 | Applied: the tables in 3.2 and the link-table test in DAT-1; eng 9.1 and 9.4 revised in place to add the tables, the `friend` scope and the deletion rows in 8.4 |
| build-plan 6.7 | workerd per commit, the deployed canary nightly, and the live gate run (6.3) |
| build-plan B13, LIV-4, `budgets.toml` | `rollback_snapshot` and `ghost_track` in each tier's memory table, the ghost race and the gate calibration added to the device-lab run, the 10-minute live session with the session-buffer measurement and the tier 3 peak check (in LIV-4's acceptance), the `[rollback]` lines with `gate_margin`, and `live_worker_bundle` (5.2, 5.3, 6.2) |
| eng 4.5, A9 | The event key on each presentation-ring record (5.5), and the ghost pose layout (section 7) |
| build-plan section 5 units | Applied: LIV-1 friendship data and dashboard flows (M4), LIV-2 ghost runs (the R0 checks), LIV-3 Worker and objects in workerd, LIV-4 client rollback, cue dedupe and the per-profile rollback gate with its room check, LIV-5 live ops and moderation for reports (after G4, inside R1, O27); the hosting ADR is ADR 009 in P0-1 |
| game-taxonomy.md | "Online later" and "online multiplayer" under Later become online play with approved friends, still never with strangers |
| kernel-contracts.md 7, item 20 | Proposed in 8.4 here; kernel-contracts.md now points to 8.4 |

---

## 11. Open decisions

Proposed defaults agents build against until Naib decides:

1. **When live work starts.** As build-plan.md O27 has it: LIV-2 in the R0 checks, LIV-1 in M4, LIV-3 to LIV-5 after G4, inside R1, so there's no live play in R0 and L1 comes no earlier than LIV-3 to LIV-5. The hosting ADR comes before any LIV unit starts and must be merged before anything runs on Cloudflare, L1 included; its cross-family coverage is an R1 gate (section 2).
2. **The friendship rules** in 3.1: both grown-ups approve, invites start outside the app, no search or suggestions, play cards only.
3. **Invite codes.** 8 characters, single use, 72 hours (3.3).
4. **Asking for a friend.** A child's "Ask a grown-up to add a friend" puts a note on their own grown-up's dashboard only (3.3).
5. **Friend shares.** Each share needs the sharing child's grown-up, with an off-by-default auto-approve per friendship; the receiving family's friendship approval covers receiving games (3.3).
6. **Ghosts across families.** A ghost shared to a friend in another family needs the sharing child's grown-up, under the same auto-approve setting as game shares; within a family the child's tap is enough (section 7).
7. **Play names.** Free text up to 16 characters through the safety check, defaulting to the display name (3.3).
8. **Reports.** A fixed reason list for children, every report blocks, moderators close within 48 hours; sanctions beyond ending friendships need counsel (3.4).
9. **Dashboard notes.** A child's block or report puts a note on their grown-up's dashboard with the friend, the time and, for a report, the reason (3.4).
10. **Presence.** Off by default (3.5).
11. **Reactions.** The eight in 3.6, one per second and five per ten seconds, mutable by the child and the grown-up.
12. **Rooms as invitations.** No typed room codes (4.1).
13. **Who can share a room.** Every pair of seats is one family or an active friendship, so no friends of friends (3.2, 4.2).
14. **Round limits.** A 20-minute cap per round and a 15-second rematch window (4.2).
15. **The end card at the cap.** "Time's up" with no winner, while each seat's result row reads `left` (4.2).
16. **Delay, prediction and the deadline.** One input delay per session, P equal to K, the per-profile floors and caps in 5.1, D_max of 10 steps, and the deadline derived from P and measured latency (4.3, 5.1).
17. **Overlays.** "Catching up" after a resync or reconnect, and "Waiting for your friend" at the prediction cap, each after 250 ms (4.4, 5.1).
18. **Disconnects.** A 5-second gap without input becomes a leave (4.5).
19. **Rollback gate targets** in 5.3, with one snapshot re-taken on every confirmation (so the on-time re-simulation runs about every frame), `snapshot_into` inside X, X of 6, 5 and 12 ms, the tier 1 and tier 3 render and step lines, and a gate margin of 1.25 on the calibrated conversion from the stress run's work units and body load to milliseconds, with results per profile and the tier 2 fallback chosen in the room check (4.2, 5.1, 5.2, 5.3).
20. **Releasing review on tier 3** during a live session to fit the rollback snapshot (5.2).
21. **Cue timings.** Short contradicted cues finish under 300 ms; longer ones fade over 100 ms (5.5).
22. **Carried engine builds.** The current release and the one before it (6.2).
23. **No cache of sim bytes** across sessions on Cloudflare (6.2).
24. **Outcomes without simulation in the object.** Every client's end hash and result must agree before the end card, seat 0 is the reference on disagreement, and the certify job's result is the stored one (6.4).
25. **Evidence retention.** Combined tapes and reaction logs kept 30 days, pinned by an open report for at most 90 days (8.3).
26. **Deleting one child from a shared session,** as in 8.4.
27. **New units** LIV-1 to LIV-5 (section 10).
28. **No R2 match logs** on Cloudflare; the confirmed tape lives on AWS only (8.1).
29. **Workers log retention** of 7 days, ids and error codes only (8.2).
30. **Snapshot chunks and checkpoints.** 256 KiB chunks until the WebSocket cap is confirmed, and one checkpoint every 60 seconds of steps (4.6).
31. **Ghosts show the hero only,** drawn from a pose buffer filled by the review instance (section 7).
32. **A live seat's profile is fixed for the session:** a runtime tier step-down lightens only the look until the session ends (5.3).
33. **Evidence for reports outside a session:** the reported version and, for a ghost run, its tape, pinned under the report for at most 90 days (3.4, 8.3).

Still open, owned elsewhere:

34. **Counsel review** of the friendship model, reports and sanctions, and the consent notice, before R1 (H10).
35. **Cloudflare's processor terms and data location,** in the hosting ADR, to confirm against current Cloudflare docs.
36. **Finishability and fairness per seat** in multi-seat games, which decides which versions pass the live eligibility check in 4.2 (H5).
37. **The release definitions** R0, R1 and R2 (H10), which the stages in section 2 follow.

To confirm against current Cloudflare docs, in the hosting ADR: every row of 6.1, including the WebSocket message cap and the storage value cap that set the snapshot chunk size (4.6), whether one Worker per engine build can serve a room's sessions (6.2), and the limits on the session-start fetch of sim bytes (6.2).

To measure: snapshot and restore time per tier (5.2), compressed snapshot size, transfer time and checkpoint write cost (4.6), whether the ghost worker keeps its lead on tier 3 (section 7), re-simulation cost per game against the gate, and the per-tier calibration coefficients and their fit error (5.3), one-way latency to the object per seat and how often D lands above the profile floor (5.1), object CPU and cost per session minute at two and four seats (6.4), and real latency between two homes in different cities on home connections, which replaces the review's 80 to 150 ms estimate.
