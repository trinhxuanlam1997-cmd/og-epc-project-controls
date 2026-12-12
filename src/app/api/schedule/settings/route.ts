import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { updateScheduleSettings } from "@/lib/services/schedule/schedule-analysis-service";
import { parseScheduleSettings } from "@/lib/services/schedule/request-validation";
import { requireAccess } from "../../_shared/access";
import { handleError } from "../../_shared/http";

/** Updates the schedule calculation settings (Project Admin / Planning Manager). */
export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const db = await getDatabase();
    const user = await getCurrentUser();
    const projectId = uuid(body.projectId, "Project");
    await requireAccess(db, user, projectId, "editBaseline", "CPM settings");
    await updateScheduleSettings(db, user, projectId, parseScheduleSettings(body.settings));
    return Response.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
