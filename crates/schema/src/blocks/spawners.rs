//! Spawners: make instances of a template over time (things-and-players.md 4.3).

use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    let things = recipe.section("things");
    for spawner in recipe.section("spawners") {
        let at = [field("spawners"), keyed(spawner.id().unwrap_or(""))];
        match spawner.get("make") {
            None => found.add(&at, ValidationCode::MissingField),
            Some(make) => {
                let named = match make {
                    Value::Array(entries) => entries.iter().filter_map(|e| e.get("make")).collect(),
                    one => vec![one],
                };
                let dangling = named
                    .into_iter()
                    .filter_map(Value::as_str)
                    .any(|name| !things.iter().any(|t| t.id() == Some(name)));
                if dangling {
                    found.add(&at, ValidationCode::DanglingRef);
                }
            }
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
