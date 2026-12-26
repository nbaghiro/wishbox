//! The `schema.wasm` instance: recipe JSON in, the answer out, through two buffers. Each call
//! names its operation, and the output is JSON text except for `to_binary`.

use schema::{
    Op, Recipe, RefKind, Value, apply, hashes, hex, index, parse_json, to_binary, validate,
};

pub const TO_BINARY: u32 = 1;
pub const VALIDATE: u32 = 2;
pub const HASH: u32 = 3;
pub const INDEX: u32 = 4;
pub const CANONICAL: u32 = 5;
pub const APPLY: u32 = 6;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SchemaHost {
    input: Vec<u8>,
    output: Vec<u8>,
}

fn quote(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if u32::from(c) < 0x20 => out.extend(format!("\\u{:04x}", u32::from(c)).chars()),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

impl SchemaHost {
    #[must_use]
    pub fn new() -> SchemaHost {
        SchemaHost::default()
    }

    pub fn input(&mut self, len: u32) -> &mut [u8] {
        self.input.resize(usize::try_from(len).unwrap_or(0), 0);
        &mut self.input
    }

    #[must_use]
    pub fn output(&self) -> &[u8] {
        &self.output
    }

    /// Runs one operation on the recipe JSON in the input buffer; 0 on success, else 2 with a
    /// JSON error message as the output.
    pub fn call(&mut self, op: u32) -> u32 {
        let result = std::str::from_utf8(&self.input)
            .map_err(|_| "the input isn't UTF-8".to_owned())
            .and_then(|text| {
                if op == APPLY {
                    apply_ops(text)
                } else {
                    Recipe::from_json(text)
                        .map_err(|e| format!("{e:?}"))
                        .and_then(|recipe| run(op, &recipe))
                }
            });
        match result {
            Ok(bytes) => {
                self.output = bytes;
                0
            }
            Err(message) => {
                self.output = format!("{{\"error\":{}}}", quote(&message)).into_bytes();
                2
            }
        }
    }
}

fn run(op: u32, recipe: &Recipe) -> Result<Vec<u8>, String> {
    match op {
        TO_BINARY => to_binary(recipe).map_err(|e| format!("{e:?}")),
        VALIDATE => {
            let errors = validate(recipe).err().unwrap_or_default();
            let items: Vec<String> = errors.iter().map(|e| quote(&format!("{e:?}"))).collect();
            Ok(format!("[{}]", items.join(",")).into_bytes())
        }
        HASH => {
            let h = hashes(recipe);
            Ok(format!(
                "{{\"sim\":\"{}\",\"look\":\"{}\",\"version\":\"{}\"}}",
                hex(&h.sim),
                hex(&h.look),
                hex(&h.version)
            )
            .into_bytes())
        }
        INDEX => {
            let i = index(recipe);
            let counts: Vec<String> = [
                ("spaces", RefKind::Space),
                ("things", RefKind::Thing),
                ("stats", RefKind::Stat),
                ("rules", RefKind::Rule),
                ("controls", RefKind::Control),
            ]
            .iter()
            .map(|(name, kind)| format!("\"{name}\":{}", i.count(*kind)))
            .collect();
            Ok(format!("{{{}}}", counts.join(",")).into_bytes())
        }
        CANONICAL => Ok(recipe.to_json().into_bytes()),
        _ => Err(format!("unknown operation {op}")),
    }
}

/// `{"recipe": .., "ops": [..]}` in, the applied recipe's canonical JSON out.
fn apply_ops(text: &str) -> Result<Vec<u8>, String> {
    let doc = parse_json(text).map_err(|e| format!("{e:?}"))?;
    let recipe = Recipe::from_value(doc.get("recipe").cloned().unwrap_or(Value::Null));
    let ops = doc
        .get("ops")
        .and_then(Value::as_array)
        .ok_or_else(|| "ops must be an array".to_owned())?
        .iter()
        .map(Op::from_value)
        .collect::<Result<Vec<Op>, _>>()
        .map_err(|e| format!("{e:?}"))?;
    let applied = apply(&recipe, &ops).map_err(|e| format!("{e:?}"))?;
    Ok(applied.recipe.to_json().into_bytes())
}

#[cfg(test)]
mod apply_tests {
    use super::*;

    #[test]
    fn applies_ops_to_a_recipe() {
        let skeleton = include_str!("../../../harness/corpus/recipes/skeleton.json");
        let mut h = SchemaHost::new();
        let text = format!("{{\"recipe\":{skeleton},\"ops\":[]}}");
        h.input(u32::try_from(text.len()).unwrap())
            .copy_from_slice(text.as_bytes());
        assert_eq!(h.call(APPLY), 0);
        assert!(h.output().starts_with(b"{"));
        let bad = format!("{{\"recipe\":{skeleton},\"ops\":[{{\"op\":\"nope\"}}]}}");
        h.input(u32::try_from(bad.len()).unwrap())
            .copy_from_slice(bad.as_bytes());
        assert_eq!(h.call(APPLY), 2);
        h.input(2).copy_from_slice(b"{}");
        assert_eq!(h.call(APPLY), 2);
        h.input(1).copy_from_slice(b"{");
        assert_eq!(h.call(APPLY), 2);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SKELETON: &str = include_str!("../../../harness/corpus/recipes/skeleton.json");

    fn call(op: u32, text: &str) -> (u32, String) {
        let mut h = SchemaHost::new();
        h.input(u32::try_from(text.len()).unwrap())
            .copy_from_slice(text.as_bytes());
        let code = h.call(op);
        (code, String::from_utf8_lossy(h.output()).into_owned())
    }

    #[test]
    fn answers_each_operation() {
        let (code, _) = call(TO_BINARY, SKELETON);
        assert_eq!(code, 0);
        assert_eq!(call(VALIDATE, SKELETON), (0, "[]".to_owned()));
        assert!(call(HASH, SKELETON).1.starts_with("{\"sim\":\""));
        assert!(call(INDEX, SKELETON).1.starts_with("{\"spaces\":1"));
        assert!(call(CANONICAL, SKELETON).1.starts_with('{'));
        assert_eq!(call(9, SKELETON).0, 2);
        assert_eq!(call(HASH, "{").0, 2);
        assert!(call(VALIDATE, "{}").1.len() > 2);
        assert_eq!(call(TO_BINARY, "{}").0, 2);
        let mut h = SchemaHost::new();
        h.input(1)[0] = 0xFF;
        assert_eq!(h.call(HASH), 2);
        assert_eq!(quote("a\"\\\u{1}"), "\"a\\\"\\\\\\u0001\"");
    }
}
