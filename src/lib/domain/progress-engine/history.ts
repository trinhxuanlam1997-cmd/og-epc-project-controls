/** Progress history: activity state at past data dates and the comparison periods. */
import { addDays, compareDates } from "../dates";
import type { IsoDate } from "@/lib/types/project";
import type { ProgressRecord } from "./types";

/** Records per activity, oldest first. */
export function indexRecords(records: readonly ProgressRecord[]): Map<string, ProgressRecord[]> {
  const map = new Map<string, ProgressRecord[]>();
  for (const r of records) {
    const list = map.get(r.activityUuid) ?? [];
    list.push(r);
    map.set(r.activityUuid, list);
  }
  for (const list of map.values()) list.sort((a, b) => compareDates(a.dataDate, b.dataDate));
  return map;
}

/** Latest record on or before `date` (binary search on a date-sorted list). */
export function recordAt(list: readonly ProgressRecord[] | undefined, date: IsoDate): ProgressRecord | undefined {
  if (!list || list.length === 0) return undefined;
  let lo = 0;
  let hi = list.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (compareDates(list[mid]!.dataDate, date) <= 0) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found >= 0 ? list[found] : undefined;
}

export function endOfPreviousMonth(date: IsoDate): IsoDate {
  return addDays(`${date.slice(0, 7)}-01`, -1);
}

/** Latest available date on or before `limit`. */
export function latestOnOrBefore(dates: readonly IsoDate[], limit: IsoDate): IsoDate | null {
  let best: IsoDate | null = null;
  for (const d of dates) if (compareDates(d, limit) <= 0 && (!best || compareDates(d, best) > 0)) best = d;
  return best;
}

export interface ComparisonDates {
  /** Latest data date at least 7 days before the selected one. */
  previousWeek: IsoDate | null;
  /** Latest data date in an earlier calendar month (status at the end of the previous month). */
  previousMonth: IsoDate | null;
}

export function comparisonDates(available: readonly IsoDate[], dataDate: IsoDate): ComparisonDates {
  return {
    previousWeek: latestOnOrBefore(available, addDays(dataDate, -7)),
    previousMonth: latestOnOrBefore(available, endOfPreviousMonth(dataDate)),
  };
}
