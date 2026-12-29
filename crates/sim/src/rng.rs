//! Counter-based random streams (A2): each draw is a pure function of the seed, the stream's
//! key and its counter, so a snapshot only needs the counters. Keys come from ranks, never ids,
//! so a remix or a spawn at another time leaves every unrelated stream unchanged.

use crate::state_hash::xxh3_64;

const GAMMA: u64 = 0x9E37_79B9_7F4A_7C15;

/// The random streams: one fixed stream per key, in stream-table order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rng {
    seed: u64,
    keys: Vec<u64>,
    counters: Vec<u32>,
}

pub(crate) fn mix(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// The reference `SplitMix64` output for state `x`.
#[must_use]
pub fn splitmix64(x: u64) -> u64 {
    mix(x.wrapping_add(GAMMA))
}

/// A2's draw: `splitmix64(splitmix64(splitmix64(seed) ^ stream_key) ^ counter)`.
#[must_use]
pub fn draw_at(seed: u64, stream_key: u64, counter: u32) -> u64 {
    splitmix64(splitmix64(splitmix64(seed) ^ stream_key) ^ u64::from(counter))
}

/// What spawned an instance whose streams are keyed by its spawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Spawner,
    Schedule,
}

/// The element that owns a stream: a purpose tag with the ranks that key it, never ids.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Owner<'a> {
    /// A rule's `chance`.
    Rule {
        rank: &'a str,
    },
    Schedule {
        rank: &'a str,
    },
    /// A spawned instance: its spawner's or schedule's rank and its spawn ordinal.
    Spawn {
        source: Source,
        rank: &'a str,
        ordinal: u32,
    },
    /// A States block's transition.
    Transition {
        block: &'a str,
        transition: &'a str,
    },
    /// A module entry's declared stream.
    Module {
        entry: &'a str,
        stream: &'a str,
    },
}

/// The stream key of an owner. The tag comes first and every rank is length-prefixed, so two
/// different tuples never hash the same bytes.
#[must_use]
pub fn stream_key(owner: Owner) -> u64 {
    fn text(bytes: &mut Vec<u8>, s: &str) {
        bytes.extend_from_slice(&u32::try_from(s.len()).unwrap_or(u32::MAX).to_le_bytes());
        bytes.extend_from_slice(s.as_bytes());
    }
    let mut bytes = Vec::new();
    match owner {
        Owner::Rule { rank } => {
            bytes.push(1);
            text(&mut bytes, rank);
        }
        Owner::Schedule { rank } => {
            bytes.push(2);
            text(&mut bytes, rank);
        }
        Owner::Spawn {
            source,
            rank,
            ordinal,
        } => {
            bytes.push(match source {
                Source::Spawner => 3,
                Source::Schedule => 4,
            });
            text(&mut bytes, rank);
            bytes.extend_from_slice(&ordinal.to_le_bytes());
        }
        Owner::Transition { block, transition } => {
            bytes.push(5);
            text(&mut bytes, block);
            text(&mut bytes, transition);
        }
        Owner::Module { entry, stream } => {
            bytes.push(6);
            text(&mut bytes, entry);
            text(&mut bytes, stream);
        }
    }
    xxh3_64(&bytes)
}

impl Rng {
    /// `streams` fixed streams keyed by their index.
    #[must_use]
    pub fn new(seed: u64, streams: usize) -> Rng {
        let keys = (0..streams)
            .map(|s| u64::try_from(s).unwrap_or(u64::MAX))
            .collect();
        Rng::keyed(seed, keys)
    }

    /// A stream table with one fixed stream per key, in stream-table order.
    #[must_use]
    pub fn keyed(seed: u64, keys: Vec<u64>) -> Rng {
        Rng {
            seed,
            counters: vec![0; keys.len()],
            keys,
        }
    }

    /// The next draw of a stream, or `None` for a stream that doesn't exist or is spent.
    pub fn draw(&mut self, stream: usize) -> Option<u64> {
        let key = *self.keys.get(stream)?;
        let counter = self.counters.get_mut(stream)?;
        let n = *counter;
        *counter = n.checked_add(1)?;
        Some(draw_at(self.seed, key, n))
    }

    #[must_use]
    pub fn counters(&self) -> &[u32] {
        &self.counters
    }

    pub(crate) fn set_counters(&mut self, counters: Vec<u32>) {
        self.counters = counters;
    }
}

// The A2 tests (build-plan.md 2.1 A2, rules.md 3.2, things-and-players.md 7.1).
#[cfg(test)]
mod tests {
    use super::*;

