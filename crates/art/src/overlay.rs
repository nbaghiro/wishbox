//! Overlay tokens: the colours in-game widgets use, chosen to read against the world.

use crate::contrast::contrast;
use crate::finish::Finish;
use crate::palettes::Rgb;
use crate::tokens::WorldLook;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OverlayTokens {
    pub panel: Rgb,
    pub text: Rgb,
    pub outline: u32,
}

const DARK: Rgb = Rgb(0x16, 0x18, 0x22);
const LIGHT: Rgb = Rgb(0xFA, 0xF8, 0xF2);

/// A panel in the world's background colour, with whichever of dark or light text reads
/// better on it.
#[must_use]
pub fn overlay_tokens(look: &WorldLook, finish: Finish) -> OverlayTokens {
    let panel = look.background;
    let text = if contrast(DARK, panel) >= contrast(LIGHT, panel) {
        DARK
    } else {
        LIGHT
    };
    OverlayTokens {
        panel,
        text,
        outline: finish.outline(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_readable_text() {
        let day = overlay_tokens(&WorldLook::for_finish(Finish::Ink), Finish::Ink);
        assert_eq!(day.text, DARK);
        let night = overlay_tokens(&WorldLook::for_finish(Finish::Toon), Finish::Toon);
        assert_eq!(night.text, LIGHT);
        assert_eq!(night.outline, 1);
    }
}
