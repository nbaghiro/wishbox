//! Fixes: edits by compiled index and field that would clear a finding (abi-v1.md 12.4).

use crate::findings::{Finding, FindingKind};

/// One edit: which record, which field, and the new value's bits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Edit {
    pub target_kind: u8,
    pub field: u16,
    pub index: u32,
    pub value: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fix {
    pub finding: u32,
    pub edits: Vec<Edit>,
}

/// The template target kind and its `count` field.
const TEMPLATE: u8 = 2;
const COUNT: u16 = 1;

/// A fix for each finding there is one for: a seat with no hero gets one hero per seat.
#[must_use]
pub fn fixes(findings: &[Finding]) -> Vec<Fix> {
    findings
        .iter()
        .enumerate()
        .filter(|(_, f)| f.kind == FindingKind::SeatIdle)
        .map(|(n, _)| Fix {
            finding: u32::try_from(n).unwrap_or(u32::MAX),
            edits: vec![Edit {
                target_kind: TEMPLATE,
                field: COUNT,
                index: 0,
                value: 0,
            }],
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixes_idle_seats_only() {
        let f = |kind| Finding { kind, subject: 0 };
        let out = fixes(&[f(FindingKind::Trivial), f(FindingKind::SeatIdle)]);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].finding, 1);
        assert_eq!(out[0].edits[0].field, COUNT);
    }
}
