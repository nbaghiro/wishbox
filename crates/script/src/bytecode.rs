//! The module format: a header, the needs it names by recipe name, then its code as one byte
//! per opcode and little-endian operands. A compiled module starts its code with a prologue of
//! declaration ops (attachment, handlers, state layout, params, needs, inputs, random streams and
//! `say` keys), which the verifier reads and the interpreter steps over.

use crate::needs::{Need, NeedKind};

pub const MODULE_MAGIC: [u8; 4] = *b"WBMD";
pub const MODULE_VERSION: u16 = 1;

/// One instruction over a stack of `i64`s. An `int` is an `i32` held in the `i64`, a `num` is
/// the bits of an `f64`, a `bool` is 0 or 1, an entity is an instance key (-1 for none) and a
/// `Vec3` is three `num`s.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    Push(i32),
    Pop,
    Add,
    Sub,
    Mul,
    Lt,
    Eq,
    Load(u8),
    Store(u8),
    Jump(u16),
    JumpIfZero(u16),
    Call(u16),
    Return,
    /// Prologue: 0 attaches the module to the game, 1 to each instance.
    Attach(u8),
    /// Prologue: a handler's kind (1 `onInput`, 2 `onStep`, 3 `onSteer`, 4 `onContact`,
    /// 5 `onEvent`) and the `Enter` it starts at, past the prologue.
    Handler(u8, u16),
    /// Prologue: a state field, its element kind (1 int, 2 num, 3 bool, 4 entity, 5 vec) and its
    /// list capacity, 0 for a single value.
    Field(u8, u16),
    /// Prologue: a param's value, as `f64` bits.
    Param(u64),
    /// Prologue: a need's kind (1 stat, 2 slot, 3 machine, 4 event, 5 thing, 6 selector, 7 tags,
    /// 8 anchor) and its access bits, in the order the source declares them.
    Need(u8, u8),
    /// Prologue: a pad action the module handles, numbered as `sim::ACTIONS` from 1.
    Input(u8),
    /// Prologue: a random stream, by the hash of its name.
    Random(u32),
    /// Prologue: a `say` key, by the hash of its name.
    Say(u32),
    /// Pushes a `num` constant, as `f64` bits.
    Num(u64),
    /// Starts a function or handler that takes this many arguments into its first locals.
    Enter(u8),
    /// Calls the function at the target with this many arguments and pushes what it returns.
    Invoke(u16, u8),
    Dup,
    Swap,
    Not,
    Div,
    Rem,
    Neg,
    Le,
    NumAdd,
    NumSub,
    NumMul,
    NumDiv,
    NumRem,
    NumNeg,
    NumLt,
    NumLe,
    NumEq,
    ToNum,
    ToInt,
    LoadParam(u8),
    LoadField(u16),
    StoreField(u16),
    ListGet(u16),
    ListSet(u16),
    ListLen(u16),
    ListPush(u16),
    /// The length of a list an API call returned.
    TempLen,
    /// An element of a list an API call returned, of this many values.
    TempGet(u8),
}

impl Op {
    #[must_use]
    pub fn code(self) -> u8 {
        match self {
            Op::Push(_) => 1,
            Op::Pop => 2,
            Op::Add => 3,
            Op::Sub => 4,
            Op::Mul => 5,
            Op::Lt => 6,
            Op::Eq => 7,
            Op::Load(_) => 8,
            Op::Store(_) => 9,
            Op::Jump(_) => 10,
            Op::JumpIfZero(_) => 11,
            Op::Call(_) => 12,
            Op::Return => 13,
            Op::Attach(_) => 14,
            Op::Handler(..) => 15,
            Op::Field(..) => 16,
            Op::Param(_) => 17,
            Op::Need(..) => 18,
            Op::Input(_) => 19,
            Op::Random(_) => 20,
            Op::Say(_) => 21,
            Op::Num(_) => 22,
            Op::Enter(_) => 23,
            Op::Invoke(..) => 24,
            Op::Dup => 25,
            Op::Swap => 26,
            Op::Not => 27,
            Op::Div => 28,
            Op::Rem => 29,
            Op::Neg => 30,
            Op::Le => 31,
            Op::NumAdd => 32,
            Op::NumSub => 33,
            Op::NumMul => 34,
            Op::NumDiv => 35,
            Op::NumNeg => 36,
            Op::NumLt => 37,
            Op::NumLe => 38,
            Op::NumEq => 39,
            Op::ToNum => 40,
            Op::ToInt => 41,
            Op::LoadParam(_) => 42,
            Op::LoadField(_) => 43,
            Op::StoreField(_) => 44,
            Op::ListGet(_) => 45,
            Op::ListSet(_) => 46,
            Op::ListLen(_) => 47,
            Op::ListPush(_) => 48,
            Op::TempLen => 49,
            Op::TempGet(_) => 50,
            Op::NumRem => 51,
        }
    }

