//! Review cache keys (build-plan.md 3.3, D13): the simulation and look review keys and the review
//! config they cover.

use crate::hash::{canonical_json, tagged_blake3};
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

fn push_len(bytes: &mut Vec<u8>, len: usize) {
    bytes.extend_from_slice(&u32::try_from(len).unwrap_or(u32::MAX).to_le_bytes());
}

impl ReviewConfig {
    /// `review_config_hash`: the JCS bytes of the config, tagged `wishbox/review-config/1`.
    #[must_use]
    pub fn hash(&self) -> [u8; 32] {
        let doc = Value::Object(vec![
            (
                "seed_set".to_owned(),
                Value::Array(self.seed_set.iter().copied().map(wide).collect()),
            ),
            ("work_unit_budget".to_owned(), wide(self.work_unit_budget)),
            (
                "bot_profile_version".to_owned(),
                Value::Number(f64::from(self.bot_profile_version)),
            ),
            (
                "verdict_policy_version".to_owned(),
                Value::Number(f64::from(self.verdict_policy_version)),
            ),
        ]);
        tagged_blake3("wishbox/review-config/1", canonical_json(&doc).as_bytes())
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
    /// The key's cache identity: equal only when every part is equal.
    #[must_use]
    pub fn digest(&self) -> [u8; 32] {
        let mut bytes = Vec::with_capacity(4 * 32 + 4);
        bytes.extend_from_slice(&self.sim_hash);
        bytes.extend_from_slice(&self.review_build_hash);
        bytes.extend_from_slice(&self.compiler_build_hash);
        bytes.extend_from_slice(&self.api_major.to_le_bytes());
        bytes.extend_from_slice(&self.review_config_hash);
        tagged_blake3("wishbox/sim-review-key/1", &bytes)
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
    /// The key's cache identity: equal only when every part is equal. Each list is written with
    /// its length first, and each check name with its byte length, so no two keys share bytes.
    #[must_use]
    pub fn digest(&self) -> [u8; 32] {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(&self.look_hash);
        bytes.extend_from_slice(&self.sim_hash);
        bytes.extend_from_slice(&self.route_tape_hash);
        bytes.extend_from_slice(&self.render_build_hash);
        push_len(&mut bytes, self.check_versions.len());
        for (name, version) in &self.check_versions {
            push_len(&mut bytes, name.len());
            bytes.extend_from_slice(name.as_bytes());
            bytes.extend_from_slice(&version.to_le_bytes());
        }
        push_len(&mut bytes, self.viewports.len());
        for [width, height] in &self.viewports {
            bytes.extend_from_slice(&width.to_le_bytes());
            bytes.extend_from_slice(&height.to_le_bytes());
        }
        bytes.push(self.tier);
        tagged_blake3("wishbox/look-review-key/1", &bytes)
    }
}
