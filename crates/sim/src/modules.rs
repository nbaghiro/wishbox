//! The module surface (ADR 005 section 5): what the game keeps for mechanic modules, which is
//! each module's state block per owner, its random streams and the glides its movement commands
//! started, and [`Surface`], the calls a module makes into the game while a hook runs. Blocks are
//! state section 18, queued kicks and glides section 5 and stream counters part of section 17
//! (abi-v1.md 9.2), so they are hashed, snapshotted and restored with the rest of the game.

use crate::blocks::stats::{Raised, Stats};
use crate::math::{Finite, S32, SVec3, Site, Vec3};
use crate::rng::mix;
use crate::seats::{Seat, SeatState};
use crate::state_hash::Stream;
use crate::world::{NO_OWNER, World};
use schema::{EventKind, STEPS_PER_SECOND};

/// The owner key of a module's game block.
pub const GAME_OWNER: u32 = u32::MAX;

/// The pad actions a module may declare in `inputs`, by number.
pub const ACTIONS: [&str; 6] = ["left", "right", "up", "down", "jump", "use"];

/// The state section that holds module blocks (abi-v1.md 9.2).
pub(crate) const SECTION: u16 = 18;

/// The state section that holds queued movement commands (abi-v1.md 9.2).
pub(crate) const COMMANDS: u16 = 5;

/// What a module's `onSteer` asked for (modules-and-blocks.md 4.3).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Steer {
    None,
    Hold,
    Towards(Vec3),
    Away(Vec3),
}

/// A movement command, applied at the start of the next Movement phase.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kick {
    /// Adds a velocity, in units per second, for this step.
    Impulse(Vec3),
    /// Replaces that step's movement with a velocity, in units per second.
    Override(Vec3),
    /// Puts the body at a point.
    Teleport(Vec3),
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Block {
    module: u16,
    slot: u32,
    words: Vec<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Draws {
    module: u16,
    stream: u32,
    counter: u32,
}

/// A movement spread over steps: `steps` more steps of `delta` each.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Glide {
    slot: u32,
    steps: u32,
    delta: SVec3,
}

/// A movement command queued for the next Movement, its vector stored as binary32.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Queued {
    key: u32,
    kind: u8,
    v: SVec3,
}

const IMPULSE: u8 = 1;
const OVERRIDE: u8 = 2;
const TELEPORT: u8 = 3;
const GLIDE: u8 = 4;

/// The module data a game owns.
#[derive(Debug, Clone, PartialEq, Default)]
pub(crate) struct ModuleState {
    blocks: Vec<Block>,
    draws: Vec<Draws>,
    glides: Vec<Glide>,
    kicks: Vec<Queued>,
    steers: Vec<(u32, Steer)>,
    /// The stat rows module calls wrote since the last wave, each with its value before the
    /// first write.
    touched: Vec<(usize, S32)>,
    /// The events the cascade ran this step, for the module pass.
    pending: Vec<Raised>,
}

impl ModuleState {
    /// Section 5: the kicks queued for the next Movement in queue order, then the glides in
    /// slot order, 32 bytes each. Nothing is written when none is queued.
    pub(crate) fn write_commands(&self, s: &mut Stream) {
        if self.kicks.is_empty() && self.glides.is_empty() {
            return;
        }
        s.begin(COMMANDS);
        s.u32(u32::try_from(self.kicks.len() + self.glides.len()).unwrap_or(u32::MAX));
        let kicks = self.kicks.iter().map(|q| (q.kind, q.key, 0, q.v));
        let glides = self
            .glides
            .iter()
            .map(|g| (GLIDE, g.slot, g.steps, g.delta));
        for (kind, key, steps, v) in kicks.chain(glides) {
            s.u8(kind);
            s.raw(&[0; 3]);
            s.u32(key);
            s.u32(steps);
            for b in v.bits() {
                s.u32(b);
            }
            s.raw(&[0; 8]);
        }
    }

