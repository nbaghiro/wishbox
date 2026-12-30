//! The registered atoms: closed sets with explicit discriminants (A7), so a stored number never
//! changes meaning when a variant is added.

macro_rules! atoms {
    ($name:ident { $($variant:ident = $value:literal => $text:literal,)+ }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
        #[repr(u8)]
        pub enum $name {
            $($variant = $value,)+
        }

        impl $name {
            pub const ALL: &'static [$name] = &[$($name::$variant,)+];

            /// The variant a stored name means.
            #[must_use]
            pub fn from_name(name: &str) -> Option<$name> {
                match name {
                    $($text => Some($name::$variant),)+
                    _ => None,
                }
            }

            /// The variant a stored discriminant means.
            #[must_use]
            pub fn from_u8(value: u8) -> Option<$name> {
                match value {
                    $($value => Some($name::$variant),)+
                    _ => None,
                }
            }

            #[must_use]
            pub fn name(self) -> &'static str {
                match self {
                    $($name::$variant => $text,)+
                }
            }
        }
    };
}

// Physics modes (kernel-contracts.md 3). The M4 modes and Rapier keep their numbers but
// answer "not ready yet".
atoms! {
    ModeId {
        None = 0 => "none",
        Path = 1 => "path",
        Grid = 2 => "grid",
        Plat2d = 3 => "plat2d",
        Free2d = 4 => "free2d",
        Char3d = 5 => "char3d",
        Vehicle = 6 => "vehicle",
        Forces = 7 => "forces",
        Ballistic = 8 => "ballistic",
        Rigid = 9 => "rigid",
        Rope = 10 => "rope",
        Rapier2d = 11 => "rapier2d",
        Rapier3d = 12 => "rapier3d",
    }
}

// Rule trigger events (rules.md 4.2).
atoms! {
    EventKind {
        StatZero = 1 => "stat-zero",
        StatMax = 2 => "stat-max",
        StatChanged = 3 => "stat-changed",
        Touch = 4 => "touch",
        Collect = 5 => "collect",
        Timer = 6 => "timer",
        SeatJoin = 7 => "seat-join",
        SeatLeave = 8 => "seat-leave",
    }
}

// Rule actions (rules.md 3).
atoms! {
    ActKind {
        Win = 1 => "win",
        Lose = 2 => "lose",
        Add = 3 => "add",
        Set = 4 => "set",
        Remove = 5 => "remove",
        Spawn = 6 => "spawn",
    }
}

// Who owns a stat or a state machine.
atoms! {
    OwnerKind {
        Game = 0 => "game",
        Team = 1 => "team",
        Player = 2 => "player",
        Instance = 3 => "instance",
    }
}

// Space kinds (kernel-contracts.md 2.6).
atoms! {
    SpaceKind {
        Free = 0 => "free",
        Tiles = 1 => "tiles",
        Path = 2 => "path",
        Heightfield = 3 => "heightfield",
        Lanes = 4 => "lanes",
        Rooms = 5 => "rooms",
        Board = 6 => "board",
        Planet = 7 => "planet",
    }
}

// Control schemes (ui-and-brand.md 2.9).
atoms! {
    Scheme {
        Character = 1 => "character",
        Pointer = 2 => "pointer",
        Buttons = 3 => "buttons",
        Choose = 4 => "choose",
    }
}

// How the outcome is decided (things-and-players.md 6).
atoms! {
    Sides {
        Solo = 0 => "solo",
        Together = 1 => "together",
        EachPlayer = 2 => "each-player",
        Teams = 3 => "teams",
    }
}

// Look shapes a thing can take before parts art exists.
atoms! {
    ShapeKind {
        Box = 1 => "box",
        Ball = 2 => "ball",
        Capsule = 3 => "capsule",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_every_atom_by_name_and_number() {
        for mode in ModeId::ALL {
            assert_eq!(ModeId::from_name(mode.name()), Some(*mode));
            assert_eq!(ModeId::from_u8(*mode as u8), Some(*mode));
        }
        for event in EventKind::ALL {
            assert_eq!(EventKind::from_name(event.name()), Some(*event));
            assert_eq!(EventKind::from_u8(*event as u8), Some(*event));
        }
        for act in ActKind::ALL {
            assert_eq!(ActKind::from_u8(*act as u8), Some(*act));
        }
        for owner in OwnerKind::ALL {
            assert_eq!(OwnerKind::from_name(owner.name()), Some(*owner));
        }
        for kind in SpaceKind::ALL {
            assert_eq!(SpaceKind::from_u8(*kind as u8), Some(*kind));
        }
        for scheme in Scheme::ALL {
            assert_eq!(Scheme::from_name(scheme.name()), Some(*scheme));
        }
        for sides in Sides::ALL {
            assert_eq!(Sides::from_u8(*sides as u8), Some(*sides));
        }
        for shape in ShapeKind::ALL {
            assert_eq!(ShapeKind::from_name(shape.name()), Some(*shape));
        }
        assert_eq!(ModeId::from_name("dims"), None);
        assert_eq!(ModeId::from_u8(200), None);
        assert_eq!(ModeId::Rapier2d as u8, 11);
    }
}
