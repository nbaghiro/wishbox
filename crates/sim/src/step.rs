//! The game and its fixed step (rules.md 4.1): Input, Clocks and stats, States, Behaviours,
//! Movement, Contacts, Rules, Outcome and Frame, in that order, then the state stream,
//! snapshots and restore (abi-v1.md 8 and 9).

use crate::blocks::outcome::{Outcome, Side, Status};
use crate::blocks::rules::Fired;
use crate::blocks::schedules::{Cursor, Cursors};
use crate::blocks::stats::Raised;
use crate::blocks::{behaviours, controls, graphs, rules, slots, spawners, states, stats, view};
use crate::cost::Budget;
use crate::math::{Finite, S32, SVec3, Site, Vec3};
use crate::modes::collide::{Modes, Motion};
use crate::modules::{ModuleState, Steer, Surface};
use crate::rig::{self, Rig};
use crate::rng::Rng;
use crate::seats::{Pad, SeatError, SeatState, Seats};
use crate::spaces::Space;
use crate::state_hash::{self, Stream};
use crate::world::{Instance, World};
use schema::{BinaryError, BinaryRecipe, FLAG_ENDED, FLAG_NON_FINITE, FLAG_TRUNCATED};
use schema::{FrameLayout, ModeId, OwnerKind, SectionId};

/// What stopped the simulation, numbered as abi-v1.md 5.4 numbers it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FaultKind {
    BlockBudget = 1,
    FiringCap = 2,
    WaveDepth = 3,
    ModuleFuel = 4,
    ModuleScope = 5,
    ModuleNeed = 6,
    NonFinite = 7,
    EntityCap = 8,
    RngExhausted = 11,
    Internal = 12,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fault {
    pub kind: FaultKind,
    pub a: u32,
    pub b: u32,
}

impl Fault {
    #[must_use]
    pub fn new(kind: FaultKind, a: u32, b: u32) -> Fault {
        Fault { kind, a, b }
    }
}

/// Why `load` refused a recipe.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LoadError {
    Recipe(BinaryError),
    Fault(Fault),
}

/// Where the instance stands (the report region's `instance_state`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Loaded = 1,
    Ended = 2,
    Faulted = 3,
}

/// How a `step` call stopped (abi-v1.md 5.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    Completed = 0,
    Outcome = 1,
    Ended = 2,
    Fault = 3,
    Refused = 4,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StepOut {
    pub steps_run: u32,
    pub stop: Stop,
}

impl StepOut {
    /// The packed `StepResult`.
    #[must_use]
    pub fn packed(self) -> u32 {
        (self.steps_run & 0xFFFF) | ((self.stop as u32) << 16)
    }
}

/// What a step's hooks receive: the step being run and the work units spent so far.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StepCtx {
    pub step: u32,
    pub work_units: u32,
}

/// The module handlers' fixed points inside the step (monorepo.md, open decision 5). Each
/// returns the fuel it spent; an error is the fault that stops the step.
pub trait StepHooks {
    /// After the Input phase.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_input(&mut self, ctx: StepCtx) -> Result<u32, Fault>;
    /// After the Clocks and stats phase.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_step(&mut self, ctx: StepCtx) -> Result<u32, Fault>;
    /// In the Behaviours phase, once per moving body.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_steer(&mut self, ctx: StepCtx, key: u32) -> Result<u32, Fault>;
    /// In the Contacts phase, once per contact pair.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_contact(&mut self, ctx: StepCtx, a: u32, b: u32) -> Result<u32, Fault>;
    /// The module pass in the Rules phase, after the cascade.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn module_pass(&mut self, ctx: StepCtx) -> Result<u32, Fault>;
    /// [`StepHooks::on_input`] with the module surface, which is what the step calls.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_input_in(&mut self, ctx: StepCtx, _surface: &mut Surface<'_>) -> Result<u32, Fault> {
        self.on_input(ctx)
    }
    /// [`StepHooks::on_step`] with the module surface.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_step_in(&mut self, ctx: StepCtx, _surface: &mut Surface<'_>) -> Result<u32, Fault> {
        self.on_step(ctx)
    }
    /// [`StepHooks::on_steer`] with the module surface, where a module may set the body's
    /// steering.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_steer_in(
        &mut self,
        ctx: StepCtx,
        _surface: &mut Surface<'_>,
        key: u32,
    ) -> Result<u32, Fault> {
        self.on_steer(ctx, key)
    }
    /// [`StepHooks::on_contact`] with the module surface.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn on_contact_in(
        &mut self,
        ctx: StepCtx,
        _surface: &mut Surface<'_>,
        a: u32,
        b: u32,
    ) -> Result<u32, Fault> {
        self.on_contact(ctx, a, b)
    }
    /// [`StepHooks::module_pass`] with the module surface.
    ///
    /// # Errors
    ///
    /// A fault stops the step.
    fn module_pass_in(&mut self, ctx: StepCtx, _surface: &mut Surface<'_>) -> Result<u32, Fault> {
        self.module_pass(ctx)
    }
}

/// The hooks of a game with no mechanic modules.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct NoModules;

