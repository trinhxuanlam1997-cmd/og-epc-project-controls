/**
 * Progress calculation engine: activity progress → weighted roll-ups (overall, phases, WBS,
 * discipline, area, system) → schedule performance → time analysis → historical comparison.
 * Refuses to calculate without an APPROVED weighting configuration or with invalid weights.
 */
import { compareDates } from "../dates";
import type { IsoDate, ProjectPhase } from "@/lib/types/project";
import { calculateActivityProgress, currentState, stateFromRecord, type ActivityProgress } from "./activity-progress";
import { comparisonDates, indexRecords, recordAt } from "./history";
import { rollUp, schedulePerformance, type GroupProgress, type SchedulePerformance } from "./rollup";
import { analyseTime, type TimeAnalysis } from "./time-analysis";
import { PHASE_LABEL, PHASE_ORDER, UNWEIGHTED_TYPES, type EngineActivity, type Finding, type ManualWeight, type ProgressRecord, type WeightingConfig } from "./types";
import { buildWeights, type WeightingResult } from "./weighting";

export interface EngineInput {
  /** Latest data date of the project (current schedule values are as of this date). */
  currentDataDate: IsoDate | null;
  /** Data date to report. */
  dataDate: IsoDate;
  config: WeightingConfig | null;
  manualWeights: readonly ManualWeight[];
  activities: readonly EngineActivity[];
  progressRecords: readonly ProgressRecord[];
  /** Data dates with recorded progress / reporting periods (for history and comparisons). */
  availableDates: readonly IsoDate[];
  /**
   * Optional filter (dashboard: discipline / area / contractor). Weights stay those of the whole
   * project; roll-ups of the filtered activities divide by their own total weight.
   */
  scope?: (activity: EngineActivity) => boolean;
}

export interface ActivityRow extends ActivityProgress {
  name: string;
  type: EngineActivity["type"];
  phase: ProjectPhase | null;
  wbsCode: string | null;
  /** Effective weight, % of the project (0 for unweighted activities). */
  weightPct: number;
  /** Contribution to overall actual progress, percentage points. */
  earnedPct: number;
  currentFinish: IsoDate | null;
}

export interface PeriodPoint {
  date: IsoDate;
  plannedPct: number | null;
  actualPct: number | null;
}

export interface PeriodComparison {
  label: string;
  from: PeriodPoint;
  to: PeriodPoint;
  /** Actual progress gained in the period (percentage points). */
  actualGain: number | null;
  plannedGain: number | null;
  /** Actual gain − planned gain. */
  periodVariance: number | null;
}

export interface PhaseProgress extends GroupProgress {
  time: TimeAnalysis;
}

export interface ProgressReport {
  ok: true;
  dataDate: IsoDate;
  /** True when the selected date is the project's latest data date (current schedule values). */
  isLatestDataDate: boolean;
  config: WeightingConfig;
  weighting: Pick<WeightingResult, "groups" | "excludedActivities" | "findings">;
  overall: PhaseProgress;
  phases: PhaseProgress[];
  breakdowns: { wbs: GroupProgress[]; discipline: GroupProgress[]; area: GroupProgress[]; system: GroupProgress[] };
  activities: ActivityRow[];
  counts: { activities: number; weighted: number; completed: number; inProgress: number; notStarted: number; delayed: number; behindPlan: number };
  comparisons: { previousWeek: PeriodComparison | null; previousMonth: PeriodComparison | null; baseline: SchedulePerformance };
  history: PeriodPoint[];
  findings: Finding[];
}

export interface EngineRefusal {
  ok: false;
  reason: "NO_APPROVED_CONFIG" | "INVALID_WEIGHTING" | "DATA_DATE_AFTER_LATEST" | "NO_ACTIVITIES";
  message: string;
  findings: Finding[];
  weighting?: WeightingResult;
}

export type EngineResult = ProgressReport | EngineRefusal;

