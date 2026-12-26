//! Shapes: outlines in unit half extents, so a shape scales to any body.

use schema::ShapeKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shape {
    Box,
    Ball,
    Capsule,
}

impl Shape {
    #[must_use]
    pub fn from_kind(kind: Option<ShapeKind>) -> Shape {
        match kind {
            Some(ShapeKind::Ball) => Shape::Ball,
            Some(ShapeKind::Capsule) => Shape::Capsule,
            Some(ShapeKind::Box) | None => Shape::Box,
        }
    }
}

/// An octagon's corners, near enough to a circle at game sizes.
const OCTAGON: [[f32; 2]; 8] = [
    [1.0, 0.414],
    [0.414, 1.0],
    [-0.414, 1.0],
    [-1.0, 0.414],
    [-1.0, -0.414],
    [-0.414, -1.0],
    [0.414, -1.0],
    [1.0, -0.414],
];

/// The shape's outline, counter-clockwise, within -1 to 1 on each axis.
#[must_use]
pub fn outline(shape: Shape) -> Vec<[f32; 2]> {
    match shape {
        Shape::Box => vec![[1.0, 1.0], [-1.0, 1.0], [-1.0, -1.0], [1.0, -1.0]],
        Shape::Ball => OCTAGON.to_vec(),
        Shape::Capsule => vec![
            [1.0, 0.6],
            [0.5, 1.0],
            [-0.5, 1.0],
            [-1.0, 0.6],
            [-1.0, -0.6],
            [-0.5, -1.0],
            [0.5, -1.0],
            [1.0, -0.6],
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outlines_each_shape() {
        assert_eq!(Shape::from_kind(None), Shape::Box);
        assert_eq!(Shape::from_kind(Some(ShapeKind::Ball)), Shape::Ball);
        assert_eq!(Shape::from_kind(Some(ShapeKind::Capsule)), Shape::Capsule);
        assert_eq!(outline(Shape::Box).len(), 4);
        assert_eq!(outline(Shape::Ball).len(), 8);
        assert_eq!(outline(Shape::Capsule).len(), 8);
    }
}
