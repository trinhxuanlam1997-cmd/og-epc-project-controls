/**
 * Construction management view model: quantities / productivity, workfront readiness, manpower,
 * constraints and recovery plan of a project at its data date. Every record is linked to an
 * activity (and its WBS); float and forecast come from the website CPM (Phase 6).
 */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { productivityTrend, quantityMetrics, type QuantityMetrics, type TrendPoint } from "@/lib/domain/construction/quantities";
import {
  activityReadiness,
  constraintScheduleCriticality,
  constraintTiming,
  manpowerShortage,
  totalsByGroup,
  trackRecovery,
  type ManpowerGroupTotals,
  type ReadinessResult,
  type RecoveryTracking,
  type ScheduleCriticality,
  WORKFRONT_CONDITIONS,
} from "@/lib/domain/construction/registers";
import { manpowerHistogram, type ManpowerPoint } from "@/lib/domain/dashboard/manpower";
import {
  activityMaterialReadiness,
  materialMetrics,
  readinessCurve,
  type ActivityMaterialReadiness,
  type MaterialMetrics,
  type MaterialMovement,
  type MaterialStatus,
  type ReadinessCurvePoint,
} from "@/lib/domain/materials/material-readiness";
import { NO_FILTER } from "@/lib/domain/dashboard/filters";
import { addDays, compareDates } from "@/lib/domain/dates";
import type { ActivityStatus, MaterialCategory, MaterialTransactionKind, MaterialUom, QuantityUom, ReadinessStatus, RecoveryStatus, WorkfrontCondition } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { loadSchedule } from "../schedule/schedule-repository";
import { analyseSchedule, type ScheduleAnalysis } from "../schedule/schedule-analysis-service";
import { ProjectNotFoundError } from "../import/schedule-state-repository";

export const CONSTRUCTION_DISCIPLINES: ReadonlyArray<{ code: string; name: string }> = [
  { code: "CIV", name: "Civil" },
  { code: "STR", name: "Structural" },
  { code: "PIP", name: "Piping" },
  { code: "MEC", name: "Mechanical" },
  { code: "ELE", name: "Electrical" },
  { code: "INS", name: "Instrument" },
  { code: "PNT", name: "Painting" },
  { code: "ISL", name: "Insulation" },
  { code: "SCF", name: "Scaffolding" },
];

export { UOM_LABEL } from "./uom";

export interface Option {
  id: string;
  code: string;
  name: string;
}

export interface ActivityOption {
  id: string;
  activityId: string;
  name: string;
  wbsCode: string;
  disciplineId: string | null;
  areaId: string | null;
  status: ActivityStatus;
  start: IsoDate | null;
  finish: IsoDate | null;
  totalFloat: number | null;
  critical: boolean;
}

export interface QuantityView {
  id: string;
  code: string;
  description: string;
  uom: QuantityUom;
  plannedQuantity: number;
  normManhoursPerUnit: number | null;
  activity: ActivityOption;
  disciplineName: string;
  metrics: QuantityMetrics;
  records: Array<{ id: string; date: IsoDate; quantity: number; manhours: number | null; remarks: string | null }>;
}

export interface WorkfrontRow {
  activity: ActivityOption;
  disciplineName: string;
  areaCode: string;
  checks: Partial<Record<WorkfrontCondition, { status: ReadinessStatus; requiredDate: IsoDate | null; readyDate: IsoDate | null; responsible: string | null; remarks: string | null }>>;
  readiness: ReadinessResult;
  weeksToStart: number | null;
  /** Material readiness of the activity's MTO items (suggestion for MATERIAL; never written). */
  material: ActivityMaterialReadiness | null;
}

export interface MaterialMovementView {
  id: string;
  kind: MaterialTransactionKind;
  date: IsoDate;
  quantity: number;
  reference: string | null;
  remarks: string | null;
  reversesId: string | null;
  /** True when a later reversal cancels this entry. */
  reversed: boolean;
  enteredAt: string;
}

