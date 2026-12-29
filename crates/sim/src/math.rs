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

/// The sine, pinned: `libm`'s, which uses only correctly rounded `+`, `-` and `*`, so the bits
/// are the same on every target. 0 for a non-finite input.
#[must_use]
pub fn sin(x: f64) -> f64 {
    if x.is_finite() { libm::sin(x) } else { 0.0 }
}

/// The cosine, pinned like [`sin`].
#[must_use]
pub fn cos(x: f64) -> f64 {
    if x.is_finite() { libm::cos(x) } else { 0.0 }
}

#[must_use]
pub fn tan(x: f64) -> f64 {
    libm::tan(x)
}

#[must_use]
pub fn asin(x: f64) -> f64 {
    libm::asin(x)
}

#[must_use]
pub fn acos(x: f64) -> f64 {
    libm::acos(x)
}

#[must_use]
pub fn atan(x: f64) -> f64 {
    libm::atan(x)
}

#[must_use]
pub fn atan2(y: f64, x: f64) -> f64 {
    libm::atan2(y, x)
}

#[must_use]
pub fn sinh(x: f64) -> f64 {
    libm::sinh(x)
}

#[must_use]
pub fn cosh(x: f64) -> f64 {
    libm::cosh(x)
}

#[must_use]
pub fn tanh(x: f64) -> f64 {
    libm::tanh(x)
}

#[must_use]
pub fn asinh(x: f64) -> f64 {
    libm::asinh(x)
}

#[must_use]
pub fn acosh(x: f64) -> f64 {
    libm::acosh(x)
}

#[must_use]
pub fn atanh(x: f64) -> f64 {
    libm::atanh(x)
}

#[must_use]
pub fn exp(x: f64) -> f64 {
    libm::exp(x)
}

#[must_use]
pub fn exp2(x: f64) -> f64 {
    libm::exp2(x)
}

#[must_use]
pub fn exp_m1(x: f64) -> f64 {
    libm::expm1(x)
}

#[must_use]
pub fn ln(x: f64) -> f64 {
    libm::log(x)
}

#[must_use]
pub fn log2(x: f64) -> f64 {
    libm::log2(x)
}

#[must_use]
pub fn log10(x: f64) -> f64 {
    libm::log10(x)
}

#[must_use]
pub fn ln_1p(x: f64) -> f64 {
    libm::log1p(x)
}

#[must_use]
pub fn pow(x: f64, y: f64) -> f64 {
    libm::pow(x, y)
}

#[must_use]
pub fn cbrt(x: f64) -> f64 {
    libm::cbrt(x)
}

#[must_use]
pub fn hypot(x: f64, y: f64) -> f64 {
    libm::hypot(x, y)
}

/// The remainder of `x / y` truncated towards zero, with the sign of `x` (C's `fmod`).
#[must_use]
pub fn rem(x: f64, y: f64) -> f64 {
    libm::fmod(x, y)
}

/// The integer part of `|x|` for `|x| < 2^32`, read from the bits, so no float cast rounds it.
fn magnitude(x: f64) -> u32 {
    let bits = x.to_bits();
    let exponent = (bits >> 52) & 0x7FF;
    if exponent < 1023 {
        return 0;
    }
    let mantissa = (bits & ((1 << 52) - 1)) + (1 << 52);
    u32::try_from(mantissa >> (52 - (exponent - 1023))).unwrap_or(u32::MAX)
}

/// `x` truncated towards zero and saturated to `i32`, with 0 for NaN.
#[must_use]
pub fn to_i32_sat(x: f64) -> i32 {
    if x.is_nan() {
        0
    } else if x >= 2_147_483_647.0 {
        i32::MAX
    } else if x <= -2_147_483_648.0 {
        i32::MIN
    } else {
        let truncated = i32::try_from(magnitude(x)).unwrap_or(i32::MAX);
        if x.is_sign_negative() {
            -truncated
        } else {
            truncated
        }
    }
}

/// `x` truncated towards zero and saturated to `u32`, with 0 for NaN.
#[must_use]
pub fn to_u32_sat(x: f64) -> u32 {
    if x.is_nan() || x <= 0.0 {
        0
    } else if x >= 4_294_967_295.0 {
        u32::MAX
    } else {
        magnitude(x)
    }
}

