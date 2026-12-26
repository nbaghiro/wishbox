//! Slots blocks at run time: containers per owner, written as the `slots` section
//! (abi-v1.md 9.2, id 11). The binary recipe carries no Slots block yet.

use crate::state_hash::Stream;

/// One container row: its owner and the items it holds, in put-in order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Row {
    pub owner: u32,
    pub items: Vec<(u32, u32)>,
}

/// One Slots block: its cells per row and its rows in owner order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Block {
    pub owner_kind: u8,
    pub cells: u16,
    pub rows: Vec<Row>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct Containers {
    pub blocks: Vec<Block>,
}

impl Containers {
    pub(crate) const SECTION: u16 = 11;

    pub(crate) fn write(&self, s: &mut Stream) {
        s.begin(Self::SECTION);
        s.u32(u32::try_from(self.blocks.len()).unwrap_or(u32::MAX));
        s.u32(0);
        for (n, b) in self.blocks.iter().enumerate() {
            s.u16(u16::try_from(n).unwrap_or(u16::MAX));
            s.u8(b.owner_kind);
            s.u8(0);
            s.u16(b.cells);
            s.u16(0);
            s.u32(u32::try_from(b.rows.len()).unwrap_or(u32::MAX));
            s.u32(0);
            for (r, row) in b.rows.iter().enumerate() {
                s.u32(row.owner);
                s.u32(u32::try_from(r).unwrap_or(u32::MAX));
                s.u16(u16::try_from(row.items.len()).unwrap_or(u16::MAX));
                s.u16(0);
                s.u32(0);
                for cell in 0..usize::from(b.cells) {
                    let (slot, generation) = row.items.get(cell).copied().unwrap_or((0, 0));
                    s.u32(slot);
                    s.u32(generation);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_blocks_with_their_rows() {
        let mut s = Stream::default();
        Containers {
            blocks: vec![Block {
                owner_kind: 0,
                cells: 2,
                rows: vec![Row {
                    owner: u32::MAX,
                    items: vec![(3, 1)],
                }],
            }],
        }
        .write(&mut s);
        let bytes = s.finish();
        assert_eq!(bytes.len(), 8 + 8 + 16 + 16 + 16);
        assert_eq!(bytes[48], 3);
    }
}
