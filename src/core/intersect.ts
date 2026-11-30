import type { Interval, Observation } from "./types.js";

/** Interval of instants a single observation allows for the submission event. */
export function toInterval(o: Observation): Interval {
  const t = Date.parse(o.at);
  const s = o.skewSeconds * 1000;
  switch (o.bound) {
    case "exact": return { lo: t - s, hi: t + s };
    case "not_before": return { lo: t - s, hi: Infinity };
    case "not_after": return { lo: -Infinity, hi: t + s };
  }
}

export interface Conflict { a: string; b: string; gapMs: number }

/** Pairs of observations whose intervals do not overlap: they cannot both be true. */
export function findConflicts(obs: Observation[]): Conflict[] {
  const out: Conflict[] = [];
  for (let i = 0; i < obs.length; i++) {
    for (let j = i + 1; j < obs.length; j++) {
      const a = toInterval(obs[i]!), b = toInterval(obs[j]!);
      const gap = Math.max(a.lo, b.lo) - Math.min(a.hi, b.hi);
      if (gap > 0) out.push({ a: obs[i]!.id, b: obs[j]!.id, gapMs: gap });
    }
  }
  return out;
}

/** Intersection of all intervals, or null when empty. */
export function intersectAll(intervals: Interval[]): Interval | null {
  let lo = -Infinity, hi = Infinity;
  for (const iv of intervals) { lo = Math.max(lo, iv.lo); hi = Math.min(hi, iv.hi); }
  return lo <= hi ? { lo, hi } : null;
}
