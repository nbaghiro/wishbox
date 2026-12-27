//! The verifier and the interpreter on hand-written bytecode (build-plan.md 3.5, C3, C4 and C8,
//! modules-and-blocks.md 4.3): each prologue cap and layout rule, the capability rules over
//! every way control reaches an instruction, totalised arithmetic, state and lists, exact fuel
//! and the call depth cap, run with no game through `script::run`.

#[cfg(test)]
mod bytecode {
    use script::{Module, Op, RunError, VerifyError, api_registry, encode, run, verify};

    const FUEL: u32 = 20_000;

    fn bytes(locals: u8, code: &[Op]) -> Vec<u8> {
        encode(&Module {
            api_major: 1,
            locals,
            needs: vec![],
            code: code.to_vec(),
        })
    }

    fn check(code: &[Op]) -> Result<Module, VerifyError> {
        verify(&bytes(2, code), 1)
    }

    fn accepted(code: &[Op]) -> Module {
        check(code).unwrap_or_else(|e| panic!("{e:?} for {code:?}"))
    }

    /// The value a verified module's top-level code returns, run on its own.
    fn value(code: &[Op]) -> i64 {
        run(&accepted(code), FUEL, 0)
            .unwrap_or_else(|e| panic!("{e:?} for {code:?}"))
            .0
    }

    fn num(x: f64) -> Op {
        Op::Num(x.to_bits())
    }

    fn as_num(v: i64) -> f64 {
        f64::from_bits(u64::from_le_bytes(v.to_le_bytes()))
    }

    /// The `num` a module's code returns.
    fn num_value(code: &[Op]) -> f64 {
        as_num(value(code))
    }

    /// The fuel each op costs: one per instruction and a call's registry cost on top (C3).
    fn cost(code: &[Op]) -> u32 {
        code.iter()
            .map(|op| match op {
                Op::Call(id) => 1 + api_registry().get(*id).unwrap().cost,
                _ => 1,
            })
            .sum()
    }

    /// A module on each instance whose `onSteer` (at 5) runs `body`, with one int field and one
    /// int list.
    fn steer(body: &[Op]) -> Vec<Op> {
        let mut code = vec![
            Op::Attach(1),
            Op::Handler(3, 5),
            Op::Field(1, 0),
            Op::Push(0),
            Op::Return,
        ];
        code.extend_from_slice(body);
        code
    }

    /// A module on each instance with a random stream whose `onInput` (at 5) runs `body`.
    fn random_input(body: &[Op], random: bool) -> Vec<Op> {
        let mut code = vec![
            Op::Attach(1),
            Op::Handler(1, 5),
            if random {
                Op::Random(7)
            } else {
                Op::Field(1, 0)
            },
            Op::Push(0),
            Op::Return,
        ];
        code.extend_from_slice(body);
        code
    }

    /// The three stack values `stat.set` takes: a need index, an owner and a value.
    const REWARD: [Op; 4] = [Op::Push(0), Op::Push(0), Op::Push(1), Op::Call(12)];

    #[test]
    fn a_write_reached_from_on_steer_through_a_function_call_is_refused() {
        let code = steer(&[
            Op::Enter(1),
            Op::Invoke(8, 0),
            Op::Return,
            Op::Enter(0),
            Op::Push(1),
            Op::StoreField(0),
            Op::Push(0),
            Op::Return,
        ]);
        assert_eq!(check(&code), Err(VerifyError::SteerWrites { at: 10 }));
    }

    #[test]
    fn a_write_on_either_side_of_a_branch_in_on_steer_is_refused() {
        let taken = steer(&[
            Op::Enter(1),
            Op::Push(0),
            Op::JumpIfZero(10),
            Op::Push(0),
            Op::Return,
            Op::Push(1),
            Op::StoreField(0),
            Op::Push(0),
            Op::Return,
        ]);
        assert_eq!(check(&taken), Err(VerifyError::SteerWrites { at: 11 }));
        let fallthrough = steer(&[
            Op::Enter(1),
            Op::Push(0),
            Op::JumpIfZero(12),
            Op::Push(1),
            Op::StoreField(0),
            Op::Push(0),
            Op::Return,
            Op::Push(0),
            Op::Return,
        ]);
        assert_eq!(check(&fallthrough), Err(VerifyError::SteerWrites { at: 9 }));
    }

    #[test]
    fn a_write_after_a_jump_counts_only_where_the_jump_lands() {
        let skipped = steer(&[
            Op::Enter(1),
            Op::Jump(9),
            Op::Push(1),
            Op::StoreField(0),
            Op::Push(0),
            Op::Return,
        ]);
        accepted(&skipped);
        let landed = steer(&[
            Op::Enter(1),
            Op::Jump(8),
            Op::Return,
            Op::Push(1),
            Op::StoreField(0),
            Op::Push(0),
            Op::Return,
        ]);
        assert_eq!(check(&landed), Err(VerifyError::SteerWrites { at: 9 }));
    }

