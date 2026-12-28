//! The `sim.wasm` instance: the regions, the report and every export of abi-v1.md 4, over owned
//! buffers. Pointers arrive here already turned into a buffer and an offset by `abi.rs`.

use schema::BinaryError;
use script::Scripts;
use sim::{Game, LoadError, Phase, RestoreError, SeatError, Stop};

/// Status codes (abi-v1.md 5.1).
pub mod status {
    pub const OK: u32 = 0x0000;
    pub const BAD_POINTER: u32 = 0x0001;
    pub const BAD_ARG: u32 = 0x0002;
    pub const NOT_FRESH: u32 = 0x0003;
    pub const NOT_LOADED: u32 = 0x0004;
    pub const FAULTED: u32 = 0x0005;
    pub const ROUND_OVER: u32 = 0x0006;
    pub const RECIPE_BAD_MAGIC: u32 = 0x0101;
    pub const RECIPE_ABI_MISMATCH: u32 = 0x0102;
    pub const RECIPE_FORMAT: u32 = 0x0103;
    pub const RECIPE_INVALID: u32 = 0x0104;
    pub const NON_FINITE_INPUT: u32 = 0x0105;
    pub const CAP_EXCEEDED: u32 = 0x0106;
    pub const NOT_READY_YET: u32 = 0x0108;
    pub const PACK_UNEXPECTED: u32 = 0x010B;
    pub const NO_ROOM: u32 = 0x0301;
    pub const BAD_QUERY_KIND: u32 = 0x0401;
    pub const TAPE_BAD_MAGIC: u32 = 0x0501;
    pub const TAPE_VERSION: u32 = 0x0502;
    pub const TAPE_HEADER: u32 = 0x0503;
    pub const TAPE_SIM_HASH: u32 = 0x0504;
    pub const TAPE_NOT_CANONICAL: u32 = 0x0505;
    pub const TAPE_TRUNCATED: u32 = 0x0506;
    pub const TAPE_TRAILING: u32 = 0x0507;
    pub const TRACE_NOT_FRESH: u32 = 0x0508;
    pub const TAPE_FINAL_HASH: u32 = 0x0509;
    pub const TAPE_OUTCOME: u32 = 0x050A;
    pub const REVIEW_CONFIG: u32 = 0x0601;
    pub const REVIEW_POOL_TOO_SMALL: u32 = 0x0602;
    pub const REVIEW_NOT_STARTED: u32 = 0x0603;
    pub const REVIEW_BUSY: u32 = 0x0604;
}

/// The buffers a host pointer can land in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Buffer {
    Io,
    Snapshot,
}

/// A host pointer as a buffer and an offset into it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Loc {
    pub buffer: Buffer,
    pub offset: usize,
}

/// The instance states (abi-v1.md 4.3).
pub const FRESH: u8 = 0;
pub const LOADED: u8 = 1;
pub const ENDED: u8 = 2;
pub const FAULTED: u8 = 3;
pub const FAILED: u8 = 4;

#[derive(Debug, Clone, PartialEq)]
pub struct SimHost {
    pub(crate) io: Vec<u8>,
    pub(crate) snapshot: Vec<u8>,
    pub(crate) report: [u8; 64],
    pub(crate) state: u8,
    pub(crate) prepared: bool,
    pub(crate) review_bytes: u32,
    snapshot_window: bool,
    queued: bool,
    pub(crate) game: Option<Game>,
    scripts: Scripts,
}

impl Default for SimHost {
    fn default() -> SimHost {
        SimHost::new()
    }
}

fn round16(n: u32) -> usize {
    usize::try_from(n).unwrap_or(0).next_multiple_of(16)
}

fn seat_code(e: SeatError) -> u32 {
    match e {
        SeatError::BadSeat => 0x0201,
        SeatError::BadKind => 0x0202,
        SeatError::BadEventArg => 0x0203,
        SeatError::LateJoinRefused => 0x0205,
        SeatError::AlreadyJoined => 0x0206,
        SeatError::NotJoined => 0x0207,
        SeatError::SeatLeft => 0x0208,
        SeatError::JoinLeaveQueued => 0x0209,
        SeatError::ChoiceQueueFull => 0x020A,
        SeatError::NotPadSeat => 0x020B,
    }
}

fn restore_code(e: RestoreError) -> u32 {
    match e {
        RestoreError::BadMagic => 0x0302,
        RestoreError::Version => 0x0303,
        RestoreError::Build => 0x0304,
        RestoreError::Recipe => 0x0305,
        RestoreError::Corrupt => 0x0306,
        RestoreError::HashMismatch => 0x0307,
    }
}

fn load_code(e: &LoadError) -> u32 {
    match e {
        LoadError::Recipe(BinaryError::BadMagic) => status::RECIPE_BAD_MAGIC,
        LoadError::Recipe(BinaryError::AbiMismatch { .. }) => status::RECIPE_ABI_MISMATCH,
        LoadError::Recipe(BinaryError::Format { .. }) => status::RECIPE_FORMAT,
        LoadError::Recipe(BinaryError::NonFinite { .. }) => status::NON_FINITE_INPUT,
        LoadError::Recipe(BinaryError::NotReadyYet { .. }) => status::NOT_READY_YET,
        LoadError::Recipe(_) => status::RECIPE_INVALID,
        LoadError::Fault(_) => status::CAP_EXCEEDED,
    }
}

