import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { getProgressPage, saveProgressSnapshot } from "@/lib/services/progress/progress-service";
import { approveConfig, createDraftConfig, getConfigDetail, updateDraftConfig, type WeightingSettings } from "@/lib/services/progress/weighting-service";
import { createTestDb } from "./helpers/harness";
import { expectDbError } from "./helpers/fixtures";

const manager: AppUser = { id: "00000000-0000-4000-8000-0000000000b1", name: "Planning Manager", email: "pm@x.test", roleLabel: "Planning Manager" };
const engineer: AppUser = { id: "00000000-0000-4000-8000-0000000000b2", name: "Planning Engineer", email: "pe@x.test", roleLabel: "Planning Engineer" };

let pg: PGlite;
let db: Database;
let projects: Array<{ id: string; code: string }>;

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, $2), ($3, $4)", [manager.id, manager.email, engineer.id, engineer.email]);
  projects = (await pg.query<{ id: string; code: string }>("select id, code from public.projects order by code")).rows;
  for (const p of projects) {
    await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PLANNING_MANAGER'), ($1, $3, 'PROJECT_PLANNER')", [p.id, manager.id, engineer.id]);
  }
}, 120_000);
afterAll(async () => {
  await pg.close();
});

describe("engine verified against the SAMPLE DATA seed", () => {
  it("reproduces the stored project progress of every reporting period (both sample projects)", async () => {
    for (const p of projects) {
      const page = await getProgressPage(db, engineer, p.id, null);
      expect(page.result?.ok, p.code).toBe(true);
      if (!page.result?.ok) continue;
      const stored = (
        await pg.query<{ d: string; planned: number; actual: number }>(
          `select data_date::text d, planned_percent::float8 planned, actual_percent::float8 actual
           from public.progress_snapshots where project_id = $1 and level = 'PROJECT' order by data_date`,
          [p.id],
        )
      ).rows;
      expect(stored.length, p.code).toBeGreaterThan(50);
      const byDate = new Map(page.result.history.map((h) => [h.date, h]));
      let compared = 0;
      for (const s of stored) {
        const h = byDate.get(s.d);
        expect(h, `${p.code} ${s.d}`).toBeDefined();
        // Seed snapshots: 4 decimals; activity physical % stored with 2 decimals.
        expect(Math.abs(h!.plannedPct! - s.planned), `${p.code} planned ${s.d}`).toBeLessThan(0.01);
        expect(Math.abs(h!.actualPct! - s.actual), `${p.code} actual ${s.d}`).toBeLessThan(0.01);
        compared++;
      }
      expect(compared).toBe(stored.length);
    }
  });

  it("reproduces the stored phase progress at the latest data date", async () => {
    const p = projects[0]!;
    const page = await getProgressPage(db, engineer, p.id, null);
    if (!page.result?.ok) throw new Error("not ok");
    const stored = (await pg.query<{ k: string; planned: number; actual: number }>(
      `select group_key k, planned_percent::float8 planned, actual_percent::float8 actual from public.progress_snapshots
       where project_id = $1 and level = 'PHASE' and data_date = $2`, [p.id, page.dataDate])).rows;
    expect(stored.length).toBe(5);
    for (const s of stored) {
      const phase = page.result.phases.find((x) => x.key === s.k)!;
      expect(Math.abs(phase.plannedPct! - s.planned), s.k).toBeLessThan(0.01);
      expect(Math.abs(phase.actualPct! - s.actual), s.k).toBeLessThan(0.01);
    }
    // Phase weights add up to the project.
    expect(page.result.phases.reduce((sum, x) => sum + x.weight, 0)).toBeCloseTo(1, 9);
  });
});

const settings = (o: Partial<WeightingSettings> = {}): WeightingSettings => ({
  name: "Equal weights within phases",
  description: null,
  activityWeightMethod: "EQUAL",
  groupDimension: "PHASE",
  groupWbsLevel: null,
  groupWeightMethod: "MANUAL",
  actualProgressBasis: "PHYSICAL",
  plannedProgressMethod: "LINEAR_CALENDAR_DAYS",
  plannedDatesSource: "ACTIVE_BASELINE",
  ...o,
});

