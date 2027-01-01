//! Renames replayed (things-and-players.md 7.6 step 6, ADR 002 "Renames"): nothing at run time
//! reads an id, so renaming every declared id leaves the per-step state hash of a replayed tape
//! unchanged, while `simHash` changes because ids are in the stored simulation projection. It
//! lives in `sim` because `schema` never depends on `sim` (monorepo.md), and reads the rename
//! base from the schema crate's fixtures.

#[cfg(test)]
mod rename {
    use schema::{Recipe, Value, canonical_json, hashes, parse_json, to_binary};
    use sim::{Game, JOIN, Status};
    use std::collections::BTreeSet;
    use std::path::Path;

    const TAPE_STEPS: u8 = 60;

    fn fixture(name: &str) -> String {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/tests/fixtures")
            .join(name);
        std::fs::read_to_string(path).unwrap()
    }

    fn stored(text: &str) -> String {
        Recipe::from_json(text).unwrap().to_json()
    }

    // Rewrites every string equal to a renamed id. The fixture uses each id as a whole string
    // only where it is that id or a reference to it.
    fn renamed(text: &str, renames: &[(&str, &str)]) -> String {
        fn walk(value: &mut Value, renames: &[(&str, &str)]) {
            match value {
                Value::String(s) => {
                    if let Some((_, to)) = renames.iter().find(|(from, _)| from == s) {
                        *s = (*to).to_owned();
                    }
                }
                Value::Array(list) => list.iter_mut().for_each(|v| walk(v, renames)),
                Value::Object(fields) => fields.iter_mut().for_each(|(_, v)| walk(v, renames)),
                _ => {}
            }
        }
        let mut doc = parse_json(text).unwrap();
        walk(&mut doc, renames);
        canonical_json(&doc)
    }

    // The fixture with its clock started at `start` seconds, so the round runs for more steps.
    fn with_clock(text: &str, start: f64) -> String {
        let mut doc = parse_json(text).unwrap();
        let Value::Object(fields) = &mut doc else {
            panic!("the fixture is not an object");
        };
        let (_, Value::Array(stats)) = fields.iter_mut().find(|(k, _)| k == "stats").unwrap()
        else {
            panic!("the fixture has no stats");
        };
        let Value::Object(clock) = stats.iter_mut().find(|s| s.id() == Some("clock")).unwrap()
        else {
            panic!("the clock is not an object");
        };
        clock.iter_mut().find(|(k, _)| k == "start").unwrap().1 = Value::Number(start);
        canonical_json(&doc)
    }

    // The per-step `hash64()` of a tape that outlasts the round: seat 0 joins at step 0 and steers
    // in a sweep until the clock runs out and the round is lost, and the tape then keeps stepping.
    fn replay(text: &str) -> Vec<u64> {
        let recipe = Recipe::from_json(text).unwrap();
        let binary = to_binary(&recipe).unwrap();
        let mut game = Game::load(&binary, 11).unwrap();
        let mut out = vec![game.hash64()];
        for step in 0u8..TAPE_STEPS {
            if step == 0 {
                game.seat_event(0, JOIN, 0).unwrap();
            }
            let mut pad = [0u8; 16];
            pad[0] = 1;
            pad[4] = step.wrapping_mul(37);
            pad[5] = step.wrapping_mul(11);
            game.pads_mut().copy_from_slice(&pad);
            game.step(1);
            out.push(game.hash64());
        }
        assert_eq!(game.status(), Status::Lost);
        out
    }

    const EVERY_ID: [(&str, &str); 7] = [
        ("runner", "sprinter"),
        ("clock", "timer"),
        ("spare", "extra"),
        ("out-of-time", "time-up"),
        ("steer", "drive"),
        ("meadow", "lawn"),
        ("clock-label", "timer-label"),
    ];

    #[test]
    fn a_rename_keeps_every_step_hash_and_changes_sim_hash() {
        let base = stored(&with_clock(&fixture("rename-base.json"), 9.0));
        let before = replay(&base);
        let distinct: BTreeSet<u64> = before.iter().copied().collect();
        assert!(
            distinct.len() > usize::from(TAPE_STEPS) / 2,
            "only {} distinct step hashes",
            distinct.len()
        );
        assert_eq!(before[before.len() - 1], before[before.len() - 2]);
        for one in EVERY_ID {
            let text = stored(&renamed(&base, &[one]));
            assert_ne!(text, base, "{one:?} changed nothing");
            assert_eq!(
                replay(&text),
                before,
                "renaming {one:?} changed a step hash"
            );
            let (a, b) = (
                hashes(&Recipe::from_json(&base).unwrap()),
                hashes(&Recipe::from_json(&text).unwrap()),
            );
            assert_ne!(a.sim, b.sim, "renaming {one:?} kept simHash");
            assert_ne!(a.version, b.version);
        }
        let all = stored(&renamed(&base, &EVERY_ID));
        assert_eq!(replay(&all), before);
        assert_ne!(
            hashes(&Recipe::from_json(&all).unwrap()).sim,
            hashes(&Recipe::from_json(&base).unwrap()).sim
        );
    }
}