impl SimHost {
    #[must_use]
    pub fn new() -> SimHost {
        SimHost {
            io: Vec::new(),
            snapshot: Vec::new(),
            report: [0; 64],
            state: FRESH,
            prepared: false,
            review_bytes: 0,
            snapshot_window: false,
            queued: false,
            game: None,
            scripts: Scripts::default(),
        }
    }

    fn set(&mut self, code: u32) -> u32 {
        self.report[0] = self.state;
        self.report[4..8].copy_from_slice(&code.to_le_bytes());
        self.report[8..20].fill(0);
        if let Some(g) = &self.game {
            self.report[20..24].copy_from_slice(&g.current_step().to_le_bytes());
            if let Some(f) = g.fault() {
                self.report[24..26].copy_from_slice(&(f.kind as u16).to_le_bytes());
                self.report[28..32].copy_from_slice(&g.current_step().to_le_bytes());
                self.report[32..36].copy_from_slice(&f.a.to_le_bytes());
                self.report[36..40].copy_from_slice(&f.b.to_le_bytes());
            }
            self.report[40..44].copy_from_slice(&g.last_work_units().to_le_bytes());
            self.report[56..60].copy_from_slice(&g.frame_seq().to_le_bytes());
        }
        code
    }

    /// `set`, with the report's three detail words (abi-v1.md 5.3).
    fn set_detail(&mut self, code: u32, detail: [u32; 3]) -> u32 {
        self.set(code);
        for (word, value) in self.report[8..20]
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(detail)
        {
            *word = value.to_le_bytes();
        }
        code
    }

    #[must_use]
    pub fn report(&self) -> &[u8; 64] {
        &self.report
    }

    #[must_use]
    pub fn io(&self) -> &[u8] {
        &self.io
    }

    pub fn io_mut(&mut self) -> &mut [u8] {
        &mut self.io
    }

    #[must_use]
    pub fn snapshot_window(&self) -> &[u8] {
        &self.snapshot
    }

    pub fn snapshot_window_mut(&mut self) -> &mut [u8] {
        &mut self.snapshot
    }

    fn bytes(&self, loc: Loc, len: usize) -> Option<&[u8]> {
        let buf = match loc.buffer {
            Buffer::Io => &self.io,
            Buffer::Snapshot => &self.snapshot,
        };
        buf.get(loc.offset..loc.offset.checked_add(len)?)
    }

    fn write(&mut self, loc: Loc, data: &[u8]) -> u32 {
        let buf = match loc.buffer {
            Buffer::Io => &mut self.io,
            Buffer::Snapshot => &mut self.snapshot,
        };
        match loc
            .offset
            .checked_add(data.len())
            .and_then(|end| buf.get_mut(loc.offset..end))
        {
            Some(out) => {
                out.copy_from_slice(data);
                status::OK
            }
            None => status::NO_ROOM,
        }
    }

    /// `prepare`: creates `io`, and in `review.wasm` reserves the review region.
    pub fn prepare(&mut self, staged: u32, io_bytes: u32, review_bytes: u32, flags: u32) -> u32 {
        if self.prepared || self.state != FRESH {
            return self.set(status::NOT_FRESH);
        }
        if flags & !1 != 0 {
            return self.set(status::BAD_ARG);
        }
        self.io = vec![0; round16(staged.max(io_bytes))];
        self.review_bytes = review_bytes;
        self.snapshot_window = flags & 1 != 0;
        self.prepared = true;
        self.set(status::OK)
    }

    /// `load`: the binary recipe and pack are offsets into `io`.
    pub fn load(&mut self, bin: usize, len: usize, pack_len: usize, seed: u64) -> u32 {
        if self.state != FRESH || self.game.is_some() {
            return self.set(status::NOT_FRESH);
        }
        if pack_len != 0 {
            self.state = FAILED;
            return self.set(status::PACK_UNEXPECTED);
        }
        let Some(binary) = self.bytes(
            Loc {
                buffer: Buffer::Io,
                offset: bin,
            },
            len,
        ) else {
            return self.set(status::BAD_POINTER);
        };
        match Game::load(binary, seed) {
            Ok(game) => {
                if self.snapshot_window {
                    self.snapshot = vec![0; game.snapshot().len() * 2];
                }
                self.game = Some(game);
                self.state = LOADED;
                self.set(status::OK)
            }
            Err(e) => {
                self.state = FAILED;
                self.set(load_code(&e))
            }
        }
    }

    #[must_use]
    pub fn seat_capacity(&self) -> u32 {
        self.game
            .as_ref()
            .map_or(0, |g| u32::from(g.seat_capacity()))
    }

    pub fn pads_mut(&mut self) -> &mut [u8] {
        match &mut self.game {
            Some(g) => g.pads_mut(),
            None => &mut [],
        }
    }

    #[must_use]
    pub fn frame(&self) -> &[u8] {
        self.game.as_ref().map_or(&[], Game::frame)
    }

    fn mutable(&mut self) -> Result<&mut Game, u32> {
        match (self.state, &mut self.game) {
            (FAULTED, _) => Err(status::FAULTED),
            (ENDED, Some(g)) => Err(status::ROUND_OVER | (g.current_step() << 16)),
            (_, Some(g)) => Ok(g),
            (_, None) => Err(status::NOT_LOADED),
        }
    }

    pub fn seat_event(&mut self, seat: u32, kind: u32, arg: u32) -> u32 {
        let code = match self.mutable() {
            Ok(g) => g
                .seat_event(seat, kind, arg)
                .map_or_else(seat_code, |()| status::OK),
            Err(code) => code,
        };
        self.queued |= code == status::OK;
        self.set(code)
    }

