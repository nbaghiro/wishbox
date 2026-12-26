//! `path`: a body that runs along its path, here the x axis, forward or back by its intent.

use super::collide::{Motion, PhysicsMode};
use crate::math::{Vec3, sign};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Path;

impl PhysicsMode for Path {
    fn advance(&self, m: Motion) -> Motion {
        let vel = Vec3::new(sign(m.intent.x) * m.speed, 0.0, 0.0);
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
    fn runs_along_the_path() {
        let out = Path.advance(Motion {
            pos: Vec3::ZERO,
            vel: Vec3::ZERO,
            intent: Vec3::new(-0.2, 1.0, 0.0),
            speed: 3.0,
        });
        assert_eq!(out.pos, Vec3::new(-3.0, 0.0, 0.0));
    }
}
