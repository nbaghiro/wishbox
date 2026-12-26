//! The state stream and its hashes (abi-v1.md 9): sections in id order, `hash64` over the
//! section hashes with XXH3-64, and `hash256` over the whole stream with BLAKE3-256.

const P32_1: u64 = 0x9E37_79B1;
const P32_2: u64 = 0x85EB_CA77;
const P32_3: u64 = 0xC2B2_AE3D;
const P64_1: u64 = 0x9E37_79B1_85EB_CA87;
const P64_2: u64 = 0xC2B2_AE3D_27D4_EB4F;
const P64_3: u64 = 0x1656_67B1_9E37_79F9;
const P64_4: u64 = 0x85EB_CA77_C2B2_AE63;
const P64_5: u64 = 0x27D4_EB2F_1656_67C5;
const MX1: u64 = 0x1656_6791_9E37_79F9;
const MX2: u64 = 0x9FB2_1C65_1E98_DF25;

const SECRET: [u8; 192] = [
    0xb8, 0xfe, 0x6c, 0x39, 0x23, 0xa4, 0x4b, 0xbe, 0x7c, 0x01, 0x81, 0x2c, 0xf7, 0x21, 0xad, 0x1c,
    0xde, 0xd4, 0x6d, 0xe9, 0x83, 0x90, 0x97, 0xdb, 0x72, 0x40, 0xa4, 0xa4, 0xb7, 0xb3, 0x67, 0x1f,
    0xcb, 0x79, 0xe6, 0x4e, 0xcc, 0xc0, 0xe5, 0x78, 0x82, 0x5a, 0xd0, 0x7d, 0xcc, 0xff, 0x72, 0x21,
    0xb8, 0x08, 0x46, 0x74, 0xf7, 0x43, 0x24, 0x8e, 0xe0, 0x35, 0x90, 0xe6, 0x81, 0x3a, 0x26, 0x4c,
    0x3c, 0x28, 0x52, 0xbb, 0x91, 0xc3, 0x00, 0xcb, 0x88, 0xd0, 0x65, 0x8b, 0x1b, 0x53, 0x2e, 0xa3,
    0x71, 0x64, 0x48, 0x97, 0xa2, 0x0d, 0xf9, 0x4e, 0x38, 0x19, 0xef, 0x46, 0xa9, 0xde, 0xac, 0xd8,
    0xa8, 0xfa, 0x76, 0x3f, 0xe3, 0x9c, 0x34, 0x3f, 0xf9, 0xdc, 0xbb, 0xc7, 0xc7, 0x0b, 0x4f, 0x1d,
    0x8a, 0x51, 0xe0, 0x4b, 0xcd, 0xb4, 0x59, 0x31, 0xc8, 0x9f, 0x7e, 0xc9, 0xd9, 0x78, 0x73, 0x64,
    0xea, 0xc5, 0xac, 0x83, 0x34, 0xd3, 0xeb, 0xc3, 0xc5, 0x81, 0xa0, 0xff, 0xfa, 0x13, 0x63, 0xeb,
    0x17, 0x0d, 0xdd, 0x51, 0xb7, 0xf0, 0xda, 0x49, 0xd3, 0x16, 0x55, 0x26, 0x29, 0xd4, 0x68, 0x9e,
    0x2b, 0x16, 0xbe, 0x58, 0x7d, 0x47, 0xa1, 0xfc, 0x8f, 0xf8, 0xb8, 0xd1, 0x7a, 0xd0, 0x31, 0xce,
    0x45, 0xcb, 0x3a, 0x8f, 0x95, 0x16, 0x04, 0x28, 0xaf, 0xd7, 0xfb, 0xca, 0xbb, 0x4b, 0x40, 0x7e,
];

fn r64(b: &[u8], at: usize) -> u64 {
    let mut w = [0u8; 8];
    w.copy_from_slice(&b[at..at + 8]);
    u64::from_le_bytes(w)
}

fn r32(b: &[u8], at: usize) -> u64 {
    let mut w = [0u8; 4];
    w.copy_from_slice(&b[at..at + 4]);
    u64::from(u32::from_le_bytes(w))
}

