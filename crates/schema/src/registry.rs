//! The vocabulary registry: every atom a recipe may name, and whether this build runs it.

use crate::atoms::{ActKind, EventKind, ModeId, Scheme};

/// The registry kinds, numbered as `NotReadyYet`'s detail word names them (abi-v1.md 5.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum RegistryKind {
    Mode = 1,
    Event = 2,
    Action = 3,
    Scheme = 4,
}

/// One registered atom.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Entry {
    pub kind: RegistryKind,
    pub id: &'static str,
    pub number: u8,
    /// Whether this engine build runs it; the rest load as "not ready yet".
    pub ready: bool,
}

#[derive(Debug)]
pub struct Registry {
    entries: Vec<Entry>,
}

impl Registry {
    fn build() -> Registry {
        let mut entries = Vec::new();
        for mode in ModeId::ALL {
            entries.push(Entry {
                kind: RegistryKind::Mode,
                id: mode.name(),
                number: *mode as u8,
                ready: *mode <= ModeId::Char3d,
            });
        }
        for event in EventKind::ALL {
            entries.push(Entry {
                kind: RegistryKind::Event,
                id: event.name(),
                number: *event as u8,
                ready: matches!(event, EventKind::StatZero | EventKind::StatChanged),
            });
        }
        for act in ActKind::ALL {
            entries.push(Entry {
                kind: RegistryKind::Action,
                id: act.name(),
                number: *act as u8,
                ready: matches!(act, ActKind::Win | ActKind::Lose),
            });
        }
        for scheme in Scheme::ALL {
            entries.push(Entry {
                kind: RegistryKind::Scheme,
                id: scheme.name(),
                number: *scheme as u8,
                ready: *scheme == Scheme::Character,
            });
        }
        Registry { entries }
    }

    /// The entry of a kind with an id.
    #[must_use]
    pub fn get(&self, kind: RegistryKind, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.kind == kind && e.id == id)
    }

    #[must_use]
    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }
}

/// The registry of this build.
#[must_use]
pub fn registry() -> &'static Registry {
    static REGISTRY: std::sync::OnceLock<Registry> = std::sync::OnceLock::new();
    REGISTRY.get_or_init(Registry::build)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registers_every_atom_with_the_ready_ones_marked() {
        let r = registry();
        assert!(r.get(RegistryKind::Mode, "free2d").unwrap().ready);
        assert!(!r.get(RegistryKind::Mode, "rapier3d").unwrap().ready);
        assert_eq!(r.get(RegistryKind::Mode, "rapier3d").unwrap().number, 12);
        assert!(r.get(RegistryKind::Event, "stat-zero").unwrap().ready);
        assert!(!r.get(RegistryKind::Event, "touch").unwrap().ready);
        assert!(r.get(RegistryKind::Action, "lose").unwrap().ready);
        assert!(r.get(RegistryKind::Scheme, "character").unwrap().ready);
        assert!(r.get(RegistryKind::Scheme, "nope").is_none());
        assert_eq!(
            r.entries().len(),
            ModeId::ALL.len() + EventKind::ALL.len() + ActKind::ALL.len() + Scheme::ALL.len()
        );
    }
}