    #[test]
    fn code_after_a_return_in_on_steer_is_not_reached() {
        let code = steer(&[
            Op::Enter(1),
            Op::Push(0),
            Op::Return,
            Op::Push(1),
            Op::StoreField(0),
            Op::Push(0),
            Op::Return,
        ]);
        accepted(&code);
    }

    #[test]
    fn on_steer_may_read_and_steer_but_not_write_reward_or_move() {
        accepted(&steer(&[Op::Enter(1), Op::Call(35), Op::Return]));
        accepted(&steer(&[
            Op::Enter(1),
            Op::Push(0),
            Op::Call(32),
            Op::Pop,
            Op::Pop,
            Op::Return,
        ]));
        let mut reward = vec![Op::Enter(1)];
        reward.extend(REWARD);
        reward.extend([Op::Push(0), Op::Return]);
        assert_eq!(
            check(&steer(&reward)),
            Err(VerifyError::SteerWrites { at: 9 })
        );
        let impulse = [
            Op::Enter(1),
            Op::Load(0),
            num(0.0),
            num(1.0),
            num(0.0),
            Op::Call(37),
            Op::Push(0),
            Op::Return,
        ];
        assert_eq!(
            check(&steer(&impulse)),
            Err(VerifyError::SteerWrites { at: 10 })
        );
    }

    #[test]
    fn on_steer_never_writes_a_list() {
        let mut prologue = vec![
            Op::Attach(1),
            Op::Handler(3, 5),
            Op::Field(1, 4),
            Op::Push(0),
            Op::Return,
        ];
        let mut push = prologue.clone();
        push.extend([
            Op::Enter(1),
            Op::Push(3),
            Op::ListPush(0),
            Op::Push(0),
            Op::Return,
        ]);
        assert_eq!(check(&push), Err(VerifyError::SteerWrites { at: 7 }));
        prologue.extend([
            Op::Enter(1),
            Op::Push(0),
            Op::Push(3),
            Op::ListSet(0),
            Op::Push(0),
            Op::Return,
        ]);
        assert_eq!(check(&prologue), Err(VerifyError::SteerWrites { at: 8 }));
    }

    #[test]
    fn a_reward_reached_from_on_input_through_a_call_is_refused_with_random() {
        let mut body = vec![
            Op::Enter(2),
            Op::Invoke(10, 0),
            Op::Pop,
            Op::Push(0),
            Op::Return,
            Op::Enter(0),
        ];
        body.extend(REWARD);
        body.extend([Op::Push(0), Op::Return]);
        assert_eq!(
            check(&random_input(&body, true)),
            Err(VerifyError::RandomReward { at: 14 })
        );
        accepted(&random_input(&body, false));
    }

    #[test]
    fn a_reward_behind_a_branch_in_on_input_is_refused_with_random() {
        let mut body = vec![Op::Enter(2), Op::Load(1), Op::JumpIfZero(14)];
        body.extend(REWARD);
        body.extend([Op::Push(0), Op::Return, Op::Push(0), Op::Return]);
        assert_eq!(
            check(&random_input(&body, true)),
            Err(VerifyError::RandomReward { at: 11 })
        );
        let mut skipped = vec![Op::Enter(2), Op::Jump(11)];
        skipped.extend(REWARD);
        skipped.extend([Op::Push(0), Op::Return]);
        accepted(&random_input(&skipped, true));
    }

    #[test]
    fn rejects_each_prologue_declaration_out_of_its_rules() {
        let bad = |code: &[Op], at: usize| {
            assert_eq!(
                check(code),
                Err(VerifyError::BadDeclaration { at }),
                "{code:?}"
            );
        };
        let end = [Op::Push(0), Op::Return];
        let with = |decls: &[Op]| [decls, &end].concat();
        bad(&with(&[Op::Attach(0), Op::Attach(1)]), 1);
        bad(&with(&[Op::Attach(2)]), 0);
        bad(&with(&[Op::Handler(0, 0)]), 0);
        bad(&with(&[Op::Handler(5, 0)]), 0);
        bad(&with(&[Op::Field(0, 0)]), 0);
        bad(&with(&[Op::Field(6, 0)]), 0);
        bad(&with(&[Op::Field(1, 1025)]), 0);
        accepted(&with(&[Op::Field(1, 1024)]));
        bad(&with(&[Op::Field(5, 1024), Op::Field(5, 1024)]), 1);
        accepted(&with(&[
            Op::Field(1, 1024),
            Op::Field(1, 1024),
            Op::Field(1, 1024),
        ]));
        let words = |last: u16| {
            with(&[
                Op::Field(1, 1024),
                Op::Field(1, 1024),
                Op::Field(1, 1024),
                Op::Field(1, last),
            ])
        };
        accepted(&words(1020));
        bad(&words(1021), 3);
        bad(&with(&vec![Op::Field(1, 0); 65]), 64);
        accepted(&with(&vec![Op::Field(1, 0); 64]));
        bad(&with(&[Op::Param(f64::INFINITY.to_bits())]), 0);
        bad(&with(&[Op::Param(f64::NAN.to_bits())]), 0);
        bad(&with(&vec![Op::Param(0); 33]), 32);
        accepted(&with(&vec![Op::Param(0); 32]));
        bad(&with(&[Op::Need(0, 1)]), 0);
        bad(&with(&[Op::Need(9, 1)]), 0);
        bad(&with(&[Op::Need(1, 0)]), 0);
        accepted(&with(&[Op::Need(1, 1), Op::Need(8, 1)]));
        bad(&with(&vec![Op::Need(1, 1); 17]), 16);
        accepted(&with(&vec![Op::Need(1, 1); 16]));
        bad(&with(&[Op::Input(0)]), 0);
        bad(&with(&[Op::Input(7)]), 0);
        bad(&with(&[Op::Input(3), Op::Input(3)]), 1);
        accepted(&with(&[Op::Input(1), Op::Input(6)]));
        bad(&with(&[Op::Random(4), Op::Random(4)]), 1);
        let streams: Vec<Op> = (0..9).map(Op::Random).collect();
        bad(&with(&streams), 8);
        accepted(&with(&streams[..8]));
        bad(&with(&[Op::Say(4), Op::Say(4)]), 1);
        let says: Vec<Op> = (0..33).map(Op::Say).collect();
        bad(&with(&says), 32);
        accepted(&with(&says[..32]));
        bad(&[Op::Push(0), Op::Attach(0), Op::Return], 1);
        bad(&[Op::Push(0), Op::Return, Op::Say(1)], 2);
    }

