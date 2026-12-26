//! Layout: the resolved anchors of each space, which start positions and spawns name
//! (things-and-players.md 8). The generators that fill `resolved` from `layout` are TRN-5's.

use crate::recipe::{Recipe, Value};
use crate::units::in_level;

/// A named point in a space, in world units.
#[derive(Debug, Clone, PartialEq)]
pub struct Anchor {
    pub space: u8,
    pub id: String,
    pub at: [f64; 3],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LayoutError {
    TooManySpaces,
    BadAnchor { id: String },
}

/// Every resolved anchor, space by space in stored order.
///
/// # Errors
///
/// [`LayoutError::BadAnchor`] for an anchor with no id or a position outside the level bound.
pub fn anchors(recipe: &Recipe) -> Result<Vec<Anchor>, LayoutError> {
    let mut out = Vec::new();
    for (n, space) in recipe.section("spaces").iter().enumerate() {
        let space_index = u8::try_from(n).map_err(|_| LayoutError::TooManySpaces)?;
        let list = space
            .get("resolved")
            .and_then(|r| r.get("anchors"))
            .and_then(Value::as_array)
            .unwrap_or(&[]);
        for anchor in list {
            let id = anchor.id().unwrap_or("").to_owned();
            let coords: Vec<f64> = anchor
                .get("at")
                .and_then(Value::as_array)
                .unwrap_or(&[])
                .iter()
                .filter_map(Value::as_f64)
                .collect();
            match coords[..] {
                [x, y, z] if !id.is_empty() && [x, y, z].iter().all(|c| in_level(*c)) => {
                    out.push(Anchor {
                        space: space_index,
                        id,
                        at: [x, y, z],
                    });
                }
                _ => return Err(LayoutError::BadAnchor { id }),
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{skeleton, with_field};

    #[test]
    fn reads_resolved_anchors() {
        let found = anchors(&skeleton()).unwrap();
        assert_eq!(
            found,
            [Anchor {
                space: 0,
                id: "seat-starts".to_owned(),
                at: [0.0, 0.0, 0.0]
            }]
        );
        let far = with_field(
            "spaces",
            r#"[{"id":"yard","kind":"free","resolved":{"anchors":[{"id":"a","at":[0,5000,0]}]}}]"#,
        );
        assert_eq!(
            anchors(&far),
            Err(LayoutError::BadAnchor { id: "a".to_owned() })
        );
        let flat = with_field(
            "spaces",
            r#"[{"id":"yard","kind":"free","resolved":{"anchors":[{"id":"a","at":[0,0]}]}}]"#,
        );
        assert!(anchors(&flat).is_err());
    }
}
