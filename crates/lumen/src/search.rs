//! The review: the static pass, then one run per seed in slices of work units, then the claims.
//! Each unit is one step of one run, or the start of a run, so slicing never changes the result.

use crate::bot::BotKind;
use crate::effects::effects;
use crate::findings::{Finding, FindingKind};
use crate::goals::{Goal, goals};
use crate::planner::plan;
use crate::reach::reach;
use crate::sample::Run;
use crate::seats::check_seats;
use crate::verdict::{self, Claim, ClaimClass, Unknown};
use sim::{Game, Phase, Status, Tape};

/// One seat's bot (abi-v1.md 12.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SeatConfig {
    pub bot_profile: u16,
    pub flags: u16,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewConfig {
    pub flags: u8,
    pub work_units: u64,
    pub out_capacity: u32,
    pub pool_bytes: u32,
    pub seats: Vec<SeatConfig>,
    pub seeds: Vec<u64>,
}

/// Why a review didn't start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReviewError {
    /// The config is wrong at this byte offset.
    Config { offset: u32 },
    /// The config needs more than the review region holds.
    PoolTooSmall { needed: u32 },
}

const CONFIG_HEADER: usize = 72;

impl ReviewConfig {
    /// Reads a `WBCF` config for a game with `seats` seats.
    ///
    /// # Errors
    ///
    /// `Config` with the offset of the first bad field.
    pub fn parse(b: &[u8], seats: u8) -> Result<ReviewConfig, ReviewError> {
        let bad = |offset: u32| ReviewError::Config { offset };
        let header = b.get(..CONFIG_HEADER).ok_or(bad(0))?;
        if &header[..4] != b"WBCF" {
            return Err(bad(0));
        }
        let u16_at = |at: usize| u16::from_le_bytes([header[at], header[at + 1]]);
        let u32_at = |at: usize| {
            u32::from_le_bytes([header[at], header[at + 1], header[at + 2], header[at + 3]])
        };
        if u16_at(4) != 1 {
            return Err(bad(4));
        }
        if header[6] != seats || seats > 8 {
            return Err(bad(6));
        }
        if header[7] & !3 != 0 {
            return Err(bad(7));
        }
        let work_units = u64::from(u32_at(8)) | (u64::from(u32_at(12)) << 32);
        let seed_count = usize::from(u16_at(16));
        if seed_count == 0 {
            return Err(bad(16));
        }
        let seats_cfg = (0..usize::from(seats))
            .map(|n| SeatConfig {
                bot_profile: u16_at(40 + 4 * n),
                flags: u16_at(42 + 4 * n),
            })
            .collect();
        let seed_bytes = b
            .get(CONFIG_HEADER..CONFIG_HEADER + 8 * seed_count)
            .ok_or(bad(72))?;
        let seeds = seed_bytes
            .chunks(8)
            .map(|c| c.iter().rev().fold(0u64, |a, x| (a << 8) | u64::from(*x)))
            .collect();
        Ok(ReviewConfig {
            flags: header[7],
            work_units,
            out_capacity: u32_at(28),
            pool_bytes: u32_at(32),
            seats: seats_cfg,
            seeds,
        })
    }

    /// The review region bytes this config needs.
    #[must_use]
    pub fn needed(&self) -> u32 {
        self.out_capacity.saturating_add(self.pool_bytes)
    }
}

/// A finished review: its output bytes and its claims.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Review {
    pub claims: Vec<Claim>,
    pub findings: Vec<Finding>,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Poll {
    /// Still running, with progress in thousandths of the budget.
    Running {
        stage: u8,
        progress: u16,
    },
    Done(Review),
}

/// A review in progress over one loaded game.
#[derive(Debug, Clone, PartialEq)]
pub struct Reviewer {
    game: Game,
    config: ReviewConfig,
    goal: Option<Goal>,
    bots: Vec<BotKind>,
    limit: u32,
    findings: Vec<Finding>,
    next_seed: usize,
    run: Option<Run>,
    wins: u32,
    runs: u32,
    fault: Option<(u32, u16)>,
    win_tape: Option<Tape>,
    used: u64,
    out: Option<Review>,
}

/// The longest run when nothing predicts the goal: ten minutes of play.
const DEFAULT_LIMIT: u32 = 36_000;

