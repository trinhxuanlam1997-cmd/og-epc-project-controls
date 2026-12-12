import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { isoDate, uuid } from "@/lib/services/import/request-validation";
import { saveProgressSnapshot } from "@/lib/services/progress/progress-service";
import { requireAccess } from "../../_shared/access";
import { handleError } from "../../_shared/http";

/** Large schedules (10,000+ activities): allow long server work on serverless hosts (Vercel). */
export const maxDuration = 300;

/** Saves the progress calculation of a data date (reporting period snapshot). */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const db = await getDatabase();
    const user = await getCurrentUser();
    const projectId = uuid(body.projectId, "Project");
    await requireAccess(db, user, projectId, "updateProgress", "progress snapshot");
    const result = await saveProgressSnapshot(db, user, projectId, isoDate(body.dataDate, "Data Date"));
    return Response.json(result);
  } catch (error) {
    return handleError(error);
  }
}
