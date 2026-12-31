//! Condition trees and their text form (rules.md 2): the typed tree a recipe stores, the grammar
//! of section 2.2 that the model and the studio write, the printer that turns a tree back into its
//! one canonical spelling, and the caps of section 2.1.

use crate::hash::format_number;
use crate::recipe::Value;

/// The most levels one condition may nest, leaves not counted (rules.md 2.1).
pub const DEPTH_MAX: usize = 12;
/// The most nodes one condition may have (rules.md 2.1).
pub const NODES_MAX: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CmpOp {
    Lt = 1,
    Le = 2,
    Eq = 3,
    Ne = 4,
    Ge = 5,
    Gt = 6,
}

const CMP_OPS: [CmpOp; 6] = [
    CmpOp::Lt,
    CmpOp::Le,
    CmpOp::Eq,
    CmpOp::Ne,
    CmpOp::Ge,
    CmpOp::Gt,
];

impl CmpOp {
    #[must_use]
    pub fn text(self) -> &'static str {
        match self {
            CmpOp::Lt => "<",
            CmpOp::Le => "<=",
            CmpOp::Eq => "==",
            CmpOp::Ne => "!=",
            CmpOp::Ge => ">=",
            CmpOp::Gt => ">",
        }
    }

    fn stored(self) -> &'static str {
        match self {
            CmpOp::Lt => "lt",
            CmpOp::Le => "le",
            CmpOp::Eq => "eq",
            CmpOp::Ne => "ne",
            CmpOp::Ge => "ge",
            CmpOp::Gt => "gt",
        }
    }
}

/// An arithmetic node's operator. There is no division.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MathOp {
    Add = 1,
    Sub = 2,
    Mul = 3,
    Min = 4,
    Max = 5,
}

const MATH_OPS: [MathOp; 5] = [
    MathOp::Add,
    MathOp::Sub,
    MathOp::Mul,
    MathOp::Min,
    MathOp::Max,
];

impl MathOp {
    #[must_use]
    pub fn text(self) -> &'static str {
        match self {
            MathOp::Add => "+",
            MathOp::Sub => "-",
            MathOp::Mul => "*",
            MathOp::Min => "min",
            MathOp::Max => "max",
        }
    }

    fn stored(self) -> &'static str {
        match self {
            MathOp::Add => "add",
            MathOp::Sub => "sub",
            MathOp::Mul => "mul",
            MathOp::Min => "min",
            MathOp::Max => "max",
        }
    }
}

/// An aggregate over a stat reference.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Aggregate {
    Sum = 1,
    Min = 2,
    Max = 3,
}

const AGGREGATES: [Aggregate; 3] = [Aggregate::Sum, Aggregate::Min, Aggregate::Max];

impl Aggregate {
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Aggregate::Sum => "sum",
            Aggregate::Min => "min",
            Aggregate::Max => "max",
        }
    }

    fn from_name(name: &str) -> Option<Aggregate> {
        AGGREGATES.into_iter().find(|a| a.name() == name)
    }
}

/// A quantifier over a selector's members.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Quantifier {
    Any = 1,
    All = 2,
}

impl Quantifier {
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Quantifier::Any => "any",
            Quantifier::All => "all",
        }
    }

    fn from_name(name: &str) -> Option<Quantifier> {
        [Quantifier::Any, Quantifier::All]
            .into_iter()
            .find(|q| q.name() == name)
    }
}

/// The selectors written as one keyword (things-and-players.md 4.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Party {
    This = 1,
    Other = 2,
    Game = 3,
    Instigator = 4,
    EachPlayer = 5,
    EachTeam = 6,
    Viewer = 7,
}

const PARTIES: [Party; 7] = [
    Party::This,
    Party::Other,
    Party::Game,
    Party::Instigator,
    Party::EachPlayer,
    Party::EachTeam,
    Party::Viewer,
];

impl Party {
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Party::This => "self",
            Party::Other => "other",
            Party::Game => "game",
            Party::Instigator => "instigator",
            Party::EachPlayer => "each-player",
            Party::EachTeam => "each-team",
            Party::Viewer => "viewer",
        }
    }

    fn from_name(name: &str) -> Option<Party> {
        PARTIES.into_iter().find(|p| p.name() == name)
    }
}

/// A selector in its stored form (things-and-players.md 4.1).
#[derive(Debug, Clone, PartialEq)]
pub enum Selector {
    Party(Party),
    Owner(Option<Box<Selector>>),
    Hero(Option<Box<Selector>>),
    TeamOf(Box<Selector>),
    Members(Box<Selector>),
    Player(String),
    Team(String),
    Thing(String),
    Tag(String),
    Event(String),
    Query { query: String, params: Vec<Param> },
}

/// A stat reference, `{ stat, of? }` (rules.md 1.2).
#[derive(Debug, Clone, PartialEq)]
pub struct StatRef {
    pub stat: String,
    pub of: Option<Selector>,
}

/// A `Num` tree (rules.md 2.1).
#[derive(Debug, Clone, PartialEq)]
pub enum Num {
    Literal(f64),
    Stat(StatRef),
    Aggregate { agg: Aggregate, over: StatRef },
    Count(Selector),
    Event(String),
    Code(Vec<u8>),
    Query { query: String, params: Vec<Param> },
    Math { op: MathOp, args: Vec<Num> },
}

/// A condition tree (rules.md 2.1).
#[derive(Debug, Clone, PartialEq)]
pub enum Condition {
    Literal(bool),
    Compare {
        op: CmpOp,
        l: Num,
        r: Num,
    },
    And(Vec<Condition>),
    Or(Vec<Condition>),
    Not(Box<Condition>),
    Quantified {
        agg: Quantifier,
        of: Selector,
        cond: Box<Condition>,
    },
    Match {
        field: String,
        is: String,
    },
    Atom {
        atom: String,
        params: Vec<Param>,
    },
}

