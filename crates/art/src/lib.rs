//! Parametric parts and shapes, finishes and their palettes, world look tokens, overlay tokens
//! for in-game widgets, and contrast and colour-vision maths (monorepo.md, Crates).

mod contrast;
mod finish;
mod overlay;
mod palettes;
mod parts;
mod shapes;
mod tokens;

pub use contrast::{Cvd, contrast, luminance, simulate_cvd};
pub use finish::Finish;
pub use overlay::{OverlayTokens, overlay_tokens};
pub use palettes::{PALETTES, Palette, Rgb};
pub use parts::{Character, Geometry, Polygon, build};
pub use shapes::{Shape, outline};
pub use tokens::WorldLook;
