import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { addLogicException } from "@/lib/services/schedule/schedule-analysis-service";
import { parseException } from "@/lib/services/schedule/request-validation";
import { requireAccess } from "../../_shared/access";
import { handleError } from "../../_shared/http";

/** Approves a logic finding as an exception (Project Admin / Planning Manager). */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const db = await getDatabase();
    const user = await getCurrentUser();
    const projectId = uuid(body.projectId, "Project");
    await requireAccess(db, user, projectId, "editBaseline", "logic exception");
    await addLogicException(db, user, { projectId, ...parseException(body) });
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
