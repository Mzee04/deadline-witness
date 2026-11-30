import { z } from "zod";
import { isIanaTimeZone, zonedClockToIso } from "./tz.js";

/** Largest clock error we accept, in seconds: 10 years. Keeps interval ends inside Date's range. */
export const MAX_SKEW_SECONDS = 10 * 365 * 24 * 60 * 60;
export const MAX_OBSERVATIONS = 50;
/** Request body limit for POST /api/verdict, in bytes. */
export const MAX_BODY_BYTES = 32_768;

/**
 * True when `seconds` is a whole number of milliseconds (JavaScript Date precision).
 * Uses the decimal representation so values such as 1.001 are accepted and
 * 0.0010000005 is rejected, without a numeric tolerance.
 */
export function isWholeMilliseconds(seconds: number): boolean {
  if (!Number.isFinite(seconds)) return false;
  const text = String(seconds);
  if (/[eE]/.test(text)) return Number.isInteger(seconds * 1000);
  const dot = text.indexOf(".");
  if (dot === -1) return true;
  return text.length - dot - 1 <= 3;
}

/** Clock error in whole milliseconds. Callers must pass a value accepted by isWholeMilliseconds. */
export function skewMilliseconds(seconds: number): number {
  return Math.round(seconds * 1000);
}

function fractionalSecondDigits(iso: string): number {
  const match = iso.match(/T\d{2}:\d{2}:\d{2}(?:\.(\d+))?/);
  return match?.[1]?.length ?? 0;
}

const instantString = z
  .string()
  .datetime({ offset: true })
  .refine((s) => Number.isFinite(Date.parse(s)), { message: "Must be a real instant with a valid offset" })
  .refine((s) => fractionalSecondDigits(s) <= 3, {
    message: "Instants may have at most three fractional-second digits (millisecond precision)",
  });

const wallClock = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/, "Local clock must be YYYY-MM-DDTHH:mm:ss[.sss] without an offset");

export const ZonedClock = z.object({
  clock: wallClock,
  timeZone: z.string().refine(isIanaTimeZone, { message: "Must be a valid IANA time zone name" }),
  /** Required when the local time occurs twice (a daylight-saving fallback). */
  occurrence: z.enum(["earlier", "later"]).optional(),
});
export type ZonedClock = z.infer<typeof ZonedClock>;

/** ISO instant with offset, or a local wall clock in an IANA time zone. Parsed value is always an ISO instant. */
const instant = z.union([instantString, ZonedClock]).transform((value, ctx) => {
  if (typeof value === "string") return value;
  try {
    return zonedClockToIso(value.clock, value.timeZone, value.occurrence);
  } catch (err) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: err instanceof Error ? err.message : "Invalid zoned time",
    });
    return z.NEVER;
  }
});

/** Where a timestamp claim came from. Each kind has a different trust story. */
export const ObservationKind = z.enum(["email_header", "screenshot_clock", "git_commit", "server_receipt", "other"]);
export type ObservationKind = z.infer<typeof ObservationKind>;

/**
 * How the measured event relates to the submission being judged.
 * - is_submission: this clock is the submission itself.
 * - submission_at_or_before: the submission happened at or before this event.
 * - submission_at_or_after: the submission happened at or after this event.
 */
export const RelationToSubmission = z.enum([
  "is_submission",
  "submission_at_or_before",
  "submission_at_or_after",
]);
export type RelationToSubmission = z.infer<typeof RelationToSubmission>;

/** Kinds that must never be treated as the submission time unless the user says so. */
export const KINDS_REQUIRING_RELATION: readonly ObservationKind[] = ["email_header", "git_commit"];

export const Observation = z.object({
  id: z.string().min(1).refine((s) => s.replace(/[\s\p{Cf}]/gu, "").length > 0, { message: "Observation IDs cannot be only whitespace" }),
  kind: ObservationKind,
  /** ISO-8601 instant the source claims the measured event happened at (or before/after, see `bound`). */
  at: instant,
  /** Max clock error of this source, in seconds (>= 0). Required. */
  skewSeconds: z
    .number()
    .min(0)
    .max(MAX_SKEW_SECONDS)
    .refine(isWholeMilliseconds, { message: "Clock error must be a whole number of milliseconds" }),
  /** "exact": event happened at `at` ± skew. "not_before": event happened at/after. "not_after": event happened at/before. */
  bound: z.enum(["exact", "not_before", "not_after"]).default("exact"),
  /**
   * Relationship of the measured event to the submission.
   * Required for email_header and git_commit; those kinds do not default to is_submission.
   * For other kinds, omitted means is_submission.
   */
  relationToSubmission: RelationToSubmission.optional(),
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
      if (
        (KINDS_REQUIRING_RELATION as readonly string[]).includes(observation.kind) &&
        observation.relationToSubmission === undefined
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "email_header and git_commit times are not the submission time unless you state relationToSubmission",
          path: ["observations", index, "relationToSubmission"],
        });
      }
    }
  });
export type Case = z.infer<typeof Case>;

/** Closed interval of epoch milliseconds. lo may be -Infinity, hi may be +Infinity. */
export interface Interval {
  lo: number;
  hi: number;
}

export function relationOf(o: Observation): RelationToSubmission {
  return o.relationToSubmission ?? "is_submission";
}
