/**
 * Roles and permissions (pure). The database (role_permissions + app.has_permission) is the
 * authority; these constants mirror its defaults for the UI and for validation before writing.
 */
export const PERMISSIONS = ["VIEW_PROJECT", "IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EDIT_BASELINE", "APPROVE_REPORTS", "MANAGE_USERS", "EXPORT_DATA"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_INFO: Record<Permission, { label: string; description: string }> = {
  VIEW_PROJECT: { label: "View Project", description: "See the project, its dashboards and reports (always granted to a member)." },
  IMPORT_SCHEDULE: { label: "Import Schedule", description: "Import Excel / P6 schedules (also writes the imported activities and progress)." },
  UPDATE_PROGRESS: { label: "Update Progress", description: "Progress, manpower, installed quantities, workfront and daily site records." },
  EDIT_ACTIVITIES: { label: "Edit Activities", description: "Activities, logic, WBS, master data, calendars, schedule versions, weighting set-up." },
  EDIT_BASELINE: { label: "Edit Baseline", description: "Baselines, CPM settings, logic exceptions, weighting approval, reopening site records." },
  APPROVE_REPORTS: { label: "Approve Reports", description: "Review and approve report revisions (never one's own; reviewer ≠ approver)." },
  MANAGE_USERS: { label: "Manage Users", description: "Add, change and remove project members (no self-change, no role above one's own permissions)." },
  EXPORT_DATA: { label: "Export Data", description: "Excel and PDF exports." },
};

/** Project roles that can be assigned (Super Admin is a user flag, not a project role). */
export const PROJECT_ROLES = ["PROJECT_DIRECTOR", "PROJECT_MANAGER", "PLANNING_MANAGER", "PROJECT_PLANNER", "DISCIPLINE_ENGINEER", "PMC", "CLIENT", "VIEWER"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const ROLE_LABEL: Record<ProjectRole | "SUPER_ADMIN", string> = {
  SUPER_ADMIN: "Super Admin",
  PROJECT_DIRECTOR: "Project Director",
  PROJECT_MANAGER: "Project Manager",
  PLANNING_MANAGER: "Planning Manager",
  PROJECT_PLANNER: "Project Planner",
  DISCIPLINE_ENGINEER: "Discipline Engineer",
  PMC: "PMC",
  CLIENT: "Client",
  VIEWER: "Viewer",
};

/** Roles that can only ever read (and, for Client, export): enforced by a database check. */
export const READ_ONLY_ROLES: readonly ProjectRole[] = ["CLIENT", "VIEWER"];
const READ_ONLY_ALLOWED: readonly Permission[] = ["VIEW_PROJECT", "EXPORT_DATA"];

/** Default matrix (same as the migration 20261218000200). */
export const DEFAULT_ROLE_PERMISSIONS: Record<ProjectRole, readonly Permission[]> = {
  PROJECT_DIRECTOR: ["VIEW_PROJECT", "APPROVE_REPORTS", "MANAGE_USERS", "EXPORT_DATA"],
  PROJECT_MANAGER: ["VIEW_PROJECT", "APPROVE_REPORTS", "MANAGE_USERS", "EXPORT_DATA"],
  PLANNING_MANAGER: ["VIEW_PROJECT", "IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EDIT_BASELINE", "APPROVE_REPORTS", "EXPORT_DATA"],
  PROJECT_PLANNER: ["VIEW_PROJECT", "IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EXPORT_DATA"],
  DISCIPLINE_ENGINEER: ["VIEW_PROJECT", "UPDATE_PROGRESS", "EXPORT_DATA"],
  PMC: ["VIEW_PROJECT", "EXPORT_DATA"],
  CLIENT: ["VIEW_PROJECT", "EXPORT_DATA"],
  VIEWER: ["VIEW_PROJECT"],
};

export const isPermission = (v: unknown): v is Permission => typeof v === "string" && (PERMISSIONS as readonly string[]).includes(v);
export const isProjectRole = (v: unknown): v is ProjectRole => typeof v === "string" && (PROJECT_ROLES as readonly string[]).includes(v);

/** Why a change of the permission matrix is not allowed (null = allowed). Mirrors the DB checks. */
export function matrixChangeError(role: ProjectRole, permission: Permission, granted: boolean): string | null {
  if (permission === "VIEW_PROJECT" && !granted) return "View Project is always granted to every role.";
  if (granted && READ_ONLY_ROLES.includes(role) && !READ_ONLY_ALLOWED.includes(permission)) return `${ROLE_LABEL[role]} is a read-only role: it cannot receive ${PERMISSION_INFO[permission].label}.`;
  return null;
}

/**
 * Whether someone holding `granterPermissions` may assign `role` (whose permissions are
 * `rolePermissions`): no privilege escalation, Super Admin excepted. Mirrors app.protect_project_members.
 */
export function canAssignRole(granter: { isSuperAdmin: boolean; permissions: ReadonlySet<Permission> }, rolePermissions: readonly Permission[]): { ok: boolean; missing: Permission[] } {
  if (granter.isSuperAdmin) return { ok: true, missing: [] };
  if (!granter.permissions.has("MANAGE_USERS")) return { ok: false, missing: ["MANAGE_USERS"] };
  const missing = rolePermissions.filter((p) => !granter.permissions.has(p));
  return { ok: missing.length === 0, missing };
}
