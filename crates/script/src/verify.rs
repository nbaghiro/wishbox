//! The verifier: a module loads only when its prologue declares a layout within the caps, every
//! path through its code keeps one stack depth per instruction, never underflows, ends each
//! function in `Return` with one value, and names only locals, fields, params, jump targets,
//! functions and API calls that exist; and when it keeps the capability rules: no reward call
//! reachable from `onInput` in a module that declares `random` (C8), and no write reachable from
//! `onSteer` (modules-and-blocks.md 4.3).

use crate::api::{Effect, api_registry};
use crate::bytecode::{DecodeError, Module, Op, decode};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VerifyError {
    Decode(DecodeError),
    ApiMajor {
        module: u16,
        host: u16,
    },
    BadLocal {
        at: usize,
    },
    BadTarget {
        at: usize,
    },
    UnknownApi {
        at: usize,
    },
    Underflow {
        at: usize,
    },
    Depth {
        at: usize,
    },
    FallsOff,
    ReturnDepth {
        at: usize,
    },
    /// A declaration out of the prologue, repeated where it may appear once, or past a cap.
    BadDeclaration {
        at: usize,
    },
    /// A field, param or list op that doesn't match the layout.
    BadField {
        at: usize,
    },
    /// A constant that isn't a finite number.
    BadConstant {
        at: usize,
    },
    /// A reward call reachable from `onInput` in a module with `random` (C8).
    RandomReward {
        at: usize,
    },
    /// A write, emit, movement command or state change reachable from `onSteer`.
    SteerWrites {
        at: usize,
    },
}

/// The handler kinds, numbered as `Op::Handler` numbers them, with the arguments each takes.
pub(crate) const INPUT: usize = 0;
pub(crate) const STEP: usize = 1;
pub(crate) const STEER: usize = 2;
pub(crate) const CONTACT: usize = 3;
pub(crate) const EVENT: usize = 4;
const ARITY: [u8; 5] = [2, 1, 1, 2, 2];

const MAX_FIELDS: usize = 64;
const MAX_WORDS: usize = 4096;
const MAX_PARAMS: usize = 32;
const MAX_NEEDS: usize = 16;
const MAX_RANDOM: usize = 8;
const MAX_SAYS: usize = 32;
const MAX_LIST: u16 = 1024;

/// One state field: its element kind, list capacity, first word and words per element.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Field {
    pub elem: u8,
    pub cap: u16,
    pub offset: usize,
    pub width: usize,
}

/// What a module's prologue declares.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Layout {
    pub instance: bool,
    pub handlers: [Option<usize>; 5],
    pub fields: Vec<Field>,
    pub words: usize,
    pub params: Vec<u64>,
    pub needs: Vec<(u8, u8)>,
    pub inputs: Vec<u8>,
    pub random: Vec<u32>,
    pub says: Vec<u32>,
}

impl Layout {
    pub(crate) fn has_handlers(&self) -> bool {
        self.handlers.iter().any(Option::is_some)
    }
}

fn finite(bits: u64) -> bool {
    (bits >> 52) & 0x7FF != 0x7FF
}

