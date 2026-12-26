//! Module probes: run a module's handler over sample steps and record its fuel.

use script::{FUEL_PER_STEP, Module, RunError, run};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Probe {
    /// The most fuel any sampled step spent.
    pub peak_fuel: u32,
    /// Whether the handler returned the same value at every sampled step.
    pub constant: bool,
}

/// Probes a module at steps 0 to `samples - 1`.
///
/// # Errors
///
/// The first run error.
pub fn probe(module: &Module, samples: u32) -> Result<Probe, RunError> {
    let mut peak_fuel = 0;
    let mut first = None;
    let mut constant = true;
    for step in 0..samples {
        let (value, used) = run(module, FUEL_PER_STEP, step)?;
        peak_fuel = peak_fuel.max(used);
        match first {
            None => first = Some(value),
            Some(v) => constant &= v == value,
        }
    }
    Ok(Probe {
        peak_fuel,
        constant,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use script::Op;

    fn module(code: Vec<Op>) -> Module {
        Module {
            api_major: 1,
            locals: 0,
            needs: vec![],
            code,
        }
    }

    #[test]
    fn records_fuel_and_constancy() {
        let step = module(vec![Op::Call(1), Op::Return]);
        assert_eq!(
            probe(&step, 3),
            Ok(Probe {
                peak_fuel: 3,
                constant: false
            })
        );
        let one = module(vec![Op::Push(1), Op::Return]);
        assert!(probe(&one, 3).unwrap().constant);
        assert!(probe(&module(vec![Op::Jump(0)]), 1).is_err());
    }
}
