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

export function isIanaTimeZone(name: string): boolean {
  if (typeof name !== "string" || name.trim() === "") return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: name }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const truncated = new Date(Math.trunc(date.getTime() / 1000) * 1000);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(truncated);
  const map: Record<string, string> = {};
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

export function isoToZonedParts(iso: string, timeZone: string): { date: string; time: string; wall: string } {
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
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const time = formatWall(Number(map.hour), Number(map.minute), Number(map.second), date.getMilliseconds());
  return { date: `${map.year}-${map.month}-${map.day}`, time, wall: `${map.year}-${map.month}-${map.day}T${time}` };
}

export function zonedTimeCandidates(date: string, time: string, timeZone: string): string[] {
  const dateStr = parseDate(date);
  const { hh, mm, ss, ms, wall } = parseWallTime(time);
  const utcGuess =
    Date.UTC(
      Number(dateStr.slice(0, 4)),
      Number(dateStr.slice(5, 7)) - 1,
      Number(dateStr.slice(8, 10)),
      hh,
      mm,
      ss,
    ) + ms;
  if (!Number.isFinite(utcGuess)) throw new ZonedTimeError("invalid", "Invalid date or time");
  let resolved = new Date(utcGuess - timeZoneOffsetMs(new Date(utcGuess), timeZone));
  resolved = new Date(utcGuess - timeZoneOffsetMs(resolved, timeZone));
  const found: string[] = [];
  const seen = new Set<string>();
  const step = 60_000;
  const windowMs = 3 * 3_600_000;
  for (let delta = -windowMs; delta <= windowMs; delta += step) {
    const iso = new Date(resolved.getTime() + delta).toISOString();
    if (seen.has(iso)) continue;
    try {
      if (isoToZonedParts(iso, timeZone).wall === `${dateStr}T${wall}`) {
        seen.add(iso);
        found.push(iso);
      }
    } catch {
      /* skip */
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
