//! Spawners at run time: the start spawns at load (things-and-players.md 4.3), with a counter
//! per spawner for the spawns it has made.

use super::schedules::{Cursor, SPAWNER};
use crate::math::{Finite, SVec3};
use crate::spaces::Space;
use crate::step::Fault;
use crate::world::{Spawn, World};
use schema::{BinaryCount, BinaryTemplate};

/// Makes each template's start instances: one per seat, owned by it, or a fixed count with no
/// owner, all at the template's start anchor.
pub(crate) fn start(
    world: &mut World,
    templates: &[BinaryTemplate],
    spaces: &[Space],
    seats: u8,
    finite: &mut Finite,
) -> Result<Vec<Cursor>, Fault> {
    let mut counters = Vec::new();
    for (n, t) in templates.iter().enumerate() {
        let template = u16::try_from(n).unwrap_or(u16::MAX);
        let owners: Vec<u8> = match t.count {
            BinaryCount::PerSeat => (0..seats).collect(),
            BinaryCount::Fixed(count) => vec![crate::world::NO_OWNER; usize::from(count)],
        };
        let at = spaces
            .get(usize::from(t.space))
            .map_or(crate::math::Vec3::ZERO, |s| s.anchor(t.anchor));
        for owner in &owners {
            world.spawn(
                Spawn {
                    template,
                    owner: *owner,
                    space: t.space,
                    mode: t.mode,
                    at,
                    half: SVec3::from_bits(t.half),
                },
                finite,
            )?;
        }
        counters.push(Cursor {
            kind: SPAWNER,
            index: template,
            owner: u32::MAX,
            position: u32::try_from(owners.len()).unwrap_or(u32::MAX),
            next_step: u32::MAX,
        });
    }
    Ok(counters)
}

/// The arena size a recipe needs at its caps.
pub(crate) fn cap(templates: &[BinaryTemplate], seats: u8) -> usize {
    templates
        .iter()
        .map(|t| match t.count {
            BinaryCount::PerSeat => usize::from(seats),
            BinaryCount::Fixed(n) => usize::from(n),
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use schema::{BinarySpace, ModeId, SpaceKind};

    #[test]
    fn spawns_per_seat_and_fixed_counts() {
        let t = |count| BinaryTemplate {
            count,
            mode: ModeId::None,
            space: 0,
            anchor: 0,
            shape: None,
            half: [0; 3],
            speed: 0,
        };
        let templates = [t(BinaryCount::PerSeat), t(BinaryCount::Fixed(2))];
        let spaces = [Space::compile(&BinarySpace {
            kind: SpaceKind::Free,
            anchors: vec![[0x3F80_0000, 0, 0]],
        })];
        assert_eq!(cap(&templates, 3), 5);
        let mut world = World::new(5);
        let counters = start(&mut world, &templates, &spaces, 3, &mut Finite::default()).unwrap();
        assert_eq!(world.alive().count(), 5);
        assert_eq!(counters[1].position, 2);
        assert_eq!(world.slots[0].pos.load().x.to_bits(), 1f64.to_bits());
        let mut small = World::new(1);
        assert!(start(&mut small, &templates, &spaces, 3, &mut Finite::default()).is_err());
    }
}
