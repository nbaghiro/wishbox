//! `free2d`: top-down movement in the x-y plane at the template's speed.

use super::collide::{Motion, PhysicsMode};
use crate::math::Vec3;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Free2d;

impl PhysicsMode for Free2d {
    fn advance(&self, m: Motion) -> Motion {
        let vel = Vec3::new(m.intent.x, m.intent.y, 0.0) * m.speed;
        Motion {
            pos: m.pos + vel,
            vel,
            ..m
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_in_the_plane_at_speed() {
        let out = Free2d.advance(Motion {
            pos: Vec3::ZERO,
            vel: Vec3::ZERO,
            intent: Vec3::new(1.0, -0.5, 1.0),
            speed: 2.0,
        });
        assert_eq!(out.pos, Vec3::new(2.0, -1.0, 0.0));
        assert_eq!(out.vel, out.pos);
    }
}