    #[test]
    fn a_handler_starts_at_an_enter_of_its_arity() {
        let handler = |kind: u8, args: u8| {
            check(&[
                Op::Handler(kind, 3),
                Op::Push(0),
                Op::Return,
                Op::Enter(args),
                Op::Push(0),
                Op::Return,
            ])
        };
        for (kind, arity) in [(1, 2), (2, 1), (3, 1), (4, 2)] {
            assert!(handler(kind, arity).is_ok(), "kind {kind}");
            assert_eq!(
                handler(kind, arity - 1),
                Err(VerifyError::BadTarget { at: 3 }),
                "kind {kind}"
            );
        }
        assert_eq!(
            check(&[Op::Handler(2, 1), Op::Push(0), Op::Return]),
            Err(VerifyError::BadTarget { at: 1 })
        );
        assert_eq!(
            check(&[Op::Handler(2, 1)]),
            Err(VerifyError::BadTarget { at: 1 })
        );
        assert_eq!(
            check(&[Op::Handler(1, 0), Op::Handler(1, 0)]),
            Err(VerifyError::BadDeclaration { at: 1 })
        );
    }

    #[test]
    fn an_invoke_lands_only_on_an_enter_with_the_same_arguments() {
        assert_eq!(
            check(&[Op::Invoke(2, 0), Op::Return, Op::Push(0), Op::Return]),
            Err(VerifyError::BadTarget { at: 0 })
        );
        assert_eq!(
            check(&[
                Op::Push(1),
                Op::Invoke(3, 1),
                Op::Return,
                Op::Enter(0),
                Op::Push(0),
                Op::Return,
            ]),
            Err(VerifyError::BadTarget { at: 1 })
        );
        assert_eq!(
            check(&[Op::Push(0), Op::Pop, Op::Jump(3)]),
            Err(VerifyError::BadTarget { at: 2 }),
            "a jump to just past the end has no target"
        );
        assert_eq!(
            check(&[Op::Invoke(9, 0), Op::Return]),
            Err(VerifyError::BadTarget { at: 0 })
        );
        assert_eq!(
            check(&[Op::JumpIfZero(9)]),
            Err(VerifyError::Underflow { at: 0 })
        );
        assert_eq!(
            check(&[Op::Push(0), Op::JumpIfZero(9)]),
            Err(VerifyError::BadTarget { at: 1 })
        );
        assert_eq!(
            verify(
                &bytes(
                    1,
                    &[
                        Op::Push(0),
                        Op::Push(0),
                        Op::Invoke(4, 2),
                        Op::Return,
                        Op::Enter(2)
                    ]
                ),
                1
            ),
            Err(VerifyError::BadLocal { at: 2 })
        );
        assert_eq!(
            verify(&bytes(1, &[Op::Enter(2), Op::Push(0), Op::Return]), 1),
            Err(VerifyError::BadLocal { at: 0 })
        );
    }

