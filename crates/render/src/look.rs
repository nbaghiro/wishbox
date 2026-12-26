//! Look checks on CPU frames, for Lumen's look findings: how many colours show, and whether
//! the bodies stand out from the backdrop.

use crate::cpu::Canvas;
use art::{Rgb, contrast};
use std::collections::BTreeSet;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LookReport {
    pub colours: usize,
    /// The lowest contrast of any colour against the backdrop, 21 when only one shows.
    pub min_contrast: f64,
}

#[must_use]
pub fn check_look(canvas: &Canvas, backdrop: Rgb) -> LookReport {
    let mut seen = BTreeSet::new();
    for px in canvas.pixels.as_chunks::<4>().0 {
        seen.insert((px[0], px[1], px[2]));
    }
    let mut min_contrast = 21.0;
    for &(r, g, b) in &seen {
        let c = Rgb(r, g, b);
        if c != backdrop {
            let ratio = contrast(c, backdrop);
            if ratio < min_contrast {
                min_contrast = ratio;
            }
        }
    }
    LookReport {
        colours: seen.len(),
        min_contrast,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_colours_and_contrast() {
        let mut c = Canvas::new(4, 4, Rgb(255, 255, 255));
        let flat = check_look(&c, Rgb(255, 255, 255));
        assert_eq!(flat.colours, 1);
        assert!((flat.min_contrast - 21.0).abs() < 1e-9);
        c.put(0, 0, Rgb(0, 0, 0));
        let two = check_look(&c, Rgb(255, 255, 255));
        assert_eq!(two.colours, 2);
        assert!(two.min_contrast > 20.0);
    }
}
