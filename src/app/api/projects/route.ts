import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { createProject, listProjects } from "@/lib/services/import/import-service";
import { parseNewProject } from "@/lib/services/import/request-validation";
import { requireSuperAdmin } from "../_shared/access";
import { handleError, jsonError } from "../_shared/http";

export async function GET() {
  try {
    return Response.json({ projects: await listProjects(await getDatabase(), await getCurrentUser()) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const input = parseNewProject(await request.json());
    const db = await getDatabase();
    const user = await getCurrentUser();
    await requireSuperAdmin(db, user, "create projects");
    const project = await createProject(db, user, input);
    return Response.json({ project }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return jsonError(409, "A project with this code already exists.");
    return handleError(error);
  }
}
