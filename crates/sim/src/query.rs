//! Queries the host may make between steps (abi-v1.md 11): read-only views of the world.

use crate::math::Vec3;
use crate::modes::collide::overlaps;
use crate::step::Game;

/// The query kinds.
pub const COUNT: u32 = 1;
pub const POINT: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QueryError {
    BadKind,
}

/// Runs a query: `COUNT` gives the live instances of template `arg`; `POINT` gives the key of
/// the first live instance whose box holds the point `at`, or `u32::MAX`.
///
/// # Errors
///
/// `BadKind` for a kind this build doesn't answer.
pub fn query(game: &Game, kind: u32, arg: u32, at: Vec3) -> Result<u32, QueryError> {
    let world = game.world();
    match kind {
        COUNT => Ok(u32::try_from(
            crate::refs::of_template(world, u16::try_from(arg).unwrap_or(u16::MAX)).len(),
        )
        .unwrap_or(u32::MAX)),
        POINT => Ok(world
            .alive()
            .find(|i| overlaps(i.pos.load(), i.half.load(), at, Vec3::ZERO))
            .map_or(u32::MAX, |i| i.key)),
        _ => Err(QueryError::BadKind),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_and_picks_instances() {
        let json = include_str!("../../../harness/corpus/recipes/skeleton.json");
        let binary = schema::to_binary(&schema::Recipe::from_json(json).unwrap()).unwrap();
        let game = Game::load(&binary, 1).unwrap();
        assert_eq!(query(&game, COUNT, 0, Vec3::ZERO), Ok(1));
        assert_eq!(query(&game, POINT, 0, Vec3::ZERO), Ok(0));
        assert_eq!(
            query(&game, POINT, 0, Vec3::new(9.0, 0.0, 0.0)),
            Ok(u32::MAX)
        );
        assert_eq!(query(&game, 9, 0, Vec3::ZERO), Err(QueryError::BadKind));
    }
}
