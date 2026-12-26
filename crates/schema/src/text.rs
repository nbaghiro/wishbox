//! The visible-text collector: every string a player can see, by text id (SCH-8).

use crate::index::RecipeIndex;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field};
use crate::refs::RefKind;

/// A string a player can see, with the id that names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VisibleText {
    pub id: String,
    pub text: String,
}

/// Every visible string of a recipe, in stored order.
#[must_use]
pub fn visible_text(recipe: &Recipe) -> Vec<VisibleText> {
    recipe
        .section("text")
        .iter()
        .filter_map(|t| {
            Some(VisibleText {
                id: t.id()?.to_owned(),
                text: t.get("text")?.as_str()?.to_owned(),
            })
        })
        .collect()
}

/// Every text id a recipe names outside the text table resolves to an entry.
pub(crate) fn check_refs(recipe: &Recipe, index: &RecipeIndex, found: &mut Findings) {
    let title = recipe.document().get("meta").and_then(|m| m.get("title"));
    match title.and_then(Value::as_str) {
        Some(id) if index.get(RefKind::Text, id).is_none() => {
            found.add(
                &[field("meta"), field("title")],
                ValidationCode::DanglingRef,
            );
        }
        Some(_) => {}
        None => found.add(
            &[field("meta"), field("title")],
            ValidationCode::MissingField,
        ),
    }
    for entry in recipe.section("text") {
        if entry.get("text").and_then(Value::as_str).is_none() {
            found.add(&[field("text")], ValidationCode::WrongType);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{codes_with, skeleton};

    #[test]
    fn collects_visible_text() {
        assert_eq!(
            visible_text(&skeleton()),
            [VisibleText {
                id: "title".to_owned(),
                text: "Skeleton".to_owned()
            }]
        );
    }

    #[test]
    fn checks_text_refs() {
        assert_eq!(
            codes_with("meta", r#"{"title":"nope"}"#),
            [ValidationCode::DanglingRef]
        );
        assert_eq!(codes_with("meta", "{}"), [ValidationCode::MissingField]);
        assert_eq!(
            codes_with("text", r#"[{"id":"title","text":1}]"#),
            [ValidationCode::WrongType]
        );
    }
}
