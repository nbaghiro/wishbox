//! Palettes: five colours each, background first, then ground, two body colours and an accent.

/// An sRGB colour.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Palette {
    pub name: &'static str,
    pub colours: [Rgb; 5],
}

pub const PALETTES: [Palette; 2] = [
    Palette {
        name: "meadow",
        colours: [
            Rgb(0xE8, 0xF1, 0xDC),
            Rgb(0x9B, 0xC4, 0x7A),
            Rgb(0x2F, 0x5D, 0x8C),
            Rgb(0xE0, 0x6C, 0x4C),
            Rgb(0xF4, 0xC1, 0x4F),
        ],
    },
    Palette {
        name: "night",
        colours: [
            Rgb(0x1B, 0x1F, 0x3A),
            Rgb(0x3A, 0x41, 0x6B),
            Rgb(0xF2, 0xE9, 0xD8),
            Rgb(0x7F, 0xD1, 0xC7),
            Rgb(0xF2, 0x9E, 0x4C),
        ],
    },
];

impl Palette {
    #[must_use]
    pub fn named(name: &str) -> Option<&'static Palette> {
        PALETTES.iter().find(|p| p.name == name)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_palettes_by_name() {
        assert_eq!(
            Palette::named("night").map(|p| p.colours[0]),
            Some(Rgb(0x1B, 0x1F, 0x3A))
        );
        assert!(Palette::named("none").is_none());
    }
}
