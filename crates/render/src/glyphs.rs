//! Glyphs drawn in Rust: a source gives each character's bitmap for the text atlas.

/// A glyph source: 3 by 5 bitmaps, one row per `u8` with the low three bits set.
pub trait GlyphSource {
    fn glyph(&self, c: char) -> Option<[u8; 5]>;
}

/// The built-in font: the letters and digits the HUD needs.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct BuiltinGlyphs;

impl GlyphSource for BuiltinGlyphs {
    fn glyph(&self, c: char) -> Option<[u8; 5]> {
        Some(match c.to_ascii_uppercase() {
            '0' | 'O' => [7, 5, 5, 5, 7],
            '1' => [2, 6, 2, 2, 7],
            'D' => [6, 5, 5, 5, 6],
            'E' => [7, 4, 6, 4, 7],
            'I' => [7, 2, 2, 2, 7],
            'L' => [4, 4, 4, 4, 7],
            'N' => [5, 7, 7, 5, 5],
            'S' => [7, 4, 7, 1, 7],
            'U' => [5, 5, 5, 5, 7],
            'W' => [5, 5, 7, 7, 5],
            'Y' => [5, 5, 2, 2, 2],
            ' ' => [0; 5],
            _ => return None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn has_the_hud_letters() {
        for c in "you win lose end 01".chars() {
            assert!(BuiltinGlyphs.glyph(c).is_some(), "{c}");
        }
        assert_eq!(BuiltinGlyphs.glyph('?'), None);
    }
}
