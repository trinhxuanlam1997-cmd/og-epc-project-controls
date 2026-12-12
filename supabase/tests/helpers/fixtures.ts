import type { PGlite } from "@electric-sql/pglite";

export interface ProjectFixture {
  projectId: string;
  rootWbsId: string;
  wbsId: string;
  calendarId: string;
}

/** Inserts a minimal project (root WBS + one child WBS + calendar) as the superuser. */
export async function createProjectFixture(db: PGlite, code: string): Promise<ProjectFixture> {
  const project = await db.query<{ id: string }>(
    `insert into projects (code, name, start_date, planned_finish_date, current_data_date)
     values ($1, $1 || ' test project', '2026-01-01', '2027-12-31', '2026-06-30') returning id`,
    [code],
  );
  const projectId = project.rows[0]!.id;
  const root = await db.query<{ id: string }>(
    `insert into wbs (project_id, code, name) values ($1, $2, 'Root') returning id`,
    [projectId, code],
  );
  const rootWbsId = root.rows[0]!.id;
  const child = await db.query<{ id: string }>(
    `insert into wbs (project_id, parent_id, code, name) values ($1, $2, $3, 'Construction') returning id`,
    [projectId, rootWbsId, `${code}.C`],
  );
  const calendar = await db.query<{ id: string }>(
    `insert into project_calendars (project_id, code, name, is_default) values ($1, 'STD', 'Standard', true) returning id`,
    [projectId],
  );
  return { projectId, rootWbsId, wbsId: child.rows[0]!.id, calendarId: calendar.rows[0]!.id };
}

/** Inserts an activity with sensible defaults; returns its uuid. */
export async function insertActivity(
  db: PGlite,
  f: ProjectFixture,
  activityId: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const row: Record<string, unknown> = {
    project_id: f.projectId,
    wbs_id: f.wbsId,
    activity_id: activityId,
    activity_name: `Activity ${activityId}`,
    original_duration: 10,
    current_start: "2026-03-01",
    current_finish: "2026-03-15",
    ...extra,
  };
  const cols = Object.keys(row);
  const params = cols.map((_, i) => `$${i + 1}`);
  const res = await db.query<{ id: string }>(
    `insert into activities (${cols.join(", ")}) values (${params.join(", ")}) returning id`,
    Object.values(row),
  );
  return res.rows[0]!.id;
}

export async function insertRelationship(
  db: PGlite,
  f: ProjectFixture,
  pred: string,
  succ: string,
  type = "FS",
  lag = 0,
): Promise<void> {
  await db.query(
    `insert into activity_relationships (project_id, predecessor_activity_id, successor_activity_id, relationship_type, lag)
     values ($1, $2, $3, $4, $5)`,
    [f.projectId, pred, succ, type, lag],
  );
}

/** Awaits a promise that must fail with an error matching `pattern`. */
export async function expectDbError(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  let error: unknown = null;
  try {
    await promise;
  } catch (e) {
    error = e;
  }
  if (!error) throw new Error(`Expected a database error matching ${pattern}, but the statement succeeded`);
  const message = (error as Error).message;
  if (!pattern.test(message)) throw new Error(`Expected error matching ${pattern}, got: ${message}`);
}

/**
 * Projects are created by Super Admins (Phase 9). Creates the project through the service as a
 * temporary Super Admin, then makes the user a member with `role`.
 */
export async function createProjectAsMember<T extends { id: string }>(
  pg: PGlite,
  userId: string,
  create: () => Promise<T>,
  role = "PLANNING_MANAGER",
): Promise<T> {
  await pg.query("update public.user_profiles set is_super_admin = true where id = $1", [userId]);
  try {
    const project = await create();
    await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, $3) on conflict (project_id, user_id) do update set role = excluded.role", [project.id, userId, role]);
    return project;
  } finally {
    await pg.query("update public.user_profiles set is_super_admin = false where id = $1", [userId]);
  }
}
