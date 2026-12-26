//! The checkable subset: a recipe the review can decide, or the gaps that keep it out.

use schema::{BinaryRecipe, ModeId};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Gap {
    /// A template moves by a mode the planner has no model of.
    Mode { template: u16 },
    /// More seats than the planner plans for.
    Seats,
}

/// The gaps, none when the recipe is in the subset.
#[must_use]
pub fn in_subset(recipe: &BinaryRecipe) -> Vec<Gap> {
    let mut gaps = Vec::new();
    if recipe.seats > 4 {
        gaps.push(Gap::Seats);
    }
    for (n, t) in recipe.templates.iter().enumerate() {
        let modelled = matches!(
            t.mode,
            ModeId::None | ModeId::Free2d | ModeId::Grid | ModeId::Path
        );
        if !modelled {
            gaps.push(Gap::Mode {
                template: u16::try_from(n).unwrap_or(u16::MAX),
            });
        }
    }
    gaps
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::tests::binary;

    #[test]
    fn reports_gaps() {
        let mut r = binary("skeleton");
        assert_eq!(in_subset(&r), []);
        r.templates[0].mode = ModeId::Char3d;
        r.seats = 9;
        assert_eq!(in_subset(&r), [Gap::Seats, Gap::Mode { template: 0 }]);
    }
}
