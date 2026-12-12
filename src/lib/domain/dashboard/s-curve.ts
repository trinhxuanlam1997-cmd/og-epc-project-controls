/**
 * Progress S-curve with four series (cumulative %, weighted by the approved effective weights):
 *  - Baseline:        planned % from the baseline dates (configured source)
 *  - Current Planned: planned % from the current schedule dates (re-planned distribution)
 *  - Actual:          recorded progress at each date up to the data date (blank before the
 *                     first recorded data date)
 *  - Forecast:        from the data date: progress at the data date + remaining work spread
 *                     straight-line to the forecast finish
 */
import { compareDates } from "../dates";
import { linearPercentAt } from "../progress";
import { calculateActivityProgress, currentState, plannedDates, plannedPercentAt, stateFromRecord } from "../progress-engine/activity-progress";
import { indexRecords, recordAt } from "../progress-engine/history";
import { weightedAverage } from "../progress-engine/rollup";
import type { EngineActivity, ProgressRecord, WeightingConfig } from "../progress-engine/types";
import type { IsoDate } from "@/lib/types/project";

export interface SCurvePoint4 {
  date: IsoDate;
  baseline: number | null;
  currentPlanned: number | null;
  /** Null after the data date. */
  actual: number | null;
  /** Null before the data date. */
  forecast: number | null;
}

export interface SCurveInput {
  activities: readonly EngineActivity[];
  /** Effective weights (fractions of the project) of the approved configuration. */
  weights: ReadonlyMap<string, number>;
  config: Pick<WeightingConfig, "actualProgressBasis" | "plannedProgressMethod" | "plannedDatesSource">;
  records: readonly ProgressRecord[];
  currentDataDate: IsoDate | null;
  dataDate: IsoDate;
  timeline: readonly IsoDate[];
  /**
   * First date with recorded progress. Before it the actual progress is unknown and is left blank
   * (never shown as 0 %). Null = recorded from the start.
   */
  firstActualDate?: IsoDate | null;
}

interface ForecastBasis {
  weight: number;
  progressAtDataDate: number;
  begin: IsoDate | null;
  finish: IsoDate | null;
  completed: boolean;
}

/** Forecast % of one activity at `date` (≥ data date). Null when its forecast finish is unknown. */
export function forecastPercentAt(f: Omit<ForecastBasis, "weight">, date: IsoDate): number | null {
  if (f.completed || f.progressAtDataDate >= 100) return 100;
  if (!f.begin || !f.finish) return null;
  if (compareDates(date, f.finish) >= 0) return 100;
  const share = compareDates(f.finish, f.begin) <= 0 ? 0 : linearPercentAt(f.begin, f.finish, date) / 100;
  return f.progressAtDataDate + (100 - f.progressAtDataDate) * share;
}

export function buildSCurve(input: SCurveInput): SCurvePoint4[] {
  const { config, dataDate } = input;
  const weighted = input.activities.filter((a) => (input.weights.get(a.uuid) ?? 0) > 0);
  const records = indexRecords(input.records);
  const isLatest = !input.currentDataDate || dataDate === input.currentDataDate;
  const stateAt = (a: EngineActivity, date: IsoDate) =>
    isLatest && date === dataDate ? currentState(a) : input.currentDataDate && compareDates(date, input.currentDataDate) >= 0 ? currentState(a) : stateFromRecord(a, recordAt(records.get(a.uuid), date));

  // Forecast basis at the data date.
  const forecast: ForecastBasis[] = weighted.map((a) => {
    const p = calculateActivityProgress(a, dataDate, config, stateAt(a, dataDate));
    return {
      weight: input.weights.get(a.uuid)!,
      progressAtDataDate: p.actualPct,
      begin: p.status === "IN_PROGRESS" ? dataDate : p.forecastStart,
      finish: p.forecastFinish,
      completed: p.status === "COMPLETED",
    };
  });

  return input.timeline.map((date) => {
    const baseline = weightedAverage(
      weighted.map((a) => {
        const { start, finish } = plannedDates(a, config);
        return { weight: input.weights.get(a.uuid)!, value: start && finish && compareDates(finish, start) >= 0 ? plannedPercentAt(start, finish, date, config.plannedProgressMethod, a.calendar) : null };
      }),
    ).value;
    const currentPlanned = weightedAverage(
      weighted.map((a) => {
        const start = a.currentStart ?? a.actualStart;
        const finish = a.currentFinish ?? a.actualFinish;
        return { weight: input.weights.get(a.uuid)!, value: start && finish && compareDates(finish, start) >= 0 ? plannedPercentAt(start, finish, date, config.plannedProgressMethod, a.calendar) : null };
      }),
    ).value;
    const known = !input.firstActualDate || compareDates(date, input.firstActualDate) >= 0;
    const actual =
      compareDates(date, dataDate) <= 0 && known
        ? weightedAverage(
            weighted.map((a) => {
              const s = stateAt(a, date);
              return { weight: input.weights.get(a.uuid)!, value: config.actualProgressBasis === "PHYSICAL" ? s.physicalPct : s.durationPct };
            }),
          ).value
        : null;
    const fc = compareDates(date, dataDate) >= 0 ? weightedAverage(forecast.map((f) => ({ weight: f.weight, value: forecastPercentAt(f, date) }))).value : null;
    return { date, baseline, currentPlanned, actual, forecast: fc };
  });
}
