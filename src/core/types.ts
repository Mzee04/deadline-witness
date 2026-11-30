import { z } from "zod";

/** Where a timestamp claim came from. Each kind has a different trust story. */
export const ObservationKind = z.enum(["email_header", "screenshot_clock", "git_commit", "server_receipt", "other"]);

export const Observation = z.object({
  id: z.string().min(1),
  kind: ObservationKind,
  /** ISO-8601 instant the source claims the submission happened at (or before/after, see `bound`). */
  at: z.string().datetime({ offset: true }),
  /** Max clock error of this source, in seconds (>= 0). */
  skewSeconds: z.number().min(0),
  /** "exact": event happened at `at` ± skew. "not_before": event happened at/after. "not_after": event happened at/before. */
  bound: z.enum(["exact", "not_before", "not_after"]).default("exact"),
  note: z.string().optional(),
});
export type Observation = z.infer<typeof Observation>;

export const Case = z.object({
  deadline: z.string().datetime({ offset: true }),
  observations: z.array(Observation).min(1),
});
export type Case = z.infer<typeof Case>;

/** Closed interval of epoch milliseconds. lo may be -Infinity, hi may be +Infinity. */
export interface Interval { lo: number; hi: number }
