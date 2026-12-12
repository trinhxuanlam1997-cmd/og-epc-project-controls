/** Time analysis of a set of activities (whole project or a phase / group). Calendar days. */
import { compareDates, diffDays, maxDate, minDate } from "../dates";
import type { IsoDate } from "@/lib/types/project";
import type { ActivityProgress } from "./activity-progress";

export interface TimeAnalysis {
  baselineStart: IsoDate | null;
  baselineFinish: IsoDate | null;
  /** Baseline finish − baseline start + 1. */
  baselineDurationDays: number | null;
  /** Actual start of the earliest started activity, else forecast start. */
  currentStart: IsoDate | null;
  /** Latest forecast (or actual) finish. */
  forecastFinish: IsoDate | null;
  currentDurationDays: number | null;
  /** Forecast finish − data date (0 when finished). */
  remainingDurationDays: number | null;
  /** Forecast finish − baseline finish (+ = late). */
  finishVarianceDays: number | null;
  /** Activities whose forecast finish could not be calculated (forecast incomplete). */
  missingForecast: number;
  isComplete: boolean;
}

export function analyseTime(rows: readonly ActivityProgress[], dataDate: IsoDate): TimeAnalysis {
  const plannedStarts = rows.map((r) => r.plannedStart).filter((d): d is IsoDate => d !== null);
  const plannedFinishes = rows.map((r) => r.plannedFinish).filter((d): d is IsoDate => d !== null);
  const starts = rows.map((r) => r.actualStart ?? r.forecastStart).filter((d): d is IsoDate => d !== null);
  const finishes = rows.map((r) => r.forecastFinish).filter((d): d is IsoDate => d !== null);
  const missingForecast = rows.length - finishes.length;

  const baselineStart = plannedStarts.length ? minDate(plannedStarts) : null;
  const baselineFinish = plannedFinishes.length ? maxDate(plannedFinishes) : null;
  const currentStart = starts.length ? minDate(starts) : baselineStart;
  const forecastFinish = finishes.length && missingForecast === 0 ? maxDate(finishes) : null;
  const isComplete = rows.length > 0 && rows.every((r) => r.status === "COMPLETED");

  return {
    baselineStart,
    baselineFinish,
    baselineDurationDays: baselineStart && baselineFinish ? diffDays(baselineStart, baselineFinish) + 1 : null,
    currentStart,
    forecastFinish,
    currentDurationDays: currentStart && forecastFinish ? diffDays(currentStart, forecastFinish) + 1 : null,
    remainingDurationDays: forecastFinish ? (isComplete || compareDates(forecastFinish, dataDate) < 0 ? 0 : diffDays(dataDate, forecastFinish)) : null,
    finishVarianceDays: forecastFinish && baselineFinish ? diffDays(baselineFinish, forecastFinish) : null,
    missingForecast,
    isComplete,
  };
}
