//! World packs at load (world-packs.md): a pack's static layers belong to the recipe's spaces.
//! This build loads recipes with no pack, so each space is its recipe form.

use crate::spaces::Space;
use schema::{BinarySpace, PackSim};

/// The spaces a game runs on, or `None` when the pack names a space the recipe lacks.
pub(crate) fn spaces(recipe: &[BinarySpace], pack: Option<&PackSim>) -> Option<Vec<Space>> {
    if let Some(p) = pack
        && p.spaces
            .iter()
            .any(|s| usize::from(s.space) >= recipe.len())
    {
        return None;
    }
    Some(recipe.iter().map(Space::compile).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use schema::{PackSpace, SpaceKind};

    #[test]
    fn checks_pack_spaces_against_the_recipe() {
        let recipe = [BinarySpace {
            kind: SpaceKind::Lanes,
            anchors: vec![],
        }];
        assert_eq!(spaces(&recipe, None).unwrap()[0].kind, SpaceKind::Lanes);
        let pack = |space| PackSim {
            spaces: vec![PackSpace { space, elements: 0 }],
        };
        assert!(spaces(&recipe, Some(&pack(0))).is_some());
        assert!(spaces(&recipe, Some(&pack(1))).is_none());
    }
}
