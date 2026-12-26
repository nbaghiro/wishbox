//! Seats, Pads and seat events (abi-v1.md 6, kernel-contracts.md 4).

/// Pad v1: 16 bytes as the host writes them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Pad(pub [u8; 16]);

/// The Pad layout the `character` scheme reads: two axis pairs and four buttons.
pub const CHARACTER_LAYOUT: u8 = 1;
const CHARACTER_BUTTONS: u16 = 0x000F;
const POINTER_BOUND: i32 = 1_048_576;

/// The most choices one seat may queue for one Input phase.
pub const CHOICES_PER_STEP: usize = 4;

impl Pad {
    #[must_use]
    pub fn layout(&self) -> u8 {
        self.0[0]
    }

    /// The first axis pair, each from -127 to 127.
    #[must_use]
    pub fn axis0(&self) -> (i8, i8) {
        (
            i8::from_le_bytes([self.0[4]]),
            i8::from_le_bytes([self.0[5]]),
        )
    }

    /// The latched form (abi-v1.md 6.1), or `None` when the layout isn't the one accepted.
    #[must_use]
    pub fn latch(&self, accepted: u8) -> Option<Pad> {
        if self.layout() == 0 {
            return Some(Pad::default());
        }
        if self.layout() != accepted {
            return None;
        }
        let mut out = self.0;
        out[1] = 0;
        let buttons = u16::from_le_bytes([out[2], out[3]]) & CHARACTER_BUTTONS;
        out[2..4].copy_from_slice(&buttons.to_le_bytes());
        for b in &mut out[4..8] {
            if *b == 0x80 {
                *b = 0x81;
            }
        }
        for at in [8, 12] {
            let v = i32::from_le_bytes([out[at], out[at + 1], out[at + 2], out[at + 3]]);
            let clamped = v.clamp(-POINTER_BOUND, POINTER_BOUND);
            out[at..at + 4].copy_from_slice(&clamped.to_le_bytes());
        }
        Some(Pad(out))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SeatState {
    Empty = 0,
    Joined = 1,
    Left = 2,
}

/// The seat event kinds (abi-v1.md 6.2).
pub const JOIN: u32 = 1;
pub const LEAVE: u32 = 2;
pub const CHOICE: u32 = 3;

/// Why `seat_event` refused an event (abi-v1.md 5.1, codes `0x0201` to `0x020B`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SeatError {
    BadSeat,
    BadKind,
    BadEventArg,
    LateJoinRefused,
    AlreadyJoined,
    NotJoined,
    SeatLeft,
    JoinLeaveQueued,
    ChoiceQueueFull,
    NotPadSeat,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Seat {
    pub state: SeatState,
    pub controller: u8,
    pub leave_reason: u8,
    pub join_step: u32,
    pub leave_step: u32,
    pub latched: Pad,
}

impl Seat {
    pub(crate) const EMPTY: Seat = Seat {
        state: SeatState::Empty,
        controller: 0,
        leave_reason: 0,
        join_step: 0,
        leave_step: u32::MAX,
        latched: Pad([0; 16]),
    };
}

/// What the Input phase applied for one seat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Applied {
    Joined { seat: u8 },
    Left { seat: u8 },
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
struct Queue {
    join_leave: Option<(u32, u32)>,
    choices: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Seats {
    pub seats: Vec<Seat>,
    queues: Vec<Queue>,
}

impl Seats {
    pub(crate) fn new(count: u8) -> Seats {
        Seats {
            seats: vec![Seat::EMPTY; usize::from(count)],
            queues: vec![Queue::default(); usize::from(count)],
        }
    }

    /// Checks an event and queues it for the next Input phase, or refuses it and changes nothing.
    pub(crate) fn event(
        &mut self,
        seat: u32,
        kind: u32,
        arg: u32,
        step: u32,
        controls: usize,
    ) -> Result<(), SeatError> {
        let index = usize::try_from(seat).map_err(|_| SeatError::BadSeat)?;
        let (Some(current), Some(queue)) = (self.seats.get(index), self.queues.get_mut(index))
        else {
            return Err(SeatError::BadSeat);
        };
        match kind {
            JOIN | LEAVE => {
                let limit = if kind == JOIN { 1 } else { 2 };
                if arg > limit {
                    return Err(SeatError::BadEventArg);
                }
                if current.state == SeatState::Left {
                    return Err(SeatError::SeatLeft);
                }
                if kind == JOIN && current.state == SeatState::Joined {
                    return Err(SeatError::AlreadyJoined);
                }
                if kind == LEAVE && current.state != SeatState::Joined {
                    return Err(SeatError::NotJoined);
                }
                if kind == JOIN && step > 0 {
                    return Err(SeatError::LateJoinRefused);
                }
                if queue.join_leave.is_some() {
                    return Err(SeatError::JoinLeaveQueued);
                }
                queue.join_leave = Some((kind, arg));
                Ok(())
            }
            CHOICE => {
                let control = usize::try_from(arg >> 24).unwrap_or(usize::MAX);
                let verb = (arg >> 16) & 0xFF;
                if control >= controls || !(1..=6).contains(&verb) {
                    return Err(SeatError::BadEventArg);
                }
                if current.state == SeatState::Left {
                    return Err(SeatError::SeatLeft);
                }
                let pad_after = match queue.join_leave {
                    Some((JOIN, controller)) => controller == 0,
                    Some(_) => false,
                    None => current.state == SeatState::Joined && current.controller == 0,
                };
                if !pad_after {
                    return Err(SeatError::NotPadSeat);
                }
                if queue.choices.len() >= CHOICES_PER_STEP {
                    return Err(SeatError::ChoiceQueueFull);
                }
                queue.choices.push(arg);
                Ok(())
            }
            _ => Err(SeatError::BadKind),
        }
    }

    /// The Input phase for every seat in seat order: its join or leave, its choices (none of
    /// which this build can apply, so each is dropped), then its Pad. Returns what applied and
    /// how many choices and Pads were dropped or ignored.
    pub(crate) fn latch(
        &mut self,
        pads: &[Pad],
        step: u32,
        accepted: u8,
    ) -> (Vec<Applied>, u16, u16) {
        let mut applied = Vec::new();
        let (mut dropped, mut ignored) = (0u16, 0u16);
        for (n, (seat, queue)) in self.seats.iter_mut().zip(&mut self.queues).enumerate() {
            let index = u8::try_from(n).unwrap_or(u8::MAX);
            match queue.join_leave.take() {
                Some((JOIN, controller)) => {
                    seat.state = SeatState::Joined;
                    seat.controller = u8::try_from(controller).unwrap_or(0);
                    seat.join_step = step;
                    applied.push(Applied::Joined { seat: index });
                }
                Some((_, reason)) => {
                    seat.state = SeatState::Left;
                    seat.leave_reason = u8::try_from(reason).unwrap_or(0);
                    seat.leave_step = step;
                    applied.push(Applied::Left { seat: index });
                }
                None => {}
            }
            dropped += u16::try_from(queue.choices.len()).unwrap_or(0);
            queue.choices.clear();
            let reads = seat.state == SeatState::Joined && seat.controller == 0;
            let pad = pads.get(n).copied().unwrap_or_default();
            seat.latched = if reads {
                pad.latch(accepted).unwrap_or_else(|| {
                    ignored += 1;
                    Pad::default()
                })
            } else {
                Pad::default()
            };
        }
        (applied, dropped, ignored)
    }

    /// Drops every queued event, as `restore_from` does.
    pub(crate) fn clear_queues(&mut self) {
        for q in &mut self.queues {
            *q = Queue::default();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pad(bytes: [u8; 16]) -> Pad {
        Pad(bytes)
    }

    #[test]
    fn latches_pads_as_abi_v1_6_1_says() {
        let mut raw = [0u8; 16];
        raw[0] = CHARACTER_LAYOUT;
        raw[1] = 9;
        raw[2] = 0xFF;
        raw[3] = 0xFF;
        raw[4] = 0x80;
        raw[5] = 5;
        raw[8..12].copy_from_slice(&2_000_000i32.to_le_bytes());
        raw[12..16].copy_from_slice(&(-2_000_000i32).to_le_bytes());
        let latched = pad(raw).latch(CHARACTER_LAYOUT).unwrap();
        assert_eq!(latched.0[1], 0);
        assert_eq!(u16::from_le_bytes([latched.0[2], latched.0[3]]), 0x000F);
        assert_eq!(latched.axis0(), (-127, 5));
        assert_eq!(
            i32::from_le_bytes(latched.0[8..12].try_into().unwrap()),
            1_048_576
        );
        assert_eq!(
            i32::from_le_bytes(latched.0[12..16].try_into().unwrap()),
            -1_048_576
        );
        assert_eq!(pad([0; 16]).latch(CHARACTER_LAYOUT), Some(Pad::default()));
        let mut other = [0u8; 16];
        other[0] = 7;
        assert_eq!(pad(other).latch(CHARACTER_LAYOUT), None);
    }

    #[test]
    fn checks_and_queues_seat_events() {
        let mut seats = Seats::new(2);
        assert_eq!(seats.event(2, JOIN, 0, 0, 1), Err(SeatError::BadSeat));
        assert_eq!(
            seats.event(u32::MAX, JOIN, 0, 0, 1),
            Err(SeatError::BadSeat)
        );
        assert_eq!(seats.event(0, 0, 0, 0, 1), Err(SeatError::BadKind));
        assert_eq!(seats.event(0, JOIN, 2, 0, 1), Err(SeatError::BadEventArg));
        assert_eq!(seats.event(0, LEAVE, 3, 0, 1), Err(SeatError::BadEventArg));
        assert_eq!(seats.event(0, LEAVE, 0, 0, 1), Err(SeatError::NotJoined));
        assert_eq!(
            seats.event(0, CHOICE, 1 << 16, 0, 1),
            Err(SeatError::NotPadSeat)
        );
        assert_eq!(
            seats.event(0, CHOICE, 1 << 24 | 1 << 16, 0, 1),
            Err(SeatError::BadEventArg)
        );
        assert_eq!(seats.event(0, CHOICE, 0, 0, 1), Err(SeatError::BadEventArg));
        assert_eq!(seats.event(0, JOIN, 0, 0, 1), Ok(()));
        assert_eq!(
            seats.event(0, JOIN, 0, 0, 1),
            Err(SeatError::JoinLeaveQueued)
        );
        for _ in 0..CHOICES_PER_STEP {
            assert_eq!(seats.event(0, CHOICE, 1 << 16, 0, 1), Ok(()));
        }
        assert_eq!(
            seats.event(0, CHOICE, 1 << 16, 0, 1),
            Err(SeatError::ChoiceQueueFull)
        );
        assert_eq!(seats.event(1, JOIN, 1, 0, 1), Ok(()));
        assert_eq!(
            seats.event(1, CHOICE, 1 << 16, 0, 1),
            Err(SeatError::NotPadSeat)
        );
        let mut pads = [Pad::default(); 2];
        pads[0].0[0] = 3;
        let (applied, dropped, ignored) = seats.latch(&pads, 0, CHARACTER_LAYOUT);
        assert_eq!(
            applied,
            [Applied::Joined { seat: 0 }, Applied::Joined { seat: 1 }]
        );
        assert_eq!((dropped, ignored), (4, 1));
        assert_eq!(seats.event(0, JOIN, 0, 1, 1), Err(SeatError::AlreadyJoined));
        assert_eq!(seats.event(0, CHOICE, 1 << 16, 1, 1), Ok(()));
        assert_eq!(seats.event(1, LEAVE, 1, 1, 1), Ok(()));
        assert_eq!(
            seats.event(1, CHOICE, 1 << 16, 1, 1),
            Err(SeatError::NotPadSeat)
        );
        seats.clear_queues();
        assert_eq!(seats.event(1, LEAVE, 1, 1, 1), Ok(()));
        let (applied, dropped, _) = seats.latch(&pads, 1, CHARACTER_LAYOUT);
        assert_eq!(applied, [Applied::Left { seat: 1 }]);
        assert_eq!(dropped, 0);
        assert_eq!(seats.seats[1].state, SeatState::Left);
        assert_eq!(seats.event(1, JOIN, 0, 2, 1), Err(SeatError::SeatLeft));
        assert_eq!(
            seats.event(1, CHOICE, 1 << 16, 2, 1),
            Err(SeatError::SeatLeft)
        );
        let mut late = Seats::new(1);
        assert_eq!(
            late.event(0, JOIN, 0, 5, 1),
            Err(SeatError::LateJoinRefused)
        );
    }
}
