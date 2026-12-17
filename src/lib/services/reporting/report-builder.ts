/**
 * Builds the daily / weekly / monthly report model from confirmed data:
 *  - progress from the approved weighting configuration (progress engine, via the dashboard query);
 *  - schedule sections from the committed schedule (website CPM), only at the current data date;
 *  - HSE and equipment from CONFIRMED daily site records only;
 *  - quantities, manpower, constraints and risks dated on or before the data date;
 *  - recovery actions: approved / in progress / completed (proposed ones listed as awaiting approval).
 * Nothing is estimated: a section without data says why.
 */
import { withUserTransaction, type AppUser, type Database } from "@/lib/db";
import { compareDates, diffDays, maxDate, addDays } from "@/lib/domain/dates";
import { recordMatches, type DashboardFilter } from "@/lib/domain/dashboard/filters";
import { WORKFRONT_CONDITIONS, manpowerShortage, totalsByGroup } from "@/lib/domain/construction/registers";
import { buildNarrative, type DelayedCriticalActivity } from "@/lib/domain/reporting/narrative";
import { inPeriod, periodProgress, resolvePeriod, type ReportKind } from "@/lib/domain/reporting/periods";
import { equipmentSummary, hseSummary, type HseRecord } from "@/lib/domain/reporting/site-metrics";
import { MATERIAL_STATUS_LABEL } from "@/lib/domain/materials/material-readiness";
import { ACTIVE_RISK_STATUSES, PROBABILITY_PERCENT, RISK_RATING_LABEL, assessmentAt, type RiskReviewInput } from "@/lib/domain/risks/risk-register";
import type { RiskStatus } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { getConstructionData, type ConstraintView } from "../construction/construction-service";
import { getDashboard } from "../dashboard/dashboard-service";
import { getScheduleAnalysis, type AnalysisRow } from "../schedule/schedule-analysis-service";
import {
  REPORT_KIND_LABEL,
  REPORT_SCHEMA_VERSION,
  type ActivityLine,
  type ConstraintLine,
  type ManpowerGroupRow,
  type QuantityPeriodRow,
  type RecoveryLine,
  type ReportModel,
  type Unavailable,
} from "./report-model";

export interface ReportRequest {
  projectId: string;
  kind: ReportKind;
  /** Data date (cut-off) of the report: one of the project's progress data dates. */
  dataDate: IsoDate;
  /** Last day of the reporting period (default: the data date). Never after the data date. */
  periodEnd?: IsoDate | null;
  filter: DashboardFilter;
}

export class ReportRequestError extends Error {}

/** Tolerance on the schedule variance before progress is called ahead / behind (percentage points). */
export const SV_TOLERANCE = 0.5;
const LOOKAHEAD_DAYS = 21;

const unavailable = (reason: string): Unavailable => ({ available: false, reason });
const round = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);

