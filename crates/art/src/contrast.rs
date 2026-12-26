//! Contrast and colour-vision maths. Linearisation uses gamma 2 rather than the sRGB curve,
//! since `powf` isn't pinned across targets; ratios stay within a few percent of WCAG's.

use crate::palettes::Rgb;

fn linear(c: u8) -> f64 {
    let v = f64::from(c) / 255.0;
    v * v
}

/// Relative luminance from 0 to 1.
#[must_use]
pub fn luminance(c: Rgb) -> f64 {
    0.2126 * linear(c.0) + 0.7152 * linear(c.1) + 0.0722 * linear(c.2)
}

/// The contrast ratio, from 1 to 21.
#[must_use]
pub fn contrast(a: Rgb, b: Rgb) -> f64 {
    let (la, lb) = (luminance(a), luminance(b));
    let (hi, lo) = if la >= lb { (la, lb) } else { (lb, la) };
    (hi + 0.05) / (lo + 0.05)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cvd {
    Protan,
    Deutan,
    Tritan,
}

fn channel(v: f64) -> u8 {
    let mut out = 0u8;
    while out < 255 && f64::from(out) + 0.5 < v {
        out += 1;
    }
    out
}

/// The colour as a viewer with the deficiency sees it (dichromat matrices on sRGB values).
#[must_use]
pub fn simulate_cvd(c: Rgb, kind: Cvd) -> Rgb {
    let m: [[f64; 3]; 3] = match kind {
        Cvd::Protan => [
            [0.567, 0.433, 0.0],
            [0.558, 0.442, 0.0],
            [0.0, 0.242, 0.758],
        ],
        Cvd::Deutan => [[0.625, 0.375, 0.0], [0.7, 0.3, 0.0], [0.0, 0.3, 0.7]],
        Cvd::Tritan => [[0.95, 0.05, 0.0], [0.0, 0.433, 0.567], [0.0, 0.475, 0.525]],
    };
    let v = [f64::from(c.0), f64::from(c.1), f64::from(c.2)];
    let row = |r: [f64; 3]| channel(r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
    Rgb(row(m[0]), row(m[1]), row(m[2]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measures_contrast() {
        let black = Rgb(0, 0, 0);
        let white = Rgb(255, 255, 255);
        assert!((contrast(black, white) - 21.0).abs() < 1e-9);
        assert!((contrast(white, black) - 21.0).abs() < 1e-9);
        assert!((contrast(white, white) - 1.0).abs() < 1e-9);
        assert!(luminance(Rgb(128, 128, 128)) > 0.2);
    }

    #[test]
    fn simulates_colour_vision() {
        let red = Rgb(255, 0, 0);
        let protan = simulate_cvd(red, Cvd::Protan);
        assert_eq!(protan, Rgb(145, 142, 0));
        assert_eq!(
            simulate_cvd(Rgb(255, 255, 255), Cvd::Deutan),
            Rgb(255, 255, 255)
        );
        assert_eq!(simulate_cvd(Rgb(0, 0, 255), Cvd::Tritan).0, 0);
    }
}