    #[test]
    fn rejects_constants_fields_and_params_that_do_not_exist() {
        assert_eq!(
            check(&[num(f64::INFINITY), Op::Return]),
            Err(VerifyError::BadConstant { at: 0 })
        );
        assert_eq!(
            check(&[num(f64::NAN), Op::Return]),
            Err(VerifyError::BadConstant { at: 0 })
        );
        assert_eq!(
            check(&[Op::LoadParam(0), Op::Return]),
            Err(VerifyError::BadField { at: 0 })
        );
        accepted(&[Op::Param(0), Op::LoadParam(0), Op::Return]);
        let scalar = [Op::Field(1, 0)];
        let list = [Op::Field(1, 4)];
        let field = |decl: &[Op], body: &[Op]| check(&[decl, body].concat());
        assert_eq!(
            field(&scalar, &[Op::LoadField(1), Op::Return]),
            Err(VerifyError::BadField { at: 1 })
        );
        assert_eq!(
            field(&list, &[Op::LoadField(0), Op::Return]),
            Err(VerifyError::BadField { at: 1 })
        );
        assert_eq!(
            field(
                &list,
                &[Op::Push(0), Op::StoreField(0), Op::Push(0), Op::Return]
            ),
            Err(VerifyError::BadField { at: 2 })
        );
        assert_eq!(
            field(&scalar, &[Op::Push(0), Op::ListGet(0), Op::Return]),
            Err(VerifyError::BadField { at: 2 })
        );
        assert_eq!(
            field(&scalar, &[Op::ListLen(0), Op::Return]),
            Err(VerifyError::BadField { at: 1 })
        );
        assert_eq!(
            field(
                &scalar,
                &[Op::Push(0), Op::ListPush(0), Op::Push(0), Op::Return]
            ),
            Err(VerifyError::BadField { at: 2 })
        );
        assert_eq!(
            field(
                &scalar,
                &[
                    Op::Push(0),
                    Op::Push(0),
                    Op::ListSet(0),
                    Op::Push(0),
                    Op::Return
                ]
            ),
            Err(VerifyError::BadField { at: 3 })
        );
        for width in [0, 2, 4] {
            assert_eq!(
                check(&[Op::Push(0), Op::Push(0), Op::TempGet(width), Op::Return]),
                Err(VerifyError::BadField { at: 2 }),
                "width {width}"
            );
        }
    }

    #[test]
    fn a_vec_field_takes_three_stack_values() {
        let vec = [Op::Field(5, 0)];
        assert_eq!(
            check(
                &[
                    &vec[..],
                    &[Op::Push(0), Op::StoreField(0), Op::Push(0), Op::Return]
                ]
                .concat()
            ),
            Err(VerifyError::Underflow { at: 2 })
        );
        assert_eq!(
            check(&[&vec[..], &[Op::LoadField(0), Op::Return]].concat()),
            Err(VerifyError::ReturnDepth { at: 2 })
        );
    }

    #[test]
    fn decodes_and_encodes_every_op() {
        let mut code = vec![Op::Push(0), Op::Return];
        code.extend([
            Op::Push(-5),
            Op::Pop,
            Op::Add,
            Op::Sub,
            Op::Mul,
            Op::Lt,
            Op::Eq,
            Op::Load(1),
            Op::Store(1),
            Op::Jump(3),
            Op::JumpIfZero(4),
            Op::Call(2),
            Op::Return,
            num(-2.5),
            Op::Enter(1),
            Op::Invoke(300, 2),
            Op::Dup,
            Op::Swap,
            Op::Not,
            Op::Div,
            Op::Rem,
            Op::Neg,
            Op::Le,
            Op::NumAdd,
            Op::NumSub,
            Op::NumMul,
            Op::NumDiv,
            Op::NumRem,
            Op::NumNeg,
            Op::NumLt,
            Op::NumLe,
            Op::NumEq,
            Op::ToNum,
            Op::ToInt,
            Op::LoadParam(3),
            Op::LoadField(258),
            Op::StoreField(259),
            Op::ListGet(260),
            Op::ListSet(261),
            Op::ListLen(262),
            Op::ListPush(263),
            Op::TempLen,
            Op::TempGet(3),
        ]);
        let b = bytes(2, &code);
        let m = verify(&b, 1).unwrap();
        assert_eq!(m.code, code);
        assert_eq!(encode(&m), b);
        for len in 0..b.len() {
            assert!(verify(&b[..len], 1).is_err(), "cut to {len} bytes");
        }
    }

    #[test]
    fn int_arithmetic_saturates_at_i32() {
        let max = i64::from(i32::MAX);
        let min = i64::from(i32::MIN);
        let bin = |a: i32, b: i32, op: Op| value(&[Op::Push(a), Op::Push(b), op, Op::Return]);
        assert_eq!(bin(i32::MAX, 1, Op::Add), max);
        assert_eq!(bin(i32::MIN, 1, Op::Sub), min);
        assert_eq!(bin(i32::MAX, 2, Op::Mul), max);
        assert_eq!(bin(i32::MIN, 2, Op::Mul), min);
        assert_eq!(bin(2, 3, Op::Add), 5);
        assert_eq!(bin(2, 3, Op::Sub), -1);
        assert_eq!(bin(-4, 3, Op::Mul), -12);
        assert_eq!(bin(7, 2, Op::Div), 3);
        assert_eq!(bin(-7, 2, Op::Div), -3);
        assert_eq!(bin(7, 0, Op::Div), 0, "x / 0 = 0");
        assert_eq!(bin(i32::MIN, -1, Op::Div), max);
        assert_eq!(bin(7, 3, Op::Rem), 1);
        assert_eq!(bin(-7, 3, Op::Rem), -1);
        assert_eq!(bin(7, 0, Op::Rem), 0);
        assert_eq!(bin(1, 2, Op::Lt), 1);
        assert_eq!(bin(2, 2, Op::Lt), 0);
        assert_eq!(bin(2, 2, Op::Le), 1);
        assert_eq!(bin(3, 2, Op::Le), 0);
        assert_eq!(bin(2, 2, Op::Eq), 1);
        assert_eq!(bin(2, 3, Op::Eq), 0);
        let un = |a: i32, op: Op| value(&[Op::Push(a), op, Op::Return]);
        assert_eq!(un(i32::MIN, Op::Neg), max);
        assert_eq!(un(5, Op::Neg), -5);
        assert_eq!(un(0, Op::Not), 1);
        assert_eq!(un(5, Op::Not), 0);
        assert_eq!(value(&[Op::Push(3), Op::Dup, Op::Mul, Op::Return]), 9);
        assert_eq!(
            value(&[Op::Push(1), Op::Push(2), Op::Swap, Op::Sub, Op::Return]),
            1
        );
        assert_eq!(value(&[Op::Push(2), Op::Push(1), Op::Pop, Op::Return]), 2);
    }

