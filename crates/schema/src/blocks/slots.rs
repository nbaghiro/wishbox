//! Slots blocks: containers with a capacity per owner (slots-and-graphs.md 2).

use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

/// The largest capacity one container may have.
pub const CAPACITY_MAX: u16 = 64;

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    for block in recipe.section("slots") {
        let at = [field("slots"), keyed(block.id().unwrap_or(""))];
        let capacity = block
            .get("capacity")
            .and_then(Value::as_f64)
            .and_then(crate::units::whole);
        if !capacity.is_some_and(|c| (1..=CAPACITY_MAX).contains(&c)) {
            found.add(&at, ValidationCode::OutOfDomain);
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::recipe::ValidationCode;
    use crate::testing::codes_with;

    #[test]
    fn checks_capacities() {
        assert_eq!(
            codes_with("slots", r#"[{"id":"bag","rank":"a0","capacity":4}]"#),
            []
        );
        for bad in ["0", "65", "1.5", "\"4\""] {
            let block = format!(r#"[{{"id":"bag","rank":"a0","capacity":{bad}}}]"#);
            assert_eq!(
                codes_with("slots", &block),
                [ValidationCode::OutOfDomain],
                "{bad}"
            );
        }
    }
}
