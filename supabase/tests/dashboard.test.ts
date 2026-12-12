import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { NO_FILTER } from "@/lib/domain/dashboard/filters";
import { buildDashboardWorkbook } from "@/lib/exporters/dashboard-export";
import { readWorkbook } from "@/lib/importers/excel-reader";
import { getDashboard, type DashboardQuery } from "@/lib/services/dashboard/dashboard-service";
import { commitImport, createProject, inspectFile, previewImport } from "@/lib/services/import/import-service";
import { listProjectOptions } from "@/lib/services/project-options";
import { getProgressPage } from "@/lib/services/progress/progress-service";
import { approveConfig, createDraftConfig, updateDraftConfig } from "@/lib/services/progress/weighting-service";
import { createTestDb } from "./helpers/harness";
import { createProjectAsMember } from "./helpers/fixtures";

const user: AppUser = { id: "00000000-0000-4000-8000-0000000000d1", name: "Dashboard Tester", email: "d@x.test", roleLabel: "Planning Manager" };
let pg: PGlite;
let db: Database;
let gpp: string;
let whp: string;

const q = (projectId: string, o: Partial<DashboardQuery> = {}): DashboardQuery => ({ projectId, dataDate: null, filter: NO_FILTER, granularity: "WEEK", manpowerRange: { from: null, to: null }, ...o });
const one = async <T>(sql: string, params: unknown[]) => (await pg.query<T>(sql, params)).rows[0]!;

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, $2)", [user.id, user.email]);
  await pg.query("insert into public.project_members (project_id, user_id, role) select id, $1, 'PLANNING_MANAGER' from public.projects", [user.id]);
  gpp = (await one<{ id: string }>("select id from public.projects where code = 'SMP-GPP'", [])).id;
  whp = (await one<{ id: string }>("select id from public.projects where code = 'SMP-WHP'", [])).id;
}, 120_000);
afterAll(async () => {
  await pg.close();
});

describe("header options from the database", () => {
  it("lists projects with their reporting dates (newest first) and marks sample projects", async () => {
    const options = await listProjectOptions(db, user);
    expect(options.map((o) => [o.code, o.isSample])).toEqual([["SMP-GPP", true], ["SMP-WHP", true]]);
    expect(options[0]!.reportingDates[0]).toBe("2026-11-27");
    expect(options[0]!.reportingDates.length).toBeGreaterThan(50);
  });
});

