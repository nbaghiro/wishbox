Findings that didn't block a unit's review, kept for a later unit or a cleanup pass, one section per unit.

## SCH-3

- No test reaches an ECMAScript tie case where Rust's last digit is 1, 5, 7 or 9, so the cargo mutants survivors 'replace % with /' and 'replace - with /' at crates/schema/src/hash.rs:246 stay alive; a vector for that case would pin the rule (the 'replace - with +' survivor there is equivalent).
- without_pack_hash at hash.rs:457 survives 'match guard key == "worldPack" with true' because no test pins a non-worldPack object in pins that carries a hash key; a sim-edit case for another object pin would close it.
- The even-candidate fallback at hash.rs:258 and the non-object pins branch at hash.rs:451 are uncovered; both are defensive paths and could get a direct test or be simplified.
- The e2e flows suite uses the fixed port 8479 shared across worktrees, so concurrent reviews fail it with 'is already used'; a per-checkout port or a lock belongs to the harness lane (HAR), not SCH-3.
- The commit tier reports every Rust suite red when ~/.cargo/bin is not on PATH, not 'not run'; validate.ts could detect a missing cargo and report the suites as not run, in the HAR lane.
- The wishbox/review-config/1, wishbox/sim-review-key/1 and wishbox/look-review-key/1 tags are named by no spec; Naib should confirm them as the pre-flight question asked, and build-plan.md 3.3 should record them.
- Re-review on cross-build certification (the second half of the D13 row) remains LUM-8's test.
