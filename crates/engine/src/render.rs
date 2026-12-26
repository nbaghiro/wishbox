//! The `render.wasm` instance: one renderer, an input buffer the host writes a frame into, and
//! an output buffer for stills. Its exports take and return plain numbers.

use art::{Finish, WorldLook, overlay_tokens};
use render::{Backend, Renderer, Tier};

pub const BACKEND_CPU: u32 = 1;
pub const BACKEND_WEBGL2: u32 = 2;

#[derive(Debug, Clone, PartialEq)]
pub struct RenderHost {
    renderer: Renderer,
    input: Vec<u8>,
    output: Vec<u8>,
}

impl Default for RenderHost {
    fn default() -> RenderHost {
        RenderHost::new(BACKEND_CPU)
    }
}

impl RenderHost {
    #[must_use]
    pub fn new(backend: u32) -> RenderHost {
        let backend = if backend == BACKEND_WEBGL2 {
            Backend::WebGl2
        } else {
            Backend::Cpu
        };
        RenderHost {
            renderer: Renderer::new(backend, Tier::High),
            input: Vec::new(),
            output: Vec::new(),
        }
    }

    /// Writes the overlay tokens for a finish (1 ink, 2 toon) into the output: panel RGB, text
    /// RGB, then the outline width as a u32. Gives the output length.
    pub fn overlay_tokens(&mut self, finish: u32) -> u32 {
        let finish = if finish == 2 {
            Finish::Toon
        } else {
            Finish::Ink
        };
        let t = overlay_tokens(&WorldLook::for_finish(finish), finish);
        let mut out = vec![
            t.panel.0, t.panel.1, t.panel.2, t.text.0, t.text.1, t.text.2, 0, 0,
        ];
        out.extend_from_slice(&t.outline.to_le_bytes());
        self.output = out;
        12
    }

    /// Makes room for `len` input bytes and gives the buffer to write them into.
    pub fn input(&mut self, len: u32) -> &mut [u8] {
        self.input.resize(usize::try_from(len).unwrap_or(0), 0);
        &mut self.input
    }

    /// Draws from the frame in the input buffer; `alpha` is in thousandths.
    pub fn frame(&mut self, alpha_milli: u32) -> u32 {
        let alpha = f32::from(u16::try_from(alpha_milli.min(1000)).unwrap_or(1000)) / 1000.0;
        match self.renderer.frame(&self.input, alpha) {
            Ok(()) => 0,
            Err(_) => 0x0002,
        }
    }

    /// Draws a still into the output buffer and returns its length.
    pub fn still(&mut self, width: u32, height: u32) -> u32 {
        let (Ok(w), Ok(h)) = (u16::try_from(width), u16::try_from(height)) else {
            self.output.clear();
            return 0;
        };
        self.output = self.renderer.still(w, h);
        u32::try_from(self.output.len()).unwrap_or(0)
    }

    /// The key under a pixel of a canvas this size, or `u32::MAX`.
    #[must_use]
    pub fn pick(&self, x: i32, y: i32, width: u32, height: u32) -> u32 {
        let (Ok(w), Ok(h)) = (u16::try_from(width), u16::try_from(height)) else {
            return u32::MAX;
        };
        self.renderer.pick(x, y, w, h).unwrap_or(u32::MAX)
    }

    #[must_use]
    pub fn output(&self) -> &[u8] {
        &self.output
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::tests::loaded;

    #[test]
    fn gives_overlay_tokens() {
        let mut r = RenderHost::default();
        assert_eq!(r.overlay_tokens(1), 12);
        let ink = r.output().to_vec();
        assert_eq!(r.overlay_tokens(2), 12);
        assert_ne!(r.output(), &ink[..]);
    }

    #[test]
    fn draws_a_still_from_a_frame() {
        let mut sim = loaded("skeleton", 7);
        sim.step(0);
        let frame = sim.frame().to_vec();
        let mut r = RenderHost::default();
        r.input(u32::try_from(frame.len()).unwrap())
            .copy_from_slice(&frame);
        assert_eq!(r.frame(1000), 0);
        assert_eq!(r.still(64, 64), 64 * 64 * 4);
        assert_eq!(r.output().len(), 64 * 64 * 4);
        assert_eq!(r.pick(32, 32, 64, 64), 0);
        assert_eq!(r.pick(0, 0, 1 << 20, 64), u32::MAX);
        assert_eq!(r.still(1 << 20, 1), 0);
        let mut gl = RenderHost::new(BACKEND_WEBGL2);
        gl.input(3);
        assert_eq!(gl.frame(2000), 2);
    }
}
