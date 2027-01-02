//! The world pack format's sim part, `sim.bin` (world-packs.md 3).

use crate::hash::{canonical_json, tagged_blake3};
use crate::recipe::Value;

pub const PACK_MAGIC: [u8; 4] = *b"WBPK";
pub const PACK_VERSION: u16 = 1;
const HEADER_LEN: usize = 16;
const SPACE_LEN: usize = 8;

/// One space's static layer in a pack: the recipe space it fills and its element count.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PackSpace {
    pub space: u8,
    pub elements: u32,
}

/// A decoded `sim.bin`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackSim {
    pub spaces: Vec<PackSpace>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackError {
    BadMagic,
    Version { version: u16 },
    Truncated,
    Invalid { record: u32 },
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

impl PackSim {
    /// Decodes and range-checks a `sim.bin`.
    ///
    /// # Errors
    ///
    /// A [`PackError`] naming the first problem.
    pub fn decode(bytes: &[u8]) -> Result<PackSim, PackError> {
        if bytes.get(..4) != Some(&PACK_MAGIC[..]) {
            return Err(PackError::BadMagic);
        }
        let version = u16_at(bytes, 4).ok_or(PackError::Truncated)?;
        if version != PACK_VERSION {
            return Err(PackError::Version { version });
        }
        let count = u32_at(bytes, 8).ok_or(PackError::Truncated)?;
        let mut spaces = Vec::new();
        for n in 0..count {
            let at = HEADER_LEN + usize::try_from(n).map_err(|_| PackError::Truncated)? * SPACE_LEN;
            let space = *bytes.get(at).ok_or(PackError::Truncated)?;
            if bytes.get(at + 1..at + 4) != Some(&[0, 0, 0][..]) {
                return Err(PackError::Invalid { record: n });
            }
            let elements = u32_at(bytes, at + 4).ok_or(PackError::Truncated)?;
            spaces.push(PackSpace { space, elements });
        }
        Ok(PackSim { spaces })
    }

    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(HEADER_LEN + self.spaces.len() * SPACE_LEN);
        out.extend_from_slice(&PACK_MAGIC);
        out.extend_from_slice(&PACK_VERSION.to_le_bytes());
        out.extend_from_slice(&[0, 0]);
        out.extend_from_slice(
            &u32::try_from(self.spaces.len())
                .unwrap_or(u32::MAX)
                .to_le_bytes(),
        );
        out.extend_from_slice(&[0; 4]);
        for s in &self.spaces {
            out.push(s.space);
            out.extend_from_slice(&[0, 0, 0]);
            out.extend_from_slice(&s.elements.to_le_bytes());
        }
        out
    }
}

/// `PackSimHash`: BLAKE3-256 of `sim.bin` with the tag `wishbox/pack-sim/1`.
#[must_use]
pub fn pack_sim_hash(bytes: &[u8]) -> [u8; 32] {
    tagged_blake3("wishbox/pack-sim/1", bytes)
}

/// `PackLookHash`: BLAKE3-256 of the JCS bytes of a manifest's `lookFiles` with the tag
/// `wishbox/pack-look/1` (world-packs.md 3.2).
#[must_use]
pub fn pack_look_hash(look_files: &Value) -> [u8; 32] {
    tagged_blake3("wishbox/pack-look/1", canonical_json(look_files).as_bytes())
}

/// `PackHash`: BLAKE3-256 of the JCS bytes of a whole `wishbox-pack/1` manifest with the tag
/// `wishbox/pack/1` (world-packs.md 3.2).
#[must_use]
pub fn pack_hash(manifest: &Value) -> [u8; 32] {
    tagged_blake3("wishbox/pack/1", canonical_json(manifest).as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_checks_a_pack() {
        let pack = PackSim {
            spaces: vec![PackSpace {
                space: 0,
                elements: 12,
            }],
        };
        let bytes = pack.encode();
        assert_eq!(PackSim::decode(&bytes), Ok(pack));
        assert_ne!(pack_sim_hash(&bytes), pack_sim_hash(&bytes[..16]));
        assert_eq!(PackSim::decode(b"XXXX"), Err(PackError::BadMagic));
        let mut old = bytes.clone();
        old[4] = 9;
        assert_eq!(
            PackSim::decode(&old),
            Err(PackError::Version { version: 9 })
        );
        assert_eq!(PackSim::decode(&bytes[..20]), Err(PackError::Truncated));
        assert_eq!(PackSim::decode(&bytes[..6]), Err(PackError::Truncated));
        let mut dirty = bytes;
        dirty[17] = 1;
        assert_eq!(
            PackSim::decode(&dirty),
            Err(PackError::Invalid { record: 0 })
        );
    }
}
