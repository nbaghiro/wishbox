//! Canonical form and recipe hashes (build-plan.md 3.3): RFC 8785 JSON, the sim and look
//! projections, and BLAKE3-256 under the domain-tag rule of abi-v1.md 9.1.

use crate::recipe::{Recipe, Value, order};
use std::fmt::Write;

const IV: [u32; 8] = [
    0x6A09_E667,
    0xBB67_AE85,
    0x3C6E_F372,
    0xA54F_F53A,
    0x510E_527F,
    0x9B05_688C,
    0x1F83_D9AB,
    0x5BE0_CD19,
];

const PERMUTATION: [usize; 16] = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];

const CHUNK_START: u32 = 1;
const CHUNK_END: u32 = 2;
const PARENT: u32 = 4;
const ROOT: u32 = 8;

const BLOCK_LEN: usize = 64;
const CHUNK_LEN: usize = 1024;

fn g(state: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize, mx: u32, my: u32) {
    state[a] = state[a].wrapping_add(state[b]).wrapping_add(mx);
    state[d] = (state[d] ^ state[a]).rotate_right(16);
    state[c] = state[c].wrapping_add(state[d]);
    state[b] = (state[b] ^ state[c]).rotate_right(12);
    state[a] = state[a].wrapping_add(state[b]).wrapping_add(my);
    state[d] = (state[d] ^ state[a]).rotate_right(8);
    state[c] = state[c].wrapping_add(state[d]);
    state[b] = (state[b] ^ state[c]).rotate_right(7);
}

fn compress(cv: &[u32; 8], block: &[u32; 16], counter: u64, len: u32, flags: u32) -> [u32; 16] {
    let counter_low = u32::try_from(counter & 0xFFFF_FFFF).unwrap_or(0);
    let counter_high = u32::try_from(counter >> 32).unwrap_or(0);
    let mut state = [
        cv[0],
        cv[1],
        cv[2],
        cv[3],
        cv[4],
        cv[5],
        cv[6],
        cv[7],
        IV[0],
        IV[1],
        IV[2],
        IV[3],
        counter_low,
        counter_high,
        len,
        flags,
    ];
    let mut m = *block;
    for round in 0..7 {
        g(&mut state, 0, 4, 8, 12, m[0], m[1]);
        g(&mut state, 1, 5, 9, 13, m[2], m[3]);
        g(&mut state, 2, 6, 10, 14, m[4], m[5]);
        g(&mut state, 3, 7, 11, 15, m[6], m[7]);
        g(&mut state, 0, 5, 10, 15, m[8], m[9]);
        g(&mut state, 1, 6, 11, 12, m[10], m[11]);
        g(&mut state, 2, 7, 8, 13, m[12], m[13]);
        g(&mut state, 3, 4, 9, 14, m[14], m[15]);
        if round < 6 {
            let mut permuted = [0; 16];
            for (i, &p) in PERMUTATION.iter().enumerate() {
                permuted[i] = m[p];
            }
            m = permuted;
        }
    }
    for i in 0..8 {
        state[i] ^= state[i + 8];
        state[i + 8] ^= cv[i];
    }
    state
}

fn words(bytes: &[u8]) -> [u32; 16] {
    let mut block = [0u8; BLOCK_LEN];
    block[..bytes.len()].copy_from_slice(bytes);
    let mut out = [0; 16];
    for (i, word) in out.iter_mut().enumerate() {
        *word = u32::from_le_bytes([
            block[4 * i],
            block[4 * i + 1],
            block[4 * i + 2],
            block[4 * i + 3],
        ]);
    }
    out
}

fn first_eight(state: &[u32; 16]) -> [u32; 8] {
    let mut cv = [0; 8];
    cv.copy_from_slice(&state[..8]);
    cv
}

/// The last block of a chunk or parent node, held back so the root flag can be added.
struct Output {
    cv: [u32; 8],
    block: [u32; 16],
    counter: u64,
    len: u32,
    flags: u32,
}

impl Output {
    fn chaining_value(&self) -> [u32; 8] {
        first_eight(&compress(
            &self.cv,
            &self.block,
            self.counter,
            self.len,
            self.flags,
        ))
    }

    fn root(&self) -> [u8; 32] {
        let state = compress(&self.cv, &self.block, 0, self.len, self.flags | ROOT);
        let mut out = [0; 32];
        for (i, word) in state[..8].iter().enumerate() {
            out[4 * i..4 * i + 4].copy_from_slice(&word.to_le_bytes());
        }
        out
    }
}

