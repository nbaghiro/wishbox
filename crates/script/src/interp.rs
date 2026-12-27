//! The interpreter: runs a verified module's code with exact fuel, one unit per instruction
//! plus each API call's cost and the elements it hands back, so the same module and inputs
//! always spend the same fuel. Numbers are totalised (C4): computed in `f64`, `x / 0 = 0`,
//! results clamped to plus or minus 1e9, `-0` read as `+0`, and stored in state as `f32`.

use crate::api::{ApiEntry, api_registry};
use crate::bytecode::{Module, Op};
use crate::verify::{Field, Layout};
use sim::{Finite, GAME_OWNER, Kick, S32, Site, Steer, Surface, Vec3};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunError {
    OutOfFuel {
        used: u32,
    },
    Malformed {
        at: usize,
    },
    /// A call deeper than the 16 frames a handler may open.
    Depth {
        at: usize,
    },
    /// A list read or write past its capacity.
    Overflow {
        at: usize,
    },
    /// A call through a need the module didn't declare with that kind and access.
    Need {
        at: usize,
        api: u16,
    },
    /// A random stream with no draws left.
    Exhausted {
        at: usize,
        stream: u32,
    },
}

/// The most frames a handler may open below its own.
const MAX_DEPTH: usize = 16;
/// The most lists API calls may hand back in one handler call.
const MAX_TEMPS: usize = 256;
const LIMIT: f64 = 1e9;

/// Where a handler runs: the game's surface, or none for a module run on its own; the
/// module's rank index, the owner it handles, its bound need indices (empty for unbound) and
/// the owner's state block.
#[derive(Debug)]
pub(crate) struct Host<'s, 'g> {
    pub surface: Option<&'s mut Surface<'g>>,
    pub step: u32,
    pub module: u16,
    pub owner: u32,
    pub bound: &'s [u16],
    pub block: Vec<u32>,
}

pub(crate) fn totalise(x: f64) -> f64 {
    if x.is_nan() {
        0.0
    } else if x > LIMIT {
        LIMIT
    } else if x < -LIMIT {
        -LIMIT
    } else {
        x + 0.0
    }
}

pub(crate) fn num(v: i64) -> f64 {
    totalise(f64::from_bits(u64::from_le_bytes(v.to_le_bytes())))
}

pub(crate) fn of_num(x: f64) -> i64 {
    i64::from_le_bytes(totalise(x).to_bits().to_le_bytes())
}

fn int(v: i64) -> i64 {
    v.clamp(i64::from(i32::MIN), i64::from(i32::MAX))
}

fn int_to_num(v: i64) -> f64 {
    f64::from(i32::try_from(int(v)).unwrap_or(0))
}

/// `x` towards zero as an `int`, saturating.
pub(crate) fn num_to_int(x: f64) -> i64 {
    if x.is_nan() {
        return 0;
    }
    if x >= f64::from(i32::MAX) {
        return i64::from(i32::MAX);
    }
    if x <= f64::from(i32::MIN) {
        return i64::from(i32::MIN);
    }
    let bits = x.to_bits();
    let exp = i64::try_from((bits >> 52) & 0x7FF).unwrap_or(0) - 1075;
    let mantissa =
        i64::try_from((bits & 0x000F_FFFF_FFFF_FFFF) | 0x0010_0000_0000_0000).unwrap_or(0);
    let shift = u32::try_from(-exp).unwrap_or(64);
    let size = mantissa.checked_shr(shift).unwrap_or(0);
    if x < 0.0 { -size } else { size }
}

fn smaller(x: f64, y: f64) -> f64 {
    if y < x { y } else { x }
}

fn larger(x: f64, y: f64) -> f64 {
    if y > x { y } else { x }
}

fn bool_of(b: bool) -> i64 {
    i64::from(b)
}

fn key_of(v: i64) -> u32 {
    u32::try_from(v).unwrap_or(u32::MAX)
}

fn vec_at(args: &[i64], at: usize) -> Vec3 {
    let get = |i: usize| args.get(at + i).copied().map_or(0.0, num);
    Vec3::new(get(0), get(1), get(2))
}