    /// Reads section 5 back, or `None` where it doesn't parse.
    pub(crate) fn read_commands(&mut self, body: &[u8]) -> Option<()> {
        let mut r = Words { b: body, at: 0 };
        for _ in 0..r.u32()? {
            let [kind, ..] = r.take::<4>()?;
            let key = r.u32()?;
            let steps = r.u32()?;
            let v = SVec3::from_bits([r.u32()?, r.u32()?, r.u32()?]);
            r.take::<8>()?;
            match kind {
                IMPULSE | OVERRIDE | TELEPORT => self.kicks.push(Queued { key, kind, v }),
                GLIDE => self.glides.push(Glide {
                    slot: key,
                    steps,
                    delta: v,
                }),
                _ => return None,
            }
        }
        Some(())
    }

    /// The module streams' counters, written in section 17 after the fixed streams: a `u32`
    /// count, then `module u16`, reserved `u16`, `stream u32`, `counter u32` in module and
    /// stream order. Nothing is written when no module has drawn.
    pub(crate) fn write_streams(&self, s: &mut Stream) {
        if self.draws.is_empty() {
            return;
        }
        s.u32(u32::try_from(self.draws.len()).unwrap_or(u32::MAX));
        for d in &self.draws {
            s.u16(d.module);
            s.u16(0);
            s.u32(d.stream);
            s.u32(d.counter);
        }
    }

    /// Reads the module streams from what follows the fixed counters in section 17.
    pub(crate) fn read_streams(&mut self, rest: &[u8]) -> Option<()> {
        if rest.is_empty() {
            return Some(());
        }
        let mut r = Words { b: rest, at: 0 };
        for _ in 0..r.u32()? {
            let module = r.u16()?;
            r.u16()?;
            self.draws.push(Draws {
                module,
                stream: r.u32()?,
                counter: r.u32()?,
            });
        }
        Some(())
    }

    /// Section 18: for each module entry, the module's game block, then its instance blocks
    /// grouped by length, each entry `module u16`, reserved `u16`, `block_len u32`, `owners
    /// u32`, then per owner its slot and its block. A game no module has stored a block for
    /// writes no section.
    pub(crate) fn write(&self, s: &mut Stream) {
        if self.blocks.is_empty() {
            return;
        }
        s.begin(SECTION);
        for (module, game, len) in self.entries() {
            let owners: Vec<&Block> = self
                .blocks
                .iter()
                .filter(|b| b.module == module && (b.slot == GAME_OWNER) == game)
                .filter(|b| b.words.len() == len)
                .collect();
            s.u16(module);
            s.u16(0);
            s.u32(u32::try_from(len * 4).unwrap_or(u32::MAX));
            s.u32(u32::try_from(owners.len()).unwrap_or(u32::MAX));
            for b in owners {
                s.u32(b.slot);
                for w in &b.words {
                    s.u32(*w);
                }
            }
        }
    }

    /// The module entries in rank order: module, then the game before instances, then length.
    fn entries(&self) -> Vec<(u16, bool, usize)> {
        let mut out: Vec<(u16, bool, usize)> = Vec::new();
        for b in &self.blocks {
            let entry = (b.module, b.slot == GAME_OWNER, b.words.len());
            let rank = |e: &(u16, bool, usize)| (e.0, !e.1, e.2);
            let at = out.partition_point(|e| rank(e) < rank(&entry));
            if out.get(at) != Some(&entry) {
                out.insert(at, entry);
            }
        }
        out
    }

    /// Reads section 18 back, or `None` where it doesn't parse.
    pub(crate) fn read(&mut self, body: &[u8]) -> Option<()> {
        let mut r = Words { b: body, at: 0 };
        while body.len() - r.at >= 12 {
            let module = r.u16()?;
            r.u16()?;
            let len = usize::try_from(r.u32()?).ok()?;
            let owners = r.u32()?;
            if len % 4 != 0 || len > body.len() {
                return None;
            }
            for _ in 0..owners {
                let slot = r.u32()?;
                let words = (0..len / 4)
                    .map(|_| r.u32())
                    .collect::<Option<Vec<u32>>>()?;
                let at = self
                    .blocks
                    .partition_point(|b| (b.module, b.slot) < (module, slot));
                if self
                    .blocks
                    .get(at)
                    .is_some_and(|b| (b.module, b.slot) == (module, slot))
                {
                    return None;
                }
                self.blocks.insert(
                    at,
                    Block {
                        module,
                        slot,
                        words,
                    },
                );
            }
        }
        Some(())
    }

