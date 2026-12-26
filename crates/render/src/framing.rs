//! Framing: the look half of each camera, from world units to pixels.

use crate::frame::View;
use std::cmp::Ordering;

/// A pixel rectangle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x0: i32,
    pub y0: i32,
    pub x1: i32,
    pub y1: i32,
}

impl Rect {
    #[must_use]
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x0 && x < self.x1 && y >= self.y0 && y < self.y1
    }
}

const RANGE: f32 = 4_194_304.0;

/// The whole pixel at or below `v`, within plus or minus 2^22, without a float cast.
#[must_use]
pub fn pixel(v: f32) -> i32 {
    let clamped = if v.is_nan() {
        0.0
    } else {
        match (v.total_cmp(&-RANGE), v.total_cmp(&(RANGE - 1.0))) {
            (Ordering::Less, _) => -RANGE,
            (_, Ordering::Greater) => RANGE - 1.0,
            _ => v,
        }
    };
    let bits = (clamped.floor() + 12_582_912.0).to_bits() & 0x007F_FFFF;
    i32::try_from(bits).unwrap_or(0) - 4_194_304
}

/// How world units map onto a canvas of `width` by `height` pixels: the pivot at the centre,
/// the view's half width across half the canvas, y up.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Framing {
    pub centre: [f32; 2],
    pub scale: f32,
    pub width: f32,
    pub height: f32,
}

fn dim(n: u16) -> f32 {
    f32::from(n)
}

impl Framing {
    #[must_use]
    pub fn new(view: &View, width: u16, height: u16) -> Framing {
        let half = if view.half_width > 0.0 {
            view.half_width
        } else {
            10.0
        };
        let ground = if view.camera >= 3 {
            [view.pivot[0], -view.pivot[2]]
        } else {
            [view.pivot[0], view.pivot[1]]
        };
        Framing {
            centre: ground,
            scale: dim(width) / (2.0 * half),
            width: dim(width),
            height: dim(height),
        }
    }

    /// A world point on the ground plane to a pixel position.
    #[must_use]
    pub fn to_screen(&self, x: f32, y: f32) -> [f32; 2] {
        [
            (x - self.centre[0]) * self.scale + self.width / 2.0,
            self.height / 2.0 - (y - self.centre[1]) * self.scale,
        ]
    }

    /// The pixel rectangle of a box, at least two pixels across.
    #[must_use]
    pub fn rect(&self, at: [f32; 2], half: [f32; 2]) -> Rect {
        let c = self.to_screen(at[0], at[1]);
        let grow = |h: f32| {
            let px = h * self.scale;
            if px < 1.0 { 1.0 } else { px }
        };
        let (hx, hy) = (grow(half[0]), grow(half[1]));
        Rect {
            x0: pixel(c[0] - hx),
            y0: pixel(c[1] - hy),
            x1: pixel(c[0] + hx),
            y1: pixel(c[1] + hy),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floors_to_whole_pixels() {
        assert_eq!(pixel(3.7), 3);
        assert_eq!(pixel(-0.5), -1);
        assert_eq!(pixel(f32::NAN), 0);
        assert_eq!(pixel(1e9), 4_194_303);
        assert_eq!(pixel(-1e9), -4_194_304);
    }

    #[test]
    fn frames_the_pivot_at_the_centre() {
        let view = View {
            camera: 1,
            pivot: [0.0; 3],
            half_width: 10.0,
        };
        let f = Framing::new(&view, 64, 64);
        assert_eq!(f.to_screen(0.0, 0.0), [32.0, 32.0]);
        assert_eq!(f.to_screen(10.0, 0.0), [64.0, 32.0]);
        let r = f.rect([0.0, 0.0], [0.1, 0.1]);
        assert_eq!(
            r,
            Rect {
                x0: 31,
                y0: 31,
                x1: 33,
                y1: 33
            }
        );
        assert!(r.contains(32, 32));
        assert!(!r.contains(33, 32));
        let third = Framing::new(
            &View {
                camera: 3,
                pivot: [1.0, 5.0, -2.0],
                half_width: 0.0,
            },
            20,
            10,
        );
        assert_eq!(third.centre, [1.0, 2.0]);
        assert_eq!(third.scale.to_bits(), 1f32.to_bits());
    }
}
