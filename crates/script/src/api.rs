//! The API registry: every host function a module may call, with the stack values it takes and
//! returns, the fuel it costs, what it may change and the need it goes through. A module built
//! for another API major doesn't load. `packages/mechanics` holds the same table for the
//! compiler, by id.

/// What a call may change, which the verifier's capability rules read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effect {
    /// Computes from its arguments alone.
    Pure,
    /// Reads the game.
    Read,
    /// Changes the game, a module's state or a random stream.
    Write,
    /// Changes the game in a way that can reward a player: a score, a spawn (C8).
    Reward,
    /// Sets the handled body's steering, the output of `onSteer`.
    Steer,
}

/// One host function.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ApiEntry {
    pub id: u16,
    pub name: &'static str,
    /// Stack values taken, a `Vec3` counting three.
    pub args: u8,
    /// Stack values returned.
    pub(crate) rets: u8,
    pub cost: u32,
    pub(crate) effect: Effect,
    /// The need kind the call goes through (as `Op::Need` numbers it), or 0 for none.
    pub(crate) need: u8,
    /// The access bit the need must declare.
    pub(crate) access: u8,
    /// Which argument is the need.
    pub(crate) need_at: u8,
    /// For a call that returns a list, the values in each element; 0 otherwise.
    pub(crate) list: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Registry {
    pub major: u16,
    pub entries: &'static [ApiEntry],
}

impl Registry {
    #[must_use]
    pub fn get(&self, id: u16) -> Option<&ApiEntry> {
        self.entries.iter().find(|e| e.id == id)
    }
}

/// The need kinds, numbered as `Op::Need` numbers them.
pub(crate) mod kind {
    pub const STAT: u8 = 1;
    pub const SLOT: u8 = 2;
    pub const MACHINE: u8 = 3;
    pub const EVENT: u8 = 4;
    pub const THING: u8 = 5;
    pub const SELECTOR: u8 = 6;
    pub const TAGS: u8 = 7;
    pub const ANCHOR: u8 = 8;
}

const fn call(
    id: u16,
    name: &'static str,
    args: u8,
    rets: u8,
    cost: u32,
    effect: Effect,
) -> ApiEntry {
    ApiEntry {
        id,
        name,
        args,
        rets,
        cost,
        effect,
        need: 0,
        access: 0,
        need_at: 0,
        list: 0,
    }
}

const fn through(e: ApiEntry, need: u8, access: u8, need_at: u8) -> ApiEntry {
    ApiEntry {
        need,
        access,
        need_at,
        ..e
    }
}

const fn listing(e: ApiEntry, width: u8) -> ApiEntry {
    ApiEntry { list: width, ..e }
}

use Effect::{Pure, Read, Reward, Steer, Write};
use kind::{ANCHOR, EVENT, MACHINE, SELECTOR, SLOT, STAT, TAGS, THING};