fn chunk_output(chunk: &[u8], counter: u64) -> Output {
    let mut cv = IV;
    let blocks: Vec<&[u8]> = if chunk.is_empty() {
        vec![&[][..]]
    } else {
        chunk.chunks(BLOCK_LEN).collect()
    };
    let last = blocks.len() - 1;
    for (i, block) in blocks.iter().enumerate() {
        let mut flags = 0;
        if i == 0 {
            flags |= CHUNK_START;
        }
        let len = u32::try_from(block.len()).unwrap_or(0);
        if i == last {
            return Output {
                cv,
                block: words(block),
                counter,
                len,
                flags: flags | CHUNK_END,
            };
        }
        cv = first_eight(&compress(&cv, &words(block), counter, len, flags));
    }
    Output {
        cv,
        block: [0; 16],
        counter,
        len: 0,
        flags: CHUNK_END,
    }
}

fn parent_output(left: &[u32; 8], right: &[u32; 8]) -> Output {
    let mut block = [0; 16];
    block[..8].copy_from_slice(left);
    block[8..].copy_from_slice(right);
    Output {
        cv: IV,
        block,
        counter: 0,
        len: 64,
        flags: PARENT,
    }
}

/// BLAKE3-256 of `input`.
#[must_use]
pub fn blake3(input: &[u8]) -> [u8; 32] {
    let chunks: Vec<&[u8]> = if input.is_empty() {
        vec![&[][..]]
    } else {
        input.chunks(CHUNK_LEN).collect()
    };
    let count = chunks.len();
    let mut stack: Vec<[u32; 8]> = Vec::new();
    for (i, chunk) in chunks.iter().enumerate() {
        let output = chunk_output(chunk, i as u64);
        if i + 1 == count {
            let mut output = output;
            while let Some(left) = stack.pop() {
                output = parent_output(&left, &output.chaining_value());
            }
            return output.root();
        }
        let mut cv = output.chaining_value();
        let mut total = i as u64 + 1;
        while total & 1 == 0 {
            let left = stack.pop().unwrap_or(IV);
            cv = parent_output(&left, &cv).chaining_value();
            total >>= 1;
        }
        stack.push(cv);
    }
    [0; 32]
}

/// `H(tag, m) = BLAKE3-256(u8 len(tag) ‖ utf8(tag) ‖ m)` (abi-v1.md 9.1).
#[must_use]
pub fn tagged_blake3(tag: &str, message: &[u8]) -> [u8; 32] {
    let mut input = Vec::with_capacity(1 + tag.len() + message.len());
    input.push(u8::try_from(tag.len()).unwrap_or(u8::MAX));
    input.extend_from_slice(tag.as_bytes());
    input.extend_from_slice(message);
    blake3(&input)
}

/// `tape_hash`: `H("wishbox/tape/1", tape)` over a whole Tape v1 the caller has already checked is
/// canonical (abi-v1.md 11.1, 11.3); the bytes are hashed as given and never decoded.
#[must_use]
pub fn tape_hash(tape: &[u8]) -> [u8; 32] {
    tagged_blake3("wishbox/tape/1", tape)
}

fn split_exp(form: &str) -> (String, i32) {
    let (mantissa, exponent) = form.split_once('e').unwrap_or((form, "0"));
    let digits = mantissa.chars().filter(char::is_ascii_digit).collect();
    (digits, exponent.parse().unwrap_or(0))
}

/// The shortest digits that read back as `n`, and the exponent of the first. Rust rounds a tie
/// between two shortest candidates up; ECMAScript takes the one nearer `n` and, at an exact tie,
/// the even one (ECMA-262 `Number::toString`).
fn shortest_digits(n: f64) -> (String, i32) {
    let (digits, e) = split_exp(&format!("{n:e}"));
    let (exact, exact_e) = split_exp(&format!("{n:.1100e}"));
    let k = digits.len();
    let tail = exact.get(k..).unwrap_or("");
    let tie = exact_e == e && tail.starts_with('5') && tail[1..].bytes().all(|b| b == b'0');
    let odd = digits.bytes().last().is_some_and(|b| (b - b'0') % 2 == 1);
    if !(tie && odd && digits.as_str() != &exact[..k]) {
        return (digits, e);
    }
    let even = &exact[..k];
    let back: Option<f64> = format!("{even}e{}", e + 1 - i32::try_from(k).unwrap_or(0))
        .parse()
        .ok();
    if back == Some(n) {
        let trimmed = even.trim_end_matches('0');
        (trimmed.to_owned(), e)
    } else {
        (digits, e)
    }
}

