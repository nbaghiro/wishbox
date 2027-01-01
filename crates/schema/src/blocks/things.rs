//! Thing templates: body, start, count and look (things-and-players.md 2 and 3).

use crate::atoms::{ModeId, ShapeKind};
use crate::index::RecipeIndex;
use crate::ops::Segment;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed, order};
use crate::refs::RefKind;
use crate::registry::{RegistryKind, registry};

/// The most instances one template may declare with a fixed count.
pub const COUNT_MAX: f64 = 2000.0;

/// How many instances a template starts with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Count {
    PerSeat,
    Fixed(u16),
}

/// Reads a `count` written as `"per-seat"`, `"one"` or a whole number from 1 to [`COUNT_MAX`],
/// with 1 when it's absent. A stored template's `count` is read through `starting`, which
/// defaults to `"many"` and refuses a number before it reads the rest here.
#[must_use]
pub fn count(thing: &Value) -> Option<Count> {
    match thing.get("count") {
        None => Some(Count::Fixed(1)),
        Some(Value::String(s)) if s == "per-seat" => Some(Count::PerSeat),
        Some(Value::String(s)) if s == "one" => Some(Count::Fixed(1)),
        Some(Value::Number(n)) if (1.0..=COUNT_MAX).contains(n) => {
            crate::units::whole(*n).map(Count::Fixed)
        }
        Some(_) => None,
    }
}

/// The tags the recipe's templates declare, which `Ref<"tag">` fields may name.
pub(crate) fn declared_tags(recipe: &Recipe) -> Vec<&str> {
    let mut written = Vec::new();
    for thing in recipe.section("things") {
        for tag in thing.get("tags").and_then(Value::as_array).unwrap_or(&[]) {
            if let Some(tag) = tag.as_str() {
                written.push(tag);
            }
        }
    }
    let mut tags: Vec<&str> = Vec::with_capacity(written.len());
    for at in order(written.len(), &|a, b| written[a] > written[b]) {
        if tags.last() != Some(&written[at]) {
            tags.push(written[at]);
        }
    }
    tags
}

/// Whether a value set holds unique scalars (things-and-players.md 7.1).
pub(crate) fn is_value_set(value: &Value) -> bool {
    let Some(items) = value.as_array() else {
        return false;
    };
    let mut seen: Vec<String> = Vec::new();
    for item in items {
        if matches!(item, Value::Array(_) | Value::Object(_)) {
            return false;
        }
        let text = crate::hash::canonical_json(item);
        if seen.contains(&text) {
            return false;
        }
        seen.push(text);
    }
    true
}

/// The instances a stored template starts with (things-and-players.md 2.1): none for `"many"`,
/// the default, one for `"one"` and one per joined seat for `"per-seat"`; anything else is out
/// of the domain. Validation and the binary encoder both read the count through this.
pub(crate) fn starting(thing: &Value) -> Option<Count> {
    match thing.get("count").map(Value::as_str) {
        None | Some(Some("many")) => Some(Count::Fixed(0)),
        Some(Some(_)) => count(thing),
        Some(None) => None,
    }
}

/// `"one"` and `"per-seat"` templates place instances at load, so they need a `start`.
fn check_count(thing: &Value, path: &dyn Fn(&str) -> [Segment; 3], found: &mut Findings) {
    match starting(thing) {
        None => found.add(&path("count"), ValidationCode::OutOfDomain),
        Some(Count::Fixed(0)) => {}
        Some(_) => {
            if thing.get("start").is_none() {
                found.add(&path("start"), ValidationCode::MissingField);
            }
        }
    }
}

/// `Thing.slots` is a keyed list of capacity overrides, at most one per Slots block
/// (slots-and-graphs.md 2.1).
fn check_slots(thing: &Value, index: &RecipeIndex, at: &[Segment; 3], found: &mut Findings) {
    let Some(list) = thing.get("slots") else {
        return;
    };
    let Some(list) = list.as_array() else {
        found.add(at, ValidationCode::WrongType);
        return;
    };
    let mut seen = Vec::new();
    for entry in list {
        let Some(block) = entry.get("slots").and_then(Value::as_str) else {
            found.add(at, ValidationCode::WrongType);
            continue;
        };
        if index.get(RefKind::Slots, block).is_none() {
            found.add(at, ValidationCode::DanglingRef);
        }
        if seen.contains(&block) {
            found.add(at, ValidationCode::DuplicateId);
        }
        seen.push(block);
        let mut path = at.to_vec();
        path.extend([keyed(entry.id().unwrap_or(block)), field("capacity")]);
        crate::blocks::slots::CAPACITY.check(entry.get("capacity"), &path, false, found);
    }
}

pub(crate) fn validate(recipe: &Recipe, index: &RecipeIndex, found: &mut Findings) {
    for thing in recipe.section("things") {
        let id = thing.id().unwrap_or("");
        let at = [field("things"), keyed(id)];
        let path = |name: &str| [at[0].clone(), at[1].clone(), field(name)];
        check_count(thing, &path, found);
        if thing.get("tags").is_some_and(|t| !is_value_set(t)) {
            found.add(&path("tags"), ValidationCode::OutOfDomain);
        }
        if thing.get("seats").is_some_and(|s| !is_value_set(s)) {
            found.add(&path("seats"), ValidationCode::OutOfDomain);
        }
        check_slots(thing, index, &path("slots"), found);
        if let Some(anchor) = thing.get("start").and_then(|s| s.get("anchor"))
            && anchor
                .as_str()
                .is_none_or(|a| index.anchor_space(a).is_none())
        {
            found.add(&path("start"), ValidationCode::DanglingRef);
        }
        match thing.get("body") {
            Some(body) => validate_body(body, &path("body"), found),
            None => found.add(&path("body"), ValidationCode::MissingField),
        }
        match thing.get("look").map(|l| l.get("shape")) {
            None => found.add(&path("look"), ValidationCode::MissingField),
            Some(Some(shape)) if shape.as_str().and_then(ShapeKind::from_name).is_none() => {
                found.add(&path("look"), ValidationCode::OutOfDomain);
            }
            Some(_) => {}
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
