import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { BadRequestError, uuid } from "@/lib/services/import/request-validation";
import { createSnapshot, listSnapshots } from "@/lib/services/schedule/snapshot-service";
import { requireAccess } from "../../_shared/access";
import { handleError } from "../../_shared/http";

export async function GET(request: Request) {
  try {
    const projectId = uuid(new URL(request.url).searchParams.get("project"), "Project");
    return Response.json({ snapshots: await listSnapshots(await getDatabase(), await getCurrentUser(), projectId) });
  } catch (error) {
    return handleError(error);
  }
}

/** Saves the current schedule as a version. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const label = typeof body.label === "string" ? body.label.trim() : "";
    if (label.length < 3 || label.length > 200) throw new BadRequestError("Version label is required (3–200 characters).");
    const db = await getDatabase();
    const user = await getCurrentUser();
    const projectId = uuid(body.projectId, "Project");
    await requireAccess(db, user, projectId, "editActivities", "save schedule version");
    const id = await createSnapshot(db, user, projectId, label);
    return Response.json({ id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
