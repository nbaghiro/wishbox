//! The effect graph: which rules can decide the outcome, and from which events.

use schema::{ActKind, BinaryRecipe, EventKind};

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct EffectGraph {
    /// Rules with a `win` action, with the event and stat that fire them.
    pub wins: Vec<(u16, EventKind, u16)>,
    /// Rules with a `lose` action.
    pub loses: Vec<(u16, EventKind, u16)>,
}

#[must_use]
pub fn effects(recipe: &BinaryRecipe) -> EffectGraph {
    let mut g = EffectGraph::default();
    for (n, rule) in recipe.rules.iter().enumerate() {
        let edge = (u16::try_from(n).unwrap_or(u16::MAX), rule.event, rule.stat);
        if rule.actions.contains(&ActKind::Win) {
            g.wins.push(edge);
        }
        if rule.actions.contains(&ActKind::Lose) {
            g.loses.push(edge);
        }
    }
    g
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::tests::binary;

    #[test]
    fn finds_the_deciding_rules() {
        let lose = effects(&binary("skeleton"));
        assert_eq!(lose.loses, [(0, EventKind::StatZero, 0)]);
        assert_eq!(lose.wins, []);
        let win = effects(&binary("skeleton-win"));
        assert_eq!(win.wins.len(), 1);
    }
}