fn push_vec(out: &mut Vec<i64>, v: Vec3) {
    out.extend([of_num(v.x), of_num(v.y), of_num(v.z)]);
}

fn length(v: Vec3) -> f64 {
    (v.x * v.x + v.y * v.y + v.z * v.z).sqrt()
}

fn steps_for(seconds: f64) -> u32 {
    let n = num_to_int(totalise(seconds * f64::from(schema::STEPS_PER_SECOND)));
    u32::try_from(n.clamp(1, 3600)).unwrap_or(1)
}

/// Grid cells are packed into one `int`, each axis offset by half of `CELL`.
const CELL: i64 = 8192;

fn pack(x: i64, y: i64) -> i64 {
    let axis = |v: i64| v.clamp(-4000, 4000) + CELL / 2;
    axis(x) + axis(y) * CELL
}

fn cell_of(p: Vec3) -> i64 {
    pack(
        num_to_int((p.x + 0.5).floor()),
        num_to_int((p.y + 0.5).floor()),
    )
}

fn cell_xy(c: i64) -> (i64, i64) {
    (c.rem_euclid(CELL) - CELL / 2, c.div_euclid(CELL) - CELL / 2)
}

fn dir_xy(dir: i64) -> Option<(i64, i64)> {
    match dir {
        0 => Some((-1, 0)),
        1 => Some((1, 0)),
        2 => Some((0, 1)),
        3 => Some((0, -1)),
        _ => None,
    }
}

/// One element of a state field, read from the block as stack values.
fn load(f: &Field, words: &[u32], at: usize, out: &mut Vec<i64>) {
    let word = |i: usize| words.get(at + i).copied().unwrap_or(0);
    match f.elem {
        1 => out.push(i64::from(i32::from_le_bytes(word(0).to_le_bytes()))),
        2 => out.push(of_num(S32::from_bits(word(0)).load())),
        3 => out.push(bool_of(word(0) != 0)),
        4 => out.push(if word(0) == u32::MAX {
            -1
        } else {
            i64::from(word(0))
        }),
        _ => {
            for i in 0..3 {
                out.push(of_num(S32::from_bits(word(i)).load()));
            }
        }
    }
}

/// One element of a state field, written to the block from stack values.
fn store(f: &Field, words: &mut [u32], at: usize, vals: &[i64]) {
    let mut finite = Finite::default();
    let site = Site {
        section: 18,
        index: u32::try_from(at).unwrap_or(u32::MAX),
    };
    let mut put = |i: usize, word: u32| {
        if let Some(slot) = words.get_mut(at + i) {
            *slot = word;
        }
    };
    let val = |i: usize| vals.get(i).copied().unwrap_or(0);
    match f.elem {
        1 => put(
            0,
            u32::from_le_bytes(i32::try_from(int(val(0))).unwrap_or(0).to_le_bytes()),
        ),
        2 => put(0, S32::store(num(val(0)), site, &mut finite).bits()),
        3 => put(0, u32::from(val(0) != 0)),
        4 => put(0, u32::try_from(val(0)).unwrap_or(u32::MAX)),
        _ => {
            for i in 0..3 {
                put(i, S32::store(num(val(i)), site, &mut finite).bits());
            }
        }
    }
}

#[derive(Debug)]
struct Temp {
    width: u8,
    items: Vec<i64>,
}

/// One run of a function: its stacks, the fuel spent and where it is.
struct Machine<'r, 's, 'g> {
    module: &'r Module,
    layout: &'r Layout,
    host: &'r mut Host<'s, 'g>,
    width: usize,
    stack: Vec<i64>,
    locals: Vec<i64>,
    frames: Vec<usize>,
    temps: Vec<Temp>,
    used: u32,
    fuel: u32,
    at: usize,
}

