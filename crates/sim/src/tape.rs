//! Tapes (abi-v1.md 10): the seed, the recipe's sim hash and every seat's Pad and seat events
//! per step, enough to replay a run on a fresh instance.

use crate::step::{Game, StepOut};

pub const TAPE_MAGIC: [u8; 4] = *b"WBTP";
pub const TAPE_VERSION: u16 = 1;

/// A seat event as the host sent it before a step.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TapeEvent {
    pub seat: u32,
    pub kind: u32,
    pub arg: u32,
}

/// One step: the events sent before it, then the Pad bytes it read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TapeStep {
    pub events: Vec<TapeEvent>,
    pub pads: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tape {
    pub seed: u64,
    pub sim_hash: [u8; 32],
    pub steps: Vec<TapeStep>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TapeError {
    BadMagic,
    Version,
    Truncated,
    Recipe,
}

impl Tape {
    #[must_use]
    pub fn new(game: &Game) -> Tape {
        Tape {
            seed: game.seed(),
            sim_hash: game.sim_hash(),
            steps: Vec::new(),
        }
    }

    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&TAPE_MAGIC);
        out.extend_from_slice(&TAPE_VERSION.to_le_bytes());
        out.extend_from_slice(&self.seed.to_le_bytes());
        out.extend_from_slice(&self.sim_hash);
        out.extend_from_slice(&u32::try_from(self.steps.len()).unwrap_or(0).to_le_bytes());
        for s in &self.steps {
            out.extend_from_slice(&u16::try_from(s.events.len()).unwrap_or(0).to_le_bytes());
            out.extend_from_slice(&u16::try_from(s.pads.len()).unwrap_or(0).to_le_bytes());
            for e in &s.events {
                for v in [e.seat, e.kind, e.arg] {
                    out.extend_from_slice(&v.to_le_bytes());
                }
            }
            out.extend_from_slice(&s.pads);
        }
        out
    }

    /// # Errors
    ///
    /// When the bytes aren't a whole tape of this version.
    pub fn decode(b: &[u8]) -> Result<Tape, TapeError> {
        let mut at = 0;
        let mut take = |n: usize| -> Result<&[u8], TapeError> {
            let s = b.get(at..at + n).ok_or(TapeError::Truncated)?;
            at += n;
            Ok(s)
        };
        if take(4)? != TAPE_MAGIC {
            return Err(TapeError::BadMagic);
        }
        if take(2)? != TAPE_VERSION.to_le_bytes() {
            return Err(TapeError::Version);
        }
        let seed = u64::from_le_bytes(take(8)?.try_into().map_err(|_| TapeError::Truncated)?);
        let sim_hash: [u8; 32] = take(32)?.try_into().map_err(|_| TapeError::Truncated)?;
        let word = |s: &[u8]| s.iter().rev().fold(0u32, |a, b| (a << 8) | u32::from(*b));
        let count = word(take(4)?);
        let mut steps = Vec::new();
        for _ in 0..count {
            let events = usize::try_from(word(take(2)?)).map_err(|_| TapeError::Truncated)?;
            let pads = usize::try_from(word(take(2)?)).map_err(|_| TapeError::Truncated)?;
            let mut list = Vec::with_capacity(events);
            for _ in 0..events {
                list.push(TapeEvent {
                    seat: word(take(4)?),
                    kind: word(take(4)?),
                    arg: word(take(4)?),
                });
            }
            steps.push(TapeStep {
                events: list,
                pads: take(pads)?.to_vec(),
            });
        }
        Ok(Tape {
            seed,
            sim_hash,
            steps,
        })
    }

    /// Replays the tape on a game loaded with its recipe and seed, one step per record.
    ///
    /// # Errors
    ///
    /// `Recipe` when the game was loaded from another recipe or seed.
    pub fn replay(&self, game: &mut Game) -> Result<StepOut, TapeError> {
        if game.sim_hash() != self.sim_hash || game.seed() != self.seed {
            return Err(TapeError::Recipe);
        }
        let mut total = StepOut {
            steps_run: 0,
            stop: crate::step::Stop::Completed,
        };
        for s in &self.steps {
            for e in &s.events {
                game.seat_event(e.seat, e.kind, e.arg).ok();
            }
            let pads = game.pads_mut();
            let n = pads.len().min(s.pads.len());
            pads[..n].copy_from_slice(&s.pads[..n]);
            let out = game.step(1);
            total.steps_run += out.steps_run;
            total.stop = out.stop;
            if out.steps_run == 0 {
                break;
            }
        }
        Ok(total)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::seats::JOIN;

    #[test]
    fn encodes_decodes_and_replays() {
        let json = include_str!("../../../harness/corpus/recipes/skeleton-win.json");
        let binary = schema::to_binary(&schema::Recipe::from_json(json).unwrap()).unwrap();
        let game = Game::load(&binary, 5).unwrap();
        let mut tape = Tape::new(&game);
        tape.steps.push(TapeStep {
            events: vec![TapeEvent {
                seat: 0,
                kind: JOIN,
                arg: 0,
            }],
            pads: vec![0; 16],
        });
        tape.steps.push(TapeStep {
            events: vec![],
            pads: vec![],
        });
        let bytes = tape.encode();
        assert_eq!(Tape::decode(&bytes), Ok(tape.clone()));
        assert_eq!(Tape::decode(&bytes[..10]), Err(TapeError::Truncated));
        let mut bad = bytes.clone();
        bad[0] = 0;
        assert_eq!(Tape::decode(&bad), Err(TapeError::BadMagic));
        bad = bytes.clone();
        bad[4] = 9;
        assert_eq!(Tape::decode(&bad), Err(TapeError::Version));
        let mut fresh = game.clone();
        let out = tape.replay(&mut fresh).unwrap();
        assert_eq!(out.steps_run, 1);
        let mut other = Game::load(&binary, 6).unwrap();
        assert_eq!(tape.replay(&mut other), Err(TapeError::Recipe));
    }
}
