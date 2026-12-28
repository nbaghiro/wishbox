//! The native host library: the same instances as the wasm builds behind a safe Rust API, and
//! the C header for the `wb_*` functions `abi.rs` exports from it. Never on the verdict path.

use crate::review::ReviewHost;
use crate::sim::{Buffer, Loc, SimHost, TRACE_HEADER, status};

/// The largest `TraceOut` `Game::trace` makes room for, enough for about 16 million steps.
const MAX_TRACE_BYTES: u32 = 1 << 27;

const IO: Loc = Loc {
    buffer: Buffer::Io,
    offset: 0,
};

fn stage(host: &mut SimHost, bytes: &[u8]) {
    if host.io.len() < bytes.len() {
        host.io.resize(bytes.len().next_multiple_of(16), 0);
    }
    host.io[..bytes.len()].copy_from_slice(bytes);
}

/// A loaded game.
#[derive(Debug, Clone, PartialEq)]
pub struct Game {
    host: SimHost,
}

/// A binary recipe from recipe JSON, or why there's none.
///
/// # Errors
///
/// The JSON or binary error, as text.
pub fn recipe_binary(json: &str) -> Result<Vec<u8>, String> {
    let recipe = schema::Recipe::from_json(json).map_err(|e| format!("{e:?}"))?;
    schema::to_binary(&recipe).map_err(|e| format!("{e:?}"))
}

fn loaded(binary: &[u8], seed: u64, review_bytes: u32) -> Result<SimHost, u32> {
    let mut host = SimHost::new();
    let len = u32::try_from(binary.len()).map_err(|_| status::BAD_ARG)?;
    host.prepare(len, 4096, review_bytes, 0);
    stage(&mut host, binary);
    match host.load(0, binary.len(), 0, seed) {
        status::OK => Ok(host),
        code => Err(code),
    }
}

impl Game {
    /// Loads a binary recipe.
    ///
    /// # Errors
    ///
    /// The `load` status.
    pub fn load(binary: &[u8], seed: u64) -> Result<Game, u32> {
        loaded(binary, seed, 0).map(|host| Game { host })
    }

    #[must_use]
    pub fn seat_capacity(&self) -> u32 {
        self.host.seat_capacity()
    }

    pub fn seat_event(&mut self, seat: u32, kind: u32, arg: u32) -> u32 {
        self.host.seat_event(seat, kind, arg)
    }

    pub fn pads_mut(&mut self) -> &mut [u8] {
        self.host.pads_mut()
    }

    /// Runs up to `n` steps and returns the `StepResult`.
    pub fn step(&mut self, n: u32) -> u32 {
        self.host.step(n)
    }

    #[must_use]
    pub fn frame(&self) -> &[u8] {
        self.host.frame()
    }

    #[must_use]
    pub fn report(&self) -> &[u8; 64] {
        self.host.report()
    }

    #[must_use]
    pub fn hash64(&self) -> u64 {
        self.host.hash64()
    }

    #[must_use]
    pub fn snapshot(&self) -> Vec<u8> {
        self.host
            .game
            .as_ref()
            .map_or_else(Vec::new, sim::Game::snapshot)
    }

    pub fn restore(&mut self, snapshot: &[u8]) -> u32 {
        stage(&mut self.host, snapshot);
        self.host.restore_from(IO, snapshot.len())
    }

    /// The `TraceOut` of replaying a tape on this freshly loaded game (abi-v1.md 11.6), which
    /// leaves the game at the tape's end. A `TraceOut` whose status is `TapeFinalHash` or
    /// `TapeOutcome` still holds every step's hash.
    ///
    /// # Errors
    ///
    /// The `trace` status when no replay ran to a `TraceOut`, `TraceNotFresh` included.
    pub fn trace(&mut self, tape: &[u8]) -> Result<Vec<u8>, u32> {
        stage(&mut self.host, tape);
        let out = Loc {
            buffer: Buffer::Io,
            offset: tape.len().next_multiple_of(16),
        };
        let mut code = self.host.trace(IO, tape.len(), out);
        if code == status::NO_ROOM {
            let r = self.host.report();
            let need = u32::from_le_bytes([r[8], r[9], r[10], r[11]]).min(MAX_TRACE_BYTES);
            let end = usize::try_from(need)
                .ok()
                .and_then(|n| n.checked_add(out.offset))
                .ok_or(status::BAD_ARG)?;
            self.host.io.resize(end, 0);
            code = self.host.trace(IO, tape.len(), out);
        }
        match code & 0xFFFF {
            status::OK | status::TAPE_FINAL_HASH | status::TAPE_OUTCOME => {
                let trace = &self.host.io[out.offset..];
                let run = u32::from_le_bytes([trace[4], trace[5], trace[6], trace[7]]);
                let len = usize::try_from(run).map_err(|_| status::BAD_ARG)? * 8 + TRACE_HEADER;
                Ok(trace[..len].to_vec())
            }
            _ => Err(code),
        }
    }
}

