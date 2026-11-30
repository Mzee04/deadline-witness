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

5. **Protected verdict code.** Applies to `src/core/verdict.ts`, `src/core/intersect.ts`, and `src/core/types.ts`. Changes need a test for every changed branch and a human review (see `.github/CODEOWNERS`). Why: these files decide outcomes and the request shapes they depend on.

## Quality gate

A coding task is not done until all of the following hold:

- A finding is **valid** unless the human has rejected it.
- Every valid High or Medium Qodo finding of any type (Bug, Rule violation, Requirement gap) is fixed, except when the fix would change `src/core/verdict.ts`, `src/core/intersect.ts`, or `src/core/types.ts`. Those files need a human review (Rule 5) before the change is made. Report such findings and wait; the task is not done until that review happens.
- Every High or Medium finding that is not fixed must be listed in the report with a reason. The human must confirm each dismissal before the task is done.
- Every Low finding is reported to the human. Low rule violations stay unchanged unless the human asks otherwise.
- `npm run verify` is re-run after the fixes, and a Qodo review is re-run on the updated code. For a pull request, the latest finished review must cover the current head commit.
- If a High or Medium finding remains, checks fail, or two fix rounds make no progress, report the task as not done and explain the blocker.

## What is enforced

Protected files are `src/core/verdict.ts`, `src/core/intersect.ts`, and `src/core/types.ts`.

- **CODEOWNERS** lists only those three files (no catch-all). GitHub will *request* a review from @Mzee04 when they change. Required code-owner approval is **not** turned on: the only maintainer cannot approve their own pull requests, so that setting would block every merge.
- **Branch ruleset `protect-main`** ([ruleset 28410267](https://github.com/Mzee04/deadline-witness/rules/28410267), enforced on `main`): changes must go through a pull request, and the GitHub Actions check named `test` must pass. Approving reviews are not required. The repository admin can bypass the ruleset in an emergency; ordinary pull-request merges still wait for `test`.
- **CI** (`npm run verify` in this repository) fails if CODEOWNERS or this file drop a protected path.
- **Policy** (this file, Rule 5 and the quality gate) still requires a human review before High or Medium findings are fixed by changing a protected file.

## Qodo review

Reviewer instructions live in `.pr_agent.toml` at the repository root, under `[review_agent]`, using the documented `issues_user_guidelines` and `compliance_user_guidelines` keys. They tell Qodo to respect Rule 5 and to focus on verdict, export, cache, and UI-freeze correctness. When a non-protected helper documents test-only inspection hooks so tests can prove a cache stays bounded, those hooks are intentional; the instructions must not claim such hooks exist unless the code on the default branch has them.

These instructions cannot waive Rule 5. Changing `.pr_agent.toml` does not remove the need for tests and a human review of the protected engine files. CODEOWNERS stays limited to those three engine files, which is also what the protected-path tests enforce.

## Factory trigger

The script `scripts/factory-trigger.mjs` polls this repository for open issues labeled `ready-for-agent`. When it finds one, it reads this file and the issue body, runs `npm run verify` after the change is on a branch, opens a pull request with `Closes #<n>`, watches for a Qodo review, and stops for a human merge. It retries confirmed High or Medium findings at most twice (`MAX_RETRIES = 2`). It does not merge.
