/**
 * User management: users (Super Admin), project members (Manage Users), permission matrix
 * (Super Admin), audit log and security events. Every write is checked here and again by the
 * database (RLS + triggers app.protect_project_members / app.protect_user_profile).
 */
import { authProviderKind } from "@/lib/auth/config";
import { AuthError, createLocalUser, issueLocalResetToken, revokeLocalSessions } from "@/lib/auth/local-auth";
import { logSecurityEvent, NO_META, type RequestMeta } from "@/lib/auth/security-log";
import { supabaseCreateUser, supabaseRecoveryLink, supabaseSetBanned } from "@/lib/auth/supabase-admin";
import { databaseKind, withUserTransaction, type AppUser, type Database } from "@/lib/db";
import { normaliseEmail } from "@/lib/domain/security/password-policy";
import { isPermission, isProjectRole, matrixChangeError, PERMISSIONS, PROJECT_ROLES, type Permission, type ProjectRole } from "@/lib/domain/security/permissions";
import { BadRequestError } from "@/lib/services/import/request-validation";
import { PermissionDeniedError, requireAccess, requireSuperAdmin } from "./access-service";

const text = (v: unknown, what: string, max: number, required = true): string | null => {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
    if (required) throw new BadRequestError(`${what} is required.`);
    return null;
  }
  if (typeof v !== "string") throw new BadRequestError(`${what} must be text.`);
  const t = v.trim();
  if (t.length > max) throw new BadRequestError(`${what} must be at most ${max} characters.`);
  return t;
};

// ---------------------------------------------------------------- users (Super Admin)

export interface UserRow {
  id: string;
  email: string;
  fullName: string;
  jobTitle: string | null;
  isSuperAdmin: boolean;
  isActive: boolean;
  lastSignInAt: string | null;
  projects: { code: string; role: ProjectRole }[];
}

export async function listUsers(db: Database, user: AppUser): Promise<UserRow[]> {
  await requireSuperAdmin(db, user, "list users");
  const r = await withUserTransaction(db, user, (tx) =>
    tx.query<{ id: string; email: string; full_name: string; job_title: string | null; is_super_admin: boolean; is_active: boolean; projects: { code: string; role: ProjectRole }[] | null }>(
      `select p.id, p.email, p.full_name, p.job_title, p.is_super_admin, p.is_active,
              (select json_agg(json_build_object('code', pr.code, 'role', m.role) order by pr.code)
                 from public.project_members m join public.projects pr on pr.id = m.project_id where m.user_id = p.id) as projects
         from public.user_profiles p order by p.is_active desc, lower(p.full_name)`,
    ),
  );
  // Last sign-in is held by the auth server (owner access, read-only).
  const signIns = new Map((await db.query<{ id: string; at: string | null }>("select id, last_sign_in_at::text as at from auth.users").catch(() => ({ rows: [] as { id: string; at: string | null }[] }))).rows.map((x) => [x.id, x.at]));
  return r.rows.map((u) => ({ id: u.id, email: u.email, fullName: u.full_name, jobTitle: u.job_title, isSuperAdmin: u.is_super_admin, isActive: u.is_active, lastSignInAt: signIns.get(u.id) ?? null, projects: u.projects ?? [] }));
}

export interface CreatedUser {
  id: string;
  /** One-time set-password link when no initial password was given. */
  setPasswordLink: string | null;
}

