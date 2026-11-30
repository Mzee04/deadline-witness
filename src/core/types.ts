import { z } from "zod";

/** Largest clock error we accept, in seconds: 10 years. Keeps interval ends inside Date's range. */
export const MAX_SKEW_SECONDS = 10 * 365 * 24 * 60 * 60;
export const MAX_OBSERVATIONS = 50;
/** Request body limit for POST /api/verdict, in bytes. */
export const MAX_BODY_BYTES = 32_768;

const instant = z
  .string()
  .datetime({ offset: true })
  .refine((s) => Number.isFinite(Date.parse(s)), { message: "Must be a real instant with a valid offset" });

/** Where a timestamp claim came from. Each kind has a different trust story. */
export const ObservationKind = z.enum(["email_header", "screenshot_clock", "git_commit", "server_receipt", "other"]);

export const Observation = z.object({
  id: z.string().min(1),
  kind: ObservationKind,
  /** ISO-8601 instant the source claims the submission happened at (or before/after, see `bound`). */
  at: instant,
  /** Max clock error of this source, in seconds (>= 0). Required. */
  skewSeconds: z.number().min(0).max(MAX_SKEW_SECONDS),
  /** "exact": event happened at `at` ± skew. "not_before": event happened at/after. "not_after": event happened at/before. */
  bound: z.enum(["exact", "not_before", "not_after"]).default("exact"),
  note: z.string().optional(),
});
export type Observation = z.infer<typeof Observation>;

export const Case = z
  .object({
    deadline: instant,
    observations: z.array(Observation).min(1).max(MAX_OBSERVATIONS),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    for (const [index, observation] of value.observations.entries()) {
      if (seen.has(observation.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Observation IDs must be unique",
          path: ["observations", index, "id"],
        });
      }
      seen.add(observation.id);
    }
  });
export type Case = z.infer<typeof Case>;

/** Closed interval of epoch milliseconds. lo may be -Infinity, hi may be +Infinity. */
export interface Interval {
  lo: number;
  hi: number;
}
