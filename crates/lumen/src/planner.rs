//! The planner: from a reach estimate, how many steps to run and with what input.

use crate::reach::Reach;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Plan {
    /// Steps to run before the goal should have fired.
    pub steps: u32,
    /// Whether the plan needs no input, so a seat can stand idle.
    pub idle: bool,
}

/// A plan when the goal fires before any lose rule; `None` when it doesn't or can't be told.
#[must_use]
pub fn plan(reach: &Reach) -> Option<Plan> {
    let win = reach.win_step?;
    if reach.lose_step.is_some_and(|lose| lose <= win) {
        return None;
    }
    Some(Plan {
        steps: win,
        idle: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::goals::Goal;

    #[test]
    fn plans_only_a_win_that_comes_first() {
        let r = |win, lose| Reach {
            goal: Goal { rule: 0 },
            win_step: win,
            lose_step: lose,
        };
        assert_eq!(
            plan(&r(Some(3), None)),
            Some(Plan {
                steps: 3,
                idle: true
            })
        );
        assert_eq!(plan(&r(Some(3), Some(4))).map(|p| p.steps), Some(3));
        assert_eq!(plan(&r(Some(3), Some(3))), None);
        assert_eq!(plan(&r(None, None)), None);
    }
}
