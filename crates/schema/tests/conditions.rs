//! Condition trees and their text form (rules.md 2): every example in section 2.2 parses to the
//! tree shown and prints back in its canonical spelling, trees round-trip through text, the
//! lexical rules hold, a rule reads `option` through a match or a code literal, and the caps of
//! section 2.1 bound a condition's size. A condition's tree is read where the recipe stores it.

#[cfg(test)]
mod conditions {
    use schema::{Recipe, Value, canonical_json, parse_condition, parse_json, validate};
    use std::path::Path;

    // rules.md 2.2, the examples that are conditions on their own.
    const EXAMPLES: [(&str, &str); 5] = [
        (
            "apples of owner(other) > 0",
            r#"{ "cmp": ">", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } }, "r": 0 }"#,
        ),
        (
            "in-state(self, goose-mind, sneak)",
            r#"{ "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind", "state": "sneak" }"#,
        ),
        (
            "count(tag:beetle) == 0",
            r#"{ "cmp": "==", "l": { "agg": "count", "of": { "sel": "tag", "tag": "beetle" } }, "r": 0 }"#,
        ),
        (
            "max(apples of each-player) >= 2",
            r#"{ "cmp": ">=", "l": { "agg": "max", "over": { "stat": "apples", "of": { "sel": "each-player" } } }, "r": 2 }"#,
        ),
        (
            "any(each-player, apples >= 2)",
            r#"{ "agg": "any", "of": { "sel": "each-player" }, "where": { "cmp": ">=", "l": { "stat": "apples" }, "r": 2 } }"#,
        ),
    ];

    fn json(text: &str) -> Value {
        parse_json(text).unwrap()
    }

    // The tree the schema stores for `cond` as the `if` of a rule.
    fn stored_tree(cond: &str) -> String {
        let mut doc = base();
        set(
            &mut doc,
            &["rules", "#out-of-time", "if"],
            Value::String(cond.to_owned()),
        );
        stored_if(&doc, "out-of-time")
    }

    fn same_tree(text: &str, want: &str) {
        assert!(parse_condition(text).is_ok(), "{text} doesn't parse");
        assert_eq!(stored_tree(text), canonical_json(&json(want)), "{text}");
    }

