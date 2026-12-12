/**
 * Report revisions (generate → review → approve), daily site records (HSE / equipment, confirm /
 * reopen) and the project report logo. Permissions and the workflow are enforced by the database
 * (RLS + triggers); this layer validates input and maps rows.
 */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import type { ReportKind } from "@/lib/domain/reporting/periods";
import type { IsoDate } from "@/lib/types/project";
import type { ReportStatus } from "@/lib/types/database";
import { buildReport, type ReportRequest } from "./report-builder";
import type { ReportModel } from "./report-model";

export class ReportWriteError extends Error {}
/** The row exists but RLS / role rules do not let the user change it (HTTP 403). */
export class ReportPermissionError extends ReportWriteError {}

export interface ReportRevisionSummary {
  id: string;
  kind: ReportKind;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  dataDate: IsoDate;
  scopeLabel: string;
  revision: number;
  title: string;
  status: ReportStatus;
  preparedByName: string;
  preparedAt: string;
  reviewedByName: string | null;
  reviewedAt: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  preparerComments: string | null;
  reviewComments: string | null;
  approvalComments: string | null;
  canReview: boolean;
  canApprove: boolean;
}

export interface ReportRevision extends ReportRevisionSummary {
  content: ReportModel;
}

const SUMMARY_COLUMNS = `id, report_type::text as kind, period_start::text, period_end::text, data_date::text, scope_label, revision, title, status::text,
  prepared_by, prepared_by_name, prepared_at::text, reviewed_by, reviewed_by_name, reviewed_at::text, approved_by_name, approved_at::text,
  preparer_comments, review_comments, approval_comments`;

async function permissions(tx: Queryable, projectId: string) {
  const r = await tx.query<{ review: boolean; approve: boolean; prepare: boolean; confirm: boolean; reopen: boolean; logo: boolean }>(
    `select app.can_review_reports($1) as review, app.can_approve_reports($1) as approve, app.can_manage_controls($1) as prepare,
            app.can_manage_controls($1) as confirm, app.can_manage_baselines($1) as reopen, app.can_manage_baselines($1) as logo`,
    [projectId],
  );
  return r.rows[0] ?? { review: false, approve: false, prepare: false, confirm: false, reopen: false, logo: false };
}

function mapSummary(r: Record<string, unknown>, userId: string, perm: { review: boolean; approve: boolean }): ReportRevisionSummary {
  const status = String(r.status) as ReportStatus;
  return {
    id: String(r.id),
    kind: String(r.kind) as ReportKind,
    periodStart: String(r.period_start),
    periodEnd: String(r.period_end),
    dataDate: String(r.data_date),
    scopeLabel: String(r.scope_label),
    revision: Number(r.revision),
    title: String(r.title),
    status,
    preparedByName: String(r.prepared_by_name),
    preparedAt: String(r.prepared_at),
    reviewedByName: (r.reviewed_by_name as string | null) ?? null,
    reviewedAt: (r.reviewed_at as string | null) ?? null,
    approvedByName: (r.approved_by_name as string | null) ?? null,
    approvedAt: (r.approved_at as string | null) ?? null,
    preparerComments: (r.preparer_comments as string | null) ?? null,
    reviewComments: (r.review_comments as string | null) ?? null,
    approvalComments: (r.approval_comments as string | null) ?? null,
    canReview: status === "DRAFT" && perm.review && r.prepared_by !== userId,
    canApprove: status === "REVIEWED" && perm.approve && r.prepared_by !== userId && r.reviewed_by !== userId,
  };
}

export interface ReportPermissions {
  canPrepare: boolean;
  canReview: boolean;
  canApprove: boolean;
  canConfirmSiteRecords: boolean;
  canReopenSiteRecords: boolean;
  canSetLogo: boolean;
}

export async function getReportPermissions(db: Database, user: AppUser, projectId: string): Promise<ReportPermissions> {
  return withUserTransaction(db, user, async (tx) => {
    const p = await permissions(tx, projectId);
    return { canPrepare: p.prepare, canReview: p.review, canApprove: p.approve, canConfirmSiteRecords: p.confirm, canReopenSiteRecords: p.reopen, canSetLogo: p.logo };
  });
}

/** Revisions visible to the user (Clients only see approved ones: enforced by RLS). */
export async function listReportRevisions(db: Database, user: AppUser, projectId: string, kind?: ReportKind): Promise<ReportRevisionSummary[]> {
  return withUserTransaction(db, user, async (tx) => {
    const perm = await permissions(tx, projectId);
    const r = await tx.query<Record<string, unknown>>(
      `select ${SUMMARY_COLUMNS} from public.project_reports where project_id = $1 and ($2::text is null or report_type::text = $2)
       order by period_end desc, report_type, revision desc limit 200`,
      [projectId, kind ?? null],
    );
    return r.rows.map((row) => mapSummary(row, user.id, perm));
  });
}

