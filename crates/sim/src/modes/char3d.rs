//! `char3d`: a character on the ground plane of a 3D space; the pad's y axis is forward (-z).

use super::collide::{Motion, PhysicsMode};
use crate::math::Vec3;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Char3d;

impl PhysicsMode for Char3d {
    fn advance(&self, m: Motion) -> Motion {
        let vel = Vec3::new(m.intent.x, 0.0, -m.intent.y) * m.speed;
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
    fn walks_on_the_ground_plane() {
        let out = Char3d.advance(Motion {
            pos: Vec3::ZERO,
            vel: Vec3::ZERO,
            intent: Vec3::new(1.0, 1.0, 0.0),
            speed: 1.0,
        });
        assert_eq!(out.pos, Vec3::new(1.0, 0.0, -1.0));
    }
}