    #[test]
    fn every_rules_md_example_parses_to_the_tree_shown() {
        for (text, want) in EXAMPLES {
            same_tree(text, want);
            let printed = parse_condition(text).unwrap().to_text();
            assert_eq!(printed, text, "{text} isn't printed canonically");
        }
        same_tree(
            "in-state(self, goose-mind, sneak) && apples of owner(other) > 0",
            r#"{ "and": [
                { "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind", "state": "sneak" },
                { "cmp": ">", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } },
                  "r": 0 } ] }"#,
        );
        same_tree(
            "schedule-done(waves) && count(tag:beetle) == 0",
            r#"{ "and": [
                { "atom": "schedule-done", "schedule": "waves" },
                { "cmp": "==", "l": { "agg": "count", "of": { "sel": "tag", "tag": "beetle" } }, "r": 0 } ] }"#,
        );
    }

    #[test]
    fn a_stored_tree_is_kept_as_written() {
        for (_, tree) in EXAMPLES {
            let mut doc = base();
            set(&mut doc, &["rules", "#out-of-time", "if"], json(tree));
            assert_eq!(stored_if(&doc, "out-of-time"), canonical_json(&json(tree)));
        }
    }

    #[test]
    fn operators_bind_as_the_grammar_says() {
        same_tree(
            "apples > 1 && coins > 2 || time < 3",
            r#"{ "or": [
                { "and": [ { "cmp": ">", "l": { "stat": "apples" }, "r": 1 },
                           { "cmp": ">", "l": { "stat": "coins" }, "r": 2 } ] },
                { "cmp": "<", "l": { "stat": "time" }, "r": 3 } ] }"#,
        );
        same_tree(
            "apples > 1 && (coins > 2 || time < 3)",
            r#"{ "and": [
                { "cmp": ">", "l": { "stat": "apples" }, "r": 1 },
                { "or": [ { "cmp": ">", "l": { "stat": "coins" }, "r": 2 },
                          { "cmp": "<", "l": { "stat": "time" }, "r": 3 } ] } ] }"#,
        );
        same_tree(
            "!in-state(self, chill, warm)",
            r#"{ "not": { "atom": "in-state", "of": { "sel": "self" }, "machine": "chill", "state": "warm" } }"#,
        );
        same_tree(
            "apples * 2 > coins",
            r#"{ "cmp": ">", "l": { "math": "*", "args": [ { "stat": "apples" }, 2 ] }, "r": { "stat": "coins" } }"#,
        );
        same_tree(
            "apples - 1 >= 0",
            r#"{ "cmp": ">=", "l": { "math": "-", "args": [ { "stat": "apples" }, 1 ] }, "r": 0 }"#,
        );
        same_tree(
            "-1 * bite < 0",
            r#"{ "cmp": "<", "l": { "math": "*", "args": [ -1, { "stat": "bite" } ] }, "r": 0 }"#,
        );
        same_tree(
            "max(apples, coins) >= 2",
            r#"{ "cmp": ">=", "l": { "math": "max", "args": [ { "stat": "apples" }, { "stat": "coins" } ] }, "r": 2 }"#,
        );
        same_tree(
            "sum(apples of each-player) >= 10",
            r#"{ "cmp": ">=", "l": { "agg": "sum", "over": { "stat": "apples", "of": { "sel": "each-player" } } }, "r": 10 }"#,
        );
        same_tree(
            "all(each-player, apples >= 2)",
            r#"{ "agg": "all", "of": { "sel": "each-player" }, "where": { "cmp": ">=", "l": { "stat": "apples" }, "r": 2 } }"#,
        );
        same_tree("true", "true");
        same_tree("false", "false");
    }

    #[test]
    fn names_with_hyphens_and_digits_are_one_name() {
        same_tree(
            "apples-2 > 0",
            r#"{ "cmp": ">", "l": { "stat": "apples-2" }, "r": 0 }"#,
        );
        same_tree(
            "carrying of goose > 0",
            r#"{ "cmp": ">", "l": { "stat": "carrying", "of": { "sel": "thing", "thing": "goose" } }, "r": 0 }"#,
        );
        same_tree(
            "hp of player:2 > 0",
            r#"{ "cmp": ">", "l": { "stat": "hp", "of": { "sel": "player", "seat": "p2" } }, "r": 0 }"#,
        );
        same_tree(
            "score of team:reds >= 3",
            r#"{ "cmp": ">=", "l": { "stat": "score", "of": { "sel": "team", "team": "reds" } }, "r": 3 }"#,
        );
        same_tree(
            "apples of hero(viewer) > 0",
            r#"{ "cmp": ">", "l": { "stat": "apples", "of": { "sel": "hero", "of": { "sel": "viewer" } } }, "r": 0 }"#,
        );
    }

    #[test]
    fn named_arguments_resolve_like_positional_ones() {
        assert_eq!(
            stored_tree("in-state(of: self, machine: goose-mind, state: sneak)"),
            stored_tree("in-state(self, goose-mind, sneak)")
        );
        assert_eq!(
            parse_condition("in-state(of: self, machine: goose-mind, state: sneak)").unwrap(),
            parse_condition("in-state(self, goose-mind, sneak)").unwrap()
        );
    }

    #[test]
    fn rejects_malformed_and_mistyped_text() {
        for bad in [
            "",
            "apples >",
            "apples of",
            "(apples > 1",
            "apples > 1)",
            "apples >= 2 coins",
            "apples > 1 and coins > 2",
            "count(tag:beetle)",
            "tag:beetle > 0",
            "self > 0",
            "apples",
            "apples / 2 > 1",
            "goose.apples > 0",
            "apples > \"1\"",
        ] {
            assert!(parse_condition(bad).is_err(), "{bad:?} parsed");
        }
    }

    // A small deterministic generator of well-typed trees, each with a fully bracketed text form.
    // No node has a child of its own kind, so the tree a text means is never in question.
    struct Gen(u64);

    impl Gen {
        fn next(&mut self, n: usize) -> usize {
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            usize::try_from(self.0 >> 33).unwrap() % n
        }

        fn num(&mut self, depth: u32, parent: &str) -> (String, String) {
            let stats = ["apples", "coins", "hp"];
            let owners = [
                ("self", r#"{ "sel": "self" }"#),
                (
                    "owner(other)",
                    r#"{ "sel": "owner", "of": { "sel": "other" } }"#,
                ),
                ("goose", r#"{ "sel": "thing", "thing": "goose" }"#),
            ];
            let pick = if depth == 0 {
                self.next(4)
            } else {
                self.next(7)
            };
            match pick {
                0 => {
                    let n = self.next(20);
                    (n.to_string(), n.to_string())
                }
                1 => {
                    let s = stats[self.next(3)];
                    (format!(r#"{{ "stat": "{s}" }}"#), s.to_owned())
                }
                2 => {
                    let s = stats[self.next(3)];
                    let (text, tree) = owners[self.next(3)];
                    (
                        format!(r#"{{ "stat": "{s}", "of": {tree} }}"#),
                        format!("{s} of {text}"),
                    )
                }
                3 => (
                    r#"{ "agg": "count", "of": { "sel": "tag", "tag": "beetle" } }"#.to_owned(),
                    "count(tag:beetle)".to_owned(),
                ),
                _ => {
                    let ops: Vec<&str> = ["+", "-", "*"]
                        .into_iter()
                        .filter(|o| *o != parent)
                        .collect();
                    let op = ops[self.next(ops.len())];
                    let (lt, lx) = self.num(depth - 1, op);
                    let (rt, rx) = self.num(depth - 1, op);
                    (
                        format!(r#"{{ "math": "{op}", "args": [{lt}, {rt}] }}"#),
                        format!("({lx}) {op} ({rx})"),
                    )
                }
            }
        }

        fn cond(&mut self, depth: u32, parent: &str) -> (String, String) {
            let kinds: Vec<&str> = ["cmp", "atom", "not", "and", "or", "any"]
                .into_iter()
                .take(if depth == 0 { 2 } else { 6 })
                .filter(|k| *k != parent)
                .collect();
            match kinds[self.next(kinds.len())] {
                "cmp" => {
                    let op = ["<", "<=", "==", "!=", ">=", ">"][self.next(6)];
                    let (lt, lx) = self.num(depth.min(2), "");
                    let (rt, rx) = self.num(depth.min(2), "");
                    (
                        format!(r#"{{ "cmp": "{op}", "l": {lt}, "r": {rt} }}"#),
                        format!("({lx}) {op} ({rx})"),
                    )
                }
                "atom" => {
                    let state = ["wander", "sneak", "flee"][self.next(3)];
                    (
                        format!(
                            r#"{{ "atom": "in-state", "of": {{ "sel": "self" }}, "machine": "goose-mind", "state": "{state}" }}"#
                        ),
                        format!("in-state(self, goose-mind, {state})"),
                    )
                }
                "not" => {
                    let (t, x) = self.cond(depth - 1, "not");
                    (format!(r#"{{ "not": {t} }}"#), format!("!({x})"))
                }
                "any" => {
                    let (t, x) = self.cond(depth - 1, "any");
                    (
                        format!(
                            r#"{{ "agg": "any", "of": {{ "sel": "each-player" }}, "where": {t} }}"#
                        ),
                        format!("any(each-player, {x})"),
                    )
                }
                join => {
                    let (lt, lx) = self.cond(depth - 1, join);
                    let (rt, rx) = self.cond(depth - 1, join);
                    let op = if join == "and" { "&&" } else { "||" };
                    (
                        format!(r#"{{ "{join}": [{lt}, {rt}] }}"#),
                        format!("({lx}) {op} ({rx})"),
                    )
                }
            }
        }
    }

    #[test]
    fn trees_round_trip_through_text() {
        let mut generate = Gen(0x00c0_ffee);
        for _ in 0..300 {
            let (tree, text) = generate.cond(3, "");
            let want = canonical_json(&json(&tree));
            assert_eq!(stored_tree(&text), want, "{text}");
            let parsed = parse_condition(&text).unwrap_or_else(|e| panic!("{text}: {e:?}"));
            let printed = parsed.to_text();
            let again = parse_condition(&printed).unwrap_or_else(|e| panic!("{printed}: {e:?}"));
            assert_eq!(again, parsed, "{printed}");
            assert_eq!(again.to_text(), printed);
            assert_eq!(stored_tree(&printed), want, "{printed}");
        }
    }

    fn base() -> Value {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/rename-base.json");
        json(&std::fs::read_to_string(path).unwrap())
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

    fn set(doc: &mut Value, path: &[&str], value: Value) {
        let mut here = doc;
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
        *here = value;
    }

    fn push(doc: &mut Value, key: &str, element: &str) {
        let Value::Object(fields) = doc else {
            panic!("not an object");
        };
        let Some((_, Value::Array(list))) = fields.iter_mut().find(|(k, _)| k == key) else {
            panic!("no {key}");
        };
        list.push(json(element));
    }

    fn stored_if(doc: &Value, rule: &str) -> String {
        let recipe = Recipe::from_json(&canonical_json(doc)).unwrap();
        let stored = parse_json(&recipe.to_json()).unwrap();
        let rules = stored.get("rules").and_then(Value::as_array).unwrap();
        let found = rules.iter().find(|r| r.id() == Some(rule)).unwrap();
        canonical_json(found.get("if").unwrap())
    }

    fn accepted(doc: &Value) -> bool {
        Recipe::from_json(&canonical_json(doc)).is_ok_and(|r| validate(&r).is_ok())
    }

    #[test]
    fn a_choose_option_is_read_through_a_match() {
        let mut doc = base();
        push(
            &mut doc,
            "controls",
            r#"{ "id": "quiz-1", "rank": "m", "scheme": "choose", "player": "each",
                 "options": [ { "id": "a", "rank": "h", "text": "heading" },
                              { "id": "b", "rank": "m", "text": "heading" } ] }"#,
        );
        push(
            &mut doc,
            "rules",
            r#"{ "id": "right", "rank": "m", "when": { "event": "choice", "control": "quiz-1" },
                 "if": "event(option) == b", "do": [ { "act": "win" } ] }"#,
        );
        push(
            &mut doc,
            "rules",
            r#"{ "id": "wrong", "rank": "t", "when": { "event": "choice", "control": "quiz-1" },
                 "if": "event(option) != b", "do": [ { "act": "lose" } ] }"#,
        );
        assert_eq!(
            stored_if(&doc, "right"),
            canonical_json(&json(r#"{ "match": "option", "is": "b" }"#))
        );
        assert_eq!(
            stored_if(&doc, "wrong"),
            canonical_json(&json(r#"{ "not": { "match": "option", "is": "b" } }"#))
        );
    }

    #[test]
    fn a_code_option_is_compared_with_a_code_literal() {
        let mut doc = base();
        push(
            &mut doc,
            "controls",
            r#"{ "id": "vault-lock", "rank": "m", "scheme": "code", "player": "each",
                 "length": 4, "alphabet": 10 }"#,
        );
        push(
            &mut doc,
            "rules",
            r#"{ "id": "open", "rank": "m",
                 "when": { "event": "choice", "control": "vault-lock", "verb": "confirm" },
                 "if": "event(option) == code(1, 2, 3, 4)", "do": [ { "act": "win" } ] }"#,
        );
        assert_eq!(
            stored_if(&doc, "open"),
            canonical_json(&json(
                r#"{ "cmp": "==", "l": { "event": "option" }, "r": { "code": [1, 2, 3, 4] } }"#
            ))
        );
    }

    #[test]
    fn conditions_are_capped_at_twelve_levels_and_64_nodes() {
        let rule_if = &["rules", "#out-of-time", "if"];
        let mut doc = base();
        set(
            &mut doc,
            rule_if,
            Value::String("spare > 0 && clock >= 0".to_owned()),
        );
        assert!(accepted(&doc));

        let deep = format!("{}spare > 0", "!".repeat(12));
        let mut doc = base();
        set(&mut doc, rule_if, Value::String(deep));
        assert!(!accepted(&doc), "a condition 13 levels deep was accepted");

        let wide = (0..22)
            .map(|n| format!("spare > {n}"))
            .collect::<Vec<_>>()
            .join(" && ");
        let mut doc = base();
        set(&mut doc, rule_if, Value::String(wide));
        assert!(!accepted(&doc), "a condition of 67 nodes was accepted");
    }

    #[test]
    fn a_stat_read_resolves_its_owner_at_validation() {
        let rule_if = &["rules", "#out-of-time", "if"];
        let mut doc = base();
        set(
            &mut doc,
            rule_if,
            Value::String("spare of each-player > 0".to_owned()),
        );
        assert!(!accepted(&doc), "of on a game stat was accepted");
        let mut doc = base();
        set(&mut doc, rule_if, Value::String("missing > 0".to_owned()));
        assert!(!accepted(&doc), "an undeclared stat was accepted");
        let mut doc = base();
        set(
            &mut doc,
            rule_if,
            Value::String("count(tag:runner) > 0".to_owned()),
        );
        assert!(accepted(&doc));
    }
}
