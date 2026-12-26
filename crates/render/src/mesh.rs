//! Meshes: polygons as triangle lists, which the WebGL2 host uploads.

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Mesh {
    /// x, y pairs, three per triangle.
    pub vertices: Vec<f32>,
}

/// A fan from the first point; the outlines `art` makes are convex.
#[must_use]
pub fn triangulate(points: &[[f32; 2]]) -> Mesh {
    let mut vertices = Vec::new();
    for n in 1..points.len().saturating_sub(1) {
        for p in [points[0], points[n], points[n + 1]] {
            vertices.extend_from_slice(&p);
        }
    }
    Mesh { vertices }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fans_a_convex_polygon() {
        let quad = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        assert_eq!(triangulate(&quad).vertices.len(), 12);
        assert_eq!(triangulate(&quad[..2]), Mesh::default());
    }
}
