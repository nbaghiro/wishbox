//! Review cache keys (build-plan.md 3.3, D13): the simulation and look review keys and the review
//! config they cover. Each is hashed as the JCS bytes of its parts under its own tag.

use crate::hash::{canonical_json, hex, tagged_blake3};
use crate::recipe::Value;

/// `review_config`: what a review run depends on beyond the recipe and the builds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewConfig {
    pub seed_set: Vec<u64>,
    pub work_unit_budget: u64,
    pub bot_profile_version: u32,
    pub verdict_policy_version: u32,
}

/// A `u64` as a decimal string, since a JSON number holds integers exactly only up to 2^53
/// (RFC 8785 section 6).
fn wide(n: u64) -> Value {
    Value::String(n.to_string())
}

fn number(n: u32) -> Value {
    Value::Number(f64::from(n))
}

fn hash_field(name: &str, hash: &[u8; 32]) -> (String, Value) {
    (name.to_owned(), Value::String(hex(hash)))
}

fn jcs_hash(tag: &str, fields: Vec<(String, Value)>) -> [u8; 32] {
    tagged_blake3(tag, canonical_json(&Value::Object(fields)).as_bytes())
}

impl ReviewConfig {
    /// `review_config_hash`, tagged `wishbox/review-config/1`.
    #[must_use]
    pub fn hash(&self) -> [u8; 32] {
        jcs_hash(
            "wishbox/review-config/1",
            vec![
                (
                    "seed_set".to_owned(),
                    Value::Array(self.seed_set.iter().copied().map(wide).collect()),
                ),
                ("work_unit_budget".to_owned(), wide(self.work_unit_budget)),
                (
                    "bot_profile_version".to_owned(),
                    number(self.bot_profile_version),
                ),
                (
                    "verdict_policy_version".to_owned(),
                    number(self.verdict_policy_version),
                ),
            ],
        )
    }
}

/// `sim_review_key`: reused verdicts, tapes and bot results are keyed by it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SimReviewKey {
    pub sim_hash: [u8; 32],
    pub review_build_hash: [u8; 32],
    pub compiler_build_hash: [u8; 32],
    pub api_major: u32,
    pub review_config_hash: [u8; 32],
}

impl SimReviewKey {
    /// The key's cache identity, tagged `wishbox/sim-review-key/1`: equal only when every part is
    /// equal.
    #[must_use]
    pub fn digest(&self) -> [u8; 32] {
        jcs_hash(
            "wishbox/sim-review-key/1",
            vec![
                hash_field("sim_hash", &self.sim_hash),
                hash_field("review_build_hash", &self.review_build_hash),
                hash_field("compiler_build_hash", &self.compiler_build_hash),
                ("api_major".to_owned(), number(self.api_major)),
                hash_field("review_config_hash", &self.review_config_hash),
            ],
        )
    }
}

/// `look_review_key`: reused look and text check results are keyed by it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LookReviewKey {
    pub look_hash: [u8; 32],
    pub sim_hash: [u8; 32],
    pub route_tape_hash: [u8; 32],
    pub render_build_hash: [u8; 32],
    pub check_versions: Vec<(String, u32)>,
    pub viewports: Vec<[u32; 2]>,
    pub tier: u8,
}

impl LookReviewKey {
    /// The key's cache identity, tagged `wishbox/look-review-key/1`: equal only when every part is
    /// equal.
    #[must_use]
    pub fn digest(&self) -> [u8; 32] {
        let checks = self
            .check_versions
            .iter()
            .map(|(name, version)| {
                Value::Array(vec![Value::String(name.clone()), number(*version)])
            })
            .collect();
        let viewports = self
            .viewports
            .iter()
            .map(|[width, height]| Value::Array(vec![number(*width), number(*height)]))
            .collect();
        jcs_hash(
            "wishbox/look-review-key/1",
            vec![
                hash_field("look_hash", &self.look_hash),
                hash_field("sim_hash", &self.sim_hash),
                hash_field("route_tape_hash", &self.route_tape_hash),
                hash_field("render_build_hash", &self.render_build_hash),
                ("check_versions".to_owned(), Value::Array(checks)),
                ("viewports".to_owned(), Value::Array(viewports)),
                ("tier".to_owned(), number(u32::from(self.tier))),
            ],
        )
    }
}
