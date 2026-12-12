/**
 * Phase 9 – security: unauthorised access, baseline changes, imports without permission,
 * privilege escalation, permission matrix, authentication (hashing, sessions, reset, lockout),
 * audit log content and the service role key never reaching browser code.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword, hashToken, verifyPassword } from "@/lib/auth/crypto";
import {
  AuthError,
  changeLocalPassword,
  createLocalUser,
  requestLocalPasswordReset,
  resetLocalPassword,
  revokeLocalSessions,
  signInLocal,
  validateLocalSession,
} from "@/lib/auth/local-auth";
import { NO_META } from "@/lib/auth/security-log";
import type { AppUser, Database } from "@/lib/db/types";
import { inspectFile, commitImport, previewImport, type ImportRequest } from "@/lib/services/import/import-service";
import { getProjectAccess, hasAccess, PermissionDeniedError, requireAccess } from "@/lib/services/security/access-service";
import { addMember, changeMemberRole, listAuditLog, setRolePermission, updateUser } from "@/lib/services/security/user-admin-service";
import { asUser, createTestDb } from "./helpers/harness";
import { createProjectFixture, expectDbError, insertActivity, type ProjectFixture } from "./helpers/fixtures";

const ROLES = ["PROJECT_DIRECTOR", "PROJECT_MANAGER", "PLANNING_MANAGER", "PROJECT_PLANNER", "DISCIPLINE_ENGINEER", "PMC", "CLIENT", "VIEWER"] as const;
type Role = (typeof ROLES)[number];
const uid = (n: number) => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`;
const appUser = (id: string, name: string): AppUser => ({ id, name, email: `${name.toLowerCase().replace(/\W+/g, ".")}@sec.test`, roleLabel: name });

const users = Object.fromEntries(ROLES.map((r, i) => [r, appUser(uid(i + 1), r)])) as Record<Role, AppUser>;
const superAdmin = appUser(uid(20), "Super Admin");
const outsider = appUser(uid(21), "Outsider");
const deactivated = appUser(uid(22), "Deactivated Planner");

let pg: PGlite;
let db: Database;
let a: ProjectFixture;
let b: ProjectFixture;
let baselineId: string;
let lockedBaselineId: string;

const SAMPLE = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Import_Sample_Data.xlsx"));

beforeAll(async () => {
  pg = await createTestDb();
  db = pg as unknown as Database;
  for (const u of [...Object.values(users), superAdmin, outsider, deactivated]) {
    await pg.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)", [u.id, u.email, JSON.stringify({ full_name: u.name })]);
  }
  await pg.query("update public.user_profiles set is_super_admin = true where id = $1", [superAdmin.id]);
  a = await createProjectFixture(pg, "SEC-A");
  b = await createProjectFixture(pg, "SEC-B");
  await insertActivity(pg, a, "A-1");
  await insertActivity(pg, b, "B-1");
  for (const r of ROLES) await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, $3)", [a.projectId, users[r].id, r]);
  await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PROJECT_PLANNER')", [a.projectId, deactivated.id]);
  await pg.query("update public.user_profiles set is_active = false where id = $1", [deactivated.id]);
  const bl = async (version: number) =>
    (await pg.query<{ id: string }>(`insert into public.schedule_baselines (project_id, baseline_type, version, name, data_date) values ($1, 'ORIGINAL', $2::int, 'BL v' || $2::int::text, '2026-01-31') returning id`, [a.projectId, version])).rows[0]!.id;
  baselineId = await bl(1);
  lockedBaselineId = await bl(2);
  await pg.query("update public.schedule_baselines set is_locked = true, locked_at = now(), status = 'APPROVED', approved_at = now() where id = $1", [lockedBaselineId]);
}, 180_000);

afterAll(async () => {
  await pg.close();
});

const asRole = <T>(u: AppUser, fn: () => Promise<T>) => asUser(pg, u.id, fn);
const countIn = (u: AppUser, table: string, projectId: string) =>
  asRole(u, async () => (await pg.query<{ n: number }>(`select count(*)::int n from public.${table} where project_id = $1`, [projectId])).rows[0]!.n);

describe("unauthorised access", () => {
  it("an outsider, a member of another project and a deactivated user see no project data", async () => {
    for (const table of ["projects", "activities", "wbs", "schedule_baselines", "project_members"]) {
      const col = table === "projects" ? "id" : "project_id";
      const n = (u: AppUser) => asRole(u, async () => (await pg.query<{ n: number }>(`select count(*)::int n from public.${table} where ${col} = $1`, [a.projectId])).rows[0]!.n);
      expect(await n(outsider), `${table} outsider`).toBe(0);
      expect(await n(deactivated), `${table} deactivated`).toBe(0);
      expect(await n(users.VIEWER), `${table} viewer`).toBeGreaterThan(0);
    }
    expect(await countIn(users.PROJECT_PLANNER, "activities", b.projectId)).toBe(0);
  });

  it("anonymous requests see nothing", async () => {
    await pg.exec("set role anon");
    try {
      for (const table of ["projects", "activities", "user_profiles", "audit_log", "security_events"]) {
        const r = await pg.query<{ n: number }>(`select count(*)::int n from public.${table}`).catch(() => ({ rows: [{ n: 0 }] }));
        expect(r.rows[0]!.n, table).toBe(0);
      }
    } finally {
      await pg.exec("reset role");
    }
  });

  it("nobody writes into a project they are not a member of (even with write roles elsewhere)", async () => {
    await expectDbError(asRole(users.PLANNING_MANAGER, () => pg.query("update public.activities set activity_name = 'x' where project_id = $1 returning id", [b.projectId]).then((r) => { if (r.rows.length === 0) throw new Error("PERMISSION_DENIED: no rows"); })), /PERMISSION_DENIED/);
    await expectDbError(asRole(outsider, () => pg.query("insert into public.wbs (project_id, code, name) values ($1, 'X', 'x')", [a.projectId])), /row-level security/);
  });

  it("server checks deny and record ACCESS_DENIED", async () => {
    await expect(requireAccess(db, outsider, a.projectId, "view", "test")).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(requireAccess(db, deactivated, a.projectId, "updateProgress", "test")).rejects.toBeInstanceOf(PermissionDeniedError);
    const ev = await pg.query<{ n: number }>("select count(*)::int n from public.security_events where event = 'ACCESS_DENIED' and user_id = $1 and project_id = $2", [outsider.id, a.projectId]);
    expect(ev.rows[0]!.n).toBe(1);
  });

  it("the default permission matrix applies per role (server = database)", async () => {
    const expected: Record<Role, string[]> = {
      PROJECT_DIRECTOR: ["VIEW_PROJECT", "APPROVE_REPORTS", "MANAGE_USERS", "EXPORT_DATA"],
      PROJECT_MANAGER: ["VIEW_PROJECT", "APPROVE_REPORTS", "MANAGE_USERS", "EXPORT_DATA"],
      PLANNING_MANAGER: ["VIEW_PROJECT", "IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EDIT_BASELINE", "APPROVE_REPORTS", "EXPORT_DATA"],
      PROJECT_PLANNER: ["VIEW_PROJECT", "IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EXPORT_DATA"],
      DISCIPLINE_ENGINEER: ["VIEW_PROJECT", "UPDATE_PROGRESS", "EXPORT_DATA"],
      PMC: ["VIEW_PROJECT", "EXPORT_DATA"],
      CLIENT: ["VIEW_PROJECT", "EXPORT_DATA"],
      VIEWER: ["VIEW_PROJECT"],
    };
    for (const r of ROLES) {
      const access = await getProjectAccess(db, users[r], a.projectId);
      expect([...access.permissions].sort(), r).toEqual([...expected[r]].sort());
      expect(access.role).toBe(r);
    }
    const sa = await getProjectAccess(db, superAdmin, a.projectId);
    expect(sa.isSuperAdmin).toBe(true);
    expect(sa.permissions.size).toBe(8);
    expect((await getProjectAccess(db, outsider, a.projectId)).permissions.size).toBe(0);
  });
});

describe("baseline changes", () => {
  const rename = (u: AppUser, id: string) =>
    asRole(u, async () => (await pg.query(`update public.schedule_baselines set name = 'renamed by test' where id = $1`, [id])).affectedRows ?? 0);
  const create = (u: AppUser, version: number) =>
    asRole(u, () => pg.query(`insert into public.schedule_baselines (project_id, baseline_type, version, name, data_date) values ($1, 'REVISED', $2, 'Revised', '2026-02-28')`, [a.projectId, version]));

  it("only Edit Baseline (Planning Manager) or a Super Admin creates or edits baselines", async () => {
    for (const r of ["PROJECT_DIRECTOR", "PROJECT_MANAGER", "PROJECT_PLANNER", "DISCIPLINE_ENGINEER", "PMC", "CLIENT", "VIEWER"] as const) {
      expect(await rename(users[r], baselineId), r).toBe(0); // RLS: row not updatable
      await expectDbError(create(users[r], 10 + ROLES.indexOf(r)), /row-level security/);
    }
    await expectDbError(create(outsider, 30), /row-level security/);
    expect(await rename(users.PLANNING_MANAGER, baselineId)).toBe(1);
    await create(users.PLANNING_MANAGER, 40);
    await create(superAdmin, 41);
  });

  it("a locked baseline cannot be changed or deleted, even by a Planning Manager or Super Admin", async () => {
    await expectDbError(rename(users.PLANNING_MANAGER, lockedBaselineId), /BASELINE_LOCKED/);
    await expectDbError(rename(superAdmin, lockedBaselineId), /BASELINE_LOCKED/);
    await expectDbError(asRole(users.PLANNING_MANAGER, () => pg.query("delete from public.schedule_baselines where id = $1", [lockedBaselineId])), /BASELINE_LOCKED/);
  });

  it("revoking Edit Baseline from the Planning Manager takes effect at once", async () => {
    await setRolePermission(db, superAdmin, { role: "PLANNING_MANAGER", permission: "EDIT_BASELINE", granted: false });
    try {
      expect(await rename(users.PLANNING_MANAGER, baselineId)).toBe(0);
      expect(await hasAccess(db, users.PLANNING_MANAGER, a.projectId, "editBaseline")).toBe(false);
    } finally {
      await setRolePermission(db, superAdmin, { role: "PLANNING_MANAGER", permission: "EDIT_BASELINE", granted: true });
    }
    expect(await hasAccess(db, users.PLANNING_MANAGER, a.projectId, "editBaseline")).toBe(true);
  });
});

describe("schedule import without permission", () => {
  async function request(): Promise<ImportRequest> {
    const info = await inspectFile("sample.xlsx", SAMPLE);
    return {
      projectId: b.projectId,
      dataDate: "2026-06-30",
      mode: "INITIAL_IMPORT",
      fileName: "OG_EPC_P6_Import_Sample_Data.xlsx",
      selections: info.sheets.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
    };
  }

  it("Discipline Engineer, PMC, Client, Viewer, PM and Director cannot create import batches (RLS)", async () => {
    for (const r of ["PROJECT_DIRECTOR", "PROJECT_MANAGER", "DISCIPLINE_ENGINEER", "PMC", "CLIENT", "VIEWER"] as const) {
      await expectDbError(asRole(users[r], () => pg.query("insert into public.import_batches (project_id, source_type, target, status) values ($1, 'EXCEL', 'CURRENT_SCHEDULE', 'PENDING')", [a.projectId])), /row-level security/);
      expect(await hasAccess(db, users[r], a.projectId, "importSchedule"), r).toBe(false);
    }
    await asRole(users.PROJECT_PLANNER, () => pg.query("insert into public.import_batches (project_id, source_type, target, status) values ($1, 'EXCEL', 'CURRENT_SCHEDULE', 'PENDING')", [a.projectId]));
  });

  it("an import commit without Import Schedule leaves no data, and the server refuses first", async () => {
    for (const r of ["DISCIPLINE_ENGINEER", "CLIENT"] as const) {
      await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, $3) on conflict do nothing", [b.projectId, users[r].id, r]);
    }
    const req = await request();
    await expect(requireAccess(db, users.DISCIPLINE_ENGINEER, b.projectId, "importSchedule", "import commit")).rejects.toThrow(/Import Schedule/);
    const preview = await previewImport(db, users.CLIENT, req, SAMPLE);
    const result = await commitImport(db, users.CLIENT, req, SAMPLE, preview.stateToken);
    expect(result.ok).toBe(false);
    for (const table of ["activities", "import_batches", "import_rows"]) {
      const n = (await pg.query<{ n: number }>(`select count(*)::int n from public.${table} where project_id = $1`, [b.projectId])).rows[0]!.n;
      expect(n, table).toBe(table === "activities" ? 1 : 0); // only the fixture activity
    }
  });

  it("raw import rows (P6 / Excel source data) cannot be altered even by an importer", async () => {
    const batch = (await pg.query<{ id: string }>("insert into public.import_batches (project_id, source_type, target, status) values ($1, 'EXCEL', 'CURRENT_SCHEDULE', 'PENDING') returning id", [a.projectId])).rows[0]!.id;
    await pg.query("insert into public.import_rows (project_id, import_batch_id, sheet_name, row_number, record_type, action, raw) values ($1, $2, 'S', 2, 'ACTIVITY', 'INSERT', '{}'::jsonb)", [a.projectId, batch]);
    // No update / delete policy: nothing is changed through the API roles ...
    expect(await asRole(users.PLANNING_MANAGER, async () => (await pg.query("update public.import_rows set raw = '{\"x\":1}'::jsonb where import_batch_id = $1", [batch])).affectedRows)).toBe(0);
    expect(await asRole(superAdmin, async () => (await pg.query("delete from public.import_rows where import_batch_id = $1", [batch])).affectedRows)).toBe(0);
    // ... and the append-only trigger stops even the database owner.
    await expectDbError(pg.query("update public.import_rows set raw = '{\"x\":1}'::jsonb where import_batch_id = $1", [batch]), /./);
    expect((await pg.query<{ raw: unknown }>("select raw from public.import_rows where import_batch_id = $1", [batch])).rows[0]!.raw).toEqual({});
  });
});

describe("privilege escalation", () => {
  it("a Project Manager cannot grant roles holding permissions they do not have", async () => {
    await expect(addMember(db, users.PROJECT_MANAGER, a.projectId, { email: outsider.email, role: "PLANNING_MANAGER" })).rejects.toThrow(/permissions you do not hold/);
    await addMember(db, users.PROJECT_MANAGER, a.projectId, { email: outsider.email, role: "CLIENT" });
    await expect(changeMemberRole(db, users.PROJECT_MANAGER, a.projectId, outsider.id, "PROJECT_PLANNER")).rejects.toThrow(/permissions you do not hold/);
    await asRole(users.PROJECT_MANAGER, () => pg.query("delete from public.project_members where project_id = $1 and user_id = $2", [a.projectId, outsider.id]));
  });

  it("a Project Manager cannot change or remove a member whose role holds more", async () => {
    await expect(changeMemberRole(db, users.PROJECT_MANAGER, a.projectId, users.PLANNING_MANAGER.id, "VIEWER")).rejects.toThrow(/permissions you do not hold/);
    await expectDbError(asRole(users.PROJECT_MANAGER, () => pg.query("delete from public.project_members where project_id = $1 and user_id = $2", [a.projectId, users.PLANNING_MANAGER.id])), /PERMISSION_DENIED/);
  });

  it("nobody changes their own role; non-managers cannot add members", async () => {
    await expectDbError(asRole(users.PROJECT_MANAGER, () => pg.query("update public.project_members set role = 'PROJECT_DIRECTOR' where project_id = $1 and user_id = $2", [a.projectId, users.PROJECT_MANAGER.id])), /own project role/);
    await expect(addMember(db, users.PLANNING_MANAGER, a.projectId, { email: outsider.email, role: "VIEWER" })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expectDbError(asRole(users.PROJECT_PLANNER, () => pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'VIEWER')", [a.projectId, outsider.id])), /row-level security/);
  });

  it("only a Super Admin changes the permission matrix or user flags; guardrails hold", async () => {
    await expect(setRolePermission(db, users.PROJECT_DIRECTOR, { role: "VIEWER", permission: "EXPORT_DATA", granted: true })).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(await asRole(users.PROJECT_MANAGER, async () => (await pg.query("update public.role_permissions set granted = true where role = 'CLIENT' and permission = 'EDIT_BASELINE'")).affectedRows)).toBe(0);
    await expectDbError(pg.query("update public.role_permissions set granted = true where role = 'CLIENT' and permission = 'EDIT_BASELINE'"), /check/);
    await expect(setRolePermission(db, superAdmin, { role: "PMC", permission: "VIEW_PROJECT", granted: false })).rejects.toThrow(/always granted/);
    await expectDbError(asRole(users.PROJECT_PLANNER, () => pg.query("update public.user_profiles set is_super_admin = true where id = $1", [users.PROJECT_PLANNER.id])), /only a Super Admin/);
    await expect(updateUser(db, users.PROJECT_MANAGER, users.VIEWER.id, { isActive: false })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(updateUser(db, superAdmin, superAdmin.id, { isActive: false })).rejects.toThrow(/own account/);
  });

  it("only a Super Admin creates projects", async () => {
    await expectDbError(asRole(users.PROJECT_DIRECTOR, () => pg.query("insert into public.projects (code, name, start_date, planned_finish_date, created_by) values ('X1', 'x', '2026-01-01', '2026-12-31', $1)", [users.PROJECT_DIRECTOR.id])), /row-level security/);
    await asRole(superAdmin, () => pg.query("insert into public.projects (code, name, start_date, planned_finish_date, created_by) values ('X2', 'x', '2026-01-01', '2026-12-31', $1)", [superAdmin.id]));
  });
});

describe("authentication (local Supabase Auth stand-in)", () => {
  const email = "auth.user@sec.test";
  const password = "Correct-horse-42";
  let userId: string;

  beforeAll(async () => {
    userId = await db.transaction((tx) => createLocalUser(tx, { email, fullName: "Auth User", password }));
  });

  it("stores only a salted scrypt hash, never the plain password", async () => {
    const row = (await pg.query<{ encrypted_password: string }>("select encrypted_password from auth.users where id = $1", [userId])).rows[0]!;
    expect(row.encrypted_password).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(row.encrypted_password).not.toContain(password);
    expect(await verifyPassword(password, row.encrypted_password)).toBe(true);
    expect(await verifyPassword("wrong-password-1", row.encrypted_password)).toBe(false);
    expect(await hashPassword(password)).not.toBe(row.encrypted_password); // random salt
    const dump = JSON.stringify((await pg.query("select * from public.security_events")).rows);
    expect(dump).not.toContain(password);
  });

  it("signs in, validates the session from its token (hash stored only) and signs out", async () => {
    await expect(signInLocal(db, email, "wrong-password-1", NO_META)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(signInLocal(db, "nobody@sec.test", password, NO_META)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS", message: "Invalid e-mail or password." });
    const s = await signInLocal(db, email.toUpperCase(), password, NO_META);
    const stored = await pg.query<{ token_hash: string }>("select token_hash from auth.local_sessions where id = $1", [s.sessionId]);
    expect(stored.rows[0]!.token_hash).toBe(hashToken(s.token));
    expect(stored.rows[0]!.token_hash).not.toBe(s.token);
    expect(await validateLocalSession(db, s.token)).toEqual({ userId, sessionId: s.sessionId });
    expect(await validateLocalSession(db, "forged-token")).toBeNull();
    await revokeLocalSessions(db, userId, s.sessionId, null, NO_META);
    expect(await validateLocalSession(db, s.token)).toBeNull();
  });

  it("expired and idle sessions are rejected; deactivation ends sessions", async () => {
    const s1 = await signInLocal(db, email, password, NO_META);
    await pg.query("update auth.local_sessions set idle_expires_at = now() - interval '1 minute' where id = $1", [s1.sessionId]);
    expect(await validateLocalSession(db, s1.token)).toBeNull();
    const s2 = await signInLocal(db, email, password, NO_META);
    await pg.query("update auth.local_sessions set expires_at = now() - interval '1 minute' where id = $1", [s2.sessionId]);
    expect(await validateLocalSession(db, s2.token)).toBeNull();
    const s3 = await signInLocal(db, email, password, NO_META);
    await updateUser(db, superAdmin, userId, { isActive: false });
    expect(await validateLocalSession(db, s3.token)).toBeNull();
    await expect(signInLocal(db, email, password, NO_META)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await updateUser(db, superAdmin, userId, { isActive: true });
  });

  it("password reset: no enumeration, single use, expiry, all sessions revoked", async () => {
    expect(await requestLocalPasswordReset(db, "unknown@sec.test", NO_META)).toBeNull();
    const session = await signInLocal(db, email, password, NO_META);
    const r = (await requestLocalPasswordReset(db, email, NO_META))!;
    const stored = await pg.query<{ token_hash: string }>("select token_hash from auth.local_password_resets where user_id = $1", [userId]);
    expect(stored.rows.map((x) => x.token_hash)).toContain(hashToken(r.token));
    await expect(resetLocalPassword(db, r.token, "short1", NO_META)).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await resetLocalPassword(db, r.token, "New-password-2027", NO_META);
    await expect(resetLocalPassword(db, r.token, "Another-pass-2028", NO_META)).rejects.toMatchObject({ code: "INVALID_TOKEN" });
    expect(await validateLocalSession(db, session.token)).toBeNull();
    const old = (await requestLocalPasswordReset(db, email, NO_META))!;
    await pg.query("update auth.local_password_resets set expires_at = now() - interval '1 second' where token_hash = $1", [hashToken(old.token)]);
    await expect(resetLocalPassword(db, old.token, "Another-pass-2028", NO_META)).rejects.toBeInstanceOf(AuthError);
    await signInLocal(db, email, "New-password-2027", NO_META);
  });

  it("change password needs the current password and signs out other sessions", async () => {
    const s1 = await signInLocal(db, email, "New-password-2027", NO_META);
    const s2 = await signInLocal(db, email, "New-password-2027", NO_META);
    await expect(changeLocalPassword(db, userId, "not-current-1", "Third-password-99", s1.sessionId, NO_META)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await changeLocalPassword(db, userId, "New-password-2027", "Third-password-99", s1.sessionId, NO_META);
    expect(await validateLocalSession(db, s1.token)).not.toBeNull();
    expect(await validateLocalSession(db, s2.token)).toBeNull();
  });

  it("locks the account after 5 failed attempts within 15 minutes", async () => {
    const lockEmail = "lock.me@sec.test";
    await db.transaction((tx) => createLocalUser(tx, { email: lockEmail, fullName: "Lock Me", password }));
    for (let i = 0; i < 5; i++) await expect(signInLocal(db, lockEmail, `wrong-pass-${i}x`, NO_META)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(signInLocal(db, lockEmail, password, NO_META)).rejects.toMatchObject({ code: "LOCKED" });
    const ev = await pg.query<{ event: string }>("select event from public.security_events where email = $1 and event = 'ACCOUNT_LOCKED'", [lockEmail]);
    expect(ev.rows.length).toBe(1);
  });

  it("security events are append-only and private to the user / Super Admin", async () => {
    await expectDbError(pg.query("update public.security_events set success = true"), /append-only|cannot be/i);
    await expectDbError(pg.query("delete from public.security_events"), /append-only|cannot be/i);
    const own = await asRole(users.VIEWER, async () => (await pg.query<{ n: number }>("select count(*)::int n from public.security_events where user_id is distinct from $1", [users.VIEWER.id])).rows[0]!.n);
    expect(own).toBe(0);
    expect(await asRole(superAdmin, async () => (await pg.query<{ n: number }>("select count(*)::int n from public.security_events")).rows[0]!.n)).toBeGreaterThan(5);
  });
});

describe("audit log", () => {
  it("records user, action, project, record id, old value, new value and timestamp", async () => {
    await asRole(users.PLANNING_MANAGER, () => pg.query("update public.schedule_baselines set name = 'Audit check' where id = $1", [baselineId]));
    const [e] = await listAuditLog(db, users.PLANNING_MANAGER, { projectId: a.projectId, table: "schedule_baselines", action: "UPDATE" });
    expect(e).toMatchObject({ userId: users.PLANNING_MANAGER.id, action: "UPDATE", projectCode: "SEC-A", table: "schedule_baselines", recordId: baselineId });
    expect(e!.oldData?.name).not.toBe("Audit check");
    expect(e!.newData?.name).toBe("Audit check");
    expect(e!.changedFields).toContain("name");
    expect(Date.parse(e!.changedAt)).toBeGreaterThan(Date.now() - 60_000);
  });

  it("membership and permission changes are audited; outsiders see no project history", async () => {
    const perm = await listAuditLog(db, superAdmin, { table: "role_permissions" });
    expect(perm.find((x) => x.recordId === "PLANNING_MANAGER:EDIT_BASELINE")).toBeDefined();
    const members = await listAuditLog(db, superAdmin, { table: "project_members", projectId: a.projectId });
    expect(members.length).toBeGreaterThan(0);
    expect(await listAuditLog(db, outsider, { projectId: a.projectId })).toEqual([]);
    await expectDbError(pg.query("delete from public.audit_log"), /./);
  });
});

describe("secrets never reach browser code", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
    });

  it("SUPABASE_SERVICE_ROLE_KEY is only read in the server-only admin module; no NEXT_PUBLIC secret", () => {
    const all = files("src");
    const users = all.filter((f) => readFileSync(f, "utf8").includes("SUPABASE_SERVICE_ROLE_KEY"));
    expect(users.map((f) => f.replace(/\\/g, "/"))).toEqual(["src/lib/auth/supabase-admin.ts"]);
    expect(readFileSync("src/lib/auth/supabase-admin.ts", "utf8")).toMatch(/^import "server-only";/m);
    for (const f of all) expect(readFileSync(f, "utf8"), f).not.toMatch(/NEXT_PUBLIC_[A-Z_]*(SERVICE|SECRET)/);
  });

  it("client components never import server-only auth modules", () => {
    for (const f of files("src")) {
      const src = readFileSync(f, "utf8");
      if (!/^["']use client["']/.test(src)) continue;
      expect(src, f).not.toMatch(/@\/lib\/auth\/(supabase-admin|local-auth|crypto|current-user|auth-service|local-accounts)|@\/lib\/db["/]/);
    }
  });
});

describe("statement-level RLS (Phase 10 performance) = per-row permission functions", () => {
  const FUNCTIONS = ["can_edit_schedule", "can_edit_activities", "can_manage_controls", "can_update_progress", "can_manage_baselines", "can_import_schedule", "can_export_data"];

  it("for every role, outsider, deactivated user and Super Admin the precomputed project sets equal the original checks", async () => {
    for (const u of [...Object.values(users), superAdmin, outsider, deactivated]) {
      await asRole(u, async () => {
        // Read: viewable_project_ids() = { p | is_project_member(p) } over all projects (as owner, unfiltered).
        const all = [a.projectId, b.projectId];
        const view = (await pg.query<{ ids: string[] }>("select app.viewable_project_ids() ids")).rows[0]!.ids.filter((x) => all.includes(x)).sort();
        const expected: string[] = [];
        for (const p of all) if ((await pg.query<{ ok: boolean }>("select app.is_project_member($1) ok", [p])).rows[0]!.ok) expected.push(p);
        expect(view, `${u.name} view`).toEqual(expected.sort());
        for (const fn of FUNCTIONS) {
          const got = (await pg.query<{ ids: string[] }>("select app.permitted_project_ids($1) ids", [fn])).rows[0]!.ids.filter((x) => all.includes(x)).sort();
          const want: string[] = [];
          for (const p of all) if ((await pg.query<{ ok: boolean }>(`select app.${fn}($1) ok`, [p])).rows[0]!.ok) want.push(p);
          expect(got, `${u.name} ${fn}`).toEqual(want.sort());
        }
      });
    }
  });

  it("unknown function names are refused (no dynamic SQL from callers)", async () => {
    await expect(asRole(users.PROJECT_PLANNER, () => pg.query("select app.permitted_project_ids('is_super_admin() or true; --')"))).rejects.toThrow(/Unknown permission function/);
  });

  it("no project table keeps a per-row membership function in its read policy", async () => {
    const r = await pg.query<{ n: number }>("select count(*)::int n from pg_policies where schemaname = 'public' and cmd = 'SELECT' and qual = 'app.is_project_member(project_id)'");
    expect(r.rows[0]!.n).toBe(0);
  });
});
