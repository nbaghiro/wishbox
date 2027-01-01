//! Drafts become stored recipes (build-plan.md 3.1, things-and-players.md 7): condition and `Num`
//! text becomes trees, selector text becomes `{ sel }` objects, nested elements the model left
//! unnamed get ids from their kind, ordered collections get ranks in written order, literal text
//! moves into the `text` table, value sets are sorted, a one-number range is stored as `[v, v]`,
//! and every keyed collection is stored in rank order, or by id where it has no rank.

use crate::expr::{Num, Selector, parse_condition, parse_num, parse_selector};
use crate::ids::{is_id, rank_between};
use crate::recipe::{Value, order, reorder};

/// The record kinds a draft holds, each with the fields the normaliser rewrites.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Recipe = 1,
    Meta = 2,
    Players = 3,
    Space = 4,
    Resolved = 5,
    Thing = 6,
    Body = 7,
    Collide = 8,
    Stat = 9,
    Rule = 10,
    Trigger = 11,
    Action = 12,
    States = 13,
    State = 14,
    Transition = 15,
    Behaviour = 16,
    Schedule = 17,
    Row = 18,
    Spawn = 19,
    Bag = 20,
    Where = 21,
    Spawner = 22,
    Slots = 23,
    Combine = 24,
    Graph = 25,
    Node = 26,
    Edge = 27,
    Control = 28,
    Choice = 29,
    Refusal = 30,
    View = 31,
    Camera = 32,
    Hud = 33,
    Overlay = 34,
    Panel = 35,
    End = 36,
    Star = 37,
    Plain = 38,
}

/// Where a generated id comes from (things-and-players.md 7.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Hint {
    /// Written by the model; never generated.
    Model = 1,
    /// The value of the element's own field of the same name.
    Stat = 2,
    /// A behaviour's `use`, or a module entry's `module`.
    Use = 3,
    Slots = 4,
    Act = 5,
    Make = 6,
    Widget = 7,
    /// `<from>-to-<to>`.
    FromTo = 8,
    /// `<widget>-<stat>`.
    WidgetStat = 9,
    /// `at-<time>`.
    At = 10,
    /// `<a>-with-<b>`.
    Pair = 11,
    /// The id the `with` selector names.
    With = 12,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Field {
    /// A keyed collection of `kind` records, ranked or not, with ids from the model.
    Keyed(Kind, bool),
    /// A keyed collection whose ids come from `hint`.
    Named(Kind, bool, Hint),
    Record(Kind),
    List(Kind),
    Cond,
    Sel,
    Stat,
    Text,
    Values,
    Range,
}

