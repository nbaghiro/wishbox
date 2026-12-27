//! The module pass and the handlers: `Scripts` runs each loaded module's handlers at the fixed
//! points of the step through `sim`'s step hooks (ADR 005 section 5), over its live attached
//! owners in spawn key order, within a fixed fuel per module per step. Each handler runs at most
//! once per owner per step (C7): `onContact` once for each instance with a contact, with all of
//! them, and `onEvent` in the module pass with the events its `on` needs bind. A module with no
//! handlers runs its code from the start once in the module pass.

use crate::bytecode::{Module, Op};
use crate::interp::{Host, RunError, exec, run};
use crate::needs::BoundNeeds;
use crate::verify::{CONTACT, EVENT, INPUT, Layout, STEER, STEP, layout};
use sim::{Fault, FaultKind, GAME_OWNER, StepCtx, StepHooks, Surface};

/// The fuel one module may spend in one step, `[fuel] module_step` in `budgets.toml`.
pub const FUEL_PER_STEP: u32 = 20_000;

#[derive(Debug, Clone, PartialEq, Eq)]
struct Loaded {
    module: Module,
    layout: Layout,
    bound: Vec<u16>,
}

/// The modules a game runs, with their bound needs, each one's last value, the fuel each has
/// spent in the step being run and whether that step's `onContact` calls have run.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Scripts {
    modules: Vec<Loaded>,
    values: Vec<i64>,
    spent: Vec<u32>,
    contacted: bool,
}

/// A need's kind and the access bit for `on`, as the prologue declares an event need.
const EVENT_NEED: u8 = 4;
const ON: u8 = 1;

/// The abi-v1.md 5.4 fault for a handler's error. `used` is the module's fuel in the step up to
/// the error, an overrun included. A list read or write past its capacity has no API call, so it
/// reports call id 0, which no call has.
fn fault(e: RunError, module: &Module, index: u32, used: u32) -> Fault {
    match e {
        RunError::OutOfFuel { .. } | RunError::Depth { .. } => {
            Fault::new(FaultKind::ModuleFuel, index, used)
        }
        RunError::Overflow { at } => {
            let api = match module.code.get(at) {
                Some(Op::Call(id)) => u32::from(*id),
                _ => 0,
            };
            Fault::new(FaultKind::ModuleScope, index, api)
        }
        RunError::Need { api, .. } => Fault::new(FaultKind::ModuleNeed, index, u32::from(api)),
        RunError::Exhausted { stream, .. } => Fault::new(FaultKind::RngExhausted, stream, index),
        RunError::Malformed { .. } => Fault::new(FaultKind::Internal, index, 0),
    }
}

impl Scripts {
    /// Loads verified modules, in rank order, with their bound needs: one `BoundNeeds` per
    /// module with an index for each need, or with none to leave every need unbound, in which
    /// case reads through it see nothing and writes do nothing.
    ///
    /// # Errors
    ///
    /// `Internal` when a module's needs are bound in part, or its prologue doesn't read.
    pub fn load(modules: &[Module], needs: &[BoundNeeds]) -> Result<Scripts, Fault> {
        let mut out = Scripts::default();
        for (n, m) in modules.iter().enumerate() {
            let internal = Fault::new(FaultKind::Internal, u32::try_from(n).unwrap_or(0), 0);
            let layout = layout(m).map_err(|_| internal)?;
            let total = m.needs.len() + layout.needs.len();
            let bound = match needs.get(n) {
                None if total == 0 => Vec::new(),
                Some(b) if b.indices.is_empty() || b.indices.len() == total => {
                    b.indices.get(m.needs.len()..).unwrap_or_default().to_vec()
                }
                Some(_) | None => return Err(internal),
            };
            out.modules.push(Loaded {
                module: m.clone(),
                layout,
                bound,
            });
            out.values.push(0);
            out.spent.push(0);
        }
        Ok(out)
    }

    /// The value each module with no handlers returned in the last step.
    #[must_use]
    pub fn values(&self) -> &[i64] {
        &self.values
    }

