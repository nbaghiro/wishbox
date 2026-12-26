//! Rules at run time: the cascade of the Rules phase (rules.md 4.3). Each wave matches its
//! events against the rules in rank order and runs their actions; actions that raise events
//! feed the next wave.

use super::stats::Raised;
use crate::cost::Budget;
use crate::step::{Fault, FaultKind};
use schema::{ActKind, BinaryRule};

/// The deepest wave the cascade may reach.
pub const WAVE_DEPTH: u32 = 16;

/// An action a rule fired, with the rule that fired it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Fired {
    pub rule: u16,
    pub act: ActKind,
}

/// Runs the cascade from the first wave's events and returns every action in firing order.
/// The actions this build runs (`win` and `lose`) raise no events, so the cascade ends after
/// the wave they fire in.
pub(crate) fn cascade(
    rules: &[BinaryRule],
    first: &[Raised],
    budget: &mut Budget,
) -> Result<Vec<Fired>, Fault> {
    let mut fired = Vec::new();
    let mut wave: Vec<Raised> = first.to_vec();
    let mut depth = 0;
    while !wave.is_empty() {
        depth += 1;
        if depth > WAVE_DEPTH {
            return Err(Fault::new(FaultKind::WaveDepth, depth, 0));
        }
        let next = Vec::new();
        for event in &wave {
            for (n, rule) in rules.iter().enumerate() {
                budget.charge(1)?;
                if rule.event != event.event || rule.stat != event.stat {
                    continue;
                }
                let index = u16::try_from(n).unwrap_or(u16::MAX);
                budget.fire(index)?;
                for act in &rule.actions {
                    fired.push(Fired {
                        rule: index,
                        act: *act,
                    });
                }
            }
        }
        wave = next;
    }
    Ok(fired)
}

#[cfg(test)]
mod tests {
    use super::*;
    use schema::EventKind;

    #[test]
    fn fires_matching_rules_in_rank_order() {
        let rules = [
            BinaryRule {
                event: EventKind::StatZero,
                stat: 0,
                actions: vec![ActKind::Lose],
            },
            BinaryRule {
                event: EventKind::StatChanged,
                stat: 0,
                actions: vec![ActKind::Win, ActKind::Lose],
            },
            BinaryRule {
                event: EventKind::StatChanged,
                stat: 1,
                actions: vec![ActKind::Win],
            },
        ];
        let changed = Raised {
            event: EventKind::StatChanged,
            stat: 0,
        };
        let mut budget = Budget::default();
        let fired = cascade(&rules, &[changed], &mut budget).unwrap();
        assert_eq!(
            fired,
            [
                Fired {
                    rule: 1,
                    act: ActKind::Win
                },
                Fired {
                    rule: 1,
                    act: ActKind::Lose
                }
            ]
        );
        assert_eq!(budget.used(), 3);
        assert_eq!(cascade(&rules, &[], &mut budget), Ok(vec![]));
        let many = vec![changed; 2000];
        assert_eq!(
            cascade(&rules, &many, &mut Budget::default())
                .unwrap_err()
                .kind,
            FaultKind::FiringCap
        );
    }
}