    /// The steering a module gave the body in this step's Behaviours, if any.
    pub(crate) fn steer_of(&self, key: u32) -> Option<Steer> {
        self.steers
            .iter()
            .rev()
            .find(|(k, _)| *k == key)
            .map(|(_, s)| *s)
    }

    /// Takes the commands for one body at the start of Movement: its kicks in the order they
    /// were given, then its glide's next step. Returns where the body starts its movement and
    /// whether an override replaces the mode's movement, or `None` when it has no command.
    pub(crate) fn commands(&mut self, key: u32, slot: u32, pos: Vec3) -> Option<(Vec3, bool)> {
        let dt = 1.0 / f64::from(STEPS_PER_SECOND);
        let mut out = None;
        for q in self.kicks.iter().filter(|q| q.key == key) {
            let (at, over) = out.unwrap_or((pos, false));
            let v = q.v.load();
            out = Some(match q.kind {
                IMPULSE => (at + v * dt, over),
                OVERRIDE => (pos + v * dt, true),
                _ => (v, over),
            });
        }
        if let Some(g) = self
            .glides
            .iter_mut()
            .find(|g| g.slot == slot && g.steps > 0)
        {
            let (at, over) = out.unwrap_or((pos, false));
            out = Some((at + g.delta.load(), over));
            g.steps -= 1;
        }
        out
    }

    /// Clears what lasts one Movement: the kicks it took, finished glides and glides on bodies
    /// that are gone, and this step's steering.
    pub(crate) fn end_movement(&mut self, world: &World) {
        self.kicks.clear();
        self.glides.retain(|g| {
            g.steps > 0
                && usize::try_from(g.slot)
                    .ok()
                    .and_then(|s| world.slots.get(s))
                    .is_some_and(|i| i.alive)
        });
        self.steers.clear();
    }

    /// The stat events module writes raise for the next wave, coalesced as rules.md 4.1 item 4
    /// says: each written row once, from its value before the first write to its value now.
    pub(crate) fn take_raised(&mut self, stats: &Stats) -> Vec<Raised> {
        let mut out = Vec::new();
        for (n, was) in std::mem::take(&mut self.touched) {
            stats.crossings(n, was, &mut out);
        }
        out
    }

    /// Sets the events the module pass delivers from.
    pub(crate) fn set_pending(&mut self, events: Vec<Raised>) {
        self.pending = events;
    }
}

struct Words<'a> {
    b: &'a [u8],
    at: usize,
}

impl Words<'_> {
    fn take<const N: usize>(&mut self) -> Option<[u8; N]> {
        let mut out = [0u8; N];
        out.copy_from_slice(self.b.get(self.at..self.at + N)?);
        self.at += N;
        Some(out)
    }
    fn u16(&mut self) -> Option<u16> {
        self.take().map(u16::from_le_bytes)
    }
    fn u32(&mut self) -> Option<u32> {
        self.take().map(u32::from_le_bytes)
    }
}

/// What a hook may reach of the game: module blocks, random streams, kernel reads, movement
/// commands, steering and the stats a bound need names. Keys are instance keys, and
/// [`GAME_OWNER`] names the game.
#[derive(Debug)]
pub struct Surface<'a> {
    pub(crate) world: &'a World,
    pub(crate) seats: &'a [Seat],
    pub(crate) stats: &'a mut Stats,
    pub(crate) modules: &'a mut ModuleState,
    pub(crate) finite: &'a mut Finite,
    pub(crate) seed: u64,
    pub(crate) step: u32,
}

