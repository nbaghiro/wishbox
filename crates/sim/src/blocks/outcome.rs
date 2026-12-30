//! Outcome resolution (rules.md 4.5, things-and-players.md 6): each side's status, and the end
//! of the round once every side is decided.

use super::rules::Fired;
use schema::{ActKind, Sides};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Playing = 0,
    Won = 1,
    Lost = 2,
    Out = 3,
}

impl Status {
    #[must_use]
    pub fn from_u8(v: u8) -> Option<Status> {
        match v {
            0 => Some(Status::Playing),
            1 => Some(Status::Won),
            2 => Some(Status::Lost),
            3 => Some(Status::Out),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Side {
    pub status: Status,
    pub place: u8,
    pub decided_step: u32,
}

impl Side {
    pub(crate) const PLAYING: Side = Side {
        status: Status::Playing,
        place: 0xFF,
        decided_step: u32::MAX,
    };
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Outcome {
    pub sides: Vec<Side>,
}

impl Outcome {
    /// One side for a solo or coop game; one per seat otherwise.
    pub(crate) fn new(sides: Sides, seats: u8) -> Outcome {
        let count = match sides {
            Sides::Solo | Sides::Together => 1,
            Sides::EachPlayer | Sides::Teams => usize::from(seats),
        };
        Outcome {
            sides: vec![Side::PLAYING; count],
        }
    }

    /// Applies the step's `win` and `lose` actions to side 0, which is every seat's side in a
    /// solo game. Returns the mask of sides whose status changed.
    pub(crate) fn resolve(&mut self, fired: &[Fired], step: u32) -> u16 {
        let mut changed = 0;
        for f in fired {
            let status = match f.act {
                ActKind::Win => Status::Won,
                ActKind::Lose => Status::Lost,
                ActKind::Add | ActKind::Set | ActKind::Remove | ActKind::Spawn => continue,
            };
            if let Some(side) = self.sides.first_mut()
                && side.status == Status::Playing
            {
                *side = Side {
                    status,
                    place: u8::from(status != Status::Won) + 1,
                    decided_step: step,
                };
                changed |= 1;
            }
        }
        changed
    }

    /// Whether every side is decided, which ends the round.
    pub(crate) fn decided(&self) -> bool {
        self.sides.iter().all(|s| s.status != Status::Playing)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fired(act: ActKind) -> Fired {
        Fired { rule: 0, act }
    }

    #[test]
    fn decides_the_first_action_and_ends_the_round() {
        let mut o = Outcome::new(Sides::Solo, 1);
        assert!(!o.decided());
        assert_eq!(o.resolve(&[fired(ActKind::Add)], 3), 0);
        assert_eq!(
            o.resolve(&[fired(ActKind::Win), fired(ActKind::Lose)], 3),
            1
        );
        assert_eq!(o.sides[0].status, Status::Won);
        assert_eq!((o.sides[0].place, o.sides[0].decided_step), (1, 3));
        assert!(o.decided());
        assert_eq!(Outcome::new(Sides::EachPlayer, 3).sides.len(), 3);
        for v in 0..4 {
            assert_eq!(Status::from_u8(v).map(|s| s as u8), Some(v));
        }
        assert_eq!(Status::from_u8(4), None);
    }
}
