/**
 * Report model: everything a report shows, built from confirmed data and frozen (as JSON) in each
 * generated revision. Shared by the web report, the printable / PDF view and the Excel export.
 */
import type { ManpowerPoint } from "@/lib/domain/dashboard/manpower";
import type { SCurvePoint4 } from "@/lib/domain/dashboard/s-curve";
import type { NarrativeStatement } from "@/lib/domain/reporting/narrative";
import type { ReportKind } from "@/lib/domain/reporting/periods";
import type { EquipmentSummaryRow, HseSummary } from "@/lib/domain/reporting/site-metrics";
import type { IsoDate } from "@/lib/types/project";

export const REPORT_SCHEMA_VERSION = 1;

export const REPORT_KIND_LABEL: Record<ReportKind, string> = { DAILY: "Daily Progress Report", WEEKLY: "Weekly Progress Report", MONTHLY: "Monthly Progress Report" };

/** A section that could not be produced, with the reason (never replaced by assumed figures). */
export interface Unavailable {
  available: false;
  reason: string;
}

export interface ProgressSection {
  available: boolean;
  reason: string | null;
  weighting: string | null;
  planned: number | null;
  actual: number | null;
  variance: number | null;
  ppi: number | null;
  plannedInPeriod: number | null;
  actualInPeriod: number | null;
  /** Curve points used for the period values. */
  periodFrom: IsoDate | null;
  periodTo: IsoDate | null;
  forecastNext: { date: IsoDate; pct: number | null } | null;
  activities: { total: number; completed: number; delayed: number; critical: number };
}

export interface DisciplineRow {
  label: string;
  weight: number;
  planned: number | null;
  actual: number | null;
  variance: number | null;
  ppi: number | null;
  hasActivities: boolean;
}

export interface QuantityPeriodRow {
  code: string;
  description: string;
  activityId: string;
  discipline: string;
  uom: string;
  quantity: number;
  manhours: number | null;
  productivityFactor: number | null;
  cumulative: number;
  planned: number;
  percent: number;
}

export interface ProductivitySection {
  earnedManhours: number;
  actualManhours: number;
  factor: number | null;
  byDiscipline: Array<{ label: string; earnedManhours: number; actualManhours: number; factor: number | null }>;
  trend: Array<{ date: IsoDate; factor: number | null; earnedManhours: number; actualManhours: number }>;
  quantities: QuantityPeriodRow[];
}

export interface ManpowerGroupRow {
  label: string;
  planned: number;
  actual: number;
  required: number;
  shortage: number;
  overtimeHours: number;
}

export interface ManpowerSection {
  date: IsoDate | null;
  totals: ManpowerGroupRow | null;
  byDiscipline: ManpowerGroupRow[];
  byContractor: ManpowerGroupRow[];
  histogram: ManpowerPoint[];
}

export interface EquipmentSection {
  available: true;
  confirmedDays: number;
  rows: EquipmentSummaryRow[];
  total: EquipmentSummaryRow;
}

export interface HseSection {
  available: true;
  summary: HseSummary;
  days: Array<{ date: IsoDate; weather: string | null; manhours: number; hseRemarks: string | null; siteRemarks: string | null; confirmedBy: string | null }>;
}

export interface ActivityLine {
  activityId: string;
  name: string;
  discipline: string | null;
  area: string | null;
  status: string;
  start: IsoDate | null;
  finish: IsoDate | null;
  totalFloat: number | null;
  critical: boolean;
}

export interface KeyActivitiesSection {
  started: ActivityLine[];
  finished: ActivityLine[];
  inProgress: ActivityLine[];
}

export interface WorkfrontIssue {
  activityId: string;
  name: string;
  discipline: string | null;
  area: string | null;
  start: IsoDate | null;
  status: string;
  notReady: string[];
  notAssessed: string[];
}

export interface ConstraintLine {
  code: string;
  title: string;
  category: string;
  discipline: string | null;
  area: string | null;
  responsible: string | null;
  identifiedDate: IsoDate;
  requiredDate: IsoDate;
  targetClearanceDate: IsoDate | null;
  actualClearanceDate: IsoDate | null;
  status: string;
  criticality: string;
  scheduleCriticality: string;
  impacted: string[];
  overdue: boolean;
}

export interface ConstraintSection {
  open: number;
  overdue: number;
  onCritical: number;
  raisedInPeriod: number;
  closedInPeriod: number;
  openList: ConstraintLine[];
  closedInPeriodList: ConstraintLine[];
}

export interface CriticalLine extends ActivityLine {
  baselineFinish: IsoDate | null;
  delayDays: number | null;
  onLongestPath: boolean;
  p6Critical: boolean;
}

export interface MilestoneLine {
  code: string;
  name: string;
  baselineDate: IsoDate;
  forecastDate: IsoDate | null;
  actualDate: IsoDate | null;
  varianceDays: number | null;
  status: string;
}

export interface RecoveryLine {
  code: string;
  target: string;
  action: string;
  originalFinish: IsoDate;
  revisedFinish: IsoDate;
  forecastFinish: IsoDate | null;
  gapDays: number | null;
  requiredManpower: number | null;
  requiredEquipment: string | null;
  responsible: string;
  status: string;
  onTrack: boolean | null;
}