export interface MaterialView {
  id: string;
  code: string;
  description: string;
  category: MaterialCategory;
  uom: MaterialUom;
  requiredQuantity: number;
  /** Need date used: the entered one, or the start of the activity (website CPM). */
  needDate: IsoDate | null;
  needDateEntered: IsoDate | null;
  supplier: string | null;
  poNumber: string | null;
  poDate: IsoDate | null;
  eta: IsoDate | null;
  remarks: string | null;
  activity: ActivityOption;
  disciplineName: string;
  areaCode: string;
  metrics: MaterialMetrics;
  movements: MaterialMovementView[];
}

export interface MaterialSummary {
  items: MaterialView[];
  statusCounts: Record<MaterialStatus, number>;
  byDiscipline: Array<{ key: string; label: string; items: number; ready: number; late: number; atRisk: number }>;
  curve: ReadinessCurvePoint[];
}

export interface ManpowerEntry {
  id: string;
  date: IsoDate;
  disciplineId: string | null;
  areaId: string | null;
  contractorId: string | null;
  planned: number;
  actual: number | null;
  forecast: number | null;
  required: number | null;
  overtimeHours: number | null;
  remarks: string | null;
}

export interface ConstraintView {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string;
  status: "OPEN" | "IN_PROGRESS" | "CLOSED" | "CANCELLED";
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  disciplineId: string | null;
  areaId: string | null;
  responsible: string | null;
  identifiedDate: IsoDate;
  requiredDate: IsoDate;
  targetClearanceDate: IsoDate | null;
  actualClearanceDate: IsoDate | null;
  resolution: string | null;
  impacted: ActivityOption[];
  scheduleCriticality: ScheduleCriticality;
  minFloat: number | null;
  timing: ReturnType<typeof constraintTiming>;
}

export interface RecoveryView {
  id: string;
  code: string;
  activity: ActivityOption | null;
  wbs: Option | null;
  action: string;
  originalFinish: IsoDate;
  revisedFinish: IsoDate;
  requiredManpower: number | null;
  requiredEquipment: string | null;
  targetProductivity: number | null;
  productivityUom: QuantityUom | null;
  responsible: string;
  status: RecoveryStatus;
  dueDate: IsoDate | null;
  approvedByName: string | null;
  approvedAt: string | null;
  remarks: string | null;
  currentForecastFinish: IsoDate | null;
  tracking: RecoveryTracking;
}

export interface ConstructionData {
  project: { id: string; code: string; name: string; dataDate: IsoDate | null; canEdit: boolean; canManage: boolean; canApproveRecovery: boolean };
  disciplines: Option[];
  missingStandardDisciplines: string[];
  areas: Option[];
  contractors: Option[];
  wbs: Option[];
  activities: ActivityOption[];
  quantities: QuantityView[];
  disciplineProgress: Array<{ key: string; label: string; plannedManhours: number; earnedManhours: number; percent: number | null; items: number; productivityFactor: number | null }>;
  trend: TrendPoint[];
  workfront: WorkfrontRow[];
  manpower: {
    entries: ManpowerEntry[];
    histogram: ManpowerPoint[];
    latestDate: IsoDate | null;
    byDiscipline: ManpowerGroupTotals[];
    byContractor: ManpowerGroupTotals[];
    totals: { planned: number; actual: number; required: number; shortage: number; overtimeHours: number } | null;
  };
  constraints: ConstraintView[];
  recovery: RecoveryView[];
  materials: MaterialSummary;
  thresholds: { critical: number; near: number };
}

const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function header(tx: Queryable, projectId: string) {
  const r = (
    await tx.query<Record<string, unknown>>(
      `select p.id, p.code, p.name, p.current_data_date::text, app.can_edit_schedule(p.id) as can_edit, app.can_manage_controls(p.id) as can_manage,
              app.can_approve_recovery(p.id) as can_approve
       from public.projects p where p.id = $1`,
      [projectId],
    )
  ).rows[0];
  if (!r) throw new ProjectNotFoundError("Project not found or you are not a member of it.");
  return { id: String(r.id), code: String(r.code), name: String(r.name), dataDate: s(r.current_data_date), canEdit: r.can_edit === true, canManage: r.can_manage === true, canApproveRecovery: r.can_approve === true };
}

