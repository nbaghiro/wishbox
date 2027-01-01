//! World units and quantity tags (kernel-contracts.md 1).
//!
//! Every numeric stop carries a quantity tag (kernel-contracts.md 1.6 item 4):
//!
//! ```
//! use schema::{QuantityTag, Stop};
//!
//! let walk = Stop::new(QuantityTag::Speed, 4.5);
//! assert_eq!(walk.tag(), QuantityTag::Speed);
//! assert!((walk.value() - 4.5).abs() < 1e-9);
//! assert!(walk.tag().contains(walk.value()));
//! ```
//!
//! and a numeric stop with no tag doesn't type-check:
//!
//! ```compile_fail
//! let walk = schema::Stop::new(4.5);
//! ```
//!
//! ```compile_fail
//! let walk: schema::Stop = 4.5.into();
//! ```
//!
//! ```compile_fail
//! let walk: schema::Stop = schema::Stop::from(4.5_f64);
//! ```
//!
//! The tags and their plausible ranges in units are kernel-contracts.md 1.6's table, and every
//! range spans less than a factor of 48, so a length left in pixels lies outside its tag:
//!
//! ```
//! use schema::QuantityTag;
//!
//! let table = [
//!     ("size", Some((0.1, 4.0))),
//!     ("reach", Some((0.5, 20.0))),
//!     ("extent", Some((4.0, 180.0))),
//!     ("speed", Some((0.5, 23.0))),
//!     ("launch", Some((2.0, 60.0))),
//!     ("accel", Some((2.0, 90.0))),
//!     ("time", None),
//!     ("count", None),
//!     ("ratio", None),
//!     ("angle", None),
//! ];
//! let mut names: Vec<&str> = QuantityTag::ALL.iter().map(|t| t.name()).collect();
//! names.sort_unstable();
//! let mut want: Vec<&str> = table.iter().map(|(n, _)| *n).collect();
//! want.sort_unstable();
//! assert_eq!(names, want);
//! for (name, range) in table {
//!     let tag = QuantityTag::from_name(name).unwrap();
//!     assert_eq!(tag.range(), range, "{name}");
//!     assert_eq!(QuantityTag::from_u8(tag as u8), Some(tag));
//!     if let Some((low, high)) = range {
//!         assert!(high < 48.0 * low, "{name}");
//!         assert!(tag.contains(low) && tag.contains(high), "{name}");
//!         assert!(!tag.contains(high * 1.01) && !tag.contains(low * 0.99), "{name}");
//!     } else {
//!         assert!(tag.contains(0.02) && tag.contains(5000.0), "{name}");
//!     }
//! }
//! let tag = |name| QuantityTag::from_name(name).unwrap();
//! assert!(tag("speed").contains(4.5) && !tag("speed").contains(220.0));
//! assert!(tag("reach").contains(3.0) && !tag("reach").contains(150.0));
//! assert!(tag("size").contains(0.4) && !tag("size").contains(18.0));
//! assert!(tag("extent").contains(37.5) && !tag("extent").contains(1800.0));
//! ```

/// The quantity a numeric stop measures (kernel-contracts.md 1.6).
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum QuantityTag {
    Size = 0,
    Reach = 1,
    Extent = 2,
    Speed = 3,
    Launch = 4,
    Accel = 5,
    Time = 6,
    Count = 7,
    Ratio = 8,
    Angle = 9,
}

impl QuantityTag {
    pub const ALL: [QuantityTag; 10] = [
        QuantityTag::Size,
        QuantityTag::Reach,
        QuantityTag::Extent,
        QuantityTag::Speed,
        QuantityTag::Launch,
        QuantityTag::Accel,
        QuantityTag::Time,
        QuantityTag::Count,
        QuantityTag::Ratio,
        QuantityTag::Angle,
    ];

    /// The tag's name in the registry.
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            QuantityTag::Size => "size",
            QuantityTag::Reach => "reach",
            QuantityTag::Extent => "extent",
            QuantityTag::Speed => "speed",
            QuantityTag::Launch => "launch",
            QuantityTag::Accel => "accel",
            QuantityTag::Time => "time",
            QuantityTag::Count => "count",
            QuantityTag::Ratio => "ratio",
            QuantityTag::Angle => "angle",
        }
    }

    /// The tag with this name.
    #[must_use]
    pub fn from_name(name: &str) -> Option<QuantityTag> {
        QuantityTag::ALL.into_iter().find(|t| t.name() == name)
    }

    /// The tag with this discriminant.
    #[must_use]
    pub fn from_u8(n: u8) -> Option<QuantityTag> {
        QuantityTag::ALL.into_iter().find(|t| *t as u8 == n)
    }

    /// The plausible range in units, or `None` for a tag with no unit check.
    #[must_use]
    pub fn range(self) -> Option<(f64, f64)> {
        match self {
            QuantityTag::Size => Some((0.1, 4.0)),
            QuantityTag::Reach => Some((0.5, 20.0)),
            QuantityTag::Extent => Some((4.0, 180.0)),
            QuantityTag::Speed => Some((0.5, 23.0)),
            QuantityTag::Launch => Some((2.0, 60.0)),
            QuantityTag::Accel => Some((2.0, 90.0)),
            QuantityTag::Time | QuantityTag::Count | QuantityTag::Ratio | QuantityTag::Angle => {
                None
            }
        }
    }

    /// Whether a value lies inside the tag's plausible range.
    #[must_use]
    pub fn contains(self, value: f64) -> bool {
        match self.range() {
            Some((low, high)) => (low..=high).contains(&value),
            None => value.is_finite(),
        }
    }
}

