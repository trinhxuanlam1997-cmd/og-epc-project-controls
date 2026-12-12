import type { IsoDate } from "@/lib/types/project";

const MS_PER_DAY = 86_400_000;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Returns true when the value is a real calendar date in "YYYY-MM-DD" form. */
export function isIsoDate(value: string): value is IsoDate {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Parsed dates are memoised: calculations compare the same few thousand dates many times.
const parsed = new Map<string, number>();
const PARSED_CACHE_LIMIT = 100_000;

/** Parses an ISO date to a UTC timestamp (ms). Throws on invalid input. */
export function toUtcMs(date: IsoDate): number {
  const cached = parsed.get(date);
  if (cached !== undefined) return cached;
  if (!isIsoDate(date)) throw new Error(`Invalid ISO date: "${date}"`);
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (parsed.size >= PARSED_CACHE_LIMIT) parsed.clear();
  parsed.set(date, ms);
  return ms;
}

export function fromUtcMs(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromUtcMs(toUtcMs(date) + Math.round(days) * MS_PER_DAY);
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function diffDays(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

export function compareDates(a: IsoDate, b: IsoDate): number {
  return toUtcMs(a) - toUtcMs(b);
}

export function maxDate(dates: readonly IsoDate[]): IsoDate {
  if (dates.length === 0) throw new Error("maxDate requires at least one date");
  return dates.reduce((max, d) => (compareDates(d, max) > 0 ? d : max));
}

export function minDate(dates: readonly IsoDate[]): IsoDate {
  if (dates.length === 0) throw new Error("minDate requires at least one date");
  return dates.reduce((min, d) => (compareDates(d, min) < 0 ? d : min));
}

/**
 * Weekly dates starting at `start` (inclusive) and stepping 7 days while <= `end`.
 * If the last step falls before `end`, `end` itself is not appended.
 */
export function weeklyDates(start: IsoDate, end: IsoDate): IsoDate[] {
  if (compareDates(start, end) > 0) return [];
  const result: IsoDate[] = [];
  for (let d = start; compareDates(d, end) <= 0; d = addDays(d, 7)) {
    result.push(d);
  }
  return result;
}

/** First date on or after `date` that falls on the given weekday (0 = Sunday … 6 = Saturday). */
export function nextWeekday(date: IsoDate, weekday: number): IsoDate {
  const current = new Date(toUtcMs(date)).getUTCDay();
  return addDays(date, (weekday - current + 7) % 7);
}
