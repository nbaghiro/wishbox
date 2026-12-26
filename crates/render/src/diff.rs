//! The diff animator: what changed between two frames, so an edit can be shown moving.

use crate::frame::FrameData;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Diff {
    pub added: Vec<u32>,
    pub removed: Vec<u32>,
    pub moved: Vec<u32>,
}

#[must_use]
pub fn animate_diff(old: &FrameData, new: &FrameData) -> Diff {
    let mut d = Diff::default();
    for n in &new.items {
        match old.items.iter().find(|o| o.key == n.key) {
            None => d.added.push(n.key),
            Some(o) if o.pos.map(f32::to_bits) != n.pos.map(f32::to_bits) => d.moved.push(n.key),
            Some(_) => {}
        }
    }
    for o in &old.items {
        if !new.items.iter().any(|n| n.key == o.key) {
            d.removed.push(o.key);
        }
    }
    d
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::{Item, View};

    #[test]
    fn finds_added_removed_and_moved() {
        let item = |key, x| Item {
            key,
            template: 0,
            owner: 0,
            pos: [x, 0.0, 0.0],
            prev: [0.0; 3],
            half: [0.5; 3],
        };
        let frame = |items| FrameData {
            step: 0,
            ended: false,
            items,
            view: View {
                camera: 1,
                pivot: [0.0; 3],
                half_width: 10.0,
            },
        };
        let d = animate_diff(
            &frame(vec![item(0, 0.0), item(1, 0.0), item(3, 0.0)]),
            &frame(vec![item(1, 1.0), item(2, 0.0), item(3, 0.0)]),
        );
        assert_eq!(
            d,
            Diff {
                added: vec![2],
                removed: vec![0],
                moved: vec![1]
            }
        );
    }
}
