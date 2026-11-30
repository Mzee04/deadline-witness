import { describe, expect, it } from "vitest";
import { decide } from "../src/core/verdict.js";

const D = "2026-12-03T08:00:00Z";
const obs = (
  id: string,
  at: string,
  skewSeconds: number,
  bound: "exact" | "not_before" | "not_after" = "exact",
) => ({ id, kind: "server_receipt" as const, at, skewSeconds, bound });

describe("decide", () => {
  it("ON_TIME when the whole window is before the deadline", () => {
    expect(decide({ deadline: D, observations: [obs("s", "2026-12-03T07:50:00Z", 60)] }).verdict).toBe("ON_TIME");
  });
  it("treats the deadline instant itself as on time", () => {
    expect(decide({ deadline: D, observations: [obs("s", D, 0)] }).verdict).toBe("ON_TIME");
  });
  it("LATE when the whole window is after the deadline", () => {
    expect(decide({ deadline: D, observations: [obs("s", "2026-12-03T08:05:00Z", 60)] }).verdict).toBe("LATE");
  });
  it("INCONCLUSIVE when the window straddles the deadline", () => {
    expect(decide({ deadline: D, observations: [obs("e", "2026-12-03T07:59:00Z", 120)] }).verdict).toBe("INCONCLUSIVE");
  });
  it("narrows using several observations", () => {
    const r = decide({
      deadline: D,
      observations: [
        obs("e", "2026-12-03T07:59:00Z", 120),
        obs("g", "2026-12-03T07:58:30Z", 60, "not_after"),
      ],
    });
    expect(r.verdict).toBe("ON_TIME");
    expect(r.window?.latest).toBe("2026-12-03T07:59:30.000Z");
  });
  it("CONTRADICTORY with the conflicting pair named", () => {
    const r = decide({
      deadline: D,
      observations: [obs("a", "2026-12-03T07:00:00Z", 10), obs("b", "2026-12-03T09:00:00Z", 10)],
    });
    expect(r.verdict).toBe("CONTRADICTORY");
    expect(r.conflicts).toEqual([{ a: "a", b: "b", gapMs: 7_180_000 }]);
    expect(r.reasons).toEqual([
      "The observations cannot all be true at once; resolve the listed conflicts first.",
      "a and b cannot both be true (gap 7180000 ms).",
    ]);
  });

  it("names how tight one observation must be to settle ON_TIME", () => {
    const r = decide({ deadline: D, observations: [obs("e", "2026-12-03T07:59:00Z", 120)] });
    expect(r.verdict).toBe("INCONCLUSIVE");
    const s = r.wouldSettle?.find((x) => x.proves === "ON_TIME" && x.via === "tighten");
    expect(s?.observationId).toBe("e");
    expect(s?.maxSkewSeconds).toBe(60);
  });

  it("suggests an extra receipt when no existing observation can be tightened to prove LATE", () => {
    const r = decide({ deadline: D, observations: [obs("e", "2026-12-03T07:59:00Z", 120)] });
    const s = r.wouldSettle?.find((x) => x.proves === "LATE" && x.via === "add");
    expect(s?.kind).toBe("server_receipt");
    expect(s?.maxSkewSeconds).toBe(0);
    expect(s?.at).toBe("2026-12-03T08:01:00.000Z");
    const settled = decide({
      deadline: D,
      observations: [
        obs("e", "2026-12-03T07:59:00Z", 120),
        { id: "extra", kind: "server_receipt", at: s!.at!, skewSeconds: 0 },
      ],
    });
    expect(settled.verdict).toBe("LATE");
  });

  it("proposes a LATE receipt at a representable instant 1 ms after the deadline when that instant is still in the window", () => {
    const r = decide({
      deadline: D,
      observations: [
        { id: "cap", kind: "server_receipt", at: "2026-12-03T08:00:00.001Z", skewSeconds: 0, bound: "not_after" },
        { id: "open", kind: "server_receipt", at: "2026-12-03T07:59:00Z", skewSeconds: 0, bound: "not_before" },
      ],
    });
    expect(r.verdict).toBe("INCONCLUSIVE");
    expect(r.window?.latest).toBe("2026-12-03T08:00:00.001Z");
    const s = r.wouldSettle?.find((x) => x.proves === "LATE" && x.via === "add");
    expect(s?.at).toBe("2026-12-03T08:00:00.001Z");
    expect(s?.maxSkewSeconds).toBe(0);
  });

  it("reports the LATE tighten limit as exclusive so a fractional skew just below it still counts", () => {
    const r = decide({
      deadline: D,
      observations: [obs("lateish", "2026-12-03T08:00:02Z", 5)],
    });
    expect(r.verdict).toBe("INCONCLUSIVE");
    const s = r.wouldSettle?.find((x) => x.proves === "LATE" && x.via === "tighten");
    expect(s?.observationId).toBe("lateish");
    expect(s?.skewMustBeLessThanSeconds).toBe(2);
    const settled = decide({
      deadline: D,
      observations: [obs("lateish", "2026-12-03T08:00:02Z", 1.999)],
    });
    expect(settled.verdict).toBe("LATE");
  });

  it("rejects two observations that share an ID", () => {
    expect(() =>
      decide({
        deadline: D,
        observations: [obs("dup", "2026-12-03T07:59:00Z", 10), obs("dup", "2026-12-03T08:01:00Z", 10)],
      }),
    ).toThrow();
  });

  it("rejects an observation ID that is only whitespace", () => {
    expect(() =>
      decide({
        deadline: D,
        observations: [obs("   ", "2026-12-03T07:59:00Z", 10)],
      }),
    ).toThrow();
  });

  it("rejects an observation ID that is only a zero-width space", () => {
    expect(() =>
      decide({
        deadline: D,
        observations: [obs("\u200B", "2026-12-03T07:59:00Z", 10)],
      }),
    ).toThrow();
  });

  it("accepts an observation ID that contains internal spaces", () => {
    const r = decide({
      deadline: D,
      observations: [obs("server receipt", "2026-12-03T07:50:00Z", 60)],
    });
    expect(r.verdict).toBe("ON_TIME");
    expect(r.observations[0]?.id).toBe("server receipt");
  });

  it("omits wouldSettle when the verdict is already decided", () => {
    const r = decide({ deadline: D, observations: [obs("s", "2026-12-03T07:50:00Z", 60)] });
    expect(r.verdict).toBe("ON_TIME");
    expect(r.wouldSettle).toBeUndefined();
  });
  it("rejects a case with no observations", () => {
    expect(() => decide({ deadline: D, observations: [] })).toThrow();
  });
});

