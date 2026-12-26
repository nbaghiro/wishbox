//! The `toon3d` pipeline: 3D cameras drawn from above onto the ground plane, each body in two
//! bands of light and shade.

use crate::cpu::Canvas;
use crate::frame::Item;
use crate::framing::Framing;
use art::{Palette, Rgb};

fn shade(c: Rgb) -> Rgb {
    Rgb(c.0 / 4 * 3, c.1 / 4 * 3, c.2 / 4 * 3)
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
        let ground = [at[0], -at[2]];
        let half = [item.half[0], item.half[2]];
        let body = if item.owner == 0xFF {
            palette.colours[2]
        } else {
            palette.colours[3]
        };
        let r = framing.rect(ground, half);
        canvas.fill_rect(r, shade(body));
        let lit = crate::framing::Rect {
            y1: r.y0 + (r.y1 - r.y0) / 2,
            ..r
        };
        canvas.fill_rect(lit, body);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::View;
    use art::PALETTES;

    #[test]
    fn draws_lit_and_shaded_bands() {
        let framing = Framing::new(
            &View {
                camera: 4,
                pivot: [0.0; 3],
                half_width: 10.0,
            },
            64,
            64,
        );
        let mut c = Canvas::new(64, 64, PALETTES[1].colours[0]);
        let item = Item {
            key: 0,
            template: 0,
            owner: 0,
            pos: [0.0; 3],
            prev: [0.0; 3],
            half: [2.0; 3],
        };
        draw(
            &mut c,
            &framing,
            &[
                item,
                Item {
                    owner: 0xFF,
                    ..item
                },
            ],
            1.0,
            &PALETTES[1],
        );
        assert_eq!(c.get(32, 27), Some(PALETTES[1].colours[2]));
        assert_eq!(c.get(32, 36), Some(shade(PALETTES[1].colours[2])));
    }
}
