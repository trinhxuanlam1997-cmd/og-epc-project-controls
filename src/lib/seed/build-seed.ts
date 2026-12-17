/**
 * Builds the database SEED DATA from the Phase 1 SAMPLE DATA generator so the database and the
 * dashboard show the same fictitious projects. Everything here is sample data — not real figures.
 *
 * Output is an ordered list of steps (inserts in foreign-key order plus a few SQL statements,
 * e.g. locking baselines after their activities were inserted).
 */
import { DISCIPLINE_ORDER } from "@/lib/constants/project-controls";
import { activityStatusAt, currentPercentAt, currentTotalFloat, plannedPercentAt, snapshotActivity } from "@/lib/domain/activity-snapshot";
import { FIVE_DAY_WEEK, SIX_DAY_WEEK, workingDaysBetween, type WorkWeek } from "@/lib/domain/calendar";
import { addDays, compareDates, diffDays, maxDate } from "@/lib/domain/dates";
import { computeExecutiveKpis } from "@/lib/domain/kpis";
import { currentHeadcountOn, plannedHeadcountOn } from "@/lib/domain/manpower";
import { reportingDatesFor } from "@/lib/domain/reporting-period";
import { cumulativeProgressAt } from "@/lib/domain/s-curve";
import { formatDate } from "@/lib/format";
import { buildSampleDataset, type SampleProjectSpec } from "@/lib/sample-data/build-dataset";
import { SAMPLE_PROJECT_SPECS } from "@/lib/sample-data/projects";
import { MILESTONE_TEMPLATES } from "@/lib/sample-data/templates";
import type {
  ActivityRelationshipRow,
  ActivityRow,
  AreaType,
  ActivityStatus,
  AreaRow,
  BaselineActivityRow,
  CalendarExceptionRow,
  ConstraintRow,
  DatabaseTables,
  DbConstraintCategory,
  DisciplineRow,
  ImportBatchRow,
  ManpowerUpdateRow,
  MilestoneRow,
  ProgressSnapshotRow,
  ProgressWeightingConfigRow,
  ProgressUpdateRow,
  ProjectCalendarRow,
  ProjectRow,
  ProjectSettingsRow,
  RelationshipType,
  ReportingPeriodRow,
  RiskRow,
  ScheduleBaselineRow,
  SubcontractorRow,
  SystemRow,
  TableName,
  WbsRow,
} from "@/lib/types/database";
import type { Activity, Discipline, IsoDate, Milestone, ProjectDataset, ProjectPhase } from "@/lib/types/project";
import { buildConstructionSeed, type ConstructionSeed } from "./construction-seed";
import { buildMaterialSeed, type MaterialSeed } from "./material-seed";
import { buildRiskSeed, type RiskSeed } from "./risk-seed";
import { buildSiteSeed, type SiteSeed } from "./site-seed";
import { deterministicUuid } from "./ids";
import { createRandom } from "@/lib/sample-data/random";

// ---------------------------------------------------------------------------
// Plan structure
// ---------------------------------------------------------------------------
export type SeedStep =
  | { [T in TableName]: { kind: "insert"; table: T; rows: DatabaseTables[T][] } }[TableName]
  | { kind: "sql"; comment: string; sql: string };

export interface SeedPlan {
  steps: SeedStep[];
}

// ---------------------------------------------------------------------------
// Static mappings
// ---------------------------------------------------------------------------
export const DISCIPLINE_CODES: Record<Discipline, string> = {
  Engineering: "ENG",
  Procurement: "PRC",
  Civil: "CIV",
  Structural: "STR",
  Mechanical: "MEC",
  Piping: "PIP",
  Electrical: "ELE",
  Instrument: "INS",
  "Pre-commissioning": "PCM",
  Commissioning: "COM",
};

const PHASE_WBS_SUFFIX: Record<ProjectPhase, string> = {
  ENGINEERING: "E",
  PROCUREMENT: "P",
  CONSTRUCTION: "C",
  PRE_COMMISSIONING: "PC",
  COMMISSIONING: "CM",
};

const PHASE_NAMES: Record<ProjectPhase, string> = {
  ENGINEERING: "Engineering",
  PROCUREMENT: "Procurement",
  CONSTRUCTION: "Construction",
  PRE_COMMISSIONING: "Pre-commissioning",
  COMMISSIONING: "Commissioning",
};

const PHASE_ORDER: readonly ProjectPhase[] = ["ENGINEERING", "PROCUREMENT", "CONSTRUCTION", "PRE_COMMISSIONING", "COMMISSIONING"];

const SUBCONTRACTORS = [
  { code: "SC-CIV", name: "Sample Civil & Structural Subcontractor", scope: "Civil, piling, foundations and steel erection", disciplines: ["Civil", "Structural"] },
  { code: "SC-MEP", name: "Sample Mechanical & Piping Subcontractor", scope: "Equipment setting, piping fabrication and erection", disciplines: ["Mechanical", "Piping"] },
  { code: "SC-EI", name: "Sample E&I Subcontractor", scope: "Electrical and instrumentation installation", disciplines: ["Electrical", "Instrument"] },
  { code: "SC-COM", name: "Sample Commissioning Services", scope: "Pre-commissioning and commissioning support", disciplines: ["Pre-commissioning", "Commissioning"] },
] as const satisfies ReadonlyArray<{ code: string; name: string; scope: string; disciplines: readonly Discipline[] }>;

/** Area hierarchy of the SAMPLE projects: zones group units / modules (Phase 5 area dashboard). */
const AREA_STRUCTURE: Record<string, { zones: Array<{ code: string; name: string; members: string[] }>; types: Record<string, AreaType> }> = {
  "SMP-GPP": {
    zones: [
      { code: "Z-N", name: "Zone North – Process & Utilities", members: ["A100", "A200"] },
      { code: "Z-S", name: "Zone South – Storage, Pipe Rack & Substation", members: ["A300", "A400", "A500"] },
    ],
    types: { A100: "UNIT", A200: "UNIT", A300: "UNIT", A400: "UNIT", A500: "UNIT" },
  },
  "SMP-WHP": {
    zones: [
      { code: "Z-OFF", name: "Offshore Zone", members: ["B100", "B200", "B300"] },
      { code: "Z-ON", name: "Onshore Zone", members: ["B400"] },
    ],
    types: { B100: "MODULE", B200: "MODULE", B300: "UNIT", B400: "UNIT" },
  },
};

