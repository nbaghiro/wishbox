//! Bots: the input each seat gives in review runs.

use sim::{CHARACTER_LAYOUT, Pad};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BotKind {
    /// Gives no input.
    Idle,
    /// Wanders like a young player: a new direction every half second.
    Kid,
}

/// The Pad a bot holds at a step, from a random draw.
#[must_use]
pub fn pad_for(kind: BotKind, step: u32, draw: u64) -> Pad {
    match kind {
        BotKind::Idle => Pad::default(),
        BotKind::Kid => {
            let mut p = [0u8; 16];
            p[0] = CHARACTER_LAYOUT;
            let turn = draw.rotate_right((step / 30) % 64);
            let axis = |bits: u64| match bits % 3 {
                0 => 0u8,
                1 => 127,
                _ => 0x81,
            };
            p[4] = axis(turn);
            p[5] = axis(turn >> 8);
            Pad(p)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idles_or_wanders() {
        assert_eq!(pad_for(BotKind::Idle, 5, 99), Pad::default());
        let kid = pad_for(BotKind::Kid, 0, 1);
        assert_eq!(kid.0[0], CHARACTER_LAYOUT);
        assert_eq!(kid.0[4], 127);
        assert_eq!(pad_for(BotKind::Kid, 0, 2).0[4], 0x81);
        assert_eq!(pad_for(BotKind::Kid, 0, 0).0[4], 0);
    }
}
