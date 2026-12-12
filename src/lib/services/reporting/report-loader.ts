/** Resolves the report to show / export: a stored revision (frozen) or a live preview from confirmed data. */
import type { AppUser, Database } from "@/lib/db";
import { buildReport } from "./report-builder";
import type { ReportModel } from "./report-model";
import { previewIssueInfo, revisionIssueInfo, type ReportIssueInfo, type ReportParams } from "./report-params";
import { getReportRevision, type ReportRevision } from "./report-service";

export interface LoadedReport {
  model: ReportModel;
  issue: ReportIssueInfo;
  revision: ReportRevision | null;
}

export async function loadReportForView(db: Database, user: AppUser, projectId: string, dataDate: string, params: ReportParams): Promise<LoadedReport | null> {
  if (params.revisionId) {
    const revision = await getReportRevision(db, user, projectId, params.revisionId);
    if (!revision) return null;
    return { model: revision.content, issue: revisionIssueInfo(revision), revision };
  }
  const model = await buildReport(db, user, { projectId, kind: params.kind, dataDate, periodEnd: params.periodEnd, filter: params.filter });
  return { model, issue: previewIssueInfo(model), revision: null };
}
