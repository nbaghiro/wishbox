//! Behaviours: the entries that set a thing's desired velocity (rules.md 6), listed on a template
//! or a state. An entry names an atom with `use` or a module with `module` (modules-and-blocks.md
//! 4.3), and may name only a module whose `on` covers that thing.

use crate::ops::Segment;
use crate::recipe::{Findings, Recipe, ValidationCode, Value, field, keyed};

/// The behaviour atoms an entry may `use`.
pub const KINDS: [&str; 8] = [
    "wander",
    "seek",
    "flee",
    "chase",
    "patrol",
    "orbit",
    "follow-flow",
    "follow-path",
];

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    let things = recipe.section("things");
    let modules = recipe.section("modules");
    for thing in things {
        let at = [field("things"), keyed(thing.id().unwrap_or(""))];
        check(thing, &at, modules, None, Some(thing), found);
    }
    for block in recipe.section("states") {
        let owner = block.get("on");
        let thing = owner
            .and_then(|o| o.get("thing"))
            .and_then(Value::as_str)
            .and_then(|id| things.iter().find(|t| t.id() == Some(id)));
        for state in block.get("states").and_then(Value::as_array).unwrap_or(&[]) {
            let at = [
                field("states"),
                keyed(block.id().unwrap_or("")),
                field("states"),
                keyed(state.id().unwrap_or("")),
            ];
            check(state, &at, modules, owner, thing, found);
        }
    }
}

fn name<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

/// Whether a module on `on` runs for each instance the entry's owner has: `thing`, or the
/// instances tagged as a machine's `owner` names.
fn covers(on: &Value, owner: Option<&Value>, thing: Option<&Value>) -> bool {
    match name(on, "kind") {
        Some("thing") => thing.is_some_and(|t| t.id() == name(on, "thing")),
        Some("tag") => name(on, "tag").is_some_and(|tag| {
            owner.and_then(|o| name(o, "tag")) == Some(tag)
                || thing
                    .and_then(|t| t.get("tags"))
                    .and_then(Value::as_array)
                    .is_some_and(|tags| tags.iter().any(|t| t.as_str() == Some(tag)))
        }),
        _ => false,
    }
}

/// Checks the `behaviours` list of a template or a state, owned by `thing` or by a machine on
/// `owner`.
fn check(
    holder: &Value,
    at: &[Segment],
    modules: &[Value],
    owner: Option<&Value>,
    thing: Option<&Value>,
    found: &mut Findings,
) {
    let Some(list) = holder.get("behaviours") else {
        return;
    };
    let Some(items) = list.as_array() else {
        found.add(at, ValidationCode::WrongType);
        return;
    };
    for item in items {
        let atom = item.get("use");
        let code = match item.get("module") {
            None if atom
                .and_then(Value::as_str)
                .is_some_and(|a| KINDS.contains(&a)) =>
            {
                continue;
            }
            None => ValidationCode::OutOfDomain,
            Some(module) => match modules
                .iter()
                .find(|m| module.as_str().is_some_and(|id| m.id() == Some(id)))
            {
                None => ValidationCode::DanglingRef,
                Some(entry)
                    if atom.is_none()
                        && entry.get("on").is_some_and(|on| covers(on, owner, thing)) =>
                {
                    continue;
                }
                Some(_) => ValidationCode::OutOfDomain,
            },
        };
        found.add(at, code);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::validate;
    use crate::testing::SKELETON;

    fn codes(behaviours: &str) -> Vec<ValidationCode> {
        let text = SKELETON.replace(
            r#""tags": ["box"],"#,
            &format!(r#""behaviours": {behaviours},"#),
        );
        validate(&Recipe::from_json(&text).unwrap())
            .err()
            .unwrap_or_default()
            .into_iter()
            .map(|e| e.code)
            .collect()
    }

    #[test]
    fn checks_behaviour_kinds() {
        assert_eq!(codes(r#"[{"use":"wander"}]"#), []);
        assert_eq!(
            codes(r#"[{"use":"teleport"}]"#),
            [ValidationCode::OutOfDomain]
        );
        assert_ne!(codes(r#"[{"kind":"wander"}]"#), []);
        assert_eq!(codes("3"), [ValidationCode::WrongType]);
    }

    fn with_module(on: &str, behaviours: &str, states: &str) -> Vec<ValidationCode> {
        let text = SKELETON
            .replace(
                r#""modules": []"#,
                &format!(
                    r#""modules": [{{"id":"mod:lurk","rank":"a0","source":"lurk","on":{on},"params":[],"bind":[],"probes":[]}}]"#
                ),
            )
            .replace(
                r#""tags": ["box"],"#,
                &format!(r#""tags": ["box"], "behaviours": {behaviours},"#),
            )
            .replace(r#""states": []"#, &format!(r#""states": {states}"#));
        validate(&Recipe::from_json(&text).unwrap())
            .err()
            .unwrap_or_default()
            .into_iter()
            .map(|e| e.code)
            .collect()
    }

    // modules-and-blocks.md 4.3: an entry names a module that exists and whose `on` covers the
    // thing, on a template or in a state.
    #[test]
    fn checks_module_entries() {
        let box_thing = r#"{"kind":"thing","thing":"box"}"#;
        let box_tag = r#"{"kind":"tag","tag":"box"}"#;
        let one = r#"[{"module":"mod:lurk","speed":0.5}]"#;
        assert_eq!(with_module(box_thing, one, "[]"), []);
        assert_eq!(with_module(box_tag, one, "[]"), []);
        assert_eq!(
            with_module(box_thing, r#"[{"module":"mod:gone"}]"#, "[]"),
            [ValidationCode::DanglingRef]
        );
        assert_eq!(
            with_module(r#"{"kind":"game"}"#, one, "[]"),
            [ValidationCode::OutOfDomain]
        );
        assert_eq!(
            with_module(r#"{"kind":"tag","tag":"crate"}"#, one, "[]"),
            [ValidationCode::OutOfDomain]
        );
        assert_ne!(
            with_module(box_thing, r#"[{"use":"wander","module":"mod:lurk"}]"#, "[]"),
            []
        );
    }

    #[test]
    fn checks_entries_in_states() {
        let box_thing = r#"{"kind":"thing","thing":"box"}"#;
        let machine = |behaviours: &str| {
            format!(
                r#"[{{"id":"mind","rank":"a0","on":{{"kind":"thing","thing":"box"}},"initial":"idle","states":[{{"id":"idle","behaviours":{behaviours}}}]}}]"#
            )
        };
        assert_eq!(
            with_module(box_thing, "[]", &machine(r#"[{"use":"seek"}]"#)),
            []
        );
        assert_eq!(
            with_module(box_thing, "[]", &machine(r#"[{"module":"mod:lurk"}]"#)),
            []
        );
        assert_eq!(
            with_module(box_thing, "[]", &machine(r#"[{"use":"teleport"}]"#)),
            [ValidationCode::OutOfDomain]
        );
        assert_eq!(
            with_module(box_thing, "[]", &machine(r#"[{"module":"mod:gone"}]"#)),
            [ValidationCode::DanglingRef]
        );
        assert_eq!(
            with_module(
                r#"{"kind":"game"}"#,
                "[]",
                &machine(r#"[{"module":"mod:lurk"}]"#)
            ),
            [ValidationCode::OutOfDomain]
        );
        assert_eq!(
            with_module(box_thing, "[]", &machine("{}")),
            [ValidationCode::WrongType]
        );
    }
}