    /// `step`: the packed `StepResult`.
    pub fn step(&mut self, n: u32) -> u32 {
        let refused = (Stop::Refused as u32) << 16;
        let mut scripts = std::mem::take(&mut self.scripts);
        let Ok(g) = self.mutable() else {
            self.scripts = scripts;
            let code = match self.state {
                FAULTED => status::FAULTED,
                ENDED => status::ROUND_OVER,
                _ => status::NOT_LOADED,
            };
            self.set(code);
            return refused;
        };
        let out = g.step_with(n, &mut scripts);
        let phase = g.phase();
        self.scripts = scripts;
        self.queued &= out.steps_run == 0;
        self.state = match phase {
            Phase::Loaded => LOADED,
            Phase::Ended => ENDED,
            Phase::Faulted => FAULTED,
        };
        let code = if out.stop == Stop::Refused {
            status::BAD_ARG
        } else {
            status::OK
        };
        self.set(code);
        out.packed()
    }

    #[must_use]
    pub fn snapshot_len(&self) -> u32 {
        self.game
            .as_ref()
            .map_or(0, |g| u32::try_from(g.snapshot().len()).unwrap_or(0))
    }

    fn readable(&self) -> Result<&Game, u32> {
        match (self.state, &self.game) {
            (FAULTED, _) => Err(status::FAULTED),
            (_, Some(g)) => Ok(g),
            (_, None) => Err(status::NOT_LOADED),
        }
    }

    pub fn snapshot_into(&mut self, loc: Loc) -> u32 {
        let code = match self.readable().map(Game::snapshot) {
            Ok(bytes) => self.write(loc, &bytes),
            Err(code) => code,
        };
        self.set(code)
    }

    pub fn restore_from(&mut self, loc: Loc, len: usize) -> u32 {
        let Some(snap) = self.bytes(loc, len).map(<[u8]>::to_vec) else {
            return self.set(status::BAD_POINTER);
        };
        let code = match (self.state, &mut self.game) {
            (FAULTED, _) => status::FAULTED,
            (_, None) => status::NOT_LOADED,
            (_, Some(g)) => match g.restore(&snap) {
                Ok(()) => {
                    self.queued = false;
                    self.state = if g.phase() == Phase::Ended {
                        ENDED
                    } else {
                        LOADED
                    };
                    status::OK
                }
                Err(e) => restore_code(e),
            },
        };
        self.set(code)
    }

    #[must_use]
    pub fn hash64(&self) -> u64 {
        self.readable().map_or(0, Game::hash64)
    }

    pub fn hash_groups(&mut self, loc: Loc) -> u32 {
        let code = match self.readable().map(Game::hash_groups) {
            Ok(groups) => {
                let mut out = Vec::new();
                out.extend_from_slice(&u32::try_from(groups.len()).unwrap_or(0).to_le_bytes());
                out.extend_from_slice(&[0; 4]);
                for (id, version, g) in groups {
                    out.extend_from_slice(&id.to_le_bytes());
                    out.extend_from_slice(&version.to_le_bytes());
                    out.extend_from_slice(&[0; 4]);
                    out.extend_from_slice(&g.to_le_bytes());
                }
                self.write(loc, &out)
            }
            Err(code) => code,
        };
        self.set(code)
    }

    pub fn hash256(&mut self, loc: Loc) -> u32 {
        let code = match self.readable().map(Game::hash256) {
            Ok(h) => self.write(loc, &h),
            Err(code) => code,
        };
        self.set(code)
    }

    /// `query`: kind 1 counts a template's live instances (args: template u32); kind 2 picks
    /// the instance at a point (args: x, y, z as f32 bits). The answer is one u32.
    pub fn query(&mut self, kind: u32, args: Loc, out: Loc) -> u32 {
        let words: Vec<u32> = self.bytes(args, 12).map_or_else(Vec::new, |b| {
            b.chunks(4)
                .map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
                .collect()
        });
        if words.len() < 3 {
            return self.set(status::BAD_POINTER);
        }
        let at = sim::Vec3::new(
            f64::from(f32::from_bits(words[0])),
            f64::from(f32::from_bits(words[1])),
            f64::from(f32::from_bits(words[2])),
        );
        let answer = match self.readable() {
            Ok(g) => sim::query(g, kind, words[0], at).map_err(|_| status::BAD_QUERY_KIND),
            Err(code) => Err(code),
        };
        let code = match answer {
            Ok(v) => self.write(out, &v.to_le_bytes()),
            Err(code) => code,
        };
        self.set(code)
    }

    /// The bytes from `loc` to the end of its buffer.
    fn room(&self, loc: Loc) -> usize {
        let len = match loc.buffer {
            Buffer::Io => self.io.len(),
            Buffer::Snapshot => self.snapshot.len(),
        };
        len.saturating_sub(loc.offset)
    }

    /// Loaded, at step 0, with no steps run and no seat event queued.
    fn fresh(&self) -> bool {
        self.state == LOADED
            && !self.queued
            && self.game.as_ref().is_some_and(|g| g.current_step() == 0)
    }

    /// `trace` (abi-v1.md 11.6): checks a Tape v1 against this freshly loaded instance, replays
    /// it, and writes a `TraceOut` at `out`: the 56-byte header, then each step's hash64. The
    /// instance is left at the tape's end.
    pub fn trace(&mut self, tape: Loc, len: usize, out: Loc) -> u32 {
        self.trace_within(tape, len, out, usize::MAX)
    }