impl Reviewer {
    /// Starts a review: the static pass runs here, within no budget.
    ///
    /// # Errors
    ///
    /// `Config` when the config doesn't match the game.
    pub fn begin(game: &Game, config: &ReviewConfig) -> Result<Reviewer, ReviewError> {
        if config.seats.len() != usize::from(game.seat_capacity()) {
            return Err(ReviewError::Config { offset: 6 });
        }
        let recipe = game.recipe();
        let graph = effects(recipe);
        let goal = goals(&graph).first().copied();
        let limit = goal
            .and_then(|g| plan(&reach(recipe, &graph, g)))
            .map_or(DEFAULT_LIMIT, |p| p.steps.saturating_add(60));
        let bots = config
            .seats
            .iter()
            .map(|s| {
                if s.flags & 2 != 0 {
                    BotKind::Kid
                } else {
                    BotKind::Idle
                }
            })
            .collect();
        let (_, mut findings) = check_seats(recipe);
        if goal.is_none() {
            findings.push(Finding {
                kind: FindingKind::NoWin,
                subject: 0,
            });
        }
        Ok(Reviewer {
            game: game.clone(),
            config: config.clone(),
            goal,
            bots,
            limit,
            findings,
            next_seed: 0,
            run: None,
            wins: 0,
            runs: 0,
            fault: None,
            win_tape: None,
            used: 0,
            out: None,
        })
    }

    /// Runs at most `units` work units.
    pub fn poll(&mut self, units: u32) -> Poll {
        let mut left = units;
        while self.out.is_none() && left > 0 {
            if self.goal.is_none()
                || self.next_seed >= self.config.seeds.len() && self.run.is_none()
            {
                self.finish(false);
                break;
            }
            if self.used >= self.config.work_units {
                self.finish(true);
                break;
            }
            left -= 1;
            self.used += 1;
            self.unit();
        }
        if self.out.is_none() && self.used >= self.config.work_units {
            self.finish(true);
        }
        match &self.out {
            Some(r) => Poll::Done(r.clone()),
            None => Poll::Running {
                stage: 4,
                progress: self.progress(),
            },
        }
    }

    fn progress(&self) -> u16 {
        let budget = self.config.work_units.max(1);
        u16::try_from((self.used.saturating_mul(1000) / budget).min(1000)).unwrap_or(1000)
    }

    fn unit(&mut self) {
        let Some(run) = &mut self.run else {
            let seed = self.config.seeds[self.next_seed];
            self.next_seed += 1;
            self.run = Run::start(&self.game, seed, &self.bots, self.limit);
            if self.run.is_none() {
                self.runs += 1;
                self.fault = Some((0, 1));
            }
            return;
        };
        run.advance();
        if run.finished {
            self.runs += 1;
            match (run.game.phase(), run.status()) {
                (_, Status::Won) => {
                    self.wins += 1;
                    if self.win_tape.is_none() {
                        self.win_tape = Some(run.tape.clone());
                    }
                }
                (Phase::Faulted, _) => {
                    let kind = run.game.fault().map_or(0, |f| f.kind as u16);
                    self.fault.get_or_insert((run.steps, kind));
                }
                _ => {}
            }
            self.run = None;
        }
    }

    fn finish(&mut self, out_of_budget: bool) {
        let unknown =
            out_of_budget && (self.run.is_some() || self.next_seed < self.config.seeds.len());
        let (class, reason) = match (self.goal, self.fault) {
            (None, _) => (ClaimClass::NoGoal, 0),
            (Some(_), Some(_)) => (ClaimClass::Fault, 0),
            (Some(_), None) if unknown => (ClaimClass::Unknown, Unknown::Budget as u16),
            (Some(_), None) if self.runs > 0 && self.wins == self.runs => (ClaimClass::Proved, 0),
            (Some(_), None) if self.wins > 0 => (ClaimClass::Sampled, 0),
            (Some(_), None) => (ClaimClass::Refuted, 0),
        };
        let mut findings = self.findings.clone();
        if class == ClaimClass::Proved && self.bots.iter().all(|b| *b == BotKind::Idle) {
            findings.push(Finding {
                kind: FindingKind::Trivial,
                subject: u32::from(self.goal.map_or(0, |g| g.rule)),
            });
        }
        let tapes: Vec<Tape> = self.win_tape.iter().cloned().collect();
        let claim = Claim {
            goal: self.goal.map_or(u16::MAX, |g| g.rule),
            class,
            reason,
            wins: self.wins,
            runs: self.runs,
            fault_step: self.fault.map_or(u32::MAX, |f| f.0),
            fault_kind: self.fault.map_or(0, |f| f.1),
            evidence: if tapes.is_empty() {
                u32::MAX
            } else {
                u32::try_from(1 + findings.len()).unwrap_or(u32::MAX)
            },
        };
        let capacity = usize::try_from(self.config.out_capacity).unwrap_or(usize::MAX);
        let bytes = verdict::encode(&[claim], &findings, &tapes, self.used, capacity);
        self.out = Some(Review {
            claims: vec![claim],
            findings,
            bytes,
        });
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use schema::BinaryRecipe;

    pub(crate) fn recipe_json(name: &str) -> &'static str {
        match name {
            "skeleton" => include_str!("../../../harness/corpus/recipes/skeleton.json"),
            _ => include_str!("../../../harness/corpus/recipes/skeleton-win.json"),
        }
    }

