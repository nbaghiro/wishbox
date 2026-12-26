//! The kernel modes and the collision contract between them (kernel-contracts.md 2 and 3).
//! One field per mode, dispatched by a `match` on [`ModeId`] with no wildcard arm.

use super::{char3d::Char3d, free2d::Free2d, grid::Grid, none::Still, path::Path, plat2d::Plat2d};
use crate::math::Vec3;
use crate::step::{Fault, FaultKind};
use schema::ModeId;

/// A body's motion for one Movement phase, in compute form.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Motion {
    pub pos: Vec3,
    pub vel: Vec3,
    /// The desired direction from controls and behaviours, each axis in -1 to 1.
    pub intent: Vec3,
    /// Units per step at full intent.
    pub speed: f64,
}

/// What every kernel mode does in the Movement phase.
pub trait PhysicsMode {
    /// The motion after one step.
    fn advance(&self, m: Motion) -> Motion;
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Modes {
    none: Still,
    path: Path,
    grid: Grid,
    plat2d: Plat2d,
    free2d: Free2d,
    char3d: Char3d,
}

impl Modes {
    /// Moves one body by its mode.
    ///
    /// # Errors
    ///
    /// `Internal` for a mode this build doesn't carry, which `load` already refuses.
    pub fn advance(&self, mode: ModeId, m: Motion) -> Result<Motion, Fault> {
        match mode {
            ModeId::None => Ok(self.none.advance(m)),
            ModeId::Path => Ok(self.path.advance(m)),
            ModeId::Grid => Ok(self.grid.advance(m)),
            ModeId::Plat2d => Ok(self.plat2d.advance(m)),
            ModeId::Free2d => Ok(self.free2d.advance(m)),
            ModeId::Char3d => Ok(self.char3d.advance(m)),
            ModeId::Vehicle
            | ModeId::Forces
            | ModeId::Ballistic
            | ModeId::Rigid
            | ModeId::Rope
            | ModeId::Rapier2d
            | ModeId::Rapier3d => Err(Fault::new(FaultKind::Internal, u32::from(mode as u8), 0)),
        }
    }
}

/// Whether two boxes, each a centre and half extents, overlap.
#[must_use]
pub fn overlaps(a: Vec3, a_half: Vec3, b: Vec3, b_half: Vec3) -> bool {
    (a.x - b.x).abs() <= a_half.x + b_half.x
        && (a.y - b.y).abs() <= a_half.y + b_half.y
        && (a.z - b.z).abs() <= a_half.z + b_half.z
}

#[cfg(test)]
mod tests {
    use super::*;

    fn motion(intent: Vec3) -> Motion {
        Motion {
            pos: Vec3::new(0.0, 1.0, 0.0),
            vel: Vec3::ZERO,
            intent,
            speed: 0.5,
        }
    }

    #[test]
    fn dispatches_every_ready_mode_and_refuses_the_rest() {
        let modes = Modes::default();
        let right = Vec3::new(1.0, 0.0, 0.0);
        for mode in [
            ModeId::None,
            ModeId::Path,
            ModeId::Grid,
            ModeId::Plat2d,
            ModeId::Free2d,
            ModeId::Char3d,
        ] {
            assert!(modes.advance(mode, motion(right)).is_ok(), "{mode:?}");
        }
        for mode in &ModeId::ALL[6..] {
            assert_eq!(
                modes.advance(*mode, motion(right)).unwrap_err().kind,
                FaultKind::Internal
            );
        }
    }

    #[test]
    fn tests_box_overlap() {
        let one = Vec3::new(0.5, 0.5, 0.5);
        assert!(overlaps(Vec3::ZERO, one, Vec3::new(1.0, 0.0, 0.0), one));
        assert!(!overlaps(Vec3::ZERO, one, Vec3::new(1.5, 0.0, 0.0), one));
        assert!(!overlaps(Vec3::ZERO, one, Vec3::new(0.0, 2.0, 0.0), one));
        assert!(!overlaps(Vec3::ZERO, one, Vec3::new(0.0, 0.0, 2.0), one));
    }
}
