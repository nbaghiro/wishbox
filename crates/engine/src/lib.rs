//! The WebAssembly facade and the four builds (`sim`, `review`, `render` and `schema`, one
//! feature each), and the native host library with its C ABI (monorepo.md, Crates).

mod abi;
mod native;
mod render;
mod review;
mod schema;
mod sim;

pub use self::render::{BACKEND_CPU, BACKEND_WEBGL2, RenderHost};
pub use self::schema::SchemaHost;
pub use self::sim::{Buffer, Loc, SimHost, status};
#[cfg(not(target_arch = "wasm32"))]
pub use abi::c;
pub use native::{C_FUNCTIONS, Game, Reviewer, c_header, recipe_binary};
pub use review::{DONE, FAILED, IDLE, RUNNING, ReviewHost};