    /// `trace` with the `TraceOut` held to `cap` bytes, for a caller whose buffer is shorter than
    /// the rest of its region.
    pub(crate) fn trace_within(&mut self, tape: Loc, len: usize, out: Loc, cap: usize) -> u32 {
        let Some(bytes) = self.bytes(tape, len).map(<[u8]>::to_vec) else {
            return self.set(status::BAD_POINTER);
        };
        let steps = bytes
            .get(51..55)
            .map_or(0, |b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
        let need = usize::try_from(steps).map_or(usize::MAX, |n| {
            n.saturating_mul(8).saturating_add(TRACE_HEADER)
        });
        if bytes.starts_with(&sim::TAPE_MAGIC) && need > self.room(out).min(cap) {
            return self.set_detail(
                status::NO_ROOM,
                [u32::try_from(need).unwrap_or(u32::MAX), 0, 0],
            );
        }
        let decoded = match self.readable() {
            Err(code) => Err((code, [0; 3])),
            Ok(g) => sim::Tape::decode_for(&bytes, g).map_err(|e| tape_code(e, &bytes, g)),
        };
        let (tape, (final_hash, outcome)) = match decoded {
            Ok(d) => d,
            Err((code, detail)) => return self.set_detail(code, detail),
        };
        if !self.fresh() {
            return self.set(status::TRACE_NOT_FRESH);
        }
        let mut trace = Vec::with_capacity(need);
        trace.resize(TRACE_HEADER, 0);
        let mut code = status::OK;
        let mut detail = [0; 3];
        let mut stop = Stop::Completed as u32;
        'steps: for s in &tape.steps {
            for e in &s.events {
                let c = self.seat_event(e.seat, e.kind, e.arg);
                if c != status::OK {
                    (code, detail) = (seated(c, e.seat), [e.seat, e.kind, e.arg]);
                    break 'steps;
                }
            }
            let pads = self.pads_mut();
            let n = pads.len().min(s.pads.len());
            pads[..n].copy_from_slice(&s.pads[..n]);
            let result = self.step(1);
            stop = (result >> 16) & 0xFF;
            if result & 0xFFFF == 1 {
                trace.extend_from_slice(&self.hash64().to_le_bytes());
            }
            if stop != Stop::Completed as u32 && stop != Stop::Outcome as u32 {
                break;
            }
        }
        let Some(g) = &self.game else {
            return self.set(status::NOT_LOADED);
        };
        let end = g.hash256();
        let mut flags = 0u8;
        if code == status::OK {
            if let Some(hash) = final_hash {
                if hash == end {
                    flags |= 1;
                } else {
                    code = status::TAPE_FINAL_HASH;
                }
            }
            if let Some(expected) = outcome {
                let got = sim::Tape::outcome_of(g).unwrap_or_default();
                let differs = expected
                    .iter()
                    .enumerate()
                    .find_map(|(n, r)| (got.get(n) != Some(r)).then_some(n));
                if let Some(seat) = differs {
                    if code == status::OK {
                        let seat = u32::try_from(seat).unwrap_or(u32::MAX);
                        (code, detail) = (seated(status::TAPE_OUTCOME, seat), [seat, 0, 0]);
                    }
                } else {
                    flags |= 2;
                }
            }
        }
        let steps_run = u32::try_from((trace.len() - TRACE_HEADER) / 8).unwrap_or(u32::MAX);
        let (fault_kind, fault_step) = g
            .fault()
            .map_or((0, 0), |f| (f.kind as u16, g.current_step()));
        trace[0..4].copy_from_slice(&code.to_le_bytes());
        trace[4..8].copy_from_slice(&steps_run.to_le_bytes());
        trace[8] = u8::try_from(stop).unwrap_or(u8::MAX);
        trace[9] = flags;
        trace[10..12].copy_from_slice(&fault_kind.to_le_bytes());
        trace[12..16].copy_from_slice(&fault_step.to_le_bytes());
        trace[24..56].copy_from_slice(&end);
        let wrote = self.write(out, &trace);
        if wrote != status::OK {
            return self.set(wrote);
        }
        self.set_detail(code, detail)
    }
}

/// A `TraceOut`'s header (abi-v1.md 11.6).
pub(crate) const TRACE_HEADER: usize = 56;

/// A Status whose bits 16 to 31 name a seat (abi-v1.md 5.1).
fn seated(code: u32, seat: u32) -> u32 {
    code + (seat << 16)
}

