//! The `ink2d` pipeline: each item as its character's polygons, scaled to its box, with an
//! ink outline.

use crate::cpu::Canvas;
use crate::frame::Item;
use crate::framing::Framing;
use art::{Character, Palette, Shape, build};

/// The character a template draws as: heroes in the warm body colour, the rest in the cool one.
pub(crate) fn character(item: &Item) -> Character {
    Character {
        body: Shape::Box,
        colour: if item.owner == 0xFF { 2 } else { 3 },
        eyes: item.owner != 0xFF,
    }
}

pub(crate) fn draw(
    canvas: &mut Canvas,
    framing: &Framing,
    items: &[Item],
    alpha: f32,
    palette: &Palette,
) {
    for item in items {
        let at = item.at(alpha);
        let half = [grow(item.half[0], framing), grow(item.half[1], framing)];
        let outline = framing.rect([at[0], at[1]], half);
        canvas.fill_rect(outline, palette.colours[0]);
        for poly in build(&character(item), palette).polygons {
            let points: Vec<[f32; 2]> = poly
                .points
                .iter()
                .map(|p| framing.to_screen(at[0] + p[0] * half[0], at[1] + p[1] * half[1]))
                .collect();
            canvas.fill_polygon(&points, poly.colour);
        }
    }
}

/// Half extents of at least two pixels, so every body shows.
fn grow(h: f32, framing: &Framing) -> f32 {
    let least = 2.0 / framing.scale;
    if h < least { least } else { h }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::View;
    use art::PALETTES;

    #[test]
    fn draws_heroes_and_props() {
        let item = |owner| Item {
            key: 0,
            template: 0,
            owner,
            pos: [0.0; 3],
            prev: [0.0; 3],
            half: [0.5; 3],
        };
        assert_eq!(character(&item(0)).colour, 3);
        assert!(!character(&item(0xFF)).eyes);
        let framing = Framing::new(
            &View {
                camera: 1,
                pivot: [0.0; 3],
                half_width: 10.0,
            },
            64,
            64,
        );
        let mut c = Canvas::new(64, 64, PALETTES[0].colours[1]);
        draw(&mut c, &framing, &[item(0)], 1.0, &PALETTES[0]);
        assert_eq!(c.get(32, 32), Some(PALETTES[0].colours[3]));
    }
}
