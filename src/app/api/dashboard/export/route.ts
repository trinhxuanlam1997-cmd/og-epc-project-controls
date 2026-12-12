import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { buildDashboardWorkbook } from "@/lib/exporters/dashboard-export";
import { fileNamePart, workbookToBuffer } from "@/lib/exporters/excel-writer";
import { getSelection } from "@/lib/services/context-service";
import { parseDashboardParams } from "@/lib/services/dashboard/dashboard-params";
import { getDashboard } from "@/lib/services/dashboard/dashboard-service";
import { requireAccess } from "../../_shared/access";
import { handleError, jsonError, xlsxResponse } from "../../_shared/http";

/** GET /api/dashboard/export?project=<code>&date=&discipline=&area=&contractor=&period=&mpFrom=&mpTo= */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const params = Object.fromEntries(url.searchParams.entries());
    const selection = await getSelection(params);
    if (!selection?.project.dbId) return jsonError(404, "Project not found.");
    const p = parseDashboardParams(url.searchParams);
    const user = await getCurrentUser();
    await requireAccess(await getDatabase(), user, selection.project.dbId, "exportData", "dashboard export");
    const data = await getDashboard(await getDatabase(), user, { projectId: selection.project.dbId, dataDate: selection.reportingDate, ...p });
    const name = (list: Array<{ id: string; code: string; name: string }>, id: string | null) => (id ? (list.find((x) => x.id === id)?.name ?? id) : "All");
    const wb = buildDashboardWorkbook(
      data,
      { discipline: name(data.options.disciplines, p.filter.disciplineId), area: name(data.options.areas, p.filter.areaId), contractor: name(data.options.contractors, p.filter.contractorId) },
      user.name,
    );
    return xlsxResponse(`${fileNamePart(data.project.code)}_dashboard_${data.dataDate ?? "no-date"}.xlsx`, await workbookToBuffer(wb));
  } catch (error) {
    return handleError(error);
  }
}