describe("dashboard on multi-period SAMPLE data", () => {
  it("KPIs agree with the progress engine, manpower and constraint records", async () => {
    const d = await getDashboard(db, user, q(gpp));
    const engine = await getProgressPage(db, user, gpp, null);
    if (!engine.result?.ok) throw new Error("engine");
    expect(d.kpis.plannedPct).toBeCloseTo(engine.result.overall.plannedPct!, 9);
    expect(d.kpis.actualPct).toBeCloseTo(engine.result.overall.actualPct!, 9);
    expect(d.kpis.totalActivities).toBe(engine.result.counts.activities);
    const mp = await one<{ n: number }>("select sum(actual_headcount)::int n from public.manpower_updates where project_id = $1 and report_date = '2026-11-27'", [gpp]);
    expect(d.kpis.manpower).toMatchObject({ date: "2026-11-27", actual: mp.n });
    const open = await one<{ n: number }>(
      "select count(*)::int n from public.constraints where project_id = $1 and status <> 'CANCELLED' and raised_date <= '2026-11-27' and (closed_date is null or closed_date > '2026-11-27')", [gpp]);
    expect(d.kpis.openConstraints).toBe(open.n);
    expect(d.kpis.forecast?.date).toBe("2026-12-04");
    expect(d.kpis.forecast!.pct!).toBeGreaterThan(d.kpis.actualPct!);
    expect(d.kpis.criticalActivities).toBeGreaterThan(0);
  });

  it("S-curve: four series, data date point consistent with the KPIs, weekly and monthly", async () => {
    const weekly = await getDashboard(db, user, q(gpp));
    const at = weekly.sCurve.find((p) => p.date === "2026-11-27")!;
    expect(at.actual).toBeCloseTo(weekly.kpis.actualPct!, 9);
    expect(at.baseline).toBeCloseTo(weekly.kpis.plannedPct!, 9);
    expect(at.forecast).toBeCloseTo(weekly.kpis.actualPct!, 9);
    expect(weekly.sCurve.at(-1)!.forecast).toBeCloseTo(100, 9);
    expect(weekly.sCurve.at(-1)!.baseline).toBeCloseTo(100, 9);
    expect(weekly.sCurve.filter((p) => p.actual !== null).every((p, i, all) => i === 0 || p.actual! >= all[i - 1]!.actual! - 1e-9)).toBe(true);
    const monthly = await getDashboard(db, user, q(gpp, { granularity: "MONTH" }));
    expect(monthly.sCurve.length).toBeLessThan(weekly.sCurve.length / 3);
    expect(monthly.sCurve.some((p) => p.date === "2026-11-27")).toBe(true);
  });

  it("discipline and area breakdowns (unit / zone / module / system / subsystem)", async () => {
    const d = await getDashboard(db, user, q(gpp));
    expect(d.disciplines.map((x) => x.label)).toEqual(["Engineering", "Procurement", "Civil", "Structural", "Mechanical", "Piping", "Electrical", "Instrument", "Pre-commissioning", "Commissioning", "Painting", "Insulation", "Scaffolding"]);
    expect(d.disciplines.filter((x) => !x.hasActivities).map((x) => x.label)).toEqual(["Painting", "Insulation", "Scaffolding"]);
    expect(d.areas.UNIT).toHaveLength(5);
    expect(d.areas.ZONE).toHaveLength(2);
    expect(d.areas.MODULE).toHaveLength(0);
    expect(d.areas.SYSTEM).toHaveLength(5);
    expect(d.areas.SUBSYSTEM).toHaveLength(10);
    expect(d.areas.ZONE.reduce((s, z) => s + z.weight, 0)).toBeCloseTo(1, 9);
    const w = await getDashboard(db, user, q(whp));
    expect(w.areas.MODULE.map((m) => m.label)).toEqual(["B100 Area B100 – Jacket", "B200 Area B200 – Topsides"]);
  });

  it("filters apply to every KPI and chart", async () => {
    const all = await getDashboard(db, user, q(gpp));
    const piping = all.options.disciplines.find((x) => x.code === "PIP")!;
    const d = await getDashboard(db, user, q(gpp, { filter: { ...NO_FILTER, disciplineId: piping.id } }));
    const row = all.disciplines.find((x) => x.key === piping.id)!;
    expect(d.filtered).toBe(true);
    expect(d.kpis.actualPct).toBeCloseTo(row.actualPct!, 9);
    expect(d.kpis.plannedPct).toBeCloseTo(row.plannedPct!, 9);
    expect(d.kpis.totalActivities).toBe(row.activityCount);
    expect(d.sCurve.find((p) => p.date === "2026-11-27")!.actual).toBeCloseTo(row.actualPct!, 9);
    expect(d.disciplines.filter((x) => x.hasActivities).map((x) => x.key)).toEqual([piping.id]);
    const mp = await one<{ n: number }>("select sum(actual_headcount)::int n from public.manpower_updates where project_id = $1 and report_date = '2026-11-27' and discipline_id = $2", [gpp, piping.id]);
    expect(d.kpis.manpower?.actual).toBe(mp.n);

    const zone = all.options.areas.find((a) => a.type === "ZONE")!;
    const z = await getDashboard(db, user, q(gpp, { filter: { ...NO_FILTER, areaId: zone.id } }));
    expect(z.kpis.actualPct).toBeCloseTo(all.areas.ZONE.find((x) => x.key === zone.id)!.actualPct!, 9);
    const zmp = await one<{ n: number }>(
      `select sum(m.actual_headcount)::int n from public.manpower_updates m join public.areas a on a.id = m.area_id
       where m.project_id = $1 and m.report_date = '2026-11-27' and a.parent_id = $2`, [gpp, zone.id]);
    expect(z.kpis.manpower?.actual).toBe(zmp.n);
    expect(z.areas.UNIT.length).toBeLessThan(5);

    const contractor = all.options.contractors[0]!;
    const c = await getDashboard(db, user, q(gpp, { filter: { ...NO_FILTER, contractorId: contractor.id } }));
    expect(c.kpis.totalActivities).toBeLessThan(all.kpis.totalActivities);
  });

  it("manpower histogram: planned / actual up to the data date, forecast after it; date range filter", async () => {
    const d = await getDashboard(db, user, q(gpp));
    const past = d.manpower.points.filter((p) => p.date <= "2026-11-27");
    const future = d.manpower.points.filter((p) => p.date > "2026-11-27");
    expect(past.every((p) => p.actual !== null && p.forecast === null)).toBe(true);
    expect(future.length).toBeGreaterThan(0);
    expect(future.every((p) => p.actual === null && p.forecast !== null)).toBe(true);
    const ranged = await getDashboard(db, user, q(gpp, { manpowerRange: { from: "2026-01-01", to: "2026-06-30" } }));
    expect(ranged.manpower.points.every((p) => p.date >= "2026-01-01" && p.date <= "2026-06-30")).toBe(true);
  });

  it("an earlier data date shows the situation known at that date", async () => {
    const latest = await getDashboard(db, user, q(gpp));
    const earlier = await getDashboard(db, user, q(gpp, { dataDate: "2026-02-27" }));
    expect(earlier.isLatestDataDate).toBe(false);
    expect(earlier.kpis.actualPct!).toBeLessThan(latest.kpis.actualPct!);
    expect(earlier.sCurve.find((p) => p.date === "2026-02-27")!.actual).toBeCloseTo(earlier.kpis.actualPct!, 9);
    const achievedLater = latest.milestones.filter((m) => m.actualDate && m.actualDate > "2026-02-27").map((m) => m.code);
    expect(achievedLater.length).toBeGreaterThan(0);
    for (const code of achievedLater) expect(earlier.milestones.find((m) => m.code === code)!.actualDate).toBeNull();
  });

  it("exports the dashboard to Excel", async () => {
    const d = await getDashboard(db, user, q(gpp));
    const wb = await readWorkbook(new Uint8Array(await buildDashboardWorkbook(d, { discipline: "All", area: "All", contractor: "All" }, user.name).xlsx.writeBuffer()));
    expect(wb.sheets.map((s) => s.name)).toEqual(["00_Info", "KPIs", "S-Curve", "Discipline Progress", "Area Progress", "Manpower", "Milestones"]);
    expect(wb.sheets[2]!.rows.length).toBe(d.sCurve.length);
    expect(wb.sheets[1]!.rows.map((r) => r.cells.get(1)?.value)).toContain("Open Constraints");
  });
});