    /// Runs one handler of module `n` for the owner its first argument names, with `lists` as
    /// its first temps, charging the module's fuel.
    fn handle(
        &mut self,
        n: usize,
        kind: usize,
        ctx: StepCtx,
        surface: &mut Surface<'_>,
        args: &[i64],
        lists: Vec<(u8, Vec<i64>)>,
    ) -> Result<u32, Fault> {
        let owner = args
            .first()
            .and_then(|a| u32::try_from(*a).ok())
            .unwrap_or(GAME_OWNER);
        let index = u16::try_from(n).unwrap_or(u16::MAX);
        let loaded = &self.modules[n];
        let Some(entry) = loaded.layout.handlers[kind] else {
            return Ok(0);
        };
        let left = FUEL_PER_STEP.saturating_sub(self.spent[n]);
        let words = loaded.layout.words;
        let block = surface.block(index, owner, words);
        let mut host = Host {
            surface: Some(surface),
            step: ctx.step,
            module: index,
            owner,
            bound: &loaded.bound,
            block,
        };
        let ran = exec(
            &loaded.module,
            &loaded.layout,
            &mut host,
            entry,
            args,
            lists,
            left,
        );
        let block = std::mem::take(&mut host.block);
        let spent = self.spent[n];
        let (_, used) = ran.map_err(|(e, used)| {
            fault(
                e,
                &loaded.module,
                u32::from(index),
                spent.saturating_add(used),
            )
        })?;
        if words > 0 {
            surface.set_block(index, owner, &block);
        }
        self.spent[n] += used;
        Ok(used)
    }

    /// Whether one of module `n`'s event needs with `on` access is bound to the event kind
    /// numbered `kind`. An event need binds a vocabulary event kind by its number, since the
    /// recipe has no events collection yet.
    fn binds(&self, n: usize, kind: u16) -> bool {
        let loaded = &self.modules[n];
        loaded
            .layout
            .needs
            .iter()
            .zip(&loaded.bound)
            .any(|((need, access), bound)| {
                *need == EVENT_NEED && access & ON != 0 && *bound == kind
            })
    }

    /// The owners a module handles: each live instance in spawn key order, or the game.
    fn owners(&self, n: usize, surface: &Surface<'_>) -> Vec<u32> {
        if self.modules[n].layout.instance {
            surface.live()
        } else {
            vec![GAME_OWNER]
        }
    }
}

impl StepHooks for Scripts {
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

    /// The pass with no game: each module with no handlers runs once. Without a game there is
    /// no per-module fuel ledger, so an overrun is reported against the step's block budget.
    fn module_pass(&mut self, ctx: StepCtx) -> Result<u32, Fault> {
        let mut spent = 0;
        for (n, loaded) in self.modules.iter().enumerate() {
            if loaded.layout.has_handlers() {
                continue;
            }
            let index = u32::try_from(n).unwrap_or(u32::MAX);
            match run(&loaded.module, FUEL_PER_STEP, ctx.step) {
                Ok((value, used)) => {
                    self.values[n] = value;
                    spent += used;
                }
                Err(RunError::OutOfFuel { used }) => {
                    return Err(Fault::new(FaultKind::BlockBudget, used, FUEL_PER_STEP));
                }
                Err(_) => return Err(Fault::new(FaultKind::Internal, index, 0)),
            }
        }
        Ok(spent)
    }

    fn on_input_in(&mut self, ctx: StepCtx, surface: &mut Surface<'_>) -> Result<u32, Fault> {
        self.spent.fill(0);
        self.contacted = false;
        let mut fuel = 0;
        for n in 0..self.modules.len() {
            let layout = &self.modules[n].layout;
            if layout.handlers[INPUT].is_none() {
                continue;
            }
            let inputs = layout.inputs.clone();
            let pressed = |seat: u8| inputs.iter().copied().find(|a| surface.held(seat, *a));
            let mut calls = Vec::new();
            if layout.instance {
                for key in surface.live() {
                    if let Some(action) = surface.owner(key).and_then(pressed) {
                        calls.push((key, action));
                    }
                }
            } else if let Some(action) = (0..surface.seats()).find_map(pressed) {
                calls.push((GAME_OWNER, action));
            }
            for (owner, action) in calls {
                let args = [i64::from(owner), i64::from(action)];
                fuel += self.handle(n, INPUT, ctx, surface, &args, Vec::new())?;
            }
        }
        Ok(fuel)
    }

    fn on_step_in(&mut self, ctx: StepCtx, surface: &mut Surface<'_>) -> Result<u32, Fault> {
        let mut fuel = 0;
        for n in 0..self.modules.len() {
            for owner in self.owners(n, surface) {
                fuel += self.handle(n, STEP, ctx, surface, &[i64::from(owner)], Vec::new())?;
            }
        }
        Ok(fuel)
    }

    fn on_steer_in(
        &mut self,
        ctx: StepCtx,
        surface: &mut Surface<'_>,
        key: u32,
    ) -> Result<u32, Fault> {
        let mut fuel = 0;
        for n in 0..self.modules.len() {
            if self.modules[n].layout.instance {
                fuel += self.handle(n, STEER, ctx, surface, &[i64::from(key)], Vec::new())?;
            }
        }
        Ok(fuel)
    }