fn fold(a: u64, b: u64) -> u64 {
    let p = u128::from(a) * u128::from(b);
    let lo = u64::try_from(p & u128::from(u64::MAX)).unwrap_or(0);
    let hi = u64::try_from(p >> 64).unwrap_or(0);
    lo ^ hi
}

fn avalanche(mut h: u64) -> u64 {
    h ^= h >> 37;
    h = h.wrapping_mul(MX1);
    h ^ (h >> 32)
}

fn xxh64_avalanche(mut h: u64) -> u64 {
    h ^= h >> 33;
    h = h.wrapping_mul(P64_2);
    h ^= h >> 29;
    h = h.wrapping_mul(P64_3);
    h ^ (h >> 32)
}

fn rrmxmx(mut h: u64, len: u64) -> u64 {
    h ^= h.rotate_left(49) ^ h.rotate_left(24);
    h = h.wrapping_mul(MX2);
    h ^= (h >> 35).wrapping_add(len);
    h = h.wrapping_mul(MX2);
    h ^ (h >> 28)
}

fn mix16(input: &[u8], at: usize, secret: usize) -> u64 {
    fold(
        r64(input, at) ^ r64(&SECRET, secret),
        r64(input, at + 8) ^ r64(&SECRET, secret + 8),
    )
}

fn short(input: &[u8], len: u64) -> u64 {
    let n = input.len();
    match n {
        0 => xxh64_avalanche(r64(&SECRET, 56) ^ r64(&SECRET, 64)),
        1..=3 => {
            let combined = (u64::from(input[0]) << 16)
                | (u64::from(input[n >> 1]) << 24)
                | u64::from(input[n - 1])
                | (len << 8);
            xxh64_avalanche(combined ^ (r32(&SECRET, 0) ^ r32(&SECRET, 4)))
        }
        4..=8 => {
            let joined = r32(input, n - 4).wrapping_add(r32(input, 0) << 32);
            rrmxmx(joined ^ (r64(&SECRET, 8) ^ r64(&SECRET, 16)), len)
        }
        _ => {
            let lo = r64(input, 0) ^ (r64(&SECRET, 24) ^ r64(&SECRET, 32));
            let hi = r64(input, n - 8) ^ (r64(&SECRET, 40) ^ r64(&SECRET, 48));
            avalanche(
                len.wrapping_add(lo.swap_bytes())
                    .wrapping_add(hi)
                    .wrapping_add(fold(lo, hi)),
            )
        }
    }
}

fn medium(input: &[u8], len: u64) -> u64 {
    let n = input.len();
    let mut acc = len.wrapping_mul(P64_1);
    if n <= 128 {
        let pairs: &[(usize, usize)] = match n {
            97.. => &[(48, 96), (32, 64), (16, 32), (0, 0)],
            65.. => &[(32, 64), (16, 32), (0, 0)],
            33.. => &[(16, 32), (0, 0)],
            _ => &[(0, 0)],
        };
        for &(front, secret) in pairs {
            acc = acc.wrapping_add(mix16(input, front, secret));
            acc = acc.wrapping_add(mix16(input, n - 16 - front, secret + 16));
        }
        return avalanche(acc);
    }
    for i in 0..8 {
        acc = acc.wrapping_add(mix16(input, 16 * i, 16 * i));
    }
    acc = avalanche(acc);
    for i in 8..n / 16 {
        acc = acc.wrapping_add(mix16(input, 16 * i, 16 * (i - 8) + 3));
    }
    acc = acc.wrapping_add(mix16(input, n - 16, 136 - 17));
    avalanche(acc)
}

fn accumulate(acc: &mut [u64; 8], input: &[u8], at: usize, secret: usize) {
    for i in 0..8 {
        let value = r64(input, at + 8 * i);
        let key = value ^ r64(&SECRET, secret + 8 * i);
        acc[i ^ 1] = acc[i ^ 1].wrapping_add(value);
        acc[i] = acc[i].wrapping_add((key & 0xFFFF_FFFF).wrapping_mul(key >> 32));
    }
}

fn scramble(acc: &mut [u64; 8]) {
    for (i, a) in acc.iter_mut().enumerate() {
        let mut v = *a;
        v ^= v >> 47;
        v ^= r64(&SECRET, 128 + 8 * i);
        *a = v.wrapping_mul(P32_1);
    }
}

