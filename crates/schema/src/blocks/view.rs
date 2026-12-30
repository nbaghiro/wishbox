//! The View block: the camera, the HUD, overlays and panels (kernel-contracts.md 5,
//! ui-and-brand.md 2).

use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

/// The camera kinds, numbered as `RigView.camera` stores them.
pub const CAMERAS: [&str; 4] = ["topDown", "side", "follow3d", "first3d"];

/// A camera kind's registry number.
#[must_use]
pub fn camera_number(kind: &str) -> Option<u8> {
    CAMERAS
        .iter()
        .position(|c| *c == kind)
        .and_then(|n| u8::try_from(n + 1).ok())
}

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    let Some(view) = recipe.document().get("view") else {
        found.add(&[field("view")], ValidationCode::MissingField);
        return;
    };
    let at = [field("view"), field("camera")];
    match view
        .get("camera")
        .and_then(|c| c.get("kind"))
        .and_then(Value::as_str)
    {
        None => found.add(&at, ValidationCode::MissingField),
        Some(kind) if camera_number(kind).is_none() => found.add(&at, ValidationCode::OutOfDomain),
        Some(_) => {}
    }
    for name in ["hud", "overlays", "panels"] {
        if view.get(name).is_some_and(|v| v.as_array().is_none()) {
            found.add(&[field("view"), field(name)], ValidationCode::WrongType);
        }
    }
    let panels = view.get("panels").and_then(Value::as_array).unwrap_or(&[]);
    for panel in panels {
        if let Some(graph) = panel.get("graph")
            && !crate::blocks::controls::names_graph(recipe, graph)
        {
            let at = [
                field("view"),
                field("panels"),
                keyed(panel.id().unwrap_or("")),
            ];
            found.add(&at, ValidationCode::DanglingRef);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::codes_with;

    #[test]
    fn checks_the_camera_and_lists() {
        assert_eq!(camera_number("topDown"), Some(1));
        assert_eq!(camera_number("orbit"), None);
        assert_eq!(codes_with("view", r#"{"camera":{"kind":"side"}}"#), []);
        assert_eq!(
            codes_with("view", r#"{"camera":{"kind":"orbit"}}"#),
            [ValidationCode::OutOfDomain]
        );
        assert_eq!(codes_with("view", "{}"), [ValidationCode::MissingField]);
        assert_eq!(
            codes_with("view", r#"{"camera":{"kind":"side"},"hud":1}"#),
            [ValidationCode::WrongType]
        );
    }
}