export async function createUser(db: Database, user: AppUser, input: Record<string, unknown>, origin: string, meta: RequestMeta = NO_META): Promise<CreatedUser> {
  await requireSuperAdmin(db, user, "create users");
  const email = normaliseEmail(input.email);
  if (!email) throw new BadRequestError("Enter a valid e-mail address.");
  const fullName = text(input.fullName, "Full name", 120)!;
  const jobTitle = text(input.jobTitle, "Job title", 120, false);
  const password = typeof input.password === "string" && input.password ? input.password : null;
  const superAdmin = input.isSuperAdmin === true;

  if (authProviderKind() === "supabase") {
    const id = await supabaseCreateUser(email, fullName, password);
    // Local development database only; on Supabase the auth.users trigger created the profile.
    if (databaseKind() === "local") await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb) on conflict (id) do nothing", [id, email, JSON.stringify({ full_name: fullName })]);
    await withUserTransaction(db, user, (tx) => tx.query("update public.user_profiles set full_name = $2, job_title = $3, is_super_admin = $4 where id = $1", [id, fullName, jobTitle, superAdmin]));
    const setPasswordLink = password ? null : await supabaseRecoveryLink(email, origin);
    await logSecurityEvent(db, { event: "USER_CREATED", userId: id, email, details: { by: user.id, superAdmin, initialPassword: !!password } }, meta);
    return { id, setPasswordLink };
  }

  // Local: the auth user is created as the "auth server" (owner); the profile flags as the Super Admin.
  const result = await db.transaction(async (tx) => {
    const id = await createLocalUser(tx, { email, fullName, password });
    const token = password ? null : await issueLocalResetToken(tx, id);
    return { id, token };
  });
  await withUserTransaction(db, user, (tx) => tx.query("update public.user_profiles set job_title = $2, is_super_admin = $3 where id = $1", [result.id, jobTitle, superAdmin]));
  await logSecurityEvent(db, { event: "USER_CREATED", userId: result.id, email, details: { by: user.id, superAdmin, initialPassword: !!password } }, meta);
  return { id: result.id, setPasswordLink: result.token ? `${origin}/reset-password?token=${result.token}` : null };
}

export async function updateUser(db: Database, user: AppUser, userId: string, input: Record<string, unknown>, meta: RequestMeta = NO_META): Promise<void> {
  await requireSuperAdmin(db, user, "change users");
  const sets: string[] = [];
  const values: unknown[] = [userId];
  const changes: Record<string, unknown> = {};
  const set = (col: string, v: unknown) => {
    values.push(v);
    sets.push(`${col} = $${values.length}`);
    changes[col] = v;
  };
  if (input.fullName !== undefined) set("full_name", text(input.fullName, "Full name", 120));
  if (input.jobTitle !== undefined) set("job_title", text(input.jobTitle, "Job title", 120, false));
  if (input.isActive !== undefined) set("is_active", input.isActive === true);
  if (input.isSuperAdmin !== undefined) set("is_super_admin", input.isSuperAdmin === true);
  if (!sets.length) throw new BadRequestError("Nothing to change.");
  const n = await withUserTransaction(db, user, async (tx) => (await tx.query(`update public.user_profiles set ${sets.join(", ")} where id = $1`, values)).affectedRows ?? 0);
  if (n === 0) throw new BadRequestError("User not found.");
  if (input.isActive === false) {
    // A deactivated user loses access at once: sessions revoked (local) / sign-in blocked (Supabase).
    if (authProviderKind() === "local") await revokeLocalSessions(db, userId, "all", null, meta, user.id);
    else await supabaseSetBanned(userId, true);
  } else if (input.isActive === true && authProviderKind() === "supabase") {
    await supabaseSetBanned(userId, false);
  }
  await logSecurityEvent(db, { event: "USER_UPDATED", userId, details: { by: user.id, ...changes } }, meta);
}

/** Set-password link for a user (Super Admin) – e.g. a forgotten password or a new account. */
export async function issueResetLink(db: Database, user: AppUser, userId: string, origin: string, meta: RequestMeta = NO_META): Promise<string> {
  await requireSuperAdmin(db, user, "issue password reset links");
  const u = (await db.query<{ email: string; is_active: boolean }>("select email, is_active from public.user_profiles where id = $1", [userId])).rows[0];
  if (!u) throw new BadRequestError("User not found.");
  if (!u.is_active) throw new BadRequestError("Activate the user first.");
  const link = authProviderKind() === "supabase" ? await supabaseRecoveryLink(u.email, origin) : `${origin}/reset-password?token=${await issueLocalResetToken(db, userId)}`;
  await logSecurityEvent(db, { event: "PASSWORD_RESET_REQUESTED", userId, email: u.email, details: { by: user.id, adminIssued: true } }, meta);
  return link;
}

// ---------------------------------------------------------------- project members (Manage Users)

export interface MemberRow {
  userId: string;
  email: string;
  fullName: string;
  isActive: boolean;
  role: ProjectRole;
  updatedAt: string;
}

