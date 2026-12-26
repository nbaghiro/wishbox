//! Mechanic modules: bytecode, the verifier, the interpreter with exact fuel, the API registry
//! and its costs, needs bound to recipe names, and the module pass in the Rules phase
//! (monorepo.md, Crates).

mod api;
mod bytecode;
mod interp;
mod needs;
mod pass;
mod verify;

pub use api::{ApiEntry, Registry, api_registry};
pub use bytecode::{DecodeError, MODULE_MAGIC, MODULE_VERSION, Module, Op, encode};
pub use interp::{RunError, run};
pub use needs::{BoundNeeds, Need, NeedKind, NeedsError, bind};
pub use pass::{FUEL_PER_STEP, Scripts};
pub use verify::{VerifyError, verify};
