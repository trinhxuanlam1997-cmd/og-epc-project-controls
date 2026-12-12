import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./helpers/harness";
import { createProjectFixture, expectDbError, insertActivity, insertRelationship, type ProjectFixture } from "./helpers/fixtures";

let db: PGlite;
let p: ProjectFixture;
let other: ProjectFixture;

beforeAll(async () => {
  db = await createTestDb();
  p = await createProjectFixture(db, "TST");
  other = await createProjectFixture(db, "OTH");
});
afterAll(async () => {
  await db.close();
});

describe("DUPLICATE_ACTIVITY_ID", () => {
  it("rejects the same Activity ID twice in one project", async () => {
    await insertActivity(db, p, "DUP-001");
    await expectDbError(insertActivity(db, p, "DUP-001"), /activities_project_activity_id_key/);
  });

  it("allows the same Activity ID in a different project", async () => {
    await insertActivity(db, other, "DUP-001");
  });

  it("reports case/space-insensitive duplicates as integrity errors", async () => {
    await insertActivity(db, p, "dup-001");
    const r = await db.query<{ rule: string; activity_id: string }>(
      `select rule, activity_id from app.check_schedule_integrity($1) where rule = 'DUPLICATE_ACTIVITY_ID' order by activity_id`,
      [p.projectId],
    );
    expect(r.rows.map((x) => x.activity_id)).toEqual(["DUP-001", "dup-001"]);
  });

  it("rejects blank Activity IDs", async () => {
    await expectDbError(insertActivity(db, p, "   "), /activities_activity_id_not_blank/);
  });
});

describe("MISSING_WBS", () => {
  it("rejects an activity without WBS", async () => {
    await expectDbError(insertActivity(db, p, "NO-WBS", { wbs_id: null }), /null value in column "wbs_id"/);
  });

  it("rejects a WBS that belongs to another project", async () => {
    await expectDbError(insertActivity(db, p, "X-WBS", { wbs_id: other.wbsId }), /activities_wbs_fkey/);
  });

  it("rejects a WBS whose parent does not exist", async () => {
    await expectDbError(
      db.query(`insert into wbs (project_id, parent_id, code, name) values ($1, gen_random_uuid(), 'ORPHAN', 'x')`, [p.projectId]),
      /MISSING_WBS|wbs_parent_fkey/,
    );
  });
});

describe("WBS hierarchy", () => {
  it("maintains level and path for multi-level WBS and refreshes descendants on move", async () => {
    const l3 = await db.query<{ id: string }>(
      `insert into wbs (project_id, parent_id, code, name) values ($1, $2, 'TST.C.A1', 'Area 1') returning id`,
      [p.projectId, p.wbsId],
    );
    const l4 = await db.query<{ id: string; level: number; path: string }>(
      `insert into wbs (project_id, parent_id, code, name) values ($1, $2, 'TST.C.A1.P', 'Piping') returning id, level, path`,
      [p.projectId, l3.rows[0]!.id],
    );
    expect(l4.rows[0]).toMatchObject({ level: 4, path: "TST.TST.C.TST.C.A1.TST.C.A1.P" });

    await db.query(`update wbs set parent_id = $1 where id = $2`, [p.rootWbsId, l3.rows[0]!.id]);
    const moved = await db.query<{ level: number }>(`select level from wbs where id = $1`, [l4.rows[0]!.id]);
    expect(moved.rows[0]!.level).toBe(3);
  });

  it("rejects a WBS cycle", async () => {
    await expectDbError(db.query(`update wbs set parent_id = $1 where id = $2`, [p.wbsId, p.rootWbsId]), /CIRCULAR_WBS/);
  });
});

