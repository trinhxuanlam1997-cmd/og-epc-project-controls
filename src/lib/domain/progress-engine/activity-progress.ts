/**
 * Activity-level progress at a data date: Planned %, Actual %, Physical %, Duration %,
 * Remaining Duration, Forecast Finish and delay. Physical % and Duration % are separate inputs:
 * Actual % takes the one selected by the approved configuration.
 */
import { nthWorkingDay, workingDaysBetween } from "../calendar";
import { compareDates, diffDays, maxDate } from "../dates";
import { linearPercentAt } from "../progress";
import type { IsoDate } from "@/lib/types/project";
import type { ActivityStatus } from "@/lib/types/database";
import type { EngineActivity, Finding, ProgressRecord, WeightingConfig } from "./types";

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** Progress inputs of an activity at a date (current values or a history record). */
export interface ActivityState {
  status: ActivityStatus;
  physicalPct: number;
  durationPct: number;
  durationPctSource: "REPORTED" | "CALCULATED";
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  remainingDuration: number | null;
}

export function currentState(a: EngineActivity): ActivityState {
  return {
    status: a.status,
    physicalPct: a.physicalPct,
    durationPct: a.durationPct,
    durationPctSource: "REPORTED",
    actualStart: a.actualStart,
    actualFinish: a.actualFinish,
    remainingDuration: a.remainingDuration,
  };
}

/**
 * State from a progress history record. History does not store Duration %, so it is calculated
 * from durations: (Original − Remaining) ÷ Original (100 when completed).
 */
export function stateFromRecord(a: EngineActivity, r: ProgressRecord | undefined): ActivityState {
  if (!r) {
    return { status: "NOT_STARTED", physicalPct: 0, durationPct: 0, durationPctSource: "CALCULATED", actualStart: null, actualFinish: null, remainingDuration: a.originalDuration };
  }
  return {
    status: r.status,
    physicalPct: r.physicalPct,
    durationPct: calculatedDurationPct(a.originalDuration, r.remainingDuration, r.status),
    durationPctSource: "CALCULATED",
    actualStart: r.actualStart,
    actualFinish: r.actualFinish,
    remainingDuration: r.remainingDuration,
  };
}

export function calculatedDurationPct(original: number, remaining: number | null, status: ActivityStatus): number {
  if (status === "COMPLETED") return 100;
  if (status === "NOT_STARTED" || original <= 0 || remaining === null) return 0;
  return Math.min(100, Math.max(0, ((original - remaining) / original) * 100));
}

export function plannedDates(a: EngineActivity, config: Pick<WeightingConfig, "plannedDatesSource">): { start: IsoDate | null; finish: IsoDate | null } {
  return config.plannedDatesSource === "ACTIVE_BASELINE"
    ? { start: a.baselineStart, finish: a.baselineFinish }
    : { start: a.blStart, finish: a.blFinish };
}

/**
 * Planned % at `date`: straight line between planned start and finish (0 before start, 100 from
 * finish), measured in calendar days or in working days of the activity calendar.
 */
export function plannedPercentAt(
  start: IsoDate,
  finish: IsoDate,
  date: IsoDate,
  method: WeightingConfig["plannedProgressMethod"],
  calendar: EngineActivity["calendar"],
): number {
  if (method === "LINEAR_CALENDAR_DAYS") return linearPercentAt(start, finish, date);
  if (compareDates(finish, start) < 0) throw new Error(`Finish (${finish}) is before start (${start})`);
  if (compareDates(date, finish) >= 0) return 100;
  if (compareDates(date, start) <= 0) return 0;
  const workWeek = calendar?.workWeek.length ? calendar.workWeek : ALL_DAYS;
  const holidays = new Set(calendar?.holidays ?? []);
  const total = workingDaysBetween(start, finish, workWeek, holidays);
  if (total === 0) return 0;
  return Math.min(100, (workingDaysBetween(start, date, workWeek, holidays) / total) * 100);
}

export interface ActivityProgress {
  activityUuid: string;
  activityId: string;
  plannedStart: IsoDate | null;
  plannedFinish: IsoDate | null;
  /** Null when the activity has no planned dates in the configured source. */
  plannedPct: number | null;
  physicalPct: number;
  durationPct: number;
  durationPctSource: ActivityState["durationPctSource"];
  /** Physical % or Duration % according to the approved configuration. */
  actualPct: number;
  /** Actual − Planned, percentage points (null without planned). */
  variancePct: number | null;
  status: ActivityStatus;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  remainingDuration: number | null;
  forecastStart: IsoDate | null;
  forecastFinish: IsoDate | null;
  forecastSource: "ACTUAL" | "REMAINING_DURATION" | "UNAVAILABLE";
  /** Forecast (or actual) finish − planned finish, calendar days (+ = late). */
  finishVarianceDays: number | null;
  isDelayed: boolean;
  findings: Finding[];
}

