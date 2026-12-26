//! Per-seat checks: every seat gets a hero to play.

use crate::findings::{Finding, FindingKind};
use schema::{BinaryCount, BinaryRecipe};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SeatCheck {
    pub seat: u8,
    pub has_hero: bool,
}

/// One check per seat, and a finding for each seat with no hero.
#[must_use]
pub fn check_seats(recipe: &BinaryRecipe) -> (Vec<SeatCheck>, Vec<Finding>) {
    let per_seat = recipe
        .templates
        .iter()
        .any(|t| t.count == BinaryCount::PerSeat);
    let checks: Vec<SeatCheck> = (0..recipe.seats)
        .map(|seat| SeatCheck {
            seat,
            has_hero: per_seat,
        })
        .collect();
    let findings = checks
        .iter()
        .filter(|c| !c.has_hero)
        .map(|c| Finding {
            kind: FindingKind::SeatIdle,
            subject: u32::from(c.seat),
        })
        .collect();
    (checks, findings)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::tests::binary;

    #[test]
    fn finds_seats_with_no_hero() {
        let mut r = binary("skeleton");
        let (checks, findings) = check_seats(&r);
        assert!(checks[0].has_hero);
        assert_eq!(findings, []);
        r.templates[0].count = BinaryCount::Fixed(1);
        assert_eq!(check_seats(&r).1.len(), 1);
    }
}