/// Every field the normaliser rewrites, by the record kind that holds it.
const FIELDS: [(Kind, &str, Field); 119] = [
    (Kind::Recipe, "meta", Field::Record(Kind::Meta)),
    (Kind::Recipe, "players", Field::Record(Kind::Players)),
    (Kind::Recipe, "spaces", Field::Keyed(Kind::Space, false)),
    (Kind::Recipe, "things", Field::Keyed(Kind::Thing, true)),
    (Kind::Recipe, "stats", Field::Keyed(Kind::Stat, true)),
    (Kind::Recipe, "rules", Field::Keyed(Kind::Rule, true)),
    (Kind::Recipe, "states", Field::Keyed(Kind::States, true)),
    (
        Kind::Recipe,
        "schedules",
        Field::Keyed(Kind::Schedule, true),
    ),
    (Kind::Recipe, "spawners", Field::Keyed(Kind::Spawner, true)),
    (Kind::Recipe, "slots", Field::Keyed(Kind::Slots, true)),
    (Kind::Recipe, "graphs", Field::Keyed(Kind::Graph, true)),
    (Kind::Recipe, "controls", Field::Keyed(Kind::Control, true)),
    (Kind::Recipe, "view", Field::Record(Kind::View)),
    (Kind::Recipe, "events", Field::Keyed(Kind::Plain, false)),
    (Kind::Recipe, "modules", Field::Keyed(Kind::Plain, true)),
    (Kind::Recipe, "text", Field::Keyed(Kind::Plain, false)),
    (Kind::Meta, "title", Field::Text),
    (Kind::Players, "seats", Field::Keyed(Kind::Plain, false)),
    (Kind::Players, "teams", Field::Keyed(Kind::Plain, true)),
    (Kind::Space, "resolved", Field::Record(Kind::Resolved)),
    (Kind::Space, "overrides", Field::Keyed(Kind::Plain, false)),
    (Kind::Resolved, "anchors", Field::Keyed(Kind::Plain, false)),
    (Kind::Resolved, "walls", Field::Keyed(Kind::Plain, false)),
    (Kind::Resolved, "cells", Field::Keyed(Kind::Plain, false)),
    (Kind::Resolved, "scenery", Field::Keyed(Kind::Plain, false)),
    (Kind::Thing, "tags", Field::Values),
    (Kind::Thing, "seats", Field::Values),
    (
        Kind::Thing,
        "stats",
        Field::Named(Kind::Plain, false, Hint::Stat),
    ),
    (
        Kind::Thing,
        "behaviours",
        Field::Named(Kind::Behaviour, true, Hint::Use),
    ),
    (
        Kind::Thing,
        "slots",
        Field::Named(Kind::Plain, false, Hint::Slots),
    ),
    (Kind::Thing, "body", Field::Record(Kind::Body)),
    (Kind::Thing, "label", Field::Text),
    (
        Kind::Body,
        "collide",
        Field::Named(Kind::Collide, false, Hint::With),
    ),
    (Kind::Collide, "with", Field::Sel),
    (Kind::Stat, "label", Field::Text),
    (Kind::Rule, "label", Field::Text),
    (Kind::Rule, "when", Field::Record(Kind::Trigger)),
    (Kind::Rule, "if", Field::Cond),
    (
        Kind::Rule,
        "do",
        Field::Named(Kind::Action, true, Hint::Act),
    ),
    (Kind::Trigger, "becomes", Field::Cond),
    (Kind::Trigger, "each", Field::Sel),
    (Kind::Trigger, "on", Field::Sel),
    (Kind::Trigger, "a", Field::Sel),
    (Kind::Trigger, "b", Field::Sel),
    (Kind::Trigger, "of", Field::Sel),
    (Kind::Action, "target", Field::Sel),
    (Kind::Action, "of", Field::Sel),
    (Kind::Action, "who", Field::Sel),
    (Kind::Action, "self", Field::Sel),
    (Kind::Action, "at", Field::Sel),
    (Kind::Action, "item", Field::Sel),
    (Kind::Action, "with", Field::Sel),
    (Kind::Action, "text", Field::Text),
    (Kind::States, "states", Field::Keyed(Kind::State, true)),
    (
        Kind::States,
        "transitions",
        Field::Named(Kind::Transition, true, Hint::FromTo),
    ),
    (
        Kind::State,
        "behaviours",
        Field::Named(Kind::Behaviour, true, Hint::Use),
    ),
    (Kind::Transition, "if", Field::Cond),
    (Kind::Behaviour, "target", Field::Sel),
    (Kind::Behaviour, "from", Field::Sel),
    (Kind::Behaviour, "prefer", Field::Sel),
    (Kind::Behaviour, "among", Field::Sel),
    (
        Kind::Schedule,
        "rows",
        Field::Named(Kind::Row, true, Hint::At),
    ),
    (Kind::Row, "spawn", Field::Record(Kind::Spawn)),
    (
        Kind::Row,
        "stats",
        Field::Named(Kind::Plain, false, Hint::Stat),
    ),
    (
        Kind::Spawn,
        "bag",
        Field::Named(Kind::Bag, true, Hint::Make),
    ),
    (
        Kind::Spawn,
        "make",
        Field::Named(Kind::Plain, true, Hint::Make),
    ),
    (Kind::Spawn, "where", Field::Record(Kind::Where)),
    (Kind::Bag, "count", Field::Range),
    (Kind::Bag, "gap", Field::Range),
    (
        Kind::Bag,
        "stats",
        Field::Named(Kind::Plain, false, Hint::Stat),
    ),
    (Kind::Bag, "where", Field::Record(Kind::Where)),
    (Kind::Where, "from", Field::Sel),
    (
        Kind::Spawner,
        "make",
        Field::Named(Kind::Plain, true, Hint::Make),
    ),
    (Kind::Spawner, "placed", Field::Keyed(Kind::Plain, false)),
    (Kind::Spawner, "where", Field::Record(Kind::Where)),
    (Kind::Spawner, "owner", Field::Sel),
    (Kind::Slots, "accepts", Field::Values),
    (
        Kind::Slots,
        "start",
        Field::Named(Kind::Plain, true, Hint::Make),
    ),
    (
        Kind::Slots,
        "combine",
        Field::Named(Kind::Combine, true, Hint::Pair),
    ),
    (Kind::Combine, "a", Field::Sel),
    (Kind::Combine, "b", Field::Sel),
    (Kind::Graph, "travellers", Field::Sel),
    (Kind::Graph, "nodes", Field::Keyed(Kind::Node, true)),
    (
        Kind::Graph,
        "edges",
        Field::Named(Kind::Edge, true, Hint::FromTo),
    ),
    (Kind::Node, "text", Field::Text),
    (Kind::Edge, "on", Field::Record(Kind::Trigger)),
    (Kind::Edge, "if", Field::Cond),
    (Kind::Edge, "text", Field::Text),
    (Kind::Control, "options", Field::Keyed(Kind::Choice, true)),
    (Kind::Control, "palette", Field::Keyed(Kind::Choice, true)),
    (Kind::Control, "refuse", Field::List(Kind::Refusal)),
    (Kind::Control, "verbs", Field::Values),
    (Kind::Control, "open", Field::Cond),
    (Kind::Control, "owner", Field::Sel),
    (Kind::Control, "label", Field::Text),
    (Kind::Choice, "text", Field::Text),
    (Kind::Choice, "if", Field::Cond),
    (Kind::Refusal, "if", Field::Cond),
    (Kind::Refusal, "say", Field::Text),
    (Kind::View, "camera", Field::Record(Kind::Camera)),
    (
        Kind::View,
        "hud",
        Field::Named(Kind::Hud, true, Hint::WidgetStat),
    ),
    (
        Kind::View,
        "overlays",
        Field::Named(Kind::Overlay, false, Hint::Widget),
    ),
    (
        Kind::View,
        "panels",
        Field::Named(Kind::Panel, true, Hint::Widget),
    ),
    (Kind::View, "end", Field::Record(Kind::End)),
    (Kind::Camera, "follow", Field::Sel),
    (Kind::Camera, "target", Field::Sel),
    (Kind::Hud, "stat", Field::Stat),
    (Kind::Hud, "when", Field::Cond),
    (Kind::Hud, "text", Field::Text),
    (Kind::Hud, "label", Field::Text),
    (Kind::Overlay, "near", Field::Sel),
    (Kind::Panel, "text", Field::Text),
    (Kind::Panel, "when", Field::Cond),
    (Kind::Panel, "owner", Field::Sel),
    (Kind::End, "stars", Field::List(Kind::Star)),
    (Kind::End, "won", Field::Record(Kind::End)),
    (Kind::End, "lost", Field::Record(Kind::End)),
    (Kind::End, "text", Field::Text),
    (Kind::Star, "if", Field::Cond),
];

