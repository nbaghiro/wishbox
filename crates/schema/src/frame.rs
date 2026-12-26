//! The frame layout `sim` writes and `render` and the overlays read (abi-v1.md 7.1 and 7.2).
//! Floats travel as their f32 bit patterns, so neither side reinterprets them.

pub const FRAME_VERSION: u16 = 1;
pub const HEADER_LEN: usize = 24;
pub const DESCRIPTOR_LEN: usize = 16;
pub const COUNT_BLOCK: usize = 8;

/// Header flag bits.
pub const FLAG_TRUNCATED: u32 = 1;
pub const FLAG_NON_FINITE: u32 = 2;
pub const FLAG_ENDED: u32 = 4;

/// The frame's section ids.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u16)]
pub enum SectionId {
    Draw = 1,
    Rigs = 2,
    Hud = 3,
    HudItems = 4,
    Interactions = 5,
    Options = 6,
    Panels = 7,
    End = 8,
    EndSeats = 9,
}

impl SectionId {
    #[must_use]
    pub fn record_size(self) -> usize {
        match self {
            SectionId::Draw => 64,
            SectionId::Rigs => 48,
            SectionId::Hud | SectionId::Options => 16,
            SectionId::HudItems | SectionId::End | SectionId::EndSeats => 8,
            SectionId::Interactions => 24,
            SectionId::Panels => 12,
        }
    }
}

fn u16_at(b: &[u8], at: usize) -> u16 {
    b.get(at..at + 2)
        .and_then(|s| s.try_into().ok())
        .map_or(0, u16::from_le_bytes)
}

fn u32_at(b: &[u8], at: usize) -> u32 {
    b.get(at..at + 4)
        .and_then(|s| s.try_into().ok())
        .map_or(0, u32::from_le_bytes)
}

fn put(b: &mut [u8], at: usize, bytes: &[u8]) {
    if let Some(slot) = b.get_mut(at..at + bytes.len()) {
        slot.copy_from_slice(bytes);
    }
}

fn three(b: &[u8], at: usize) -> [u32; 3] {
    [u32_at(b, at), u32_at(b, at + 4), u32_at(b, at + 8)]
}

fn put_three(b: &mut [u8], at: usize, v: [u32; 3]) {
    for (i, word) in v.iter().enumerate() {
        put(b, at + 4 * i, &word.to_le_bytes());
    }
}

/// One drawn instance (`DrawItem`, 64 bytes).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct DrawItem {
    pub key: u32,
    pub template: u16,
    pub flags: u16,
    pub owner: u8,
    pub space: u8,
    pub mode: u8,
    pub anim: u8,
    pub machine_state: u16,
    pub pos: [u32; 3],
    pub prev: [u32; 3],
    pub half: [u32; 3],
    pub facing: [u32; 3],
}

impl DrawItem {
    pub fn write(&self, out: &mut [u8]) {
        put(out, 0, &self.key.to_le_bytes());
        put(out, 4, &self.template.to_le_bytes());
        put(out, 6, &self.flags.to_le_bytes());
        put(out, 8, &[self.owner, self.space, self.mode, self.anim]);
        put(out, 12, &self.machine_state.to_le_bytes());
        put(out, 14, &[0, 0]);
        put_three(out, 16, self.pos);
        put_three(out, 28, self.prev);
        put_three(out, 40, self.half);
        put_three(out, 52, self.facing);
    }

    #[must_use]
    pub fn read(b: &[u8]) -> DrawItem {
        DrawItem {
            key: u32_at(b, 0),
            template: u16_at(b, 4),
            flags: u16_at(b, 6),
            owner: b.get(8).copied().unwrap_or(0),
            space: b.get(9).copied().unwrap_or(0),
            mode: b.get(10).copied().unwrap_or(0),
            anim: b.get(11).copied().unwrap_or(0),
            machine_state: u16_at(b, 12),
            pos: three(b, 16),
            prev: three(b, 28),
            half: three(b, 40),
            facing: three(b, 52),
        }
    }
}

