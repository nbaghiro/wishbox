//! The float rule (abi-v1.md 2): f64 compute types, f32 storage types, and the helpers whose
//! results are pinned on every target. Nothing else in `sim` declares a float field.

use std::ops::{Add, Mul, Sub};

/// Where a stored value lives: the state section (abi-v1.md 9.2) and the record index.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Site {
    pub section: u16,
    pub index: u32,
}

/// The sticky finiteness flag: the first non-finite write of a step (abi-v1.md 2.5).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Finite {
    first: Option<Site>,
}

impl Finite {
    #[must_use]
    pub fn first(&self) -> Option<Site> {
        self.first
    }

    pub fn clear(&mut self) {
        self.first = None;
    }

    fn record(&mut self, site: Site) {
        if self.first.is_none() {
            self.first = Some(site);
        }
    }
}

/// A stored binary32: no arithmetic, only [`S32::load`] and [`S32::store`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct S32(u32);

impl S32 {
    pub const ZERO: S32 = S32(0);

    /// Rounds once to binary32. A non-finite result is stored as `+0.0` and recorded; `-0.0`
    /// is stored as `+0.0` and not recorded.
    #[must_use]
    pub fn store(x: f64, site: Site, finite: &mut Finite) -> S32 {
        let bits = schema::f32_bits(x);
        if (bits >> 23) & 0xFF == 0xFF {
            finite.record(site);
            return S32::ZERO;
        }
        if bits == 0x8000_0000 {
            return S32::ZERO;
        }
        S32(bits)
    }

    #[must_use]
    pub fn load(self) -> f64 {
        schema::f32_value(self.0)
    }

    #[must_use]
    pub fn bits(self) -> u32 {
        self.0
    }

    /// A stored value read back from trusted bits: a recipe constant or a snapshot field that
    /// [`S32::check`] passed.
    #[must_use]
    pub fn from_bits(bits: u32) -> S32 {
        S32(bits)
    }

    /// Whether bits are a value `store` could have written: finite and not `-0.0`.
    #[must_use]
    pub fn check(bits: u32) -> bool {
        (bits >> 23) & 0xFF != 0xFF && bits != 0x8000_0000
    }
}

/// Three f64s for compute.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    pub const ZERO: Vec3 = Vec3 {
        x: 0.0,
        y: 0.0,
        z: 0.0,
    };

    #[must_use]
    pub fn new(x: f64, y: f64, z: f64) -> Vec3 {
        Vec3 { x, y, z }
    }
}

impl Add for Vec3 {
    type Output = Vec3;
    fn add(self, o: Vec3) -> Vec3 {
        Vec3::new(self.x + o.x, self.y + o.y, self.z + o.z)
    }
}

impl Sub for Vec3 {
    type Output = Vec3;
    fn sub(self, o: Vec3) -> Vec3 {
        Vec3::new(self.x - o.x, self.y - o.y, self.z - o.z)
    }
}

impl Mul<f64> for Vec3 {
    type Output = Vec3;
    fn mul(self, k: f64) -> Vec3 {
        Vec3::new(self.x * k, self.y * k, self.z * k)
    }
}

/// Three stored binary32s, 12 bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(C)]
pub struct SVec3 {
    pub x: S32,
    pub y: S32,
    pub z: S32,
}

impl SVec3 {
    pub const ZERO: SVec3 = SVec3 {
        x: S32::ZERO,
        y: S32::ZERO,
        z: S32::ZERO,
    };

    #[must_use]
    pub fn store(v: Vec3, site: Site, finite: &mut Finite) -> SVec3 {
        SVec3 {
            x: S32::store(v.x, site, finite),
            y: S32::store(v.y, site, finite),
            z: S32::store(v.z, site, finite),
        }
    }

    #[must_use]
    pub fn load(self) -> Vec3 {
        Vec3::new(self.x.load(), self.y.load(), self.z.load())
    }

    #[must_use]
    pub fn bits(self) -> [u32; 3] {
        [self.x.bits(), self.y.bits(), self.z.bits()]
    }

    #[must_use]
    pub fn from_bits(bits: [u32; 3]) -> SVec3 {
        SVec3 {
            x: S32::from_bits(bits[0]),
            y: S32::from_bits(bits[1]),
            z: S32::from_bits(bits[2]),
        }
    }
}

/// The smaller of two values; `-0.0` and `+0.0` compare equal and the first is kept.
#[must_use]
pub fn min(a: f64, b: f64) -> f64 {
    if b < a { b } else { a }
}

/// The larger of two values; `-0.0` and `+0.0` compare equal and the first is kept.
#[must_use]
pub fn max(a: f64, b: f64) -> f64 {
    if b > a { b } else { a }
}

/// `x` limited to `[lo, hi]`.
#[must_use]
pub fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    min(max(x, lo), hi)
}

/// -1, 0 or 1, with 0 for either zero and for NaN.
#[must_use]
pub fn sign(x: f64) -> f64 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        0.0
    }
}

