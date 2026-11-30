# DeadlineWitness

Was it on time?

DeadlineWitness takes everyday timestamp evidence — an email `Date:` header, a clock in a screenshot, a git commit time, a server receipt — each with its own clock-error bound. It works out the window in which the submission could really have happened, then compares that window with a deadline.

## Verdicts

- `ON_TIME`: every possible instant is at or before the deadline (the deadline is inclusive).
- `LATE`: every possible instant is after the deadline.
- `INCONCLUSIVE`: the window straddles the deadline.
- `CONTRADICTORY`: the evidence cannot all be true at once. The conflicting pairs are listed, not hidden.

The product is city-neutral: it reasons about instants and named time zones, not about a particular grid or city.

## Setup

Requires Node 22 or later.

```bash
npm ci
```

## Verify

```bash
npm run verify
```

This runs the TypeScript check and the Vitest suite. Both must pass.

## Run

```bash
npm run dev
```

Then open http://localhost:8787 or `POST /api/verdict` with a JSON case:

```json
{
  "deadline": "2026-12-02T23:59:59-08:00",
  "observations": [
    { "id": "email", "kind": "email_header", "at": "2026-12-03T07:58:00Z", "skewSeconds": 120 },
    { "id": "server", "kind": "server_receipt", "at": "2026-12-03T07:59:10Z", "skewSeconds": 5 }
  ]
}
```

Optional fields on each observation:

- `bound`: `exact` (the default), `not_before`, or `not_after`.
- `skewSeconds`: largest clock error you are willing to allow for that source, in seconds.
- `note`: a short label for the evidence report.

## Repository layout

- `src/core/types.ts` — case and observation shapes (Zod).
- `src/core/intersect.ts` — turns each observation into a time interval and finds conflicts.
- `src/core/verdict.ts` — the verdict. This path is protected.
- `src/api/` — Hono app (`GET /health`, `POST /api/verdict`).
- `public/` — a small form that posts a case to the API.
- `test/` — Vitest coverage for the core and the API.

## Protected code

Changes to `src/core/verdict.ts` and `src/core/intersect.ts` need tests for every changed branch and a human review. See `.github/CODEOWNERS`.
