//! Needs: the recipe names a module reads or writes, bound to indices at load.

/// What a need names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NeedKind {
    Stat = 1,
    Slot = 2,
    State = 3,
    Event = 4,
}

impl NeedKind {
    #[must_use]
    pub fn from_u8(v: u8) -> Option<NeedKind> {
        match v {
            1 => Some(NeedKind::Stat),
            2 => Some(NeedKind::Slot),
            3 => Some(NeedKind::State),
            4 => Some(NeedKind::Event),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Need {
    pub kind: NeedKind,
    pub name: String,
}

/// Each need's index in the recipe's block of its kind, in the module's need order.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct BoundNeeds {
    pub indices: Vec<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NeedsError {
    Unbound { kind: NeedKind, name: String },
}

/// Binds needs against the recipe's names of each kind.
///
/// # Errors
///
/// `Unbound` for the first need the recipe has no name for.
pub fn bind(
    needs: &[Need],
    names: impl Fn(NeedKind) -> Vec<String>,
) -> Result<BoundNeeds, NeedsError> {
    let mut indices = Vec::with_capacity(needs.len());
    for need in needs {
        let found = names(need.kind).iter().position(|n| *n == need.name);
        let index =
            found
                .and_then(|i| u16::try_from(i).ok())
                .ok_or_else(|| NeedsError::Unbound {
                    kind: need.kind,
                    name: need.name.clone(),
                })?;
        indices.push(index);
    }
    Ok(BoundNeeds { indices })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binds_needs_by_name() {
        let names = |kind: NeedKind| match kind {
            NeedKind::Stat => vec!["time".to_owned(), "score".to_owned()],
            NeedKind::Slot | NeedKind::State | NeedKind::Event => vec![],
        };
        let need = |kind, name: &str| Need {
            kind,
            name: name.to_owned(),
        };
        assert_eq!(
            bind(&[need(NeedKind::Stat, "score")], names),
            Ok(BoundNeeds { indices: vec![1] })
        );
        assert_eq!(
            bind(&[need(NeedKind::Event, "score")], names),
            Err(NeedsError::Unbound {
                kind: NeedKind::Event,
                name: "score".to_owned()
            })
        );
        for v in 1..=4 {
            assert_eq!(NeedKind::from_u8(v).map(|k| k as u8), Some(v));
        }
        assert_eq!(NeedKind::from_u8(0), None);
    }
}
