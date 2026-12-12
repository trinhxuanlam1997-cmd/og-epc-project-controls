/**
 * The production adapter (pg over the PostgreSQL wire protocol, as against Supabase) must behave
 * exactly like the local PGlite database: same type parsing, affected rows, transactions, RLS
 * identity, and identical results from the services (dashboard, CPM, report).
 */
import { createServer } from "node:net";
import type { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostgresDatabase } from "@/lib/db/postgres-database";
import { withUserTransaction } from "@/lib/db/session";
import type { AppUser, Database } from "@/lib/db/types";
import { getDashboard, type DashboardQuery } from "@/lib/services/dashboard/dashboard-service";
import { buildReport } from "@/lib/services/reporting/report-builder";
import { getScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { createTestDb } from "./helpers/harness";

const user: AppUser = { id: "00000000-0000-4000-8000-0000000000e1", name: "Adapter Test", email: "adapter@x.test", roleLabel: "Planning Manager" };
let pg: PGlite;
let local: Database;
let server: PGLiteSocketServer;
let remote: Database & { end(): Promise<void> };
let gpp: string;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  local = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, $2)", [user.id, user.email]);
  await pg.query("insert into public.project_members (project_id, user_id, role) select id, $1, 'PLANNING_MANAGER' from public.projects", [user.id]);
  gpp = (await pg.query<{ id: string }>("select id from public.projects where code = 'SMP-GPP'")).rows[0]!.id;
  const port = await freePort();
  server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1" });
  await server.start();
  // One connection: PGlite serves a single session (production uses a pool against Supabase).
  remote = createPostgresDatabase(`postgres://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`, { max: 1 });
}, 180_000);

afterAll(async () => {
  await remote?.end();
  await server?.stop();
  await pg?.close();
});

describe("pg adapter parity with PGlite", () => {
  it("parses types identically", async () => {
    const sql = `select 1::int2 a, 2::int4 b, 3::int8 c, 9007199254740993::int8 big, 1.5::numeric n, 2.25::float8 f, true t,
      '2026-03-01'::date d, '2026-03-01 10:00:00+00'::timestamptz tz, '{"x":[1,2]}'::jsonb j, array['a','b'] arr, null::text nul,
      gen_random_uuid() is not null as u`;
    const [l, r] = [(await local.query(sql)).rows[0]!, (await remote.query(sql)).rows[0]!];
    expect(r).toEqual(l);
    expect(r.d).toEqual(new Date("2026-03-01T00:00:00.000Z"));
    expect(typeof r.c).toBe("number");
    expect(r.n).toBe("1.5");
  });

  it("reports affected rows and rolls back failed transactions", async () => {
    await remote.exec("create temp table t_adapter (id int primary key)");
    const ins = await remote.query("insert into t_adapter values (1), (2)");
    expect(ins.affectedRows).toBe(2);
    await expect(
      remote.transaction(async (tx) => {
        await tx.query("insert into t_adapter values (3)");
        await tx.query("insert into t_adapter values (1)"); // duplicate key
      }),
    ).rejects.toThrow(/duplicate key/);
    expect((await remote.query<{ n: number }>("select count(*)::int n from t_adapter")).rows[0]!.n).toBe(2);
    const upd = await remote.query("update t_adapter set id = id + 10 where id = 99");
    expect(upd.affectedRows).toBe(0);
  });

  it("applies the RLS identity per transaction (set local role / auth.uid())", async () => {
    const who = await withUserTransaction(remote, user, async (tx) => (await tx.query<{ uid: string; role: string }>("select auth.uid()::text uid, current_user role")).rows[0]!);
    expect(who).toEqual({ uid: user.id, role: "authenticated" });
    const after = (await remote.query<{ role: string }>("select current_user role")).rows[0]!;
    expect(after.role).not.toBe("authenticated"); // set local ends with the transaction
    const outsider = { id: "00000000-0000-4000-8000-0000000000e2" };
    const n = await withUserTransaction(remote, outsider, async (tx) => (await tx.query<{ n: number }>("select count(*)::int n from public.activities")).rows[0]!.n);
    expect(n).toBe(0);
  });

  it("services return identical results (dashboard, CPM analysis, weekly report)", async () => {
    const q: DashboardQuery = { projectId: gpp, dataDate: null, filter: { disciplineId: null, areaId: null, contractorId: null }, granularity: "WEEK", manpowerRange: { from: null, to: null } };
    expect(JSON.stringify(await getDashboard(remote, user, q))).toBe(JSON.stringify(await getDashboard(local, user, q)));
    const strip = (a: unknown) => JSON.stringify(a, (k, v) => (k === "computedAt" || k === "generatedAt" ? undefined : v));
    expect(strip(await getScheduleAnalysis(remote, user, gpp))).toBe(strip(await getScheduleAnalysis(local, user, gpp)));
    const rq = { projectId: gpp, kind: "WEEKLY" as const, dataDate: "2026-11-27", filter: { disciplineId: null, areaId: null, contractorId: null } };
    expect(strip(await buildReport(remote, user, rq))).toBe(strip(await buildReport(local, user, rq)));
  }, 120_000);
});