export async function getConstructionData(db: Database, user: AppUser, projectId: string, options: { lookaheadWeeks?: number; schedule?: ScheduleAnalysis } = {}): Promise<ConstructionData> {
  return withUserTransaction(db, user, async (tx) => {
    const project = await header(tx, projectId);
    // A caller that already analysed the schedule (same user, same request) passes it in.
    const schedule = options.schedule ?? analyseSchedule(await loadSchedule(tx, projectId));
    const [disc, areas, contractors, wbs, acts, cals, quantities, progress, checks, manpower, constraints, impacted, recovery, materialRows, movementRows] = await Promise.all([
      tx.query<Option>("select id, code, name from public.disciplines where project_id = $1 order by sort_order, code", [projectId]),
      tx.query<Option>("select id, code, name from public.areas where project_id = $1 order by sort_order, code", [projectId]),
      tx.query<Option>("select id, code, name from public.subcontractors where project_id = $1 order by code", [projectId]),
      tx.query<Option>("select id, code, name from public.wbs where project_id = $1 order by path", [projectId]),
      tx.query<Record<string, unknown>>(
        `select a.id, a.activity_id, a.activity_name, w.code as wbs_code, a.discipline_id, a.area_id, a.activity_status, a.calendar_id,
                coalesce(a.actual_start, a.current_start, a.baseline_start)::text as start_date, coalesce(a.actual_finish, a.current_finish, a.baseline_finish)::text as finish_date,
                a.baseline_start::text, a.baseline_finish::text
         from public.activities a join public.wbs w on w.id = a.wbs_id where a.project_id = $1 order by a.activity_id`,
        [projectId],
      ),
      tx.query<{ id: string; work_week: number[] }>("select id, work_week from public.project_calendars where project_id = $1", [projectId]),
      tx.query<Record<string, unknown>>(
        "select id, activity_id, code, description, uom::text, planned_quantity::float8, norm_manhours_per_unit::float8 from public.construction_quantities where project_id = $1 order by code",
        [projectId],
      ),
      tx.query<Record<string, unknown>>("select id, quantity_id, report_date::text, quantity::float8, manhours::float8, remarks from public.quantity_progress where project_id = $1 order by report_date", [projectId]),
      tx.query<Record<string, unknown>>(
        "select activity_id, condition::text, status::text, required_date::text, ready_date::text, responsible, remarks from public.workfront_checks where project_id = $1",
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        `select id, report_date::text, discipline_id, area_id, subcontractor_id, planned_headcount, actual_headcount, forecast_headcount, required_headcount,
                overtime_hours::float8, remarks
         from public.manpower_updates where project_id = $1 order by report_date`,
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        `select id, code, title, description, category::text, status::text, priority::text, discipline_id, area_id, owner, raised_date::text, required_date::text,
                target_clearance_date::text, closed_date::text, resolution
         from public.constraints where project_id = $1 order by code`,
        [projectId],
      ),
      tx.query<{ constraint_id: string; activity_id: string }>("select constraint_id, activity_id from public.constraint_activities where project_id = $1", [projectId]),
      tx.query<Record<string, unknown>>(
        `select id, code, activity_id, wbs_id, action, original_finish::text, revised_finish::text, required_manpower, required_equipment, target_productivity::float8,
                productivity_uom::text, responsible, status::text, due_date::text, approved_by_name, approved_at, remarks
         from public.recovery_actions where project_id = $1 order by code`,
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        `select id, activity_id, code, description, category::text, uom, required_quantity::float8, need_date::text, supplier, po_number, po_date::text, eta::text, remarks
         from public.material_items where project_id = $1 order by code`,
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        `select id, material_id, kind::text, transaction_date::text, quantity::float8, reference, remarks, reverses_id, created_at
         from public.material_transactions where project_id = $1 order by transaction_date, created_at`,
        [projectId],
      ),
    ]);

    const dataDate = project.dataDate;
    const rowByCode = new Map(schedule.rows.map((r) => [r.activityId, r]));
    const workWeekById = new Map(cals.rows.map((c) => [c.id, (c.work_week ?? []).map(Number)]));
    const disciplineName = new Map(disc.rows.map((d) => [d.id, d.name]));
    const areaCode = new Map(areas.rows.map((a) => [a.id, a.code]));
    const activities: ActivityOption[] = acts.rows.map((a) => {
      const r = rowByCode.get(String(a.activity_id));
      return {
        id: String(a.id),
        activityId: String(a.activity_id),
        name: String(a.activity_name),
        wbsCode: String(a.wbs_code),
        disciplineId: s(a.discipline_id),
        areaId: s(a.area_id),
        status: a.activity_status as ActivityStatus,
        start: r?.website?.remainingStart ?? r?.website?.earlyStart ?? s(a.start_date),
        finish: r?.website?.earlyFinish ?? s(a.finish_date),
        totalFloat: r?.website?.totalFloat ?? r?.p6.totalFloat ?? null,
        critical: r?.website?.critical ?? r?.p6.critical ?? false,
      };
    });
    const activityById = new Map(activities.map((a) => [a.id, a]));
    const actRow = new Map(acts.rows.map((a) => [String(a.id), a]));

    // Quantities and productivity
    const recordsBy = new Map<string, QuantityView["records"]>();
    for (const p of progress.rows) {
      const list = recordsBy.get(String(p.quantity_id)) ?? [];
      list.push({ id: String(p.id), date: String(p.report_date), quantity: Number(p.quantity), manhours: n(p.manhours), remarks: s(p.remarks) });
      recordsBy.set(String(p.quantity_id), list);
    }
    const quantityViews: QuantityView[] = quantities.rows.map((q) => {
      const activity = activityById.get(String(q.activity_id))!;
      const raw = actRow.get(activity.id)!;
      const records = recordsBy.get(String(q.id)) ?? [];
      const workWeek: number[] = (raw.calendar_id ? workWeekById.get(String(raw.calendar_id)) : undefined) ?? [1, 2, 3, 4, 5, 6];
      const metrics = quantityMetrics(
        { plannedQuantity: Number(q.planned_quantity), normManhoursPerUnit: n(q.norm_manhours_per_unit), plannedStart: s(raw.baseline_start), plannedFinish: s(raw.baseline_finish), workWeek },
        records,
        dataDate ?? "9999-12-31",
      );
      return {
        id: String(q.id),
        code: String(q.code),
        description: String(q.description),
        uom: q.uom as QuantityUom,
        plannedQuantity: Number(q.planned_quantity),
        normManhoursPerUnit: n(q.norm_manhours_per_unit),
        activity,
        disciplineName: activity.disciplineId ? (disciplineName.get(activity.disciplineId) ?? "—") : "No discipline",
        metrics,
        records,
      };
    });
    const progressByDiscipline = new Map<string, { label: string; planned: number; earned: number; actual: number; items: number }>();
    for (const q of quantityViews) {
      if (!q.normManhoursPerUnit) continue;
      const key = q.activity.disciplineId ?? "NONE";
      const t = progressByDiscipline.get(key) ?? { label: q.disciplineName, planned: 0, earned: 0, actual: 0, items: 0 };
      t.planned += q.plannedQuantity * q.normManhoursPerUnit;
      t.earned += q.metrics.cumulativeQuantity * q.normManhoursPerUnit;
      t.actual += q.metrics.actualManhours ?? 0;
      t.items++;
      progressByDiscipline.set(key, t);
    }
    const disciplineProgress = CONSTRUCTION_DISCIPLINES.flatMap((cd) => {
      const d = disc.rows.find((x) => x.code === cd.code);
      if (!d) return [];
      const t = progressByDiscipline.get(d.id);
      return [{ key: d.id, label: d.name, plannedManhours: t?.planned ?? 0, earnedManhours: t?.earned ?? 0, percent: t && t.planned > 0 ? Math.min(100, (t.earned / t.planned) * 100) : null, items: t?.items ?? 0, productivityFactor: t && t.actual > 0 ? t.earned / t.actual : null }];
    });
    const trend = productivityTrend(
      quantityViews.flatMap((q) => q.records.filter((r) => !dataDate || compareDates(r.date, dataDate) <= 0).map((r) => ({ date: r.date, quantity: r.quantity, manhours: r.manhours, norm: q.normManhoursPerUnit }))),
    );

    // Materials (MTO items and movements)
    const movementsBy = new Map<string, MaterialMovementView[]>();
    const reversedIds = new Set(movementRows.rows.filter((m) => m.reverses_id).map((m) => String(m.reverses_id)));
    for (const m of movementRows.rows) {
      const list = movementsBy.get(String(m.material_id)) ?? [];
      list.push({
        id: String(m.id),
        kind: m.kind as MaterialTransactionKind,
        date: String(m.transaction_date),
        quantity: Number(m.quantity),
        reference: s(m.reference),
        remarks: s(m.remarks),
        reversesId: s(m.reverses_id),
        reversed: reversedIds.has(String(m.id)),
        enteredAt: new Date(m.created_at as string).toISOString(),
      });
      movementsBy.set(String(m.material_id), list);
    }
    const materialDate = dataDate ?? "9999-12-31";
    const materialItems: MaterialView[] = materialRows.rows.map((m) => {
      const activity = activityById.get(String(m.activity_id))!;
      const movements = movementsBy.get(String(m.id)) ?? [];
      const needDateEntered = s(m.need_date);
      // Default need date = start of the activity: the actual start once started (the CPM start of
      // an activity in progress is the start of its remaining work), otherwise the CPM start.
      const needDate = needDateEntered ?? (activity.status === "NOT_STARTED" ? activity.start : (s(actRow.get(activity.id)?.start_date) ?? activity.start));
      const domainMoves: MaterialMovement[] = movements.map((x) => ({ id: x.id, kind: x.kind, date: x.date, quantity: x.quantity, reversesId: x.reversesId }));
      return {
        id: String(m.id),
        code: String(m.code),
        description: String(m.description),
        category: m.category as MaterialCategory,
        uom: m.uom as MaterialUom,
        requiredQuantity: Number(m.required_quantity),
        needDate,
        needDateEntered,
        supplier: s(m.supplier),
        poNumber: s(m.po_number),
        poDate: s(m.po_date),
        eta: s(m.eta),
        remarks: s(m.remarks),
        activity,
        disciplineName: activity.disciplineId ? (disciplineName.get(activity.disciplineId) ?? "—") : "No discipline",
        areaCode: activity.areaId ? (areaCode.get(activity.areaId) ?? "—") : "—",
        metrics: materialMetrics({ requiredQuantity: Number(m.required_quantity), needDate, eta: s(m.eta), movements: domainMoves }, materialDate),
        movements,
      };
    });
    const materialStatusesBy = new Map<string, MaterialStatus[]>();
    for (const m of materialItems) materialStatusesBy.set(m.activity.id, [...(materialStatusesBy.get(m.activity.id) ?? []), m.metrics.status]);
    const statusCounts: Record<MaterialStatus, number> = { READY: 0, LATE: 0, NO_NEED_DATE: 0, AT_RISK: 0, PARTIAL: 0, ON_ORDER: 0 };
    for (const m of materialItems) statusCounts[m.metrics.status]++;
    const materialByDiscipline = new Map<string, MaterialSummary["byDiscipline"][number]>();
    for (const m of materialItems) {
      const key = m.activity.disciplineId ?? "NONE";
      const t = materialByDiscipline.get(key) ?? { key, label: m.disciplineName, items: 0, ready: 0, late: 0, atRisk: 0 };
      t.items++;
      if (m.metrics.status === "READY") t.ready++;
      if (m.metrics.status === "LATE") t.late++;
      if (m.metrics.status === "AT_RISK") t.atRisk++;
      materialByDiscipline.set(key, t);
    }
    const curveDates = materialItems.flatMap((m) => [m.needDate, m.eta, ...m.movements.map((x) => x.date)]).filter((d): d is IsoDate => Boolean(d)).sort(compareDates);
    const materialCurve =
      dataDate && curveDates.length
        ? readinessCurve(
            materialItems.map((m) => ({ requiredQuantity: m.requiredQuantity, needDate: m.needDate, eta: m.eta, movements: m.movements.map((x) => ({ id: x.id, kind: x.kind, date: x.date, quantity: x.quantity, reversesId: x.reversesId })), metrics: m.metrics })),
            dataDate,
            curveDates[0]!,
            curveDates.at(-1)!,
          )
        : [];

    // Workfront (unfinished activities with checks, or construction activities starting in the look-ahead)
    const checksBy = new Map<string, WorkfrontRow["checks"]>();
    for (const c of checks.rows) {
      const m = checksBy.get(String(c.activity_id)) ?? {};
      m[c.condition as WorkfrontCondition] = { status: c.status as ReadinessStatus, requiredDate: s(c.required_date), readyDate: s(c.ready_date), responsible: s(c.responsible), remarks: s(c.remarks) };
      checksBy.set(String(c.activity_id), m);
    }
    const constructionDisciplineIds = new Set(disc.rows.filter((d) => CONSTRUCTION_DISCIPLINES.some((c) => c.code === d.code)).map((d) => d.id));
    const lookaheadEnd = dataDate ? addDays(dataDate, (options.lookaheadWeeks ?? 52) * 7) : null;
    const workfront: WorkfrontRow[] = activities
      .filter((a) => a.status !== "COMPLETED" && (checksBy.has(a.id) || materialStatusesBy.has(a.id) || (a.disciplineId && constructionDisciplineIds.has(a.disciplineId))))
      .filter((a) => !lookaheadEnd || !a.start || compareDates(a.start, lookaheadEnd) <= 0)
      .map((a) => {
        const c = checksBy.get(a.id) ?? {};
        return {
          activity: a,
          disciplineName: a.disciplineId ? (disciplineName.get(a.disciplineId) ?? "—") : "No discipline",
          areaCode: a.areaId ? (areaCode.get(a.areaId) ?? "—") : "—",
          checks: c,
          readiness: activityReadiness(Object.entries(c).map(([condition, v]) => ({ condition: condition as WorkfrontCondition, status: v!.status }))),
          weeksToStart: dataDate && a.start ? Math.max(0, Math.ceil((Date.parse(a.start) - Date.parse(dataDate)) / (7 * 86_400_000))) : null,
          material: activityMaterialReadiness(materialStatusesBy.get(a.id) ?? []),
        };
      })
      .sort((x, y) => (x.activity.start ?? "").localeCompare(y.activity.start ?? "") || x.activity.activityId.localeCompare(y.activity.activityId));

    // Manpower
    const entries: ManpowerEntry[] = manpower.rows.map((m) => ({
      id: String(m.id),
      date: String(m.report_date),
      disciplineId: s(m.discipline_id),
      areaId: s(m.area_id),
      contractorId: s(m.subcontractor_id),
      planned: Number(m.planned_headcount ?? 0),
      actual: n(m.actual_headcount),
      forecast: n(m.forecast_headcount),
      required: n(m.required_headcount),
      overtimeHours: n(m.overtime_hours),
      remarks: s(m.remarks),
    }));
    const latestDate = dataDate ? (entries.filter((e) => e.actual !== null && compareDates(e.date, dataDate) <= 0).map((e) => e.date).sort().at(-1) ?? null) : null;
    const latest = latestDate ? entries.filter((e) => e.date === latestDate) : [];
    const contractorName = new Map(contractors.rows.map((c) => [c.id, `${c.code}${c.name !== c.code ? ` – ${c.name}` : ""}`]));
    const histogram = manpowerHistogram(
      entries.map((e) => ({ reportDate: e.date, disciplineId: e.disciplineId, areaId: e.areaId, contractorId: e.contractorId, planned: e.planned, actual: e.actual, forecast: e.forecast })),
      NO_FILTER,
      new Map(),
      "WEEK",
    );

    // Constraints
    const impactedBy = new Map<string, string[]>();
    for (const i of impacted.rows) impactedBy.set(i.constraint_id, [...(impactedBy.get(i.constraint_id) ?? []), i.activity_id]);
    const thresholds = { critical: schedule.settings.criticalThresholdDays, near: schedule.settings.nearCriticalThresholdDays };
    const constraintViews: ConstraintView[] = constraints.rows.map((c) => {
      const imp = (impactedBy.get(String(c.id)) ?? []).map((id) => activityById.get(id)).filter((a): a is ActivityOption => Boolean(a));
      const crit = constraintScheduleCriticality(imp.filter((a) => a.status !== "COMPLETED").map((a) => a.totalFloat), thresholds.critical, thresholds.near);
      const status = c.status as ConstraintView["status"];
      return {
        id: String(c.id),
        code: String(c.code),
        title: String(c.title),
        description: s(c.description),
        category: String(c.category),
        status,
        priority: c.priority as ConstraintView["priority"],
        disciplineId: s(c.discipline_id),
        areaId: s(c.area_id),
        responsible: s(c.owner),
        identifiedDate: String(c.raised_date),
        requiredDate: String(c.required_date),
        targetClearanceDate: s(c.target_clearance_date),
        actualClearanceDate: s(c.closed_date),
        resolution: s(c.resolution),
        impacted: imp,
        scheduleCriticality: crit.criticality,
        minFloat: crit.minFloat,
        timing: constraintTiming(
          { status, identifiedDate: String(c.raised_date), requiredDate: String(c.required_date), targetClearanceDate: s(c.target_clearance_date), actualClearanceDate: s(c.closed_date) },
          dataDate ?? String(c.raised_date),
        ),
      };
    });

    // Recovery plan
    const wbsById = new Map(wbs.rows.map((w) => [w.id, w]));
    const recoveryViews: RecoveryView[] = recovery.rows.map((r) => {
      const activity = r.activity_id ? (activityById.get(String(r.activity_id)) ?? null) : null;
      const status = r.status as RecoveryStatus;
      const currentForecastFinish = activity?.finish ?? null;
      return {
        id: String(r.id),
        code: String(r.code),
        activity,
        wbs: r.wbs_id ? (wbsById.get(String(r.wbs_id)) ?? null) : null,
        action: String(r.action),
        originalFinish: String(r.original_finish),
        revisedFinish: String(r.revised_finish),
        requiredManpower: n(r.required_manpower),
        requiredEquipment: s(r.required_equipment),
        targetProductivity: n(r.target_productivity),
        productivityUom: (r.productivity_uom as QuantityUom | null) ?? null,
        responsible: String(r.responsible),
        status,
        dueDate: s(r.due_date),
        approvedByName: s(r.approved_by_name),
        approvedAt: r.approved_at ? new Date(r.approved_at as string).toISOString() : null,
        remarks: s(r.remarks),
        currentForecastFinish,
        tracking: trackRecovery({ status, originalFinish: String(r.original_finish), revisedFinish: String(r.revised_finish), dueDate: s(r.due_date), currentForecastFinish }, dataDate ?? String(r.original_finish)),
      };
    });

    return {
      project,
      disciplines: disc.rows,
      missingStandardDisciplines: CONSTRUCTION_DISCIPLINES.filter((c) => !disc.rows.some((d) => d.code === c.code)).map((c) => c.name),
      areas: areas.rows,
      contractors: contractors.rows,
      wbs: wbs.rows,
      activities,
      quantities: quantityViews,
      disciplineProgress,
      trend,
      workfront,
      manpower: {
        entries,
        histogram,
        latestDate,
        byDiscipline: totalsByGroup(latest, (e) => ({ key: e.disciplineId ?? "NONE", label: e.disciplineId ? (disciplineName.get(e.disciplineId) ?? "—") : "No discipline" })),
        byContractor: totalsByGroup(latest, (e) => ({ key: e.contractorId ?? "NONE", label: e.contractorId ? (contractorName.get(e.contractorId) ?? "—") : "No contractor" })),
        totals: latest.length
          ? {
              planned: latest.reduce((x, e) => x + e.planned, 0),
              actual: latest.reduce((x, e) => x + (e.actual ?? 0), 0),
              required: latest.reduce((x, e) => x + (e.required ?? e.planned), 0),
              shortage: latest.reduce((x, e) => x + (manpowerShortage(e) ?? 0), 0),
              overtimeHours: latest.reduce((x, e) => x + (e.overtimeHours ?? 0), 0),
            }
          : null,
      },
      constraints: constraintViews,
      recovery: recoveryViews,
      materials: { items: materialItems, statusCounts, byDiscipline: [...materialByDiscipline.values()].sort((a, b) => a.label.localeCompare(b.label)), curve: materialCurve },
      thresholds,
    };
  });
}

export { WORKFRONT_CONDITIONS };
