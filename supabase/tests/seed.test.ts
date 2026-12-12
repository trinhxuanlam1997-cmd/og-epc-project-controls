import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSeedPlan } from "@/lib/seed/build-seed";
import { renderSeedSql } from "@/lib/seed/render-seed-sql";
import { createTestDb, SEED_FILE } from "./helpers/harness";

let db: PGlite;
beforeAll(async () => {
  db = await createTestDb({ seed: true });
});
afterAll(async () => {
  await db.close();
});

describe("supabase/seed.sql", () => {
  it("is up to date with the seed builder (run `npm run db:seed` after changing sample data)", () => {
    const expected = renderSeedSql(buildSeedPlan());
    expect(readFileSync(SEED_FILE, "utf8").replaceAll("\r\n", "\n")).toBe(expected);
  });

  it("is clearly marked as SAMPLE DATA", () => {
    expect(readFileSync(SEED_FILE, "utf8")).toMatch(/SAMPLE DATA/);
  });
});

describe("seeded database", () => {
  it("loads both sample projects with their schedules", async () => {
    const r = await db.query<{ code: string; activities: number; relationships: number }>(
      `select p.code,
              (select count(*)::int from activities a where a.project_id = p.id) as activities,
              (select count(*)::int from activity_relationships r where r.project_id = p.id) as relationships
       from projects p order by p.code`,
    );
    expect(r.rows.map((x) => x.code)).toEqual(["SMP-GPP", "SMP-WHP"]);
    for (const row of r.rows) {
      expect(row.activities).toBeGreaterThan(50);
      expect(row.relationships).toBeGreaterThan(row.activities);
    }
  });

  it("passes every schedule integrity rule with no errors and no open ends", async () => {
    const r = await db.query<{ code: string; rule: string; severity: string; activity_id: string }>(
      `select p.code, c.rule, c.severity, c.activity_id from projects p cross join lateral app.check_schedule_integrity(p.id) c`,
    );
    expect(r.rows).toEqual([]);
  });

  it("has exactly one start and one finish open end per project (the start and finish milestones)", async () => {
    const r = await db.query<{ activity_id: string; no_pred: boolean; no_succ: boolean }>(
      `select a.activity_id,
              not exists (select 1 from activity_relationships r where r.successor_activity_id = a.id) as no_pred,
              not exists (select 1 from activity_relationships r where r.predecessor_activity_id = a.id) as no_succ
       from activities a`,
    );
    const starts = r.rows.filter((x) => x.no_pred).map((x) => x.activity_id);
    const finishes = r.rows.filter((x) => x.no_succ).map((x) => x.activity_id);
    expect(starts).toEqual(["MS-01", "MS-01"]);
    expect(finishes).toEqual(["MS-12", "MS-12"]);
  });

  it("locks the Original and Approved baselines and sets the Approved baseline active", async () => {
    const r = await db.query<{ baseline_type: string; is_locked: boolean; active: boolean }>(
      `select b.baseline_type, b.is_locked, (s.active_baseline_id = b.id) as active
       from schedule_baselines b join project_settings s on s.project_id = b.project_id
       where b.baseline_type in ('ORIGINAL', 'APPROVED') order by b.baseline_type`,
    );
    expect(r.rows.every((x) => x.is_locked)).toBe(true);
    expect(r.rows.filter((x) => x.active).every((x) => x.baseline_type === "APPROVED")).toBe(true);
    expect(r.rows.filter((x) => x.active)).toHaveLength(2);
  });

  it("stores weekly progress history consistent with the current activity values", async () => {
    const r = await db.query<{ mismatches: number }>(
      `select count(*)::int as mismatches
       from activities a
       join lateral (
         select u.physical_percent_complete, u.activity_status from progress_updates u
         where u.activity_id = a.id order by u.data_date desc, u.revision desc limit 1
       ) last on true
       where last.physical_percent_complete <> a.physical_percent_complete or last.activity_status <> a.activity_status`,
    );
    expect(r.rows[0]!.mismatches).toBe(0);
  });

  it("has a project-level progress snapshot for every reporting period", async () => {
    const r = await db.query<{ missing: number }>(
      `select count(*)::int as missing from reporting_periods rp
       where not exists (select 1 from progress_snapshots s where s.reporting_period_id = rp.id and s.level = 'PROJECT')`,
    );
    expect(r.rows[0]!.missing).toBe(0);
  });

  it("records the seed as a committed SEED import batch", async () => {
    const r = await db.query<{ n: number }>(
      `select count(*)::int n from import_batches where source_type = 'SEED' and status = 'COMMITTED'`,
    );
    expect(r.rows[0]!.n).toBe(2);
  });
});
