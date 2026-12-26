//! Characters built from parts: a body shape in a palette colour, and eyes on top.

use crate::palettes::{Palette, Rgb};
use crate::shapes::{Shape, outline};

/// A filled polygon in the character's unit space.
#[derive(Debug, Clone, PartialEq)]
pub struct Polygon {
    pub points: Vec<[f32; 2]>,
    pub colour: Rgb,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Geometry {
    pub polygons: Vec<Polygon>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Character {
    pub body: Shape,
    /// The palette slot of the body colour, 2 or 3.
    pub colour: usize,
    pub eyes: bool,
}

fn eye(x: f32, colour: Rgb) -> Polygon {
    Polygon {
        points: vec![
            [x + 0.12, 0.5],
            [x - 0.12, 0.5],
            [x - 0.12, 0.2],
            [x + 0.12, 0.2],
        ],
        colour,
    }
}

/// The character's polygons, back to front.
#[must_use]
pub fn build(c: &Character, palette: &Palette) -> Geometry {
    let body = palette
        .colours
        .get(c.colour)
        .copied()
        .unwrap_or(palette.colours[2]);
    let mut polygons = vec![Polygon {
        points: outline(c.body),
        colour: body,
    }];
    if c.eyes {
        let ink = palette.colours[0];
        polygons.push(eye(-0.35, ink));
        polygons.push(eye(0.35, ink));
    }
    Geometry { polygons }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::palettes::PALETTES;

    #[test]
    fn builds_a_body_with_eyes() {
        let c = Character {
            body: Shape::Box,
            colour: 3,
            eyes: true,
        };
        let g = build(&c, &PALETTES[0]);
        assert_eq!(g.polygons.len(), 3);
        assert_eq!(g.polygons[0].colour, PALETTES[0].colours[3]);
        let plain = build(
            &Character {
                eyes: false,
                colour: 9,
                ..c
            },
            &PALETTES[0],
        );
        assert_eq!(plain.polygons.len(), 1);
        assert_eq!(plain.polygons[0].colour, PALETTES[0].colours[2]);
    }
}
