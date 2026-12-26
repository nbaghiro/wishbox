//! Recipes the inline tests share, read from the corpus.

use crate::recipe::{Recipe, ValidationCode, Value, parse_json, validate};

pub(crate) const SKELETON: &str = include_str!("../../../harness/corpus/recipes/skeleton.json");
pub(crate) const SKELETON_WIN: &str =
    include_str!("../../../harness/corpus/recipes/skeleton-win.json");

pub(crate) fn skeleton() -> Recipe {
    Recipe::from_json(SKELETON).unwrap()
}

pub(crate) fn skeleton_win() -> Recipe {
    Recipe::from_json(SKELETON_WIN).unwrap()
}

/// The skeleton with one top-level field replaced by `json`.
pub(crate) fn with_field(name: &str, json: &str) -> Recipe {
    let mut doc = skeleton().into_document();
    if let Value::Object(fields) = &mut doc {
        match fields.iter_mut().find(|(k, _)| k == name) {
            Some((_, v)) => *v = parse_json(json).unwrap(),
            None => fields.push((name.to_owned(), parse_json(json).unwrap())),
        }
    }
    Recipe::from_value(doc)
}

/// The validation codes of the skeleton with one field replaced.
pub(crate) fn codes_with(name: &str, json: &str) -> Vec<ValidationCode> {
    validate(&with_field(name, json))
        .err()
        .unwrap_or_default()
        .into_iter()
        .map(|e| e.code)
        .collect()
}
