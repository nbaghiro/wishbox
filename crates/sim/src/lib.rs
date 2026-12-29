//! The deterministic simulation: the world arena, the fixed step, seats and rigs, the kernel
//! modes, the block runners, tapes, queries, rule cost and the state hash (monorepo.md, Crates).

mod cost;
mod frame;
mod math;
mod modules;
mod pack;
mod query;
mod refs;
mod rig;
mod rng;
mod seats;
mod spaces;
mod state_hash;
mod step;
mod tape;
mod world;

mod modes {
    pub mod char3d;
    pub mod collide;
    pub mod free2d;
    pub mod grid;
    pub mod none;
    pub mod path;
    pub mod plat2d;
}

mod blocks {
    pub mod behaviours;
    pub mod controls;
    pub mod graphs;
    pub mod outcome;
    pub mod rules;
    pub mod schedules;
    pub mod slots;
    pub mod spawners;
    pub mod states;
    pub mod stats;
    pub mod view;
}

pub use blocks::outcome::Status;
pub use cost::{BLOCK_BUDGET, Budget, FIRING_CAP};
pub use math::{
    Finite, S32, SVec3, Site, Vec3, acos, acosh, asin, asinh, atan, atan2, atanh, cbrt, cosh, exp,
    exp_m1, exp2, hypot, ln, ln_1p, log2, log10, pow, rem, sinh, tan, tanh, to_i32_sat, to_u32_sat,
    wave,
};
pub use modes::collide::{Modes, Motion, PhysicsMode, overlaps};
pub use modules::{ACTIONS, GAME_OWNER, Kick, Steer, Surface};
pub use query::{COUNT, POINT, QueryError, query};
pub use rig::{Rig, VIEW_HALF_HEIGHT, VIEW_HALF_WIDTH};
pub use rng::{Owner, Rng, Source, draw_at, splitmix64, stream_key};
pub use seats::{
    CHARACTER_LAYOUT, CHOICE, CHOICES_PER_STEP, JOIN, LEAVE, Pad, SeatError, SeatState,
};
pub use state_hash::{
    STATE_TAG, Section, Stream, group_hashes, hash64, hash256, sections, xxh3_64,
};
pub use step::{
    ABI_VERSION, BUILD_ID, Fault, FaultKind, Game, LoadError, NoModules, Phase, RestoreError,
    SNAPSHOT_HEADER_LEN, SNAPSHOT_MAGIC, SNAPSHOT_VERSION, STEPS_PER_CALL, StepCtx, StepHooks,
    StepOut, Stop,
};
pub use tape::{TAPE_MAGIC, TAPE_VERSION, Tape, TapeError, TapeEvent, TapeStep};
