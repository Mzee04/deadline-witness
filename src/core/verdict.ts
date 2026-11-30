import { Case, type Observation } from "./types.js";
import { findConflicts, intersectAll, toInterval, type Conflict } from "./intersect.js";

export type Verdict = "ON_TIME" | "LATE" | "INCONCLUSIVE" | "CONTRADICTORY";

export interface Settlement {
  proves: "ON_TIME" | "LATE";
  /** Tighten an existing source, or add one more observation. */
  via: "tighten" | "add";
  observationId?: string;
  kind?: Observation["kind"];
  at?: string;
  /** Largest clock-error (seconds) that would still settle the case. */
  maxSkewSeconds: number;
  explanation: string;
}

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
  /** Present only when the verdict is INCONCLUSIVE. */
  wouldSettle?: Settlement[];
}

const iso = (ms: number) => {
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

function othersInterval(all: Observation[], skipId: string) {
  return intersectAll(all.filter((o) => o.id !== skipId).map(toInterval));
}

function settlements(obs: Observation[], deadline: number): Settlement[] {
  const out: Settlement[] = [];
  for (const o of obs) {
    const t = Date.parse(o.at);
    if (o.bound === "not_before") continue;
    if (t > deadline) continue;
    const need = (deadline - t) / 1000;
    if (need >= o.skewSeconds) continue;
    const rest = othersInterval(obs, o.id);
    if (rest && rest.lo > deadline) continue;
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
    const need = (t - deadline) / 1000;
    // LATE is strict: earliest must be after the deadline, so skew < (t - deadline).
    const maxSkew = (t - deadline - 1) / 1000;
    if (maxSkew < 0 || maxSkew >= o.skewSeconds) continue;
    const rest = othersInterval(obs, o.id);
    if (rest && rest.hi <= deadline) continue;
    out.push({
      proves: "LATE",
      via: "tighten",
      observationId: o.id,
      maxSkewSeconds: maxSkew,
      explanation: `If ${o.id} had a clock error of less than ${need} seconds, every allowed instant would fall after the deadline.`,
    });
  }
  if (!out.some((s) => s.proves === "ON_TIME")) {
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
  if (!out.some((s) => s.proves === "LATE")) {
    const justAfter = deadline + 1;
    out.push({
      proves: "LATE",
      via: "add",
      kind: "server_receipt",
      at: new Date(justAfter).toISOString(),
      maxSkewSeconds: 0,
      explanation:
        "A further receipt 1 ms after the deadline, with no clock error, would put the earliest possible time after the deadline.",
    });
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
    wouldSettle: settlements(c.observations, deadline),
  };
}