    const GAMMA: u64 = 0x9E37_79B9_7F4A_7C15;

    fn rule(rank: &str) -> u64 {
        stream_key(Owner::Rule { rank })
    }

    /// `n` ranks in order, allocated the way the schema allocates them.
    fn ranks(n: usize) -> Vec<String> {
        let mut out: Vec<String> = Vec::with_capacity(n);
        for _ in 0..n {
            let next = schema::rank_between(out.last().map(String::as_str), None);
            out.push(next);
        }
        out
    }

    fn unit(draw: u64) -> f64 {
        f64::from(u32::try_from(draw >> 32).unwrap()) / 4_294_967_296.0
    }

    fn correlation(pairs: &[(f64, f64)]) -> f64 {
        let n = f64::from(u32::try_from(pairs.len()).unwrap());
        let (mut sx, mut sy, mut sxx, mut syy, mut sxy) = (0.0, 0.0, 0.0, 0.0, 0.0);
        for &(x, y) in pairs {
            sx += x;
            sy += y;
            sxx += x * x;
            syy += y * y;
            sxy += x * y;
        }
        let cov = sxy / n - (sx / n) * (sy / n);
        let vx = sxx / n - (sx / n) * (sx / n);
        let vy = syy / n - (sy / n) * (sy / n);
        cov / (vx * vy).sqrt()
    }

    fn sequence(rng: &mut Rng, stream: usize, n: usize) -> Vec<u64> {
        (0..n).map(|_| rng.draw(stream).unwrap()).collect()
    }

    #[test]
    fn draws_the_same_values_from_the_same_counters() {
        let mut a = Rng::new(7, 2);
        let mut b = Rng::new(7, 2);
        let first = a.draw(0);
        assert_eq!(first, b.draw(0));
        assert_ne!(a.draw(0), first);
        assert_ne!(a.draw(1), Rng::new(8, 2).draw(1));
        assert_eq!(a.draw(2), None);
        assert_eq!(a.counters(), [2, 1]);
        let mut c = Rng::new(7, 1);
        c.set_counters(vec![u32::MAX]);
        assert_eq!(c.draw(0), None);
    }

    #[test]
    fn splitmix64_matches_the_reference_outputs() {
        assert_eq!(splitmix64(0), 0xE220_A839_7B1D_CDAF);
        assert_eq!(splitmix64(GAMMA), 0x6E78_9E6A_A1B9_65F4);
        assert_eq!(splitmix64(GAMMA.wrapping_mul(2)), 0x06C4_5D18_8009_454F);
        assert_eq!(splitmix64(1), 0x910A_2DEC_8902_5CC1);
        assert_eq!(splitmix64(u64::MAX), 0xE4D9_7177_1B65_2C20);
        assert_eq!(splitmix64(0x0123_4567_89AB_CDEF), 0x157A_3807_A48F_AA9D);
    }

    #[test]
    fn a_draw_is_three_nested_splitmix64_calls_over_seed_key_and_counter() {
        for (seed, key, counter, expected) in [
            (0, 0, 0, 0x2382_75BC_38FC_BE91),
            (0, 0, 1, 0x2F32_A784_96C6_7C60),
            (1, 0, 0, 0xB18A_02F4_6D8D_86C3),
            (0, 1, 0, 0x44E5_B981_00C6_7FB0),
            (7, 0xDEAD_BEEF, 3, 0xF8C2_AA43_3E15_33AA),
            (u64::MAX, u64::MAX, u32::MAX, 0x21F4_668C_29F8_9BED),
            (12_345, 0x0123_4567_89AB_CDEF, 1000, 0x615F_6693_D703_5F0D),
        ] {
            assert_eq!(
                draw_at(seed, key, counter),
                expected,
                "{seed} {key} {counter}"
            );
            let nested = splitmix64(splitmix64(splitmix64(seed) ^ key) ^ u64::from(counter));
            assert_eq!(draw_at(seed, key, counter), nested);
        }
    }

