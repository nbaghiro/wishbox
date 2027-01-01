//! Spawners: make instances of a template over time (things-and-players.md 4.3).

use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    let things = recipe.section("things");
    for spawner in recipe.section("spawners") {
        let at = [field("spawners"), keyed(spawner.id().unwrap_or(""))];
        match spawner.get("make") {
            None => found.add(&at, ValidationCode::MissingField),
            Some(Value::String(thing)) if !things.iter().any(|t| t.id() == Some(thing)) => {
                found.add(&at, ValidationCode::DanglingRef);
            }
            Some(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::recipe::ValidationCode;
    use crate::testing::codes_with;

    #[test]
    fn checks_the_spawned_thing() {
        assert_eq!(
            codes_with("spawners", r#"[{"id":"s","rank":"a0","make":"box"}]"#),
            []
        );
        assert_eq!(
            codes_with("spawners", r#"[{"id":"s","rank":"a0","make":"cat"}]"#),
            [ValidationCode::DanglingRef]
        );
        assert_eq!(
            codes_with("spawners", r#"[{"id":"s","rank":"a0"}]"#),
            [ValidationCode::MissingField]
        );
    }
}
