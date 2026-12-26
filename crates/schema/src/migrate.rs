//! The migration chain: each stored format moves one step at a time to the current one (SCH-5).

use crate::recipe::{Recipe, Value};

/// The format this build writes.
pub const CURRENT: &str = "wishbox/1";

/// One step of the chain: the format it reads and how it rewrites the document.
type Step = (&'static str, fn(Value) -> Value);

/// Every step, oldest first. `wishbox/1` is the first format, so the chain is empty.
const STEPS: [Step; 0] = [];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MigrateError {
    NoFormat,
    UnknownFormat { format: String },
}

/// Migrates a stored document to the current format.
///
/// # Errors
///
/// [`MigrateError`] when the document names no format or one no step reads.
pub fn migrate(doc: Value) -> Result<Recipe, MigrateError> {
    let mut doc = doc;
    loop {
        let format = doc
            .get("format")
            .and_then(Value::as_str)
            .ok_or(MigrateError::NoFormat)?
            .to_owned();
        if format == CURRENT {
            return Ok(Recipe::from_value(doc));
        }
        let (_, step) = STEPS
            .iter()
            .find(|(from, _)| *from == format)
            .ok_or(MigrateError::UnknownFormat { format })?;
        doc = step(doc);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::parse_json;
    use crate::testing::skeleton;

    #[test]
    fn keeps_the_current_format_and_refuses_others() {
        let base = skeleton();
        assert_eq!(migrate(base.document().clone()), Ok(base));
        assert_eq!(
            migrate(parse_json(r#"{"format":"wishbox/0"}"#).unwrap()),
            Err(MigrateError::UnknownFormat {
                format: "wishbox/0".to_owned()
            })
        );
        assert_eq!(
            migrate(parse_json("{}").unwrap()),
            Err(MigrateError::NoFormat)
        );
    }
}
