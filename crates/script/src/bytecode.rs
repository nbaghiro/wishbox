//! The module format: a header, the needs it names, then its handler's code as one byte per
//! opcode and little-endian operands.

use crate::needs::{Need, NeedKind};

pub const MODULE_MAGIC: [u8; 4] = *b"WBMD";
pub const MODULE_VERSION: u16 = 1;

/// One instruction over a stack of `i64`s.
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
        match *op {
            Op::Push(v) => out.extend_from_slice(&v.to_le_bytes()),
            Op::Load(i) | Op::Store(i) => out.push(i),
            Op::Jump(t) | Op::JumpIfZero(t) | Op::Call(t) => {
                out.extend_from_slice(&t.to_le_bytes());
            }
            Op::Pop | Op::Add | Op::Sub | Op::Mul | Op::Lt | Op::Eq | Op::Return => {}
        }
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
        let op = match r.u8()? {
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
            _ => return Err(DecodeError::BadOp(at)),
        };
        code.push(op);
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