/// A refused tape's Status and detail words. `TapeVersion` names the tape's version and
/// `TapeHeader` the byte offset of the header field that doesn't match the instance.
fn tape_code(e: sim::TapeError, tape: &[u8], game: &Game) -> (u32, [u32; 3]) {
    match e {
        sim::TapeError::BadMagic => (status::TAPE_BAD_MAGIC, [0; 3]),
        sim::TapeError::Version => {
            let version = tape
                .get(4..6)
                .map_or(0, |v| u16::from_le_bytes([v[0], v[1]]));
            (status::TAPE_VERSION, [u32::from(version), 0, 0])
        }
        sim::TapeError::Header => {
            let field = if tape.get(50) == Some(&game.seat_capacity()) {
                42
            } else {
                50
            };
            (status::TAPE_HEADER, [field, 0, 0])
        }
        sim::TapeError::NotCanonical { seat, record, rule } => (
            seated(status::TAPE_NOT_CANONICAL, seat),
            [seat, record, u32::from(rule)],
        ),
        sim::TapeError::Truncated => (status::TAPE_TRUNCATED, [0; 3]),
        sim::TapeError::Trailing => (status::TAPE_TRAILING, [0; 3]),
        sim::TapeError::Recipe => (status::TAPE_SIM_HASH, [0; 3]),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn binary(name: &str) -> Vec<u8> {
        let json = match name {
            "skeleton" => include_str!("../../../harness/corpus/recipes/skeleton.json"),
            _ => include_str!("../../../harness/corpus/recipes/skeleton-win.json"),
        };
        schema::to_binary(&schema::Recipe::from_json(json).unwrap()).unwrap()
    }

    pub(crate) fn loaded(name: &str, seed: u64) -> SimHost {
        let bin = binary(name);
        let mut h = SimHost::new();
        let len = u32::try_from(bin.len()).unwrap();
        assert_eq!(h.prepare(len, 4096, 0, 1), status::OK);
        h.io_mut()[..bin.len()].copy_from_slice(&bin);
        assert_eq!(h.load(0, bin.len(), 0, seed), status::OK);
        h
    }

    const IO: Loc = Loc {
        buffer: Buffer::Io,
        offset: 0,
    };

    #[test]
    fn runs_the_exports_in_order() {
        let mut h = SimHost::default();
        assert_eq!(h.seat_capacity(), 0);
        assert_eq!(h.step(1) >> 16, 4);
        assert_eq!(h.seat_event(0, 1, 0), status::NOT_LOADED);
        assert_eq!(h.hash64(), 0);
        assert_eq!(h.snapshot_len(), 0);
        assert_eq!(h.prepare(0, 0, 0, 2), status::BAD_ARG);
        assert_eq!(h.pads_mut(), &mut [] as &mut [u8]);
        assert_eq!(h.frame(), &[] as &[u8]);
        let mut h = loaded("skeleton", 7);
        assert_eq!(h.prepare(0, 0, 0, 0), status::NOT_FRESH);
        assert_eq!(h.load(0, 0, 0, 0), status::NOT_FRESH);
        assert_eq!(h.seat_capacity(), 1);
        assert_eq!(h.pads_mut().len(), 16);
        assert_eq!(h.seat_event(0, 1, 0), status::OK);
        assert_eq!(h.step(65_536) >> 16, 4);
        assert_eq!(h.report()[4], 2);
        assert_eq!(h.step(10), 10);
        assert_ne!(h.frame(), &[] as &[u8]);
        let snap_len = usize::try_from(h.snapshot_len()).unwrap();
        let window = Loc {
            buffer: Buffer::Snapshot,
            offset: 0,
        };
        assert_eq!(h.snapshot_into(window), status::OK);
        assert_eq!(&h.snapshot_window()[..4], b"WBSN");
        let at = h.hash64();
        h.step(5);
        assert_eq!(h.restore_from(window, snap_len), status::OK);
        assert_eq!(h.hash64(), at);
        h.snapshot_window_mut()[0] = 0;
        assert_eq!(h.restore_from(window, snap_len), 0x0302);
        assert_eq!(h.restore_from(window, usize::MAX), status::BAD_POINTER);
        assert_eq!(h.hash_groups(IO), status::OK);
        assert_eq!(h.io()[0], 12);
        assert_eq!(h.hash256(IO), status::OK);
        let far = Loc {
            buffer: Buffer::Io,
            offset: 1 << 20,
        };
        assert_eq!(h.hash256(far), status::NO_ROOM);
        h.io_mut()[..12].copy_from_slice(&[0; 12]);
        assert_eq!(h.query(1, IO, IO), status::OK);
        assert_eq!(h.io()[0], 1);
        assert_eq!(h.query(9, IO, IO), status::BAD_QUERY_KIND);
        assert_eq!(h.query(1, far, IO), status::BAD_POINTER);
        assert_eq!(h.step(2000), 990 + (2 << 16));
        assert_eq!(h.state, ENDED);
        assert_eq!(h.seat_event(0, 2, 0) & 0xFFFF, status::ROUND_OVER);
        assert_eq!(h.step(1), 4 << 16);
        assert_eq!(h.snapshot_into(IO), status::OK);
    }

    #[test]
    fn reports_load_failures() {
        let mut h = SimHost::new();
        h.prepare(64, 0, 0, 0);
        assert_eq!(h.load(0, 64, 0, 0), status::RECIPE_BAD_MAGIC);
        assert_eq!(h.state, FAILED);
        let mut p = SimHost::new();
        p.prepare(64, 0, 0, 0);
        assert_eq!(p.load(0, 64, 4, 0), status::PACK_UNEXPECTED);
        let mut b = SimHost::new();
        b.prepare(16, 0, 0, 0);
        assert_eq!(b.load(0, 64, 0, 0), status::BAD_POINTER);
        let mut bin = binary("skeleton");
        bin[8] = 2;
        assert_eq!(
            load_code(&Game::load(&bin, 0).unwrap_err()),
            status::RECIPE_ABI_MISMATCH
        );
        for (e, code) in [
            (BinaryError::Format { format: 2 }, status::RECIPE_FORMAT),
            (
                BinaryError::NotReadyYet {
                    kind: schema::RegistryKind::Mode,
                    number: 9,
                },
                status::NOT_READY_YET,
            ),
        ] {
            assert_eq!(load_code(&LoadError::Recipe(e)), code);
        }
        let fault = sim::Fault::new(sim::FaultKind::EntityCap, 0, 0);
        assert_eq!(load_code(&LoadError::Fault(fault)), status::CAP_EXCEEDED);
        for e in [
            SeatError::LateJoinRefused,
            SeatError::NotJoined,
            SeatError::SeatLeft,
            SeatError::ChoiceQueueFull,
            SeatError::NotPadSeat,
        ] {
            assert_eq!(seat_code(e) >> 8, 2);
        }
        for e in [
            RestoreError::Version,
            RestoreError::Build,
            RestoreError::Corrupt,
            RestoreError::HashMismatch,
        ] {
            assert_eq!(restore_code(e) >> 8, 3);
        }
    }

    // spec/abi-v1.md 11.6: the TraceOut header's fields, then the hashes.
    struct TraceOut {
        status: u32,
        steps_run: u32,
        stop: u8,
        flags: u8,
        fault: [u8; 7],
        reserved: [u8; 7],
        final_hash: [u8; 32],
        hashes: Vec<u64>,
    }

    const OUT: Loc = Loc {
        buffer: Buffer::Io,
        offset: 2048,
    };

    fn trace_out(h: &SimHost) -> TraceOut {
        let b = &h.io()[2048..];
        let word = |at: usize| u32::from_le_bytes(b[at..at + 4].try_into().unwrap());
        let steps_run = word(4);
        TraceOut {
            status: word(0),
            steps_run,
            stop: b[8],
            flags: b[9],
            fault: b[10..17].try_into().unwrap(),
            reserved: b[17..24].try_into().unwrap(),
            final_hash: b[24..56].try_into().unwrap(),
            hashes: (0..usize::try_from(steps_run).unwrap())
                .map(|n| u64::from_le_bytes(b[56 + 8 * n..64 + 8 * n].try_into().unwrap()))
                .collect(),
        }
    }

    fn pad(buttons: u8, x: u8) -> Vec<u8> {
        let mut bytes = vec![0; 16];
        bytes[0] = 1;
        bytes[2] = buttons;
        bytes[4] = x;
        bytes
    }

    fn join() -> sim::TapeEvent {
        sim::TapeEvent {
            seat: 0,
            kind: sim::JOIN,
            arg: 0,
        }
    }

    fn tape_of(h: &SimHost, pads: &[Vec<u8>]) -> sim::Tape {
        let mut tape = sim::Tape::new(h.game.as_ref().unwrap());
        tape.steps = pads
            .iter()
            .enumerate()
            .map(|(n, p)| sim::TapeStep {
                events: if n == 0 { vec![join()] } else { vec![] },
                pads: p.clone(),
            })
            .collect();
        tape
    }

    // The tape's bytes with the end fields of spec/abi-v1.md 11.1.
    fn ended(tape: &sim::Tape, final_hash: Option<[u8; 32]>, outcome: &[[u8; 8]]) -> Vec<u8> {
        let mut bytes = tape.encode();
        let mut end = Vec::new();
        let mut flags = bytes.pop().unwrap();
        if let Some(hash) = final_hash {
            flags |= 1;
            end.extend_from_slice(&hash);
        }
        if !outcome.is_empty() {
            flags |= 2;
            end.extend(outcome.iter().flatten());
        }
        bytes.push(flags);
        bytes.append(&mut end);
        bytes
    }

    fn run(h: &mut SimHost, tape: &[u8]) -> u32 {
        h.io_mut()[..tape.len()].copy_from_slice(tape);
        h.trace(IO, tape.len(), OUT)
    }

    #[test]
    fn traces_a_tape() {
        let pads = [pad(1, 9), pad(1, 9), pad(2, 200), pad(0, 0)];
        let mut h = loaded("skeleton", 3);
        let tape = tape_of(&h, &pads);
        let mut straight = h.game.clone().unwrap();
        straight.seat_event(0, sim::JOIN, 0).unwrap();
        let mut hashes = Vec::new();
        for p in &pads {
            straight.pads_mut().copy_from_slice(p);
            assert_eq!(straight.step(1).steps_run, 1);
            hashes.push(straight.hash64());
        }

        assert_eq!(run(&mut h, &tape.encode()), status::OK);
        let out = trace_out(&h);
        assert_eq!(
            (out.status, out.steps_run, out.stop, out.flags),
            (0, 4, 0, 0)
        );
        assert_eq!((out.fault, out.reserved), ([0; 7], [0; 7]));
        assert_eq!(out.final_hash, straight.hash256());
        assert_eq!(out.hashes, hashes);
        assert_eq!(h.hash64(), straight.hash64());
        assert_eq!(
            run(&mut h, &tape.encode()) & 0xFFFF,
            status::TRACE_NOT_FRESH
        );

        let mut stepped = loaded("skeleton", 3);
        stepped.step(1);
        assert_eq!(
            run(&mut stepped, &tape.encode()) & 0xFFFF,
            status::TRACE_NOT_FRESH
        );
        let mut queued = loaded("skeleton", 3);
        assert_eq!(queued.seat_event(0, 1, 0), status::OK);
        assert_eq!(
            run(&mut queued, &tape.encode()) & 0xFFFF,
            status::TRACE_NOT_FRESH
        );

        let checked = ended(&tape, Some(straight.hash256()), &[]);
        let mut h = loaded("skeleton", 3);
        assert_eq!(run(&mut h, &checked), status::OK);
        assert_eq!(trace_out(&h).flags & 1, 1);
        let checked = ended(&tape, Some([0; 32]), &[]);
        let mut h = loaded("skeleton", 3);
        assert_eq!(run(&mut h, &checked) & 0xFFFF, status::TAPE_FINAL_HASH);
        let out = trace_out(&h);
        assert_eq!(out.status & 0xFFFF, status::TAPE_FINAL_HASH);
        assert_eq!((out.steps_run, out.flags & 1), (4, 0));
        assert_eq!(out.hashes, hashes);
    }

    #[test]
    fn stops_a_trace_at_the_round_end_and_checks_the_outcome() {
        let mut h = loaded("skeleton-win", 3);
        let zeros: [Vec<u8>; 5] = std::array::from_fn(|_| vec![0; 16]);
        let tape = tape_of(&h, &zeros);
        assert_eq!(run(&mut h, &tape.encode()), status::OK);
        let out = trace_out(&h);
        assert_eq!((out.steps_run, out.stop), (1, 2));
        assert_eq!(out.hashes.len(), 1);
        let hash = out.hashes[0];
        let won = [1, 1, 0, 0, 0, 0, 0, 0];
        let mut h = loaded("skeleton-win", 3);
        assert_eq!(run(&mut h, &ended(&tape, None, &[won])), status::OK);
        let out = trace_out(&h);
        assert_eq!((out.status, out.flags), (0, 2));
        assert_eq!(out.hashes, [hash]);
        let both = ended(&tape, Some(out.final_hash), &[won]);
        let mut h = loaded("skeleton-win", 3);
        assert_eq!(run(&mut h, &both), status::OK);
        assert_eq!(trace_out(&h).flags, 3);
        let wrong = ended(&tape, None, &[[3, 0, 0, 0, 0, 0, 0, 0]]);
        let mut h = loaded("skeleton-win", 3);
        assert_eq!(run(&mut h, &wrong) & 0xFFFF, status::TAPE_OUTCOME);
        let out = trace_out(&h);
        assert_eq!(out.status & 0xFFFF, status::TAPE_OUTCOME);
        assert_eq!((out.steps_run, out.flags & 2), (1, 0));
        assert_eq!(out.hashes, [hash]);
    }

    #[test]
    fn rejects_a_tape_before_replaying_it() {
        let pads = [pad(1, 9), pad(2, 200)];
        let base = tape_of(&loaded("skeleton", 3), &pads);
        let bytes = base.encode();
        let rejected = |tape: &[u8]| {
            let mut h = loaded("skeleton", 3);
            let code = run(&mut h, tape) & 0xFFFF;
            assert_eq!(h.game.as_ref().unwrap().current_step(), 0);
            (code, h.report()[8..20].to_vec())
        };
        assert_eq!(rejected(&bytes[..3]).0, status::TAPE_TRUNCATED);
        assert_eq!(
            rejected(&bytes[..bytes.len() - 1]).0,
            status::TAPE_TRUNCATED
        );
        let mut bad = bytes.clone();
        bad[0] = b'X';
        assert_eq!(rejected(&bad).0, status::TAPE_BAD_MAGIC);
        bad = bytes.clone();
        bad[4] = 9;
        assert_eq!(rejected(&bad).0, status::TAPE_VERSION);
        bad = bytes.clone();
        bad[10] ^= 1;
        assert_eq!(rejected(&bad).0, status::TAPE_SIM_HASH);
        bad = bytes.clone();
        bad[42] ^= 1;
        let (code, detail) = rejected(&bad);
        assert_eq!(code, status::TAPE_HEADER);
        assert_eq!(detail, [42, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        let mut two = base.clone();
        two.seat_capacity = 2;
        for s in &mut two.steps {
            s.pads.extend_from_slice(&[0; 16]);
        }
        let two = two.encode();
        assert_eq!(two[50], 2);
        let (code, detail) = rejected(&two);
        assert_eq!(code, status::TAPE_HEADER);
        assert_eq!(detail, [50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        bad = bytes.clone();
        bad[6] = 2;
        let (code, detail) = rejected(&bad);
        assert_eq!(code, status::TAPE_NOT_CANONICAL);
        assert_eq!(detail[8..], [1, 0, 0, 0]);
        bad = bytes.clone();
        bad.push(0);
        assert_eq!(rejected(&bad).0, status::TAPE_TRAILING);
        bad = bytes.clone();
        bad[96..112].copy_from_slice(&pad(1, 9));
        let (code, detail) = rejected(&bad);
        assert_eq!(code, status::TAPE_NOT_CANONICAL);
        assert_eq!(detail, [0, 0, 0, 0, 1, 0, 0, 0, 6, 0, 0, 0]);

        let mut h = loaded("skeleton", 3);
        h.io_mut()[..bytes.len()].copy_from_slice(&bytes);
        assert_eq!(h.trace(IO, usize::MAX, OUT), status::BAD_POINTER);
        let tight = Loc {
            buffer: Buffer::Io,
            offset: h.io().len() - (56 + 8 * 2) + 1,
        };
        assert_eq!(h.trace(IO, bytes.len(), tight) & 0xFFFF, status::NO_ROOM);
        assert_eq!(h.game.as_ref().unwrap().current_step(), 0);
    }

    fn host_of(json: &str, seed: u64) -> SimHost {
        let bin = schema::to_binary(&schema::Recipe::from_json(json).unwrap()).unwrap();
        let mut h = SimHost::new();
        let len = u32::try_from(bin.len()).unwrap();
        assert_eq!(h.prepare(len, 4096, 0, 1), status::OK);
        h.io_mut()[..bin.len()].copy_from_slice(&bin);
        assert_eq!(h.load(0, bin.len(), 0, seed), status::OK);
        h
    }

    // The skeleton, or with `win` the skeleton that's won on its first step, with a second seat
    // on the same solo side.
    fn two_seats(win: bool, seed: u64) -> SimHost {
        let json = if win {
            include_str!("../../../harness/corpus/recipes/skeleton-win.json")
        } else {
            include_str!("../../../harness/corpus/recipes/skeleton.json")
        };
        let one = r#""seats": [{ "id": "p1", "hero": "box" }]"#;
        assert!(json.contains(one));
        let two = r#""seats": [{ "id": "p1", "hero": "box" }, { "id": "p2", "hero": "box" }]"#;
        let h = host_of(&json.replace(one, two), seed);
        assert_eq!(h.seat_capacity(), 2);
        h
    }

    fn event(seat: u32, kind: u32, arg: u32) -> sim::TapeEvent {
        sim::TapeEvent { seat, kind, arg }
    }

    fn detail(h: &SimHost) -> [u32; 3] {
        let r = &h.report()[8..20];
        std::array::from_fn(|n| u32::from_le_bytes(r[4 * n..4 * n + 4].try_into().unwrap()))
    }

    // spec/abi-v1.md 5.1: a Status's bits 16 to 31 name the seat for the codes whose detail is one.
    #[test]
    fn names_the_seat_in_a_trace_status() {
        let joins = vec![event(0, sim::JOIN, 0), event(1, sim::JOIN, 0)];
        let pads = [pad(1, 9), pad(2, 200)].concat();

        let mut h = two_seats(false, 3);
        let mut tape = sim::Tape::new(h.game.as_ref().unwrap());
        tape.steps = vec![
            sim::TapeStep {
                events: joins.clone(),
                pads: pads.clone(),
            },
            sim::TapeStep {
                events: vec![event(1, sim::CHOICE, (5 << 24) | (1 << 16))],
                pads: vec![],
            },
            sim::TapeStep {
                events: vec![],
                pads: vec![],
            },
        ];
        let code = run(&mut h, &tape.encode());
        assert_eq!(code, 0x0203 | (1 << 16));
        let out = trace_out(&h);
        assert_eq!((out.status, out.steps_run), (code, 1));

        let mut h = two_seats(false, 3);
        let mut left_first = sim::Tape::new(h.game.as_ref().unwrap());
        left_first.steps = vec![sim::TapeStep {
            events: vec![event(0, sim::JOIN, 0), event(1, sim::LEAVE, 0)],
            pads: pad(1, 9),
        }];
        assert_eq!(run(&mut h, &left_first.encode()), 0x0505 | (1 << 16));
        assert_eq!(detail(&h), [1, 0, 5]);
        assert_eq!(h.game.as_ref().unwrap().current_step(), 0);

        let mut h = two_seats(true, 3);
        let mut won = sim::Tape::new(h.game.as_ref().unwrap());
        won.steps = vec![sim::TapeStep {
            events: joins,
            pads,
        }];
        let first = [1, 1, 0, 0, 0, 0, 0, 0];
        let draw = [3, 0, 0, 0, 0, 0, 0, 0];
        assert_eq!(
            run(&mut h, &ended(&won, None, &[first, draw])),
            0x050A | (1 << 16)
        );
        assert_eq!(detail(&h)[0], 1);
        let out = trace_out(&h);
        assert_eq!(
            (out.status, out.steps_run, out.flags),
            (0x050A | (1 << 16), 1, 0)
        );
        let mut h = two_seats(true, 3);
        assert_eq!(run(&mut h, &ended(&won, None, &[draw, first])), 0x050A);
        assert_eq!(detail(&h)[0], 0);
    }

    // spec/abi-v1.md 11.6: fresh is step 0 with no seat event queued; a step call that runs no
    // step keeps the queue.
    #[test]
    fn keeps_a_queued_event_across_a_step_that_runs_none() {
        let tape = tape_of(&loaded("skeleton", 3), &[pad(1, 9), pad(2, 200)]).encode();
        let mut idle = loaded("skeleton", 3);
        assert_eq!(idle.step(0), 0);
        assert_eq!(run(&mut idle, &tape), status::OK);
        assert_eq!(trace_out(&idle).steps_run, 2);
        let mut waiting = loaded("skeleton", 3);
        assert_eq!(waiting.seat_event(0, sim::JOIN, 0), status::OK);
        assert_eq!(waiting.step(0), 0);
        assert_eq!(run(&mut waiting, &tape) & 0xFFFF, 0x0508);
    }

    // spec/abi-v1.md 5.4 and 11.6: the 1,025th rule firing in a step faults with FiringCap (2),
    // and the TraceOut names the fault.
    #[test]
    fn reports_a_fault_in_the_trace_out() {
        let json = include_str!("../../../harness/corpus/recipes/skeleton-win.json");
        let rules = "\"rules\": [";
        assert!(json.contains(rules));
        let rule = r#"{ "id": "rN", "rank": "aN", "when": { "event": "stat-changed", "stat": "time" },
            "do": [{ "id": "wN", "rank": "a0", "act": "win" }] },"#;
        let mut many = rules.to_owned();
        for n in 1000..2025 {
            many.push_str(&rule.replace('N', &n.to_string()));
        }
        let mut h = host_of(&json.replace(rules, &many), 3);
        let tape = tape_of(&h, &[vec![0; 16], vec![0; 16]]);
        assert_eq!(run(&mut h, &tape.encode()), status::OK);
        let out = trace_out(&h);
        assert_eq!((out.steps_run, out.stop), (0, 3));
        assert_eq!(out.fault[..2], 2u16.to_le_bytes());
        assert_eq!(out.hashes, [] as [u64; 0]);
    }
}