fn long(input: &[u8], len: u64) -> u64 {
    let n = input.len();
    let mut acc = [P32_3, P64_1, P64_2, P64_3, P64_4, P32_2, P64_5, P32_1];
    let stripes = (SECRET.len() - 64) / 8;
    let block = 64 * stripes;
    let blocks = (n - 1) / block;
    for b in 0..blocks {
        for s in 0..stripes {
            accumulate(&mut acc, input, b * block + 64 * s, 8 * s);
        }
        scramble(&mut acc);
    }
    let last = ((n - 1) - block * blocks) / 64;
    for s in 0..last {
        accumulate(&mut acc, input, blocks * block + 64 * s, 8 * s);
    }
    accumulate(&mut acc, input, n - 64, SECRET.len() - 64 - 7);
    let mut result = len.wrapping_mul(P64_1);
    for i in 0..4 {
        result = result.wrapping_add(fold(
            acc[2 * i] ^ r64(&SECRET, 11 + 16 * i),
            acc[2 * i + 1] ^ r64(&SECRET, 11 + 16 * i + 8),
        ));
    }
    avalanche(result)
}

/// XXH3-64 with seed 0 and the default secret.
#[must_use]
pub fn xxh3_64(input: &[u8]) -> u64 {
    let len = u64::try_from(input.len()).unwrap_or(u64::MAX);
    match input.len() {
        0..=16 => short(input, len),
        17..=240 => medium(input, len),
        _ => long(input, len),
    }
}

fn tagged(tag: &str, message: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + tag.len() + message.len());
    out.push(u8::try_from(tag.len()).unwrap_or(u8::MAX));
    out.extend_from_slice(tag.as_bytes());
    out.extend_from_slice(message);
    out
}

pub const STATE_TAG: &str = "wishbox/state/1";

/// A state stream being written: sections of fixed-size little-endian records.
#[derive(Debug, Default, Clone)]
pub struct Stream {
    bytes: Vec<u8>,
    open: Option<usize>,
}

impl Stream {
    pub fn begin(&mut self, id: u16) {
        self.end();
        self.open = Some(self.bytes.len());
        self.bytes.extend_from_slice(&id.to_le_bytes());
        self.bytes.extend_from_slice(&1u16.to_le_bytes());
        self.bytes.extend_from_slice(&[0; 4]);
    }

    pub fn end(&mut self) {
        if let Some(start) = self.open.take() {
            while (self.bytes.len() - start) % 8 != 0 {
                self.bytes.push(0);
            }
            let len = u32::try_from(self.bytes.len() - start - 8).unwrap_or(u32::MAX);
            self.bytes[start + 4..start + 8].copy_from_slice(&len.to_le_bytes());
        }
    }

    pub fn u8(&mut self, v: u8) {
        self.bytes.push(v);
    }
    pub fn u16(&mut self, v: u16) {
        self.bytes.extend_from_slice(&v.to_le_bytes());
    }
    pub fn u32(&mut self, v: u32) {
        self.bytes.extend_from_slice(&v.to_le_bytes());
    }
    pub fn u64(&mut self, v: u64) {
        self.bytes.extend_from_slice(&v.to_le_bytes());
    }
    pub fn raw(&mut self, v: &[u8]) {
        self.bytes.extend_from_slice(v);
    }

    #[must_use]
    pub fn finish(mut self) -> Vec<u8> {
        self.end();
        self.bytes
    }
}

/// One section of a written stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Section<'a> {
    pub id: u16,
    pub version: u16,
    pub body: &'a [u8],
    pub whole: &'a [u8],
}

/// Splits a stream into its sections, or `None` where the framing is broken.
#[must_use]
pub fn sections(stream: &[u8]) -> Option<Vec<Section<'_>>> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < stream.len() {
        let header = stream.get(at..at + 8)?;
        let id = u16::from_le_bytes([header[0], header[1]]);
        let version = u16::from_le_bytes([header[2], header[3]]);
        let len = usize::try_from(u32::from_le_bytes([
            header[4], header[5], header[6], header[7],
        ]))
        .ok()?;
        if len % 8 != 0 {
            return None;
        }
        let whole = stream.get(at..at + 8 + len)?;
        out.push(Section {
            id,
            version,
            body: &whole[8..],
            whole,
        });
        at += 8 + len;
    }
    Some(out)
}