    /// Whether the op belongs in the prologue.
    #[must_use]
    pub fn is_declaration(self) -> bool {
        matches!(
            self,
            Op::Attach(_)
                | Op::Handler(..)
                | Op::Field(..)
                | Op::Param(_)
                | Op::Need(..)
                | Op::Input(_)
                | Op::Random(_)
                | Op::Say(_)
        )
    }

    fn operands(self, out: &mut Vec<u8>) {
        match self {
            Op::Push(v) => out.extend_from_slice(&v.to_le_bytes()),
            Op::Load(i)
            | Op::Store(i)
            | Op::Attach(i)
            | Op::Input(i)
            | Op::Enter(i)
            | Op::LoadParam(i)
            | Op::TempGet(i) => out.push(i),
            Op::Jump(t)
            | Op::JumpIfZero(t)
            | Op::Call(t)
            | Op::LoadField(t)
            | Op::StoreField(t)
            | Op::ListGet(t)
            | Op::ListSet(t)
            | Op::ListLen(t)
            | Op::ListPush(t) => out.extend_from_slice(&t.to_le_bytes()),
            Op::Handler(a, t) | Op::Field(a, t) => {
                out.push(a);
                out.extend_from_slice(&t.to_le_bytes());
            }
            Op::Invoke(t, a) => {
                out.extend_from_slice(&t.to_le_bytes());
                out.push(a);
            }
            Op::Need(a, b) => out.extend_from_slice(&[a, b]),
            Op::Random(k) | Op::Say(k) => out.extend_from_slice(&k.to_le_bytes()),
            Op::Param(v) | Op::Num(v) => out.extend_from_slice(&v.to_le_bytes()),
            Op::Pop
            | Op::Add
            | Op::Sub
            | Op::Mul
            | Op::Lt
            | Op::Eq
            | Op::Return
            | Op::Dup
            | Op::Swap
            | Op::Not
            | Op::Div
            | Op::Rem
            | Op::Neg
            | Op::Le
            | Op::NumAdd
            | Op::NumSub
            | Op::NumMul
            | Op::NumDiv
            | Op::NumRem
            | Op::NumNeg
            | Op::NumLt
            | Op::NumLe
            | Op::NumEq
            | Op::ToNum
            | Op::ToInt
            | Op::TempLen => {}
        }
    }
}

/// A module: the API major it was built for, its locals, its needs and its code.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Module {
    pub api_major: u16,
    pub locals: u8,
    pub needs: Vec<Need>,
    pub code: Vec<Op>,
}

/// The module's bytes.
#[must_use]
pub fn encode(m: &Module) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&MODULE_MAGIC);
    out.extend_from_slice(&MODULE_VERSION.to_le_bytes());
    out.extend_from_slice(&m.api_major.to_le_bytes());
    out.push(m.locals);
    out.push(u8::try_from(m.needs.len()).unwrap_or(u8::MAX));
    for n in &m.needs {
        out.push(n.kind as u8);
        out.push(u8::try_from(n.name.len()).unwrap_or(u8::MAX));
        out.extend_from_slice(n.name.as_bytes());
    }
    out.extend_from_slice(
        &u16::try_from(m.code.len())
            .unwrap_or(u16::MAX)
            .to_le_bytes(),
    );
    for op in &m.code {
        out.push(op.code());
        op.operands(&mut out);
    }
    out
}

/// Why the bytes aren't a module, with the byte offset where it showed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DecodeError {
    BadMagic,
    Version(u16),
    Truncated(usize),
    BadOp(usize),
    BadNeed(usize),
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn take(&mut self, n: usize) -> Result<&[u8], DecodeError> {
        let s = self
            .b
            .get(self.at..self.at + n)
            .ok_or(DecodeError::Truncated(self.at))?;
        self.at += n;
        Ok(s)
    }
    fn u8(&mut self) -> Result<u8, DecodeError> {
        self.take(1).map(|s| s[0])
    }
    fn u16(&mut self) -> Result<u16, DecodeError> {
        self.take(2).map(|s| u16::from_le_bytes([s[0], s[1]]))
    }
    fn u32(&mut self) -> Result<u32, DecodeError> {
        self.take(4)
            .map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
    }
    fn u64(&mut self) -> Result<u64, DecodeError> {
        let lo = u64::from(self.u32()?);
        Ok(lo | (u64::from(self.u32()?) << 32))
    }
}

