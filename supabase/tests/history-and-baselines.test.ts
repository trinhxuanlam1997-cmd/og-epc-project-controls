import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./helpers/harness";
import { createProjectFixture, expectDbError, insertActivity, type ProjectFixture } from "./helpers/fixtures";

let db: PGlite;
let p: ProjectFixture;
let activityUuid: string;

beforeAll(async () => {
  db = await createTestDb();
  p = await createProjectFixture(db, "HIS");
  activityUuid = await insertActivity(db, p, "H-1");
});
afterAll(async () => {
  await db.close();
});

async function createBaseline(type: string, version: number): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into schedule_baselines (project_id, baseline_type, version, name, data_date)
     values ($1, $2::baseline_type, $3::int, $2::text || ' v' || $3::text, '2026-01-31') returning id`,
    [p.projectId, type, version],
  );
  const id = r.rows[0]!.id;
  await db.query(
    `insert into baseline_activities (project_id, baseline_id, activity_ref_id, activity_id, activity_name, original_duration, planned_start, planned_finish)
     values ($1, $2, $3, 'H-1', 'Activity H-1', 10, '2026-03-01', '2026-03-15')`,
    [p.projectId, id, activityUuid],
  );
  return id;
}

describe("schedule baselines", () => {
  let original: string;

  beforeAll(async () => {
    original = await createBaseline("ORIGINAL", 1);
    await db.query(`update schedule_baselines set is_locked = true, locked_at = now(), status = 'APPROVED', approved_at = now() where id = $1`, [original]);
  });

  it("supports Original, Approved, Revised and Recovery baselines side by side", async () => {
    await createBaseline("APPROVED", 1);
    await createBaseline("REVISED", 1);
    await createBaseline("REVISED", 2);
    await createBaseline("RECOVERY", 1);
    const r = await db.query<{ n: number }>(`select count(*)::int n from schedule_baselines where project_id = $1`, [p.projectId]);
    expect(r.rows[0]!.n).toBe(5);
  });

  it("does not allow a second baseline with the same type and version", async () => {
    await expectDbError(createBaseline("REVISED", 2), /schedule_baselines_type_version_key/);
  });

  it("does not allow a locked baseline header to be edited or deleted", async () => {
    await expectDbError(db.query(`update schedule_baselines set name = 'changed' where id = $1`, [original]), /BASELINE_LOCKED/);
    await expectDbError(db.query(`update schedule_baselines set is_locked = false, locked_at = null where id = $1`, [original]), /BASELINE_LOCKED/);
    await expectDbError(db.query(`delete from schedule_baselines where id = $1`, [original]), /BASELINE_LOCKED/);
  });

  it("allows only superseding a locked baseline", async () => {
    await db.query(`update schedule_baselines set status = 'SUPERSEDED' where id = $1`, [original]);
    const r = await db.query<{ status: string; is_locked: boolean }>(`select status, is_locked from schedule_baselines where id = $1`, [original]);
    expect(r.rows[0]).toEqual({ status: "SUPERSEDED", is_locked: true });
  });

  it("does not allow activities of a locked baseline to be added, changed or removed", async () => {
    await expectDbError(
      db.query(`update baseline_activities set planned_finish = '2026-04-30' where baseline_id = $1`, [original]),
      /BASELINE_LOCKED/,
    );
    await expectDbError(db.query(`delete from baseline_activities where baseline_id = $1`, [original]), /BASELINE_LOCKED/);
    await expectDbError(
      db.query(
        `insert into baseline_activities (project_id, baseline_id, activity_id, activity_name, original_duration, planned_start, planned_finish)
         values ($1, $2, 'NEW', 'New', 1, '2026-03-01', '2026-03-02')`,
        [p.projectId, original],
      ),
      /BASELINE_LOCKED/,
    );
  });

  it("keeps baseline dates when the current schedule is updated", async () => {
    await db.query(`update activities set current_start = '2026-04-01', current_finish = '2026-04-20' where id = $1`, [activityUuid]);
    const r = await db.query<{ planned_start: Date }>(`select planned_start from baseline_activities where baseline_id = $1`, [original]);
    expect(r.rows[0]!.planned_start.toISOString().slice(0, 10)).toBe("2026-03-01");
  });

  it("keeps the locked baseline when the current activity is deleted (reference set to null)", async () => {
    const tmp = await insertActivity(db, p, "H-TMP");
    const bl = await createBaseline("REVISED", 9);
    await db.query(`update baseline_activities set activity_ref_id = $1 where baseline_id = $2`, [tmp, bl]);
    await db.query(`update schedule_baselines set is_locked = true, locked_at = now() where id = $1`, [bl]);
    await db.query(`delete from activities where id = $1`, [tmp]);
    const r = await db.query<{ activity_ref_id: string | null; activity_id: string }>(
      `select activity_ref_id, activity_id from baseline_activities where baseline_id = $1`,
      [bl],
    );
    expect(r.rows[0]).toEqual({ activity_ref_id: null, activity_id: "H-1" });
  });
});

describe("progress history", () => {
  let periodId: string;

  beforeAll(async () => {
    const r = await db.query<{ id: string }>(
      `insert into reporting_periods (project_id, period_type, period_start, period_end, label)
       values ($1, 'WEEKLY', '2026-03-07', '2026-03-13', 'Week 11') returning id`,
      [p.projectId],
    );
    periodId = r.rows[0]!.id;
  });

  const insertUpdate = (dataDate: string, revision: number, pct: number, extra = "") =>
    db.query(
      `insert into progress_updates (project_id, activity_id, reporting_period_id, data_date, revision, activity_status,
         physical_percent_complete, actual_start, remaining_duration${extra ? ", " + extra.split("=")[0] : ""})
       values ($1, $2, $3, $4, $5, 'IN_PROGRESS', $6, '2026-03-02', 5${extra ? ", " + extra.split("=")[1] : ""})`,
      [p.projectId, activityUuid, periodId, dataDate, revision, pct],
    );

  it("stores one progress record per activity, data date and revision", async () => {
    await insertUpdate("2026-03-13", 1, 25);
    await insertUpdate("2026-03-13", 2, 30); // correction = new revision
    await expectDbError(insertUpdate("2026-03-13", 2, 35), /progress_updates_activity_date_revision_key/);
  });

  it("is append-only (no update, no delete)", async () => {
    await expectDbError(db.query(`update progress_updates set physical_percent_complete = 99`), /HISTORY_IMMUTABLE/);
    await expectDbError(db.query(`delete from progress_updates`), /HISTORY_IMMUTABLE/);
  });

  it("rejects actual dates after the data date and percentages outside 0–100", async () => {
    await expectDbError(
      db.query(
        `insert into progress_updates (project_id, activity_id, data_date, activity_status, physical_percent_complete, actual_start)
         values ($1, $2, '2026-03-13', 'IN_PROGRESS', 10, '2026-03-20')`,
        [p.projectId, activityUuid],
      ),
      /progress_updates_actual_dates_check/,
    );
    await expectDbError(insertUpdate("2026-03-20", 1, 120), /progress_updates_pct_check/);
  });

  it("exposes the latest revision per data date", async () => {
    const r = await db.query<{ revision: number; physical_percent_complete: string }>(
      `select revision, physical_percent_complete from v_progress_updates_latest where activity_id = $1`,
      [activityUuid],
    );
    expect(r.rows).toEqual([{ revision: 2, physical_percent_complete: "30.00" }]);
  });
});

describe("audit trail", () => {
  it("records who changed what, with old and new values", async () => {
    await db.query(`update activities set activity_name = 'Audited name' where id = $1`, [activityUuid]);
    const r = await db.query<{ action: string; changed_fields: string[]; old_data: { activity_name: string }; new_data: { activity_name: string } }>(
      `select action, changed_fields, old_data, new_data from audit_log
       where table_name = 'activities' and record_id = $1 and action = 'UPDATE' order by id desc limit 1`,
      [activityUuid],
    );
    expect(r.rows[0]!.changed_fields).toContain("activity_name");
    expect(r.rows[0]!.old_data.activity_name).toBe("Activity H-1");
    expect(r.rows[0]!.new_data.activity_name).toBe("Audited name");
  });

  it("records inserts and deletes", async () => {
    const id = await insertActivity(db, p, "H-DEL");
    await db.query(`delete from activities where id = $1`, [id]);
    const r = await db.query<{ action: string }>(`select action from audit_log where record_id = $1 order by id`, [id]);
    expect(r.rows.map((x) => x.action)).toEqual(["INSERT", "DELETE"]);
  });

  it("cannot be modified", async () => {
    await expectDbError(db.query(`update audit_log set table_name = 'x'`), /HISTORY_IMMUTABLE/);
    await expectDbError(db.query(`delete from audit_log`), /HISTORY_IMMUTABLE/);
  });
});

describe("import batches", () => {
  it("rejects committing a batch that has errors", async () => {
    await expectDbError(
      db.query(
        `insert into import_batches (project_id, source_type, target, status, error_count, completed_at)
         values ($1, 'EXCEL', 'PROGRESS', 'COMMITTED', 3, now())`,
        [p.projectId],
      ),
      /import_batches_committed_no_errors/,
    );
  });

  it("rejects committing the same file twice for the same target", async () => {
    const hash = "a".repeat(64);
    const insert = () =>
      db.query(
        `insert into import_batches (project_id, source_type, target, status, file_hash, completed_at)
         values ($1, 'P6_XER', 'CURRENT_SCHEDULE', 'COMMITTED', $2, now())`,
        [p.projectId, hash],
      );
    await insert();
    await expectDbError(insert(), /import_batches_committed_file_idx/);
  });
});