    /// The step calls this once for each touching pair; the first call runs every module's
    /// `onContact` for each live instance with a contact, with the list of them, and the rest
    /// of that step's calls do nothing.
    fn on_contact_in(
        &mut self,
        ctx: StepCtx,
        surface: &mut Surface<'_>,
        _: u32,
        _: u32,
    ) -> Result<u32, Fault> {
        if std::mem::replace(&mut self.contacted, true) {
            return Ok(0);
        }
        let mut fuel = 0;
        for n in 0..self.modules.len() {
            let layout = &self.modules[n].layout;
            if !layout.instance || layout.handlers[CONTACT].is_none() {
                continue;
            }
            for key in surface.live() {
                let touching: Vec<i64> = surface.contacts(key).into_iter().map(i64::from).collect();
                if touching.is_empty() {
                    continue;
                }
                let args = [i64::from(key), 0];
                fuel += self.handle(n, CONTACT, ctx, surface, &args, vec![(1, touching)])?;
            }
        }
        Ok(fuel)
    }

    /// The module pass, in rank order: each game module with an `onEvent` and pending events
    /// is called once with them, and each module with no handlers runs its code from the
    /// start. No event this build raises has an instance as its `self`, so an instance's
    /// `onEvent` has nothing to receive yet.
    fn module_pass_in(&mut self, ctx: StepCtx, surface: &mut Surface<'_>) -> Result<u32, Fault> {
        let mut fuel = 0;
        let events = surface.events();
        for n in 0..self.modules.len() {
            let loaded = &self.modules[n];
            if loaded.layout.handlers[EVENT].is_some() && !loaded.layout.instance {
                let game = i64::from(GAME_OWNER);
                let items: Vec<i64> = events
                    .iter()
                    .filter(|(kind, _)| self.binds(n, *kind as u16))
                    .flat_map(|_| [game, -1, -1])
                    .collect();
                if !items.is_empty() {
                    fuel += self.handle(n, EVENT, ctx, surface, &[game, 0], vec![(3, items)])?;
                }
                continue;
            }
            if loaded.layout.has_handlers() {
                continue;
            }
            let index = u16::try_from(n).unwrap_or(u16::MAX);
            let left = FUEL_PER_STEP.saturating_sub(self.spent[n]);
            let block = surface.block(index, GAME_OWNER, loaded.layout.words);
            let mut host = Host {
                surface: Some(&mut *surface),
                step: ctx.step,
                module: index,
                owner: GAME_OWNER,
                bound: &loaded.bound,
                block,
            };
            let spent = self.spent[n];
            let (value, used) = exec(
                &loaded.module,
                &loaded.layout,
                &mut host,
                0,
                &[],
                Vec::new(),
                left,
            )
            .map_err(|(e, used)| {
                fault(
                    e,
                    &loaded.module,
                    u32::from(index),
                    spent.saturating_add(used),
                )
            })?;
            self.values[n] = value;
            self.spent[n] += used;
            fuel += used;
        }
        Ok(fuel)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bytecode::Op;
    use crate::needs::{Need, NeedKind};

    fn module(code: Vec<Op>) -> Module {
        Module {
            api_major: 1,
            locals: 0,
            needs: vec![],
            code,
        }
    }

    #[test]
    fn runs_each_module_in_the_rules_phase() {
        let json = include_str!("../../../harness/corpus/recipes/skeleton.json");
        let binary = schema::to_binary(&schema::Recipe::from_json(json).unwrap()).unwrap();
        let mut game = sim::Game::load(&binary, 1).unwrap();
        let mut scripts = Scripts::load(&[module(vec![Op::Call(1), Op::Return])], &[]).unwrap();
        assert_eq!(game.step_with(3, &mut scripts).steps_run, 3);
        assert_eq!(scripts.values(), [2]);
        assert_eq!(game.fuel(), 9);
        let ctx = StepCtx {
            step: 0,
            work_units: 0,
        };
        assert_eq!(scripts.on_input(ctx), Ok(0));
        assert_eq!(scripts.on_step(ctx), Ok(0));
        assert_eq!(scripts.on_steer(ctx, 0), Ok(0));
        assert_eq!(scripts.on_contact(ctx, 0, 1), Ok(0));
        let spin = module(vec![Op::Jump(0)]);
        let mut busy = Scripts::load(&[spin], &[]).unwrap();
        assert_eq!(
            busy.module_pass(ctx).unwrap_err().kind,
            FaultKind::BlockBudget
        );
        let mut broken = Scripts::load(&[module(vec![Op::Pop])], &[]).unwrap();
        assert_eq!(
            broken.module_pass(ctx).unwrap_err().kind,
            FaultKind::Internal
        );
        let needy = Module {
            needs: vec![Need {
                kind: NeedKind::Stat,
                name: "time".to_owned(),
            }],
            ..module(vec![])
        };
        assert!(Scripts::load(&[needy], &[]).is_err());
    }
}
