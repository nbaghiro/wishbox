//! The decorative HUD: the end banner once the round is over.

use crate::cpu::Canvas;
use crate::framing::Rect;
use crate::glyphs::BuiltinGlyphs;
use crate::text;
use art::OverlayTokens;

/// Draws the end banner across the canvas's middle.
pub(crate) fn end_banner(canvas: &mut Canvas, tokens: &OverlayTokens) {
    let w = i32::from(canvas.width);
    let h = i32::from(canvas.height);
    let scale = if w >= 120 { 2 } else { 1 };
    let band = 7 * scale;
    let top = h / 2 - band / 2;
    canvas.fill_rect(
        Rect {
            x0: 0,
            y0: top,
            x1: w,
            y1: top + band,
        },
        tokens.panel,
    );
    let label = "END";
    let x = (w - text::measure(label, scale)) / 2;
    text::draw(
        canvas,
        &BuiltinGlyphs,
        label,
        x,
        top + scale,
        scale,
        tokens.text,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use art::{Finish, Rgb, WorldLook, overlay_tokens};

    #[test]
    fn draws_a_banner() {
        let tokens = overlay_tokens(&WorldLook::for_finish(Finish::Ink), Finish::Ink);
        for size in [64, 128] {
            let mut c = Canvas::new(size, size, Rgb(0, 0, 0));
            end_banner(&mut c, &tokens);
            assert_eq!(c.get(0, size / 2), Some(tokens.panel));
        }
    }
}