/// The text table while a draft is read: existing entries and the ones literals add.
#[derive(Debug, Default)]
struct Texts {
    entries: Vec<(String, String)>,
    added: Vec<(String, String)>,
}

impl Texts {
    fn read(doc: &Value) -> Texts {
        let mut entries = Vec::new();
        for entry in doc.get("text").and_then(Value::as_array).unwrap_or(&[]) {
            if let (Some(id), Some(text)) = (entry.id(), entry.get("text").and_then(Value::as_str))
            {
                entries.push((id.to_owned(), text.to_owned()));
            }
        }
        Texts {
            entries,
            added: Vec::new(),
        }
    }

    fn all(&self) -> impl Iterator<Item = &(String, String)> {
        self.entries.iter().chain(&self.added)
    }

    /// The text id a field stores for `written`: the id itself, the entry already holding that
    /// string, or a new entry named `<owner>-<field>`.
    fn store(&mut self, written: &str, owner: &str, field: &str) -> String {
        if let Some((id, _)) = self.all().find(|(id, _)| id == written) {
            return id.clone();
        }
        if let Some((id, _)) = self.all().find(|(_, text)| text == written) {
            return id.clone();
        }
        let id = unique(&fit(&format!("{owner}-{field}")), &|id| {
            self.all().any(|(taken, _)| taken == id)
        });
        self.added.push((id.clone(), written.to_owned()));
        id
    }
}

/// Rewrites a draft in place into its stored form. Values the normaliser can't read are left as
/// written, for validation to report at their path.
pub(crate) fn normalise(doc: &mut Value) {
    if !matches!(doc, Value::Object(_)) {
        return;
    }
    let mut texts = Texts::read(doc);
    record(doc, Kind::Recipe, "", &mut texts);
    if texts.added.is_empty() {
        return;
    }
    let mut added = Vec::with_capacity(texts.added.len());
    for (id, text) in texts.added {
        added.push(Value::Object(vec![
            ("id".to_owned(), Value::String(id)),
            ("text".to_owned(), Value::String(text)),
        ]));
    }
    if let Value::Object(fields) = doc {
        match fields.iter_mut().find(|(k, _)| k == "text") {
            Some((_, Value::Array(list))) => list.append(&mut added),
            Some(_) => {}
            None => fields.push(("text".to_owned(), Value::Array(added))),
        }
        if let Some((_, Value::Array(list))) = fields.iter_mut().find(|(k, _)| k == "text") {
            sort(list, "id");
        }
    }
}