/// A number in ECMAScript's shortest round-trip form, as RFC 8785 requires.
#[must_use]
pub fn format_number(n: f64) -> String {
    if n == 0.0 {
        return "0".to_owned();
    }
    let (digits, e) = shortest_digits(n.abs());
    let k = i32::try_from(digits.len()).unwrap_or(0);
    let point = e + 1;
    let sign = if n < 0.0 { "-" } else { "" };
    let body = if k <= point && point <= 21 {
        format!(
            "{digits}{}",
            "0".repeat(usize::try_from(point - k).unwrap_or(0))
        )
    } else if 0 < point && point <= 21 {
        let (int, frac) = digits.split_at(usize::try_from(point).unwrap_or(0));
        format!("{int}.{frac}")
    } else if -6 < point && point <= 0 {
        format!(
            "0.{}{digits}",
            "0".repeat(usize::try_from(-point).unwrap_or(0))
        )
    } else {
        let exp_sign = if point - 1 < 0 { "-" } else { "+" };
        let magnitude = (point - 1).abs();
        let (first, rest) = digits.split_at(1);
        if rest.is_empty() {
            format!("{first}e{exp_sign}{magnitude}")
        } else {
            format!("{first}.{rest}e{exp_sign}{magnitude}")
        }
    };
    format!("{sign}{body}")
}

fn write_string(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if u32::from(c) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", u32::from(c));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn write_canonical(out: &mut String, value: &Value) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => out.push_str(&format_number(*n)),
        Value::String(s) => write_string(out, s),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_canonical(out, item);
            }
            out.push(']');
        }
        Value::Object(fields) => {
            let sorted = order(fields.len(), &|a, b| {
                fields[a].0.encode_utf16().gt(fields[b].0.encode_utf16())
            });
            out.push('{');
            for (i, (key, item)) in sorted.iter().map(|&at| &fields[at]).enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_string(out, key);
                out.push(':');
                write_canonical(out, item);
            }
            out.push('}');
        }
    }
}

/// The RFC 8785 (JCS) text of a value.
#[must_use]
pub fn canonical_json(value: &Value) -> String {
    let mut out = String::new();
    write_canonical(&mut out, value);
    out
}

/// The RFC 8785 bytes of a whole recipe.
#[must_use]
pub fn canonical_bytes(recipe: &Recipe) -> Vec<u8> {
    canonical_json(recipe.document()).into_bytes()
}

/// The three recipe hashes of build-plan.md 3.3.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hashes {
    pub sim: [u8; 32],
    pub look: [u8; 32],
    pub version: [u8; 32],
}

/// The fields marked `#[look]`, by top-level section; everything else is the sim projection.
fn is_look(section: &str, key: &str) -> bool {
    matches!(
        (section, key),
        ("meta", "title")
            | ("things", "look")
            | ("view", "hud" | "overlays" | "panels" | "end" | "framing")
    )
}

fn project(value: &Value, section: &str, look: bool) -> Value {
    let keep = |key: &str| is_look(section, key) == look;
    match value {
        Value::Object(fields) => Value::Object(
            fields
                .iter()
                .filter(|(k, _)| keep(k))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
        ),
        Value::Array(items) => Value::Array(
            items
                .iter()
                .map(|item| match item {
                    Value::Object(fields) => Value::Object(
                        fields
                            .iter()
                            .filter(|(k, _)| k == "id" || keep(k))
                            .map(|(k, v)| (k.clone(), v.clone()))
                            .collect(),
                    ),
                    other => other.clone(),
                })
                .collect(),
        ),
        other => other.clone(),
    }
}

/// The simulation or look projection of a recipe document.
#[must_use]
pub fn projection(recipe: &Recipe, look: bool) -> Value {
    let Value::Object(fields) = recipe.document() else {
        return Value::Null;
    };
    let whole_look = |key: &str| matches!(key, "look" | "text");
    let partial = |key: &str| matches!(key, "meta" | "things" | "view");
    let mut out = Vec::new();
    for (key, value) in fields {
        if partial(key) {
            out.push((key.clone(), project(value, key, look)));
        } else if key == "pins" {
            if look {
                out.extend(pack_hash_pin(value));
            } else {
                out.push((key.clone(), without_pack_hash(value)));
            }
        } else if whole_look(key) == look {
            out.push((key.clone(), value.clone()));
        }
    }
    Value::Object(out)
}

/// The look side of `pins`: only `pins.worldPack.hash`, when there is one.
fn pack_hash_pin(pins: &Value) -> Option<(String, Value)> {
    let hash = pins.get("worldPack")?.get("hash")?;
    let pack = Value::Object(vec![("hash".to_owned(), hash.clone())]);
    Some((
        "pins".to_owned(),
        Value::Object(vec![("worldPack".to_owned(), pack)]),
    ))
}

/// The sim side of `pins`: everything but `pins.worldPack.hash`.
fn without_pack_hash(pins: &Value) -> Value {
    let Value::Object(fields) = pins else {
        return pins.clone();
    };
    Value::Object(
        fields
            .iter()
            .map(|(key, value)| match value {
                Value::Object(pack) if key == "worldPack" => (
                    key.clone(),
                    Value::Object(pack.iter().filter(|(k, _)| k != "hash").cloned().collect()),
                ),
                _ => (key.clone(), value.clone()),
            })
            .collect(),
    )
}