    #[test]
    fn a_keyed_stream_draws_its_counters_in_order_and_stops_when_spent() {
        let keys = vec![rule("i"), rule("r")];
        let mut rng = Rng::keyed(42, keys.clone());
        for n in 0..5 {
            assert_eq!(rng.draw(1), Some(draw_at(42, keys[1], n)));
        }
        assert_eq!(rng.draw(0), Some(draw_at(42, keys[0], 0)));
        assert_eq!(rng.counters(), [1, 5]);
        assert_eq!(rng.draw(2), None);
        assert_eq!(rng.counters(), [1, 5]);
        rng.set_counters(vec![u32::MAX - 1, 0]);
        assert_eq!(rng.draw(0), Some(draw_at(42, keys[0], u32::MAX - 1)));
        assert_eq!(rng.draw(0), None);
        assert_eq!(rng.counters(), [u32::MAX, 0]);
        let mut plain = Rng::new(42, 2);
        assert!(plain.draw(1).is_some());
        assert_eq!(plain.draw(2), None);
        assert_eq!(plain.counters(), [0, 1]);
    }

    #[test]
    fn restored_counters_continue_the_same_draws() {
        let keys = vec![rule("a"), rule("b"), rule("c")];
        let mut straight = Rng::keyed(9, keys.clone());
        for s in [0, 1, 1, 2, 0] {
            straight.draw(s);
        }
        let mut restored = Rng::keyed(9, keys);
        restored.set_counters(straight.counters().to_vec());
        assert_eq!(
            sequence(&mut restored, 1, 20),
            sequence(&mut straight, 1, 20)
        );
    }