fn sort(list: &mut Vec<Value>, by: &str) {
    let key = |i: usize| list[i].get(by).and_then(Value::as_str).unwrap_or("");
    let positions = order(list.len(), &|a, b| key(a) > key(b));
    reorder(list, &positions);
}

fn record(value: &mut Value, kind: Kind, owner: &str, texts: &mut Texts) {
    let act = value.get("act").and_then(Value::as_str).map(str::to_owned);
    let Value::Object(entries) = value else {
        return;
    };
    for (key, field) in entries.iter_mut() {
        if kind == Kind::Action {
            action_number(key, act.as_deref(), field);
        }
        let Some((_, _, shape)) = FIELDS.iter().find(|(k, name, _)| *k == kind && name == key)
        else {
            continue;
        };
        apply(field, *shape, owner, key, texts);
    }
}

fn apply(value: &mut Value, shape: Field, owner: &str, key: &str, texts: &mut Texts) {
    match shape {
        Field::Keyed(kind, ranked) => collection(value, kind, ranked, Hint::Model, texts),
        Field::Named(kind, ranked, hint) => collection(value, kind, ranked, hint, texts),
        Field::Record(kind) => record(
            value,
            kind,
            if owner.is_empty() { key } else { owner },
            texts,
        ),
        Field::List(kind) => {
            if let Value::Array(list) = value {
                for item in list {
                    record(item, kind, owner, texts);
                }
            }
        }
        Field::Cond => {
            if let Some(tree) = value.as_str().and_then(|t| parse_condition(t).ok()) {
                *value = tree.to_value();
            }
        }
        Field::Sel => {
            if let Some(sel) = value.as_str().and_then(|t| parse_selector(t).ok()) {
                *value = sel.to_value();
            }
        }
        Field::Stat => stat_ref(value),
        Field::Text => {
            if let Value::String(written) = value {
                *written = texts.store(written, owner, key);
            }
        }
        Field::Values => {
            if let Value::Array(list) = value {
                let keys: Vec<String> = list.iter().map(crate::hash::canonical_json).collect();
                let positions = order(keys.len(), &|a, b| keys[a] > keys[b]);
                reorder(list, &positions);
            }
        }
        Field::Range => {
            if let Value::Number(n) = value {
                *value = Value::Array(vec![Value::Number(*n), Value::Number(*n)]);
            }
        }
    }
}

/// An action's numeric parameters take a `Num` tree, `move-stat`'s `by` also `"all"`, and its
/// `from` and `to` are stat references.
fn action_number(key: &str, act: Option<&str>, value: &mut Value) {
    match (key, act) {
        ("by", _) if value.as_str() != Some("all") => apply_num(value),
        ("to", Some("set-stat")) | ("count", Some("spawn")) => apply_num(value),
        ("from" | "to", Some("move-stat")) => stat_ref(value),
        _ => {}
    }
}

fn apply_num(value: &mut Value) {
    if let Some(num) = value.as_str().and_then(|t| parse_num(t).ok()) {
        *value = num.to_value();
    }
}

fn stat_ref(value: &mut Value) {
    match value {
        Value::String(text) => {
            if let Ok(Num::Stat(stat)) = parse_num(text) {
                *value = stat.to_value();
            }
        }
        Value::Object(fields) => {
            for (key, of) in fields.iter_mut() {
                if key == "of"
                    && let Some(sel) = of.as_str().and_then(|t| parse_selector(t).ok())
                {
                    *of = sel.to_value();
                }
            }
        }
        _ => {}
    }
}

fn collection(value: &mut Value, kind: Kind, ranked: bool, hint: Hint, texts: &mut Texts) {
    let Value::Array(list) = value else {
        return;
    };
    if list.iter().any(|e| !matches!(e, Value::Object(_))) {
        return;
    }
    let mut taken = Vec::new();
    for element in list.iter() {
        if let Some(id) = element.id() {
            taken.push(id.to_owned());
        }
    }
    for element in list.iter_mut() {
        if element.id().is_some() || hint == Hint::Model {
            continue;
        }
        let Some(base) = id_hint(element, hint) else {
            continue;
        };
        let id = unique(&fit(&base), &|id| taken.iter().any(|t| t == id));
        taken.push(id.clone());
        if let Value::Object(fields) = element {
            fields.insert(0, ("id".to_owned(), Value::String(id)));
        }
    }
    for element in list.iter_mut() {
        let owner = element.id().unwrap_or("").to_owned();
        record(element, kind, &owner, texts);
    }
    if ranked {
        allocate_ranks(list);
    }
    sort(list, if ranked { "rank" } else { "id" });
}

