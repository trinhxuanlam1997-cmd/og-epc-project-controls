import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { fileNamePart, workbookToBuffer } from "@/lib/exporters/excel-writer";
import { buildScheduleAnalysisWorkbook } from "@/lib/exporters/schedule-analysis-export";
import { getSelection } from "@/lib/services/context-service";
import { getScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { requireAccess } from "../../_shared/access";
import { handleError, jsonError, xlsxResponse } from "../../_shared/http";

/** GET /api/schedule/export?project=<code> */
export async function GET(request: Request) {
  try {
    const selection = await getSelection(Object.fromEntries(new URL(request.url).searchParams.entries()));
    if (!selection?.project.dbId) return jsonError(404, "Project not found.");
    const user = await getCurrentUser();
    await requireAccess(await getDatabase(), user, selection.project.dbId, "exportData", "schedule export");
    const a = await getScheduleAnalysis(await getDatabase(), user, selection.project.dbId);
    const bytes = await workbookToBuffer(buildScheduleAnalysisWorkbook(a, user.name));
    return xlsxResponse(`${fileNamePart(a.project.code)}_schedule_analysis_${a.dataDate ?? "no-date"}.xlsx`, bytes);
  } catch (error) {
    return handleError(error);
  }
}
