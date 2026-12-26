//! One renderer per page: the frame it draws, framing, the CPU and WebGL2 backends, the
//! `ink2d` and `toon3d` pipelines, meshes, pack look parts, the decorative HUD, glyphs and
//! text, the diff animator, picking, stills and look checks (monorepo.md, Crates).

mod cpu;
mod diff;
mod frame;
mod framing;
mod glyphs;
mod hud;
mod ink2d;
mod look;
mod mesh;
mod pack;
mod pick;
mod text;
mod toon3d;
mod webgl2;

pub use cpu::Canvas;
pub use diff::{Diff, animate_diff};
pub use frame::{FrameData, Item, View};
pub use framing::{Framing, Rect, pixel};
pub use glyphs::{BuiltinGlyphs, GlyphSource};
pub use look::{LookReport, check_look};
pub use mesh::{Mesh, triangulate};
pub use pack::Tier;
pub use text::measure;
pub use webgl2::{Backend, Renderer};
