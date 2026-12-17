import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./helpers/harness";

let db: PGlite;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

const REQUIRED_TABLES = [
  "projects", "project_settings", "reporting_periods", "project_calendars",
  "wbs", "disciplines", "areas", "systems", "subcontractors",
  "activities", "activity_relationships",
  "schedule_baselines", "baseline_activities",
  "progress_updates", "progress_snapshots", "import_batches",
  "manpower_updates", "constraints", "risks", "milestones",
  "project_members", "calendar_exceptions", "audit_log", "import_rows", "p6_raw_records", "material_items", "material_transactions", "risk_reviews", "risk_actions", "progress_weighting_configs", "progress_weights", "logic_exceptions", "schedule_snapshots", "schedule_snapshot_activities", "schedule_snapshot_relationships",
  "construction_quantities", "quantity_progress", "workfront_checks", "constraint_activities", "recovery_actions",
  "daily_site_records", "equipment_daily", "project_reports",
  "user_profiles", "role_permissions", "security_events",
];

async function columnsOf(table: string): Promise<string[]> {
  const r = await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`,
    [table],
  );
  return r.rows.map((x) => x.column_name);
}

describe("schema", () => {
  it("creates every required table", async () => {
    const r = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    expect(r.rows.map((x) => x.table_name).sort()).toEqual([...REQUIRED_TABLES].sort());
  });

  it("activities has every required column", async () => {
    const cols = await columnsOf("activities");
    for (const c of [
      "id", "project_id", "wbs_id", "activity_id", "activity_name", "activity_status", "activity_type", "calendar_id",
      "original_duration", "actual_duration", "remaining_duration", "baseline_start", "baseline_finish",
      "current_start", "current_finish", "actual_start", "actual_finish", "early_start", "early_finish",
      "late_start", "late_finish", "total_float", "free_float", "physical_percent_complete",
      "duration_percent_complete", "critical_flag_p6", "responsible_contractor_id", "area_id", "system_id",
    ]) {
      expect(cols, `activities.${c}`).toContain(c);
    }
  });

  it("activity_relationships has the required columns", async () => {
    const cols = await columnsOf("activity_relationships");
    for (const c of ["id", "project_id", "predecessor_activity_id", "successor_activity_id", "relationship_type", "lag", "lag_calendar_id"]) {
      expect(cols).toContain(c);
    }
  });

  it("progress_updates stores data date, physical %, actual start/finish and remaining duration", async () => {
    const cols = await columnsOf("progress_updates");
    for (const c of ["data_date", "physical_percent_complete", "actual_start", "actual_finish", "remaining_duration"]) {
      expect(cols).toContain(c);
    }
  });

  it("every table has a primary key, created_at and updated_at", async () => {
    for (const t of REQUIRED_TABLES) {
      const pk = await db.query(
        `select 1 from information_schema.table_constraints where table_schema = 'public' and table_name = $1 and constraint_type = 'PRIMARY KEY'`,
        [t],
      );
      expect(pk.rows.length, `${t} primary key`).toBe(1);
      const cols = await columnsOf(t);
      expect(cols, `${t}.created_at`).toContain("created_at");
      expect(cols, `${t}.updated_at`).toContain("updated_at");
    }
  });

  it("every project-scoped table has project_id (except child tables reached through their parent)", async () => {
    const exempt = new Set(["projects", "calendar_exceptions", "user_profiles", "role_permissions", "security_events"]);
    for (const t of REQUIRED_TABLES.filter((x) => !exempt.has(x))) {
      expect(await columnsOf(t), `${t}.project_id`).toContain("project_id");
    }
  });

  it("enables row level security on every table", async () => {
    const r = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'`,
    );
    for (const row of r.rows) expect(row.relrowsecurity, `${row.relname} RLS`).toBe(true);
  });

  it("indexes foreign keys used for project-scoped lookups", async () => {
    const r = await db.query<{ indexname: string }>(`select indexname from pg_indexes where schemaname = 'public'`);
    const names = r.rows.map((x) => x.indexname);
    for (const idx of ["activities_wbs_idx", "activity_relationships_succ_idx", "progress_updates_project_date_idx", "project_members_user_idx"]) {
      expect(names).toContain(idx);
    }
  });

  it("supports the four relationship types and four baseline types", async () => {
    const rel = await db.query<{ v: string }>(`select unnest(enum_range(null::relationship_type))::text as v`);
    expect(rel.rows.map((x) => x.v)).toEqual(["FS", "SS", "FF", "SF"]);
    const bl = await db.query<{ v: string }>(`select unnest(enum_range(null::baseline_type))::text as v`);
    expect(bl.rows.map((x) => x.v)).toEqual(["ORIGINAL", "APPROVED", "REVISED", "RECOVERY"]);
  });
});
