//! Domains and stored enums: a value at each boundary of a `Range` validates and one just past it
//! fails at its path (E2; the nearest legal value the error carries is the example in recipe.rs's
//! documentation, and the quantity tags of kernel-contracts.md 1.6 are units.rs's); the space
//! kinds, modes and sides are the specs' ids; and schema types are never cfg-gated, with explicit
//! discriminants on every stored enum (A7).

#[cfg(test)]
mod domains {
    use schema::{
        ModeId, Recipe, Segment, Sides, SpaceKind, ValidationCode, Value, canonical_json,
        parse_json, validate,
    };
    use std::path::{Path, PathBuf};

    fn root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf()
    }

    fn json(text: &str) -> Value {
        parse_json(text).unwrap()
    }

    fn base() -> Value {
        json(&std::fs::read_to_string(root().join("tests/fixtures/rename-base.json")).unwrap())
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

    fn push(doc: &mut Value, path: &[&str], element: &str) {
        let Value::Array(list) = at_mut(doc, path) else {
            panic!("not a list");
        };
        list.push(json(element));
    }

    fn path_of(steps: &[&str]) -> Vec<Segment> {
        steps
            .iter()
            .map(|s| match s.strip_prefix('#') {
                Some(id) => Segment::Id(id.to_owned()),
                None => Segment::Field((*s).to_owned()),
            })
            .collect()
    }

    fn check(doc: &Value) -> Result<(), Vec<schema::ValidationError>> {
        validate(&Recipe::from_json(&canonical_json(doc)).unwrap())
    }

    // Sets the field at `path` to each legal boundary, then to each value just past one, and
    // checks the error is out of domain at that path.
    fn boundaries(doc: &Value, path: &[&str], legal: &[f64], past: &[f64]) {
        assert!(check(doc).is_ok(), "the base doesn't validate");
        for v in legal {
            let mut d = doc.clone();
            *at_mut(&mut d, path) = Value::Number(*v);
            assert!(check(&d).is_ok(), "{path:?} = {v} was refused");
        }
        for v in past {
            let mut d = doc.clone();
            *at_mut(&mut d, path) = Value::Number(*v);
            let errors = check(&d).expect_err("a value past the boundary validated");
            let found = errors
                .iter()
                .find(|e| e.path.0 == path_of(path))
                .unwrap_or_else(|| panic!("{path:?} = {v}: no error at the path in {errors:?}"));
            assert_eq!(found.code, ValidationCode::OutOfDomain, "{path:?} = {v}");
        }
    }

    #[test]
    fn rule_priority_is_a_range() {
        boundaries(
            &base(),
            &["rules", "#out-of-time", "priority"],
            &[-10.0, 0.0, 10.0],
            &[-11.0, 11.0, 2.4, -3.6],
        );
    }

    #[test]
    fn slot_capacity_is_a_range() {
        let mut doc = base();
        push(
            &mut doc,
            &["slots"],
            r#"{ "id": "pouch", "rank": "h", "on": { "kind": "player" }, "capacity": 4 }"#,
        );
        boundaries(
            &doc,
            &["slots", "#pouch", "capacity"],
            &[1.0, 16.0],
            &[0.0, 17.0, 3.2],
        );
    }

    #[test]
    fn edge_after_is_a_range_in_half_seconds() {
        let mut doc = base();
        push(
            &mut doc,
            &["graphs"],
            r#"{ "id": "beats", "rank": "h", "on": { "kind": "game" }, "start": "one",
                 "nodes": [ { "id": "one", "rank": "h" }, { "id": "two", "rank": "m" } ],
                 "edges": [ { "id": "one-to-two", "rank": "h", "from": "one", "to": "two", "after": 3 } ] }"#,
        );
        boundaries(
            &doc,
            &["graphs", "#beats", "edges", "#one-to-two", "after"],
            &[0.0, 0.5, 600.0],
            &[-0.5, 600.5, 1.2],
        );
    }

    #[test]
    fn an_out_of_domain_enum_names_the_field() {
        let mut doc = base();
        *at_mut(&mut doc, &["rules", "#out-of-time", "phase"]) = Value::String("middle".to_owned());
        let errors = check(&doc).expect_err("phase middle validated");
        assert!(
            errors
                .iter()
                .any(|e| e.path.0 == path_of(&["rules", "#out-of-time", "phase"])),
            "{errors:?}"
        );
        for phase in ["first", "main", "last"] {
            let mut doc = base();
            *at_mut(&mut doc, &["rules", "#out-of-time", "phase"]) =
                Value::String(phase.to_owned());
            assert!(check(&doc).is_ok(), "{phase}");
        }
    }

    #[test]
    fn space_kinds_modes_and_sides_are_the_spec_ids() {
        let kinds = [
            "tiles",
            "free",
            "path",
            "heightfield",
            "lanes",
            "rooms",
            "board",
            "planet",
        ];
        let mut names: Vec<&str> = SpaceKind::ALL.iter().map(|k| k.name()).collect();
        names.sort_unstable();
        let mut want = kinds.to_vec();
        want.sort_unstable();
        assert_eq!(names, want);
        for mode in [
            "none",
            "path",
            "grid",
            "plat2d",
            "free2d",
            "char3d",
            "vehicle",
            "forces",
            "rigid",
            "rope",
            "ballistic",
        ] {
            assert!(ModeId::from_name(mode).is_some(), "{mode}");
        }
        let mut sides: Vec<&str> = Sides::ALL.iter().map(|s| s.name()).collect();
        sides.sort_unstable();
        assert_eq!(sides, ["each-player", "solo", "teams", "together"]);
    }

    #[test]
    fn an_unknown_mode_or_space_kind_is_refused() {
        let mut doc = base();
        *at_mut(&mut doc, &["things", "#runner", "body", "mode"]) =
            Value::String("warp".to_owned());
        assert!(check(&doc).is_err());
        let mut doc = base();
        *at_mut(&mut doc, &["spaces", "#meadow", "kind"]) = Value::String("side".to_owned());
        assert!(check(&doc).is_err());
    }

    fn sources() -> Vec<(PathBuf, String)> {
        let mut out = Vec::new();
        let mut dirs = vec![root().join("src")];
        while let Some(dir) = dirs.pop() {
            for entry in std::fs::read_dir(dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    dirs.push(path);
                } else if path.extension().is_some_and(|x| x == "rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    out.push((path, text));
                }
            }
        }
        out.sort();
        assert!(out.len() > 10);
        out
    }

    fn is_type_line(line: &str) -> bool {
        let line = line.trim_start();
        let line = line.strip_prefix("pub(crate) ").unwrap_or(line);
        let line = line.strip_prefix("pub ").unwrap_or(line);
        line.starts_with("enum ") || line.starts_with("struct ") || line.starts_with("type ")
    }

    // The test module at the bottom of a file starts at its `#[cfg(test)]`; nothing after it ships.
    fn shipped(text: &str) -> Vec<&str> {
        text.lines()
            .take_while(|l| l.trim() != "#[cfg(test)]")
            .collect()
    }

    #[test]
    fn schema_types_are_never_cfg_gated() {
        for (path, text) in sources() {
            let lines = shipped(&text);
            let mut depth_in_type: Option<usize> = None;
            let mut depth = 0usize;
            for (n, line) in lines.iter().enumerate() {
                let trimmed = line.trim_start();
                let gated = trimmed.starts_with("#[cfg") || trimmed.starts_with("#[cfg_attr");
                if gated {
                    let next = lines[n + 1..]
                        .iter()
                        .find(|l| !l.trim_start().starts_with("#["))
                        .copied()
                        .unwrap_or_default();
                    assert!(
                        depth_in_type.is_none() && !is_type_line(next),
                        "{}:{}: a cfg on a schema type, variant or field",
                        path.display(),
                        n + 1
                    );
                }
                if depth_in_type.is_none() && is_type_line(line) && line.contains('{') {
                    depth_in_type = Some(depth);
                }
                depth += line.matches('{').count();
                depth = depth.saturating_sub(line.matches('}').count());
                if depth_in_type.is_some_and(|d| depth <= d) {
                    depth_in_type = None;
                }
            }
        }
    }

    // Every enum whose variants carry no data is a stored enum and writes each discriminant.
    #[test]
    fn every_fieldless_enum_has_explicit_discriminants() {
        for (path, text) in sources() {
            let lines = shipped(&text);
            let mut n = 0;
            while n < lines.len() {
                let line = lines[n].trim_start();
                let line = line.strip_prefix("pub(crate) ").unwrap_or(line);
                let line = line.strip_prefix("pub ").unwrap_or(line);
                if line.starts_with("enum ") && line.ends_with('{') {
                    let mut variants = Vec::new();
                    let mut m = n + 1;
                    while m < lines.len() && lines[m].trim() != "}" {
                        let v = lines[m].trim();
                        if !v.is_empty() && !v.starts_with("//") && !v.starts_with("#[") {
                            variants.push((m, v));
                        }
                        m += 1;
                    }
                    let fieldless = variants
                        .iter()
                        .all(|(_, v)| !v.contains('(') && !v.contains('{') && !v.contains('}'));
                    if fieldless {
                        for (m, v) in variants {
                            assert!(
                                v.contains('='),
                                "{}:{}: `{v}` has no explicit discriminant",
                                path.display(),
                                m + 1
                            );
                        }
                    }
                    n = m;
                }
                n += 1;
            }
        }
    }

    #[test]
    fn stored_discriminants_round_trip_by_name_and_number() {
        for kind in SpaceKind::ALL {
            assert_eq!(SpaceKind::from_u8(*kind as u8), Some(*kind));
            assert_eq!(SpaceKind::from_name(kind.name()), Some(*kind));
        }
        for sides in Sides::ALL {
            assert_eq!(Sides::from_u8(*sides as u8), Some(*sides));
            assert_eq!(Sides::from_name(sides.name()), Some(*sides));
        }
    }
}