export async function getReportRevision(db: Database, user: AppUser, projectId: string, id: string): Promise<ReportRevision | null> {
  return withUserTransaction(db, user, async (tx) => {
    const perm = await permissions(tx, projectId);
    const r = await tx.query<Record<string, unknown>>(`select ${SUMMARY_COLUMNS}, content from public.project_reports where project_id = $1 and id = $2`, [projectId, id]);
    const row = r.rows[0];
    if (!row) return null;
    const content = typeof row.content === "string" ? (JSON.parse(row.content) as ReportModel) : (row.content as ReportModel);
    return { ...mapSummary(row, user.id, perm), content };
  });
}

/** Builds the report from confirmed data and stores it as a new DRAFT revision (frozen content). */
export async function generateReportRevision(db: Database, user: AppUser, req: ReportRequest, preparerComments: string | null): Promise<{ id: string; revision: number }> {
  if (preparerComments && preparerComments.length > 4000) throw new ReportWriteError("Comments are limited to 4000 characters.");
  const model = await buildReport(db, user, req);
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<{ id: string; revision: number }>(
      `insert into public.project_reports (project_id, report_type, period_start, period_end, data_date, discipline_id, area_id, subcontractor_id,
         scope_label, title, content, preparer_comments, prepared_by_name)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13) returning id, revision`,
      [req.projectId, req.kind, model.period.start, model.period.end, model.dataDate, req.filter.disciplineId, req.filter.areaId, req.filter.contractorId, model.scope.label, model.title, JSON.stringify(model), preparerComments?.trim() || null, user.name],
    );
    return r.rows[0]!;
  });
}

export type ReportDecision = "REVIEW" | "APPROVE" | "REJECT";

/** Review (DRAFT → REVIEWED), approve (REVIEWED → APPROVED) or reject with a comment. */
export async function decideReport(db: Database, user: AppUser, projectId: string, id: string, decision: ReportDecision, comment: string | null): Promise<ReportStatus> {
  const text = comment?.trim() || null;
  if (text && text.length > 4000) throw new ReportWriteError("Comments are limited to 4000 characters.");
  if (decision === "REJECT" && !text) throw new ReportWriteError("A comment is required to reject a report.");
  return withUserTransaction(db, user, async (tx) => {
    const current = (await tx.query<{ status: ReportStatus }>("select status::text as status from public.project_reports where project_id = $1 and id = $2", [projectId, id])).rows[0];
    if (!current) throw new ReportWriteError("Report revision not found.");
    let sql: string;
    let status: ReportStatus;
    if (decision === "REVIEW" || (decision === "REJECT" && current.status === "DRAFT")) {
      if (current.status !== "DRAFT") throw new ReportWriteError(`The revision is ${current.status}: only a DRAFT can be reviewed.`);
      status = decision === "REVIEW" ? "REVIEWED" : "REJECTED";
      sql = "update public.project_reports set status = $3::public.report_status, reviewed_by_name = $4, review_comments = $5 where project_id = $1 and id = $2";
    } else {
      if (current.status !== "REVIEWED") throw new ReportWriteError(`The revision is ${current.status}: only a REVIEWED report can be approved or rejected by the approver.`);
      status = decision === "APPROVE" ? "APPROVED" : "REJECTED";
      sql = "update public.project_reports set status = $3::public.report_status, approved_by_name = case when $3::text = 'APPROVED' then $4 else null end, approval_comments = $5 where project_id = $1 and id = $2";
    }
    const r = await tx.query(sql, [projectId, id, status, user.name, text]);
    if ((r.affectedRows ?? 0) === 0) throw new ReportPermissionError("You are not allowed to change this report revision (review: Planning Manager / Project Admin; approval: Project Manager / Director / Project Admin; never your own report).");
    return status;
  });
}

// ---------------------------------------------------------------------------------------------
// Daily site records and equipment
// ---------------------------------------------------------------------------------------------

export interface SiteDay {
  date: IsoDate;
  record: {
    id: string;
    weather: string | null;
    manhoursWorked: number;
    lti: number;
    recordable: number;
    firstAid: number;
    nearMiss: number;
    observations: number;
    toolboxTalks: number;
    permits: number;
    hseRemarks: string | null;
    siteRemarks: string | null;
    status: "DRAFT" | "CONFIRMED";
    confirmedByName: string | null;
    confirmedAt: string | null;
  } | null;
  equipment: Array<{ id: string; type: string; description: string | null; contractorId: string | null; planned: number; onSite: number; working: number; breakdown: number; hours: number | null; remarks: string | null }>;
  recent: Array<{ date: IsoDate; status: "DRAFT" | "CONFIRMED" }>;
}

