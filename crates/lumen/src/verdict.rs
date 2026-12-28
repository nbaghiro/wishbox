//! Verdicts: one claim per goal, and the bytes of review output (abi-v1.md 12.4).

use crate::findings::Finding;
use sim::Tape;

pub const REVIEW_MAGIC: [u8; 4] = *b"WBRV";

/// What a review can say about a goal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClaimClass {
    Proved = 1,
    Sampled = 2,
    Refuted = 3,
    Unknown = 4,
    Fault = 5,
    NoGoal = 6,
}

/// Why a claim is `Unknown`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unknown {
    Budget = 1,
    TooComplex = 2,
    NoChecker = 3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Claim {
    pub goal: u16,
    pub class: ClaimClass,
    pub reason: u16,
    pub wins: u32,
    pub runs: u32,
    pub fault_step: u32,
    pub fault_kind: u16,
    /// The index of the record holding the evidence tape.
    pub evidence: u32,
}

impl Claim {
    fn body(&self) -> [u8; 48] {
        let mut b = [0u8; 48];
        b[0..2].copy_from_slice(&self.goal.to_le_bytes());
        b[2] = 0xFF;
        b[3] = self.class as u8;
        b[6..8].copy_from_slice(&self.reason.to_le_bytes());
        b[8..12].copy_from_slice(&1u32.to_le_bytes());
        b[12..14].copy_from_slice(&u16::try_from(self.runs).unwrap_or(u16::MAX).to_le_bytes());
        b[16..20].copy_from_slice(&self.wins.to_le_bytes());
        b[20..24].copy_from_slice(&self.runs.to_le_bytes());
        let lo = if self.runs > 0 && self.wins == self.runs {
            1_000_000u32
        } else {
            0
        };
        b[24..28].copy_from_slice(&lo.to_le_bytes());
        b[28..32].copy_from_slice(&lo.to_le_bytes());
        b[32..36].copy_from_slice(&self.fault_step.to_le_bytes());
        b[36..38].copy_from_slice(&self.fault_kind.to_le_bytes());
        b[40..44].copy_from_slice(&self.evidence.to_le_bytes());
        b[44..48].copy_from_slice(&u32::MAX.to_le_bytes());
        b
    }
}

fn record(out: &mut Vec<u8>, kind: u16, body: &[u8]) {
    out.extend_from_slice(&kind.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&u32::try_from(body.len()).unwrap_or(0).to_le_bytes());
    out.extend_from_slice(body);
    while out.len() % 8 != 0 {
        out.push(0);
    }
}

/// The output: the header, then the claims, the findings and the tapes they cite, truncated
/// at whole records to `capacity` bytes.
pub(crate) fn encode(
    claims: &[Claim],
    findings: &[Finding],
    tapes: &[Tape],
    units: u64,
    capacity: usize,
) -> Vec<u8> {
    let mut records: Vec<Vec<u8>> = Vec::new();
    for c in claims {
        let mut r = Vec::new();
        record(&mut r, 1, &c.body());
        records.push(r);
    }
    for f in findings {
        let mut r = Vec::new();
        record(&mut r, 2, &f.body());
        records.push(r);
    }
    for t in tapes {
        let mut r = Vec::new();
        record(&mut r, 4, &t.encode());
        records.push(r);
    }
    let mut out = vec![0u8; 32];
    let mut count = 0u32;
    let mut flags = 1u16;
    for r in records {
        if out.len() + r.len() > capacity {
            flags |= 2;
            break;
        }
        out.extend_from_slice(&r);
        count += 1;
    }
    out[..4].copy_from_slice(&REVIEW_MAGIC);
    out[4..6].copy_from_slice(&1u16.to_le_bytes());
    out[6..8].copy_from_slice(&flags.to_le_bytes());
    out[8..12].copy_from_slice(&count.to_le_bytes());
    let len = u32::try_from(out.len()).unwrap_or(u32::MAX);
    out[12..16].copy_from_slice(&len.to_le_bytes());
    out[16..24].copy_from_slice(&units.to_le_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::findings::FindingKind;

    #[test]
    fn writes_claims_findings_and_tapes() {
        let claim = Claim {
            goal: 0,
            class: ClaimClass::Proved,
            reason: 0,
            wins: 1,
            runs: 1,
            fault_step: u32::MAX,
            fault_kind: 0,
            evidence: 1,
        };
        let finding = Finding {
            kind: FindingKind::Trivial,
            subject: 0,
        };
        let tape = Tape {
            seed: 1,
            sim_hash: [0; 32],
            seat_capacity: 1,
            steps: vec![],
        };
        let out = encode(&[claim], &[finding], &[tape], 5, 4096);
        assert_eq!(&out[..4], b"WBRV");
        assert_eq!(u16::from_le_bytes([out[6], out[7]]), 1);
        assert_eq!(out[8], 3);
        assert_eq!(out[32 + 8 + 3], 1);
        assert_eq!(out[16], 5);
        assert_eq!(out.len() % 8, 0);
        let short = encode(&[claim, claim], &[], &[], 0, 32 + 56);
        assert_eq!((short[6], short[8]), (3, 1));
        let sampled = Claim {
            wins: 0,
            class: ClaimClass::Refuted,
            ..claim
        };
        assert_eq!(sampled.body()[24], 0);
    }
}
