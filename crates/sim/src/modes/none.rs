//! `none`: a body that never moves on its own.

use super::collide::{Motion, PhysicsMode};
use crate::math::Vec3;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Still;

impl PhysicsMode for Still {
    fn advance(&self, m: Motion) -> Motion {
        Motion {
            vel: Vec3::ZERO,
            ..m
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_where_it_is() {
        let m = Motion {
            pos: Vec3::new(1.0, 2.0, 3.0),
            vel: Vec3::new(1.0, 0.0, 0.0),
            intent: Vec3::new(1.0, 1.0, 0.0),
            speed: 1.0,
        };
        let out = Still.advance(m);
        assert_eq!((out.pos, out.vel), (m.pos, Vec3::ZERO));
    }
}
