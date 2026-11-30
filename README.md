# DeadlineWitness

Was it on time?

DeadlineWitness takes everyday timestamp evidence — an email `Date:` header, a clock in a screenshot, a git commit time, a server receipt — each with its own clock-error bound. It works out the window in which the submission could really have happened, then compares that window with a deadline.

## Verdicts

- `ON_TIME`: every possible instant is at or before the deadline (the deadline is inclusive).
- `LATE`: every possible instant is after the deadline.
- `INCONCLUSIVE`: the window straddles the deadline. The report's `wouldSettle` list then says which one extra observation, or how tight an existing clock-error bound would need to be, to settle the case.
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


## Factory trigger

The factory starts from the `ready-for-agent` label, not from a hidden prompt.

```bash
node scripts/factory-trigger.mjs poll
node scripts/factory-trigger.mjs watch --once
node scripts/factory-trigger.mjs run --issue <n>
```

The script reads `AGENTS.md` and the issue body, works on a branch, runs `npm run verify`, opens a pull request that says `Closes #<n>`, waits for a Qodo review, and stops for a human to merge. It will investigate and retry confirmed findings up to `MAX_RETRIES = 2`, then stop rather than merge on its own.

## Run

```bash
npm run dev
```

Then open http://localhost:8787. The page is a structured form: you choose an IANA timezone, enter the deadline and evidence as cards (source, time, clock error, bound, and the relationship to the submission), and get a plain-language verdict, the possible window, and a timeline. After a check you can download the report as JSON or as a plain-text summary. Raw JSON is under **Advanced** if you want to paste or edit a case directly.

`GET /api/demo/verdict` runs the real engine on a fixed fixture (a server receipt at 2026-12-03T07:50:00Z with five seconds of clock error, deadline 2026-12-03T08:00:00Z) and returns that report: `ON_TIME`, window `2026-12-03T07:49:55.000Z`–`2026-12-03T07:50:05.000Z`. The fixture lives in `fixtures/`. A scheduled GitHub Actions workflow fetches the live URL and asserts those fields. The live service is the free Render instance at https://deadline-witness.onrender.com (the first request after idle can take a minute). A Checkly check can be added later.

You can also `POST /api/verdict` with a JSON case:

```json
{
  "deadline": "2026-12-02T23:59:59-08:00",
  "observations": [
    { "id": "email", "kind": "email_header", "at": "2026-12-03T07:58:00Z", "skewSeconds": 120, "relationToSubmission": "submission_at_or_before", "note": "Date header on the confirmation email" },
    { "id": "server", "kind": "server_receipt", "at": "2026-12-03T07:59:10Z", "skewSeconds": 5 }
  ]
}
```

Each observation must include a unique `id` (not only whitespace), `kind`, `at` (an ISO-8601 instant with a real offset) and `skewSeconds` (the largest clock error you allow for that source, in seconds, from 0 up to 10 years). Instants may have at most three fractional-second digits, and `skewSeconds` must be a whole number of milliseconds, because the engine uses JavaScript `Date` precision.

`deadline` and each observation `at` may also be a local wall clock in a named IANA time zone instead of an ISO instant with an offset:

```json
{ "clock": "2026-12-02T23:59:59", "timeZone": "America/Los_Angeles" }
```

That example is 2026-12-03T07:59:59Z (Pacific Standard Time, UTC−8). The same local time in June is UTC−7, because the engine applies the zone's daylight-saving rules. A time that falls in a spring-forward gap is rejected. If the local time occurs twice on a fallback day, add `"occurrence": "earlier"` or `"later"`.


A clock measures a particular event. That event is not always the submission. Set `relationToSubmission` to one of:

- `is_submission`: this clock is the submission itself.
- `submission_at_or_before`: the submission happened at or before this event (the event is an upper bound).
- `submission_at_or_after`: the submission happened at or after this event (the event is a lower bound).

`email_header` and `git_commit` observations must include `relationToSubmission`. They are never treated as the submission time by default. For `server_receipt`, omitting the field means `is_submission`.

The report copies each optional `note`, lists the assumptions it used, and states that the verdict depends on those relationships.

Optional fields:

- `bound`: `exact` (the default), `not_before`, or `not_after`. Clock error still applies in every case (see below).
- `note`: a short label, copied into the evidence report.
- `relationToSubmission`: required for `email_header` and `git_commit`.

A case may include at most 50 observations. Larger requests are rejected. `POST /api/verdict` must use `Content-Type: application/json` (a charset parameter is allowed); anything else is `415`. The request body may be at most 32 KiB and is limited while the body is being read, even when `Content-Length` is absent. Error responses are short JSON messages and never include a stack trace.

In a report, `window.earliest` or `window.latest` (and the same fields on each observation) may be `null`. That means that end of the interval is unbounded, not that the value is missing. A `not_before` observation has no latest instant; a `not_after` observation has no earliest instant.

### Bounds and clock error

`bound` says how the measured event relates to `at`. The clock-error bound (`skewSeconds`) still widens the closed side of the interval:

- `exact` (the default): the event happened at `at`, give or take `skewSeconds`. The allowed interval is [`at` − skew, `at` + skew].
- `not_before`: the event happened at or after `at`, but the clock may be fast, so the earliest allowed instant is `at` − skew, and there is no latest instant.
- `not_after`: the event happened at or before `at`, but the clock may be slow, so the latest allowed instant is `at` + skew, and there is no earliest instant.

Worked example. The deadline is `2026-12-03T08:00:00Z`.

A server log says a request was **not after** `07:58:00Z`, and you allow 30 seconds of clock error. Skew still applies: the latest possible time is `07:58:30Z`, not `07:58:00Z`. That alone is `ON_TIME`, and `window.earliest` is `null` because the observation does not say how early the submission could have been.

```json
{
  "deadline": "2026-12-03T08:00:00Z",
  "observations": [
    { "id": "log", "kind": "server_receipt", "at": "2026-12-03T07:58:00Z", "skewSeconds": 30, "bound": "not_after" }
  ]
}
```

A receipt that is a lower bound (`not_before`) at `08:01:00Z` with 15 seconds of skew has earliest possible time `08:00:45Z`, not `08:01:00Z`. That alone is `LATE`, and `window.latest` is `null`. If the same receipt allowed 120 seconds of skew, the earliest possible time would be `07:59:00Z`, the window would straddle the deadline, and the verdict would be `INCONCLUSIVE`.

## Repository layout

- `src/core/types.ts` — case and observation shapes (Zod), including IANA wall clocks.
- `src/core/tz.ts` — convert a local time in an IANA zone to an instant, including DST.
- `src/core/intersect.ts` — turns each observation into a time interval and finds conflicts.
- `src/core/verdict.ts` — the verdict. This path is protected.
- `src/api/` — Hono app (`GET /health`, `GET /api/demo/verdict`, `POST /api/verdict`).
- `public/` — the structured evidence form (`index.html`) and display helpers (`display.js`).
- `test/` — Vitest coverage for the core, the API, display helpers, and interval property tests.
- `.agents/skills/interval-correctness/` — skill for running and interpreting those property tests.
- `.agents/skills/report-regression/` — skill for checking report export against the regression fixtures.

## Factory instructions

`AGENTS.md` holds the project rules and the quality gate used before a task is called done.

## Protected code

Changes to `src/core/verdict.ts`, `src/core/intersect.ts`, and `src/core/types.ts` need tests for every changed branch and a human review. See `.github/CODEOWNERS` and "What is enforced" in `AGENTS.md`.
