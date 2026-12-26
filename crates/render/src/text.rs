//! Text layout: glyph runs in the 3 by 5 font, one pixel apart.

use crate::cpu::Canvas;
use crate::glyphs::GlyphSource;
use art::Rgb;

/// The width in pixels of a string at `scale`.
#[must_use]
pub fn measure(text: &str, scale: i32) -> i32 {
    let n = i32::try_from(text.chars().count()).unwrap_or(i32::MAX);
    if n == 0 { 0 } else { (4 * n - 1) * scale }
}

/// Draws a string with its top left at `x`, `y`; characters the source lacks are skipped.
pub(crate) fn draw<G: GlyphSource>(
    canvas: &mut Canvas,
    glyphs: &G,
    text: &str,
    x: i32,
    y: i32,
    scale: i32,
    c: Rgb,
) {
    for (n, ch) in text.chars().enumerate() {
        let Some(rows) = glyphs.glyph(ch) else {
            continue;
        };
        let left = x + i32::try_from(n).unwrap_or(0) * 4 * scale;
        for (r, bits) in (0..).zip(rows) {
            for col in 0..3 {
                if bits & (4 >> col) != 0 {
                    for dy in 0..scale {
                        for dx in 0..scale {
                            canvas.put(left + col * scale + dx, y + r * scale + dy, c);
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glyphs::BuiltinGlyphs;

    #[test]
    fn measures_and_draws_text() {
        assert_eq!(measure("", 2), 0);
        assert_eq!(measure("WIN", 2), 22);
        let mut c = Canvas::new(16, 8, Rgb(0, 0, 0));
        draw(&mut c, &BuiltinGlyphs, "1?", 0, 0, 1, Rgb(9, 9, 9));
        assert_eq!(c.get(1, 0), Some(Rgb(9, 9, 9)));
        assert_eq!(c.get(0, 0), Some(Rgb(0, 0, 0)));
    }
}
