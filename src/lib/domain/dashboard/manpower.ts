/** Manpower histogram: planned / actual / forecast headcount per week or month. */
import { compareDates } from "../dates";
import type { IsoDate } from "@/lib/types/project";
import { recordMatches, type DashboardFilter, type DimensionRecord } from "./filters";
import { endOfMonth, type Granularity } from "./timeline";

export interface ManpowerEntry extends DimensionRecord {
  reportDate: IsoDate;
  planned: number;
  actual: number | null;
  forecast: number | null;
}

export interface ManpowerPoint {
  /** Week report date, or month end. */
  date: IsoDate;
  planned: number;
  /** Null when no actual was recorded (future). */
  actual: number | null;
  forecast: number | null;
}

const sumOrNull = (values: Array<number | null>) => (values.some((v) => v !== null) ? values.reduce<number>((s, v) => s + (v ?? 0), 0) : null);

/**
 * Weekly: headcount summed over the filtered rows of each report date.
 * Monthly: average of the weekly headcounts of the month (headcount is a level, not a quantity).
 */
export function manpowerHistogram(
  entries: readonly ManpowerEntry[],
  filter: DashboardFilter,
  areaParents: ReadonlyMap<string, string | null>,
  granularity: Granularity,
  range: { from: IsoDate | null; to: IsoDate | null } = { from: null, to: null },
): ManpowerPoint[] {
  const byDate = new Map<IsoDate, ManpowerEntry[]>();
  for (const e of entries) {
    if (!recordMatches(e, filter, areaParents)) continue;
    if (range.from && compareDates(e.reportDate, range.from) < 0) continue;
    if (range.to && compareDates(e.reportDate, range.to) > 0) continue;
    byDate.set(e.reportDate, [...(byDate.get(e.reportDate) ?? []), e]);
  }
  const weeks: ManpowerPoint[] = [...byDate.entries()]
    .sort(([a], [b]) => compareDates(a, b))
    .map(([date, rows]) => ({
      date,
      planned: rows.reduce((s, r) => s + r.planned, 0),
      actual: sumOrNull(rows.map((r) => r.actual)),
      forecast: sumOrNull(rows.map((r) => r.forecast)),
    }));
  if (granularity === "WEEK") return weeks;

  const months = new Map<IsoDate, ManpowerPoint[]>();
  for (const w of weeks) months.set(endOfMonth(w.date), [...(months.get(endOfMonth(w.date)) ?? []), w]);
  const avg = (values: Array<number | null>) => {
    const known = values.filter((v): v is number => v !== null);
    return known.length ? Math.round((known.reduce((s, v) => s + v, 0) / known.length) * 10) / 10 : null;
  };
  return [...months.entries()].map(([date, ws]) => ({
    date,
    planned: avg(ws.map((w) => w.planned)) ?? 0,
    actual: avg(ws.map((w) => w.actual)),
    forecast: avg(ws.map((w) => w.forecast)),
  }));
}

/** Actual headcount on the latest report date on or before the data date (filtered). */
export function manpowerAt(
  entries: readonly ManpowerEntry[],
  filter: DashboardFilter,
  areaParents: ReadonlyMap<string, string | null>,
  dataDate: IsoDate,
): { date: IsoDate; actual: number; planned: number } | null {
  let latest: IsoDate | null = null;
  for (const e of entries) {
    if (e.actual === null || compareDates(e.reportDate, dataDate) > 0 || !recordMatches(e, filter, areaParents)) continue;
    if (!latest || compareDates(e.reportDate, latest) > 0) latest = e.reportDate;
  }
  if (!latest) return null;
  const rows = entries.filter((e) => e.reportDate === latest && recordMatches(e, filter, areaParents));
  return { date: latest, actual: rows.reduce((s, r) => s + (r.actual ?? 0), 0), planned: rows.reduce((s, r) => s + r.planned, 0) };
}
