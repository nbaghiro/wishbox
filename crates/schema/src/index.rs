//! The recipe index: every id by kind, with its compiled index in rank order.

use crate::recipe::{Recipe, ranked};
use crate::refs::RefKind;
use std::collections::BTreeMap;

const KINDS: [RefKind; 12] = [
    RefKind::Space,
    RefKind::Thing,
    RefKind::Stat,
    RefKind::Rule,
    RefKind::States,
    RefKind::Schedule,
    RefKind::Spawner,
    RefKind::Slots,
    RefKind::Graph,
    RefKind::Control,
    RefKind::Text,
    RefKind::Module,
];

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RecipeIndex {
    entries: BTreeMap<(RefKind, String), u16>,
    anchors: BTreeMap<String, u8>,
}

impl RecipeIndex {
    #[must_use]
    pub fn build(recipe: &Recipe) -> RecipeIndex {
        let mut index = RecipeIndex::default();
        for kind in KINDS {
            let Some(section) = kind.section() else {
                continue;
            };
            for (n, item) in ranked(recipe.section(section)).iter().enumerate() {
                if let (Some(id), Ok(n)) = (item.id(), u16::try_from(n)) {
                    index.entries.entry((kind, id.to_owned())).or_insert(n);
                }
            }
        }
        for (n, space) in recipe.section("spaces").iter().enumerate() {
            let anchors = space
                .get("resolved")
                .and_then(|r| r.get("anchors"))
                .and_then(crate::recipe::Value::as_array)
                .unwrap_or(&[]);
            for anchor in anchors {
                if let (Some(id), Ok(n)) = (anchor.id(), u8::try_from(n)) {
                    index.anchors.entry(id.to_owned()).or_insert(n);
                }
            }
        }
        index
    }

    /// The compiled index of an id of a kind.
    #[must_use]
    pub fn get(&self, kind: RefKind, id: &str) -> Option<u16> {
        self.entries.get(&(kind, id.to_owned())).copied()
    }

    /// The space index that declares an anchor.
    #[must_use]
    pub fn anchor_space(&self, id: &str) -> Option<u8> {
        self.anchors.get(id).copied()
    }

    /// How many ids of a kind the recipe has.
    #[must_use]
    pub fn count(&self, kind: RefKind) -> usize {
        self.entries.keys().filter(|(k, _)| *k == kind).count()
    }
}

/// The index of a recipe.
#[must_use]
pub fn index(recipe: &Recipe) -> RecipeIndex {
    RecipeIndex::build(recipe)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::skeleton;

    #[test]
    fn indexes_ids_by_kind_in_rank_order() {
        let index = index(&skeleton());
        assert_eq!(index.get(RefKind::Stat, "time"), Some(0));
        assert_eq!(index.get(RefKind::Rule, "out-of-time"), Some(0));
        assert_eq!(index.get(RefKind::Stat, "box"), None);
        assert_eq!(index.anchor_space("seat-starts"), Some(0));
        assert_eq!(index.count(RefKind::Thing), 1);
    }
}
