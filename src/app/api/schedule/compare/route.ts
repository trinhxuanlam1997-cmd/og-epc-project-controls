import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { compareScheduleVersions, CURRENT_VERSION } from "@/lib/services/schedule/snapshot-service";
import { handleError } from "../../_shared/http";

/** GET /api/schedule/compare?project=<id>&from=<version id|CURRENT>&to=<version id|CURRENT> */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const version = (v: string | null, what: string) => (v === CURRENT_VERSION ? CURRENT_VERSION : uuid(v, what));
    const result = await compareScheduleVersions(
      await getDatabase(),
      await getCurrentUser(),
      uuid(url.searchParams.get("project"), "Project"),
      version(url.searchParams.get("from"), "From version"),
      version(url.searchParams.get("to"), "To version"),
    );
    return Response.json(result);
  } catch (error) {
    return handleError(error);
  }
}
