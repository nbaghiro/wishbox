//! Schedules: rows of timed entries (rules.md 7).

use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    for schedule in recipe.section("schedules") {
        let at = [field("schedules"), keyed(schedule.id().unwrap_or(""))];
        let Some(rows) = schedule.get("rows").and_then(Value::as_array) else {
            found.add(&at, ValidationCode::MissingField);
            continue;
        };
        let mut last = 0.0;
        for row in rows {
            match row.get("at").and_then(Value::as_f64) {
                Some(t) if t >= last => last = t,
                _ => found.add(&at, ValidationCode::OutOfDomain),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::recipe::ValidationCode;
    use crate::testing::codes_with;

    #[test]
    fn checks_rows_in_time_order() {
        let ok = r#"[{"id":"s","rank":"a0","rows":[{"at":1},{"at":2}]}]"#;
        assert_eq!(codes_with("schedules", ok), []);
        let back = r#"[{"id":"s","rank":"a0","rows":[{"at":2},{"at":1}]}]"#;
        assert_eq!(codes_with("schedules", back), [ValidationCode::OutOfDomain]);
        let none = r#"[{"id":"s","rank":"a0"}]"#;
        assert_eq!(
            codes_with("schedules", none),
            [ValidationCode::MissingField]
        );
    }
}