/// Where each section sits, fixed at load from the recipe's caps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FrameLayout {
    sections: Vec<(SectionId, usize, usize)>,
    len: usize,
}

impl FrameLayout {
    /// Lays out sections with these capacities, in the order given.
    #[must_use]
    pub fn new(capacities: &[(SectionId, usize)]) -> FrameLayout {
        let mut at = HEADER_LEN + DESCRIPTOR_LEN * capacities.len();
        let mut sections = Vec::with_capacity(capacities.len());
        for &(id, capacity) in capacities {
            at = at.next_multiple_of(8);
            sections.push((id, at, capacity));
            at += COUNT_BLOCK + capacity * id.record_size();
        }
        FrameLayout {
            sections,
            len: at.next_multiple_of(8),
        }
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.len
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.sections.is_empty()
    }

    /// Writes the header and the section descriptors.
    pub fn write_header(&self, out: &mut [u8], step: u32, seq: u32, flags: u32) {
        let count = u16::try_from(self.sections.len()).unwrap_or(u16::MAX);
        put(out, 0, &FRAME_VERSION.to_le_bytes());
        put(
            out,
            2,
            &(u16::try_from(HEADER_LEN).unwrap_or(0) + 16 * count).to_le_bytes(),
        );
        put(out, 4, &step.to_le_bytes());
        put(out, 8, &seq.to_le_bytes());
        put(out, 12, &flags.to_le_bytes());
        put(out, 16, &count.to_le_bytes());
        put(out, 18, &[0; 6]);
        for (n, &(id, offset, capacity)) in self.sections.iter().enumerate() {
            let d = HEADER_LEN + n * DESCRIPTOR_LEN;
            put(out, d, &(id as u16).to_le_bytes());
            put(out, d + 2, &1u16.to_le_bytes());
            put(
                out,
                d + 4,
                &u16::try_from(id.record_size()).unwrap_or(0).to_le_bytes(),
            );
            put(out, d + 6, &[0, 0]);
            put(
                out,
                d + 8,
                &u32::try_from(offset).unwrap_or(0).to_le_bytes(),
            );
            put(
                out,
                d + 12,
                &u32::try_from(capacity).unwrap_or(0).to_le_bytes(),
            );
        }
    }

    /// Writes a section's records and count, keeping the first `capacity` records. Returns
    /// whether every record fit.
    pub fn write_section(&self, out: &mut [u8], id: SectionId, records: &[&[u8]]) -> bool {
        let Some(&(_, offset, capacity)) = self.sections.iter().find(|s| s.0 == id) else {
            return records.is_empty();
        };
        let kept = records.len().min(capacity);
        put(out, offset, &u32::try_from(kept).unwrap_or(0).to_le_bytes());
        put(out, offset + 4, &[0; 4]);
        for (n, record) in records.iter().take(kept).enumerate() {
            put(out, offset + COUNT_BLOCK + n * id.record_size(), record);
        }
        kept == records.len()
    }
}

/// A frame read back from its bytes.
#[derive(Debug, Clone, Copy)]
pub struct FrameView<'a> {
    bytes: &'a [u8],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameError {
    Version { version: u16 },
    Truncated,
}

