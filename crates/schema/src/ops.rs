//! Paths and ops (build-plan.md 3.2). Ops edit the document; validation runs once on the result.

use crate::hash::{Hashes, hashes};
use crate::recipe::{Recipe, ValidationError, Value, validate};

/// One step of a path: a field name, or the element of a keyed collection with that id.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Segment {
    Field(String),
    Id(String),
}

#[derive(Debug, Clone, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Path(pub Vec<Segment>);

impl Path {
    /// Reads the stored form, an array of strings and `{ "id": ... }` objects.
    #[must_use]
    pub fn from_value(value: &Value) -> Option<Path> {
        let items = value.as_array()?;
        let mut segments = Vec::with_capacity(items.len());
        for item in items {
            segments.push(match item {
                Value::String(name) => Segment::Field(name.clone()),
                Value::Object(fields) if fields.len() == 1 => {
                    Segment::Id(item.id()?.to_owned())
                }
                _ => return None,
            });
        }
        Some(Path(segments))
    }
}

/// A stored op.
#[derive(Debug, Clone, PartialEq)]
pub enum Op {
    Set { path: Path, value: Value },
    Add { path: Path, value: Value, after: Option<Option<String>> },
    Remove { path: Path },
    Module { id: String, source: String },
}

impl Op {
    /// Reads an op's stored form.
    ///
    /// # Errors
    ///
    /// [`OpError::Malformed`] when the value isn't an op.
    pub fn from_value(value: &Value) -> Result<Op, OpError> {
        let path = || {
            value
                .get("path")
                .and_then(Path::from_value)
                .ok_or(OpError::Malformed)
        };
        let field = |name: &str| value.get(name).cloned().ok_or(OpError::Malformed);
        match value.get("op").and_then(Value::as_str) {
            Some("set") => Ok(Op::Set {
                path: path()?,
                value: field("value")?,
            }),
            Some("add") => Ok(Op::Add {
                path: path()?,
                value: field("value")?,
                after: match value.get("after") {
                    None => None,
                    Some(Value::Null) => Some(None),
                    Some(a) => Some(Some(a.id().ok_or(OpError::Malformed)?.to_owned())),
                },
            }),
            Some("remove") => Ok(Op::Remove { path: path()? }),
            Some("module") => Ok(Op::Module {
                id: field("id")?
                    .as_str()
                    .ok_or(OpError::Malformed)?
                    .to_owned(),
                source: field("source")?
                    .as_str()
                    .ok_or(OpError::Malformed)?
                    .to_owned(),
            }),
            _ => Err(OpError::Malformed),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpError {
    Malformed,
    UnknownPath { path: Path },
    NotKeyed { path: Path },
    DuplicateId { path: Path },
    TooManyOps,
    Invalid { errors: Vec<ValidationError> },
}

/// The caps on one version (build-plan.md 3.1).
pub const OPS_PER_VERSION: usize = 200;

/// What applying ops gives: the new recipe, its hashes and the paths the ops touched.
#[derive(Debug, Clone, PartialEq)]
pub struct Applied {
    pub recipe: Recipe,
    pub hashes: Hashes,
    pub touched: Vec<Path>,
}

/// Applies ops in order and validates the result once.
///
/// # Errors
///
/// The first op that can't apply, or [`OpError::Invalid`] with every validation error.
pub fn apply(recipe: &Recipe, ops: &[Op]) -> Result<Applied, OpError> {
    if ops.len() > OPS_PER_VERSION {
        return Err(OpError::TooManyOps);
    }
    let mut doc = recipe.document().clone();
    let mut touched = Vec::new();
    for op in ops {
        match op {
            Op::Set { path, value } => {
                let (parent, last) = split(&mut doc, path)?;
                set_field(parent, last, value.clone(), path)?;
                touched.push(path.clone());
            }
            Op::Add { path, value, after } => {
                let items = array_at(&mut doc, path)?;
                let id = value.id().ok_or(OpError::NotKeyed { path: path.clone() })?;
                if items.iter().any(|item| item.id() == Some(id)) {
                    return Err(OpError::DuplicateId { path: path.clone() });
                }
                let at = match after {
                    None => items.len(),
                    Some(None) => 0,
                    Some(Some(prev)) => {
                        items
                            .iter()
                            .position(|item| item.id() == Some(prev.as_str()))
                            .ok_or(OpError::UnknownPath { path: path.clone() })?
                            + 1
                    }
                };
                items.insert(at, value.clone());
                let mut added = path.0.clone();
                added.push(Segment::Id(id.to_owned()));
                touched.push(Path(added));
            }
            Op::Remove { path } => {
                let Some((Segment::Id(id), parent)) = path.0.split_last() else {
                    return Err(OpError::NotKeyed { path: path.clone() });
                };
                let items = array_at(&mut doc, &Path(parent.to_vec()))?;
                let before = items.len();
                items.retain(|item| item.id() != Some(id.as_str()));
                if items.len() == before {
                    return Err(OpError::UnknownPath { path: path.clone() });
                }
                touched.push(path.clone());
            }
            Op::Module { id, .. } => {
                return Err(OpError::UnknownPath {
                    path: Path(vec![
                        Segment::Field("modules".to_owned()),
                        Segment::Id(id.clone()),
                    ]),
                });
            }
        }
    }
    let recipe = Recipe::from_value(doc);
    validate(&recipe).map_err(|errors| OpError::Invalid { errors })?;
    let hashes = hashes(&recipe);
    Ok(Applied {
        recipe,
        hashes,
        touched,
    })
}

fn step<'a>(at: &'a mut Value, segment: &Segment) -> Option<&'a mut Value> {
    match (at, segment) {
        (Value::Object(fields), Segment::Field(name)) => {
            fields.iter_mut().find(|(k, _)| k == name).map(|(_, v)| v)
        }
        (Value::Array(items), Segment::Id(id)) => {
            items.iter_mut().find(|item| item.id() == Some(id.as_str()))
        }
        _ => None,
    }
}

fn walk<'a>(doc: &'a mut Value, segments: &[Segment], path: &Path) -> Result<&'a mut Value, OpError> {
    let mut at = doc;
    for segment in segments {
        at = step(at, segment).ok_or(OpError::UnknownPath { path: path.clone() })?;
    }
    Ok(at)
}