/// A review over a loaded game.
#[derive(Debug, Clone, PartialEq)]
pub struct Reviewer {
    host: ReviewHost,
}

impl Reviewer {
    /// Loads a binary recipe with a review region of `review_bytes`.
    ///
    /// # Errors
    ///
    /// The `load` status.
    pub fn load(binary: &[u8], seed: u64, review_bytes: u32) -> Result<Reviewer, u32> {
        let mut host = ReviewHost::new();
        let len = u32::try_from(binary.len()).map_err(|_| status::BAD_ARG)?;
        host.sim.prepare(len, 4096, review_bytes, 0);
        stage(&mut host.sim, binary);
        match host.load(0, binary.len(), 0, seed) {
            status::OK => Ok(Reviewer { host }),
            code => Err(code),
        }
    }

    pub fn begin(&mut self, config: &[u8]) -> u32 {
        stage(&mut self.host.sim, config);
        self.host.begin(IO)
    }

    pub fn poll(&mut self, units: u32) -> u32 {
        self.host.poll(units)
    }

    #[must_use]
    pub fn output(&self) -> &[u8] {
        self.host.region()
    }
}

/// The C functions, as `(return type, name, parameters)`.
pub const C_FUNCTIONS: [(&str, &str, &str); 21] = [
    ("wb_host *", "new", "int review"),
    ("void", "free", "wb_host *host"),
    ("uint32_t", "abi_version", "void"),
    ("const uint8_t *", "regions_ptr", "wb_host *host"),
    (
        "uint32_t",
        "prepare",
        "wb_host *host, uint32_t in_bytes, uint32_t io_bytes, uint32_t review_bytes, uint32_t flags",
    ),
    (
        "uint32_t",
        "load",
        "wb_host *host, const uint8_t *bin, uint32_t len, const uint8_t *pack, uint32_t pack_len, uint64_t seed",
    ),
    ("uint32_t", "seat_capacity", "const wb_host *host"),
    ("uint8_t *", "pads_ptr", "wb_host *host"),
    (
        "uint32_t",
        "seat_event",
        "wb_host *host, uint32_t seat, uint32_t kind, uint32_t arg",
    ),
    ("uint32_t", "step", "wb_host *host, uint32_t n"),
    ("const uint8_t *", "frame_ptr", "const wb_host *host"),
    ("uint32_t", "snapshot_len", "const wb_host *host"),
    (
        "uint32_t",
        "snapshot_into",
        "wb_host *host, uint8_t *out, uint32_t cap",
    ),
    (
        "uint32_t",
        "restore_from",
        "wb_host *host, const uint8_t *snapshot, uint32_t len",
    ),
    ("uint64_t", "hash64", "const wb_host *host"),
    (
        "uint32_t",
        "hash_groups",
        "wb_host *host, uint8_t *out, uint32_t cap",
    ),
    ("uint32_t", "hash256", "wb_host *host, uint8_t *out"),
    (
        "uint32_t",
        "query",
        "wb_host *host, uint32_t kind, const uint8_t *args, uint8_t *out",
    ),
    (
        "uint32_t",
        "trace",
        "wb_host *host, const uint8_t *tape, uint32_t len, uint8_t *out, uint32_t cap",
    ),
    (
        "uint32_t",
        "review_begin",
        "wb_host *host, const uint8_t *cfg, uint32_t len",
    ),
    ("uint32_t", "review_poll", "wb_host *host, uint32_t units"),
];