/// A numeric stop and the quantity it measures.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Stop {
    tag: QuantityTag,
    value: f64,
}

impl Stop {
    #[must_use]
    pub fn new(tag: QuantityTag, value: f64) -> Stop {
        Stop { tag, value }
    }

    #[must_use]
    pub fn tag(self) -> QuantityTag {
        self.tag
    }

    #[must_use]
    pub fn value(self) -> f64 {
        self.value
    }
}

/// Simulation steps per second.
pub const STEPS_PER_SECOND: u32 = 60;

/// The level bound on each axis, in world units.
pub const LEVEL_BOUND: f64 = 4096.0;

/// A per-second quantity as the amount one step adds.
#[must_use]
pub fn per_step(per_second: f64) -> f64 {
    per_second / f64::from(STEPS_PER_SECOND)
}

/// Whether a coordinate lies inside the level bound.
#[must_use]
pub fn in_level(coordinate: f64) -> bool {
    coordinate.abs() <= LEVEL_BOUND
}

fn round_shift(v: u64, shift: u32) -> u64 {
    if shift == 0 {
        return v;
    }
    if shift >= 64 {
        return 0;
    }
    let kept = v >> shift;
    let rest = v & ((1u64 << shift) - 1);
    let half = 1u64 << (shift - 1);
    if rest > half || (rest == half && kept & 1 == 1) {
        kept + 1
    } else {
        kept
    }
}

/// The bits of `x` rounded to binary32 with round-to-nearest-even, the demotion WebAssembly and
/// Rust both use, written out so no float cast is needed (abi-v1.md 2.1).
#[must_use]
pub fn f32_bits(x: f64) -> u32 {
    let bits = x.to_bits();
    let sign = if bits >> 63 == 1 { 0x8000_0000 } else { 0 };
    let exp = i32::try_from((bits >> 52) & 0x7FF).unwrap_or(0);
    let mantissa = bits & ((1u64 << 52) - 1);
    if exp == 0x7FF {
        return sign
            | if mantissa == 0 {
                0x7F80_0000
            } else {
                0x7FC0_0000
            };
    }
    if exp == 0 {
        return sign;
    }
    let full = mantissa | (1u64 << 52);
    let biased = exp - 1023 + 127;
    if biased >= 0xFF {
        return sign | 0x7F80_0000;
    }
    let packed = if biased <= 0 {
        round_shift(full, u32::try_from(30 - biased).unwrap_or(64))
    } else {
        let rounded = round_shift(full, 29);
        (u64::from(biased.unsigned_abs()) << 23) + rounded - (1u64 << 23)
    };
    sign | u32::try_from(packed).unwrap_or(0x7F80_0000)
}

/// The value a binary32 bit pattern holds, widened exactly.
#[must_use]
pub fn f32_value(bits: u32) -> f64 {
    f64::from(f32::from_bits(bits))
}

/// A whole number from 0 to 65,535, or `None` for anything else.
#[must_use]
pub fn whole(n: f64) -> Option<u16> {
    if n.trunc().to_bits() != n.to_bits() || !(0.0..=65_535.0).contains(&n) {
        return None;
    }
    let shift = u32::try_from(1075 - ((n.to_bits() >> 52) & 0x7FF)).unwrap_or(u32::MAX);
    let mantissa = (n.to_bits() & ((1u64 << 52) - 1)) + (1u64 << 52);
    u16::try_from(mantissa.checked_shr(shift).unwrap_or(0)).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_per_second_to_per_step() {
        assert_eq!(per_step(-60.0).to_bits(), (-1.0f64).to_bits());
        assert!(in_level(-4096.0));
        assert!(!in_level(4097.0));
    }

    #[test]
    fn reads_whole_numbers_from_0_to_65535() {
        for (n, want) in [
            (0.0, 0),
            (-0.0, 0),
            (1.0, 1),
            (2.0, 2),
            (3.0, 3),
            (255.0, 255),
            (256.0, 256),
            (1024.0, 1024),
            (12_345.0, 12_345),
            (65_534.0, 65_534),
            (65_535.0, 65_535),
        ] {
            assert_eq!(whole(n), Some(want), "{want}");
        }
        for n in [
            0.5,
            1.5,
            65_535.5,
            65_536.0,
            -1.0,
            -0.5,
            1e300,
            f64::MIN_POSITIVE,
            f64::INFINITY,
            f64::NAN,
        ] {
            assert_eq!(whole(n), None);
        }
    }
}
