//! Canonical form and hashes (build-plan.md 3.3, 5.2 SCH-3): the RFC 8785 vectors, the sim and look
//! projections under random look-only and sim edits on the corpus (E3), `versionHash`,
//! `tape_hash`, the three pack hashes and a look-only pack rebuild (world-packs.md 3.2, 3.3), and
//! the review keys (D13).

#[cfg(test)]
mod hashes {
    use schema::{
        CAMERAS, JsonErrorKind, LookReviewKey, PackSim, PackSpace, Recipe, ReviewConfig,
        SimReviewKey, Value, blake3, canonical_json, hashes, hex, pack_hash, pack_look_hash,
        pack_sim_hash, parse_json, tagged_blake3, tape_hash,
    };
    use std::collections::{BTreeMap, BTreeSet};
    use std::path::{Path, PathBuf};

    const FIXTURES: [&str; 6] = [
        "goose-solo-draft.json",
        "goose-solo.json",
        "ember-hill.json",
        "night-library.json",
        "hill-3d.json",
        "rename-base.json",
    ];

    /// `WorldLook`'s fields (E3, build-plan.md 3.1).
    const WORLD_LOOK: [&str; 9] = [
        "world", "sky", "layers", "ground", "finish", "weather", "palette", "light", "cast",
    ];

    /// The camera framing fields, all look (kernel-contracts.md 5.2).
    const FRAMING: [&str; 7] = [
        "distance",
        "height",
        "fov",
        "easing",
        "shake",
        "pullIn",
        "pixelsPerUnit",
    ];

    const WORDS: [&str; 8] = [
        "moss", "ember", "tide", "fern", "glow", "dusk", "reed", "plum",
    ];

    const ART_STATES: [&str; 4] = ["pending", "ready", "failed", "recalled"];

