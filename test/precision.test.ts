import { describe, expect, it } from "vitest";
import { MAX_SKEW_SECONDS } from "../src/core/types.js";
import { decide } from "../src/core/verdict.js";

const D = "2026-12-03T08:00:00Z";
const receipt = (id: string, at: string, skewSeconds: number) => ({
  id,
  kind: "server_receipt" as const,
  at,
  skewSeconds,
});

describe("millisecond precision", () => {
  it("rejects an observation instant with more than three fractional-second digits", () => {
    expect(() => decide({ deadline: D, observations: [receipt("s", "2026-12-03T07:58:00.1234Z", 0)] })).toThrow();
  });

  it("rejects a deadline with more than three fractional-second digits", () => {
    expect(() =>
      decide({
        deadline: "2026-12-03T08:00:00.1234+01:00",
        observations: [receipt("s", "2026-12-03T07:58:00Z", 0)],
      }),
    ).toThrow();
  });

  it("accepts an instant with exactly three fractional-second digits", () => {
    const r = decide({
      deadline: "2026-12-03T08:00:00.123Z",
      observations: [receipt("s", "2026-12-03T08:00:00.123Z", 0)],
    });
    expect(r.verdict).toBe("ON_TIME");
  });

  it("rejects a clock error that is not a whole number of milliseconds", () => {
    expect(() => decide({ deadline: D, observations: [receipt("s", "2026-12-03T07:58:00Z", 0.0004)] })).toThrow();
  });

  it("rejects a skew just beyond a whole millisecond", () => {
    expect(() =>
      decide({
        deadline: "1970-01-01T00:00:00.001Z",
        observations: [receipt("s", "1970-01-01T00:00:00Z", 0.0010000005)],
      }),
    ).toThrow();
  });

  it("accepts a skew of 1.001 seconds, which is a whole number of milliseconds", () => {
    const r = decide({ deadline: D, observations: [receipt("s", "2026-12-03T07:59:00Z", 1.001)] });
    expect(r.verdict).toBe("ON_TIME");
    expect(r.window?.latest).toBe("2026-12-03T07:59:01.001Z");
  });

  it("accepts a clock error of one millisecond", () => {
    const r = decide({ deadline: D, observations: [receipt("s", "2026-12-03T07:59:00Z", 0.001)] });
    expect(r.verdict).toBe("ON_TIME");
    expect(r.window?.latest).toBe("2026-12-03T07:59:00.001Z");
  });

  it("accepts a clock error of exactly MAX_SKEW_SECONDS", () => {
    const r = decide({ deadline: D, observations: [receipt("s", "2026-12-03T07:00:00Z", MAX_SKEW_SECONDS)] });
    expect(r.window?.earliest).not.toBeNull();
    expect(r.window?.latest).not.toBeNull();
    expect(r.verdict).toBe("INCONCLUSIVE");
  });
});
