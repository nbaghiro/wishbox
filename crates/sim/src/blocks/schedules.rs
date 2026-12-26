//! Schedules at run time: cursors into each schedule's rows, kept with the spawner counters in
//! the `schedules` section (abi-v1.md 9.2, id 10). The binary recipe carries no schedule yet.

use crate::state_hash::Stream;

/// One 24-byte record: what it counts, whose it is and where it stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Cursor {
    pub kind: u8,
    pub index: u16,
    pub owner: u32,
    pub position: u32,
    pub next_step: u32,
}

/// The spawner record kind; schedule records (kind 1) sort before it.
pub(crate) const SPAWNER: u8 = 2;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct Cursors {
    pub rows: Vec<Cursor>,
}

impl Cursors {
    pub(crate) const SECTION: u16 = 10;

    pub(crate) fn write(&self, s: &mut Stream) {
        let mut rows = self.rows.clone();
        rows.sort_unstable();
        s.begin(Self::SECTION);
        s.u32(u32::try_from(rows.len()).unwrap_or(u32::MAX));
        s.u32(0);
        for r in rows {
            s.u8(r.kind);
            s.u8(0);
            s.u16(r.index);
            s.u32(r.owner);
            s.u32(r.position);
            s.u32(r.next_step);
            s.u64(0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_cursors_sorted_by_kind() {
        let row = |kind| Cursor {
            kind,
            index: 0,
            owner: 0,
            position: 0,
            next_step: 0,
        };
        let mut s = Stream::default();
        Cursors {
            rows: vec![row(SPAWNER), row(1)],
        }
        .write(&mut s);
        let bytes = s.finish();
        assert_eq!(bytes.len(), 8 + 8 + 48);
        assert_eq!((bytes[16], bytes[40]), (1, SPAWNER));
    }
}
