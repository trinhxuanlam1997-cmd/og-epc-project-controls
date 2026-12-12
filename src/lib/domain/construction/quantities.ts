/**
 * Quantity-based productivity.
 *   Cumulative quantity = Σ installed quantity up to the data date
 *   Remaining quantity  = planned − cumulative (not below 0)
 *   Productivity rate   = cumulative quantity ÷ manhours (units per manhour)
 *   Productivity factor = earned manhours (quantity × norm) ÷ actual manhours (> 1 = better than norm)
 *   Average daily rate  = quantity installed in the last N calendar days ÷ working days in that window
 *   Forecast completion = data date + remaining ÷ average daily rate, in working days of the calendar
 */
import { addDays, compareDates } from "../dates";
import { nthWorkingDay, workingDaysBetween, type WorkWeek } from "../calendar";
import type { IsoDate } from "@/lib/types/project";

export interface QuantityRecord {
  date: IsoDate;
  quantity: number;
  manhours: number | null;
}

export interface QuantityItem {
  plannedQuantity: number;
  normManhoursPerUnit: number | null;
  plannedStart: IsoDate | null;
  plannedFinish: IsoDate | null;
  workWeek: WorkWeek;
  holidays?: ReadonlySet<IsoDate>;
}

export interface QuantityMetrics {
  cumulativeQuantity: number;
  remainingQuantity: number;
  percentComplete: number;
  /** Quantity of the latest record on or before the data date. */
  lastQuantity: number | null;
  lastDate: IsoDate | null;
  actualManhours: number | null;
  earnedManhours: number | null;
  /** Units per manhour (cumulative). */
  productivityRate: number | null;
  /** Manhours per unit (cumulative). */
  manhoursPerUnit: number | null;
  productivityFactor: number | null;
  /** Planned units per working day over the planned duration. */
  plannedDailyRate: number | null;
  /** Units per working day over the recent window. */
  averageDailyRate: number | null;
  forecastCompletion: IsoDate | null;
  /** Why no forecast: COMPLETE, NO_RECENT_PROGRESS. */
  forecastNote: "COMPLETE" | "NO_RECENT_PROGRESS" | null;
}

export function quantityMetrics(item: QuantityItem, records: readonly QuantityRecord[], dataDate: IsoDate, windowDays = 14): QuantityMetrics {
  const holidays = item.holidays ?? new Set<IsoDate>();
  const upTo = records.filter((r) => compareDates(r.date, dataDate) <= 0).sort((a, b) => compareDates(a.date, b.date));
  const cumulative = upTo.reduce((s, r) => s + r.quantity, 0);
  const remaining = Math.max(0, item.plannedQuantity - cumulative);
  const withHours = upTo.filter((r) => r.manhours !== null);
  const actualManhours = withHours.length ? withHours.reduce((s, r) => s + (r.manhours ?? 0), 0) : null;
  const qtyWithHours = withHours.reduce((s, r) => s + r.quantity, 0);
  const earned = item.normManhoursPerUnit ? qtyWithHours * item.normManhoursPerUnit : null;
  const last = upTo.at(-1) ?? null;

  const windowStart = addDays(dataDate, -(windowDays - 1));
  const windowQty = upTo.filter((r) => compareDates(r.date, windowStart) >= 0).reduce((s, r) => s + r.quantity, 0);
  const windowWorkDays = workingDaysBetween(windowStart, addDays(dataDate, 1), item.workWeek, holidays);
  const averageDailyRate = windowWorkDays > 0 && windowQty > 0 ? windowQty / windowWorkDays : null;

  let forecastCompletion: IsoDate | null = null;
  let forecastNote: QuantityMetrics["forecastNote"] = null;
  if (remaining <= 1e-9) {
    forecastNote = "COMPLETE";
    forecastCompletion = last?.date ?? null;
  } else if (averageDailyRate) {
    forecastCompletion = nthWorkingDay(addDays(dataDate, 1), Math.ceil(remaining / averageDailyRate), item.workWeek, holidays);
  } else {
    forecastNote = "NO_RECENT_PROGRESS";
  }

  const plannedDays = item.plannedStart && item.plannedFinish ? workingDaysBetween(item.plannedStart, addDays(item.plannedFinish, 1), item.workWeek, holidays) : 0;
  return {
    cumulativeQuantity: cumulative,
    remainingQuantity: remaining,
    percentComplete: Math.min(100, (cumulative / item.plannedQuantity) * 100),
    lastQuantity: last?.quantity ?? null,
    lastDate: last?.date ?? null,
    actualManhours,
    earnedManhours: earned,
    productivityRate: actualManhours ? qtyWithHours / actualManhours : null,
    manhoursPerUnit: actualManhours && qtyWithHours > 0 ? actualManhours / qtyWithHours : null,
    productivityFactor: earned !== null && actualManhours ? earned / actualManhours : null,
    plannedDailyRate: plannedDays > 0 ? item.plannedQuantity / plannedDays : null,
    averageDailyRate,
    forecastCompletion,
    forecastNote,
  };
}

export interface TrendPoint {
  date: IsoDate;
  earnedManhours: number;
  actualManhours: number;
  /** Earned ÷ actual manhours of the period. */
  productivityFactor: number | null;
}

/** Productivity factor per report date (items with a norm and recorded manhours). */
export function productivityTrend(entries: ReadonlyArray<{ date: IsoDate; quantity: number; manhours: number | null; norm: number | null }>): TrendPoint[] {
  const byDate = new Map<IsoDate, { earned: number; actual: number }>();
  for (const e of entries) {
    if (e.norm === null || e.manhours === null) continue;
    const t = byDate.get(e.date) ?? { earned: 0, actual: 0 };
    t.earned += e.quantity * e.norm;
    t.actual += e.manhours;
    byDate.set(e.date, t);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => compareDates(a, b))
    .map(([date, t]) => ({ date, earnedManhours: t.earned, actualManhours: t.actual, productivityFactor: t.actual > 0 ? t.earned / t.actual : null }));
}