export async function listMembers(db: Database, user: AppUser, projectId: string): Promise<MemberRow[]> {
  await requireAccess(db, user, projectId, "view", "list project members");
  const r = await withUserTransaction(db, user, (tx) =>
    tx.query<{ user_id: string; email: string | null; full_name: string | null; is_active: boolean | null; role: ProjectRole; updated_at: string }>(
      `select m.user_id, p.email, p.full_name, p.is_active, m.role, m.updated_at::text
         from public.project_members m left join public.user_profiles p on p.id = m.user_id
        where m.project_id = $1 order by m.role, lower(p.full_name)`,
      [projectId],
    ),
  );
  return r.rows.map((m) => ({ userId: m.user_id, email: m.email ?? "", fullName: m.full_name ?? "(profile not visible)", isActive: m.is_active ?? false, role: m.role, updatedAt: m.updated_at }));
}

const role = (v: unknown): ProjectRole => {
  if (!isProjectRole(v)) throw new BadRequestError(`Unknown role. Use one of: ${PROJECT_ROLES.join(", ")}.`);
  return v;
};

export async function addMember(db: Database, user: AppUser, projectId: string, input: Record<string, unknown>): Promise<void> {
  await requireAccess(db, user, projectId, "manageUsers", "add project member");
  const email = normaliseEmail(input.email);
  if (!email) throw new BadRequestError("Enter a valid e-mail address.");
  const r = role(input.role);
  // Looked up by the server (the user may not be visible to the manager yet); only the id is used.
  const target = (await db.query<{ id: string; is_active: boolean }>("select id, is_active from public.user_profiles where lower(email) = $1", [email])).rows[0];
  if (!target) throw new BadRequestError("No user with this e-mail address. A Super Admin creates user accounts.");
  if (!target.is_active) throw new BadRequestError("This user is deactivated.");
  await withUserTransaction(db, user, async (tx) => {
    const exists = await tx.query("select 1 from public.project_members where project_id = $1 and user_id = $2", [projectId, target.id]);
    if (exists.rows.length) throw new BadRequestError("This user is already a member of the project.");
    await tx.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, $3)", [projectId, target.id, r]);
  });
}

export async function changeMemberRole(db: Database, user: AppUser, projectId: string, userId: string, newRole: unknown): Promise<void> {
  await requireAccess(db, user, projectId, "manageUsers", "change project role");
  const r = role(newRole);
  const n = await withUserTransaction(db, user, async (tx) => (await tx.query("update public.project_members set role = $3 where project_id = $1 and user_id = $2 and role <> $3", [projectId, userId, r])).affectedRows ?? 0);
  if (n === 0) throw new BadRequestError("Member not found or the role is unchanged.");
}

export async function removeMember(db: Database, user: AppUser, projectId: string, userId: string): Promise<void> {
  await requireAccess(db, user, projectId, "manageUsers", "remove project member");
  const n = await withUserTransaction(db, user, async (tx) => (await tx.query("delete from public.project_members where project_id = $1 and user_id = $2", [projectId, userId])).affectedRows ?? 0);
  if (n === 0) throw new BadRequestError("Member not found.");
}

// ---------------------------------------------------------------- permission matrix

export type PermissionMatrix = Record<ProjectRole, Record<Permission, boolean>>;

export async function getPermissionMatrix(db: Database, user: AppUser): Promise<PermissionMatrix> {
  const r = await withUserTransaction(db, user, (tx) => tx.query<{ role: string; permission: string; granted: boolean }>("select role::text, permission::text, granted from public.role_permissions"));
  const m = Object.fromEntries(PROJECT_ROLES.map((ro) => [ro, Object.fromEntries(PERMISSIONS.map((p) => [p, false]))])) as PermissionMatrix;
  for (const row of r.rows) if (isProjectRole(row.role) && isPermission(row.permission)) m[row.role][row.permission] = row.granted;
  return m;
}

export async function setRolePermission(db: Database, user: AppUser, input: Record<string, unknown>): Promise<void> {
  await requireSuperAdmin(db, user, "change the permission matrix");
  const r = role(input.role);
  if (!isPermission(input.permission)) throw new BadRequestError("Unknown permission.");
  if (typeof input.granted !== "boolean") throw new BadRequestError("granted must be true or false.");
  const err = matrixChangeError(r, input.permission, input.granted);
  if (err) throw new BadRequestError(err);
  await withUserTransaction(db, user, (tx) => tx.query("update public.role_permissions set granted = $3, updated_by = auth.uid() where role = $1 and permission = $2", [r, input.permission, input.granted]));
}

// ---------------------------------------------------------------- audit log and security events

export interface AuditFilter {
  projectId?: string | null;
  userId?: string | null;
  table?: string | null;
  action?: string | null;
  from?: string | null;
  to?: string | null;
  limit?: number;
}

