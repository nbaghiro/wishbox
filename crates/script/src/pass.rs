//! The module pass: `Scripts` runs each loaded module once in the Rules phase through
//! `sim`'s step hooks, within a fixed fuel per module per step.

use crate::bytecode::Module;
use crate::interp::{RunError, run};
use crate::needs::BoundNeeds;
use sim::{Fault, FaultKind, StepCtx, StepHooks};

/// The fuel one module may spend in one step.
pub const FUEL_PER_STEP: u32 = 10_000;

/// The modules a game runs, with their bound needs and each one's last value.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Scripts {
    modules: Vec<(Module, BoundNeeds)>,
    values: Vec<i64>,
}

impl Scripts {
    /// Loads verified modules with their bound needs.
    ///
    /// # Errors
    ///
    /// `Internal` when a module's needs weren't all bound.
    pub fn load(modules: &[Module], needs: &[BoundNeeds]) -> Result<Scripts, Fault> {
        let mut out = Scripts::default();
        for (n, m) in modules.iter().enumerate() {
            let bound = needs.get(n).cloned().unwrap_or_default();
            if bound.indices.len() != m.needs.len() {
                return Err(Fault::new(
                    FaultKind::Internal,
                    u32::try_from(n).unwrap_or(0),
                    0,
                ));
            }
            out.modules.push((m.clone(), bound));
            out.values.push(0);
        }
        Ok(out)
    }

    /// The value each module returned in the last step.
    #[must_use]
    pub fn values(&self) -> &[i64] {
        &self.values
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

    fn module_pass(&mut self, ctx: StepCtx) -> Result<u32, Fault> {
        let mut spent = 0;
        for (n, (m, _)) in self.modules.iter().enumerate() {
            let index = u32::try_from(n).unwrap_or(u32::MAX);
            match run(m, FUEL_PER_STEP, ctx.step) {
                Ok((value, used)) => {
                    self.values[n] = value;
                    spent += used;
                }
                Err(RunError::OutOfFuel { used }) => {
                    return Err(Fault::new(FaultKind::BlockBudget, used, index));
                }
                Err(RunError::Malformed { .. }) => {
                    return Err(Fault::new(FaultKind::Internal, index, 0));
                }
            }
        }
        Ok(spent)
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