export function calculateProjectProgress(input: EngineInput): EngineResult {
  const { config, dataDate } = input;
  if (!config || config.status !== "APPROVED") {
    return {
      ok: false,
      reason: "NO_APPROVED_CONFIG",
      message: "No approved weighting configuration. Progress is not calculated until the weighting method is configured and approved.",
      findings: [],
    };
  }
  if (input.activities.length === 0) return { ok: false, reason: "NO_ACTIVITIES", message: "The project has no activities.", findings: [] };
  if (input.currentDataDate && compareDates(dataDate, input.currentDataDate) > 0) {
    return {
      ok: false,
      reason: "DATA_DATE_AFTER_LATEST",
      message: `Data Date ${dataDate} is after the latest data date of the project (${input.currentDataDate}). Progress after the latest update is unknown.`,
      findings: [],
    };
  }

  const weighting = buildWeights(input.activities, config, input.manualWeights);
  if (!weighting.valid) {
    return {
      ok: false,
      reason: "INVALID_WEIGHTING",
      message: "The approved weighting cannot be applied to the current schedule (missing or invalid weights). Correct the weights in a new configuration version.",
      findings: weighting.findings,
      weighting,
    };
  }
  const { weights } = weighting;
  const records = indexRecords(input.progressRecords);
  const isLatest = !input.currentDataDate || dataDate === input.currentDataDate;

  const scoped = input.scope ? input.activities.filter(input.scope) : input.activities;
  const progressAt = (date: IsoDate, latest: boolean, forecast = true) =>
    scoped.map((a) =>
      calculateActivityProgress(a, date, config, latest ? currentState(a) : stateFromRecord(a, recordAt(records.get(a.uuid), date)), { forecast }),
    );

  const rows = progressAt(dataDate, isLatest);
  const byUuid = new Map(input.activities.map((a) => [a.uuid, a]));
  const overall = rollUp("PROJECT", "Overall Project", rows, weights);

  const groupRows = (keyOf: (a: EngineActivity) => { key: string; label: string } | null): GroupProgress[] => {
    const groups = new Map<string, { label: string; rows: ActivityProgress[] }>();
    for (const r of rows) {
      const a = byUuid.get(r.activityUuid)!;
      if (UNWEIGHTED_TYPES.has(a.type)) continue;
      const g = keyOf(a) ?? { key: "UNASSIGNED", label: "Unassigned" };
      const entry = groups.get(g.key) ?? { label: g.label, rows: [] };
      entry.rows.push(r);
      groups.set(g.key, entry);
    }
    return [...groups.entries()].map(([key, g]) => rollUp(key, g.label, g.rows, weights)).sort((a, b) => a.label.localeCompare(b.label));
  };

  // Phases: always the five EPC phases, plus "Unclassified" when activities have no phase.
  const phaseRows = (phase: ProjectPhase | null) => rows.filter((r) => byUuid.get(r.activityUuid)!.phase === phase);
  const phases: PhaseProgress[] = PHASE_ORDER.map((p) => {
    const pr = phaseRows(p);
    return { ...rollUp(p, PHASE_LABEL[p], pr, weights), time: analyseTime(pr, dataDate) };
  });
  const unclassified = phaseRows(null);
  if (unclassified.length > 0) phases.push({ ...rollUp("UNCLASSIFIED", "Unclassified (no phase)", unclassified, weights), time: analyseTime(unclassified, dataDate) });

  const activities: ActivityRow[] = rows.map((r) => {
    const a = byUuid.get(r.activityUuid)!;
    const w = weights.get(a.uuid) ?? 0;
    return {
      ...r,
      name: a.name,
      type: a.type,
      phase: a.phase,
      wbsCode: a.wbsPath.at(-1)?.code ?? null,
      weightPct: w * 100,
      earnedPct: w * r.actualPct,
      currentFinish: a.currentFinish,
    };
  });

  // History series and comparisons (overall).
  const dates = [...new Set([...input.availableDates, dataDate])].filter((d) => compareDates(d, dataDate) <= 0).sort(compareDates);
  const pointAt = (date: IsoDate): PeriodPoint => {
    if (date === dataDate) return { date, plannedPct: overall.plannedPct, actualPct: overall.actualPct };
    const g = rollUp("PROJECT", "", progressAt(date, false, false), weights);
    return { date, plannedPct: g.plannedPct, actualPct: g.actualPct };
  };
  const history = dates.map(pointAt);
  const pointFor = (date: IsoDate | null) => (date ? (history.find((h) => h.date === date) ?? pointAt(date)) : null);
  const current = pointFor(dataDate)!;
  const compareWith = (label: string, from: PeriodPoint | null): PeriodComparison | null => {
    if (!from) return null;
    const actualGain = current.actualPct !== null && from.actualPct !== null ? current.actualPct - from.actualPct : null;
    const plannedGain = current.plannedPct !== null && from.plannedPct !== null ? current.plannedPct - from.plannedPct : null;
    return { label, from, to: current, actualGain, plannedGain, periodVariance: actualGain !== null && plannedGain !== null ? actualGain - plannedGain : null };
  };
  const cmp = comparisonDates(dates.filter((d) => d !== dataDate), dataDate);

  const findings = rows.flatMap((r) => r.findings);
  const weighted = rows.filter((r) => weights.has(r.activityUuid));
  return {
    ok: true,
    dataDate,
    isLatestDataDate: isLatest,
    config,
    weighting: { groups: weighting.groups, excludedActivities: weighting.excludedActivities, findings: weighting.findings },
    overall: { ...overall, time: analyseTime(rows, dataDate) },
    phases,
    breakdowns: {
      wbs: groupRows((a) => (a.wbsPath[0] ? { key: a.wbsPath[0].id, label: `${a.wbsPath[0].code} ${a.wbsPath[0].name}` } : null)),
      discipline: groupRows((a) => (a.discipline ? { key: a.discipline.id, label: a.discipline.name } : null)),
      area: groupRows((a) => (a.area ? { key: a.area.id, label: `${a.area.code} ${a.area.name}` } : null)),
      system: groupRows((a) => (a.system ? { key: a.system.id, label: `${a.system.code} ${a.system.name}` } : null)),
    },
    activities,
    counts: {
      activities: rows.length,
      weighted: weighted.length,
      completed: rows.filter((r) => r.status === "COMPLETED").length,
      inProgress: rows.filter((r) => r.status === "IN_PROGRESS").length,
      notStarted: rows.filter((r) => r.status === "NOT_STARTED").length,
      delayed: rows.filter((r) => r.isDelayed && r.status !== "COMPLETED").length,
      behindPlan: weighted.filter((r) => r.variancePct !== null && r.variancePct < -1e-9).length,
    },
    comparisons: {
      previousWeek: compareWith("Current week vs previous week", pointFor(cmp.previousWeek)),
      previousMonth: compareWith("Current month vs previous month", pointFor(cmp.previousMonth)),
      baseline: schedulePerformance(overall.plannedPct, overall.actualPct),
    },
    history,
    findings: [...weighting.findings, ...findings],
  };
}