/// Each section's id, version and `g_i` (abi-v1.md 9.3).
#[must_use]
pub fn group_hashes(stream: &[u8]) -> Vec<(u16, u16, u64)> {
    sections(stream)
        .unwrap_or_default()
        .iter()
        .map(|s| (s.id, s.version, xxh3_64(s.whole)))
        .collect()
}

/// `hash64`: XXH3-64 under the state tag of the section count and each id and `g_i`.
#[must_use]
pub fn hash64(stream: &[u8]) -> u64 {
    let groups = group_hashes(stream);
    let mut m = Vec::with_capacity(2 + 10 * groups.len());
    m.extend_from_slice(
        &u16::try_from(groups.len())
            .unwrap_or(u16::MAX)
            .to_le_bytes(),
    );
    for (id, _, g) in groups {
        m.extend_from_slice(&id.to_le_bytes());
        m.extend_from_slice(&g.to_le_bytes());
    }
    xxh3_64(&tagged(STATE_TAG, &m))
}

/// `hash256`: BLAKE3-256 of the whole stream under the state tag.
#[must_use]
pub fn hash256(stream: &[u8]) -> [u8; 32] {
    schema::tagged_blake3(STATE_TAG, stream)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_xxh3_reference_values() {
        let input: Vec<u8> = (0..3000u32)
            .map(|i| u8::try_from(i % 251).unwrap())
            .collect();
        for (n, expected) in [
            (0, 0x2d06_8005_38d3_94c2),
            (1, 0xc44b_dff4_074e_ecdb),
            (3, 0x5f42_99fc_161c_9cbb),
            (4, 0x60da_b036_a582_11f2),
            (8, 0x3a1c_2d7c_85af_88f8),
            (9, 0xe961_2598_145b_b9dc),
            (16, 0x8355_e3a6_f617_70db),
            (17, 0x9ef3_41a9_9de3_7328),
            (32, 0x3523_581f_e96e_4c05),
            (33, 0xe68c_56ba_8899_1e58),
            (64, 0x6187_eb90_89b0_ed55),
            (65, 0x6928_c76c_e904_22d0),
            (96, 0x278a_3e12_ea04_6dfb),
            (97, 0xe722_0282_dc4e_14f4),
            (128, 0x85c6_174c_7ff4_c46b),
            (129, 0xec76_42b4_31ba_3e5a),
            (200, 0xf42a_8864_feaf_0703),
            (240, 0x375a_384d_957f_e865),
            (241, 0x02e8_cd95_421c_6d02),
            (1024, 0xe5d7_8baf_a45b_2aa5),
            (1025, 0xe95c_4228_8f28_186e),
            (1100, 0x5125_463f_d187_5a71),
            (2048, 0x2533_9063_db86_1586),
            (2100, 0xf46c_e9f4_248e_b269),
            (3000, 0x1b84_6747_012c_24aa),
        ] {
            assert_eq!(xxh3_64(&input[..n]), expected, "length {n}");
        }
    }

    #[test]
    fn frames_sections_and_hashes_them() {
        let mut s = Stream::default();
        s.begin(1);
        s.u32(7);
        s.u8(1);
        s.begin(2);
        s.u64(9);
        s.u16(3);
        s.raw(&[1, 2]);
        let bytes = s.finish();
        let parts = sections(&bytes).unwrap();
        assert_eq!(parts.len(), 2);
        assert_eq!((parts[0].id, parts[0].body.len()), (1, 8));
        assert_eq!((parts[1].id, parts[1].body.len()), (2, 16));
        let groups = group_hashes(&bytes);
        assert_eq!(groups[1], (2, 1, xxh3_64(parts[1].whole)));
        assert_ne!(hash64(&bytes), hash64(&bytes[..16]));
        assert_ne!(hash256(&bytes), hash256(&bytes[..16]));
        assert_eq!(sections(&bytes[..12]), None);
        let mut odd = bytes.clone();
        odd[4] = 3;
        assert_eq!(sections(&odd), None);
        assert_eq!(Stream::default().finish(), Vec::<u8>::new());
    }
}
