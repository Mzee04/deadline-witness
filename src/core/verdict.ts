import { Case, relationOf, type Observation, type RelationToSubmission } from "./types.js";
import { findConflicts, intersectAll, toInterval, type Conflict } from "./intersect.js";

export type Verdict = "ON_TIME" | "LATE" | "INCONCLUSIVE" | "CONTRADICTORY";

export interface Settlement {
  proves: "ON_TIME" | "LATE";
  /** Tighten an existing source, or add one more observation. */
  via: "tighten" | "add";
  observationId?: string;
  kind?: Observation["kind"];
  at?: string;
  /**
   * ON_TIME tighten/add: largest clock-error (seconds) that would still settle the case (inclusive).
   * LATE tighten/add: omitted; see skewMustBeLessThanSeconds.
   */
  maxSkewSeconds?: number;
  /**
   * LATE only: the clock error must be strictly less than this many seconds
   * (there is no largest allowed value below the threshold).
   */
  skewMustBeLessThanSeconds?: number;
  explanation: string;
}

export interface Report {
  verdict: Verdict;
  deadline: string;
  window: { earliest: string | null; latest: string | null } | null;
  observations: Array<{
    id: string;
    kind: Observation["kind"];
    relationToSubmission: RelationToSubmission;
    note?: string;
    earliest: string | null;
    latest: string | null;
  }>;
  conflicts: Conflict[];
  reasons: string[];
  /** Stated relationships the verdict depends on. */
  assumptions: string[];
  /** Present only when the verdict is INCONCLUSIVE. */
  wouldSettle?: Settlement[];
}

const iso = (ms: number) => {
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

function settlements(obs: Observation[], deadline: number): Settlement[] {
  const out: Settlement[] = [];
  const current = intersectAll(obs.map(toInterval));

  for (const o of obs) {
    const t = Date.parse(o.at);
    if (o.bound === "not_before") continue;
    if (t > deadline) continue;
    const need = (deadline - t) / 1000;
    if (need >= o.skewSeconds) continue;
    const tightened: Observation = { ...o, skewSeconds: need };
    const win = intersectAll(obs.map((x) => toInterval(x.id === o.id ? tightened : x)));
    if (!win || win.hi > deadline) continue;
    out.push({
      proves: "ON_TIME",
      via: "tighten",
      observationId: o.id,
      maxSkewSeconds: need,
      explanation: `If ${o.id} had a clock error of at most ${need} seconds, every allowed instant would fall at or before the deadline.`,
    });
  }

  for (const o of obs) {
    const t = Date.parse(o.at);
    if (o.bound === "not_after") continue;
    if (t <= deadline) continue;
    const limit = (t - deadline) / 1000;
    if (limit <= 0 || limit >= o.skewSeconds) continue;
    // Any strictly smaller skew proves LATE if it stays consistent with the others.
    const candidate: Observation = { ...o, skewSeconds: Math.max(0, limit / 2) };
    const win = intersectAll(obs.map((x) => toInterval(x.id === o.id ? candidate : x)));
    if (!win || win.lo <= deadline) continue;
    out.push({
      proves: "LATE",
      via: "tighten",
      observationId: o.id,
      skewMustBeLessThanSeconds: limit,
      explanation: `If ${o.id} had a clock error of less than ${limit} seconds, every allowed instant would fall after the deadline.`,
    });
  }

  if (!out.some((s) => s.proves === "ON_TIME") && current && current.lo <= deadline) {
    out.push({
      proves: "ON_TIME",
      via: "add",
      kind: "server_receipt",
      at: new Date(deadline).toISOString(),
      maxSkewSeconds: 0,
      explanation:
        "A further receipt at the deadline, with no clock error, would put the latest possible time at the deadline.",
    });
  }

  if (!out.some((s) => s.proves === "LATE") && current && current.hi > deadline) {
    // Only propose a representable instant (whole milliseconds) after the deadline
    // that still lies inside the current window, so applying the hint cannot contradict it.
    const atMs = Number.isFinite(current.hi)
      ? Math.floor(current.hi)
      : deadline + 1;
    if (atMs > deadline && atMs >= current.lo && atMs <= current.hi) {
      out.push({
        proves: "LATE",
        via: "add",
        kind: "server_receipt",
        at: new Date(atMs).toISOString(),
        maxSkewSeconds: 0,
        explanation:
          "A further zero-skew receipt at a time inside the current window and after the deadline would put the earliest possible time after the deadline.",
      });
    }
  }
  return out;
}

/**
 * Decide whether the submission happened by the deadline (inclusive).
 * ON_TIME only if every allowed instant is <= deadline; LATE only if every allowed instant is > deadline.
 */
export function decide(input: unknown): Report {
  const c = Case.parse(input);
  const deadline = Date.parse(c.deadline);
  const ivs = c.observations.map(toInterval);
  const observations = c.observations.map((o, i) => ({
    id: o.id,
    kind: o.kind,
    relationToSubmission: relationOf(o),
    ...(o.note !== undefined ? { note: o.note } : {}),
    earliest: iso(ivs[i]!.lo),
    latest: iso(ivs[i]!.hi),
  }));
  const assumptions = c.observations.map((o) => {
    const rel = relationOf(o);
    if (rel === "is_submission") {
      return `${o.id} (${o.kind}) is treated as the submission time.`;
    }
    if (rel === "submission_at_or_before") {
      return `${o.id} (${o.kind}) is treated as happening at or after the submission.`;
    }
    return `${o.id} (${o.kind}) is treated as happening at or before the submission.`;
  });
  assumptions.push("The verdict depends on these stated relationships between each measured event and the submission.");
  const conflicts = findConflicts(c.observations);
  const win = intersectAll(ivs);

  if (!win) {
    // Invariant: a CONTRADICTORY report names every conflicting pair in reasons
    // as well as in `conflicts`, so a reader does not have to reconstruct the gap.
    const reasons = [
      "The observations cannot all be true at once; resolve the listed conflicts first.",
    ];
    if (conflicts.length === 0) {
      reasons.push("No pairwise gap was listed, which should not happen when the intervals do not intersect.");
    } else {
      for (const conflict of conflicts) {
        reasons.push(`${conflict.a} and ${conflict.b} cannot both be true (gap ${conflict.gapMs} ms).`);
      }
    }
    return {
      verdict: "CONTRADICTORY",
      deadline: c.deadline,
      window: null,
      observations,
      conflicts,
      assumptions,
      reasons,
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
      assumptions,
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
      assumptions,
      reasons: ["Earliest possible submission time is after the deadline."],
    };
  }
  return {
    verdict: "INCONCLUSIVE",
    deadline: c.deadline,
    window,
    observations,
    conflicts,
    assumptions,
    reasons: ["The possible window straddles the deadline."],
    wouldSettle: settlements(c.observations, deadline),
  };
}