impl StepHooks for NoModules {
    fn on_input(&mut self, _: StepCtx) -> Result<u32, Fault> {
        Ok(0)
    }
    fn on_step(&mut self, _: StepCtx) -> Result<u32, Fault> {
        Ok(0)
    }
    fn on_steer(&mut self, _: StepCtx, _: u32) -> Result<u32, Fault> {
        Ok(0)
    }
    fn on_contact(&mut self, _: StepCtx, _: u32, _: u32) -> Result<u32, Fault> {
        Ok(0)
    }
    fn module_pass(&mut self, _: StepCtx) -> Result<u32, Fault> {
        Ok(0)
    }
}

/// The most steps one `step` call may run.
pub const STEPS_PER_CALL: u32 = 65_535;

/// The snapshot header (abi-v1.md 8.1).
pub const SNAPSHOT_MAGIC: [u8; 4] = *b"WBSN";
pub const SNAPSHOT_VERSION: u16 = 1;
pub const SNAPSHOT_HEADER_LEN: usize = 96;
pub const ABI_VERSION: u32 = 1;

/// This build's identity in snapshots: a snapshot restores only into the build that wrote it.
pub const BUILD_ID: [u8; 16] = *b"wishbox-sim-v1\0\0";

/// Why `restore_from` refused a snapshot (abi-v1.md 5.1, codes `0x0302` to `0x0307`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RestoreError {
    BadMagic,
    Version,
    Build,
    Recipe,
    Corrupt,
    HashMismatch,
}

/// One loaded game.
#[derive(Debug, Clone, PartialEq)]
pub struct Game {
    recipe: BinaryRecipe,
    seed: u64,
    step: u32,
    phase: Phase,
    end_step: u32,
    world: World,
    spaces: Vec<Space>,
    seats: Seats,
    rigs: Vec<Rig>,
    stats: stats::Stats,
    outcome: Outcome,
    rng: Rng,
    cursors: Cursors,
    machines: states::Machines,
    containers: slots::Containers,
    graphs: graphs::Graphs,
    budget: Budget,
    modes: Modes,
    finite: Finite,
    fault: Option<Fault>,
    accepted: u8,
    pads: Vec<u8>,
    layout: FrameLayout,
    frame: Vec<u8>,
    frame_seq: u32,
    work_units: u64,
    fuel: u64,
    modules: ModuleState,
}

impl Game {
    /// Loads a binary recipe with a seed: compiles its blocks, makes the start spawns and
    /// writes the first frame.
    ///
    /// # Errors
    ///
    /// `Recipe` when the binary recipe doesn't decode, `Fault` when the start spawns don't fit.
    pub fn load(binary: &[u8], seed: u64) -> Result<Game, LoadError> {
        let recipe = BinaryRecipe::decode(binary).map_err(LoadError::Recipe)?;
        let seats = recipe.seats;
        let spaces: Vec<Space> = crate::pack::spaces(&recipe.spaces, None).unwrap_or_default();
        let cap = spawners::cap(&recipe.templates, seats);
        let mut world = World::new(cap);
        let mut finite = Finite::default();
        let counters = spawners::start(&mut world, &recipe.templates, &spaces, seats, &mut finite)
            .map_err(LoadError::Fault)?;
        let layout = FrameLayout::new(&[
            (SectionId::Draw, cap),
            (SectionId::Rigs, usize::from(seats)),
            (SectionId::End, 1),
            (SectionId::EndSeats, usize::from(seats)),
        ]);
        let mut game = Game {
            accepted: controls::accepted_layout(&recipe.controls),
            stats: stats::Stats::new(&recipe.stats, seats),
            outcome: Outcome::new(recipe.sides, seats),
            seats: Seats::new(seats),
            rigs: vec![Rig::default(); usize::from(seats)],
            rng: Rng::new(seed, 1),
            cursors: Cursors { rows: counters },
            machines: states::Machines::default(),
            containers: slots::Containers::default(),
            graphs: graphs::Graphs::default(),
            budget: Budget::default(),
            modes: Modes::default(),
            fault: None,
            pads: vec![0; 16 * usize::from(seats)],
            frame: vec![0; layout.len()],
            layout,
            frame_seq: 0,
            work_units: 0,
            fuel: 0,
            modules: ModuleState::default(),
            seed,
            step: 0,
            phase: Phase::Loaded,
            end_step: u32::MAX,
            world,
            spaces,
            finite,
            recipe,
        };
        game.write_frame();
        Ok(game)
    }

    /// The binary recipe this game was loaded from.
    #[must_use]
    pub fn recipe(&self) -> &BinaryRecipe {
        &self.recipe
    }

    #[must_use]
    pub fn seat_capacity(&self) -> u8 {
        self.recipe.seats
    }

    pub(crate) fn world(&self) -> &World {
        &self.world
    }

    #[must_use]
    pub fn seed(&self) -> u64 {
        self.seed
    }

    #[must_use]
    pub fn sim_hash(&self) -> [u8; 32] {
        self.recipe.sim_hash
    }

    #[must_use]
    pub fn current_step(&self) -> u32 {
        self.step
    }

    #[must_use]
    pub fn phase(&self) -> Phase {
        self.phase
    }

    #[must_use]
    pub fn fault(&self) -> Option<Fault> {
        self.fault
    }

    #[must_use]
    pub fn work_units(&self) -> u64 {
        self.work_units
    }

