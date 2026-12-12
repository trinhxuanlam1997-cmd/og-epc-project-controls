/**
 * Server-side permission checks before any write or export (defence in depth on top of RLS).
 * Uses the same database functions as the RLS policies, so the API and the database always agree.
 */
import { logSecurityEvent } from "@/lib/auth/security-log";
import { withUserTransaction, type AppUser, type Database } from "@/lib/db";
import { PERMISSIONS, type Permission, type ProjectRole } from "@/lib/domain/security/permissions";

export class PermissionDeniedError extends Error {}

/** Database access checks (app.*) that the server may call. */
export const ACCESS_CHECKS = {
  view: "is_project_member",
  importSchedule: "can_import_schedule",
  updateProgress: "can_update_progress",
  editActivities: "can_edit_activities",
  manageControls: "can_manage_controls",
  editBaseline: "can_manage_baselines",
  manageUsers: "can_admin_project",
  approveReports: "can_approve_reports",
  approveRecovery: "can_approve_recovery",
  exportData: "can_export_data",
} as const;
export type AccessCheck = keyof typeof ACCESS_CHECKS;

const CHECK_LABEL: Record<AccessCheck, string> = {
  view: "View Project",
  importSchedule: "Import Schedule",
  updateProgress: "Update Progress",
  editActivities: "Edit Activities",
  manageControls: "Update Progress or Edit Activities",
  editBaseline: "Edit Baseline",
  manageUsers: "Manage Users",
  approveReports: "Approve Reports",
  approveRecovery: "recovery approval (Project Manager / Director)",
  exportData: "Export Data",
};

export async function hasAccess(db: Database, user: AppUser, projectId: string, check: AccessCheck): Promise<boolean> {
  return withUserTransaction(db, user, async (tx) => (await tx.query<{ ok: boolean }>(`select app.${ACCESS_CHECKS[check]}($1::uuid) as ok`, [projectId])).rows[0]?.ok === true);
}

/** Throws PermissionDeniedError (HTTP 403) and records ACCESS_DENIED when the check fails. */
export async function requireAccess(db: Database, user: AppUser, projectId: string, check: AccessCheck, action: string): Promise<void> {
  if (await hasAccess(db, user, projectId, check)) return;
  await logSecurityEvent(db, { event: "ACCESS_DENIED", userId: user.id, email: user.email, projectId, success: false, details: { action, required: check } });
  throw new PermissionDeniedError(`You do not have the ${CHECK_LABEL[check]} permission on this project (${action}).`);
}

export async function requireSuperAdmin(db: Database, user: AppUser, action: string): Promise<void> {
  const ok = await withUserTransaction(db, user, async (tx) => (await tx.query<{ ok: boolean }>("select app.is_super_admin() as ok")).rows[0]?.ok === true);
  if (ok) return;
  await logSecurityEvent(db, { event: "ACCESS_DENIED", userId: user.id, email: user.email, success: false, details: { action, required: "super_admin" } });
  throw new PermissionDeniedError(`Only a Super Admin can ${action}.`);
}

export interface ProjectAccess {
  projectId: string;
  role: ProjectRole | null;
  isSuperAdmin: boolean;
  permissions: Set<Permission>;
  can: Record<AccessCheck, boolean>;
}

/** Everything the UI needs to show or hide actions (the server still checks every action). */
export async function getProjectAccess(db: Database, user: AppUser, projectId: string): Promise<ProjectAccess> {
  return withUserTransaction(db, user, async (tx) => {
    const checks = Object.entries(ACCESS_CHECKS).map(([k, fn]) => `app.${fn}($1::uuid) as "${k}"`).join(", ");
    const r = await tx.query<Record<string, unknown>>(
      `select app.is_super_admin() as super_admin,
              (select role::text from public.project_members where project_id = $1 and user_id = auth.uid()) as role,
              array(select p::text from unnest(enum_range(null::public.app_permission)) p where app.has_permission($1::uuid, p)) as permissions,
              ${checks}`,
      [projectId],
    );
    const row = r.rows[0] ?? {};
    const perms = ((row.permissions as string[] | null) ?? []).filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p));
    return {
      projectId,
      role: (row.role as ProjectRole | null) ?? null,
      isSuperAdmin: row.super_admin === true,
      permissions: new Set(perms),
      can: Object.fromEntries(Object.keys(ACCESS_CHECKS).map((k) => [k, row[k] === true])) as Record<AccessCheck, boolean>,
    };
  });
}
