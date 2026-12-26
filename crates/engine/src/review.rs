//! The `review.wasm` instance: `sim.wasm`'s exports plus a review run in slices (abi-v1.md 12),
//! with its output in the review region reserved at `prepare`.

use crate::sim::{Loc, SimHost, status};
use lumen::{Poll, ReviewConfig, ReviewError, Reviewer};

/// `ReviewStatus` states.
pub const IDLE: u32 = 0;
pub const RUNNING: u32 = 1;
pub const DONE: u32 = 2;
pub const FAILED: u32 = 3;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct ReviewHost {
    pub sim: SimHost,
    region: Vec<u8>,
    reviewer: Option<Reviewer>,
    state: u32,
    stage: u32,
    progress: u32,
}

impl ReviewHost {
    #[must_use]
    pub fn new() -> ReviewHost {
        ReviewHost::default()
    }

    /// `load`, which also creates the review region.
    pub fn load(&mut self, bin: usize, len: usize, pack_len: usize, seed: u64) -> u32 {
        let code = self.sim.load(bin, len, pack_len, seed);
        if code == status::OK {
            self.region = vec![0; usize::try_from(self.sim.review_bytes).unwrap_or(0)];
        }
        code
    }

    /// The region table (abi-v1.md 3.2) for the instance as it stands.
    #[must_use]
    pub fn region_table(&self, report: usize) -> Vec<u8> {
        let mut out = vec![0u8; 32];
        out[..4].copy_from_slice(&1u32.to_le_bytes());
        out[8..24].copy_from_slice(&sim::BUILD_ID);
        let mut entries: Vec<(u16, u16, usize, usize)> = vec![(3, 0, report, 64)];
        let io = self.sim.io();
        if !io.is_empty() {
            entries.push((1, 1, io.as_ptr().addr(), io.len()));
        }
        let frame = self.sim.frame();
        if !frame.is_empty() {
            entries.push((4, 0, frame.as_ptr().addr(), frame.len()));
        }
        let snapshot = self.sim.snapshot_window();
        if !snapshot.is_empty() {
            entries.push((6, 1, snapshot.as_ptr().addr(), snapshot.len()));
        }
        let review = self.region();
        if !review.is_empty() {
            entries.push((7, 0, review.as_ptr().addr(), review.len()));
        }
        out[6..8].copy_from_slice(&u16::try_from(entries.len()).unwrap_or(0).to_le_bytes());
        for (id, flags, ptr, len) in entries {
            out.extend_from_slice(&id.to_le_bytes());
            out.extend_from_slice(&flags.to_le_bytes());
            out.extend_from_slice(&u32::try_from(ptr).unwrap_or(0).to_le_bytes());
            out.extend_from_slice(&u32::try_from(len).unwrap_or(0).to_le_bytes());
        }
        out
    }

    #[must_use]
    pub fn region(&self) -> &[u8] {
        &self.region
    }

    fn code(&mut self, code: u32) -> u32 {
        self.sim.report[0] = self.sim.state;
        self.sim.report[4..8].copy_from_slice(&code.to_le_bytes());
        code
    }

    /// `review_begin`: reads the config in `io` at `cfg`.
    pub fn begin(&mut self, cfg: Loc) -> u32 {
        if self.state == RUNNING {
            return self.code(status::REVIEW_BUSY);
        }
        let Some(game) = self.sim.game.clone() else {
            return self.code(status::NOT_LOADED);
        };
        let bytes = self.sim.io().get(cfg.offset..).unwrap_or(&[]).to_vec();
        let config = match ReviewConfig::parse(&bytes, game.seat_capacity()) {
            Ok(c) => c,
            Err(ReviewError::Config { offset } | ReviewError::PoolTooSmall { needed: offset }) => {
                self.state = FAILED;
                return self.code(status::REVIEW_CONFIG | (offset << 16));
            }
        };
        if usize::try_from(config.needed()).unwrap_or(usize::MAX) > self.region.len() {
            self.state = FAILED;
            return self.code(status::REVIEW_POOL_TOO_SMALL);
        }
        let Ok(r) = Reviewer::begin(&game, &config) else {
            self.state = FAILED;
            return self.code(status::REVIEW_CONFIG);
        };
        self.reviewer = Some(r);
        self.state = RUNNING;
        self.stage = 1;
        self.progress = 0;
        self.code(status::OK)
    }

