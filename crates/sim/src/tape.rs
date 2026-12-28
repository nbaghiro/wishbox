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
/// leave every seat's Pad as it was; otherwise they hold every seat's Pad, 16 bytes per seat of
/// the tape's `seat_capacity`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TapeStep {
    pub events: Vec<TapeEvent>,
    pub pads: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tape {
    pub seed: u64,
    pub sim_hash: [u8; 32],
    pub seat_capacity: u8,
    pub steps: Vec<TapeStep>,
}

/// Why a tape's bytes were refused. `rule` numbers the canonical form of abi-v1.md 11.3, and
/// `record` is the index in the seat's events or, for a Pad rule, in its Pad records.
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
    #[inline(never)]
    fn take(&mut self, n: usize) -> Result<&'a [u8], TapeError> {
        let end = self.at.checked_add(n).ok_or(TapeError::Truncated)?;
        let out = self.bytes.get(self.at..end).ok_or(TapeError::Truncated)?;
        self.at = end;
        Ok(out)
    }

    #[inline(never)]
    fn fill(&mut self, out: &mut [u8]) -> Result<(), TapeError> {
        out.copy_from_slice(self.take(out.len())?);
        Ok(())
    }

    fn u8(&mut self) -> Result<u8, TapeError> {
        Ok(self.take(1)?[0])
    }

    fn u32(&mut self) -> Result<u32, TapeError> {
        let mut word = [0u8; 4];
        self.fill(&mut word)?;
        Ok(u32::from_le_bytes(word))
    }
}

