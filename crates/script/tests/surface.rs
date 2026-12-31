//! Hand-written modules inside the real `sim::Game` (build-plan.md 3.5, abi-v1.md 5.4,
//! modules-and-blocks.md 4): each handler is called where the step says, kernel reads see the
//! world, movement commands and steering move bodies, stat calls act as the stat actions do,
//! random draws are keyed and repeatable, and a call outside a need faults with its API id.
//! A module reports what it saw by setting the game's `time` stat, which the test reads back.

#[cfg(test)]
mod surface {
    use script::{BoundNeeds, FUEL_PER_STEP, Module, Op, Scripts, api_registry, encode, verify};
    use sim::{CHARACTER_LAYOUT, FaultKind, Game, JOIN, Status, StepCtx, StepHooks, Stop};
    use std::path::Path;

    const START: f64 = 1000.0;

    /// The skeleton's rule that loses when `time` reaches zero.
    const OUT_OF_TIME: &str = "    \"rules\": [
        {
            \"id\": \"out-of-time\",
            \"rank\": \"a0\",
            \"when\": { \"event\": \"stat-zero\", \"stat\": \"time\" },
            \"do\": [{ \"id\": \"lose\", \"rank\": \"a0\", \"act\": \"lose\" }]
        }
    ],";

    /// The skeleton game with its clock stopped, `time` free to go below zero and no rule on
    /// it, seat 0 joined, and with `crate_too` a second body standing on the hero. The
    /// modules below report through `time`, so a report through zero must not end the round.
    fn game(seed: u64, crate_too: bool) -> Game {
        skeleton(seed, u32::from(crate_too), false)
    }

    /// As `game`, with `crates` bodies standing on the hero and, with `out_of_time`, the
    /// skeleton's rule that loses when `time` reaches zero.
    fn skeleton(seed: u64, crates: u32, out_of_time: bool) -> Game {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../harness/corpus/recipes/skeleton.json");
        let mut json = std::fs::read_to_string(path)
            .unwrap()
            .replace("\"perSecond\": -60", "\"perSecond\": 0")
            .replace("\"min\": 0", "\"min\": -1000000");
        assert!(json.contains(OUT_OF_TIME));
        if !out_of_time {
            json = json.replace(OUT_OF_TIME, "    \"rules\": [],");
        }
        if crates > 0 {
            let hero = "\"look\": { \"shape\": \"box\" }\n        }\n    ],";
            assert!(json.contains(hero));
            // A "one" template is one instance (things-and-players.md 2.1), so each crate is
            // its own template.
            let mut crate_things = String::new();
            for n in 1..=crates {
                crate_things += &",
        {
            \"id\": \"crate-N\",
            \"rank\": \"aN\",
            \"count\": \"one\",
            \"start\": { \"anchor\": \"seat-starts\" },
            \"tags\": [\"crate\"],
            \"body\": { \"mode\": \"free2d\", \"r\": 0.5, \"speed\": 4 },
            \"look\": { \"shape\": \"box\" }
        }"
                .replace('N', &n.to_string());
            }
            let with_crates =
                format!("\"look\": {{ \"shape\": \"box\" }}\n        }}{crate_things}\n    ],");
            json = json.replace(hero, &with_crates);
        }
        let recipe = schema::Recipe::from_json(&json).unwrap();
        let mut g = Game::load(&schema::to_binary(&recipe).unwrap(), seed).unwrap();
        g.seat_event(0, JOIN, 0).unwrap();
        g
    }

    /// Holds seat 0's first axis at `x` from the next step on.
    fn hold(g: &mut Game, x: i8) {
        let pad = &mut g.pads_mut()[..16];
        pad.fill(0);
        pad[0] = CHARACTER_LAYOUT;
        pad[4] = x.to_le_bytes()[0];
    }

    fn time(g: &Game) -> f64 {
        g.stat_value(0, 0).unwrap()
    }

    fn num(x: f64) -> Op {
        Op::Num(x.to_bits())
    }

    fn vec3(x: f64, y: f64, z: f64) -> [Op; 3] {
        [num(x), num(y), num(z)]
    }

    /// A stat need with every access, bound to `time`, first in each module below.
    const TIME: Op = Op::Need(1, 0b1111);

    /// One handler of `kind` and `arity` whose body `body(at)` builds from its first index,
    /// attached to each instance or to the game, with `decls` after the handler.
    fn handler(
        instance: bool,
        kind: u8,
        arity: u8,
        decls: &[Op],
        body: impl FnOnce(u16) -> Vec<Op>,
    ) -> Module {
        let enter = u16::try_from(decls.len() + 4).unwrap();
        let mut code = vec![Op::Attach(u8::from(instance)), Op::Handler(kind, enter)];
        code.extend_from_slice(decls);
        code.extend([Op::Push(0), Op::Return, Op::Enter(arity)]);
        code.extend(body(enter + 1));
        code.extend([Op::Push(0), Op::Return]);
        load(&code)
    }

    fn load(code: &[Op]) -> Module {
        let bytes = encode(&Module {
            api_major: 1,
            locals: 3,
            needs: vec![],
            code: code.to_vec(),
        });
        verify(&bytes, 1).unwrap_or_else(|e| panic!("{e:?} for {code:?}"))
    }

    /// Sets `time` to the `num` that `value` leaves on the stack, as the handler's owner.
    fn report(value: &[Op]) -> Vec<Op> {
        let mut out = vec![Op::Push(0), Op::Load(0)];
        out.extend_from_slice(value);
        out.push(Op::Call(12));
        out
    }

    /// An instance module whose `onStep` reports `value` and then runs `then`.
    fn on_step(decls: &[Op], value: &[Op], then: &[Op]) -> Module {
        let mut all = vec![TIME];
        all.extend_from_slice(decls);
        handler(true, 2, 1, &all, |_| {
            [report(value), then.to_vec()].concat()
        })
    }

    /// Runs `body` on the first step only.
    fn first_step(at: u16, body: &[Op]) -> Vec<Op> {
        let skip = at + 3 + u16::try_from(body.len()).unwrap();
        let mut out = vec![Op::Call(1), Op::JumpIfZero(at + 3), Op::Jump(skip)];
        out.extend_from_slice(body);
        out
    }

    fn scripts(modules: &[Module]) -> Scripts {
        let bound: Vec<BoundNeeds> = modules
            .iter()
            .map(|m| {
                let needs = m
                    .code
                    .iter()
                    .filter(|op| matches!(op, Op::Need(..)))
                    .count();
                BoundNeeds {
                    indices: vec![0; needs],
                }
            })
            .collect();
        Scripts::load(modules, &bound).unwrap()
    }

    /// Steps `n` times and returns `time` after each.
    fn times(g: &mut Game, s: &mut Scripts, n: u32) -> Vec<f64> {
        (0..n)
            .map(|_| {
                let run = g.step_with(1, s);
                assert_eq!(run.stop, Stop::Completed, "{:?}", g.fault());
                time(g)
            })
            .collect()
    }

    fn last(g: &mut Game, s: &mut Scripts, n: u32) -> f64 {
        *times(g, s, n).last().unwrap()
    }

    const SELF_X: [Op; 4] = [Op::Load(0), Op::Call(32), Op::Pop, Op::Pop];

    #[test]
    fn a_teleport_moves_the_body_before_the_next_read() {
        let mut target = vec![Op::Load(0)];
        target.extend(vec3(3.0, 0.0, 0.0));
        target.push(Op::Call(41));
        let mut g = game(1, false);
        let mut s = scripts(&[on_step(&[], &SELF_X, &target)]);
        assert_eq!(times(&mut g, &mut s, 2), [0.0, 3.0]);
    }

    #[test]
    fn owner_reads_the_seat_of_the_instance_and_none_for_an_unowned_one() {
        let owner = [Op::Load(0), Op::Call(57), Op::ToNum];
        let mut g = game(1, false);
        let mut s = scripts(&[on_step(&[], &owner, &[])]);
        assert_eq!(last(&mut g, &mut s, 1), 0.0, "the hero is seat 0's");
        // With the crate, the crate reports last because instances run in spawn key order.
        let mut g = game(1, true);
        let mut s = scripts(&[on_step(&[], &owner, &[])]);
        assert_eq!(last(&mut g, &mut s, 1), -1.0, "the crate has no owner");
    }

    #[test]
    fn the_grid_reads_cells_around_the_body() {
        let open = |dir: Option<i32>| {
            let mut v = vec![Op::Load(0), Op::Call(46)];
            if let Some(action) = dir {
                v.extend([Op::Push(action), Op::Call(45), Op::Call(47)]);
            }
            v.extend([Op::Call(48), Op::ToNum]);
            let mut g = game(1, false);
            let mut s = scripts(&[on_step(&[], &v, &[])]);
            last(&mut g, &mut s, 1)
        };
        assert_eq!(open(None), 0.0, "the hero stands in its own cell");
        for action in 1..=4 {
            assert_eq!(open(Some(action)), 1.0, "action {action}");
        }
        assert_eq!(
            open(Some(5)),
            0.0,
            "jump has no direction, so the cell stays put"
        );
        let far = |x: f64| {
            let mut v = vec![Op::Load(0)];
            v.extend(vec3(x, 0.0, 0.0));
            v.push(Op::Call(41));
            let mut g = game(1, false);
            let read = [Op::Load(0), Op::Call(46), Op::Call(48), Op::ToNum];
            let mut s = scripts(&[on_step(&[], &read, &v)]);
            times(&mut g, &mut s, 1);
            last(&mut g, &mut s, 1)
        };
        assert_eq!(far(5.0), 0.0);
        assert_eq!(far(100.0), 0.0, "cells past 64 from the origin are closed");
    }

    #[test]
    fn contacts_list_the_bodies_touching_this_one() {
        let count = [Op::Load(0), Op::Call(56), Op::TempLen, Op::ToNum];
        let mut g = game(1, false);
        let mut s = scripts(&[on_step(&[], &count, &[])]);
        assert_eq!(last(&mut g, &mut s, 1), 0.0);
        let mut g = game(1, true);
        let mut s = scripts(&[on_step(&[], &count, &[])]);
        assert_eq!(last(&mut g, &mut s, 1), 1.0);
        let first = [
            Op::Load(0),
            Op::Call(56),
            Op::Push(0),
            Op::TempGet(1),
            Op::Load(0),
            Op::Eq,
            Op::ToNum,
        ];
        let mut g = game(1, true);
        let mut s = scripts(&[on_step(&[], &first, &[])]);
        assert_eq!(
            last(&mut g, &mut s, 1),
            0.0,
            "a body is never its own contact"
        );
    }

    #[test]
    fn on_contact_runs_once_a_step_for_each_instance_with_a_contact() {
        // Each call adds 1 and then 100 for each body touching `self`, so a call per touching
        // pair and side, rather than one per instance, shows in both figures.
        let module = |instance: bool| {
            handler(instance, 4, 2, &[TIME], |_| {
                vec![
                    Op::Push(0),
                    Op::Load(0),
                    num(1.0),
                    Op::Call(11),
                    Op::Push(0),
                    Op::Load(0),
                    Op::Load(0),
                    Op::Call(56),
                    Op::TempLen,
                    Op::ToNum,
                    num(100.0),
                    Op::NumMul,
                    Op::Call(11),
                ]
            })
        };
        let mut g = game(1, true);
        let mut s = scripts(&[module(true)]);
        assert_eq!(
            last(&mut g, &mut s, 1),
            START + 2.0 + 200.0,
            "the hero and the crate, each touching one body"
        );
        let mut g = skeleton(1, 2, false);
        let mut s = scripts(&[module(true)]);
        assert_eq!(
            last(&mut g, &mut s, 1),
            START + 3.0 + 600.0,
            "three bodies on one spot: three calls, each seeing two contacts"
        );
        let mut g = game(1, false);
        let mut s = scripts(&[module(true)]);
        assert_eq!(last(&mut g, &mut s, 1), START, "no contact, no call");
        let mut g = game(1, true);
        let mut s = scripts(&[module(false)]);
        assert_eq!(
            last(&mut g, &mut s, 1),
            START,
            "a module on the game has no body to touch"
        );
    }

    /// The hero's x after `steps` with seat 0 holding `pad` and an `onSteer` returning `steer`.
    fn steered(steer: &[Op], pad: i8, steps: u32) -> f64 {
        let module = handler(true, 3, 1, &[], |_| {
            let mut body = steer.to_vec();
            body.push(Op::Pop);
            body
        });
        let mut g = game(1, false);
        hold(&mut g, pad);
        let mut s = scripts(&[module, on_step(&[], &SELF_X, &[])]);
        last(&mut g, &mut s, steps)
    }

    #[test]
    fn on_steer_chooses_where_the_body_heads() {
        let towards = [&vec3(10.0, 0.0, 0.0)[..], &[Op::Call(33)]].concat();
        let away = [&vec3(10.0, 0.0, 0.0)[..], &[Op::Call(34)]].concat();
        assert!(steered(&towards, 0, 30) > 0.5);
        assert!(steered(&away, 0, 30) < -0.5);
        assert_eq!(
            steered(&[Op::Call(35)], 127, 30),
            0.0,
            "hold ignores the pad"
        );
        assert!(
            steered(&[Op::Call(36)], 127, 30) > 0.5,
            "none leaves the pad steering"
        );
        assert_eq!(steered(&[Op::Call(36)], 0, 30), 0.0);
        assert!(
            steered(&towards, -127, 30) > 0.5,
            "the module's steer wins over the pad"
        );
    }

    /// The hero's x after `steps`, with `command` run on the first step only.
    fn commanded(command: &[Op], steps: u32) -> (f64, Vec<f64>) {
        let mover = handler(true, 2, 1, &[], |at| first_step(at, command));
        let busy = [Op::Load(0), Op::Call(44), Op::ToNum];
        let mut g = game(1, false);
        let mut s = scripts(&[mover.clone(), on_step(&[], &busy, &[])]);
        let flags = times(&mut g, &mut s, steps);
        let mut g = game(1, false);
        let mut s = scripts(&[mover, on_step(&[], &SELF_X, &[])]);
        (last(&mut g, &mut s, steps), flags)
    }

    fn me_and(rest: &[Op]) -> Vec<Op> {
        [&[Op::Load(0)][..], rest].concat()
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-3
    }

    #[test]
    fn move_cells_glides_whole_cells_and_is_busy_while_it_does() {
        let cells = me_and(&[Op::Push(1), Op::Push(2), num(4.0), Op::Call(43)]);
        let (x, busy) = commanded(&cells, 60);
        assert!(close(x, 2.0), "two cells right, at {x}");
        assert_eq!(busy[0], 1.0);
        assert_eq!(*busy.last().unwrap(), 0.0, "the glide has ended");
        let left = me_and(&[Op::Push(0), Op::Push(3), num(6.0), Op::Call(43)]);
        assert!(close(commanded(&left, 60).0, -3.0));
        let nowhere = me_and(&[Op::Push(7), Op::Push(3), num(6.0), Op::Call(43)]);
        let (x, busy) = commanded(&nowhere, 10);
        assert_eq!(x, 0.0, "no such direction");
        assert_eq!(busy[0], 0.0);
    }

    #[test]
    fn tween_and_channel_glide_to_where_they_say() {
        let tween = me_and(&[&vec3(-2.0, 0.0, 0.0)[..], &[num(0.5), Op::Call(42)]].concat());
        let (x, busy) = commanded(&tween, 60);
        assert!(close(x, -2.0), "tween to -2, at {x}");
        assert_eq!(busy[0], 1.0);
        let channel = me_and(&[&vec3(4.0, 0.0, 0.0)[..], &[num(0.5), Op::Call(38)]].concat());
        assert!(
            close(commanded(&channel, 60).0, 2.0),
            "4 per second for half a second"
        );
    }

    #[test]
    fn impulse_override_and_towards_push_the_body() {
        let impulse = me_and(&[&vec3(8.0, 0.0, 0.0)[..], &[Op::Call(37)]].concat());
        assert!(commanded(&impulse, 10).0 > 0.0);
        let back = me_and(&[&vec3(-8.0, 0.0, 0.0)[..], &[Op::Call(39)]].concat());
        assert!(commanded(&back, 10).0 < 0.0);
        let towards = me_and(&[&vec3(-3.0, 0.0, 0.0)[..], &[num(4.0), Op::Call(40)]].concat());
        assert!(commanded(&towards, 10).0 < 0.0);
        let here = me_and(&[&vec3(0.0, 0.0, 0.0)[..], &[num(4.0), Op::Call(40)]].concat());
        assert_eq!(
            commanded(&here, 10).0,
            0.0,
            "towards where it is goes nowhere"
        );
    }

    #[test]
    fn on_input_runs_for_a_declared_action_the_seat_holds() {
        let module = |instance: bool, action: u8| {
            handler(instance, 1, 2, &[TIME, Op::Input(action)], |_| {
                report(&[Op::Load(1), Op::ToNum])
            })
        };
        let run = |instance: bool, action: u8, pad: i8| {
            let mut g = game(1, false);
            hold(&mut g, pad);
            let mut s = scripts(&[module(instance, action)]);
            last(&mut g, &mut s, 2)
        };
        assert_eq!(run(true, 2, 127), 2.0, "right is action 2");
        assert_eq!(run(false, 2, 127), 2.0, "a game module hears every seat");
        assert_eq!(run(true, 1, -127), 1.0);
        assert_eq!(run(true, 1, 127), START, "left isn't held");
        assert_eq!(run(false, 1, 127), START);
        assert_eq!(run(true, 2, 0), START);
    }

    #[test]
    fn stat_calls_change_set_and_move_as_the_stat_actions_do() {
        let call = |args: &[Op], id: u16, steps: u32| {
            let mut body = vec![Op::Push(0)];
            body.extend_from_slice(args);
            body.push(Op::Call(id));
            let m = handler(true, 2, 1, &[TIME], |_| body);
            let mut g = game(1, false);
            let mut s = scripts(&[m]);
            last(&mut g, &mut s, steps)
        };
        assert_eq!(call(&[Op::Load(0), num(5.0)], 11, 3), START + 15.0);
        assert_eq!(call(&[Op::Load(0), num(-2.5)], 12, 3), -2.5);
        assert_eq!(
            call(&[Op::Push(-1), num(5.0)], 11, 3),
            START,
            "nobody owns it"
        );
        assert_eq!(call(&[Op::Push(-1), num(5.0)], 12, 3), START);
        assert_eq!(
            call(&[Op::Load(0), Op::Load(0), num(300.0)], 13, 3),
            START,
            "a move conserves the total"
        );
        assert_eq!(call(&[Op::Push(-1), Op::Load(0), num(300.0)], 13, 3), START);
        let get = [Op::Push(0), Op::Load(0), Op::Call(10), num(1.0), Op::NumAdd];
        let mut g = game(1, false);
        let mut s = scripts(&[on_step(&[], &get, &[])]);
        assert_eq!(
            times(&mut g, &mut s, 3),
            [START + 1.0, START + 2.0, START + 3.0]
        );
    }

    #[test]
    fn stat_calls_raise_the_stat_events_the_stat_actions_do() {
        // build-plan.md 3.5: a call that equals change-stat raises the same events, so taking
        // `time` to zero fires the skeleton's stat-zero rule and the round is lost that step.
        let call = |args: &[Op], id: u16| {
            let mut body = vec![Op::Push(0)];
            body.extend_from_slice(args);
            body.push(Op::Call(id));
            let m = handler(true, 2, 1, &[TIME], |_| body);
            let mut g = skeleton(1, 0, true);
            let mut s = scripts(&[m]);
            let run = g.step_with(1, &mut s);
            (run.stop, g.status(), time(&g))
        };
        assert_eq!(
            call(&[Op::Load(0), num(-START)], 11),
            (Stop::Ended, Status::Lost, 0.0),
            "a change down to zero"
        );
        assert_eq!(
            call(&[Op::Load(0), num(0.0)], 12),
            (Stop::Ended, Status::Lost, 0.0),
            "a set to zero"
        );
        assert_eq!(
            call(&[Op::Load(0), num(5.0)], 12),
            (Stop::Completed, Status::Playing, 5.0),
            "a set that stays above zero raises no stat-zero"
        );
    }

    #[test]
    fn stat_calls_through_an_unbound_need_read_zero_and_write_nothing() {
        let get = [Op::Push(0), Op::Load(0), Op::Call(10), num(7.0), Op::NumAdd];
        let mut g = game(1, false);
        let m = on_step(&[], &get, &[]);
        let mut s = Scripts::load(std::slice::from_ref(&m), &[BoundNeeds::default()]).unwrap();
        assert_eq!(last(&mut g, &mut s, 2), START);
        let wrong = BoundNeeds {
            indices: vec![0, 0],
        };
        assert_eq!(
            Scripts::load(&[m], &[wrong]).unwrap_err().kind,
            FaultKind::Internal,
            "a need bound in part doesn't load"
        );
    }

    #[test]
    fn a_call_outside_a_declared_need_faults_with_its_api_id() {
        let fault = |m: Module| {
            let mut g = game(1, false);
            let mut s = Scripts::load(&[load(&[Op::Push(0), Op::Return]), m], &[]).unwrap();
            let run = g.step_with(1, &mut s);
            assert_eq!(run.stop, Stop::Fault);
            g.fault().unwrap()
        };
        let read = handler(true, 2, 1, &[], |_| {
            vec![Op::Push(0), Op::Load(0), Op::Call(10), Op::Pop]
        });
        let f = fault(read);
        assert_eq!((f.kind, f.a, f.b), (FaultKind::ModuleNeed, 1, 10));
        let stream = handler(false, 2, 1, &[Op::Random(3)], |_| {
            vec![Op::Push(1), Op::Push(0), Op::Push(9), Op::Call(59), Op::Pop]
        });
        let f = fault(stream);
        assert_eq!((f.kind, f.a, f.b), (FaultKind::ModuleNeed, 1, 59));
        let say = handler(false, 2, 1, &[Op::Say(3)], |_| {
            vec![
                Op::Push(1),
                Op::Push(0),
                Op::Push(0),
                Op::Push(0),
                Op::Push(0),
                Op::Call(31),
            ]
        });
        let f = fault(say);
        assert_eq!((f.kind, f.a, f.b), (FaultKind::ModuleNeed, 1, 31));
    }

    #[test]
    fn a_list_overrun_faults_on_the_module_that_overran() {
        let m = handler(false, 2, 1, &[Op::Field(1, 2)], |_| {
            vec![Op::Push(1), Op::ListPush(0)]
        });
        let mut g = game(1, false);
        let mut s = Scripts::load(&[load(&[Op::Push(0), Op::Return]), m], &[]).unwrap();
        let (mut stop, mut steps) = (Stop::Completed, 0);
        while stop == Stop::Completed && steps < 10 {
            stop = g.step_with(1, &mut s).stop;
            steps += 1;
        }
        assert_eq!(stop, Stop::Fault);
        assert_eq!(steps, 3, "two pushes fit");
        assert_eq!(g.fault().unwrap().a, 1);
    }

    /// The values a game module draws from its stream over `steps`.
    fn draws(seed: u64, call: &[Op], steps: u32) -> Vec<f64> {
        let mut body = vec![Op::Push(0), Op::Load(0)];
        body.extend_from_slice(call);
        body.push(Op::Call(12));
        let m = handler(false, 2, 1, &[TIME, Op::Random(0x1234)], |_| body);
        let mut g = game(seed, false);
        let mut s = scripts(&[m]);
        times(&mut g, &mut s, steps)
    }

    #[test]
    fn random_draws_are_in_range_and_repeat_for_a_seed() {
        let int = [
            Op::Push(0),
            Op::Push(3),
            Op::Push(6),
            Op::Call(59),
            Op::ToNum,
        ];
        let a = draws(1, &int, 40);
        assert!(a.iter().all(|v| (3.0..=6.0).contains(v)), "{a:?}");
        for v in [3.0, 4.0, 5.0, 6.0] {
            assert!(a.contains(&v), "{v} never drawn in {a:?}");
        }
        assert_eq!(a, draws(1, &int, 40));
        assert_ne!(a, draws(2, &int, 40));
        let one = [
            Op::Push(0),
            Op::Push(5),
            Op::Push(5),
            Op::Call(59),
            Op::ToNum,
        ];
        assert_eq!(draws(1, &one, 5), [5.0; 5]);
        let unit = [Op::Push(0), Op::Call(60)];
        let u = draws(1, &unit, 40);
        assert!(u.iter().all(|v| (0.0..1.0).contains(v)), "{u:?}");
        assert!(u.iter().any(|v| *v > 0.5) && u.iter().any(|v| *v < 0.5));
        assert_eq!(u, draws(1, &unit, 40));
    }

    #[test]
    fn a_module_with_no_handlers_runs_once_a_step_in_the_rules_phase() {
        let m = load(&[
            TIME,
            Op::Push(0),
            Op::Push(0),
            num(3.0),
            Op::Call(11),
            Op::Call(1),
            Op::Return,
        ]);
        let mut g = game(1, false);
        let mut s = scripts(&[m]);
        assert_eq!(
            times(&mut g, &mut s, 4),
            [START + 3.0, START + 6.0, START + 9.0, START + 12.0]
        );
        assert_eq!(s.values(), [3]);
    }

    #[test]
    fn an_input_handler_that_never_ends_faults_with_module_fuel() {
        let spin = |at: u16| vec![Op::Jump(at)];
        let input = handler(false, 1, 2, &[Op::Input(2)], spin);
        let mut g = game(1, false);
        hold(&mut g, 127);
        let mut s = Scripts::load(&[input], &[]).unwrap();
        assert_eq!(g.step_with(2, &mut s).stop, Stop::Fault);
        let f = g.fault().unwrap();
        assert_eq!((f.kind, f.a), (FaultKind::ModuleFuel, 0));
        assert!(f.b >= FUEL_PER_STEP);
    }

    /// The fuel code costs: one per op and a call's registry cost on top (C3).
    fn cost(code: &[Op]) -> u64 {
        code.iter()
            .map(|op| match op {
                Op::Call(id) => 1 + u64::from(api_registry().get(*id).unwrap().cost),
                _ => 1,
            })
            .sum()
    }

    /// What one handler call costs: its `Enter`, its body and the `Push 0, Return` after it.
    fn call_cost(body: &[Op]) -> u64 {
        cost(body) + 3
    }

    /// The fuel the game counts for its first step with `modules` loaded.
    fn first_step_fuel(modules: &[Module], crate_too: bool, pad: i8) -> u64 {
        let mut g = game(1, crate_too);
        hold(&mut g, pad);
        let mut s = scripts(modules);
        assert_eq!(g.fuel(), 0);
        assert_eq!(
            g.step_with(1, &mut s).stop,
            Stop::Completed,
            "{:?}",
            g.fault()
        );
        g.fuel()
    }

    #[test]
    fn the_game_counts_exactly_the_fuel_each_handler_spends() {
        let change = vec![Op::Push(0), Op::Load(0), num(1.0), Op::Call(11)];
        let each = call_cost(&change);
        let on = |kind: u8, arity: u8, decls: &[Op]| {
            let mut all = vec![TIME];
            all.extend_from_slice(decls);
            handler(true, kind, arity, &all, |_| change.clone())
        };
        assert_eq!(
            first_step_fuel(&[on(2, 1, &[])], false, 0),
            each,
            "onStep, one hero"
        );
        assert_eq!(
            first_step_fuel(&[on(2, 1, &[])], true, 0),
            2 * each,
            "onStep, hero and crate"
        );
        assert_eq!(
            first_step_fuel(&[on(1, 2, &[Op::Input(2)])], false, 127),
            each,
            "onInput, right held"
        );
        assert_eq!(first_step_fuel(&[on(1, 2, &[Op::Input(2)])], false, 0), 0);
        assert_eq!(
            first_step_fuel(&[on(4, 2, &[])], true, 0),
            2 * each,
            "onContact, both sides of the pair"
        );
        let steer = vec![Op::Call(36), Op::Pop];
        let steering = handler(true, 3, 1, &[], |_| steer.clone());
        assert_eq!(
            first_step_fuel(std::slice::from_ref(&steering), true, 0),
            2 * call_cost(&steer),
            "onSteer, each body"
        );
        let plain = [Op::Call(1), Op::Return];
        assert_eq!(first_step_fuel(&[load(&plain)], false, 0), cost(&plain));
        assert_eq!(
            first_step_fuel(&[on(2, 1, &[]), steering, load(&plain)], true, 0),
            2 * each + 2 * call_cost(&steer) + cost(&plain),
            "the modules' fuel adds up"
        );
    }

    /// An event need with `on` access, bound below to a vocabulary event kind by its number.
    const ON_EVENT: Op = Op::Need(4, 0b0001);

    /// A game module whose `onStep` changes `time` by `by`.
    fn writer(by: f64) -> (Module, Vec<u16>) {
        let body = vec![Op::Push(0), Op::Load(0), num(by), Op::Call(11)];
        (handler(false, 2, 1, &[TIME], |_| body), vec![0])
    }

    /// A game module whose `onStep` sets `time` to `to`.
    fn setter(to: f64) -> (Module, Vec<u16>) {
        (
            handler(false, 2, 1, &[TIME], |_| report(&[num(to)])),
            vec![0],
        )
    }

    /// A module whose `onEvent` changes `time` by `1 + 100` for each event it receives, with
    /// `need` bound to the event kind numbered `kind`.
    fn counter(instance: bool, need: Op, kind: u16) -> (Module, Vec<u16>) {
        let body = vec![
            Op::Push(0),
            Op::Load(0),
            Op::Load(1),
            Op::TempLen,
            Op::ToNum,
            num(100.0),
            Op::NumMul,
            num(1.0),
            Op::NumAdd,
            Op::Call(11),
        ];
        (
            handler(instance, 5, 2, &[TIME, need], |_| body),
            vec![0, kind],
        )
    }

    fn bound(modules: &[(Module, Vec<u16>)]) -> Scripts {
        let (code, needs): (Vec<Module>, Vec<BoundNeeds>) = modules
            .iter()
            .map(|(m, indices)| {
                (
                    m.clone(),
                    BoundNeeds {
                        indices: indices.clone(),
                    },
                )
            })
            .unzip();
        Scripts::load(&code, &needs).unwrap()
    }

    /// `time` after one step of the skeleton with no rule and `modules` loaded in rank order.
    fn after_one(modules: &[(Module, Vec<u16>)]) -> f64 {
        let mut g = game(1, false);
        let mut s = bound(modules);
        last(&mut g, &mut s, 1)
    }

    const STAT_ZERO: u16 = 1;
    const STAT_MAX: u16 = 2;
    const STAT_CHANGED: u16 = 3;

    #[test]
    fn on_event_receives_the_events_its_on_needs_bind_in_the_module_pass() {
        // modules-and-blocks.md 4.2: a game module's onEvent gets every bound event of the
        // step's cascade, once, and is not called when none is bound.
        assert_eq!(
            after_one(&[writer(1.0), counter(false, ON_EVENT, STAT_CHANGED)]),
            START + 1.0 + 101.0,
            "one stat-changed for the onStep write"
        );
        assert_eq!(
            after_one(&[writer(1.0), counter(false, ON_EVENT, STAT_ZERO)]),
            START + 1.0,
            "a rise raises no stat-zero, so onEvent isn't called"
        );
        assert_eq!(
            after_one(&[writer(1.0), counter(false, ON_EVENT, STAT_MAX)]),
            START + 1.0
        );
        assert_eq!(
            after_one(&[setter(0.0), counter(false, ON_EVENT, STAT_ZERO)]),
            101.0,
            "a set to zero raises stat-zero"
        );
        assert_eq!(
            after_one(&[counter(false, ON_EVENT, STAT_CHANGED)]),
            START,
            "no write, no event"
        );
    }

    #[test]
    fn on_event_takes_only_events_bound_with_on_access() {
        let emit_only = Op::Need(4, 0b0010);
        assert_eq!(
            after_one(&[writer(1.0), counter(false, emit_only, STAT_CHANGED)]),
            START + 1.0,
            "an event need with emit access only receives nothing"
        );
    }

    #[test]
    fn writes_to_one_stat_in_a_wave_reach_on_event_as_one_stat_changed() {
        // rules.md 4.1 item 4: stat-changed is coalesced per owner and stat per wave.
        assert_eq!(
            after_one(&[
                writer(1.0),
                writer(2.0),
                counter(false, ON_EVENT, STAT_CHANGED)
            ]),
            START + 3.0 + 101.0
        );
    }

    #[test]
    fn an_instance_on_event_gets_no_game_stat_events() {
        // modules-and-blocks.md 4.2: an instance's onEvent gets the events whose `self` is that
        // instance, and a game stat's events have the game as `self` (rules.md 4.1).
        assert_eq!(
            after_one(&[writer(1.0), counter(true, ON_EVENT, STAT_CHANGED)]),
            START + 1.0
        );
    }

    #[test]
    fn on_event_sees_the_game_as_self_and_no_other_or_instigator() {
        // rules.md 4.1: a game stat's event has the game as `self` and no `other` unless a
        // rule on an instance made the change; modules-and-blocks.md 3.1: a game module's
        // onStep has no instigator, so the events its writes raise have none.
        let party = |pick: &[Op], is: &[Op]| {
            let mut value = vec![Op::Load(1), Op::Push(0), Op::TempGet(3)];
            value.extend_from_slice(pick);
            value.extend_from_slice(is);
            value.extend([Op::Eq, Op::ToNum]);
            let on = (
                handler(false, 5, 2, &[TIME, ON_EVENT], |_| report(&value)),
                vec![0, STAT_CHANGED],
            );
            after_one(&[writer(1.0), on])
        };
        let first = [Op::Pop, Op::Pop];
        let second = [Op::Pop, Op::Swap, Op::Pop];
        let third = [Op::Swap, Op::Pop, Op::Swap, Op::Pop];
        assert_eq!(party(&first, &[Op::Load(0)]), 1.0, "self is the game");
        assert_eq!(party(&second, &[Op::Push(-1)]), 1.0, "no other");
        assert_eq!(party(&third, &[Op::Push(-1)]), 1.0, "no instigator");
    }

    #[test]
    fn the_game_counts_the_fuel_on_event_spends() {
        let mut g = game(1, false);
        let mut s = bound(&[writer(1.0), counter(false, ON_EVENT, STAT_CHANGED)]);
        assert_eq!(g.step_with(1, &mut s).stop, Stop::Completed);
        let write = [Op::Push(0), Op::Load(0), num(1.0), Op::Call(11)];
        let count = [
            Op::Push(0),
            Op::Load(0),
            Op::Load(1),
            Op::TempLen,
            Op::ToNum,
            num(100.0),
            Op::NumMul,
            num(1.0),
            Op::NumAdd,
            Op::Call(11),
        ];
        assert_eq!(g.fuel(), call_cost(&write) + call_cost(&count));
    }

    /// A countdown from `n` in local 1, seven ops a turn.
    fn countdown(at: u16, n: i32) -> Vec<Op> {
        vec![
            Op::Push(n),
            Op::Store(1),
            Op::Load(1),
            Op::JumpIfZero(at + 9),
            Op::Load(1),
            Op::Push(1),
            Op::Sub,
            Op::Store(1),
            Op::Jump(at + 2),
        ]
    }

    #[test]
    fn a_modules_handlers_share_one_fuel_budget_per_step() {
        let turns = 1500;
        let both = |input: bool, step: bool| {
            let mut code = vec![Op::Attach(0)];
            let mut bodies = Vec::new();
            for (kind, arity, on) in [(1u8, 2u8, input), (2, 1, step)] {
                if on {
                    code.push(Op::Handler(kind, 0));
                    bodies.push(arity);
                }
            }
            code.extend([Op::Input(2), Op::Push(0), Op::Return]);
            for (n, arity) in bodies.into_iter().enumerate() {
                let start = u16::try_from(code.len()).unwrap();
                if let Op::Handler(kind, _) = code[1 + n] {
                    code[1 + n] = Op::Handler(kind, start);
                }
                code.push(Op::Enter(arity));
                code.extend(countdown(start + 1, turns));
                code.extend([Op::Push(0), Op::Return]);
            }
            let mut g = game(1, false);
            hold(&mut g, 127);
            let mut s = Scripts::load(&[load(&code)], &[]).unwrap();
            let run = g.step_with(1, &mut s);
            (run.stop, g.fault(), g.fuel())
        };
        let alone = 7 * u64::try_from(turns).unwrap() + 7;
        assert!(alone < u64::from(FUEL_PER_STEP));
        assert!(2 * alone > u64::from(FUEL_PER_STEP));
        assert_eq!(both(true, false), (Stop::Completed, None, alone));
        assert_eq!(both(false, true), (Stop::Completed, None, alone));
        let (stop, fault, _) = both(true, true);
        assert_eq!(
            stop,
            Stop::Fault,
            "onInput and onStep together overrun the budget"
        );
        let f = fault.unwrap();
        assert_eq!((f.kind, f.a), (FaultKind::ModuleFuel, 0));
    }

    #[test]
    fn the_pass_with_no_game_returns_the_fuel_its_modules_spent() {
        let a = [Op::Call(1), Op::Return];
        let b = [Op::Push(2), Op::Push(3), Op::Add, Op::Return];
        let with_handler = handler(false, 2, 1, &[], |_| vec![Op::Push(1), Op::Pop]);
        let mut s = Scripts::load(&[load(&a), with_handler, load(&b)], &[]).unwrap();
        let ctx = StepCtx {
            step: 6,
            work_units: 0,
        };
        let spent = u32::try_from(cost(&a) + cost(&b)).unwrap();
        assert_eq!(s.module_pass(ctx), Ok(spent));
        assert_eq!(s.values(), [6, 0, 5], "a module with handlers has no value");
    }
}
