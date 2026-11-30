import { describe, expect, it } from "vitest";
import {
  formatInstant,
  isoToZonedParts,
  plainLanguageVerdict,
  timelineEvents,
  zonedTimeToIso,
} from "../public/display.js";

describe("plain-language verdicts", () => {
  it("explains each verdict in a full sentence", () => {
    expect(plainLanguageVerdict("ON_TIME")).toMatch(/on time/i);
    expect(plainLanguageVerdict("LATE")).toMatch(/late/i);
    expect(plainLanguageVerdict("INCONCLUSIVE")).toMatch(/inconclusive/i);
    expect(plainLanguageVerdict("CONTRADICTORY")).toMatch(/contradictory/i);
  });
});

describe("timezone conversion", () => {
  it("converts a Pacific Standard Time wall clock to an instant", () => {
    expect(zonedTimeToIso("2026-12-02", "23:59:59", "America/Los_Angeles")).toBe("2026-12-03T07:59:59.000Z");
  });

  it("applies Pacific Daylight Time in June (UTC−7)", () => {
    expect(zonedTimeToIso("2026-06-02", "23:59:59", "America/Los_Angeles")).toBe("2026-06-03T06:59:59.000Z");
  });

  it("treats Africa/Lagos as UTC+1 with no daylight saving", () => {
    expect(zonedTimeToIso("2026-12-03", "09:00:00", "Africa/Lagos")).toBe("2026-12-03T08:00:00.000Z");
    expect(zonedTimeToIso("2026-06-03", "09:00:00", "Africa/Lagos")).toBe("2026-06-03T08:00:00.000Z");
  });

  it("round-trips an instant through zoned parts", () => {
    const iso = "2026-12-03T07:59:59.000Z";
    const parts = isoToZonedParts(iso, "America/Los_Angeles");
    expect(parts).toEqual({ date: "2026-12-02", time: "23:59:59" });
    expect(zonedTimeToIso(parts.date, parts.time, "America/Los_Angeles")).toBe(iso);
  });
});

describe("formatInstant", () => {
  it("labels a null end as unbounded", () => {
    expect(formatInstant(null, "UTC")).toBe("unbounded");
  });

  it("formats an instant in the chosen zone, including the offset", () => {
    const text = formatInstant("2026-12-03T07:59:10.000Z", "America/Los_Angeles");
    expect(text).toContain("2026");
    expect(text).toMatch(/23:59:10/);
    expect(text).toMatch(/GMT-8|UTC-8|-08/);
  });
});

describe("timelineEvents", () => {
  it("includes the deadline and orders finite instants", () => {
    const events = timelineEvents({
      deadline: "2026-12-03T08:00:00Z",
      window: { earliest: "2026-12-03T07:58:00.000Z", latest: "2026-12-03T08:00:00.000Z" },
      observations: [
        { id: "email", earliest: null, latest: "2026-12-03T08:00:00.000Z" },
        { id: "server", earliest: "2026-12-03T07:59:05.000Z", latest: "2026-12-03T07:59:15.000Z" },
      ],
    });
    expect(events.map((e) => e.id)).toEqual(["email", "window-start", "server", "deadline", "window-end"]);
    expect(events.find((e) => e.role === "deadline")?.label).toBe("Deadline");
    expect(events[0]?.at).toBeNull();
  });
});
