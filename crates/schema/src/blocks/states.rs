//! States blocks: a machine per owner with named states and transitions (rules.md 5).

use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    for block in recipe.section("states") {
        let at = [field("states"), keyed(block.id().unwrap_or(""))];
        let states = block.get("states").and_then(Value::as_array).unwrap_or(&[]);
        if states.is_empty() {
            found.add(&at, ValidationCode::MissingField);
            continue;
        }
        let initial = block.get("initial").and_then(Value::as_str);
        if initial.is_none_or(|i| !states.iter().any(|s| s.id() == Some(i))) {
            found.add(&at, ValidationCode::DanglingRef);
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::recipe::ValidationCode;
    use crate::testing::codes_with;

    #[test]
    fn checks_states_and_the_initial_state() {
        let ok = r#"[{"id":"m","rank":"a0","states":[{"id":"idle"}],"initial":"idle"}]"#;
        assert_eq!(codes_with("states", ok), []);
        let empty = r#"[{"id":"m","rank":"a0","states":[]}]"#;
        assert_eq!(codes_with("states", empty), [ValidationCode::MissingField]);
        let lost = r#"[{"id":"m","rank":"a0","states":[{"id":"idle"}],"initial":"run"}]"#;
        assert_eq!(codes_with("states", lost), [ValidationCode::DanglingRef]);
    }
}
