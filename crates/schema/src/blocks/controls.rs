//! Controls: how each seat drives the game (ui-and-brand.md 2.9).

use crate::atoms::Scheme;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

/// A Control's scheme.
#[must_use]
pub fn scheme(control: &Value) -> Option<Scheme> {
    control
        .get("scheme")
        .and_then(Value::as_str)
        .and_then(Scheme::from_name)
}

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    let seats: Vec<&str> = recipe
        .document()
        .get("players")
        .and_then(|p| p.get("seats"))
        .and_then(Value::as_array)
        .unwrap_or(&[])
        .iter()
        .filter_map(Value::id)
        .collect();
    for control in recipe.section("controls") {
        let at = [field("controls"), keyed(control.id().unwrap_or(""))];
        if scheme(control).is_none() {
            found.add(&at, ValidationCode::OutOfDomain);
        }
        match control.get("player").and_then(Value::as_str) {
            Some("each") => {}
            Some(seat) if seats.contains(&seat) => {}
            Some(_) => found.add(&at, ValidationCode::DanglingRef),
            None => found.add(&at, ValidationCode::MissingField),
        }
        if let Some(graph) = control.get("graph") {
            let path = [at[0].clone(), at[1].clone(), field("graph")];
            if control.get("options").is_some() || scheme(control) != Some(Scheme::Choose) {
                found.add(&path, ValidationCode::OutOfDomain);
            }
            if !names_graph(recipe, graph) {
                found.add(&path, ValidationCode::DanglingRef);
            }
        }
    }
}

/// Whether a `Ref<"graph">` field names a Graph block of the recipe.
pub(crate) fn names_graph(recipe: &Recipe, graph: &Value) -> bool {
    graph.as_str().is_some_and(|g| {
        recipe
            .section("graphs")
            .iter()
            .any(|block| block.id() == Some(g))
    })
}

#[cfg(test)]
mod tests {
    use crate::recipe::ValidationCode;
    use crate::testing::codes_with;

    #[test]
    fn checks_schemes_and_players() {
        let control = |scheme: &str, player: &str| {
            format!(r#"[{{"id":"move","rank":"a0","scheme":"{scheme}","player":"{player}"}}]"#)
        };
        assert_eq!(codes_with("controls", &control("character", "p1")), []);
        assert_eq!(
            codes_with("controls", &control("telepathy", "each")),
            [ValidationCode::OutOfDomain]
        );
        assert_eq!(
            codes_with("controls", &control("pointer", "p9")),
            [ValidationCode::DanglingRef]
        );
        assert_eq!(
            codes_with(
                "controls",
                r#"[{"id":"move","rank":"a0","scheme":"pointer"}]"#
            ),
            [ValidationCode::MissingField]
        );
    }
}
