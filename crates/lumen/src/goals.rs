//! Derived goals: each `win` rule is a goal the review tries to reach.

use crate::effects::EffectGraph;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Goal {
    /// The rule whose firing wins.
    pub rule: u16,
}

#[must_use]
pub fn goals(graph: &EffectGraph) -> Vec<Goal> {
    graph
        .wins
        .iter()
        .map(|&(rule, _, _)| Goal { rule })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use schema::EventKind;

    #[test]
    fn takes_each_win_rule_as_a_goal() {
        let g = EffectGraph {
            wins: vec![(2, EventKind::StatChanged, 0)],
            loses: vec![],
        };
        assert_eq!(goals(&g), [Goal { rule: 2 }]);
    }
}