    #[test]
    fn num_arithmetic_is_totalised() {
        let bin = |a: f64, b: f64, op: Op| num_value(&[num(a), num(b), op, Op::Return]);
        assert_eq!(bin(0.5, 0.25, Op::NumAdd), 0.75);
        assert_eq!(bin(0.5, 0.25, Op::NumSub), 0.25);
        assert_eq!(bin(1.5, -2.0, Op::NumMul), -3.0);
        assert_eq!(bin(3.0, 4.0, Op::NumDiv), 0.75);
        assert_eq!(bin(3.0, 0.0, Op::NumDiv), 0.0, "x / 0 = 0");
        assert_eq!(bin(7.5, 2.0, Op::NumRem), 1.5);
        assert_eq!(bin(-7.5, 2.0, Op::NumRem), -1.5);
        assert_eq!(bin(7.5, 0.0, Op::NumRem), 0.0);
        assert_eq!(bin(1e8, 100.0, Op::NumMul), 1e9, "results clamp to 1e9");
        assert_eq!(bin(-1e8, 100.0, Op::NumMul), -1e9);
        assert_eq!(bin(1e9, 1e9, Op::NumAdd), 1e9);
        let cmp = |a: f64, b: f64, op: Op| value(&[num(a), num(b), op, Op::Return]);
        assert_eq!(cmp(0.5, 0.75, Op::NumLt), 1);
        assert_eq!(cmp(0.75, 0.75, Op::NumLt), 0);
        assert_eq!(cmp(0.75, 0.75, Op::NumLe), 1);
        assert_eq!(cmp(1.0, 0.75, Op::NumLe), 0);
        assert_eq!(cmp(0.75, 0.75, Op::NumEq), 1);
        assert_eq!(cmp(0.75, 0.5, Op::NumEq), 0);
        assert_eq!(cmp(-0.0, 0.0, Op::NumEq), 1, "-0 reads as +0");
        assert_eq!(
            value(&[num(0.0), Op::NumNeg, Op::Return]),
            0,
            "-0 becomes +0, bit for bit"
        );
        assert_eq!(value(&[num(-0.0), Op::Return]), 0);
        assert_eq!(num_value(&[num(2.0), Op::NumNeg, Op::Return]), -2.0);
        assert_eq!(num_value(&[num(5e9), Op::Return]), 1e9);
        assert_eq!(num_value(&[num(-5e9), Op::Return]), -1e9);
    }

    #[test]
    fn converts_between_int_and_num_towards_zero() {
        let to_int = |x: f64| value(&[num(x), Op::ToInt, Op::Return]);
        assert_eq!(to_int(2.9), 2);
        assert_eq!(to_int(-2.9), -2);
        assert_eq!(to_int(0.25), 0);
        assert_eq!(to_int(-0.75), 0);
        assert_eq!(to_int(7.0), 7);
        assert_eq!(to_int(1e9), 1_000_000_000);
        assert_eq!(to_int(-1e9), -1_000_000_000);
        assert_eq!(to_int(123_456.5), 123_456);
        assert_eq!(num_value(&[Op::Push(-7), Op::ToNum, Op::Return]), -7.0);
        assert_eq!(
            num_value(&[Op::Push(i32::MAX), Op::ToNum, Op::Return]),
            1e9,
            "an int past the num range clamps to 1e9"
        );
    }

    #[test]
    fn locals_hold_values_between_ops() {
        assert_eq!(
            value(&[
                Op::Push(4),
                Op::Store(1),
                Op::Push(5),
                Op::Store(0),
                Op::Load(1),
                Op::Load(0),
                Op::Sub,
                Op::Return,
            ]),
            -1
        );
    }

