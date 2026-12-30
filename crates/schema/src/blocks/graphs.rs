//! Graphs: nodes and edges per owner (slots-and-graphs.md 4 and 5).

use crate::recipe::{Findings, Range, Recipe, ValidationCode, Value, field, keyed};

/// A condition edge's `after`, in seconds (slots-and-graphs.md 5).
const AFTER: Range = Range {
    min: 0.0,
    max: 600.0,
    step: 0.5,
};

pub(crate) fn validate(recipe: &Recipe, found: &mut Findings) {
    for graph in recipe.section("graphs") {
        let at = [field("graphs"), keyed(graph.id().unwrap_or(""))];
        let nodes = graph.get("nodes").and_then(Value::as_array).unwrap_or(&[]);
        if nodes.is_empty() {
            found.add(&at, ValidationCode::MissingField);
            continue;
        }
        let known =
            |id: Option<&str>| id.is_some_and(|id| nodes.iter().any(|n| n.id() == Some(id)));
        for edge in graph.get("edges").and_then(Value::as_array).unwrap_or(&[]) {
            let from = edge.get("from").and_then(Value::as_str);
            let to = edge.get("to").and_then(Value::as_str);
            if !known(from) || !known(to) {
                found.add(&at, ValidationCode::DanglingRef);
            }
            let path = [
                at[0].clone(),
                at[1].clone(),
                field("edges"),
                keyed(edge.id().unwrap_or("")),
                field("after"),
            ];
            AFTER.check(edge.get("after"), &path, false, found);
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::recipe::ValidationCode;
    use crate::testing::codes_with;

    #[test]
    fn checks_nodes_and_edges() {
        let ok = r#"[{"id":"g","rank":"a0","nodes":[{"id":"a"},{"id":"b"}],"edges":[{"from":"a","to":"b"}]}]"#;
        assert_eq!(codes_with("graphs", ok), []);
        let lost =
            r#"[{"id":"g","rank":"a0","nodes":[{"id":"a"}],"edges":[{"from":"a","to":"z"}]}]"#;
        assert_eq!(codes_with("graphs", lost), [ValidationCode::DanglingRef]);
        let empty = r#"[{"id":"g","rank":"a0","nodes":[]}]"#;
        assert_eq!(codes_with("graphs", empty), [ValidationCode::MissingField]);
    }
}
