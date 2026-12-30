//! Slots blocks: containers with a capacity per owner (slots-and-graphs.md 2).

use crate::recipe::{Findings, Range, Recipe, field, keyed};

/// A container's `capacity` (slots-and-graphs.md 2).
pub(crate) const CAPACITY: Range = Range {
    min: 1.0,
    max: 16.0,
    step: 1.0,
};

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    for block in recipe.section("slots") {
        let at = [field("slots"), keyed(block.id().unwrap_or(""))];
        let path = [at[0].clone(), at[1].clone(), field("capacity")];
        CAPACITY.check(block.get("capacity"), &path, true, found);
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