/// The C header, generated from [`C_FUNCTIONS`] plus the review output pointer.
#[must_use]
pub fn c_header() -> String {
    let mut out = String::from(
        "/* Generated by `wbx header`. The native host library's C ABI (abi-v1.md 4). */\n\
         #ifndef WISHBOX_H\n#define WISHBOX_H\n\n#include <stdint.h>\n\n\
         #ifdef __cplusplus\nextern \"C\" {\n#endif\n\n\
         typedef struct wb_host wb_host;\n\n",
    );
    let lines: String = C_FUNCTIONS
        .iter()
        .map(|(ret, name, params)| [ret, " wb_", name, "(", params, ");\n"].concat())
        .collect();
    out.push_str(&lines);
    out.push_str("const uint8_t *wb_review_out_ptr(const wb_host *host);\n");
    out.push_str("\n#ifdef __cplusplus\n}\n#endif\n\n#endif\n");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const SKELETON: &str = include_str!("../../../harness/corpus/recipes/skeleton.json");
    const WIN: &str = include_str!("../../../harness/corpus/recipes/skeleton-win.json");

    #[test]
    fn runs_a_game_natively() {
        let bin = recipe_binary(SKELETON).unwrap();
        let mut g = Game::load(&bin, 7).unwrap();
        assert_eq!(g.seat_capacity(), 1);
        assert_eq!(g.seat_event(0, 1, 0), 0);
        assert_eq!(g.pads_mut().len(), 16);
        assert_eq!(g.step(10), 10);
        assert_ne!(g.frame(), &[] as &[u8]);
        assert_eq!(g.report()[0], 1);
        let snap = g.snapshot();
        let at = g.hash64();
        g.step(3);
        assert_eq!(g.restore(&snap), 0);
        assert_eq!(g.hash64(), at);
        let fresh = sim::Game::load(&bin, 7).unwrap();
        let mut tape = sim::Tape::new(&fresh);
        tape.steps.push(sim::TapeStep {
            events: vec![sim::TapeEvent {
                seat: 0,
                kind: sim::JOIN,
                arg: 0,
            }],
            pads: vec![0; 16],
        });
        let bytes = tape.encode();
        assert_eq!(
            g.trace(&bytes).map_err(|c| c & 0xFFFF),
            Err(status::TRACE_NOT_FRESH)
        );
        let mut straight = fresh.clone();
        straight.seat_event(0, sim::JOIN, 0).unwrap();
        straight.step(1);
        let mut t = Game::load(&bin, 7).unwrap();
        let out = t.trace(&bytes).unwrap();
        assert_eq!(out.len(), 56 + 8);
        assert_eq!(out[..10], [0, 0, 0, 0, 1, 0, 0, 0, 0, 0]);
        assert_eq!(out[24..56], straight.hash256());
        assert_eq!(out[56..], straight.hash64().to_le_bytes());
        assert_eq!(t.hash64(), straight.hash64());
        assert_eq!(
            t.trace(&bytes).map_err(|c| c & 0xFFFF),
            Err(status::TRACE_NOT_FRESH)
        );
        let mut wrong = bytes.clone();
        wrong.pop();
        wrong.push(1);
        wrong.extend_from_slice(&[0; 32]);
        let mismatch = Game::load(&bin, 7).unwrap().trace(&wrong).unwrap();
        assert_eq!(mismatch.len(), 56 + 8);
        assert_eq!(
            u32::from_le_bytes(mismatch[..4].try_into().unwrap()) & 0xFFFF,
            status::TAPE_FINAL_HASH
        );
        assert_eq!(mismatch[9] & 1, 0);
        assert_eq!(mismatch[56..], out[56..]);
        let mut other = Game::load(&bin, 7).unwrap();
        assert_eq!(other.trace(b"nope"), Err(status::TAPE_BAD_MAGIC));
        assert_eq!(Game::load(&[0; 4], 1), Err(status::RECIPE_BAD_MAGIC));
        assert!(recipe_binary("{").is_err());
        assert!(recipe_binary("{}").is_err());
    }

    #[test]
    fn traces_an_outcome_natively() {
        let bin = recipe_binary(WIN).unwrap();
        let fresh = sim::Game::load(&bin, 7).unwrap();
        let mut tape = sim::Tape::new(&fresh);
        tape.steps.push(sim::TapeStep {
            events: vec![sim::TapeEvent {
                seat: 0,
                kind: sim::JOIN,
                arg: 0,
            }],
            pads: vec![0; 16],
        });
        let with_outcome = |result: u8| {
            let mut bytes = tape.encode();
            bytes.pop();
            bytes.push(2);
            bytes.extend_from_slice(&[result, 1, 0, 0, 0, 0, 0, 0]);
            bytes
        };
        let won = Game::load(&bin, 7)
            .unwrap()
            .trace(&with_outcome(1))
            .unwrap();
        assert_eq!(won[..10], [0, 0, 0, 0, 1, 0, 0, 0, 2, 2]);
        let lost = Game::load(&bin, 7)
            .unwrap()
            .trace(&with_outcome(2))
            .unwrap();
        assert_eq!(
            u32::from_le_bytes(lost[..4].try_into().unwrap()) & 0xFFFF,
            status::TAPE_OUTCOME
        );
        assert_eq!(lost[9] & 2, 0);
        assert_eq!(lost.len(), 56 + 8);
        assert_eq!(lost[56..], won[56..]);
    }

    // spec/abi-v1.md 11.6: the TraceOut holds 56 + 8 × steps bytes, so a long tape needs more
    // than the io region `load` left.
    #[test]
    fn makes_room_for_a_long_trace_natively() {
        let bin = recipe_binary(SKELETON).unwrap();
        let fresh = sim::Game::load(&bin, 7).unwrap();
        let mut tape = sim::Tape::new(&fresh);
        let mut straight = fresh.clone();
        straight.seat_event(0, sim::JOIN, 0).unwrap();
        let mut hashes = Vec::new();
        for n in 0..900u32 {
            let mut pad = vec![0; 16];
            pad[0] = 1;
            pad[4] = u8::try_from(n % 200).unwrap();
            straight.pads_mut().copy_from_slice(&pad);
            straight.step(1);
            hashes.extend_from_slice(&straight.hash64().to_le_bytes());
            tape.steps.push(sim::TapeStep {
                events: if n == 0 {
                    vec![sim::TapeEvent {
                        seat: 0,
                        kind: sim::JOIN,
                        arg: 0,
                    }]
                } else {
                    vec![]
                },
                pads: pad,
            });
        }
        let bytes = tape.encode();
        let mut g = Game::load(&bin, 7).unwrap();
        let out = g.trace(&bytes).unwrap();
        assert_eq!(out.len(), 56 + 8 * 900);
        assert_eq!(out[..8], [0, 0, 0, 0, 0x84, 0x03, 0, 0]);
        assert_eq!(out[24..56], straight.hash256());
        assert_eq!(out[56..], hashes[..]);
    }

    #[test]
    fn reviews_natively() {
        let bin = recipe_binary(WIN).unwrap();
        let mut r = Reviewer::load(&bin, 7, 70_000).unwrap();
        let mut cfg = vec![0u8; 80];
        cfg[..4].copy_from_slice(b"WBCF");
        cfg[4] = 1;
        cfg[6] = 1;
        cfg[8..16].copy_from_slice(&1_000_000u64.to_le_bytes());
        cfg[16] = 1;
        cfg[28..32].copy_from_slice(&4096u32.to_le_bytes());
        cfg[32..36].copy_from_slice(&65_536u32.to_le_bytes());
        cfg[72] = 7;
        assert_eq!(r.begin(&cfg), 0);
        while r.poll(100) & 0xFF == 1 {}
        assert_eq!(&r.output()[..4], b"WBRV");
        assert_eq!(Reviewer::load(&[0; 4], 1, 0), Err(status::RECIPE_BAD_MAGIC));
    }

    #[test]
    fn writes_every_function_into_the_header() {
        let h = c_header();
        for (_, name, _) in C_FUNCTIONS {
            assert!(h.contains(&format!("wb_{name}(")), "{name}");
        }
        assert!(h.contains("wb_review_out_ptr("));
    }
}
