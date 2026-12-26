//! Reach: for each goal, the earliest step a provider says it can fire, and whether a lose
//! rule is predicted to fire first.

use crate::effects::EffectGraph;
use crate::goals::Goal;
use crate::providers::estimate;
use schema::BinaryRecipe;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reach {
    pub goal: Goal,
    pub win_step: Option<u32>,
    pub lose_step: Option<u32>,
}

#[must_use]
pub fn reach(recipe: &BinaryRecipe, graph: &EffectGraph, goal: Goal) -> Reach {
    let first = |edges: &[(u16, schema::EventKind, u16)], only: Option<u16>| {
        edges
            .iter()
            .filter(|e| only.is_none_or(|r| r == e.0))
            .filter_map(|&(_, event, stat)| estimate(recipe, event, stat).map(|e| e.1))
            .min()
    };
    Reach {
        goal,
        win_step: first(&graph.wins, Some(goal.rule)),
        lose_step: first(&graph.loses, None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::effects::effects;
    use crate::search::tests::binary;

    #[test]
    fn estimates_win_and_lose_steps() {
        let r = binary("skeleton-win");
        let g = effects(&r);
        let reach = reach(&r, &g, Goal { rule: 0 });
        assert_eq!((reach.win_step, reach.lose_step), (Some(1), None));
    }
}
