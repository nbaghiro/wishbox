//! Module admission: a module joins a game only when it verifies and its probes stay within
//! the per-step fuel.

use crate::probes::{Probe, probe};
use script::{Module, RunError, VerifyError, verify};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdmitError {
    Verify(VerifyError),
    Probe(RunError),
}

/// Verifies and probes a module.
///
/// # Errors
///
/// Why the module isn't admitted.
pub fn admit(bytes: &[u8], api_major: u16) -> Result<(Module, Probe), AdmitError> {
    let module = verify(bytes, api_major).map_err(AdmitError::Verify)?;
    let p = probe(&module, 8).map_err(AdmitError::Probe)?;
    Ok((module, p))
}

#[cfg(test)]
mod tests {
    use super::*;
    use script::{Op, encode};

    #[test]
    fn admits_verified_modules_within_fuel() {
        let ok = Module {
            api_major: 1,
            locals: 0,
            needs: vec![],
            code: vec![Op::Push(1), Op::Return],
        };
        assert!(admit(&encode(&ok), 1).is_ok());
        assert!(matches!(admit(b"bad", 1), Err(AdmitError::Verify(_))));
        let spin = Module {
            code: vec![Op::Push(0), Op::JumpIfZero(0)],
            ..ok
        };
        assert!(matches!(
            admit(&encode(&spin), 1),
            Err(AdmitError::Verify(_))
        ));
        let spin = Module {
            code: vec![Op::Jump(0)],
            ..spin
        };
        assert!(matches!(
            admit(&encode(&spin), 1),
            Err(AdmitError::Verify(_) | AdmitError::Probe(_))
        ));
    }
}
