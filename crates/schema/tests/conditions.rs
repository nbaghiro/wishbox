//! Condition trees and their text form (rules.md 2): every example in section 2.2 parses to the
//! tree shown and prints back in its canonical spelling, trees round-trip through text, the
//! lexical rules hold, a rule reads `option` through a match or a code literal, and the caps of
//! section 2.1 bound a condition's size. A condition's tree is read where the recipe stores it.

#[cfg(test)]
mod conditions {
    use schema::{
        Condition, ConditionError, Num, Path as RecipePath, Recipe, Segment, Selector, StatRef,
        ValidationCode, Value, canonical_json, parse_condition, parse_json, validate,
    };
    use std::path::Path;

    // rules.md 2.2, the examples that are conditions on their own.
    const EXAMPLES: [(&str, &str); 5] = [
        (
            "apples of owner(other) > 0",
            r#"{ "cmp": "gt", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } }, "r": 0 }"#,
        ),
        (
            "in-state(self, goose-mind, sneak)",
            r#"{ "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind", "state": "sneak" }"#,
        ),
        (
            "count(tag:beetle) == 0",
            r#"{ "cmp": "eq", "l": { "agg": "count", "of": { "sel": "tag", "tag": "beetle" } }, "r": 0 }"#,
        ),
        (
            "max(apples of each-player) >= 2",
            r#"{ "cmp": "ge", "l": { "agg": "max", "over": { "stat": "apples", "of": { "sel": "each-player" } } }, "r": 2 }"#,
        ),
        (
            "any(each-player, apples >= 2)",
            r#"{ "agg": "any", "of": { "sel": "each-player" }, "where": { "cmp": "ge", "l": { "stat": "apples" }, "r": 2 } }"#,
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
        // The selector example, read where a selector goes.
        let nearest = r#"{ "sel": "query", "query": "nearest", "among": { "sel": "hero" },
            "from": { "sel": "self" } }"#;
        same_tree(
            "count(nearest(hero, from: self)) == 1",
            &format!(r#"{{ "cmp": "eq", "l": {{ "agg": "count", "of": {nearest} }}, "r": 1 }}"#),
        );
        let read = Selector::from_value(&json(nearest)).unwrap();
        assert_eq!(read.to_text(), "nearest(hero, from: self)");
        same_tree(
            "in-state(self, goose-mind, sneak) && apples of owner(other) > 0",
            r#"{ "and": [
                { "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind", "state": "sneak" },
                { "cmp": "gt", "l": { "stat": "apples", "of": { "sel": "owner", "of": { "sel": "other" } } },
                  "r": 0 } ] }"#,
        );
        same_tree(
            "schedule-done(waves) && count(tag:beetle) == 0",
            r#"{ "and": [
                { "atom": "schedule-done", "schedule": "waves" },
                { "cmp": "eq", "l": { "agg": "count", "of": { "sel": "tag", "tag": "beetle" } }, "r": 0 } ] }"#,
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
                { "and": [ { "cmp": "gt", "l": { "stat": "apples" }, "r": 1 },
                           { "cmp": "gt", "l": { "stat": "coins" }, "r": 2 } ] },
                { "cmp": "lt", "l": { "stat": "time" }, "r": 3 } ] }"#,
        );
        same_tree(
            "apples > 1 && (coins > 2 || time < 3)",
            r#"{ "and": [
                { "cmp": "gt", "l": { "stat": "apples" }, "r": 1 },
                { "or": [ { "cmp": "gt", "l": { "stat": "coins" }, "r": 2 },
                          { "cmp": "lt", "l": { "stat": "time" }, "r": 3 } ] } ] }"#,
        );
        same_tree(
            "!in-state(self, chill, warm)",
            r#"{ "not": { "atom": "in-state", "of": { "sel": "self" }, "machine": "chill", "state": "warm" } }"#,
        );
        same_tree(
            "apples * 2 > coins",
            r#"{ "cmp": "gt", "l": { "math": "mul", "args": [ { "stat": "apples" }, 2 ] }, "r": { "stat": "coins" } }"#,
        );
        same_tree(
            "apples - 1 >= 0",
            r#"{ "cmp": "ge", "l": { "math": "sub", "args": [ { "stat": "apples" }, 1 ] }, "r": 0 }"#,
        );
        same_tree(
            "-1 * bite < 0",
            r#"{ "cmp": "lt", "l": { "math": "mul", "args": [ -1, { "stat": "bite" } ] }, "r": 0 }"#,
        );
        same_tree(
            "max(apples, coins) >= 2",
            r#"{ "cmp": "ge", "l": { "math": "max", "args": [ { "stat": "apples" }, { "stat": "coins" } ] }, "r": 2 }"#,
        );
        same_tree(
            "sum(apples of each-player) >= 10",
            r#"{ "cmp": "ge", "l": { "agg": "sum", "over": { "stat": "apples", "of": { "sel": "each-player" } } }, "r": 10 }"#,
        );
        same_tree(
            "all(each-player, apples >= 2)",
            r#"{ "agg": "all", "of": { "sel": "each-player" }, "where": { "cmp": "ge", "l": { "stat": "apples" }, "r": 2 } }"#,
        );
        same_tree("true", "true");
        same_tree("false", "false");
    }

    #[test]
    fn names_with_hyphens_and_digits_are_one_name() {
        same_tree(
            "apples-2 > 0",
            r#"{ "cmp": "gt", "l": { "stat": "apples-2" }, "r": 0 }"#,
        );
        same_tree(
            "carrying of goose > 0",
            r#"{ "cmp": "gt", "l": { "stat": "carrying", "of": { "sel": "thing", "thing": "goose" } }, "r": 0 }"#,
        );
        same_tree(
            "hp of player:2 > 0",
            r#"{ "cmp": "gt", "l": { "stat": "hp", "of": { "sel": "player", "seat": "p2" } }, "r": 0 }"#,
        );
        same_tree(
            "score of team:reds >= 3",
            r#"{ "cmp": "ge", "l": { "stat": "score", "of": { "sel": "team", "team": "reds" } }, "r": 3 }"#,
        );
        same_tree(
            "apples of hero(viewer) > 0",
            r#"{ "cmp": "gt", "l": { "stat": "apples", "of": { "sel": "hero", "of": { "sel": "viewer" } } }, "r": 0 }"#,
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
                    let ops: Vec<(&str, &str)> = [("add", "+"), ("sub", "-"), ("mul", "*")]
                        .into_iter()
                        .filter(|(name, _)| *name != parent)
                        .collect();
                    let (name, op) = ops[self.next(ops.len())];
                    let (lt, lx) = self.num(depth - 1, name);
                    let (rt, rx) = self.num(depth - 1, name);
                    (
                        format!(r#"{{ "math": "{name}", "args": [{lt}, {rt}] }}"#),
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
                    let (name, op) = [
                        ("lt", "<"),
                        ("le", "<="),
                        ("eq", "=="),
                        ("ne", "!="),
                        ("ge", ">="),
                        ("gt", ">"),
                    ][self.next(6)];
                    let (lt, lx) = self.num(depth.min(2), "");
                    let (rt, rx) = self.num(depth.min(2), "");
                    (
                        format!(r#"{{ "cmp": "{name}", "l": {lt}, "r": {rt} }}"#),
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
                r#"{ "cmp": "eq", "l": { "event": "option" }, "r": { "code": [1, 2, 3, 4] } }"#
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

    // rules.md 2.1: operators are stored by name and the text form keeps the symbols.
    const CMP: [(&str, &str); 6] = [
        ("lt", "<"),
        ("le", "<="),
        ("eq", "=="),
        ("ne", "!="),
        ("ge", ">="),
        ("gt", ">"),
    ];
    const MATH: [(&str, &str); 3] = [("add", "+"), ("sub", "-"), ("mul", "*")];

    #[test]
    fn operators_are_stored_by_name_and_written_as_symbols() {
        for (name, symbol) in CMP {
            let text = format!("apples {symbol} 1");
            let tree = json(&format!(
                r#"{{ "cmp": "{name}", "l": {{ "stat": "apples" }}, "r": 1 }}"#
            ));
            let parsed = parse_condition(&text).unwrap();
            assert_eq!(canonical_json(&parsed.to_value()), canonical_json(&tree));
            assert_eq!(Condition::from_value(&tree), Ok(parsed.clone()));
            assert_eq!(parsed.to_text(), text);
            assert_eq!(stored_tree(&text), canonical_json(&tree));
            let symbolic = json(&format!(
                r#"{{ "cmp": "{symbol}", "l": {{ "stat": "apples" }}, "r": 1 }}"#
            ));
            assert!(
                Condition::from_value(&symbolic).is_err(),
                "a stored {symbol:?} was read"
            );
        }
        for (name, symbol) in MATH {
            let text = format!("apples {symbol} 2 > 0");
            let num = json(&format!(
                r#"{{ "math": "{name}", "args": [{{ "stat": "apples" }}, 2] }}"#
            ));
            let tree = json(&format!(
                r#"{{ "cmp": "gt", "l": {}, "r": 0 }}"#,
                canonical_json(&num)
            ));
            let parsed = parse_condition(&text).unwrap();
            assert_eq!(canonical_json(&parsed.to_value()), canonical_json(&tree));
            assert_eq!(parsed.to_text(), text);
            let read = Num::from_value(&num).unwrap_or_else(|| panic!("{name}"));
            assert_eq!(canonical_json(&read.to_value()), canonical_json(&num));
            assert_eq!(read.to_text(), format!("apples {symbol} 2"));
            let symbolic = json(&format!(
                r#"{{ "math": "{symbol}", "args": [{{ "stat": "apples" }}, 2] }}"#
            ));
            assert!(
                Num::from_value(&symbolic).is_none(),
                "a stored {symbol:?} was read"
            );
        }
        for name in ["min", "max"] {
            let num = json(&format!(
                r#"{{ "math": "{name}", "args": [{{ "stat": "apples" }}, 2] }}"#
            ));
            let read = Num::from_value(&num).unwrap_or_else(|| panic!("{name}"));
            assert_eq!(canonical_json(&read.to_value()), canonical_json(&num));
            assert_eq!(read.to_text(), format!("{name}(apples, 2)"));
        }
    }

    #[test]
    fn a_stored_tree_with_an_operator_symbol_is_refused() {
        let mut doc = base();
        set(
            &mut doc,
            &["rules", "#out-of-time", "if"],
            json(r#"{ "cmp": ">", "l": { "stat": "spare" }, "r": 0 }"#),
        );
        assert!(!accepted(&doc), "a stored \">\" was accepted");
        set(
            &mut doc,
            &["rules", "#out-of-time", "if"],
            json(r#"{ "cmp": "gt", "l": { "stat": "spare" }, "r": 0 }"#),
        );
        assert!(accepted(&doc));
    }

    // A tree of `k` comparisons `spare + 1 > n` (five nodes each) and `m` comparisons `spare > n`
    // (three nodes each) under one `&&`: 5k + 3m + 1 nodes, counting every node of the stored
    // Bool and Num tree.
    fn conjunction(k: usize, m: usize) -> String {
        let with_math = (0..k).map(|n| format!("spare + 1 > {n}"));
        let plain = (0..m).map(|n| format!("spare > {n}"));
        with_math.chain(plain).collect::<Vec<_>>().join(" && ")
    }

    #[test]
    fn the_node_cap_counts_arithmetic_and_its_arguments() {
        let at_cap = parse_condition(&conjunction(12, 1)).unwrap();
        assert_eq!(Condition::from_value(&at_cap.to_value()), Ok(at_cap));
        assert_eq!(
            parse_condition(&conjunction(11, 3)),
            Err(ConditionError::TooLarge),
            "65 nodes"
        );
        let mut doc = base();
        set(
            &mut doc,
            &["rules", "#out-of-time", "if"],
            Value::String(conjunction(12, 1)),
        );
        assert!(accepted(&doc), "a condition of 64 nodes was refused");
        set(
            &mut doc,
            &["rules", "#out-of-time", "if"],
            Value::String(conjunction(11, 3)),
        );
        assert!(!accepted(&doc), "a condition of 65 nodes was accepted");
    }

    // `spare` wrapped in `levels` additions, far past the depth cap with few nodes.
    fn deep_num(levels: usize) -> String {
        let mut num = r#"{ "stat": "spare" }"#.to_owned();
        for _ in 0..levels {
            num = format!(r#"{{ "math": "add", "args": [{num}, 1] }}"#);
        }
        num
    }

    #[test]
    fn the_caps_reach_inside_parameters_and_selectors() {
        let deep = deep_num(20);
        let in_chance = json(&format!(r#"{{ "atom": "chance", "p": {deep} }}"#));
        assert_eq!(
            Condition::from_value(&in_chance),
            Err(ConditionError::TooDeep)
        );
        let in_query = |wrap: &str| {
            let query = format!(
                r#"{{ "sel": "query", "query": "in-radius", "from": {{ "sel": "self" }}, "r": {deep},
                     "among": {{ "sel": "tag", "tag": "beetle" }} }}"#
            );
            let of = wrap.replace("QUERY", &query);
            json(&format!(
                r#"{{ "cmp": "eq", "l": {{ "agg": "count", "of": {of} }}, "r": 0 }}"#
            ))
        };
        for wrap in [
            "QUERY",
            r#"{ "sel": "team-of", "of": QUERY }"#,
            r#"{ "sel": "members", "of": { "sel": "team-of", "of": QUERY } }"#,
            r#"{ "sel": "owner", "of": QUERY }"#,
            r#"{ "sel": "hero", "of": { "sel": "owner", "of": QUERY } }"#,
        ] {
            assert_eq!(
                Condition::from_value(&in_query(wrap)),
                Err(ConditionError::TooDeep),
                "{wrap}"
            );
        }
        let wide: Vec<String> = (0..70).map(|n| n.to_string()).collect();
        let wide = json(&format!(
            r#"{{ "atom": "chance", "p": {{ "math": "max", "args": [{}] }} }}"#,
            wide.join(", ")
        ));
        assert_eq!(Condition::from_value(&wide), Err(ConditionError::TooLarge));
    }

    #[test]
    fn owner_and_hero_selectors_take_only_an_optional_of() {
        for good in [
            r#"{ "sel": "hero" }"#,
            r#"{ "sel": "hero", "of": { "sel": "viewer" } }"#,
            r#"{ "sel": "owner" }"#,
            r#"{ "sel": "owner", "of": { "sel": "other" } }"#,
            r#"{ "sel": "team-of", "of": { "sel": "self" } }"#,
            r#"{ "sel": "members", "of": { "sel": "team-of", "of": { "sel": "self" } } }"#,
        ] {
            let sel = Selector::from_value(&json(good)).unwrap_or_else(|| panic!("{good}"));
            assert_eq!(canonical_json(&sel.to_value()), canonical_json(&json(good)));
        }
        for bad in [
            r#"{ "sel": "hero", "tag": "goose" }"#,
            r#"{ "sel": "hero", "of": { "sel": "viewer" }, "tag": "goose" }"#,
            r#"{ "sel": "hero", "of": "viewer" }"#,
            r#"{ "sel": "owner", "thing": "goose" }"#,
            r#"{ "sel": "team-of" }"#,
            r#"{ "sel": "members", "of": { "sel": "self" }, "team": "red" }"#,
        ] {
            assert!(Selector::from_value(&json(bad)).is_none(), "{bad}");
        }
    }

    #[test]
    fn a_tag_or_team_selector_needs_a_name() {
        assert!(parse_condition("count(tag:beetle) == 0").is_ok());
        assert!(parse_condition("count(members(team:red)) == 0").is_ok());
        for bad in [
            "count(tag:) == 0",
            "count(members(team:)) == 0",
            "has-tag(tag:, beetle)",
        ] {
            assert!(parse_condition(bad).is_err(), "{bad:?} parsed");
        }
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

    // rules.md 2.1 and things-and-players.md 4.1: each selector's text and its stored object,
    // read inside `count(...)` where a selector sits.
    const SELECTORS: [(&str, &str); 14] = [
        ("self", r#"{ "sel": "self" }"#),
        ("owner", r#"{ "sel": "owner" }"#),
        ("hero", r#"{ "sel": "hero" }"#),
        (
            "owner(other)",
            r#"{ "sel": "owner", "of": { "sel": "other" } }"#,
        ),
        ("player:2", r#"{ "sel": "player", "seat": "p2" }"#),
        ("team:reds", r#"{ "sel": "team", "team": "reds" }"#),
        ("goose", r#"{ "sel": "thing", "thing": "goose" }"#),
        ("tag:beetle", r#"{ "sel": "tag", "tag": "beetle" }"#),
        (
            "team-of(self)",
            r#"{ "sel": "team-of", "of": { "sel": "self" } }"#,
        ),
        (
            "members(team-of(self))",
            r#"{ "sel": "members", "of": { "sel": "team-of", "of": { "sel": "self" } } }"#,
        ),
        ("event(with)", r#"{ "sel": "event", "field": "with" }"#),
        (
            "nearest(tag:beetle, from: self)",
            r#"{ "sel": "query", "query": "nearest", "among": { "sel": "tag", "tag": "beetle" },
                 "from": { "sel": "self" } }"#,
        ),
        (
            "in-radius(self, 3, tag:beetle)",
            r#"{ "sel": "query", "query": "in-radius", "from": { "sel": "self" }, "r": 3,
                 "among": { "sel": "tag", "tag": "beetle" } }"#,
        ),
        (
            "contents(bag, tag: map-piece)",
            r#"{ "sel": "query", "query": "contents", "slot": "bag", "tag": "map-piece" }"#,
        ),
    ];

    #[test]
    fn every_selector_round_trips_through_text_and_its_stored_object() {
        for (text, stored) in SELECTORS {
            let stored = json(stored);
            let sel = Selector::from_value(&stored).unwrap_or_else(|| panic!("{text} wasn't read"));
            assert_eq!(
                canonical_json(&sel.to_value()),
                canonical_json(&stored),
                "{text}"
            );
            assert_eq!(sel.to_text(), text);
            let cond = format!("count({text}) > 0");
            let tree = json(&format!(
                r#"{{ "cmp": "gt", "l": {{ "agg": "count", "of": {} }}, "r": 0 }}"#,
                canonical_json(&stored)
            ));
            let parsed = parse_condition(&cond).unwrap_or_else(|e| panic!("{cond}: {e:?}"));
            assert_eq!(
                canonical_json(&parsed.to_value()),
                canonical_json(&tree),
                "{cond}"
            );
            assert_eq!(parsed.to_text(), cond);
            assert_eq!(Condition::from_value(&tree), Ok(parsed));
        }
    }

    #[test]
    fn a_stored_selector_carries_only_its_own_fields() {
        for bad in [
            r#"{ "sel": "player" }"#,
            r#"{ "sel": "player", "seat": "p2", "team": "reds" }"#,
            r#"{ "sel": "team", "seat": "p2" }"#,
            r#"{ "sel": "event" }"#,
            r#"{ "sel": "event", "field": "with", "of": { "sel": "self" } }"#,
            r#"{ "sel": "query", "query": "nearest", "from": { "sel": "self" } }"#,
            r#"{ "sel": "query", "query": "contents" }"#,
            r#"{ "sel": "query", "query": "nearest", "among": { "sel": "self" },
                 "from": { "sel": "self" }, "r": 3 }"#,
            r#"{ "sel": "self", "of": { "sel": "other" } }"#,
            r#"{ "sel": "beetle" }"#,
        ] {
            assert!(Selector::from_value(&json(bad)).is_none(), "{bad} was read");
        }
    }

    // Conditions whose printed form is the text as written: literals, event matches, event
    // fields, queries, atoms with optional parameters by name, and arithmetic with and without
    // the parentheses that keep a nested tree.
    const CANONICAL: [&str; 22] = [
        "true",
        "false",
        "event(option) == b",
        "event(option) != b",
        "event(option) == code(1, 2, 3, 4)",
        "!(spare > 0)",
        "!(spare > 0 && clock > 0)",
        "distance(self, goose) < 3",
        "path-length(self, nearest(tag:beetle, from: self)) <= 4",
        "count(in-radius(self, 3, tag:beetle)) > 0",
        "count(contents(bag, tag: map-piece)) >= 3",
        "in-slot(bag, of: self, tag: map-piece)",
        "chance(0.5)",
        "spare + 1 + 2 > 0",
        "(spare + 1) + 2 > 0",
        "spare * 2 + 1 > 0",
        "(spare + 1) * 2 > 0",
        "(spare * 2) * 3 > 0",
        "spare * 2 * 3 > 0",
        "(spare - 1) - 2 > 0",
        "max(spare + 1, clock) >= 2",
        "min(spare * 2, clock - 1) >= 2",
    ];

    #[test]
    fn every_kind_of_node_prints_in_its_canonical_spelling() {
        for text in CANONICAL {
            let parsed = parse_condition(text).unwrap_or_else(|e| panic!("{text}: {e:?}"));
            assert_eq!(parsed.to_text(), text);
            assert_eq!(Condition::from_value(&parsed.to_value()), Ok(parsed));
        }
        assert_eq!(
            canonical_json(&parse_condition("spare + 1 + 2 > 0").unwrap().to_value()),
            canonical_json(&json(
                r#"{ "cmp": "gt", "l": { "math": "add", "args": [{ "stat": "spare" }, 1, 2] }, "r": 0 }"#
            ))
        );
        assert_eq!(
            canonical_json(&parse_condition("(spare + 1) + 2 > 0").unwrap().to_value()),
            canonical_json(&json(
                r#"{ "cmp": "gt", "l": { "math": "add", "args": [
                     { "math": "add", "args": [{ "stat": "spare" }, 1] }, 2] }, "r": 0 }"#
            ))
        );
        let trees = [
            (
                r#"{ "math": "mul", "args": [{ "math": "mul", "args": [{ "stat": "spare" }, 2] }, 3] }"#,
                "(spare * 2) * 3",
            ),
            (
                r#"{ "math": "add", "args": [{ "math": "mul", "args": [{ "stat": "spare" }, 2] }, 1] }"#,
                "spare * 2 + 1",
            ),
            (
                r#"{ "math": "max", "args": [{ "math": "add", "args": [{ "stat": "spare" }, 1] }, 2] }"#,
                "max(spare + 1, 2)",
            ),
            (r#"{ "event": "option" }"#, "event(option)"),
            (
                r#"{ "query": "distance", "from": { "sel": "self" },
                     "to": { "sel": "thing", "thing": "goose" } }"#,
                "distance(self, goose)",
            ),
        ];
        for (tree, text) in trees {
            let num = Num::from_value(&json(tree)).unwrap_or_else(|| panic!("{tree}"));
            assert_eq!(num.to_text(), text);
            assert_eq!(canonical_json(&num.to_value()), canonical_json(&json(tree)));
        }
    }

    #[test]
    fn a_stat_reference_reads_its_stored_form() {
        let read = StatRef::from_value(&json(r#"{ "stat": "apples", "of": { "sel": "owner" } }"#));
        assert_eq!(
            read.map(|s| s.to_text()),
            Some("apples of owner".to_owned())
        );
        let bare = StatRef::from_value(&json(r#"{ "stat": "apples" }"#));
        assert_eq!(bare.map(|s| s.to_text()), Some("apples".to_owned()));
        for bad in [
            r#"{ "stat": "apples", "of": "owner" }"#,
            r#"{ "stat": "apples", "tag": "beetle" }"#,
            r#"{ "of": { "sel": "owner" } }"#,
        ] {
            assert!(StatRef::from_value(&json(bad)).is_none(), "{bad} was read");
        }
    }

    #[test]
    fn a_stored_number_tree_keeps_its_arity_and_fields() {
        for good in [
            r#"{ "code": [1, 2, 3, 4] }"#,
            r#"{ "math": "add", "args": [1, 2] }"#,
            r#"{ "math": "add", "args": [1, 2, 3] }"#,
        ] {
            assert!(Num::from_value(&json(good)).is_some(), "{good} wasn't read");
        }
        for bad in [
            r#"{ "code": [] }"#,
            r#"{ "code": [1], "math": "add" }"#,
            r#"{ "code": [16.5] }"#,
            r#"{ "math": "add", "args": [1] }"#,
            r#"{ "math": "add", "args": [1, 2], "code": [1] }"#,
            r#"{ "event": "option", "of": { "sel": "self" } }"#,
            r#"{ "query": "distance", "from": { "sel": "self" } }"#,
        ] {
            assert!(Num::from_value(&json(bad)).is_none(), "{bad} was read");
        }
        let missing = r#"{ "atom": "in-state", "of": { "sel": "self" }, "machine": "goose-mind" }"#;
        assert!(
            Condition::from_value(&json(missing)).is_err(),
            "an atom without a required parameter was read"
        );
        let optional = r#"{ "atom": "slot-is-full", "slot": "bag" }"#;
        assert!(
            Condition::from_value(&json(optional)).is_ok(),
            "an atom without an optional parameter was refused"
        );
    }

    #[test]
    fn only_event_reads_an_event_field() {
        let tree = parse_condition("count(state) == sneak").unwrap().to_value();
        assert_eq!(
            canonical_json(&tree),
            canonical_json(&json(
                r#"{ "cmp": "eq", "l": { "agg": "count", "of": { "sel": "thing", "thing": "state" } },
                     "r": { "stat": "sneak" } }"#
            ))
        );
        assert!(
            parse_condition("of > 0").is_err(),
            "\"of\" was read as a name"
        );
    }

    #[test]
    fn a_name_is_at_most_32_characters() {
        let longest = format!("a{}", "b".repeat(31));
        assert!(parse_condition(&format!("{longest} > 0")).is_ok());
        assert!(parse_condition(&format!("{longest}b > 0")).is_err());
    }

    // Each `!`, comparison, aggregate, count, numeric query and query selector is one level, so
    // `n` negations over one of these trees is `n` levels plus its own.
    #[test]
    fn the_depth_cap_counts_aggregates_counts_and_queries() {
        let at_cap = format!("{}spare > 0", "!".repeat(11));
        assert!(
            parse_condition(&at_cap).is_ok(),
            "a 12-level condition was refused"
        );
        for three_levels in [
            "max(apples of nearest(tag:beetle, from: self)) >= 2",
            "count(nearest(tag:beetle, from: self)) > 0",
            "distance(self, nearest(tag:beetle, from: self)) < 3",
        ] {
            let at_cap = format!("{}{three_levels}", "!".repeat(9));
            let tree = parse_condition(&at_cap).unwrap_or_else(|e| panic!("{at_cap}: {e:?}"));
            assert!(Condition::from_value(&tree.to_value()).is_ok(), "{at_cap}");
            let over = format!("{}{three_levels}", "!".repeat(10));
            assert_eq!(
                parse_condition(&over),
                Err(ConditionError::TooDeep),
                "{over}"
            );
        }
    }

    #[test]
    fn the_node_cap_counts_inside_quantifiers_and_query_selectors() {
        let quantified = format!("any(each-player, {})", conjunction(11, 3));
        assert_eq!(parse_condition(&quantified), Err(ConditionError::TooLarge));
        // A count over a plain selector is one node, so twelve `count(tag:runner) + 1 > n` and a
        // `spare > 0` make 64 nodes.
        let counts = (0..12)
            .map(|n| format!("count(tag:runner) + 1 > {n}"))
            .chain(["spare > 0".to_owned()])
            .collect::<Vec<_>>()
            .join(" && ");
        assert!(parse_condition(&counts).is_ok(), "64 nodes were refused");
        let wide: Vec<String> = (0..70).map(|n| n.to_string()).collect();
        let in_query = json(&format!(
            r#"{{ "cmp": "eq", "l": {{ "agg": "count", "of": {{ "sel": "query", "query": "in-radius",
                 "from": {{ "sel": "self" }}, "r": {{ "math": "max", "args": [{}] }},
                 "among": {{ "sel": "tag", "tag": "beetle" }} }} }}, "r": 0 }}"#,
            wide.join(", ")
        ));
        assert_eq!(
            Condition::from_value(&in_query),
            Err(ConditionError::TooLarge)
        );
    }

    fn codes_at_if(cond: &str) -> Vec<ValidationCode> {
        let mut doc = base();
        set(
            &mut doc,
            &["rules", "#out-of-time", "if"],
            Value::String(cond.to_owned()),
        );
        let recipe = Recipe::from_json(&canonical_json(&doc)).unwrap();
        let at = RecipePath(vec![
            Segment::Field("rules".to_owned()),
            Segment::Id("out-of-time".to_owned()),
            Segment::Field("if".to_owned()),
        ]);
        validate(&recipe).err().map_or(Vec::new(), |errors| {
            errors
                .into_iter()
                .filter(|e| e.path == at)
                .map(|e| e.code)
                .collect()
        })
    }

    // rules.md 2.1: every reference in a condition resolves, those inside a query's parameters
    // and an atom's parameters included.
    #[test]
    fn every_reference_in_a_condition_resolves() {
        for good in [
            "count(tag:runner) > 0",
            "count(in-radius(self, 2, tag:runner)) > 0",
            "chance(0.5)",
        ] {
            assert_eq!(codes_at_if(good), [], "{good}");
        }
        for dangling in [
            "count(tag:beetle) > 0",
            "count(in-radius(self, 2, tag:beetle)) > 0",
            "count(in-radius(self, missing, tag:runner)) > 0",
            "count(members(team-of(nearest(tag:beetle, from: self)))) > 0",
            "chance(missing)",
            "any(each-player, missing > 0)",
        ] {
            assert_eq!(
                codes_at_if(dangling),
                [ValidationCode::DanglingRef],
                "{dangling}"
            );
        }
    }
}
