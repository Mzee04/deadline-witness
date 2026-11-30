import { describe, expect, it } from "vitest";
import { Case } from "../src/core/types.js";
import { zonedClockToIso, zonedTimeToIso } from "../src/core/tz.js";
import { decide } from "../src/core/verdict.js";

describe("zonedClockToIso", () => {
  it("converts Pacific Standard Time and Pacific Daylight Time", () => {
    expect(zonedClockToIso("2026-12-02T23:59:59", "America/Los_Angeles")).toBe("2026-12-03T07:59:59.000Z");
    expect(zonedClockToIso("2026-06-02T23:59:59", "America/Los_Angeles")).toBe("2026-06-03T06:59:59.000Z");
  });

  it("treats Africa/Lagos as UTC+1 with no daylight saving", () => {
    expect(zonedClockToIso("2026-12-03T09:00:00", "Africa/Lagos")).toBe("2026-12-03T08:00:00.000Z");
    expect(zonedClockToIso("2026-06-03T09:00:00", "Africa/Lagos")).toBe("2026-06-03T08:00:00.000Z");
  });

  it("rejects a spring-forward gap", () => {
    expect(() => zonedTimeToIso("2026-03-08", "02:30:00", "America/Los_Angeles")).toThrow(/does not exist|daylight saving gap/i);
  });

  it("requires an occurrence for a fallback hour, including a half-hour fold", () => {
    expect(() => zonedClockToIso("2026-11-01T01:30:00", "America/Los_Angeles")).toThrow(/occurs twice/i);
    expect(zonedClockToIso("2026-11-01T01:30:00", "America/Los_Angeles", "later")).toBe("2026-11-01T09:30:00.000Z");
    expect(zonedClockToIso("2026-04-05T01:45:00", "Australia/Lord_Howe", "earlier")).not.toBe(
      zonedClockToIso("2026-04-05T01:45:00", "Australia/Lord_Howe", "later"),
    );
  });
});

describe("Case zoned inputs", () => {
  it("still accepts ISO instants with offsets", () => {
    const c = Case.parse({
      deadline: "2026-12-03T08:00:00Z",
      observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 5 }],
    });
    expect(c.deadline).toBe("2026-12-03T08:00:00Z");
    expect(decide(c).verdict).toBe("ON_TIME");
  });

  it("accepts a deadline and observation as IANA wall clocks", () => {
    const c = Case.parse({
      deadline: { clock: "2026-12-02T23:59:59", timeZone: "America/Los_Angeles" },
      observations: [{
        id: "s",
        kind: "server_receipt",
        at: { clock: "2026-12-02T23:50:00", timeZone: "America/Los_Angeles" },
        skewSeconds: 0,
      }],
    });
    expect(c.deadline).toBe("2026-12-03T07:59:59.000Z");
    expect(c.observations[0]?.at).toBe("2026-12-03T07:50:00.000Z");
    expect(decide(c).verdict).toBe("ON_TIME");
  });

  it("rejects an unknown time zone and a spring-forward gap", () => {
    expect(() =>
      Case.parse({
        deadline: { clock: "2026-12-02T23:59:59", timeZone: "Not/AZone" },
        observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 0 }],
      }),
    ).toThrow(/IANA time zone/i);
    expect(() =>
      Case.parse({
        deadline: { clock: "2026-03-08T02:30:00", timeZone: "America/Los_Angeles" },
        observations: [{ id: "s", kind: "server_receipt", at: "2026-03-08T03:30:00-08:00", skewSeconds: 0 }],
      }),
    ).toThrow(/does not exist|daylight saving gap/i);
  });
});