describe("relationships", () => {
  let a: string;
  let b: string;
  let c: string;
  let d: string;

  beforeAll(async () => {
    a = await insertActivity(db, p, "R-A");
    b = await insertActivity(db, p, "R-B");
    c = await insertActivity(db, p, "R-C");
    d = await insertActivity(db, p, "R-D");
  });

  it("allows several predecessors and successors with FS/SS/FF/SF and lags", async () => {
    await insertRelationship(db, p, a, b, "FS", 0);
    await insertRelationship(db, p, a, c, "SS", 5);
    await insertRelationship(db, p, b, d, "FF", -2);
    await insertRelationship(db, p, c, d, "SF", 1);
    const r = await db.query<{ n: number }>(`select count(*)::int n from activity_relationships where successor_activity_id = $1`, [d]);
    expect(r.rows[0]!.n).toBe(2);
  });

  it("rejects a duplicate relationship (same predecessor and successor)", async () => {
    await expectDbError(insertRelationship(db, p, a, b, "SS"), /activity_relationships_pair_key/);
  });

  it("rejects a self relationship", async () => {
    await expectDbError(insertRelationship(db, p, a, a), /activity_relationships_not_self/);
  });

  it("rejects an unknown relationship type", async () => {
    await expectDbError(insertRelationship(db, p, b, c, "XX"), /invalid input value for enum relationship_type/);
  });

  it("rejects links to activities of another project (missing predecessor/successor)", async () => {
    const foreign = await insertActivity(db, other, "F-1");
    await expectDbError(insertRelationship(db, p, a, foreign), /activity_relationships_succ_fkey/);
    await expectDbError(insertRelationship(db, p, foreign, a), /activity_relationships_pred_fkey/);
  });

  it("rejects circular logic", async () => {
    // a → b → d exists; d → a closes a loop.
    await expectDbError(insertRelationship(db, p, d, a), /CIRCULAR_RELATIONSHIP/);
  });

  it("re-checks loops loaded with deferred cycle checking", async () => {
    await db.exec("begin");
    await db.exec("set local app.defer_cycle_check = on");
    await insertRelationship(db, p, d, a);
    const r = await db.query<{ activity_id: string }>(
      `select activity_id from app.check_schedule_integrity($1) where rule = 'CIRCULAR_RELATIONSHIP' order by 1`,
      [p.projectId],
    );
    await db.exec("rollback");
    // Both a→b→d→a and a→c→d→a are loops, so all four activities are in the cycle.
    expect(r.rows.map((x) => x.activity_id)).toEqual(["R-A", "R-B", "R-C", "R-D"]);
  });

  it("reports open starts and open ends as warnings", async () => {
    const r = await db.query<{ rule: string; activity_id: string; severity: string }>(
      `select rule, activity_id, severity from app.check_schedule_integrity($1)
       where activity_id like 'R-%' and rule in ('MISSING_PREDECESSOR', 'MISSING_SUCCESSOR') order by rule, activity_id`,
      [p.projectId],
    );
    expect(r.rows).toEqual([
      { rule: "MISSING_PREDECESSOR", activity_id: "R-A", severity: "WARNING" },
      { rule: "MISSING_SUCCESSOR", activity_id: "R-D", severity: "WARNING" },
    ]);
  });
});

describe("INVALID_ACTIVITY_DATES", () => {
  it("rejects finish before start", async () => {
    await expectDbError(insertActivity(db, p, "D-1", { current_start: "2026-03-10", current_finish: "2026-03-01" }), /activities_current_dates_check/);
    await expectDbError(insertActivity(db, p, "D-2", { baseline_start: "2026-03-10", baseline_finish: "2026-03-01" }), /activities_baseline_dates_check/);
    await expectDbError(insertActivity(db, p, "D-3", { late_start: "2026-03-10", late_finish: "2026-03-01" }), /activities_late_dates_check/);
  });

  it("rejects actual finish without actual start", async () => {
    await expectDbError(
      insertActivity(db, p, "D-4", { activity_status: "COMPLETED", actual_finish: "2026-03-05" }),
      /activities_actual_dates_check|activities_status_dates_check/,
    );
  });

  it("rejects a status that contradicts the actual dates", async () => {
    await expectDbError(insertActivity(db, p, "D-5", { activity_status: "IN_PROGRESS" }), /activities_status_dates_check/);
    await expectDbError(insertActivity(db, p, "D-6", { actual_start: "2026-03-01" }), /activities_status_dates_check/);
  });

  it("rejects milestones with duration", async () => {
    await expectDbError(insertActivity(db, p, "D-7", { activity_type: "FINISH_MILESTONE", original_duration: 3 }), /activities_milestone_duration_check/);
  });

  it("reports actual dates after the data date", async () => {
    await insertActivity(db, p, "D-8", { activity_status: "IN_PROGRESS", actual_start: "2026-07-15", current_start: "2026-07-15", current_finish: "2026-08-01" });
    const r = await db.query<{ rule: string }>(
      `select rule from app.check_schedule_integrity($1) where activity_id = 'D-8' and rule = 'INVALID_ACTIVITY_DATES'`,
      [p.projectId],
    );
    expect(r.rows).toHaveLength(1);
  });
});

describe("INVALID_PERCENTAGE and durations", () => {
  it("rejects percentages outside 0–100", async () => {
    await expectDbError(insertActivity(db, p, "P-1", { physical_percent_complete: 100.5 }), /activities_physical_pct_check/);
    await expectDbError(insertActivity(db, p, "P-2", { duration_percent_complete: -1 }), /activities_duration_pct_check/);
  });

  it("rejects negative durations", async () => {
    await expectDbError(insertActivity(db, p, "P-3", { remaining_duration: -1 }), /activities_durations_check/);
  });
});

describe("updated_at", () => {
  it("is refreshed on update", async () => {
    const id = await insertActivity(db, p, "U-1");
    await db.query(`update activities set updated_at = '2000-01-01' where id = $1`, [id]);
    await db.query(`update activities set activity_name = 'Renamed' where id = $1`, [id]);
    const r = await db.query<{ updated_at: Date }>(`select updated_at from activities where id = $1`, [id]);
    expect(r.rows[0]!.updated_at.getUTCFullYear()).toBeGreaterThan(2000);
  });
});