/// Runs the module's code from the start on its own, with no game, and returns its value and
/// the fuel it spent.
///
/// # Errors
///
/// `OutOfFuel` when the run would spend more than `fuel`; `Malformed` for code the verifier
/// would refuse; the other kinds as [`RunError`] says.
pub fn run(m: &Module, fuel: u32, step: u32) -> Result<(i64, u32), RunError> {
    let layout = crate::verify::layout(m).unwrap_or_default();
    let mut host = Host {
        surface: None,
        step,
        module: 0,
        owner: GAME_OWNER,
        bound: &[],
        block: vec![0; layout.words],
    };
    exec(m, &layout, &mut host, 0, &[], Vec::new(), fuel).map_err(|(e, _)| e)
}

/// Runs the function at `entry` with `args` in its first locals and `lists` as its first temps,
/// each a width and its values, and returns its value and the fuel it spent, or the error and
/// the fuel spent up to it, an overrun's included.
pub(crate) fn exec(
    module: &Module,
    layout: &Layout,
    host: &mut Host<'_, '_>,
    entry: usize,
    args: &[i64],
    lists: Vec<(u8, Vec<i64>)>,
    fuel: u32,
) -> Result<(i64, u32), (RunError, u32)> {
    let width = usize::from(module.locals);
    let mut locals = vec![0i64; width];
    for (slot, v) in locals.iter_mut().zip(args) {
        *slot = *v;
    }
    let mut m = Machine {
        module,
        layout,
        host,
        width,
        stack: Vec::new(),
        locals,
        frames: Vec::new(),
        temps: lists
            .into_iter()
            .map(|(width, items)| Temp { width, items })
            .collect(),
        used: 0,
        fuel,
        at: entry,
    };
    loop {
        match m.next() {
            Ok(Some(value)) => return Ok((value, m.used)),
            Ok(None) => {}
            Err(e) => return Err((e, m.used)),
        }
    }
}