impl Surface<'_> {
    /// The step being run.
    #[must_use]
    pub fn step(&self) -> u32 {
        self.step
    }

    /// The length of a step in seconds.
    #[must_use]
    pub fn dt(&self) -> f64 {
        1.0 / f64::from(STEPS_PER_SECOND)
    }

    /// The live instances' keys in spawn key order.
    #[must_use]
    pub fn live(&self) -> Vec<u32> {
        let mut keys: Vec<u32> = self.world.alive().map(|i| i.key).collect();
        keys.sort_unstable();
        keys
    }

    fn slot(&self, key: u32) -> Option<usize> {
        self.world
            .slots
            .iter()
            .position(|i| i.alive && i.key == key)
    }

    /// Whether the key names a live instance.
    #[must_use]
    pub fn exists(&self, key: u32) -> bool {
        self.slot(key).is_some()
    }

    #[must_use]
    pub fn pos(&self, key: u32) -> Option<Vec3> {
        self.slot(key).map(|s| self.world.slots[s].pos.load())
    }

    /// The seat that owns an instance, or `None` for an unowned one or the game.
    #[must_use]
    pub fn owner(&self, key: u32) -> Option<u8> {
        self.slot(key)
            .map(|s| self.world.slots[s].owner)
            .filter(|o| *o != NO_OWNER)
    }

    #[must_use]
    pub fn seats(&self) -> u8 {
        u8::try_from(self.seats.len()).unwrap_or(u8::MAX)
    }

    /// Whether a joined seat holds an action this step; actions count from 1 in [`ACTIONS`].
    #[must_use]
    pub fn held(&self, seat: u8, action: u8) -> bool {
        let Some(s) = self.seats.get(usize::from(seat)) else {
            return false;
        };
        if s.state != SeatState::Joined {
            return false;
        }
        let (x, y) = s.latched.axis0();
        let buttons = u16::from_le_bytes([s.latched.0[2], s.latched.0[3]]);
        match action {
            1 => x < 0,
            2 => x > 0,
            3 => y > 0,
            4 => y < 0,
            5 => buttons & 1 != 0,
            6 => buttons & 2 != 0,
            _ => false,
        }
    }

    /// The instances touching one, in key order.
    #[must_use]
    pub fn contacts(&self, key: u32) -> Vec<u32> {
        let Some(slot) = self.slot(key) else {
            return Vec::new();
        };
        let me = self.world.slots[slot];
        let mut out: Vec<u32> = self
            .world
            .alive()
            .filter(|o| {
                o.key != key
                    && o.space == me.space
                    && crate::modes::collide::overlaps(
                        me.pos.load(),
                        me.half.load(),
                        o.pos.load(),
                        o.half.load(),
                    )
            })
            .map(|o| o.key)
            .collect();
        out.sort_unstable();
        out
    }

    /// Whether no live instance stands in a unit cell, within 64 cells of the origin.
    #[must_use]
    pub fn open(&self, x: i32, y: i32) -> bool {
        if x.abs() > 64 || y.abs() > 64 {
            return false;
        }
        !self.world.alive().any(|i| {
            let p = i.pos.load();
            let (cx, cy) = (f64::from(x), f64::from(y));
            p.x >= cx - 0.5 && p.x < cx + 0.5 && p.y >= cy - 0.5 && p.y < cy + 0.5
        })
    }

    fn owner_slot(&self, owner: u32) -> Option<u32> {
        if owner == GAME_OWNER {
            return Some(GAME_OWNER);
        }
        self.slot(owner).and_then(|s| u32::try_from(s).ok())
    }

    /// A module's state block for an owner, `len` words, zeros if it has none yet.
    #[must_use]
    pub fn block(&self, module: u16, owner: u32, len: usize) -> Vec<u32> {
        let found = self.owner_slot(owner).and_then(|slot| {
            self.modules
                .blocks
                .iter()
                .find(|b| b.module == module && b.slot == slot)
        });
        match found {
            Some(b) if b.words.len() == len => b.words.clone(),
            Some(_) | None => vec![0; len],
        }
    }

    /// Stores a module's state block for an owner; a block for an owner that isn't live is
    /// dropped.
    pub fn set_block(&mut self, module: u16, owner: u32, words: &[u32]) {
        let Some(slot) = self.owner_slot(owner) else {
            return;
        };
        let blocks = &mut self.modules.blocks;
        match blocks.binary_search_by_key(&(module, slot), |b| (b.module, b.slot)) {
            Ok(at) => words.clone_into(&mut blocks[at].words),
            Err(at) => blocks.insert(
                at,
                Block {
                    module,
                    slot,
                    words: words.to_vec(),
                },
            ),
        }
    }

    /// The next draw of a module's named stream, or `None` once the stream is spent.
    pub fn draw(&mut self, module: u16, stream: u32) -> Option<u64> {
        let draws = &mut self.modules.draws;
        let at = match draws.binary_search_by_key(&(module, stream), |d| (d.module, d.stream)) {
            Ok(at) => at,
            Err(at) => {
                draws.insert(
                    at,
                    Draws {
                        module,
                        stream,
                        counter: 0,
                    },
                );
                at
            }
        };
        let n = draws[at].counter;
        draws[at].counter = n.checked_add(1)?;
        let key = mix(self.seed ^ mix((u64::from(module) << 32 | u64::from(stream)) ^ 0x006D_6F64));
        Some(mix(key.wrapping_add(u64::from(n))))
    }

    /// Queues a movement command for this step's Movement.
    pub fn kick(&mut self, key: u32, kick: Kick) {
        if !self.exists(key) {
            return;
        }
        let (kind, v) = match kick {
            Kick::Impulse(v) => (IMPULSE, v),
            Kick::Override(v) => (OVERRIDE, v),
            Kick::Teleport(v) => (TELEPORT, v),
        };
        let site = Site {
            section: COMMANDS,
            index: u32::try_from(self.modules.kicks.len()).unwrap_or(u32::MAX),
        };
        let v = SVec3::store(v, site, self.finite);
        self.modules.kicks.push(Queued { key, kind, v });
    }

    /// Moves a body by `total` over `steps` steps, replacing any glide it had.
    pub fn glide(&mut self, key: u32, total: Vec3, steps: u32) {
        let Some(slot) = self.slot(key).and_then(|s| u32::try_from(s).ok()) else {
            return;
        };
        self.modules.glides.retain(|g| g.slot != slot);
        if steps == 0 {
            return;
        }
        let site = Site {
            section: COMMANDS,
            index: slot,
        };
        let delta = SVec3::store(total * (1.0 / f64::from(steps)), site, self.finite);
        let at = self.modules.glides.partition_point(|g| g.slot < slot);
        self.modules.glides.insert(at, Glide { slot, steps, delta });
    }

    /// Whether a body is in a glide.
    #[must_use]
    pub fn busy(&self, key: u32) -> bool {
        self.slot(key)
            .and_then(|s| u32::try_from(s).ok())
            .is_some_and(|slot| self.modules.glides.iter().any(|g| g.slot == slot))
    }

    /// Sets the steering a body takes in this step's Movement.
    pub fn steer(&mut self, key: u32, steer: Steer) {
        self.modules.steers.push((key, steer));
    }

    /// A stat's value for an owner: a seat for a player stat, ignored for a game stat.
    #[must_use]
    pub fn stat(&self, stat: u16, owner: u32) -> Option<f64> {
        self.stats
            .rows
            .iter()
            .find(|r| {
                r.stat == stat && (r.owner == owner || r.owner_kind == schema::OwnerKind::Game)
            })
            .map(|r| r.value.load())
    }

    /// Sets a stat within its bounds, as `set-stat` does: the stat events it raises go into
    /// the next wave. A stat or owner that doesn't exist is left alone.
    pub fn set_stat(&mut self, stat: u16, owner: u32, value: f64) {
        let found = self.stats.rows.iter().position(|r| {
            r.stat == stat && (r.owner == owner || r.owner_kind == schema::OwnerKind::Game)
        });
        let Some(n) = found else {
            return;
        };
        if !self.modules.touched.iter().any(|(t, _)| *t == n) {
            self.modules.touched.push((n, self.stats.rows[n].value));
        }
        self.stats.set(n, value, self.finite);
    }

    /// The events the cascade ran this step before the module pass, in wave and raise order:
    /// each one's kind and the stat it names. Empty outside the module pass.
    #[must_use]
    pub fn events(&self) -> Vec<(EventKind, u16)> {
        self.modules
            .pending
            .iter()
            .map(|e| (e.event, e.stat))
            .collect()
    }

    /// The pinned sine.
    #[must_use]
    pub fn sin(x: f64) -> f64 {
        crate::math::sin(x)
    }

    /// The pinned cosine.
    #[must_use]
    pub fn cos(x: f64) -> f64 {
        crate::math::cos(x)
    }
}