    #[test]
    fn the_pure_api_calls_compute_from_their_arguments() {
        let call = |args: &[Op], id: u16| {
            let mut code = args.to_vec();
            code.extend([Op::Call(id), Op::Return]);
            num_value(&code)
        };
        assert_eq!(
            value(&[Op::Push(3), Op::Push(-1), Op::Call(2), Op::Return]),
            -1
        );
        assert_eq!(
            value(&[Op::Push(3), Op::Push(-1), Op::Call(3), Op::Return]),
            3
        );
        assert_eq!(call(&[num(16.0)], 63), 4.0);
        assert_eq!(call(&[num(-4.0)], 63), 0.0, "sqrt of a negative is 0");
        assert_eq!(call(&[num(-2.5)], 64), 2.5);
        assert_eq!(call(&[num(-2.5)], 65), -3.0);
        assert_eq!(call(&[num(2.75)], 65), 2.0);
        assert_eq!(call(&[num(3.0), num(-1.0)], 66), -1.0);
        assert_eq!(call(&[num(3.0), num(-1.0)], 67), 3.0);
        assert_eq!(call(&[num(5.0), num(0.0), num(2.0)], 68), 2.0);
        assert_eq!(call(&[num(-5.0), num(0.0), num(2.0)], 68), 0.0);
        assert_eq!(call(&[num(1.5), num(0.0), num(2.0)], 68), 1.5);
        assert_eq!(call(&[num(0.0)], 61), 0.0);
        assert_eq!(call(&[num(0.0)], 62), 1.0);
        assert_eq!(call(&[], 58), 1.0 / 60.0, "a step is 1/60 s");
        let three = |x: f64, y: f64, z: f64| [num(x), num(y), num(z)];
        assert_eq!(call(&three(3.0, 4.0, 0.0), 55), 5.0);
        assert_eq!(
            call(&[three(1.0, 1.0, 0.0), three(4.0, 5.0, 0.0)].concat(), 50),
            5.0
        );
        // A vec result is three values with x deepest; each case reads one of them.
        let vec_x = |args: &[Op], id: u16| {
            let mut code = args.to_vec();
            code.extend([Op::Call(id), Op::Pop, Op::Pop, Op::Return]);
            num_value(&code)
        };
        let vec_y = |args: &[Op], id: u16| {
            let mut code = args.to_vec();
            code.extend([Op::Call(id), Op::Pop, Op::Swap, Op::Pop, Op::Return]);
            num_value(&code)
        };
        let vec_z = |args: &[Op], id: u16| {
            let mut code = args.to_vec();
            code.extend([
                Op::Call(id),
                Op::Store(0),
                Op::Pop,
                Op::Pop,
                Op::Load(0),
                Op::Return,
            ]);
            num_value(&code)
        };
        let a = three(1.0, 2.0, 3.0);
        let b = three(10.0, 20.0, 30.0);
        let ab = [a, b].concat();
        assert_eq!(vec_x(&a, 49), 1.0);
        assert_eq!(vec_y(&a, 49), 2.0);
        assert_eq!(vec_z(&a, 49), 3.0);
        assert_eq!(vec_x(&ab, 52), 11.0);
        assert_eq!(vec_y(&ab, 52), 22.0);
        assert_eq!(vec_z(&ab, 53), -27.0);
        assert_eq!(vec_y(&[&a[..], &[num(-2.0)]].concat(), 54), -4.0);
        let lerp = [&a[..], &b[..], &[num(0.5)]].concat();
        assert_eq!(vec_x(&lerp, 51), 5.5);
        assert_eq!(vec_z(&lerp, 51), 16.5);
    }

    #[test]
    fn the_step_call_reads_the_step_being_run() {
        let m = accepted(&[Op::Call(1), Op::Return]);
        assert_eq!(run(&m, FUEL, 41).unwrap().0, 41);
    }

    #[test]
    fn a_call_through_a_need_the_module_did_not_declare_faults() {
        let need = |decls: &[Op], body: &[Op]| {
            let m = accepted(&[decls, body].concat());
            run(&m, FUEL, 0)
        };
        let get = [Op::Push(0), Op::Push(0), Op::Call(10), Op::Return];
        assert_eq!(need(&[], &get), Err(RunError::Need { at: 2, api: 10 }));
        assert_eq!(
            need(&[Op::Need(2, 1)], &get[..]),
            Err(RunError::Need { at: 3, api: 10 }),
            "a slot need doesn't serve a stat call"
        );
        assert!(need(&[Op::Need(1, 1)], &get).is_ok());
        let set = [
            Op::Push(0),
            Op::Push(0),
            num(1.0),
            Op::Call(12),
            Op::Push(0),
            Op::Return,
        ];
        assert_eq!(
            need(&[Op::Need(1, 1)], &set),
            Err(RunError::Need { at: 4, api: 12 }),
            "read access doesn't allow a set"
        );
        assert!(need(&[Op::Need(1, 4)], &set).is_ok());
        let past = [Op::Push(1), Op::Push(0), Op::Call(10), Op::Return];
        assert_eq!(
            need(&[Op::Need(1, 1)], &past),
            Err(RunError::Need { at: 3, api: 10 })
        );
        let negative = [Op::Push(-1), Op::Push(0), Op::Call(10), Op::Return];
        assert_eq!(
            need(&[Op::Need(1, 1)], &negative),
            Err(RunError::Need { at: 3, api: 10 })
        );
        let say = [
            Op::Push(0),
            Op::Push(0),
            Op::Push(0),
            Op::Push(0),
            Op::Push(0),
            Op::Call(31),
            Op::Push(0),
            Op::Return,
        ];
        assert_eq!(need(&[], &say), Err(RunError::Need { at: 5, api: 31 }));
        assert!(need(&[Op::Say(99)], &say).is_ok());
    }

