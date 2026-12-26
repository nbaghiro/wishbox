//! Graphs at run time: each owner's current node and unlocked nodes, written as the `graphs`
//! section (abi-v1.md 9.2, id 12). The binary recipe carries no Graph yet.

use crate::state_hash::Stream;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct GraphRow {
    pub owner: u32,
    pub node: u8,
    pub entered: u32,
    pub unlocked: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Graph {
    pub owner_kind: u8,
    pub unlock_only: bool,
    pub rows: Vec<GraphRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct Graphs {
    pub graphs: Vec<Graph>,
}

impl Graphs {
    pub(crate) const SECTION: u16 = 12;

    pub(crate) fn write(&self, s: &mut Stream) {
        s.begin(Self::SECTION);
        s.u32(u32::try_from(self.graphs.len()).unwrap_or(u32::MAX));
        s.u32(0);
        for (n, g) in self.graphs.iter().enumerate() {
            s.u16(u16::try_from(n).unwrap_or(u16::MAX));
            s.u8(g.owner_kind);
            s.u8(u8::from(g.unlock_only));
            s.u32(u32::try_from(g.rows.len()).unwrap_or(u32::MAX));
            s.u32(0);
            s.u32(0);
            for r in &g.rows {
                s.u32(r.owner);
                s.u8(r.node);
                s.raw(&[0; 3]);
                s.u32(r.entered);
                s.u32(0);
                s.u64(r.unlocked);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_graph_rows() {
        let mut s = Stream::default();
        Graphs {
            graphs: vec![Graph {
                owner_kind: 2,
                unlock_only: true,
                rows: vec![GraphRow {
                    owner: 0,
                    node: 1,
                    entered: 5,
                    unlocked: 3,
                }],
            }],
        }
        .write(&mut s);
        let bytes = s.finish();
        assert_eq!(bytes.len(), 8 + 8 + 16 + 24);
        assert_eq!(bytes[19], 1);
    }
}
