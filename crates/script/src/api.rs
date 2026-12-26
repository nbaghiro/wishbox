//! The API registry: every host function a module may call, with its argument count and the
//! fuel it costs. A module built for another API major doesn't load.

/// One host function.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ApiEntry {
    pub id: u16,
    pub name: &'static str,
    pub args: u8,
    pub cost: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Registry {
    pub major: u16,
    pub entries: &'static [ApiEntry],
}

impl Registry {
    #[must_use]
    pub fn get(&self, id: u16) -> Option<&ApiEntry> {
        self.entries.iter().find(|e| e.id == id)
    }
}

const ENTRIES: [ApiEntry; 3] = [
    ApiEntry {
        id: 1,
        name: "step",
        args: 0,
        cost: 1,
    },
    ApiEntry {
        id: 2,
        name: "min",
        args: 2,
        cost: 1,
    },
    ApiEntry {
        id: 3,
        name: "max",
        args: 2,
        cost: 1,
    },
];

static REGISTRY: Registry = Registry {
    major: 1,
    entries: &ENTRIES,
};

#[must_use]
pub fn api_registry() -> &'static Registry {
    &REGISTRY
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_entries_by_id() {
        let r = api_registry();
        assert_eq!(r.major, 1);
        assert_eq!(r.get(2).map(|e| e.name), Some("min"));
        assert_eq!(r.get(9), None);
    }
}