    #[test]
    fn state_fields_store_and_load_each_element_kind() {
        let field = |elem: u8, store: &[Op], load: &[Op]| {
            let mut code = vec![Op::Field(elem, 0)];
            code.extend_from_slice(store);
            code.push(Op::StoreField(0));
            code.push(Op::LoadField(0));
            code.extend_from_slice(load);
            code.push(Op::Return);
            value(&code)
        };
        assert_eq!(field(1, &[Op::Push(-3)], &[]), -3);
        assert_eq!(as_num(field(2, &[num(0.75)], &[])), 0.75);
        assert_eq!(field(3, &[Op::Push(5)], &[]), 1, "a bool stores as 0 or 1");
        assert_eq!(field(3, &[Op::Push(0)], &[]), 0);
        assert_eq!(field(4, &[Op::Push(-1)], &[]), -1, "no entity stays none");
        assert_eq!(field(4, &[Op::Push(12)], &[]), 12);
        let v = [num(1.5), num(-2.0), num(0.25)];
        assert_eq!(as_num(field(5, &v, &[Op::Pop, Op::Pop])), 1.5);
        assert_eq!(as_num(field(5, &v, &[Op::Pop, Op::Swap, Op::Pop])), -2.0);
        assert_eq!(
            as_num(field(5, &v, &[Op::Store(0), Op::Pop, Op::Pop, Op::Load(0)])),
            0.25
        );
        assert_eq!(
            value(&[Op::Field(1, 0), Op::LoadField(0), Op::Return]),
            0,
            "a field starts at zero"
        );
    }

    #[test]
    fn each_field_keeps_its_own_words() {
        let full = |decls: &[Op], last: Op| {
            let mut code = decls.to_vec();
            code.extend([
                Op::Push(5),
                Op::ListPush(0),
                Op::Push(6),
                Op::ListPush(0),
                Op::Push(-9),
                last,
                Op::Push(1),
                Op::ListGet(0),
                Op::Push(0),
                Op::ListGet(0),
                Op::Push(10),
                Op::Mul,
                Op::Add,
                Op::ListLen(0),
                Op::Push(100),
                Op::Mul,
                Op::Add,
                Op::Return,
            ]);
            value(&code)
        };
        assert_eq!(
            full(&[Op::Field(1, 2), Op::Field(1, 0)], Op::StoreField(1)),
            256
        );
        assert_eq!(
            full(&[Op::Field(1, 2), Op::Field(1, 3)], Op::ListPush(1)),
            256
        );
    }

    #[test]
    fn a_param_reads_as_its_declared_value() {
        assert_eq!(
            num_value(&[
                Op::Param(0.5f64.to_bits()),
                Op::Param(2.5f64.to_bits()),
                Op::LoadParam(1),
                Op::Return,
            ]),
            2.5
        );
    }

    #[test]
    fn a_list_grows_to_its_capacity_and_faults_past_it() {
        let list = |body: &[Op]| {
            let mut code = vec![Op::Field(1, 4), Op::Field(5, 2)];
            code.extend_from_slice(body);
            run(&accepted(&code), FUEL, 0).map(|(v, _)| v)
        };
        assert_eq!(list(&[Op::ListLen(0), Op::Return]), Ok(0));
        assert_eq!(
            list(&[Op::Push(7), Op::ListPush(0), Op::ListLen(0), Op::Return]),
            Ok(1)
        );
        assert_eq!(
            list(&[
                Op::Push(7),
                Op::ListPush(0),
                Op::Push(2),
                Op::Push(9),
                Op::ListSet(0),
                Op::ListLen(0),
                Op::Return,
            ]),
            Ok(3),
            "a set past the length grows the list to that index"
        );
        assert_eq!(
            list(&[
                Op::Push(7),
                Op::ListPush(0),
                Op::Push(8),
                Op::ListPush(0),
                Op::Push(1),
                Op::ListGet(0),
                Op::Return,
            ]),
            Ok(8)
        );
        assert_eq!(
            list(&[
                Op::Push(1),
                Op::Push(9),
                Op::ListSet(0),
                Op::Push(0),
                Op::Push(4),
                Op::ListSet(0),
                Op::ListLen(0),
                Op::Return,
            ]),
            Ok(2),
            "a set inside the length leaves it alone"
        );
        let mut five = Vec::new();
        for n in 0..5 {
            five.extend([Op::Push(n), Op::ListPush(0)]);
        }
        five.extend([Op::Push(0), Op::Return]);
        assert_eq!(list(&five), Err(RunError::Overflow { at: 11 }));
        assert_eq!(
            list(&[Op::Push(4), Op::ListGet(0), Op::Return]),
            Err(RunError::Overflow { at: 3 })
        );
        assert_eq!(
            list(&[Op::Push(-1), Op::ListGet(0), Op::Return]),
            Err(RunError::Overflow { at: 3 })
        );
        assert_eq!(
            list(&[
                Op::Push(4),
                Op::Push(1),
                Op::ListSet(0),
                Op::Push(0),
                Op::Return
            ]),
            Err(RunError::Overflow { at: 4 })
        );
        let vecs = list(&[
            Op::Push(1),
            num(1.5),
            num(2.5),
            num(3.5),
            Op::ListSet(1),
            Op::Push(1),
            Op::ListGet(1),
            Op::Pop,
            Op::Swap,
            Op::Pop,
            Op::Return,
        ]);
        assert_eq!(vecs.map(as_num), Ok(2.5));
    }

