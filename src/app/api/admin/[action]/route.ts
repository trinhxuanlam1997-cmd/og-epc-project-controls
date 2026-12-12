import { getCurrentUser } from "@/lib/auth/current-user";
import { requestMeta } from "@/lib/auth/request-meta";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import {
  addMember,
  changeMemberRole,
  createUser,
  getPermissionMatrix,
  issueResetLink,
  listAuditLog,
  listMembers,
  listSecurityEvents,
  listUsers,
  removeMember,
  setRolePermission,
  updateUser,
} from "@/lib/services/security/user-admin-service";
import { handleError, jsonError } from "../../_shared/http";

type Ctx = { params: Promise<{ action: string }> };

/** GET /api/admin/{users|members|matrix|audit|security-events} */
export async function GET(request: Request, { params }: Ctx) {
  try {
    const { action } = await params;
    const q = new URL(request.url).searchParams;
    const db = await getDatabase();
    const user = await getCurrentUser();
    switch (action) {
      case "users":
        return Response.json({ users: await listUsers(db, user) });
      case "members":
        return Response.json({ members: await listMembers(db, user, uuid(q.get("project"), "Project")) });
      case "matrix":
        return Response.json({ matrix: await getPermissionMatrix(db, user) });
      case "audit":
        return Response.json({ entries: await listAuditLog(db, user, { projectId: q.get("project"), userId: q.get("user"), table: q.get("table"), action: q.get("action"), from: q.get("from"), to: q.get("to") }) });
      case "security-events":
        return Response.json({ events: await listSecurityEvents(db, user) });
      default:
        return jsonError(404, "Unknown resource.");
    }
  } catch (error) {
    return handleError(error);
  }
}

/** POST /api/admin/{create-user|update-user|reset-link|add-member|change-role|remove-member|set-permission} */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const { action } = await params;
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const db = await getDatabase();
    const user = await getCurrentUser();
    const meta = await requestMeta();
    const origin = new URL(request.url).origin;
    switch (action) {
      case "create-user":
        return Response.json(await createUser(db, user, body, origin, meta), { status: 201 });
      case "update-user":
        await updateUser(db, user, uuid(body.userId, "User"), body, meta);
        return Response.json({ ok: true });
      case "reset-link":
        return Response.json({ link: await issueResetLink(db, user, uuid(body.userId, "User"), origin, meta) });
      case "add-member":
        await addMember(db, user, uuid(body.projectId, "Project"), body);
        return Response.json({ ok: true });
      case "change-role":
        await changeMemberRole(db, user, uuid(body.projectId, "Project"), uuid(body.userId, "User"), body.role);
        return Response.json({ ok: true });
      case "remove-member":
        await removeMember(db, user, uuid(body.projectId, "Project"), uuid(body.userId, "User"));
        return Response.json({ ok: true });
      case "set-permission":
        await setRolePermission(db, user, body);
        return Response.json({ ok: true });
      default:
        return jsonError(404, "Unknown action.");
    }
  } catch (error) {
    return handleError(error);
  }
}
