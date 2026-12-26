//! `grid`: a body that moves one whole cell at a time toward the stronger axis of its intent.

use super::collide::{Motion, PhysicsMode};
use crate::math::{Vec3, sign};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Grid;

impl PhysicsMode for Grid {
    fn advance(&self, m: Motion) -> Motion {
        let vel = if m.intent.x.abs() >= m.intent.y.abs() {
            Vec3::new(sign(m.intent.x), 0.0, 0.0)
        } else {
            Vec3::new(0.0, sign(m.intent.y), 0.0)
        };
        let pos = m.pos + vel;
        Motion {
            pos: Vec3::new(pos.x.round_ties_even(), pos.y.round_ties_even(), pos.z),
            vel,
            ..m
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steps_one_cell_on_the_stronger_axis() {
        let at = |intent: Vec3| {
            Grid.advance(Motion {
                pos: Vec3::new(0.2, 0.0, 0.0),
                vel: Vec3::ZERO,
                intent,
                speed: 1.0,
            })
            .pos
        };
        assert_eq!(at(Vec3::new(0.9, 0.3, 0.0)), Vec3::new(1.0, 0.0, 0.0));
        assert_eq!(at(Vec3::new(0.1, -0.5, 0.0)), Vec3::new(0.0, -1.0, 0.0));
        assert_eq!(at(Vec3::ZERO), Vec3::ZERO);
    }
}
