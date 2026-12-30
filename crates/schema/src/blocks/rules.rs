//! Rules: a trigger event, an optional condition and actions (rules.md 3 and 4).

use crate::atoms::{ActKind, EventKind, OwnerKind};
use crate::blocks::{stats, things};
use crate::expr::{Condition, Leaf, Selector, parse_condition};
use crate::index::RecipeIndex;
use crate::ops::Segment;
use crate::recipe::{Findings, Range, Recipe, ValidationCode, Value, field, keyed};
use crate::refs::RefKind;

/// The event a rule's `when` names.
#[must_use]
pub fn event(rule: &Value) -> Option<EventKind> {
    rule.get("when")?
        .get("event")?
        .as_str()
        .and_then(EventKind::from_name)
}

/// The actions of a rule's `do`, each with its kind, in stored order.
#[must_use]
pub fn actions(rule: &Value) -> Vec<Option<ActKind>> {
    rule.get("do")
        .and_then(Value::as_array)
        .unwrap_or(&[])
        .iter()
        .map(|a| {
            a.get("act")
                .and_then(Value::as_str)
                .and_then(ActKind::from_name)
        })
        .collect()
}

/// Checks a condition, written as text or stored as a tree: it parses within the caps, every stat
/// it reads exists, a game stat is read without `of`, and every tag it names is declared.
pub(crate) fn check_condition(
    value: &Value,
    recipe: &Recipe,
    at: &[Segment],
    found: &mut Findings,
) {
    let tree = match value {
        Value::String(text) => parse_condition(text),
        stored => Condition::from_value(stored),
    };
    let Ok(tree) = tree else {
        found.add(at, ValidationCode::OutOfDomain);
        return;
    };
    let tags = things::declared_tags(recipe);
    let mut code = None;
    tree.visit(&mut |leaf| {
        let wrong = match leaf {
            Leaf::Stat(read) => {
                let stat = recipe
                    .section("stats")
                    .iter()
                    .find(|s| s.id() == Some(&read.stat));
                match stat {
                    None => Some(ValidationCode::DanglingRef),
                    Some(stat) => (stats::owner(stat) == Some(OwnerKind::Game)
                        && read.of.is_some())
                    .then_some(ValidationCode::OutOfDomain),
                }
            }
            Leaf::Selector(Selector::Tag(tag)) if !tags.contains(&tag.as_str()) => {
                Some(ValidationCode::DanglingRef)
            }
            Leaf::Selector(_) => None,
        };
        code = code.or(wrong);
    });
    if let Some(code) = code {
        found.add(at, code);
    }
}

/// A rule's `priority` (rules.md 4.3).
const PRIORITY: Range = Range {
    min: -10.0,
    max: 10.0,
    step: 1.0,
};

/// The cascade phases a rule may run in (rules.md 4.3).
const PHASES: [&str; 3] = ["first", "main", "last"];

pub(crate) fn validate(recipe: &Recipe, index: &RecipeIndex, found: &mut Findings) {
    for rule in recipe.section("rules") {
        let at = [field("rules"), keyed(rule.id().unwrap_or(""))];
        let path = |name: &str| [at[0].clone(), at[1].clone(), field(name)];
        match event(rule) {
            None => found.add(&path("when"), ValidationCode::UnknownEvent),
            Some(EventKind::StatZero | EventKind::StatMax | EventKind::StatChanged) => {
                let stat = rule
                    .get("when")
                    .and_then(|w| w.get("stat"))
                    .and_then(Value::as_str);
                if stat.and_then(|s| index.get(RefKind::Stat, s)).is_none() {
                    found.add(&path("when"), ValidationCode::DanglingRef);
                }
            }
            Some(_) => {}
        }
        if let Some(condition) = rule.get("if") {
            check_condition(condition, recipe, &path("if"), found);
        }
        if let Some(becomes) = rule.get("when").and_then(|w| w.get("becomes")) {
            let mut at = path("when").to_vec();
            at.push(field("becomes"));
            check_condition(becomes, recipe, &at, found);
        }
        PRIORITY.check(rule.get("priority"), &path("priority"), false, found);
        if let Some(phase) = rule.get("phase")
            && !phase.as_str().is_some_and(|p| PHASES.contains(&p))
        {
            found.add(&path("phase"), ValidationCode::OutOfDomain);
        }
        match rule.get("do").and_then(Value::as_array) {
            None | Some([]) => found.add(&path("do"), ValidationCode::MissingField),
            Some(_) => {
                if actions(rule).iter().any(Option::is_none) {
                    found.add(&path("do"), ValidationCode::UnknownAction);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::{parse_json, validate};
    use crate::testing::{skeleton, skeleton_win};

    fn with_rule(rule: &str) -> Vec<ValidationCode> {
        let mut doc = skeleton().into_document();
        if let Value::Object(fields) = &mut doc {
            for (k, v) in fields.iter_mut() {
                if k == "rules" {
                    *v = Value::Array(vec![parse_json(rule).unwrap()]);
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
    fn reads_events_and_actions() {
        let recipe = skeleton_win();
        let rule = &recipe.section("rules")[0];
        assert_eq!(event(rule), Some(EventKind::StatChanged));
        assert_eq!(actions(rule), [Some(ActKind::Win)]);
        assert!(validate(&recipe).is_ok());
    }

    #[test]
    fn rejects_bad_rules() {
        let when = r#""when":{"event":"stat-zero","stat":"time"}"#;
        let act = r#""do":[{"id":"x","rank":"a0","act":"lose"}]"#;
        assert_eq!(
            with_rule(&format!(r#"{{"id":"r","rank":"a0",{when},{act}}}"#)),
            []
        );
        for (rule, code) in [
            (
                format!(r#"{{"id":"r","rank":"a0","when":{{"event":"boom"}},{act}}}"#),
                ValidationCode::UnknownEvent,
            ),
            (
                format!(
                    r#"{{"id":"r","rank":"a0","when":{{"event":"stat-zero","stat":"x"}},{act}}}"#
                ),
                ValidationCode::DanglingRef,
            ),
            (
                format!(r#"{{"id":"r","rank":"a0",{when}}}"#),
                ValidationCode::MissingField,
            ),
            (
                format!(r#"{{"id":"r","rank":"a0",{when},"do":[]}}"#),
                ValidationCode::MissingField,
            ),
            (
                format!(r#"{{"id":"r","rank":"a0",{when},"do":[{{"act":"fly"}}]}}"#),
                ValidationCode::UnknownAction,
            ),
            (
                format!(r#"{{"id":"r","rank":"a0",{when},"if":"time <",{act}}}"#),
                ValidationCode::OutOfDomain,
            ),
            (
                format!(r#"{{"id":"r","rank":"a0",{when},"if":3,{act}}}"#),
                ValidationCode::OutOfDomain,
            ),
        ] {
            assert!(with_rule(&rule).contains(&code), "{rule}");
        }
        let touch =
            format!(r#"{{"id":"r","rank":"a0","when":{{"event":"touch"}},"if":"time < 3",{act}}}"#);
        assert_eq!(with_rule(&touch), []);
    }
}
