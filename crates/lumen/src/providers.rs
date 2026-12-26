//! Fact providers, recognised by pattern: each predicts when an event first fires. A set of
//! them is dispatched by a `match` on [`ProviderId`] with no wildcard arm.

use schema::{BinaryRecipe, EventKind};
use sim::S32;

/// What every provider does: the first step an event on a stat fires, if it can tell.
pub trait FactProvider {
    fn first_step(&self, recipe: &BinaryRecipe, event: EventKind, stat: u16) -> Option<u32>;
}

/// A stat that moves by a fixed amount each step.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct StatClock;

impl FactProvider for StatClock {
    fn first_step(&self, recipe: &BinaryRecipe, event: EventKind, stat: u16) -> Option<u32> {
        let def = recipe.stats.get(usize::from(stat))?;
        let per = S32::from_bits(def.per_step).load();
        if def.per_step == 0 {
            return None;
        }
        let begin = S32::from_bits(def.start).load();
        let steps = match event {
            EventKind::StatChanged => 1.0,
            EventKind::StatZero if per < 0.0 && begin > 0.0 => begin / -per,
            EventKind::StatMax if per > 0.0 => (S32::from_bits(def.max).load() - begin) / per,
            _ => return None,
        };
        whole(steps)
    }
}

fn whole(steps: f64) -> Option<u32> {
    let mut n = 0u32;
    while f64::from(n) < steps {
        n = n.checked_add(1)?;
        if n > 1_000_000 {
            return None;
        }
    }
    Some(n)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderId {
    StatClock = 1,
}

impl ProviderId {
    pub const ALL: [ProviderId; 1] = [ProviderId::StatClock];
}

/// The earliest step any provider gives for an event, with the provider that gave it.
#[must_use]
pub fn estimate(recipe: &BinaryRecipe, event: EventKind, stat: u16) -> Option<(ProviderId, u32)> {
    ProviderId::ALL
        .iter()
        .filter_map(|id| {
            let step = match id {
                ProviderId::StatClock => StatClock.first_step(recipe, event, stat),
            };
            step.map(|s| (*id, s))
        })
        .min_by_key(|&(_, s)| s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::tests::binary;

    #[test]
    fn predicts_stat_events() {
        let mut r = binary("skeleton");
        assert_eq!(
            estimate(&r, EventKind::StatZero, 0),
            Some((ProviderId::StatClock, 1000))
        );
        assert_eq!(
            estimate(&r, EventKind::StatChanged, 0).map(|e| e.1),
            Some(1)
        );
        assert_eq!(estimate(&r, EventKind::StatMax, 0), None);
        assert_eq!(estimate(&r, EventKind::Touch, 0), None);
        assert_eq!(estimate(&r, EventKind::StatZero, 9), None);
        r.stats[0].per_step = schema::f32_bits(1.0);
        r.stats[0].max = schema::f32_bits(1002.5);
        assert_eq!(estimate(&r, EventKind::StatMax, 0).map(|e| e.1), Some(3));
        r.stats[0].per_step = 0;
        assert_eq!(estimate(&r, EventKind::StatChanged, 0), None);
        assert_eq!(whole(2e6), None);
    }
}
