//! Finishes: how a world is drawn, each with its palette and outline weight.

use crate::palettes::{PALETTES, Palette};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Finish {
    /// Flat 2D shapes with ink outlines.
    Ink,
    /// Toon-shaded 3D.
    Toon,
}

impl Finish {
    #[must_use]
    pub fn palette(self) -> &'static Palette {
        match self {
            Finish::Ink => &PALETTES[0],
            Finish::Toon => &PALETTES[1],
        }
    }

    /// The outline width in pixels at a 64-pixel-high view.
    #[must_use]
    pub fn outline(self) -> u32 {
        match self {
            Finish::Ink => 2,
            Finish::Toon => 1,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gives_each_finish_its_palette() {
        assert_eq!(Finish::Ink.palette().name, "meadow");
        assert_eq!(Finish::Toon.palette().name, "night");
        assert_eq!((Finish::Ink.outline(), Finish::Toon.outline()), (2, 1));
    }
}
