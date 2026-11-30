import { describe, expect, it } from "vitest";
import { findConflicts, toInterval } from "../src/core/intersect.js";
import { decide } from "../src/core/verdict.js";

const D = "2026-12-03T08:00:00Z";
const receipt = (
  id: string,
  at: string,
  skewSeconds: number,
  bound: "exact" | "not_before" | "not_after" = "exact",
) => ({ id, kind: "server_receipt" as const, at, skewSeconds, bound });

describe("toInterval bounds", () => {
  it("not_before is the interval [at − skew, +∞)", () => {
    const iv = toInterval(receipt("s", "2026-12-03T08:00:00Z", 2, "not_before"));
    expect(iv.lo).toBe(Date.parse("2026-12-03T08:00:00Z") - 2000);
    expect(iv.hi).toBe(Infinity);
  });

  it("not_after is the interval (−∞, at + skew]", () => {
    const iv = toInterval(receipt("s", "2026-12-03T08:00:00Z", 2, "not_after"));
    expect(iv.lo).toBe(-Infinity);
    expect(iv.hi).toBe(Date.parse("2026-12-03T08:00:00Z") + 2000);
  });

  it("exact is the interval [at − skew, at + skew]", () => {
    const t = Date.parse("2026-12-03T08:00:00Z");
    const iv = toInterval(receipt("s", "2026-12-03T08:00:00Z", 2, "exact"));
    expect(iv).toEqual({ lo: t - 2000, hi: t + 2000 });
  });

  it("applies a 1.001 second skew as exactly 1001 milliseconds", () => {
    const t = Date.parse("2026-12-03T08:00:00Z");
    const iv = toInterval(receipt("s", "2026-12-03T08:00:00Z", 1.001, "exact"));
    expect(iv).toEqual({ lo: t - 1001, hi: t + 1001 });
  });
});

describe("unbounded windows", () => {
  it("reports a null latest when the window has no upper bound", () => {
    const r = decide({ deadline: D, observations: [receipt("s", "2026-12-03T07:50:00Z", 60, "not_before")] });
    expect(r.window?.earliest).toBe("2026-12-03T07:49:00.000Z");
    expect(r.window?.latest).toBeNull();
    expect(r.verdict).toBe("INCONCLUSIVE");
  });

  it("reports a null earliest when the window has no lower bound", () => {
    const r = decide({ deadline: D, observations: [receipt("s", "2026-12-03T07:50:00Z", 60, "not_after")] });
    expect(r.window?.earliest).toBeNull();
    expect(r.window?.latest).toBe("2026-12-03T07:51:00.000Z");
    expect(r.verdict).toBe("ON_TIME");
  });
});

describe("findConflicts", () => {
  it("detects a conflict between (−∞, T] and [T+1s, +∞)", () => {
    const T = "2026-12-03T08:00:00Z";
    const after = "2026-12-03T08:00:01Z";
    const observations = [receipt("before", T, 0, "not_after"), receipt("after", after, 0, "not_before")];
    expect(findConflicts(observations)).toEqual([{ a: "before", b: "after", gapMs: 1000 }]);
    const r = decide({ deadline: D, observations });
    expect(r.verdict).toBe("CONTRADICTORY");
    expect(r.conflicts).toEqual([{ a: "before", b: "after", gapMs: 1000 }]);
  });
});
