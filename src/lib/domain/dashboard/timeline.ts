/** Time axis of the dashboard charts: weekly or monthly points that always include the data date. */
import { addDays, compareDates } from "../dates";
import type { IsoDate } from "@/lib/types/project";

export type Granularity = "WEEK" | "MONTH";

export function endOfMonth(date: IsoDate): IsoDate {
  const [y, m] = date.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
}

/**
 * Points from the period containing `start` to the period containing `end`.
 * WEEK: every 7 days, aligned on the data date. MONTH: month ends, plus the data date itself.
 */
export function buildTimeline(start: IsoDate, end: IsoDate, dataDate: IsoDate, granularity: Granularity): IsoDate[] {
  if (compareDates(end, start) < 0) throw new Error(`Timeline end ${end} is before start ${start}`);
  const points = new Set<IsoDate>([dataDate]);
  if (granularity === "WEEK") {
    let d = dataDate;
    while (compareDates(d, start) > 0) d = addDays(d, -7);
    for (; compareDates(d, addDays(end, 7)) < 0; d = addDays(d, 7)) points.add(d);
  } else {
    for (let d = endOfMonth(start); ; d = endOfMonth(addDays(d, 1))) {
      points.add(d);
      if (compareDates(d, end) >= 0) break;
    }
  }
  return [...points].sort(compareDates);
}

/** Next point after the data date (look-ahead used for the Forecast Progress KPI). */
export function nextPeriodEnd(dataDate: IsoDate, granularity: Granularity): IsoDate {
  if (granularity === "WEEK") return addDays(dataDate, 7);
  const monthEnd = endOfMonth(dataDate);
  return monthEnd === dataDate ? endOfMonth(addDays(dataDate, 1)) : monthEnd;
}
