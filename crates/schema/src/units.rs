//! World units and quantity tags (kernel-contracts.md 1).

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
    if n.trunc().to_bits() == n.to_bits() && (0.0..=65_535.0).contains(&n) {
        format!("{n}").parse().ok()
    } else {
        None
    }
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
}
