//! Picking: which drawn item is under a pixel, topmost first, and each item's screen anchor.

use crate::frame::FrameData;
use crate::framing::{Framing, Rect};

pub(crate) fn anchor(frame: &FrameData, framing: &Framing, key: u32, alpha: f32) -> Option<Rect> {
    let item = frame.items.iter().find(|i| i.key == key)?;
    let at = item.at(alpha);
    Some(framing.rect([at[0], at[1]], [item.half[0], item.half[1]]))
}

pub(crate) fn pick(
    frame: &FrameData,
    framing: &Framing,
    x: i32,
    y: i32,
    alpha: f32,
) -> Option<u32> {
    frame
        .items
        .iter()
        .rev()
        .find(|i| anchor(frame, framing, i.key, alpha).is_some_and(|r| r.contains(x, y)))
        .map(|i| i.key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::{Item, View};

    #[test]
    fn picks_the_item_under_a_pixel() {
        let view = View {
            camera: 1,
            pivot: [0.0; 3],
            half_width: 10.0,
        };
        let frame = FrameData {
            step: 0,
            ended: false,
            items: vec![Item {
                key: 4,
                template: 0,
                owner: 0,
                pos: [0.0; 3],
                prev: [0.0; 3],
                half: [1.0; 3],
            }],
            view,
        };
        let framing = Framing::new(&view, 64, 64);
        assert_eq!(pick(&frame, &framing, 32, 32, 1.0), Some(4));
        assert_eq!(pick(&frame, &framing, 0, 0, 1.0), None);
        assert!(anchor(&frame, &framing, 5, 1.0).is_none());
    }
}
