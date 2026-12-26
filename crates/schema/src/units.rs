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
