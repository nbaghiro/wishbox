//! Thing templates: body, start, count and look (things-and-players.md 2 and 3).

use crate::atoms::{ModeId, ShapeKind};
use crate::index::RecipeIndex;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};
use crate::registry::{RegistryKind, registry};

/// The most instances one template may declare with a fixed count.
pub const COUNT_MAX: f64 = 2000.0;

/// How many instances a template starts with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Count {
    PerSeat,
    Fixed(u16),
}

/// Reads a template's `count`: `"per-seat"` or a whole number from 1 to [`COUNT_MAX`], with 1
/// when it's absent.
#[must_use]
pub fn count(thing: &Value) -> Option<Count> {
    match thing.get("count") {
        None => Some(Count::Fixed(1)),
        Some(Value::String(s)) if s == "per-seat" => Some(Count::PerSeat),
        Some(Value::Number(n)) if (1.0..=COUNT_MAX).contains(n) => {
            crate::units::whole(*n).map(Count::Fixed)
        }
        Some(_) => None,
    }
}

pub(crate) fn validate(recipe: &Recipe, index: &RecipeIndex, found: &mut Findings) {
    for thing in recipe.section("things") {
        let id = thing.id().unwrap_or("");
        let at = [field("things"), keyed(id)];
        let path = |name: &str| [at[0].clone(), at[1].clone(), field(name)];
        if count(thing).is_none() {
            found.add(&path("count"), ValidationCode::OutOfDomain);
        }
        match thing
            .get("start")
            .and_then(|s| s.get("anchor"))
            .and_then(Value::as_str)
        {
            Some(anchor) if index.anchor_space(anchor).is_none() => {
                found.add(&path("start"), ValidationCode::DanglingRef);
            }
            Some(_) => {}
            None => found.add(&path("start"), ValidationCode::MissingField),
        }
        match thing.get("body") {
            Some(body) => validate_body(body, &path("body"), found),
            None => found.add(&path("body"), ValidationCode::MissingField),
        }
        if let Some(shape) = thing.get("look").and_then(|l| l.get("shape"))
            && shape.as_str().and_then(ShapeKind::from_name).is_none()
        {
            found.add(&path("look"), ValidationCode::OutOfDomain);
        }
    }
}

fn validate_body(body: &Value, at: &[crate::ops::Segment], found: &mut Findings) {
    let Some(mode) = body.get("mode").and_then(Value::as_str) else {
        found.add(at, ValidationCode::MissingField);
        return;
    };
    match registry().get(RegistryKind::Mode, mode) {
        None => found.add(at, ValidationCode::OutOfDomain),
        Some(entry) if !entry.ready => found.add(at, ValidationCode::NotReadyYet),
        Some(_) => {}
    }
    if ModeId::from_name(mode).is_some() {
        for name in ["r", "speed"] {
            match body.get(name) {
                None => {}
                Some(Value::Number(n)) if *n >= 0.0 && crate::units::in_level(*n) => {}
                Some(_) => found.add(at, ValidationCode::OutOfDomain),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::{parse_json, validate};
    use crate::testing::skeleton;

    fn with_thing(thing: &str) -> Recipe {
        let mut doc = skeleton().into_document();
        if let Value::Object(fields) = &mut doc {
            for (k, v) in fields.iter_mut() {
                if k == "things" {
                    *v = Value::Array(vec![parse_json(thing).unwrap()]);
                }
            }
        }
        Recipe::from_value(doc)
    }

    fn codes(recipe: &Recipe) -> Vec<ValidationCode> {
        validate(recipe)
            .err()
            .unwrap_or_default()
            .into_iter()
            .map(|e| e.code)
            .collect()
    }

    #[test]
    fn reads_counts() {
        assert_eq!(count(&parse_json("{}").unwrap()), Some(Count::Fixed(1)));
        assert_eq!(
            count(&parse_json(r#"{"count":3}"#).unwrap()),
            Some(Count::Fixed(3))
        );
        assert_eq!(
            count(&parse_json(r#"{"count":"per-seat"}"#).unwrap()),
            Some(Count::PerSeat)
        );
        for bad in [r#"{"count":0}"#, r#"{"count":1.5}"#, r#"{"count":"many"}"#] {
            assert_eq!(count(&parse_json(bad).unwrap()), None, "{bad}");
        }
    }

    #[test]
    fn accepts_the_skeleton_thing() {
        assert!(validate(&skeleton()).is_ok());
    }

    #[test]
    fn rejects_bad_bodies_starts_and_looks() {
        let base = r#"{"id":"box","rank":"a0","start":{"anchor":"seat-starts"},"#;
        for (rest, code) in [
            (r#""body":{"mode":"warp"}}"#, ValidationCode::OutOfDomain),
            (
                r#""body":{"mode":"rapier2d"}}"#,
                ValidationCode::NotReadyYet,
            ),
            (
                r#""body":{"mode":"free2d","r":-1}}"#,
                ValidationCode::OutOfDomain,
            ),
            (r#""body":{"r":1}}"#, ValidationCode::MissingField),
            (
                r#""body":{"mode":"free2d"},"look":{"shape":"star"}}"#,
                ValidationCode::OutOfDomain,
            ),
            (
                r#""body":{"mode":"free2d"},"count":0}"#,
                ValidationCode::OutOfDomain,
            ),
        ] {
            let recipe = with_thing(&format!("{base}{rest}"));
            assert!(codes(&recipe).contains(&code), "{rest}");
        }
        let nobody = with_thing(r#"{"id":"box","rank":"a0","start":{"anchor":"seat-starts"}}"#);
        assert!(codes(&nobody).contains(&ValidationCode::MissingField));
        let lost =
            with_thing(r#"{"id":"box","rank":"a0","start":{"anchor":"x"},"body":{"mode":"none"}}"#);
        assert!(codes(&lost).contains(&ValidationCode::DanglingRef));
        let nostart = with_thing(r#"{"id":"box","rank":"a0","body":{"mode":"none"}}"#);
        assert!(codes(&nostart).contains(&ValidationCode::MissingField));
    }
}
