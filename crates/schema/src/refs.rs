//! `Ref` fields and selectors (rules.md 1, things-and-players.md 4).

use crate::recipe::Value;

/// The kinds a `Ref` can name. Each kind is its own id namespace.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum RefKind {
    Space = 1,
    Anchor = 2,
    Thing = 3,
    Stat = 4,
    Rule = 5,
    States = 6,
    Schedule = 7,
    Spawner = 8,
    Slots = 9,
    Graph = 10,
    Control = 11,
    Text = 12,
    Module = 13,
}

impl RefKind {
    /// The recipe section that holds the ids of this kind, where there is one.
    #[must_use]
    pub fn section(self) -> Option<&'static str> {
        Some(match self {
            RefKind::Space => "spaces",
            RefKind::Thing => "things",
            RefKind::Stat => "stats",
            RefKind::Rule => "rules",
            RefKind::States => "states",
            RefKind::Schedule => "schedules",
            RefKind::Spawner => "spawners",
            RefKind::Slots => "slots",
            RefKind::Graph => "graphs",
            RefKind::Control => "controls",
            RefKind::Text => "text",
            RefKind::Module => "modules",
            RefKind::Anchor => return None,
        })
    }
}

/// What a selector returns.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Returns {
    Instances = 1,
    Players = 2,
    Teams = 3,
}

/// How many a selector can return.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cardinality {
    One = 1,
    AtMostOne = 2,
    Many = 3,
}

/// A selector's type, read from its stored form (`{ "sel": ... }`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SelectorType {
    pub returns: Returns,
    pub cardinality: Cardinality,
}

/// The type of a stored selector, or `None` when its `sel` isn't known.
#[must_use]
pub fn selector_type(selector: &Value) -> Option<SelectorType> {
    let (returns, cardinality) = match selector.get("sel")?.as_str()? {
        "thing" | "hero" | "tag" => (Returns::Instances, Cardinality::Many),
        "self" | "other" => (Returns::Instances, Cardinality::AtMostOne),
        "viewer" => (Returns::Players, Cardinality::One),
        "owner" | "instigator" => (Returns::Players, Cardinality::AtMostOne),
        "players" => (Returns::Players, Cardinality::Many),
        "team" => (Returns::Teams, Cardinality::AtMostOne),
        _ => return None,
    };
    Some(SelectorType {
        returns,
        cardinality,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::parse_json;

    #[test]
    fn types_selectors() {
        let viewer = parse_json(r#"{"sel":"viewer"}"#).unwrap();
        assert_eq!(
            selector_type(&viewer),
            Some(SelectorType {
                returns: Returns::Players,
                cardinality: Cardinality::One
            })
        );
        for sel in ["thing", "self", "hero", "tag", "owner", "players", "team"] {
            let v = parse_json(&format!(r#"{{"sel":"{sel}"}}"#)).unwrap();
            assert!(selector_type(&v).is_some(), "{sel}");
        }
        assert_eq!(selector_type(&parse_json(r#"{"sel":"x"}"#).unwrap()), None);
        assert_eq!(selector_type(&parse_json("1").unwrap()), None);
    }

    #[test]
    fn names_sections() {
        assert_eq!(RefKind::Stat.section(), Some("stats"));
        assert_eq!(RefKind::Anchor.section(), None);
        for kind in [
            RefKind::Space,
            RefKind::Thing,
            RefKind::Rule,
            RefKind::States,
            RefKind::Schedule,
            RefKind::Spawner,
            RefKind::Slots,
            RefKind::Graph,
            RefKind::Control,
            RefKind::Text,
            RefKind::Module,
        ] {
            assert!(kind.section().is_some());
        }
    }
}