    /// `review_poll`: the packed `ReviewStatus`.
    pub fn poll(&mut self, units: u32) -> u32 {
        let Some(r) = &mut self.reviewer else {
            self.code(status::REVIEW_NOT_STARTED);
            return self.state;
        };
        if self.state == RUNNING {
            match r.poll(units) {
                Poll::Running { stage, progress } => {
                    self.stage = u32::from(stage);
                    self.progress = u32::from(progress);
                }
                Poll::Done(review) => {
                    let n = review.bytes.len().min(self.region.len());
                    self.region[..n].copy_from_slice(&review.bytes[..n]);
                    self.state = DONE;
                    self.progress = 1000;
                }
            }
        }
        self.code(status::OK);
        self.state | (self.stage << 8) | (self.progress << 16)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::Buffer;
    use crate::sim::tests::binary;

    fn host(name: &str) -> ReviewHost {
        let bin = binary(name);
        let mut h = ReviewHost::new();
        h.sim
            .prepare(u32::try_from(bin.len()).unwrap(), 4096, 70_000, 0);
        h.sim.io_mut()[..bin.len()].copy_from_slice(&bin);
        assert_eq!(h.load(0, bin.len(), 0, 7), status::OK);
        h
    }

    fn config(units: u64) -> Vec<u8> {
        let mut b = vec![0u8; 80];
        b[..4].copy_from_slice(b"WBCF");
        b[4] = 1;
        b[6] = 1;
        b[8..16].copy_from_slice(&units.to_le_bytes());
        b[16] = 1;
        b[28..32].copy_from_slice(&4096u32.to_le_bytes());
        b[32..36].copy_from_slice(&65_536u32.to_le_bytes());
        b[42] = 1;
        b[72] = 7;
        b
    }

    const IO: Loc = Loc {
        buffer: Buffer::Io,
        offset: 0,
    };

    #[test]
    fn proves_the_skeleton_win() {
        let mut h = host("skeleton-win");
        assert_eq!(h.poll(1), IDLE);
        let cfg = config(1_000_000);
        h.sim.io_mut()[..cfg.len()].copy_from_slice(&cfg);
        assert_eq!(h.begin(IO), status::OK);
        assert_eq!(h.begin(IO), status::REVIEW_BUSY);
        let mut state = RUNNING;
        while state & 0xFF == RUNNING {
            state = h.poll(1);
        }
        assert_eq!(state & 0xFF, DONE);
        assert_eq!(&h.region()[..4], b"WBRV");
        assert_eq!(h.region()[32 + 11], 1);
        assert_eq!(h.poll(5) & 0xFF, DONE);
    }

    #[test]
    fn lists_regions() {
        let mut h = ReviewHost::new();
        assert_eq!(h.region_table(0)[6], 1);
        let bin = binary("skeleton");
        h.sim.prepare(u32::try_from(bin.len()).unwrap(), 0, 64, 1);
        assert_eq!(h.region_table(0)[6], 2);
        h.sim.io_mut()[..bin.len()].copy_from_slice(&bin);
        h.load(0, bin.len(), 0, 1);
        assert_eq!(h.region_table(0)[6], 5);
    }

    #[test]
    fn refuses_bad_configs() {
        let mut h = host("skeleton-win");
        assert_eq!(h.begin(IO) & 0xFFFF, status::REVIEW_CONFIG);
        let mut big = config(10);
        big[32..36].copy_from_slice(&1_000_000u32.to_le_bytes());
        h.sim.io_mut()[..big.len()].copy_from_slice(&big);
        assert_eq!(h.begin(IO), status::REVIEW_POOL_TOO_SMALL);
        let mut fresh = ReviewHost::new();
        assert_eq!(fresh.begin(IO), status::NOT_LOADED);
    }
}
