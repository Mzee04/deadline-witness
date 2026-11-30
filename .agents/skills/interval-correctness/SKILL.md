---
name: interval-correctness
description: >
  Run the DeadlineWitness interval-engine property tests and interpret a failure.
  Use when changing src/core/intersect.ts, src/core/verdict.ts, or src/core/types.ts,
  when a verdict or window looks order-dependent, when tightening or loosening skew,
  or when conflict detection might miss a case that has no common intersection.
---

# Interval correctness

These properties are invariants of the verdict engine. Do not weaken a failing property to make the suite pass. If a property fails, the engine is wrong or the test fixture is invalid — fix the engine or fix the generator, then rerun.

## When to use this skill

- A change touches `src/core/intersect.ts`, `src/core/verdict.ts`, or `src/core/types.ts`.
- You need to check that evidence order, added consistent observations, extra clock error, or pairwise conflicts still behave correctly.

## Inputs and context

- Work from the repository root.
- Node 22+ and `npm ci` (or an already-installed `node_modules`).
- The properties live in `test/properties.test.ts` and run as part of `npm run verify`.
- Protected files (see `AGENTS.md` Rule 5) need a test for every changed branch and a human review.

## Stop and request input

Stop and ask before continuing if:

- `npm ci` or `npm run test:properties` cannot run (missing Node, network, or a toolchain error).
- A property fails and the fix would change protected engine files in a way that needs a human review you do not have.
- You believe a property itself is incorrectly specified. Do not delete or loosen it without agreement.

## Procedure

1. From the repository root, run:

   ```bash
   npm run test:properties
   ```

   If dependencies are missing, run `npm ci` first, then rerun the command.

2. If the tests pass, record the command, the number of tests, and that all four properties held:

   - Evidence order does not change the verdict or the possible window.
   - Adding a consistent observation never widens the window.
   - Increasing skew never produces a firmer `ON_TIME` or `LATE` verdict, and never flips `ON_TIME` and `LATE`.
   - If every pair of intervals overlaps, the whole set has a common intersection (1-D Helly), so pairwise conflict detection is complete.

3. If a property fails, do not mark the task done. Capture the counterexample from the Vitest / fast-check output (seed, the generated case, expected vs actual). Replay the case with `decide` or `intersectAll` in a focused test if that helps. Identify whether the engine violated the invariant or the generator produced an invalid case (for example a non-unique ID or a sub-millisecond skew).

4. Fix the engine or the generator. Do not reduce `numRuns`, skip the test, or change the invariant to hide the failure.

5. Rerun `npm run test:properties`, then `npm run verify`. Save the passing output as evidence.

## Expected result

`npm run test:properties` exits 0. Each of the four invariants has at least one passing property test. No property is skipped.

## Evidence to save

- The exact command and its exit code.
- The Vitest summary (files and tests passed), or the full counterexample on failure.
- After a fix: the replay of the counterexample and the new passing run.
