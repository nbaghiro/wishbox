//! Camera rigs per seat (kernel-contracts.md 5): simulation state where controls are
//! camera-relative, and a view the frame carries for the renderer.

use crate::math::{S32, Vec3};
use crate::seats::{Seat, SeatState};
use crate::world::Instance;

/// The canonical 2D viewport's half extents in world units.
pub const VIEW_HALF_WIDTH: f64 = 10.0;
pub const VIEW_HALF_HEIGHT: f64 = 5.625;

/// A seat's rig. Camera-fixed kinds (top-down and side) store nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Rig {
    pub yaw: S32,
    pub pitch: S32,
}

/// Whether a camera kind is camera-relative, so its rig is stored state.
#[must_use]
pub fn stored(camera: u8) -> bool {
    camera >= 3
}

/// The 48-byte `RigView` for one seat (abi-v1.md 7.2).
pub(crate) fn view(seat: &Seat, rig: Rig, camera: u8, target: Option<&Instance>) -> [u8; 48] {
    let mut out = [0u8; 48];
    out[0] = match seat.state {
        SeatState::Empty => 0,
        SeatState::Joined => 1,
        SeatState::Left => 2,
    };
    out[1] = seat.controller;
    out[2] = camera;
    out[3] = u8::from(stored(camera));
    out[4..8].copy_from_slice(&target.map_or(u32::MAX, |t| t.key).to_le_bytes());
    out[8..12].copy_from_slice(&rig.yaw.bits().to_le_bytes());
    out[12..16].copy_from_slice(&rig.pitch.bits().to_le_bytes());
    let pivot = target.map_or(Vec3::ZERO, |t| t.pos.load());
    for (n, v) in [pivot.x, pivot.y, pivot.z, VIEW_HALF_WIDTH, VIEW_HALF_HEIGHT]
        .into_iter()
        .enumerate()
    {
        out[16 + 4 * n..20 + 4 * n].copy_from_slice(&schema::f32_bits(v).to_le_bytes());
    }
    out[36] = target.map_or(0, |t| t.space);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_rig_view() {
        let v = view(&Seat::EMPTY, Rig::default(), 1, None);
        assert_eq!(v[0], 0);
        assert_eq!(v[2], 1);
        assert_eq!(v[3], 0);
        assert_eq!(&v[4..8], &[0xFF; 4]);
        assert_eq!(
            u32::from_le_bytes(v[28..32].try_into().unwrap()),
            0x4120_0000
        );
        assert!(stored(3));
        assert!(!stored(2));
    }
}
