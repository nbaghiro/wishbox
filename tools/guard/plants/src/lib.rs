//! The clean baseline that plant.sh replaces with one planted violation at a time.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Step {
    pub tick: u32,
}

#[must_use]
pub fn advance(step: Step) -> Step {
    Step {
        tick: step.tick.wrapping_add(1),
    }
}
