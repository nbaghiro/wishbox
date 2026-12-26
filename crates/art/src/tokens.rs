//! World look tokens: the colours a world draws its backdrop and ground in.

use crate::finish::Finish;
use crate::palettes::Rgb;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorldLook {
    pub background: Rgb,
    pub ground: Rgb,
    pub accent: Rgb,
}

impl WorldLook {
    #[must_use]
    pub fn for_finish(finish: Finish) -> WorldLook {
        let p = finish.palette();
        WorldLook {
            background: p.colours[0],
            ground: p.colours[1],
            accent: p.colours[4],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_tokens_from_the_palette() {
        let look = WorldLook::for_finish(Finish::Ink);
        assert_eq!(look.background, Finish::Ink.palette().colours[0]);
        assert_eq!(look.accent, Finish::Ink.palette().colours[4]);
    }
}
