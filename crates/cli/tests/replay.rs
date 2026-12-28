//! `wbx replay <recipe.json> <tape>` (build-plan.md D1 as amended, abi-v1.md 11.6): traces the
//! tape through the native host, prints each step's `hash64` as `<step> <hex>`, and fails when
//! the tape is refused or its final hash differs from the replay's.

#[cfg(test)]
mod replay {
    use std::path::{Path, PathBuf};
    use std::process::{Command, Output};

    const SKELETON: &str = include_str!("../../../harness/corpus/recipes/skeleton.json");

    fn recipe() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../harness/corpus/recipes/skeleton.json")
    }

    fn wbx(args: &[&Path]) -> Output {
        let mut command = Command::new(env!("CARGO_BIN_EXE_wbx"));
        command.arg("replay");
        command.args(args);
        command.output().unwrap()
    }

    // Seat 0 joins and holds one Pad for three steps, and the straight run's hashes beside it.
    fn three_steps() -> (Vec<u8>, Vec<u64>, [u8; 32]) {
        let binary = engine::recipe_binary(SKELETON).unwrap();
        let fresh = sim::Game::load(&binary, 11).unwrap();
        let mut tape = sim::Tape::new(&fresh);
        let mut straight = fresh.clone();
        straight.seat_event(0, sim::JOIN, 0).unwrap();
        let mut pad = vec![0; 16];
        pad[0] = 1;
        pad[4] = 90;
        let mut hashes = Vec::new();
        for n in 0..3 {
            straight.pads_mut().copy_from_slice(&pad);
            straight.step(1);
            hashes.push(straight.hash64());
            tape.steps.push(sim::TapeStep {
                events: if n == 0 {
                    vec![sim::TapeEvent {
                        seat: 0,
                        kind: sim::JOIN,
                        arg: 0,
                    }]
                } else {
                    vec![]
                },
                pads: pad.clone(),
            });
        }
        (tape.encode(), hashes, straight.hash256())
    }

    fn with_final_hash(tape: &[u8], hash: [u8; 32]) -> Vec<u8> {
        let mut out = tape[..tape.len() - 1].to_vec();
        out.push(1);
        out.extend_from_slice(&hash);
        out
    }

    #[test]
    fn prints_each_steps_hash_and_fails_on_a_refused_tape() {
        let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("wbx-replay");
        std::fs::create_dir_all(&dir).unwrap();
        let (tape, hashes, end) = three_steps();
        let expected = format!(
            "0 {:016x}\n1 {:016x}\n2 {:016x}\n",
            hashes[0], hashes[1], hashes[2]
        );

        let good = dir.join("good.tape");
        std::fs::write(&good, with_final_hash(&tape, end)).unwrap();
        let out = wbx(&[&recipe(), &good]);
        assert!(out.status.success());
        assert_eq!(String::from_utf8(out.stdout).unwrap(), expected);

        let wrong = dir.join("wrong.tape");
        std::fs::write(&wrong, with_final_hash(&tape, [0; 32])).unwrap();
        let out = wbx(&[&recipe(), &wrong]);
        assert!(!out.status.success());
        assert_eq!(String::from_utf8(out.stdout).unwrap(), expected);

        let bad = dir.join("bad.tape");
        std::fs::write(&bad, &tape[..20]).unwrap();
        let out = wbx(&[&recipe(), &bad]);
        assert!(!out.status.success());
        assert_eq!(out.stdout, [] as [u8; 0]);

        let out = wbx(&[&recipe()]);
        assert!(!out.status.success());
    }
}
