//! Condition trees and their text form (rules.md 2): comparisons of a stat with a number, joined
//! by `and`, `or` and `not` with parentheses.

use crate::hash::format_number;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CmpOp {
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
}

impl CmpOp {
    fn text(self) -> &'static str {
        match self {
            CmpOp::Lt => "<",
            CmpOp::Le => "<=",
            CmpOp::Gt => ">",
            CmpOp::Ge => ">=",
            CmpOp::Eq => "==",
            CmpOp::Ne => "!=",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Condition {
    Compare { stat: String, op: CmpOp, value: f64 },
    Not(Box<Condition>),
    And(Vec<Condition>),
    Or(Vec<Condition>),
}

impl Condition {
    /// The canonical text form, which parses back to the same tree.
    #[must_use]
    pub fn to_text(&self) -> String {
        match self {
            Condition::Compare { stat, op, value } => {
                format!("{stat} {} {}", op.text(), format_number(*value))
            }
            Condition::Not(inner) => format!("not {}", inner.grouped()),
            Condition::And(items) => join(items, " and "),
            Condition::Or(items) => join(items, " or "),
        }
    }

    fn grouped(&self) -> String {
        match self {
            Condition::And(_) | Condition::Or(_) => format!("({})", self.to_text()),
            _ => self.to_text(),
        }
    }
}

fn join(items: &[Condition], with: &str) -> String {
    items
        .iter()
        .map(Condition::grouped)
        .collect::<Vec<_>>()
        .join(with)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConditionError {
    Empty,
    Unexpected { at: usize },
    Trailing { at: usize },
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Word(String),
    Number(f64),
    Op(CmpOp),
    Open,
    Close,
}

fn tokens(text: &str) -> Result<Vec<(usize, Token)>, ConditionError> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let c = bytes[at];
        let start = at;
        if c.is_ascii_whitespace() {
            at += 1;
            continue;
        }
        let token = match c {
            b'(' => {
                at += 1;
                Token::Open
            }
            b')' => {
                at += 1;
                Token::Close
            }
            b'<' | b'>' | b'=' | b'!' => {
                let two = bytes.get(at + 1) == Some(&b'=');
                at += if two { 2 } else { 1 };
                Token::Op(match (c, two) {
                    (b'<', false) => CmpOp::Lt,
                    (b'<', true) => CmpOp::Le,
                    (b'>', false) => CmpOp::Gt,
                    (b'>', true) => CmpOp::Ge,
                    (b'=', true) => CmpOp::Eq,
                    (b'!', true) => CmpOp::Ne,
                    _ => return Err(ConditionError::Unexpected { at: start }),
                })
            }
            b'-' | b'0'..=b'9' => {
                at += 1;
                while at < bytes.len() && matches!(bytes[at], b'0'..=b'9' | b'.') {
                    at += 1;
                }
                let n: f64 = text[start..at]
                    .parse()
                    .map_err(|_| ConditionError::Unexpected { at: start })?;
                Token::Number(n)
            }
            b'a'..=b'z' => {
                while at < bytes.len() && matches!(bytes[at], b'a'..=b'z' | b'0'..=b'9' | b'-') {
                    at += 1;
                }
                Token::Word(text[start..at].to_owned())
            }
            _ => return Err(ConditionError::Unexpected { at: start }),
        };
        out.push((start, token));
    }
    Ok(out)
}

struct Parser {
    tokens: Vec<(usize, Token)>,
    at: usize,
    end: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.at).map(|(_, t)| t)
    }

    fn here(&self) -> usize {
        self.tokens.get(self.at).map_or(self.end, |(at, _)| *at)
    }

    fn word(&self, w: &str) -> bool {
        matches!(self.peek(), Some(Token::Word(x)) if x == w)
    }

    fn list(
        &mut self,
        joiner: &str,
        item: fn(&mut Parser) -> Result<Condition, ConditionError>,
        build: fn(Vec<Condition>) -> Condition,
    ) -> Result<Condition, ConditionError> {
        let mut items = vec![item(self)?];
        while self.word(joiner) {
            self.at += 1;
            items.push(item(self)?);
        }
        Ok(if items.len() == 1 {
            items.remove(0)
        } else {
            build(items)
        })
    }

    fn or(&mut self) -> Result<Condition, ConditionError> {
        self.list("or", Parser::and, Condition::Or)
    }

    fn and(&mut self) -> Result<Condition, ConditionError> {
        self.list("and", Parser::unary, Condition::And)
    }

    fn unary(&mut self) -> Result<Condition, ConditionError> {
        let at = self.here();
        match self.peek().cloned() {
            Some(Token::Word(w)) if w == "not" => {
                self.at += 1;
                Ok(Condition::Not(Box::new(self.unary()?)))
            }
            Some(Token::Open) => {
                self.at += 1;
                let inner = self.or()?;
                if self.peek() != Some(&Token::Close) {
                    return Err(ConditionError::Unexpected { at: self.here() });
                }
                self.at += 1;
                Ok(inner)
            }
            Some(Token::Word(stat)) if crate::ids::is_id(&stat) => {
                self.at += 1;
                let Some(Token::Op(op)) = self.peek().cloned() else {
                    return Err(ConditionError::Unexpected { at: self.here() });
                };
                self.at += 1;
                let Some(Token::Number(value)) = self.peek().cloned() else {
                    return Err(ConditionError::Unexpected { at: self.here() });
                };
                self.at += 1;
                Ok(Condition::Compare { stat, op, value })
            }
            _ => Err(ConditionError::Unexpected { at }),
        }
    }
}

/// Parses a condition's text form.
///
/// # Errors
///
/// A [`ConditionError`] with the byte offset of the first token that doesn't fit.
pub fn parse_condition(text: &str) -> Result<Condition, ConditionError> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_prints_condition_trees() {
        let tree = parse_condition("time < 10 and (lives >= 1 or not score == 0)").unwrap();
        assert_eq!(
            tree.to_text(),
            "time < 10 and (lives >= 1 or not score == 0)"
        );
        assert_eq!(parse_condition(&tree.to_text()).unwrap(), tree);
        let all = parse_condition("a <= 1 or b > -2.5 or c != 3").unwrap();
        assert_eq!(parse_condition(&all.to_text()).unwrap(), all);
        let nested = parse_condition("not (a < 1 and b < 2)").unwrap();
        assert_eq!(nested.to_text(), "not (a < 1 and b < 2)");
    }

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
