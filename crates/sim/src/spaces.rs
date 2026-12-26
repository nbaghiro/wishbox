//! Spaces: one static layer each, immutable after load (kernel-contracts.md 2.2), and their
//! resolved anchors.

use crate::math::{SVec3, Vec3};
use schema::{BinarySpace, SpaceKind};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Space {
    pub kind: SpaceKind,
    anchors: Vec<SVec3>,
}

impl Space {
    pub(crate) fn compile(space: &BinarySpace) -> Space {
        Space {
            kind: space.kind,
            anchors: space.anchors.iter().map(|a| SVec3::from_bits(*a)).collect(),
        }
    }

    /// An anchor's position, or the origin for an index the space doesn't have.
    #[must_use]
    pub fn anchor(&self, index: u8) -> Vec3 {
        self.anchors
            .get(usize::from(index))
            .map_or(Vec3::ZERO, |a| a.load())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_anchor_positions() {
        let space = Space::compile(&BinarySpace {
            kind: SpaceKind::Free,
            anchors: vec![[0x3F80_0000, 0, 0x4000_0000]],
        });
        assert_eq!(space.kind, SpaceKind::Free);
        assert_eq!(space.anchor(0), Vec3::new(1.0, 0.0, 2.0));
        assert_eq!(space.anchor(3), Vec3::ZERO);
    }
}
