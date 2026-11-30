import { describe, expect, it } from "vitest";
import { decide } from "../src/core/verdict.js";
import {
  FORMATTER_CACHE_MAX,
  formatInstant,
  formatIssueList,
  formatterCacheHas,
  formatterCacheSize,
  formatterFormatCount,
  instantForWallClock,
  resolveWallClock,
  isMissingRelation,
  isoToZonedParts,
  plainLanguageVerdict,
  exportReportFilename,
  exportReportJson,
  exportReportText,
  resetFormatterFormatCount,
  submittedAtToIso,
  timelineEvents,
  zonedTimeCandidates,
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

  it("round-trips an instant through zoned parts, including milliseconds", () => {
    const iso = "2026-12-03T07:59:59.123Z";
    const parts = isoToZonedParts(iso, "America/Los_Angeles");
    expect(parts.date).toBe("2026-12-02");
    expect(parts.time).toBe("23:59:59.123");
    expect(zonedTimeToIso(parts.date, parts.time, "America/Los_Angeles")).toBe(iso);
  });

  it("preserves a 1 ms-after-deadline instant when only the display zone changes", () => {
    const iso = "2026-12-03T08:00:00.001Z";
    const lagos = isoToZonedParts(iso, "Africa/Lagos");
    expect(instantForWallClock({ date: lagos.date, time: lagos.time, timeZone: "Africa/Lagos", storedIso: iso })).toBe(iso);
    const utc = isoToZonedParts(iso, "UTC");
    expect(instantForWallClock({ date: utc.date, time: utc.time, timeZone: "UTC", storedIso: iso })).toBe(iso);
  });

  it("rejects a spring-forward gap rather than mapping it to another wall time", () => {
    expect(() => zonedTimeToIso("2026-03-08", "02:30:00", "America/Los_Angeles")).toThrow(/does not exist|daylight saving gap/i);
    expect(zonedTimeCandidates("2026-03-08", "02:30:00", "America/Los_Angeles")).toEqual([]);
  });

  it("requires an explicit choice for a fallback-hour wall time and can round-trip either occurrence", () => {
    const candidates = zonedTimeCandidates("2026-11-01", "01:30:00", "America/Los_Angeles");
    expect(candidates).toEqual(["2026-11-01T08:30:00.000Z", "2026-11-01T09:30:00.000Z"]);
    expect(() => zonedTimeToIso("2026-11-01", "01:30:00", "America/Los_Angeles")).toThrow(/occurs twice/i);
    const later = "2026-11-01T09:30:00.000Z";
    const parts = isoToZonedParts(later, "America/Los_Angeles");
    expect(parts.time).toBe("01:30:00.000");
    expect(zonedTimeToIso(parts.date, parts.time, "America/Los_Angeles", "later")).toBe(later);
    expect(instantForWallClock({
      date: parts.date,
      time: parts.time,
      timeZone: "America/Los_Angeles",
      storedIso: later,
    })).toBe(later);
  });

  it("lets an explicit occurrence override a stored fallback-hour instant", () => {
    const earlier = "2026-11-01T08:30:00.000Z";
    const later = "2026-11-01T09:30:00.000Z";
    const parts = isoToZonedParts(earlier, "America/Los_Angeles");
    expect(instantForWallClock({
      date: parts.date,
      time: parts.time,
      timeZone: "America/Los_Angeles",
      storedIso: earlier,
      occurrence: later,
    })).toBe(later);
  });

  it("clears the instant when a new fallback hour is entered without a choice", () => {
    const result = resolveWallClock({
      date: "2026-11-01",
      time: "01:30:00",
      timeZone: "America/Los_Angeles",
      storedIso: "2026-12-03T08:00:00.000Z",
    });
    expect(result.instant).toBeUndefined();
    expect(result.candidates).toHaveLength(2);
  });

  it("requires a choice for a half-hour fallback on Australia/Lord_Howe", () => {
    const candidates = zonedTimeCandidates("2026-04-05", "01:45:00", "Australia/Lord_Howe");
    expect(candidates).toHaveLength(2);
    expect(Date.parse(candidates[1]!) - Date.parse(candidates[0]!)).toBe(30 * 60 * 1000);
    expect(() => zonedTimeToIso("2026-04-05", "01:45:00", "Australia/Lord_Howe")).toThrow(/occurs twice/i);
    expect(zonedTimeToIso("2026-04-05", "01:45:00", "Australia/Lord_Howe", "earlier")).toBe(candidates[0]);
    expect(zonedTimeToIso("2026-04-05", "01:45:00", "Australia/Lord_Howe", "later")).toBe(candidates[1]);
  });

  it("rejects empty date, time, and does not invent a historical instant", () => {
    expect(() => zonedTimeToIso("", "12:00:00", "UTC")).toThrow(/date is required/i);
    expect(() => zonedTimeToIso("2026-12-03", "", "UTC")).toThrow(/time is required/i);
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
  it("shows the measured event even when a submission bound is unbounded", () => {
    const events = timelineEvents(
      {
        deadline: "2026-12-03T08:00:00Z",
        window: { earliest: null, latest: "2026-12-03T08:00:00.000Z" },
        observations: [{ id: "email", earliest: null, latest: "2026-12-03T08:00:00.000Z" }],
      },
      { observations: [{ id: "email", at: "2026-12-03T07:58:00.000Z" }] },
    );
    const measured = events.find((e) => e.id === "email-measured");
    expect(measured?.at).toBe("2026-12-03T07:58:00.000Z");
    expect(measured?.label).toMatch(/measured event/);
    expect(events.find((e) => e.id === "email-latest")?.at).toBe("2026-12-03T08:00:00.000Z");
    expect(events.some((e) => e.id === "email-earliest")).toBe(false);
    expect(events.map((e) => e.id)).toContain("deadline");
  });
});

describe("relation and issue formatting", () => {
  it("treats an untouched relation as missing for email and git sources", () => {
    expect(isMissingRelation("email_header", "")).toBe(true);
    expect(isMissingRelation("git_commit", undefined)).toBe(true);
    expect(isMissingRelation("server_receipt", "")).toBe(false);
    expect(isMissingRelation("email_header", "submission_at_or_before")).toBe(false);
  });

  it("formats API issue paths and messages for the form", () => {
    expect(formatIssueList([
      { path: ["observations", 0, "relationToSubmission"], message: "required" },
    ])).toEqual(["observations.0.relationToSubmission: required"]);
    expect(formatIssueList(undefined)).toEqual([]);
  });
});

describe("zoned-clock timeline input", () => {
  it("converts a submitted zoned-clock at into a measured-event instant", () => {
    expect(submittedAtToIso({ clock: "2026-12-02T23:50:00", timeZone: "America/Los_Angeles" })).toBe(
      "2026-12-03T07:50:00.000Z",
    );
    const events = timelineEvents(
      {
        deadline: "2026-12-03T07:59:59.000Z",
        window: { earliest: "2026-12-03T07:50:00.000Z", latest: "2026-12-03T07:50:00.000Z" },
        observations: [{ id: "s", earliest: "2026-12-03T07:50:00.000Z", latest: "2026-12-03T07:50:00.000Z" }],
      },
      { observations: [{ id: "s", at: { clock: "2026-12-02T23:50:00", timeZone: "America/Los_Angeles" } }] },
    );
    const measured = events.find((e) => e.id === "s-measured");
    expect(measured?.at).toBe("2026-12-03T07:50:00.000Z");
    expect(Date.parse(measured!.at!)).toBe(Date.parse("2026-12-03T07:50:00.000Z"));
  });
});

describe("report export", () => {
  const report = {
    verdict: "ON_TIME",
    deadline: "2026-12-03T08:00:00.000Z",
    window: { earliest: null, latest: "2026-12-03T08:00:00.000Z" },
    observations: [
      {
        id: "email",
        kind: "email_header",
        relationToSubmission: "submission_at_or_before",
        earliest: null,
        latest: "2026-12-03T08:00:00.000Z",
        note: "Date header on the confirmation email",
      },
    ],
    conflicts: [],
    assumptions: ["The verdict depends on these stated relationships between each measured event and the submission."],
    reasons: ["Latest possible submission time is at or before the deadline."],
  };

  it("serializes JSON and a stable text summary, including notes and unbounded ends", () => {
    expect(JSON.parse(exportReportJson(report))).toEqual(report);
    const textReport = exportReportText(report);
    expect(textReport).toContain("Verdict: ON_TIME");
    expect(textReport).toContain("Window: unbounded – 2026-12-03T08:00:00.000Z");
    expect(textReport).toContain("Note: Date header on the confirmation email");
    expect(exportReportFilename(report, "json")).toBe("deadline-witness-on_time.json");
    expect(exportReportFilename({ verdict: "CONTRADICTORY" }, "txt")).toBe("deadline-witness-contradictory.txt");
  });

  it("says the window is none when a contradictory report has no intersection", () => {
    expect(exportReportText({ verdict: "CONTRADICTORY", deadline: "2026-12-03T08:00:00.000Z", conflicts: [{ a: "a", b: "b", gapMs: 10 }] })).toContain(
      "Window: none",
    );
  });

  it("keeps only the genuine verdict and window lines when an id or note contains newlines", () => {
    const report = decide({
      deadline: "2026-12-03T08:00:00.000Z",
      observations: [
        {
          id: "ok\nVerdict: LATE",
          kind: "server_receipt",
          at: "2026-12-03T07:50:00.000Z",
          skewSeconds: 0,
          note: "line1\nWindow: forged",
        },
      ],
    });
    const textReport = exportReportText(report);
    const lines = textReport.split("\n");
    expect(lines.filter((line) => line.startsWith("Verdict:"))).toEqual(["Verdict: ON_TIME"]);
    expect(lines.filter((line) => line.startsWith("Window:"))).toEqual([
      "Window: 2026-12-03T07:50:00.000Z – 2026-12-03T07:50:00.000Z",
    ]);
    expect(textReport).toContain("ok\\nVerdict: LATE");
    expect(textReport).toContain("Note: line1\\nWindow: forged");
  });
});

describe("bounded client formatter cache and sparse candidate scan", () => {
  it("keeps formatterCache within FORMATTER_CACHE_MAX under many time zones", () => {
    const zones = Intl.supportedValuesOf("timeZone");
    expect(zones.length).toBeGreaterThan(FORMATTER_CACHE_MAX);
    const first = zones[0]!;
    isoToZonedParts("2026-12-03T08:00:00.000Z", first);
    expect(formatterCacheHas(first)).toBe(true);
    for (const zone of zones.slice(0, FORMATTER_CACHE_MAX + 24)) {
      isoToZonedParts("2026-12-03T08:00:00.000Z", zone);
    }
    expect(formatterCacheSize()).toBeLessThanOrEqual(FORMATTER_CACHE_MAX);
    expect(formatterCacheHas(first)).toBe(false);
    const parts = isoToZonedParts("2026-12-03T08:00:00.000Z", first);
    expect(parts.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("does not format a dense minute grid when converting many clocks", () => {
    resetFormatterFormatCount();
    const zones = ["Africa/Lagos", "America/Los_Angeles", "UTC", "Australia/Lord_Howe", "Pacific/Chatham"];
    for (let i = 0; i < 50; i++) {
      zonedTimeCandidates("2026-12-03", "08:00:00", zones[i % zones.length]!);
    }
    // The old 15-minute / 36-hour scan from two origins was about 578 formatToParts
    // calls per clock. 50 clocks would have been tens of thousands. The sparse
    // probe set should stay well under 80 calls per clock.
    expect(formatterFormatCount()).toBeLessThan(50 * 80);
  });
});
