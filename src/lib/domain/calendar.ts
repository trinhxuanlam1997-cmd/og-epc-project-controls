import type { IsoDate } from "@/lib/types/project";
import { addDays, compareDates, diffDays, toUtcMs } from "./dates";

/** Working weekdays, 0 = Sunday … 6 = Saturday. */
export type WorkWeek = readonly number[];

export const SIX_DAY_WEEK: WorkWeek = [1, 2, 3, 4, 5, 6];
export const FIVE_DAY_WEEK: WorkWeek = [1, 2, 3, 4, 5];

function weekday(date: IsoDate): number {
  return new Date(toUtcMs(date)).getUTCDay();
}

/**
 * Number of working days in [start, end) — start inclusive, end exclusive — for the work week,
 * excluding the given holidays. Returns 0 when end <= start.
 */
export function workingDaysBetween(
  start: IsoDate,
  end: IsoDate,
  workWeek: WorkWeek,
  holidays: ReadonlySet<IsoDate> = new Set(),
): number {
  if (workWeek.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error("Work week days must be 0–6");
  const days = diffDays(start, end);
  if (days <= 0) return 0;
  const workSet = new Set(workWeek);
  const fullWeeks = Math.floor(days / 7);
  let count = fullWeeks * workSet.size;
  for (let d = addDays(start, fullWeeks * 7); compareDates(d, end) < 0; d = addDays(d, 1)) {
    if (workSet.has(weekday(d))) count++;
  }
  for (const h of holidays) {
    if (compareDates(h, start) >= 0 && compareDates(h, end) < 0 && workSet.has(weekday(h))) count--;
  }
  return count;
}

/**
 * Date of the n-th working day counted from `start` (start itself is day 1 when it is a working
 * day). Used for forecast finish: remaining work starts on the data date. n ≤ 0 returns `start`;
 * fractional days are rounded up (a partial day still occupies that day).
 */
export function nthWorkingDay(
  start: IsoDate,
  n: number,
  workWeek: WorkWeek,
  holidays: ReadonlySet<IsoDate> = new Set(),
): IsoDate {
  if (workWeek.length === 0) throw new Error("Work week has no working days");
  if (workWeek.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error("Work week days must be 0–6");
  const target = Math.ceil(n);
  if (target <= 0) return start;
  const workSet = new Set(workWeek);
  let count = 0;
  let d = start;
  // Jump whole weeks while far from the target (holidays are re-counted by the day loop below).
  const perWeek = workSet.size;
  if (holidays.size === 0 && target > perWeek * 2) {
    const weeks = Math.floor((target - 1) / perWeek) - 1;
    d = addDays(d, weeks * 7);
    count = weeks * perWeek;
  }
  for (let guard = 0; guard < 365 * 200; guard++) {
    if (workSet.has(weekday(d)) && !holidays.has(d)) {
      count++;
      if (count === target) return d;
    }
    d = addDays(d, 1);
  }
  throw new Error("Working day search exceeded 200 years");
}
