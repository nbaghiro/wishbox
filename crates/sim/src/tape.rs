//! Tape v1 (abi-v1.md 11): the seed, the recipe's sim hash and every seat's events and Pad
//! changes, enough to replay a run on a fresh instance. A `Tape` holds the run step by step;
//! its bytes are the canonical seat streams of 11.1 and 11.3.

use crate::seats::{CHOICE, CHOICES_PER_STEP, JOIN, LEAVE};
use crate::step::{ABI_VERSION, Game, StepOut};

pub const TAPE_MAGIC: [u8; 4] = *b"WBTP";
pub const TAPE_VERSION: u16 = 1;

const SEATS_MAX: usize = 8;
const PAD: usize = 16;

/// A seat event as the host sent it before a step.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TapeEvent {
    pub seat: u32,
    pub kind: u32,
    pub arg: u32,
}

/// One step: the events sent before it, then the Pad bytes it read, seat 0 first. Empty `pads`
/// leave every seat's Pad as it was.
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

/// Why a tape's bytes were refused. `rule` numbers the canonical form of abi-v1.md 11.3, and
/// `record` counts a seat's events first, then its Pad records.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TapeError {
    BadMagic,
    Version,
    Header,
    NotCanonical { seat: u32, record: u32, rule: u8 },
    Truncated,
    Trailing,
    Recipe,
}

/// A tape's optional end: the final `hash256`, and each seat's outcome record.
type TapeEnd = (Option<[u8; 32]>, Option<Vec<[u8; 8]>>);

#[derive(Debug, Default)]
struct Stream {
    events: Vec<(u32, u8, u32)>,
    pads: Vec<(u32, [u8; PAD])>,
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], TapeError> {
        let end = self.at.checked_add(n).ok_or(TapeError::Truncated)?;
        let out = self.bytes.get(self.at..end).ok_or(TapeError::Truncated)?;
        self.at = end;
        Ok(out)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], TapeError> {
        self.take(N)?.try_into().map_err(|_| TapeError::Truncated)
    }

    fn u8(&mut self) -> Result<u8, TapeError> {
        Ok(u8::from_le_bytes(self.array()?))
    }

    fn u32(&mut self) -> Result<u32, TapeError> {
        Ok(u32::from_le_bytes(self.array()?))
    }

    /// A record count, refused as truncated when its records can't fit in what's left.
    fn count(&mut self, record: usize) -> Result<usize, TapeError> {
        let n = usize::try_from(self.u32()?).map_err(|_| TapeError::Truncated)?;
        let left = self.bytes.len() - self.at;
        if n.checked_mul(record).is_none_or(|need| need > left) {
            return Err(TapeError::Truncated);
        }
        Ok(n)
    }
}

