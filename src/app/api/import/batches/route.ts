import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { listImportBatches } from "@/lib/services/import/import-service";
import { uuid } from "@/lib/services/import/request-validation";
import { handleError } from "../../_shared/http";

/** Import history of a project. */
export async function GET(request: Request) {
  try {
    const projectId = uuid(new URL(request.url).searchParams.get("project"), "Project");
    return Response.json({ batches: await listImportBatches(await getDatabase(), await getCurrentUser(), projectId) });
  } catch (error) {
    return handleError(error);
  }
}
