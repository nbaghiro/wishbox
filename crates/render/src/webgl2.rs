//! The renderer and its backends. The WebGL2 backend builds triangle lists the page's GL
//! context uploads; no GL type appears in Rust. The CPU backend draws into a canvas.

use crate::cpu::Canvas;
use crate::frame::FrameData;
use crate::framing::{Framing, Rect};
use crate::mesh::{Mesh, triangulate};
use crate::pack::Tier;
use crate::{hud, ink2d, pick, toon3d};
use art::{Finish, WorldLook, overlay_tokens};
use schema::FrameError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Backend {
    Cpu,
    WebGl2,
}

/// One renderer per page.
#[derive(Debug, Clone, PartialEq)]
pub struct Renderer {
    pub backend: Backend,
    pub tier: Tier,
    frame: Option<FrameData>,
    alpha: f32,
}

impl Renderer {
    #[must_use]
    pub fn new(backend: Backend, tier: Tier) -> Renderer {
        Renderer {
            backend,
            tier,
            frame: None,
            alpha: 1.0,
        }
    }

    /// Takes the latest frame and how far between its last two steps to draw.
    ///
    /// # Errors
    ///
    /// When the bytes aren't a frame; the previous frame stays.
    pub fn frame(&mut self, bytes: &[u8], alpha: f32) -> Result<(), FrameError> {
        self.frame = Some(FrameData::read(bytes)?);
        self.alpha = alpha;
        Ok(())
    }

    #[must_use]
    pub fn current(&self) -> Option<&FrameData> {
        self.frame.as_ref()
    }

    fn finish(&self) -> Finish {
        match self.frame.as_ref().map_or(1, |f| f.view.camera) {
            0..=2 => Finish::Ink,
            _ => Finish::Toon,
        }
    }

    /// The frame drawn on the CPU as RGBA bytes.
    #[must_use]
    pub fn still(&self, width: u16, height: u16) -> Vec<u8> {
        let finish = self.finish();
        let look = WorldLook::for_finish(finish);
        let mut canvas = Canvas::new(width, height, look.ground);
        if let Some(frame) = &self.frame {
            let framing = Framing::new(&frame.view, width, height);
            let palette = finish.palette();
            match finish {
                Finish::Ink => {
                    ink2d::draw(&mut canvas, &framing, &frame.items, self.alpha, palette);
                }
                Finish::Toon => {
                    toon3d::draw(&mut canvas, &framing, &frame.items, self.alpha, palette);
                }
            }
            if frame.ended && self.tier.faces() {
                hud::end_banner(&mut canvas, &overlay_tokens(&look, finish));
            }
        }
        canvas.pixels
    }

    /// The triangles of every item in pixel space, for the WebGL2 host to upload.
    #[must_use]
    pub fn draw(&self, width: u16, height: u16) -> Mesh {
        let mut out = Mesh::default();
        let Some(frame) = &self.frame else {
            return out;
        };
        let framing = Framing::new(&frame.view, width, height);
        for item in &frame.items {
            let r = framing.rect(
                [item.at(self.alpha)[0], item.at(self.alpha)[1]],
                [item.half[0], item.half[1]],
            );
            let corners =
                [r.x0, r.y0, r.x1, r.y1].map(|v| f32::from(i16::try_from(v).unwrap_or(0)));
            let quad = [
                [corners[0], corners[1]],
                [corners[2], corners[1]],
                [corners[2], corners[3]],
                [corners[0], corners[3]],
            ];
            out.vertices.extend(triangulate(&quad).vertices);
        }
        out
    }

    /// The topmost item under a pixel.
    #[must_use]
    pub fn pick(&self, x: i32, y: i32, width: u16, height: u16) -> Option<u32> {
        let frame = self.frame.as_ref()?;
        pick::pick(
            frame,
            &Framing::new(&frame.view, width, height),
            x,
            y,
            self.alpha,
        )
    }

    /// An item's screen rectangle, for anchoring page UI to it.
    #[must_use]
    pub fn anchor(&self, key: u32, width: u16, height: u16) -> Option<Rect> {
        let frame = self.frame.as_ref()?;
        pick::anchor(
            frame,
            &Framing::new(&frame.view, width, height),
            key,
            self.alpha,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use schema::{FrameLayout, SectionId};

    fn frame_bytes(camera: u8, ended: bool) -> Vec<u8> {
        let layout = FrameLayout::new(&[(SectionId::Draw, 2), (SectionId::Rigs, 1)]);
        let mut out = vec![0; layout.len()];
        let mut draw = [0u8; 64];
        schema::DrawItem {
            key: 3,
            template: 0,
            flags: 0,
            owner: 0,
            space: 0,
            mode: 4,
            anim: 0,
            machine_state: 0xFFFF,
            pos: [0; 3],
            prev: [0; 3],
            half: [0x3F00_0000; 3],
            facing: [0; 3],
        }
        .write(&mut draw);
        let mut rig = [0u8; 48];
        rig[2] = camera;
        rig[28..32].copy_from_slice(&10f32.to_bits().to_le_bytes());
        layout.write_section(&mut out, SectionId::Draw, &[&draw]);
        layout.write_section(&mut out, SectionId::Rigs, &[&rig]);
        layout.write_header(&mut out, 1, 1, if ended { schema::FLAG_ENDED } else { 0 });
        out
    }

    fn colours(rgba: &[u8]) -> usize {
        let mut seen: Vec<&[u8]> = rgba
            .as_chunks::<4>()
            .0
            .iter()
            .map(<[u8; 4]>::as_slice)
            .collect();
        seen.sort_unstable();
        seen.dedup();
        seen.len()
    }

    #[test]
    fn draws_stills_and_meshes() {
        let mut r = Renderer::new(Backend::Cpu, Tier::High);
        assert_eq!(colours(&r.still(8, 8)), 1);
        assert_eq!(r.draw(8, 8), Mesh::default());
        assert_eq!(r.pick(0, 0, 8, 8), None);
        assert!(r.frame(&[1], 1.0).is_err());
        r.frame(&frame_bytes(1, true), 1.0).unwrap();
        assert!(r.current().is_some_and(|f| f.ended));
        let still = r.still(64, 64);
        assert_eq!(still.len(), 64 * 64 * 4);
        assert!(colours(&still) > 1);
        assert_eq!(r.draw(64, 64).vertices.len(), 12);
        assert_eq!(r.pick(32, 32, 64, 64), Some(3));
        assert!(r.anchor(3, 64, 64).is_some());
        let mut toon = Renderer::new(Backend::WebGl2, Tier::Low);
        toon.frame(&frame_bytes(4, false), 0.5).unwrap();
        assert!(colours(&toon.still(64, 64)) > 1);
        assert_eq!(toon.anchor(9, 64, 64), None);
    }
}