/// One argument of an atom or a query, named as its registry parameter.
#[derive(Debug, Clone, PartialEq)]
pub struct Param {
    pub name: String,
    pub value: Arg,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Arg {
    Selector(Selector),
    Num(Num),
    Cond(Condition),
    Id(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConditionError {
    Empty,
    Unexpected { at: usize },
    Trailing { at: usize },
    TooDeep,
    TooLarge,
    Malformed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Domain {
    Sel = 1,
    Num = 2,
    Cond = 3,
    Id = 4,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Returns {
    Bool = 1,
    Num = 2,
    Sel = 3,
}

/// How a parameter is passed: required and printed by position, required and printed by name, or
/// optional and printed by name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Pass {
    Position = 1,
    Named = 2,
    Optional = 3,
}

type Spec = (&'static str, Domain, Pass);

const QUANTIFIER: [Spec; 2] = [
    ("of", Domain::Sel, Pass::Position),
    ("where", Domain::Cond, Pass::Position),
];

/// The registry atoms the grammar resolves calls to (rules.md 2.1 and 2.2, slots-and-graphs.md
/// 3.3 and 5.5), with their parameters in positional order.
const ATOMS: [(&str, Returns, &[Spec]); 18] = [
    (
        "in-state",
        Returns::Bool,
        &[
            ("of", Domain::Sel, Pass::Position),
            ("machine", Domain::Id, Pass::Position),
            ("state", Domain::Id, Pass::Position),
        ],
    ),
    (
        "has-tag",
        Returns::Bool,
        &[
            ("of", Domain::Sel, Pass::Position),
            ("tag", Domain::Id, Pass::Position),
        ],
    ),
    (
        "in-slot",
        Returns::Bool,
        &[
            ("slot", Domain::Id, Pass::Position),
            ("of", Domain::Sel, Pass::Optional),
            ("item", Domain::Sel, Pass::Optional),
            ("thing", Domain::Id, Pass::Optional),
            ("tag", Domain::Id, Pass::Optional),
        ],
    ),
    (
        "slot-is-full",
        Returns::Bool,
        &[
            ("slot", Domain::Id, Pass::Position),
            ("of", Domain::Sel, Pass::Optional),
        ],
    ),
    (
        "at-node",
        Returns::Bool,
        &[
            ("graph", Domain::Id, Pass::Position),
            ("node", Domain::Id, Pass::Position),
            ("of", Domain::Sel, Pass::Optional),
        ],
    ),
    (
        "at-ending",
        Returns::Bool,
        &[
            ("graph", Domain::Id, Pass::Position),
            ("of", Domain::Sel, Pass::Optional),
        ],
    ),
    (
        "node-unlocked",
        Returns::Bool,
        &[
            ("graph", Domain::Id, Pass::Position),
            ("node", Domain::Id, Pass::Position),
            ("of", Domain::Sel, Pass::Optional),
        ],
    ),
    (
        "schedule-done",
        Returns::Bool,
        &[("schedule", Domain::Id, Pass::Position)],
    ),
    (
        "schedule-idle",
        Returns::Bool,
        &[("schedule", Domain::Id, Pass::Position)],
    ),
    (
        "path-open",
        Returns::Bool,
        &[
            ("from", Domain::Sel, Pass::Position),
            ("to", Domain::Sel, Pass::Position),
        ],
    ),
    (
        "chance",
        Returns::Bool,
        &[("p", Domain::Num, Pass::Position)],
    ),
    (
        "nearest",
        Returns::Sel,
        &[
            ("among", Domain::Sel, Pass::Position),
            ("from", Domain::Sel, Pass::Named),
        ],
    ),
    (
        "in-radius",
        Returns::Sel,
        &[
            ("from", Domain::Sel, Pass::Position),
            ("r", Domain::Num, Pass::Position),
            ("among", Domain::Sel, Pass::Position),
        ],
    ),
    (
        "line-of-sight",
        Returns::Sel,
        &[
            ("from", Domain::Sel, Pass::Position),
            ("among", Domain::Sel, Pass::Position),
        ],
    ),
    (
        "filter",
        Returns::Sel,
        &[
            ("among", Domain::Sel, Pass::Position),
            ("where", Domain::Cond, Pass::Named),
        ],
    ),
    (
        "contents",
        Returns::Sel,
        &[
            ("slot", Domain::Id, Pass::Position),
            ("of", Domain::Sel, Pass::Optional),
            ("thing", Domain::Id, Pass::Optional),
            ("tag", Domain::Id, Pass::Optional),
            ("pick", Domain::Id, Pass::Optional),
        ],
    ),
    (
        "distance",
        Returns::Num,
        &[
            ("from", Domain::Sel, Pass::Position),
            ("to", Domain::Sel, Pass::Position),
        ],
    ),
    (
        "path-length",
        Returns::Num,
        &[
            ("from", Domain::Sel, Pass::Position),
            ("to", Domain::Sel, Pass::Position),
        ],
    ),
];

/// Event payload fields whose registry type is a `Ref` or an enum, read only through a match.
const MATCH_FIELDS: [&str; 7] = [
    "option", "verb", "control", "machine", "state", "graph", "node",
];

const KEYWORDS: [&str; 9] = [
    "self",
    "other",
    "game",
    "owner",
    "instigator",
    "hero",
    "each-player",
    "each-team",
    "viewer",
];

fn atom(name: &str, returns: Returns) -> Option<&'static [Spec]> {
    ATOMS
        .iter()
        .find(|(n, r, _)| *n == name && *r == returns)
        .map(|(_, _, specs)| *specs)
}

impl Condition {
    /// The canonical text form, which parses back to the same tree.
    #[must_use]
    pub fn to_text(&self) -> String {
        match self {
            Condition::Literal(b) => b.to_string(),
            Condition::Compare { op, l, r } => {
                format!("{} {} {}", l.to_text(), op.text(), r.to_text())
            }
            Condition::Or(items) => join(items, " || ", |c| matches!(c, Condition::Or(_))),
            Condition::And(items) => join(items, " && ", |c| {
                matches!(c, Condition::Or(_) | Condition::And(_))
            }),
            Condition::Not(inner) => match &**inner {
                Condition::Match { field, is } => format!("event({field}) != {is}"),
                Condition::Compare { .. } | Condition::And(_) | Condition::Or(_) => {
                    format!("!({})", inner.to_text())
                }
                _ => format!("!{}", inner.to_text()),
            },
            Condition::Quantified { agg, of, cond } => {
                format!("{}({}, {})", agg.name(), of.to_text(), cond.to_text())
            }
            Condition::Match { field, is } => format!("event({field}) == {is}"),
            Condition::Atom { atom: name, params } => call_text(name, Returns::Bool, params),
        }
    }

    /// The stored JSON tree.
    #[must_use]
    pub fn to_value(&self) -> Value {
        match self {
            Condition::Literal(b) => Value::Bool(*b),
            Condition::Compare { op, l, r } => object(vec![
                ("cmp", text(op.stored())),
                ("l", l.to_value()),
                ("r", r.to_value()),
            ]),
            Condition::And(items) => object(vec![("and", conds(items))]),
            Condition::Or(items) => object(vec![("or", conds(items))]),
            Condition::Not(inner) => object(vec![("not", inner.to_value())]),
            Condition::Quantified { agg, of, cond } => object(vec![
                ("agg", text(agg.name())),
                ("of", of.to_value()),
                ("where", cond.to_value()),
            ]),
            Condition::Match { field, is } => {
                object(vec![("match", text(field)), ("is", text(is))])
            }
            Condition::Atom { atom: name, params } => with_params("atom", name, params),
        }
    }

    /// Reads a stored tree.
    ///
    /// # Errors
    ///
    /// [`ConditionError::Malformed`] when the value isn't a well-typed tree, and the cap errors
    /// when it's larger than a condition may be.
    pub fn from_value(value: &Value) -> Result<Condition, ConditionError> {
        read_cond(value).ok_or(ConditionError::Malformed)?.capped()
    }

    fn capped(self) -> Result<Condition, ConditionError> {
        if self.depth() > DEPTH_MAX {
            Err(ConditionError::TooDeep)
        } else if self.nodes() > NODES_MAX {
            Err(ConditionError::TooLarge)
        } else {
            Ok(self)
        }
    }

    fn depth(&self) -> usize {
        1 + match self {
            Condition::Literal(_) | Condition::Match { .. } => 0,
            Condition::Compare { l, r, .. } => l.depth().max(r.depth()),
            Condition::And(items) | Condition::Or(items) => {
                items.iter().map(Condition::depth).max().unwrap_or(0)
            }
            Condition::Not(inner) => inner.depth(),
            Condition::Quantified { of, cond, .. } => of.depth().max(cond.depth()),
            Condition::Atom { params, .. } => params_depth(params),
        }
    }

    fn nodes(&self) -> usize {
        1 + match self {
            Condition::Literal(_) | Condition::Match { .. } => 0,
            Condition::Compare { l, r, .. } => l.nodes() + r.nodes(),
            Condition::And(items) | Condition::Or(items) => {
                items.iter().map(Condition::nodes).sum()
            }
            Condition::Not(inner) => inner.nodes(),
            Condition::Quantified { of, cond, .. } => of.nodes() + cond.nodes(),
            Condition::Atom { params, .. } => params_nodes(params),
        }
    }
}

impl Num {
    /// The canonical text form.
    #[must_use]
    pub fn to_text(&self) -> String {
        match self {
            Num::Literal(n) => format_number(*n),
            Num::Stat(stat) => stat.to_text(),
            Num::Aggregate { agg, over } => format!("{}({})", agg.name(), over.to_text()),
            Num::Count(of) => format!("count({})", of.to_text()),
            Num::Event(field) => format!("event({field})"),
            Num::Code(symbols) => {
                let list: Vec<String> = symbols.iter().map(u8::to_string).collect();
                format!("code({})", list.join(", "))
            }
            Num::Query { query, params } => call_text(query, Returns::Num, params),
            Num::Math { op, args } => {
                let list: Vec<String> = args
                    .iter()
                    .map(|a| {
                        let grouped = match (op, a) {
                            (MathOp::Min | MathOp::Max, _) => false,
                            (_, Num::Math { op: inner, .. }) => {
                                matches!(inner, MathOp::Add | MathOp::Sub) || *op == MathOp::Mul
                            }
                            _ => false,
                        };
                        if grouped {
                            format!("({})", a.to_text())
                        } else {
                            a.to_text()
                        }
                    })
                    .collect();
                match op {
                    MathOp::Min | MathOp::Max => format!("{}({})", op.text(), list.join(", ")),
                    MathOp::Add | MathOp::Sub | MathOp::Mul => {
                        list.join(&format!(" {} ", op.text()))
                    }
                }
            }
        }
    }

    /// The stored JSON tree.
    #[must_use]
    pub fn to_value(&self) -> Value {
        match self {
            Num::Literal(n) => Value::Number(*n),
            Num::Stat(stat) => stat.to_value(),
            Num::Aggregate { agg, over } => {
                object(vec![("agg", text(agg.name())), ("over", over.to_value())])
            }
            Num::Count(of) => object(vec![("agg", text("count")), ("of", of.to_value())]),
            Num::Event(field) => object(vec![("event", text(field))]),
            Num::Code(symbols) => {
                let list = symbols.iter().map(|s| Value::Number(f64::from(*s)));
                object(vec![("code", Value::Array(list.collect()))])
            }
            Num::Query { query, params } => with_params("query", query, params),
            Num::Math { op, args } => object(vec![
                ("math", text(op.stored())),
                (
                    "args",
                    Value::Array(args.iter().map(Num::to_value).collect()),
                ),
            ]),
        }
    }

    /// Reads a stored `Num` tree.
    #[must_use]
    pub fn from_value(value: &Value) -> Option<Num> {
        read_num(value)
    }

    fn depth(&self) -> usize {
        match self {
            Num::Literal(_) | Num::Stat(_) | Num::Event(_) | Num::Code(_) => 0,
            Num::Aggregate { over, .. } => 1 + over.of.as_ref().map_or(0, Selector::depth),
            Num::Count(of) => 1 + of.depth(),
            Num::Query { params, .. } => 1 + params_depth(params),
            Num::Math { args, .. } => 1 + args.iter().map(Num::depth).max().unwrap_or(0),
        }
    }

    fn nodes(&self) -> usize {
        1 + match self {
            Num::Literal(_) | Num::Stat(_) | Num::Event(_) | Num::Code(_) => 0,
            Num::Aggregate { over, .. } => over.of.as_ref().map_or(0, Selector::nodes),
            Num::Count(of) => of.nodes(),
            Num::Query { params, .. } => params_nodes(params),
            Num::Math { args, .. } => args.iter().map(Num::nodes).sum(),
        }
    }
}

impl StatRef {
    #[must_use]
    pub fn to_text(&self) -> String {
        match &self.of {
            None => self.stat.clone(),
            Some(of) => format!("{} of {}", self.stat, of.to_text()),
        }
    }

    #[must_use]
    pub fn to_value(&self) -> Value {
        let mut fields = vec![("stat", text(&self.stat))];
        if let Some(of) = &self.of {
            fields.push(("of", of.to_value()));
        }
        object(fields)
    }

    /// Reads a stored stat reference.
    #[must_use]
    pub fn from_value(value: &Value) -> Option<StatRef> {
        read_stat(value)
    }
}

impl Selector {
    /// The canonical text form.
    #[must_use]
    pub fn to_text(&self) -> String {
        let call = |name: &str, of: Option<&Selector>| match of {
            None => name.to_owned(),
            Some(of) => format!("{name}({})", of.to_text()),
        };
        match self {
            Selector::Party(p) => p.name().to_owned(),
            Selector::Owner(of) => call("owner", of.as_deref()),
            Selector::Hero(of) => call("hero", of.as_deref()),
            Selector::TeamOf(of) => call("team-of", Some(of)),
            Selector::Members(of) => call("members", Some(of)),
            Selector::Player(seat) => format!("player:{}", seat.trim_start_matches('p')),
            Selector::Team(team) => format!("team:{team}"),
            Selector::Thing(thing) => thing.clone(),
            Selector::Tag(tag) => format!("tag:{tag}"),
            Selector::Event(field) => format!("event({field})"),
            Selector::Query { query, params } => call_text(query, Returns::Sel, params),
        }
    }

    /// The stored form, an object with a `sel` field.
    #[must_use]
    pub fn to_value(&self) -> Value {
        let sel = |name: &str, rest: Option<(&str, Value)>| {
            let mut fields = vec![("sel", text(name))];
            fields.extend(rest);
            object(fields)
        };
        let of = |of: &Selector| Some(("of", of.to_value()));
        match self {
            Selector::Party(p) => sel(p.name(), None),
            Selector::Owner(inner) => sel("owner", inner.as_deref().and_then(of)),
            Selector::Hero(inner) => sel("hero", inner.as_deref().and_then(of)),
            Selector::TeamOf(inner) => sel("team-of", of(inner)),
            Selector::Members(inner) => sel("members", of(inner)),
            Selector::Player(seat) => sel("player", Some(("seat", text(seat)))),
            Selector::Team(team) => sel("team", Some(("team", text(team)))),
            Selector::Thing(thing) => sel("thing", Some(("thing", text(thing)))),
            Selector::Tag(tag) => sel("tag", Some(("tag", text(tag)))),
            Selector::Event(field) => sel("event", Some(("field", text(field)))),
            Selector::Query { query, params } => {
                let mut fields = vec![("sel".to_owned(), text("query"))];
                fields.extend(param_fields("query", query, params));
                Value::Object(fields)
            }
        }
    }

    /// Reads a stored selector.
    #[must_use]
    pub fn from_value(value: &Value) -> Option<Selector> {
        read_sel(value)
    }

    fn inner(&self) -> Option<&Selector> {
        match self {
            Selector::Owner(of) | Selector::Hero(of) => of.as_deref(),
            Selector::TeamOf(of) | Selector::Members(of) => Some(of),
            _ => None,
        }
    }

    fn depth(&self) -> usize {
        match self {
            Selector::Query { params, .. } => 1 + params_depth(params),
            _ => self.inner().map_or(0, Selector::depth),
        }
    }

    fn nodes(&self) -> usize {
        match self {
            Selector::Query { params, .. } => params_nodes(params),
            _ => self.inner().map_or(0, Selector::nodes),
        }
    }
}

/// A reference inside a tree, which validation resolves against the recipe.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Leaf<'a> {
    Stat(&'a StatRef),
    Selector(&'a Selector),
}

impl Condition {
    /// Calls `visit` on every stat reference and selector in the tree.
    pub(crate) fn visit(&self, visit: &mut dyn FnMut(Leaf<'_>)) {
        match self {
            Condition::Literal(_) | Condition::Match { .. } => {}
            Condition::Compare { l, r, .. } => {
                l.visit(visit);
                r.visit(visit);
            }
            Condition::And(items) | Condition::Or(items) => {
                for c in items {
                    c.visit(visit);
                }
            }
            Condition::Not(inner) => inner.visit(visit),
            Condition::Quantified { of, cond, .. } => {
                of.visit(visit);
                cond.visit(visit);
            }
            Condition::Atom { params, .. } => {
                for p in params {
                    p.value.visit(visit);
                }
            }
        }
    }
}

impl Num {
    fn visit(&self, visit: &mut dyn FnMut(Leaf<'_>)) {
        match self {
            Num::Literal(_) | Num::Event(_) | Num::Code(_) => {}
            Num::Stat(stat) | Num::Aggregate { over: stat, .. } => {
                visit(Leaf::Stat(stat));
                if let Some(of) = &stat.of {
                    of.visit(visit);
                }
            }
            Num::Count(of) => of.visit(visit),
            Num::Query { params, .. } => {
                for p in params {
                    p.value.visit(visit);
                }
            }
            Num::Math { args, .. } => {
                for a in args {
                    a.visit(visit);
                }
            }
        }
    }
}

impl Selector {
    fn visit(&self, visit: &mut dyn FnMut(Leaf<'_>)) {
        visit(Leaf::Selector(self));
        if let Selector::Query { params, .. } = self {
            for p in params {
                p.value.visit(visit);
            }
        }
        if let Some(inner) = self.inner() {
            inner.visit(visit);
        }
    }
}

impl Arg {
    fn visit(&self, visit: &mut dyn FnMut(Leaf<'_>)) {
        match self {
            Arg::Selector(s) => s.visit(visit),
            Arg::Num(n) => n.visit(visit),
            Arg::Cond(c) => c.visit(visit),
            Arg::Id(_) => {}
        }
    }

    fn depth(&self) -> usize {
        match self {
            Arg::Selector(s) => s.depth(),
            Arg::Num(n) => n.depth(),
            Arg::Cond(c) => c.depth(),
            Arg::Id(_) => 0,
        }
    }

    fn nodes(&self) -> usize {
        match self {
            Arg::Selector(s) => s.nodes(),
            Arg::Num(n) => n.nodes(),
            Arg::Cond(c) => c.nodes(),
            Arg::Id(_) => 0,
        }
    }

    fn to_text(&self) -> String {
        match self {
            Arg::Selector(s) => s.to_text(),
            Arg::Num(n) => n.to_text(),
            Arg::Cond(c) => c.to_text(),
            Arg::Id(id) => id.clone(),
        }
    }

    fn to_value(&self) -> Value {
        match self {
            Arg::Selector(s) => s.to_value(),
            Arg::Num(n) => n.to_value(),
            Arg::Cond(c) => c.to_value(),
            Arg::Id(id) => text(id),
        }
    }
}

fn params_depth(params: &[Param]) -> usize {
    params.iter().map(|p| p.value.depth()).max().unwrap_or(0)
}

fn params_nodes(params: &[Param]) -> usize {
    params.iter().map(|p| p.value.nodes()).sum()
}

fn join(items: &[Condition], with: &str, grouped: fn(&Condition) -> bool) -> String {
    items
        .iter()
        .map(|c| {
            if grouped(c) {
                format!("({})", c.to_text())
            } else {
                c.to_text()
            }
        })
        .collect::<Vec<_>>()
        .join(with)
}

fn call_text(name: &str, returns: Returns, params: &[Param]) -> String {
    let specs = atom(name, returns).unwrap_or(&[]);
    let mut args = Vec::new();
    let mut by_position = true;
    for (spec, _, pass) in specs {
        let Some(param) = params.iter().find(|p| p.name == *spec) else {
            by_position = false;
            continue;
        };
        if by_position && *pass == Pass::Position {
            args.push(param.value.to_text());
        } else {
            by_position = false;
            args.push(format!("{spec}: {}", param.value.to_text()));
        }
    }
    format!("{name}({})", args.join(", "))
}

fn with_params(key: &str, name: &str, params: &[Param]) -> Value {
    Value::Object(param_fields(key, name, params))
}

fn param_fields(key: &str, name: &str, params: &[Param]) -> Vec<(String, Value)> {
    let mut fields = vec![(key.to_owned(), text(name))];
    fields.extend(params.iter().map(|p| (p.name.clone(), p.value.to_value())));
    fields
}

fn conds(items: &[Condition]) -> Value {
    Value::Array(items.iter().map(Condition::to_value).collect())
}

fn object(fields: Vec<(&str, Value)>) -> Value {
    Value::Object(fields.into_iter().map(|(k, v)| (k.to_owned(), v)).collect())
}

fn text(text: &str) -> Value {
    Value::String(text.to_owned())
}

fn keys_are(value: &Value, allowed: &[&str]) -> bool {
    match value {
        Value::Object(fields) => fields.iter().all(|(k, _)| allowed.contains(&k.as_str())),
        _ => false,
    }
}

fn string_at<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

fn read_cond(value: &Value) -> Option<Condition> {
    if let Value::Bool(b) = value {
        return Some(Condition::Literal(*b));
    }
    if let Some(op) = string_at(value, "cmp") {
        return keys_are(value, &["cmp", "l", "r"])
            .then(|| {
                Some(Condition::Compare {
                    op: CMP_OPS.into_iter().find(|o| o.stored() == op)?,
                    l: read_num(value.get("l")?)?,
                    r: read_num(value.get("r")?)?,
                })
            })
            .flatten();
    }
    for key in ["and", "or"] {
        if let Some(items) = value.get(key) {
            let items = items.as_array().filter(|i| !i.is_empty())?;
            let read: Vec<Condition> = items.iter().map(read_cond).collect::<Option<_>>()?;
            return keys_are(value, &[key]).then(|| {
                if key == "and" {
                    Condition::And(read)
                } else {
                    Condition::Or(read)
                }
            });
        }
    }
    if let Some(inner) = value.get("not") {
        let inner = read_cond(inner)?;
        return keys_are(value, &["not"]).then(|| Condition::Not(Box::new(inner)));
    }
    if let Some(field) = string_at(value, "match") {
        let is = string_at(value, "is")?;
        return keys_are(value, &["match", "is"]).then(|| Condition::Match {
            field: field.to_owned(),
            is: is.to_owned(),
        });
    }
    if let Some(name) = string_at(value, "agg") {
        let agg = Quantifier::from_name(name)?;
        let of = read_sel(value.get("of")?)?;
        let cond = Box::new(read_cond(value.get("where")?)?);
        return keys_are(value, &["agg", "of", "where"]).then_some(Condition::Quantified {
            agg,
            of,
            cond,
        });
    }
    let name = string_at(value, "atom")?;
    Some(Condition::Atom {
        atom: name.to_owned(),
        params: read_params(value, name, Returns::Bool, &["atom"])?,
    })
}

fn read_num(value: &Value) -> Option<Num> {
    if let Value::Number(n) = value {
        return Some(Num::Literal(*n));
    }
    if value.get("stat").is_some() {
        return read_stat(value).map(Num::Stat);
    }
    if let Some(name) = string_at(value, "agg") {
        if name == "count" {
            let of = read_sel(value.get("of")?)?;
            return keys_are(value, &["agg", "of"]).then_some(Num::Count(of));
        }
        let agg = Aggregate::from_name(name)?;
        let over = read_stat(value.get("over")?)?;
        return keys_are(value, &["agg", "over"]).then_some(Num::Aggregate { agg, over });
    }
    if let Some(field) = string_at(value, "event") {
        return keys_are(value, &["event"]).then(|| Num::Event(field.to_owned()));
    }
    if let Some(symbols) = value.get("code") {
        let symbols: Vec<u8> = symbols
            .as_array()?
            .iter()
            .map(|s| s.as_f64().and_then(symbol))
            .collect::<Option<_>>()?;
        return (keys_are(value, &["code"]) && !symbols.is_empty()).then_some(Num::Code(symbols));
    }
    if let Some(op) = string_at(value, "math") {
        let op = MATH_OPS.into_iter().find(|o| o.stored() == op)?;
        let args: Vec<Num> = value
            .get("args")?
            .as_array()?
            .iter()
            .map(read_num)
            .collect::<Option<_>>()?;
        return (keys_are(value, &["math", "args"]) && args.len() >= 2)
            .then_some(Num::Math { op, args });
    }
    let name = string_at(value, "query")?;
    Some(Num::Query {
        query: name.to_owned(),
        params: read_params(value, name, Returns::Num, &["query"])?,
    })
}

fn symbol(n: f64) -> Option<u8> {
    crate::units::whole(n).and_then(|w| u8::try_from(w).ok())
}

fn read_stat(value: &Value) -> Option<StatRef> {
    let of = match value.get("of") {
        None => None,
        Some(of) => Some(read_sel(of)?),
    };
    let stat = string_at(value, "stat")?.to_owned();
    keys_are(value, &["stat", "of"]).then_some(StatRef { stat, of })
}

fn read_sel(value: &Value) -> Option<Selector> {
    let sel = string_at(value, "sel")?;
    if let Some(party) = Party::from_name(sel) {
        return keys_are(value, &["sel"]).then_some(Selector::Party(party));
    }
    let of = match value.get("of") {
        None => None,
        Some(of) => Some(Box::new(read_sel(of)?)),
    };
    let field = |key: &str| {
        let found = string_at(value, key)?.to_owned();
        keys_are(value, &["sel", key]).then_some(found)
    };
    let with_of = keys_are(value, &["sel", "of"]);
    match sel {
        "owner" => with_of.then_some(Selector::Owner(of)),
        "hero" => with_of.then_some(Selector::Hero(of)),
        "team-of" => of.filter(|_| with_of).map(Selector::TeamOf),
        "members" => of.filter(|_| with_of).map(Selector::Members),
        "player" => field("seat").map(Selector::Player),
        "team" => field("team").map(Selector::Team),
        "thing" => field("thing").map(Selector::Thing),
        "tag" => field("tag").map(Selector::Tag),
        "event" => field("field").map(Selector::Event),
        "query" => {
            let name = string_at(value, "query")?;
            Some(Selector::Query {
                query: name.to_owned(),
                params: read_params(value, name, Returns::Sel, &["sel", "query"])?,
            })
        }
        _ => None,
    }
}

fn read_params(value: &Value, name: &str, returns: Returns, own: &[&str]) -> Option<Vec<Param>> {
    let specs = atom(name, returns)?;
    let Value::Object(fields) = value else {
        return None;
    };
    let known = |k: &str| own.contains(&k) || specs.iter().any(|(n, _, _)| *n == k);
    if !fields.iter().all(|(k, _)| known(k)) {
        return None;
    }
    let mut params = Vec::new();
    for (spec, domain, pass) in specs {
        let Some(arg) = value.get(spec) else {
            if *pass == Pass::Optional {
                continue;
            }
            return None;
        };
        let value = match domain {
            Domain::Sel => Arg::Selector(read_sel(arg)?),
            Domain::Num => Arg::Num(read_num(arg)?),
            Domain::Cond => Arg::Cond(read_cond(arg)?),
            Domain::Id => Arg::Id(arg.as_str()?.to_owned()),
        };
        params.push(Param {
            name: (*spec).to_owned(),
            value,
        });
    }
    Some(params)
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Number(f64),
    Word(String),
    Prefixed(&'static str, String),
    Cmp(CmpOp),
    Math(MathOp),
    And,
    Or,
    Bang,
    Open,
    Close,
    Comma,
    Colon,
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'
}

fn word_end(bytes: &[u8], mut at: usize) -> usize {
    while at < bytes.len() && is_word_byte(bytes[at]) {
        at += 1;
    }
    at
}

fn tokens(text: &str) -> Result<Vec<(usize, Token)>, ConditionError> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let start = at;
        let unexpected = ConditionError::Unexpected { at: start };
        let (token, len) = match (bytes[at], bytes.get(at + 1).copied()) {
            (c, _) if c.is_ascii_whitespace() => {
                at += 1;
                continue;
            }
            (b'(', _) => (Token::Open, 1),
            (b')', _) => (Token::Close, 1),
            (b',', _) => (Token::Comma, 1),
            (b':', _) => (Token::Colon, 1),
            (b'+', _) => (Token::Math(MathOp::Add), 1),
            (b'*', _) => (Token::Math(MathOp::Mul), 1),
            (b'-', Some(b' ')) => (Token::Math(MathOp::Sub), 1),
            (b'&', Some(b'&')) => (Token::And, 2),
            (b'|', Some(b'|')) => (Token::Or, 2),
            (b'!', Some(b'=')) => (Token::Cmp(CmpOp::Ne), 2),
            (b'!', _) => (Token::Bang, 1),
            (b'=', Some(b'=')) => (Token::Cmp(CmpOp::Eq), 2),
            (b'<', Some(b'=')) => (Token::Cmp(CmpOp::Le), 2),
            (b'<', _) => (Token::Cmp(CmpOp::Lt), 1),
            (b'>', Some(b'=')) => (Token::Cmp(CmpOp::Ge), 2),
            (b'>', _) => (Token::Cmp(CmpOp::Gt), 1),
            (b'-', Some(b'0'..=b'9')) | (b'0'..=b'9', _) => {
                at += 1;
                while at < bytes.len() && matches!(bytes[at], b'0'..=b'9' | b'.') {
                    at += 1;
                }
                let digits = &text[start..at];
                if digits.ends_with('.') {
                    return Err(unexpected);
                }
                let n: f64 = digits.parse().map_err(|_| unexpected)?;
                (Token::Number(n), 0)
            }
            (b'a'..=b'z', _) => {
                at = word_end(bytes, at);
                let word = &text[start..at];
                let prefixed = bytes.get(at) == Some(&b':')
                    && bytes.get(at + 1).is_some_and(|b| !b.is_ascii_whitespace());
                if prefixed {
                    let prefix = ["tag", "player", "team"]
                        .into_iter()
                        .find(|p| *p == word)
                        .ok_or(unexpected)?;
                    let from = at + 1;
                    at = word_end(bytes, from);
                    (Token::Prefixed(prefix, text[from..at].to_owned()), 0)
                } else {
                    (Token::Word(word.to_owned()), 0)
                }
            }
            _ => return Err(unexpected),
        };
        at += len;
        out.push((start, token));
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq)]
enum Ast {
    Number(f64),
    Bool(bool),
    Name(String),
    Keyword(String),
    Prefixed(&'static str, String),
    Call(String, Vec<(Option<String>, Node)>),
    Of(String, Box<Node>),
    Not(Box<Node>),
    And(Vec<Node>),
    Or(Vec<Node>),
    Cmp(CmpOp, Box<Node>, Box<Node>),
    Math(MathOp, Vec<Node>),
}

/// A syntax node with its byte offset; `grouped` marks one written in parentheses, so that
/// `(a + b) + c` keeps its nesting.
#[derive(Debug, Clone, PartialEq)]
struct Node {
    at: usize,
    ast: Ast,
    grouped: bool,
}

fn node(at: usize, ast: Ast) -> Node {
    Node {
        at,
        ast,
        grouped: false,
    }
}

type Parsed = Result<Node, ConditionError>;

struct Parser {
    tokens: Vec<(usize, Token)>,
    at: usize,
    end: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.peek_at(0)
    }

    fn peek_at(&self, ahead: usize) -> Option<&Token> {
        self.tokens.get(self.at + ahead).map(|(_, t)| t)
    }

    fn here(&self) -> usize {
        self.tokens.get(self.at).map_or(self.end, |(at, _)| *at)
    }

    fn eat(&mut self, token: &Token) -> bool {
        let found = self.peek() == Some(token);
        if found {
            self.at += 1;
        }
        found
    }

    fn expect(&mut self, token: &Token) -> Result<(), ConditionError> {
        if self.eat(token) {
            Ok(())
        } else {
            Err(ConditionError::Unexpected { at: self.here() })
        }
    }

    fn list(
        &mut self,
        joiner: &Token,
        item: fn(&mut Parser) -> Parsed,
        build: fn(Vec<Node>) -> Ast,
    ) -> Parsed {
        let first = item(self)?;
        let at = first.at;
        let mut items = vec![first];
        while self.eat(joiner) {
            items.push(item(self)?);
        }
        Ok(if items.len() == 1 {
            items.remove(0)
        } else {
            node(at, build(items))
        })
    }

    fn or(&mut self) -> Parsed {
        self.list(&Token::Or, Parser::and, Ast::Or)
    }

    fn and(&mut self) -> Parsed {
        self.list(&Token::And, Parser::unary, Ast::And)
    }

    fn unary(&mut self) -> Parsed {
        let at = self.here();
        if self.eat(&Token::Bang) {
            let inner = self.unary()?;
            return Ok(node(at, Ast::Not(Box::new(inner))));
        }
        let left = self.chain(&[MathOp::Add, MathOp::Sub], Parser::product)?;
        let Some(Token::Cmp(op)) = self.peek().cloned() else {
            return Ok(left);
        };
        self.at += 1;
        let right = self.chain(&[MathOp::Add, MathOp::Sub], Parser::product)?;
        Ok(node(at, Ast::Cmp(op, Box::new(left), Box::new(right))))
    }

    fn product(&mut self) -> Parsed {
        self.chain(&[MathOp::Mul], Parser::term)
    }

    fn chain(&mut self, ops: &[MathOp], item: fn(&mut Parser) -> Parsed) -> Parsed {
        let mut left = item(self)?;
        while let Some(Token::Math(op)) = self.peek().cloned() {
            if !ops.contains(&op) {
                break;
            }
            self.at += 1;
            let right = item(self)?;
            let at = left.at;
            left = match left.ast {
                Ast::Math(prev, mut args) if prev == op && !left.grouped => {
                    args.push(right);
                    node(at, Ast::Math(op, args))
                }
                ast => {
                    let first = Node {
                        at,
                        ast,
                        grouped: left.grouped,
                    };
                    node(at, Ast::Math(op, vec![first, right]))
                }
            };
        }
        Ok(left)
    }

    fn term(&mut self) -> Parsed {
        let at = self.here();
        match self.peek().cloned() {
            Some(Token::Number(n)) => {
                self.at += 1;
                Ok(node(at, Ast::Number(n)))
            }
            Some(Token::Open) => {
                self.at += 1;
                let inner = self.or()?;
                self.expect(&Token::Close)?;
                Ok(Node {
                    grouped: true,
                    ..inner
                })
            }
            Some(Token::Word(w)) if w == "true" || w == "false" => {
                self.at += 1;
                Ok(node(at, Ast::Bool(w == "true")))
            }
            Some(Token::Word(w)) if !KEYWORDS.contains(&w.as_str()) && w != "of" => {
                let target = self.target()?;
                if !matches!(target.ast, Ast::Name(_)) || !self.eat(&Token::Word("of".to_owned())) {
                    return Ok(target);
                }
                let of = self.target()?;
                Ok(node(at, Ast::Of(w, Box::new(of))))
            }
            _ => self.target(),
        }
    }

    fn target(&mut self) -> Parsed {
        let at = self.here();
        let unexpected = ConditionError::Unexpected { at };
        match self.peek().cloned() {
            Some(Token::Prefixed(prefix, name)) => {
                self.at += 1;
                Ok(node(at, Ast::Prefixed(prefix, name)))
            }
            Some(Token::Word(w)) if self.peek_at(1) == Some(&Token::Open) => {
                let keyword = KEYWORDS.contains(&w.as_str()) && w != "owner" && w != "hero";
                if keyword || matches!(w.as_str(), "of" | "true" | "false") {
                    return Err(unexpected);
                }
                self.at += 2;
                let args = self.args()?;
                Ok(node(at, Ast::Call(w, args)))
            }
            Some(Token::Word(w)) if !matches!(w.as_str(), "of" | "true" | "false") => {
                if w.len() > 32 {
                    return Err(unexpected);
                }
                self.at += 1;
                if KEYWORDS.contains(&w.as_str()) {
                    Ok(node(at, Ast::Keyword(w)))
                } else {
                    Ok(node(at, Ast::Name(w)))
                }
            }
            _ => Err(unexpected),
        }
    }

    fn args(&mut self) -> Result<Vec<(Option<String>, Node)>, ConditionError> {
        let mut args = Vec::new();
        if self.eat(&Token::Close) {
            return Ok(args);
        }
        loop {
            let name = match (self.peek().cloned(), self.peek_at(1)) {
                (Some(Token::Word(n)), Some(Token::Colon)) => {
                    self.at += 2;
                    Some(n)
                }
                _ => None,
            };
            args.push((name, self.or()?));
            if self.eat(&Token::Close) {
                return Ok(args);
            }
            self.expect(&Token::Comma)?;
        }
    }
}

/// Parses a condition's text form into its tree.
///
/// # Errors
///
/// A [`ConditionError`] with the byte offset of the first token that doesn't fit, or a cap error.
pub fn parse_condition(text: &str) -> Result<Condition, ConditionError> {
    resolve_cond(&syntax(text)?)?.capped()
}

/// Parses a `Num` written as text, such as an action's `by: "-1 * bite"`.
pub(crate) fn parse_num(text: &str) -> Result<Num, ConditionError> {
    resolve_num(&syntax(text)?)
}

/// Parses a selector written as text, such as `tag:beetle` or `owner(other)`.
pub(crate) fn parse_selector(text: &str) -> Result<Selector, ConditionError> {
    resolve_sel(&syntax(text)?)
}

fn syntax(text: &str) -> Parsed {
    let tokens = tokens(text)?;
    if tokens.is_empty() {
        return Err(ConditionError::Empty);
    }
    let mut parser = Parser {
        tokens,
        at: 0,
        end: text.len(),
    };
    let tree = parser.or()?;
    if parser.at < parser.tokens.len() {
        return Err(ConditionError::Trailing { at: parser.here() });
    }
    Ok(tree)
}

fn mistyped(node: &Node) -> ConditionError {
    ConditionError::Unexpected { at: node.at }
}

fn resolve_cond(node: &Node) -> Result<Condition, ConditionError> {
    match &node.ast {
        Ast::Bool(b) => Ok(Condition::Literal(*b)),
        Ast::And(items) => items
            .iter()
            .map(resolve_cond)
            .collect::<Result<_, _>>()
            .map(Condition::And),
        Ast::Or(items) => items
            .iter()
            .map(resolve_cond)
            .collect::<Result<_, _>>()
            .map(Condition::Or),
        Ast::Not(inner) => Ok(Condition::Not(Box::new(resolve_cond(inner)?))),
        Ast::Cmp(op, l, r) => match event_match(*op, l, r).or_else(|| event_match(*op, r, l)) {
            Some(matched) => matched,
            None => Ok(Condition::Compare {
                op: *op,
                l: resolve_num(l)?,
                r: resolve_num(r)?,
            }),
        },
        Ast::Call(name, args) => {
            if let Some(agg) = Quantifier::from_name(name) {
                let bound = bind(node, args, &QUANTIFIER)?;
                let (Some(of), Some(cond)) = (bound[0], bound[1]) else {
                    return Err(mistyped(node));
                };
                return Ok(Condition::Quantified {
                    agg,
                    of: resolve_sel(of)?,
                    cond: Box::new(resolve_cond(cond)?),
                });
            }
            let specs = atom(name, Returns::Bool).ok_or_else(|| mistyped(node))?;
            Ok(Condition::Atom {
                atom: name.clone(),
                params: resolve_params(node, args, specs)?,
            })
        }
        _ => Err(mistyped(node)),
    }
}

fn event_field(node: &Node) -> Option<&str> {
    match &node.ast {
        Ast::Call(name, args) if name == "event" => match args.as_slice() {
            [(None, field)] => match &field.ast {
                Ast::Name(field) => Some(field),
                _ => None,
            },
            _ => None,
        },
        _ => None,
    }
}

fn event_match(op: CmpOp, field: &Node, other: &Node) -> Option<Result<Condition, ConditionError>> {
    let name = event_field(field).filter(|f| MATCH_FIELDS.contains(f))?;
    let Ast::Name(is) = &other.ast else {
        return None;
    };
    let matched = Condition::Match {
        field: name.to_owned(),
        is: is.clone(),
    };
    Some(match op {
        CmpOp::Eq => Ok(matched),
        CmpOp::Ne => Ok(Condition::Not(Box::new(matched))),
        _ => Err(mistyped(field)),
    })
}

fn resolve_stat(node: &Node) -> Result<StatRef, ConditionError> {
    match &node.ast {
        Ast::Name(stat) => Ok(StatRef {
            stat: stat.clone(),
            of: None,
        }),
        Ast::Of(stat, target) => Ok(StatRef {
            stat: stat.clone(),
            of: Some(resolve_sel(target)?),
        }),
        _ => Err(mistyped(node)),
    }
}

fn positional<'a>(
    node: &Node,
    args: &'a [(Option<String>, Node)],
) -> Result<Vec<&'a Node>, ConditionError> {
    args.iter()
        .map(|(name, arg)| match name {
            None => Ok(arg),
            Some(_) => Err(mistyped(arg)),
        })
        .collect::<Result<Vec<_>, _>>()
        .and_then(|list| {
            if list.is_empty() {
                Err(mistyped(node))
            } else {
                Ok(list)
            }
        })
}

fn resolve_num(node: &Node) -> Result<Num, ConditionError> {
    let Ast::Call(name, args) = &node.ast else {
        return match &node.ast {
            Ast::Number(n) => Ok(Num::Literal(*n)),
            Ast::Name(_) | Ast::Of(..) => resolve_stat(node).map(Num::Stat),
            Ast::Math(op, args) => Ok(Num::Math {
                op: *op,
                args: args.iter().map(resolve_num).collect::<Result<_, _>>()?,
            }),
            _ => Err(mistyped(node)),
        };
    };
    let list = || positional(node, args);
    match (name.as_str(), args.len()) {
        ("count", 1) => resolve_sel(list()?[0]).map(Num::Count),
        ("sum" | "min" | "max", 1) => Ok(Num::Aggregate {
            agg: Aggregate::from_name(name).ok_or_else(|| mistyped(node))?,
            over: resolve_stat(list()?[0])?,
        }),
        ("min" | "max", _) => Ok(Num::Math {
            op: if name == "min" {
                MathOp::Min
            } else {
                MathOp::Max
            },
            args: list()?
                .into_iter()
                .map(resolve_num)
                .collect::<Result<_, _>>()?,
        }),
        ("event", _) => event_field(node)
            .map(|f| Num::Event(f.to_owned()))
            .ok_or_else(|| mistyped(node)),
        ("code", _) => list()?
            .into_iter()
            .map(|a| match a.ast {
                Ast::Number(n) => symbol(n).ok_or_else(|| mistyped(a)),
                _ => Err(mistyped(a)),
            })
            .collect::<Result<Vec<u8>, _>>()
            .map(Num::Code),
        _ => {
            let specs = atom(name, Returns::Num).ok_or_else(|| mistyped(node))?;
            Ok(Num::Query {
                query: name.clone(),
                params: resolve_params(node, args, specs)?,
            })
        }
    }
}

fn resolve_sel(node: &Node) -> Result<Selector, ConditionError> {
    match &node.ast {
        Ast::Keyword(word) => Ok(match word.as_str() {
            "owner" => Selector::Owner(None),
            "hero" => Selector::Hero(None),
            other => Selector::Party(Party::from_name(other).ok_or_else(|| mistyped(node))?),
        }),
        Ast::Prefixed("tag", name) if !name.is_empty() => Ok(Selector::Tag(name.clone())),
        Ast::Prefixed("team", name) if !name.is_empty() => Ok(Selector::Team(name.clone())),
        Ast::Prefixed(_, seat) if !seat.is_empty() && seat.bytes().all(|b| b.is_ascii_digit()) => {
            Ok(Selector::Player(format!("p{seat}")))
        }
        Ast::Name(thing) => Ok(Selector::Thing(thing.clone())),
        Ast::Call(name, args) => {
            let one = || match args.as_slice() {
                [(None, inner)] => resolve_sel(inner).map(Box::new),
                _ => Err(mistyped(node)),
            };
            let maybe = || {
                if args.is_empty() {
                    Ok(None)
                } else {
                    one().map(Some)
                }
            };
            match name.as_str() {
                "owner" => maybe().map(Selector::Owner),
                "hero" => maybe().map(Selector::Hero),
                "team-of" => one().map(Selector::TeamOf),
                "members" => one().map(Selector::Members),
                "event" => event_field(node)
                    .map(|f| Selector::Event(f.to_owned()))
                    .ok_or_else(|| mistyped(node)),
                _ => {
                    let specs = atom(name, Returns::Sel).ok_or_else(|| mistyped(node))?;
                    Ok(Selector::Query {
                        query: name.clone(),
                        params: resolve_params(node, args, specs)?,
                    })
                }
            }
        }
        _ => Err(mistyped(node)),
    }
}

fn bind<'a>(
    node: &Node,
    args: &'a [(Option<String>, Node)],
    specs: &[Spec],
) -> Result<Vec<Option<&'a Node>>, ConditionError> {
    let mut bound: Vec<Option<&Node>> = vec![None; specs.len()];
    let mut next = 0;
    for (name, arg) in args {
        let slot = if let Some(name) = name {
            specs.iter().position(|(n, _, _)| n == name)
        } else {
            next += 1;
            Some(next - 1)
        };
        match slot.and_then(|s| bound.get_mut(s)) {
            Some(free @ None) => *free = Some(arg),
            _ => return Err(mistyped(arg)),
        }
    }
    let missing = specs
        .iter()
        .zip(&bound)
        .any(|((_, _, pass), arg)| arg.is_none() && *pass != Pass::Optional);
    if missing {
        return Err(mistyped(node));
    }
    Ok(bound)
}

fn resolve_params(
    node: &Node,
    args: &[(Option<String>, Node)],
    specs: &[Spec],
) -> Result<Vec<Param>, ConditionError> {
    let bound = bind(node, args, specs)?;
    let mut params = Vec::new();
    for ((name, domain, _), arg) in specs.iter().zip(bound) {
        let Some(arg) = arg else {
            continue;
        };
        let value = match (domain, &arg.ast) {
            (Domain::Sel, _) => Arg::Selector(resolve_sel(arg)?),
            (Domain::Num, _) => Arg::Num(resolve_num(arg)?),
            (Domain::Cond, _) => Arg::Cond(resolve_cond(arg)?),
            (Domain::Id, Ast::Name(id)) => Arg::Id(id.clone()),
            (Domain::Id, _) => return Err(mistyped(arg)),
        };
        params.push(Param {
            name: (*name).to_owned(),
            value,
        });
    }
    Ok(params)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_malformed_conditions() {
        assert_eq!(parse_condition("  "), Err(ConditionError::Empty));
        for text in [
            "time <", "time 3", "< 3", "(a < 1", "a = 1", "a ! 1", "a < 1 b", "@", "a < -",
        ] {
            assert!(parse_condition(text).is_err(), "{text}");
        }
        assert_eq!(
            parse_condition("a < 1 )"),
            Err(ConditionError::Trailing { at: 6 })
        );
        assert_eq!(
            parse_condition("hero < 1"),
            Err(ConditionError::Unexpected { at: 0 })
        );
    }
}
