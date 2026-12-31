//! The module surface from inside `sim` (build-plan.md 3.5, C1, C2 and C4, ADR 005 section 5,
//! modules-and-blocks.md 4): hooks written here call every `Surface` method at the step's fixed
//! points of a real `Game`, and the tests read back what the game did. Module blocks, stream
//! counters and glides are game state, so they are hashed and survive a snapshot and restore;
//! movement goes through commands and steering; `ctx.math` is libm's sine and cosine.

#[cfg(test)]
mod modules {
    use schema::EventKind;
    use sim::{
        CHARACTER_LAYOUT, Fault, FaultKind, GAME_OWNER, Game, JOIN, Kick, NoModules, Steer,
        StepCtx, StepHooks, Stop, Surface, Vec3,
    };
    use std::f64::consts::{FRAC_1_SQRT_2, FRAC_PI_2, FRAC_PI_4, PI};
    use std::path::Path;

    /// The skeleton game with its clock stopped, seat 0 joined, and with `crate_too` a second,
    /// unowned body standing on the hero.
    fn game(seed: u64, crate_too: bool) -> Game {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../harness/corpus/recipes/skeleton.json");
        let mut json = std::fs::read_to_string(path)
            .unwrap()
            .replace("\"perSecond\": -60", "\"perSecond\": 0");
        if crate_too {
            let hero = "\"look\": { \"shape\": \"box\" }\n        }\n    ],";
            assert!(json.contains(hero));
            json = json.replace(
                hero,
                "\"look\": { \"shape\": \"box\" }\n        },\n        {
            \"id\": \"crate\",
            \"rank\": \"a1\",
            \"count\": \"one\",
            \"start\": { \"anchor\": \"seat-starts\" },
            \"tags\": [\"crate\"],
            \"body\": { \"mode\": \"free2d\", \"r\": 0.5, \"speed\": 4 },
            \"look\": { \"shape\": \"box\" }
        }
    ],",
            );
        }
        let recipe = schema::Recipe::from_json(&json).unwrap();
        let mut g = Game::load(&schema::to_binary(&recipe).unwrap(), seed).unwrap();
        g.seat_event(0, JOIN, 0).unwrap();
        g
    }

    /// Seat 0's pad from the next step on: the first stick and the buttons.
    fn pad(g: &mut Game, x: i8, y: i8, buttons: u16) {
        let p = &mut g.pads_mut()[..16];
        p.fill(0);
        p[0] = CHARACTER_LAYOUT;
        p[2..4].copy_from_slice(&buttons.to_le_bytes());
        p[4] = x.to_le_bytes()[0];
        p[5] = y.to_le_bytes()[0];
    }

    /// Where a fixed point sits in the step.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    enum At {
        Input,
        Step,
        Steer(u32),
        Contact(u32, u32),
        Pass,
    }

    /// Hooks that run `body` at every fixed point with the surface, and fault if the step ever
    /// calls a hook without it.
    struct With<F> {
        body: F,
        seen: Vec<(u32, At)>,
    }

    impl<F> std::fmt::Debug for With<F> {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.debug_struct("With")
                .field("seen", &self.seen)
                .finish_non_exhaustive()
        }
    }

    impl<F: FnMut(At, StepCtx, &mut Surface<'_>) -> u32> With<F> {
        fn new(body: F) -> With<F> {
            With {
                body,
                seen: Vec::new(),
            }
        }

        fn run(&mut self, at: At, ctx: StepCtx, s: &mut Surface<'_>) -> u32 {
            assert_eq!(
                s.step(),
                ctx.step,
                "the surface and the hook agree on the step"
            );
            self.seen.push((ctx.step, at));
            (self.body)(at, ctx, s)
        }
    }

    const WITHOUT: Fault = Fault {
        kind: FaultKind::Internal,
        a: 0xDEAD,
        b: 0,
    };

    impl<F: FnMut(At, StepCtx, &mut Surface<'_>) -> u32> StepHooks for With<F> {
        fn on_input(&mut self, _: StepCtx) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_step(&mut self, _: StepCtx) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_steer(&mut self, _: StepCtx, _: u32) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_contact(&mut self, _: StepCtx, _: u32, _: u32) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn module_pass(&mut self, _: StepCtx) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_input_in(&mut self, ctx: StepCtx, s: &mut Surface<'_>) -> Result<u32, Fault> {
            Ok(self.run(At::Input, ctx, s))
        }
        fn on_step_in(&mut self, ctx: StepCtx, s: &mut Surface<'_>) -> Result<u32, Fault> {
            Ok(self.run(At::Step, ctx, s))
        }
        fn on_steer_in(
            &mut self,
            ctx: StepCtx,
            s: &mut Surface<'_>,
            key: u32,
        ) -> Result<u32, Fault> {
            Ok(self.run(At::Steer(key), ctx, s))
        }
        fn on_contact_in(
            &mut self,
            ctx: StepCtx,
            s: &mut Surface<'_>,
            a: u32,
            b: u32,
        ) -> Result<u32, Fault> {
            Ok(self.run(At::Contact(a, b), ctx, s))
        }
        fn module_pass_in(&mut self, ctx: StepCtx, s: &mut Surface<'_>) -> Result<u32, Fault> {
            Ok(self.run(At::Pass, ctx, s))
        }
    }

    /// Hooks that implement only the plain methods, which the `_in` methods forward to.
    #[derive(Debug, Default)]
    struct Plain {
        calls: Vec<At>,
    }

    impl StepHooks for Plain {
        fn on_input(&mut self, _: StepCtx) -> Result<u32, Fault> {
            self.calls.push(At::Input);
            Ok(1)
        }
        fn on_step(&mut self, _: StepCtx) -> Result<u32, Fault> {
            self.calls.push(At::Step);
            Ok(2)
        }
        fn on_steer(&mut self, _: StepCtx, key: u32) -> Result<u32, Fault> {
            self.calls.push(At::Steer(key));
            Ok(4)
        }
        fn on_contact(&mut self, _: StepCtx, a: u32, b: u32) -> Result<u32, Fault> {
            self.calls.push(At::Contact(a, b));
            Ok(8)
        }
        fn module_pass(&mut self, _: StepCtx) -> Result<u32, Fault> {
            self.calls.push(At::Pass);
            Ok(16)
        }
    }

    fn step(g: &mut Game, hooks: &mut impl StepHooks) {
        let out = g.step_with(1, hooks);
        assert_eq!(out.stop, Stop::Completed, "{:?}", g.fault());
        assert_eq!(out.steps_run, 1);
    }

    fn keys(g: &mut Game) -> Vec<u32> {
        let mut found = Vec::new();
        let mut h = With::new(|at, _, s| {
            if at == At::Input {
                found = s.live();
            }
            0
        });
        let mut copy = g.clone();
        step(&mut copy, &mut h);
        drop(h);
        found
    }

    /// Runs `body` at one fixed point of the next step of a copy of `g`, and returns the copy.
    fn once(g: &Game, where_: At, mut body: impl FnMut(StepCtx, &mut Surface<'_>)) -> Game {
        let mut copy = g.clone();
        let mut h = With::new(|at, ctx, s| {
            if at == where_ {
                body(ctx, s);
            }
            0
        });
        step(&mut copy, &mut h);
        copy
    }

    #[test]
    fn calls_each_hook_with_the_surface_at_its_fixed_point_in_order() {
        let mut g = game(1, true);
        let k = keys(&mut g);
        assert_eq!(k.len(), 2);
        let mut h = With::new(|_, _, _| 0);
        step(&mut g, &mut h);
        step(&mut g, &mut h);
        let expect = |n: u32| {
            [
                (n, At::Input),
                (n, At::Step),
                (n, At::Steer(k[0])),
                (n, At::Steer(k[1])),
                (n, At::Contact(k[0], k[1])),
                (n, At::Pass),
            ]
        };
        assert_eq!(h.seen, [expect(0), expect(1)].concat());
    }

    #[test]
    fn sums_the_fuel_every_surface_hook_returns() {
        let mut g = game(1, true);
        let mut h = With::new(|at, _, _| match at {
            At::Input => 1,
            At::Step => 10,
            At::Steer(_) => 100,
            At::Contact(..) => 1000,
            At::Pass => 10_000,
        });
        step(&mut g, &mut h);
        assert_eq!(g.fuel(), 1 + 10 + 200 + 1000 + 10_000);
        step(&mut g, &mut h);
        assert_eq!(g.fuel(), 2 * 11_211);
    }

    #[test]
    fn forwards_each_surface_hook_to_its_plain_method_by_default() {
        let mut g = game(1, true);
        let k = keys(&mut g);
        let mut h = Plain::default();
        step(&mut g, &mut h);
        assert_eq!(
            h.calls,
            [
                At::Input,
                At::Step,
                At::Steer(k[0]),
                At::Steer(k[1]),
                At::Contact(k[0], k[1]),
                At::Pass
            ]
        );
        assert_eq!(g.fuel(), 1 + 2 + 8 + 8 + 16);
    }

    #[test]
    fn a_fault_from_a_surface_hook_stops_the_step() {
        for stop_at in [At::Input, At::Step, At::Pass] {
            let mut g = game(1, false);
            let mut h = With::new(|_, _, _| 0);
            step(&mut g, &mut h);
            let mut faulty = Faulty { at: stop_at };
            let out = g.step_with(3, &mut faulty);
            assert_eq!((out.steps_run, out.stop), (0, Stop::Fault), "{stop_at:?}");
            assert_eq!(g.fault(), Some(Fault::new(FaultKind::ModuleFuel, 7, 9)));
            assert_eq!(g.current_step(), 1, "{stop_at:?}");
        }
    }

    #[derive(Debug)]
    struct Faulty {
        at: At,
    }

    impl Faulty {
        fn check(&self, at: At) -> Result<u32, Fault> {
            if at == self.at {
                Err(Fault::new(FaultKind::ModuleFuel, 7, 9))
            } else {
                Ok(0)
            }
        }
    }

    impl StepHooks for Faulty {
        fn on_input(&mut self, _: StepCtx) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_step(&mut self, _: StepCtx) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_steer(&mut self, _: StepCtx, _: u32) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_contact(&mut self, _: StepCtx, _: u32, _: u32) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn module_pass(&mut self, _: StepCtx) -> Result<u32, Fault> {
            Err(WITHOUT)
        }
        fn on_input_in(&mut self, _: StepCtx, _: &mut Surface<'_>) -> Result<u32, Fault> {
            self.check(At::Input)
        }
        fn on_step_in(&mut self, _: StepCtx, _: &mut Surface<'_>) -> Result<u32, Fault> {
            self.check(At::Step)
        }
        fn on_steer_in(&mut self, _: StepCtx, _: &mut Surface<'_>, _: u32) -> Result<u32, Fault> {
            Ok(0)
        }
        fn on_contact_in(
            &mut self,
            _: StepCtx,
            _: &mut Surface<'_>,
            _: u32,
            _: u32,
        ) -> Result<u32, Fault> {
            Ok(0)
        }
        fn module_pass_in(&mut self, _: StepCtx, _: &mut Surface<'_>) -> Result<u32, Fault> {
            self.check(At::Pass)
        }
    }

    #[test]
    fn reads_the_step_the_step_length_and_the_live_instances() {
        let mut g = game(1, true);
        let mut out: Vec<(u32, f64, Vec<u32>, u8)> = Vec::new();
        let mut h = With::new(|at, _, s| {
            if at == At::Step {
                out.push((s.step(), s.dt(), s.live(), s.seats()));
            }
            0
        });
        for _ in 0..3 {
            step(&mut g, &mut h);
        }
        let got = out;
        assert_eq!(got.len(), 3);
        for (n, (at, dt, live, seats)) in got.iter().enumerate() {
            assert_eq!(*at, u32::try_from(n).unwrap());
            assert_eq!(*dt, 1.0 / f64::from(schema::STEPS_PER_SECOND));
            assert_eq!(live.len(), 2);
            assert!(live.windows(2).all(|w| w[0] < w[1]), "spawn key order");
            assert_eq!(*seats, 1);
        }
    }

    #[test]
    fn reads_existence_position_and_the_owning_seat() {
        let g = game(1, true);
        let mut out: Vec<String> = Vec::new();
        once(&g, At::Step, |_, s| {
            let live = s.live();
            let (hero, crate_) = (live[0], live[1]);
            let missing = live.iter().max().unwrap() + 1;
            out.push(format!(
                "{} {} {} {:?} {:?} {:?} {:?} {:?} {:?}",
                s.exists(hero),
                s.exists(crate_),
                s.exists(missing),
                s.pos(hero),
                s.pos(missing),
                s.owner(hero),
                s.owner(crate_),
                s.owner(missing),
                s.owner(GAME_OWNER),
            ));
        });
        let start = Vec3::ZERO;
        assert_eq!(
            out[0],
            format!(
                "true true false {:?} None Some(0) None None None",
                Some(start)
            )
        );
    }

    #[test]
    fn held_reads_each_declared_action_from_the_latched_pad() {
        let cases: [(i8, i8, u16, [bool; 6]); 7] = [
            (0, 0, 0, [false; 6]),
            (-100, 0, 0, [true, false, false, false, false, false]),
            (100, 0, 0, [false, true, false, false, false, false]),
            (0, 100, 0, [false, false, true, false, false, false]),
            (0, -100, 0, [false, false, false, true, false, false]),
            (0, 0, 1, [false, false, false, false, true, false]),
            (0, 0, 2, [false, false, false, false, false, true]),
        ];
        for (x, y, buttons, want) in cases {
            let mut g = game(1, false);
            pad(&mut g, x, y, buttons);
            let mut out: Vec<Vec<bool>> = Vec::new();
            once(&g, At::Input, |_, s| {
                let mut row: Vec<bool> = (1..=6).map(|a| s.held(0, a)).collect();
                row.extend([s.held(0, 0), s.held(0, 7), s.held(1, 1), s.held(9, 5)]);
                out.push(row);
            });
            let mut expect = want.to_vec();
            expect.extend([false; 4]);
            assert_eq!(out[0], expect, "pad {x} {y} {buttons}");
        }
        let mut both = game(1, false);
        pad(&mut both, -100, 100, 3);
        let mut out: Vec<Vec<bool>> = Vec::new();
        once(&both, At::Input, |_, s| {
            out.push((1..=6).map(|a| s.held(0, a)).collect());
        });
        assert_eq!(out[0], [true, false, true, false, true, true]);
    }

    #[test]
    fn held_is_false_for_a_seat_that_has_not_joined() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../harness/corpus/recipes/skeleton.json");
        let json = std::fs::read_to_string(path).unwrap();
        let recipe = schema::Recipe::from_json(&json).unwrap();
        let mut g = Game::load(&schema::to_binary(&recipe).unwrap(), 1).unwrap();
        pad(&mut g, -100, 0, 3);
        let mut out: Vec<Vec<bool>> = Vec::new();
        once(&g, At::Input, |_, s| {
            out.push((1..=6).map(|a| s.held(0, a)).collect());
        });
        assert_eq!(out[0], [false; 6]);
    }

    #[test]
    fn contacts_lists_the_bodies_touching_one_in_key_order() {
        let g = game(1, true);
        let mut out: Vec<Vec<Vec<u32>>> = Vec::new();
        let moved = once(&g, At::Step, |_, s| {
            let live = s.live();
            out.push(vec![
                s.contacts(live[0]),
                s.contacts(live[1]),
                s.contacts(live[1] + 1),
            ]);
            s.kick(live[1], Kick::Teleport(Vec3::new(5.0, 0.0, 0.0)));
        });
        let live = keys(&mut g.clone());
        assert_eq!(out[0], [vec![live[1]], vec![live[0]], Vec::<u32>::new()]);
        let mut apart: Vec<Vec<Vec<u32>>> = Vec::new();
        once(&moved, At::Step, |_, s| {
            let live = s.live();
            apart.push(vec![s.contacts(live[0]), s.contacts(live[1])]);
        });
        assert_eq!(apart[0], [Vec::<u32>::new(), Vec::new()]);
    }

    #[test]
    fn open_is_false_in_a_cell_a_body_stands_in_and_past_64_cells() {
        let g = game(1, false);
        let mut out: Vec<Vec<bool>> = Vec::new();
        once(&g, At::Step, |_, s| {
            out.push(vec![
                s.open(0, 0),
                s.open(1, 0),
                s.open(-1, 0),
                s.open(0, 1),
                s.open(0, -1),
                s.open(64, 64),
                s.open(-64, -64),
                s.open(65, 0),
                s.open(-65, 0),
                s.open(0, 65),
                s.open(0, -65),
            ]);
        });
        assert_eq!(
            out[0],
            [
                false, true, true, true, true, true, true, false, false, false, false
            ]
        );
    }

    #[test]
    fn a_cell_holds_the_points_from_its_lower_edge_up_to_but_not_its_upper_edge() {
        let g = game(1, false);
        let placed = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.kick(hero, Kick::Teleport(Vec3::new(0.5, -0.5, 0.0)));
        });
        let mut out: Vec<Vec<bool>> = Vec::new();
        once(&placed, At::Step, |_, s| {
            let hero = s.live()[0];
            assert_eq!(s.pos(hero), Some(Vec3::new(0.5, -0.5, 0.0)));
            out.push(vec![
                s.open(1, 0),
                s.open(0, 0),
                s.open(1, -1),
                s.open(0, -1),
            ]);
        });
        assert_eq!(out[0], [false, true, true, true]);
    }

    #[test]
    fn a_block_reads_back_what_was_stored_for_its_module_and_owner() {
        let g = game(1, true);
        let stored = once(&g, At::Step, |_, s| {
            let live = s.live();
            assert_eq!(s.block(1, live[0], 3), [0, 0, 0], "a block starts at zeros");
            s.set_block(1, live[0], &[1, 2, 3]);
            s.set_block(1, GAME_OWNER, &[7]);
            s.set_block(2, live[0], &[9, 9]);
            assert_eq!(
                s.block(1, live[0], 3),
                [1, 2, 3],
                "visible to the next read"
            );
            s.set_block(1, live[0], &[4, 5, 6]);
        });
        let mut out: Vec<Vec<Vec<u32>>> = Vec::new();
        once(&stored, At::Pass, |_, s| {
            let live = s.live();
            let missing = live[1] + 1;
            out.push(vec![
                s.block(1, live[0], 3),
                s.block(1, GAME_OWNER, 1),
                s.block(2, live[0], 2),
                s.block(1, live[1], 3),
                s.block(3, live[0], 3),
                s.block(1, live[0], 2),
                s.block(1, missing, 2),
            ]);
        });
        assert_eq!(
            out[0],
            [
                vec![4, 5, 6],
                vec![7],
                vec![9, 9],
                vec![0, 0, 0],
                vec![0, 0, 0],
                vec![0, 0],
                vec![0, 0]
            ]
        );
    }

    #[test]
    fn module_state_is_in_the_state_hash_and_untouched_state_adds_nothing() {
        let g = game(1, true);
        let mut plain = g.clone();
        step(&mut plain, &mut NoModules);
        let read_only = once(&g, At::Step, |_, s| {
            let live = s.live();
            let _ = (s.block(1, live[0], 4), s.pos(live[0]), s.contacts(live[0]));
            let _ = (s.open(0, 0), s.held(0, 1), s.busy(live[0]), s.stat(0, 0));
        });
        assert_eq!(read_only.hash64(), plain.hash64());
        assert_eq!(read_only.state(), plain.state());
        let block = once(&g, At::Step, |_, s| s.set_block(1, GAME_OWNER, &[1]));
        let draw = once(&g, At::Step, |_, s| {
            s.draw(1, 1);
        });
        let glide = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.glide(hero, Vec3::new(4.0, 0.0, 0.0), 4);
        });
        let other_word = once(&g, At::Step, |_, s| s.set_block(1, GAME_OWNER, &[2]));
        let other_module = once(&g, At::Step, |_, s| s.set_block(2, GAME_OWNER, &[1]));
        let hashes = [
            plain.hash64(),
            block.hash64(),
            draw.hash64(),
            glide.hash64(),
            other_word.hash64(),
            other_module.hash64(),
        ];
        for (i, a) in hashes.iter().enumerate() {
            for b in &hashes[i + 1..] {
                assert_ne!(a, b, "{hashes:?}");
            }
        }
    }

    #[test]
    fn a_block_for_an_owner_that_is_not_live_is_dropped() {
        let g = game(1, false);
        let mut plain = g.clone();
        step(&mut plain, &mut NoModules);
        let dropped = once(&g, At::Step, |_, s| {
            let missing = s.live()[0] + 5;
            s.set_block(1, missing, &[1, 2]);
            assert_eq!(s.block(1, missing, 2), [0, 0]);
        });
        assert_eq!(dropped.hash64(), plain.hash64());
    }

    #[test]
    fn blocks_hash_the_same_whatever_order_they_were_stored_in() {
        let g = game(1, true);
        let forward = once(&g, At::Step, |_, s| {
            let live = s.live();
            s.set_block(1, live[0], &[1]);
            s.set_block(1, live[1], &[2]);
            s.set_block(2, GAME_OWNER, &[3]);
            s.set_block(0, live[1], &[4]);
        });
        let backward = once(&g, At::Step, |_, s| {
            let live = s.live();
            s.set_block(0, live[1], &[4]);
            s.set_block(2, GAME_OWNER, &[3]);
            s.set_block(1, live[1], &[2]);
            s.set_block(1, live[0], &[1]);
        });
        assert_eq!(forward.hash64(), backward.hash64());
        assert_eq!(forward.state(), backward.state());
    }

    /// The draws a hook makes in one step, in order, for `(module, stream)` pairs.
    fn draws(g: &Game, pairs: &'static [(u16, u32)]) -> (Game, Vec<Option<u64>>) {
        let mut out: Vec<Option<u64>> = Vec::new();
        let after = once(g, At::Step, |_, s| {
            for (m, st) in pairs {
                out.push(s.draw(*m, *st));
            }
        });
        let got = out.clone();
        (after, got)
    }

    #[test]
    fn draws_are_keyed_by_seed_module_and_stream_and_repeat_on_a_rerun() {
        const PAIRS: &[(u16, u32)] = &[(1, 1), (1, 1), (1, 2), (2, 1), (1, 1)];
        let (_, a) = draws(&game(5, false), PAIRS);
        let (_, again) = draws(&game(5, false), PAIRS);
        let (_, other_seed) = draws(&game(6, false), PAIRS);
        assert_eq!(a, again);
        assert!(a.iter().all(Option::is_some));
        let a: Vec<u64> = a.into_iter().flatten().collect();
        let mut distinct = a.clone();
        distinct.sort_unstable();
        distinct.dedup();
        assert_eq!(distinct.len(), a.len(), "every draw differs: {a:?}");
        let other: Vec<u64> = other_seed.into_iter().flatten().collect();
        assert!(a.iter().zip(&other).all(|(x, y)| x != y));
        let (_, alone) = draws(&game(5, false), &[(1, 2)]);
        assert_eq!(
            alone,
            [Some(a[2])],
            "a stream's draws don't depend on another's"
        );
    }

    #[test]
    fn a_stream_continues_after_a_snapshot_and_restore() {
        const PAIRS: &[(u16, u32)] = &[(3, 7), (3, 7)];
        let (after, first) = draws(&game(9, false), PAIRS);
        let (_, straight) = draws(&after, PAIRS);
        let mut fresh = game(9, false);
        fresh.restore(&after.snapshot()).unwrap();
        assert_eq!(fresh.hash64(), after.hash64());
        let (_, restored) = draws(&fresh, PAIRS);
        assert_eq!(restored, straight);
        assert_ne!(first, straight, "the counter moved on");
        let (_, without) = draws(&game(9, false), PAIRS);
        assert_eq!(
            without, first,
            "a restore into a game that never drew starts over"
        );
    }

    #[test]
    fn a_teleport_applies_at_the_start_of_movement() {
        let g = game(1, false);
        let mut walk = g.clone();
        pad(&mut walk, 127, 0, 0);
        let mut plain = walk.clone();
        step(&mut plain, &mut NoModules);
        let walked = hero_x(&plain);
        assert!(walked > 0.0, "the stick moves the hero");
        let jumped = once(&walk, At::Step, |_, s| {
            let hero = s.live()[0];
            s.kick(hero, Kick::Teleport(Vec3::new(3.0, -2.0, 0.0)));
        });
        let near = |a: f64, b: f64| (a - b).abs() < 1e-5;
        assert!(
            near(hero_x(&jumped), 3.0 + walked),
            "a command applies at the start of Movement, so this step's walk starts from the \
             point: {}",
            hero_x(&jumped)
        );
        let moved = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.kick(hero, Kick::Teleport(Vec3::new(3.0, -2.0, 0.0)));
            assert_eq!(s.pos(hero), Some(Vec3::ZERO), "a command acts in Movement");
            s.kick(hero + 9, Kick::Teleport(Vec3::new(1.0, 1.0, 0.0)));
        });
        let mut after: Vec<Option<Vec3>> = Vec::new();
        let next = once(&moved, At::Step, |_, s| {
            let hero = s.live()[0];
            after.push(s.pos(hero));
        });
        assert_eq!(after[0], Some(Vec3::new(3.0, -2.0, 0.0)));
        assert_eq!(next.hash64(), {
            let mut plain = moved.clone();
            step(&mut plain, &mut NoModules);
            plain.hash64()
        });
    }

    fn hero_x(g: &Game) -> f64 {
        let mut out: Vec<f64> = Vec::new();
        once(g, At::Input, |_, s| {
            let hero = s.live()[0];
            out.push(s.pos(hero).unwrap().x);
        });
        out[0]
    }

    #[test]
    fn an_impulse_adds_to_this_steps_movement_and_an_override_replaces_it() {
        let mut g = game(1, false);
        pad(&mut g, 127, 0, 0);
        let mut walk = g.clone();
        step(&mut walk, &mut NoModules);
        let walked = hero_x(&walk);
        assert!(walked > 0.0, "the stick moves the hero");
        let per_second = f64::from(schema::STEPS_PER_SECOND);
        let v = Vec3::new(3.0 * per_second, 0.0, 0.0);
        let impulse = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.kick(hero, Kick::Impulse(v));
        });
        let over = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.kick(hero, Kick::Override(v));
        });
        let near = |a: f64, b: f64| (a - b).abs() < 1e-5;
        assert!(near(hero_x(&impulse), walked + 3.0), "{}", hero_x(&impulse));
        assert!(near(hero_x(&over), 3.0), "{}", hero_x(&over));
    }

    #[test]
    fn a_glide_moves_the_body_by_its_total_over_its_steps() {
        let g = game(1, false);
        let mut out: Vec<(f64, bool)> = Vec::new();
        let mut h = With::new(|at, ctx, s| {
            if at == At::Step {
                let hero = s.live()[0];
                if ctx.step == 0 {
                    assert!(!s.busy(hero));
                    s.glide(hero, Vec3::new(3.0, 1.5, 0.0), 3);
                    assert!(s.busy(hero), "busy as soon as the glide starts");
                    assert_eq!(s.pos(hero), Some(Vec3::ZERO));
                }
                out.push((s.pos(hero).unwrap().x, s.busy(hero)));
            }
            0
        });
        let mut g = g.clone();
        for _ in 0..5 {
            step(&mut g, &mut h);
        }
        drop(h);
        assert_eq!(
            out,
            [
                (0.0, true),
                (1.0, true),
                (2.0, true),
                (3.0, false),
                (3.0, false)
            ]
        );
        let mut at: Vec<Vec3> = Vec::new();
        once(&g, At::Step, |_, s| {
            at.push(s.pos(s.live()[0]).unwrap());
        });
        assert_eq!(at[0], Vec3::new(3.0, 1.5, 0.0));
    }

    #[test]
    fn a_new_glide_replaces_the_old_one_and_a_glide_of_no_steps_stops_it() {
        let g = game(1, false);
        let started = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.glide(hero, Vec3::new(10.0, 0.0, 0.0), 10);
        });
        assert_eq!(hero_x(&started), 1.0);
        let replaced = once(&started, At::Step, |_, s| {
            let hero = s.live()[0];
            s.glide(hero, Vec3::new(-4.0, 0.0, 0.0), 2);
        });
        assert_eq!(hero_x(&replaced), -1.0);
        let stopped = once(&started, At::Step, |_, s| {
            let hero = s.live()[0];
            s.glide(hero, Vec3::new(5.0, 0.0, 0.0), 0);
            assert!(!s.busy(hero));
        });
        assert_eq!(hero_x(&stopped), 1.0);
        let mut later = stopped.clone();
        step(&mut later, &mut NoModules);
        assert_eq!(hero_x(&later), 1.0);
        let missing = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.glide(hero + 3, Vec3::new(5.0, 0.0, 0.0), 2);
            assert!(!s.busy(hero + 3));
        });
        let mut plain = g.clone();
        step(&mut plain, &mut NoModules);
        assert_eq!(missing.hash64(), plain.hash64());
    }

    #[test]
    fn a_glide_survives_a_snapshot_and_restore() {
        let g = game(1, false);
        let started = once(&g, At::Step, |_, s| {
            let hero = s.live()[0];
            s.glide(hero, Vec3::new(6.0, 0.0, 0.0), 6);
        });
        let mut fresh = game(1, false);
        fresh.restore(&started.snapshot()).unwrap();
        let mut a = started.clone();
        for _ in 0..3 {
            step(&mut a, &mut NoModules);
            step(&mut fresh, &mut NoModules);
            assert_eq!(fresh.hash64(), a.hash64());
        }
        assert_eq!(hero_x(&fresh), 4.0);
    }

    /// The hero's x after one step with the stick held right and `steer` set in `onSteer`.
    fn steered(steer: Option<Steer>) -> f64 {
        let mut g = game(1, false);
        pad(&mut g, 127, 0, 0);
        let after = once(&g, At::Steer(0), |_, s| {
            if let Some(st) = steer {
                let hero = s.live()[0];
                s.steer(hero, st);
            }
        });
        hero_x(&after)
    }

    #[test]
    fn steering_replaces_the_pad_for_one_step() {
        let hero = keys(&mut game(1, false))[0];
        assert_eq!(hero, 0, "steered() hooks onSteer of key 0");
        let pad_only = steered(None);
        assert!(pad_only > 0.0);
        assert_eq!(steered(Some(Steer::None)), pad_only);
        assert_eq!(steered(Some(Steer::Hold)), 0.0);
        let towards_left = steered(Some(Steer::Towards(Vec3::new(-10.0, 0.0, 0.0))));
        assert!(towards_left < 0.0, "{towards_left}");
        let away_right = steered(Some(Steer::Away(Vec3::new(10.0, 0.0, 0.0))));
        assert!(away_right < 0.0, "{away_right}");
        let towards_right = steered(Some(Steer::Towards(Vec3::new(10.0, 0.0, 0.0))));
        assert!(towards_right > 0.0);
        let far = steered(Some(Steer::Towards(Vec3::new(1000.0, 0.0, 0.0))));
        assert_eq!(
            far, towards_right,
            "steering is a direction, not a distance"
        );
        assert_eq!(towards_left, -towards_right);
        assert_eq!(away_right, towards_left);
        assert_eq!(steered(Some(Steer::Towards(Vec3::ZERO))), 0.0);
    }

    #[test]
    fn steering_lasts_one_step() {
        let mut g = game(1, false);
        pad(&mut g, 127, 0, 0);
        let held = once(&g, At::Steer(0), |_, s| s.steer(0, Steer::Hold));
        assert_eq!(hero_x(&held), 0.0);
        let mut next = held.clone();
        step(&mut next, &mut NoModules);
        assert!(hero_x(&next) > 0.0);
    }

    #[test]
    fn reads_and_sets_a_stat_within_its_bounds() {
        let g = game(1, false);
        let mut out: Vec<Vec<Option<f64>>> = Vec::new();
        let set = once(&g, At::Step, |_, s| {
            let mut row = vec![s.stat(0, 0), s.stat(0, GAME_OWNER), s.stat(1, 0)];
            s.set_stat(0, 0, 250.5);
            row.push(s.stat(0, 0));
            s.set_stat(0, GAME_OWNER, -40.0);
            row.push(s.stat(0, 0));
            s.set_stat(0, 0, 0.1);
            row.push(s.stat(0, 0));
            s.set_stat(7, 0, 5.0);
            row.push(s.stat(7, 0));
            row.push(s.stat(0, 0));
            out.push(row);
        });
        let tenth = schema::f32_value(schema::f32_bits(0.1));
        assert_eq!(
            out[0],
            [
                Some(1000.0),
                Some(1000.0),
                None,
                Some(250.5),
                Some(0.0),
                Some(tenth),
                None,
                Some(tenth)
            ]
        );
        assert_eq!(set.stat_value(0, 0), Some(tenth));
    }

    /// Correctly rounded sine and cosine of each input, from a 120-digit evaluation.
    const LIBM: [(f64, f64, f64); 19] = [
        (0.5, 0.479_425_538_604_203, 0.877_582_561_890_372_8),
        (1.0, 0.841_470_984_807_896_5, 0.540_302_305_868_139_8),
        (2.0, 0.909_297_426_825_681_7, -0.416_146_836_547_142_4),
        (3.0, 0.141_120_008_059_867_2, -0.989_992_496_600_445_4),
        (
            FRAC_PI_4,
            f64::from_bits(FRAC_1_SQRT_2.to_bits() - 1),
            FRAC_1_SQRT_2,
        ),
        (FRAC_PI_2, 1.0, 6.123_233_995_736_766e-17),
        (PI, 1.224_646_799_147_353_2e-16, -1.0),
        (-7.25, -0.823_080_879_011_505_5, 0.567_924_173_288_694_8),
        (10.0, -0.544_021_110_889_369_8, -0.839_071_529_076_452_4),
        (100.0, -0.506_365_641_109_758_8, 0.862_318_872_287_683_9),
        (1000.0, 0.826_879_540_532_002_5, 0.562_379_076_290_702_9),
        (
            12_345.678,
            -0.704_081_313_753_381_6,
            0.710_119_358_716_062_8,
        ),
        (
            100_000.0,
            0.035_748_797_972_016_51,
            -0.999_360_807_438_212_4,
        ),
        (
            1_000_000.0,
            -0.349_993_502_171_292_94,
            0.936_752_127_533_144_7,
        ),
        (
            30_000_000.0,
            0.964_130_297_898_583_2,
            -0.265_429_404_313_066_4,
        ),
        (
            100_000_000.1,
            0.890_706_740_190_351_7,
            -0.454_578_379_357_704_73,
        ),
        (
            999_999_999.5,
            0.077_318_179_543_321_51,
            0.997_006_468_941_955_7,
        ),
        (1e9, 0.545_843_449_448_699_6, 0.837_887_181_363_902_4),
        (-1e9, -0.545_843_449_448_699_6, 0.837_887_181_363_902_4),
    ];

    /// How many representable doubles lie between two finite values of the same sign.
    fn ulps(a: f64, b: f64) -> u64 {
        if a.to_bits() == b.to_bits() {
            return 0;
        }
        assert_eq!(a.is_sign_negative(), b.is_sign_negative(), "{a} {b}");
        a.to_bits().abs_diff(b.to_bits())
    }

    #[test]
    fn sine_and_cosine_are_within_one_ulp_of_the_correctly_rounded_value() {
        let mut off = Vec::new();
        for (x, sin, cos) in LIBM {
            let (s, c) = (Surface::sin(x), Surface::cos(x));
            if ulps(s, sin) > 1 {
                off.push(format!("sin({x}) = {s:e}, not {sin:e}"));
            }
            if ulps(c, cos) > 1 {
                off.push(format!("cos({x}) = {c:e}, not {cos:e}"));
            }
        }
        assert!(off.is_empty(), "{off:#?}");
    }

    #[test]
    fn sine_and_cosine_hold_their_identities_across_the_clamped_range() {
        let mut x: f64 = -1e9;
        let mut n = 0;
        while x <= 1e9 {
            let (s, c) = (Surface::sin(x), Surface::cos(x));
            assert!(
                (-1.0..=1.0).contains(&s) && (-1.0..=1.0).contains(&c),
                "{x}"
            );
            assert!((s * s + c * c - 1.0).abs() < 1e-15, "sin² + cos² at {x}");
            let (ns, nc) = (Surface::sin(-x), Surface::cos(-x));
            assert!((ns + s).abs() <= f64::EPSILON * 2.0, "odd at {x}");
            assert!((nc - c).abs() <= f64::EPSILON * 2.0, "even at {x}");
            assert_eq!(Surface::sin(x).to_bits(), s.to_bits(), "repeatable at {x}");
            x += 7_777_777.123_456_7;
            n += 1;
        }
        assert!(n > 200);
        assert_eq!(Surface::sin(0.0).to_bits(), 0);
        assert_eq!(Surface::cos(0.0), 1.0);
        assert_eq!(Surface::sin(1e-300), 1e-300);
    }

    /// One step of random module work, derived from the step number only, so a straight run
    /// and a restored run make the same calls.
    fn churn(at: At, ctx: StepCtx, s: &mut Surface<'_>) -> u32 {
        if at != At::Step {
            return 0;
        }
        let mut r = Lcg(u64::from(ctx.step).wrapping_mul(0x9E37_79B9) ^ 0x51);
        let live = s.live();
        let owners = [live[0], live[1], GAME_OWNER];
        for _ in 0..r.below(4) {
            let module = u16::try_from(r.below(3)).unwrap();
            let owner = owners[usize::try_from(r.below(3)).unwrap()];
            let len = usize::try_from(1 + r.below(3)).unwrap();
            match r.below(4) {
                0 => {
                    let mut words = s.block(module, owner, len);
                    for w in &mut words {
                        *w = w.wrapping_add(u32::try_from(r.below(1000)).unwrap());
                    }
                    s.set_block(module, owner, &words);
                }
                1 => {
                    let d = s.draw(module, u32::try_from(r.below(2)).unwrap()).unwrap();
                    let x = f64::from(u32::try_from(d >> 40).unwrap());
                    let bits = Surface::sin(x).to_bits();
                    s.set_block(module, GAME_OWNER, &[u32::try_from(bits >> 32).unwrap()]);
                }
                2 => {
                    let body = live[usize::try_from(r.below(2)).unwrap()];
                    let dx = f64::from(u32::try_from(r.below(5)).unwrap()) - 2.0;
                    s.glide(
                        body,
                        Vec3::new(dx, 0.5, 0.0),
                        u32::try_from(r.below(4)).unwrap(),
                    );
                }
                _ => {
                    let body = live[usize::try_from(r.below(2)).unwrap()];
                    let dy = f64::from(u32::try_from(r.below(3)).unwrap());
                    s.kick(body, Kick::Teleport(Vec3::new(1.0, dy, 0.0)));
                }
            }
        }
        1
    }

    struct Lcg(u64);

    impl Lcg {
        fn below(&mut self, n: u64) -> u64 {
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (self.0 >> 33) % n
        }
    }

    #[test]
    fn a_snapshot_and_restore_every_n_steps_equals_a_straight_run_with_random_module_work() {
        for seed in 1..=4 {
            let mut straight = game(seed, true);
            let mut hooks = With::new(churn);
            let hashes: Vec<u64> = (0..120)
                .map(|_| {
                    step(&mut straight, &mut hooks);
                    straight.hash64()
                })
                .collect();
            let mut pick = Lcg(seed);
            let mut run = game(seed, true);
            let mut hooks = With::new(churn);
            for (n, want) in hashes.iter().enumerate() {
                if pick.below(7) == 0 {
                    let mut fresh = game(seed, true);
                    assert_eq!(fresh.restore(&run.snapshot()), Ok(()), "step {n}");
                    assert_eq!(fresh.state(), run.state(), "step {n}");
                    run = fresh;
                }
                step(&mut run, &mut hooks);
                assert_eq!(run.hash64(), *want, "seed {seed}, step {n}");
            }
        }
    }

    #[test]
    fn random_module_work_repeats_on_every_run_and_differs_by_seed() {
        let trace = |seed: u64| {
            let mut g = game(seed, true);
            let mut hooks = With::new(churn);
            (0..60)
                .map(|_| {
                    step(&mut g, &mut hooks);
                    g.hash64()
                })
                .collect::<Vec<u64>>()
        };
        assert_eq!(trace(3), trace(3));
        assert_ne!(trace(3), trace(4));
    }

    #[test]
    fn a_kick_given_in_on_contact_survives_a_snapshot_and_restore() {
        // C1: commands an onContact queues for the next step's Movement are game state, so
        // the hash sees them and a snapshot between the steps keeps them.
        let g = game(1, true);
        let v = Vec3::new(3.0 * f64::from(schema::STEPS_PER_SECOND), 0.0, 0.0);
        let mut kicked = 0;
        let mut contacted = g.clone();
        let mut h = With::new(|at, _, s| {
            if let At::Contact(me, _) = at
                && kicked == 0
            {
                kicked = me + 1;
                s.kick(me, Kick::Impulse(v));
            }
            0
        });
        step(&mut contacted, &mut h);
        drop(h);
        assert!(kicked > 0, "the hero and the crate touch");
        let mut plain = g.clone();
        step(&mut plain, &mut NoModules);
        assert_ne!(
            contacted.hash64(),
            plain.hash64(),
            "the queued impulse is in the state"
        );
        let mut fresh = game(1, true);
        fresh.restore(&contacted.snapshot()).unwrap();
        assert_eq!(fresh.hash64(), contacted.hash64());
        let mut straight = contacted.clone();
        step(&mut straight, &mut NoModules);
        step(&mut fresh, &mut NoModules);
        assert_eq!(fresh.hash64(), straight.hash64());
        step(&mut plain, &mut NoModules);
        assert_ne!(
            straight.hash64(),
            plain.hash64(),
            "the impulse moved a body"
        );
    }

    /// The skeleton with its clock stopped, `time` free to go below zero, no rule on it, and
    /// seat 0 joined.
    fn free_time() -> Game {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../harness/corpus/recipes/skeleton.json");
        let json = std::fs::read_to_string(path).unwrap();
        let rules = json.find("\"rules\": [").unwrap();
        let end = rules + json[rules..].find("\n    ],").unwrap() + "\n    ],".len();
        let json = format!("{}\"rules\": [],{}", &json[..rules], &json[end..])
            .replace("\"perSecond\": -60", "\"perSecond\": 0")
            .replace("\"min\": 0", "\"min\": -1000000");
        let recipe = schema::Recipe::from_json(&json).unwrap();
        let mut g = Game::load(&schema::to_binary(&recipe).unwrap(), 1).unwrap();
        g.seat_event(0, JOIN, 0).unwrap();
        g
    }

    type Seen = (Vec<(EventKind, u16)>, Vec<(EventKind, u16)>);

    /// What `onStep` and then the module pass see of each step's events, when `onStep` of step
    /// `n` sets `time` to each value of `sets[n]` in turn.
    fn seen(sets: &[&[f64]]) -> Vec<Seen> {
        let mut g = free_time();
        let mut out: Vec<Seen> = Vec::new();
        let mut h = With::new(|at, ctx, s| {
            let n = usize::try_from(ctx.step).unwrap();
            match at {
                At::Step => {
                    out.push((s.events(), Vec::new()));
                    for v in sets[n] {
                        s.set_stat(0, GAME_OWNER, *v);
                    }
                }
                At::Pass => out[n].1 = s.events(),
                At::Input | At::Steer(_) | At::Contact(..) => {}
            }
            0
        });
        for _ in sets {
            step(&mut g, &mut h);
        }
        drop(h);
        out
    }

    #[test]
    fn the_module_pass_sees_the_stat_events_module_writes_raised() {
        // rules.md 4.1: stat-changed, then stat-zero on the crossing from above zero, in raise
        // order and coalesced per stat in a wave; modules-and-blocks.md 4.2: the pass sees them.
        use EventKind::{StatChanged, StatZero};
        let got = seen(&[&[0.0], &[-5.0], &[5.0, 0.0], &[3.0, 3.0], &[]]);
        assert_eq!(got[0], (vec![], vec![(StatChanged, 0), (StatZero, 0)]));
        assert_eq!(
            got[1],
            (vec![], vec![(StatChanged, 0)]),
            "zero to below zero is no crossing"
        );
        assert_eq!(
            got[2],
            (vec![], vec![(StatChanged, 0)]),
            "-5 to 5 to 0 in one wave is one change from -5 to 0, which crosses nothing"
        );
        assert_eq!(got[3], (vec![], vec![(StatChanged, 0)]));
        assert_eq!(got[4], (vec![], vec![]), "no write, no event");
    }

    #[test]
    fn a_player_stat_is_read_and_set_for_its_own_seat() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../harness/corpus/recipes/skeleton.json");
        let one = "\"seats\": [{ \"id\": \"p1\", \"hero\": \"box\" }]";
        let two = "\"seats\": [{ \"id\": \"p1\", \"hero\": \"box\" }, { \"id\": \"p2\", \"hero\": \"box\" }]";
        let stats = "\"stats\": [";
        let coins = "\"stats\": [{ \"id\": \"coins\", \"rank\": \"a1\", \"on\": { \"kind\": \"player\" }, \"start\": 2 },";
        let json = std::fs::read_to_string(path).unwrap();
        assert!(json.contains(one) && json.contains(stats));
        let json = json
            .replace(one, two)
            .replace(stats, coins)
            .replace("\"perSecond\": -60", "\"perSecond\": 0");
        let recipe = schema::Recipe::from_json(&json).unwrap();
        let g = Game::load(&schema::to_binary(&recipe).unwrap(), 1).unwrap();
        let coins = (0..2u16)
            .find(|&n| g.stat_value(n, 0) == Some(2.0))
            .unwrap();
        let time = 1 - coins;
        let mut out: Vec<Vec<Option<f64>>> = Vec::new();
        let after = once(&g, At::Step, |_, s| {
            s.set_stat(coins, 1, 7.0);
            out.push(vec![s.stat(coins, 0), s.stat(coins, 1), s.stat(time, 1)]);
            s.set_stat(coins, 0, 4.0);
            out.push(vec![s.stat(coins, 0), s.stat(coins, 1), s.stat(time, 0)]);
        });
        assert_eq!(out[0], [Some(2.0), Some(7.0), Some(1000.0)]);
        assert_eq!(out[1], [Some(4.0), Some(7.0), Some(1000.0)]);
        assert_eq!(after.stat_value(coins, 1), Some(7.0));
    }

    #[test]
    fn a_glide_moves_only_its_own_body() {
        let g = game(1, true);
        let live = keys(&mut g.clone());
        let started = once(&g, At::Step, |_, s| {
            s.glide(live[1], Vec3::new(4.0, 0.0, 0.0), 4);
        });
        let both = once(&started, At::Step, |_, s| {
            assert!(s.busy(live[1]));
            assert!(!s.busy(live[0]));
            s.glide(live[0], Vec3::new(0.0, 2.0, 0.0), 2);
            assert!(s.busy(live[1]), "a glide on another body leaves this one's");
        });
        let mut at: Vec<(Vec3, Vec3)> = Vec::new();
        once(&both, At::Step, |_, s| {
            at.push((s.pos(live[0]).unwrap(), s.pos(live[1]).unwrap()));
        });
        assert_eq!(at[0], (Vec3::new(0.0, 1.0, 0.0), Vec3::new(2.0, 0.0, 0.0)));
    }

    #[test]
    fn glides_given_in_either_order_hash_the_same() {
        let g = game(1, true);
        let live = keys(&mut g.clone());
        let glide = |first: usize| {
            once(&g, At::Step, |_, s| {
                for n in [first, 1 - first] {
                    let up = if n == 0 { 1.0 } else { -1.0 };
                    s.glide(live[n], Vec3::new(4.0, up, 0.0), 4);
                }
            })
        };
        assert_eq!(glide(0).state(), glide(1).state());
    }

    #[test]
    fn towards_and_away_head_from_where_the_body_is() {
        let g = game(1, false);
        let moved = once(&g, At::Step, |_, s| {
            s.kick(s.live()[0], Kick::Teleport(Vec3::new(5.0, 0.0, 0.0)));
        });
        let mut walk = moved.clone();
        pad(&mut walk, 127, 0, 0);
        let heading =
            |steer: Steer| hero_x(&once(&walk, At::Steer(0), |_, s| s.steer(0, steer))) - 5.0;
        let towards = heading(Steer::Towards(Vec3::new(3.0, 0.0, 0.0)));
        let away = heading(Steer::Away(Vec3::new(7.0, 0.0, 0.0)));
        assert!(towards < 0.0, "towards a point left of the body: {towards}");
        assert!(away < 0.0, "away from a point right of the body: {away}");
    }

    #[test]
    fn an_override_leaves_the_body_with_the_velocity_it_moved_at() {
        // A mode keeps a body's velocity as the distance it moved in the step, so an override
        // that moves the body as far as the stick would leaves the same state.
        let g = game(1, false);
        let moved = once(&g, At::Step, |_, s| {
            s.kick(s.live()[0], Kick::Teleport(Vec3::new(5.0, -2.0, 0.0)));
        });
        let mut walk = moved.clone();
        pad(&mut walk, 127, 0, 0);
        let mut walked = walk.clone();
        step(&mut walked, &mut NoModules);
        let mut from_origin = g.clone();
        pad(&mut from_origin, 127, 0, 0);
        step(&mut from_origin, &mut NoModules);
        let per_step = hero_x(&from_origin);
        assert!(per_step > 0.0);
        let v = Vec3::new(per_step * f64::from(schema::STEPS_PER_SECOND), 0.0, 0.0);
        let over = once(&walk, At::Step, |_, s| s.kick(0, Kick::Override(v)));
        assert_eq!(hero_x(&over), hero_x(&walked));
        assert_eq!(over.state(), walked.state());
    }

    /// The hero and crate game after one step whose first onContact gave `kick` to the hero,
    /// and the step's stop.
    fn contacted_with(kick: Kick) -> (Game, Stop) {
        let mut g = game(1, true);
        let mut kicked = false;
        let mut h = With::new(|at, _, s| {
            if let At::Contact(..) = at
                && !kicked
            {
                kicked = true;
                s.kick(s.live()[0], kick);
            }
            0
        });
        let out = g.step_with(1, &mut h);
        drop(h);
        assert!(kicked, "the hero and the crate touch");
        (g, out.stop)
    }

    #[test]
    fn every_kind_of_kick_given_in_on_contact_survives_a_snapshot_and_restore() {
        // C1: each queued command is game state until the Movement that takes it, so a game
        // restored between the steps moves as the one that queued it, and each kind moves the
        // hero its own way.
        let v = Vec3::new(3.0 * f64::from(schema::STEPS_PER_SECOND), 0.0, 0.0);
        let kicks = [
            Kick::Impulse(v),
            Kick::Override(v),
            Kick::Teleport(Vec3::new(5.0, -2.0, 0.0)),
        ];
        let mut plain = game(1, true);
        step(&mut plain, &mut NoModules);
        step(&mut plain, &mut NoModules);
        let mut ends = Vec::new();
        for kick in kicks {
            let (contacted, stop) = contacted_with(kick);
            assert_eq!(stop, Stop::Completed, "{kick:?}: {:?}", contacted.fault());
            let mut fresh = game(1, true);
            assert_eq!(fresh.restore(&contacted.snapshot()), Ok(()), "{kick:?}");
            assert_eq!(fresh.state(), contacted.state(), "{kick:?}");
            let mut straight = contacted.clone();
            step(&mut straight, &mut NoModules);
            step(&mut fresh, &mut NoModules);
            assert_eq!(fresh.state(), straight.state(), "{kick:?}");
            assert_ne!(straight.state(), plain.state(), "{kick:?} moved the hero");
            ends.push(straight.state());
        }
        assert_ne!(
            ends[0], ends[2],
            "an impulse and a teleport move the hero apart"
        );
        assert_ne!(
            ends[1], ends[2],
            "an override and a teleport move the hero apart"
        );
    }

    #[test]
    fn a_queued_kick_is_stored_as_binary32() {
        // build-plan.md 3.5 and abi-v1.md 2 and 9.2: state holds a float only as the binary32
        // that store wrote, so two kicks that round to the same binary32 leave the same state.
        let a = Vec3::new(0.1, -2.7, 0.0);
        let b = Vec3::new(0.1 + 1e-12, -2.7 - 1e-12, 0.0);
        for (ka, kb) in [
            (Kick::Impulse(a), Kick::Impulse(b)),
            (Kick::Override(a), Kick::Override(b)),
            (Kick::Teleport(a), Kick::Teleport(b)),
        ] {
            let (ga, _) = contacted_with(ka);
            let (gb, _) = contacted_with(kb);
            assert_eq!(ga.state(), gb.state(), "{ka:?}");
            assert_eq!(ga.hash64(), gb.hash64(), "{ka:?}");
        }
    }

    #[test]
    fn a_non_finite_kick_faults_the_step_that_gave_it() {
        // abi-v1.md 2.5: store never lets a non-finite value into state, and the step that
        // wrote one stops with NonFinite.
        for kick in [
            Kick::Impulse(Vec3::new(f64::NAN, 0.0, 0.0)),
            Kick::Override(Vec3::new(0.0, f64::INFINITY, 0.0)),
            Kick::Teleport(Vec3::new(0.0, 0.0, f64::NEG_INFINITY)),
            Kick::Impulse(Vec3::new(1e300, 0.0, 0.0)),
        ] {
            let (g, stop) = contacted_with(kick);
            assert_eq!(stop, Stop::Fault, "{kick:?}");
            assert_eq!(
                g.fault().map(|f| f.kind),
                Some(FaultKind::NonFinite),
                "{kick:?}"
            );
        }
    }
}
