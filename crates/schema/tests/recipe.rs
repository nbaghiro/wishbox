//! The stored recipe types of build-plan.md 3.1 and ADR 002, read through JSON: corpus and fixture
//! recipes round-trip, drafts become the stored forms (condition trees, selector objects, text ids,
//! generated ids, ranks in written order), `dims` is rejected (E9), canonical storage ignores the
//! written order (E1), and the Slots and Graph shapes are those of slots-and-graphs.md 11.

#[cfg(test)]
mod recipe {
    use schema::{
        BinaryCount, BinaryRecipe, Recipe, Scheme, Segment, ValidationCode, ValidationError, Value,
        canonical_json, hashes, is_id, is_rank, parse_json, rank_between, to_binary, validate,
        visible_text,
    };
    use std::path::{Path, PathBuf};

    const FIXTURES: [&str; 6] = [
        "goose-solo-draft.json",
        "goose-solo.json",
        "ember-hill.json",
        "night-library.json",
        "hill-3d.json",
        "rename-base.json",
    ];

    fn root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf()
    }

    fn fixture(name: &str) -> String {
        std::fs::read_to_string(root().join("tests/fixtures").join(name)).unwrap()
    }

    fn corpus() -> Vec<(String, String)> {
        let dir = root().join("../../harness/corpus/recipes");
        let mut names: Vec<PathBuf> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.extension().is_some_and(|x| x == "json"))
            .collect();
        names.sort();
        assert_ne!(names.len(), 0);
        names
            .into_iter()
            .map(|p| {
                let name = p.file_name().unwrap().to_string_lossy().into_owned();
                (name, std::fs::read_to_string(p).unwrap())
            })
            .collect()
    }

    fn stored(text: &str) -> Value {
        parse_json(&Recipe::from_json(text).unwrap().to_json()).unwrap()
    }

    fn accepted(value: &Value) -> bool {
        Recipe::from_json(&canonical_json(value)).is_ok_and(|r| validate(&r).is_ok())
    }

    fn json(text: &str) -> Value {
        parse_json(text).unwrap()
    }

    fn get<'a>(value: &'a Value, key: &str) -> &'a Value {
        value
            .get(key)
            .unwrap_or_else(|| panic!("no field {key} in {}", canonical_json(value)))
    }

    fn items(value: &Value) -> &[Value] {
        value.as_array().unwrap()
    }

    fn by_id<'a>(collection: &'a Value, id: &str) -> &'a Value {
        items(collection)
            .iter()
            .find(|e| e.id() == Some(id))
            .unwrap_or_else(|| panic!("no element {id}"))
    }

    fn ids(collection: &Value) -> Vec<&str> {
        items(collection).iter().map(|e| e.id().unwrap()).collect()
    }

    fn at<'a>(value: &'a Value, path: &[&str]) -> &'a Value {
        let mut here = value;
        for step in path {
            here = match step.strip_prefix('#') {
                Some(id) => by_id(here, id),
                None => get(here, step),
            };
        }
        here
    }

    fn same(left: &Value, right_json: &str) {
        assert_eq!(canonical_json(left), canonical_json(&json(right_json)));
    }

    fn field_mut<'a>(value: &'a mut Value, key: &str) -> &'a mut Value {
        let Value::Object(fields) = value else {
            panic!("not an object");
        };
        if !fields.iter().any(|(k, _)| k == key) {
            fields.push((key.to_owned(), Value::Null));
        }
        fields
            .iter_mut()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v)
            .unwrap()
    }

    fn at_mut<'a>(value: &'a mut Value, path: &[&str]) -> &'a mut Value {
        let mut here = value;
        for step in path {
            here = match step.strip_prefix('#') {
                Some(id) => {
                    let Value::Array(list) = here else {
                        panic!("not a collection");
                    };
                    list.iter_mut().find(|e| e.id() == Some(id)).unwrap()
                }
                None => field_mut(here, step),
            };
        }
        here
    }

    fn push(value: &mut Value, path: &[&str], element: &str) {
        let Value::Array(list) = at_mut(value, path) else {
            panic!("not a list");
        };
        list.push(json(element));
    }

    fn remove_field(value: &mut Value, path: &[&str], key: &str) {
        let Value::Object(fields) = at_mut(value, path) else {
            panic!("not an object");
        };
        fields.retain(|(k, _)| k != key);
    }

    fn skeleton() -> Value {
        json(&fixture("rename-base.json"))
    }

    // The skeleton with a pouch, a talk graph answered by a choose Control, and a panel on it.
    fn with_slots_and_graph() -> Value {
        let mut doc = skeleton();
        push(
            &mut doc,
            &["slots"],
            r#"{ "id": "pouch", "rank": "h", "on": { "kind": "player" }, "capacity": 4 }"#,
        );
        push(
            &mut doc,
            &["graphs"],
            r#"{ "id": "talk", "rank": "h", "on": { "kind": "game" }, "start": "ask",
                "nodes": [
                    { "id": "ask", "rank": "h", "kind": "choice" },
                    { "id": "yes", "rank": "m", "kind": "ending" },
                    { "id": "no", "rank": "t", "kind": "ending" }
                ],
                "edges": [
                    { "id": "ask-to-yes", "rank": "h", "from": "ask", "to": "yes", "text": "say-yes" },
                    { "id": "ask-to-no", "rank": "m", "from": "ask", "to": "no", "text": "say-no" }
                ] }"#,
        );
        push(
            &mut doc,
            &["controls"],
            r#"{ "id": "answer", "rank": "m", "scheme": "choose", "player": "each", "graph": "talk" }"#,
        );
        push(
            &mut doc,
            &["view", "panels"],
            r#"{ "id": "panel", "rank": "h", "widget": "panel", "graph": "talk" }"#,
        );
        push(&mut doc, &["text"], r#"{ "id": "say-yes", "text": "Yes" }"#);
        push(&mut doc, &["text"], r#"{ "id": "say-no", "text": "No" }"#);
        doc
    }

    fn every_string<'a>(value: &'a Value, out: &mut Vec<&'a str>) {
        match value {
            Value::String(s) => out.push(s),
            Value::Array(list) => list.iter().for_each(|v| every_string(v, out)),
            Value::Object(fields) => fields.iter().for_each(|(_, v)| every_string(v, out)),
            _ => {}
        }
    }

    // Every field of `input` is kept at the same place in `output`; keyed elements match by id.
    fn kept(input: &Value, output: &Value, path: &str) {
        match (input, output) {
            (Value::Object(fields), Value::Object(_)) => {
                for (k, v) in fields {
                    let there = output
                        .get(k)
                        .unwrap_or_else(|| panic!("{path}.{k} was dropped"));
                    kept(v, there, &format!("{path}.{k}"));
                }
            }
            (Value::Array(list), Value::Array(out)) => {
                assert_eq!(list.len(), out.len(), "{path} changed length");
                for (n, v) in list.iter().enumerate() {
                    match v.id() {
                        Some(id) => kept(v, by_id(output, id), &format!("{path}[{id}]")),
                        None => kept(v, &out[n], &format!("{path}[{n}]")),
                    }
                }
            }
            _ => assert_eq!(
                canonical_json(input),
                canonical_json(output),
                "{path} changed"
            ),
        }
    }

    #[test]
    fn corpus_recipes_round_trip() {
        for (name, text) in corpus() {
            let recipe = Recipe::from_json(&text).unwrap();
            assert!(validate(&recipe).is_ok(), "{name} doesn't validate");
            let once = recipe.to_json();
            let twice = Recipe::from_json(&once).unwrap().to_json();
            assert_eq!(once, twice, "{name}");
            kept(&json(&text), &json(&once), &name);
            assert_eq!(hashes(&recipe), hashes(&Recipe::from_json(&once).unwrap()));
        }
    }

    // The camera kinds of kernel-contracts.md 5.3, which the registry carries (O7).
    const CAMERA_KINDS: [&str; 9] = [
        "side",
        "topDown",
        "fixed",
        "iso",
        "orbit",
        "rail",
        "follow",
        "chase",
        "firstPerson",
    ];

    // The errors whose check needs the registry entries SCH-9 adds (build-plan.md 5.2, SCH-1's
    // row): the action and event atoms, and the control schemes and camera kinds past those the
    // schema names. `follow` is E9's and is never excused.
    fn needs_the_registry(doc: &Value, error: &ValidationError) -> bool {
        match error.code {
            ValidationCode::UnknownAction | ValidationCode::UnknownEvent => true,
            ValidationCode::OutOfDomain => match error.path.0.as_slice() {
                [Segment::Field(section), Segment::Id(id)] if section == "controls" => {
                    let scheme = at(doc, &["controls", &format!("#{id}"), "scheme"]);
                    !Scheme::ALL
                        .iter()
                        .any(|s| scheme.as_str() == Some(s.name()))
                }
                [Segment::Field(view), Segment::Field(camera)]
                    if view == "view" && camera == "camera" =>
                {
                    let kind = at(doc, &["view", "camera", "kind"]).as_str();
                    kind.is_some_and(|k| k != "follow" && CAMERA_KINDS.contains(&k))
                }
                _ => false,
            },
            _ => false,
        }
    }

    #[test]
    fn fixtures_parse_into_the_stored_types_and_round_trip() {
        for text in ["{}", "[1]", "null", r#"{ "format": "wishbox/1" }"#] {
            let recipe = Recipe::from_json(text).unwrap();
            assert!(validate(&recipe).is_err(), "{text} validated");
        }
        for name in FIXTURES {
            let text = fixture(name);
            let recipe = Recipe::from_json(&text).unwrap_or_else(|e| panic!("{name}: {e:?}"));
            let structural: Vec<ValidationError> = validate(&recipe)
                .err()
                .unwrap_or_default()
                .into_iter()
                .filter(|e| !needs_the_registry(recipe.document(), e))
                .collect();
            assert_eq!(structural, [], "{name} doesn't validate");
            let once = recipe.to_json();
            let again = Recipe::from_json(&once).unwrap();
            assert_eq!(once, again.to_json(), "{name} isn't a fixed point");
            assert_eq!(hashes(&recipe), hashes(&again), "{name}");
        }
    }

    #[test]
    fn the_same_draft_gets_the_same_bytes_on_every_thread() {
        for name in FIXTURES {
            let text = fixture(name);
            let here = Recipe::from_json(&text).unwrap().to_json();
            let threads: Vec<_> = (0..4)
                .map(|_| {
                    let text = text.clone();
                    std::thread::spawn(move || Recipe::from_json(&text).unwrap().to_json())
                })
                .collect();
            for t in threads {
                assert_eq!(t.join().unwrap(), here, "{name}");
            }
        }
    }

    #[test]
    fn rejects_a_dims_field() {
        let base = skeleton();
        assert!(accepted(&base));
        for dims in ["2", "3", "\"2d\""] {
            let mut doc = base.clone();
            *field_mut(&mut doc, "dims") = json(dims);
            assert!(!accepted(&doc), "dims {dims} was accepted");
        }
        // A recipe is 3D through its space, its hero's body mode and its camera, never `dims`.
        let mut doc = base;
        *at_mut(&mut doc, &["spaces", "#meadow", "kind"]) = json("\"heightfield\"");
        *at_mut(&mut doc, &["things", "#runner", "body", "mode"]) = json("\"char3d\"");
        *at_mut(&mut doc, &["view", "camera", "kind"]) = json("\"follow\"");
        assert!(accepted(&doc));
        *field_mut(&mut doc, "dims") = json("3");
        assert!(!accepted(&doc));
    }

    // The skeleton with a States block, a start spawner and a game event, in the shapes of
    // build-plan.md 3.1 and things-and-players.md 7.4, 8.3 and 8.4.
    fn with_every_record() -> Value {
        let mut doc = skeleton();
        push(
            &mut doc,
            &["things"],
            r#"{ "id": "crate", "rank": "m", "count": "many", "tags": ["crate"],
                "body": { "mode": "none", "r": 0.5 }, "look": { "shape": "box" } }"#,
        );
        push(
            &mut doc,
            &["states"],
            r#"{ "id": "mood", "rank": "h", "on": { "kind": "game" }, "start": "calm",
                "states": [{ "id": "calm", "rank": "h" }, { "id": "cross", "rank": "m" }],
                "transitions": [] }"#,
        );
        push(
            &mut doc,
            &["spawners"],
            r#"{ "id": "crates", "rank": "h", "make": "crate", "at": "start", "count": 2,
                "where": { "anchor": "seat-starts", "pick": "even" },
                "placed": [{ "id": "crates-1", "at": [2, 0, 1] }, { "id": "crates-2", "at": [3, 0, 1] }] }"#,
        );
        push(&mut doc, &["events"], r#"{ "id": "bumped" }"#);
        doc
    }

    #[test]
    fn rejects_undeclared_keys() {
        let base = with_every_record();
        assert_eq!(errors(&base), []);
        for place in [
            &[][..],
            &["pins"],
            &["meta"],
            &["players"],
            &["players", "seats", "#p1"],
            &["spaces", "#meadow"],
            &["things", "#runner"],
            &["stats", "#clock"],
            &["rules", "#out-of-time"],
            &["states", "#mood"],
            &["states", "#mood", "states", "#calm"],
            &["spawners", "#crates"],
            &["spawners", "#crates", "where"],
            &["spawners", "#crates", "placed", "#crates-1"],
            &["controls", "#steer"],
            &["view"],
            &["view", "camera"],
            &["look"],
            &["events", "#bumped"],
            &["text", "#heading"],
        ] {
            let mut doc = base.clone();
            *field_mut(at_mut(&mut doc, place), "colour") = json("\"red\"");
            assert!(!accepted(&doc), "colour was accepted at {place:?}");
        }
        let mut doc = base.clone();
        *field_mut(at_mut(&mut doc, &["stats", "#clock"]), "hedgehog.apples") = json("1");
        assert!(!accepted(&doc));
        // A States block names its first state `start` and a Spawner its template `make`; the
        // older `initial` and `thing` aren't declared.
        let mut doc = base.clone();
        *field_mut(at_mut(&mut doc, &["states", "#mood"]), "initial") = json("\"calm\"");
        assert!(!accepted(&doc));
        let mut doc = base;
        *field_mut(at_mut(&mut doc, &["spawners", "#crates"]), "thing") = json("\"crate\"");
        assert!(!accepted(&doc));
    }

    #[test]
    fn a_states_block_starts_at_start_and_a_spawner_makes_its_make() {
        let base = with_every_record();
        let mut doc = base.clone();
        *at_mut(&mut doc, &["states", "#mood", "start"]) = json("\"gone\"");
        assert_eq!(
            errors(&doc),
            [(path(&["states", "#mood"]), ValidationCode::DanglingRef)]
        );
        let mut doc = base.clone();
        remove_field(&mut doc, &["states", "#mood"], "start");
        assert!(!accepted(&doc));
        let mut doc = base.clone();
        *at_mut(&mut doc, &["spawners", "#crates", "make"]) = json("\"barrel\"");
        assert_eq!(
            errors(&doc),
            [(path(&["spawners", "#crates"]), ValidationCode::DanglingRef)]
        );
        let mut doc = base;
        remove_field(&mut doc, &["spawners", "#crates"], "make");
        assert_eq!(
            errors(&doc),
            [(path(&["spawners", "#crates"]), ValidationCode::MissingField)]
        );
    }

    // A Spawner's `make` may be a weighted list whose keyed entries each name a template
    // (things-and-players.md 7.1, 7.2 and 8.4), and each one is a reference.
    #[test]
    fn every_entry_of_a_weighted_make_list_names_a_template() {
        let base = with_every_record();
        let mut doc = base.clone();
        *at_mut(&mut doc, &["spawners", "#crates", "make"]) = json(
            r#"[{ "id": "crate", "rank": "h", "make": "crate" },
                { "id": "runner", "rank": "m", "make": "runner" }]"#,
        );
        assert_eq!(errors(&doc), []);
        for missing in [0, 1] {
            let mut doc = base.clone();
            let mut entries = [
                r#"{ "id": "crate", "rank": "h", "make": "crate" }"#,
                r#"{ "id": "runner", "rank": "m", "make": "runner" }"#,
            ];
            entries[missing] = r#"{ "id": "barrel", "rank": "t", "make": "barrel" }"#;
            *at_mut(&mut doc, &["spawners", "#crates", "make"]) =
                json(&format!("[{}, {}]", entries[0], entries[1]));
            assert_eq!(
                errors(&doc),
                [(path(&["spawners", "#crates"]), ValidationCode::DanglingRef)]
            );
        }
    }

    #[test]
    fn a_3d_recipe_round_trips_with_stable_hashes() {
        let text = fixture("hill-3d.json");
        let doc = stored(&text);
        assert_eq!(
            at(&doc, &["spaces", "#hill", "kind"]).as_str(),
            Some("heightfield")
        );
        assert_eq!(
            at(&doc, &["things", "#hedgehog", "body", "mode"]).as_str(),
            Some("char3d")
        );
        assert_eq!(
            at(&doc, &["view", "camera", "kind"]).as_str(),
            Some("follow")
        );
        assert!(doc.get("dims").is_none());
        kept(&json(&text), &doc, "hill-3d");
        let first = hashes(&Recipe::from_json(&text).unwrap());
        let again = hashes(&Recipe::from_json(&canonical_json(&doc)).unwrap());
        assert_eq!(first, again);
        let mut flat = json(&text);
        *at_mut(&mut flat, &["spaces", "#hill", "kind"]) = json("\"free\"");
        *at_mut(&mut flat, &["things", "#hedgehog", "body", "mode"]) = json("\"free2d\"");
        let flat = hashes(&Recipe::from_json(&canonical_json(&flat)).unwrap());
        assert_ne!(first.sim, flat.sim);
        assert_eq!(first.look, flat.look);
    }

    #[test]
    fn draft_conditions_are_stored_as_trees() {
        let doc = stored(&fixture("goose-solo-draft.json"));
        same(
            at(&doc, &["rules", "#steal", "if"]),
            r#"{ "and": [
                { "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind", "state": "sneak" },
                { "cmp": "gt", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } },
                  "r": 0 } ] }"#,
        );
        same(
            at(&doc, &["rules", "#catch", "if"]),
            r#"{ "atom": "in-state", "of": { "sel": "other" }, "machine": "goose-mind", "state": "flee" }"#,
        );
        same(
            at(&doc, &["rules", "#win", "when"]),
            r#"{ "becomes": { "cmp": "ge", "l": { "stat": "apples" }, "r": 10 },
                 "each": { "sel": "each-player" } }"#,
        );
        same(
            at(
                &doc,
                &[
                    "states",
                    "#goose-mind",
                    "transitions",
                    "#wander-to-sneak",
                    "if",
                ],
            ),
            r#"{ "cmp": "ge", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "hero" } } },
                 "r": 2 }"#,
        );
        same(
            at(&doc, &["view", "hud", "#counter-carrying", "when"]),
            r#"{ "cmp": "gt", "l": { "stat": "carrying", "of": { "sel": "thing", "thing": "goose" } },
                 "r": 0 }"#,
        );
        let solo = stored(&fixture("goose-solo.json"));
        let trap = at(&solo, &["rules", "#too-few-left", "when", "becomes"]);
        assert_eq!(get(trap, "cmp").as_str(), Some("lt"));
        same(get(trap, "r"), "10");
    }

    #[test]
    fn draft_selectors_are_stored_as_objects() {
        let doc = stored(&fixture("goose-solo-draft.json"));
        same(
            at(&doc, &["rules", "#pick", "when"]),
            r#"{ "event": "touch", "a": { "sel": "thing", "thing": "hedgehog" },
                 "b": { "sel": "tag", "tag": "apple" } }"#,
        );
        same(
            at(&doc, &["rules", "#pick", "do", "#remove", "target"]),
            r#"{ "sel": "other" }"#,
        );
        same(
            at(&doc, &["rules", "#steal", "do", "#move-stat", "from"]),
            r#"{ "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } }"#,
        );
        same(
            at(
                &doc,
                &[
                    "states",
                    "#goose-mind",
                    "states",
                    "#sneak",
                    "behaviours",
                    "#seek",
                    "target",
                ],
            ),
            r#"{ "sel": "hero" }"#,
        );
        same(
            at(
                &doc,
                &[
                    "states",
                    "#goose-mind",
                    "states",
                    "#flee",
                    "behaviours",
                    "#flee",
                    "prefer",
                ],
            ),
            r#"{ "sel": "thing", "thing": "nest" }"#,
        );
        same(
            at(&doc, &["view", "camera", "follow"]),
            r#"{ "sel": "hero", "of": { "sel": "viewer" } }"#,
        );
        same(
            at(&doc, &["rules", "#catch", "do", "#emit", "self"]),
            r#"{ "sel": "other" }"#,
        );

        let ember = stored(&fixture("ember-hill.json"));
        same(
            at(&ember, &["rules", "#spray", "when"]),
            r#"{ "every": 0.72, "on": { "sel": "thing", "thing": "fern" } }"#,
        );
        same(
            at(&ember, &["rules", "#beetle-down", "when"]),
            r#"{ "event": "stat-zero", "stat": "hp", "of": { "sel": "tag", "tag": "beetle" } }"#,
        );
        let burst = at(&ember, &["rules", "#burst", "do", "#change-stat", "of"]);
        assert_eq!(get(burst, "sel").as_str(), Some("query"));
        assert_eq!(get(burst, "query").as_str(), Some("in-radius"));
        let spray = at(&ember, &["rules", "#spray", "do", "#change-stat", "of"]);
        assert_eq!(get(spray, "sel").as_str(), Some("query"));
        assert_eq!(get(spray, "query").as_str(), Some("nearest"));
        same(
            get(spray, "from"),
            r#"{ "sel": "thing", "thing": "spring" }"#,
        );
        same(
            at(&ember, &["rules", "#bite", "do", "#change-stat", "by"]),
            r#"{ "math": "mul", "args": [-1, { "stat": "bite" }] }"#,
        );
        same(
            at(
                &ember,
                &["rules", "#beetle-down", "do", "#change-stat", "by"],
            ),
            r#"{ "stat": "bounty" }"#,
        );
    }

    #[test]
    fn no_stored_string_holds_an_expression_or_a_path() {
        for name in FIXTURES {
            let mut doc = stored(&fixture(name));
            if let Value::Object(fields) = &mut doc {
                fields.retain(|(k, _)| k != "text");
            }
            let mut strings = Vec::new();
            every_string(&doc, &mut strings);
            for s in strings {
                assert!(
                    !s.chars()
                        .any(|c| matches!(c, ' ' | '(' | ')' | '<' | '>' | '=' | '&' | '|' | '!')),
                    "{name} stores {s:?}"
                );
            }
        }
    }

    #[test]
    fn nested_ids_are_generated_from_the_element_kind() {
        let doc = stored(&fixture("goose-solo-draft.json"));
        assert_eq!(
            ids(at(&doc, &["rules", "#pick", "do"])),
            ["change-stat", "remove", "play-effect"]
        );
        assert_eq!(
            ids(at(&doc, &["rules", "#steal", "do"])),
            ["move-stat", "emit", "say"]
        );
        assert_eq!(
            ids(at(&doc, &["states", "#goose-mind", "transitions"])),
            [
                "wander-to-sneak",
                "sneak-to-flee",
                "flee-to-dazed",
                "dazed-to-wander"
            ]
        );
        assert_eq!(
            ids(at(
                &doc,
                &["states", "#goose-mind", "states", "#sneak", "behaviours"]
            )),
            ["seek"]
        );
        assert_eq!(
            ids(at(&doc, &["view", "hud"])),
            ["counter-apples", "timer-time", "counter-carrying"]
        );

        let ember = stored(&fixture("ember-hill.json"));
        assert_eq!(
            ids(at(&ember, &["things", "#shell", "stats"])),
            ["bite", "bounty", "hp"]
        );
        let rows = at(&ember, &["schedules", "#waves", "rows"]);
        assert_eq!(
            ids(rows),
            [
                "at-1", "at-2", "at-3", "at-4", "at-5", "at-6", "at-7", "at-8"
            ]
        );
        assert_eq!(
            ids(at(rows, &["#at-6", "spawn", "bag"])),
            ["clump", "spark", "ember"]
        );
        assert_eq!(
            ids(at(&ember, &["view", "overlays"])),
            ["choices", "palette"]
        );
        let panels = ids(at(&ember, &["view", "panels"]));
        assert_eq!(panels.len(), 8);
        assert_eq!(panels[0], "panel");
        assert_eq!(panels[1], "panel-2");
        assert_eq!(panels[7], "panel-8");

        let library = stored(&fixture("night-library.json"));
        assert_eq!(
            ids(at(&library, &["graphs", "#rooms", "edges"])),
            [
                "hall-to-stacks",
                "stacks-to-hall",
                "hall-to-cellar",
                "cellar-to-hall"
            ]
        );
        assert_eq!(
            ids(at(&library, &["graphs", "#story", "edges"])),
            [
                "searching-to-bright",
                "searching-to-dim",
                "searching-to-caught",
                "searching-to-dark"
            ]
        );
        assert_eq!(
            ids(at(&library, &["slots", "#pouch", "combine"])),
            ["string-with-magnet"]
        );
        assert_eq!(ids(at(&library, &["slots", "#pouch", "start"])), ["cheese"]);
        assert_eq!(
            ids(at(&library, &["things", "#trolley", "slots"])),
            ["shelf"]
        );
    }

    #[test]
    fn generated_ids_are_deduplicated_and_cut_to_the_grammar() {
        let mut doc = json(&fixture("goose-solo-draft.json"));
        push(
            &mut doc,
            &["states", "#goose-mind", "states", "#sneak", "behaviours"],
            r#"{ "use": "seek", "target": "nest", "speed": 0.5 }"#,
        );
        push(
            &mut doc,
            &["rules", "#pick", "do"],
            r#"{ "act": "remove", "target": "self" }"#,
        );
        let long_a = "a".repeat(20);
        let long_b = "b".repeat(20);
        push(
            &mut doc,
            &["states", "#goose-mind", "states"],
            &format!(r#"{{ "id": "{long_a}", "behaviours": [] }}"#),
        );
        push(
            &mut doc,
            &["states", "#goose-mind", "states"],
            &format!(r#"{{ "id": "{long_b}", "behaviours": [] }}"#),
        );
        push(
            &mut doc,
            &["states", "#goose-mind", "transitions"],
            &format!(r#"{{ "from": "{long_a}", "to": "{long_b}", "on": "stole" }}"#),
        );
        let doc = stored(&canonical_json(&doc));
        assert_eq!(
            ids(at(
                &doc,
                &["states", "#goose-mind", "states", "#sneak", "behaviours"]
            )),
            ["seek", "seek-2"]
        );
        assert_eq!(
            ids(at(&doc, &["rules", "#pick", "do"])),
            ["change-stat", "remove", "play-effect", "remove-2"]
        );
        let cut = format!("{long_a}-to-bbbb");
        assert_eq!(cut.len(), 28);
        let transitions = ids(at(&doc, &["states", "#goose-mind", "transitions"]));
        assert_eq!(transitions.last(), Some(&cut.as_str()));
        assert!(transitions.iter().all(|id| is_id(id)));
    }

    // things-and-players.md 7.2 and modules-and-blocks.md 4.3: a module behaviour entry takes its
    // module's id as its hint, fitted to the id grammar and deduplicated like an atom's.
    #[test]
    fn module_behaviour_entries_are_named_by_their_module() {
        let mut doc = json(&fixture("goose-solo-draft.json"));
        push(
            &mut doc,
            &["modules"],
            r#"{ "id": "mod:lie-in-wait", "rank": "h", "source": "lie-in-wait",
                "on": { "kind": "thing", "thing": "goose" }, "params": [], "bind": [],
                "probes": [] }"#,
        );
        let sneak = ["states", "#goose-mind", "states", "#sneak", "behaviours"];
        push(
            &mut doc,
            &sneak,
            r#"{ "module": "mod:lie-in-wait", "speed": 0.5 }"#,
        );
        push(
            &mut doc,
            &sneak,
            r#"{ "module": "mod:lie-in-wait", "weight": 2 }"#,
        );
        let doc = stored(&canonical_json(&doc));
        assert_eq!(
            ids(at(&doc, &sneak)),
            ["seek", "mod-lie-in-wait", "mod-lie-in-wait-2"]
        );
        assert!(ids(at(&doc, &sneak)).iter().all(|id| is_id(id)));
    }

    // things-and-players.md 7.2 and kernel-contracts.md 2.5: a `collide` entry takes the id its
    // `with` selector names, and its `with` is stored as a selector object.
    #[test]
    fn collide_entries_are_named_by_their_with_selector() {
        let mut doc = skeleton();
        *at_mut(&mut doc, &["things", "#runner", "body", "collide"]) = json(
            r#"[ { "with": "tag:pillow", "response": "block" },
                 { "with": { "sel": "thing", "thing": "goose" }, "response": "block" } ]"#,
        );
        let doc = stored(&canonical_json(&doc));
        let collide = at(&doc, &["things", "#runner", "body", "collide"]);
        assert_eq!(ids(collide), ["goose", "pillow"]);
        same(
            at(collide, &["#pillow", "with"]),
            r#"{ "sel": "tag", "tag": "pillow" }"#,
        );
        same(
            at(collide, &["#goose", "with"]),
            r#"{ "sel": "thing", "thing": "goose" }"#,
        );
    }

    // things-and-players.md 7.2: a HUD entry is `<widget>-<stat>` whether its stat is written as
    // a name or as a stored reference, and a bare stat name is stored as a reference.
    #[test]
    fn hud_ids_come_from_the_widget_and_the_stat() {
        let mut doc = skeleton();
        *at_mut(&mut doc, &["view", "hud"]) = json(
            r#"[ { "widget": "counter", "stat": "spare" },
                 { "widget": "timer", "stat": { "stat": "clock", "of": "game" } } ]"#,
        );
        let doc = stored(&canonical_json(&doc));
        let hud = at(&doc, &["view", "hud"]);
        assert_eq!(ids(hud), ["counter-spare", "timer-clock"]);
        same(
            at(hud, &["#counter-spare", "stat"]),
            r#"{ "stat": "spare" }"#,
        );
        same(
            at(hud, &["#timer-clock", "stat"]),
            r#"{ "stat": "clock", "of": { "sel": "game" } }"#,
        );
    }

    // A draft with no text table gets one for the literal text it writes.
    #[test]
    fn literal_text_starts_a_text_table_when_there_is_none() {
        let mut doc = skeleton();
        remove_field(&mut doc, &[], "text");
        *at_mut(&mut doc, &["meta", "title"]) = json("\"Rename base\"");
        *at_mut(&mut doc, &["stats", "#clock", "label"]) = json("\"Clock\"");
        *at_mut(&mut doc, &["stats", "#spare", "label"]) = json("\"Spare apples\"");
        let doc = stored(&canonical_json(&doc));
        assert_eq!(
            at(&doc, &["stats", "#spare", "label"]).as_str(),
            Some("spare-label")
        );
        assert_eq!(
            at(&doc, &["text", "#clock-label", "text"]).as_str(),
            Some("Clock")
        );
        assert_eq!(
            at(&doc, &["text", "#spare-label", "text"]).as_str(),
            Some("Spare apples")
        );
        let table = ids(get(&doc, "text"));
        assert_eq!(table.len(), 3, "{table:?}");
        assert!(table.is_sorted(), "{table:?}");
    }

    #[test]
    fn model_written_ids_are_required() {
        let base = with_slots_and_graph();
        assert!(accepted(&base));
        let cases: [(&[&str], &str); 5] = [
            (&["rules", "#out-of-time"], "id"),
            (&["things", "#runner"], "id"),
            (&["stats", "#clock"], "id"),
            (&["graphs", "#talk", "nodes", "#yes"], "id"),
            (&["slots", "#pouch"], "id"),
        ];
        for (path, key) in cases {
            let mut doc = base.clone();
            remove_field(&mut doc, path, key);
            assert!(!accepted(&doc), "{path:?} without an id was accepted");
        }
    }

    #[test]
    fn ids_follow_the_grammar_and_the_reserved_words() {
        for good in [
            "goose",
            "out-of-time",
            "a",
            "mod:ice-slide",
            "seek-2",
            &"a".repeat(32),
        ] {
            assert!(is_id(good), "{good}");
        }
        for bad in [
            "hero",
            "Goose",
            "1st",
            "",
            "-a",
            "a_b",
            "a.b",
            "a b",
            &"a".repeat(33),
        ] {
            assert!(!is_id(bad), "{bad:?}");
        }
        for bad in ["hero", "Goose", "goose.apples", "__proto__", "a b"] {
            let mut doc = skeleton();
            *at_mut(&mut doc, &["stats", "#spare", "id"]) = Value::String(bad.to_owned());
            assert!(!accepted(&doc), "stat id {bad:?} was accepted");
        }
        let mut doc = skeleton();
        *at_mut(&mut doc, &["stats", "#spare", "id"]) = json("\"clock\"");
        assert!(!accepted(&doc), "a duplicate stat id was accepted");
    }

    #[test]
    fn ranks_are_allocated_in_written_order_and_unique() {
        let draft = json(&fixture("goose-solo-draft.json"));
        let doc = stored(&fixture("goose-solo-draft.json"));
        let collections: [&[&str]; 8] = [
            &["rules"],
            &["things"],
            &["stats"],
            &["controls"],
            &["spawners"],
            &["rules", "#steal", "do"],
            &["states", "#goose-mind", "transitions"],
            &["states", "#goose-mind", "states"],
        ];
        for path in collections {
            let written: Vec<String> = items(at(&draft, path))
                .iter()
                .map(|e| e.id().map_or_else(String::new, str::to_owned))
                .collect();
            let here = at(&doc, path);
            let ranks: Vec<&str> = items(here)
                .iter()
                .map(|e| get(e, "rank").as_str().unwrap())
                .collect();
            assert!(ranks.iter().all(|r| is_rank(r)), "{path:?}");
            assert!(ranks.windows(2).all(|w| w[0] < w[1]), "{path:?} {ranks:?}");
            if written.iter().all(|id| !id.is_empty()) {
                assert_eq!(ids(here), written, "{path:?}");
            }
        }
        assert_eq!(
            ids(at(&doc, &["rules"])),
            ["pick", "steal", "catch", "stash", "win", "lose"]
        );
    }

    #[test]
    fn equal_ranks_are_rejected() {
        let mut doc = skeleton();
        *at_mut(&mut doc, &["stats", "#spare", "rank"]) = json("\"h\"");
        assert!(!accepted(&doc));
    }

    #[test]
    fn written_order_never_changes_the_stored_form() {
        for name in FIXTURES {
            let once = Recipe::from_json(&fixture(name)).unwrap().to_json();
            let mut doc = json(&once);
            reverse_collections(&mut doc);
            let again = Recipe::from_json(&canonical_json(&doc)).unwrap().to_json();
            assert_eq!(once, again, "{name}");
        }
    }

    // Reverses every keyed collection, leaving opaque values (condition and Num trees) alone.
    fn reverse_collections(value: &mut Value) {
        match value {
            Value::Object(fields) => {
                for (k, v) in fields.iter_mut() {
                    let opaque = matches!(
                        k.as_str(),
                        "if" | "when" | "becomes" | "by" | "to" | "open" | "and" | "or" | "args"
                    ) && !matches!(v, Value::String(_));
                    if !opaque {
                        reverse_collections(v);
                    }
                }
            }
            Value::Array(list) => {
                if list.iter().all(|e| e.id().is_some()) {
                    list.reverse();
                }
                for e in list.iter_mut() {
                    reverse_collections(e);
                }
            }
            _ => {}
        }
    }

    #[test]
    fn rank_allocation_always_finds_room_between_two_neighbours() {
        let mut ranks: Vec<String> = vec![rank_between(None, None)];
        let mut seed: u64 = 0x5eed;
        for _ in 0..600 {
            seed = seed
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            let at = usize::try_from(seed >> 33).unwrap() % (ranks.len() + 1);
            let before = at.checked_sub(1).map(|i| ranks[i].as_str());
            let after = ranks.get(at).map(String::as_str);
            let new = rank_between(before, after);
            assert!(is_rank(&new), "{new}");
            assert!(before.is_none_or(|b| b < new.as_str()), "{before:?} {new}");
            assert!(after.is_none_or(|a| new.as_str() < a), "{new} {after:?}");
            assert_eq!(rank_between(before, after), new);
            ranks.insert(at, new);
        }
        let mut sorted = ranks.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted, ranks);
        let mut first = rank_between(None, None);
        for _ in 0..40 {
            let next = rank_between(None, Some(&first));
            assert!(is_rank(&next) && next < first);
            first = next;
        }
        let mut last = rank_between(None, None);
        for _ in 0..40 {
            let next = rank_between(Some(&last), None);
            assert!(is_rank(&next) && next > last);
            last = next;
        }
    }

    #[test]
    fn literal_text_moves_into_the_text_table() {
        let doc = stored(&fixture("goose-solo-draft.json"));
        assert_eq!(
            at(&doc, &["stats", "#apples", "label"]).as_str(),
            Some("apples-label")
        );
        assert_eq!(
            at(&doc, &["stats", "#carrying", "label"]).as_str(),
            Some("carrying-label")
        );
        assert_eq!(
            at(&doc, &["stats", "#time", "label"]).as_str(),
            Some("time-label")
        );
        assert_eq!(
            at(&doc, &["text", "#apples-label", "text"]).as_str(),
            Some("Apples")
        );
        assert_eq!(
            at(&doc, &["text", "#carrying-label", "text"]).as_str(),
            Some("Apples the goose has")
        );
        assert_eq!(
            at(&doc, &["rules", "#steal", "do", "#say", "text"]).as_str(),
            Some("honk")
        );
        assert_eq!(at(&doc, &["meta", "title"]).as_str(), Some("title"));
        assert_eq!(ids(get(&doc, "text")).len(), 5);

        let recipe = Recipe::from_json(&fixture("goose-solo-draft.json")).unwrap();
        let mut seen: Vec<(String, String)> = visible_text(&recipe)
            .into_iter()
            .map(|t| (t.id, t.text))
            .collect();
        seen.sort();
        let want = [
            ("apples-label", "Apples"),
            ("carrying-label", "Apples the goose has"),
            ("honk", "Honk."),
            ("time-label", "Time"),
            ("title", "Apple Goose"),
        ];
        assert_eq!(
            seen,
            want.map(|(a, b)| (a.to_owned(), b.to_owned())).to_vec()
        );

        let mut draft = json(&fixture("goose-solo-draft.json"));
        *at_mut(&mut draft, &["stats", "#time", "label"]) = json("\"Honk.\"");
        let reused = stored(&canonical_json(&draft));
        assert_eq!(
            at(&reused, &["stats", "#time", "label"]).as_str(),
            Some("honk")
        );
        assert_eq!(ids(get(&reused, "text")).len(), 4);
    }

    #[test]
    fn a_range_accepts_one_number_and_stores_a_pair() {
        let ember = stored(&fixture("ember-hill.json"));
        let row = at(
            &ember,
            &["schedules", "#waves", "rows", "#at-8", "spawn", "bag"],
        );
        same(at(row, &["#boss", "count"]), "[1, 1]");
        same(at(row, &["#boss", "gap"]), "[2.4, 2.4]");
        same(at(row, &["#spark", "count"]), "[3, 5]");
        same(at(row, &["#spark", "gap"]), "[0.4, 0.6]");
    }

    #[test]
    fn value_sets_are_sorted_and_unique() {
        let ember = stored(&fixture("ember-hill.json"));
        same(
            at(&ember, &["things", "#shell", "tags"]),
            r#"["armour", "beetle", "walker"]"#,
        );
        let mut doc = skeleton();
        *at_mut(&mut doc, &["things", "#runner", "tags"]) = json(r#"["runner", "runner"]"#);
        assert!(!accepted(&doc));
    }

    #[test]
    fn layout_provenance_and_start_placements_are_stored() {
        let doc = stored(&fixture("goose-solo.json"));
        same(
            at(&doc, &["spaces", "#garden", "layout"]),
            r#"{ "generator": "gen:garden-yard", "version": "0", "seed": 4,
                 "params": { "size": "medium", "scatter": ["bush", "flowerbed"] } }"#,
        );
        assert!(at(&doc, &["spaces", "#garden"]).get("resolved").is_some());
        let placed = at(&doc, &["spawners", "#apples", "placed"]);
        let want: Vec<String> = (1..=12).map(|n| format!("apples-{n}")).collect();
        let mut got: Vec<&str> = ids(placed);
        got.sort_by_key(|id| id[7..].parse::<u32>().unwrap());
        assert_eq!(got, want);
        same(at(placed, &["#apples-1", "at"]), "[6, 0, 4]");

        let ember = stored(&fixture("ember-hill.json"));
        let cell = at(&ember, &["spaces", "#slope", "cell"]).as_f64().unwrap();
        assert!((cell - 1.33).abs() < 0.01, "{cell}");
    }

    #[test]
    fn cell_is_valid_only_on_a_tile_space() {
        let mut tiles = skeleton();
        *at_mut(&mut tiles, &["spaces", "#meadow", "kind"]) = json("\"tiles\"");
        *at_mut(&mut tiles, &["spaces", "#meadow", "cell"]) = json("2");
        assert!(accepted(&tiles));
        let mut free = skeleton();
        *at_mut(&mut free, &["spaces", "#meadow", "cell"]) = json("2");
        assert!(!accepted(&free));
    }

    #[test]
    fn stat_owner_kinds_are_the_five_objects() {
        let base = skeleton();
        for on in [
            r#"{ "kind": "game" }"#,
            r#"{ "kind": "player" }"#,
            r#"{ "kind": "thing", "thing": "runner" }"#,
            r#"{ "kind": "tag", "tag": "runner" }"#,
        ] {
            let mut doc = base.clone();
            *at_mut(&mut doc, &["stats", "#spare", "on"]) = json(on);
            assert!(accepted(&doc), "{on}");
            same(
                at(&stored(&canonical_json(&doc)), &["stats", "#spare", "on"]),
                on,
            );
        }
        for on in [
            r#""player""#,
            r#"{ "kind": "hero" }"#,
            r#"{ "kind": "thing" }"#,
            r#"{ "kind": "thing", "thing": "nobody" }"#,
            r#"{ "kind": "tag", "tag": "nobody" }"#,
            r#"{ "sel": "self" }"#,
        ] {
            let mut doc = base.clone();
            *at_mut(&mut doc, &["stats", "#spare", "on"]) = json(on);
            assert!(!accepted(&doc), "{on}");
        }
    }

    #[test]
    fn templates_declare_a_count() {
        let base = skeleton();
        let thing = |count: &str, start: bool| {
            let start = if start {
                r#", "start": { "anchor": "seat-starts" }"#
            } else {
                ""
            };
            format!(
                r#"{{ "id": "crate", "rank": "m", "count": {count}{start}, "tags": ["crate"],
                     "body": {{ "mode": "free2d", "r": 0.5, "speed": 4 }}, "look": {{ "shape": "box" }} }}"#
            )
        };
        for (count, start, ok) in [
            (r#""many""#, false, true),
            (r#""one""#, true, true),
            (r#""one""#, false, false),
            ("1", true, false),
            (r#""lots""#, true, false),
        ] {
            let mut doc = base.clone();
            push(&mut doc, &["things"], &thing(count, start));
            assert_eq!(accepted(&doc), ok, "count {count}, start {start}");
        }
        let mut doc = base.clone();
        let mut crate_thing = json(&thing(r#""many""#, false));
        remove_field(&mut crate_thing, &[], "count");
        let Value::Array(things) = at_mut(&mut doc, &["things"]) else {
            panic!("things");
        };
        things.push(crate_thing);
        assert!(accepted(&doc));
    }

    // things-and-players.md 2.1: a "many" template, the default, has no instances until a
    // spawner or `spawn` makes one; a "one" template has one and a "per-seat" template one per
    // joined seat.
    #[test]
    fn a_many_template_starts_with_no_instances() {
        let compiled = |count: Option<&str>| {
            let mut doc = skeleton();
            let count = count.map_or(String::new(), |c| format!(r#""count": {c}, "#));
            push(
                &mut doc,
                &["things"],
                &format!(
                    r#"{{ "id": "crate", "rank": "m", {count}"start": {{ "anchor": "seat-starts" }},
                         "tags": ["crate"], "body": {{ "mode": "free2d", "r": 0.5, "speed": 4 }},
                         "look": {{ "shape": "box" }} }}"#
                ),
            );
            let recipe = Recipe::from_json(&canonical_json(&doc)).unwrap();
            let binary = BinaryRecipe::decode(&to_binary(&recipe).unwrap()).unwrap();
            assert_eq!(binary.templates.len(), 2);
            assert_eq!(
                binary.templates[0].count,
                BinaryCount::PerSeat,
                "the runner"
            );
            binary.templates[1].count
        };
        assert_eq!(compiled(None), BinaryCount::Fixed(0), "count left out");
        assert_eq!(compiled(Some(r#""many""#)), BinaryCount::Fixed(0));
        assert_eq!(compiled(Some(r#""one""#)), BinaryCount::Fixed(1));
        assert_eq!(compiled(Some(r#""per-seat""#)), BinaryCount::PerSeat);
    }

    #[test]
    fn seats_are_p1_to_p4_in_a_recipe() {
        let mut doc = skeleton();
        *at_mut(&mut doc, &["players", "seats", "#p1", "id"]) = json("\"p9\"");
        assert!(!accepted(&doc));
        let mut doc = skeleton();
        *at_mut(&mut doc, &["players", "outcome", "sides"]) = json("\"together\"");
        for n in 2..=4 {
            push(
                &mut doc,
                &["players", "seats"],
                &format!(r#"{{ "id": "p{n}" }}"#),
            );
        }
        assert!(accepted(&doc));
        push(&mut doc, &["players", "seats"], r#"{ "id": "p5" }"#);
        assert!(!accepted(&doc));
    }

    // slots-and-graphs.md 5.3: a panel's `graph` is a `Ref<"graph">`.
    #[test]
    fn a_panel_naming_a_missing_graph_is_a_dangling_ref() {
        let mut doc = with_slots_and_graph();
        *at_mut(&mut doc, &["view", "panels", "#panel", "graph"]) = json("\"story\"");
        let errors = validate(&Recipe::from_json(&canonical_json(&doc)).unwrap()).unwrap_err();
        let at_panel: Vec<_> = errors
            .iter()
            .filter(|e| {
                e.path.0
                    == [
                        Segment::Field("view".to_owned()),
                        Segment::Field("panels".to_owned()),
                        Segment::Id("panel".to_owned()),
                    ]
            })
            .map(|e| e.code)
            .collect();
        assert_eq!(at_panel, [ValidationCode::DanglingRef], "{errors:?}");

        let mut two = with_slots_and_graph();
        push(
            &mut two,
            &["view", "panels"],
            r#"{ "id": "panel-2", "rank": "m", "widget": "panel", "graph": "talk" }"#,
        );
        assert!(accepted(&two));
        *at_mut(&mut two, &["view", "panels", "#panel-2", "graph"]) = json("\"pouch\"");
        let errors = validate(&Recipe::from_json(&canonical_json(&two)).unwrap()).unwrap_err();
        assert_eq!(errors.len(), 1, "{errors:?}");
        assert_eq!(errors[0].code, ValidationCode::DanglingRef);
        assert_eq!(
            errors[0].path.0.last(),
            Some(&Segment::Id("panel-2".to_owned()))
        );
    }

    #[test]
    fn slots_and_graphs_have_the_adopted_shapes() {
        let base = with_slots_and_graph();
        assert!(accepted(&base));
        let doc = stored(&canonical_json(&base));
        assert_eq!(
            at(&doc, &["controls", "#answer", "graph"]).as_str(),
            Some("talk")
        );
        assert_eq!(
            at(&doc, &["view", "panels", "#panel", "graph"]).as_str(),
            Some("talk")
        );
        for path in [
            &["slots", "#pouch"][..],
            &["graphs", "#talk"],
            &["graphs", "#talk", "nodes", "#ask"],
        ] {
            assert!(
                is_rank(get(at(&doc, path), "rank").as_str().unwrap()),
                "{path:?}"
            );
        }

        let mut over = base.clone();
        *at_mut(&mut over, &["things", "#runner", "slots"]) =
            json(r#"[{ "slots": "pouch", "capacity": 6 }]"#);
        assert!(accepted(&over));
        let stored_over = stored(&canonical_json(&over));
        same(
            at(&stored_over, &["things", "#runner", "slots", "#pouch"]),
            r#"{ "id": "pouch", "slots": "pouch", "capacity": 6 }"#,
        );

        let mut as_refs = base.clone();
        *at_mut(&mut as_refs, &["things", "#runner", "slots"]) = json(r#"["pouch"]"#);
        assert!(
            !accepted(&as_refs),
            "Thing.slots as a list of refs was accepted"
        );

        let mut twice = base.clone();
        *at_mut(&mut twice, &["things", "#runner", "slots"]) = json(
            r#"[{ "id": "pouch", "slots": "pouch", "capacity": 6 },
                { "id": "pouch-2", "slots": "pouch", "capacity": 2 }]"#,
        );
        assert!(
            !accepted(&twice),
            "two overrides of one Slots block were accepted"
        );

        let mut both = base.clone();
        *at_mut(&mut both, &["controls", "#answer", "options"]) =
            json(r#"[{ "id": "yes", "text": "say-yes" }]"#);
        assert!(
            !accepted(&both),
            "a choose Control with options and a graph was accepted"
        );

        let library = stored(&fixture("night-library.json"));
        same(
            at(&library, &["things", "#trolley", "slots", "#shelf"]),
            r#"{ "id": "shelf", "slots": "shelf", "capacity": 4 }"#,
        );
        same(
            at(
                &library,
                &["slots", "#pouch", "combine", "#string-with-magnet"],
            ),
            &format!(
                r#"{{ "id": "string-with-magnet", "rank": {},
                     "a": {{ "sel": "thing", "thing": "string" }},
                     "b": {{ "sel": "thing", "thing": "magnet" }}, "makes": "fishing-line" }}"#,
                canonical_json(at(
                    &library,
                    &["slots", "#pouch", "combine", "#string-with-magnet", "rank"]
                ))
            ),
        );
        same(
            at(&library, &["slots", "#shelf", "accepts"]),
            r#"["map-piece"]"#,
        );
        assert_eq!(
            at(&library, &["controls", "#pip-choice", "graph"]).as_str(),
            Some("pip-talk")
        );
        same(
            at(
                &library,
                &["graphs", "#story", "edges", "#searching-to-caught", "if"],
            ),
            r#"{ "cmp": "ge", "l": { "stat": "noise" }, "r": 3 }"#,
        );
        same(
            at(
                &library,
                &["graphs", "#rooms", "edges", "#hall-to-stacks", "on"],
            ),
            r#"{ "event": "touch", "a": { "sel": "hero" }, "b": { "sel": "thing", "thing": "stacks-door" } }"#,
        );
    }

    #[test]
    fn a_pinned_world_pack_round_trips() {
        let mut doc = skeleton();
        let hash = "ab".repeat(32);
        let sim = "cd".repeat(32);
        *at_mut(&mut doc, &["pins", "worldPack"]) = json(&format!(
            r#"{{ "id": "pack:test-rooms", "hash": "{hash}", "sim": "{sim}" }}"#
        ));
        let once = stored(&canonical_json(&doc));
        same(
            at(&once, &["pins", "worldPack"]),
            &format!(r#"{{ "id": "pack:test-rooms", "hash": "{hash}", "sim": "{sim}" }}"#),
        );
        let again = stored(&canonical_json(&once));
        assert_eq!(canonical_json(&again), canonical_json(&once));
    }

    #[test]
    fn viewer_is_valid_only_in_the_view() {
        let base = skeleton();
        assert!(accepted(&base));
        let mut doc = base.clone();
        *at_mut(&mut doc, &["rules", "#out-of-time", "do", "#lose", "who"]) =
            json(r#"{ "sel": "viewer" }"#);
        assert!(!accepted(&doc));
    }

    fn errors(value: &Value) -> Vec<(Vec<Segment>, ValidationCode)> {
        let recipe = Recipe::from_json(&canonical_json(value)).unwrap();
        validate(&recipe).err().map_or(Vec::new(), |errors| {
            errors.into_iter().map(|e| (e.path.0, e.code)).collect()
        })
    }

    fn path(steps: &[&str]) -> Vec<Segment> {
        steps
            .iter()
            .map(|s| match s.strip_prefix('#') {
                Some(id) => Segment::Id(id.to_owned()),
                None => Segment::Field((*s).to_owned()),
            })
            .collect()
    }

    // rules.md 1.1: the error names the element, or the section, that reads `viewer`.
    #[test]
    fn a_viewer_outside_the_view_is_named_where_it_is() {
        let mut doc = skeleton();
        *at_mut(&mut doc, &["rules", "#out-of-time", "do", "#lose", "who"]) =
            json(r#"{ "sel": "hero", "of": { "sel": "viewer" } }"#);
        assert_eq!(
            errors(&doc),
            [(
                path(&["rules", "#out-of-time"]),
                ValidationCode::OutOfDomain
            )]
        );
        let mut doc = skeleton();
        *at_mut(&mut doc, &["players", "seats", "#p1", "by"]) = json(r#"{ "sel": "viewer" }"#);
        let found = errors(&doc);
        assert!(
            found.contains(&(path(&["players"]), ValidationCode::OutOfDomain)),
            "{found:?}"
        );
    }

    // kernel-contracts.md 1.1: a tile space's cell is a size in units, so it's positive and
    // inside the level.
    #[test]
    fn a_tile_cell_is_a_positive_size_inside_the_level() {
        for (cell, ok) in [("2", true), ("0", false), ("-2", false), ("5000", false)] {
            let mut doc = skeleton();
            *at_mut(&mut doc, &["spaces", "#meadow", "kind"]) = json("\"tiles\"");
            *at_mut(&mut doc, &["spaces", "#meadow", "cell"]) = json(cell);
            let want: Vec<(Vec<Segment>, ValidationCode)> = if ok {
                Vec::new()
            } else {
                vec![(
                    path(&["spaces", "#meadow", "cell"]),
                    ValidationCode::OutOfDomain,
                )]
            };
            assert_eq!(errors(&doc), want, "cell {cell}");
        }
    }

    // slots-and-graphs.md 2: every Slots block has a capacity; only an override may leave it out.
    #[test]
    fn a_slots_block_needs_a_capacity() {
        let mut doc = with_slots_and_graph();
        assert_eq!(errors(&doc), []);
        remove_field(&mut doc, &["slots", "#pouch"], "capacity");
        assert_eq!(
            errors(&doc),
            [(
                path(&["slots", "#pouch", "capacity"]),
                ValidationCode::MissingField
            )]
        );
    }

    // things-and-players.md 5.3: an asymmetric game lists one seat on each per-seat template.
    #[test]
    fn a_template_may_list_its_seats() {
        let mut doc = skeleton();
        *at_mut(&mut doc, &["things", "#runner", "seats"]) = json(r#"["p1"]"#);
        assert_eq!(errors(&doc), []);
        *at_mut(&mut doc, &["things", "#runner", "seats"]) = json(r#"["p1", "p1"]"#);
        assert_eq!(
            errors(&doc),
            [(
                path(&["things", "#runner", "seats"]),
                ValidationCode::OutOfDomain
            )]
        );
    }

    // rules.md 2.1: `by`, set-stat's `to` and spawn's `count` take a `Num` written as text, and
    // move-stat's `by` also takes "all".
    #[test]
    fn numeric_action_parameters_are_stored_as_trees() {
        let mut doc = skeleton();
        push(
            &mut doc,
            &["rules"],
            r#"{ "id": "tick", "rank": "m", "when": { "event": "stat-changed", "stat": "spare" },
                 "do": [
                     { "id": "move", "rank": "h", "act": "move-stat", "from": "spare", "to": "clock",
                       "by": "all" },
                     { "id": "reset", "rank": "m", "act": "set-stat", "stat": "clock",
                       "to": "spare + 1" },
                     { "id": "more", "rank": "q", "act": "spawn", "make": "runner", "count": "spare",
                       "at": "self" },
                     { "id": "less", "rank": "t", "act": "change-stat", "stat": "clock",
                       "by": "-1 * spare" }
                 ] }"#,
        );
        let doc = stored(&canonical_json(&doc));
        let act = |id: &str| at(&doc, &["rules", "#tick", "do", id]);
        assert_eq!(get(act("#move"), "by").as_str(), Some("all"));
        same(get(act("#move"), "from"), r#"{ "stat": "spare" }"#);
        same(get(act("#move"), "to"), r#"{ "stat": "clock" }"#);
        same(
            get(act("#reset"), "to"),
            r#"{ "math": "add", "args": [{ "stat": "spare" }, 1] }"#,
        );
        same(get(act("#more"), "count"), r#"{ "stat": "spare" }"#);
        same(
            get(act("#less"), "by"),
            r#"{ "math": "mul", "args": [-1, { "stat": "spare" }] }"#,
        );
    }
}
