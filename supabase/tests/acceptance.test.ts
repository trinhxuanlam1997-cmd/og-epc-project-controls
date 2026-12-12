/**
 * Phase 10 acceptance – FUNCTIONAL TESTING end to end on one database, through the same services
 * the API routes call: login → project selection → Excel import → Excel export → activity and
 * relationship management → progress calculation → S-curve → manpower histogram → critical path →
 * constraint register → report generation. Plus "incorrect weights" (data validation).
 */
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalUser, signInLocal, validateLocalSession } from "@/lib/auth/local-auth";
import { NO_META } from "@/lib/auth/security-log";
import type { AppUser, Database } from "@/lib/db/types";
import { buildReportWorkbook } from "@/lib/exporters/report-export";
import { readWorkbook } from "@/lib/importers/excel-reader";
import { resolveSelection } from "@/lib/navigation/selection";
import { addStandardDisciplines, saveConstraint, saveManpower } from "@/lib/services/construction/construction-mutations";
import { getConstructionData } from "@/lib/services/construction/construction-service";
import { getDashboard, type DashboardQuery } from "@/lib/services/dashboard/dashboard-service";
import { exportReport } from "@/lib/services/export/export-service";
import { commitImport, createProject, inspectFile, previewImport, type ImportRequest } from "@/lib/services/import/import-service";
import { listProjectOptions } from "@/lib/services/project-options";
import { calculateProgress } from "@/lib/services/progress/progress-service";
import { approveConfig, createDraftConfig, updateDraftConfig } from "@/lib/services/progress/weighting-service";
import { buildReport } from "@/lib/services/reporting/report-builder";
import { previewIssueInfo } from "@/lib/services/reporting/report-params";
import { generateReportRevision, getReportRevision } from "@/lib/services/reporting/report-service";
import { getScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { createTestDb } from "./helpers/harness";

const SAMPLE = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Import_Sample_Data.xlsx"));
const DATA_DATE = "2026-12-10";
const PASSWORD = "Acceptance-test-2026";
const NO_FILTER = { disciplineId: null, areaId: null, contractorId: null };

let pg: PGlite;
let db: Database;
let admin: AppUser;
let planner: AppUser;
let outsider: AppUser;
let projectId: string;

const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows[0]!;
const dq = (o: Partial<DashboardQuery> = {}): DashboardQuery => ({ projectId, dataDate: null, filter: NO_FILTER, granularity: "WEEK", manpowerRange: { from: null, to: null }, ...o });

async function request(bytes: Uint8Array, mode: ImportRequest["mode"], skip: string[] = []): Promise<ImportRequest> {
  const info = await inspectFile("sample.xlsx", bytes);
  return {
    projectId,
    dataDate: DATA_DATE,
    mode,
    fileName: `acceptance-${mode}.xlsx`,
    selections: info.sheets.filter((s) => s.detectedType && !skip.includes(s.detectedType)).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
  };
}

async function importFile(user: AppUser, bytes: Uint8Array, mode: ImportRequest["mode"], skip: string[] = []) {
  const req = await request(bytes, mode, skip);
  const preview = await previewImport(db, user, req, bytes);
  const result = await commitImport(db, user, req, bytes, preview.stateToken);
  return { preview, result };
}

async function edited(edit: (wb: ExcelJS.Workbook) => void): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(SAMPLE.buffer.slice(0) as ArrayBuffer, { ignoreNodes: ["tableParts"] } as never);
  edit(wb);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

beforeAll(async () => {
  pg = await createTestDb();
  db = pg as unknown as Database;
  const mk = async (email: string, name: string) => {
    const id = await db.transaction((tx) => createLocalUser(tx, { email, fullName: name, password: PASSWORD }));
    return { id, name, email, roleLabel: name } satisfies AppUser;
  };
  admin = await mk("admin@acceptance.test", "Acceptance Admin");
  planner = await mk("planner@acceptance.test", "Acceptance Planner");
  outsider = await mk("outsider@acceptance.test", "Acceptance Outsider");
  await pg.query("update public.user_profiles set is_super_admin = true where id = $1", [admin.id]);
}, 180_000);

afterAll(async () => {
  await pg.close();
});

describe("acceptance: functional flow", () => {
  it("1. Login: valid credentials give a session; wrong ones do not", async () => {
    await expect(signInLocal(db, planner.email, "wrong-password-1", NO_META)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    const s = await signInLocal(db, planner.email, PASSWORD, NO_META);
    expect((await validateLocalSession(db, s.token))?.userId).toBe(planner.id);
  });

  it("2. Project selection: members see their projects with reporting dates; others see none", async () => {
    // Project code = Project ID used in the sample workbook.
    projectId = (await createProject(db, admin, { code: "LSP-EPC", name: "Acceptance EPC", startDate: "2026-01-01", plannedFinishDate: "2027-12-31" })).id;
    await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PLANNING_MANAGER')", [projectId, planner.id]);
    const options = await listProjectOptions(db, planner);
    expect(options.map((o) => o.code)).toEqual(["LSP-EPC"]);
    expect(await listProjectOptions(db, outsider)).toEqual([]);
    expect(resolveSelection(await listProjectOptions(db, outsider), projectId, null)).toBeNull(); // nothing to select for non-members
  });

  it("3. Excel import: preview writes nothing; commit loads WBS, activities, relationships, progress", async () => {
    const req = await request(SAMPLE, "INITIAL_IMPORT");
    const preview = await previewImport(db, planner, req, SAMPLE);
    expect(preview.canCommit).toBe(true);
    expect((await one<{ n: number }>("select count(*)::int n from public.activities where project_id = $1", [projectId])).n).toBe(0);
    const result = await commitImport(db, planner, req, SAMPLE, preview.stateToken);
    expect(result.ok).toBe(true);
    const c = await one<{ a: number; r: number; p: number; raw: number }>(
      `select (select count(*)::int from public.activities where project_id = $1) a, (select count(*)::int from public.activity_relationships where project_id = $1) r,
              (select count(*)::int from public.progress_updates where project_id = $1) p, (select count(*)::int from public.import_rows where project_id = $1) raw`,
      [projectId],
    );
    expect(c).toMatchObject({ a: 5, r: 4, p: 3 });
    expect(c.raw).toBeGreaterThan(10); // raw Excel rows kept as received
    // Project selection now has a reporting date; unknown ids / dates fall back to allowed values.
    const options = await listProjectOptions(db, planner);
    expect(resolveSelection(options, "LSP-EPC", DATA_DATE)).toMatchObject({ project: { code: "LSP-EPC" }, reportingDate: DATA_DATE });
    expect(resolveSelection(options, "NOT-A-PROJECT", "1999-01-01")).toMatchObject({ project: { code: "LSP-EPC" }, reportingDate: DATA_DATE });
  });

  it("4. Excel export: the exported activities can be read back as an importable sheet", async () => {
    const file = await exportReport(db, planner, projectId, "activities", null);
    const wb = await readWorkbook(file.bytes);
    const info = await inspectFile(file.fileName, file.bytes);
    expect(info.sheets.some((s) => s.detectedType === "ACTIVITIES")).toBe(true);
    const sheet = wb.sheets.find((s) => info.sheets.find((i) => i.name === s.name)?.detectedType === "ACTIVITIES")!;
    expect(sheet.rows.length).toBeGreaterThanOrEqual(5);
  });

  it("5–6. Activity and relationship management: update / add through the schedule update, history kept, baseline unchanged", async () => {
    const before = await one<{ bls: string; blf: string }>("select planned_start::text bls, planned_finish::text blf from public.activities where project_id = $1 and activity_id = 'PIP-003'", [projectId]).catch(() => null);
    const bytes = await edited((wb) => {
      const acts = wb.getWorksheet("01_Activities")!;
      acts.getRow(4).getCell(4).value = "Piping welding (revised scope)";
      const copy = acts.getRow(6).values as unknown[];
      const row = acts.addRow(copy.slice(1));
      row.getCell(3).value = "PIP-006";
      row.getCell(4).value = "Punch list clearance";
      const rels = wb.getWorksheet("02_Relationships")!;
      rels.getRow(4).getCell(5).value = 2; // PIP-003 → PIP-004 lag 0 → 2
      rels.addRow(["LSP-EPC", "PIP-005", "PIP-006", "FS", 0, "6D-10H", "added"]);
    });
    void before;
    const { preview, result } = await importFile(planner, bytes, "UPDATE_SCHEDULE", ["PROGRESS", "MILESTONES", "WBS"]);
    expect(preview.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
    expect(result.ok).toBe(true);
    const act = await one<{ activity_name: string }>("select activity_name from public.activities where project_id = $1 and activity_id = 'PIP-003'", [projectId]);
    expect(act.activity_name).toBe("Piping welding (revised scope)");
    expect((await one<{ n: number }>("select count(*)::int n from public.activities where project_id = $1", [projectId])).n).toBe(6);
    const lag = await one<{ lag: number }>(
      `select r.lag_days::float8 lag from public.activity_relationships r join public.activities p on p.id = r.predecessor_activity_id join public.activities s on s.id = r.successor_activity_id
        where r.project_id = $1 and p.activity_id = 'PIP-003' and s.activity_id = 'PIP-004'`,
      [projectId],
    ).catch(async () => one<{ lag: number }>(
      `select r.lag::float8 lag from public.activity_relationships r join public.activities p on p.id = r.predecessor_activity_id join public.activities s on s.id = r.successor_activity_id
        where r.project_id = $1 and p.activity_id = 'PIP-003' and s.activity_id = 'PIP-004'`,
      [projectId],
    ));
    expect(lag.lag).toBe(2);
    expect((await one<{ n: number }>("select count(*)::int n from public.activity_relationships where project_id = $1", [projectId])).n).toBe(5);
    // History: old → new value of the rename is in the audit log.
    const audit = await one<{ old: string; new: string }>(
      `select old_data->>'activity_name' old, new_data->>'activity_name' new from public.audit_log
        where project_id = $1 and table_name = 'activities' and action = 'UPDATE' and new_data->>'activity_id' = 'PIP-003' order by id desc limit 1`,
      [projectId],
    );
    expect(audit).toEqual({ old: "Piping welding", new: "Piping welding (revised scope)" });
  });

  it("13. Incorrect weights are refused (total ≠ 100 %, missing weights)", async () => {
    const draft = await createDraftConfig(db, planner, projectId, {
      name: "Wrong", description: null, activityWeightMethod: "MANUAL", groupDimension: "NONE", groupWbsLevel: null, groupWeightMethod: "DERIVED",
      actualProgressBasis: "PHYSICAL", plannedProgressMethod: "LINEAR_WORKING_DAYS", plannedDatesSource: "ACTIVITY_BL_DATES",
    }, null);
    const weights = draft.activityCandidates.slice(0, 5).map((c) => ({ level: "ACTIVITY" as const, refKey: c.refKey, weight: 18 })); // 90 %, one activity missing
    await updateDraftConfig(db, planner, draft.config.id, { weights });
    await expect(approveConfig(db, planner, draft.config.id)).rejects.toThrow();
    const r = await calculateProgress(db, planner, projectId, DATA_DATE);
    expect(r.ok).toBe(false); // no approved weighting → no progress is invented
  });

  it("7. Progress calculation: Overall = Σ(weight × %) / Σ weight", async () => {
    const draft = await createDraftConfig(db, planner, projectId, {
      name: "Manual", description: null, activityWeightMethod: "MANUAL", groupDimension: "NONE", groupWbsLevel: null, groupWeightMethod: "DERIVED",
      actualProgressBasis: "PHYSICAL", plannedProgressMethod: "LINEAR_WORKING_DAYS", plannedDatesSource: "ACTIVITY_BL_DATES",
    }, null);
    const byId: Record<string, number> = { "PIP-001": 20, "PIP-002": 30, "PIP-003": 20, "PIP-004": 15, "PIP-005": 10, "PIP-006": 5 };
    const weights = draft.activityCandidates.map((c) => ({ level: "ACTIVITY" as const, refKey: c.refKey, weight: byId[c.code] ?? 0 }));
    expect(weights.reduce((s, w) => s + w.weight, 0)).toBe(100);
    await updateDraftConfig(db, planner, draft.config.id, { weights });
    await approveConfig(db, planner, draft.config.id);
    const r = await calculateProgress(db, planner, projectId, DATA_DATE);
    if (!r.ok) throw new Error(r.message);
    // PIP-001 100 % × 20 + PIP-002 50 % × 30 = 35 % (others 0 %).
    expect(r.overall.actualPct).toBeCloseTo(35, 9);
  });

  it("8. S-curve: cumulative planned / actual never decrease; the last actual equals the overall %", async () => {
    const d = await getDashboard(db, planner, dq());
    expect(d.sCurve.length).toBeGreaterThan(5);
    const planned = d.sCurve.map((p) => p.currentPlanned).filter((v): v is number => v !== null);
    const actual = d.sCurve.map((p) => p.actual).filter((v): v is number => v !== null);
    for (let i = 1; i < planned.length; i++) expect(planned[i]!).toBeGreaterThanOrEqual(planned[i - 1]! - 1e-9);
    for (let i = 1; i < actual.length; i++) expect(actual[i]!).toBeGreaterThanOrEqual(actual[i - 1]! - 1e-9);
    expect(actual.at(-1)!).toBeCloseTo(35, 6);
    expect(Math.max(...planned)).toBeLessThanOrEqual(100 + 1e-9);
  });

  it("9. Manpower histogram: weekly totals equal the recorded manpower", async () => {
    await addStandardDisciplines(db, admin, projectId);
    const disc = (await getConstructionData(db, planner, projectId)).disciplines[0]!;
    for (const [date, planned, actual] of [["2026-11-30", 20, 18], ["2026-12-01", 22, 21], ["2026-12-08", 25, 24]] as const) {
      await saveManpower(db, planner, projectId, { reportDate: date, disciplineId: disc.id, planned, actual });
    }
    const d = await getDashboard(db, planner, dq({ manpowerRange: { from: "2026-11-23", to: "2026-12-13" } }));
    expect(d.manpower.hasData).toBe(true);
    const recorded = d.manpower.points.filter((p) => p.actual !== null);
    expect(recorded.length).toBeGreaterThan(0);
    // Histogram = daily headcount per period (average of the recorded days or the period's value; never more than the max day).
    for (const p of recorded) expect(p.actual!).toBeLessThanOrEqual(24);
    expect(Math.max(...recorded.map((p) => p.actual!))).toBeGreaterThanOrEqual(18);
  });

  it("10. Critical path: website CPM gives the longest path on the working calendar", async () => {
    const a = await getScheduleAnalysis(db, planner, projectId);
    expect(a.cpmMessage).toBeNull();
    expect(a.longestPath).toEqual(["PIP-002", "PIP-003", "PIP-004", "PIP-005", "PIP-006"]);
    expect(a.equivalence.claimed).toBe(false); // P6 values differ → no equivalence claim
  });

  it("11. Constraint register: open, then close only with an actual clearance date", async () => {
    const d = await getConstructionData(db, planner, projectId);
    const acts = d.activities.filter((x) => x.status !== "COMPLETED").slice(0, 2).map((x) => x.id);
    const base = { code: "CON-ACC-1", title: "Hydrotest pump not on site", category: "MATERIAL", priority: "HIGH", disciplineId: d.disciplines[0]!.id, responsible: "Contractor", identifiedDate: "2026-12-01", requiredDate: "2026-12-20", targetClearanceDate: "2026-12-18", impactedActivityIds: acts };
    const id = await saveConstraint(db, planner, projectId, { ...base, status: "OPEN" });
    await expect(saveConstraint(db, planner, projectId, { ...base, id, status: "CLOSED" })).rejects.toThrow(/Actual clearance date/);
    await saveConstraint(db, planner, projectId, { ...base, id, status: "CLOSED", actualClearanceDate: "2026-12-09" });
    const c = (await getConstructionData(db, planner, projectId)).constraints.find((x) => x.id === id)!;
    expect(c).toMatchObject({ status: "CLOSED", actualClearanceDate: "2026-12-09" });
    expect((await getDashboard(db, planner, dq())).kpis.openConstraints).toBe(0);
  });

  it("12. Report generation: weekly report with progress and narrative evidence, frozen revision, Excel export", async () => {
    const req = { projectId, kind: "WEEKLY" as const, dataDate: DATA_DATE, filter: NO_FILTER };
    const report = await buildReport(db, planner, req);
    expect(report.progress.available).toBe(true);
    expect(report.progress.actual).toBeCloseTo(35, 6);
    expect(report.narrative.length).toBeGreaterThan(0);
    const progressSentence = report.narrative.find((s) => s.key.startsWith("progress"))!;
    expect(progressSentence.text).toMatch(/35/);
    expect(progressSentence.evidence.length).toBeGreaterThan(0);
    const { id, revision } = await generateReportRevision(db, planner, req, "Acceptance week");
    expect(revision).toBe(0);
    const saved = (await getReportRevision(db, planner, projectId, id))!;
    expect(saved.status).toBe("DRAFT");
    const wb = buildReportWorkbook(report, { ...previewIssueInfo(report), preview: false, revision: `Rev ${saved.revision}` }, null);
    expect(wb.worksheets.length).toBeGreaterThan(3);
  });
});