describe("evidence assumptions", () => {
  const D = "2026-12-03T08:00:00Z";

  it("rejects an email Date header with no stated relationship to the submission", () => {
    expect(() =>
      decide({
        deadline: D,
        observations: [{ id: "email", kind: "email_header", at: "2026-12-03T07:58:00Z", skewSeconds: 120 }],
      }),
    ).toThrow();
  });

  it("rejects a git commit time with no stated relationship to the submission", () => {
    expect(() =>
      decide({
        deadline: D,
        observations: [{ id: "commit", kind: "git_commit", at: "2026-12-03T07:58:00Z", skewSeconds: 30 }],
      }),
    ).toThrow();
  });

  it("uses an email Date as an upper bound when told the submission was at or before it", () => {
    const r = decide({
      deadline: D,
      observations: [
        {
          id: "email",
          kind: "email_header",
          at: "2026-12-03T07:58:00Z",
          skewSeconds: 120,
          relationToSubmission: "submission_at_or_before",
          note: "Date header on the confirmation email",
        },
      ],
    });
    expect(r.observations[0]?.note).toBe("Date header on the confirmation email");
    expect(r.observations[0]?.relationToSubmission).toBe("submission_at_or_before");
    expect(r.window?.latest).toBe("2026-12-03T08:00:00.000Z");
    expect(r.window?.earliest).toBeNull();
    expect(r.verdict).toBe("ON_TIME");
    expect(r.assumptions.some((a) => a.includes("email") && a.includes("at or after the submission"))).toBe(true);
    expect(r.assumptions.some((a) => a.includes("depends on these stated relationships"))).toBe(true);
  });

  it("uses a git commit as a lower bound when told the submission was at or after it", () => {
    const r = decide({
      deadline: D,
      observations: [
        {
          id: "commit",
          kind: "git_commit",
          at: "2026-12-03T08:05:00Z",
          skewSeconds: 0,
          relationToSubmission: "submission_at_or_after",
        },
      ],
    });
    expect(r.window?.earliest).toBe("2026-12-03T08:05:00.000Z");
    expect(r.window?.latest).toBeNull();
    expect(r.verdict).toBe("LATE");
  });
});