export interface LookaheadLine extends ActivityLine {
  readiness: string | null;
}

export interface BaselineSection {
  baselineFinish: IsoDate | null;
  forecastFinish: IsoDate | null;
  finishVarianceDays: number | null;
  slipped: number;
  improved: number;
  unchanged: number;
  topSlipping: Array<{ activityId: string; name: string; baselineFinish: IsoDate | null; currentFinish: IsoDate | null; finishVariance: number | null; status: string }>;
}

export interface CriticalPathSection {
  projectEarlyFinish: IsoDate | null;
  projectLateFinish: IsoDate | null;
  baselineFinish: IsoDate | null;
  critical: number;
  nearCritical: number;
  negativeFloat: number;
  p6Critical: number;
  flagDifferences: number;
  drivers: Array<{ activityId: string; name: string; earlyStart: IsoDate | null; earlyFinish: IsoDate | null; totalFloat: number | null }>;
  equivalence: string;
  unsupported: string[];
}

export interface DelayLine {
  activityId: string;
  name: string;
  discipline: string | null;
  baselineFinish: IsoDate;
  forecastFinish: IsoDate;
  delayDays: number;
  totalFloat: number | null;
  critical: boolean;
  recoveryActions: string[];
  recordedFactors: string[];
}

export interface RiskLine {
  code: string;
  title: string;
  category: string | null;
  probability: number;
  impact: number;
  score: number;
  status: string;
  owner: string | null;
  mitigation: string | null;
  targetDate: IsoDate | null;
  /** Rating of the assessment at the data date (absent in revisions generated before Phase 12). */
  rating?: string;
  /** Score change over the report period (null = not assessed at the period start). */
  scoreChange?: number | null;
  scheduleImpactDays?: number | null;
  activityId?: string | null;
}

export interface RiskActionLine {
  riskCode: string;
  riskTitle: string;
  action: string;
  owner: string;
  dueDate: IsoDate;
  daysOverdue: number;
  status: string;
}

export interface RiskSection {
  open: number;
  highScore: number;
  byStatus: Array<{ status: string; count: number }>;
  top: RiskLine[];
  /** Σ probability × schedule impact of the active risks (days). */
  expectedDelayDays?: number;
  overdueActions?: RiskActionLine[];
}

export interface MaterialShortageLine {
  code: string;
  description: string;
  activityId: string;
  discipline: string;
  uom: string;
  required: number;
  received: number;
  shortage: number;
  needDate: IsoDate | null;
  eta: IsoDate | null;
  status: string;
}

export interface MaterialSection {
  items: number;
  ready: number;
  late: number;
  atRisk: number;
  readinessPercent: number | null;
  /** Items not fully received whose need date falls within the look-ahead (or is already past). */
  shortages: MaterialShortageLine[];
  lookaheadTo: IsoDate;
}

export interface ScheduleVarianceSection {
  overall: number | null;
  byDiscipline: Array<{ label: string; variance: number | null; weight: number }>;
  trend: Array<{ date: IsoDate; planned: number | null; actual: number | null; variance: number | null }>;
}

type Maybe<T> = T | Unavailable;

export interface ReportModel {
  schemaVersion: number;
  kind: ReportKind;
  title: string;
  documentNumber: string;
  project: { id: string; code: string; name: string; client: string | null; location: string | null; isSample: boolean; logo: string | null };
  period: { start: IsoDate; end: IsoDate };
  dataDate: IsoDate;
  scope: { disciplineId: string | null; areaId: string | null; contractorId: string | null; label: string; filtered: boolean };
  generatedAt: string;
  generatedBy: string;
  /** How the data was selected (confirmed data only). */
  dataBasis: string[];
  /** Data left out because it is not confirmed / outside the data date. */
  exclusions: string[];
  narrative: NarrativeStatement[];
  progress: ProgressSection;
  sCurve?: SCurvePoint4[];
  disciplines?: DisciplineRow[];
  productivity?: ProductivitySection;
  manpower?: ManpowerSection;
  equipment?: Maybe<EquipmentSection>;
  hse?: Maybe<HseSection>;
  keyActivities?: Maybe<KeyActivitiesSection>;
  workfrontIssues?: Maybe<{ available: true; activities: number; notReady: number; items: WorkfrontIssue[] }>;
  constraints?: ConstraintSection;
  critical?: Maybe<{ available: true; items: CriticalLine[] }>;
  milestones?: MilestoneLine[];
  recovery?: Maybe<{ available: true; items: RecoveryLine[]; awaitingApproval: RecoveryLine[] }>;
  lookahead?: Maybe<{ available: true; from: IsoDate; to: IsoDate; items: LookaheadLine[] }>;
  baseline?: Maybe<BaselineSection & { available: true }>;
  scheduleVariance?: ScheduleVarianceSection;
  criticalPath?: Maybe<CriticalPathSection & { available: true }>;
  delays?: Maybe<{ available: true; items: DelayLine[] }>;
  risks?: RiskSection;
  materials?: Maybe<MaterialSection & { available: true }>;
}

export function isAvailable<T extends object>(s: T | Unavailable | undefined): s is T {
  return s !== undefined && !("available" in s && s.available === false);
}
