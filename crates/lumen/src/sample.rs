//! Sampled play: one run of the game on one seed with a bot per seat, recorded as a tape, one
//! step at a time so a review can stop and resume it anywhere.

use crate::bot::{BotKind, pad_for};
use sim::{Game, JOIN, Phase, Status, Stop, Tape, TapeEvent, TapeStep};

/// A run in progress or finished.
#[derive(Debug, Clone, PartialEq)]
pub struct Run {
    pub game: Game,
    pub tape: Tape,
    pub bots: Vec<BotKind>,
    pub steps: u32,
    pub limit: u32,
    pub finished: bool,
}

impl Run {
    /// Starts a run on a fresh copy of the game loaded with `seed`.
    #[must_use]
    pub fn start(game: &Game, seed: u64, bots: &[BotKind], limit: u32) -> Option<Run> {
        let fresh = Game::load(&game.recipe().encode(), seed).ok()?;
        let tape = Tape::new(&fresh);
        Some(Run {
            game: fresh,
            tape,
            bots: bots.to_vec(),
            steps: 0,
            limit,
            finished: false,
        })
    }

    /// Runs one step; the first step joins every seat.
    pub fn advance(&mut self) {
        if self.finished {
            return;
        }
        let mut events = Vec::new();
        if self.steps == 0 {
            for seat in 0..u32::from(self.game.seat_capacity()) {
                if self.game.seat_event(seat, JOIN, 0).is_ok() {
                    events.push(TapeEvent {
                        seat,
                        kind: JOIN,
                        arg: 0,
                    });
                }
            }
        }
        let mut pads = Vec::with_capacity(16 * self.bots.len());
        for bot in &self.bots {
            let draw = self.game.draw().unwrap_or(0);
            pads.extend_from_slice(&pad_for(*bot, self.steps, draw).0);
        }
        let region = self.game.pads_mut();
        let n = region.len().min(pads.len());
        region[..n].copy_from_slice(&pads[..n]);
        let out = self.game.step(1);
        self.tape.steps.push(TapeStep {
            events,
            pads: pads[..n].to_vec(),
        });
        self.steps += out.steps_run;
        self.finished = out.stop != Stop::Completed
            || self.steps >= self.limit
            || self.game.phase() != Phase::Loaded;
    }

    #[must_use]
    pub fn status(&self) -> Status {
        self.game.status()
    }
}

/// Plays a whole run.
#[must_use]
pub fn play(game: &Game, seed: u64, bots: &[BotKind], limit: u32) -> Option<Run> {
    let mut run = Run::start(game, seed, bots, limit)?;
    while !run.finished {
        run.advance();
    }
    Some(run)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::certify::certify;
    use crate::search::tests::game;

    #[test]
    fn plays_to_the_outcome_and_records_a_tape() {
        let g = game("skeleton-win", 1);
        let run = play(&g, 9, &[BotKind::Kid], 100).unwrap();
        assert_eq!(run.status(), Status::Won);
        assert_eq!(run.steps, 1);
        let fresh = Game::load(&g.recipe().encode(), 9).unwrap();
        assert_eq!(certify(&fresh, &run.tape), Some(Status::Won));
        let lose = play(&game("skeleton", 1), 1, &[BotKind::Idle], 5).unwrap();
        assert_eq!((lose.steps, lose.status()), (5, Status::Playing));
        let mut done = lose.clone();
        done.advance();
        assert_eq!(done.steps, 5);
    }
}