export function calculateActivityProgress(
  a: EngineActivity,
  dataDate: IsoDate,
  config: Pick<WeightingConfig, "actualProgressBasis" | "plannedProgressMethod" | "plannedDatesSource">,
  state: ActivityState = currentState(a),
  options: { forecast?: boolean } = {},
): ActivityProgress {
  const withForecast = options.forecast ?? true;
  const findings: Finding[] = [];
  const warn = (code: string, message: string) => findings.push({ severity: "WARNING", code, message, activityId: a.activityId });

  const { start: plannedStart, finish: plannedFinish } = plannedDates(a, config);
  let plannedPct: number | null = null;
  if (plannedStart && plannedFinish) {
    if (compareDates(plannedFinish, plannedStart) < 0) {
      findings.push({ severity: "ERROR", code: "INVALID_PLANNED_DATES", message: `Planned finish ${plannedFinish} is before planned start ${plannedStart}.`, activityId: a.activityId });
    } else {
      plannedPct = plannedPercentAt(plannedStart, plannedFinish, dataDate, config.plannedProgressMethod, a.calendar);
    }
  } else {
    findings.push({
      severity: "ERROR",
      code: "MISSING_PLANNED_DATES",
      message: config.plannedDatesSource === "ACTIVE_BASELINE" ? "Activity is not in the active baseline (no planned dates)." : "BL Start / BL Finish are blank.",
      activityId: a.activityId,
    });
  }

  const actualPct = config.actualProgressBasis === "PHYSICAL" ? state.physicalPct : state.durationPct;

  if (!state.actualStart && state.physicalPct > 0) warn("PROGRESS_WITHOUT_ACTUAL_START", `Physical ${state.physicalPct}% reported but no Actual Start.`);
  if (state.status === "COMPLETED" && actualPct < 100) warn("COMPLETED_NOT_100", `Completed activity with Actual % ${round2(actualPct)} (counted as reported).`);
  if (state.status !== "COMPLETED" && state.remainingDuration === 0 && a.originalDuration > 0) {
    warn("ZERO_REMAINING_NOT_COMPLETE", "Remaining Duration is 0 but the activity is not completed.");
  }

  // Forecast
  let forecastStart: IsoDate | null = null;
  let forecastFinish: IsoDate | null = null;
  let forecastSource: ActivityProgress["forecastSource"] = "UNAVAILABLE";
  const remainingDuration = state.status === "COMPLETED" ? 0 : (state.remainingDuration ?? (state.status === "NOT_STARTED" ? a.originalDuration : null));
  if (state.status === "COMPLETED" && state.actualFinish) {
    forecastStart = state.actualStart;
    forecastFinish = state.actualFinish;
    forecastSource = "ACTUAL";
  } else if (!withForecast) {
    // History points need planned / actual only.
  } else if (remainingDuration !== null) {
    if (!a.calendar) warn("CALENDAR_MISSING", "No calendar: forecast counts every day as a working day.");
    const workWeek = a.calendar?.workWeek.length ? a.calendar.workWeek : ALL_DAYS;
    const holidays = new Set(a.calendar?.holidays ?? []);
    const begin =
      state.status === "IN_PROGRESS"
        ? dataDate
        : maxDate([a.currentStart ?? plannedStart ?? dataDate, dataDate]);
    forecastStart = state.status === "IN_PROGRESS" ? state.actualStart : begin;
    forecastFinish = remainingDuration <= 0 ? begin : nthWorkingDay(begin, remainingDuration, workWeek, holidays);
    forecastSource = "REMAINING_DURATION";
  } else {
    warn("MISSING_REMAINING_DURATION", "Remaining Duration is blank: forecast finish cannot be calculated.");
  }

  const finishVarianceDays = plannedFinish && forecastFinish ? diffDays(plannedFinish, forecastFinish) : null;
  return {
    activityUuid: a.uuid,
    activityId: a.activityId,
    plannedStart,
    plannedFinish,
    plannedPct,
    physicalPct: state.physicalPct,
    durationPct: state.durationPct,
    durationPctSource: state.durationPctSource,
    actualPct,
    variancePct: plannedPct === null ? null : actualPct - plannedPct,
    status: state.status,
    actualStart: state.actualStart,
    actualFinish: state.actualFinish,
    remainingDuration,
    forecastStart,
    forecastFinish,
    forecastSource,
    finishVarianceDays,
    isDelayed: finishVarianceDays !== null && finishVarianceDays > 0,
    findings,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
