//! States blocks at run time: each owner's current state and when it was entered (rules.md 5).
//! The binary recipe carries no States block yet, so a game holds no rows.

use crate::state_hash::Stream;

/// A machine row in the `machines` section (abi-v1.md 9.2, id 9).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct MachineRow {
    pub block: u16,
    pub owner_kind: u8,
    pub owner: u32,
    pub state: u16,
    pub entered: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct Machines {
    pub rows: Vec<MachineRow>,
}

impl Machines {
    pub(crate) const SECTION: u16 = 9;

    pub(crate) fn write(&self, s: &mut Stream) {
        s.begin(Self::SECTION);
        s.u32(u32::try_from(self.rows.len()).unwrap_or(u32::MAX));
        for r in &self.rows {
            s.u16(r.block);
            s.u8(r.owner_kind);
            s.u8(0);
            s.u32(r.owner);
            s.u16(r.state);
            s.u16(0);
            s.u32(r.entered);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_its_rows() {
        let mut s = Stream::default();
        Machines {
            rows: vec![MachineRow {
                block: 1,
                owner_kind: 0,
                owner: 2,
                state: 3,
                entered: 4,
            }],
        }
        .write(&mut s);
        let bytes = s.finish();
        assert_eq!(bytes.len(), 8 + 24);
        assert_eq!(bytes[12], 1);
    }
}