/// An oscillator's value at a step: one sine period every `period` steps, computed from the
/// step modulo the period so it never drifts. 0 for a zero period.
#[must_use]
pub fn wave(step: u32, period: u32) -> f64 {
    if period == 0 {
        return 0.0;
    }
    sin(std::f64::consts::TAU * f64::from(step % period) / f64::from(period))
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

    // The A3 and ABI-13 tests. Every function in this file is checked against the golden table
    // in harness/corpus/math, so the table is the same file on every target.
    const GOLDEN: &str = include_str!("../../../harness/corpus/math/golden.txt");

    fn unary(name: &str) -> Option<fn(f64) -> f64> {
        Some(match name {
            "sin" => sin,
            "cos" => cos,
            "tan" => tan,
            "asin" => asin,
            "acos" => acos,
            "atan" => atan,
            "sinh" => sinh,
            "cosh" => cosh,
            "tanh" => tanh,
            "asinh" => asinh,
            "acosh" => acosh,
            "atanh" => atanh,
            "exp" => exp,
            "exp2" => exp2,
            "exp_m1" => exp_m1,
            "ln" => ln,
            "log2" => log2,
            "log10" => log10,
            "ln_1p" => ln_1p,
            "cbrt" => cbrt,
            "sign" => sign,
            _ => return None,
        })
    }

    fn binary(name: &str) -> Option<fn(f64, f64) -> f64> {
        Some(match name {
            "atan2" => atan2,
            "pow" => pow,
            "hypot" => hypot,
            "rem" => rem,
            "min" => min,
            "max" => max,
            _ => return None,
        })
    }

    fn bits(hex: &str) -> u64 {
        u64::from_str_radix(hex, 16).unwrap()
    }

    fn arg(hex: &str) -> f64 {
        f64::from_bits(bits(hex))
    }

    /// Checks one golden line, returning the function it names.
    fn check(line: &str) -> String {
        let fields: Vec<&str> = line.split_whitespace().collect();
        let (name, args, expected) = (
            fields[0],
            &fields[1..fields.len() - 1],
            fields[fields.len() - 1],
        );
        let got = match (args.len(), name) {
            (1, "to_i32_sat") => u64::from(to_i32_sat(arg(args[0])).cast_unsigned()),
            (1, "to_u32_sat") => u64::from(to_u32_sat(arg(args[0]))),
            (1, _) => unary(name).unwrap()(arg(args[0])).to_bits(),
            (2, _) => binary(name).unwrap()(arg(args[0]), arg(args[1])).to_bits(),
            (3, "clamp") => clamp(arg(args[0]), arg(args[1]), arg(args[2])).to_bits(),
            _ => panic!("unknown golden line {line}"),
        };
        assert_eq!(got, bits(expected), "{line}");
        name.to_owned()
    }

    #[test]
    fn every_function_matches_its_golden_bit_patterns() {
        let mut seen = std::collections::BTreeSet::new();
        let mut cases = 0;
        for line in GOLDEN.lines() {
            if line.starts_with('#') || line.trim().is_empty() {
                continue;
            }
            seen.insert(check(line));
            cases += 1;
        }
        assert!(cases > 1500, "{cases}");
        let every = [
            "sin",
            "cos",
            "tan",
            "asin",
            "acos",
            "atan",
            "atan2",
            "sinh",
            "cosh",
            "tanh",
            "asinh",
            "acosh",
            "atanh",
            "exp",
            "exp2",
            "exp_m1",
            "ln",
            "log2",
            "log10",
            "ln_1p",
            "pow",
            "cbrt",
            "hypot",
            "rem",
            "min",
            "max",
            "clamp",
            "sign",
            "to_i32_sat",
            "to_u32_sat",
        ];
        for name in every {
            assert!(seen.contains(name), "no golden rows for {name}");
        }
        assert_eq!(seen.len(), every.len());
    }

    #[test]
    fn the_golden_table_covers_signed_zeros_subnormals_and_the_level_bound() {
        for (name, input) in [
            ("sin", "0000000000000000"),
            ("sin", "8000000000000000"),
            ("sin", "0000000000000001"),
            ("sin", "40b0000000000000"),
            ("cos", "c0b0000000000000"),
            ("rem", "8000000000000000"),
            ("min", "8000000000000000"),
            ("sign", "8000000000000000"),
            ("to_i32_sat", "0000000000000001"),
        ] {
            let prefix = format!("{name} {input}");
            assert!(GOLDEN.lines().any(|l| l.starts_with(&prefix)), "{prefix}");
        }
    }

    #[test]
    fn saturating_casts_truncate_saturate_and_send_nan_to_zero() {
        assert_eq!(to_i32_sat(2.9), 2);
        assert_eq!(to_i32_sat(-2.9), -2);
        assert_eq!(to_i32_sat(1e10), i32::MAX);
        assert_eq!(to_i32_sat(f64::NEG_INFINITY), i32::MIN);
        assert_eq!(to_i32_sat(f64::NAN), 0);
        assert_eq!(to_u32_sat(-1.5), 0);
        assert_eq!(to_u32_sat(4_294_967_295.5), u32::MAX);
        assert_eq!(to_u32_sat(f64::INFINITY), u32::MAX);
        assert_eq!(to_u32_sat(f64::NAN), 0);
    }

    #[test]
    fn rem_is_fmod_with_the_sign_of_the_dividend() {
        assert_eq!(rem(5.5, 2.0).to_bits(), 1.5f64.to_bits());
        assert_eq!(rem(-5.5, 2.0).to_bits(), (-1.5f64).to_bits());
        assert_eq!(rem(5.5, -2.0).to_bits(), 1.5f64.to_bits());
        assert_eq!(rem(-0.0, 1.0).to_bits(), (-0.0f64).to_bits());
        assert_eq!(
            rem(4096.0, 0.1).to_bits(),
            libm::fmod(4096.0, 0.1).to_bits()
        );
    }

    #[test]
    fn an_oscillator_holds_its_amplitude_over_100000_steps() {
        for period in [4, 60, 97, 120, 1000] {
            let mut peak_first = 0.0;
            let mut peak_all = 0.0;
            for step in 0..100_000u32 {
                let v = wave(step, period);
                assert_eq!(
                    v.to_bits(),
                    wave(step % period, period).to_bits(),
                    "{step} {period}"
                );
                assert!(v.abs() <= 1.0);
                let phase = std::f64::consts::TAU * f64::from(step % period) / f64::from(period);
                assert!((v - libm::sin(phase)).abs() < 1e-12, "{step} {period}");
                peak_all = max(peak_all, v.abs());
                if step < period {
                    peak_first = max(peak_first, v.abs());
                }
            }
            assert_eq!(peak_all.to_bits(), peak_first.to_bits(), "{period}");
            assert_eq!(wave(0, period).to_bits(), 0);
        }
        assert!((wave(15, 60) - 1.0).abs() < 1e-15);
        assert!((wave(45, 60) + 1.0).abs() < 1e-15);
        assert!((wave(99_975, 60) - 1.0).abs() < 1e-15);
        assert_eq!(
            wave(u32::MAX, 60).to_bits(),
            wave(u32::MAX % 60, 60).to_bits()
        );
        assert_eq!(wave(7, 0).to_bits(), 0);
    }

    #[test]
    fn store_rounds_at_binary32_ties_to_even_and_keeps_subnormals() {
        let mut finite = Finite::default();
        let mut stored = |x: f64| S32::store(x, SITE, &mut finite).bits();
        let ulp = f64::from_bits(0x3E70_0000_0000_0000);
        assert_eq!(ulp.to_bits(), (1.0f64 / 16_777_216.0).to_bits());
        assert_eq!(stored(1.0 + ulp), 0x3F80_0000);
        assert_eq!(stored(1.0 + 3.0 * ulp), 0x3F80_0002);
        assert_eq!(
            stored(f64::from_bits((1.0 + ulp).to_bits() + 1)),
            0x3F80_0001
        );
        assert_eq!(stored(-(1.0 + ulp)), 0xBF80_0000);
        let tiny = f64::from_bits(0x36A0_0000_0000_0000);
        assert_eq!(stored(tiny), 0x0000_0001);
        assert_eq!(stored(tiny / 2.0), 0);
        assert_eq!(stored(-tiny / 2.0), 0);
        assert_eq!(stored(tiny * 1.5), 0x0000_0002);
        assert_eq!(
            stored(f64::from_bits((tiny / 2.0).to_bits() + 1)),
            0x0000_0001
        );
        assert_eq!(stored(-tiny), 0x8000_0001);
        assert_eq!(stored(f64::from_bits(1)), 0);
        assert_eq!(stored(-f64::from_bits(1)), 0);
        assert_eq!(stored(f64::from_bits(0x47EF_FFFF_E000_0000)), 0x7F7F_FFFF);
        assert_eq!(stored(f64::from_bits(0x47EF_FFFF_EFFF_FFFF)), 0x7F7F_FFFF);
        assert_eq!(finite.first(), None);
        assert_eq!(S32::from_bits(0x0000_0001).load().to_bits(), tiny.to_bits());
    }

    #[test]
    fn store_turns_nan_infinities_and_overflow_into_positive_zero_and_flags_them() {
        let cases = [
            f64::NAN,
            -f64::NAN,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::from_bits(0x47EF_FFFF_F000_0000),
            -f64::from_bits(0x47EF_FFFF_F000_0000),
            f64::MAX,
        ];
        for (i, x) in cases.into_iter().enumerate() {
            let mut finite = Finite::default();
            let site = Site {
                section: 2,
                index: u32::try_from(i).unwrap(),
            };
            assert_eq!(S32::store(x, site, &mut finite).bits(), 0, "{x}");
            assert_eq!(finite.first(), Some(site), "{x}");
            assert_eq!(S32::store(1.0, SITE, &mut finite).bits(), 0x3F80_0000);
            assert_eq!(finite.first(), Some(site));
        }
    }
}
