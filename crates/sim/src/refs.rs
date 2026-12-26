//! `Ref` fields and selectors at run time: which instances a selector names now.

use crate::world::{Instance, World};

/// The `hero` of a seat: its oldest live instance by spawn key, if any.
pub(crate) fn hero(world: &World, seat: u8) -> Option<&Instance> {
    world
        .alive()
        .filter(|i| i.owner == seat)
        .min_by_key(|i| i.key)
}

/// Every live instance of a template, in spawn key order.
pub(crate) fn of_template(world: &World, template: u16) -> Vec<u32> {
    let mut keys: Vec<u32> = world
        .alive()
        .filter(|i| i.template == template)
        .map(|i| i.key)
        .collect();
    keys.sort_unstable();
    keys
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::{Finite, SVec3, Vec3};
    use crate::world::{NO_OWNER, Spawn};
    use schema::ModeId;

    #[test]
    fn selects_heroes_and_templates() {
        let mut world = World::new(4);
        let mut finite = Finite::default();
        for (template, owner) in [(0, 1), (1, NO_OWNER), (0, 1)] {
            world
                .spawn(
                    Spawn {
                        template,
                        owner,
                        space: 0,
                        mode: ModeId::None,
                        at: Vec3::ZERO,
                        half: SVec3::ZERO,
                    },
                    &mut finite,
                )
                .unwrap();
        }
        assert_eq!(hero(&world, 1).map(|i| i.key), Some(0));
        assert!(hero(&world, 0).is_none());
        assert_eq!(of_template(&world, 0), [0, 2]);
    }
}
