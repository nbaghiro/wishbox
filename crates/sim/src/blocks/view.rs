//! The View block's widget state for the frame: here the end card, once the round ends.

use super::outcome::{Outcome, Status};
use crate::seats::{Seat, SeatState};

/// `EndView` (8 bytes): the step the round ended.
pub(crate) fn end_view(end_step: u32) -> [u8; 8] {
    let mut out = [0u8; 8];
    out[..4].copy_from_slice(&end_step.to_le_bytes());
    out
}

/// One `EndSeat` per seat (8 bytes each): result, place and side.
pub(crate) fn end_seats(outcome: &Outcome, seats: &[Seat]) -> Vec<[u8; 8]> {
    seats
        .iter()
        .enumerate()
        .map(|(n, seat)| {
            let side = if outcome.sides.len() == 1 { 0 } else { n };
            let s = outcome.sides.get(side);
            let result = match (seat.state, s.map(|s| s.status)) {
                (SeatState::Left, _) => 4,
                (_, Some(Status::Won)) => 1,
                (_, Some(Status::Lost | Status::Out)) => 2,
                (_, Some(Status::Playing) | None) => 0,
            };
            let mut out = [0u8; 8];
            out[0] = result;
            out[1] = s.map_or(0xFF, |s| s.place);
            out[2] = u8::try_from(side).unwrap_or(0xFF);
            out[3] = 0xFF;
            out
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::blocks::outcome::Side;
    use schema::Sides;

    #[test]
    fn writes_the_end_card() {
        assert_eq!(end_view(9)[0], 9);
        let mut outcome = Outcome::new(Sides::EachPlayer, 3);
        outcome.sides[0] = Side {
            status: Status::Won,
            place: 1,
            decided_step: 9,
        };
        outcome.sides[1].status = Status::Lost;
        let mut left = Seat::EMPTY;
        left.state = SeatState::Left;
        let rows = end_seats(&outcome, &[Seat::EMPTY, Seat::EMPTY, left]);
        assert_eq!([rows[0][0], rows[1][0], rows[2][0]], [1, 2, 4]);
        assert_eq!(rows[0][1], 1);
        let solo = end_seats(&Outcome::new(Sides::Solo, 1), &[Seat::EMPTY, Seat::EMPTY]);
        assert_eq!(solo[1][2], 0);
        assert_eq!(
            end_seats(&Outcome { sides: vec![] }, &[Seat::EMPTY])[0][1],
            0xFF
        );
    }
}