    pub(crate) fn binary(name: &str) -> BinaryRecipe {
        let recipe = schema::Recipe::from_json(recipe_json(name)).unwrap();
        BinaryRecipe::decode(&schema::to_binary(&recipe).unwrap()).unwrap()
    }

    pub(crate) fn game(name: &str, seed: u64) -> Game {
        let recipe = schema::Recipe::from_json(recipe_json(name)).unwrap();
        Game::load(&schema::to_binary(&recipe).unwrap(), seed).unwrap()
    }

    pub(crate) fn config_bytes(seeds: &[u64], units: u64) -> Vec<u8> {
        let mut b = vec![0u8; 72];
        b[..4].copy_from_slice(b"WBCF");
        b[4] = 1;
        b[6] = 1;
        b[8..16].copy_from_slice(&units.to_le_bytes());
        b[16..18].copy_from_slice(&u16::try_from(seeds.len()).unwrap().to_le_bytes());
        b[28..32].copy_from_slice(&4096u32.to_le_bytes());
        b[32..36].copy_from_slice(&65536u32.to_le_bytes());
        b[40] = 1;
        for s in seeds {
            b.extend_from_slice(&s.to_le_bytes());
        }
        b
    }

    fn review(name: &str, cfg: &[u8], slice: u32) -> Review {
        let g = game(name, 7);
        let config = ReviewConfig::parse(cfg, 1).unwrap();
        let mut r = Reviewer::begin(&g, &config).unwrap();
        loop {
            if let Poll::Done(out) = r.poll(slice) {
                return out;
            }
        }
    }

    #[test]
    fn proves_the_skeleton_win_the_same_in_any_slices() {
        let cfg = config_bytes(&[7], 1_000_000);
        let one = review("skeleton-win", &cfg, 1);
        assert_eq!(one.claims[0].class, ClaimClass::Proved);
        assert_eq!(one.findings[0].kind, FindingKind::Trivial);
        for slice in [7, 1000] {
            assert_eq!(review("skeleton-win", &cfg, slice).bytes, one.bytes);
        }
        assert_eq!(&one.bytes[..4], b"WBRV");
    }

    #[test]
    fn refutes_or_runs_out_of_budget_on_the_skeleton() {
        let refuted = review("skeleton", &config_bytes(&[1, 2], 1_000_000), 500);
        assert_eq!(refuted.claims[0].class, ClaimClass::NoGoal);
        let g = game("skeleton-win", 7);
        let mut cfg = ReviewConfig::parse(&config_bytes(&[1, 2], 3), 1).unwrap();
        let mut r = Reviewer::begin(&g, &cfg).unwrap();
        assert_eq!(
            r.poll(1),
            Poll::Running {
                stage: 4,
                progress: 333
            }
        );
        let Poll::Done(out) = r.poll(10) else {
            panic!("the budget is spent")
        };
        assert_eq!(out.claims[0].class, ClaimClass::Unknown);
        assert_eq!(r.poll(1), Poll::Done(out));
        cfg.seats[0].flags = 2;
        let mut kid = Reviewer::begin(&g, &cfg).unwrap();
        cfg.work_units = 100;
        let kid_out = loop {
            if let Poll::Done(o) = kid.poll(100) {
                break o;
            }
        };
        assert_eq!(kid_out.claims[0].class, ClaimClass::Unknown);
        cfg.seats.clear();
        assert_eq!(
            Reviewer::begin(&g, &cfg),
            Err(ReviewError::Config { offset: 6 })
        );
    }

    #[test]
    fn rejects_bad_configs() {
        let good = config_bytes(&[1], 10);
        let parsed = ReviewConfig::parse(&good, 1).unwrap();
        assert_eq!(parsed.seeds, [1]);
        assert_eq!(parsed.needed(), 4096 + 65536);
        let at = |offset: usize, v: u8| {
            let mut b = good.clone();
            b[offset] = v;
            ReviewConfig::parse(&b, 1)
        };
        assert_eq!(at(0, 0), Err(ReviewError::Config { offset: 0 }));
        assert_eq!(at(4, 2), Err(ReviewError::Config { offset: 4 }));
        assert_eq!(at(6, 2), Err(ReviewError::Config { offset: 6 }));
        assert_eq!(at(7, 4), Err(ReviewError::Config { offset: 7 }));
        assert_eq!(at(16, 0), Err(ReviewError::Config { offset: 16 }));
        assert_eq!(at(16, 2), Err(ReviewError::Config { offset: 72 }));
        assert_eq!(
            ReviewConfig::parse(&good[..10], 1),
            Err(ReviewError::Config { offset: 0 })
        );
    }
}
