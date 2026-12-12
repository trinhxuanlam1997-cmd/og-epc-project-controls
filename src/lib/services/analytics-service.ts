/**
 * Builds page view-models from a project dataset by composing domain calculations.
 * No calculations live in UI components; no data access lives in domain functions.
 */
import { DISCIPLINE_ORDER, PHASE_LABELS } from "@/lib/constants/project-controls";
import { snapshotActivity, type ActivitySnapshot } from "@/lib/domain/activity-snapshot";
import { constraintStatusAt, type ConstraintStatus } from "@/lib/domain/constraints";
import { maxDate } from "@/lib/domain/dates";
import { criticalActivities, floatDistribution, type FloatBucket } from "@/lib/domain/float-analysis";
import { progressByGroup, type GroupProgress } from "@/lib/domain/grouping";
import { computeExecutiveKpis, type ExecutiveKpis } from "@/lib/domain/kpis";
import { buildManpowerHistogram, headcountByGroup, type GroupHeadcount, type ManpowerWeek } from "@/lib/domain/manpower";
import { snapshotMilestone, type MilestoneSnapshot } from "@/lib/domain/milestones";
import { timelineDatesFor } from "@/lib/domain/reporting-period";
import { buildSCurve, type SCurvePoint } from "@/lib/domain/s-curve";
import type { Constraint, IsoDate, ProjectDataset, ProjectPhase } from "@/lib/types/project";

export interface ManpowerChartData {
  groups: string[];
  weeks: ManpowerWeek[];
}

export interface ExecutiveSummary {
  kpis: ExecutiveKpis;
  sCurve: SCurvePoint[];
  disciplineProgress: GroupProgress[];
  areaProgress: GroupProgress[];
  manpower: ManpowerChartData;
  milestones: MilestoneSnapshot[];
  criticalActivities: ActivitySnapshot[];
}

function timeline(dataset: ProjectDataset): IsoDate[] {
  const end = maxDate([
    dataset.project.plannedFinishDate,
    ...dataset.activities.map((a) => a.currentFinish),
    ...dataset.milestones.map((m) => m.currentDate),
  ]);
  return timelineDatesFor(dataset.project.startDate, end);
}

function areaName(dataset: ProjectDataset, code: string): string {
  return dataset.project.areas.find((a) => a.code === code)?.name ?? code;
}

function areaProgress(dataset: ProjectDataset, reportingDate: IsoDate): GroupProgress[] {
  const order = dataset.project.areas.map((a) => a.name);
  return progressByGroup(dataset.activities, (a) => areaName(dataset, a.areaCode), reportingDate, order);
}

function manpowerByPhase(dataset: ProjectDataset, reportingDate: IsoDate): ManpowerChartData {
  const groups = Object.values(PHASE_LABELS);
  return {
    groups,
    weeks: buildManpowerHistogram(dataset.activities, timeline(dataset), reportingDate, (a) => PHASE_LABELS[a.phase]),
  };
}

export function buildExecutiveSummary(dataset: ProjectDataset, reportingDate: IsoDate, criticalLimit = 12): ExecutiveSummary {
  return {
    kpis: computeExecutiveKpis(dataset, reportingDate),
    sCurve: buildSCurve(dataset.activities, timeline(dataset), reportingDate),
    disciplineProgress: progressByGroup(dataset.activities, (a) => a.discipline, reportingDate, DISCIPLINE_ORDER),
    areaProgress: areaProgress(dataset, reportingDate),
    manpower: manpowerByPhase(dataset, reportingDate),
    milestones: dataset.milestones.map((m) => snapshotMilestone(m, reportingDate)),
    criticalActivities: criticalActivities(dataset.activities, reportingDate).slice(0, criticalLimit),
  };
}

export interface PhaseView {
  phase: ProjectPhase;
  label: string;
  kpis: ExecutiveKpis;
  sCurve: SCurvePoint[];
  disciplineProgress: GroupProgress[];
  areaProgress: GroupProgress[];
  activities: ActivitySnapshot[];
  milestones: MilestoneSnapshot[];
}

/** Restricts a dataset to one project phase (activities, milestones and related constraints). */
export function filterDatasetByPhase(dataset: ProjectDataset, phase: ProjectPhase): ProjectDataset {
  const activities = dataset.activities.filter((a) => a.phase === phase);
  const disciplines = new Set(activities.map((a) => a.discipline));
  return {
    project: dataset.project,
    activities,
    milestones: dataset.milestones.filter((m) => m.phase === phase),
    constraints: dataset.constraints.filter((c) => disciplines.has(c.discipline)),
  };
}