/// Reads the prologue: the declarations before the first other op.
pub(crate) fn layout(m: &Module) -> Result<Layout, VerifyError> {
    let mut out = Layout::default();
    let mut attached = false;
    for (at, op) in m.code.iter().enumerate() {
        let bad = VerifyError::BadDeclaration { at };
        match *op {
            Op::Attach(a) => {
                if attached || a > 1 {
                    return Err(bad);
                }
                attached = true;
                out.instance = a == 1;
            }
            Op::Handler(kind, target) => {
                let slot = usize::from(kind)
                    .checked_sub(1)
                    .and_then(|k| out.handlers.get_mut(k))
                    .ok_or(bad)?;
                if slot.is_some() {
                    return Err(bad);
                }
                *slot = Some(usize::from(target));
            }
            Op::Field(elem, cap) => {
                let width = match elem {
                    1..=4 => 1,
                    5 => 3,
                    _ => return Err(bad),
                };
                if cap > MAX_LIST || out.fields.len() >= MAX_FIELDS {
                    return Err(bad);
                }
                let words = if cap == 0 {
                    width
                } else {
                    1 + usize::from(cap) * width
                };
                out.fields.push(Field {
                    elem,
                    cap,
                    offset: out.words,
                    width,
                });
                out.words += words;
                if out.words > MAX_WORDS {
                    return Err(bad);
                }
            }
            Op::Param(bits) => {
                if !finite(bits) || out.params.len() >= MAX_PARAMS {
                    return Err(bad);
                }
                out.params.push(bits);
            }
            Op::Need(kind, access) => {
                if !(1..=8).contains(&kind) || access == 0 || out.needs.len() >= MAX_NEEDS {
                    return Err(bad);
                }
                out.needs.push((kind, access));
            }
            Op::Input(action) => {
                if !(1..=6).contains(&action) || out.inputs.contains(&action) {
                    return Err(bad);
                }
                out.inputs.push(action);
            }
            Op::Random(key) => {
                if out.random.len() >= MAX_RANDOM || out.random.contains(&key) {
                    return Err(bad);
                }
                out.random.push(key);
            }
            Op::Say(key) => {
                if out.says.len() >= MAX_SAYS || out.says.contains(&key) {
                    return Err(bad);
                }
                out.says.push(key);
            }
            _ => {
                if let Some(late) = m.code[at..].iter().position(|o| o.is_declaration()) {
                    return Err(VerifyError::BadDeclaration { at: at + late });
                }
                break;
            }
        }
    }
    let end = m
        .code
        .iter()
        .position(|o| !o.is_declaration())
        .unwrap_or(m.code.len());
    for (at, op) in m.code[..end].iter().enumerate() {
        if let Op::Handler(_, target) = *op
            && usize::from(target) < end
        {
            return Err(VerifyError::BadDeclaration { at });
        }
    }
    Ok(out)
}

/// The depth change and stack need of one op, or its error.
fn effect(op: Op, at: usize, locals: u8, l: &Layout) -> Result<(usize, usize), VerifyError> {
    let local = |i: u8| {
        if i < locals {
            Ok(())
        } else {
            Err(VerifyError::BadLocal { at })
        }
    };
    let bad = VerifyError::BadField { at };
    let field = |f: u16, list: bool| {
        l.fields
            .get(usize::from(f))
            .filter(|x| (x.cap > 0) == list)
            .map(|x| x.width)
            .ok_or(bad)
    };
    Ok(match op {
        Op::Push(_) => (0, 1),
        Op::Dup => (1, 2),
        Op::Num(bits) => {
            if !finite(bits) {
                return Err(VerifyError::BadConstant { at });
            }
            (0, 1)
        }
        Op::Load(i) => {
            local(i)?;
            (0, 1)
        }
        Op::Pop | Op::JumpIfZero(_) => (1, 0),
        Op::Store(i) => {
            local(i)?;
            (1, 0)
        }
        Op::Add
        | Op::Sub
        | Op::Mul
        | Op::Lt
        | Op::Eq
        | Op::Div
        | Op::Rem
        | Op::Le
        | Op::NumAdd
        | Op::NumSub
        | Op::NumMul
        | Op::NumDiv
        | Op::NumRem
        | Op::NumLt
        | Op::NumLe
        | Op::NumEq => (2, 1),
        Op::Swap => (2, 2),
        Op::Not | Op::Neg | Op::NumNeg | Op::ToNum | Op::ToInt | Op::TempLen => (1, 1),
        Op::Call(id) => {
            let entry = api_registry()
                .get(id)
                .ok_or(VerifyError::UnknownApi { at })?;
            (usize::from(entry.args), usize::from(entry.rets))
        }
        Op::Invoke(_, args) | Op::Enter(args) => {
            if args > 0 {
                local(args - 1)?;
            }
            if matches!(op, Op::Enter(_)) {
                (0, 0)
            } else {
                (usize::from(args), 1)
            }
        }
        Op::LoadParam(i) => {
            if usize::from(i) >= l.params.len() {
                return Err(bad);
            }
            (0, 1)
        }
        Op::LoadField(f) => (0, field(f, false)?),
        Op::StoreField(f) => (field(f, false)?, 0),
        Op::ListGet(f) => (1, field(f, true)?),
        Op::ListSet(f) => (1 + field(f, true)?, 0),
        Op::ListLen(f) => {
            field(f, true)?;
            (0, 1)
        }
        Op::ListPush(f) => (field(f, true)?, 0),
        Op::TempGet(width) => {
            if width != 1 && width != 3 {
                return Err(bad);
            }
            (2, usize::from(width))
        }
        Op::Jump(_)
        | Op::Return
        | Op::Attach(_)
        | Op::Handler(..)
        | Op::Field(..)
        | Op::Param(_)
        | Op::Need(..)
        | Op::Input(_)
        | Op::Random(_)
        | Op::Say(_) => (0, 0),
    })
}

