//! `plat2d`: side-on movement with gravity down to the ground at y = 0.

use super::collide::{Motion, PhysicsMode};
use crate::math::{Vec3, max};

/// Gravity in units per step per step.
pub const GRAVITY: f64 = 0.05;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Plat2d;

impl PhysicsMode for Plat2d {
    fn advance(&self, m: Motion) -> Motion {
        let mut vel = Vec3::new(m.intent.x * m.speed, m.vel.y - GRAVITY, 0.0);
        let mut pos = m.pos + vel;
        if pos.y < 0.0 {
            pos.y = 0.0;
            vel.y = max(vel.y, 0.0);
        }
        Motion { pos, vel, ..m }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn falls_to_the_ground_and_runs_along_it() {
        let mut m = Motion {
            pos: Vec3::new(0.0, 0.1, 0.0),
            vel: Vec3::ZERO,
            intent: Vec3::new(1.0, 0.0, 0.0),
            speed: 1.0,
        };
        m = Plat2d.advance(m);
        assert_eq!(m.pos.x.to_bits(), 1f64.to_bits());
        assert!(m.vel.y < 0.0);
        for _ in 0..3 {
            m = Plat2d.advance(m);
        }
        assert_eq!(m.pos.y.to_bits(), 0f64.to_bits());
        assert_eq!(m.vel.y.to_bits(), 0f64.to_bits());
    }
}