describe("weighting configuration workflow", () => {
  it("a project without an approved configuration is not calculated", async () => {
    const id = (await pg.query<{ id: string }>(
      `insert into public.projects (code, name, start_date, planned_finish_date, current_data_date) values ('NOCFG', 'No config', '2026-01-01', '2026-12-31', '2026-06-30') returning id`)).rows[0]!.id;
    const root = (await pg.query<{ id: string }>("insert into public.wbs (project_id, code, name) values ($1, 'NOCFG', 'Root') returning id", [id])).rows[0]!.id;
    await pg.query(
      `insert into public.activities (project_id, wbs_id, activity_id, activity_name, original_duration, baseline_start, baseline_finish)
       values ($1, $2, 'X-1', 'Task', 10, '2026-06-01', '2026-06-10')`, [id, root]);
    await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PROJECT_PLANNER')", [id, engineer.id]);
    const page = await getProgressPage(db, engineer, id, null);
    expect(page.result).toMatchObject({ ok: false, reason: "NO_APPROVED_CONFIG" });
  });

  it("draft → validation → approval by Planning Manager → previous version superseded", async () => {
    const p = projects[0]!;
    const draft = await createDraftConfig(db, engineer, p.id, settings(), null);
    expect(draft.config).toMatchObject({ status: "DRAFT", version: 2 });
    expect(draft.groupCandidates.map((g) => g.refKey).sort()).toEqual(["COMMISSIONING", "CONSTRUCTION", "ENGINEERING", "PRE_COMMISSIONING", "PROCUREMENT"]);
    expect(draft.validation.valid).toBe(false); // phase weights missing

    const weights = [
      ["ENGINEERING", 10], ["PROCUREMENT", 30], ["CONSTRUCTION", 45], ["PRE_COMMISSIONING", 10], ["COMMISSIONING", 4],
    ].map(([refKey, weight]) => ({ level: "PHASE" as const, refKey: String(refKey), weight: Number(weight) }));
    const wrong = await updateDraftConfig(db, engineer, draft.config.id, { weights });
    expect(wrong.validation.findings.map((f) => f.code)).toEqual(["WEIGHT_SUM_NOT_100"]);
    await expect(approveConfig(db, engineer, draft.config.id)).rejects.toThrow(/cannot be approved/);

    weights[4]!.weight = 5;
    const ok = await updateDraftConfig(db, engineer, draft.config.id, { weights });
    expect(ok.validation.valid).toBe(true);
    // A Planning Engineer cannot approve.
    await expect(approveConfig(db, engineer, draft.config.id)).rejects.toThrow(/Planning Manager/);
    const approved = await approveConfig(db, manager, draft.config.id);
    expect(approved.config).toMatchObject({ status: "APPROVED", approvedByName: "Planning Manager" });
    const statuses = (await pg.query<{ version: number; status: string }>("select version, status from public.progress_weighting_configs where project_id = $1 order by version", [p.id])).rows;
    expect(statuses).toEqual([{ version: 1, status: "SUPERSEDED" }, { version: 2, status: "APPROVED" }]);

    // Progress now uses the approved phase weights: Σ phase weight × phase progress.
    const page = await getProgressPage(db, engineer, p.id, null);
    if (!page.result?.ok) throw new Error("not ok");
    const expected = page.result.phases.reduce((s, x) => s + (x.weight * (x.actualPct ?? 0)), 0);
    expect(page.result.overall.actualPct).toBeCloseTo(expected, 9);
    expect(page.result.phases.find((x) => x.key === "PROCUREMENT")!.weight).toBeCloseTo(0.3, 9);
  });

  it("an approved configuration and its weights cannot be changed or deleted", async () => {
    const p = projects[0]!;
    const approvedId = (await pg.query<{ id: string }>("select id from public.progress_weighting_configs where project_id = $1 and status = 'APPROVED'", [p.id])).rows[0]!.id;
    await expect(updateDraftConfig(db, manager, approvedId, { weights: [] })).rejects.toThrow(/Only a DRAFT/);
    await expectDbError(pg.query("update public.progress_weighting_configs set name = 'x' where id = $1", [approvedId]), /WEIGHTING_LOCKED/);
    await expectDbError(pg.query("delete from public.progress_weighting_configs where id = $1", [approvedId]), /WEIGHTING_LOCKED/);
    await expectDbError(pg.query("update public.progress_weights set weight = 1 where config_id = $1", [approvedId]), /WEIGHTING_LOCKED/);
    const detail = await getConfigDetail(db, engineer, approvedId);
    expect(detail.weights).toHaveLength(5);
  });
});

describe("saving progress per data date", () => {
  it("saves the calculation of a data date into the reporting period and recalculates in place", async () => {
    const p = projects[1]!;
    const page = await getProgressPage(db, engineer, p.id, null);
    if (!page.result?.ok) throw new Error("not ok");
    const first = await saveProgressSnapshot(db, engineer, p.id, page.dataDate!);
    expect(first.periodCreated).toBe(false);
    const rows = (await pg.query<{ level: string; n: number }>(
      "select level::text, count(*)::int n from public.progress_snapshots where reporting_period_id = $1 and weighting_config_id is not null group by 1 order by 1", [first.periodId])).rows;
    expect(rows.map((r) => r.level)).toEqual(["AREA", "DISCIPLINE", "PHASE", "PROJECT", "SYSTEM", "WBS"]);
    const again = await saveProgressSnapshot(db, engineer, p.id, page.dataDate!);
    expect(again.rows).toBe(first.rows);
    const total = (await pg.query<{ n: number }>("select count(*)::int n from public.progress_snapshots where reporting_period_id = $1 and level = 'PROJECT'", [first.periodId])).rows[0]!.n;
    expect(total).toBe(1);
    const saved = await getProgressPage(db, engineer, p.id, page.dataDate);
    expect(saved.savedSnapshot?.weightingVersion).toBe(1);
    expect(saved.savedSnapshot!.actualPct).toBeCloseTo(page.result.overall.actualPct!, 3);
  });

  it("an earlier data date is calculated from the recorded progress of that date", async () => {
    const p = projects[1]!;
    const dates = (await getProgressPage(db, engineer, p.id, null)).availableDates;
    const earlier = dates[dates.length - 5]!;
    const page = await getProgressPage(db, engineer, p.id, earlier);
    if (!page.result?.ok) throw new Error("not ok");
    expect(page.result.isLatestDataDate).toBe(false);
    const stored = (await pg.query<{ actual: number }>("select actual_percent::float8 actual from public.progress_snapshots where project_id = $1 and level = 'PROJECT' and data_date = $2", [p.id, earlier])).rows[0]!;
    expect(Math.abs(page.result.overall.actualPct! - stored.actual)).toBeLessThan(0.01);
    expect(page.result.comparisons.previousWeek?.from.date).toBe(dates[dates.length - 6]);
  });
});
