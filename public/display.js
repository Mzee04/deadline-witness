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

export const KINDS_REQUIRING_RELATION = ["email_header", "git_commit"];

export function requiresRelation(kind) {
  return KINDS_REQUIRING_RELATION.includes(kind);
}

export function isMissingRelation(kind, relation) {
  return requiresRelation(kind) && (relation === undefined || relation === "");
}

export class ZonedTimeError extends Error {
  /**
   * @param {"gap" | "ambiguous" | "invalid"} code
   * @param {string} message
   * @param {string[]} [candidates]
   */
  constructor(code, message, candidates = []) {
    super(message);
    this.name = "ZonedTimeError";
    this.code = code;
    this.candidates = candidates;
  }
}

/**
 * Offset of `timeZone` at instant `date`, in milliseconds east of UTC.
 * The offset is computed on the whole-second truncated instant so fractional
 * seconds on the input do not leak into the offset.
 * @param {Date} date
 * @param {string} timeZone
 */
/** UTC epoch without Date.UTC's 0–99 → 1900–1999 remapping. */
export function utcMsFromParts(year, month, day, hour, minute, second, ms = 0) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, ms);
  return date.getTime();
}

function padYear(year) {
  const n = Number(year);
  const sign = n < 0 ? "-" : "";
  return `${sign}${String(Math.abs(n)).padStart(4, "0")}`;
}

/** Maximum Intl.DateTimeFormat instances retained in the page cache. */
export const FORMATTER_CACHE_MAX = 32;

const formatterCache = new Map();
let formatCallCount = 0;

/** Visible cache size, for tests that prove the bound. */
export function formatterCacheSize() {
  return formatterCache.size;
}

/** Whether a time-zone spelling is currently in the cache, for eviction tests. */
export function formatterCacheHas(timeZone) {
  return formatterCache.has(timeZone);
}

/** formatToParts calls since the last reset, for tests that prove the scan stays small. */
export function formatterFormatCount() {
  return formatCallCount;
}

export function resetFormatterFormatCount() {
  formatCallCount = 0;
}

function rememberFormatter(key, formatter) {
  if (formatterCache.has(key)) formatterCache.delete(key);
  else if (formatterCache.size >= FORMATTER_CACHE_MAX) {
    const oldest = formatterCache.keys().next().value;
    if (oldest !== undefined) formatterCache.delete(oldest);
  }
  formatterCache.set(key, formatter);
}

function formatterFor(timeZone) {
  const cached = formatterCache.get(timeZone);
  if (cached) {
    formatterCache.delete(timeZone);
    formatterCache.set(timeZone, cached);
    return cached;
  }
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  rememberFormatter(timeZone, formatter);
  return formatter;
}

function partsMap(formatter, date) {
  /** @type {Record<string, string>} */
  const map = {};
  formatCallCount += 1;
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return map;
}

export function timeZoneOffsetMs(date, timeZone, formatter = formatterFor(timeZone)) {
  const truncated = new Date(Math.trunc(date.getTime() / 1000) * 1000);
  const map = partsMap(formatter, truncated);
  const asUtc = utcMsFromParts(
    Number(map.year),
    Number(map.month),
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - truncated.getTime();
}

/**
 * @param {string} time
 * @returns {{ hh: number, mm: number, ss: number, ms: number, wall: string }}
 */
export function parseWallTime(time) {
  if (typeof time !== "string" || time.trim() === "") {
    throw new ZonedTimeError("invalid", "Time is required");
  }
  const match = time.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
  if (!match) throw new ZonedTimeError("invalid", "Time must be HH:mm, HH:mm:ss, or HH:mm:ss.sss");
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = Number(match[3] || 0);
  const ms = Number((match[4] || "0").padEnd(3, "0"));
  if (hh > 23 || mm > 59 || ss > 59) throw new ZonedTimeError("invalid", "Time is out of range");
  return { hh, mm, ss, ms, wall: formatWall(hh, mm, ss, ms) };
}

/** @param {string} date */
export function parseDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ZonedTimeError("invalid", "Date is required");
  }
  return date;
}

