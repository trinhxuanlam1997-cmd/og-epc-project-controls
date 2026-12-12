/** Reporting periods (daily / weekly / monthly) and period progress from the S-curve. */
import { addDays, compareDates } from "@/lib/domain/dates";
import type { IsoDate } from "@/lib/types/project";

export type ReportKind = "DAILY" | "WEEKLY" | "MONTHLY";

export interface ReportPeriod {
  kind: ReportKind;
  start: IsoDate;
  end: IsoDate;
}

/** Period ending on `end`: the day, the 7 days ending on it, or the month to date. */
export function resolvePeriod(kind: ReportKind, end: IsoDate): ReportPeriod {
  if (kind === "DAILY") return { kind, start: end, end };
  if (kind === "WEEKLY") return { kind, start: addDays(end, -6), end };
  return { kind, start: `${end.slice(0, 7)}-01`, end };
}

/** The period of the same kind just before `period` (same length for weekly, previous month for monthly). */
export function previousPeriod(period: ReportPeriod): ReportPeriod {
  const end = addDays(period.start, -1);
  return resolvePeriod(period.kind, end);
}

export const inPeriod = (date: IsoDate | null | undefined, period: Pick<ReportPeriod, "start" | "end">): boolean =>
  Boolean(date) && compareDates(date!, period.start) >= 0 && compareDates(date!, period.end) <= 0;

interface CurvePoint {
  date: IsoDate;
  currentPlanned: number | null;
  actual: number | null;
}

export interface PeriodProgress {
  /** Cumulative values at the last curve point on or before the period end. */
  plannedAtEnd: number | null;
  actualAtEnd: number | null;
  /** Cumulative values at the last curve point before the period start (0 before the curve). */
  plannedAtStart: number | null;
  actualAtStart: number | null;
  plannedInPeriod: number | null;
  actualInPeriod: number | null;
  /** Curve dates used (the curve has one point per week or month). */
  startPoint: IsoDate | null;
  endPoint: IsoDate | null;
}

/**
 * Progress achieved in a period from the cumulative S-curve (weekly or monthly points). Values are
 * read at the curve points that bracket the period; no interpolation.
 */
export function periodProgress(points: readonly CurvePoint[], period: Pick<ReportPeriod, "start" | "end">): PeriodProgress {
  const atOrBefore = (date: IsoDate) => [...points].reverse().find((p) => compareDates(p.date, date) <= 0) ?? null;
  const endP = atOrBefore(period.end);
  const startP = atOrBefore(addDays(period.start, -1));
  const startValue = (v: number | null | undefined, hasCurve: boolean) => (startP ? (v ?? null) : hasCurve ? 0 : null);
  const plannedAtEnd = endP?.currentPlanned ?? null;
  const actualAtEnd = endP?.actual ?? null;
  const plannedAtStart = startValue(startP?.currentPlanned, endP !== null);
  const actualAtStart = startValue(startP?.actual, endP !== null);
  const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(0, a - b));
  return {
    plannedAtEnd,
    actualAtEnd,
    plannedAtStart,
    actualAtStart,
    plannedInPeriod: diff(plannedAtEnd, plannedAtStart),
    actualInPeriod: diff(actualAtEnd, actualAtStart),
    startPoint: startP?.date ?? null,
    endPoint: endP?.date ?? null,
  };
}