    #[test]
    fn each_purpose_and_rank_tuple_has_its_own_key() {
        let s = Source::Spawner;
        let t = Source::Schedule;
        let owners = [
            Owner::Rule { rank: "x" },
            Owner::Schedule { rank: "x" },
            Owner::Spawn {
                source: s,
                rank: "x",
                ordinal: 0,
            },
            Owner::Spawn {
                source: t,
                rank: "x",
                ordinal: 0,
            },
            Owner::Spawn {
                source: s,
                rank: "x",
                ordinal: 1,
            },
            Owner::Transition {
                block: "x",
                transition: "x",
            },
            Owner::Transition {
                block: "1",
                transition: "23",
            },
            Owner::Transition {
                block: "12",
                transition: "3",
            },
            Owner::Transition {
                block: "3",
                transition: "12",
            },
            Owner::Module {
                entry: "x",
                stream: "x",
            },
            Owner::Module {
                entry: "a",
                stream: "bc",
            },
            Owner::Module {
                entry: "ab",
                stream: "c",
            },
            Owner::Module {
                entry: "a",
                stream: "wander",
            },
            Owner::Module {
                entry: "a",
                stream: "blink",
            },
            Owner::Rule { rank: "xx" },
            Owner::Rule { rank: "x0" },
        ];
        let mut keys: Vec<u64> = owners.iter().map(|o| stream_key(*o)).collect();
        assert_eq!(keys[0], stream_key(Owner::Rule { rank: "x" }));
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), owners.len());
    }

    #[test]
    fn keys_never_collide_over_many_owners() {
        let ranks = ranks(20_000);
        let mut keys = Vec::new();
        for (i, r) in ranks.iter().enumerate() {
            keys.push(rule(r));
            keys.push(stream_key(Owner::Schedule { rank: r }));
            keys.push(stream_key(Owner::Module {
                entry: r,
                stream: "move",
            }));
            let ordinal = u32::try_from(i).unwrap();
            for source in [Source::Spawner, Source::Schedule] {
                keys.push(stream_key(Owner::Spawn {
                    source,
                    rank: "k",
                    ordinal,
                }));
            }
            let block = &ranks[i % 7];
            keys.push(stream_key(Owner::Transition {
                block,
                transition: r,
            }));
        }
        let n = keys.len();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), n);
    }

    #[test]
    fn no_two_of_ten_million_seed_key_counter_tuples_draw_the_same_value() {
        let ranks = ranks(1000);
        let keys: Vec<u64> = ranks.iter().map(|r| rule(r)).collect();
        let mut draws = Vec::with_capacity(10_000_000);
        for seed in 0..100u64 {
            for &key in &keys {
                for counter in 0..100 {
                    draws.push(draw_at(seed, key, counter));
                }
            }
        }
        assert_eq!(draws.len(), 10_000_000);
        draws.sort_unstable();
        draws.dedup();
        assert_eq!(draws.len(), 10_000_000);
    }

    #[test]
    fn the_first_64_draws_of_seeds_0_to_1000_are_uncorrelated() {
        let key = rule("i");
        let first: Vec<Vec<u64>> = (0..=1000u64)
            .map(|seed| (0..64).map(|c| draw_at(seed, key, c)).collect())
            .collect();
        let mut adjacent_seeds = Vec::new();
        let mut adjacent_counters = Vec::new();
        let mut flipped = 0u64;
        for pair in first.windows(2) {
            for (a, b) in pair[0].iter().zip(&pair[1]) {
                adjacent_seeds.push((unit(*a), unit(*b)));
                flipped += u64::from((a ^ b).count_ones());
            }
            for c in pair[0].windows(2) {
                adjacent_counters.push((unit(c[0]), unit(c[1])));
            }
        }
        assert!(correlation(&adjacent_seeds).abs() < 0.02);
        assert!(correlation(&adjacent_counters).abs() < 0.02);
        let pairs = f64::from(u32::try_from(adjacent_seeds.len()).unwrap());
        let mean_flips = f64::from(u32::try_from(flipped).unwrap()) / pairs;
        assert!((mean_flips - 32.0).abs() < 0.2, "{mean_flips}");
        let mut openers: Vec<u64> = first.iter().map(|d| d[0]).collect();
        openers.sort_unstable();
        openers.dedup();
        assert_eq!(openers.len(), 1001);
    }

    #[test]
    fn neighbouring_ranks_draw_uncorrelated_streams() {
        let ranks = ranks(1000);
        let mut pairs = Vec::new();
        for r in ranks.windows(2) {
            let (a, b) = (rule(&r[0]), rule(&r[1]));
            for c in 0..64 {
                pairs.push((unit(draw_at(3, a, c)), unit(draw_at(3, b, c))));
            }
        }
        assert!(correlation(&pairs).abs() < 0.02);
    }

    #[test]
    fn adding_or_removing_an_unrelated_spawner_leaves_every_other_draw_unchanged() {
        let chance = rule("i");
        let wander = stream_key(Owner::Module {
            entry: "r",
            stream: "wander",
        });
        let fork = stream_key(Owner::Transition {
            block: "c",
            transition: "f",
        });
        let added = stream_key(Owner::Spawn {
            source: Source::Spawner,
            rank: "j",
            ordinal: 0,
        });
        let mut base = Rng::keyed(77, vec![chance, wander, fork]);
        let mut remixed = Rng::keyed(77, vec![chance, added, wander, fork]);
        let mut removed = Rng::keyed(77, vec![wander, fork]);
        for _ in 0..30 {
            remixed.draw(1);
        }
        assert_eq!(sequence(&mut base, 0, 50), sequence(&mut remixed, 0, 50));
        assert_eq!(sequence(&mut base, 1, 50), sequence(&mut remixed, 2, 50));
        assert_eq!(sequence(&mut base, 2, 50), sequence(&mut remixed, 3, 50));
        let mut base = Rng::keyed(77, vec![chance, wander, fork]);
        assert_eq!(sequence(&mut base, 1, 50), sequence(&mut removed, 0, 50));
        assert_eq!(sequence(&mut base, 2, 50), sequence(&mut removed, 1, 50));
    }

    #[test]
    fn a_spawn_draws_the_same_values_whenever_it_happens() {
        let chance = rule("i");
        let spawns: Vec<u64> = (0..3)
            .map(|ordinal| {
                stream_key(Owner::Spawn {
                    source: Source::Schedule,
                    rank: "s",
                    ordinal,
                })
            })
            .collect();
        let mut early = Rng::keyed(5, vec![chance]);
        let mut late = Rng::keyed(5, vec![chance]);
        let mut early_draws = Vec::new();
        let mut late_draws = Vec::new();
        for (ordinal, key) in spawns.iter().enumerate() {
            for _ in 0..(10 + ordinal) {
                early.draw(0);
            }
            let mut spawned = Rng::keyed(5, vec![*key]);
            early_draws.push(sequence(&mut spawned, 0, 8));
        }
        for _ in 0..400 {
            late.draw(0);
        }
        for key in spawns.iter().rev() {
            let mut spawned = Rng::keyed(5, vec![*key]);
            late_draws.insert(0, sequence(&mut spawned, 0, 8));
        }
        assert_eq!(early_draws, late_draws);
        assert_ne!(early_draws[0], early_draws[1]);
    }

    #[test]
    fn moving_an_element_changes_its_draws_and_the_seed_changes_every_stream() {
        let ranks = ranks(2);
        assert_ne!(
            draw_at(1, rule(&ranks[0]), 0),
            draw_at(1, rule(&ranks[1]), 0)
        );
        assert_ne!(draw_at(1, rule("i"), 0), draw_at(2, rule("i"), 0));
        let wander = |entry| {
            stream_key(Owner::Module {
                entry,
                stream: "wander",
            })
        };
        assert_ne!(wander("a"), wander("b"));
    }
}
