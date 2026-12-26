//! Ids and ranks (things-and-players.md 7.1 and 7.2).

/// Words no model-written id may take.
pub const RESERVED: [&str; 6] = ["hero", "self", "other", "viewer", "game", "none"];

/// Whether `id` matches `^[a-z][a-z0-9-]{0,31}$`, or `mod:` plus that, and isn't reserved.
#[must_use]
pub fn is_id(id: &str) -> bool {
    let bare = id.strip_prefix("mod:").unwrap_or(id);
    let mut chars = bare.chars();
    let first_ok = chars.next().is_some_and(|c| c.is_ascii_lowercase());
    first_ok
        && bare.len() <= 32
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        && !RESERVED.contains(&bare)
}

/// Whether `rank` is in the rank alphabet: one to 32 lower-case letters and digits.
#[must_use]
pub fn is_rank(rank: &str) -> bool {
    !rank.is_empty()
        && rank.len() <= 32
        && rank
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}

const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";

fn digit(c: u8) -> usize {
    DIGITS.iter().position(|&d| d == c).unwrap_or(0)
}

/// A rank strictly between `before` and `after`, either of which may be absent (the start or end
/// of the collection). Ranks compare as strings.
#[must_use]
pub fn rank_between(before: Option<&str>, after: Option<&str>) -> String {
    let low = before.unwrap_or("").as_bytes();
    let high = after.map(str::as_bytes);
    let mut out = Vec::new();
    let mut i = 0;
    loop {
        let lo = low.get(i).map_or(0, |&c| digit(c));
        let hi = high.map_or(DIGITS.len(), |h| {
            h.get(i).map_or(DIGITS.len(), |&c| digit(c))
        });
        if hi > lo + 1 {
            out.push(DIGITS[lo.midpoint(hi)]);
            break;
        }
        out.push(DIGITS[lo]);
        i += 1;
    }
    out.iter().map(|&b| char::from(b)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_ids() {
        assert!(is_id("goose"));
        assert!(is_id("out-of-time"));
        assert!(is_id("mod:ice-slide"));
        assert!(!is_id("Goose"));
        assert!(!is_id("1st"));
        assert!(!is_id("hero"));
        assert!(!is_id(""));
        assert!(!is_id(&"a".repeat(33)));
    }

    #[test]
    fn checks_ranks() {
        assert!(is_rank("a0"));
        assert!(is_rank("b"));
        assert!(!is_rank(""));
        assert!(!is_rank("A"));
    }

    #[test]
    fn allocates_ranks_between() {
        let first = rank_between(None, None);
        let before = rank_between(None, Some(&first));
        let after = rank_between(Some(&first), None);
        let mid = rank_between(Some(&first), Some(&after));
        assert!(before < first && first < mid && mid < after);
        let tight = rank_between(Some("a0"), Some("a1"));
        assert!("a0" < tight.as_str() && tight.as_str() < "a1");
    }
}
