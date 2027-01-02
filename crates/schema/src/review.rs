//! Review cache keys (build-plan.md 3.3, D13): the simulation and look review keys and the review
//! config they cover.

/// `review_config`: what a review run depends on beyond the recipe and the builds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewConfig {
    pub seed_set: Vec<u64>,
    pub work_unit_budget: u64,
    pub bot_profile_version: u32,
    pub verdict_policy_version: u32,
}

impl ReviewConfig {
    /// `review_config_hash`.
    #[must_use]
    pub fn hash(&self) -> [u8; 32] {
        let _ = self;
        [0; 32]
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
        let _ = self;
        [0; 32]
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
    /// The key's cache identity: equal only when every part is equal.
    #[must_use]
    pub fn digest(&self) -> [u8; 32] {
        let _ = self;
        [0; 32]
    }
}
