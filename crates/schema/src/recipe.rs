//! The recipe document: a JSON tree read with its key order kept, and validation of the whole
//! document after ops apply (build-plan.md 3.1).
//!
//! Every field has a domain, and a value outside it is an error at the field's path that carries
//! the nearest legal value in canonical JSON (E2). A rule's `priority` is `Range(-10, 10, 1)`:
//!
//! ```
//! use schema::{Recipe, Segment, ValidationCode, validate};
//!
//! let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/rename-base.json");
//! let text = std::fs::read_to_string(path).unwrap();
//! let rule = "\"id\": \"out-of-time\",";
//! let with = |priority: &str| text.replace(rule, &format!("{rule} \"priority\": {priority},"));
//! for legal in ["-10", "0", "10"] {
//!     assert!(validate(&Recipe::from_json(&with(legal)).unwrap()).is_ok(), "{legal}");
//! }
//! for (past, nearest) in [("11", "10"), ("-11", "-10"), ("2.4", "2"), ("-3.6", "-4")] {
//!     let errors = validate(&Recipe::from_json(&with(past)).unwrap()).unwrap_err();
//!     let at = [
//!         Segment::Field("rules".to_owned()),
//!         Segment::Id("out-of-time".to_owned()),
//!         Segment::Field("priority".to_owned()),
//!     ];
//!     let error = errors.iter().find(|e| e.path.0 == at).unwrap();
//!     assert_eq!(error.code, ValidationCode::OutOfDomain, "{past}");
//!     assert_eq!(error.nearest.as_deref(), Some(nearest), "{past}");
//! }
//! ```
//!
//! A Slots block's `capacity` is `Range(1, 16, 1)` and a graph edge's `after` is
//! `Range(0, 600, 0.5)`:
//!
//! ```
//! use schema::{Recipe, validate};
//!
//! let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/rename-base.json");
//! let text = std::fs::read_to_string(path).unwrap();
//! let with = |capacity: &str, after: &str| {
//!     let slots = format!(
//!         r#""slots": [{{ "id": "pouch", "rank": "h", "on": {{ "kind": "player" }}, "capacity": {capacity} }}]"#
//!     );
//!     let graphs = format!(
//!         r#""graphs": [{{ "id": "beats", "rank": "h", "on": {{ "kind": "game" }}, "start": "one",
//!             "nodes": [{{ "id": "one", "rank": "h" }}, {{ "id": "two", "rank": "m" }}],
//!             "edges": [{{ "id": "one-to-two", "rank": "h", "from": "one", "to": "two", "after": {after} }}] }}]"#
//!     );
//!     let doc = text.replace("\"slots\": []", &slots).replace("\"graphs\": []", &graphs);
//!     validate(&Recipe::from_json(&doc).unwrap())
//! };
//! assert!(with("16", "600").is_ok());
//! let nearest = |capacity, after| {
//!     with(capacity, after).unwrap_err().into_iter().filter_map(|e| e.nearest).collect::<Vec<_>>()
//! };
//! assert_eq!(nearest("17", "3"), ["16"]);
//! assert_eq!(nearest("0", "3"), ["1"]);
//! assert_eq!(nearest("4", "600.5"), ["600"]);
//! assert_eq!(nearest("4", "1.2"), ["1"]);
//! ```

use crate::atoms::SpaceKind;
use crate::blocks::{behaviours, controls, graphs, rules, schedules, slots, spawners, states};
use crate::blocks::{stats, things, view};
use crate::ids;
use crate::index::RecipeIndex;
use crate::ops::{Path, Segment};

/// A JSON value. Objects keep their key order; numbers are finite f64.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<Value>),
    Object(Vec<(String, Value)>),
}

impl Value {
    #[must_use]
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Object(fields) => fields.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::String(s) => Some(s),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Value::Number(n) => Some(*n),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_array(&self) -> Option<&[Value]> {
        match self {
            Value::Array(items) => Some(items),
            _ => None,
        }
    }

