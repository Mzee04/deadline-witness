export class ZonedTimeError extends Error {
  constructor(
    public code: "gap" | "ambiguous" | "invalid",
    message: string,
    public candidates: string[] = [],
  ) {
    super(message);
    this.name = "ZonedTimeError";
  }
}

/** Maximum Intl.DateTimeFormat instances retained across requests. */
export const FORMATTER_CACHE_MAX = 32;

const formatterCache = new Map<string, Intl.DateTimeFormat>();

/** Visible cache size, for tests that prove the bound. */
export function formatterCacheSize(): number {
  return formatterCache.size;
}

/** Whether a time-zone spelling is currently in the cache, for eviction tests. */
export function formatterCacheHas(timeZone: string): boolean {
  return formatterCache.has(timeZone);
}

function rememberFormatter(key: string, formatter: Intl.DateTimeFormat): void {
  if (formatterCache.has(key)) formatterCache.delete(key);
  else if (formatterCache.size >= FORMATTER_CACHE_MAX) {
    const oldest = formatterCache.keys().next().value;
    if (oldest !== undefined) formatterCache.delete(oldest);
  }
  formatterCache.set(key, formatter);
}

function formatterFor(timeZone: string): Intl.DateTimeFormat {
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

/** Build a UTC epoch without Date.UTC's 0–99 → 1900–1999 remapping. */
export function utcMsFromParts(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms = 0,
): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, ms);
  return date.getTime();
}

function padYear(year: string | number): string {
  const n = Number(year);
  const sign = n < 0 ? "-" : "";
  return `${sign}${String(Math.abs(n)).padStart(4, "0")}`;
}

function partsMap(formatter: Intl.DateTimeFormat, date: Date): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return map;
}

export function isIanaTimeZone(name: string): boolean {
  if (typeof name !== "string" || name.trim() === "") return false;
  try {
    formatterFor(name).format(0);
    return true;
  } catch {
    return false;
  }
}

export function timeZoneOffsetMs(date: Date, timeZone: string, formatter = formatterFor(timeZone)): number {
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

export function formatWall(hh: number, mm: number, ss: number, ms: number): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}.${pad(ms, 3)}`;
}

export function parseWallTime(time: string): { hh: number; mm: number; ss: number; ms: number; wall: string } {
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

export function parseDate(date: string): string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ZonedTimeError("invalid", "Date is required");
  }
  return date;
}

export function isoToZonedParts(
  iso: string,
  timeZone: string,
  formatter = formatterFor(timeZone),
): { date: string; time: string; wall: string } {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) throw new TypeError("Invalid instant");
  const map = partsMap(formatter, date);
  const time = formatWall(Number(map.hour), Number(map.minute), Number(map.second), date.getMilliseconds());
  const day = `${padYear(map.year ?? "0")}-${map.month}-${map.day}`;
  return { date: day, time, wall: `${day}T${time}` };
}

const OFFSET_PROBE_STEP = 15 * 60 * 1000;
const OFFSET_PROBE_WINDOW = 36 * 60 * 60 * 1000;

export function zonedTimeCandidates(date: string, time: string, timeZone: string): string[] {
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
  const offsets = new Set<number>();
  for (const origin of [resolved.getTime(), utcGuess]) {
    for (let delta = -OFFSET_PROBE_WINDOW; delta <= OFFSET_PROBE_WINDOW; delta += OFFSET_PROBE_STEP) {
      offsets.add(timeZoneOffsetMs(new Date(origin + delta), timeZone, formatter));
    }
  }
  const want = `${dateStr}T${wall}`;
  const found: string[] = [];
  const seen = new Set<string>();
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

export function zonedTimeToIso(date: string, time: string, timeZone: string, occurrence?: string): string {
  if (!isIanaTimeZone(timeZone)) throw new ZonedTimeError("invalid", "Must be a valid IANA time zone name");
  const found = zonedTimeCandidates(date, time, timeZone);
  if (found.length === 0) {
    throw new ZonedTimeError("gap", `That local time does not exist in ${timeZone} on this date (daylight saving gap).`);
  }
  if (found.length === 1) return found[0]!;
  if (occurrence === "earlier") return found[0]!;
  if (occurrence === "later") return found[found.length - 1]!;
  if (occurrence && found.includes(occurrence)) return occurrence;
  throw new ZonedTimeError(
    "ambiguous",
    `That local time occurs twice in ${timeZone} on this date. Choose the earlier or later occurrence.`,
    found,
  );
}

/** Convert `{ clock, timeZone, occurrence? }` to an ISO instant. */
export function zonedClockToIso(clock: string, timeZone: string, occurrence?: string): string {
  const sep = clock.indexOf("T");
  if (sep < 0) throw new ZonedTimeError("invalid", "Local clock must be YYYY-MM-DDTHH:mm:ss[.sss]");
  return zonedTimeToIso(clock.slice(0, sep), clock.slice(sep + 1), timeZone, occurrence);
}
