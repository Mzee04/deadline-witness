import { Case, type Observation } from "./types.js";
import { findConflicts, intersectAll, toInterval, type Conflict } from "./intersect.js";

export type Verdict = "ON_TIME" | "LATE" | "INCONCLUSIVE" | "CONTRADICTORY";

export interface Report {
  verdict: Verdict;
  deadline: string;
  window: { earliest: string | null; latest: string | null } | null;
  observations: Array<{
    id: string;
    kind: Observation["kind"];
    earliest: string | null;
    latest: string | null;
  }>;
  conflicts: Conflict[];
  reasons: string[];
}

const iso = (ms: number) => {
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * Decide whether the submission happened by the deadline (inclusive).
 * ON_TIME only if every allowed instant is <= deadline.
 * LATE only if every allowed instant is > deadline.
 */
export function decide(input: unknown): Report {
  const c = Case.parse(input);
  const deadline = Date.parse(c.deadline);
  const ivs = c.observations.map(toInterval);
  const observations = c.observations.map((o, i) => ({
    id: o.id,
    kind: o.kind,
    earliest: iso(ivs[i]!.lo),
    latest: iso(ivs[i]!.hi),
  }));
  const conflicts = findConflicts(c.observations);
  const win = intersectAll(ivs);

  if (!win) {
    return {
      verdict: "CONTRADICTORY",
      deadline: c.deadline,
      window: null,
      observations,
      conflicts,
      reasons: ["The observations cannot all be true at once; resolve the listed conflicts first."],
    };
  }

  const window = { earliest: iso(win.lo), latest: iso(win.hi) };

  if (win.hi <= deadline) {
    return {
      verdict: "ON_TIME",
      deadline: c.deadline,
      window,
      observations,
      conflicts,
      reasons: ["Latest possible submission time is at or before the deadline."],
    };
  }
  if (win.lo > deadline) {
    return {
      verdict: "LATE",
      deadline: c.deadline,
      window,
      observations,
      conflicts,
      reasons: ["Earliest possible submission time is after the deadline."],
    };
  }
  return {
    verdict: "INCONCLUSIVE",
    deadline: c.deadline,
    window,
    observations,
    conflicts,
    reasons: ["The possible window straddles the deadline."],
  };
}
