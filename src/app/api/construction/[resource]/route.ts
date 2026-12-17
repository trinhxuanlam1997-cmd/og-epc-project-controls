import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import {
  addStandardDisciplines,
  approveRecoveryAction,
  deleteQuantity,
  deleteQuantityProgress,
  recordQuantityProgress,
  saveConstraint,
  saveManpower,
  saveQuantity,
  saveRecoveryAction,
  saveWorkfrontCheck,
} from "@/lib/services/construction/construction-mutations";
import { uuid } from "@/lib/services/import/request-validation";
import { deleteMaterialItem, recordMaterialMovement, saveMaterialItem } from "@/lib/services/materials/material-mutations";
import { requireAccess } from "../../_shared/access";
import { handleError, jsonError } from "../../_shared/http";

const WRITE_CHECK = {
  quantities: "updateProgress",
  "quantity-progress": "updateProgress",
  manpower: "updateProgress",
  workfront: "manageControls",
  constraints: "manageControls",
  recovery: "manageControls",
  "recovery-approve": "approveRecovery",
  disciplines: "editActivities",
  materials: "manageControls",
  "material-movements": "manageControls",
} as const;

const DELETE_CHECK = {
  quantities: "updateProgress",
  "quantity-progress": "updateProgress",
  materials: "manageControls",
} as const;

type Ctx = { params: Promise<{ resource: string }> };

/** POST /api/construction/{quantities|quantity-progress|workfront|manpower|constraints|recovery|recovery-approve|disciplines|materials|material-movements} */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const { resource } = await params;
    const body = (await request.json()) as Record<string, unknown>;
    const projectId = uuid(body.projectId, "Project");
    const db = await getDatabase();
    const user = await getCurrentUser();
    const check = WRITE_CHECK[resource as keyof typeof WRITE_CHECK];
    if (!check) return jsonError(404, "Unknown resource.");
    await requireAccess(db, user, projectId, check, `construction ${resource}`);
    switch (resource) {
      case "quantities":
        return Response.json({ id: await saveQuantity(db, user, projectId, body) });
      case "quantity-progress":
        await recordQuantityProgress(db, user, projectId, body);
        return Response.json({ ok: true });
      case "workfront":
        await saveWorkfrontCheck(db, user, projectId, body);
        return Response.json({ ok: true });
      case "manpower":
        await saveManpower(db, user, projectId, body);
        return Response.json({ ok: true });
      case "constraints":
        return Response.json({ id: await saveConstraint(db, user, projectId, body) });
      case "recovery":
        return Response.json({ id: await saveRecoveryAction(db, user, projectId, body) });
      case "recovery-approve":
        await approveRecoveryAction(db, user, projectId, String(body.id ?? ""));
        return Response.json({ ok: true });
      case "disciplines":
        return Response.json({ added: await addStandardDisciplines(db, user, projectId) });
      case "materials":
        return Response.json({ id: await saveMaterialItem(db, user, projectId, body) });
      case "material-movements":
        return Response.json({ id: await recordMaterialMovement(db, user, projectId, body) });
      default:
        return jsonError(404, `Unknown resource "${resource}".`);
    }
  } catch (error) {
    return handleError(error);
  }
}

/** DELETE /api/construction/{quantities|quantity-progress|materials}?project=&id= */
export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const { resource } = await params;
    const url = new URL(request.url);
    const projectId = uuid(url.searchParams.get("project"), "Project");
    const id = String(url.searchParams.get("id") ?? "");
    const db = await getDatabase();
    const user = await getCurrentUser();
    const check = DELETE_CHECK[resource as keyof typeof DELETE_CHECK];
    if (!check) return jsonError(404, `Cannot delete "${resource}".`);
    await requireAccess(db, user, projectId, check, `delete ${resource}`);
    if (resource === "quantities") await deleteQuantity(db, user, projectId, id);
    else if (resource === "quantity-progress") await deleteQuantityProgress(db, user, projectId, id);
    else await deleteMaterialItem(db, user, projectId, id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return handleError(error);
  }
}
