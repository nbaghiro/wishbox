//! The verifier: a module loads only when every path through its code keeps one stack depth
//! per instruction, never underflows, ends in `Return` with one value, and names only locals,
//! jump targets and API functions that exist.

use crate::api::api_registry;
use crate::bytecode::{DecodeError, Module, Op, decode};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VerifyError {
    Decode(DecodeError),
    ApiMajor { module: u16, host: u16 },
    BadLocal { at: usize },
    BadTarget { at: usize },
    UnknownApi { at: usize },
    Underflow { at: usize },
    Depth { at: usize },
    FallsOff,
    ReturnDepth { at: usize },
}

/// The depth change and stack need of one op, or its error.
fn effect(op: Op, at: usize, locals: u8) -> Result<(usize, usize), VerifyError> {
    let local = |i: u8| {
        if i < locals {
            Ok(())
        } else {
            Err(VerifyError::BadLocal { at })
        }
    };
    Ok(match op {
        Op::Push(_) => (0, 1),
        Op::Load(i) => {
            local(i)?;
            (0, 1)
        }
        Op::Pop | Op::JumpIfZero(_) => (1, 0),
        Op::Store(i) => {
            local(i)?;
            (1, 0)
        }
        Op::Add | Op::Sub | Op::Mul | Op::Lt | Op::Eq => (2, 1),
        Op::Call(id) => {
            let entry = api_registry()
                .get(id)
                .ok_or(VerifyError::UnknownApi { at })?;
            (usize::from(entry.args), 1)
        }
        Op::Jump(_) | Op::Return => (0, 0),
    })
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
    let len = module.code.len();
    let mut depth: Vec<Option<usize>> = vec![None; len];
    let mut work = vec![(0usize, 0usize)];
    while let Some((at, d)) = work.pop() {
        let Some(&op) = module.code.get(at) else {
            return Err(VerifyError::FallsOff);
        };
        match depth[at] {
            Some(seen) if seen == d => continue,
            Some(_) => return Err(VerifyError::Depth { at }),
            None => depth[at] = Some(d),
        }
        let (pops, pushes) = effect(op, at, module.locals)?;
        let after = d.checked_sub(pops).ok_or(VerifyError::Underflow { at })? + pushes;
        let target = |t: u16| {
            let t = usize::from(t);
            if t < len {
                Ok(t)
            } else {
                Err(VerifyError::BadTarget { at })
            }
        };
        match op {
            Op::Return => {
                if d != 1 {
                    return Err(VerifyError::ReturnDepth { at });
                }
            }
            Op::Jump(t) => work.push((target(t)?, after)),
            Op::JumpIfZero(t) => {
                work.push((at + 1, after));
                work.push((target(t)?, after));
            }
            _ => work.push((at + 1, after)),
        }
    }
    Ok(module)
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