fn read_op(r: &mut Reader<'_>, at: usize) -> Result<Op, DecodeError> {
    Ok(match r.u8()? {
        1 => {
            let s = r.take(4)?;
            Op::Push(i32::from_le_bytes([s[0], s[1], s[2], s[3]]))
        }
        2 => Op::Pop,
        3 => Op::Add,
        4 => Op::Sub,
        5 => Op::Mul,
        6 => Op::Lt,
        7 => Op::Eq,
        8 => Op::Load(r.u8()?),
        9 => Op::Store(r.u8()?),
        10 => Op::Jump(r.u16()?),
        11 => Op::JumpIfZero(r.u16()?),
        12 => Op::Call(r.u16()?),
        13 => Op::Return,
        14 => Op::Attach(r.u8()?),
        15 => Op::Handler(r.u8()?, r.u16()?),
        16 => Op::Field(r.u8()?, r.u16()?),
        17 => Op::Param(r.u64()?),
        18 => Op::Need(r.u8()?, r.u8()?),
        19 => Op::Input(r.u8()?),
        20 => Op::Random(r.u32()?),
        21 => Op::Say(r.u32()?),
        22 => Op::Num(r.u64()?),
        23 => Op::Enter(r.u8()?),
        24 => Op::Invoke(r.u16()?, r.u8()?),
        25 => Op::Dup,
        26 => Op::Swap,
        27 => Op::Not,
        28 => Op::Div,
        29 => Op::Rem,
        30 => Op::Neg,
        31 => Op::Le,
        32 => Op::NumAdd,
        33 => Op::NumSub,
        34 => Op::NumMul,
        35 => Op::NumDiv,
        36 => Op::NumNeg,
        37 => Op::NumLt,
        38 => Op::NumLe,
        39 => Op::NumEq,
        40 => Op::ToNum,
        41 => Op::ToInt,
        42 => Op::LoadParam(r.u8()?),
        43 => Op::LoadField(r.u16()?),
        44 => Op::StoreField(r.u16()?),
        45 => Op::ListGet(r.u16()?),
        46 => Op::ListSet(r.u16()?),
        47 => Op::ListLen(r.u16()?),
        48 => Op::ListPush(r.u16()?),
        49 => Op::TempLen,
        50 => Op::TempGet(r.u8()?),
        51 => Op::NumRem,
        _ => return Err(DecodeError::BadOp(at)),
    })
}

pub(crate) fn decode(bytes: &[u8]) -> Result<Module, DecodeError> {
    let mut r = Reader { b: bytes, at: 0 };
    if r.take(4).map_err(|_| DecodeError::BadMagic)? != MODULE_MAGIC {
        return Err(DecodeError::BadMagic);
    }
    let version = r.u16()?;
    if version != MODULE_VERSION {
        return Err(DecodeError::Version(version));
    }
    let api_major = r.u16()?;
    let locals = r.u8()?;
    let need_count = r.u8()?;
    let mut needs = Vec::new();
    for _ in 0..need_count {
        let at = r.at;
        let kind = NeedKind::from_u8(r.u8()?).ok_or(DecodeError::BadNeed(at))?;
        let len = usize::from(r.u8()?);
        let name = std::str::from_utf8(r.take(len)?).map_err(|_| DecodeError::BadNeed(at))?;
        needs.push(Need {
            kind,
            name: name.to_owned(),
        });
    }
    let count = r.u16()?;
    let mut code = Vec::with_capacity(usize::from(count));
    for _ in 0..count {
        let at = r.at;
        code.push(read_op(&mut r, at)?);
    }
    if r.at != bytes.len() {
        return Err(DecodeError::Truncated(r.at));
    }
    Ok(Module {
        api_major,
        locals,
        needs,
        code,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_rejects_damage() {
        let m = Module {
            api_major: 1,
            locals: 2,
            needs: vec![Need {
                kind: NeedKind::Stat,
                name: "time".to_owned(),
            }],
            code: vec![
                Op::Push(-3),
                Op::Pop,
                Op::Add,
                Op::Sub,
                Op::Mul,
                Op::Lt,
                Op::Eq,
                Op::Load(1),
                Op::Store(2),
                Op::Jump(3),
                Op::JumpIfZero(4),
                Op::Call(5),
                Op::Return,
            ],
        };
        let bytes = encode(&m);
        assert_eq!(decode(&bytes), Ok(m));
        assert_eq!(decode(b"WB"), Err(DecodeError::BadMagic));
        assert_eq!(decode(b"XXXX"), Err(DecodeError::BadMagic));
        let damaged = |at: usize, v: u8| {
            let mut b = bytes.clone();
            b[at] = v;
            decode(&b)
        };
        assert_eq!(damaged(4, 9), Err(DecodeError::Version(9)));
        assert_eq!(damaged(10, 99), Err(DecodeError::BadNeed(10)));
        assert_eq!(damaged(12, 0xFF), Err(DecodeError::BadNeed(10)));
        assert_eq!(damaged(18, 99), Err(DecodeError::BadOp(18)));
        let mut long = bytes.clone();
        long.push(0);
        assert_eq!(decode(&long), Err(DecodeError::Truncated(bytes.len())));
        assert!(matches!(
            decode(&bytes[..bytes.len() - 1]),
            Err(DecodeError::Truncated(_))
        ));
    }
}
