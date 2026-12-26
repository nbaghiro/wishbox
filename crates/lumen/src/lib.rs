//! Review: verdicts, the effect graph, the checkable subset, derived goals, fact providers,
//! reach estimates, the planner, search, sampled play, the kid bot, per-seat checks, findings,
//! fixes, certificates, and module probes and admission (monorepo.md, Crates).

mod admit;
mod bot;
mod certify;
mod effects;
mod findings;
mod fix;
mod goals;
mod planner;
mod probes;
mod providers;
mod reach;
mod sample;
mod search;
mod seats;
mod subset;
mod verdict;

pub use admit::{AdmitError, admit};
pub use bot::{BotKind, pad_for};
pub use certify::certify;
pub use effects::{EffectGraph, effects};
pub use findings::{Finding, FindingKind};
pub use fix::{Edit, Fix, fixes};
pub use goals::{Goal, goals};
pub use planner::{Plan, plan};
pub use probes::{Probe, probe};
pub use providers::{FactProvider, ProviderId, StatClock, estimate};
pub use reach::{Reach, reach};
pub use sample::{Run, play};
pub use search::{Poll, Review, ReviewConfig, ReviewError, Reviewer, SeatConfig};
pub use seats::{SeatCheck, check_seats};
pub use subset::{Gap, in_subset};
pub use verdict::{Claim, ClaimClass, REVIEW_MAGIC, Unknown};
