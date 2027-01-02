//! The one definition of recipes: the eleven blocks, ops, ids and ranks, refs and selectors,
//! condition trees, the vocabulary registry, layout, static analysis, visible text, the frame
//! layout shared by `sim` and `render`, the world pack format, canonical form and hashes,
//! migrations, the binary layout and the recipe index (monorepo.md, Crates).

mod analysis;
mod atoms;
mod binary;
mod draft;
mod expr;
mod frame;
mod hash;
mod ids;
mod index;
mod layout;
mod migrate;
mod ops;
mod pack;
mod recipe;
mod refs;
mod registry;
mod review;
mod text;
mod units;

mod blocks {
    pub mod behaviours;
    pub mod controls;
    pub mod graphs;
    pub mod rules;
    pub mod schedules;
    pub mod slots;
    pub mod spawners;
    pub mod states;
    pub mod stats;
    pub mod things;
    pub mod view;
}

#[cfg(test)]
mod testing;

pub use analysis::{has_goal, sides};
pub use atoms::{ActKind, EventKind, ModeId, OwnerKind, Scheme, ShapeKind, Sides, SpaceKind};
pub use binary::{
    BINARY_ABI, BINARY_FORMAT, BINARY_HEADER_LEN, BINARY_MAGIC, BinaryControl, BinaryCount,
    BinaryError, BinaryRecipe, BinaryRule, BinarySpace, BinaryStat, BinaryTemplate, RecordKind,
    to_binary,
};
pub use blocks::view::{CAMERAS, camera_number};
pub use expr::{
    Aggregate, Arg, CmpOp, Condition, ConditionError, DEPTH_MAX, MathOp, NODES_MAX, Num, Param,
    Party, Quantifier, Selector, StatRef, parse_condition,
};
pub use frame::{
    COUNT_BLOCK, DESCRIPTOR_LEN, DrawItem, FLAG_ENDED, FLAG_NON_FINITE, FLAG_TRUNCATED,
    FRAME_VERSION, FrameError, FrameLayout, FrameView, HEADER_LEN, SectionId,
};
pub use hash::{
    Hashes, blake3, canonical_bytes, canonical_json, hashes, hex, tagged_blake3, tape_hash,
};
pub use ids::{is_id, is_rank, rank_between};
pub use index::{RecipeIndex, index};
pub use layout::{Anchor, LayoutError, anchors};
pub use migrate::{MigrateError, migrate};
pub use ops::{Applied, OPS_PER_VERSION, Op, OpError, Path, Segment, apply};
pub use pack::{PackError, PackSim, PackSpace, pack_hash, pack_look_hash, pack_sim_hash};
pub use recipe::{
    JsonError, JsonErrorKind, Recipe, SEATS_MAX, ValidationCode, ValidationError, Value,
    parse_json, validate,
};
pub use refs::{RefKind, selector_type};
pub use registry::{Entry, Registry, RegistryKind, registry};
pub use review::{LookReviewKey, ReviewConfig, SimReviewKey};
pub use text::{VisibleText, visible_text};
pub use units::{QuantityTag, STEPS_PER_SECOND, Stop, f32_bits, f32_value, per_step};
