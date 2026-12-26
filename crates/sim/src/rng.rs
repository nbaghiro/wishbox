//! Counter-based random streams (A2): each draw is a pure function of the seed, the stream and
//! its counter, so a snapshot only needs the counters.

/// The random streams: one fixed stream per purpose tag, compiled at load.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rng {
    seed: u64,
    counters: Vec<u32>,
}

pub(crate) fn mix(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

impl Rng {
    #[must_use]
    pub fn new(seed: u64, streams: usize) -> Rng {
        Rng {
            seed,
            counters: vec![0; streams],
        }
    }

    /// The next draw of a stream, or `None` for a stream that doesn't exist or is spent.
    pub fn draw(&mut self, stream: usize) -> Option<u64> {
        let counter = self.counters.get_mut(stream)?;
        let n = *counter;
        *counter = n.checked_add(1)?;
        let key = mix(self.seed ^ mix(u64::try_from(stream).ok()?.wrapping_add(1)));
        Some(mix(key.wrapping_add(u64::from(n))))
    }

    #[must_use]
    pub fn counters(&self) -> &[u32] {
        &self.counters
    }

    pub(crate) fn set_counters(&mut self, counters: Vec<u32>) {
        self.counters = counters;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