export async function buildReport(db: Database, user: AppUser, req: ReportRequest): Promise<ReportModel> {
  const periodEnd = req.periodEnd ?? req.dataDate;
  if (compareDates(periodEnd, req.dataDate) > 0) {
    throw new ReportRequestError("The reporting period cannot end after the data date: data after the data date is not confirmed.");
  }
  const period = resolvePeriod(req.kind, periodEnd);
  const filter = req.filter;
  const kind = req.kind;

  const dashboard = await getDashboard(db, user, {
    projectId: req.projectId,
    dataDate: req.dataDate,
    filter,
    granularity: kind === "MONTHLY" ? "MONTH" : "WEEK",
    manpowerRange: { from: null, to: null },
  });
  if (dashboard.dataDate !== req.dataDate) throw new ReportRequestError("The data date is not available for this project.");
  // One schedule analysis serves both the construction sections and the schedule sections.
  const analysis = await getScheduleAnalysis(db, user, req.projectId);
  const construction = await getConstructionData(db, user, req.projectId, { schedule: analysis });
  const currentDataDate = dashboard.project.currentDataDate;
  const isCurrent = currentDataDate === req.dataDate;
  const schedule = isCurrent ? analysis : null;

  const extra = await withUserTransaction(db, user, async (tx) => {
    const [project, settings, activities, areas, sites, equipment, risks, reviews, actions] = await Promise.all([
      tx.query<{ client: string | null; location: string | null }>("select client, location from public.projects where id = $1", [req.projectId]),
      tx.query<{ report_logo: string | null }>("select report_logo from public.project_settings where project_id = $1", [req.projectId]),
      tx.query<{ id: string; activity_id: string; discipline_id: string | null; area_id: string | null; contractor_id: string | null }>(
        "select id, activity_id, discipline_id, area_id, responsible_contractor_id as contractor_id from public.activities where project_id = $1",
        [req.projectId],
      ),
      tx.query<{ id: string; code: string; parent_id: string | null }>("select id, code, parent_id from public.areas where project_id = $1", [req.projectId]),
      tx.query<Record<string, unknown>>(
        `select report_date::text, weather, manhours_worked::float8, lti_count, recordable_count, first_aid_count, near_miss_count, hse_observations,
                toolbox_talks, permits_issued, hse_remarks, site_remarks, status::text, confirmed_by_name
         from public.daily_site_records where project_id = $1 and report_date <= $2 order by report_date`,
        [req.projectId, period.end],
      ),
      tx.query<Record<string, unknown>>(
        `select report_date::text, equipment_type, subcontractor_id, planned_count, on_site_count, working_count, breakdown_count, working_hours::float8
         from public.equipment_daily where project_id = $1 and report_date between $2 and $3`,
        [req.projectId, period.start, period.end],
      ),
      tx.query<Record<string, unknown>>(
        `select id, code, title, category, probability, impact, risk_score, status::text, owner, mitigation_plan, target_date::text, identified_date::text,
                closed_date::text, discipline_id, area_id, activity_id
         from public.risks where project_id = $1 order by risk_score desc, code`,
        [req.projectId],
      ),
      tx.query<{ risk_id: string; review_date: string; created_at: string; probability: number; impact: number; status: RiskStatus; days: number | null; cost: number | null }>(
        `select risk_id, review_date::text, created_at::text, probability, impact, status::text as status, schedule_impact_days::float8 as days, cost_impact::float8 as cost
         from public.risk_reviews where project_id = $1 and review_date <= $2`,
        [req.projectId, req.dataDate],
      ),
      tx.query<{ risk_id: string; action: string; owner: string; due_date: string; status: string; completed_date: string | null }>(
        "select risk_id, action, owner, due_date::text, status::text, completed_date::text from public.risk_actions where project_id = $1 order by due_date",
        [req.projectId],
      ),
    ]);
    return {
      project: project.rows[0],
      logo: settings.rows[0]?.report_logo ?? null,
      activities: activities.rows,
      areas: areas.rows,
      sites: sites.rows,
      equipment: equipment.rows,
      risks: risks.rows,
      reviews: reviews.rows,
      actions: actions.rows,
    };
  });

  // Dimension lookups and scope.
  const areaParents = new Map(extra.areas.map((a) => [a.id, a.parent_id]));
  const areaCode = new Map(extra.areas.map((a) => [a.id, a.code]));
  const disciplineName = new Map(dashboard.options.disciplines.map((d) => [d.id, d.name]));
  const contractorCode = new Map(dashboard.options.contractors.map((c) => [c.id, c.code]));
  const dims = new Map(extra.activities.map((a) => [a.activity_id, { disciplineId: a.discipline_id, areaId: a.area_id, contractorId: a.contractor_id }]));
  const dimsByUuid = new Map(extra.activities.map((a) => [a.id, { disciplineId: a.discipline_id, areaId: a.area_id, contractorId: a.contractor_id }]));
  const inScopeCode = (activityId: string) => {
    const d = dims.get(activityId);
    return d ? recordMatches(d, filter, areaParents) : !dashboard.filtered;
  };
  const inScopeUuid = (uuid: string) => {
    const d = dimsByUuid.get(uuid);
    return d ? recordMatches(d, filter, areaParents) : !dashboard.filtered;
  };
  const scopeLabel = dashboard.filtered
    ? [
        filter.disciplineId ? `Discipline: ${disciplineName.get(filter.disciplineId) ?? "?"}` : null,
        filter.areaId ? `Area: ${areaCode.get(filter.areaId) ?? "?"} (incl. sub-areas)` : null,
        filter.contractorId ? `Contractor: ${contractorCode.get(filter.contractorId) ?? "?"}` : null,
      ].filter(Boolean).join(" · ")
    : "All disciplines / areas / contractors";

  const dataBasis: string[] = [];
  const exclusions: string[] = [];
  const dataGaps: string[] = [];

  // ---- Progress -----------------------------------------------------------------------------
  const k = dashboard.kpis;
  const pp = periodProgress(dashboard.sCurve, period);
  const progressAvailable = dashboard.progressMessage === null && k.plannedPct !== null && k.actualPct !== null;
  if (dashboard.weighting) dataBasis.push(`Progress: approved weighting configuration v${dashboard.weighting.version} "${dashboard.weighting.name}", progress records up to the data date ${req.dataDate}.`);
  const progress: ReportModel["progress"] = {
    available: progressAvailable,
    reason: progressAvailable ? null : (dashboard.progressMessage ?? "no progress data for the data date"),
    weighting: dashboard.weighting ? `v${dashboard.weighting.version} ${dashboard.weighting.name}` : null,
    planned: round(k.plannedPct),
    actual: round(k.actualPct),
    variance: round(k.scheduleVariance),
    ppi: round(k.ppi, 3),
    plannedInPeriod: kind === "DAILY" ? null : round(pp.plannedInPeriod),
    actualInPeriod: kind === "DAILY" ? null : round(pp.actualInPeriod),
    periodFrom: pp.startPoint,
    periodTo: pp.endPoint,
    forecastNext: k.forecast,
    activities: { total: k.totalActivities, completed: k.completedActivities, delayed: k.delayedActivities, critical: k.criticalActivities },
  };
  const disciplines = dashboard.disciplines.map((d) => ({ label: d.label, weight: d.weight, planned: round(d.plannedPct), actual: round(d.actualPct), variance: round(d.scheduleVariance), ppi: round(d.ppi, 3), hasActivities: d.hasActivities }));

  // ---- Schedule (current data date only) ------------------------------------------------------
  if (schedule) {
    dataBasis.push(`Schedule: committed schedule at data date ${req.dataDate}; float, critical path and forecast dates from the website CPM (${schedule.equivalence.statement}).`);
  } else {
    dataGaps.push(`Schedule sections (critical activities, look-ahead, critical path, delay analysis) are only produced at the current schedule data date (${currentDataDate ?? "none"}).`);
  }
  const rows: AnalysisRow[] = schedule ? schedule.rows.filter((r) => inScopeCode(r.activityId)) : [];
  const rowById = new Map((schedule?.rows ?? []).map((r) => [r.activityId, r]));
  const lineOf = (r: AnalysisRow): ActivityLine => {
    const d = dims.get(r.activityId);
    return {
      activityId: r.activityId,
      name: r.name,
      discipline: d?.disciplineId ? (disciplineName.get(d.disciplineId) ?? null) : null,
      area: d?.areaId ? (areaCode.get(d.areaId) ?? null) : null,
      status: r.status,
      start: r.actualStart ?? r.website?.earlyStart ?? r.currentStart,
      finish: r.actualFinish ?? r.website?.earlyFinish ?? r.currentFinish,
      totalFloat: r.website?.totalFloat ?? null,
      critical: r.website?.critical ?? false,
    };
  };

  // ---- Constraints at the data date -----------------------------------------------------------
  const constraintInScope = (c: ConstraintView) =>
    !dashboard.filtered ||
    recordMatches({ disciplineId: c.disciplineId, areaId: c.areaId, contractorId: null }, { ...filter, contractorId: null }, areaParents) &&
      (!filter.contractorId || c.impacted.some((a) => dimsByUuid.get(a.id)?.contractorId === filter.contractorId));
  const openAt = (c: ConstraintView) =>
    c.status !== "CANCELLED" && compareDates(c.identifiedDate, req.dataDate) <= 0 && (!c.actualClearanceDate || compareDates(c.actualClearanceDate, req.dataDate) > 0);
  const scopedConstraints = construction.constraints.filter((c) => constraintInScope(c) && compareDates(c.identifiedDate, req.dataDate) <= 0);
  const constraintLine = (c: ConstraintView): ConstraintLine => ({
    code: c.code,
    title: c.title,
    category: c.category,
    discipline: c.disciplineId ? (disciplineName.get(c.disciplineId) ?? null) : null,
    area: c.areaId ? (areaCode.get(c.areaId) ?? null) : null,
    responsible: c.responsible,
    identifiedDate: c.identifiedDate,
    requiredDate: c.requiredDate,
    targetClearanceDate: c.targetClearanceDate,
    actualClearanceDate: c.actualClearanceDate && compareDates(c.actualClearanceDate, req.dataDate) <= 0 ? c.actualClearanceDate : null,
    status: openAt(c) ? (c.status === "CLOSED" ? "OPEN" : c.status) : c.status,
    criticality: c.priority,
    scheduleCriticality: c.scheduleCriticality,
    impacted: c.impacted.map((a) => a.activityId),
    overdue: openAt(c) && compareDates(c.requiredDate, req.dataDate) < 0,
  });
  const openConstraints = scopedConstraints.filter(openAt).map(constraintLine).sort((a, b) => compareDates(a.requiredDate, b.requiredDate));
  const constraints: ReportModel["constraints"] = {
    open: openConstraints.length,
    overdue: openConstraints.filter((c) => c.overdue).length,
    onCritical: openConstraints.filter((c) => c.scheduleCriticality === "CRITICAL").length,
    raisedInPeriod: scopedConstraints.filter((c) => inPeriod(c.identifiedDate, period)).length,
    closedInPeriod: scopedConstraints.filter((c) => inPeriod(c.actualClearanceDate, period)).length,
    openList: openConstraints,
    closedInPeriodList: scopedConstraints.filter((c) => inPeriod(c.actualClearanceDate, period)).map(constraintLine),
  };
  dataBasis.push("Constraints and risks: register status at the data date (identified on or before it; cleared after it = still open). Risk assessment = latest dated review on or before the data date; mitigation actions overdue = due before the data date and not completed by it.");

  // ---- Workfront (current register only) ------------------------------------------------------
  const workfrontRows = construction.workfront.filter((w) => inScopeUuid(w.activity.id));
  const conditionLabel = new Map(WORKFRONT_CONDITIONS.map((c) => [c.key, c.label]));
  const notReadyOf = (w: (typeof workfrontRows)[number]) => w.readiness.blocking.filter((c) => w.checks[c]?.status === "NOT_READY");
  const workfrontIssues: ReportModel["workfrontIssues"] = isCurrent
    ? {
        available: true,
        activities: workfrontRows.length,
        notReady: workfrontRows.filter((w) => w.readiness.status !== "READY").length,
        items: workfrontRows
          .filter((w) => w.readiness.status !== "READY")
          .map((w) => ({
            activityId: w.activity.activityId,
            name: w.activity.name,
            discipline: w.disciplineName,
            area: w.areaCode,
            start: w.activity.start,
            status: w.activity.status,
            notReady: notReadyOf(w).map((c) => conditionLabel.get(c) ?? c),
            notAssessed: w.readiness.blocking.filter((c) => !w.checks[c]).map((c) => conditionLabel.get(c) ?? c),
          }))
          .sort((a, b) => compareDates(a.start ?? "9999-12-31", b.start ?? "9999-12-31")),
      }
    : unavailable("The workfront register keeps the current status only; it is reported at the current data date.");
  const readinessByActivity = new Map(workfrontRows.map((w) => [w.activity.activityId, w]));

  // ---- Manpower -------------------------------------------------------------------------------
  const manpowerEntries = construction.manpower.entries.filter(
    (e) => recordMatches({ disciplineId: e.disciplineId, areaId: e.areaId, contractorId: e.contractorId }, filter, areaParents) && compareDates(e.date, req.dataDate) <= 0 && e.actual !== null,
  );
  const latestManpowerDate = manpowerEntries.length ? maxDate(manpowerEntries.filter((e) => compareDates(e.date, period.end) <= 0).map((e) => e.date).concat(manpowerEntries[0]!.date)) : null;
  const atLatest = manpowerEntries.filter((e) => e.date === latestManpowerDate);
  const toRow = (g: { label: string; planned: number; actual: number; required: number; shortage: number; overtimeHours: number }): ManpowerGroupRow => ({ label: g.label, planned: g.planned, actual: g.actual, required: g.required, shortage: g.shortage, overtimeHours: g.overtimeHours });
  const manpowerTotals = atLatest.length ? toRow(totalsByGroup(atLatest, () => ({ key: "all", label: "Total" }))[0]!) : null;
  const manpower: ReportModel["manpower"] = {
    date: latestManpowerDate,
    totals: manpowerTotals,
    byDiscipline: totalsByGroup(atLatest, (e) => ({ key: e.disciplineId ?? "-", label: e.disciplineId ? (disciplineName.get(e.disciplineId) ?? "?") : "No discipline" })).map(toRow),
    byContractor: totalsByGroup(atLatest, (e) => ({ key: e.contractorId ?? "-", label: e.contractorId ? (contractorCode.get(e.contractorId) ?? "?") : "No contractor" })).map(toRow),
    histogram: dashboard.manpower.points,
  };
  dataBasis.push("Manpower and installed quantities: records dated on or before the data date.");

  // ---- Productivity ---------------------------------------------------------------------------
  const quantities = construction.quantities.filter((q) => inScopeUuid(q.activity.id));
  const quantityRows: QuantityPeriodRow[] = [];
  const byDisc = new Map<string, { earned: number; actual: number }>();
  let earnedTotal = 0;
  let actualTotal = 0;
  for (const q of quantities) {
    const recs = q.records.filter((r) => inPeriod(r.date, period));
    if (recs.length === 0) continue;
    const qty = recs.reduce((s, r) => s + r.quantity, 0);
    const withMh = recs.filter((r) => r.manhours !== null && r.manhours > 0);
    const mh = withMh.reduce((s, r) => s + (r.manhours ?? 0), 0);
    const earned = q.normManhoursPerUnit ? withMh.reduce((s, r) => s + r.quantity, 0) * q.normManhoursPerUnit : null;
    if (earned !== null && mh > 0) {
      earnedTotal += earned;
      actualTotal += mh;
      const d = byDisc.get(q.disciplineName) ?? { earned: 0, actual: 0 };
      d.earned += earned;
      d.actual += mh;
      byDisc.set(q.disciplineName, d);
    }
    const cumulative = q.records.filter((r) => compareDates(r.date, period.end) <= 0).reduce((s, r) => s + r.quantity, 0);
    quantityRows.push({
      code: q.code,
      description: q.description,
      activityId: q.activity.activityId,
      discipline: q.disciplineName,
      uom: q.uom,
      quantity: round(qty, 1)!,
      manhours: withMh.length ? round(mh, 1) : null,
      productivityFactor: earned !== null && mh > 0 ? round(earned / mh, 3) : null,
      cumulative: round(cumulative, 1)!,
      planned: q.plannedQuantity,
      percent: round(Math.min(100, (cumulative / q.plannedQuantity) * 100), 1)!,
    });
  }
  const trendFrom = kind === "MONTHLY" ? addDays(period.end, -365) : addDays(period.end, -84);
  const productivity: ReportModel["productivity"] = {
    earnedManhours: round(earnedTotal, 1)!,
    actualManhours: round(actualTotal, 1)!,
    factor: actualTotal > 0 ? round(earnedTotal / actualTotal, 3) : null,
    byDiscipline: [...byDisc.entries()].map(([label, v]) => ({ label, earnedManhours: round(v.earned, 1)!, actualManhours: round(v.actual, 1)!, factor: v.actual > 0 ? round(v.earned / v.actual, 3) : null })),
    trend: dashboard.filtered
      ? []
      : construction.trend.filter((t) => compareDates(t.date, trendFrom) > 0 && compareDates(t.date, period.end) <= 0).map((t) => ({ date: t.date, factor: round(t.productivityFactor, 3), earnedManhours: round(t.earnedManhours, 1)!, actualManhours: round(t.actualManhours, 1)! })),
    quantities: quantityRows.sort((a, b) => a.discipline.localeCompare(b.discipline) || a.code.localeCompare(b.code)),
  };

  // ---- Daily site records (confirmed only) ------------------------------------------------------
  const siteInPeriod = extra.sites.filter((s) => inPeriod(String(s.report_date), period));
  const unconfirmed = siteInPeriod.filter((s) => s.status !== "CONFIRMED").map((s) => String(s.report_date));
  if (unconfirmed.length) exclusions.push(`Daily site records not confirmed (HSE, weather and equipment excluded): ${unconfirmed.join(", ")}.`);
  const confirmedSites = extra.sites.filter((s) => s.status === "CONFIRMED");
  const confirmedDates = new Set(confirmedSites.map((s) => String(s.report_date)));
  dataBasis.push("HSE, weather and equipment: CONFIRMED daily site records only.");
  const hseRecords: HseRecord[] = confirmedSites.map((s) => ({
    date: String(s.report_date),
    manhours: Number(s.manhours_worked ?? 0),
    lti: Number(s.lti_count ?? 0),
    recordable: Number(s.recordable_count ?? 0),
    firstAid: Number(s.first_aid_count ?? 0),
    nearMiss: Number(s.near_miss_count ?? 0),
    observations: Number(s.hse_observations ?? 0),
    toolboxTalks: Number(s.toolbox_talks ?? 0),
    permits: Number(s.permits_issued ?? 0),
  }));
  const confirmedInPeriod = confirmedSites.filter((s) => inPeriod(String(s.report_date), period));
  const hse: ReportModel["hse"] = dashboard.filtered
    ? unavailable("HSE statistics are recorded for the whole site; they are not split by discipline / area / contractor.")
    : confirmedInPeriod.length === 0
      ? unavailable("No confirmed daily site record in the period.")
      : {
          available: true,
          summary: hseSummary(hseRecords, period),
          days: confirmedInPeriod.map((s) => ({ date: String(s.report_date), weather: (s.weather as string | null) ?? null, manhours: Number(s.manhours_worked ?? 0), hseRemarks: (s.hse_remarks as string | null) ?? null, siteRemarks: (s.site_remarks as string | null) ?? null, confirmedBy: (s.confirmed_by_name as string | null) ?? null })),
        };
  const equipmentLines = extra.equipment
    .filter((e) => confirmedDates.has(String(e.report_date)))
    .filter((e) => !filter.contractorId || e.subcontractor_id === filter.contractorId)
    .map((e) => ({ type: String(e.equipment_type), planned: Number(e.planned_count), onSite: Number(e.on_site_count), working: Number(e.working_count), breakdown: Number(e.breakdown_count), hours: e.working_hours === null ? null : Number(e.working_hours) }));
  const equipmentDays = new Set(extra.equipment.filter((e) => confirmedDates.has(String(e.report_date))).map((e) => String(e.report_date)));
  const eq = equipmentSummary(equipmentLines);
  const equipment: ReportModel["equipment"] =
    filter.disciplineId || filter.areaId
      ? unavailable("Equipment is recorded per contractor, not per discipline / area.")
      : equipmentLines.length === 0
        ? unavailable("No equipment on confirmed daily site records in the period.")
        : { available: true, confirmedDays: equipmentDays.size, rows: eq.rows, total: eq.total };

  // ---- Recovery ---------------------------------------------------------------------------------
  const recoveryInScope = construction.recovery.filter((r) => (r.activity ? inScopeUuid(r.activity.id) : !dashboard.filtered));
  const recoveryLine = (r: (typeof recoveryInScope)[number]): RecoveryLine => ({
    code: r.code,
    target: r.activity ? `${r.activity.activityId} ${r.activity.name}` : r.wbs ? `${r.wbs.code} (WBS)` : "—",
    action: r.action,
    originalFinish: r.originalFinish,
    revisedFinish: r.revisedFinish,
    forecastFinish: r.currentForecastFinish,
    gapDays: r.tracking.gapToRevisedDays,
    requiredManpower: r.requiredManpower,
    requiredEquipment: r.requiredEquipment,
    responsible: r.responsible,
    status: r.status,
    onTrack: r.tracking.onTrack,
  });
  const recoveryReported = recoveryInScope.filter((r) => r.status === "APPROVED" || r.status === "IN_PROGRESS" || r.status === "COMPLETED");
  const recovery: ReportModel["recovery"] = isCurrent
    ? { available: true, items: recoveryReported.map(recoveryLine), awaitingApproval: recoveryInScope.filter((r) => r.status === "PROPOSED").map(recoveryLine) }
    : unavailable("Recovery actions are tracked against the current schedule; they are reported at the current data date.");
  dataBasis.push("Recovery actions: approved, in progress and completed actions only; proposed actions are listed as awaiting approval.");
  const activeRecoveryActivities = new Set(recoveryInScope.filter((r) => r.status === "APPROVED" || r.status === "IN_PROGRESS").flatMap((r) => (r.activity ? [r.activity.activityId] : [])));
  const recoveryByActivity = new Map<string, string[]>();
  for (const r of recoveryReported) if (r.activity) recoveryByActivity.set(r.activity.activityId, [...(recoveryByActivity.get(r.activity.activityId) ?? []), `${r.code} (${r.status})`]);

  // ---- Recorded factors (evidence) per activity -------------------------------------------------
  const uuidByCode = new Map(extra.activities.map((a) => [a.activity_id, a.id]));
  const recordedFactors = (activityId: string): string[] => {
    const out: string[] = [];
    const uuid = uuidByCode.get(activityId);
    for (const c of construction.constraints.filter(openAt)) {
      if (c.impacted.some((a) => a.activityId === activityId)) out.push(`open constraint ${c.code} – ${c.title} (${c.category.replace("_", " ").toLowerCase()})`);
    }
    const w = readinessByActivity.get(activityId);
    if (w) {
      const nr = notReadyOf(w).map((c) => conditionLabel.get(c) ?? c);
      if (nr.length) out.push(`workfront not ready: ${nr.join(", ")}`);
    }
    for (const q of construction.quantities.filter((q) => q.activity.activityId === activityId)) {
      const pf = q.metrics.productivityFactor;
      if (pf !== null && pf < 0.9) out.push(`productivity below norm on ${q.code} (PF ${pf.toFixed(2)})`);
    }
    const d = uuid ? dimsByUuid.get(uuid) : undefined;
    if (d?.disciplineId && latestManpowerDate) {
      const short = atLatest.filter((e) => e.disciplineId === d.disciplineId && e.areaId === d.areaId).reduce((s, e) => s + (manpowerShortage(e) ?? 0), 0);
      if (short > 0) out.push(`manpower shortage of ${short} persons in ${disciplineName.get(d.disciplineId) ?? "the discipline"}${d.areaId ? ` / ${areaCode.get(d.areaId) ?? ""}` : ""} on ${latestManpowerDate}`);
    }
    return out;
  };

  // ---- Critical, look-ahead, delays, baseline, CPA ---------------------------------------------
  const critical: ReportModel["critical"] = schedule
    ? {
        available: true,
        items: rows
          .filter((r) => r.status !== "COMPLETED" && (r.website?.critical || r.p6.critical))
          .map((r) => ({ ...lineOf(r), baselineFinish: r.baselineFinish, delayDays: r.delayDays, onLongestPath: r.website?.onLongestPath ?? false, p6Critical: r.p6.critical }))
          .sort((a, b) => (a.totalFloat ?? 0) - (b.totalFloat ?? 0) || compareDates(a.start ?? "9999-12-31", b.start ?? "9999-12-31")),
      }
    : unavailable("Critical activities are produced at the current schedule data date.");
  const lookaheadTo = addDays(req.dataDate, LOOKAHEAD_DAYS);
  const lookahead: ReportModel["lookahead"] = schedule
    ? {
        available: true,
        from: req.dataDate,
        to: lookaheadTo,
        items: rows
          .filter((r) => r.status !== "COMPLETED" && r.type !== "WBS_SUMMARY")
          .map(lineOf)
          .filter((l) => l.status === "IN_PROGRESS" || (l.start && compareDates(l.start, lookaheadTo) <= 0))
          .map((l) => {
            const w = readinessByActivity.get(l.activityId);
            return { ...l, readiness: w ? (w.readiness.status === "READY" ? "Ready" : w.readiness.status === "NOT_ASSESSED" ? "Not assessed" : `Not ready (${notReadyOf(w).map((c) => conditionLabel.get(c)).join(", ") || "not assessed items"})`) : null };
          })
          .sort((a, b) => compareDates(a.start ?? "9999-12-31", b.start ?? "9999-12-31")),
      }
    : unavailable("The look-ahead is produced at the current schedule data date.");
  const delays: ReportModel["delays"] = schedule?.delays
    ? {
        available: true,
        items: schedule.delays.delayed
          .filter((d) => inScopeCode(d.activityId))
          .map((d) => {
            const r = rowById.get(d.activityId);
            const dm = dims.get(d.activityId);
            return {
              activityId: d.activityId,
              name: d.name,
              discipline: dm?.disciplineId ? (disciplineName.get(dm.disciplineId) ?? null) : null,
              baselineFinish: d.baselineFinish,
              forecastFinish: d.forecastFinish,
              delayDays: d.delayDays,
              totalFloat: d.totalFloat,
              critical: r?.website?.critical ?? false,
              recoveryActions: recoveryByActivity.get(d.activityId) ?? [],
              recordedFactors: recordedFactors(d.activityId),
            };
          })
          .sort((a, b) => b.delayDays - a.delayDays),
      }
    : unavailable(schedule ? (schedule.cpmMessage ?? "Delay analysis not available.") : "Delay analysis is produced at the current schedule data date.");
  const variance = schedule ? schedule.variance.filter((v) => inScopeCode(v.activityId) && !v.isMilestone) : [];
  const baselineFinish = variance.some((v) => v.baselineFinish) ? maxDate(variance.flatMap((v) => (v.baselineFinish ? [v.baselineFinish] : []))) : null;
  const forecastFinish = rows.some((r) => r.website?.earlyFinish ?? r.currentFinish) ? maxDate(rows.flatMap((r) => { const f = r.actualFinish ?? r.website?.earlyFinish ?? r.currentFinish; return f ? [f] : []; })) : null;
  const baseline: ReportModel["baseline"] = schedule
    ? {
        available: true,
        baselineFinish,
        forecastFinish,
        finishVarianceDays: baselineFinish && forecastFinish ? diffDays(baselineFinish, forecastFinish) : null,
        slipped: variance.filter((v) => (v.finishVariance ?? 0) > 0).length,
        improved: variance.filter((v) => (v.finishVariance ?? 0) < 0).length,
        unchanged: variance.filter((v) => v.finishVariance === 0).length,
        topSlipping: variance
          .filter((v) => v.status !== "COMPLETED" && (v.finishVariance ?? 0) > 0)
          .sort((a, b) => (b.finishVariance ?? 0) - (a.finishVariance ?? 0))
          .slice(0, 15)
          .map((v) => ({ activityId: v.activityId, name: v.name, baselineFinish: v.baselineFinish, currentFinish: v.currentFinish, finishVariance: v.finishVariance, status: v.status })),
      }
    : unavailable("Baseline vs current is produced at the current schedule data date.");
  const criticalPath: ReportModel["criticalPath"] = schedule
    ? {
        available: true,
        projectEarlyFinish: schedule.projectEarlyFinish,
        projectLateFinish: schedule.projectLateFinish,
        baselineFinish,
        critical: schedule.summary.websiteCritical,
        nearCritical: schedule.summary.nearCritical,
        negativeFloat: schedule.summary.negativeFloat,
        p6Critical: schedule.summary.p6Critical,
        flagDifferences: schedule.summary.criticalFlagDifferences,
        drivers: (schedule.delays?.drivers ?? []).slice(0, 25),
        equivalence: schedule.equivalence.statement,
        unsupported: schedule.equivalence.unsupported,
      }
    : unavailable("Critical path analysis is produced at the current schedule data date.");

  // ---- Key activities (daily) -------------------------------------------------------------------
  const keyActivities: ReportModel["keyActivities"] = schedule
    ? {
        started: rows.filter((r) => inPeriod(r.actualStart, period)).map(lineOf),
        finished: rows.filter((r) => inPeriod(r.actualFinish, period)).map(lineOf),
        inProgress: rows
          .filter((r) => r.actualStart && compareDates(r.actualStart, period.end) <= 0 && (!r.actualFinish || compareDates(r.actualFinish, period.end) > 0) && r.type !== "WBS_SUMMARY")
          .map(lineOf)
          .sort((a, b) => (a.totalFloat ?? 9999) - (b.totalFloat ?? 9999)),
      }
    : unavailable("Key activities are produced at the current schedule data date.");

  // ---- Milestones, risks, schedule variance -------------------------------------------------------
  const milestones = dashboard.milestones.map((m) => ({ code: m.code, name: m.name, baselineDate: m.baselineDate, forecastDate: m.forecastDate, actualDate: m.actualDate, varianceDays: m.varianceDays, status: m.statusLabel }));
  const riskRows = extra.risks
    .filter((r) => compareDates(String(r.identified_date), req.dataDate) <= 0)
    .filter((r) => !dashboard.filtered || recordMatches({ disciplineId: (r.discipline_id as string | null) ?? null, areaId: (r.area_id as string | null) ?? null, contractorId: null }, { ...filter, contractorId: null }, areaParents));
  // Assessment at the data date = latest dated review on or before it (risk review history);
  // a risk without review falls back to its register values (closed after the data date = still open).
  const reviewsByRisk = new Map<string, RiskReviewInput[]>();
  for (const v of extra.reviews) {
    const list = reviewsByRisk.get(v.risk_id) ?? [];
    list.push({ reviewDate: v.review_date, recordedAt: v.created_at, probability: v.probability, impact: v.impact, status: v.status, scheduleImpactDays: v.days, costImpact: v.cost });
    reviewsByRisk.set(v.risk_id, list);
  }
  const assessed = riskRows.map((r) => {
    const reviews = reviewsByRisk.get(String(r.id)) ?? [];
    const at = assessmentAt(reviews, req.dataDate);
    const atStart = assessmentAt(reviews, addDays(period.start, -1));
    const fallbackStatus: RiskStatus = r.status === "CLOSED" && !(r.closed_date && compareDates(String(r.closed_date), req.dataDate) <= 0) ? "OPEN" : (r.status as RiskStatus);
    const probability = at?.probability ?? Number(r.probability);
    const impact = at?.impact ?? Number(r.impact);
    const score = probability * impact;
    return {
      row: r,
      probability,
      impact,
      score,
      status: at?.status ?? fallbackStatus,
      rating: at?.rating ?? (score >= 20 ? "EXTREME" : score >= 10 ? "HIGH" : score >= 5 ? "MEDIUM" : "LOW"),
      scheduleImpactDays: at ? at.scheduleImpactDays : ((r.schedule_impact_days as number | null) ?? null),
      scoreChange: atStart ? score - atStart.score : null,
    };
  });
  const activeRisks = assessed.filter((a) => (ACTIVE_RISK_STATUSES as readonly string[]).includes(a.status)).sort((a, b) => b.score - a.score || String(a.row.code).localeCompare(String(b.row.code)));
  const activityCode = new Map(extra.activities.map((a) => [a.id, a.activity_id]));
  const riskById = new Map(riskRows.map((r) => [String(r.id), r]));
  const risks: ReportModel["risks"] = {
    open: activeRisks.length,
    highScore: activeRisks.filter((a) => a.score >= 15).length,
    byStatus: ["OPEN", "MITIGATING", "OCCURRED", "CLOSED"].map((s) => ({ status: s, count: assessed.filter((a) => a.status === s).length })),
    top: activeRisks.slice(0, 10).map((a) => ({
      code: String(a.row.code),
      title: String(a.row.title),
      category: (a.row.category as string | null) ?? null,
      probability: a.probability,
      impact: a.impact,
      score: a.score,
      status: a.status,
      owner: (a.row.owner as string | null) ?? null,
      mitigation: (a.row.mitigation_plan as string | null) ?? null,
      targetDate: (a.row.target_date as string | null) ?? null,
      rating: RISK_RATING_LABEL[a.rating as keyof typeof RISK_RATING_LABEL],
      scoreChange: a.scoreChange,
      scheduleImpactDays: a.scheduleImpactDays,
      activityId: a.row.activity_id ? (activityCode.get(String(a.row.activity_id)) ?? null) : null,
    })),
    expectedDelayDays: round(activeRisks.reduce((sum, a) => sum + ((PROBABILITY_PERCENT[a.probability] ?? 0) / 100) * (a.scheduleImpactDays ?? 0), 0)) ?? 0,
    // Overdue at the data date: due before it and not completed / cancelled on or before it.
    overdueActions: extra.actions
      .filter((x) => riskById.has(x.risk_id) && compareDates(x.due_date, req.dataDate) < 0 && !(x.completed_date && compareDates(x.completed_date, req.dataDate) <= 0))
      .map((x) => {
        const r = riskById.get(x.risk_id)!;
        return { riskCode: String(r.code), riskTitle: String(r.title), action: x.action, owner: x.owner, dueDate: x.due_date, daysOverdue: diffDays(x.due_date, req.dataDate), status: x.status };
      })
      .sort((a, b) => b.daysOverdue - a.daysOverdue),
  };

  // Material shortage: current state (need dates come from the current schedule).
  const materialItems = construction.materials.items.filter((m) => inScopeUuid(m.activity.id));
  const materials: ReportModel["materials"] = isCurrent
    ? {
        available: true,
        items: materialItems.length,
        ready: materialItems.filter((m) => m.metrics.status === "READY").length,
        late: materialItems.filter((m) => m.metrics.status === "LATE").length,
        atRisk: materialItems.filter((m) => m.metrics.status === "AT_RISK").length,
        readinessPercent: materialItems.length ? round((materialItems.filter((m) => m.metrics.status === "READY").length / materialItems.length) * 100) : null,
        lookaheadTo,
        shortages: materialItems
          .filter((m) => m.metrics.shortage > 0 && m.needDate !== null && compareDates(m.needDate, lookaheadTo) <= 0)
          .sort((a, b) => compareDates(a.needDate!, b.needDate!) || a.code.localeCompare(b.code))
          .map((m) => ({
            code: m.code,
            description: m.description,
            activityId: m.activity.activityId,
            discipline: m.disciplineName,
            uom: m.uom,
            required: m.requiredQuantity,
            received: m.metrics.received,
            shortage: m.metrics.shortage,
            needDate: m.needDate,
            eta: m.eta,
            status: MATERIAL_STATUS_LABEL[m.metrics.status],
          })),
      }
    : unavailable("Material readiness is produced at the current schedule data date (need dates come from the current schedule).");
  const scheduleVariance: ReportModel["scheduleVariance"] = {
    overall: progress.variance,
    byDiscipline: disciplines.filter((d) => d.hasActivities).map((d) => ({ label: d.label, variance: d.variance, weight: d.weight })),
    trend: dashboard.sCurve.filter((p) => p.actual !== null).map((p) => ({ date: p.date, planned: round(p.currentPlanned), actual: round(p.actual), variance: p.currentPlanned !== null && p.actual !== null ? round(p.actual - p.currentPlanned) : null })),
  };

  // ---- Narrative ----------------------------------------------------------------------------------
  const delayedCritical: DelayedCriticalActivity[] = schedule
    ? rows
        .filter((r) => r.status !== "COMPLETED" && r.website?.critical && r.delayed && (r.delayDays ?? 0) > 0)
        .sort((a, b) => (b.delayDays ?? 0) - (a.delayDays ?? 0))
        .map((r) => ({ activityId: r.activityId, name: r.name, delayDays: r.delayDays ?? 0, discipline: lineOf(r).discipline, hasActiveRecovery: activeRecoveryActivities.has(r.activityId), recordedFactors: recordedFactors(r.activityId) }))
    : [];
  const blocking = WORKFRONT_CONDITIONS.map((c) => ({ label: c.label, count: workfrontRows.filter((w) => w.readiness.status !== "READY" && w.checks[c.key]?.status === "NOT_READY").length }));
  const hseFacts = hse && "summary" in hse ? hse.summary.period : null;
  const narrative = buildNarrative({
    kind,
    svTolerance: SV_TOLERANCE,
    progress: { available: progressAvailable, unavailableReason: progress.reason, planned: progress.planned, actual: progress.actual, variance: progress.variance, plannedInPeriod: progress.plannedInPeriod, actualInPeriod: progress.actualInPeriod },
    disciplines: dashboard.disciplines.filter((d) => d.hasActivities).map((d) => ({ label: d.label, weight: d.weight, variance: round(d.scheduleVariance), unassigned: d.key === "UNASSIGNED" })),
    critical: schedule ? { criticalCount: critical && "items" in critical ? critical.items.length : 0, delayed: delayedCritical } : null,
    workfront: isCurrent ? { activities: workfrontRows.length, notReady: workfrontRows.filter((w) => w.readiness.status !== "READY").length, blockingByCondition: blocking } : null,
    milestones: kind === "DAILY" ? null : { total: milestones.length, overdue: dashboard.milestones.filter((m) => m.status === "OVERDUE").length, delayed: dashboard.milestones.filter((m) => m.status === "DELAYED").length, achievedInPeriod: milestones.filter((m) => inPeriod(m.actualDate, period)).length },
    manpower: manpowerTotals ? { planned: manpowerTotals.planned, actual: manpowerTotals.actual, shortage: manpowerTotals.shortage } : null,
    productivity: { factor: productivity.factor, periodManhours: productivity.actualManhours },
    constraints: { open: constraints.open, overdue: constraints.overdue, onCritical: constraints.onCritical, raisedInPeriod: constraints.raisedInPeriod, closedInPeriod: constraints.closedInPeriod },
    materials: kind !== "DAILY" && materials && "items" in materials ? { items: materials.items, late: materials.late, shortItems: materials.shortages.length, lookaheadTo: materials.lookaheadTo } : null,
    risks:
      kind !== "DAILY" && risks
        ? { active: risks.open, extremeOrHigh: activeRisks.filter((a) => a.rating === "EXTREME" || a.rating === "HIGH").length, expectedDelayDays: risks.expectedDelayDays ?? 0, overdueActions: risks.overdueActions?.length ?? 0 }
        : null,
    recovery: isCurrent ? { active: recoveryReported.filter((r) => r.status !== "COMPLETED").length, behind: recoveryReported.filter((r) => r.status !== "COMPLETED" && r.tracking.onTrack === false).length, awaitingApproval: recoveryInScope.filter((r) => r.status === "PROPOSED").length } : null,
    hse: hseFacts ? { lti: hseFacts.lti, recordable: hseFacts.recordable, firstAid: hseFacts.firstAid, nearMiss: hseFacts.nearMiss, manhours: hseFacts.manhours } : null,
    dataGaps,
  });
  if (dashboard.filtered) dataBasis.push("Milestones are not filtered by discipline / area / contractor.");

  const typeCode = kind === "DAILY" ? "DPR" : kind === "WEEKLY" ? "WPR" : "MPR";
  const model: ReportModel = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    kind,
    title: `${REPORT_KIND_LABEL[kind]}${dashboard.filtered ? ` – ${scopeLabel}` : ""}`,
    documentNumber: `${dashboard.project.code}-${typeCode}-${period.end.replaceAll("-", "")}`,
    project: { id: dashboard.project.id, code: dashboard.project.code, name: dashboard.project.name, client: extra.project?.client ?? null, location: extra.project?.location ?? null, isSample: dashboard.project.isSample, logo: extra.logo },
    period: { start: period.start, end: period.end },
    dataDate: req.dataDate,
    scope: { disciplineId: filter.disciplineId, areaId: filter.areaId, contractorId: filter.contractorId, label: scopeLabel, filtered: dashboard.filtered },
    generatedAt: new Date().toISOString(),
    generatedBy: user.name,
    dataBasis,
    exclusions,
    narrative,
    progress,
    constraints,
  };

  if (kind === "DAILY") {
    Object.assign(model, { productivity, manpower, equipment, hse, keyActivities, workfrontIssues });
  } else if (kind === "WEEKLY") {
    Object.assign(model, { sCurve: dashboard.sCurve, disciplines, critical, milestones, manpower, productivity, recovery, lookahead, workfrontIssues, materials, risks });
  } else {
    Object.assign(model, { sCurve: dashboard.sCurve, disciplines, baseline, scheduleVariance, criticalPath, milestones, manpower, productivity, delays, recovery, materials, risks, hse });
  }
  return model;
}
