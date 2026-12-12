import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./helpers/harness";
import { createProjectFixture, expectDbError, insertActivity, type ProjectFixture } from "./helpers/fixtures";

/** Test users (fixed uuids) and their role on project A. `outsider` has no membership. */
const USERS = {
  admin: "00000000-0000-4000-8000-000000000001",
  planner: "00000000-0000-4000-8000-000000000002",
  manager: "00000000-0000-4000-8000-000000000003",
  planningManager: "00000000-0000-4000-8000-000000000004",
  client: "00000000-0000-4000-8000-000000000005",
  pmc: "00000000-0000-4000-8000-000000000006",
  outsider: "00000000-0000-4000-8000-000000000007",
} as const;

let db: PGlite;
let a: ProjectFixture;
let b: ProjectFixture;
let activityA: string;

const count = async (user: string, table: string) =>
  asUser(db, user, async () => (await db.query<{ n: number }>(`select count(*)::int n from public.${table}`)).rows[0]!.n);

beforeAll(async () => {
  db = await createTestDb();
  for (const [name, id] of Object.entries(USERS)) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${name}@example.test`]);
  }
  a = await createProjectFixture(db, "PRA");
  b = await createProjectFixture(db, "PRB");
  activityA = await insertActivity(db, a, "A-1");
  await insertActivity(db, b, "B-1");
  const members: Array<[string, string]> = [
    [USERS.admin, "PROJECT_MANAGER"],
    [USERS.planner, "PROJECT_PLANNER"],
    [USERS.manager, "PROJECT_MANAGER"],
    [USERS.planningManager, "PLANNING_MANAGER"],
    [USERS.client, "CLIENT"],
    [USERS.pmc, "PMC"],
  ];
  for (const [user, role] of members) {
    await db.query(`insert into project_members (project_id, user_id, role) values ($1, $2, $3)`, [a.projectId, user, role]);
  }
  // `admin` is a Super Admin (every permission on every project).
  await db.query("update public.user_profiles set is_super_admin = true where id = $1", [USERS.admin]);
});
afterAll(async () => {
  await db.close();
});

describe("read access", () => {
  it("members see only their own projects", async () => {
    expect(await count(USERS.client, "projects")).toBe(1);
    expect(await count(USERS.client, "activities")).toBe(1);
    expect(await count(USERS.pmc, "wbs")).toBe(2);
  });

  it("non-members see nothing", async () => {
    for (const table of ["projects", "activities", "wbs", "project_calendars", "audit_log", "project_members"]) {
      expect(await count(USERS.outsider, table), table).toBe(0);
    }
  });

  it("anonymous users see no rows (no policy grants access to anon)", async () => {
    await db.exec("set role anon");
    try {
      for (const table of ["projects", "activities", "progress_updates"]) {
        const r = await db.query<{ n: number }>(`select count(*)::int n from public.${table}`);
        expect(r.rows[0]!.n, table).toBe(0);
      }
    } finally {
      await db.exec("reset role");
    }
  });
});

describe("write access", () => {
  it("Client and PMC are read-only", async () => {
    for (const user of [USERS.client, USERS.pmc]) {
      await asUser(db, user, async () => {
        const r = await db.query(`update public.activities set activity_name = 'x' where id = $1`, [activityA]);
        expect(r.affectedRows).toBe(0);
        await expectDbError(insertActivity(db, a, `X-${user.slice(-1)}`), /row-level security/);
      });
    }
  });

  it("schedule editors can create and update activities in their project", async () => {
    await asUser(db, USERS.planner, async () => {
      await insertActivity(db, a, "A-2");
      const r = await db.query(`update public.activities set physical_percent_complete = 10 where id = $1`, [activityA]);
      expect(r.affectedRows).toBe(1);
    });
  });

  it("nobody can write into a project they are not a member of", async () => {
    await asUser(db, USERS.planner, async () => {
      await expectDbError(insertActivity(db, b, "B-2"), /row-level security/);
      const r = await db.query(`update public.activities set activity_name = 'x' where project_id = $1`, [b.projectId]);
      expect(r.affectedRows).toBe(0);
    });
  });

  it("only Project Admin and Planning Manager can manage baselines", async () => {
    const insertBaseline = (version: number) =>
      db.query(
        `insert into public.schedule_baselines (project_id, baseline_type, version, name, data_date)
         values ($1, 'REVISED', $2, 'Rev', '2026-02-28')`,
        [a.projectId, version],
      );
    await asUser(db, USERS.planner, () => expectDbError(insertBaseline(1), /row-level security/));
    await asUser(db, USERS.manager, () => expectDbError(insertBaseline(1), /row-level security/));
    await asUser(db, USERS.planningManager, () => insertBaseline(1));
    await asUser(db, USERS.admin, () => insertBaseline(2));
  });

  it("Project Manager can manage the constraint and risk registers but not the schedule", async () => {
    await asUser(db, USERS.manager, async () => {
      await db.query(
        `insert into public.risks (project_id, code, title, probability, impact, identified_date)
         values ($1, 'RSK-001', 'Test risk', 3, 4, '2026-02-01')`,
        [a.projectId],
      );
      await expectDbError(insertActivity(db, a, "PM-1"), /row-level security/);
    });
  });

  it("progress history is insert-only even for editors", async () => {
    await asUser(db, USERS.planner, async () => {
      await db.query(
        `insert into public.progress_updates (project_id, activity_id, data_date, activity_status, physical_percent_complete, actual_start)
         values ($1, $2, '2026-03-13', 'IN_PROGRESS', 10, '2026-03-02')`,
        [a.projectId, activityA],
      );
      const r = await db.query(`delete from public.progress_updates`);
      expect(r.affectedRows).toBe(0);
    });
  });

  it("only Project Admin manages members, and nobody can write the audit log", async () => {
    const addMember = () =>
      db.query(`insert into public.project_members (project_id, user_id, role) values ($1, $2, 'CLIENT')`, [a.projectId, USERS.outsider]);
    await asUser(db, USERS.planner, () => expectDbError(addMember(), /row-level security/));
    await asUser(db, USERS.admin, async () => {
      await addMember();
      await expectDbError(
        db.query(`insert into public.audit_log (table_name, record_id, action) values ('x', 'y', 'INSERT')`),
        /permission denied|row-level security/,
      );
    });
  });

  it("only a Super Admin creates projects", async () => {
    const create = (code: string) => db.query(`insert into public.projects (code, name, start_date, planned_finish_date) values ($1, 'New', '2026-01-01', '2026-12-31')`, [code]);
    await asUser(db, USERS.outsider, () => expectDbError(create("NEW-0"), /row-level security/));
    await asUser(db, USERS.manager, () => expectDbError(create("NEW-0"), /row-level security/));
    await asUser(db, USERS.admin, async () => {
      await create("NEW-1");
      expect((await db.query("select 1 from public.projects where code = 'NEW-1'")).rows).toHaveLength(1);
    });
  });
});
