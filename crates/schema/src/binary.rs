//! The binary recipe `sim.wasm` loads (abi-v1.md 13): a 48-byte header, then the compiled
//! blocks by index in rank order. No ids or strings reach it, so a rename changes only the header's
//! `sim_hash`. Every number is stored as binary32 (abi-v1.md 2.1).

use crate::atoms::{ActKind, EventKind, ModeId, OwnerKind, Scheme, ShapeKind, Sides, SpaceKind};
use crate::blocks::things::{Count, count};
use crate::blocks::{controls, rules, stats};
use crate::hash::hashes;
use crate::index::RecipeIndex;
use crate::layout::anchors;
use crate::recipe::{Recipe, ValidationError, Value, ranked, validate};
use crate::refs::RefKind;
use crate::registry::{RegistryKind, registry};
use crate::units::{f32_bits, per_step};

pub const BINARY_MAGIC: [u8; 4] = *b"WBBR";
pub const BINARY_FORMAT: u16 = 1;
pub const BINARY_ABI: u32 = 1;
pub const BINARY_HEADER_LEN: usize = 48;

/// The record kinds `RecipeInvalid` and `NonFiniteInput` name in their detail word.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecordKind {
    Body = 1,
    Space = 2,
    Template = 3,
    Stat = 4,
    Rule = 5,
    Control = 6,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BinaryError {
    Invalid { errors: Vec<ValidationError> },
    NotReadyYet { kind: RegistryKind, number: u8 },
    Unsupported { section: &'static str },
    TooLarge,
    BadMagic,
    AbiMismatch { abi: u32 },
    Format { format: u16 },
    Record { kind: RecordKind, index: u32 },
    NonFinite { kind: RecordKind, index: u32 },
}

/// How many instances of a template exist from load.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinaryCount {
    PerSeat,
    Fixed(u16),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BinarySpace {
    pub kind: SpaceKind,
    /// Anchor positions as binary32 bits.
    pub anchors: Vec<[u32; 3]>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinaryTemplate {
    pub count: BinaryCount,
    pub mode: ModeId,
    pub space: u8,
    pub anchor: u8,
    pub shape: Option<ShapeKind>,
    pub half: [u32; 3],
    /// Units per step at full input.
    pub speed: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinaryStat {
    pub owner: OwnerKind,
    pub start: u32,
    pub min: u32,
    pub max: u32,
    pub per_step: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BinaryRule {
    pub event: EventKind,
    pub stat: u16,
    pub actions: Vec<ActKind>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinaryControl {
    pub scheme: Scheme,
}

/// A decoded binary recipe.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BinaryRecipe {
    pub sim_hash: [u8; 32],
    pub seats: u8,
    /// The View's camera kind, numbered as [`crate::camera_number`] gives it.
    pub camera: u8,
    pub sides: Sides,
    pub spaces: Vec<BinarySpace>,
    pub templates: Vec<BinaryTemplate>,
    pub stats: Vec<BinaryStat>,
    pub rules: Vec<BinaryRule>,
    pub controls: Vec<BinaryControl>,
}

/// The sections whose blocks this build can't compile yet; a recipe that uses them is refused.
/// Slots blocks and graphs compile to no records until the simulation runs them
/// (slots-and-graphs.md 11), so a recipe holding them loads without them.
const LATER: [&str; 5] = ["states", "schedules", "spawners", "modules", "events"];

fn number(v: Option<&Value>, default: f64) -> f64 {
    v.and_then(Value::as_f64).unwrap_or(default)
}

fn ready(kind: RegistryKind, id: &str, n: u8) -> Result<(), BinaryError> {
    match registry().get(kind, id) {
        Some(e) if e.ready => Ok(()),
        _ => Err(BinaryError::NotReadyYet { kind, number: n }),
    }
}

/// Compiles a valid recipe to its binary form.
///
/// # Errors
///
/// [`BinaryError::Invalid`] when the recipe doesn't validate, and `NotReadyYet` or `Unsupported`
/// for what this build can't run yet.
pub fn to_binary(recipe: &Recipe) -> Result<Vec<u8>, BinaryError> {
    validate(recipe).map_err(|errors| BinaryError::Invalid { errors })?;
    for section in LATER {
        if !recipe.section(section).is_empty() {
            return Err(BinaryError::Unsupported { section });
        }
    }
    if recipe
        .section("things")
        .iter()
        .any(|t| t.get("behaviours").is_some())
    {
        return Err(BinaryError::Unsupported {
            section: "behaviours",
        });
    }
    compile(recipe).map(|b| b.encode())
}

fn compile(recipe: &Recipe) -> Result<BinaryRecipe, BinaryError> {
    let index = RecipeIndex::build(recipe);
    let doc = recipe.document();
    let seats = doc
        .get("players")
        .and_then(|p| p.get("seats"))
        .and_then(Value::as_array)
        .map_or(0, <[Value]>::len);
    let all_anchors = anchors(recipe).map_err(|_| BinaryError::TooLarge)?;
    let mut spaces = Vec::new();
    for (n, space) in recipe.section("spaces").iter().enumerate() {
        let kind = space
            .get("kind")
            .and_then(Value::as_str)
            .and_then(SpaceKind::from_name)
            .unwrap_or(SpaceKind::Free);
        spaces.push(BinarySpace {
            kind,
            anchors: all_anchors
                .iter()
                .filter(|a| usize::from(a.space) == n)
                .map(|a| a.at.map(f32_bits))
                .collect(),
        });
    }
    let templates = compile_templates(recipe, &all_anchors)?;
    let mut compiled_stats = Vec::new();
    for stat in ranked(recipe.section("stats")) {
        compiled_stats.push(BinaryStat {
            owner: stats::owner(stat).unwrap_or(OwnerKind::Game),
            start: f32_bits(number(stat.get("start"), 0.0)),
            min: f32_bits(number(stat.get("min"), -1e9)),
            max: f32_bits(number(stat.get("max"), 1e9)),
            per_step: f32_bits(per_step(number(stat.get("perSecond"), 0.0))),
        });
    }
    let mut compiled_rules = Vec::new();
    for rule in ranked(recipe.section("rules")) {
        let event = rules::event(rule).unwrap_or(EventKind::StatChanged);
        ready(RegistryKind::Event, event.name(), event as u8)?;
        let stat = rule
            .get("when")
            .and_then(|w| w.get("stat"))
            .and_then(Value::as_str)
            .and_then(|s| index.get(RefKind::Stat, s))
            .unwrap_or(0);
        let mut actions = Vec::new();
        for act in rules::actions(rule).into_iter().flatten() {
            ready(RegistryKind::Action, act.name(), act as u8)?;
            actions.push(act);
        }
        compiled_rules.push(BinaryRule {
            event,
            stat,
            actions,
        });
    }
    let mut compiled_controls = Vec::new();
    for control in ranked(recipe.section("controls")) {
        let scheme = controls::scheme(control).unwrap_or(Scheme::Character);
        ready(RegistryKind::Scheme, scheme.name(), scheme as u8)?;
        compiled_controls.push(BinaryControl { scheme });
    }
    Ok(BinaryRecipe {
        sim_hash: hashes(recipe).sim,
        seats: u8::try_from(seats).map_err(|_| BinaryError::TooLarge)?,
        sides: crate::analysis::sides(recipe).unwrap_or(Sides::Solo),
        camera: doc
            .get("view")
            .and_then(|v| v.get("camera"))
            .and_then(|c| c.get("kind"))
            .and_then(Value::as_str)
            .and_then(crate::blocks::view::camera_number)
            .unwrap_or(1),
        spaces,
        templates,
        stats: compiled_stats,
        rules: compiled_rules,
        controls: compiled_controls,
    })
}

fn compile_templates(
    recipe: &Recipe,
    all_anchors: &[crate::layout::Anchor],
) -> Result<Vec<BinaryTemplate>, BinaryError> {
    let mut templates = Vec::new();
    for thing in ranked(recipe.section("things")) {
        let body = thing.get("body");
        let mode_name = body
            .and_then(|b| b.get("mode"))
            .and_then(Value::as_str)
            .unwrap_or("none");
        let mode = ModeId::from_name(mode_name).unwrap_or(ModeId::None);
        ready(RegistryKind::Mode, mode_name, mode as u8)?;
        let anchor_id = thing
            .get("start")
            .and_then(|s| s.get("anchor"))
            .and_then(Value::as_str);
        let space = all_anchors
            .iter()
            .find(|a| Some(a.id.as_str()) == anchor_id)
            .map_or(0, |a| a.space);
        let anchor = all_anchors
            .iter()
            .filter(|a| a.space == space)
            .position(|a| Some(a.id.as_str()) == anchor_id);
        let r = number(body.and_then(|b| b.get("r")), 0.5);
        templates.push(BinaryTemplate {
            count: match (thing.get("count"), count(thing)) {
                (_, Some(Count::PerSeat)) => BinaryCount::PerSeat,
                (Some(_), Some(Count::Fixed(n))) => BinaryCount::Fixed(n),
                _ => BinaryCount::Fixed(0),
            },
            mode,
            space,
            anchor: anchor.and_then(|a| u8::try_from(a).ok()).unwrap_or(0),
            shape: thing
                .get("look")
                .and_then(|l| l.get("shape"))
                .and_then(Value::as_str)
                .and_then(ShapeKind::from_name),
            half: [f32_bits(r), f32_bits(r), f32_bits(r)],
            speed: f32_bits(per_step(number(body.and_then(|b| b.get("speed")), 0.0))),
        });
    }
    Ok(templates)
}

struct Writer(Vec<u8>);

impl Writer {
    fn u8(&mut self, v: u8) {
        self.0.push(v);
    }
    fn u16(&mut self, v: u16) {
        self.0.extend_from_slice(&v.to_le_bytes());
    }
    fn u32(&mut self, v: u32) {
        self.0.extend_from_slice(&v.to_le_bytes());
    }
    fn pad4(&mut self) {
        while self.0.len() % 4 != 0 {
            self.0.push(0);
        }
    }
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
    kind: RecordKind,
    index: u32,
}

impl Reader<'_> {
    fn bad(&self) -> BinaryError {
        BinaryError::Record {
            kind: self.kind,
            index: self.index,
        }
    }
    fn take<const N: usize>(&mut self) -> Result<[u8; N], BinaryError> {
        let slice = self
            .bytes
            .get(self.at..self.at + N)
            .ok_or_else(|| self.bad())?;
        self.at += N;
        slice.try_into().map_err(|_| self.bad())
    }
    fn u8(&mut self) -> Result<u8, BinaryError> {
        Ok(self.take::<1>()?[0])
    }
    fn u16(&mut self) -> Result<u16, BinaryError> {
        Ok(u16::from_le_bytes(self.take()?))
    }
    fn u32(&mut self) -> Result<u32, BinaryError> {
        Ok(u32::from_le_bytes(self.take()?))
    }
    fn zero(&mut self, n: usize) -> Result<(), BinaryError> {
        for _ in 0..n {
            if self.u8()? != 0 {
                return Err(self.bad());
            }
        }
        Ok(())
    }
    fn float(&mut self) -> Result<u32, BinaryError> {
        let bits = self.u32()?;
        let exponent = (bits >> 23) & 0xFF;
        if exponent == 0xFF || bits == 0x8000_0000 {
            return Err(BinaryError::NonFinite {
                kind: self.kind,
                index: self.index,
            });
        }
        Ok(bits)
    }
    fn pad4(&mut self) -> Result<(), BinaryError> {
        while self.at % 4 != 0 {
            self.zero(1)?;
        }
        Ok(())
    }
    fn atom<T>(&self, v: Option<T>) -> Result<T, BinaryError> {
        v.ok_or_else(|| self.bad())
    }
    fn record(&mut self, kind: RecordKind, index: u16) {
        self.kind = kind;
        self.index = u32::from(index);
    }

    fn spaces(&mut self, count: u16) -> Result<Vec<BinarySpace>, BinaryError> {
        let mut spaces = Vec::new();
        for n in 0..count {
            self.record(RecordKind::Space, n);
            let kind = self
                .u8()
                .map(SpaceKind::from_u8)
                .and_then(|k| self.atom(k))?;
            let anchors = self.u8()?;
            self.zero(2)?;
            let mut list = Vec::new();
            for _ in 0..anchors {
                list.push([self.float()?, self.float()?, self.float()?]);
            }
            spaces.push(BinarySpace {
                kind,
                anchors: list,
            });
        }
        Ok(spaces)
    }

    fn templates(
        &mut self,
        count: u16,
        spaces: &[BinarySpace],
    ) -> Result<Vec<BinaryTemplate>, BinaryError> {
        let mut templates = Vec::new();
        for n in 0..count {
            self.record(RecordKind::Template, n);
            let kind = self.u8()?;
            let mode = self.u8().map(ModeId::from_u8).and_then(|m| self.atom(m))?;
            let space = self.u8()?;
            let anchor = self.u8()?;
            let fixed = self.u16()?;
            let shape = self.u8()?;
            self.zero(1)?;
            let half = [self.float()?, self.float()?, self.float()?];
            let speed = self.float()?;
            let count = match (kind, fixed) {
                (0, _) => BinaryCount::Fixed(fixed),
                (1, 0) => BinaryCount::PerSeat,
                _ => return Err(self.bad()),
            };
            let shape = match shape {
                0 => None,
                s => Some(self.atom(ShapeKind::from_u8(s))?),
            };
            let anchors = spaces
                .get(usize::from(space))
                .map_or(0, |s| s.anchors.len());
            if usize::from(anchor) >= anchors {
                return Err(self.bad());
            }
            templates.push(BinaryTemplate {
                count,
                mode,
                space,
                anchor,
                shape,
                half,
                speed,
            });
        }
        Ok(templates)
    }

    fn stats(&mut self, count: u16) -> Result<Vec<BinaryStat>, BinaryError> {
        let mut out = Vec::new();
        for n in 0..count {
            self.record(RecordKind::Stat, n);
            let owner = self
                .u8()
                .map(OwnerKind::from_u8)
                .and_then(|o| self.atom(o))?;
            self.zero(3)?;
            out.push(BinaryStat {
                owner,
                start: self.float()?,
                min: self.float()?,
                max: self.float()?,
                per_step: self.float()?,
            });
        }
        Ok(out)
    }

    fn rules(&mut self, count: u16, stat_count: u16) -> Result<Vec<BinaryRule>, BinaryError> {
        let mut out = Vec::new();
        for n in 0..count {
            self.record(RecordKind::Rule, n);
            let event = self
                .u8()
                .map(EventKind::from_u8)
                .and_then(|e| self.atom(e))?;
            let actions = self.u8()?;
            let stat = self.u16()?;
            if stat >= stat_count {
                return Err(self.bad());
            }
            let mut list = Vec::new();
            for _ in 0..actions {
                list.push(self.u8().map(ActKind::from_u8).and_then(|a| self.atom(a))?);
            }
            self.pad4()?;
            out.push(BinaryRule {
                event,
                stat,
                actions: list,
            });
        }
        Ok(out)
    }

    fn controls(&mut self, count: u16) -> Result<Vec<BinaryControl>, BinaryError> {
        let mut out = Vec::new();
        for n in 0..count {
            self.record(RecordKind::Control, n);
            let scheme = self.u8().map(Scheme::from_u8).and_then(|s| self.atom(s))?;
            self.zero(3)?;
            out.push(BinaryControl { scheme });
        }
        Ok(out)
    }
}

impl BinaryRecipe {
    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        let mut w = Writer(Vec::new());
        w.u8(self.seats);
        w.u8(self.sides as u8);
        w.u8(self.camera);
        w.u8(0);
        for n in [
            self.spaces.len(),
            self.templates.len(),
            self.stats.len(),
            self.rules.len(),
            self.controls.len(),
        ] {
            w.u16(u16::try_from(n).unwrap_or(u16::MAX));
        }
        w.u16(0);
        for space in &self.spaces {
            w.u8(space.kind as u8);
            w.u8(u8::try_from(space.anchors.len()).unwrap_or(u8::MAX));
            w.u16(0);
            for at in &space.anchors {
                for v in at {
                    w.u32(*v);
                }
            }
        }
        for t in &self.templates {
            let (kind, n) = match t.count {
                BinaryCount::Fixed(n) => (0, n),
                BinaryCount::PerSeat => (1, 0),
            };
            w.u8(kind);
            w.u8(t.mode as u8);
            w.u8(t.space);
            w.u8(t.anchor);
            w.u16(n);
            w.u8(t.shape.map_or(0, |s| s as u8));
            w.u8(0);
            t.half.iter().for_each(|v| w.u32(*v));
            w.u32(t.speed);
        }
        for s in &self.stats {
            w.u8(s.owner as u8);
            w.u8(0);
            w.u16(0);
            for v in [s.start, s.min, s.max, s.per_step] {
                w.u32(v);
            }
        }
        for r in &self.rules {
            w.u8(r.event as u8);
            w.u8(u8::try_from(r.actions.len()).unwrap_or(u8::MAX));
            w.u16(r.stat);
            r.actions.iter().for_each(|a| w.u8(*a as u8));
            w.pad4();
        }
        for c in &self.controls {
            w.u8(c.scheme as u8);
            w.u8(0);
            w.u16(0);
        }
        let body = w.0;
        let mut out = Vec::with_capacity(BINARY_HEADER_LEN + body.len());
        out.extend_from_slice(&BINARY_MAGIC);
        out.extend_from_slice(&BINARY_FORMAT.to_le_bytes());
        out.extend_from_slice(&[0, 0]);
        out.extend_from_slice(&BINARY_ABI.to_le_bytes());
        out.extend_from_slice(&u32::try_from(body.len()).unwrap_or(u32::MAX).to_le_bytes());
        out.extend_from_slice(&self.sim_hash);
        out.extend_from_slice(&body);
        out
    }

    /// Decodes and checks a binary recipe: the header, every record and every float.
    ///
    /// # Errors
    ///
    /// The [`BinaryError`] for the first problem, in the order `load` reports them.
    pub fn decode(bytes: &[u8]) -> Result<BinaryRecipe, BinaryError> {
        if bytes.get(..4) != Some(&BINARY_MAGIC[..]) {
            return Err(BinaryError::BadMagic);
        }
        let mut r = Reader {
            bytes,
            at: 4,
            kind: RecordKind::Body,
            index: 0,
        };
        let format = r.u16()?;
        r.zero(2)?;
        let abi = r.u32()?;
        if abi != BINARY_ABI {
            return Err(BinaryError::AbiMismatch { abi });
        }
        if format != BINARY_FORMAT {
            return Err(BinaryError::Format { format });
        }
        let body_len = usize::try_from(r.u32()?).map_err(|_| r.bad())?;
        let sim_hash = r.take::<32>()?;
        if bytes.len() != BINARY_HEADER_LEN + body_len {
            return Err(r.bad());
        }
        let seats = r.u8()?;
        let sides = r.u8().map(Sides::from_u8).and_then(|s| r.atom(s))?;
        let camera = r.u8()?;
        r.zero(1)?;
        if usize::from(camera) == 0 || usize::from(camera) > crate::blocks::view::CAMERAS.len() {
            return Err(r.bad());
        }
        let counts = [r.u16()?, r.u16()?, r.u16()?, r.u16()?, r.u16()?];
        r.zero(2)?;
        if seats == 0 {
            return Err(r.bad());
        }
        let spaces = r.spaces(counts[0])?;
        let templates = r.templates(counts[1], &spaces)?;
        let stat_list = r.stats(counts[2])?;
        let rules = r.rules(counts[3], counts[2])?;
        let controls = r.controls(counts[4])?;
        r.record(RecordKind::Body, 0);
        if r.at != bytes.len() {
            return Err(r.bad());
        }
        Ok(BinaryRecipe {
            sim_hash,
            seats,
            sides,
            camera,
            spaces,
            templates,
            stats: stat_list,
            rules,
            controls,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{skeleton, skeleton_win, with_field};
    use crate::units::f32_value;

    #[test]
    fn rounds_to_binary32_as_the_hardware_does() {
        for (x, bits) in [
            (0.0, 0),
            (-0.0, 0x8000_0000),
            (1.0, 0x3F80_0000),
            (-2.5, 0xC020_0000),
            (0.1, 0x3DCC_CCCD),
            (1e40, 0x7F80_0000),
            (-1e40, 0xFF80_0000),
            (f64::INFINITY, 0x7F80_0000),
            (1e-46, 0),
            (1.5e-45, 1),
            (1.175_494_2e-38, 0x007F_FFFF),
            (3.402_823_466_385_288_6e38, 0x7F7F_FFFF),
            (3.402_823_5e38, 0x7F7F_FFFF),
            (3.5e38, 0x7F80_0000),
            (f64::MIN_POSITIVE, 0),
        ] {
            assert_eq!(f32_bits(x), bits, "{x}");
        }
        assert_eq!(f32_bits(f64::NAN) & 0x7FC0_0000, 0x7FC0_0000);
        for bits in (0..=u32::MAX).step_by(65_537) {
            if (bits >> 23) & 0xFF != 0xFF {
                assert_eq!(f32_bits(f32_value(bits)), bits, "{bits:#x}");
            }
        }
        let halfway = f32_value(0x3F80_0000) + f64::from(f32::EPSILON) / 2.0;
        assert_eq!(f32_bits(halfway), 0x3F80_0000);
        let above = f32_value(0x3F80_0001) + f64::from(f32::EPSILON) / 2.0;
        assert_eq!(f32_bits(above), 0x3F80_0002);
    }

    #[test]
    fn compiles_the_skeleton_and_decodes_it_back() {
        let bytes = to_binary(&skeleton()).unwrap();
        assert_eq!(&bytes[..4], b"WBBR");
        let decoded = BinaryRecipe::decode(&bytes).unwrap();
        assert_eq!(decoded.sim_hash, hashes(&skeleton()).sim);
        assert_eq!(decoded.seats, 1);
        assert_eq!(decoded.templates[0].count, BinaryCount::PerSeat);
        assert_eq!(decoded.templates[0].mode, ModeId::Free2d);
        assert_eq!(decoded.templates[0].shape, Some(ShapeKind::Box));
        assert_eq!(f32_value(decoded.stats[0].start), 1000.0);
        assert_eq!(f32_value(decoded.stats[0].per_step), -1.0);
        assert_eq!(decoded.rules[0].actions, [ActKind::Lose]);
        assert_eq!(decoded.encode(), bytes);
        let win = BinaryRecipe::decode(&to_binary(&skeleton_win()).unwrap()).unwrap();
        assert_eq!(win.rules[0].event, EventKind::StatChanged);
    }

    #[test]
    fn keeps_ids_out_of_the_body() {
        let a = to_binary(&skeleton()).unwrap();
        let renamed =
            Recipe::from_json(&skeleton().to_json().replace("out-of-time", "clock")).unwrap();
        let b = to_binary(&renamed).unwrap();
        assert_eq!(a[BINARY_HEADER_LEN..], b[BINARY_HEADER_LEN..]);
        assert_ne!(a[16..48], b[16..48]);
    }

    #[test]
    fn refuses_what_this_build_cannot_run() {
        assert!(matches!(
            to_binary(&with_field("format", "\"x\"")),
            Err(BinaryError::Invalid { .. })
        ));
        assert_eq!(
            to_binary(&with_field(
                "schedules",
                r#"[{"id":"s","rank":"a0","rows":[]}]"#
            )),
            Err(BinaryError::Unsupported {
                section: "schedules"
            })
        );
        let walker = crate::testing::SKELETON.replace(
            r#""tags": ["box"],"#,
            r#""behaviours": [{"kind":"wander"}],"#,
        );
        assert_eq!(
            to_binary(&Recipe::from_json(&walker).unwrap()),
            Err(BinaryError::Unsupported {
                section: "behaviours"
            })
        );
        let touch = crate::testing::SKELETON.replace(
            r#""event": "stat-zero", "stat": "time""#,
            r#""event": "touch""#,
        );
        assert_eq!(
            to_binary(&Recipe::from_json(&touch).unwrap()),
            Err(BinaryError::NotReadyYet {
                kind: RegistryKind::Event,
                number: 4
            })
        );
        let pointer = crate::testing::SKELETON.replace("character", "pointer");
        assert!(matches!(
            to_binary(&Recipe::from_json(&pointer).unwrap()),
            Err(BinaryError::NotReadyYet { .. })
        ));
        let add = crate::testing::SKELETON.replace(r#""act": "lose""#, r#""act": "add""#);
        assert!(matches!(
            to_binary(&Recipe::from_json(&add).unwrap()),
            Err(BinaryError::NotReadyYet { .. })
        ));
    }

    #[test]
    fn rejects_a_damaged_camera() {
        let good = to_binary(&skeleton()).unwrap();
        for (at, value) in [(50, 0), (50, 99), (51, 1)] {
            let mut b = good.clone();
            b[at] = value;
            assert!(matches!(
                BinaryRecipe::decode(&b),
                Err(BinaryError::Record { .. })
            ));
        }
    }

    #[test]
    fn rejects_damaged_binaries() {
        let good = to_binary(&skeleton()).unwrap();
        let damage = |at: usize, value: u8| {
            let mut b = good.clone();
            b[at] = value;
            BinaryRecipe::decode(&b)
        };
        assert_eq!(damage(0, 0), Err(BinaryError::BadMagic));
        assert_eq!(damage(8, 2), Err(BinaryError::AbiMismatch { abi: 2 }));
        assert_eq!(damage(4, 2), Err(BinaryError::Format { format: 2 }));
        assert!(matches!(damage(6, 1), Err(BinaryError::Record { .. })));
        assert!(matches!(damage(48, 0), Err(BinaryError::Record { .. })));
        assert!(matches!(damage(49, 9), Err(BinaryError::Record { .. })));
        let space = 48 + 16;
        assert!(matches!(
            damage(space, 9),
            Err(BinaryError::Record {
                kind: RecordKind::Space,
                ..
            })
        ));
        let anchor = space + 4;
        let mut infinite = good.clone();
        infinite[anchor + 2] = 0x80;
        infinite[anchor + 3] = 0x7F;
        assert!(matches!(
            BinaryRecipe::decode(&infinite),
            Err(BinaryError::NonFinite { .. })
        ));
        let template = anchor + 12;
        let in_template = |kind| kind == RecordKind::Template;
        for at in [0, 1, 3, 6, 7].map(|n| template + n) {
            let found = damage(at, 99);
            assert!(matches!(found, Err(BinaryError::Record { kind, .. }) if in_template(kind)));
        }
        let stat = template + 24;
        assert!(matches!(
            damage(stat, 9),
            Err(BinaryError::Record {
                kind: RecordKind::Stat,
                ..
            })
        ));
        let rule = stat + 20;
        assert!(matches!(
            damage(rule, 99),
            Err(BinaryError::Record {
                kind: RecordKind::Rule,
                ..
            })
        ));
        assert!(matches!(
            damage(rule + 2, 5),
            Err(BinaryError::Record { .. })
        ));
        assert!(matches!(
            damage(rule + 4, 99),
            Err(BinaryError::Record { .. })
        ));
        assert!(matches!(
            damage(rule + 5, 1),
            Err(BinaryError::Record { .. })
        ));
        let control = rule + 8;
        assert!(matches!(
            damage(control, 0),
            Err(BinaryError::Record {
                kind: RecordKind::Control,
                ..
            })
        ));
        assert!(matches!(
            damage(control + 1, 1),
            Err(BinaryError::Record { .. })
        ));
        assert!(BinaryRecipe::decode(&good[..good.len() - 1]).is_err());
        let mut long = good.clone();
        long.push(0);
        let n = long.len() - 48;
        long[12..16].copy_from_slice(&u32::try_from(n).unwrap().to_le_bytes());
        assert!(matches!(
            BinaryRecipe::decode(&long),
            Err(BinaryError::Record {
                kind: RecordKind::Body,
                ..
            })
        ));
        let no_seats = damage(48, 0);
        assert!(no_seats.is_err());
    }
}