/// Whether the op at `t` starts a function of `args` arguments.
fn enters(m: &Module, t: usize, args: u8) -> bool {
    m.code.get(t) == Some(&Op::Enter(args))
}

/// Decodes and checks a module.
///
/// # Errors
///
/// The first problem found, in code order.
pub fn verify(bytes: &[u8], api_major: u16) -> Result<Module, VerifyError> {
    let module = decode(bytes).map_err(VerifyError::Decode)?;
    if module.api_major != api_major || api_major != api_registry().major {
        return Err(VerifyError::ApiMajor {
            module: module.api_major,
            host: api_major,
        });
    }
    let l = layout(&module)?;
    let len = module.code.len();
    let mut depth: Vec<Option<usize>> = vec![None; len];
    let mut work = vec![(0usize, 0usize)];
    for (kind, entry) in l.handlers.iter().enumerate() {
        if let Some(t) = *entry {
            if !enters(&module, t, ARITY[kind]) {
                return Err(VerifyError::BadTarget { at: t });
            }
            work.push((t, 0));
        }
    }
    while let Some((at, d)) = work.pop() {
        let Some(&op) = module.code.get(at) else {
            return Err(VerifyError::FallsOff);
        };
        match depth[at] {
            Some(seen) if seen == d => continue,
            Some(_) => return Err(VerifyError::Depth { at }),
            None => depth[at] = Some(d),
        }
        let (pops, pushes) = effect(op, at, module.locals, &l)?;
        let after = d.checked_sub(pops).ok_or(VerifyError::Underflow { at })? + pushes;
        if op == Op::Return && d != 1 {
            return Err(VerifyError::ReturnDepth { at });
        }
        let (next, jump) = successors(op, at);
        let jump = match jump.map(usize::from) {
            Some(t) if t >= len => return Err(VerifyError::BadTarget { at }),
            Some(t) => Some(match op {
                Op::Invoke(_, args) if !enters(&module, t, args) => {
                    return Err(VerifyError::BadTarget { at });
                }
                Op::Invoke(..) => (t, 0),
                _ => (t, after),
            }),
            None => None,
        };
        let next = next.map(|n| (n, after));
        let order = if matches!(op, Op::Invoke(..)) {
            [jump, next]
        } else {
            [next, jump]
        };
        work.extend(order.into_iter().flatten());
    }
    capabilities(&module, &l)?;
    Ok(module)
}

