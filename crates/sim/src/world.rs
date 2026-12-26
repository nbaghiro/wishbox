//! The world arena: instance slots with generations, a FIFO free list and spawn keys
//! (things-and-players.md 2.2). Slots are never moved, so a key and a slot stay valid together.

use crate::math::{Finite, SVec3, Site, Vec3};
use crate::step::{Fault, FaultKind};
use schema::ModeId;

/// The owner byte of an instance no seat owns.
pub const NO_OWNER: u8 = 0xFF;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Instance {
    pub generation: u32,
    pub alive: bool,
    pub template: u16,
    pub key: u32,
    pub owner: u8,
    pub space: u8,
    pub mode: ModeId,
    pub pos: SVec3,
    pub prev: SVec3,
    pub half: SVec3,
    pub facing: SVec3,
    pub vel: SVec3,
}

impl Instance {
    pub(crate) fn free(generation: u32) -> Instance {
        Instance {
            generation,
            alive: false,
            template: 0,
            key: 0,
            owner: 0,
            space: 0,
            mode: ModeId::None,
            pos: SVec3::ZERO,
            prev: SVec3::ZERO,
            half: SVec3::ZERO,
            facing: SVec3::ZERO,
            vel: SVec3::ZERO,
        }
    }
}

/// What a spawn places.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Spawn {
    pub template: u16,
    pub owner: u8,
    pub space: u8,
    pub mode: ModeId,
    pub at: Vec3,
    pub half: SVec3,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct World {
    pub slots: Vec<Instance>,
    pub next_key: u32,
    pub free: Vec<u32>,
    pub cap: usize,
}

impl World {
    pub(crate) fn new(cap: usize) -> World {
        World {
            slots: Vec::with_capacity(cap),
            next_key: 0,
            free: Vec::new(),
            cap,
        }
    }

    /// Places an instance in the oldest free slot, or a new one under the cap.
    pub(crate) fn spawn(&mut self, s: Spawn, finite: &mut Finite) -> Result<u32, Fault> {
        let slot = if self.free.is_empty() {
            if self.slots.len() >= self.cap {
                return Err(Fault::new(FaultKind::EntityCap, u32::from(s.template), 0));
            }
            self.slots.push(Instance::free(0));
            self.slots.len() - 1
        } else {
            usize::try_from(self.free.remove(0)).unwrap_or(0)
        };
        let key = self.next_key;
        self.next_key += 1;
        let site = Site {
            section: 3,
            index: u32::try_from(slot).unwrap_or(u32::MAX),
        };
        let pos = SVec3::store(s.at, site, finite);
        let generation = self.slots[slot].generation;
        self.slots[slot] = Instance {
            generation,
            alive: true,
            template: s.template,
            key,
            owner: s.owner,
            space: s.space,
            mode: s.mode,
            pos,
            prev: pos,
            half: s.half,
            facing: SVec3::store(Vec3::new(0.0, 1.0, 0.0), site, finite),
            vel: SVec3::ZERO,
        };
        Ok(key)
    }

    pub(crate) fn alive(&self) -> impl Iterator<Item = &Instance> {
        self.slots.iter().filter(|i| i.alive)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spawn(world: &mut World) -> Result<u32, Fault> {
        world.spawn(
            Spawn {
                template: 0,
                owner: NO_OWNER,
                space: 0,
                mode: ModeId::Free2d,
                at: Vec3::new(1.0, 2.0, 0.0),
                half: SVec3::ZERO,
            },
            &mut Finite::default(),
        )
    }

    #[test]
    fn spawns_into_the_oldest_free_slot_with_a_new_key() {
        let mut world = World::new(2);
        assert_eq!(spawn(&mut world), Ok(0));
        assert_eq!(spawn(&mut world), Ok(1));
        assert_eq!(spawn(&mut world).unwrap_err().kind, FaultKind::EntityCap);
        world.free.push(0);
        assert_eq!(spawn(&mut world), Ok(2));
        assert_eq!(world.slots[0].key, 2);
        assert_eq!(world.alive().count(), 2);
    }
}
