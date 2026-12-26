//! The Frame phase's records (abi-v1.md 7): what the renderer reads of each instance.

use crate::world::Instance;
use schema::DrawItem;

/// A `DrawItem` for one live instance.
pub(crate) fn draw_item(i: &Instance) -> DrawItem {
    DrawItem {
        key: i.key,
        template: i.template,
        flags: 0,
        owner: i.owner,
        space: i.space,
        mode: i.mode as u8,
        anim: 0,
        machine_state: 0xFFFF,
        pos: i.pos.bits(),
        prev: i.prev.bits(),
        half: i.half.bits(),
        facing: i.facing.bits(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_an_instance_into_its_draw_item() {
        let mut i = Instance::free(0);
        i.key = 4;
        i.template = 2;
        let d = draw_item(&i);
        assert_eq!((d.key, d.template, d.machine_state), (4, 2, 0xFFFF));
    }
}
