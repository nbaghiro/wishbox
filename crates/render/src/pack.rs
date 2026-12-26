//! Pack look parts per tier: how much detail a device draws.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tier {
    Low,
    High,
}

impl Tier {
    /// Whether characters get their face parts at this tier.
    #[must_use]
    pub fn faces(self) -> bool {
        match self {
            Tier::Low => false,
            Tier::High => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_faces_only_on_high() {
        assert!(Tier::High.faces());
        assert!(!Tier::Low.faces());
    }
}
