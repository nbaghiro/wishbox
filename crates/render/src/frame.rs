//! The frame list: what a renderer draws, read from the sim's frame bytes.

use schema::{FLAG_ENDED, FrameError, FrameView, SectionId};

/// One drawn instance, its position blended between the last two steps.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Item {
    pub key: u32,
    pub template: u16,
    pub owner: u8,
    pub pos: [f32; 3],
    pub prev: [f32; 3],
    pub half: [f32; 3],
}

impl Item {
    /// The position at `alpha` of the way from the previous step to this one.
    #[must_use]
    pub fn at(&self, alpha: f32) -> [f32; 3] {
        let mut out = [0.0; 3];
        for (n, o) in out.iter_mut().enumerate() {
            *o = self.prev[n] + (self.pos[n] - self.prev[n]) * alpha;
        }
        out
    }
}

/// The first seat's camera.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct View {
    pub camera: u8,
    pub pivot: [f32; 3],
    pub half_width: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FrameData {
    pub step: u32,
    pub ended: bool,
    pub items: Vec<Item>,
    pub view: View,
}

fn f(bits: [u32; 3]) -> [f32; 3] {
    bits.map(f32::from_bits)
}

fn word(b: &[u8], at: usize) -> u32 {
    b.get(at..at + 4)
        .and_then(|s| s.try_into().ok())
        .map_or(0, u32::from_le_bytes)
}

impl FrameData {
    /// Reads frame bytes.
    ///
    /// # Errors
    ///
    /// When the bytes aren't a version 1 frame.
    pub fn read(bytes: &[u8]) -> Result<FrameData, FrameError> {
        let v = FrameView::new(bytes)?;
        let items = v
            .draw_items()
            .iter()
            .map(|d| Item {
                key: d.key,
                template: d.template,
                owner: d.owner,
                pos: f(d.pos),
                prev: f(d.prev),
                half: f(d.half),
            })
            .collect();
        let view = v.records(SectionId::Rigs).first().map_or(
            View {
                camera: 1,
                pivot: [0.0; 3],
                half_width: 10.0,
            },
            |r| View {
                camera: r[2],
                pivot: [
                    f32::from_bits(word(r, 16)),
                    f32::from_bits(word(r, 20)),
                    f32::from_bits(word(r, 24)),
                ],
                half_width: f32::from_bits(word(r, 28)),
            },
        );
        Ok(FrameData {
            step: v.step(),
            ended: v.flags() & FLAG_ENDED != 0,
            items,
            view,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blends_positions() {
        let item = Item {
            key: 0,
            template: 0,
            owner: 0,
            pos: [2.0, 0.0, 0.0],
            prev: [0.0, 0.0, 0.0],
            half: [0.5; 3],
        };
        assert_eq!(item.at(0.5), [1.0, 0.0, 0.0]);
        assert!(FrameData::read(&[0; 4]).is_err());
        assert_eq!(word(&[1, 0], 0), 0);
    }
}
