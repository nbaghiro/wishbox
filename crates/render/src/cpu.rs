//! The CPU backend: an RGBA canvas with filled polygons by even-odd scanlines.

use crate::framing::{Rect, pixel};
use art::Rgb;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Canvas {
    pub width: u16,
    pub height: u16,
    pub pixels: Vec<u8>,
}

impl Canvas {
    #[must_use]
    pub fn new(width: u16, height: u16, fill: Rgb) -> Canvas {
        let mut pixels = Vec::with_capacity(usize::from(width) * usize::from(height) * 4);
        for _ in 0..usize::from(width) * usize::from(height) {
            pixels.extend_from_slice(&[fill.0, fill.1, fill.2, 255]);
        }
        Canvas {
            width,
            height,
            pixels,
        }
    }

    pub fn put(&mut self, x: i32, y: i32, c: Rgb) {
        let (Ok(x), Ok(y)) = (usize::try_from(x), usize::try_from(y)) else {
            return;
        };
        if x >= usize::from(self.width) || y >= usize::from(self.height) {
            return;
        }
        let at = (y * usize::from(self.width) + x) * 4;
        self.pixels[at..at + 3].copy_from_slice(&[c.0, c.1, c.2]);
    }

    #[must_use]
    pub fn get(&self, x: u16, y: u16) -> Option<Rgb> {
        if x >= self.width || y >= self.height {
            return None;
        }
        let at = (usize::from(y) * usize::from(self.width) + usize::from(x)) * 4;
        Some(Rgb(
            self.pixels[at],
            self.pixels[at + 1],
            self.pixels[at + 2],
        ))
    }

    pub fn fill_rect(&mut self, r: Rect, c: Rgb) {
        for y in r.y0..r.y1 {
            for x in r.x0..r.x1 {
                self.put(x, y, c);
            }
        }
    }

    /// Fills a polygon in pixel coordinates, sampling each pixel at its centre.
    pub fn fill_polygon(&mut self, points: &[[f32; 2]], c: Rgb) {
        if points.len() < 3 {
            return;
        }
        let mut top = points[0][1];
        let mut bottom = points[0][1];
        for p in points {
            if p[1] < top {
                top = p[1];
            }
            if p[1] > bottom {
                bottom = p[1];
            }
        }
        for y in pixel(top)..=pixel(bottom) {
            let sy = f32::from(i16::try_from(y).unwrap_or(i16::MAX)) + 0.5;
            let mut xs: Vec<f32> = Vec::new();
            for (n, a) in points.iter().enumerate() {
                let b = points[(n + 1) % points.len()];
                if (a[1] <= sy) != (b[1] <= sy) {
                    xs.push(a[0] + (sy - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
                }
            }
            xs.sort_by(f32::total_cmp);
            for pair in xs.as_chunks::<2>().0 {
                for x in pixel(pair[0] + 0.5)..pixel(pair[1] + 0.5) {
                    self.put(x, y, c);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fills_rects_and_polygons() {
        let mut c = Canvas::new(8, 8, Rgb(0, 0, 0));
        c.fill_rect(
            Rect {
                x0: -1,
                y0: 0,
                x1: 2,
                y1: 1,
            },
            Rgb(9, 9, 9),
        );
        assert_eq!(c.get(1, 0), Some(Rgb(9, 9, 9)));
        assert_eq!(c.get(2, 0), Some(Rgb(0, 0, 0)));
        assert_eq!(c.get(8, 0), None);
        c.put(9, 9, Rgb(1, 1, 1));
        c.fill_polygon(
            &[[2.0, 2.0], [6.0, 2.0], [6.0, 6.0], [2.0, 6.0]],
            Rgb(5, 5, 5),
        );
        assert_eq!(c.get(3, 3), Some(Rgb(5, 5, 5)));
        assert_eq!(c.get(6, 3), Some(Rgb(0, 0, 0)));
        c.fill_polygon(&[[0.0, 0.0], [1.0, 1.0]], Rgb(7, 7, 7));
        assert_eq!(c.pixels.len(), 8 * 8 * 4);
    }
}
