//! Controls at run time: a latched Pad becomes a movement intent for the seat's hero.

use crate::math::Vec3;
use crate::seats::{CHARACTER_LAYOUT, Pad};
use schema::{BinaryControl, Scheme};

/// The Pad layout the recipe's first Control accepts, or none (0) when it has no Control.
pub(crate) fn accepted_layout(controls: &[BinaryControl]) -> u8 {
    match controls.first().map(|c| c.scheme) {
        Some(Scheme::Character) => CHARACTER_LAYOUT,
        Some(Scheme::Pointer | Scheme::Buttons | Scheme::Choose) | None => 0,
    }
}

/// The intent a latched Pad gives: the first axis pair scaled to -1 to 1.
pub(crate) fn intent(pad: &Pad) -> Vec3 {
    let (x, y) = pad.axis0();
    Vec3::new(f64::from(x) / 127.0, f64::from(y) / 127.0, 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_the_character_scheme_and_its_axes() {
        assert_eq!(
            accepted_layout(&[BinaryControl {
                scheme: Scheme::Character
            }]),
            CHARACTER_LAYOUT
        );
        assert_eq!(
            accepted_layout(&[BinaryControl {
                scheme: Scheme::Pointer
            }]),
            0
        );
        assert_eq!(accepted_layout(&[]), 0);
        let mut raw = [0u8; 16];
        raw[4] = 127;
        raw[5] = 0x81;
        assert_eq!(intent(&Pad(raw)), Vec3::new(1.0, -1.0, 0.0));
    }
}
