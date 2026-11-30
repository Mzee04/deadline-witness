import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findConflicts, intersectAll, toInterval } from "../src/core/intersect.js";
import { MAX_SKEW_SECONDS, type Interval, type Observation } from "../src/core/types.js";
import { decide, type Verdict } from "../src/core/verdict.js";

const MIN_MS = Date.parse("2020-01-01T00:00:00.000Z");
const MAX_MS = Date.parse("2030-12-31T23:59:59.999Z");

const instantMs = fc.integer({ min: MIN_MS, max: MAX_MS });
const iso = (ms: number) => new Date(ms).toISOString();
const skewSeconds = fc.integer({ min: 0, max: 86_400_000 }).map((ms) => ms / 1000);
const bound = fc.constantFrom("exact", "not_before", "not_after") as fc.Arbitrary<Observation["bound"]>;

const observationsArb = fc
  .array(fc.record({ at: instantMs, skewSeconds, bound }), { minLength: 1, maxLength: 6 })
  .map((rows) =>
    rows.map((row, i) => ({
      id: `o${i}`,
      kind: "server_receipt" as const,
      at: iso(row.at),
      skewSeconds: row.skewSeconds,
      bound: row.bound,
    })),
  );

const caseArb = fc.record({ deadline: instantMs, observations: observationsArb }).map((value) => ({
  deadline: iso(value.deadline),
  observations: value.observations,
}));

/** Window necessarily straddles the deadline: exact observation at T ± at least 1 ms, deadline T. */
const inconclusiveArb = fc
  .record({
    at: instantMs,
    skewMs: fc.integer({ min: 1, max: 86_400_000 }),
    extra: fc.option(fc.record({ offsetMs: fc.integer({ min: -3_600_000, max: 3_600_000 }), skewMs: fc.integer({ min: 0, max: 86_400_000 }), bound }), { nil: undefined }),
  })
  .map((value) => {
    const observations: Observation[] = [
      { id: "o0", kind: "server_receipt", at: iso(value.at), skewSeconds: value.skewMs / 1000, bound: "exact" },
    ];
    if (value.extra) {
      observations.push({
        id: "o1",
        kind: "server_receipt",
        at: iso(value.at + value.extra.offsetMs),
        skewSeconds: value.extra.skewMs / 1000,
        bound: value.extra.bound,
      });
    }
    return { deadline: iso(value.at), observations };
  });

const intervalArb: fc.Arbitrary<Interval> = fc
  .tuple(fc.integer({ min: -1_000_000_000_000, max: 1_000_000_000_000 }), fc.integer({ min: 0, max: 1_000_000_000_000 }))
  .map(([lo, span]) => ({ lo, hi: lo + span }));

function intersectionOf(observations: Observation[]): Interval | null {
  return intersectAll(observations.map(toInterval));
}

function contains(outer: Interval, inner: Interval): boolean {
  return outer.lo <= inner.lo && inner.hi <= outer.hi;
}

function isFirm(verdict: Verdict): boolean {
  return verdict === "ON_TIME" || verdict === "LATE";
}

function consistentWith(win: Interval, id: string): Observation {
  if (Number.isFinite(win.lo) && Number.isFinite(win.hi)) {
    const mid = Math.floor((win.lo + win.hi) / 2);
    const need = Math.max(mid - win.lo, win.hi - mid);
    return { id, kind: "server_receipt", at: iso(mid), skewSeconds: need / 1000, bound: "exact" };
  }
  if (Number.isFinite(win.lo)) {
    return { id, kind: "server_receipt", at: iso(win.lo), skewSeconds: 0, bound: "not_before" };
  }
  if (Number.isFinite(win.hi)) {
    return { id, kind: "server_receipt", at: iso(win.hi), skewSeconds: 0, bound: "not_after" };
  }
  return { id, kind: "server_receipt", at: "2026-01-01T00:00:00.000Z", skewSeconds: 0, bound: "exact" };
}