/// Where control can go after the op at `at`: the next op, and a jump or call target.
fn successors(op: Op, at: usize) -> (Option<usize>, Option<u16>) {
    match op {
        Op::Return => (None, None),
        Op::Jump(t) => (None, Some(t)),
        Op::JumpIfZero(t) | Op::Invoke(t, _) => (Some(at + 1), Some(t)),
        _ => (Some(at + 1), None),
    }
}

/// The instructions reachable from an entry, following jumps and calls, in code order.
fn reachable(m: &Module, entry: usize) -> Vec<usize> {
    let mut seen = vec![false; m.code.len()];
    let mut work = vec![entry];
    while let Some(at) = work.pop() {
        let Some(&op) = m.code.get(at) else { continue };
        if std::mem::replace(&mut seen[at], true) {
            continue;
        }
        let (next, jump) = successors(op, at);
        work.extend(jump.map(usize::from).into_iter().chain(next));
    }
    (0..seen.len()).filter(|&at| seen[at]).collect()
}

fn capabilities(m: &Module, l: &Layout) -> Result<(), VerifyError> {
    let effect_at = |at: usize| match m.code[at] {
        Op::Call(id) => api_registry().get(id).map(|e| e.effect),
        _ => None,
    };
    if let (Some(entry), false) = (l.handlers[INPUT], l.random.is_empty()) {
        for at in reachable(m, entry) {
            if effect_at(at) == Some(Effect::Reward) {
                return Err(VerifyError::RandomReward { at });
            }
        }
    }
    if let Some(entry) = l.handlers[STEER] {
        for at in reachable(m, entry) {
            let writes = matches!(
                m.code[at],
                Op::StoreField(_) | Op::ListSet(_) | Op::ListPush(_)
            ) || matches!(effect_at(at), Some(Effect::Write | Effect::Reward));
            if writes {
                return Err(VerifyError::SteerWrites { at });
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bytecode::encode;

    fn check(code: Vec<Op>) -> Result<Module, VerifyError> {
        verify(
            &encode(&Module {
                api_major: 1,
                locals: 1,
                needs: vec![],
                code,
            }),
            1,
        )
    }

    #[test]
    fn accepts_balanced_code() {
        let code = vec![
            Op::Push(1),
            Op::Store(0),
            Op::Load(0),
            Op::JumpIfZero(6),
            Op::Call(1),
            Op::Return,
            Op::Push(2),
            Op::Push(3),
            Op::Call(2),
            Op::Jump(5),
        ];
        assert!(check(code).is_ok());
    }

    #[test]
    fn rejects_each_kind_of_bad_code() {
        assert_eq!(check(vec![Op::Pop]), Err(VerifyError::Underflow { at: 0 }));
        assert_eq!(
            check(vec![Op::Load(1)]),
            Err(VerifyError::BadLocal { at: 0 })
        );
        assert_eq!(
            check(vec![Op::Push(0), Op::Store(3)]),
            Err(VerifyError::BadLocal { at: 1 })
        );
        assert_eq!(
            check(vec![Op::Jump(9)]),
            Err(VerifyError::BadTarget { at: 0 })
        );
        assert_eq!(
            check(vec![Op::Call(99)]),
            Err(VerifyError::UnknownApi { at: 0 })
        );
        assert_eq!(check(vec![Op::Push(1)]), Err(VerifyError::FallsOff));
        assert_eq!(
            check(vec![Op::Return]),
            Err(VerifyError::ReturnDepth { at: 0 })
        );
        assert_eq!(
            check(vec![Op::Push(0), Op::Push(1), Op::JumpIfZero(0)]),
            Err(VerifyError::Depth { at: 0 })
        );
        let module = Module {
            api_major: 2,
            locals: 0,
            needs: vec![],
            code: vec![],
        };
        assert_eq!(
            verify(&encode(&module), 1),
            Err(VerifyError::ApiMajor { module: 2, host: 1 })
        );
        assert_eq!(
            verify(b"nope", 1),
            Err(VerifyError::Decode(DecodeError::BadMagic))
        );
    }
}