export async function getSiteDay(db: Database, user: AppUser, projectId: string, date: IsoDate): Promise<SiteDay> {
  return withUserTransaction(db, user, async (tx) => {
    const [rec, eq, recent] = await Promise.all([
      tx.query<Record<string, unknown>>("select *, manhours_worked::float8 as mh, confirmed_at::text as confirmed_at_text from public.daily_site_records where project_id = $1 and report_date = $2", [projectId, date]),
      tx.query<Record<string, unknown>>("select id, equipment_type, description, subcontractor_id, planned_count, on_site_count, working_count, breakdown_count, working_hours::float8 as hours, remarks from public.equipment_daily where project_id = $1 and report_date = $2 order by equipment_type", [projectId, date]),
      tx.query<{ date: string; status: "DRAFT" | "CONFIRMED" }>("select report_date::text as date, status::text as status from public.daily_site_records where project_id = $1 and report_date <= $2 order by report_date desc limit 14", [projectId, date]),
    ]);
    const r = rec.rows[0];
    return {
      date,
      record: r
        ? {
            id: String(r.id),
            weather: (r.weather as string | null) ?? null,
            manhoursWorked: Number(r.mh ?? 0),
            lti: Number(r.lti_count),
            recordable: Number(r.recordable_count),
            firstAid: Number(r.first_aid_count),
            nearMiss: Number(r.near_miss_count),
            observations: Number(r.hse_observations),
            toolboxTalks: Number(r.toolbox_talks),
            permits: Number(r.permits_issued),
            hseRemarks: (r.hse_remarks as string | null) ?? null,
            siteRemarks: (r.site_remarks as string | null) ?? null,
            status: r.status as "DRAFT" | "CONFIRMED",
            confirmedByName: (r.confirmed_by_name as string | null) ?? null,
            confirmedAt: (r.confirmed_at_text as string | null) ?? null,
          }
        : null,
      equipment: eq.rows.map((e) => ({
        id: String(e.id),
        type: String(e.equipment_type),
        description: (e.description as string | null) ?? null,
        contractorId: (e.subcontractor_id as string | null) ?? null,
        planned: Number(e.planned_count),
        onSite: Number(e.on_site_count),
        working: Number(e.working_count),
        breakdown: Number(e.breakdown_count),
        hours: e.hours === null ? null : Number(e.hours),
        remarks: (e.remarks as string | null) ?? null,
      })),
      recent: recent.rows,
    };
  });
}

export interface SiteRecordInput {
  reportDate: IsoDate;
  weather: string | null;
  manhoursWorked: number;
  lti: number;
  recordable: number;
  firstAid: number;
  nearMiss: number;
  observations: number;
  toolboxTalks: number;
  permits: number;
  hseRemarks: string | null;
  siteRemarks: string | null;
}

/** Creates or updates the DRAFT record of a day (a confirmed day must be reopened first). */
export async function saveSiteRecord(db: Database, user: AppUser, projectId: string, input: SiteRecordInput): Promise<void> {
  await withUserTransaction(db, user, async (tx) => {
    const project = (await tx.query<{ data_date: string | null }>("select current_data_date::text as data_date from public.projects where id = $1", [projectId])).rows[0];
    if (!project) throw new ReportWriteError("Project not found.");
    if (project.data_date && input.reportDate > project.data_date) throw new ReportWriteError(`The date ${input.reportDate} is after the project data date ${project.data_date}.`);
    await tx.query(
      `insert into public.daily_site_records (project_id, report_date, weather, manhours_worked, lti_count, recordable_count, first_aid_count, near_miss_count,
         hse_observations, toolbox_talks, permits_issued, hse_remarks, site_remarks)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       on conflict (project_id, report_date) do update set weather = excluded.weather, manhours_worked = excluded.manhours_worked, lti_count = excluded.lti_count,
         recordable_count = excluded.recordable_count, first_aid_count = excluded.first_aid_count, near_miss_count = excluded.near_miss_count,
         hse_observations = excluded.hse_observations, toolbox_talks = excluded.toolbox_talks, permits_issued = excluded.permits_issued,
         hse_remarks = excluded.hse_remarks, site_remarks = excluded.site_remarks`,
      [projectId, input.reportDate, input.weather, input.manhoursWorked, input.lti, input.recordable, input.firstAid, input.nearMiss, input.observations, input.toolboxTalks, input.permits, input.hseRemarks, input.siteRemarks],
    );
  });
}