describe("interval engine properties", () => {
  it("evidence order does not change the verdict or the window", () => {
    const shuffledCase = caseArb.chain((input) =>
      fc.tuple(
        fc.constant(input),
        fc.shuffledSubarray(input.observations, {
          minLength: input.observations.length,
          maxLength: input.observations.length,
        }),
      ),
    );
    fc.assert(
      fc.property(shuffledCase, ([input, shuffled]) => {
        const baseline = decide(input);
        const report = decide({ deadline: input.deadline, observations: shuffled });
        expect(report.verdict).toBe(baseline.verdict);
        expect(report.window).toEqual(baseline.window);
        expect(intersectionOf(input.observations)).toEqual(intersectionOf(shuffled));
      }),
      { numRuns: 100 },
    );
  });

  it("adding a consistent observation never widens the window", () => {
    fc.assert(
      fc.property(caseArb, (input) => {
        const win = intersectionOf(input.observations);
        fc.pre(win !== null);
        const extra = consistentWith(win!, "extra");
        const next = intersectionOf([...input.observations, extra]);
        expect(next).not.toBeNull();
        expect(contains(win!, next!)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("more skew never gives a firmer verdict", () => {
    function assertMoreSkew(input: { deadline: string; observations: Observation[] }, extraMs: number, index: number) {
      const increasable = input.observations
        .map((o, i) => {
          const nextMs = Math.round(o.skewSeconds * 1000) + extraMs;
          return { i, next: nextMs / 1000 };
        })
        .filter((x) => x.next <= MAX_SKEW_SECONDS);
      fc.pre(increasable.length > 0);
      const pick = increasable[index % increasable.length]!;
      const loosened = input.observations.map((o, i) =>
        i === pick.i ? { ...o, skewSeconds: pick.next } : o,
      );
      const before = decide(input);
      const after = decide({ deadline: input.deadline, observations: loosened });
      if (before.verdict === "ON_TIME") {
        expect(["ON_TIME", "INCONCLUSIVE"]).toContain(after.verdict);
      } else if (before.verdict === "LATE") {
        expect(["LATE", "INCONCLUSIVE"]).toContain(after.verdict);
      } else if (before.verdict === "INCONCLUSIVE") {
        expect(isFirm(after.verdict)).toBe(false);
      }
      const beforeWin = intersectionOf(input.observations);
      const afterWin = intersectionOf(loosened);
      if (beforeWin && afterWin) expect(contains(afterWin, beforeWin)).toBe(true);
      return before.verdict;
    }

    fc.assert(
      fc.property(caseArb, fc.integer({ min: 1, max: 3_600_000 }), fc.nat(), (input, extraMs, index) => {
        assertMoreSkew(input, extraMs, index);
      }),
      { numRuns: 100 },
    );
    fc.assert(
      fc.property(inconclusiveArb, fc.integer({ min: 1, max: 3_600_000 }), fc.nat(), (input, extraMs, index) => {
        const before = decide(input);
        fc.pre(before.verdict === "INCONCLUSIVE");
        assertMoreSkew(input, extraMs, index);
      }),
      { numRuns: 100 },
    );
  });

  it("pairwise overlap implies a common intersection (1-D Helly), so pairwise conflict detection is complete", () => {
    fc.assert(
      fc.property(fc.array(intervalArb, { minLength: 1, maxLength: 8 }), (intervals) => {
        let pairwiseOk = true;
        for (let i = 0; i < intervals.length; i++) {
          for (let j = i + 1; j < intervals.length; j++) {
            const a = intervals[i]!, b = intervals[j]!;
            if (Math.max(a.lo, b.lo) > Math.min(a.hi, b.hi)) pairwiseOk = false;
          }
        }
        expect(intersectAll(intervals) !== null).toBe(pairwiseOk);
      }),
      { numRuns: 100 },
    );
    fc.assert(
      fc.property(observationsArb, (observations) => {
        const conflicts = findConflicts(observations);
        const win = intersectionOf(observations);
        expect(conflicts.length === 0).toBe(win !== null);
      }),
      { numRuns: 100 },
    );
  });
});
