//! Behaviours at run time: the Behaviours phase sets each body's desired direction. A seat's
//! hero follows its controls; a body with no owner and no behaviour stands still.

use super::controls::intent;
use crate::math::Vec3;
use crate::seats::{Seat, SeatState};
use crate::world::NO_OWNER;

/// The desired direction of a body owned by `owner`.
pub(crate) fn steer(owner: u8, seats: &[Seat]) -> Vec3 {
    if owner == NO_OWNER {
        return Vec3::ZERO;
    }
    match seats.get(usize::from(owner)) {
        Some(seat) if seat.state == SeatState::Joined => intent(&seat.latched),
        Some(_) | None => Vec3::ZERO,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::seats::Pad;

    #[test]
    fn follows_the_owner_seats_pad() {
        let mut seat = Seat::EMPTY;
        seat.latched = Pad([1, 0, 0, 0, 127, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(steer(0, &[seat]), Vec3::ZERO);
        seat.state = SeatState::Joined;
        assert_eq!(steer(0, &[seat]), Vec3::new(1.0, 0.0, 0.0));
        assert_eq!(steer(NO_OWNER, &[seat]), Vec3::ZERO);
        assert_eq!(steer(4, &[seat]), Vec3::ZERO);
    }
}