const ENTRIES: [ApiEntry; 62] = [
    call(1, "step", 0, 1, 1, Read),
    call(2, "min", 2, 1, 1, Pure),
    call(3, "max", 2, 1, 1, Pure),
    through(call(10, "stat.get", 2, 1, 2, Read), STAT, 1, 0),
    through(call(11, "stat.change", 3, 0, 4, Reward), STAT, 2, 0),
    through(call(12, "stat.set", 3, 0, 4, Reward), STAT, 4, 0),
    through(call(13, "stat.move", 4, 0, 6, Reward), STAT, 8, 0),
    listing(
        through(call(14, "slot.items", 2, 1, 4, Read), SLOT, 1, 1),
        1,
    ),
    through(call(15, "slot.count", 2, 1, 2, Read), SLOT, 1, 1),
    through(call(16, "slot.has", 3, 1, 2, Read), SLOT, 1, 1),
    through(call(17, "slot.put", 3, 1, 4, Write), SLOT, 2, 1),
    through(call(18, "slot.take", 2, 1, 4, Write), SLOT, 4, 1),
    through(call(19, "slot.consume", 2, 0, 6, Write), SLOT, 8, 1),
    through(call(20, "machine.is", 3, 1, 2, Read), MACHINE, 1, 1),
    through(call(21, "machine.timeIn", 2, 1, 2, Read), MACHINE, 1, 1),
    through(call(22, "machine.set", 3, 0, 4, Write), MACHINE, 2, 1),
    through(call(23, "emit", 6, 0, 4, Write), EVENT, 2, 0),
    listing(
        through(call(24, "thing.all", 1, 1, 4, Read), THING, 1, 0),
        1,
    ),
    through(call(25, "thing.count", 1, 1, 2, Read), THING, 1, 0),
    through(call(26, "spawn", 4, 1, 8, Reward), THING, 2, 0),
    through(call(27, "remove", 2, 0, 4, Write), THING, 4, 0),
    through(call(28, "select", 2, 1, 4, Read), SELECTOR, 1, 1),
    through(call(29, "tag.indexIn", 2, 1, 2, Read), TAGS, 1, 1),
    listing(
        through(call(30, "anchor.points", 1, 1, 4, Read), ANCHOR, 1, 0),
        3,
    ),
    call(31, "say", 5, 0, 2, Write),
    call(32, "pos", 1, 3, 2, Read),
    call(33, "steer.towards", 3, 1, 1, Steer),
    call(34, "steer.away", 3, 1, 1, Steer),
    call(35, "steer.hold", 0, 1, 1, Steer),
    call(36, "steer.none", 0, 1, 1, Steer),
    call(37, "move.impulse", 4, 0, 2, Write),
    call(38, "move.channel", 5, 0, 2, Write),
    call(39, "move.override", 4, 0, 2, Write),
    call(40, "move.towards", 5, 0, 2, Write),
    call(41, "move.teleport", 4, 0, 2, Write),
    call(42, "move.tween", 5, 0, 2, Write),
    call(43, "move.moveCells", 4, 0, 2, Write),
    call(44, "move.busy", 1, 1, 1, Read),
    call(45, "grid.dirOf", 1, 1, 1, Pure),
    call(46, "grid.cellOf", 1, 1, 1, Read),
    call(47, "grid.step", 2, 1, 1, Pure),
    call(48, "grid.open", 1, 1, 2, Read),
    call(49, "vec.of", 3, 3, 1, Pure),
    call(50, "vec.distance", 6, 1, 2, Pure),
    call(51, "vec.lerp", 7, 3, 2, Pure),
    call(52, "vec.add", 6, 3, 1, Pure),
    call(53, "vec.sub", 6, 3, 1, Pure),
    call(54, "vec.scale", 4, 3, 1, Pure),
    call(55, "vec.length", 3, 1, 2, Pure),
    listing(call(56, "contacts.on", 1, 1, 4, Read), 1),
    call(57, "owner", 1, 1, 1, Read),
    call(58, "dt", 0, 1, 1, Pure),
    call(59, "random.int", 3, 1, 2, Write),
    call(60, "random.num", 1, 1, 2, Write),
    call(61, "math.sin", 1, 1, 4, Pure),
    call(62, "math.cos", 1, 1, 4, Pure),
    call(63, "math.sqrt", 1, 1, 2, Pure),
    call(64, "math.abs", 1, 1, 1, Pure),
    call(65, "math.floor", 1, 1, 1, Pure),
    call(66, "math.min", 2, 1, 1, Pure),
    call(67, "math.max", 2, 1, 1, Pure),
    call(68, "math.clamp", 3, 1, 1, Pure),
];

static REGISTRY: Registry = Registry {
    major: 1,
    entries: &ENTRIES,
};

#[must_use]
pub fn api_registry() -> &'static Registry {
    &REGISTRY
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_entries_by_id() {
        let r = api_registry();
        assert_eq!(r.major, 1);
        assert_eq!(r.get(2).map(|e| e.name), Some("min"));
        assert_eq!(r.get(9), None);
    }
}
