import { describe, expect, it } from "vitest";
import { Case, MAX_OBSERVATIONS } from "../src/core/types.js";
import { FORMATTER_CACHE_MAX, formatterCacheHas, formatterCacheSize, isIanaTimeZone, zonedClockToIso, zonedTimeCandidates, zonedTimeToIso } from "../src/core/tz.js";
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

  it("accepts valid UTC zoned clocks on both sides of years 0099 and 0100", () => {
    expect(zonedClockToIso("0099-12-02T23:59:59", "UTC")).toBe("0099-12-02T23:59:59.000Z");
    expect(zonedClockToIso("0100-01-01T00:00:00", "UTC")).toBe("0100-01-01T00:00:00.000Z");
  });

  it("finds both occurrences when Pacific/Apia repeated 1892-07-04", () => {
    const candidates = zonedTimeCandidates("1892-07-04", "12:00:00", "Pacific/Apia");
    expect(candidates).toHaveLength(2);
    expect(Date.parse(candidates[1]!) - Date.parse(candidates[0]!)).toBe(24 * 60 * 60 * 1000);
    expect(zonedClockToIso("1892-07-04T12:00:00", "Pacific/Apia", "earlier")).toBe(candidates[0]);
    expect(zonedClockToIso("1892-07-04T12:00:00", "Pacific/Apia", "later")).toBe(candidates[1]);
    expect(() => zonedClockToIso("1892-07-04T12:00:00", "Pacific/Apia")).toThrow(/occurs twice/i);
  });

  it("parses a maximum-size zoned request promptly", () => {
    const observations = Array.from({ length: MAX_OBSERVATIONS }, (_, i) => ({
      id: `o${i}`,
      kind: "server_receipt" as const,
      at: { clock: "2026-12-02T23:59:59", timeZone: "America/Los_Angeles" },
      skewSeconds: 1,
    }));
    const started = Date.now();
    const report = decide({
      deadline: { clock: "2026-12-03T00:00:00", timeZone: "America/Los_Angeles" },
      observations,
    });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(report.verdict).toBe("ON_TIME");
    expect(report.deadline).toBe("2026-12-03T08:00:00.000Z");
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

describe("formatterCache bound", () => {
  it("stays at or below FORMATTER_CACHE_MAX and still formats after eviction", () => {
    const zones = Intl.supportedValuesOf("timeZone");
    expect(zones.length).toBeGreaterThan(FORMATTER_CACHE_MAX * 2);

    // Insert the canonical names first so later distinct keys evict them.
    expect(isIanaTimeZone("Africa/Lagos")).toBe(true);
    expect(isIanaTimeZone("America/Los_Angeles")).toBe(true);

    const others = zones.filter((zone) => zone !== "Africa/Lagos" && zone !== "America/Los_Angeles");
    expect(others.length).toBeGreaterThan(FORMATTER_CACHE_MAX);

    const spellings = [
      "africa/lagos",
      "AMERICA/LOS_ANGELES",
      "america/los_angeles",
      ...others.slice(0, FORMATTER_CACHE_MAX + 10),
    ];
    for (const zone of spellings) {
      expect(isIanaTimeZone(zone)).toBe(true);
    }
    expect(formatterCacheSize()).toBeLessThanOrEqual(FORMATTER_CACHE_MAX);
    expect(formatterCacheHas("Africa/Lagos")).toBe(false);
    expect(formatterCacheHas("America/Los_Angeles")).toBe(false);

    // The exact keys inserted first were pushed out of the LRU window.
    expect(zonedClockToIso("2026-12-03T09:00:00", "Africa/Lagos")).toBe("2026-12-03T08:00:00.000Z");
    expect(zonedClockToIso("2026-12-02T23:59:59", "America/Los_Angeles")).toBe("2026-12-03T07:59:59.000Z");
    expect(formatterCacheSize()).toBeLessThanOrEqual(FORMATTER_CACHE_MAX);
  });

  it("does not cache an invalid time zone name", () => {
    const before = formatterCacheSize();
    expect(isIanaTimeZone("Not/AZone")).toBe(false);
    expect(formatterCacheSize()).toBe(before);
  });
});