    /// The block work units the last step spent.
    #[must_use]
    pub fn last_work_units(&self) -> u32 {
        self.budget.used()
    }

    /// The module fuel every step so far has spent.
    #[must_use]
    pub fn fuel(&self) -> u64 {
        self.fuel
    }

    #[must_use]
    pub fn frame_seq(&self) -> u32 {
        self.frame_seq
    }

    /// Each side's status, two bits per side from side 0.
    #[must_use]
    pub fn outcome_sides(&self) -> u64 {
        self.outcome
            .sides
            .iter()
            .enumerate()
            .take(32)
            .fold(0, |acc, (n, s)| acc | ((s.status as u64) << (2 * n)))
    }

    /// Each seat's result as Tape v1's outcome records it (abi-v1.md 11.1): result, place,
    /// side, a zero byte and the step it was decided, or `None` while the round goes on.
    pub(crate) fn seat_results(&self) -> Option<Vec<[u8; 8]>> {
        if self.phase != Phase::Ended {
            return None;
        }
        let cards = view::end_seats(&self.outcome, &self.seats.seats);
        let records = cards
            .iter()
            .zip(&self.seats.seats)
            .map(|(card, seat)| {
                let side = self.outcome.sides.get(usize::from(card[2]));
                let step = if seat.state == SeatState::Left {
                    seat.leave_step
                } else {
                    side.map_or(u32::MAX, |s| s.decided_step)
                };
                let mut out = [0u8; 8];
                out[..3].copy_from_slice(&card[..3]);
                out[4..].copy_from_slice(&step.to_le_bytes());
                out
            })
            .collect();
        Some(records)
    }

    /// Side 0's status.
    #[must_use]
    pub fn status(&self) -> Status {
        self.outcome
            .sides
            .first()
            .map_or(Status::Playing, |s| s.status)
    }

    /// The Pad region the host writes before each `step`, 16 bytes per seat.
    pub fn pads_mut(&mut self) -> &mut [u8] {
        &mut self.pads
    }

    #[must_use]
    pub fn frame(&self) -> &[u8] {
        &self.frame
    }

    /// Queues a seat event for the next Input phase.
    ///
    /// # Errors
    ///
    /// The seat error that refused it; the queue is then unchanged.
    pub fn seat_event(&mut self, seat: u32, kind: u32, arg: u32) -> Result<(), SeatError> {
        let controls = self.recipe.controls.len();
        self.seats.event(seat, kind, arg, self.step, controls)
    }

    /// Runs up to `n` steps with no modules.
    pub fn step(&mut self, n: u32) -> StepOut {
        self.step_with(n, &mut NoModules)
    }

    /// Runs up to `n` steps, calling the hooks at each fixed point, and stops early when the
    /// round ends or the game faults.
    pub fn step_with<H: StepHooks>(&mut self, n: u32, hooks: &mut H) -> StepOut {
        if n > STEPS_PER_CALL || self.phase != Phase::Loaded {
            return StepOut {
                steps_run: 0,
                stop: Stop::Refused,
            };
        }
        for done in 0..n {
            match self.one(hooks) {
                Err(fault) => {
                    self.fault = Some(fault);
                    self.phase = Phase::Faulted;
                    self.write_frame();
                    return StepOut {
                        steps_run: done,
                        stop: Stop::Fault,
                    };
                }
                Ok(true) => {
                    return StepOut {
                        steps_run: done + 1,
                        stop: Stop::Ended,
                    };
                }
                Ok(false) => {}
            }
        }
        StepOut {
            steps_run: n,
            stop: Stop::Completed,
        }
    }

    fn ctx(&self) -> StepCtx {
        StepCtx {
            step: self.step,
            work_units: self.budget.used(),
        }
    }

