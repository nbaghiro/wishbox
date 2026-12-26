//! The interpreter: runs a verified module's code with exact fuel, one unit per instruction
//! plus each API call's cost, so the same module and inputs always spend the same fuel.

use crate::api::api_registry;
use crate::bytecode::{Module, Op};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunError {
    OutOfFuel { used: u32 },
    Malformed { at: usize },
}

/// Runs the module and returns its value and the fuel it spent.
///
/// # Errors
///
/// `OutOfFuel` when the run would spend more than `fuel`; `Malformed` for code the verifier
/// would refuse.
pub fn run(m: &Module, fuel: u32, step: u32) -> Result<(i64, u32), RunError> {
    let mut stack: Vec<i64> = Vec::new();
    let mut locals = vec![0i64; usize::from(m.locals)];
    let mut used = 0u32;
    let mut at = 0usize;
    loop {
        let op = *m.code.get(at).ok_or(RunError::Malformed { at })?;
        let cost = match op {
            Op::Call(id) => 1 + api_registry().get(id).map_or(0, |e| e.cost),
            _ => 1,
        };
        used += cost;
        if used > fuel {
            return Err(RunError::OutOfFuel { used: fuel });
        }
        let bad = RunError::Malformed { at };
        let mut pop = || stack.pop().ok_or(bad);
        at += 1;
        match op {
            Op::Push(v) => stack.push(i64::from(v)),
            Op::Pop => {
                pop()?;
            }
            Op::Add | Op::Sub | Op::Mul | Op::Lt | Op::Eq => {
                let b = pop()?;
                let a = pop()?;
                stack.push(match op {
                    Op::Add => a.wrapping_add(b),
                    Op::Sub => a.wrapping_sub(b),
                    Op::Mul => a.wrapping_mul(b),
                    Op::Lt => i64::from(a < b),
                    _ => i64::from(a == b),
                });
            }
            Op::Load(i) => stack.push(*locals.get(usize::from(i)).ok_or(bad)?),
            Op::Store(i) => {
                let v = pop()?;
                *locals.get_mut(usize::from(i)).ok_or(bad)? = v;
            }
            Op::Jump(t) => at = usize::from(t),
            Op::JumpIfZero(t) => {
                if pop()? == 0 {
                    at = usize::from(t);
                }
            }
            Op::Call(id) => {
                let v = match id {
                    1 => i64::from(step),
                    2 | 3 => {
                        let b = pop()?;
                        let a = pop()?;
                        if (id == 2) == (a < b) { a } else { b }
                    }
                    _ => return Err(bad),
                };
                stack.push(v);
            }
            Op::Return => return pop().map(|v| (v, used)),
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