export function buildPhaseView(dataset: ProjectDataset, phase: ProjectPhase, reportingDate: IsoDate): PhaseView {
  const subset = filterDatasetByPhase(dataset, phase);
  return {
    phase,
    label: PHASE_LABELS[phase],
    kpis: computeExecutiveKpis(subset, reportingDate),
    sCurve: buildSCurve(subset.activities, timeline(dataset), reportingDate),
    disciplineProgress: progressByGroup(subset.activities, (a) => a.discipline, reportingDate, DISCIPLINE_ORDER),
    areaProgress: areaProgress(subset, reportingDate),
    activities: subset.activities.map((a) => snapshotActivity(a, reportingDate)),
    milestones: subset.milestones.map((m) => snapshotMilestone(m, reportingDate)),
  };
}

export interface ScheduleView {
  kpis: ExecutiveKpis;
  activities: ActivitySnapshot[];
}

export function buildScheduleView(dataset: ProjectDataset, reportingDate: IsoDate): ScheduleView {
  return {
    kpis: computeExecutiveKpis(dataset, reportingDate),
    activities: dataset.activities
      .map((a) => snapshotActivity(a, reportingDate))
      .sort((a, b) => a.activity.plannedStart.localeCompare(b.activity.plannedStart) || a.activity.id.localeCompare(b.activity.id)),
  };
}

export interface CriticalPathView {
  kpis: ExecutiveKpis;
  floatDistribution: FloatBucket[];
  criticalActivities: ActivitySnapshot[];
  criticalByDiscipline: { key: string; count: number }[];
}

export function buildCriticalPathView(dataset: ProjectDataset, reportingDate: IsoDate): CriticalPathView {
  const critical = criticalActivities(dataset.activities, reportingDate);
  return {
    kpis: computeExecutiveKpis(dataset, reportingDate),
    floatDistribution: floatDistribution(dataset.activities, reportingDate),
    criticalActivities: critical,
    criticalByDiscipline: DISCIPLINE_ORDER.map((d) => ({
      key: d,
      count: critical.filter((s) => s.activity.discipline === d).length,
    })).filter((g) => g.count > 0),
  };
}

export interface ManpowerView {
  kpis: ExecutiveKpis;
  histogram: ManpowerChartData;
  byDiscipline: GroupHeadcount[];
}

export function buildManpowerView(dataset: ProjectDataset, reportingDate: IsoDate): ManpowerView {
  return {
    kpis: computeExecutiveKpis(dataset, reportingDate),
    histogram: manpowerByPhase(dataset, reportingDate),
    byDiscipline: headcountByGroup(dataset.activities, reportingDate, (a) => a.discipline, DISCIPLINE_ORDER),
  };
}

export interface ConstraintRow {
  constraint: Constraint;
  areaName: string;
  status: ConstraintStatus;
}

export interface ConstraintView {
  rows: ConstraintRow[];
  counts: Record<ConstraintStatus, number>;
}

export function buildConstraintView(dataset: ProjectDataset, reportingDate: IsoDate): ConstraintView {
  const counts: Record<ConstraintStatus, number> = { "Not Raised": 0, Open: 0, Overdue: 0, Closed: 0 };
  const rows = dataset.constraints
    .map((c) => ({ constraint: c, areaName: areaName(dataset, c.areaCode), status: constraintStatusAt(c, reportingDate) }))
    .filter((r) => r.status !== "Not Raised");
  for (const r of rows) counts[r.status] += 1;
  counts["Not Raised"] = dataset.constraints.length - rows.length;
  const rank: Record<ConstraintStatus, number> = { Overdue: 0, Open: 1, Closed: 2, "Not Raised": 3 };
  rows.sort((a, b) => rank[a.status] - rank[b.status] || a.constraint.requiredDate.localeCompare(b.constraint.requiredDate));
  return { rows, counts };
}

export interface ProjectInformationView {
  disciplineWeights: GroupProgress[];
  areaWeights: GroupProgress[];
  totalManhours: number;
  activityCount: number;
  milestoneCount: number;
}

export function buildProjectInformationView(dataset: ProjectDataset, reportingDate: IsoDate): ProjectInformationView {
  return {
    disciplineWeights: progressByGroup(dataset.activities, (a) => a.discipline, reportingDate, DISCIPLINE_ORDER),
    areaWeights: areaProgress(dataset, reportingDate),
    totalManhours: dataset.activities.reduce((s, a) => s + a.budgetManhours, 0),
    activityCount: dataset.activities.length,
    milestoneCount: dataset.milestones.length,
  };
}
