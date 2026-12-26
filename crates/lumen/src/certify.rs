//! Certificates: a tape replayed on a fresh copy of the game gives the outcome it claims.

use sim::{Game, Status, Tape};

/// Side 0's status after replaying the tape, or `None` when it's for another recipe or seed.
#[must_use]
pub fn certify(game: &Game, tape: &Tape) -> Option<Status> {
    let mut fresh = game.clone();
    tape.replay(&mut fresh).ok()?;
    Some(fresh.status())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::tests::game;
    use sim::{TapeEvent, TapeStep};

    #[test]
    fn replays_a_tape_to_its_outcome() {
        let g = game("skeleton-win", 3);
        let mut tape = Tape::new(&g);
        tape.steps.push(TapeStep {
            events: vec![TapeEvent {
                seat: 0,
                kind: sim::JOIN,
                arg: 0,
            }],
            pads: vec![0; 16],
        });
        assert_eq!(certify(&g, &tape), Some(Status::Won));
        tape.seed = 4;
        assert_eq!(certify(&g, &tape), None);
    }
}
