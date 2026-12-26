//! Behaviours: the atoms that set a thing's desired velocity (rules.md 6), listed on a template.

use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

/// The behaviour kinds a template may list.
pub const KINDS: [&str; 4] = ["wander", "chase", "flee", "patrol"];

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    for thing in recipe.section("things") {
        let Some(list) = thing.get("behaviours") else {
            continue;
        };
        let at = [
            field("things"),
            keyed(thing.id().unwrap_or("")),
            field("behaviours"),
        ];
        let Some(items) = list.as_array() else {
            found.add(&at, ValidationCode::WrongType);
            continue;
        };
        for item in items {
            if !item
                .get("kind")
                .and_then(Value::as_str)
                .is_some_and(|k| KINDS.contains(&k))
            {
                found.add(&at, ValidationCode::OutOfDomain);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::validate;
    use crate::testing::SKELETON;

    fn codes(behaviours: &str) -> Vec<ValidationCode> {
        let text = SKELETON.replace(
            r#""tags": ["box"],"#,
            &format!(r#""behaviours": {behaviours},"#),
        );
        validate(&Recipe::from_json(&text).unwrap())
            .err()
            .unwrap_or_default()
            .into_iter()
            .map(|e| e.code)
            .collect()
    }

    #[test]
    fn checks_behaviour_kinds() {
        assert_eq!(codes(r#"[{"kind":"wander"}]"#), []);
        assert_eq!(
            codes(r#"[{"kind":"teleport"}]"#),
            [ValidationCode::OutOfDomain]
        );
        assert_eq!(codes("3"), [ValidationCode::WrongType]);
    }
}