/// The name a selector, written or stored, gives a generated id: the thing, tag, team, seat or
/// event field it names, or else its keyword or query.
fn selector_name(value: &Value) -> Option<String> {
    let stored = match value {
        Value::String(text) => parse_selector(text).ok()?,
        other => Selector::from_value(other)?,
    };
    Some(match stored {
        Selector::Thing(name)
        | Selector::Tag(name)
        | Selector::Team(name)
        | Selector::Player(name)
        | Selector::Event(name)
        | Selector::Query { query: name, .. } => name,
        Selector::Party(party) => party.name().to_owned(),
        Selector::Owner(_) => "owner".to_owned(),
        Selector::Hero(_) => "hero".to_owned(),
        Selector::TeamOf(_) => "team-of".to_owned(),
        Selector::Members(_) => "members".to_owned(),
    })
}

fn id_hint(element: &Value, hint: Hint) -> Option<String> {
    let text = |key: &str| element.get(key).and_then(Value::as_str).map(str::to_owned);
    match hint {
        Hint::Model => None,
        Hint::Stat => text("stat"),
        Hint::Use => text("use").or_else(|| text("module")),
        Hint::Slots => text("slots"),
        Hint::Act => text("act"),
        Hint::Make => text("make"),
        Hint::Widget => text("widget"),
        Hint::FromTo => Some(format!("{}-to-{}", text("from")?, text("to")?)),
        Hint::WidgetStat => {
            let widget = text("widget")?;
            let stat = element.get("stat").and_then(|s| match s {
                Value::String(name) => Some(name.clone()),
                other => other.get("stat").and_then(Value::as_str).map(str::to_owned),
            });
            Some(match stat {
                Some(stat) => format!("{widget}-{stat}"),
                None => widget,
            })
        }
        Hint::At => {
            let at = element.get("at").and_then(Value::as_f64)?;
            Some(format!("at-{}", crate::hash::format_number(at)))
        }
        Hint::Pair => Some(format!(
            "{}-with-{}",
            selector_name(element.get("a")?)?,
            selector_name(element.get("b")?)?
        )),
        Hint::With => selector_name(element.get("with")?),
    }
}

/// Fits a hint to the id grammar: lower case, letters, digits and hyphens, starting with a letter,
/// cut to 28 characters so a `-n` suffix still fits.
fn fit(hint: &str) -> String {
    let mut out: String = hint
        .chars()
        .map(|c| {
            let c = c.to_ascii_lowercase();
            if c.is_ascii_lowercase() || c.is_ascii_digit() {
                c
            } else {
                '-'
            }
        })
        .skip_while(|c| !c.is_ascii_lowercase())
        .take(28)
        .collect();
    if out.is_empty() {
        out.push_str("item");
    }
    out
}

/// `base`, or `base-2`, `base-3` and so on, whichever is first free and a legal id.
fn unique(base: &str, taken: &dyn Fn(&str) -> bool) -> String {
    let free = |id: &str| is_id(id) && !taken(id);
    if free(base) {
        return base.to_owned();
    }
    let mut n = 2;
    loop {
        let id = format!("{base}-{n}");
        if free(&id) {
            return id;
        }
        n += 1;
    }
}

/// Gives every element without a rank one after the collection's last rank, in written order,
/// spread so that their length grows with the logarithm of their number.
fn allocate_ranks(list: &mut [Value]) {
    let missing = list.iter().filter(|e| e.get("rank").is_none()).count();
    if missing == 0 {
        return;
    }
    let highest = list
        .iter()
        .filter_map(|e| e.get("rank").and_then(Value::as_str))
        .max()
        .map(str::to_owned);
    let mut ranks = spread(highest.as_deref(), None, missing).into_iter();
    for element in list.iter_mut() {
        if element.get("rank").is_none()
            && let Some(rank) = ranks.next()
        {
            let at_id = usize::from(element.id().is_some());
            if let Value::Object(fields) = element {
                fields.insert(at_id, ("rank".to_owned(), Value::String(rank)));
            }
        }
    }
}

fn spread(low: Option<&str>, high: Option<&str>, count: usize) -> Vec<String> {
    if count == 0 {
        return Vec::new();
    }
    let mid = rank_between(low, high);
    let before = (count - 1) / 2;
    let mut out = spread(low, Some(&mid), before);
    out.push(mid.clone());
    out.extend(spread(Some(&mid), high, count - 1 - before));
    out
}