/// Appends bytes; kept out of line so `sim.wasm` carries one copy.
#[inline(never)]
fn put(out: &mut Vec<u8>, bytes: &[u8]) {
    out.extend_from_slice(bytes);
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
        if step >= steps {
            return Err(fail(n, 2));
        }
        if previous.is_some_and(|p| step <= p) || pad == last {
            return Err(fail(n, 6));
        }
        if step < window.0 || step >= window.1 {
            return Err(fail(n, 7));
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
    let mut next: Vec<_> = streams
        .iter()
        .map(|s| (s.events.iter().peekable(), s.pads.iter().peekable()))
        .collect();
    for step in 0..steps {
        let mut events = Vec::new();
        let mut changed = step == 0;
        for (seat, ((events_at, pads_at), pad)) in next.iter_mut().zip(&mut current).enumerate() {
            while let Some(&(_, kind, arg)) = events_at.next_if(|e| e.0 == step) {
                events.push(TapeEvent {
                    seat: index(seat),
                    kind: u32::from(kind),
                    arg,
                });
            }
            if let Some(&(_, bytes)) = pads_at.next_if(|p| p.0 == step) {
                *pad = bytes;
                changed = true;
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
            seat_capacity: game.seat_capacity(),
            steps: Vec::new(),
        }
    }

    /// Appends a step whose `pads` are empty or 16 bytes for every seat.
    ///
    /// # Errors
    ///
    /// `Header` when the Pad bytes are another length; the tape is left as it was.
    pub fn push(&mut self, step: TapeStep) -> Result<(), TapeError> {
        if !step.pads.is_empty() && step.pads.len() != usize::from(self.seat_capacity) * PAD {
            return Err(TapeError::Header);
        }
        self.steps.push(step);
        Ok(())
    }

    /// One seat's stream as bytes. A Pad is kept only inside the seat's Pad window and when it
    /// differs from the Pad in effect (abi-v1.md 11.3 rules 6 and 7).
    fn write_stream(&self, seat: usize, out: &mut Vec<u8>) {
        let (mut events, mut pads) = (Vec::new(), Vec::new());
        let (mut event_count, mut pad_count) = (0u32, 0u32);
        let mut last = [0u8; PAD];
        let mut open = false;
        for (step, s) in (0u32..).zip(&self.steps) {
            for e in s.events.iter().filter(|e| e.seat == index(seat)) {
                put(&mut events, &step.to_le_bytes());
                events.push(u8::try_from(e.kind).unwrap_or(0));
                put(&mut events, &e.arg.to_le_bytes());
                event_count += 1;
                match e.kind {
                    JOIN => open = e.arg == 0,
                    LEAVE => open = false,
                    _ => {}
                }
            }
            if let Some(pad) = s.pads.get(seat * PAD..(seat + 1) * PAD)
                && open
                && pad != last
            {
                last.copy_from_slice(pad);
                put(&mut pads, &step.to_le_bytes());
                put(&mut pads, pad);
                pad_count += 1;
            }
        }
        put(out, &event_count.to_le_bytes());
        out.append(&mut events);
        put(out, &pad_count.to_le_bytes());
        out.append(&mut pads);
    }

    /// The canonical Tape v1 bytes, with no end fields.
    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        let seats = usize::from(self.seat_capacity);
        let mut out = Vec::new();
        put(&mut out, &TAPE_MAGIC);
        put(&mut out, &TAPE_VERSION.to_le_bytes());
        put(&mut out, &ABI_VERSION.to_le_bytes());
        put(&mut out, &self.sim_hash);
        put(&mut out, &self.seed.to_le_bytes());
        out.push(self.seat_capacity);
        put(&mut out, &index(self.steps.len()).to_le_bytes());
        for seat in 0..seats {
            self.write_stream(seat, &mut out);
        }
        out.push(0);
        out
    }

    /// # Errors
    ///
    /// When the bytes aren't one canonical Tape v1.
    pub fn decode(b: &[u8]) -> Result<Tape, TapeError> {
        Tape::decode_checked(b, None).map(|(tape, _)| tape)
    }

    /// Decodes a tape and checks it against a loaded game as `trace` does (abi-v1.md 11.6):
    /// the seat capacity and seed (`Header`), then the sim hash (`Recipe`). While ABI 1 is the
    /// only one, any other `abi_version` is unknown and fails rule 1 of 11.3 (`NotCanonical`).
    ///
    /// # Errors
    ///
    /// The first check the bytes fail.
    pub fn decode_for(b: &[u8], game: &Game) -> Result<(Tape, TapeEnd), TapeError> {
        Tape::decode_checked(b, Some(game))
    }

    /// Each seat's outcome record once the game's round has ended (abi-v1.md 11.1), in the
    /// form a tape's outcome takes.
    #[must_use]
    pub fn outcome_of(game: &Game) -> Option<Vec<[u8; 8]>> {
        game.seat_results()
    }

    /// Decodes a tape with its optional end, checked against `game` when there's one.
    fn decode_checked(b: &[u8], game: Option<&Game>) -> Result<(Tape, TapeEnd), TapeError> {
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
        let mut sim_hash = [0u8; 32];
        r.fill(&mut sim_hash)?;
        let mut seed = [0u8; 8];
        r.fill(&mut seed)?;
        let seed = u64::from_le_bytes(seed);
        let capacity = r.u8()?;
        let seats = usize::from(capacity);
        let steps = r.u32()?;
        if abi != ABI_VERSION || !(1..=SEATS_MAX).contains(&seats) {
            return Err(canonical(0, 1));
        }
        let mut streams = Vec::with_capacity(seats);
        for seat in 0..seats {
            let mut s = Stream::default();
            for _ in 0..r.u32()? {
                s.events.push((r.u32()?, r.u8()?, r.u32()?));
            }
            for _ in 0..r.u32()? {
                let step = r.u32()?;
                let mut pad = [0u8; PAD];
                r.fill(&mut pad)?;
                s.pads.push((step, pad));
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
            let mut hash = [0u8; 32];
            r.fill(&mut hash)?;
            Some(hash)
        };
        let outcome = if flags & 2 == 0 {
            None
        } else {
            let mut records = Vec::with_capacity(seats);
            for _ in 0..seats {
                let mut record = [0u8; 8];
                r.fill(&mut record)?;
                records.push(record);
            }
            if let Some(n) = records.iter().position(|o| o[3] != 0) {
                return Err(canonical(index(n), 8));
            }
            Some(records)
        };
        if r.at != b.len() {
            return Err(TapeError::Trailing);
        }
        if let Some(g) = game {
            if usize::from(g.seat_capacity()) != seats || g.seed() != seed {
                return Err(TapeError::Header);
            }
            if g.sim_hash() != sim_hash {
                return Err(TapeError::Recipe);
            }
        }
        let tape = Tape {
            seed,
            sim_hash,
            seat_capacity: capacity,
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
    use crate::seats::{JOIN, LEAVE};

    // Tape v1 as spec/abi-v1.md 11.1 lays it out, with the canonical form of 11.3. `record` in
    // `NotCanonical` is the index in the seat's events or in its Pad records.

    fn game(seed: u64) -> Game {
        let json = include_str!("../../../harness/corpus/recipes/skeleton.json");
        let binary = schema::to_binary(&schema::Recipe::from_json(json).unwrap()).unwrap();
        Game::load(&binary, seed).unwrap()
    }

    // The skeleton, or with `win` the skeleton that's won on its first step, with a second seat
    // on the same solo side.
    fn two_seats(win: bool, seed: u64) -> Game {
        let json = if win {
            include_str!("../../../harness/corpus/recipes/skeleton-win.json")
        } else {
            include_str!("../../../harness/corpus/recipes/skeleton.json")
        };
        let one = r#""seats": [{ "id": "p1", "hero": "box" }]"#;
        assert!(json.contains(one));
        let two = r#""seats": [{ "id": "p1", "hero": "box" }, { "id": "p2", "hero": "box" }]"#;
        let json = json.replace(one, two);
        let binary = schema::to_binary(&schema::Recipe::from_json(&json).unwrap()).unwrap();
        let g = Game::load(&binary, seed).unwrap();
        assert_eq!(g.seat_capacity(), 2);
        g
    }

    fn seat_event(seat: u32, kind: u32, arg: u32) -> TapeEvent {
        TapeEvent { seat, kind, arg }
    }

    fn pad(buttons: u8, x: u8) -> Vec<u8> {
        let mut bytes = vec![0; 16];
        bytes[0] = 1;
        bytes[2] = buttons;
        bytes[4] = x;
        bytes
    }

    fn event(kind: u32, arg: u32) -> TapeEvent {
        TapeEvent { seat: 0, kind, arg }
    }

    // One seat joined as a pad at step 0, a Pad at step 0 kept through step 1, another at step 2.
    fn three_steps(g: &Game) -> Tape {
        let mut tape = Tape::new(g);
        tape.steps = vec![
            TapeStep {
                events: vec![event(JOIN, 0)],
                pads: pad(1, 9),
            },
            TapeStep {
                events: vec![],
                pads: pad(1, 9),
            },
            TapeStep {
                events: vec![],
                pads: pad(2, 200),
            },
        ];
        tape
    }

    // A one-seat tape written byte by byte after `head`'s 55-byte header, with no end fields.
    fn raw(head: &[u8], events: &[(u32, u8, u32)], pads: &[(u32, Vec<u8>)]) -> Vec<u8> {
        let mut out = head[..55].to_vec();
        out.extend_from_slice(&u32::try_from(events.len()).unwrap().to_le_bytes());
        for (step, kind, arg) in events {
            out.extend_from_slice(&step.to_le_bytes());
            out.push(*kind);
            out.extend_from_slice(&arg.to_le_bytes());
        }
        out.extend_from_slice(&u32::try_from(pads.len()).unwrap().to_le_bytes());
        for (step, bytes) in pads {
            out.extend_from_slice(&step.to_le_bytes());
            out.extend_from_slice(bytes);
        }
        out.push(0);
        out
    }

    fn rule(bytes: &[u8]) -> Option<(u32, u32, u8)> {
        match Tape::decode(bytes) {
            Err(TapeError::NotCanonical { seat, record, rule }) => Some((seat, record, rule)),
            _ => None,
        }
    }

    #[test]
    fn encodes_and_decodes_tape_v1() {
        let g = game(5);
        let tape = three_steps(&g);
        assert_eq!(tape.seed, 5);
        assert_eq!(tape.sim_hash, g.sim_hash());
        assert_eq!(tape.seat_capacity, 1);
        let bytes = tape.encode();
        assert_eq!(bytes.len(), 55 + 4 + 9 + 4 + 2 * 20 + 1);
        assert_eq!(&bytes[..4], b"WBTP");
        assert_eq!(bytes[4..6], 1u16.to_le_bytes());
        assert_eq!(bytes[6..10], 1u32.to_le_bytes());
        assert_eq!(bytes[10..42], g.sim_hash());
        assert_eq!(bytes[42..50], 5u64.to_le_bytes());
        assert_eq!(bytes[50], 1);
        assert_eq!(bytes[51..55], 3u32.to_le_bytes());
        assert_eq!(bytes[55..59], 1u32.to_le_bytes());
        assert_eq!(bytes[59..68], [0, 0, 0, 0, 1, 0, 0, 0, 0]);
        assert_eq!(bytes[68..72], 2u32.to_le_bytes());
        assert_eq!(bytes[72..76], 0u32.to_le_bytes());
        assert_eq!(bytes[76..92], pad(1, 9)[..]);
        assert_eq!(bytes[92..96], 2u32.to_le_bytes());
        assert_eq!(bytes[96..112], pad(2, 200)[..]);
        assert_eq!(bytes[112], 0);
        let mut decoded = tape.clone();
        decoded.steps[1].pads.clear();
        assert_eq!(Tape::decode(&bytes), Ok(decoded.clone()));
        assert_eq!(
            Tape::decode_for(&bytes, &g),
            Ok((decoded.clone(), (None, None)))
        );

        let mut end = bytes[..112].to_vec();
        end.push(3);
        end.extend_from_slice(&[7; 32]);
        end.extend_from_slice(&[1, 1, 0, 0, 2, 0, 0, 0]);
        assert_eq!(end.len(), bytes.len() + 32 + 8);
        assert_eq!(end[112], 3);
        assert_eq!(end[113..145], [7; 32]);
        assert_eq!(end[145..153], [1, 1, 0, 0, 2, 0, 0, 0]);
        assert_eq!(
            Tape::decode_for(&end, &g),
            Ok((
                decoded,
                (Some([7; 32]), Some(vec![[1, 1, 0, 0, 2, 0, 0, 0]]))
            ))
        );

        let mut left = tape.clone();
        left.steps[1].events = vec![event(LEAVE, 0)];
        let canonical = left.encode();
        assert_eq!(canonical[77..81], 1u32.to_le_bytes());
        assert!(Tape::decode(&canonical).is_ok());
    }

    #[test]
    fn rejects_malformed_and_non_canonical_tapes() {
        let g = game(5);
        let bytes = three_steps(&g).encode();
        assert_eq!(Tape::decode(&bytes[..10]), Err(TapeError::Truncated));
        assert_eq!(
            Tape::decode(&bytes[..bytes.len() - 1]),
            Err(TapeError::Truncated)
        );
        let mut bad = bytes.clone();
        bad[0] = 0;
        assert_eq!(Tape::decode(&bad), Err(TapeError::BadMagic));
        bad = bytes.clone();
        bad[4] = 9;
        assert_eq!(Tape::decode(&bad), Err(TapeError::Version));
        bad = bytes.clone();
        bad.push(0);
        assert_eq!(Tape::decode(&bad), Err(TapeError::Trailing));

        bad = bytes.clone();
        bad[50] = 0;
        assert_eq!(rule(&bad).map(|r| r.2), Some(1));
        bad = bytes.clone();
        bad[92..96].copy_from_slice(&3u32.to_le_bytes());
        assert_eq!(rule(&bad), Some((0, 1, 2)));
        bad = bytes.clone();
        bad[96..112].copy_from_slice(&pad(1, 9));
        assert_eq!(rule(&bad), Some((0, 1, 6)));
        bad = bytes.clone();
        bad[92..96].copy_from_slice(&0u32.to_le_bytes());
        assert_eq!(rule(&bad), Some((0, 1, 6)));
        bad = bytes.clone();
        bad[59..63].copy_from_slice(&1u32.to_le_bytes());
        assert_eq!(rule(&bad), Some((0, 0, 7)));
        bad = bytes.clone();
        bad[59..63].copy_from_slice(&3u32.to_le_bytes());
        assert_eq!(rule(&bad), Some((0, 0, 2)));
        bad = bytes.clone();
        bad[6] = 2;
        assert_eq!(rule(&bad), Some((0, 0, 1)));
        bad = bytes.clone();
        bad[50] = 9;
        assert_eq!(rule(&bad).map(|r| r.2), Some(1));
        bad = bytes.clone();
        bad[112] = 4;
        assert_eq!(rule(&bad).map(|r| r.2), Some(8));

        let first = [(0, pad(1, 9))];
        let join = (0, 1, 0);
        let select = 1 << 16;
        assert!(Tape::decode(&raw(&bytes, &[join, (1, 3, select)], &first)).is_ok());
        let late_leave = raw(&bytes, &[join, (1, 3, select), (1, 2, 0)], &first);
        assert_eq!(rule(&late_leave), Some((0, 2, 3)));
        let choices: Vec<(u32, u8, u32)> = [join].into_iter().chain([(1, 3, select); 5]).collect();
        assert_eq!(rule(&raw(&bytes, &choices, &first)), Some((0, 5, 3)));
        assert_eq!(
            rule(&raw(&bytes, &[join, (1, 3, 0)], &first)),
            Some((0, 1, 4))
        );
        assert_eq!(
            rule(&raw(&bytes, &[join, (1, 0, 0)], &first)),
            Some((0, 1, 4))
        );
        assert_eq!(
            rule(&raw(&bytes, &[join, (1, 2, 3)], &first)),
            Some((0, 1, 4))
        );
        assert_eq!(
            rule(&raw(&bytes, &[join, (1, 1, 0)], &first)),
            Some((0, 1, 5))
        );
        let after_leave = [(0, pad(1, 9)), (2, pad(2, 200))];
        assert_eq!(
            rule(&raw(&bytes, &[join, (1, 2, 0)], &after_leave)),
            Some((0, 1, 7))
        );
        assert_eq!(rule(&raw(&bytes, &[(0, 1, 1)], &first)), Some((0, 0, 7)));
    }

    #[test]
    fn checks_a_tape_against_the_game_and_replays_it() {
        let g = game(5);
        let tape = three_steps(&g);
        let check = |t: &Tape, g: &Game| Tape::decode_for(&t.encode(), g).map(|_| ());
        assert_eq!(check(&tape, &g), Ok(()));
        assert_eq!(check(&tape, &game(6)), Err(TapeError::Header));
        let mut other = tape.clone();
        other.seat_capacity = 2;
        for s in &mut other.steps {
            s.pads.extend_from_slice(&[0; 16]);
        }
        assert_eq!(other.encode()[50], 2);
        assert_eq!(check(&other, &g), Err(TapeError::Header));
        other = tape.clone();
        other.sim_hash[0] ^= 1;
        assert_eq!(check(&other, &g), Err(TapeError::Recipe));

        let mut straight = g.clone();
        straight.seat_event(0, JOIN, 0).unwrap();
        let mut hashes = Vec::new();
        for s in &tape.steps {
            straight.pads_mut().copy_from_slice(&s.pads);
            assert_eq!(straight.step(1).steps_run, 1);
            hashes.push(straight.hash64());
        }
        let mut fresh = g.clone();
        let out = tape.replay(&mut fresh).unwrap();
        assert_eq!(out.steps_run, 3);
        assert_eq!(fresh.hash64(), hashes[2]);
        assert!(tape.replay(&mut game(6)).is_err());
    }

    #[test]
    fn writes_one_stream_per_seat() {
        let g = two_seats(false, 5);
        let both = [pad(1, 9), pad(4, 30)].concat();
        let mut tape = Tape::new(&g);
        tape.steps = vec![
            TapeStep {
                events: vec![seat_event(0, JOIN, 0), seat_event(1, JOIN, 0)],
                pads: both.clone(),
            },
            TapeStep {
                events: vec![],
                pads: both,
            },
            TapeStep {
                events: vec![],
                pads: [pad(1, 9), pad(8, 60)].concat(),
            },
        ];
        let bytes = tape.encode();
        assert_eq!(bytes[50], 2);
        let seat_1 = 55 + 4 + 9 + 4 + 20;
        assert_eq!(bytes.len(), seat_1 + 4 + 9 + 4 + 2 * 20 + 1);
        assert_eq!(bytes[seat_1..seat_1 + 4], 1u32.to_le_bytes());
        assert_eq!(bytes[seat_1 + 4..seat_1 + 13], [0, 0, 0, 0, 1, 0, 0, 0, 0]);
        assert_eq!(bytes[seat_1 + 13..seat_1 + 17], 2u32.to_le_bytes());
        assert_eq!(bytes[seat_1 + 17..seat_1 + 21], 0u32.to_le_bytes());
        assert_eq!(bytes[seat_1 + 21..seat_1 + 37], pad(4, 30)[..]);
        assert_eq!(bytes[seat_1 + 37..seat_1 + 41], 2u32.to_le_bytes());
        assert_eq!(bytes[seat_1 + 41..seat_1 + 57], pad(8, 60)[..]);
        let mut decoded = tape.clone();
        decoded.steps[1].pads.clear();
        assert_eq!(Tape::decode(&bytes), Ok(decoded));

        let mut bad = bytes.clone();
        bad[seat_1 + 8] = 2;
        assert_eq!(rule(&bad), Some((1, 0, 5)));
        let mut joins = bytes[..seat_1].to_vec();
        joins.extend_from_slice(&2u32.to_le_bytes());
        joins.extend_from_slice(&[0, 0, 0, 0, 1, 0, 0, 0, 0]);
        joins.extend_from_slice(&[1, 0, 0, 0, 1, 0, 0, 0, 0]);
        joins.extend_from_slice(&bytes[seat_1 + 13..]);
        assert_eq!(rule(&joins), Some((1, 1, 5)));
        let one = three_steps(&game(5)).encode();
        let leaves = [(0, 1, 0), (1, 2, 0), (2, 2, 0)];
        let pads = [(0, pad(1, 9)), (2, pad(2, 200))];
        assert_eq!(rule(&raw(&one, &leaves, &pads)), Some((0, 2, 5)));

        let mut joined = Tape::new(&g);
        joined.steps = vec![TapeStep {
            events: vec![seat_event(0, JOIN, 0), seat_event(1, JOIN, 1)],
            pads: [pad(1, 9), vec![0; 16]].concat(),
        }];
        let bytes = joined.encode();
        assert_eq!(bytes[50], 2);
        assert_eq!(Tape::decode_for(&bytes, &g).map(|(t, _)| t), Ok(joined));
    }

    // The header's seat_capacity is the game's (abi-v1.md 11.1), not the seats the steps touch.
    #[test]
    fn carries_the_games_seat_capacity() {
        assert_eq!(Tape::new(&game(5)).seat_capacity, 1);
        let g = two_seats(false, 5);
        let empty = Tape::new(&g);
        assert_eq!(empty.seat_capacity, 2);
        let bytes = empty.encode();
        assert_eq!(bytes[50], 2);
        assert_eq!(bytes.len(), 55 + 2 * 8 + 1);
        assert_eq!(bytes[55..71], [0; 16]);
        assert_eq!(Tape::decode(&bytes), Ok(empty.clone()));
        assert_eq!(
            Tape::decode_for(&bytes, &g).map(|(t, _)| t),
            Ok(empty.clone())
        );
        assert_eq!(
            Tape::decode_for(&bytes, &game(5)).map(|_| ()),
            Err(TapeError::Header)
        );

        let mut quiet = Tape::new(&g);
        quiet.steps = vec![TapeStep {
            events: vec![seat_event(0, JOIN, 1)],
            pads: vec![],
        }];
        let bytes = quiet.encode();
        assert_eq!(bytes[50], 2);
        let decoded = Tape::decode_for(&bytes, &g).map(|(t, _)| t).unwrap();
        assert_eq!(decoded.seat_capacity, 2);
        assert_eq!(decoded.steps[0].pads, vec![0; 32]);

        let mut one = Tape::new(&game(5));
        one.steps = vec![TapeStep {
            events: vec![event(JOIN, 0)],
            pads: pad(1, 9),
        }];
        assert_eq!(Tape::decode(&one.encode()).map(|t| t.seat_capacity), Ok(1));
    }

    // Each step holds no Pad bytes or all of them, 16 per seat (abi-v1.md 4.4, 6).
    #[test]
    fn refuses_a_step_whose_pads_are_not_every_seat() {
        let step = |pads: Vec<u8>| TapeStep {
            events: vec![],
            pads,
        };
        let mut two = Tape::new(&two_seats(false, 5));
        for pads in [
            pad(1, 9),
            [pad(1, 9), pad(2, 9), pad(4, 9)].concat(),
            vec![0; 31],
            vec![0; 33],
        ] {
            assert_eq!(two.push(step(pads)), Err(TapeError::Header));
        }
        assert_eq!(two.steps, []);
        assert_eq!(two.push(step([pad(1, 9), pad(2, 9)].concat())), Ok(()));
        assert_eq!(two.push(step(vec![])), Ok(()));
        assert_eq!(
            two.steps,
            vec![step([pad(1, 9), pad(2, 9)].concat()), step(vec![])]
        );

        let mut one = Tape::new(&game(5));
        assert_eq!(
            one.push(step([pad(1, 9), pad(2, 9)].concat())),
            Err(TapeError::Header)
        );
        assert_eq!(one.push(step(vec![0; 15])), Err(TapeError::Header));
        assert_eq!(one.steps, []);
        assert_eq!(one.push(step(pad(1, 9))), Ok(()));
        assert_eq!(one.steps.len(), 1);
    }

    #[test]
    fn records_each_seats_outcome_once_the_round_ends() {
        let mut won = two_seats(true, 3);
        won.seat_event(0, JOIN, 0).unwrap();
        won.seat_event(1, JOIN, 0).unwrap();
        assert_eq!(Tape::outcome_of(&won), None);
        assert_eq!(won.step(1).stop, crate::step::Stop::Ended);
        assert_eq!(
            Tape::outcome_of(&won),
            Some(vec![[1, 1, 0, 0, 0, 0, 0, 0], [1, 1, 0, 0, 0, 0, 0, 0]])
        );

        let mut lost = two_seats(false, 3);
        lost.seat_event(0, JOIN, 0).unwrap();
        lost.seat_event(1, JOIN, 0).unwrap();
        lost.step(5);
        lost.seat_event(1, LEAVE, 0).unwrap();
        assert_eq!(lost.step(994).steps_run, 994);
        assert_eq!(Tape::outcome_of(&lost), None);
        assert_eq!(lost.step(1).stop, crate::step::Stop::Ended);
        let records = Tape::outcome_of(&lost).unwrap();
        let without_place = |r: &[u8; 8]| {
            (
                r[0],
                r[2],
                r[3],
                u32::from_le_bytes([r[4], r[5], r[6], r[7]]),
            )
        };
        assert_eq!(records.len(), 2);
        assert_eq!(without_place(&records[0]), (2, 0, 0, 999));
        assert_eq!(without_place(&records[1]), (4, 0, 0, 5));
        assert_eq!(records[0][1], records[1][1]);
    }
}
