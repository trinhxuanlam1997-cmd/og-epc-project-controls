/** Report parameters in the URL (shared by the page, the printable view and the Excel export). */
import { isIsoDate } from "@/lib/domain/dates";
import type { ReportKind } from "@/lib/domain/reporting/periods";
import { parseDashboardParams } from "../dashboard/dashboard-params";
import type { ReportModel } from "./report-model";
import type { ReportRevision } from "./report-service";

type Params = Record<string, string | string[] | undefined> | URLSearchParams;
const get = (p: Params, k: string): string | null => (p instanceof URLSearchParams ? p.get(k) : ((Array.isArray(p[k]) ? p[k]![0] : (p[k] as string | undefined)) ?? null));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REPORT_PARAMS = { kind: "kind", periodEnd: "periodEnd", revision: "revision" } as const;

export interface ReportParams {
  kind: ReportKind;
  periodEnd: string | null;
  revisionId: string | null;
  filter: { disciplineId: string | null; areaId: string | null; contractorId: string | null };
}

/** Invalid values fall back to defaults (weekly report, period ending on the data date, no filter). */
export function parseReportParams(p: Params): ReportParams {
  const k = (get(p, REPORT_PARAMS.kind) ?? "").toUpperCase();
  const end = get(p, REPORT_PARAMS.periodEnd);
  const rev = get(p, REPORT_PARAMS.revision);
  return {
    kind: k === "DAILY" || k === "MONTHLY" ? k : "WEEKLY",
    periodEnd: end && isIsoDate(end) ? end : null,
    revisionId: rev && UUID.test(rev) ? rev : null,
    filter: parseDashboardParams(p).filter,
  };
}

/** Revision / signature block printed on every report. */
export interface ReportIssueInfo {
  preview: boolean;
  revision: string;
  status: string;
  preparedBy: { name: string; at: string } | null;
  reviewedBy: { name: string; at: string } | null;
  approvedBy: { name: string; at: string } | null;
  comments: Array<{ label: string; text: string }>;
}

export function previewIssueInfo(model: ReportModel): ReportIssueInfo {
  return { preview: true, revision: "Preview", status: "NOT ISSUED – preview of live data", preparedBy: { name: model.generatedBy, at: model.generatedAt }, reviewedBy: null, approvedBy: null, comments: [] };
}

export function revisionIssueInfo(r: ReportRevision): ReportIssueInfo {
  const sig = (name: string | null, at: string | null) => (name && at ? { name, at } : null);
  return {
    preview: false,
    revision: `Rev ${r.revision}`,
    status: r.status === "APPROVED" ? "APPROVED – ISSUED" : r.status,
    preparedBy: sig(r.preparedByName, r.preparedAt),
    reviewedBy: r.status === "REJECTED" && !r.reviewedByName ? null : sig(r.reviewedByName, r.reviewedAt),
    approvedBy: sig(r.approvedByName, r.approvedAt),
    comments: [
      r.preparerComments ? { label: "Preparer", text: r.preparerComments } : null,
      r.reviewComments ? { label: "Reviewer", text: r.reviewComments } : null,
      r.approvalComments ? { label: "Approver", text: r.approvalComments } : null,
    ].filter((c): c is { label: string; text: string } => c !== null),
  };
}