fn split<'a>(doc: &'a mut Value, path: &'a Path) -> Result<(&'a mut Value, &'a Segment), OpError> {
    let (last, parent) = path
        .0
        .split_last()
        .ok_or(OpError::UnknownPath { path: path.clone() })?;
    Ok((walk(doc, parent, path)?, last))
}

fn set_field(parent: &mut Value, last: &Segment, value: Value, path: &Path) -> Result<(), OpError> {
    match (parent, last) {
        (Value::Object(fields), Segment::Field(name)) => {
            match fields.iter_mut().find(|(k, _)| k == name) {
                Some((_, v)) => *v = value,
                None => fields.push((name.clone(), value)),
            }
            Ok(())
        }
        (Value::Array(items), Segment::Id(id)) => {
            let slot = items
                .iter_mut()
                .find(|item| item.id() == Some(id.as_str()))
                .ok_or(OpError::UnknownPath { path: path.clone() })?;
            if value.id() != Some(id.as_str()) {
                return Err(OpError::NotKeyed { path: path.clone() });
            }
            *slot = value;
            Ok(())
        }
        _ => Err(OpError::UnknownPath { path: path.clone() }),
    }
}

fn array_at<'a>(doc: &'a mut Value, path: &Path) -> Result<&'a mut Vec<Value>, OpError> {
    match walk(doc, &path.0, path)? {
        Value::Array(items) => Ok(items),
        _ => Err(OpError::NotKeyed { path: path.clone() }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::parse_json;
    use crate::testing::skeleton;

    fn op(text: &str) -> Op {
        Op::from_value(&parse_json(text).unwrap()).unwrap()
    }

    #[test]
    fn sets_a_field_by_path() {
        let applied = apply(
            &skeleton(),
            &[op(
                r#"{"op":"set","path":["things",{"id":"box"},"body","speed"],"value":3}"#,
            )],
        )
        .unwrap();
        let speed = applied.recipe.section("things")[0]
            .get("body")
            .and_then(|b| b.get("speed"))
            .and_then(Value::as_f64);
        assert_eq!(speed, Some(3.0));
        assert_eq!(applied.touched.len(), 1);
    }

    #[test]
    fn adds_and_removes_keyed_elements() {
        let added = apply(
            &skeleton(),
            &[op(
                r#"{"op":"add","path":["text"],"value":{"id":"hello","text":"Hi"},"after":null}"#,
            )],
        )
        .unwrap();
        assert_eq!(added.recipe.section("text")[0].id(), Some("hello"));
        let removed = apply(
            &added.recipe,
            &[op(r#"{"op":"remove","path":["text",{"id":"hello"}]}"#)],
        )
        .unwrap();
        assert_eq!(removed.recipe.section("text").len(), 1);
        let after = apply(
            &added.recipe,
            &[op(
                r#"{"op":"add","path":["text"],"value":{"id":"two","text":"2"},"after":{"id":"hello"}}"#,
            )],
        )
        .unwrap();
        assert_eq!(after.recipe.section("text")[1].id(), Some("two"));
    }

    #[test]
    fn rejects_bad_ops() {
        let base = skeleton();
        let unknown = op(r#"{"op":"set","path":["things",{"id":"nope"},"body"],"value":1}"#);
        assert!(matches!(
            apply(&base, &[unknown]),
            Err(OpError::UnknownPath { .. })
        ));
        let dup = op(r#"{"op":"add","path":["things"],"value":{"id":"box"}}"#);
        assert!(matches!(
            apply(&base, &[dup]),
            Err(OpError::DuplicateId { .. })
        ));
        let unkeyed = op(r#"{"op":"add","path":["things"],"value":{"x":1}}"#);
        assert!(matches!(
            apply(&base, &[unkeyed]),
            Err(OpError::NotKeyed { .. })
        ));
        let remove = op(r#"{"op":"remove","path":["things",{"id":"nope"}]}"#);
        assert!(matches!(
            apply(&base, &[remove]),
            Err(OpError::UnknownPath { .. })
        ));
        let field = op(r#"{"op":"remove","path":["things"]}"#);
        assert!(matches!(
            apply(&base, &[field]),
            Err(OpError::NotKeyed { .. })
        ));
        let invalid = op(r#"{"op":"set","path":["format"],"value":"other"}"#);
        assert!(matches!(
            apply(&base, &[invalid]),
            Err(OpError::Invalid { .. })
        ));
        let module = op(r#"{"op":"module","id":"mod:x","source":""}"#);
        assert!(matches!(
            apply(&base, &[module]),
            Err(OpError::UnknownPath { .. })
        ));
        let rekey = op(r#"{"op":"set","path":["text",{"id":"title"}],"value":{"id":"t2"}}"#);
        assert!(matches!(
            apply(&base, &[rekey]),
            Err(OpError::NotKeyed { .. })
        ));
        let missing_after =
            op(r#"{"op":"add","path":["text"],"value":{"id":"z"},"after":{"id":"q"}}"#);
        assert!(matches!(
            apply(&base, &[missing_after]),
            Err(OpError::UnknownPath { .. })
        ));
        let many = vec![op(r#"{"op":"set","path":["format"],"value":"wishbox/1"}"#); 201];
        assert_eq!(apply(&base, &many), Err(OpError::TooManyOps));
    }

    #[test]
    fn reads_only_stored_ops() {
        for text in [
            r#"{"op":"move"}"#,
            r#"{"op":"set","path":[1],"value":1}"#,
            r#"{"op":"set","path":["a"]}"#,
            r#"{"op":"add","path":["a"],"value":{},"after":1}"#,
            r#"{"op":"module","id":1,"source":""}"#,
        ] {
            assert_eq!(
                Op::from_value(&parse_json(text).unwrap()),
                Err(OpError::Malformed)
            );
        }
        assert_eq!(Path::from_value(&parse_json("{}").unwrap()), None);
    }
}