fn index(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn well_formed(kind: u8, arg: u32) -> bool {
    match u32::from(kind) {
        JOIN => arg <= 1,
        LEAVE => arg <= 2,
        CHOICE => (1..=6).contains(&((arg >> 16) & 0xFF)),
        _ => false,
    }
}

/// Rules 2 to 7 of abi-v1.md 11.3 for one seat's stream.
fn check_stream(seat: usize, s: &Stream, steps: u32) -> Result<(), TapeError> {
    let fail = |record: usize, rule: u8| TapeError::NotCanonical {
        seat: index(seat),
        record: index(record),
        rule,
    };
    let (mut joins, mut leaves, mut choices) = (0, 0, 0);
    let mut window = (u32::MAX, steps);
    let mut previous = None;
    for (n, &(step, kind, arg)) in s.events.iter().enumerate() {
        if step >= steps {
            return Err(fail(n, 2));
        }
        if previous.is_some_and(|p| step < p) {
            return Err(fail(n, 3));
        }
        if !well_formed(kind, arg) {
            return Err(fail(n, 4));
        }
        let same_step = previous == Some(step);
        previous = Some(step);
        if !same_step {
            choices = 0;
        }
        match u32::from(kind) {
            CHOICE => {
                choices += 1;
                if choices > CHOICES_PER_STEP {
                    return Err(fail(n, 3));
                }
            }
            _ if same_step => return Err(fail(n, 3)),
            JOIN => {
                joins += 1;
                if arg == 0 {
                    window.0 = step;
                }
            }
            _ => {
                leaves += 1;
                window.1 = step;
            }
        }
        if (n == 0 && u32::from(kind) != JOIN) || joins > 1 || leaves > 1 {
            return Err(fail(n, 5));
        }
    }
    let mut last = [0u8; PAD];
    let mut previous = None;
    for (n, &(step, pad)) in s.pads.iter().enumerate() {
        let record = s.events.len() + n;
        if step >= steps {
            return Err(fail(record, 2));
        }
        if previous.is_some_and(|p| step <= p) || pad == last {
            return Err(fail(record, 6));
        }
        if step < window.0 || step >= window.1 {
            return Err(fail(record, 7));
        }
        previous = Some(step);
        last = pad;
    }
    Ok(())
}

/// The streams step by step: each step's events in seat order, and every seat's Pad in effect
/// on step 0 and on each step where some seat's Pad changes.
fn by_step(streams: &[Stream], steps: u32) -> Vec<TapeStep> {
    let mut out = Vec::new();
    let mut current = vec![[0u8; PAD]; streams.len()];
    let mut next = vec![(0usize, 0usize); streams.len()];
    for step in 0..steps {
        let mut events = Vec::new();
        let mut changed = step == 0;
        for (seat, ((s, at), pad)) in streams.iter().zip(&mut next).zip(&mut current).enumerate() {
            while let Some(&(_, kind, arg)) = s.events.get(at.0).filter(|e| e.0 == step) {
                events.push(TapeEvent {
                    seat: index(seat),
                    kind: u32::from(kind),
                    arg,
                });
                at.0 += 1;
            }
            if let Some(&(_, bytes)) = s.pads.get(at.1).filter(|p| p.0 == step) {
                *pad = bytes;
                changed = true;
                at.1 += 1;
            }
        }
        let pads = if changed {
            current.concat()
        } else {
            Vec::new()
        };
        out.push(TapeStep { events, pads });
    }
    out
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

    /// The seats the tape covers: every seat with Pad bytes or an event, and at least one.
    fn seats(&self) -> usize {
        let pads = self.steps.iter().map(|s| s.pads.len().div_ceil(PAD));
        let events = self
            .steps
            .iter()
            .flat_map(|s| &s.events)
            .map(|e| usize::try_from(e.seat).map_or(SEATS_MAX, |n| n.saturating_add(1)));
        pads.chain(events).max().unwrap_or(0).clamp(1, SEATS_MAX)
    }

    /// Each seat's events and Pad changes. A Pad is kept only inside the seat's Pad window and
    /// when it differs from the Pad in effect (abi-v1.md 11.3 rules 6 and 7).
    fn streams(&self, seats: usize) -> Vec<Stream> {
        let mut streams: Vec<(Stream, [u8; PAD], bool)> = (0..seats)
            .map(|_| (Stream::default(), [0; PAD], false))
            .collect();
        for (step, s) in (0u32..).zip(&self.steps) {
            for e in &s.events {
                let seat = usize::try_from(e.seat).unwrap_or(usize::MAX);
                let Some((stream, _, open)) = streams.get_mut(seat) else {
                    continue;
                };
                let kind = u8::try_from(e.kind).unwrap_or(0);
                stream.events.push((step, kind, e.arg));
                match e.kind {
                    JOIN => *open = e.arg == 0,
                    LEAVE => *open = false,
                    _ => {}
                }
            }
            for ((stream, last, open), pad) in streams.iter_mut().zip(s.pads.as_chunks::<PAD>().0) {
                if *open && pad != last {
                    *last = *pad;
                    stream.pads.push((step, *pad));
                }
            }
        }
        streams.into_iter().map(|(s, _, _)| s).collect()
    }

    /// The canonical Tape v1 bytes, with no end fields.
    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        self.encode_with_end(&(None, None))
    }

    /// The canonical Tape v1 bytes, with the final hash and the outcome when given.
    #[must_use]
    fn encode_with_end(&self, end: &TapeEnd) -> Vec<u8> {
        let seats = self.seats();
        let mut out = Vec::new();
        out.extend_from_slice(&TAPE_MAGIC);
        out.extend_from_slice(&TAPE_VERSION.to_le_bytes());
        out.extend_from_slice(&ABI_VERSION.to_le_bytes());
        out.extend_from_slice(&self.sim_hash);
        out.extend_from_slice(&self.seed.to_le_bytes());
        out.push(u8::try_from(seats).unwrap_or(0));
        out.extend_from_slice(&index(self.steps.len()).to_le_bytes());
        for s in self.streams(seats) {
            out.extend_from_slice(&index(s.events.len()).to_le_bytes());
            for (step, kind, arg) in s.events {
                out.extend_from_slice(&step.to_le_bytes());
                out.push(kind);
                out.extend_from_slice(&arg.to_le_bytes());
            }
            out.extend_from_slice(&index(s.pads.len()).to_le_bytes());
            for (step, pad) in s.pads {
                out.extend_from_slice(&step.to_le_bytes());
                out.extend_from_slice(&pad);
            }
        }
        let (final_hash, outcome) = end;
        out.push(u8::from(final_hash.is_some()) | (u8::from(outcome.is_some()) << 1));
        if let Some(hash) = final_hash {
            out.extend_from_slice(hash);
        }
        for record in outcome.iter().flatten() {
            out.extend_from_slice(record);
        }
        out
    }

    /// # Errors
    ///
    /// When the bytes aren't one canonical Tape v1.
    pub fn decode(b: &[u8]) -> Result<Tape, TapeError> {
        Tape::decode_with_end(b).map(|(tape, _)| tape)
    }

    /// Decodes a tape and checks it against a loaded game as `trace` does (abi-v1.md 11.6):
    /// the ABI version, seat capacity and seed (`Header`), then the sim hash (`Recipe`).
    ///
    /// # Errors
    ///
    /// The first check the bytes fail.
    pub fn decode_for(b: &[u8], game: &Game) -> Result<(Tape, TapeEnd), TapeError> {
        let decoded = Tape::decode_with_end(b)?;
        if b.get(50) != Some(&game.seat_capacity()) || decoded.0.seed != game.seed() {
            return Err(TapeError::Header);
        }
        if decoded.0.sim_hash != game.sim_hash() {
            return Err(TapeError::Recipe);
        }
        Ok(decoded)
    }

    /// Each seat's outcome record once the game's round has ended (abi-v1.md 11.1), in the
    /// form a tape's outcome takes.
    #[must_use]
    pub fn outcome_of(game: &Game) -> Option<Vec<[u8; 8]>> {
        game.seat_results()
    }

    /// Decodes a tape with its optional end.
    ///
    /// # Errors
    ///
    /// When the bytes aren't one canonical Tape v1.
    pub fn decode_with_end(b: &[u8]) -> Result<(Tape, TapeEnd), TapeError> {
        let mut r = Reader { bytes: b, at: 0 };
        if r.take(4)? != TAPE_MAGIC {
            return Err(TapeError::BadMagic);
        }
        if r.take(2)? != TAPE_VERSION.to_le_bytes() {
            return Err(TapeError::Version);
        }
        let canonical = |seat, rule| TapeError::NotCanonical {
            seat,
            record: 0,
            rule,
        };
        let abi = r.u32()?;
        let sim_hash = r.array::<32>()?;
        let seed = u64::from_le_bytes(r.array()?);
        let seats = usize::from(r.u8()?);
        let steps = r.u32()?;
        if abi != ABI_VERSION || !(1..=SEATS_MAX).contains(&seats) {
            return Err(canonical(0, 1));
        }
        let mut streams = Vec::with_capacity(seats);
        for seat in 0..seats {
            let mut s = Stream::default();
            for _ in 0..r.count(9)? {
                s.events.push((r.u32()?, r.u8()?, r.u32()?));
            }
            for _ in 0..r.count(20)? {
                s.pads.push((r.u32()?, r.array()?));
            }
            check_stream(seat, &s, steps)?;
            streams.push(s);
        }
        let flags = r.u8()?;
        if flags & !3 != 0 {
            return Err(canonical(0, 8));
        }
        let final_hash = if flags & 1 == 0 {
            None
        } else {
            Some(r.array::<32>()?)
        };
        let outcome = if flags & 2 == 0 {
            None
        } else {
            let records = (0..seats)
                .map(|_| r.array::<8>())
                .collect::<Result<Vec<_>, _>>()?;
            if let Some(n) = records.iter().position(|o| o[3] != 0) {
                return Err(canonical(index(n), 8));
            }
            Some(records)
        };
        if r.at != b.len() {
            return Err(TapeError::Trailing);
        }
        let tape = Tape {
            seed,
            sim_hash,
            steps: by_step(&streams, steps),
        };
        Ok((tape, (final_hash, outcome)))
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