impl Machine<'_, '_, '_> {
    fn pop(&mut self, at: usize) -> Result<i64, RunError> {
        self.stack.pop().ok_or(RunError::Malformed { at })
    }

    fn take(&mut self, n: usize, at: usize) -> Result<Vec<i64>, RunError> {
        let from = self
            .stack
            .len()
            .checked_sub(n)
            .ok_or(RunError::Malformed { at })?;
        Ok(self.stack.split_off(from))
    }

    fn charge(&mut self, cost: u32) -> Result<(), RunError> {
        self.used = self.used.saturating_add(cost);
        if self.used > self.fuel {
            return Err(RunError::OutOfFuel { used: self.fuel });
        }
        Ok(())
    }

    /// Runs one instruction; `Some` is the value the outermost frame returned.
    fn next(&mut self) -> Result<Option<i64>, RunError> {
        let at = self.at;
        let op = *self.module.code.get(at).ok_or(RunError::Malformed { at })?;
        let cost = match op {
            Op::Call(id) => 1 + api_registry().get(id).map_or(0, |e| e.cost),
            _ => 1,
        };
        self.charge(cost)?;
        self.at += 1;
        match op {
            Op::Jump(_)
            | Op::JumpIfZero(_)
            | Op::Invoke(..)
            | Op::Return
            | Op::Call(_)
            | Op::Load(_)
            | Op::Store(_) => self.control(op, at),
            Op::LoadParam(_)
            | Op::LoadField(_)
            | Op::StoreField(_)
            | Op::ListLen(_)
            | Op::ListGet(_)
            | Op::ListSet(_)
            | Op::ListPush(_)
            | Op::TempLen
            | Op::TempGet(_) => self.data(op, at).map(|()| None),
            _ => self.arith(op, at).map(|()| None),
        }
    }

    fn arith(&mut self, op: Op, at: usize) -> Result<(), RunError> {
        match op {
            Op::Push(v) => self.stack.push(i64::from(v)),
            Op::Num(bits) => self.stack.push(of_num(f64::from_bits(bits))),
            Op::Pop => {
                self.pop(at)?;
            }
            Op::Dup => {
                let v = self.pop(at)?;
                self.stack.extend([v, v]);
            }
            Op::Swap => {
                let b = self.pop(at)?;
                let a = self.pop(at)?;
                self.stack.extend([b, a]);
            }
            Op::Add | Op::Sub | Op::Mul | Op::Lt | Op::Eq | Op::Div | Op::Rem | Op::Le => {
                let b = self.pop(at)?;
                let a = self.pop(at)?;
                self.stack.push(match op {
                    Op::Add => int(a.saturating_add(b)),
                    Op::Sub => int(a.saturating_sub(b)),
                    Op::Mul => int(a.saturating_mul(b)),
                    Op::Div => int(a.checked_div(b).unwrap_or(0)),
                    Op::Rem => int(a.checked_rem(b).unwrap_or(0)),
                    Op::Lt => bool_of(a < b),
                    Op::Le => bool_of(a <= b),
                    _ => bool_of(a == b),
                });
            }
            Op::NumAdd
            | Op::NumSub
            | Op::NumMul
            | Op::NumDiv
            | Op::NumRem
            | Op::NumLt
            | Op::NumLe
            | Op::NumEq => {
                let b = num(self.pop(at)?);
                let a = num(self.pop(at)?);
                self.stack.push(match op {
                    Op::NumAdd => of_num(a + b),
                    Op::NumSub => of_num(a - b),
                    Op::NumMul => of_num(a * b),
                    Op::NumDiv => of_num(if b.abs() > 0.0 { a / b } else { 0.0 }),
                    Op::NumRem => of_num(if b.abs() > 0.0 { a % b } else { 0.0 }),
                    Op::NumLt => bool_of(a < b),
                    Op::NumLe => bool_of(a <= b),
                    _ => bool_of(a.total_cmp(&b).is_eq()),
                });
            }
            Op::Not | Op::Neg | Op::NumNeg | Op::ToNum | Op::ToInt => {
                let v = self.pop(at)?;
                self.stack.push(match op {
                    Op::Not => bool_of(v == 0),
                    Op::Neg => int(v.saturating_neg()),
                    Op::NumNeg => of_num(-num(v)),
                    Op::ToNum => of_num(int_to_num(v)),
                    _ => num_to_int(num(v)),
                });
            }
            _ => {}
        }
        Ok(())
    }

    fn field(&self, f: u16, at: usize) -> Result<Field, RunError> {
        self.layout
            .fields
            .get(usize::from(f))
            .copied()
            .ok_or(RunError::Malformed { at })
    }

    fn data(&mut self, op: Op, at: usize) -> Result<(), RunError> {
        match op {
            Op::LoadParam(i) => {
                let bits = *self
                    .layout
                    .params
                    .get(usize::from(i))
                    .ok_or(RunError::Malformed { at })?;
                self.stack.push(of_num(f64::from_bits(bits)));
            }
            Op::LoadField(f) => {
                let field = self.field(f, at)?;
                load(&field, &self.host.block, field.offset, &mut self.stack);
            }
            Op::StoreField(f) => {
                let field = self.field(f, at)?;
                let vals = self.take(field.width, at)?;
                store(&field, &mut self.host.block, field.offset, &vals);
            }
            Op::ListLen(f) => {
                let field = self.field(f, at)?;
                let len = self.host.block.get(field.offset).copied().unwrap_or(0);
                self.stack.push(i64::from(len));
            }
            Op::ListGet(f) | Op::ListSet(f) | Op::ListPush(f) => self.list(op, f, at)?,
            Op::TempLen => {
                let handle = usize::try_from(self.pop(at)?).unwrap_or(usize::MAX);
                let temp = self.temps.get(handle).ok_or(RunError::Malformed { at })?;
                let n = temp.items.len() / usize::from(temp.width.max(1));
                self.stack.push(i64::try_from(n).unwrap_or(0));
            }
            Op::TempGet(width) => {
                let index = self.pop(at)?;
                let handle = usize::try_from(self.pop(at)?).unwrap_or(usize::MAX);
                let temp = self.temps.get(handle).ok_or(RunError::Malformed { at })?;
                if temp.width != width {
                    return Err(RunError::Malformed { at });
                }
                let w = i64::from(width);
                let item = index
                    .checked_mul(w)
                    .zip(index.checked_add(1).and_then(|n| n.checked_mul(w)))
                    .and_then(|(from, to)| {
                        Some(usize::try_from(from).ok()?..usize::try_from(to).ok()?)
                    })
                    .and_then(|range| temp.items.get(range))
                    .ok_or(RunError::Overflow { at })?;
                self.stack.extend_from_slice(item);
            }
            _ => {}
        }
        Ok(())
    }

    /// A list read or write: a set past the length grows the list to that index, and an index
    /// past the capacity is an overflow.
    fn list(&mut self, op: Op, f: u16, at: usize) -> Result<(), RunError> {
        let field = self.field(f, at)?;
        let len = usize::try_from(self.host.block.get(field.offset).copied().unwrap_or(0))
            .unwrap_or(usize::MAX);
        let vals = if matches!(op, Op::ListGet(_)) {
            Vec::new()
        } else {
            self.take(field.width, at)?
        };
        let index = if matches!(op, Op::ListPush(_)) {
            len
        } else {
            usize::try_from(self.pop(at)?).unwrap_or(usize::MAX)
        };
        if index >= usize::from(field.cap) {
            return Err(RunError::Overflow { at });
        }
        let word = field.offset + 1 + index * field.width;
        if matches!(op, Op::ListGet(_)) {
            load(&field, &self.host.block, word, &mut self.stack);
            return Ok(());
        }
        store(&field, &mut self.host.block, word, &vals);
        if index >= len
            && let Some(slot) = self.host.block.get_mut(field.offset)
        {
            *slot = u32::try_from(index + 1).unwrap_or(u32::MAX);
        }
        Ok(())
    }

    fn control(&mut self, op: Op, at: usize) -> Result<Option<i64>, RunError> {
        let base = self.frames.len() * self.width;
        match op {
            Op::Load(i) => {
                let v = *self
                    .locals
                    .get(base + usize::from(i))
                    .ok_or(RunError::Malformed { at })?;
                self.stack.push(v);
            }
            Op::Store(i) => {
                let v = self.pop(at)?;
                *self
                    .locals
                    .get_mut(base + usize::from(i))
                    .ok_or(RunError::Malformed { at })? = v;
            }
            Op::Jump(t) => self.at = usize::from(t),
            Op::JumpIfZero(t) => {
                if self.pop(at)? == 0 {
                    self.at = usize::from(t);
                }
            }
            Op::Invoke(t, n) => {
                if self.frames.len() >= MAX_DEPTH {
                    return Err(RunError::Depth { at });
                }
                let args = self.take(usize::from(n), at)?;
                let mut frame = vec![0i64; self.width];
                for (slot, v) in frame.iter_mut().zip(args) {
                    *slot = v;
                }
                self.locals.extend(frame);
                self.frames.push(self.at);
                self.at = usize::from(t);
            }
            Op::Return => {
                let v = self.pop(at)?;
                let Some(ret) = self.frames.pop() else {
                    return Ok(Some(v));
                };
                self.locals.truncate(base);
                self.stack.push(v);
                self.at = ret;
            }
            Op::Call(id) => {
                let entry = *api_registry().get(id).ok_or(RunError::Malformed { at })?;
                let args = self.take(usize::from(entry.args), at)?;
                let work = self.api(&entry, &args, at)?;
                self.charge(work)?;
            }
            _ => {}
        }
        Ok(None)
    }

    /// Hands a list back as a temp: pushes its handle and returns the fuel its elements cost.
    fn hand_back(&mut self, width: u8, items: Vec<i64>, at: usize) -> Result<u32, RunError> {
        if self.temps.len() >= MAX_TEMPS {
            return Err(RunError::Overflow { at });
        }
        let n = u32::try_from(items.len()).unwrap_or(u32::MAX);
        self.temps.push(Temp { width, items });
        self.stack
            .push(i64::try_from(self.temps.len() - 1).unwrap_or(0));
        Ok(n)
    }

    /// One API call: checks its need, does it and pushes what it returns. Returns the fuel the
    /// work beyond its base cost took.
    fn api(&mut self, entry: &ApiEntry, args: &[i64], at: usize) -> Result<u32, RunError> {
        let arg = |i: usize| args.get(i).copied().unwrap_or(0);
        let refused = RunError::Need { at, api: entry.id };
        let mut bound = None;
        if entry.need != 0 {
            let index = usize::try_from(arg(usize::from(entry.need_at))).map_err(|_| refused)?;
            let (kind, access) = *self.layout.needs.get(index).ok_or(refused)?;
            if kind != entry.need || access & entry.access == 0 {
                return Err(refused);
            }
            bound = self.host.bound.get(index).copied();
        }
        match entry.id {
            1..=3 => {
                let v = match entry.id {
                    1 => i64::from(self.host.step),
                    2 => arg(0).min(arg(1)),
                    _ => arg(0).max(arg(1)),
                };
                self.stack.push(v);
                Ok(0)
            }
            10..=13 => {
                self.stats(entry.id, bound, args);
                Ok(0)
            }
            14..=31 => self.blocks(entry, args, at),
            32..=48 | 56 | 57 | 59 | 60 => self.kernel(entry, args, at),
            _ => {
                self.pure(entry.id, args);
                Ok(0)
            }
        }
    }

    /// Stat reads and writes through a bound stat need. A write whose owner is nobody, or
    /// through an unbound need, does nothing; a read of one is 0.
    fn stats(&mut self, id: u16, bound: Option<u16>, args: &[i64]) {
        let arg = |i: usize| args.get(i).copied().unwrap_or(0);
        let surface = self.host.surface.as_deref_mut();
        let (Some(s), Some(stat)) = (surface, bound) else {
            if id == 10 {
                self.stack.push(of_num(0.0));
            }
            return;
        };
        match id {
            10 => {
                let v = s.stat(stat, key_of(arg(1))).unwrap_or(0.0);
                self.stack.push(of_num(v));
            }
            11 | 12 if arg(1) >= 0 => {
                let owner = key_of(arg(1));
                let old = s.stat(stat, owner).unwrap_or(0.0);
                let value = if id == 11 {
                    old + num(arg(2))
                } else {
                    num(arg(2))
                };
                s.set_stat(stat, owner, totalise(value));
            }
            13 if arg(1) >= 0 && arg(2) >= 0 => {
                let (from, to) = (key_of(arg(1)), key_of(arg(2)));
                let have = s.stat(stat, from).unwrap_or(0.0);
                let amount = smaller(larger(num(arg(3)), 0.0), have);
                s.set_stat(stat, from, have - amount);
                let other = s.stat(stat, to).unwrap_or(0.0);
                s.set_stat(stat, to, totalise(other + amount));
            }
            _ => {}
        }
    }

    /// The block needs this build doesn't bind to recipe blocks yet: slots, machines, events,
    /// things, selectors, tags and anchors read as empty, a call that returns a key returns
    /// none (-1), and writes do nothing, after the need check. `say` checks its key.
    fn blocks(&mut self, entry: &ApiEntry, args: &[i64], at: usize) -> Result<u32, RunError> {
        if entry.id == 31 {
            let key = args.first().copied().unwrap_or(-1);
            if usize::try_from(key).map_or(true, |k| k >= self.layout.says.len()) {
                return Err(RunError::Need { at, api: entry.id });
            }
            return Ok(0);
        }
        if entry.list > 0 {
            return self.hand_back(entry.list, Vec::new(), at);
        }
        let empty = if matches!(entry.id, 18 | 26 | 28 | 29) {
            -1
        } else {
            0
        };
        for _ in 0..entry.rets {
            self.stack.push(empty);
        }
        Ok(0)
    }

    /// Kernel reads, steering, movement commands, the grid, contacts and random draws.
    fn kernel(&mut self, entry: &ApiEntry, args: &[i64], at: usize) -> Result<u32, RunError> {
        let arg = |i: usize| args.get(i).copied().unwrap_or(0);
        let me = self.host.owner;
        let module = self.host.module;
        let here = self
            .host
            .surface
            .as_deref()
            .and_then(|s| s.pos(key_of(arg(0))))
            .unwrap_or(Vec3::ZERO);
        let Some(s) = self.host.surface.as_deref_mut() else {
            for _ in 0..entry.rets {
                self.stack.push(0);
            }
            if entry.list > 0 {
                self.stack.pop();
                return self.hand_back(entry.list, Vec::new(), at);
            }
            return Ok(0);
        };
        match entry.id {
            32 => push_vec(&mut self.stack, here),
            33..=36 => {
                s.steer(
                    me,
                    match entry.id {
                        33 => Steer::Towards(vec_at(args, 0)),
                        34 => Steer::Away(vec_at(args, 0)),
                        35 => Steer::Hold,
                        _ => Steer::None,
                    },
                );
                self.stack.push(0);
            }
            37..=43 => command(s, entry.id, args, here),
            44 => self.stack.push(bool_of(s.busy(key_of(arg(0))))),
            45 => self.stack.push(match arg(0) {
                1..=4 => arg(0) - 1,
                _ => -1,
            }),
            46 => self.stack.push(cell_of(here)),
            47 => {
                let (x, y) = cell_xy(arg(0));
                self.stack.push(match dir_xy(arg(1)) {
                    Some((dx, dy)) => pack(x + dx, y + dy),
                    None => arg(0),
                });
            }
            48 => {
                let (x, y) = cell_xy(arg(0));
                let open = s.open(
                    i32::try_from(x).unwrap_or(i32::MAX),
                    i32::try_from(y).unwrap_or(i32::MAX),
                );
                self.stack.push(bool_of(open));
            }
            56 => {
                let keys: Vec<i64> = s
                    .contacts(key_of(arg(0)))
                    .into_iter()
                    .map(i64::from)
                    .collect();
                return self.hand_back(1, keys, at);
            }
            57 => self
                .stack
                .push(s.owner(key_of(arg(0))).map_or(-1, i64::from)),
            _ => {
                let stream = usize::try_from(arg(0))
                    .ok()
                    .and_then(|i| self.layout.random.get(i))
                    .copied()
                    .ok_or(RunError::Need { at, api: entry.id })?;
                let draw = s
                    .draw(module, stream)
                    .ok_or(RunError::Exhausted { at, stream })?;
                self.stack.push(if entry.id == 59 {
                    let (lo, hi) = (int(arg(1)), int(arg(2)));
                    let span = u64::try_from(hi - lo + 1).unwrap_or(1).max(1);
                    lo + i64::try_from(draw % span).unwrap_or(0)
                } else {
                    let high = f64::from(u32::try_from(draw >> 43).unwrap_or(0));
                    let low = f64::from(u32::try_from((draw >> 11) & 0xFFFF_FFFF).unwrap_or(0));
                    of_num((high * 4_294_967_296.0 + low) / 9_007_199_254_740_992.0)
                });
            }
        }
        Ok(0)
    }

    /// Calls that compute from their arguments: vectors, the step length and `ctx.math`.
    fn pure(&mut self, id: u16, args: &[i64]) {
        let arg = |i: usize| args.get(i).copied().map_or(0.0, num);
        let out = &mut self.stack;
        match id {
            49 => push_vec(out, vec_at(args, 0)),
            50 => out.push(of_num(length(vec_at(args, 0) - vec_at(args, 3)))),
            51 => {
                let (p, q) = (vec_at(args, 0), vec_at(args, 3));
                push_vec(out, p + (q - p) * arg(6));
            }
            52 => push_vec(out, vec_at(args, 0) + vec_at(args, 3)),
            53 => push_vec(out, vec_at(args, 0) - vec_at(args, 3)),
            54 => push_vec(out, vec_at(args, 0) * arg(3)),
            55 => out.push(of_num(length(vec_at(args, 0)))),
            58 => out.push(of_num(1.0 / f64::from(schema::STEPS_PER_SECOND))),
            61 => out.push(of_num(Surface::sin(arg(0)))),
            62 => out.push(of_num(Surface::cos(arg(0)))),
            63 => out.push(of_num(larger(arg(0), 0.0).sqrt())),
            64 => out.push(of_num(arg(0).abs())),
            65 => out.push(of_num(arg(0).floor())),
            66 => out.push(of_num(smaller(arg(0), arg(1)))),
            67 => out.push(of_num(larger(arg(0), arg(1)))),
            _ => out.push(of_num(smaller(larger(arg(0), arg(1)), arg(2)))),
        }
    }
}