describe("dashboard on the Excel sample import (single period)", () => {
  let lsp: string;
  beforeAll(async () => {
    lsp = (await createProjectAsMember(pg, user.id, () => createProject(db, user, { code: "LSP-EPC", name: "LSP EPC", startDate: "2026-01-01", plannedFinishDate: "2027-06-30" }))).id;
    const bytes = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Import_Sample_Data.xlsx"));
    const info = await inspectFile("sample.xlsx", bytes);
    const request = {
      projectId: lsp, dataDate: "2026-12-10", mode: "INITIAL_IMPORT" as const, fileName: "OG_EPC_P6_Import_Sample_Data.xlsx",
      selections: info.sheets.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
    };
    const preview = await previewImport(db, user, request, bytes);
    const result = await commitImport(db, user, request, bytes, preview.stateToken);
    if (!result.ok) throw new Error(result.message);
  }, 60_000);

  it("without approved weighting: progress KPIs are not shown, counts / milestones are", async () => {
    const d = await getDashboard(db, user, q(lsp));
    expect(d.project.isSample).toBe(false);
    expect(d.progressMessage).toMatch(/No approved weighting/);
    expect(d.kpis).toMatchObject({ plannedPct: null, actualPct: null, totalActivities: 5, completedActivities: 1, manpower: null, openConstraints: 0 });
    expect(d.sCurve).toEqual([]);
    expect(d.milestones.map((m) => [m.code, m.status, m.varianceDays])).toEqual([["M-001", "DELAYED", 57]]);
  });

  it("with an approved weighting: S-curve, KPIs and empty breakdowns for missing dimensions", async () => {
    const draft = await createDraftConfig(db, user, lsp, {
      name: "Manual", description: null, activityWeightMethod: "MANUAL", groupDimension: "NONE", groupWbsLevel: null, groupWeightMethod: "DERIVED",
      actualProgressBasis: "PHYSICAL", plannedProgressMethod: "LINEAR_WORKING_DAYS", plannedDatesSource: "ACTIVITY_BL_DATES",
    }, null);
    const weights = draft.activityCandidates.map((c, i) => ({ level: "ACTIVITY" as const, refKey: c.refKey, weight: [20, 30, 25, 15, 10][i]! }));
    await updateDraftConfig(db, user, draft.config.id, { weights });
    await approveConfig(db, user, draft.config.id);
    const d = await getDashboard(db, user, q(lsp));
    expect(d.progressMessage).toBeNull();
    expect(d.kpis.actualPct).toBeCloseTo(35, 9);
    expect(d.kpis.plannedPct).toBeCloseTo(100, 9);
    expect(d.sCurve.length).toBeGreaterThan(5);
    expect(d.sCurve.at(-1)!.forecast).toBeCloseTo(100, 9);
    expect(d.disciplines.map((x) => x.label)).toEqual(["No discipline"]);
    expect(Object.values(d.areas).every((list) => list.length === 0)).toBe(true);
    expect(d.manpower).toMatchObject({ hasData: false, points: [] });
  });
});
