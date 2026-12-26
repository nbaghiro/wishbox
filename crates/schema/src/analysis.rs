//! Static rule checks that don't need the simulation (SCH-10).

use crate::atoms::{ActKind, Sides};
use crate::blocks::rules::actions;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field};

/// How a recipe's outcome is decided, solo when it doesn't say.
#[must_use]
pub fn sides(recipe: &Recipe) -> Option<Sides> {
    match recipe
        .document()
        .get("players")
        .and_then(|p| p.get("outcome"))
        .and_then(|o| o.get("sides"))
    {
        None => Some(Sides::Solo),
        Some(v) => v.as_str().and_then(Sides::from_name),
    }
}

/// Whether some rule can end the round: a game with no `win` or `lose` action never ends.
#[must_use]
pub fn has_goal(recipe: &Recipe) -> bool {
    recipe
        .section("rules")
        .iter()
        .flat_map(actions)
        .any(|a| matches!(a, Some(ActKind::Win | ActKind::Lose)))
}

pub(crate) fn check_goal(recipe: &Recipe, found: &mut Findings) {
    let at = [field("players"), field("outcome")];
    match sides(recipe) {
        None => found.add(&at, ValidationCode::OutOfDomain),
        Some(_)
            if !has_goal(recipe)
                && recipe
                    .document()
                    .get("meta")
                    .and_then(|m| m.get("goal"))
                    .is_some_and(|g| g != &Value::Null) =>
        {
            found.add(&at, ValidationCode::GoalMismatch);
        }
        Some(_) => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{codes_with, skeleton, with_field};

    #[test]
    fn reads_sides_and_goals() {
        assert_eq!(sides(&skeleton()), Some(Sides::Solo));
        assert!(has_goal(&skeleton()));
        let none = with_field("rules", "[]");
        assert!(!has_goal(&none));
        assert_eq!(
            sides(&with_field("players", r#"{"seats":[{"id":"p1"}]}"#)),
            Some(Sides::Solo)
        );
    }

    #[test]
    fn checks_the_goal_against_the_rules() {
        assert_eq!(
            codes_with(
                "players",
                r#"{"seats":[{"id":"p1"}],"outcome":{"sides":"chaos"}}"#
            ),
            [ValidationCode::OutOfDomain]
        );
        let mut recipe = with_field("rules", "[]").into_document();
        if let Value::Object(fields) = &mut recipe {
            for (k, v) in fields.iter_mut() {
                if k == "meta" {
                    *v = crate::recipe::parse_json(r#"{"title":"title","goal":"reach"}"#).unwrap();
                }
            }
        }
        let errors = crate::recipe::validate(&Recipe::from_value(recipe)).unwrap_err();
        assert_eq!(errors[0].code, ValidationCode::GoalMismatch);
    }
}