impl<'a> FrameView<'a> {
    /// Reads a frame's header.
    ///
    /// # Errors
    ///
    /// [`FrameError`] when the bytes are short or name another frame version.
    pub fn new(bytes: &'a [u8]) -> Result<FrameView<'a>, FrameError> {
        if bytes.len() < HEADER_LEN {
            return Err(FrameError::Truncated);
        }
        let version = u16_at(bytes, 0);
        if version != FRAME_VERSION {
            return Err(FrameError::Version { version });
        }
        if bytes.len() < usize::from(u16_at(bytes, 2)) {
            return Err(FrameError::Truncated);
        }
        Ok(FrameView { bytes })
    }

    #[must_use]
    pub fn step(&self) -> u32 {
        u32_at(self.bytes, 4)
    }

    #[must_use]
    pub fn seq(&self) -> u32 {
        u32_at(self.bytes, 8)
    }

    #[must_use]
    pub fn flags(&self) -> u32 {
        u32_at(self.bytes, 12)
    }

    /// The records a section holds this frame, skipping ids this reader doesn't know.
    #[must_use]
    pub fn records(&self, id: SectionId) -> Vec<&'a [u8]> {
        let count = usize::from(u16_at(self.bytes, 16));
        for n in 0..count {
            let d = HEADER_LEN + n * DESCRIPTOR_LEN;
            if u16_at(self.bytes, d) != id as u16 {
                continue;
            }
            let size = usize::from(u16_at(self.bytes, d + 4));
            let offset = usize::try_from(u32_at(self.bytes, d + 8)).unwrap_or(usize::MAX);
            let capacity = usize::try_from(u32_at(self.bytes, d + 12)).unwrap_or(0);
            let held = usize::try_from(u32_at(self.bytes, offset))
                .unwrap_or(0)
                .min(capacity);
            return (0..held)
                .filter_map(|r| {
                    let at = offset.checked_add(COUNT_BLOCK + r * size)?;
                    self.bytes.get(at..at + size)
                })
                .collect();
        }
        Vec::new()
    }

    #[must_use]
    pub fn draw_items(&self) -> Vec<DrawItem> {
        self.records(SectionId::Draw)
            .into_iter()
            .map(DrawItem::read)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_a_frame() {
        let layout = FrameLayout::new(&[(SectionId::Draw, 2), (SectionId::End, 1)]);
        assert_eq!(layout.len() % 8, 0);
        assert!(!layout.is_empty());
        let mut bytes = vec![0; layout.len()];
        layout.write_header(&mut bytes, 7, 3, FLAG_ENDED);
        let item = DrawItem {
            key: 5,
            template: 1,
            flags: 16,
            owner: 0,
            space: 0,
            mode: 4,
            anim: 0,
            machine_state: 0xFFFF,
            pos: [1, 2, 3],
            prev: [4, 5, 6],
            half: [7, 8, 9],
            facing: [0, 0, 0],
        };
        let mut record = [0u8; 64];
        item.write(&mut record);
        assert!(layout.write_section(&mut bytes, SectionId::Draw, &[&record]));
        assert!(!layout.write_section(&mut bytes, SectionId::End, &[&[0; 8], &[0; 8]]));
        assert!(!layout.write_section(&mut bytes, SectionId::Rigs, &[&[0; 48]]));
        assert!(layout.write_section(&mut bytes, SectionId::Rigs, &[]));
        let view = FrameView::new(&bytes).unwrap();
        assert_eq!((view.step(), view.seq(), view.flags()), (7, 3, FLAG_ENDED));
        assert_eq!(view.draw_items(), [item]);
        assert_eq!(view.records(SectionId::End).len(), 1);
        assert_eq!(view.records(SectionId::Panels), Vec::<&[u8]>::new());
        assert_eq!(
            FrameView::new(&bytes[..10]).err(),
            Some(FrameError::Truncated)
        );
        assert_eq!(
            FrameView::new(&bytes[..30]).err(),
            Some(FrameError::Truncated)
        );
        bytes[0] = 2;
        assert_eq!(
            FrameView::new(&bytes).err(),
            Some(FrameError::Version { version: 2 })
        );
        assert_eq!(DrawItem::read(&[]), DrawItem::default());
    }

    #[test]
    fn sizes_every_record_kind() {
        for (id, size) in [
            (SectionId::Draw, 64),
            (SectionId::Rigs, 48),
            (SectionId::Hud, 16),
            (SectionId::HudItems, 8),
            (SectionId::Interactions, 24),
            (SectionId::Options, 16),
            (SectionId::Panels, 12),
            (SectionId::End, 8),
            (SectionId::EndSeats, 8),
        ] {
            assert_eq!(id.record_size(), size);
        }
    }
}
