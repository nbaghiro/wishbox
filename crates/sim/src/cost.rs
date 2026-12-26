//! Rule cost: the block work-unit budget per step (rules.md 9.1).

use crate::step::{Fault, FaultKind};

/// Work units one step may spend on blocks.
pub const BLOCK_BUDGET: u32 = 100_000;

/// Rule firings one step may make before the cascade faults.
pub const FIRING_CAP: u32 = 1024;

/// What the current step has spent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Budget {
    used: u32,
    firings: u32,
}

impl Budget {
    /// Starts a step's count.
    pub fn reset(&mut self) {
        *self = Budget::default();
    }

    /// Spends work units, faulting past the budget.
    ///
    /// # Errors
    ///
    /// `BlockBudget` with the units used and the budget.
    pub fn charge(&mut self, units: u32) -> Result<(), Fault> {
        self.used = self.used.saturating_add(units);
        if self.used > BLOCK_BUDGET {
            return Err(Fault::new(FaultKind::BlockBudget, self.used, BLOCK_BUDGET));
        }
        Ok(())
    }

    /// Counts one rule firing, faulting at the cap with the rule's index.
    ///
    /// # Errors
    ///
    /// `FiringCap` with the index of the rule whose firing went over.
    pub fn fire(&mut self, rule: u16) -> Result<(), Fault> {
        self.firings += 1;
        if self.firings > FIRING_CAP {
            return Err(Fault::new(FaultKind::FiringCap, u32::from(rule), 0));
        }
        Ok(())
    }

    #[must_use]
    pub fn used(&self) -> u32 {
        self.used
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn faults_past_the_budget_and_the_firing_cap() {
        let mut b = Budget::default();
        assert!(b.charge(BLOCK_BUDGET).is_ok());
        assert_eq!(b.used(), BLOCK_BUDGET);
        let fault = b.charge(1).unwrap_err();
        assert_eq!(
            (fault.kind, fault.a, fault.b),
            (FaultKind::BlockBudget, BLOCK_BUDGET + 1, BLOCK_BUDGET)
        );
        b.reset();
        assert_eq!(b.used(), 0);
        for _ in 0..FIRING_CAP {
            assert!(b.fire(3).is_ok());
        }
        assert_eq!(b.fire(3).unwrap_err().kind, FaultKind::FiringCap);
    }
}