const OFFICE_DISCIPLINES: ReadonlySet<Discipline> = new Set(["Engineering", "Procurement"]);

/** Template-level logic inside one area: [predecessor, successor, type, lag in weeks]. */
const AREA_LOGIC: ReadonlyArray<[string, string, RelationshipType, number]> = [
  ["ENG-PRO", "ENG-CST", "SS", 4],
  ["ENG-PRO", "ENG-PIP", "SS", 8],
  ["ENG-PRO", "ENG-EIN", "SS", 12],
  ["ENG-PRO", "PRC-LLI", "SS", 10],
  ["ENG-PIP", "PRC-BLK", "SS", 10],
  ["ENG-CST", "CIV-FDN", "SS", 18],
  ["ENG-PIP", "PIP-FAB", "SS", 24],
  ["ENG-EIN", "ELE-CBL", "FS", 0],
  ["CIV-FDN", "STR-ERC", "SS", 14],
  ["STR-ERC", "MEC-SET", "SS", 10],
  ["PRC-LLI", "MEC-SET", "FF", 0],
  ["PRC-BLK", "PIP-ERC", "SS", 0],
  ["PIP-FAB", "PIP-ERC", "SS", 16],
  ["MEC-SET", "PIP-ERC", "SS", 2],
  ["PIP-ERC", "ELE-CBL", "SS", 6],
  ["ELE-CBL", "INS-INS", "SS", 6],
  ["PIP-ERC", "PCM-SYS", "SS", 36],
  ["ELE-CBL", "PCM-SYS", "FF", 0],
  ["INS-INS", "PCM-SYS", "FF", 0],
  ["PCM-SYS", "COM-SUP", "FS", 0],
];

interface MilestoneLogic {
  /** Template codes (all areas) or "MS-xx" milestone codes that precede the milestone. */
  predecessors: ReadonlyArray<{ ref: string; type: RelationshipType; lagWeeks: number; firstAreaOnly?: boolean }>;
  successors: ReadonlyArray<{ ref: string; type: RelationshipType; lagWeeks: number }>;
}

