---
name: report-regression
description: >
  Compare a DeadlineWitness report and its JSON/text export against the packed
  regression fixtures. Use when changing the verdict engine, report shape, or
  export helpers, when adding a known case, or when a saved report disagrees
  with decide().
---

# Report regression

A report export must match what the engine just computed. The files in `fixtures/regression/` are golden cases: the input case, the expected `decide()` report, and the exact JSON and text exports. Do not edit an expected report or export to make a failing test pass if the engine behaviour changed unintentionally. Fix the engine or the export helper, or add a new fixture if the product behaviour is meant to change.

## When to use this skill

- A change touches `src/core/verdict.ts`, `src/core/intersect.ts`, `src/core/types.ts`, or the export helpers in `public/display.js`.
- You are adding a known case that should not regress.
- A downloaded report looks different from the on-screen verdict or window.

## Inputs and context

- Work from the repository root.
- Node 22+ and `npm ci` (or an already-installed `node_modules`).
- Fixtures live in `fixtures/regression/*.json`. Each file has `name`, `case`, `expected`, `exportJson`, and `exportText`.
- Helpers: `exportReportJson` and `exportReportText` in `public/display.js`.
- The checks live in `test/regression.test.ts` and `test/display.test.ts`, and run as part of `npm run verify`.

## Stop and request input

Stop and ask before continuing if:

- `npm ci` or `npm run verify` cannot run (missing Node, network, or a toolchain error).
- A fixture is missing and you do not have an agreed case to add.
- A failure would require changing a protected engine file (`src/core/verdict.ts`, `src/core/intersect.ts`, or `src/core/types.ts`) in a way that needs a human review you do not have.

## Procedure

1. From the repository root, run:

   ```bash
   npx vitest run test/regression.test.ts test/display.test.ts
   ```

2. If a fixture fails, compare `decide(fixture.case)` with `fixture.expected`, then compare `exportReportJson` / `exportReportText` with the stored export strings. Record the differing fields (verdict, window, notes, assumptions, conflicts, wouldSettle, or export text).

3. To add a fixture, write a `case`, compute `expected` with `decide(case)`, store `exportJson` and `exportText` from the helpers, and save `fixtures/regression/<name>.json`. Re-run the command in step 1.

## Expected result

Every packed fixture matches `decide()` and the current export helpers. A change that shifts a verdict, window, note, or export text fails this check.

## Evidence to save

- The Vitest command and its output.
- For a failure: the fixture name, the mismatched fields, and whether the engine or the export helper was at fault.