    fn root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf()
    }

    fn json(text: &str) -> Value {
        parse_json(text).unwrap()
    }

    /// JSON text with `^` standing for a backslash, so `\u` escapes read as written.
    fn escaped(text: &str) -> String {
        text.replace('^', "\\")
    }

    fn stored(text: &str) -> Value {
        Recipe::from_json(text).unwrap().into_document()
    }

    fn fixture(name: &str) -> Value {
        stored(&std::fs::read_to_string(root().join("tests/fixtures").join(name)).unwrap())
    }

    /// The corpus recipes, the fixtures, and the goose game pinned to a test pack.
    fn corpus() -> Vec<(String, Value)> {
        let dir = root().join("../../harness/corpus/recipes");
        let mut paths: Vec<PathBuf> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.extension().is_some_and(|x| x == "json"))
            .collect();
        paths.sort();
        assert_ne!(paths.len(), 0);
        let mut out: Vec<(String, Value)> = paths
            .into_iter()
            .map(|p| {
                let name = p.file_name().unwrap().to_string_lossy().into_owned();
                (name, stored(&std::fs::read_to_string(p).unwrap()))
            })
            .collect();
        for name in FIXTURES {
            out.push((name.to_owned(), fixture(name)));
        }
        let sim = hex(&blake3(b"test town sim.bin"));
        let hash = hex(&blake3(b"test town manifest"));
        out.push((
            "goose-solo.json pinned to a pack".to_owned(),
            pinned(fixture("goose-solo.json"), &sim, &hash),
        ));
        out
    }

    /// `doc` pinned to a world pack, with one pack space (world-packs.md 3.1, 3.3).
    fn pinned(mut doc: Value, sim: &str, hash: &str) -> Value {
        *field(field(&mut doc, "pins"), "worldPack") = json(&format!(
            r#"{{"id":"pack:test-town","hash":"{hash}","sim":"{sim}"}}"#
        ));
        if let Value::Array(spaces) = field(&mut doc, "spaces") {
            spaces.push(json(&format!(
                r#"{{"id":"street","kind":"heightfield","layout":{{"generator":"pack:test-town","version":"{sim}","seed":1,"params":{{}}}},"resolved":{{"pack":"{sim}","space":"street"}}}}"#
            )));
        }
        doc
    }

    fn field<'a>(value: &'a mut Value, key: &str) -> &'a mut Value {
        if !matches!(value, Value::Object(_)) {
            *value = Value::Object(Vec::new());
        }
        match value {
            Value::Object(fields) => {
                let at = if let Some(at) = fields.iter().position(|(k, _)| k == key) {
                    at
                } else {
                    fields.push((key.to_owned(), Value::Null));
                    fields.len() - 1
                };
                &mut fields[at].1
            }
            other => other,
        }
    }

    fn remove(value: &mut Value, key: &str) {
        if let Value::Object(fields) = value {
            fields.retain(|(k, _)| k != key);
        }
    }

    fn nth(value: &mut Value, n: usize) -> &mut Value {
        match value {
            Value::Array(items) => &mut items[n],
            other => other,
        }
    }

    fn count(doc: &Value, section: &str) -> usize {
        doc.get(section)
            .and_then(Value::as_array)
            .map_or(0, <[Value]>::len)
    }

    /// A `SplitMix64` stream: a fixed seed gives the same edits on every run, so a failure replays.
    struct Rng(u64);

    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            z ^ (z >> 31)
        }

        fn below(&mut self, n: usize) -> usize {
            usize::try_from(self.next() % u64::try_from(n).unwrap()).unwrap()
        }
    }

    fn word(rng: &mut Rng) -> String {
        format!("{}-{}", WORDS[rng.below(WORDS.len())], rng.below(1000))
    }

    fn number(rng: &mut Rng) -> f64 {
        f64::from(u32::try_from(rng.next() % 20_001).unwrap()) / 8.0 - 1000.0
    }

    fn arb(rng: &mut Rng, depth: u32) -> Value {
        match rng.below(if depth == 0 { 4 } else { 6 }) {
            0 => Value::Null,
            1 => Value::Bool(rng.below(2) == 1),
            2 => Value::Number(number(rng)),
            3 => Value::String(word(rng)),
            4 => Value::Array((0..rng.below(4)).map(|_| arb(rng, depth - 1)).collect()),
            _ => arb_object(rng, depth - 1),
        }
    }

    fn arb_object(rng: &mut Rng, depth: u32) -> Value {
        Value::Object(
            (0..=rng.below(3))
                .map(|i| {
                    (
                        format!("{}{i}", WORDS[rng.below(WORDS.len())]),
                        arb(rng, depth),
                    )
                })
                .collect(),
        )
    }

    fn world_look_edit(doc: &mut Value, rng: &mut Rng) {
        let look = field(doc, "look");
        let key = WORLD_LOOK[rng.below(WORLD_LOOK.len())];
        match rng.below(5) {
            0 => remove(look, key),
            1 => *look = arb_object(rng, 2),
            _ => *field(look, key) = arb(rng, 3),
        }
    }

    /// One random edit to a field the look projection holds (build-plan.md 3.3).
    fn look_edit(doc: &mut Value, rng: &mut Rng) {
        let things = count(doc, "things");
        let texts = count(doc, "text");
        let pinned = doc.get("pins").and_then(|p| p.get("worldPack")).is_some();
        match rng.below(10) {
            1 => *field(field(doc, "meta"), "title") = Value::String(word(rng)),
            2 => {
                let key = FRAMING[rng.below(FRAMING.len())];
                *field(field(field(doc, "view"), "framing"), key) = Value::Number(number(rng));
            }
            3 => {
                let key = ["hud", "overlays", "panels"][rng.below(3)];
                let widgets = (0..=rng.below(3)).map(|_| arb_object(rng, 2)).collect();
                *field(field(doc, "view"), key) = Value::Array(widgets);
            }
            4 => {
                let stars = Value::Array((0..rng.below(3)).map(|_| arb(rng, 2)).collect());
                *field(field(field(doc, "view"), "end"), "stars") = stars;
            }
            5 if things > 0 => {
                let thing = nth(field(doc, "things"), rng.below(things));
                *field(thing, "look") = arb(rng, 3);
            }
            6 if things > 0 => {
                let slot = json(&format!(
                    r#"{{"request":"{}","state":"{}","image":"{}"}}"#,
                    word(rng),
                    ART_STATES[rng.below(ART_STATES.len())],
                    hex(&blake3(word(rng).as_bytes()))
                ));
                let thing = nth(field(doc, "things"), rng.below(things));
                *field(field(thing, "look"), "art") = slot;
            }
            7 if texts > 0 => {
                let entry = nth(field(doc, "text"), rng.below(texts));
                *field(entry, "text") = Value::String(word(rng));
            }
            8 if pinned => {
                let hash = Value::String(hex(&blake3(word(rng).as_bytes())));
                *field(field(field(doc, "pins"), "worldPack"), "hash") = hash;
            }
            9 => {
                if let Value::Array(entries) = field(doc, "text") {
                    let id = format!("extra-{}", entries.len());
                    entries.push(json(&format!(r#"{{"id":"{id}","text":"{}"}}"#, word(rng))));
                }
            }
            _ => world_look_edit(doc, rng),
        }
    }

    fn changed(a: &Value, b: &Value) -> bool {
        canonical_json(a) != canonical_json(b)
    }

    fn run_edits(seed: u64, edit: fn(&mut Value, &mut Rng)) -> usize {
        let mut rng = Rng(seed);
        let mut edited = 0;
        for (name, base) in corpus() {
            let before = hashes(&Recipe::from_value(base.clone()));
            for round in 0..96 {
                let mut doc = base.clone();
                for _ in 0..=rng.below(4) {
                    edit(&mut doc, &mut rng);
                }
                let after = hashes(&Recipe::from_value(doc.clone()));
                assert_eq!(
                    after.sim, before.sim,
                    "{name}, round {round}: simHash moved"
                );
                if changed(&doc, &base) {
                    edited += 1;
                    assert_ne!(after.look, before.look, "{name}, round {round}: lookHash");
                    assert_ne!(after.version, before.version, "{name}, round {round}");
                }
            }
        }
        edited
    }

    #[test]
    fn world_look_edits_never_change_sim_hash() {
        assert_ne!(run_edits(0xE3, world_look_edit), 0);
    }

    #[test]
    fn look_only_edits_never_change_sim_hash() {
        assert_ne!(run_edits(0x3_3, look_edit), 0);
    }

    /// Edits to the simulation projection: ids and ranks, `meta.goal`, `players`, the layout and
    /// `resolved`, the pack's sim pin, the Controls, the camera rig and the blocks.
    fn sim_edits(base: &Value) -> Vec<(&'static str, Value)> {
        let mut out: Vec<(&'static str, Value)> = Vec::new();
        let mut edit = |label: &'static str, change: &dyn Fn(&mut Value)| {
            let mut doc = base.clone();
            change(&mut doc);
            out.push((label, doc));
        };
        edit("camera kind", &|doc| {
            let camera = field(field(doc, "view"), "camera");
            let kind = camera.get("kind").and_then(Value::as_str).unwrap_or("");
            let other = CAMERAS.iter().find(|c| **c != kind).unwrap();
            *field(camera, "kind") = Value::String((*other).to_owned());
        });
        edit("camera target", &|doc| {
            let camera = field(field(doc, "view"), "camera");
            *field(camera, "follow") = json(r#"{"sel":"thing","thing":"moss"}"#);
        });
        edit("goal", &|doc| {
            let meta = field(doc, "meta");
            if meta.get("goal").is_some() {
                remove(meta, "goal");
            } else {
                *field(meta, "goal") = Value::String("none".to_owned());
            }
        });
        edit("players", &|doc| {
            *field(field(doc, "players"), "outcome") = json(r#"{"sides":"team-test"}"#);
        });
        edit("events", &|doc| {
            if let Value::Array(events) = field(doc, "events") {
                events.push(json(r#"{"id":"ping-test"}"#));
            }
        });
        if count(base, "things") > 0 {
            edit("thing speed", &|doc| {
                let thing = nth(field(doc, "things"), 0);
                *field(field(thing, "body"), "speed") = Value::Number(123.25);
            });
            edit("thing rank", &|doc| {
                *field(nth(field(doc, "things"), 0), "rank") = Value::String("zz9".to_owned());
            });
            edit("thing id", &|doc| {
                *field(nth(field(doc, "things"), 0), "id") = Value::String("renamed".to_owned());
            });
        }
        if count(base, "stats") > 0 {
            edit("stat start", &|doc| {
                *field(nth(field(doc, "stats"), 0), "start") = Value::Number(7777.0);
            });
        }
        if count(base, "rules") > 0 {
            edit("rule priority", &|doc| {
                *field(nth(field(doc, "rules"), 0), "priority") = Value::Number(9.0);
            });
        }
        if count(base, "controls") > 0 {
            edit("control", &|doc| {
                *field(nth(field(doc, "controls"), 0), "player") = Value::String("p2".to_owned());
            });
        }
        if count(base, "spaces") > 0 {
            edit("layout seed", &|doc| {
                let space = nth(field(doc, "spaces"), 0);
                *field(field(space, "layout"), "seed") = Value::Number(99_991.0);
            });
            edit("resolved", &|doc| {
                let space = nth(field(doc, "spaces"), 0);
                *field(space, "resolved") =
                    json(r#"{"anchors":[{"id":"seat-starts","at":[1,2,3]}]}"#);
            });
        }
        if base.get("pins").and_then(|p| p.get("worldPack")).is_some() {
            edit("pack sim pin", &|doc| {
                let pack = field(field(doc, "pins"), "worldPack");
                *field(pack, "sim") = Value::String(hex(&blake3(b"rebuilt collision")));
            });
        }
        out
    }

    #[test]
    fn sim_edits_change_sim_hash_and_leave_look_hash() {
        let mut edited = 0;
        for (name, base) in corpus() {
            let before = hashes(&Recipe::from_value(base.clone()));
            for (label, doc) in sim_edits(&base) {
                if !changed(&doc, &base) {
                    continue;
                }
                edited += 1;
                let after = hashes(&Recipe::from_value(doc));
                assert_ne!(after.sim, before.sim, "{name}, {label}: simHash");
                assert_ne!(
                    after.version, before.version,
                    "{name}, {label}: versionHash"
                );
                if label != "thing id" {
                    assert_eq!(after.look, before.look, "{name}, {label}: lookHash");
                }
            }
        }
        assert_ne!(edited, 0);
    }

    #[test]
    fn camera_framing_is_look_and_the_rig_is_sim() {
        let base = fixture("hill-3d.json");
        let before = hashes(&Recipe::from_value(base.clone()));
        for key in FRAMING {
            let mut doc = base.clone();
            *field(field(field(&mut doc, "view"), "framing"), key) = Value::Number(2.5);
            let after = hashes(&Recipe::from_value(doc));
            assert_eq!(after.sim, before.sim, "{key}");
            assert_ne!(after.look, before.look, "{key}");
        }
        let mut doc = base.clone();
        *field(field(field(&mut doc, "view"), "camera"), "kind") =
            Value::String("first3d".to_owned());
        let after = hashes(&Recipe::from_value(doc));
        assert_ne!(after.sim, before.sim);
        assert_eq!(after.look, before.look);
    }

    #[test]
    fn version_hash_is_blake3_of_sim_hash_then_look_hash() {
        for (name, doc) in corpus() {
            let h = hashes(&Recipe::from_value(doc.clone()));
            let mut both = h.sim.to_vec();
            both.extend_from_slice(&h.look);
            assert_eq!(h.version, blake3(&both), "{name}");
            assert_ne!(h.sim, h.look, "{name}");
            assert_eq!(hashes(&Recipe::from_value(doc)), h, "{name}");
        }
    }

    #[test]
    fn rfc_8785_serialises_the_appendix_b_numbers() {
        for (bits, text) in [
            (0x0000_0000_0000_0000_u64, "0"),
            (0x0000_0000_0000_0001, "5e-324"),
            (0x8000_0000_0000_0001, "-5e-324"),
            (0x7FEF_FFFF_FFFF_FFFF, "1.7976931348623157e+308"),
            (0xFFEF_FFFF_FFFF_FFFF, "-1.7976931348623157e+308"),
            (0x4340_0000_0000_0000, "9007199254740992"),
            (0xC340_0000_0000_0000, "-9007199254740992"),
            (0x4430_0000_0000_0000, "295147905179352830000"),
            (0x44B5_2D02_C7E1_4AF5, "9.999999999999997e+22"),
            (0x44B5_2D02_C7E1_4AF6, "1e+23"),
            (0x44B5_2D02_C7E1_4AF7, "1.0000000000000001e+23"),
            (0x444B_1AE4_D6E2_EF4E, "999999999999999700000"),
            (0x444B_1AE4_D6E2_EF4F, "999999999999999900000"),
            (0x444B_1AE4_D6E2_EF50, "1e+21"),
            (0x3EB0_C6F7_A0B5_ED8C, "9.999999999999997e-7"),
            (0x3EB0_C6F7_A0B5_ED8D, "0.000001"),
            (0x41B3_DE43_5555_5553, "333333333.3333332"),
            (0x41B3_DE43_5555_5554, "333333333.33333325"),
            (0x41B3_DE43_5555_5555, "333333333.3333333"),
            (0x41B3_DE43_5555_5556, "333333333.3333334"),
            (0x41B3_DE43_5555_5557, "333333333.33333343"),
            (0xBECB_F647_612F_3696, "-0.0000033333333333333333"),
            (0x4314_3FF3_C1CB_0959, "1424953923781206.2"),
        ] {
            let n = f64::from_bits(bits);
            assert_eq!(canonical_json(&Value::Number(n)), text, "{bits:016x}");
            assert_eq!(canonical_json(&json(text)), text, "{text} parsed back");
        }
    }

    #[test]
    fn rfc_8785_numbers_are_rejected_when_negative_zero_or_not_finite() {
        for text in [
            "-0",
            "-0.0",
            "[1,-0e5]",
            r#"{"a":-0.000}"#,
            "1e400",
            "-1e400",
        ] {
            assert_eq!(
                parse_json(text).err().map(|e| e.kind),
                Some(JsonErrorKind::BadNumber),
                "{text}"
            );
        }
        assert_eq!(canonical_json(&json("0.0")), "0");
        assert_eq!(canonical_json(&json("[0e7,1E0,-0.5e+2]")), "[0,1,-50]");
    }

    #[test]
    fn rfc_8785_canonicalises_the_section_3_2_2_example() {
        let input = escaped(
            r#"{
                "numbers": [333333333.33333329, 1E30, 4.50, 2e-3, 0.000000000000000000000000001],
                "string": "^u20ac$^u000F^u000aA'^u0042^u0022^u005c\\\"\/",
                "literals": [null, true, false]
            }"#,
        );
        let expected = escaped(
            r#"{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$^u000f\nA'B\"\\\\\"/"}"#,
        );
        assert_eq!(canonical_json(&json(&input)), expected);
    }

    #[test]
    fn rfc_8785_sorts_properties_by_utf16_code_units_and_writes_utf8() {
        let input = escaped(
            r#"{
                "^u20ac": "Euro Sign",
                "^r": "Carriage Return",
                "^ufb33": "Hebrew Letter Dalet With Dagesh",
                "1": "One",
                "^ud83d^ude00": "Emoji: Grinning Face",
                "^u0080": "Control",
                "^u00f6": "Latin Small Letter O With Diaeresis"
            }"#,
        );
        let bytes = concat!(
            "7b225c72223a2243617272696167652052657475726e222c2231223a224f6e65222c22c280223a2243",
            "6f6e74726f6c222c22c3b6223a224c6174696e20536d616c6c204c6574746572204f205769746820",
            "446961657265736973222c22e282ac223a224575726f205369676e222c22f09f9880223a22456d6f",
            "6a693a204772696e6e696e672046616365222c22efacb3223a22486562726577204c65747465722044",
            "616c6574205769746820446167657368227d"
        );
        assert_eq!(hex(canonical_json(&json(&input)).as_bytes()), bytes);
    }

    #[test]
    fn rfc_8785_matches_the_reference_test_data() {
        let combining = char::from_u32(0x30A).unwrap();
        let delete = char::from_u32(0x7F).unwrap();
        let separator = char::from_u32(0x2028).unwrap();
        for (input, expected) in [
            (
                r#"[56, {"d": true, "10": null, "1": [ ]}]"#.to_owned(),
                r#"[56,{"1":[],"10":null,"d":true}]"#.to_owned(),
            ),
            (
                r#"{"peach": "This sorting order", "péché": "is wrong according to French", "pêche": "but canonicalization MUST", "sin": "ignore locale"}"#.to_owned(),
                r#"{"peach":"This sorting order","péché":"is wrong according to French","pêche":"but canonicalization MUST","sin":"ignore locale"}"#.to_owned(),
            ),
            (
                r#"{"1": {"f": {"f": "hi", "F": 5}, "\n": 56.0}, "10": { }, "": "empty", "a": { }, "111": [{"e": "yes", "E": "no"}], "A": { }}"#.to_owned(),
                r#"{"":"empty","1":{"\n":56,"f":{"F":5,"f":"hi"}},"10":{},"111":[{"E":"no","e":"yes"}],"A":{},"a":{}}"#.to_owned(),
            ),
            (
                escaped(r#"{"Unnormalized Unicode": "A^u030a"}"#),
                format!(r#"{{"Unnormalized Unicode":"A{combining}"}}"#),
            ),
            (
                escaped(r#"["^u0000^u0008^u0009^u000a^u000c^u000d^u001f^u007f", "^/", "^u2028"]"#),
                format!(
                    r#"["{}\b\t\n\f\r{}{delete}","/","{separator}"]"#,
                    escaped("^u0000"),
                    escaped("^u001f")
                ),
            ),
        ] {
            assert_eq!(canonical_json(&json(&input)), expected, "{input}");
        }
    }

    #[test]
    fn tagged_hashes_prefix_the_tag_length_and_tag() {
        for (tag, message) in [
            ("wishbox/sim/1", &b"{}"[..]),
            ("wishbox/look/1", b""),
            ("wishbox/tape/1", b"WBTP"),
        ] {
            let mut input = vec![u8::try_from(tag.len()).unwrap()];
            input.extend_from_slice(tag.as_bytes());
            input.extend_from_slice(message);
            assert_eq!(tagged_blake3(tag, message), blake3(&input), "{tag}");
        }
    }

    #[test]
    fn tape_hash_is_the_tagged_blake3_of_the_whole_tape() {
        let tape: Vec<u8> = b"WBTP".iter().copied().chain(0..=200u8).collect();
        assert_eq!(tape_hash(&tape), tagged_blake3("wishbox/tape/1", &tape));
        assert_eq!(tape_hash(&[]), tagged_blake3("wishbox/tape/1", &[]));
        assert_ne!(tape_hash(&tape), blake3(&tape));
        assert_ne!(tape_hash(&tape), pack_sim_hash(&tape));
        let mut flipped = tape.clone();
        flipped[100] ^= 1;
        assert_ne!(tape_hash(&flipped), tape_hash(&tape));
        assert_ne!(tape_hash(&tape[..tape.len() - 1]), tape_hash(&tape));
    }

    fn look_files(texture: &str) -> Value {
        json(&format!(
            r#"[
                {{"path":"look/t1/street.glb","hash":"{}","bytes":120000,"tier":1}},
                {{"path":"look/t1/street.ktx2","hash":"{}","bytes":40960,"tier":1}},
                {{"path":"look/cover.webp","hash":"{}","bytes":9000}}
            ]"#,
            hex(&blake3(b"street mesh")),
            hex(&blake3(texture.as_bytes())),
            hex(&blake3(b"cover"))
        ))
    }

    /// A hand-built `wishbox-pack/1` manifest (world-packs.md 2.2).
    fn manifest(sim_bin: &[u8], files: &Value) -> Value {
        json(&format!(
            r#"{{
                "format": "wishbox-pack/1",
                "id": "pack:test-town",
                "title": "Test Town",
                "sim": "{}",
                "look": "{}",
                "lookFiles": {},
                "spaces": [{{
                    "id": "street",
                    "kind": "heightfield",
                    "bounds": [[0, 0, 0], [64, 16, 64]],
                    "anchors": [{{"id": "seat-starts", "kind": "point"}}],
                    "routes": []
                }}],
                "finish": "ink",
                "lightPresets": [{{"id": "dusk", "label": "Dusk"}}],
                "creatures": [],
                "tiers": [{{"tier": 1, "supported": true}}],
                "credits": [],
                "builder": {{"job": "test", "models": [], "built": "2027-01-01"}}
            }}"#,
            hex(&pack_sim_hash(sim_bin)),
            hex(&pack_look_hash(files)),
            canonical_json(files)
        ))
    }

    fn sim_bin(elements: u32) -> Vec<u8> {
        PackSim {
            spaces: vec![PackSpace { space: 0, elements }],
        }
        .encode()
    }

    #[test]
    fn pack_look_and_pack_hashes_are_tagged_jcs_hashes() {
        let files = look_files("brick");
        assert_eq!(
            pack_look_hash(&files),
            tagged_blake3("wishbox/pack-look/1", canonical_json(&files).as_bytes())
        );
        let written = json(
            r#"[{"tier":1,"path":"a.glb","bytes":3,"hash":"00"},{"hash":"01","bytes":4,"path":"b.ktx2"}]"#,
        );
        let sorted = json(
            r#"[{"bytes":3,"hash":"00","path":"a.glb","tier":1},{"bytes":4,"hash":"01","path":"b.ktx2"}]"#,
        );
        assert_eq!(pack_look_hash(&written), pack_look_hash(&sorted));
        assert_ne!(
            pack_look_hash(&files),
            pack_look_hash(&look_files("brick-rain"))
        );
        let m = manifest(&sim_bin(12), &files);
        assert_eq!(
            pack_hash(&m),
            tagged_blake3("wishbox/pack/1", canonical_json(&m).as_bytes())
        );
        let bytes = canonical_json(&files).into_bytes();
        let three = [
            pack_sim_hash(&bytes),
            pack_look_hash(&files),
            pack_hash(&files),
        ];
        assert_eq!(three.iter().collect::<BTreeSet<_>>().len(), 3);
    }

    #[test]
    fn a_look_only_pack_rebuild_keeps_sim_hash() {
        let goose = fixture("goose-solo.json");
        let pin = |sim: &[u8], manifest: &Value| {
            Recipe::from_value(pinned(
                goose.clone(),
                &hex(&pack_sim_hash(sim)),
                &hex(&pack_hash(manifest)),
            ))
        };
        let bin = sim_bin(12);
        let built = manifest(&bin, &look_files("brick"));
        let relit = manifest(&bin, &look_files("brick-after-rain"));
        assert_eq!(built.get("sim"), relit.get("sim"));
        assert_ne!(built.get("look"), relit.get("look"));
        assert_ne!(pack_hash(&built), pack_hash(&relit));
        let (a, b) = (hashes(&pin(&bin, &built)), hashes(&pin(&bin, &relit)));
        assert_eq!(a.sim, b.sim);
        assert_ne!(a.look, b.look);
        assert_ne!(a.version, b.version);

        let moved = sim_bin(13);
        assert_ne!(pack_sim_hash(&moved), pack_sim_hash(&bin));
        let rebuilt = manifest(&moved, &look_files("brick"));
        let c = hashes(&pin(&moved, &rebuilt));
        assert_ne!(c.sim, a.sim);
    }

    fn config() -> ReviewConfig {
        ReviewConfig {
            seed_set: vec![1, 2, 3],
            work_unit_budget: 50_000,
            bot_profile_version: 1,
            verdict_policy_version: 1,
        }
    }

    fn sim_key() -> SimReviewKey {
        SimReviewKey {
            sim_hash: blake3(b"sim"),
            review_build_hash: blake3(b"review build"),
            compiler_build_hash: blake3(b"compiler build"),
            api_major: 1,
            review_config_hash: config().hash(),
        }
    }

    fn look_key() -> LookReviewKey {
        LookReviewKey {
            look_hash: blake3(b"look"),
            sim_hash: blake3(b"sim"),
            route_tape_hash: tape_hash(b"winning route"),
            render_build_hash: blake3(b"render build"),
            check_versions: vec![("contrast".to_owned(), 1), ("flicker".to_owned(), 1)],
            viewports: vec![[960, 540], [390, 844]],
            tier: 1,
        }
    }

    fn all_distinct(digests: &[[u8; 32]]) -> bool {
        digests.iter().collect::<BTreeSet<_>>().len() == digests.len()
    }

    #[test]
    fn review_config_hash_covers_every_field() {
        assert_eq!(config().hash(), config().hash());
        let variants = [
            config(),
            ReviewConfig {
                seed_set: vec![1, 2, 4],
                ..config()
            },
            ReviewConfig {
                seed_set: vec![1, 2],
                ..config()
            },
            ReviewConfig {
                seed_set: vec![1, 2, 3, 4],
                ..config()
            },
            ReviewConfig {
                seed_set: vec![u64::MAX],
                ..config()
            },
            ReviewConfig {
                seed_set: vec![u64::MAX - 1],
                ..config()
            },
            ReviewConfig {
                work_unit_budget: 50_001,
                ..config()
            },
            ReviewConfig {
                bot_profile_version: 2,
                ..config()
            },
            ReviewConfig {
                verdict_policy_version: 2,
                ..config()
            },
        ];
        let digests: Vec<[u8; 32]> = variants.iter().map(ReviewConfig::hash).collect();
        assert!(all_distinct(&digests), "{digests:?}");
    }

    #[test]
    fn bumping_the_compiler_build_misses_the_review_cache() {
        let mut cache = BTreeMap::new();
        cache.insert(sim_key().digest(), "proved");
        assert_eq!(cache.get(&sim_key().digest()), Some(&"proved"));
        let bumped = SimReviewKey {
            compiler_build_hash: blake3(b"compiler build 2"),
            ..sim_key()
        };
        assert_eq!(cache.get(&bumped.digest()), None);
        let review_bumped = SimReviewKey {
            review_build_hash: blake3(b"review build 2"),
            ..sim_key()
        };
        assert_eq!(cache.get(&review_bumped.digest()), None);
        let api_bumped = SimReviewKey {
            api_major: 2,
            ..sim_key()
        };
        assert_eq!(cache.get(&api_bumped.digest()), None);
    }

    #[test]
    fn the_sim_review_key_changes_with_each_of_its_parts() {
        let base = sim_key();
        let a = base.sim_hash;
        let b = base.review_build_hash;
        let keys = [
            base,
            SimReviewKey {
                sim_hash: blake3(b"sim 2"),
                ..base
            },
            SimReviewKey {
                review_build_hash: blake3(b"review build 2"),
                ..base
            },
            SimReviewKey {
                compiler_build_hash: blake3(b"compiler build 2"),
                ..base
            },
            SimReviewKey {
                api_major: 2,
                ..base
            },
            SimReviewKey {
                review_config_hash: ReviewConfig {
                    work_unit_budget: 1,
                    ..config()
                }
                .hash(),
                ..base
            },
            SimReviewKey {
                sim_hash: b,
                review_build_hash: a,
                ..base
            },
        ];
        let digests: Vec<[u8; 32]> = keys.iter().map(SimReviewKey::digest).collect();
        assert!(all_distinct(&digests), "{digests:?}");
        assert_eq!(sim_key().digest(), base.digest());
    }

    #[test]
    fn the_look_review_key_changes_with_each_of_its_parts() {
        let base = look_key();
        let keys = [
            base.clone(),
            LookReviewKey {
                look_hash: blake3(b"look 2"),
                ..look_key()
            },
            LookReviewKey {
                sim_hash: blake3(b"sim 2"),
                ..look_key()
            },
            LookReviewKey {
                look_hash: base.sim_hash,
                sim_hash: base.look_hash,
                ..look_key()
            },
            LookReviewKey {
                route_tape_hash: tape_hash(b"another route"),
                ..look_key()
            },
            LookReviewKey {
                render_build_hash: blake3(b"render build 2"),
                ..look_key()
            },
            LookReviewKey {
                check_versions: vec![("contrast".to_owned(), 1), ("flicker".to_owned(), 2)],
                ..look_key()
            },
            LookReviewKey {
                check_versions: vec![("contrast".to_owned(), 1)],
                ..look_key()
            },
            LookReviewKey {
                check_versions: vec![("contrast".to_owned(), 11), ("flicker".to_owned(), 1)],
                ..look_key()
            },
            LookReviewKey {
                check_versions: vec![("contrast1".to_owned(), 1), ("flicker".to_owned(), 1)],
                ..look_key()
            },
            LookReviewKey {
                viewports: vec![[960, 540]],
                ..look_key()
            },
            LookReviewKey {
                viewports: vec![[960, 540], [844, 390]],
                ..look_key()
            },
            LookReviewKey {
                tier: 2,
                ..look_key()
            },
        ];
        let digests: Vec<[u8; 32]> = keys.iter().map(LookReviewKey::digest).collect();
        assert!(all_distinct(&digests), "{digests:?}");
        assert_eq!(look_key().digest(), base.digest());
        assert_ne!(look_key().route_tape_hash, [0; 32]);
    }

    #[test]
    fn a_look_only_edit_keeps_the_sim_review_key_and_misses_the_look_review_key() {
        let base = fixture("goose-solo.json");
        let mut relabelled = base.clone();
        *field(nth(field(&mut relabelled, "text"), 0), "text") =
            Value::String("Apple Goose Returns".to_owned());
        let mut slower = base.clone();
        let thing = nth(field(&mut slower, "things"), 0);
        *field(field(thing, "body"), "speed") = Value::Number(1.5);
        let keys = |doc: &Value| {
            let h = hashes(&Recipe::from_value(doc.clone()));
            let sim = SimReviewKey {
                sim_hash: h.sim,
                ..sim_key()
            };
            let look = LookReviewKey {
                look_hash: h.look,
                sim_hash: h.sim,
                ..look_key()
            };
            (sim.digest(), look.digest())
        };
        let (sim, look) = keys(&base);
        let (relabelled_sim, relabelled_look) = keys(&relabelled);
        assert_eq!(relabelled_sim, sim);
        assert_ne!(relabelled_look, look);
        let (slower_sim, slower_look) = keys(&slower);
        assert_ne!(slower_sim, sim);
        assert_ne!(slower_look, look);
    }
}