    /// The `id` field of a keyed element.
    #[must_use]
    pub fn id(&self) -> Option<&str> {
        self.get("id").and_then(Value::as_str)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JsonErrorKind {
    UnexpectedEnd = 1,
    UnexpectedChar = 2,
    BadEscape = 3,
    BadNumber = 4,
    DuplicateKey = 5,
    TrailingInput = 6,
    TooDeep = 7,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JsonError {
    pub at: usize,
    pub kind: JsonErrorKind,
}

const MAX_DEPTH: usize = 128;

/// Parses JSON text.
///
/// # Errors
///
/// A [`JsonError`] with the byte offset of the first problem.
pub fn parse_json(text: &str) -> Result<Value, JsonError> {
    let mut reader = Reader {
        bytes: text.as_bytes(),
        at: 0,
    };
    let value = reader.value(0)?;
    reader.space();
    if reader.at == reader.bytes.len() {
        Ok(value)
    } else {
        Err(reader.error(JsonErrorKind::TrailingInput))
    }
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn error(&self, kind: JsonErrorKind) -> JsonError {
        JsonError { at: self.at, kind }
    }

    fn space(&mut self) {
        while let Some(b' ' | b'\t' | b'\n' | b'\r') = self.bytes.get(self.at) {
            self.at += 1;
        }
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.at).copied()
    }

    fn expect(&mut self, byte: u8) -> Result<(), JsonError> {
        match self.peek() {
            Some(b) if b == byte => {
                self.at += 1;
                Ok(())
            }
            Some(_) => Err(self.error(JsonErrorKind::UnexpectedChar)),
            None => Err(self.error(JsonErrorKind::UnexpectedEnd)),
        }
    }

    fn literal(&mut self, word: &str, value: Value) -> Result<Value, JsonError> {
        if self.bytes[self.at..].starts_with(word.as_bytes()) {
            self.at += word.len();
            Ok(value)
        } else {
            Err(self.error(JsonErrorKind::UnexpectedChar))
        }
    }

    fn value(&mut self, depth: usize) -> Result<Value, JsonError> {
        if depth > MAX_DEPTH {
            return Err(self.error(JsonErrorKind::TooDeep));
        }
        self.space();
        match self.peek() {
            None => Err(self.error(JsonErrorKind::UnexpectedEnd)),
            Some(b'n') => self.literal("null", Value::Null),
            Some(b't') => self.literal("true", Value::Bool(true)),
            Some(b'f') => self.literal("false", Value::Bool(false)),
            Some(b'"') => self.string().map(Value::String),
            Some(b'[') => self.array(depth),
            Some(b'{') => self.object(depth),
            Some(b'-' | b'0'..=b'9') => self.number(),
            Some(_) => Err(self.error(JsonErrorKind::UnexpectedChar)),
        }
    }

    fn array(&mut self, depth: usize) -> Result<Value, JsonError> {
        self.at += 1;
        let mut items = Vec::new();
        self.space();
        if self.peek() == Some(b']') {
            self.at += 1;
            return Ok(Value::Array(items));
        }
        loop {
            items.push(self.value(depth + 1)?);
            self.space();
            match self.peek() {
                Some(b',') => self.at += 1,
                Some(b']') => {
                    self.at += 1;
                    return Ok(Value::Array(items));
                }
                Some(_) => return Err(self.error(JsonErrorKind::UnexpectedChar)),
                None => return Err(self.error(JsonErrorKind::UnexpectedEnd)),
            }
        }
    }

    fn object(&mut self, depth: usize) -> Result<Value, JsonError> {
        self.at += 1;
        let mut fields: Vec<(String, Value)> = Vec::new();
        self.space();
        if self.peek() == Some(b'}') {
            self.at += 1;
            return Ok(Value::Object(fields));
        }
        loop {
            self.space();
            if self.peek() != Some(b'"') {
                return Err(self.error(JsonErrorKind::UnexpectedChar));
            }
            let start = self.at;
            let key = self.string()?;
            if fields.iter().any(|(k, _)| *k == key) {
                return Err(JsonError {
                    at: start,
                    kind: JsonErrorKind::DuplicateKey,
                });
            }
            self.space();
            self.expect(b':')?;
            let value = self.value(depth + 1)?;
            fields.push((key, value));
            self.space();
            match self.peek() {
                Some(b',') => self.at += 1,
                Some(b'}') => {
                    self.at += 1;
                    return Ok(Value::Object(fields));
                }
                Some(_) => return Err(self.error(JsonErrorKind::UnexpectedChar)),
                None => return Err(self.error(JsonErrorKind::UnexpectedEnd)),
            }
        }
    }

    fn hex4(&mut self) -> Result<u32, JsonError> {
        let digits = self
            .bytes
            .get(self.at..self.at + 4)
            .ok_or(self.error(JsonErrorKind::UnexpectedEnd))?;
        let mut code = 0;
        for &d in digits {
            let v = char::from(d)
                .to_digit(16)
                .ok_or(self.error(JsonErrorKind::BadEscape))?;
            code = code * 16 + v;
        }
        self.at += 4;
        Ok(code)
    }

    fn string(&mut self) -> Result<String, JsonError> {
        self.at += 1;
        let mut out = String::new();
        loop {
            let start = self.at;
            while let Some(b) = self.peek() {
                if b == b'"' || b == b'\\' || b < 0x20 {
                    break;
                }
                self.at += 1;
            }
            let run = std::str::from_utf8(&self.bytes[start..self.at])
                .map_err(|_| self.error(JsonErrorKind::UnexpectedChar))?;
            out.push_str(run);
            match self.peek() {
                None => return Err(self.error(JsonErrorKind::UnexpectedEnd)),
                Some(b'"') => {
                    self.at += 1;
                    return Ok(out);
                }
                Some(b'\\') => {
                    self.at += 1;
                    let escape = self
                        .peek()
                        .ok_or(self.error(JsonErrorKind::UnexpectedEnd))?;
                    self.at += 1;
                    match escape {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{8}'),
                        b'f' => out.push('\u{c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => out.push(self.unicode()?),
                        _ => return Err(self.error(JsonErrorKind::BadEscape)),
                    }
                }
                Some(_) => return Err(self.error(JsonErrorKind::UnexpectedChar)),
            }
        }
    }

    fn unicode(&mut self) -> Result<char, JsonError> {
        let high = self.hex4()?;
        let code = if (0xD800..0xDC00).contains(&high) {
            if !self.bytes[self.at..].starts_with(b"\\u") {
                return Err(self.error(JsonErrorKind::BadEscape));
            }
            self.at += 2;
            let low = self.hex4()?;
            if !(0xDC00..0xE000).contains(&low) {
                return Err(self.error(JsonErrorKind::BadEscape));
            }
            0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00)
        } else {
            high
        };
        char::from_u32(code).ok_or(self.error(JsonErrorKind::BadEscape))
    }

    fn number(&mut self) -> Result<Value, JsonError> {
        let start = self.at;
        if self.peek() == Some(b'-') {
            self.at += 1;
        }
        let digits = |r: &mut Self| {
            let from = r.at;
            while let Some(b'0'..=b'9') = r.peek() {
                r.at += 1;
            }
            r.at - from
        };
        let int_start = self.at;
        let int_len = digits(self);
        if int_len == 0 || (int_len > 1 && self.bytes[int_start] == b'0') {
            return Err(self.error(JsonErrorKind::BadNumber));
        }
        if self.peek() == Some(b'.') {
            self.at += 1;
            if digits(self) == 0 {
                return Err(self.error(JsonErrorKind::BadNumber));
            }
        }
        if let Some(b'e' | b'E') = self.peek() {
            self.at += 1;
            if let Some(b'+' | b'-') = self.peek() {
                self.at += 1;
            }
            if digits(self) == 0 {
                return Err(self.error(JsonErrorKind::BadNumber));
            }
        }
        let text = std::str::from_utf8(&self.bytes[start..self.at])
            .map_err(|_| self.error(JsonErrorKind::BadNumber))?;
        let n: f64 = text
            .parse()
            .map_err(|_| self.error(JsonErrorKind::BadNumber))?;
        if n.is_finite() && !(n == 0.0 && n.is_sign_negative()) {
            Ok(Value::Number(n))
        } else {
            Err(JsonError {
                at: start,
                kind: JsonErrorKind::BadNumber,
            })
        }
    }
}

/// A recipe: the document of build-plan.md 3.1.
#[derive(Debug, Clone, PartialEq)]
pub struct Recipe {
    doc: Value,
}

impl Recipe {
    #[must_use]
    pub fn from_value(doc: Value) -> Recipe {
        Recipe { doc }
    }

    /// Parses recipe JSON, a draft or a stored recipe, into the stored form: condition, `Num` and
    /// selector text become trees, unnamed nested elements get ids and ordered ones ranks, literal
    /// text moves into the `text` table, and collections are stored in rank or id order. The
    /// document isn't validated; [`validate`] does that.
    ///
    /// # Errors
    ///
    /// A [`JsonError`] when the text isn't JSON.
    pub fn from_json(text: &str) -> Result<Recipe, JsonError> {
        let mut doc = parse_json(text)?;
        crate::draft::normalise(&mut doc);
        Ok(Recipe::from_value(doc))
    }

    #[must_use]
    pub fn document(&self) -> &Value {
        &self.doc
    }

    #[must_use]
    pub fn into_document(self) -> Value {
        self.doc
    }

    /// The canonical JSON text of the recipe (RFC 8785).
    #[must_use]
    pub fn to_json(&self) -> String {
        crate::hash::canonical_json(&self.doc)
    }

    #[must_use]
    pub fn section(&self, name: &str) -> &[Value] {
        self.doc.get(name).and_then(Value::as_array).unwrap_or(&[])
    }
}

/// What validation found, each code stable once assigned.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum ValidationCode {
    NotAnObject = 1,
    UnknownFormat = 2,
    UnsupportedPin = 3,
    MissingField = 4,
    WrongType = 5,
    BadId = 6,
    DuplicateId = 7,
    DuplicateRank = 8,
    DanglingRef = 9,
    OutOfDomain = 10,
    SeatCap = 11,
    NotReadyYet = 12,
    GoalMismatch = 13,
    UnknownEvent = 14,
    UnknownAction = 15,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidationError {
    pub path: Path,
    pub code: ValidationCode,
    /// The nearest legal value in canonical JSON, for a value outside its domain.
    pub nearest: Option<String>,
}

/// Collects validation errors with the path they were found at.
#[derive(Debug, Default)]
pub struct Findings {
    errors: Vec<ValidationError>,
}

impl Findings {
    pub fn add(&mut self, path: &[Segment], code: ValidationCode) {
        self.errors.push(ValidationError {
            path: Path(path.to_vec()),
            code,
            nearest: None,
        });
    }

    pub fn add_nearest(&mut self, path: &[Segment], nearest: String) {
        self.errors.push(ValidationError {
            path: Path(path.to_vec()),
            code: ValidationCode::OutOfDomain,
            nearest: Some(nearest),
        });
    }

    #[must_use]
    pub fn into_errors(self) -> Vec<ValidationError> {
        self.errors
    }
}

pub const SEATS_MAX: usize = 4;

/// The keyed sections whose ids are checked here and whose blocks check their own fields.
const SECTIONS: [&str; 11] = [
    "spaces",
    "things",
    "stats",
    "rules",
    "states",
    "schedules",
    "spawners",
    "slots",
    "graphs",
    "controls",
    "text",
];

/// Validates the whole document (build-plan.md 3.1, "Validation").
///
/// # Errors
///
/// Every [`ValidationError`] found, in document order.
pub fn validate(recipe: &Recipe) -> Result<(), Vec<ValidationError>> {
    let mut found = Findings::default();
    let doc = recipe.document();
    if !matches!(doc, Value::Object(_)) {
        found.add(&[], ValidationCode::NotAnObject);
        return Err(found.into_errors());
    }
    if doc.get("format").and_then(Value::as_str) != Some("wishbox/1") {
        found.add(&[field("format")], ValidationCode::UnknownFormat);
    }
    check_pins(doc, &mut found);
    for name in SECTIONS {
        check_keyed(doc, name, &mut found);
    }
    let index = RecipeIndex::build(recipe);
    check_records(doc, &mut found);
    check_seats(doc, &mut found);
    check_spaces(recipe, &mut found);
    check_viewer(doc, &mut found);
    things::validate(recipe, &index, &mut found);
    stats::validate(recipe, &index, &mut found);
    rules::validate(recipe, &index, &mut found);
    behaviours::validate(recipe, &mut found);
    states::validate(recipe, &mut found);
    schedules::validate(recipe, &mut found);
    spawners::validate(recipe, &mut found);
    slots::validate(recipe, &mut found);
    graphs::validate(recipe, &mut found);
    controls::validate(recipe, &mut found);
    view::validate(recipe, &mut found);
    crate::analysis::check_goal(recipe, &mut found);
    crate::text::check_refs(recipe, &index, &mut found);
    let errors = found.into_errors();
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

/// A `Range(min, max, step)` domain: the value lies in `[min, max]` on a whole number of steps
/// from `min`.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Range {
    pub min: f64,
    pub max: f64,
    pub step: f64,
}

impl Range {
    /// The legal value nearest to `value`.
    fn nearest(self, value: f64) -> f64 {
        let within = |v: f64| {
            if v < self.min {
                self.min
            } else if v > self.max {
                self.max
            } else {
                v
            }
        };
        let steps = ((within(value) - self.min) / self.step).round();
        within(self.min + steps * self.step)
    }

    /// Checks the field at `path`, which may be left out unless `required`.
    pub fn check(
        self,
        value: Option<&Value>,
        path: &[Segment],
        required: bool,
        found: &mut Findings,
    ) {
        match value {
            None if required => found.add(path, ValidationCode::MissingField),
            None => {}
            Some(Value::Number(n)) => {
                let nearest = self.nearest(*n);
                if nearest.to_bits() != n.to_bits() {
                    found.add_nearest(path, crate::hash::format_number(nearest));
                }
            }
            Some(_) => found.add(path, ValidationCode::OutOfDomain),
        }
    }
}

pub(crate) fn field(name: &str) -> Segment {
    Segment::Field(name.to_owned())
}

pub(crate) fn keyed(id: &str) -> Segment {
    Segment::Id(id.to_owned())
}

fn check_pins(doc: &Value, found: &mut Findings) {
    let Some(pins) = doc.get("pins") else {
        found.add(&[field("pins")], ValidationCode::MissingField);
        return;
    };
    for (name, supported) in [("schema", 1.0), ("engineAbi", 1.0), ("api", 1.0)] {
        match pins.get(name).and_then(Value::as_f64) {
            None => found.add(&[field("pins"), field(name)], ValidationCode::MissingField),
            Some(n) if n.to_bits() != f64::to_bits(supported) => {
                found.add(
                    &[field("pins"), field(name)],
                    ValidationCode::UnsupportedPin,
                );
            }
            Some(_) => {}
        }
    }
}

fn check_keyed(doc: &Value, name: &str, found: &mut Findings) {
    let Some(section) = doc.get(name) else {
        found.add(&[field(name)], ValidationCode::MissingField);
        return;
    };
    let Some(items) = section.as_array() else {
        found.add(&[field(name)], ValidationCode::WrongType);
        return;
    };
    let mut ids = std::collections::BTreeSet::new();
    let mut ranks = std::collections::BTreeSet::new();
    for item in items {
        let Some(id) = item.id() else {
            found.add(&[field(name)], ValidationCode::MissingField);
            continue;
        };
        if !ids::is_id(id) {
            found.add(&[field(name), keyed(id)], ValidationCode::BadId);
        }
        if !ids.insert(id.to_owned()) {
            found.add(&[field(name), keyed(id)], ValidationCode::DuplicateId);
        }
        if let Some(rank) = item.get("rank").and_then(Value::as_str) {
            if !ids::is_rank(rank) {
                found.add(
                    &[field(name), keyed(id), field("rank")],
                    ValidationCode::OutOfDomain,
                );
            } else if !ranks.insert(rank.to_owned()) {
                found.add(
                    &[field(name), keyed(id), field("rank")],
                    ValidationCode::DuplicateRank,
                );
            }
        }
    }
}

fn check_seats(doc: &Value, found: &mut Findings) {
    let seats = doc
        .get("players")
        .and_then(|p| p.get("seats"))
        .and_then(Value::as_array);
    match seats {
        None => found.add(
            &[field("players"), field("seats")],
            ValidationCode::MissingField,
        ),
        Some(seats) if seats.is_empty() || seats.len() > SEATS_MAX => {
            found.add(&[field("players"), field("seats")], ValidationCode::SeatCap);
        }
        Some(seats) => {
            let mut seen = Vec::new();
            for seat in seats {
                let id = seat.id().unwrap_or("");
                let legal = SEAT_IDS[..SEATS_MAX].contains(&id) && !seen.contains(&id);
                seen.push(id);
                if !legal {
                    found.add(
                        &[field("players"), field("seats"), keyed(id)],
                        ValidationCode::OutOfDomain,
                    );
                }
            }
        }
    }
}

/// The fixed seat ids; a recipe uses the first [`SEATS_MAX`].
const SEAT_IDS: [&str; 8] = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

/// A space's kind is one of kernel-contracts.md 2.6's, and only a tile space has a `cell` size.
fn check_spaces(recipe: &Recipe, found: &mut Findings) {
    for space in recipe.section("spaces") {
        let at = |name: &str| {
            [
                field("spaces"),
                keyed(space.id().unwrap_or("")),
                field(name),
            ]
        };
        let kind = space.get("kind").and_then(Value::as_str);
        match kind.map(SpaceKind::from_name) {
            None => found.add(&at("kind"), ValidationCode::MissingField),
            Some(None) => found.add(&at("kind"), ValidationCode::OutOfDomain),
            Some(Some(_)) => {}
        }
        if let Some(cell) = space.get("cell") {
            let size = cell
                .as_f64()
                .is_some_and(|c| c > 0.0 && crate::units::in_level(c));
            if kind != Some(SpaceKind::Tiles.name()) || !size {
                found.add(&at("cell"), ValidationCode::OutOfDomain);
            }
        }
    }
}

/// `viewer` is valid only in the View, so no simulation logic depends on who is watching
/// (rules.md 1.1).
fn check_viewer(doc: &Value, found: &mut Findings) {
    fn holds_viewer(value: &Value) -> bool {
        match value {
            Value::Object(fields) => {
                value.get("sel").and_then(Value::as_str) == Some("viewer")
                    || fields.iter().any(|(_, v)| holds_viewer(v))
            }
            Value::Array(items) => items.iter().any(holds_viewer),
            _ => false,
        }
    }
    let Value::Object(sections) = doc else {
        return;
    };
    for (name, section) in sections {
        if name == "view" {
            continue;
        }
        match section {
            Value::Array(items) => {
                for item in items.iter().filter(|i| holds_viewer(i)) {
                    found.add(
                        &[field(name), keyed(item.id().unwrap_or(""))],
                        ValidationCode::OutOfDomain,
                    );
                }
            }
            other if holds_viewer(other) => found.add(&[field(name)], ValidationCode::OutOfDomain),
            _ => {}
        }
    }
}

/// The declared keys of every closed record type (things-and-players.md 7.3, build-plan.md 3.1),
/// as a path of sections and nested collections from the document root.
const RECORDS: [(&[&str], &[&str]); 29] = [
    (
        &[],
        &[
            "format",
            "pins",
            "meta",
            "players",
            "spaces",
            "things",
            "stats",
            "rules",
            "states",
            "schedules",
            "spawners",
            "slots",
            "graphs",
            "controls",
            "view",
            "events",
            "modules",
            "look",
            "text",
        ],
    ),
    (
        &["pins"],
        &["schema", "engineAbi", "api", "compiler", "worldPack"],
    ),
    (&["meta"], &["title", "band", "goal"]),
    (&["players"], &["seats", "teams", "outcome", "lateJoin"]),
    (&["players", "seats"], &["id", "by", "hero"]),
    (
        &["spaces"],
        &["id", "kind", "cell", "layout", "resolved", "overrides"],
    ),
    (
        &["things"],
        &[
            "id",
            "rank",
            "count",
            "seats",
            "start",
            "tags",
            "body",
            "look",
            "stats",
            "behaviours",
            "slots",
        ],
    ),
    (&["things", "stats"], &["id", "stat", "start", "min", "max"]),
    (&["things", "slots"], &["id", "slots", "capacity"]),
    (
        &["stats"],
        &[
            "id",
            "rank",
            "on",
            "start",
            "min",
            "max",
            "perSecond",
            "label",
        ],
    ),
    (
        &["rules"],
        &[
            "id", "rank", "label", "phase", "priority", "when", "if", "do",
        ],
    ),
    (
        &["states"],
        &["id", "rank", "on", "start", "states", "transitions"],
    ),
    (
        &["spawners"],
        &[
            "id", "rank", "make", "where", "at", "every", "schedule", "rule", "count", "limit",
            "owner", "placed",
        ],
    ),
    (
        &["spawners", "where"],
        &["anchor", "pick", "from", "clearance"],
    ),
    (&["spawners", "placed"], &["id", "at", "dragged"]),
    (
        &["controls"],
        &[
            "id", "rank", "scheme", "player", "options", "graph", "owner", "open", "holds",
            "graded", "palette", "cells", "spend", "refuse", "symbols", "alphabet", "length",
            "slots", "holder", "verbs",
        ],
    ),
    (&["view"], &["camera", "hud", "overlays", "panels", "end"]),
    (
        &["view", "camera"],
        &[
            "kind", "target", "follow", "angle", "yaw", "pitch", "distance", "height", "fov",
        ],
    ),
    (
        &["look"],
        &[
            "world", "sky", "layers", "ground", "finish", "palette", "light", "cast",
        ],
    ),
    (&["events"], &["id", "payload"]),
    (
        &["states", "states"],
        &["id", "rank", "behaviours", "rules", "leaveAfter"],
    ),
    (
        &["states", "transitions"],
        &["id", "rank", "from", "to", "on", "if", "after"],
    ),
    (
        &["slots"],
        &[
            "id", "rank", "on", "capacity", "accepts", "start", "combine",
        ],
    ),
    (&["slots", "start"], &["id", "rank", "make", "count"]),
    (&["slots", "combine"], &["id", "rank", "a", "b", "makes"]),
    (
        &["graphs"],
        &["id", "rank", "on", "start", "travellers", "nodes", "edges"],
    ),
    (
        &["graphs", "nodes"],
        &["id", "rank", "kind", "locked", "room", "text", "graded"],
    ),
    (
        &["graphs", "edges"],
        &["id", "rank", "from", "to", "on", "if", "after", "text"],
    ),
    (&["text"], &["id", "text"]),
];

/// Reports every key a closed record doesn't declare, at the key's path.
fn check_records(doc: &Value, found: &mut Findings) {
    fn walk(
        value: &Value,
        steps: &[&str],
        allowed: &[&str],
        at: &mut Vec<Segment>,
        found: &mut Findings,
    ) {
        let Some((step, rest)) = steps.split_first() else {
            if let Value::Object(fields) = value {
                for (key, _) in fields
                    .iter()
                    .filter(|(k, _)| !allowed.contains(&k.as_str()))
                {
                    at.push(field(key));
                    found.add(at, ValidationCode::OutOfDomain);
                    at.pop();
                }
            }
            return;
        };
        at.push(field(step));
        match value.get(step) {
            Some(Value::Array(items)) => {
                for item in items {
                    at.push(keyed(item.id().unwrap_or("")));
                    walk(item, rest, allowed, at, found);
                    at.pop();
                }
            }
            Some(inner) => walk(inner, rest, allowed, at, found),
            None => {}
        }
        at.pop();
    }
    for (steps, allowed) in RECORDS {
        walk(doc, steps, allowed, &mut Vec::new(), found);
    }
}

/// The elements of a keyed section in rank order, ties broken by position.
#[must_use]
pub fn ranked(items: &[Value]) -> Vec<&Value> {
    let rank = |i: usize| items[i].get("rank").and_then(Value::as_str).unwrap_or("");
    order(items.len(), &|a, b| rank(a) > rank(b))
        .into_iter()
        .map(|i| &items[i])
        .collect()
}

/// The positions `0..n` in a stable order, where `after(a, b)` says `a` belongs after `b`. Every
/// sort in the crate goes through this one merge sort, so the wasm build carries one copy.
pub(crate) fn order(n: usize, after: &dyn Fn(usize, usize) -> bool) -> Vec<usize> {
    let mut list: Vec<usize> = (0..n).collect();
    let mut spare = list.clone();
    let mut width = 1;
    while width < n {
        let mut start = 0;
        while start < n {
            let mid = (start + width).min(n);
            let end = (start + 2 * width).min(n);
            let (mut i, mut j) = (start, mid);
            for slot in &mut spare[start..end] {
                if j < end && (i >= mid || after(list[i], list[j])) {
                    *slot = list[j];
                    j += 1;
                } else {
                    *slot = list[i];
                    i += 1;
                }
            }
            start = end;
        }
        std::mem::swap(&mut list, &mut spare);
        width *= 2;
    }
    list
}

/// Puts a list's elements in the order of `order`'s positions.
pub(crate) fn reorder(list: &mut Vec<Value>, positions: &[usize]) {
    let mut taken: Vec<Option<Value>> = std::mem::take(list).into_iter().map(Some).collect();
    list.extend(positions.iter().filter_map(|&i| taken[i].take()));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_every_json_form() {
        let v = parse_json(r#" {"a": [1, -2.5e3, true, false, null, "x\né😀"]} "#).unwrap();
        let items = v.get("a").and_then(Value::as_array).unwrap();
        assert_eq!(items[1].as_f64(), Some(-2500.0));
        assert_eq!(items[5].as_str(), Some("x\n\u{e9}\u{1f600}"));
    }

    #[test]
    fn rejects_malformed_json() {
        for (text, kind) in [
            ("", JsonErrorKind::UnexpectedEnd),
            ("[1,]", JsonErrorKind::UnexpectedChar),
            ("01", JsonErrorKind::BadNumber),
            ("1.", JsonErrorKind::BadNumber),
            ("1e", JsonErrorKind::BadNumber),
            ("1e999", JsonErrorKind::BadNumber),
            (r#"{"a":1,"a":2}"#, JsonErrorKind::DuplicateKey),
            (r#""\q""#, JsonErrorKind::BadEscape),
            (r#""\ud800x""#, JsonErrorKind::BadEscape),
            (r#""\ud800A""#, JsonErrorKind::BadEscape),
            ("[1] 2", JsonErrorKind::TrailingInput),
            ("nul", JsonErrorKind::UnexpectedChar),
            ("{1:2}", JsonErrorKind::UnexpectedChar),
            ("[1 2]", JsonErrorKind::UnexpectedChar),
            ("{\"a\" 1}", JsonErrorKind::UnexpectedChar),
            ("{\"a\":1 \"b\"}", JsonErrorKind::UnexpectedChar),
            ("\"\u{1}\"", JsonErrorKind::UnexpectedChar),
            ("@", JsonErrorKind::UnexpectedChar),
            ("[", JsonErrorKind::UnexpectedEnd),
            ("{\"a\":1", JsonErrorKind::UnexpectedEnd),
            ("\"abc", JsonErrorKind::UnexpectedEnd),
            ("\"\\u12", JsonErrorKind::UnexpectedEnd),
        ] {
            assert_eq!(parse_json(text).map_err(|e| e.kind), Err(kind), "{text}");
        }
        let deep = "[".repeat(200);
        assert_eq!(
            parse_json(&deep).map_err(|e| e.kind),
            Err(JsonErrorKind::TooDeep)
        );
    }

    #[test]
    fn ranks_order_a_section() {
        let v = parse_json(r#"[{"id":"b","rank":"b0"},{"id":"a","rank":"a0"}]"#).unwrap();
        let order: Vec<_> = ranked(v.as_array().unwrap())
            .iter()
            .map(|x| x.id().unwrap())
            .collect();
        assert_eq!(order, ["a", "b"]);
    }
}