/// A movement command on the surface: the body is the first argument and `here` its position.
fn command(s: &mut Surface<'_>, id: u16, args: &[i64], here: Vec3) {
    let arg = |i: usize| args.get(i).copied().unwrap_or(0);
    let key = key_of(arg(0));
    match id {
        37 => s.kick(key, Kick::Impulse(vec_at(args, 1))),
        38 => {
            let secs = num(arg(4));
            s.glide(key, vec_at(args, 1) * secs, steps_for(secs));
        }
        39 => s.kick(key, Kick::Override(vec_at(args, 1))),
        40 => {
            let d = vec_at(args, 1) - here;
            let len = length(d);
            let v = if len > 0.0 {
                d * (num(arg(4)) / len)
            } else {
                Vec3::ZERO
            };
            s.kick(key, Kick::Override(v));
        }
        41 => s.kick(key, Kick::Teleport(vec_at(args, 1))),
        42 => s.glide(key, vec_at(args, 1) - here, steps_for(num(arg(4)))),
        _ => {
            if let Some((dx, dy)) = dir_xy(arg(1)) {
                let cells = int_to_num(arg(2));
                let speed = num(arg(3));
                let secs = if speed > 0.0 { cells / speed } else { 0.0 };
                let total = Vec3::new(int_to_num(dx) * cells, int_to_num(dy) * cells, 0.0);
                s.glide(key, total, steps_for(secs));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn module(code: Vec<Op>) -> Module {
        Module {
            api_major: 1,
            locals: 1,
            needs: vec![],
            code,
        }
    }

    #[test]
    fn runs_with_exact_fuel() {
        let m = module(vec![
            Op::Push(5),
            Op::Store(0),
            Op::Load(0),
            Op::JumpIfZero(9),
            Op::Load(0),
            Op::Push(1),
            Op::Sub,
            Op::Store(0),
            Op::Jump(2),
            Op::Call(1),
            Op::Return,
        ]);
        let (value, used) = run(&m, 1000, 42).unwrap();
        assert_eq!(value, 42);
        assert_eq!(used, 2 + 5 * 7 + 2 + 2 + 1);
        assert_eq!(run(&m, 10, 42), Err(RunError::OutOfFuel { used: 10 }));
    }

    #[test]
    fn computes_each_op() {
        let calc = |a: i32, b: i32, op: Op| {
            run(
                &module(vec![Op::Push(a), Op::Push(b), op, Op::Return]),
                100,
                0,
            )
        };
        assert_eq!(calc(2, 3, Op::Add).map(|r| r.0), Ok(5));
        assert_eq!(calc(2, 3, Op::Sub).map(|r| r.0), Ok(-1));
        assert_eq!(calc(2, 3, Op::Mul).map(|r| r.0), Ok(6));
        assert_eq!(calc(2, 3, Op::Lt).map(|r| r.0), Ok(1));
        assert_eq!(calc(2, 3, Op::Eq).map(|r| r.0), Ok(0));
        assert_eq!(calc(2, 3, Op::Call(2)).map(|r| r.0), Ok(2));
        assert_eq!(calc(2, 3, Op::Call(3)).map(|r| r.0), Ok(3));
        assert_eq!(calc(2, 3, Op::Call(9)), Err(RunError::Malformed { at: 2 }));
        let popped = run(
            &module(vec![Op::Push(1), Op::Push(2), Op::Pop, Op::Return]),
            9,
            0,
        );
        assert_eq!(popped, Ok((1, 4)));
        assert_eq!(
            run(&module(vec![Op::Pop]), 9, 0),
            Err(RunError::Malformed { at: 0 })
        );
        assert_eq!(
            run(&module(vec![]), 9, 0),
            Err(RunError::Malformed { at: 0 })
        );
        assert_eq!(
            run(&module(vec![Op::Load(4)]), 9, 0),
            Err(RunError::Malformed { at: 0 })
        );
        assert_eq!(
            run(&module(vec![Op::Push(1), Op::Store(4)]), 9, 0),
            Err(RunError::Malformed { at: 1 })
        );
    }
}
