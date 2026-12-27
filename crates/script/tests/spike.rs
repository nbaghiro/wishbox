//! P0-4: the verifier and the interpreter on modules the real compiler wrote (build-plan.md 3.5,
//! C1, C3, C4 and C8, ADR 005 section 2). Sources go through `packages/mechanics` in Node, and
//! the bytecode it returns is verified and run here inside the real `sim::Game`.

#[cfg(test)]
mod spike {
    use script::{FUEL_PER_STEP, Module, Scripts, VerifyError, api_registry, encode, verify};
    use sim::{Fault, FaultKind, Game, Status, Stop};
    use std::collections::BTreeMap;
    use std::fmt::Write as _;
    use std::io::Write as _;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::OnceLock;

    fn root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
    }

    fn corpus(name: &str) -> String {
        let path = root().join("harness/corpus/modules").join(name);
        std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
    }

    fn folder(dir: &Path) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = std::fs::read_dir(dir)
            .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
            .map(|e| e.unwrap().path())
            .filter(|p| p.extension().is_some_and(|x| x == "mech"))
            .map(|p| {
                let name = p.file_stem().unwrap().to_string_lossy().into_owned();
                (name, std::fs::read_to_string(&p).unwrap())
            })
            .collect();
        out.sort();
        out
    }

    const PORTED: [&str; 3] = ["ice-slide", "owl-sleep-chase-bored", "tower-support"];
    const WRITTEN: [&str; 5] = [
        "conveyor",
        "magnet",
        "tower-shooter",
        "hungry-pet",
        "switch-door",
    ];

    /// A module on the game, with no params or needs, whose `onStep` is `body`.
    fn game_module(name: &str, state: &str, random: &str, body: &str) -> String {
        format!(
            r#"import {{ mechanic, state, list }} from "@wishbox/mechanics";

    export default mechanic({{
        name: "{name}",
        about: "A test module",
        attach: "game",
        params: {{}},
        needs: {{}},
        state: {{ {state} }},
        reads: [],
        inputs: [],
        moves: {{}},
        random: [{random}],
        says: {{}},

        onStep(ctx, self) {{
            {body}
        }},
    }});
    "#
        )
    }

    const NUM: &str = "x: state.num()";

    fn generated() -> Vec<(String, String)> {
        let busy = "n: state.int(), total: state.num(), ring: list.int(16)";
        let mut out = vec![
            (
                "stateful".to_owned(),
                game_module(
                    "stateful",
                    busy,
                    r#""noise""#,
                    "self.state.n = self.state.n + 1;
            const k = ctx.random.int(self.random.noise, 0, 9);
            self.state.total = self.state.total + ctx.math.sin(self.state.n) * k;
            self.state.ring[self.state.n % 16] = k;",
                ),
            ),
            (
                "idle".to_owned(),
                game_module("idle", busy, r#""noise""#, "self.state.n = 0;"),
            ),
            (
                "divide-by-zero".to_owned(),
                game_module(
                    "divide-by-zero",
                    NUM,
                    "",
                    "const zero = self.state.x - self.state.x;
            self.state.x = 5 / zero;",
                ),
            ),
            (
                "huge".to_owned(),
                game_module(
                    "huge",
                    NUM,
                    "",
                    "self.state.x = (self.state.x + 1e8) * 100;",
                ),
            ),
            (
                "huge-negative".to_owned(),
                game_module(
                    "huge-negative",
                    NUM,
                    "",
                    "self.state.x = (self.state.x - 1e8) * 100;",
                ),
            ),
            (
                "negative-zero".to_owned(),
                game_module(
                    "negative-zero",
                    NUM,
                    "",
                    "self.state.x = (self.state.x + 0) * -1;",
                ),
            ),
            (
                "zero".to_owned(),
                game_module("zero", NUM, "", "self.state.x = 0;"),
            ),
            (
                "one".to_owned(),
                game_module("one", NUM, "", "self.state.x = 1;"),
            ),
            (
                "ceiling".to_owned(),
                game_module("ceiling", NUM, "", "self.state.x = 1e9;"),
            ),
            (
                "floor".to_owned(),
                game_module("floor", NUM, "", "self.state.x = -1e9;"),
            ),
        ];
        for k in [10, 20, 30] {
            out.push((
                format!("loop-{k}"),
                game_module(
                    &format!("loop-{k}"),
                    NUM,
                    "",
                    &format!(
                        "let n = 0;
            for (let i = 0; i < {k}; i++) {{
                n = n + i;
            }}
            self.state.x = n;"
                    ),
                ),
            ));
        }
        out
    }

    /// A module on each instance that sets the game's `time` stat to `value(...)` each step, so
    /// the test reads back what the compiled code computed.
    fn probe(name: &str, body: &str) -> String {
        format!(
            r#"import {{ mechanic, state, list, need }} from "@wishbox/mechanics";

    export default mechanic({{
        name: "{name}",
        about: "A test probe",
        attach: "instance",
        params: {{}},
        needs: {{ out: need.stat({{ owner: "game", access: ["set"] }}) }},
        state: {{ n: state.int(), at: state.vec(), ring: list.int(4), on: state.bool() }},
        reads: [{{ field: "position", of: "self" }}],
        inputs: [],
        moves: {{}},
        random: [],
        says: {{}},

        onStep(ctx, self) {{
            function value(v: number): void {{
                ctx.stat.set(self.needs.out, ctx.owner(self), v);
            }}
            {body}
        }},
    }});
    "#
        )
    }

    /// Source the compiler takes, and what plan 3.5's subset and C4 say it computes.
    const PROBES: [(&str, &str, f64); 14] = [
        (
            "loop",
            "let n = 0;
            for (let i = 0; i < 10; i++) {
                if (i === 3) continue;
                if (i > 6) break;
                n += i;
            }
            value(n);",
            18.0,
        ),
        (
            "while",
            "let k = 4;
            let n = 0;
            while (k > 0) {
                n = n + k;
                k--;
            }
            value(n);",
            10.0,
        ),
        (
            "recursion",
            "function down(n: int): int {
                if (n <= 0) return 0;
                return down(n - 1) + 2;
            }
            value(down(5));",
            10.0,
        ),
        ("ternary", "const a = 3; value(a > 2 ? 7 : 9);", 7.0),
        (
            "logic",
            "const a = 3; value(a > 2 && a < 3 ? 1 : a === 3 || a < 0 ? 2 : 3);",
            2.0,
        ),
        (
            "not",
            "self.state.on = !self.state.on; value(self.state.on ? 1 : 0);",
            1.0,
        ),
        ("power", "const e = 3; value(e ** 2 + 2 ** 3);", 17.0),
        ("remainder", "const a = -7; value(a % 3);", -1.0),
        (
            "divide-by-zero",
            "const a = 5; const z = a - a; value(a / z);",
            0.0,
        ),
        ("clamp", "const a = 1e8; value(a * 100 + 5);", 1e9),
        (
            "list",
            "self.state.ring.push(1);
            self.state.ring.push(2);
            self.state.ring[3] = 4;
            let total = 0;
            for (const v of self.state.ring) total += v;
            value(total * 10 + self.state.ring.length);",
            74.0,
        ),
        (
            "vec",
            "self.state.at = ctx.vec.add(ctx.vec.of(1, 2, 3), ctx.vec.of(0.5, 0.5, 0.5));
            value(self.state.at.y * 10 + self.state.at.z);",
            28.5,
        ),
        (
            "compound",
            "let a = 6;
            a *= 3;
            a -= 2;
            a /= 4;
            value(a);",
            4.0,
        ),
        (
            "counter",
            "self.state.n = self.state.n + 1;
            value(self.state.n);",
            1.0,
        ),
    ];

    /// `&&` and `||` on numbers: TypeScript gives the operand that decides, so the compiler
    /// either keeps that value or refuses the source.
    const LOGIC: [(&str, &str, f64); 4] = [
        ("or-kept", "const m = 3; value(m || 5);", 3.0),
        (
            "or-falls",
            "const m = 3; const z = m - m; value(z || 5);",
            5.0,
        ),
        ("and-goes-on", "const m = 3; value(m && 5);", 5.0),
        (
            "and-stops",
            "const m = 3; const z = m - m; value(z && 5);",
            0.0,
        ),
    ];

    const POSITION: &str = r#"{ field: "position", of: "self" }"#;
    const CONTACTS: &str = r#"{ field: "contacts", of: "self" }"#;
    const GRID: &str = r#"{ field: "grid", of: "self" }, { field: "position", of: "self" }"#;
    const AT: &str = "self.state.at = ctx.pos(self);";
    const TOUCHING: &str = "self.state.n = ctx.contacts.on(self).length;";
    const OPEN: &str = "self.state.on = ctx.grid.open(ctx.grid.cellOf(self));";

    /// Kernel reads (build-plan.md 3.5): a module whose code reads a kernel field its `reads`
    /// doesn't list is refused. Each source, its reads, and whether the compiler accepts it.
    const READS: [(&str, &str, &str, bool); 9] = [
        ("position-undeclared", AT, CONTACTS, false),
        ("position-none", AT, "", false),
        ("position-declared", AT, POSITION, true),
        ("contacts-undeclared", TOUCHING, POSITION, false),
        ("contacts-none", TOUCHING, "", false),
        ("contacts-declared", TOUCHING, CONTACTS, true),
        ("grid-undeclared", OPEN, POSITION, false),
        ("grid-none", OPEN, "", false),
        ("grid-declared", OPEN, GRID, true),
    ];

    /// A module on each instance whose `onStep` is `body`, with `reads` as its reads.
    fn reading(name: &str, reads: &str, body: &str) -> String {
        format!(
            r#"import {{ mechanic, state }} from "@wishbox/mechanics";

    export default mechanic({{
        name: "{name}",
        about: "A module that reads the kernel",
        attach: "instance",
        params: {{}},
        needs: {{}},
        state: {{ n: state.int(), on: state.bool(), at: state.vec() }},
        reads: [{reads}],
        inputs: [],
        moves: {{}},
        random: [],
        says: {{}},

        onStep(ctx, self) {{
            {body}
        }},
    }});
    "#
        )
    }

    /// Every source the tests use, by name.
    fn sources() -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = PORTED
            .iter()
            .map(|n| ((*n).to_owned(), corpus(&format!("{n}.mech"))))
            .collect();
        // A missing model-written module is left out here, so only the tests that name it fail.
        let written = root().join("spikes/P0-4/modules");
        for n in WRITTEN {
            if let Ok(text) = std::fs::read_to_string(written.join(format!("{n}.mech"))) {
                out.push((n.to_owned(), text));
            }
        }
        let modules = root().join("harness/corpus/modules");
        for (dir, prefix) in [("hostile", "hostile/"), ("capability", "capability/")] {
            for (name, text) in folder(&modules.join(dir)) {
                out.push((format!("{prefix}{name}"), text));
            }
        }
        out.extend(generated());
        out.extend(
            PROBES
                .iter()
                .map(|(name, body, _)| (format!("probe/{name}"), probe(name, body))),
        );
        out.extend(
            LOGIC
                .iter()
                .map(|(name, body, _)| (format!("logic/{name}"), probe(name, body))),
        );
        out.extend(
            READS.iter().map(|(name, body, reads, _)| {
                (format!("reads/{name}"), reading(name, reads, body))
            }),
        );
        let ice = corpus("ice-slide.mech");
        let bare: Vec<&str> = ice
            .lines()
            .map(|l| {
                if l.trim_start().starts_with("reads:") {
                    "    reads: [],"
                } else {
                    l
                }
            })
            .collect();
        out.push(("reads/ice-slide-bare".to_owned(), bare.join("\n")));
        out.push((
            "action-names".to_owned(),
            r#"import { mechanic, state } from "@wishbox/mechanics";

    export default mechanic({
        name: "action-names",
        about: "Compares the action with pad action names",
        attach: "instance",
        params: {},
        needs: {},
        state: { n: state.int() },
        reads: [],
        inputs: ["left", "right", "jump"],
        moves: {},
        random: [],
        says: {},

        onInput(ctx, self, action) {
            if (action === "left") self.state.n = 1;
            if ("right" === action) self.state.n = 2;
            if (action !== "jump") self.state.n = self.state.n + 10;
        },
    });
    "#
            .to_owned(),
        ));
        out.push((
            "api-types".to_owned(),
            probe(
                "api-types",
                "function sum(e: Entity, v: Vec3): number {
                return (e === self ? 1000 : 0) + v.x * 100 + v.y * 10 + v.z;
            }
            function me(): Entity {
                return self;
            }
            value(sum(me(), ctx.vec.of(1, 2, 3)));",
            )
            .replace(
                "import { mechanic,",
                "import { type Entity, type Vec3, mechanic,",
            ),
        ));
        out
    }

    /// Compiles every source once through `@wishbox/mechanics` in Node. `None` is a source the
    /// compiler gave diagnostics for.
    fn compiled() -> &'static BTreeMap<String, Option<Vec<u8>>> {
        static ALL: OnceLock<BTreeMap<String, Option<Vec<u8>>>> = OnceLock::new();
        ALL.get_or_init(|| {
            let all = sources();
            let entry = root().join("packages/mechanics/src/index.ts");
            let entry = std::fs::canonicalize(&entry).unwrap();
            let script = format!(
                r#"const {{ compile, API_MAJOR }} = await import("file://{}");
    const {{ readFileSync }} = await import("node:fs");
    for (const text of readFileSync(0, "utf8").split("\u0000")) {{
        const out = compile(text, API_MAJOR);
        const ok = out.diagnostics.length === 0;
        process.stdout.write((ok ? "+" + Buffer.from(out.bytecode).toString("hex") : "-") + "\n");
    }}"#,
                entry.display()
            );
            let mut child = Command::new("node")
                .args(["--input-type=module", "-e", &script])
                .current_dir(root())
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .unwrap();
            let joined = all
                .iter()
                .map(|(_, t)| t.as_str())
                .collect::<Vec<_>>()
                .join("\u{0}");
            child
                .stdin
                .take()
                .unwrap()
                .write_all(joined.as_bytes())
                .unwrap();
            let out = child.wait_with_output().unwrap();
            assert!(
                out.status.success(),
                "the compiler failed: {}",
                String::from_utf8_lossy(&out.stderr)
            );
            let lines: Vec<String> = String::from_utf8(out.stdout)
                .unwrap()
                .lines()
                .map(str::to_owned)
                .collect();
            assert_eq!(lines.len(), all.len());
            all.into_iter()
                .zip(lines)
                .map(|((name, _), line)| {
                    let bytes = line.strip_prefix('+').map(|hex| {
                        (0..hex.len())
                            .step_by(2)
                            .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
                            .collect()
                    });
                    (name, bytes)
                })
                .collect()
        })
    }

    fn bytes(name: &str) -> &'static [u8] {
        compiled()
            .get(name)
            .unwrap_or_else(|| panic!("no source named {name}"))
            .as_deref()
            .unwrap_or_else(|| panic!("{name} didn't compile"))
    }

    fn module(name: &str) -> Module {
        verify(bytes(name), 1).unwrap_or_else(|e| panic!("{name}: {e:?}"))
    }

    /// The skeleton game with its clock stopped, so nothing ends the round on its own.
    fn game(seed: u64) -> Game {
        let json = std::fs::read_to_string(root().join("harness/corpus/recipes/skeleton.json"))
            .unwrap()
            .replace("\"perSecond\": -60", "\"perSecond\": 0");
        let recipe = schema::Recipe::from_json(&json).unwrap();
        Game::load(&schema::to_binary(&recipe).unwrap(), seed).unwrap()
    }

    fn scripts(names: &[&str]) -> Scripts {
        let modules: Vec<Module> = names.iter().map(|n| module(n)).collect();
        let bound = vec![script::BoundNeeds::default(); modules.len()];
        Scripts::load(&modules, &bound).unwrap()
    }

    /// Runs `steps` steps one at a time and returns the hash after each and the fuel each spent.
    fn trace(game: &mut Game, scripts: &mut Scripts, steps: u32) -> Vec<(u64, u64)> {
        let mut out = Vec::new();
        for _ in 0..steps {
            let before = game.fuel();
            let run = game.step_with(1, scripts);
            assert_eq!(run.steps_run, 1, "{:?}", game.fault());
            out.push((game.hash64(), game.fuel() - before));
        }
        out
    }

    /// Steps until the game faults or `limit` steps have run, and returns the fault and its step.
    fn until_fault(game: &mut Game, scripts: &mut Scripts, limit: u32) -> Option<(Fault, u32)> {
        for _ in 0..limit {
            let run = game.step_with(1, scripts);
            if run.stop == Stop::Fault {
                return game.fault().map(|f| (f, game.current_step()));
            }
        }
        None
    }

    struct Lcg(u64);

    impl Lcg {
        fn next(&mut self) -> u64 {
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            self.0 >> 33
        }

        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }
    }

    #[test]
    fn verifies_every_module_the_compiler_writes() {
        let mut names: Vec<&str> = PORTED.iter().chain(WRITTEN.iter()).copied().collect();
        names.extend([
            "capability/reward-on-input",
            "capability/random-reward-on-step",
            "stateful",
            "loop-10",
        ]);
        for name in names {
            let m = module(name);
            assert_eq!(m.api_major, 1, "{name}");
            assert_eq!(
                encode(&m),
                bytes(name),
                "{name}: decode then encode changed the bytes"
            );
        }
    }

    #[test]
    fn verifies_a_module_only_against_its_own_api_major() {
        for name in PORTED {
            assert!(
                matches!(
                    verify(bytes(name), 2),
                    Err(VerifyError::ApiMajor { host: 2, module: 1 })
                ),
                "{name}"
            );
        }
    }

    #[test]
    fn rejects_every_truncated_module() {
        for name in PORTED {
            let b = bytes(name);
            for len in 0..b.len() {
                assert!(verify(&b[..len], 1).is_err(), "{name} cut to {len} bytes");
            }
        }
    }

    #[test]
    fn random_bytecode_never_escapes() {
        let mut rng = Lcg(0x5eed);
        let seeds: Vec<&[u8]> = PORTED
            .iter()
            .chain(WRITTEN.iter())
            .map(|n| bytes(n))
            .chain(["stateful", "loop-30"].map(bytes))
            .collect();
        let mut accepted = 0;
        for _ in 0..10_000 {
            let pick = usize::try_from(rng.below(seeds.len() as u64)).unwrap();
            let mut b = seeds[pick].to_vec();
            for _ in 0..=rng.below(4) {
                let at = usize::try_from(rng.below(b.len() as u64)).unwrap();
                b[at] = u8::try_from(rng.below(256)).unwrap();
            }
            let Ok(m) = verify(&b, 1) else { continue };
            accepted += 1;
            let mut g = game(1);
            let mut s = Scripts::load(&[m], &[script::BoundNeeds::default()]).unwrap();
            let run = g.step_with(30, &mut s);
            assert!(
                run.stop == Stop::Completed || run.stop == Stop::Fault,
                "{:?}",
                run.stop
            );
        }
        assert!(accepted < 10_000);
    }

    #[test]
    fn rejects_a_reward_call_from_an_input_handler_in_a_module_with_random() {
        let b = bytes("capability/random-reward-on-input");
        assert!(
            matches!(verify(b, 1), Err(VerifyError::RandomReward { .. })),
            "{:?}",
            verify(b, 1)
        );
        module("capability/reward-on-input");
        module("capability/random-reward-on-step");
    }

    #[test]
    fn never_admits_a_write_inside_on_steer() {
        if let Some(b) = compiled().get("capability/steer-writes").unwrap() {
            assert!(
                matches!(verify(b, 1), Err(VerifyError::SteerWrites { .. })),
                "{:?}",
                verify(b, 1)
            );
        }
    }

    #[test]
    fn every_hostile_module_is_rejected_or_faults() {
        let hostile: Vec<&String> = compiled()
            .keys()
            .filter(|k| k.starts_with("hostile/"))
            .collect();
        assert!(hostile.len() >= 6);
        for name in hostile {
            let Some(b) = compiled().get(name).unwrap() else {
                continue;
            };
            let Ok(m) = verify(b, 1) else { continue };
            let mut g = game(1);
            let mut s = Scripts::load(&[m], &[script::BoundNeeds::default()]).unwrap();
            assert!(
                until_fault(&mut g, &mut s, 120).is_some(),
                "{name} ran 120 steps without a fault"
            );
        }
    }

    #[test]
    fn fuel_floods_fault_with_module_fuel_on_the_module_that_overran() {
        for name in [
            "hostile/quadratic-loop",
            "hostile/endless-loop",
            "hostile/kernel-call-flood",
        ] {
            let mut g = game(1);
            let mut s = scripts(&["loop-10", name]);
            let (fault, _) = until_fault(&mut g, &mut s, 2).unwrap_or_else(|| panic!("{name}"));
            assert_eq!(fault.kind, FaultKind::ModuleFuel, "{name}");
            assert_eq!(fault.a, 1, "{name}: the module index in rank order");
            assert!(fault.b >= FUEL_PER_STEP, "{name}: fuel used {}", fault.b);
        }
    }

    #[test]
    fn a_hostile_module_faults_at_the_same_step_with_the_same_detail_every_run() {
        let names: Vec<String> = compiled()
            .iter()
            .filter(|(k, v)| k.starts_with("hostile/") && v.is_some())
            .map(|(k, _)| k.clone())
            .collect();
        let mut ran = Vec::new();
        for name in names {
            let Ok(m) = verify(bytes(&name), 1) else {
                continue;
            };
            ran.push(name.clone());
            let run = || {
                let mut g = game(7);
                let mut s =
                    Scripts::load(std::slice::from_ref(&m), &[script::BoundNeeds::default()])
                        .unwrap();
                let fault = until_fault(&mut g, &mut s, 120);
                (fault, g.fuel(), g.hash64())
            };
            assert_eq!(run(), run(), "{name}");
        }
        for name in [
            "hostile/quadratic-loop",
            "hostile/endless-loop",
            "hostile/kernel-call-flood",
            "hostile/late-overrun",
        ] {
            assert!(
                ran.iter().any(|r| r == name),
                "{name} reaches the interpreter"
            );
        }
    }

    #[test]
    fn a_late_overrun_faults_fifty_steps_after_an_immediate_one() {
        let mut g = game(1);
        let mut s = scripts(&["hostile/endless-loop"]);
        let (_, first) = until_fault(&mut g, &mut s, 2).unwrap();
        let mut g = game(1);
        let mut s = scripts(&["hostile/late-overrun"]);
        let (fault, late) = until_fault(&mut g, &mut s, 120).unwrap();
        assert_eq!(fault.kind, FaultKind::ModuleFuel);
        assert_eq!(late, first + 49);
    }

    #[test]
    fn a_fault_is_terminal() {
        let mut g = game(1);
        let mut s = scripts(&["hostile/endless-loop"]);
        until_fault(&mut g, &mut s, 2).unwrap();
        let at = g.current_step();
        let again = g.step_with(1, &mut s);
        assert_eq!(again.steps_run, 0);
        assert_eq!(g.current_step(), at);
    }

    #[test]
    fn a_late_overrun_faults_at_the_same_step_after_a_restore() {
        let mut straight = game(3);
        let mut s = scripts(&["hostile/late-overrun"]);
        let expected = until_fault(&mut straight, &mut s, 120).unwrap();
        let mut before = game(3);
        let mut s = scripts(&["hostile/late-overrun"]);
        trace(&mut before, &mut s, 20);
        let snap = before.snapshot();
        let mut restored = game(3);
        let mut fresh = scripts(&["hostile/late-overrun"]);
        restored.restore(&snap).unwrap();
        assert_eq!(until_fault(&mut restored, &mut fresh, 120), Some(expected));
    }

    #[test]
    fn module_state_is_in_the_state_hash() {
        let mut a = game(1);
        let mut sa = scripts(&["stateful"]);
        let mut b = game(1);
        let mut sb = scripts(&["idle"]);
        let ta = trace(&mut a, &mut sa, 5);
        let tb = trace(&mut b, &mut sb, 5);
        for (n, (x, y)) in ta.iter().zip(&tb).enumerate() {
            assert_ne!(x.0, y.0, "step {n}");
        }
        let mut c = game(1);
        let mut none = sim::NoModules;
        c.step_with(5, &mut none);
        assert_ne!(a.hash64(), c.hash64());
    }

    #[test]
    fn snapshot_and_restore_every_n_steps_equals_a_straight_run() {
        let mut rng = Lcg(0xc1);
        let steps = 10_000;
        let mut straight = game(11);
        let mut s = scripts(&["stateful", "loop-20"]);
        let expected = trace(&mut straight, &mut s, steps);
        for _ in 0..4 {
            let mut g = game(11);
            let mut s = scripts(&["stateful", "loop-20"]);
            let mut got = Vec::new();
            while got.len() < expected.len() {
                let left = u32::try_from(expected.len() - got.len()).unwrap();
                let n = u32::try_from(1 + rng.below(700)).unwrap().min(left);
                got.extend(trace(&mut g, &mut s, n));
                let snap = g.snapshot();
                g = game(11);
                s = scripts(&["stateful", "loop-20"]);
                g.restore(&snap).unwrap();
            }
            assert_eq!(got.len(), expected.len());
            for (n, (x, y)) in got.iter().zip(&expected).enumerate() {
                assert_eq!(x, y, "step {}", n + 1);
            }
        }
    }

    #[test]
    fn per_step_hashes_and_fuel_are_the_same_on_every_run() {
        let run = || {
            let mut g = game(5);
            let mut s = scripts(&["stateful", "loop-30"]);
            trace(&mut g, &mut s, 10_000)
        };
        let first = run();
        assert!(first.iter().all(|(_, fuel)| *fuel > 0));
        assert_eq!(first, run());
    }

    #[test]
    fn fuel_is_a_fixed_cost_per_opcode() {
        let per_step = |name: &str| {
            let mut g = game(1);
            let mut s = scripts(&[name]);
            let t = trace(&mut g, &mut s, 4);
            let fuel = t[0].1;
            assert!(t.iter().all(|(_, f)| *f == fuel), "{name}: {t:?}");
            fuel
        };
        let (ten, twenty, thirty) = (
            per_step("loop-10"),
            per_step("loop-20"),
            per_step("loop-30"),
        );
        assert!(twenty > ten);
        assert_eq!(
            thirty - twenty,
            twenty - ten,
            "ten more iterations cost the same each time"
        );
    }

    #[test]
    fn the_fuel_budget_is_the_one_in_budgets_toml() {
        let budgets = std::fs::read_to_string(root().join("budgets.toml")).unwrap();
        let mut section = String::new();
        let mut found = None;
        for line in budgets.lines() {
            let line = line.split('#').next().unwrap_or("").trim();
            if line.starts_with('[') {
                section = line.to_owned();
            } else if let Some(v) = line.strip_prefix("module_step")
                && section == "[fuel]"
            {
                found = v.trim().trim_start_matches('=').trim().parse::<u32>().ok();
            }
        }
        assert_eq!(Some(FUEL_PER_STEP), found);
    }

    #[test]
    fn arithmetic_is_totalised() {
        let hash_after = |name: &str| {
            let mut g = game(1);
            let mut s = scripts(&[name]);
            trace(&mut g, &mut s, 3).last().unwrap().0
        };
        assert_eq!(
            hash_after("divide-by-zero"),
            hash_after("zero"),
            "x / 0 = 0"
        );
        assert_eq!(
            hash_after("huge"),
            hash_after("ceiling"),
            "results clamp to 1e9"
        );
        assert_eq!(
            hash_after("huge-negative"),
            hash_after("floor"),
            "and to -1e9"
        );
        assert_eq!(
            hash_after("negative-zero"),
            hash_after("zero"),
            "-0 becomes +0"
        );
        assert_ne!(hash_after("one"), hash_after("zero"));
    }

    /// The stack values one argument or result of a kind takes (packages/mechanics api.ts).
    fn width(kind: &str) -> u8 {
        match kind {
            "void" => 0,
            "vec" => 3,
            "vars" => 4,
            "payload" => 5,
            _ => 1,
        }
    }

    /// build-plan.md 3.5: a call that sets `time` from 1000 to at or below zero raises
    /// `stat-zero` as `change-stat` does, so the skeleton's rule loses and ends the round.
    fn zero_ends(value: f64) -> (Stop, Status) {
        if value <= 0.0 {
            (Stop::Ended, Status::Lost)
        } else {
            (Stop::Completed, Status::Playing)
        }
    }

    #[test]
    fn compiled_code_computes_what_the_subset_says() {
        let mut wrong = String::new();
        for (name, _, expected) in PROBES {
            let m = module(&format!("probe/{name}"));
            let bound = script::BoundNeeds { indices: vec![0] };
            let mut s = Scripts::load(&[m], &[bound]).unwrap();
            let json = std::fs::read_to_string(root().join("harness/corpus/recipes/skeleton.json"))
                .unwrap()
                .replace("\"perSecond\": -60", "\"perSecond\": 0")
                .replace("\"min\": 0", "\"min\": -1000000000");
            let recipe = schema::Recipe::from_json(&json).unwrap();
            let mut g = Game::load(&schema::to_binary(&recipe).unwrap(), 1).unwrap();
            g.seat_event(0, sim::JOIN, 0).unwrap();
            let run = g.step_with(1, &mut s);
            assert_eq!(
                (run.stop, g.status()),
                zero_ends(expected),
                "{name}: {:?}",
                g.fault()
            );
            let got = g.stat_value(0, 0).unwrap();
            if (got - expected).abs() > 1e-9 {
                writeln!(wrong, "{name}: {got}, not {expected}").unwrap();
            }
        }
        assert!(wrong.is_empty(), "{wrong}");
    }

    #[test]
    fn a_kernel_read_the_header_does_not_declare_is_refused() {
        let mut wrong = String::new();
        for (name, _, _, accepted) in READS {
            let got = compiled().get(&format!("reads/{name}")).unwrap().is_some();
            if got != accepted {
                writeln!(wrong, "{name}: compiled is {got}, should be {accepted}").unwrap();
            }
        }
        assert!(bytes("ice-slide").len() > 4);
        if compiled().get("reads/ice-slide-bare").unwrap().is_some() {
            writeln!(wrong, "the ice slide with reads: [] compiled").unwrap();
        }
        assert!(wrong.is_empty(), "{wrong}");
    }

    #[test]
    fn an_action_compares_with_a_pad_action_name() {
        let m = module("action-names");
        assert_eq!(m.api_major, 1);
    }

    #[test]
    fn a_local_function_takes_and_returns_the_apis_entity_and_vec3() {
        let m = module("api-types");
        let bound = script::BoundNeeds { indices: vec![0] };
        let mut s = Scripts::load(&[m], &[bound]).unwrap();
        let mut g = game(1);
        g.seat_event(0, sim::JOIN, 0).unwrap();
        let run = g.step_with(1, &mut s);
        assert_eq!(run.stop, Stop::Completed, "{:?}", g.fault());
        assert_eq!(g.stat_value(0, 0), Some(1123.0));
    }

    #[test]
    fn and_and_or_on_numbers_keep_the_deciding_value_or_are_refused() {
        let mut wrong = String::new();
        for (name, _, expected) in LOGIC {
            let Some(bytes) = compiled().get(&format!("logic/{name}")).unwrap() else {
                continue;
            };
            let m = verify(bytes, 1).unwrap_or_else(|e| panic!("{name}: {e:?}"));
            let bound = script::BoundNeeds { indices: vec![0] };
            let mut s = Scripts::load(&[m], &[bound]).unwrap();
            let mut g = game(1);
            g.seat_event(0, sim::JOIN, 0).unwrap();
            let run = g.step_with(1, &mut s);
            assert_eq!(
                (run.stop, g.status()),
                zero_ends(expected),
                "{name}: {:?}",
                g.fault()
            );
            let got = g.stat_value(0, 0).unwrap();
            if (got - expected).abs() > 1e-9 {
                writeln!(wrong, "{name}: {got}, not {expected}").unwrap();
            }
        }
        assert!(wrong.is_empty(), "{wrong}");
    }

    /// How many values the verifier lets code pop after a call: the call's results.
    fn returns(id: u16, args: u8) -> Option<u8> {
        (0..=5).find(|&pops| {
            let mut code = vec![script::Op::Push(0); usize::from(args)];
            code.push(script::Op::Call(id));
            code.extend(vec![script::Op::Pop; usize::from(pops)]);
            code.extend([script::Op::Push(0), script::Op::Return]);
            let m = Module {
                api_major: 1,
                locals: 0,
                needs: vec![],
                code,
            };
            let fits = verify(&encode(&m), 1).is_ok();
            let mut more = m.clone();
            more.code.insert(more.code.len() - 2, script::Op::Pop);
            fits && verify(&encode(&more), 1).is_err()
        })
    }

    #[test]
    fn the_compilers_call_table_agrees_with_the_api_registry() {
        let api = std::fs::canonicalize(root().join("packages/mechanics/src/api.ts")).unwrap();
        let script = format!(
            r#"const {{ CALLS, API_MAJOR }} = await import("file://{}");
    process.stdout.write(`major ${{API_MAJOR}}\n`);
    for (const [name, c] of Object.entries(CALLS)) {{
        process.stdout.write(`${{name}} ${{c.id}} ${{c.ret}} ${{c.args.join(",")}}\n`);
    }}"#,
            api.display()
        );
        let out = Command::new("node")
            .args(["--input-type=module", "-e", &script])
            .current_dir(root())
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        let text = String::from_utf8(out.stdout).unwrap();
        let mut lines = text.lines();
        let registry = api_registry();
        assert_eq!(
            lines.next(),
            Some(format!("major {}", registry.major).as_str())
        );
        let mut seen = 0;
        let mut wrong = String::new();
        for line in lines {
            let parts: Vec<&str> = line.split(' ').collect();
            let [name, id, ret, args] = parts[..] else {
                panic!("{line}");
            };
            seen += 1;
            let Some(entry) = registry.get(id.parse().unwrap()) else {
                writeln!(wrong, "{name}: id {id} isn't in the registry").unwrap();
                continue;
            };
            let taken: u8 = args.split(',').filter(|a| !a.is_empty()).map(width).sum();
            if entry.name != name || entry.args != taken {
                writeln!(
                    wrong,
                    "{name} {id}: the compiler passes {taken}, the registry names {} with {}",
                    entry.name, entry.args
                )
                .unwrap();
            }
            if returns(entry.id, entry.args) != Some(width(ret)) {
                writeln!(
                    wrong,
                    "{name} {id}: the compiler takes back {}, the verifier {:?}",
                    width(ret),
                    returns(entry.id, entry.args)
                )
                .unwrap();
            }
        }
        assert!(wrong.is_empty(), "{wrong}");
        assert!(seen > 50, "only {seen} calls");
    }

    #[test]
    fn the_api_registry_holds_the_block_needs_slice() {
        let registry = api_registry();
        assert_eq!(registry.major, 1);
        let names: Vec<&str> = registry.entries.iter().map(|e| e.name).collect();
        let mut missing = String::new();
        for name in [
            "stat.get",
            "stat.change",
            "stat.set",
            "stat.move",
            "slot.items",
            "slot.count",
            "slot.has",
            "slot.put",
            "slot.take",
            "slot.consume",
            "machine.is",
            "machine.timeIn",
            "machine.set",
            "emit",
            "thing.all",
            "thing.count",
            "spawn",
            "remove",
            "select",
            "tag.indexIn",
            "anchor.points",
            "say",
            "pos",
            "steer.towards",
            "steer.away",
            "steer.hold",
            "steer.none",
            "move.impulse",
            "move.channel",
            "move.override",
            "move.towards",
            "move.teleport",
            "move.tween",
            "move.moveCells",
        ] {
            if !names.contains(&name) {
                write!(missing, " {name}").unwrap();
            }
        }
        assert!(missing.is_empty(), "missing from the registry:{missing}");
        let mut ids: Vec<u16> = registry.entries.iter().map(|e| e.id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), registry.entries.len(), "ids are unique");
        let mut unique = names.clone();
        unique.sort_unstable();
        unique.dedup();
        assert_eq!(unique.len(), names.len(), "names are unique");
        for e in registry.entries {
            assert!(e.cost > 0, "{} has a cost", e.name);
            assert_eq!(registry.get(e.id), Some(e));
        }
    }
}
