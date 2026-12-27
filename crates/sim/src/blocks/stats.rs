//! Stats at run time: a row per owner, the per-second change in the Clocks phase, and the
//! `stat-zero`, `stat-max` and `stat-changed` events it raises (rules.md 4.1).

use crate::math::{Finite, S32, Site, clamp};
use schema::{BinaryStat, EventKind, OwnerKind};

/// The owner index of a game-owned row.
pub const GAME: u32 = u32::MAX;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct StatRow {
    pub stat: u16,
    pub owner_kind: OwnerKind,
    pub owner: u32,
    pub value: S32,
}

/// An event a phase raised, for the Rules phase's first wave.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Raised {
    pub event: EventKind,
    pub stat: u16,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Stats {
    pub defs: Vec<BinaryStat>,
    pub rows: Vec<StatRow>,
}

impl Stats {
    /// One row per owner: the game, or each seat for a player stat. Instance stats get rows as
    /// instances spawn, which this build doesn't do yet.
    pub(crate) fn new(defs: &[BinaryStat], seats: u8) -> Stats {
        let mut rows = Vec::new();
        for (n, def) in defs.iter().enumerate() {
            let stat = u16::try_from(n).unwrap_or(u16::MAX);
            let owners: Vec<u32> = match def.owner {
                OwnerKind::Game => vec![GAME],
                OwnerKind::Player => (0..u32::from(seats)).collect(),
                OwnerKind::Team | OwnerKind::Instance => Vec::new(),
            };
            for owner in owners {
                rows.push(StatRow {
                    stat,
                    owner_kind: def.owner,
                    owner,
                    value: S32::from_bits(def.start),
                });
            }
        }
        Stats {
            defs: defs.to_vec(),
            rows,
        }
    }

    /// The Clocks and stats phase: each row with a per-step change moves within its bounds.
    pub(crate) fn tick(&mut self, finite: &mut Finite) -> Vec<Raised> {
        let mut raised = Vec::new();
        for n in 0..self.rows.len() {
            let row = self.rows[n];
            let Some(def) = self.defs.get(usize::from(row.stat)) else {
                continue;
            };
            if def.per_step == 0 {
                continue;
            }
            let next = row.value.load() + S32::from_bits(def.per_step).load();
            self.set(n, next, finite);
            self.crossings(n, row.value, &mut raised);
        }
        raised
    }

    /// Sets row `n` within its stat's bounds.
    pub(crate) fn set(&mut self, n: usize, value: f64, finite: &mut Finite) {
        let Some(row) = self.rows.get_mut(n) else {
            return;
        };
        let Some(def) = self.defs.get(usize::from(row.stat)) else {
            return;
        };
        let (min, max) = (
            S32::from_bits(def.min).load(),
            S32::from_bits(def.max).load(),
        );
        let site = Site {
            section: 8,
            index: u32::try_from(n).unwrap_or(u32::MAX),
        };
        row.value = S32::store(clamp(value, min, max), site, finite);
    }

    /// The events row `n` raises for having moved from `was`: `stat-changed` when it differs,
    /// then `stat-zero` or `stat-max` when it crossed onto that bound.
    pub(crate) fn crossings(&self, n: usize, was: S32, raised: &mut Vec<Raised>) {
        let Some(row) = self.rows.get(n) else {
            return;
        };
        let Some(def) = self.defs.get(usize::from(row.stat)) else {
            return;
        };
        if row.value == was {
            return;
        }
        let (old, now) = (was.load(), row.value.load());
        let max = S32::from_bits(def.max).load();
        let stat = row.stat;
        raised.push(Raised {
            event: EventKind::StatChanged,
            stat,
        });
        if now <= 0.0 && old > 0.0 {
            raised.push(Raised {
                event: EventKind::StatZero,
                stat,
            });
        }
        if now >= max && old < max {
            raised.push(Raised {
                event: EventKind::StatMax,
                stat,
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn def(owner: OwnerKind, start: f64, per: f64, max: f64) -> BinaryStat {
        BinaryStat {
            owner,
            start: schema::f32_bits(start),
            min: schema::f32_bits(0.0),
            max: schema::f32_bits(max),
            per_step: schema::f32_bits(per),
        }
    }

    #[test]
    fn runs_stats_down_and_up_with_their_events() {
        let mut stats = Stats::new(
            &[
                def(OwnerKind::Game, 2.0, -1.0, 10.0),
                def(OwnerKind::Player, 0.0, 1.0, 1.0),
                def(OwnerKind::Instance, 0.0, 1.0, 1.0),
                def(OwnerKind::Game, 5.0, 0.0, 10.0),
            ],
            2,
        );
        assert_eq!(stats.rows.len(), 4);
        let mut finite = Finite::default();
        let first = stats.tick(&mut finite);
        assert!(first.contains(&Raised {
            event: EventKind::StatMax,
            stat: 1
        }));
        let second = stats.tick(&mut finite);
        assert_eq!(
            second,
            [
                Raised {
                    event: EventKind::StatChanged,
                    stat: 0
                },
                Raised {
                    event: EventKind::StatZero,
                    stat: 0
                }
            ]
        );
        assert_eq!(stats.tick(&mut finite), []);
        stats.rows[0].stat = 99;
        assert_eq!(stats.tick(&mut finite), []);
    }
}
