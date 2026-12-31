//! Renames (things-and-players.md 7.6 step 6, ADR 002 "Renames"): nothing at run time reads an
//! id, so renaming every declared id leaves the per-step state hash of a replayed tape unchanged,
//! while `simHash` changes because ids are in the stored simulation projection. For the Slots and
//! Graph blocks (slots-and-graphs.md 12, S14 and R11) renaming every Slots block, combine rule,
//! node and edge changes `simHash` and never moves an element, since they are stored in rank
//! order, and a recipe holding them stays a load error (A7) until the simulation runs them.

#[cfg(test)]
mod rename {
    use schema::{
        BinaryError, Recipe, Value, canonical_json, hashes, parse_json, to_binary, validate,
    };
    use sim::{Game, JOIN};
    use std::path::Path;

    fn fixture(name: &str) -> String {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures")
            .join(name);
        std::fs::read_to_string(path).unwrap()
    }

    fn stored(text: &str) -> String {
        Recipe::from_json(text).unwrap().to_json()
    }

    // Rewrites every string equal to a renamed id. The fixtures use each id as a whole string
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

    // The per-step `hash64()` of a short tape: seat 0 joins at step 0 and steers in a sweep.
    fn replay(text: &str) -> Vec<u64> {
        let recipe = Recipe::from_json(text).unwrap();
        let binary = to_binary(&recipe).unwrap();
        let mut game = Game::load(&binary, 11).unwrap();
        let mut out = vec![game.hash64()];
        for step in 0u8..40 {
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
        let base = stored(&fixture("rename-base.json"));
        let before = replay(&base);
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

    // The rename base with a player pouch holding a combine rule, a game shelf, the three
    // templates the rule names, and a game graph with a timed edge and a condition edge.
    fn with_slots_and_graph() -> String {
        let mut doc = parse_json(&fixture("rename-base.json")).unwrap();
        let Value::Object(fields) = &mut doc else {
            panic!("not an object");
        };
        let mut set = |key: &str, value: &str| {
            let at = fields.iter_mut().find(|(k, _)| k == key).unwrap();
            at.1 = parse_json(value).unwrap();
        };
        set(
            "things",
            r#"[
                { "id": "runner", "rank": "h", "count": "per-seat",
                  "start": { "anchor": "seat-starts" }, "tags": ["runner"],
                  "body": { "mode": "free2d", "r": 0.5, "speed": 4 }, "look": { "shape": "box" } },
                { "id": "string", "rank": "m", "tags": ["string"],
                  "body": { "mode": "free2d", "r": 0.3, "speed": 1 }, "look": { "shape": "box" } },
                { "id": "magnet", "rank": "q", "tags": ["magnet"],
                  "body": { "mode": "free2d", "r": 0.3, "speed": 1 }, "look": { "shape": "box" } },
                { "id": "line", "rank": "t", "tags": ["line"],
                  "body": { "mode": "free2d", "r": 0.3, "speed": 1 }, "look": { "shape": "box" } }
            ]"#,
        );
        set(
            "slots",
            r#"[
                { "id": "pouch", "rank": "h", "on": { "kind": "player" }, "capacity": 4,
                  "combine": [ { "id": "string-with-magnet", "rank": "h",
                                 "a": "string", "b": "magnet", "makes": "line" } ] },
                { "id": "shelf", "rank": "m", "on": { "kind": "game" }, "capacity": 2 }
            ]"#,
        );
        set(
            "graphs",
            r#"[
                { "id": "trail", "rank": "h", "on": { "kind": "game" }, "start": "camp",
                  "nodes": [
                      { "id": "camp", "rank": "h" },
                      { "id": "ridge", "rank": "m" },
                      { "id": "summit", "rank": "t", "kind": "ending" }
                  ],
                  "edges": [
                      { "id": "camp-to-ridge", "rank": "h", "from": "camp", "to": "ridge",
                        "after": 0.5 },
                      { "id": "ridge-to-summit", "rank": "m", "from": "ridge", "to": "summit",
                        "if": "spare > 2" }
                  ] }
            ]"#,
        );
        let text = canonical_json(&doc);
        validate(&Recipe::from_json(&text).unwrap()).unwrap();
        stored(&text)
    }

    const SLOTS_IDS: [(&str, &str); 3] = [
        ("pouch", "satchel"),
        ("shelf", "rack"),
        ("string-with-magnet", "lure"),
    ];

    const GRAPH_IDS: [(&str, &str); 6] = [
        ("trail", "path"),
        ("camp", "zz-camp"),
        ("ridge", "aa-ridge"),
        ("summit", "aa-summit"),
        ("camp-to-ridge", "edge-2"),
        ("ridge-to-summit", "edge-1"),
    ];

    fn loaded(text: &str) -> Result<Vec<u8>, BinaryError> {
        to_binary(&Recipe::from_json(text).unwrap())
    }

    fn without(text: &str, section: &str) -> String {
        let mut doc = parse_json(text).unwrap();
        let Value::Object(fields) = &mut doc else {
            panic!("not an object");
        };
        let at = fields.iter_mut().find(|(k, _)| k == section).unwrap();
        at.1 = Value::Array(Vec::new());
        canonical_json(&doc)
    }

    // S14: rename every Slots block and combine rule; R11: rename every node and edge. This
    // build's simulation doesn't run Slots blocks or graphs, so by A7 a recipe that holds them
    // is a load error, never a game that runs without them, before a rename and after it. The
    // replayed `hash64()` half of S14 and R11 needs the simulation that runs them.
    #[test]
    fn renaming_slots_and_graph_ids_changes_sim_hash_and_still_refuses_to_load() {
        let base = with_slots_and_graph();
        let mut every = SLOTS_IDS.to_vec();
        every.extend(GRAPH_IDS);
        for renames in [&SLOTS_IDS[..], &GRAPH_IDS[..], &every[..]] {
            let text = stored(&renamed(&base, renames));
            assert_ne!(text, base, "{renames:?} changed nothing");
            assert_ne!(
                hashes(&Recipe::from_json(&base).unwrap()).sim,
                hashes(&Recipe::from_json(&text).unwrap()).sim,
                "renaming {renames:?} kept simHash"
            );
            assert_eq!(
                loaded(&without(&text, "graphs")),
                Err(BinaryError::Unsupported { section: "slots" }),
                "{renames:?}"
            );
            assert_eq!(
                loaded(&without(&text, "slots")),
                Err(BinaryError::Unsupported { section: "graphs" }),
                "{renames:?}"
            );
            assert!(
                matches!(loaded(&text), Err(BinaryError::Unsupported { .. })),
                "{renames:?}"
            );
        }
        let neither = without(&without(&base, "slots"), "graphs");
        assert!(
            loaded(&neither).is_ok(),
            "the rest of the recipe didn't load"
        );
    }

    #[test]
    fn a_rename_never_changes_a_rank() {
        let base = stored(&fixture("rename-base.json"));
        let all = stored(&renamed(&base, &EVERY_ID));
        let ranks = |text: &str| {
            let doc = parse_json(text).unwrap();
            let mut out = Vec::new();
            for key in ["things", "stats", "rules", "controls"] {
                for e in doc.get(key).and_then(Value::as_array).unwrap() {
                    out.push(canonical_json(e.get("rank").unwrap()));
                }
            }
            out
        };
        assert_eq!(ranks(&base), ranks(&all));
    }

    // The stored form after a rename is the old stored form with the ids rewritten in place.
    fn rename_in_place(name: &str, renames: &[(&str, &str)]) {
        let base = stored(&fixture(name));
        let moved = renamed(&base, renames);
        let again = stored(&moved);
        assert_eq!(
            again,
            Recipe::from_json(&moved).unwrap().to_json(),
            "{name} isn't a fixed point"
        );
        assert_eq!(
            again, moved,
            "renaming {renames:?} in {name} moved an element"
        );
        assert_ne!(
            hashes(&Recipe::from_json(&base).unwrap()).sim,
            hashes(&Recipe::from_json(&again).unwrap()).sim,
            "renaming {renames:?} in {name} kept simHash"
        );
        let back: Vec<(&str, &str)> = renames.iter().map(|(a, b)| (*b, *a)).collect();
        assert_eq!(stored(&renamed(&again, &back)), base);
    }

    #[test]
    fn renaming_every_slots_block_and_combine_rule_moves_nothing() {
        rename_in_place(
            "night-library.json",
            &[
                ("pouch", "satchel-pouch"),
                ("shelf", "rack"),
                ("string-with-magnet", "lure"),
            ],
        );
    }

    #[test]
    fn renaming_every_node_and_edge_moves_nothing() {
        let nodes = [
            "hall",
            "stacks",
            "cellar",
            "searching",
            "bright",
            "dim",
            "caught",
            "dark",
            "idle",
            "ask",
            "fetching",
            "done",
        ];
        let edges = [
            "hall-to-stacks",
            "stacks-to-hall",
            "hall-to-cellar",
            "cellar-to-hall",
            "searching-to-bright",
            "searching-to-dim",
            "searching-to-caught",
            "searching-to-dark",
            "idle-to-ask",
            "ask-to-fetching",
            "ask-to-idle",
            "fetching-to-done",
        ];
        let node_names: Vec<String> = nodes.iter().map(|n| format!("zz-{n}")).collect();
        let edge_names: Vec<String> = (0..edges.len()).map(|n| format!("edge-{n}")).collect();
        let mut renames: Vec<(&str, &str)> = nodes
            .iter()
            .zip(&node_names)
            .map(|(a, b)| (*a, b.as_str()))
            .collect();
        renames.extend(edges.iter().zip(&edge_names).map(|(a, b)| (*a, b.as_str())));
        rename_in_place("night-library.json", &renames);
        rename_in_place(
            "night-library.json",
            &[("rooms", "aa-rooms"), ("story", "aa-story")],
        );
    }

    #[test]
    fn renaming_states_and_rules_in_the_goose_game_moves_nothing() {
        rename_in_place(
            "goose-solo.json",
            &[
                ("goose-mind", "aa-mind"),
                ("sneak", "aa-sneak"),
                ("dazed", "zz-dazed"),
                ("pick", "zz-pick"),
                ("steal", "aa-steal"),
                ("carrying", "aa-carrying"),
            ],
        );
    }
}
