/** @typedef {"ON_TIME" | "LATE" | "INCONCLUSIVE" | "CONTRADICTORY"} Verdict */

export const VERDICT_COPY = {
  ON_TIME: "On time. Every possible instant in the window is at or before the deadline.",
  LATE: "Late. Every possible instant in the window is after the deadline.",
  INCONCLUSIVE: "Inconclusive. The window includes times both at or before the deadline and after it.",
  CONTRADICTORY: "Contradictory. The observations cannot all be true at once.",
};

export const TIME_ZONES = [
  "UTC",
  "Africa/Lagos",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
];

/**
 * Offset of `timeZone` at instant `date`, in milliseconds east of UTC.
 * @param {Date} date
 * @param {string} timeZone
 */
export function timeZoneOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  /** @type {Record<string, string>} */
  const map = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - date.getTime();
}

/**
 * Convert a wall-clock date and time in an IANA time zone to an ISO instant.
 * `time` may be `HH:mm` or `HH:mm:ss`.
 * @param {string} date YYYY-MM-DD
 * @param {string} time
 * @param {string} timeZone
 */
export function zonedTimeToIso(date, time, timeZone) {
  const timeParts = time.split(":");
  const hh = timeParts[0] ?? "00";
  const mm = timeParts[1] ?? "00";
  const ss = timeParts[2] ?? "00";
  const utcGuess = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
    Number(hh),
    Number(mm),
    Number(ss),
  );
  if (!Number.isFinite(utcGuess)) throw new TypeError("Invalid date or time");
  let instant = new Date(utcGuess);
  instant = new Date(utcGuess - timeZoneOffsetMs(instant, timeZone));
  instant = new Date(utcGuess - timeZoneOffsetMs(instant, timeZone));
  return instant.toISOString();
}

/**
 * Split an instant into a YYYY-MM-DD date and HH:mm:ss time in `timeZone`.
 * @param {string} iso
 * @param {string} timeZone
 */
export function isoToZonedParts(iso, timeZone) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) throw new TypeError("Invalid instant");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  /** @type {Record<string, string>} */
  const map = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}:${map.second}`,
  };
}

/**
 * @param {string | null} iso
 * @param {string} timeZone
 */
export function formatInstant(iso, timeZone) {
  if (iso === null) return "unbounded";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "invalid time";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
      hourCycle: "h23",
      timeZoneName: "shortOffset",
    }).format(new Date(ms));
  } catch {
    return iso;
  }
}

/**
 * @param {Verdict} verdict
 */
export function plainLanguageVerdict(verdict) {
  return VERDICT_COPY[verdict] ?? "Unknown verdict.";
}

/**
 * @param {{
 *   deadline: string,
 *   window: { earliest: string | null, latest: string | null } | null,
 *   observations: Array<{ id: string, earliest: string | null, latest: string | null }>,
 * }} report
 */
export function timelineEvents(report) {
  /** @type {Array<{ id: string, role: string, at: string | null, label: string, sort: number }>} */
  const events = [
    { id: "deadline", role: "deadline", at: new Date(report.deadline).toISOString(), label: "Deadline", sort: Date.parse(report.deadline) },
  ];
  if (report.window) {
    events.push({
      id: "window-start",
      role: "window-start",
      at: report.window.earliest,
      label: "Earliest possible submission",
      sort: report.window.earliest ? Date.parse(report.window.earliest) : Number.NEGATIVE_INFINITY,
    });
    events.push({
      id: "window-end",
      role: "window-end",
      at: report.window.latest,
      label: "Latest possible submission",
      sort: report.window.latest ? Date.parse(report.window.latest) : Number.POSITIVE_INFINITY,
    });
  }
  for (const observation of report.observations) {
    events.push({
      id: observation.id,
      role: "observation",
      at: observation.earliest,
      label: `Observation ${observation.id} earliest`,
      sort: observation.earliest ? Date.parse(observation.earliest) : Number.NEGATIVE_INFINITY,
    });
  }
  events.sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
  return events.map(({ sort: _sort, ...event }) => event);
}
