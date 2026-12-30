//! Stats: a number per owner with a start, bounds and a per-second change (rules.md 2).

use crate::atoms::OwnerKind;
use crate::blocks::things;
use crate::index::RecipeIndex;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};
use crate::refs::RefKind;

/// A stat's owner kind, read from its `on` field (`{ "kind": ... }`), the game when absent. A
/// `thing` or `tag` owner is an instance.
#[must_use]
pub fn owner(stat: &Value) -> Option<OwnerKind> {
    match stat.get("on") {
        None => Some(OwnerKind::Game),
        Some(on) => match on.get("kind").and_then(Value::as_str)? {
            "thing" | "tag" => Some(OwnerKind::Instance),
            "instance" => None,
            kind => OwnerKind::from_name(kind),
        },
    }
}

/// Whether `on` is one of the five owner-kind objects of things-and-players.md 3, naming a
/// template or a declared tag where its kind needs one.
pub(crate) fn is_owner_kind(on: &Value, recipe: &Recipe, index: &RecipeIndex) -> bool {
    let Value::Object(fields) = on else {
        return false;
    };
    let named = |key: &str| on.get(key).and_then(Value::as_str);
    match (named("kind"), fields.len()) {
        (Some("game" | "player" | "team"), 1) => true,
        (Some("thing"), 2) => {
            named("thing").is_some_and(|t| index.get(RefKind::Thing, t).is_some())
        }
        (Some("tag"), 2) => {
            named("tag").is_some_and(|t| things::declared_tags(recipe).contains(&t))
        }
        _ => false,
    }
}

pub(crate) fn validate(recipe: &Recipe, index: &RecipeIndex, found: &mut Findings) {
    for stat in recipe.section("stats") {
        let at = [field("stats"), keyed(stat.id().unwrap_or(""))];
        let path = |name: &str| [at[0].clone(), at[1].clone(), field(name)];
        if stat
            .get("on")
            .is_some_and(|on| !is_owner_kind(on, recipe, index))
        {
            found.add(&path("on"), ValidationCode::OutOfDomain);
        }
        let number = |name: &str| stat.get(name).map(Value::as_f64);
        let start = match number("start") {
            Some(Some(n)) => n,
            Some(None) => {
                found.add(&path("start"), ValidationCode::WrongType);
                continue;
            }
            None => {
                found.add(&path("start"), ValidationCode::MissingField);
                continue;
            }
        };
        let min = number("min").flatten().unwrap_or(f64::MIN);
        let max = number("max").flatten().unwrap_or(f64::MAX);
        for name in ["min", "max", "perSecond"] {
            if matches!(number(name), Some(None)) {
                found.add(&path(name), ValidationCode::WrongType);
            }
        }
        if !(min <= start && start <= max) {
            found.add(&path("start"), ValidationCode::OutOfDomain);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::{parse_json, validate};
    use crate::testing::skeleton;

    fn with_stat(stat: &str) -> Vec<ValidationCode> {
        let mut doc = skeleton().into_document();
        if let Value::Object(fields) = &mut doc {
            for (k, v) in fields.iter_mut() {
                if k == "stats" {
                    *v = Value::Array(vec![parse_json(stat).unwrap()]);
                }
            }
        }
        validate(&Recipe::from_value(doc))
            .err()
            .unwrap_or_default()
            .into_iter()
            .map(|e| e.code)
            .collect()
    }

    #[test]
    fn reads_owners() {
        assert_eq!(owner(&parse_json("{}").unwrap()), Some(OwnerKind::Game));
        assert_eq!(
            owner(&parse_json(r#"{"on":{"kind":"player"}}"#).unwrap()),
            Some(OwnerKind::Player)
        );
        assert_eq!(owner(&parse_json(r#"{"on":{"kind":"x"}}"#).unwrap()), None);
    }

    #[test]
    fn rejects_bad_stats() {
        let base = r#"{"id":"time","rank":"a0","#;
        assert_eq!(with_stat(&format!(r#"{base}"start":5}}"#)), []);
        for (rest, code) in [
            (r#""start":"5"}"#, ValidationCode::WrongType),
            (r#""min":0}"#, ValidationCode::MissingField),
            (r#""start":5,"min":6}"#, ValidationCode::OutOfDomain),
            (r#""start":5,"max":"x"}"#, ValidationCode::WrongType),
            (
                r#""start":5,"on":{"kind":"x"}}"#,
                ValidationCode::OutOfDomain,
            ),
        ] {
            assert!(
                with_stat(&format!("{base}{rest}")).contains(&code),
                "{rest}"
            );
        }
    }
}