const PIO2_HI: f64 = 1.570_796_326_734_125_6;
const PIO2_LO: f64 = 6.077_100_506_506_192e-11;

/// `x` reduced to `[-pi/4, pi/4]` and the quadrant it came from, by Cody-Waite with a two-part
/// pi/2. Every operation is a correctly rounded `+`, `-` or `*`, so the result is the same on
/// every target.
fn reduce(x: f64) -> (f64, u8) {
    let turns = (x * std::f64::consts::FRAC_2_PI).round_ties_even();
    let rest = (x - turns * PIO2_HI) - turns * PIO2_LO;
    let m = turns - 4.0 * (turns * 0.25).floor();
    let quadrant = if m < 0.5 {
        0
    } else if m < 1.5 {
        1
    } else if m < 2.5 {
        2
    } else {
        3
    };
    (rest, quadrant)
}

fn sin_kernel(x: f64) -> f64 {
    let z = x * x;
    let p = -1.666_666_666_666_663_2e-1
        + z * (8.333_333_333_322_49e-3
            + z * (-1.984_126_982_985_795e-4
                + z * (2.755_731_370_707_007e-6
                    + z * (-2.505_076_025_340_686_3e-8 + z * 1.589_690_995_211_55e-10))));
    x + x * z * p
}

fn cos_kernel(x: f64) -> f64 {
    let z = x * x;
    let p = 4.166_666_666_666_66e-2
        + z * (-1.388_888_888_887_411e-3
            + z * (2.480_158_728_947_673e-5
                + z * (-2.755_731_435_139_066_3e-7
                    + z * (2.087_572_321_298_175e-9 + z * -1.135_964_755_778_819_5e-11))));
    1.0 - 0.5 * z + z * z * p
}

/// The sine, pinned: the same bits on every target, 0 for a non-finite input.
#[must_use]
pub fn sin(x: f64) -> f64 {
    if !x.is_finite() {
        return 0.0;
    }
    let (r, q) = reduce(x);
    match q {
        0 => sin_kernel(r),
        1 => cos_kernel(r),
        2 => -sin_kernel(r),
        _ => -cos_kernel(r),
    }
}

/// The cosine, pinned like [`sin`].
#[must_use]
pub fn cos(x: f64) -> f64 {
    if !x.is_finite() {
        return 0.0;
    }
    let (r, q) = reduce(x);
    match q {
        0 => cos_kernel(r),
        1 => -sin_kernel(r),
        2 => -cos_kernel(r),
        _ => sin_kernel(r),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SITE: Site = Site {
        section: 3,
        index: 7,
    };

    #[test]
    fn stores_finite_values_and_flags_the_first_bad_one() {
        let mut finite = Finite::default();
        assert_eq!(S32::store(1.5, SITE, &mut finite).load(), 1.5);
        assert_eq!(S32::store(-0.0, SITE, &mut finite).bits(), 0);
        assert_eq!(finite.first(), None);
        assert_eq!(S32::store(f64::NAN, SITE, &mut finite), S32::ZERO);
        let later = Site {
            section: 4,
            index: 0,
        };
        assert_eq!(S32::store(1e300, later, &mut finite), S32::ZERO);
        assert_eq!(finite.first(), Some(SITE));
        finite.clear();
        assert_eq!(finite.first(), None);
        assert!(S32::check(0x3F80_0000));
        assert!(!S32::check(0x8000_0000));
        assert!(!S32::check(0x7F80_0000));
        assert_eq!(S32::from_bits(0x3F80_0000).load(), 1.0);
    }

    #[test]
    fn computes_in_f64_and_stores_vectors() {
        let mut finite = Finite::default();
        let v = Vec3::new(1.0, 2.0, 3.0) + Vec3::new(0.5, 0.5, 0.5) - Vec3::ZERO;
        let stored = SVec3::store(v * 2.0, SITE, &mut finite);
        assert_eq!(stored.load(), Vec3::new(3.0, 5.0, 7.0));
        assert_eq!(SVec3::from_bits(stored.bits()), stored);
        assert_eq!(SVec3::ZERO.load(), Vec3::ZERO);
        assert_eq!(std::mem::size_of::<SVec3>(), 12);
    }

    #[test]
    fn pins_min_max_clamp_and_sign() {
        assert_eq!(min(1.0, 2.0), 1.0);
        assert_eq!(min(2.0, 1.0), 1.0);
        assert_eq!(max(1.0, 2.0), 2.0);
        assert_eq!(max(2.0, 1.0), 2.0);
        assert_eq!(min(-0.0, 0.0).to_bits(), (-0.0f64).to_bits());
        assert_eq!(clamp(5.0, 0.0, 3.0), 3.0);
        assert_eq!(clamp(-5.0, 0.0, 3.0), 0.0);
        assert_eq!(sign(2.0), 1.0);
        assert_eq!(sign(-2.0), -1.0);
        assert_eq!(sign(-0.0), 0.0);
        assert_eq!(sign(f64::NAN), 0.0);
    }
}
