import { relationOf, skewMilliseconds, type Interval, type Observation } from "./types.js";

/** Interval of instants allowed for the measured event itself. */
export function toObservedInterval(o: Observation): Interval {
  const t = Date.parse(o.at);
  const s = skewMilliseconds(o.skewSeconds);
  switch (o.bound) {
    case "exact":
      return { lo: t - s, hi: t + s };
    case "not_before":
      return { lo: t - s, hi: Infinity };
    case "not_after":
      return { lo: -Infinity, hi: t + s };
  }
}

/**
 * Interval of instants allowed for the submission, after applying relationToSubmission.
 * submission_at_or_before: submission <= measured event, so (-inf, observed.hi].
 * submission_at_or_after: submission >= measured event, so [observed.lo, +inf).
 */
export function toInterval(o: Observation): Interval {
  const ev = toObservedInterval(o);
  switch (relationOf(o)) {
    case "is_submission":
      return ev;
    case "submission_at_or_before":
      return { lo: -Infinity, hi: ev.hi };
    case "submission_at_or_after":
      return { lo: ev.lo, hi: Infinity };
  }
}

export interface Conflict {
  a: string;
  b: string;
  gapMs: number;
}

/** Pairs of observations whose submission intervals do not overlap: they cannot both be true. */
export function findConflicts(obs: Observation[]): Conflict[] {
  const intervals = obs.map(toInterval);
  const out: Conflict[] = [];
  for (let i = 0; i < obs.length; i++) {
    for (let j = i + 1; j < obs.length; j++) {
      const a = intervals[i]!, b = intervals[j]!;
      const gap = Math.max(a.lo, b.lo) - Math.min(a.hi, b.hi);
      if (gap > 0) out.push({ a: obs[i]!.id, b: obs[j]!.id, gapMs: gap });
    }
  }
  return out;
}

/** Intersection of all intervals, or null when empty. */
export function intersectAll(intervals: Interval[]): Interval | null {
  let lo = -Infinity, hi = Infinity;
  for (const iv of intervals) {
    lo = Math.max(lo, iv.lo);
    hi = Math.min(hi, iv.hi);
  }
  return lo <= hi ? { lo, hi } : null;
}
