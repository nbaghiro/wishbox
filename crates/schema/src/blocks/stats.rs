//! Stats: a number per owner with a start, bounds and a per-second change (rules.md 2).

use crate::atoms::OwnerKind;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

/// A stat's owner kind, read from its `on` field (`{ "kind": ... }`), the game when absent.
#[must_use]
pub fn owner(stat: &Value) -> Option<OwnerKind> {
    match stat.get("on") {
        None => Some(OwnerKind::Game),
        Some(on) => on
            .get("kind")
            .and_then(Value::as_str)
            .and_then(OwnerKind::from_name),
    }
}

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    for stat in recipe.section("stats") {
        let at = [field("stats"), keyed(stat.id().unwrap_or(""))];
        let path = |name: &str| [at[0].clone(), at[1].clone(), field(name)];
        if owner(stat).is_none() {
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