export interface AuditEntry {
  id: number;
  changedAt: string;
  user: string | null;
  userId: string | null;
  action: string;
  projectCode: string | null;
  table: string;
  recordId: string;
  changedFields: string[] | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RLS: a Super Admin sees everything, a member sees the history of their projects. */
export async function listAuditLog(db: Database, user: AppUser, f: AuditFilter): Promise<AuditEntry[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    where.push(sql.replace("?", `$${values.length}`));
  };
  if (f.projectId) {
    if (!UUID.test(f.projectId)) throw new BadRequestError("Invalid project.");
    add("a.project_id = ?", f.projectId);
  }
  if (f.userId) {
    if (!UUID.test(f.userId)) throw new BadRequestError("Invalid user.");
    add("a.changed_by = ?", f.userId);
  }
  if (f.table) {
    if (!/^[a-z_]{1,63}$/.test(f.table)) throw new BadRequestError("Invalid table.");
    add("a.table_name = ?", f.table);
  }
  if (f.action) {
    if (!["INSERT", "UPDATE", "DELETE"].includes(f.action)) throw new BadRequestError("Invalid action.");
    add("a.action = ?", f.action);
  }
  if (f.from) {
    if (!ISO.test(f.from)) throw new BadRequestError("Invalid from date.");
    add("a.changed_at >= ?::date", f.from);
  }
  if (f.to) {
    if (!ISO.test(f.to)) throw new BadRequestError("Invalid to date.");
    add("a.changed_at < ?::date + 1", f.to);
  }
  const limit = Math.min(Math.max(Math.trunc(f.limit ?? 200), 1), 1000);
  const r = await withUserTransaction(db, user, (tx) =>
    tx.query<{ id: string; changed_at: string; full_name: string | null; email: string | null; changed_by: string | null; action: string; code: string | null; table_name: string; record_id: string; changed_fields: string[] | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null }>(
      `select a.id::text, a.changed_at::text, u.full_name, u.email, a.changed_by, a.action, p.code, a.table_name, a.record_id, a.changed_fields, a.old_data, a.new_data
         from public.audit_log a
         left join public.user_profiles u on u.id = a.changed_by
         left join public.projects p on p.id = a.project_id
        ${where.length ? `where ${where.join(" and ")}` : ""}
        order by a.id desc limit ${limit}`,
      values,
    ),
  );
  return r.rows.map((a) => ({
    id: Number(a.id),
    changedAt: a.changed_at,
    user: a.full_name ?? a.email,
    userId: a.changed_by,
    action: a.action,
    projectCode: a.code,
    table: a.table_name,
    recordId: a.record_id,
    changedFields: a.changed_fields,
    oldData: a.old_data,
    newData: a.new_data,
  }));
}

export async function auditTables(db: Database, user: AppUser): Promise<string[]> {
  const r = await withUserTransaction(db, user, (tx) => tx.query<{ t: string }>("select distinct table_name as t from public.audit_log order by 1"));
  return r.rows.map((x) => x.t);
}

export interface SecurityEventRow {
  id: number;
  at: string;
  event: string;
  success: boolean;
  email: string | null;
  user: string | null;
  projectCode: string | null;
  ip: string | null;
  details: Record<string, unknown> | null;
}

/** RLS: own events, or all for a Super Admin. */
export async function listSecurityEvents(db: Database, user: AppUser, limit = 200): Promise<SecurityEventRow[]> {
  const r = await withUserTransaction(db, user, (tx) =>
    tx.query<{ id: string; created_at: string; event: string; success: boolean; email: string | null; full_name: string | null; code: string | null; ip_address: string | null; details: Record<string, unknown> | null }>(
      `select e.id::text, e.created_at::text, e.event, e.success, e.email, u.full_name, p.code, e.ip_address, e.details
         from public.security_events e
         left join public.user_profiles u on u.id = e.user_id
         left join public.projects p on p.id = e.project_id
        order by e.id desc limit $1`,
      [Math.min(Math.max(Math.trunc(limit), 1), 1000)],
    ),
  );
  return r.rows.map((e) => ({ id: Number(e.id), at: e.created_at, event: e.event, success: e.success, email: e.email, user: e.full_name, projectCode: e.code, ip: e.ip_address, details: e.details }));
}

export { AuthError, PermissionDeniedError };