export async function setSiteRecordStatus(db: Database, user: AppUser, projectId: string, date: IsoDate, status: "CONFIRMED" | "DRAFT"): Promise<void> {
  await withUserTransaction(db, user, async (tx) => {
    const r = await tx.query(
      `update public.daily_site_records set status = $3::public.site_record_status, confirmed_by_name = case when $3::text = 'CONFIRMED' then $4 else null end
       where project_id = $1 and report_date = $2 and status <> $3::public.site_record_status`,
      [projectId, date, status, user.name],
    );
    if ((r.affectedRows ?? 0) === 0) throw new ReportWriteError(status === "CONFIRMED" ? "No draft daily site record for this date (enter it first)." : "The daily site record is not confirmed.");
  });
}

export interface EquipmentInput {
  id?: string | null;
  reportDate: IsoDate;
  type: string;
  description: string | null;
  contractorId: string | null;
  planned: number;
  onSite: number;
  working: number;
  breakdown: number;
  hours: number | null;
  remarks: string | null;
}

export async function saveEquipment(db: Database, user: AppUser, projectId: string, e: EquipmentInput): Promise<string> {
  if (e.working + e.breakdown > e.onSite) throw new ReportWriteError("Working + breakdown units cannot exceed the units on site.");
  return withUserTransaction(db, user, async (tx) => {
    if (e.id) {
      const r = await tx.query<{ id: string }>(
        `update public.equipment_daily set equipment_type = $3, description = $4, subcontractor_id = $5, planned_count = $6, on_site_count = $7, working_count = $8,
           breakdown_count = $9, working_hours = $10, remarks = $11 where project_id = $1 and id = $2 returning id`,
        [projectId, e.id, e.type, e.description, e.contractorId, e.planned, e.onSite, e.working, e.breakdown, e.hours, e.remarks],
      );
      if (!r.rows[0]) throw new ReportWriteError("Equipment line not found.");
      return e.id;
    }
    const r = await tx.query<{ id: string }>(
      `insert into public.equipment_daily (project_id, report_date, equipment_type, description, subcontractor_id, planned_count, on_site_count, working_count, breakdown_count, working_hours, remarks)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [projectId, e.reportDate, e.type, e.description, e.contractorId, e.planned, e.onSite, e.working, e.breakdown, e.hours, e.remarks],
    );
    return r.rows[0]!.id;
  });
}

export async function deleteEquipment(db: Database, user: AppUser, projectId: string, id: string): Promise<void> {
  await withUserTransaction(db, user, async (tx) => {
    const r = await tx.query("delete from public.equipment_daily where project_id = $1 and id = $2", [projectId, id]);
    if ((r.affectedRows ?? 0) === 0) throw new ReportWriteError("Equipment line not found or not allowed.");
  });
}

export async function setReportLogo(db: Database, user: AppUser, projectId: string, logo: string | null): Promise<void> {
  if (logo !== null && (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > 400_000)) {
    throw new ReportWriteError("The logo must be a PNG or JPEG image of at most about 290 KB.");
  }
  await withUserTransaction(db, user, async (tx) => {
    const r = await tx.query("update public.project_settings set report_logo = $2 where project_id = $1", [projectId, logo]);
    if ((r.affectedRows ?? 0) === 0) throw new ReportPermissionError("Only the Planning Manager or Project Admin can change the report logo.");
  });
}

export interface ReportFilterOptions {
  disciplines: Array<{ id: string; code: string; name: string }>;
  areas: Array<{ id: string; code: string; name: string; type: string; depth: number }>;
  contractors: Array<{ id: string; code: string; name: string }>;
  logo: string | null;
}

/** Filter lists of the report page (areas in hierarchy order, indented by depth). */
export async function getReportFilterOptions(db: Database, user: AppUser, projectId: string): Promise<ReportFilterOptions> {
  return withUserTransaction(db, user, async (tx) => {
    const [d, a, c, s] = await Promise.all([
      tx.query<{ id: string; code: string; name: string }>("select id, code, name from public.disciplines where project_id = $1 order by sort_order, code", [projectId]),
      tx.query<{ id: string; code: string; name: string; parent_id: string | null; area_type: string }>("select id, code, name, parent_id, area_type::text from public.areas where project_id = $1 order by sort_order, code", [projectId]),
      tx.query<{ id: string; code: string; name: string }>("select id, code, name from public.subcontractors where project_id = $1 order by code", [projectId]),
      tx.query<{ logo: string | null }>("select report_logo as logo from public.project_settings where project_id = $1", [projectId]),
    ]);
    const areas: ReportFilterOptions["areas"] = [];
    const visit = (parent: string | null, depth: number) => {
      for (const x of a.rows.filter((r) => r.parent_id === parent)) {
        areas.push({ id: x.id, code: x.code, name: x.name, type: x.area_type, depth });
        if (depth < 20) visit(x.id, depth + 1);
      }
    };
    visit(null, 0);
    return { disciplines: d.rows, areas, contractors: c.rows, logo: s.rows[0]?.logo ?? null };
  });
}