    /// The module surface over this game's parts.
    fn surface(&mut self) -> Surface<'_> {
        Surface {
            world: &self.world,
            seats: &self.seats.seats,
            stats: &mut self.stats,
            modules: &mut self.modules,
            finite: &mut self.finite,
            seed: self.seed,
            step: self.step,
        }
    }

    fn one<H: StepHooks>(&mut self, hooks: &mut H) -> Result<bool, Fault> {
        self.budget.reset();
        let pads: Vec<Pad> = self
            .pads
            .as_chunks::<16>()
            .0
            .iter()
            .map(|c| Pad(*c))
            .collect();
        self.seats.latch(&pads, self.step, self.accepted);
        let ctx = self.ctx();
        let mut fuel = u64::from(hooks.on_input_in(ctx, &mut self.surface())?);
        let wave = self.stats.tick(&mut self.finite);
        let ctx = self.ctx();
        fuel += u64::from(hooks.on_step_in(ctx, &mut self.surface())?);
        let ctx = self.ctx();
        for n in 0..self.world.slots.len() {
            let inst = self.world.slots[n];
            if !inst.alive {
                continue;
            }
            if inst.mode != ModeId::None {
                self.budget.charge(1)?;
                fuel += u64::from(hooks.on_steer_in(ctx, &mut self.surface(), inst.key)?);
            }
            self.move_body(n)?;
        }
        self.modules.end_movement(&self.world);
        for (a, b) in self.contacts() {
            let ctx = self.ctx();
            fuel += u64::from(hooks.on_contact_in(ctx, &mut self.surface(), a, b)?);
        }
        let fired = self.cascade(wave)?;
        let ctx = self.ctx();
        fuel += u64::from(hooks.module_pass_in(ctx, &mut self.surface())?);
        self.finish(fired, fuel)
    }

    /// Movement for one live body: it takes its movement commands first, then a moving body
    /// takes its mode's movement from where the commands put it, steered by this step's
    /// Behaviours, unless an override replaced that movement.
    fn move_body(&mut self, n: usize) -> Result<(), Fault> {
        let inst = self.world.slots[n];
        let site = Site {
            section: 3,
            index: u32::try_from(n).unwrap_or(u32::MAX),
        };
        let command = self.modules.commands(inst.key, site.index, inst.pos.load());
        if inst.mode == ModeId::None {
            if let Some((at, _)) = command {
                self.world.slots[n].pos = SVec3::store(at, site, &mut self.finite);
            }
            return Ok(());
        }
        let speed = self
            .recipe
            .templates
            .get(usize::from(inst.template))
            .map_or(0.0, |t| S32::from_bits(t.speed).load());
        let intent = match self.modules.steer_of(inst.key) {
            None | Some(Steer::None) => behaviours::steer(inst.owner, &self.seats.seats),
            Some(Steer::Hold) => Vec3::ZERO,
            Some(Steer::Towards(p)) => unit(p - inst.pos.load()),
            Some(Steer::Away(p)) => unit(inst.pos.load() - p),
        };
        let (start, over) = command.unwrap_or((inst.pos.load(), false));
        let motion = Motion {
            pos: start,
            vel: inst.vel.load(),
            intent,
            speed,
        };
        let m = if over {
            Motion {
                vel: start - inst.pos.load(),
                ..motion
            }
        } else {
            self.modes.advance(inst.mode, motion)?
        };
        let body = &mut self.world.slots[n];
        body.prev = body.pos;
        body.pos = SVec3::store(m.pos, site, &mut self.finite);
        body.vel = SVec3::store(m.vel, Site { section: 4, ..site }, &mut self.finite);
        Ok(())
    }

    /// The Rules phase up to the module pass: wave 0 is the Clocks phase's events and then
    /// the stat events module writes raised before it, each kind and stat once, and the
    /// cascade runs from it. Its events are left pending for the module pass.
    fn cascade(&mut self, mut wave: Vec<Raised>) -> Result<Vec<Fired>, Fault> {
        wave.extend(self.modules.take_raised(&self.stats));
        let mut seen = Vec::new();
        wave.retain(|e| {
            let first = !seen.contains(e);
            seen.push(*e);
            first
        });
        let fired = rules::cascade(&self.recipe.rules, &wave, &mut self.budget)?;
        self.modules.set_pending(wave);
        Ok(fired)
    }

    /// The rest of the step after the module pass: the cascade resumes from the events the
    /// pass raised, then Outcome and Frame.
    fn finish(&mut self, mut fired: Vec<Fired>, fuel: u64) -> Result<bool, Fault> {
        self.modules.set_pending(Vec::new());
        let late = self.modules.take_raised(&self.stats);
        fired.extend(rules::cascade(&self.recipe.rules, &late, &mut self.budget)?);
        self.fuel += fuel;
        self.outcome.resolve(&fired, self.step);
        self.step += 1;
        self.work_units += u64::from(self.budget.used());
        if let Some(site) = self.finite.first() {
            return Err(Fault::new(
                FaultKind::NonFinite,
                u32::from(site.section),
                site.index,
            ));
        }
        let ended = self.outcome.decided();
        if ended {
            self.phase = Phase::Ended;
            self.end_step = self.step;
        }
        self.write_frame();
        Ok(ended)
    }

    /// The Contacts phase: each pair of live bodies in one space whose boxes overlap, by key.
    fn contacts(&self) -> Vec<(u32, u32)> {
        let bodies: Vec<&Instance> = self.world.alive().collect();
        let mut out = Vec::new();
        for (n, a) in bodies.iter().enumerate() {
            for b in &bodies[n + 1..] {
                if a.space == b.space
                    && crate::modes::collide::overlaps(
                        a.pos.load(),
                        a.half.load(),
                        b.pos.load(),
                        b.half.load(),
                    )
                {
                    out.push((a.key.min(b.key), a.key.max(b.key)));
                }
            }
        }
        out
    }

    fn write_frame(&mut self) {
        self.frame_seq += 1;
        let mut flags = 0;
        if self.phase == Phase::Ended {
            flags |= FLAG_ENDED;
        }
        if self.fault.is_some_and(|f| f.kind == FaultKind::NonFinite) {
            flags |= FLAG_NON_FINITE;
        }
        let draws: Vec<[u8; 64]> = self
            .world
            .alive()
            .map(|i| {
                let mut out = [0u8; 64];
                crate::frame::draw_item(i).write(&mut out);
                out
            })
            .collect();
        let rigs: Vec<[u8; 48]> = self
            .seats
            .seats
            .iter()
            .zip(&self.rigs)
            .enumerate()
            .map(|(n, (seat, r))| {
                let hero = crate::refs::hero(&self.world, u8::try_from(n).unwrap_or(u8::MAX));
                rig::view(seat, *r, self.recipe.camera, hero)
            })
            .collect();
        let (end, end_seats) = if self.phase == Phase::Ended {
            (
                vec![view::end_view(self.end_step)],
                view::end_seats(&self.outcome, &self.seats.seats),
            )
        } else {
            (Vec::new(), Vec::new())
        };
        let mut frame = std::mem::take(&mut self.frame);
        frame.fill(0);
        let mut fit = true;
        fit &= self
            .layout
            .write_section(&mut frame, SectionId::Draw, &slices(&draws));
        fit &= self
            .layout
            .write_section(&mut frame, SectionId::Rigs, &slices(&rigs));
        fit &= self
            .layout
            .write_section(&mut frame, SectionId::End, &slices(&end));
        fit &= self
            .layout
            .write_section(&mut frame, SectionId::EndSeats, &slices(&end_seats));
        if !fit {
            flags |= FLAG_TRUNCATED;
        }
        self.layout
            .write_header(&mut frame, self.step, self.frame_seq, flags);
        self.frame = frame;
    }

    /// The state stream: every section in id order (abi-v1.md 9.2).
    #[must_use]
    pub fn state(&self) -> Vec<u8> {
        let mut s = Stream::default();
        s.begin(1);
        s.u32(self.step);
        s.u8(self.phase as u8);
        s.raw(&[0; 3]);
        s.u32(self.end_step);
        s.u32(self.world.next_key);
        s.u64(self.seed);
        s.begin(2);
        s.u32(u32::try_from(self.world.slots.len()).unwrap_or(u32::MAX));
        s.u32(u32::try_from(self.world.free.len()).unwrap_or(u32::MAX));
        for i in &self.world.slots {
            s.u32(i.generation);
            s.u32(i.key);
            s.u16(i.template);
            s.u8(u8::from(i.alive));
            s.u8(i.owner);
            s.u8(i.space);
            s.u8(i.mode as u8);
            s.u16(0);
        }
        for f in &self.world.free {
            s.u32(*f);
        }
        s.begin(3);
        for i in &self.world.slots {
            for v in [i.pos, i.prev, i.half, i.facing] {
                for b in v.bits() {
                    s.u32(b);
                }
            }
        }
        s.begin(4);
        for i in &self.world.slots {
            for b in i.vel.bits() {
                s.u32(b);
            }
        }
        self.modules.write_commands(&mut s);
        s.begin(8);
        s.u32(u32::try_from(self.stats.rows.len()).unwrap_or(u32::MAX));
        for r in &self.stats.rows {
            s.u16(r.stat);
            s.u8(r.owner_kind as u8);
            s.u8(0);
            s.u32(r.owner);
            s.u32(r.value.bits());
        }
        self.machines.write(&mut s);
        self.cursors.write(&mut s);
        self.containers.write(&mut s);
        self.graphs.write(&mut s);
        s.begin(15);
        for (seat, r) in self.seats.seats.iter().zip(&self.rigs) {
            s.u8(seat.state as u8);
            s.u8(seat.controller);
            s.u8(seat.leave_reason);
            s.u8(0);
            s.u32(seat.join_step);
            s.u32(seat.leave_step);
            s.raw(&seat.latched.0);
            s.u32(r.yaw.bits());
            s.u32(r.pitch.bits());
        }
        s.begin(16);
        for side in &self.outcome.sides {
            s.u8(side.status as u8);
            s.u8(side.place);
            s.u16(0);
            s.u32(side.decided_step);
        }
        s.begin(17);
        for c in self.rng.counters() {
            s.u32(*c);
        }
        self.modules.write_streams(&mut s);
        self.modules.write(&mut s);
        s.finish()
    }

    #[must_use]
    pub fn hash64(&self) -> u64 {
        state_hash::hash64(&self.state())
    }

    #[must_use]
    pub fn hash256(&self) -> [u8; 32] {
        state_hash::hash256(&self.state())
    }

    #[must_use]
    pub fn hash_groups(&self) -> Vec<(u16, u16, u64)> {
        state_hash::group_hashes(&self.state())
    }

    /// The snapshot: its 96-byte header, then the state stream.
    #[must_use]
    pub fn snapshot(&self) -> Vec<u8> {
        let body = self.state();
        let sections = state_hash::sections(&body).map_or(0, |s| s.len());
        let mut out = vec![0u8; SNAPSHOT_HEADER_LEN];
        out[..4].copy_from_slice(&SNAPSHOT_MAGIC);
        out[4..6].copy_from_slice(&SNAPSHOT_VERSION.to_le_bytes());
        out[6..8].copy_from_slice(&96u16.to_le_bytes());
        out[8..12].copy_from_slice(&ABI_VERSION.to_le_bytes());
        out[16..32].copy_from_slice(&BUILD_ID);
        out[32..64].copy_from_slice(&self.recipe.sim_hash);
        out[64..72].copy_from_slice(&self.seed.to_le_bytes());
        out[72..76].copy_from_slice(&self.step.to_le_bytes());
        out[76..80].copy_from_slice(&u32::try_from(sections).unwrap_or(0).to_le_bytes());
        out[80..84].copy_from_slice(&u32::try_from(body.len()).unwrap_or(0).to_le_bytes());
        out[88..96].copy_from_slice(&state_hash::hash64(&body).to_le_bytes());
        out.extend_from_slice(&body);
        out
    }

    /// Replaces this game's state with a snapshot's, or refuses it and changes nothing.
    ///
    /// # Errors
    ///
    /// The first check the snapshot fails, in the order abi-v1.md 8.2 gives.
    pub fn restore(&mut self, snap: &[u8]) -> Result<(), RestoreError> {
        let header = snap
            .get(..SNAPSHOT_HEADER_LEN)
            .ok_or(RestoreError::BadMagic)?;
        if header[..4] != SNAPSHOT_MAGIC {
            return Err(RestoreError::BadMagic);
        }
        let mut r = Reader { b: header, at: 4 };
        if r.u16()? != SNAPSHOT_VERSION || r.u16()? != 96 || r.u32()? != ABI_VERSION {
            return Err(RestoreError::Version);
        }
        if header[16..32] != BUILD_ID {
            return Err(RestoreError::Build);
        }
        r.at = 64;
        if header[32..64] != self.recipe.sim_hash || r.u64()? != self.seed {
            return Err(RestoreError::Recipe);
        }
        r.at = 80;
        let len = usize::try_from(r.u32()?).map_err(|_| RestoreError::Corrupt)?;
        r.at = 88;
        let expected = r.u64()?;
        let body = &snap[SNAPSHOT_HEADER_LEN..];
        if body.len() != len {
            return Err(RestoreError::Corrupt);
        }
        let mut next = self.clone();
        next.read_state(body)?;
        if next.state() != body {
            return Err(RestoreError::Corrupt);
        }
        if state_hash::hash64(body) != expected {
            return Err(RestoreError::HashMismatch);
        }
        next.seats.clear_queues();
        next.fault = None;
        next.write_frame();
        *self = next;
        Ok(())
    }

    fn read_state(&mut self, body: &[u8]) -> Result<(), RestoreError> {
        let sections = state_hash::sections(body).ok_or(RestoreError::Corrupt)?;
        self.modules = ModuleState::default();
        for section in sections {
            let mut r = Reader {
                b: section.body,
                at: 0,
            };
            match section.id {
                1 => {
                    self.step = r.u32()?;
                    self.phase = match r.u8()? {
                        1 => Phase::Loaded,
                        2 => Phase::Ended,
                        _ => return Err(RestoreError::Corrupt),
                    };
                    r.at += 3;
                    self.end_step = r.u32()?;
                    self.world.next_key = r.u32()?;
                }
                2 => self.read_instances(&mut r)?,
                3 => {
                    for i in &mut self.world.slots {
                        i.pos = r.vec()?;
                        i.prev = r.vec()?;
                        i.half = r.vec()?;
                        i.facing = r.vec()?;
                    }
                }
                4 => {
                    for i in &mut self.world.slots {
                        i.vel = r.vec()?;
                    }
                }
                8 => {
                    r.at = 4;
                    for row in &mut self.stats.rows {
                        r.at += 8;
                        row.value = S32::from_bits(r.u32()?);
                    }
                }
                15 => {
                    for (seat, rig) in self.seats.seats.iter_mut().zip(&mut self.rigs) {
                        seat.state = match r.u8()? {
                            0 => SeatState::Empty,
                            1 => SeatState::Joined,
                            2 => SeatState::Left,
                            _ => return Err(RestoreError::Corrupt),
                        };
                        seat.controller = r.u8()?;
                        seat.leave_reason = r.u8()?;
                        r.at += 1;
                        seat.join_step = r.u32()?;
                        seat.leave_step = r.u32()?;
                        let pad = r.b.get(r.at..r.at + 16).ok_or(RestoreError::Corrupt)?;
                        seat.latched.0.copy_from_slice(pad);
                        r.at += 16;
                        rig.yaw = S32::from_bits(r.u32()?);
                        rig.pitch = S32::from_bits(r.u32()?);
                    }
                }
                16 => {
                    for side in &mut self.outcome.sides {
                        let status = Status::from_u8(r.u8()?).ok_or(RestoreError::Corrupt)?;
                        let place = r.u8()?;
                        r.at += 2;
                        *side = Side {
                            status,
                            place,
                            decided_step: r.u32()?,
                        };
                    }
                }
                17 => {
                    let mut counters = Vec::new();
                    for _ in self.rng.counters() {
                        counters.push(r.u32()?);
                    }
                    self.rng.set_counters(counters);
                    let rest = section.body.get(r.at..).ok_or(RestoreError::Corrupt)?;
                    self.modules
                        .read_streams(rest)
                        .ok_or(RestoreError::Corrupt)?;
                }
                crate::modules::COMMANDS => {
                    self.modules
                        .read_commands(section.body)
                        .ok_or(RestoreError::Corrupt)?;
                }
                10 => self.read_cursors(&mut r)?,
                crate::modules::SECTION => {
                    self.modules
                        .read(section.body)
                        .ok_or(RestoreError::Corrupt)?;
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn read_instances(&mut self, r: &mut Reader<'_>) -> Result<(), RestoreError> {
        let slots = usize::try_from(r.u32()?).map_err(|_| RestoreError::Corrupt)?;
        let free = usize::try_from(r.u32()?).map_err(|_| RestoreError::Corrupt)?;
        if slots > self.world.cap || free > slots {
            return Err(RestoreError::Corrupt);
        }
        let mut list = Vec::with_capacity(slots);
        for _ in 0..slots {
            let mut i = Instance::free(r.u32()?);
            i.key = r.u32()?;
            i.template = r.u16()?;
            i.alive = r.u8()? == 1;
            i.owner = r.u8()?;
            i.space = r.u8()?;
            i.mode = ModeId::from_u8(r.u8()?).ok_or(RestoreError::Corrupt)?;
            r.at += 2;
            list.push(i);
        }
        self.world.slots = list;
        self.world.free = (0..free).map(|_| r.u32()).collect::<Result<_, _>>()?;
        Ok(())
    }

    fn read_cursors(&mut self, r: &mut Reader<'_>) -> Result<(), RestoreError> {
        let count = r.u32()?;
        r.at += 4;
        let mut rows = Vec::new();
        for _ in 0..count {
            let kind = r.u8()?;
            r.at += 1;
            rows.push(Cursor {
                kind,
                index: r.u16()?,
                owner: r.u32()?,
                position: r.u32()?,
                next_step: r.u32()?,
            });
            r.at += 8;
        }
        self.cursors.rows = rows;
        Ok(())
    }

    /// Per-seat rows of player-owned stats, for the review's goal checks.
    #[must_use]
    pub fn stat_value(&self, stat: u16, owner: u32) -> Option<f64> {
        self.stats
            .rows
            .iter()
            .find(|r| r.stat == stat && (r.owner == owner || r.owner_kind == OwnerKind::Game))
            .map(|r| r.value.load())
    }

    /// Draws the next value of the review stream, for players that choose at random.
    pub fn draw(&mut self) -> Option<u64> {
        self.rng.draw(0)
    }
}

/// A direction of length 1 in the x-y plane, or zero for a zero vector.
fn unit(v: Vec3) -> Vec3 {
    let len = (v.x * v.x + v.y * v.y).sqrt();
    if len > 0.0 {
        Vec3::new(v.x / len, v.y / len, 0.0)
    } else {
        Vec3::ZERO
    }
}

fn slices<const N: usize>(v: &[[u8; N]]) -> Vec<&[u8]> {
    v.iter().map(<[u8; N]>::as_slice).collect()
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N], RestoreError> {
        let mut out = [0u8; N];
        out.copy_from_slice(
            self.b
                .get(self.at..self.at + N)
                .ok_or(RestoreError::Corrupt)?,
        );
        self.at += N;
        Ok(out)
    }
    fn u8(&mut self) -> Result<u8, RestoreError> {
        self.take::<1>().map(|b| b[0])
    }
    fn u16(&mut self) -> Result<u16, RestoreError> {
        self.take().map(u16::from_le_bytes)
    }
    fn u32(&mut self) -> Result<u32, RestoreError> {
        self.take().map(u32::from_le_bytes)
    }
    fn u64(&mut self) -> Result<u64, RestoreError> {
        self.take().map(u64::from_le_bytes)
    }
    fn vec(&mut self) -> Result<SVec3, RestoreError> {
        Ok(SVec3::from_bits([self.u32()?, self.u32()?, self.u32()?]))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::seats::JOIN;

    const SKELETON: &str = include_str!("../../../harness/corpus/recipes/skeleton.json");
    const SKELETON_WIN: &str = include_str!("../../../harness/corpus/recipes/skeleton-win.json");

    fn load(json: &str, seed: u64) -> Game {
        let recipe = schema::Recipe::from_json(json).unwrap();
        Game::load(&schema::to_binary(&recipe).unwrap(), seed).unwrap()
    }

    #[test]
    fn runs_the_skeleton_to_its_end() {
        let mut g = load(SKELETON, 7);
        assert_eq!(g.seat_capacity(), 1);
        assert_eq!(g.recipe().seats, 1);
        assert_eq!(g.seat_event(0, JOIN, 0), Ok(()));
        assert_eq!(
            g.step(0),
            StepOut {
                steps_run: 0,
                stop: Stop::Completed
            }
        );
        assert_eq!(g.step(STEPS_PER_CALL + 1).stop, Stop::Refused);
        let start = g.hash64();
        assert_eq!(g.step(10).packed(), 10);
        assert_ne!(g.hash64(), start);
        assert_eq!(g.seat_event(0, JOIN, 0), Err(SeatError::AlreadyJoined));
        let out = g.step(2000);
        assert_eq!((out.steps_run, out.stop), (990, Stop::Ended));
        assert_eq!(g.phase(), Phase::Ended);
        assert_eq!(g.status(), Status::Lost);
        assert_eq!(g.outcome_sides(), 2);
        assert_eq!(g.step(1).stop, Stop::Refused);
        let frame = schema::FrameView::new(g.frame()).unwrap();
        assert_eq!(frame.flags() & FLAG_ENDED, FLAG_ENDED);
        assert_eq!(frame.records(SectionId::End).len(), 1);
        assert!(g.work_units() > 0);
        assert!(g.last_work_units() > 0);
        assert_eq!(g.hash_groups().len(), 12);
        assert_ne!(g.hash256(), [0; 32]);
        assert!(g.fault().is_none());
        assert!(g.frame_seq() > 1);
    }

    #[test]
    fn wins_the_skeleton_win_on_its_first_step() {
        let mut g = load(SKELETON_WIN, 3);
        assert_eq!(
            g.step(10),
            StepOut {
                steps_run: 1,
                stop: Stop::Ended
            }
        );
        assert_eq!(g.status(), Status::Won);
        assert_eq!(g.seed(), 3);
        assert_eq!(g.current_step(), 1);
        assert!(g.draw().is_some());
    }

    #[test]
    fn snapshots_and_restores() {
        let mut game = load(SKELETON, 7);
        game.seat_event(0, JOIN, 0).unwrap();
        game.pads_mut()[0] = 1;
        game.step(100);
        let snap = game.snapshot();
        assert_eq!(&snap[..4], b"WBSN");
        assert_eq!(u32::from_le_bytes(snap[72..76].try_into().unwrap()), 100);
        let mut fresh = load(SKELETON, 7);
        assert_eq!(fresh.restore(&snap), Ok(()));
        assert_eq!(fresh.hash64(), game.hash64());
        assert_eq!(fresh.stat_value(0, 0), game.stat_value(0, 0));
        let mut damaged = snap.clone();
        damaged[0] = b'X';
        assert_eq!(fresh.restore(&damaged), Err(RestoreError::BadMagic));
        assert_eq!(fresh.restore(&snap[..10]), Err(RestoreError::BadMagic));
        let mut version = snap.clone();
        version[4] = 2;
        assert_eq!(fresh.restore(&version), Err(RestoreError::Version));
        let mut build = snap.clone();
        build[16] ^= 1;
        assert_eq!(fresh.restore(&build), Err(RestoreError::Build));
        assert_eq!(load(SKELETON, 8).restore(&snap), Err(RestoreError::Recipe));
        let mut hash = snap.clone();
        hash[88] ^= 1;
        assert_eq!(fresh.restore(&hash), Err(RestoreError::HashMismatch));
        let mut long = snap.clone();
        long.push(0);
        assert_eq!(fresh.restore(&long), Err(RestoreError::Corrupt));
        let mut tail = snap.clone();
        let at = snap.len() - 4;
        tail[at] = 1;
        assert_eq!(fresh.restore(&tail), Err(RestoreError::Corrupt));
        assert_eq!(fresh.hash64(), game.hash64());
    }

    #[derive(Debug, Default)]
    struct Counting {
        calls: [u32; 5],
        fault_at: Option<u32>,
    }

    impl StepHooks for Counting {
        fn on_input(&mut self, ctx: StepCtx) -> Result<u32, Fault> {
            self.calls[0] += 1;
            if self.fault_at == Some(ctx.step) {
                return Err(Fault::new(FaultKind::Internal, 0, 0));
            }
            Ok(1)
        }
        fn on_step(&mut self, _: StepCtx) -> Result<u32, Fault> {
            self.calls[1] += 1;
            Ok(1)
        }
        fn on_steer(&mut self, _: StepCtx, _: u32) -> Result<u32, Fault> {
            self.calls[2] += 1;
            Ok(1)
        }
        fn on_contact(&mut self, _: StepCtx, _: u32, _: u32) -> Result<u32, Fault> {
            self.calls[3] += 1;
            Ok(1)
        }
        fn module_pass(&mut self, _: StepCtx) -> Result<u32, Fault> {
            self.calls[4] += 1;
            Ok(1)
        }
    }

    #[test]
    fn calls_the_hooks_at_each_fixed_point() {
        let mut game = load(SKELETON, 1);
        let mut hooks = Counting::default();
        assert_eq!(game.step_with(3, &mut hooks).steps_run, 3);
        assert_eq!(hooks.calls, [3, 3, 3, 0, 3]);
        assert_eq!(game.fuel(), 12);
        hooks.fault_at = Some(3);
        let out = game.step_with(5, &mut hooks);
        assert_eq!((out.steps_run, out.stop), (0, Stop::Fault));
        assert_eq!(game.phase(), Phase::Faulted);
        assert_eq!(game.fault().map(|f| f.kind), Some(FaultKind::Internal));
        assert_eq!(game.step(1).stop, Stop::Refused);
        let mut two = load(SKELETON, 1);
        two.world.cap = 2;
        let spawn = crate::world::Spawn {
            template: 0,
            owner: crate::world::NO_OWNER,
            space: 0,
            mode: ModeId::None,
            at: crate::math::Vec3::ZERO,
            half: SVec3::ZERO,
        };
        assert_eq!(two.world.spawn(spawn, &mut Finite::default()), Ok(1));
        let mut touching = Counting::default();
        two.step_with(1, &mut touching);
        assert_eq!(touching.calls[3], 1);
        assert_eq!(NoModules.on_contact(two.ctx(), 0, 1), Ok(0));
        assert_eq!(NoModules.on_steer(two.ctx(), 0), Ok(0));
    }

    #[test]
    fn refuses_a_recipe_that_does_not_decode() {
        assert!(matches!(Game::load(&[0; 8], 0), Err(LoadError::Recipe(_))));
    }
}