    #[test]
    fn reading_a_returned_list_past_its_end_faults() {
        let read = |index: Op, width: u8| {
            let m = accepted(&[
                Op::Push(0),
                Op::Call(56),
                index,
                Op::TempGet(width),
                Op::Return,
            ]);
            run(&m, FUEL, 0)
        };
        assert_eq!(read(Op::Push(0), 1), Err(RunError::Overflow { at: 3 }));
        assert_eq!(read(Op::Push(-1), 1), Err(RunError::Overflow { at: 3 }));
        assert_eq!(
            read(Op::Push(i32::MAX), 1),
            Err(RunError::Overflow { at: 3 })
        );
        let length = accepted(&[Op::Push(0), Op::Call(56), Op::TempLen, Op::Return]);
        assert_eq!(run(&length, FUEL, 0).map(|(v, _)| v), Ok(0));
    }

    #[test]
    fn fuel_is_one_per_op_plus_each_calls_cost() {
        let code = [
            Op::Push(3),
            Op::Push(4),
            Op::Call(2),
            num(9.0),
            Op::Call(63),
            Op::Pop,
            Op::Return,
        ];
        let m = accepted(&code);
        let used = cost(&code);
        assert_eq!(run(&m, FUEL, 0), Ok((3, used)));
        assert_eq!(run(&m, used, 0), Ok((3, used)), "exactly enough fuel runs");
        assert!(matches!(
            run(&m, used - 1, 0),
            Err(RunError::OutOfFuel { .. })
        ));
        let spin = accepted(&[Op::Jump(0)]);
        assert!(matches!(
            run(&spin, 500, 0),
            Err(RunError::OutOfFuel { .. })
        ));
    }

    #[test]
    fn a_branch_costs_only_the_ops_it_runs() {
        let branch = |cond: i32| {
            let code = [
                Op::Push(cond),
                Op::JumpIfZero(6),
                Op::Push(1),
                Op::Push(2),
                Op::Add,
                Op::Return,
                Op::Push(7),
                Op::Return,
            ];
            run(&accepted(&code), FUEL, 0).unwrap()
        };
        assert_eq!(branch(0), (7, 4));
        assert_eq!(branch(1), (3, 6));
    }

    /// f(n) calls itself n more times: `if n == 0 return 0; return f(n - 1)`.
    fn recursion(n: i32) -> Result<(i64, u32), RunError> {
        let m = verify(
            &bytes(
                1,
                &[
                    Op::Push(n),
                    Op::Invoke(3, 1),
                    Op::Return,
                    Op::Enter(1),
                    Op::Load(0),
                    Op::JumpIfZero(11),
                    Op::Load(0),
                    Op::Push(1),
                    Op::Sub,
                    Op::Invoke(3, 1),
                    Op::Return,
                    Op::Push(5),
                    Op::Return,
                ],
            ),
            1,
        )
        .unwrap();
        run(&m, FUEL, 0)
    }

    #[test]
    fn calls_nest_sixteen_deep_and_no_deeper() {
        assert_eq!(recursion(0).map(|(v, _)| v), Ok(5));
        assert_eq!(recursion(15).map(|(v, _)| v), Ok(5));
        assert_eq!(recursion(16), Err(RunError::Depth { at: 9 }));
        let (_, one) = recursion(1).unwrap();
        let (_, two) = recursion(2).unwrap();
        assert_eq!(two - one, 8, "each level runs the same eight ops");
    }

    #[test]
    fn a_function_returns_its_value_to_the_caller_and_keeps_the_callers_locals() {
        let m = verify(
            &bytes(
                2,
                &[
                    Op::Push(10),
                    Op::Store(1),
                    Op::Push(3),
                    Op::Push(4),
                    Op::Invoke(8, 2),
                    Op::Load(1),
                    Op::Add,
                    Op::Return,
                    Op::Enter(2),
                    Op::Push(99),
                    Op::Store(1),
                    Op::Load(0),
                    Op::Push(10),
                    Op::Mul,
                    Op::Return,
                ],
            ),
            1,
        )
        .unwrap();
        assert_eq!(run(&m, FUEL, 0).map(|(v, _)| v), Ok(40));
    }
}
