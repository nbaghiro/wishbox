//! Findings: what a review noticed beyond its claims, each with a stable registry id.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FindingKind {
    /// The game can't be won at all.
    NoWin = 1,
    /// The game is won with no input at all.
    Trivial = 2,
    /// A seat never gets a hero to play.
    SeatIdle = 3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Finding {
    pub kind: FindingKind,
    /// The rule, template or seat the finding is about.
    pub subject: u32,
}

impl Finding {
    pub(crate) fn body(self) -> [u8; 36] {
        let mut b = [0u8; 36];
        b[0..2].copy_from_slice(&(self.kind as u16).to_le_bytes());
        b[2] = match self.kind {
            FindingKind::NoWin => 3,
            FindingKind::SeatIdle => 2,
            FindingKind::Trivial => 1,
        };
        b[8..12].copy_from_slice(&self.subject.to_le_bytes());
        b[12..16].copy_from_slice(&u32::MAX.to_le_bytes());
        b
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_kind_severity_and_subject() {
        for (kind, severity) in [
            (FindingKind::NoWin, 3),
            (FindingKind::Trivial, 1),
            (FindingKind::SeatIdle, 2),
        ] {
            let b = Finding { kind, subject: 7 }.body();
            assert_eq!((b[0], b[2], b[8]), (kind as u8, severity, 7));
        }
    }
}