/** Logic of the milestone activities. MS-01 is the start milestone, MS-12 the finish milestone. */
const MILESTONE_LOGIC: Record<string, MilestoneLogic> = {
  "MS-01": { predecessors: [], successors: [{ ref: "ENG-PRO", type: "FS", lagWeeks: 0 }] },
  "MS-02": { predecessors: [{ ref: "ENG-PRO", type: "FF", lagWeeks: 0, firstAreaOnly: true }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-03": { predecessors: [{ ref: "PRC-LLI", type: "SS", lagWeeks: 14 }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-04": { predecessors: [{ ref: "MS-01", type: "FS", lagWeeks: 29 }], successors: [{ ref: "CIV-FDN", type: "FS", lagWeeks: 0 }] },
  "MS-05": { predecessors: [{ ref: "CIV-FDN", type: "SS", lagWeeks: 3, firstAreaOnly: true }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-06": { predecessors: [{ ref: "ENG-PIP", type: "FF", lagWeeks: 0, firstAreaOnly: true }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-07": { predecessors: [{ ref: "PRC-LLI", type: "FF", lagWeeks: 0 }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-08": { predecessors: [{ ref: "STR-ERC", type: "FF", lagWeeks: 0 }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-09": { predecessors: [{ ref: "PIP-ERC", type: "FF", lagWeeks: 0, firstAreaOnly: true }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-10": { predecessors: [{ ref: "INS-INS", type: "FF", lagWeeks: 0 }], successors: [{ ref: "MS-11", type: "FS", lagWeeks: 0 }] },
  "MS-11": { predecessors: [{ ref: "PCM-SYS", type: "FS", lagWeeks: 0 }], successors: [{ ref: "MS-12", type: "FS", lagWeeks: 0 }] },
  "MS-12": { predecessors: [{ ref: "COM-SUP", type: "FS", lagWeeks: 0 }], successors: [] },
};

const CONTRACTUAL_MILESTONES: ReadonlySet<string> = new Set(["MS-01", "MS-10", "MS-11", "MS-12"]);

const RISK_TEMPLATES = [
  { title: "Late delivery of long lead equipment", category: "Procurement", discipline: "Procurement", probability: 4, impact: 4, response: "MITIGATE", days: 45, cost: 850000 },
  { title: "Adverse weather during monsoon season", category: "Construction", discipline: "Civil", probability: 3, impact: 3, response: "ACCEPT", days: 20, cost: 250000 },
  { title: "Shortage of certified welders", category: "Resources", discipline: "Piping", probability: 3, impact: 4, response: "MITIGATE", days: 30, cost: 400000 },
  { title: "Late client approval of IFC drawings", category: "Engineering", discipline: "Engineering", probability: 3, impact: 3, response: "MITIGATE", days: 25, cost: 150000 },
  { title: "Hot work permit restrictions in live plant", category: "HSE", discipline: "Piping", probability: 2, impact: 4, response: "AVOID", days: 15, cost: 120000 },
  { title: "Rework from late vendor data changes", category: "Engineering", discipline: "Engineering", probability: 2, impact: 3, response: "MITIGATE", days: 10, cost: 90000 },
  { title: "Customs clearance delays for imported bulks", category: "Logistics", discipline: "Procurement", probability: 3, impact: 2, response: "TRANSFER", days: 12, cost: 60000 },
  { title: "Commissioning spares not available on time", category: "Commissioning", discipline: "Commissioning", probability: 2, impact: 3, response: "MITIGATE", days: 14, cost: 75000 },
] as const satisfies ReadonlyArray<{ title: string; category: string; discipline: Discipline; probability: number; impact: number; response: RiskRow["response_strategy"]; days: number; cost: number }>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const round = (value: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};
const ts = (date: IsoDate, time = "09:00:00") => `${date}T${time}Z`;

interface CalendarInfo {
  id: string;
  workWeek: WorkWeek;
  hoursPerDay: number;
  holidays: Set<IsoDate>;
}

/** Milestone activity code, e.g. "MS-01" (without the project prefix used by the sample generator). */
function milestoneCode(projectCode: string, milestone: Milestone): string {
  return milestone.id.startsWith(`${projectCode}-`) ? milestone.id.slice(projectCode.length + 1) : milestone.id;
}

function constraintCategory(category: string): DbConstraintCategory {
  return category.toUpperCase().replaceAll(" ", "_") as DbConstraintCategory;
}

// ---------------------------------------------------------------------------
// Per-project builder
// ---------------------------------------------------------------------------
interface ProjectSeed {
  projects: ProjectRow[];
  import_batches: ImportBatchRow[];
  project_calendars: ProjectCalendarRow[];
  calendar_exceptions: CalendarExceptionRow[];
  reporting_periods: ReportingPeriodRow[];
  disciplines: DisciplineRow[];
  areas: AreaRow[];
  systems: SystemRow[];
  subcontractors: SubcontractorRow[];
  wbs: WbsRow[];
  activities: ActivityRow[];
  activity_relationships: ActivityRelationshipRow[];
  schedule_baselines: ScheduleBaselineRow[];
  baseline_activities: BaselineActivityRow[];
  lockBaselineIds: { id: string; lockedAt: string }[];
  project_settings: ProjectSettingsRow[];
  progress_weighting_configs: ProgressWeightingConfigRow[];
  progress_updates: ProgressUpdateRow[];
  progress_snapshots: ProgressSnapshotRow[];
  manpower_updates: ManpowerUpdateRow[];
  constraints: ConstraintRow[];
  risks: RiskRow[];
  milestones: MilestoneRow[];
  construction: ConstructionSeed;
  site: SiteSeed;
  materials: MaterialSeed;
  riskHistory: RiskSeed;
}

/** State of a schedule item (task or milestone) at a date, as recorded in progress history. */
interface ItemState {
  status: ActivityStatus;
  percent: number;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  remaining: number;
}

export function buildProjectSeed(dataset: ProjectDataset, spec: SampleProjectSpec): ProjectSeed {
  const { project } = dataset;
  const code = project.code;
  const id = (...parts: Array<string | number>) => deterministicUuid(code, ...parts);
  const projectId = id("project");
  const batchId = id("import-batch", "seed");
  const dataDate = project.dataDate;
  const firstArea = project.areas[0]!.code;
  const lagDays = (weeks: number) => Math.round(weeks * spec.durationScale * 6);

  // --- project & import batch ------------------------------------------------
  const projects: ProjectRow[] = [
    {
      id: projectId,
      code,
      name: project.name,
      client: project.client,
      location: project.location,
      contract_type: project.contractType,
      description: project.description,
      status: "ACTIVE",
      start_date: project.startDate,
      planned_finish_date: project.plannedFinishDate,
      current_data_date: dataDate,
    },
  ];

  const taskCount = dataset.activities.length + dataset.milestones.length;
  const import_batches: ImportBatchRow[] = [
    {
      id: batchId,
      project_id: projectId,
      source_type: "SEED",
      target: "CURRENT_SCHEDULE",
      file_name: "sample-data (generated seed)",
      file_hash: null,
      file_size_bytes: null,
      data_date: dataDate,
      status: "COMMITTED",
      total_rows: taskCount,
      valid_rows: taskCount,
      error_count: 0,
      warning_count: 0,
      validation_report: { note: "SAMPLE DATA generated by src/lib/seed/build-seed.ts" },
      notes: "SAMPLE DATA — fictitious project for demonstration and testing.",
      started_at: ts(dataDate, "08:00:00"),
      completed_at: ts(dataDate, "08:05:00"),
    },
  ];

  // --- calendars ---------------------------------------------------------------
  const years: number[] = [];
  for (let y = Number(project.startDate.slice(0, 4)); y <= Number(project.plannedFinishDate.slice(0, 4)) + 1; y++) years.push(y);
  const holidayDates = years.map((y) => `${y}-01-01`);

  const site: CalendarInfo = { id: id("calendar", "SITE-6D"), workWeek: SIX_DAY_WEEK, hoursPerDay: 10, holidays: new Set(holidayDates) };
  const office: CalendarInfo = { id: id("calendar", "OFFICE-5D"), workWeek: FIVE_DAY_WEEK, hoursPerDay: 8, holidays: new Set(holidayDates) };
  const project_calendars: ProjectCalendarRow[] = [
    { id: site.id, project_id: projectId, code: "SITE-6D", name: "Site 6-day week, 10 h/day", hours_per_day: 10, work_week: [...SIX_DAY_WEEK], is_default: true, p6_calendar_id: null },
    { id: office.id, project_id: projectId, code: "OFFICE-5D", name: "Home office 5-day week, 8 h/day", hours_per_day: 8, work_week: [...FIVE_DAY_WEEK], is_default: false, p6_calendar_id: null },
  ];
  const calendar_exceptions: CalendarExceptionRow[] = [site, office].flatMap((cal) =>
    holidayDates.map((d) => ({
      id: id("calendar-exception", cal.id, d),
      calendar_id: cal.id,
      exception_date: d,
      is_working: false,
      description: "New Year's Day (sample holiday)",
    })),
  );
  const calendarOf = (discipline: Discipline | null): CalendarInfo =>
    discipline && OFFICE_DISCIPLINES.has(discipline) ? office : site;
  const wd = (cal: CalendarInfo, start: IsoDate, end: IsoDate) => workingDaysBetween(start, end, cal.workWeek, cal.holidays);

  // --- reporting periods (weekly, oldest first) --------------------------------
  const periodEnds = reportingDatesFor(project).slice().reverse();
  const periodId = (end: IsoDate) => id("period", end);
  const reporting_periods: ReportingPeriodRow[] = periodEnds.map((end, i) => {
    const isLatest = i === periodEnds.length - 1;
    return {
      id: periodId(end),
      project_id: projectId,
      period_type: "WEEKLY",
      period_start: addDays(end, -6),
      period_end: end,
      label: `Week ending ${formatDate(end)}`,
      status: isLatest ? "OPEN" : "CLOSED",
      closed_at: isLatest ? null : ts(addDays(end, 3)),
      closed_by: null,
    };
  });

  // --- master data -----------------------------------------------------------
  const disciplineId = (d: Discipline) => id("discipline", DISCIPLINE_CODES[d]);
  const disciplines: DisciplineRow[] = DISCIPLINE_ORDER.map((d, i) => {
    const phase = dataset.activities.find((a) => a.discipline === d)?.phase ?? "CONSTRUCTION";
    return { id: disciplineId(d), project_id: projectId, code: DISCIPLINE_CODES[d], name: d, phase, sort_order: i + 1 };
  });
  // Construction support disciplines (Phase 7); the sample schedule has no activities for them.
  for (const [i, [dc, name]] of ([["PNT", "Painting"], ["ISL", "Insulation"], ["SCF", "Scaffolding"]] as const).entries()) {
    disciplines.push({ id: id("discipline", dc), project_id: projectId, code: dc, name, phase: "CONSTRUCTION", sort_order: DISCIPLINE_ORDER.length + i + 1 });
  }

  const areaId = (areaCode: string) => id("area", areaCode);
  const structure = AREA_STRUCTURE[code];
  const zoneOf = (areaCode: string) => structure?.zones.find((z) => z.members.includes(areaCode));
  const areas: AreaRow[] = [
    ...(structure?.zones ?? []).map((z, i) => ({
      id: areaId(z.code),
      project_id: projectId,
      parent_id: null,
      area_type: "ZONE" as const,
      code: z.code,
      name: z.name,
      description: "SAMPLE zone",
      sort_order: i + 1,
    })),
    ...project.areas.map((a, i) => ({
      id: areaId(a.code),
      project_id: projectId,
      parent_id: zoneOf(a.code) ? areaId(zoneOf(a.code)!.code) : null,
      area_type: structure?.types[a.code] ?? ("AREA" as const),
      code: a.code,
      name: a.name,
      description: null,
      sort_order: 100 + i + 1,
    })),
  ];

  const systemId = (areaCode: string, suffix = "") => id("system", areaCode, suffix);
  const systems: SystemRow[] = project.areas.flatMap((a) => [
    { id: systemId(a.code), project_id: projectId, parent_id: null, area_id: areaId(a.code), code: `SYS-${a.code}`, name: `Process & Utility System – ${a.name}`, description: "Sample system" },
    ...["A", "B"].map((s) => ({
      id: systemId(a.code, s),
      project_id: projectId,
      parent_id: systemId(a.code),
      area_id: areaId(a.code),
      code: `SYS-${a.code}-${s}`,
      name: `Subsystem ${s} – ${a.name}`,
      description: "Sample subsystem",
    })),
  ]);

  const subcontractorId = (scCode: string) => id("subcontractor", scCode);
  const subcontractors: SubcontractorRow[] = SUBCONTRACTORS.map((s) => ({
    id: subcontractorId(s.code),
    project_id: projectId,
    code: s.code,
    name: s.name,
    scope: s.scope,
    contact_person: null,
    is_active: true,
  }));
  const contractorOf = (d: Discipline): string | null => {
    const sc = SUBCONTRACTORS.find((s) => (s.disciplines as readonly Discipline[]).includes(d));
    return sc ? subcontractorId(sc.code) : null;
  };

  // --- WBS: Project > Phase > Area (+ Milestones) -------------------------------
  const wbsId = (wbsCode: string) => id("wbs", wbsCode);
  const phaseWbsCode = (p: ProjectPhase) => `${code}.${PHASE_WBS_SUFFIX[p]}`;
  const areaWbsCode = (p: ProjectPhase, areaCode: string) => `${phaseWbsCode(p)}.${areaCode}`;
  const milestoneWbsCode = `${code}.MS`;
  const wbs: WbsRow[] = [
    { id: wbsId(code), project_id: projectId, parent_id: null, code, name: project.name, sort_order: 0, phase: null, p6_wbs_id: null },
    { id: wbsId(milestoneWbsCode), project_id: projectId, parent_id: wbsId(code), code: milestoneWbsCode, name: "Key Milestones", sort_order: 0, phase: null, p6_wbs_id: null },
  ];
  PHASE_ORDER.forEach((p, pi) => {
    wbs.push({ id: wbsId(phaseWbsCode(p)), project_id: projectId, parent_id: wbsId(code), code: phaseWbsCode(p), name: PHASE_NAMES[p], sort_order: pi + 1, phase: p, p6_wbs_id: null });
  });
  PHASE_ORDER.forEach((p) => {
    project.areas.forEach((a, ai) => {
      wbs.push({ id: wbsId(areaWbsCode(p, a.code)), project_id: projectId, parent_id: wbsId(phaseWbsCode(p)), code: areaWbsCode(p, a.code), name: `${PHASE_NAMES[p]} – ${a.name}`, sort_order: ai + 1, phase: p, p6_wbs_id: null });
    });
  });

  // --- activities (tasks) --------------------------------------------------------
  const activityUuid = (activityCode: string) => id("activity", activityCode);

  const taskStateAt = (a: Activity, date: IsoDate): ItemState => {
    const cal = calendarOf(a.discipline);
    const status = activityStatusAt(a, date);
    const fromStatus: Record<string, ActivityStatus> = { "Not Started": "NOT_STARTED", "In Progress": "IN_PROGRESS", Completed: "COMPLETED" };
    const s = fromStatus[status]!;
    return {
      status: s,
      percent: s === "COMPLETED" ? 100 : round(currentPercentAt(a, date), 2),
      actualStart: s === "NOT_STARTED" ? null : a.currentStart,
      actualFinish: s === "COMPLETED" ? a.currentFinish : null,
      remaining: s === "COMPLETED" ? 0 : wd(cal, s === "IN_PROGRESS" ? date : a.currentStart, a.currentFinish),
    };
  };

  const activities: ActivityRow[] = dataset.activities.map((a) => {
    const cal = calendarOf(a.discipline);
    const state = taskStateAt(a, dataDate);
    const snap = snapshotActivity(a, dataDate);
    const original = Math.max(1, wd(cal, a.plannedStart, a.plannedFinish));
    const actualDuration = state.actualStart ? wd(cal, state.actualStart, state.actualFinish ?? dataDate) : null;
    const completed = state.status === "COMPLETED";
    const tf = completed ? null : currentTotalFloat(a);
    const earlyStart = completed ? null : state.status === "IN_PROGRESS" ? dataDate : a.currentStart;
    const earlyFinish = completed ? null : a.currentFinish;
    const durationPct =
      actualDuration === null ? 0 : completed ? 100 : round((actualDuration / Math.max(1, actualDuration + state.remaining)) * 100, 2);
    return {
      id: activityUuid(a.id),
      project_id: projectId,
      wbs_id: wbsId(areaWbsCode(a.phase, a.areaCode)),
      activity_id: a.id,
      activity_name: a.name,
      activity_status: state.status,
      activity_type: "TASK_DEPENDENT",
      phase: a.phase,
      discipline_id: disciplineId(a.discipline),
      calendar_id: cal.id,
      original_duration: original,
      actual_duration: actualDuration,
      remaining_duration: state.remaining,
      baseline_start: a.plannedStart,
      baseline_finish: a.plannedFinish,
      current_start: a.currentStart,
      current_finish: a.currentFinish,
      actual_start: state.actualStart,
      actual_finish: state.actualFinish,
      early_start: earlyStart,
      early_finish: earlyFinish,
      late_start: earlyStart && tf !== null ? addDays(earlyStart, tf) : null,
      late_finish: earlyFinish && tf !== null ? addDays(earlyFinish, tf) : null,
      total_float: tf,
      free_float: null,
      physical_percent_complete: state.percent,
      duration_percent_complete: durationPct,
      critical_flag_p6: snap.isCritical,
      budgeted_manhours: a.budgetManhours,
      responsible_contractor_id: contractorOf(a.discipline),
      area_id: areaId(a.areaCode),
      // Pre-commissioning works by subsystem A, commissioning by subsystem B (children of the area system).
      system_id: a.discipline === "Pre-commissioning" ? systemId(a.areaCode, "A") : a.discipline === "Commissioning" ? systemId(a.areaCode, "B") : null,
      p6_task_id: null,
      source_import_batch_id: batchId,
    };
  });

  // --- milestone activities --------------------------------------------------------
  const milestoneStateAt = (m: Milestone, date: IsoDate): ItemState => {
    const achieved = compareDates(m.currentDate, date) <= 0;
    return {
      status: achieved ? "COMPLETED" : "NOT_STARTED",
      percent: achieved ? 100 : 0,
      actualStart: achieved ? m.currentDate : null,
      actualFinish: achieved ? m.currentDate : null,
      remaining: 0,
    };
  };

  const milestoneActivities: ActivityRow[] = dataset.milestones.map((m) => {
    const msCode = milestoneCode(code, m);
    const state = milestoneStateAt(m, dataDate);
    const completed = state.status === "COMPLETED";
    const slip = diffDays(m.baselineDate, m.currentDate);
    const tf = completed ? null : (msCode === "MS-12" ? 0 : 20) - slip;
    return {
      id: activityUuid(msCode),
      project_id: projectId,
      wbs_id: wbsId(milestoneWbsCode),
      activity_id: msCode,
      activity_name: m.name,
      activity_status: state.status,
      activity_type: msCode === "MS-01" ? "START_MILESTONE" : "FINISH_MILESTONE",
      phase: m.phase,
      discipline_id: null,
      calendar_id: site.id,
      original_duration: 0,
      actual_duration: completed ? 0 : null,
      remaining_duration: 0,
      baseline_start: m.baselineDate,
      baseline_finish: m.baselineDate,
      current_start: m.currentDate,
      current_finish: m.currentDate,
      actual_start: state.actualStart,
      actual_finish: state.actualFinish,
      early_start: completed ? null : m.currentDate,
      early_finish: completed ? null : m.currentDate,
      late_start: completed || tf === null ? null : addDays(m.currentDate, tf),
      late_finish: completed || tf === null ? null : addDays(m.currentDate, tf),
      total_float: tf,
      free_float: null,
      physical_percent_complete: state.percent,
      duration_percent_complete: completed ? 100 : 0,
      critical_flag_p6: !completed && tf !== null && tf <= 0,
      budgeted_manhours: 0,
      responsible_contractor_id: null,
      area_id: null,
      system_id: null,
      p6_task_id: null,
      source_import_batch_id: batchId,
    };
  });

  // --- relationships ---------------------------------------------------------------
  const activity_relationships: ActivityRelationshipRow[] = [];
  const addLink = (pred: string, succ: string, type: RelationshipType, lag: number) => {
    activity_relationships.push({
      id: id("relationship", pred, succ),
      project_id: projectId,
      predecessor_activity_id: activityUuid(pred),
      successor_activity_id: activityUuid(succ),
      relationship_type: type,
      lag,
      lag_calendar_id: null,
      source_import_batch_id: batchId,
    });
  };
  const areaCodes = project.areas.map((a) => a.code);
  const expand = (ref: string, firstAreaOnly = false): string[] =>
    ref.startsWith("MS-") ? [ref] : (firstAreaOnly ? [firstArea] : areaCodes).map((ac) => `${ac}-${ref}`);

  for (const ac of areaCodes) {
    for (const [pred, succ, type, weeks] of AREA_LOGIC) addLink(`${ac}-${pred}`, `${ac}-${succ}`, type, lagDays(weeks));
  }
  for (const m of MILESTONE_TEMPLATES) {
    const logic = MILESTONE_LOGIC[m.code];
    if (!logic) throw new Error(`No logic defined for milestone ${m.code}`);
    for (const p of logic.predecessors) for (const pred of expand(p.ref, p.firstAreaOnly)) addLink(pred, m.code, p.type, lagDays(p.lagWeeks));
    for (const s of logic.successors) for (const succ of expand(s.ref)) addLink(m.code, succ, s.type, lagDays(s.lagWeeks));
  }

  // --- baselines -------------------------------------------------------------------
  const originalId = id("baseline", "ORIGINAL", 1);
  const approvedId = id("baseline", "APPROVED", 1);
  const recoveryId = id("baseline", "RECOVERY", 1);
  const approvedDate = addDays(project.startDate, 28);
  const schedule_baselines: ScheduleBaselineRow[] = [
    {
      id: originalId, project_id: projectId, baseline_type: "ORIGINAL", version: 1, name: "Original Baseline (contract award)",
      description: "SAMPLE DATA", data_date: project.startDate, status: "SUPERSEDED", is_locked: false,
      approved_by: null, approved_at: ts(addDays(project.startDate, 14)), locked_at: null, source_import_batch_id: batchId,
    },
    {
      id: approvedId, project_id: projectId, baseline_type: "APPROVED", version: 1, name: "Approved Baseline Rev.0",
      description: "SAMPLE DATA – baseline used for planned progress", data_date: approvedDate, status: "APPROVED", is_locked: false,
      approved_by: null, approved_at: ts(addDays(approvedDate, 7)), locked_at: null, source_import_batch_id: batchId,
    },
  ];
  // Projects behind schedule get a draft recovery baseline taken from the current schedule.
  const includeRecovery = computeExecutiveKpis(dataset, dataDate).scheduleVariance < -3;
  if (includeRecovery) {
    schedule_baselines.push({
      id: recoveryId, project_id: projectId, baseline_type: "RECOVERY", version: 1, name: "Recovery Baseline (draft)",
      description: "SAMPLE DATA – draft recovery baseline from the current schedule", data_date: dataDate, status: "DRAFT", is_locked: false,
      approved_by: null, approved_at: null, locked_at: null, source_import_batch_id: batchId,
    });
  }

  const allActivityRows = [...milestoneActivities, ...activities];
  const wbsCodeById = new Map(wbs.map((w) => [w.id, w.code]));
  const baselineRow = (baselineId: string, a: ActivityRow, useCurrent: boolean): BaselineActivityRow => {
    const start = (useCurrent ? a.current_start : a.baseline_start)!;
    const finish = (useCurrent ? a.current_finish : a.baseline_finish)!;
    return {
      id: id("baseline-activity", baselineId, a.activity_id),
      project_id: projectId,
      baseline_id: baselineId,
      activity_ref_id: a.id,
      activity_id: a.activity_id,
      activity_name: a.activity_name,
      wbs_code: wbsCodeById.get(a.wbs_id) ?? null,
      activity_type: a.activity_type,
      original_duration: a.original_duration,
      planned_start: start,
      planned_finish: finish,
      total_float: useCurrent ? a.total_float : null,
      budgeted_manhours: a.budgeted_manhours,
      physical_percent_complete: useCurrent ? a.physical_percent_complete : 0,
    };
  };
  const baseline_activities: BaselineActivityRow[] = [
    ...allActivityRows.map((a) => baselineRow(originalId, a, false)),
    ...allActivityRows.map((a) => baselineRow(approvedId, a, false)),
    ...(includeRecovery ? allActivityRows.map((a) => baselineRow(recoveryId, a, true)) : []),
  ];
  const lockBaselineIds = [
    { id: originalId, lockedAt: ts(addDays(project.startDate, 14), "10:00:00") },
    { id: approvedId, lockedAt: ts(addDays(approvedDate, 7), "10:00:00") },
  ];

  // Approved weighting method of the SAMPLE projects: the method the sample generator uses
  // (budgeted manhours, physical %, straight-line planned % over calendar days, active baseline).
  const progress_weighting_configs: ProgressWeightingConfigRow[] = [
    {
      id: id("weighting-config", 1),
      project_id: projectId,
      version: 1,
      name: "Budgeted manhours weighting (SAMPLE)",
      description: "SAMPLE DATA – approved weighting configuration of the fictitious sample project.",
      status: "APPROVED",
      activity_weight_method: "BUDGET_MANHOURS",
      group_dimension: "NONE",
      group_wbs_level: null,
      group_weight_method: "DERIVED",
      actual_progress_basis: "PHYSICAL",
      planned_progress_method: "LINEAR_CALENDAR_DAYS",
      planned_dates_source: "ACTIVE_BASELINE",
      approved_by: null,
      approved_at: ts(addDays(approvedDate, 7), "11:00:00"),
    },
  ];

  const project_settings: ProjectSettingsRow[] = [
    {
      project_id: projectId,
      progress_weighting_basis: "BUDGET_MANHOURS",
      reporting_weekday: 5,
      critical_float_threshold_days: 0,
      near_critical_float_days: 10,
      sv_warning_floor_percent: -3,
      ppi_good_threshold: 0.98,
      ppi_warning_threshold: 0.9,
      default_calendar_id: site.id,
      active_baseline_id: approvedId,
    },
  ];

  // --- progress history (one row per activity whenever its progress changed) ------------------
  const progress_updates: ProgressUpdateRow[] = [];
  const lastState = new Map<string, ItemState>();
  const items: Array<{ code: string; stateAt: (d: IsoDate) => ItemState }> = [
    ...dataset.milestones.map((m) => ({ code: milestoneCode(code, m), stateAt: (d: IsoDate) => milestoneStateAt(m, d) })),
    ...dataset.activities.map((a) => ({ code: a.id, stateAt: (d: IsoDate) => taskStateAt(a, d) })),
  ];
  for (const end of periodEnds) {
    for (const item of items) {
      const state = item.stateAt(end);
      if (state.status === "NOT_STARTED") continue;
      const prev = lastState.get(item.code);
      if (prev && prev.status === state.status && prev.percent === state.percent) continue;
      lastState.set(item.code, state);
      progress_updates.push({
        id: id("progress", item.code, end),
        project_id: projectId,
        activity_id: activityUuid(item.code),
        reporting_period_id: periodId(end),
        data_date: end,
        revision: 1,
        activity_status: state.status,
        physical_percent_complete: state.percent,
        actual_start: state.actualStart,
        actual_finish: state.actualFinish,
        remaining_duration: state.remaining,
        import_batch_id: batchId,
        remarks: null,
      });
    }
  }

  // --- progress snapshots -------------------------------------------------------------------
  const progress_snapshots: ProgressSnapshotRow[] = [];
  const groups: Array<{ level: ProgressSnapshotRow["level"]; key: string; name: string; acts: Activity[] }> = [
    { level: "PROJECT" as const, key: "PROJECT", name: project.name, acts: dataset.activities },
    ...PHASE_ORDER.map((p) => ({ level: "PHASE" as const, key: p, name: PHASE_NAMES[p], acts: dataset.activities.filter((a) => a.phase === p) })),
    ...DISCIPLINE_ORDER.map((d) => ({ level: "DISCIPLINE" as const, key: DISCIPLINE_CODES[d], name: d, acts: dataset.activities.filter((a) => a.discipline === d) })),
    ...project.areas.map((ar) => ({ level: "AREA" as const, key: ar.code, name: ar.name, acts: dataset.activities.filter((a) => a.areaCode === ar.code) })),
  ].filter((g) => g.acts.length > 0);
  for (const end of periodEnds) {
    for (const g of groups) {
      const budget = g.acts.reduce((s, a) => s + a.budgetManhours, 0);
      const actual = round(cumulativeProgressAt(g.acts, end, currentPercentAt), 4);
      progress_snapshots.push({
        id: id("snapshot", end, g.level, g.key),
        project_id: projectId,
        reporting_period_id: periodId(end),
        data_date: end,
        level: g.level,
        group_key: g.key,
        group_name: g.name,
        baseline_id: approvedId,
        planned_percent: round(cumulativeProgressAt(g.acts, end, plannedPercentAt), 4),
        actual_percent: actual,
        forecast_percent: null,
        budgeted_manhours: budget,
        earned_manhours: Math.min(budget, round((budget * actual) / 100, 2)),
        import_batch_id: batchId,
      });
    }
  }

  // --- manpower (weekly, per discipline and area) -------------------------------------------------
  // Past weeks: planned + actual. Future weeks (after the data date): planned + forecast from the
  // current schedule, actual blank.
  const manpower_updates: ManpowerUpdateRow[] = [];
  const overtimeRnd = createRandom(spec.seed + 13);
  const lastFinish = maxDate(dataset.activities.flatMap((a) => [a.plannedFinish, a.currentFinish]));
  const futureEnds: IsoDate[] = [];
  for (let d = addDays(dataDate, 7); compareDates(d, addDays(lastFinish, 7)) <= 0; d = addDays(d, 7)) futureEnds.push(d);
  for (const [ends, future] of [[periodEnds, false], [futureEnds, true]] as const) {
    for (const end of ends) {
      for (const d of DISCIPLINE_ORDER) {
        for (const area of project.areas) {
          const acts = dataset.activities.filter((a) => a.discipline === d && a.areaCode === area.code);
          if (acts.length === 0) continue;
          const planned = plannedHeadcountOn(acts, end);
          const current = currentHeadcountOn(acts, end);
          if (planned === 0 && current === 0) continue;
          const cal = calendarOf(d);
          manpower_updates.push({
            id: id("manpower", end, d, area.code),
            project_id: projectId,
            report_date: end,
            reporting_period_id: future ? null : periodId(end),
            discipline_id: disciplineId(d),
            area_id: areaId(area.code),
            subcontractor_id: contractorOf(d),
            category: "DIRECT",
            planned_headcount: planned,
            actual_headcount: future ? null : current,
            forecast_headcount: future ? current : null,
            actual_manhours: future ? null : current * cal.hoursPerDay * cal.workWeek.length,
            overtime_hours: future ? null : Math.round(current * overtimeRnd.range(0, 1.5)),
            required_headcount: future && current < planned ? planned : null,
            import_batch_id: batchId,
            remarks: null,
          });
        }
      }
    }
  }

  // --- constraints -------------------------------------------------------------------------------
  const PRIORITIES = ["HIGH", "MEDIUM", "CRITICAL", "LOW"] as const;
  const constraints: ConstraintRow[] = dataset.constraints.map((c, i) => {
    const linked = dataset.activities.find((a) => a.discipline === c.discipline && a.areaCode === c.areaCode);
    const status: ConstraintRow["status"] = c.closedDate ? "CLOSED" : i % 3 === 0 ? "IN_PROGRESS" : "OPEN";
    return {
      id: id("constraint", c.id),
      project_id: projectId,
      code: c.id.slice(code.length + 1),
      title: c.title,
      description: "SAMPLE DATA",
      category: constraintCategory(c.category),
      status,
      priority: PRIORITIES[i % PRIORITIES.length]!,
      activity_id: linked ? activityUuid(linked.id) : null,
      discipline_id: disciplineId(c.discipline),
      area_id: areaId(c.areaCode),
      owner: c.owner,
      raised_date: c.raisedDate,
      required_date: c.requiredDate,
      closed_date: c.closedDate,
      resolution: c.closedDate ? "Resolved (sample)" : null,
      target_clearance_date: compareDates(addDays(c.requiredDate, -3), c.raisedDate) >= 0 ? addDays(c.requiredDate, -3) : c.requiredDate,
    };
  });
  const construction = buildConstructionSeed({ dataset, projectId, id, activityUuid, periodEnds, constraints, seed: spec.seed + 7 });
  const materials = buildMaterialSeed({ dataset, projectId, id, activityUuid, seed: spec.seed + 23 });
  const siteSeed = buildSiteSeed({ projectId, id, dataDate, manpower: manpower_updates, contractorOf: (d) => contractorOf(d as Discipline), seed: spec.seed + 19 });

  // --- risks -----------------------------------------------------------------------------------------
  const riskWindowStart = addDays(project.startDate, 70);
  const riskWindow = Math.max(1, diffDays(riskWindowStart, dataDate));
  const risks: RiskRow[] = RISK_TEMPLATES.map((r, i) => {
    const identified = addDays(riskWindowStart, Math.round((i / RISK_TEMPLATES.length) * riskWindow));
    const status: RiskRow["status"] = i === 3 || i === 5 ? "CLOSED" : i === 0 ? "MITIGATING" : "OPEN";
    const closed = status === "CLOSED" ? maxDate([identified, addDays(identified, 60)].filter((d) => compareDates(d, dataDate) <= 0)) : null;
    // Open risks are linked to an activity of their discipline that is not finished at the data date.
    const ofDiscipline = dataset.activities.filter((a) => a.discipline === r.discipline);
    const unfinished = ofDiscipline.filter((a) => compareDates(a.currentFinish, dataDate) > 0);
    // When the discipline has finished, the risk threatens downstream work: any unfinished activity.
    const anyUnfinished = dataset.activities.filter((a) => compareDates(a.currentFinish, addDays(dataDate, 30)) > 0);
    const linked =
      (status === "CLOSED" ? undefined : (unfinished.find((a) => compareDates(a.currentFinish, addDays(dataDate, 30)) > 0) ?? unfinished[0] ?? anyUnfinished[(i * 7) % Math.max(1, anyUnfinished.length)])) ??
      ofDiscipline[0];
    return {
      id: id("risk", i + 1),
      project_id: projectId,
      code: `RSK-${String(i + 1).padStart(3, "0")}`,
      title: r.title,
      description: "SAMPLE DATA",
      category: r.category,
      cause: null,
      effect: null,
      probability: r.probability,
      impact: r.impact,
      status,
      response_strategy: r.response,
      mitigation_plan: "Sample mitigation plan",
      owner: `${r.discipline} Lead`,
      activity_id: linked ? activityUuid(linked.id) : null,
      discipline_id: disciplineId(r.discipline),
      area_id: null,
      identified_date: identified,
      target_date: addDays(identified, 90),
      closed_date: closed,
      schedule_impact_days: r.days,
      cost_impact: r.cost,
    };
  });

  const riskHistory = buildRiskSeed({ risks, dataDate, id });

  // --- milestone register ------------------------------------------------------------------------------
  const milestones: MilestoneRow[] = dataset.milestones.map((m, i) => {
    const msCode = milestoneCode(code, m);
    const achieved = compareDates(m.currentDate, dataDate) <= 0;
    return {
      id: id("milestone", msCode),
      project_id: projectId,
      code: msCode,
      name: m.name,
      description: null,
      phase: m.phase,
      milestone_type: CONTRACTUAL_MILESTONES.has(msCode) ? "CONTRACTUAL" : "KEY",
      activity_id: activityUuid(msCode),
      baseline_date: m.baselineDate,
      forecast_date: achieved ? null : m.currentDate,
      actual_date: achieved ? m.currentDate : null,
      weight_percent: null,
      sort_order: i + 1,
    };
  });

  return {
    projects,
    import_batches,
    project_calendars,
    calendar_exceptions,
    reporting_periods,
    disciplines,
    areas,
    systems,
    subcontractors,
    wbs,
    activities: allActivityRows,
    activity_relationships,
    schedule_baselines,
    baseline_activities,
    lockBaselineIds,
    project_settings,
    progress_weighting_configs,
    progress_updates,
    progress_snapshots,
    manpower_updates,
    constraints,
    risks,
    milestones,
    construction,
    site: siteSeed,
    materials,
    riskHistory,
  };
}

/** Insert order (foreign keys first). */
const INSERT_ORDER_BEFORE_LOCK = [
  "projects",
  "import_batches",
  "project_calendars",
  "calendar_exceptions",
  "reporting_periods",
  "disciplines",
  "areas",
  "systems",
  "subcontractors",
  "wbs",
  "activities",
  "activity_relationships",
  "schedule_baselines",
  "baseline_activities",
] as const;

const INSERT_ORDER_AFTER_LOCK = [
  "project_settings",
  "progress_weighting_configs",
  "progress_updates",
  "progress_snapshots",
  "manpower_updates",
  "constraints",
  "risks",
  "milestones",
] as const;

const SITE_TABLES = ["equipment_daily", "daily_site_records"] as const;
const CONSTRUCTION_TABLES = ["construction_quantities", "quantity_progress", "workfront_checks", "constraint_activities", "recovery_actions"] as const;
const MATERIAL_TABLES = ["material_items", "material_transactions"] as const;
const RISK_HISTORY_TABLES = ["risk_reviews", "risk_actions"] as const;

/** Seed plan for all SAMPLE DATA projects. */
export function buildSeedPlan(specs: readonly SampleProjectSpec[] = SAMPLE_PROJECT_SPECS): SeedPlan {
  const seeds = specs.map((spec) => buildProjectSeed(buildSampleDataset(spec), spec));
  const steps: SeedStep[] = [];
  const collect = <T extends keyof ProjectSeed & TableName>(table: T) =>
    seeds.flatMap((s) => s[table] as DatabaseTables[T][]);

  for (const table of INSERT_ORDER_BEFORE_LOCK) {
    // WBS parents must be inserted before children: sort by depth.
    const rows = table === "wbs" ? sortWbsByDepth(collect("wbs")) : collect(table);
    steps.push({ kind: "insert", table, rows } as SeedStep);
  }

  const locks = seeds.flatMap((s) => s.lockBaselineIds);
  steps.push({
    kind: "sql",
    comment: "Lock baselines after their activities were inserted (locked baselines are immutable)",
    sql: locks
      .map((l) => `update public.schedule_baselines set is_locked = true, locked_at = '${l.lockedAt}' where id = '${l.id}';`)
      .join("\n"),
  });

  for (const table of INSERT_ORDER_AFTER_LOCK) {
    steps.push({ kind: "insert", table, rows: collect(table) } as SeedStep);
  }
  for (const table of CONSTRUCTION_TABLES) {
    steps.push({ kind: "insert", table, rows: seeds.flatMap((s) => s.construction[table] as DatabaseTables[typeof table][]) } as SeedStep);
  }
  for (const table of MATERIAL_TABLES) {
    steps.push({ kind: "insert", table, rows: seeds.flatMap((s) => s.materials[table] as DatabaseTables[typeof table][]) } as SeedStep);
  }
  for (const table of RISK_HISTORY_TABLES) {
    steps.push({ kind: "insert", table, rows: seeds.flatMap((s) => s.riskHistory[table] as DatabaseTables[typeof table][]) } as SeedStep);
  }
  // Equipment before the daily site records: a CONFIRMED day locks its equipment.
  for (const table of SITE_TABLES) {
    steps.push({ kind: "insert", table, rows: seeds.flatMap((s) => s.site[table] as DatabaseTables[typeof table][]) } as SeedStep);
  }
  return { steps };
}

function sortWbsByDepth(rows: WbsRow[]): WbsRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const depth = (r: WbsRow): number => {
    let d = 0;
    let current: WbsRow | undefined = r;
    while (current?.parent_id) {
      d++;
      current = byId.get(current.parent_id);
      if (d > rows.length) throw new Error("WBS cycle in seed data");
    }
    return d;
  };
  return [...rows].sort((a, b) => depth(a) - depth(b));
}