export function formatWall(hh, mm, ss, ms) {
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}.${pad(ms, 3)}`;
}

export function normalizeWallTime(time) {
  return parseWallTime(time).wall;
}

/**
 * Instants that correspond to this wall-clock time in `timeZone`.
 * @param {string} date
 * @param {string} time
 * @param {string} timeZone
 * @returns {string[]}
 */
export function zonedTimeCandidates(date, time, timeZone) {
  const dateStr = parseDate(date);
  const { hh, mm, ss, ms, wall } = parseWallTime(time);
  const utcGuess = utcMsFromParts(
    Number(dateStr.slice(0, 4)),
    Number(dateStr.slice(5, 7)),
    Number(dateStr.slice(8, 10)),
    hh,
    mm,
    ss,
    ms,
  );
  if (!Number.isFinite(utcGuess)) throw new ZonedTimeError("invalid", "Invalid date or time");
  const formatter = formatterFor(timeZone);
  let resolved = new Date(utcGuess - timeZoneOffsetMs(new Date(utcGuess), timeZone, formatter));
  resolved = new Date(utcGuess - timeZoneOffsetMs(resolved, timeZone, formatter));
  const offsets = new Set();
  // Sparse probes around the guess, including half-hour and long offsets, instead
  // of formatting every few minutes across a multi-hour window.
  const probeOffsetsMs = [
    0,
    15 * 60 * 1000,
    30 * 60 * 1000,
    45 * 60 * 1000,
    60 * 60 * 1000,
    90 * 60 * 1000,
    2 * 60 * 60 * 1000,
    3 * 60 * 60 * 1000,
    14 * 60 * 60 * 1000,
    25 * 60 * 60 * 1000,
    36 * 60 * 60 * 1000,
  ];
  for (const origin of [resolved.getTime(), utcGuess]) {
    for (const delta of probeOffsetsMs) {
      offsets.add(timeZoneOffsetMs(new Date(origin + delta), timeZone, formatter));
      if (delta !== 0) {
        offsets.add(timeZoneOffsetMs(new Date(origin - delta), timeZone, formatter));
      }
    }
  }
  const want = `${dateStr}T${wall}`;
  /** @type {string[]} */
  const found = [];
  const seen = new Set();
  for (const offset of offsets) {
    const iso = new Date(utcGuess - offset).toISOString();
    if (seen.has(iso)) continue;
    try {
      if (isoToZonedParts(iso, timeZone, formatter).wall === want) {
        seen.add(iso);
        found.push(iso);
      }
    } catch {
      /* skip instants that cannot be formatted in this zone */
    }
  }
  found.sort();
  return found;
}

/**
 * Convert a wall-clock date and time in an IANA time zone to an ISO instant.
 * `time` may be `HH:mm`, `HH:mm:ss`, or `HH:mm:ss.sss`.
 * For a repeated (fallback) hour, pass `occurrence`: `"earlier"`, `"later"`, or a candidate ISO string.
 * @param {string} date
 * @param {string} time
 * @param {string} timeZone
 * @param {string} [occurrence]
 */
export function zonedTimeToIso(date, time, timeZone, occurrence) {
  const found = zonedTimeCandidates(date, time, timeZone);
  if (found.length === 0) {
    throw new ZonedTimeError(
      "gap",
      `That local time does not exist in ${timeZone} on this date (daylight saving gap).`,
    );
  }
  if (found.length === 1) return found[0];
  if (occurrence === "earlier") return found[0];
  if (occurrence === "later") return found[found.length - 1];
  if (occurrence && found.includes(occurrence)) return occurrence;
  throw new ZonedTimeError(
    "ambiguous",
    `That local time occurs twice in ${timeZone} on this date. Choose the earlier or later occurrence.`,
    found,
  );
}

/**
 * Resolve a wall-clock time, preferring an explicit occurrence over a stored instant.
 * @param {{ date: string, time: string, timeZone: string, storedIso?: string, occurrence?: string }} input
 * @returns {{ instant?: string, candidates: string[], error?: string }}
 */
export function resolveWallClock(input) {
  /** @type {string[]} */
  let candidates = [];
  try {
    parseDate(input.date);
    parseWallTime(input.time);
    candidates = zonedTimeCandidates(input.date, input.time, input.timeZone);
  } catch (err) {
    return { instant: undefined, candidates, error: err instanceof Error ? err.message : String(err) };
  }
  if (candidates.length === 0) {
    return {
      instant: undefined,
      candidates,
      error: `That local time does not exist in ${input.timeZone} on this date (daylight saving gap).`,
    };
  }
  if (input.occurrence === "earlier") return { instant: candidates[0], candidates };
  if (input.occurrence === "later") return { instant: candidates[candidates.length - 1], candidates };
  if (input.occurrence && candidates.includes(input.occurrence)) {
    return { instant: input.occurrence, candidates };
  }
  if (!input.occurrence && input.storedIso && candidates.includes(input.storedIso)) {
    return { instant: input.storedIso, candidates };
  }
  if (candidates.length === 1) return { instant: candidates[0], candidates };
  return {
    instant: undefined,
    candidates,
    error: `That local time occurs twice in ${input.timeZone} on this date. Choose the earlier or later occurrence.`,
  };
}

/**
 * Convert a wall-clock time to an instant, or throw if it cannot yet be resolved.
 * @param {{ date: string, time: string, timeZone: string, storedIso?: string, occurrence?: string }} input
 */
export function instantForWallClock(input) {
  const result = resolveWallClock(input);
  if (!result.instant) {
    const code = result.candidates.length > 1 ? "ambiguous" : result.candidates.length === 0 ? "gap" : "invalid";
    throw new ZonedTimeError(code, result.error ?? "Invalid date or time", result.candidates);
  }
  return result.instant;
}

/**
 * Split an instant into a YYYY-MM-DD date and HH:mm:ss.sss time in `timeZone`.
 * @param {string} iso
 * @param {string} timeZone
 */
export function isoToZonedParts(iso, timeZone, formatter = formatterFor(timeZone)) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) throw new TypeError("Invalid instant");
  const map = partsMap(formatter, date);
  const time = formatWall(Number(map.hour), Number(map.minute), Number(map.second), date.getMilliseconds());
  const day = `${padYear(map.year ?? "0")}-${map.month}-${map.day}`;
  return { date: day, time, wall: `${day}T${time}` };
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
 * @param {unknown} issues
 */
export function formatIssueList(issues) {
  if (!Array.isArray(issues)) return [];
  return issues.map((issue) => {
    const path = Array.isArray(issue?.path) ? issue.path.filter((p) => p !== undefined && p !== "").join(".") : "";
    const message = typeof issue?.message === "string" ? issue.message : "Invalid value";
    return path ? `${path}: ${message}` : message;
  });
}

/**
 * @param {{
 *   deadline: string,
 *   window: { earliest: string | null, latest: string | null } | null,
 *   observations: Array<{ id: string, earliest: string | null, latest: string | null }>,
 * }} report
 * @param {{ observations?: Array<{ id: string, at: string }> }} [submitted]
 */

/**
 * Normalise a submitted observation `at` (ISO instant or zoned clock) to an ISO instant.
 * @param {unknown} at
 * @returns {string | null}
 */
export function submittedAtToIso(at) {
  if (typeof at === "string") {
    const ms = Date.parse(at);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (at && typeof at === "object" && typeof at.clock === "string" && typeof at.timeZone === "string") {
    const sep = at.clock.indexOf("T");
    if (sep < 0) return null;
    try {
      return zonedTimeToIso(at.clock.slice(0, sep), at.clock.slice(sep + 1), at.timeZone, at.occurrence);
    } catch {
      return null;
    }
  }
  return null;
}

export function timelineEvents(report, submitted) {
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
  const measured = new Map((submitted?.observations ?? []).map((o) => [o.id, submittedAtToIso(o.at)]));
  for (const observation of report.observations) {
    const at = measured.get(observation.id);
    if (at) {
      events.push({
        id: `${observation.id}-measured`,
        role: "observation",
        at,
        label: `Observation ${observation.id} (measured event)`,
        sort: Date.parse(at),
      });
    }
    if (observation.earliest) {
      events.push({
        id: `${observation.id}-earliest`,
        role: "bound",
        at: observation.earliest,
        label: `Observation ${observation.id} earliest submission`,
        sort: Date.parse(observation.earliest),
      });
    }
    if (observation.latest) {
      events.push({
        id: `${observation.id}-latest`,
        role: "bound",
        at: observation.latest,
        label: `Observation ${observation.id} latest submission`,
        sort: Date.parse(observation.latest),
      });
    }
  }
  events.sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
  return events.map(({ sort: _sort, ...event }) => event);
}

/** Instant for a stable report export: ISO, or `unbounded` when that end is null. */
export function exportInstant(iso) {
  if (iso === null || iso === undefined) return "unbounded";
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "invalid time";
}

/** Render a user- or engine-provided string as a single text-report line. */
export function exportSafeText(value) {
  return String(value ?? "")
    .replaceAll("\\", "\\\\")
    .replaceAll("\r", "\\r")
    .replaceAll("\n", "\\n")
    .replaceAll("\t", "\\t")
    .replace(/[\u0000-\u001F\u007F]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Pretty-printed JSON of a report, with a trailing newline. */
export function exportReportJson(report) {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/**
 * Stable plain-text summary of a report. Instants stay in UTC ISO form so
 * regression fixtures do not depend on a display time zone.
 * @param {object} report
 */
export function exportReportText(report) {
  const lines = [
    "DeadlineWitness report",
    `Verdict: ${exportSafeText(report.verdict)}`,
    `Deadline: ${exportInstant(report.deadline)}`,
    `Window: ${report.window ? `${exportInstant(report.window.earliest)} – ${exportInstant(report.window.latest)}` : "none"}`,
  ];
  if (report.reasons?.length) {
    lines.push("", "Reasons:");
    for (const reason of report.reasons) lines.push(`- ${exportSafeText(reason)}`);
  }
  if (report.observations?.length) {
    lines.push("", "Observations:");
    for (const observation of report.observations) {
      const relation = observation.relationToSubmission ? `, ${exportSafeText(observation.relationToSubmission)}` : "";
      lines.push(
        `- ${exportSafeText(observation.id)} (${exportSafeText(observation.kind)}${relation}): ${exportInstant(observation.earliest)} – ${exportInstant(observation.latest)}`,
      );
      if (observation.note) lines.push(`  Note: ${exportSafeText(observation.note)}`);
    }
  }
  if (report.assumptions?.length) {
    lines.push("", "Assumptions:");
    for (const line of report.assumptions) lines.push(`- ${exportSafeText(line)}`);
  }
  if (report.conflicts?.length) {
    lines.push("", "Conflicts:");
    for (const conflict of report.conflicts) {
      lines.push(`- ${exportSafeText(conflict.a)} and ${exportSafeText(conflict.b)} cannot both be true (gap ${conflict.gapMs} ms).`);
    }
  }
  if (report.wouldSettle?.length) {
    lines.push("", "What would settle this:");
    for (const hint of report.wouldSettle) lines.push(`- ${exportSafeText(hint.explanation)}`);
  }
  return `${lines.join("\n")}\n`;
}

/** @param {{ verdict?: string }} report @param {string} ext */
export function exportReportFilename(report, ext) {
  const verdict = String(report?.verdict || "report").toLowerCase();
  return `deadline-witness-${verdict}.${ext}`;
}
