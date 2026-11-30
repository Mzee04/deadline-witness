# AGENTS.md: DeadlineWitness

DeadlineWitness combines uncertain timestamp evidence into a verdict (ON_TIME, LATE, INCONCLUSIVE or CONTRADICTORY) against a deadline.

## Setup and verification

- Install: `npm ci` (Node 22 or later)
- Verify: `npm run verify` (typecheck plus Vitest). It must pass before a pull request is opened.
- Run: `npm run dev`, then `POST /api/verdict`.

## Rules

1. **No silent rounding.** Applies to `src/core/**`. Keep times as epoch milliseconds and skew as exact seconds. Never round to minutes. Why: a one-second rounding can flip a verdict at the deadline.

2. **Deadline is inclusive.** Applies to `src/core/verdict.ts` and its tests. An instant equal to the deadline is ON_TIME, and LATE needs an instant strictly after it. Why: this matches how contest rules say "by 23:59:59", and an edge-case test protects it.

3. **Uncertainty widens, never narrows.** Applies to `src/core/intersect.ts`. Skew may only widen an observation's interval. Narrowing comes only from intersecting several observations. Why: a tool that guesses tighter than the evidence gives false certainty.

4. **Contradictions are reported, not hidden.** Applies to the core and the API. When the intervals don't overlap, return CONTRADICTORY with the conflicting pair. Never drop an observation to force a verdict. Why: in a dispute, the conflict is the evidence.

5. **Protected verdict code.** Applies to `src/core/verdict.ts` and `src/core/intersect.ts`. Changes need a test for every changed branch and a human review (see `.github/CODEOWNERS`). Why: these files decide outcomes.
