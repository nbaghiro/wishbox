//! Domains and stored enums: a value at each boundary of a `Range` validates and one just past it
//! fails at its path (E2; the nearest legal value the error carries is the example in recipe.rs's
//! documentation); the quantity tags and their plausible ranges are kernel-contracts.md 1.6's
//! table; the space kinds, modes and sides are the specs' ids; and schema types are never
//! cfg-gated, with explicit discriminants on every stored enum (A7).

#[cfg(test)]
mod domains {
    use schema::{
        ModeId, QuantityTag, Recipe, STEPS_PER_SECOND, Segment, Sides, SpaceKind, Stop,
        ValidationCode, Value, canonical_json, f32_bits, f32_value, parse_json, per_step, validate,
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
        for tag in QuantityTag::ALL {
            assert_eq!(QuantityTag::from_u8(tag as u8), Some(tag));
            assert_eq!(QuantityTag::from_name(tag.name()), Some(tag));
        }
        assert_eq!(QuantityTag::from_u8(10), None);
        assert_eq!(QuantityTag::from_name("pixels"), None);
    }

    // kernel-contracts.md 1.6: the tags and their plausible ranges in units; time, count, ratio
    // and angle have no unit check.
    const TAGS: [(&str, Option<(f64, f64)>); 10] = [
        ("size", Some((0.1, 4.0))),
        ("reach", Some((0.5, 20.0))),
        ("extent", Some((4.0, 180.0))),
        ("speed", Some((0.5, 23.0))),
        ("launch", Some((2.0, 60.0))),
        ("accel", Some((2.0, 90.0))),
        ("time", None),
        ("count", None),
        ("ratio", None),
        ("angle", None),
    ];

    #[test]
    fn quantity_tags_are_the_kernel_contracts_table() {
        let mut names: Vec<&str> = QuantityTag::ALL.iter().map(|t| t.name()).collect();
        names.sort_unstable();
        let mut want: Vec<&str> = TAGS.iter().map(|(n, _)| *n).collect();
        want.sort_unstable();
        assert_eq!(names, want);
        for (name, range) in TAGS {
            let tag = QuantityTag::from_name(name).unwrap();
            assert_eq!(tag.range(), range, "{name}");
            if let Some((low, high)) = range {
                assert!(high < 48.0 * low, "{name} spans a factor of 48 or more");
                assert!(tag.contains(low) && tag.contains(high), "{name}");
                assert!(!tag.contains(high * 1.01), "{name}");
                assert!(!tag.contains(low * 0.99), "{name}");
                assert!(!tag.contains(f64::NAN), "{name}");
            } else {
                assert!(tag.contains(0.02) && tag.contains(5000.0), "{name}");
                assert!(tag.contains(-1.0), "{name}");
                assert!(!tag.contains(f64::INFINITY), "{name}");
            }
        }
    }

    #[test]
    fn a_length_left_in_pixels_lies_outside_its_tag() {
        let tag = |name| QuantityTag::from_name(name).unwrap();
        assert!(tag("speed").contains(4.5) && !tag("speed").contains(220.0));
        assert!(tag("reach").contains(3.0) && !tag("reach").contains(150.0));
        assert!(tag("size").contains(0.4) && !tag("size").contains(18.0));
        assert!(tag("extent").contains(37.5) && !tag("extent").contains(1800.0));
    }

    #[test]
    fn a_stop_keeps_its_tag_and_value() {
        let walk = Stop::new(QuantityTag::Speed, 4.5);
        assert_eq!(walk.tag(), QuantityTag::Speed);
        assert_eq!(walk.value().to_bits(), 4.5f64.to_bits());
        let jump = Stop::new(QuantityTag::Launch, 12.0);
        assert_eq!(jump.tag(), QuantityTag::Launch);
        assert_eq!(jump.value().to_bits(), 12.0f64.to_bits());
        assert_ne!(walk, jump);
    }

    // kernel-contracts.md 1: whole steps at 60 Hz.
    #[test]
    fn per_second_quantities_step_at_60_hz() {
        assert_eq!(STEPS_PER_SECOND, 60);
        assert_eq!(per_step(-60.0).to_bits(), (-1.0f64).to_bits());
        assert_eq!(per_step(30.0).to_bits(), 0.5f64.to_bits());
        assert_eq!(per_step(0.0).to_bits(), 0.0f64.to_bits());
    }

    fn pow2(n: i32) -> f64 {
        f64::from_bits(u64::from((1023 + n).unsigned_abs()) << 52)
    }

    // abi-v1.md 2.1: a stored f32 is the f64 rounded once to binary32, ties to even.
    #[test]
    fn f32_bits_rounds_to_nearest_even() {
        let max = f64::from(f32::MAX);
        let eps = f64::from(f32::EPSILON);
        let table: [(f64, u32); 27] = [
            (0.0, 0),
            (-0.0, 0x8000_0000),
            (1.0, 0x3F80_0000),
            (-1.0, 0xBF80_0000),
            (0.1, 0x3DCC_CCCD),
            (4.5, 0x4090_0000),
            (1.0 / 3.0, 0x3EAA_AAAB),
            (-12.0 / 60.0, 0xBE4C_CCCD),
            (65_504.0, 0x477F_E000),
            (max, 0x7F7F_FFFF),
            (max * (1.0 + eps / 4.0), 0x7F7F_FFFF),
            (max + pow2(103), 0x7F80_0000),
            (max * 2.0, 0x7F80_0000),
            (-max * 2.0, 0xFF80_0000),
            (f64::INFINITY, 0x7F80_0000),
            (f64::NEG_INFINITY, 0xFF80_0000),
            (1.0 + eps / 2.0, 0x3F80_0000),
            (1.0 + eps * 1.5, 0x3F80_0002),
            (1.0 + eps / 2.0 + f64::EPSILON, 0x3F80_0001),
            (f64::from(f32::MIN_POSITIVE), 0x0080_0000),
            (f64::from(f32::MIN_POSITIVE) / 3.0, 0x002A_AAAB),
            (1e-40, 0x0001_16C2),
            (pow2(-149), 1),
            (pow2(-150) * 1.5, 1),
            (pow2(-150), 0),
            (1e-46, 0),
            (1e-300, 0),
        ];
        for (x, bits) in table {
            assert_eq!(f32_bits(x), bits, "{x:e}");
        }
        assert_eq!(f32_bits(f64::NAN) & 0x7F80_0000, 0x7F80_0000);
        assert_ne!(f32_bits(f64::NAN) & 0x007F_FFFF, 0);

        // Over the normal range, the result is the nearest binary32 and a tie goes to the even
        // pattern, checked against the patterns either side of it.
        let mut x = 0.3f64;
        for _ in 0..2000 {
            for v in [x, -x] {
                let bits = f32_bits(v);
                let got = f32_value(bits);
                let off = (v - got).abs();
                for near in [bits - 1, bits + 1] {
                    let other = (v - f32_value(near)).abs();
                    assert!(off <= other, "{v:e}: {bits:#x} is farther than {near:#x}");
                    if off.to_bits() == other.to_bits() {
                        assert_eq!(bits & 1, 0, "{v:e}: a tie went to the odd pattern");
                    }
                }
            }
            x = x * 1.737_19 % 1.0e6 + 1.0e-7;
        }
        for bits in [0u32, 1, 0x3F80_0000, 0x4090_0000, 0x8000_0001, 0x7F7F_FFFF] {
            assert_eq!(
                f32_value(bits).to_bits(),
                f64::from(f32::from_bits(bits)).to_bits()
            );
            assert_eq!(f32_bits(f32_value(bits)), bits);
        }
    }
}