/// `simHash`, `lookHash` and `versionHash`.
#[must_use]
pub fn hashes(recipe: &Recipe) -> Hashes {
    let sim = tagged_blake3(
        "wishbox/sim/1",
        canonical_json(&projection(recipe, false)).as_bytes(),
    );
    let look = tagged_blake3(
        "wishbox/look/1",
        canonical_json(&projection(recipe, true)).as_bytes(),
    );
    let mut both = [0u8; 64];
    both[..32].copy_from_slice(&sim);
    both[32..].copy_from_slice(&look);
    Hashes {
        sim,
        look,
        version: blake3(&both),
    }
}

/// Lower-case hex, the form hashes take in JSON.
#[must_use]
pub fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        let _ = write!(out, "{b:02x}");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::parse_json;
    use crate::testing::skeleton;

    #[test]
    fn matches_the_blake3_reference_vectors() {
        let input: Vec<u8> = (0..102_400u32)
            .map(|i| u8::try_from(i % 251).unwrap())
            .collect();
        let expected = [
            (
                0,
                "af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262",
            ),
            (
                1,
                "2d3adedff11b61f14c886e35afa036736dcd87a74d27b5c1510225d0f592e213",
            ),
            (
                64,
                "4eed7141ea4a5cd4b788606bd23f46e212af9cacebacdc7d1f4c6dc7f2511b98",
            ),
            (
                65,
                "de1e5fa0be70df6d2be8fffd0e99ceaa8eb6e8c93a63f2d8d1c30ecb6b263dee",
            ),
            (
                1024,
                "42214739f095a406f3fc83deb889744ac00df831c10daa55189b5d121c855af7",
            ),
            (
                1025,
                "d00278ae47eb27b34faecf67b4fe263f82d5412916c1ffd97c8cb7fb814b8444",
            ),
            (
                2048,
                "e776b6028c7cd22a4d0ba182a8bf62205d2ef576467e838ed6f2529b85fba24a",
            ),
            (
                3072,
                "b98cb0ff3623be03326b373de6b9095218513e64f1ee2edd2525c7ad1e5cffd2",
            ),
            (
                31744,
                "62b6960e1a44bcc1eb1a611a8d6235b6b4b78f32e7abc4fb4c6cdcce94895c47",
            ),
            (
                102_400,
                "bc3e3d41a1146b069abffad3c0d44860cf664390afce4d9661f7902e7943e085",
            ),
        ];
        for (len, digest) in expected {
            assert_eq!(hex(&blake3(&input[..len])), digest, "length {len}");
        }
    }

    #[test]
    fn formats_numbers_as_ecmascript_does() {
        for (n, text) in [
            (0.0, "0"),
            (-0.0, "0"),
            (1.0, "1"),
            (-60.0, "-60"),
            (0.5, "0.5"),
            (1e21, "1e+21"),
            (1e20, "100000000000000000000"),
            (1.5e-7, "1.5e-7"),
            (1e-7, "1e-7"),
            (0.000_001, "0.000001"),
            (123.456, "123.456"),
            (4.5e300, "4.5e+300"),
        ] {
            assert_eq!(format_number(n), text);
        }
    }

    #[test]
    fn writes_canonical_json() {
        let v =
            parse_json(r#"{"b":[1,"x\u0001\"\\\b\f\n\r\t"],"a":{"z":null,"y":true,"x":false}}"#)
                .unwrap();
        assert_eq!(
            canonical_json(&v),
            r#"{"a":{"x":false,"y":true,"z":null},"b":[1,"x\u0001\"\\\b\f\n\r\t"]}"#
        );
    }

    #[test]
    fn keeps_look_edits_out_of_sim_hash() {
        let base = skeleton();
        let mut doc = base.document().clone();
        if let Value::Object(fields) = &mut doc {
            for (k, v) in fields.iter_mut() {
                if k == "text" {
                    *v = parse_json(r#"[{"id":"title","text":"Other"}]"#).unwrap();
                }
            }
        }
        let edited = Recipe::from_value(doc);
        let (a, b) = (hashes(&base), hashes(&edited));
        assert_eq!(a.sim, b.sim);
        assert_ne!(a.look, b.look);
        assert_ne!(a.version, b.version);
        let renamed = Recipe::from_json(&base.to_json().replace("out-of-time", "clock")).unwrap();
        assert_ne!(hashes(&renamed).sim, a.sim);
        assert_eq!(
            projection(&Recipe::from_value(Value::Null), false),
            Value::Null
        );
    }
}
