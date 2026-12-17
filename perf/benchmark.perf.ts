/**
 * Performance benchmark on SYNTHETIC SAMPLE schedules (1,000 / 5,000 / 10,000 activities,
 * up to 50,000 relationships) through the real services on a fresh in-memory PostgreSQL (PGlite):
 * Excel read, validation + diff, import commit, weighting, progress engine, dashboard
 * (S-curve, histogram, breakdowns), CPM analysis, weekly report, Excel export, and the same schedule
 * imported from a Primavera P6 XER file (Phase 11).
 *
 * Usage: npm run perf   (PERF_SIZES="1000:2500,5000:12500,10000:50000" to choose sizes)
 * Writes docs/acceptance/performance-results.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import type { AppUser, Database } from "@/lib/db/types";
import { getDashboard } from "@/lib/services/dashboard/dashboard-service";
import { exportReport } from "@/lib/services/export/export-service";
import { commitImport, createProject, inspectFile, previewImport, type ImportRequest } from "@/lib/services/import/import-service";
import { calculateProgress } from "@/lib/services/progress/progress-service";
import { approveConfig, createDraftConfig } from "@/lib/services/progress/weighting-service";
import { buildReport } from "@/lib/services/reporting/report-builder";
import { getScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { buildSyntheticSchedule, syntheticSpanDays, syntheticWorkbook, syntheticXer } from "@/lib/sample-data/synthetic-schedule";
import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { createTestDb } from "../supabase/tests/helpers/harness";

const SIZES = (process.env.PERF_SIZES ?? "1000:2500,5000:12500,10000:50000").split(",").map((s) => s.split(":").map(Number) as [number, number]);
const PROJECT_START = "2026-01-01";
/** Data date at 40 % of the baseline span: completed, in-progress and future work in every size. */
const dataDateFor = (n: number) => new Date(Date.parse(`${PROJECT_START}T00:00:00Z`) + Math.round(syntheticSpanDays(n) * 0.4) * 86_400_000).toISOString().slice(0, 10);
const user: AppUser = { id: "00000000-0000-4000-8000-00000000fe01", name: "Benchmark", email: "bench@local.test", roleLabel: "Planning Manager" };

let stepNo = 0;
async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = performance.now();
  const r = await fn();
  const ms = Math.round(performance.now() - t);
  process.stderr.write(`  step ${++stepNo}: ${ms} ms\n`);
  return [r, ms];
}

interface Result {
  activities: number;
  relationships: number;
  fileKB: number;
  ms: Record<string, number>;
  checks: Record<string, unknown>;
}

async function run(nAct: number, nRel: number): Promise<Result> {
  const code = `PERF-${nAct}`;
  const DATA_DATE = dataDateFor(nAct);
  const pg = await createTestDb();
  const db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, $2)", [user.id, user.email]);
  await pg.query("update public.user_profiles set is_super_admin = true where id = $1", [user.id]);
  const project = await createProject(db, user, { code, name: `${code} synthetic`, startDate: "2026-01-01", plannedFinishDate: "2029-12-31" });

  const schedule = buildSyntheticSchedule({ projectCode: code, activities: nAct, relationships: nRel, dataDate: DATA_DATE, projectStart: PROJECT_START });
  const bytes = await syntheticWorkbook(schedule, code);
  const ms: Record<string, number> = {};

  const [info, tInspect] = await timed(() => inspectFile(`${code}.xlsx`, bytes));
  ms.excelRead = tInspect;
  const request: ImportRequest = {
    projectId: project.id,
    dataDate: DATA_DATE,
    mode: "INITIAL_IMPORT",
    fileName: `${code}.xlsx`,
    selections: info.sheets.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
  };
  const [preview, tPreview] = await timed(() => previewImport(db, user, request, bytes));
  ms.validateAndDiff = tPreview;
  if (!preview.canCommit) {
    const errors = preview.issues.filter((i) => i.severity === "ERROR").slice(0, 5);
    throw new Error(`Synthetic file not importable: ${JSON.stringify(errors)}`);
  }
  const [commit, tCommit] = await timed(() => commitImport(db, user, request, bytes, preview.stateToken));
  ms.importCommit = tCommit;
  if (!commit.ok) throw new Error(commit.message);
  ms.importTotal = ms.excelRead + ms.validateAndDiff + ms.importCommit;

  const [, tWeight] = await timed(async () => {
    const draft = await createDraftConfig(db, user, project.id, {
      name: "Equal", description: null, activityWeightMethod: "EQUAL", groupDimension: "NONE", groupWbsLevel: null, groupWeightMethod: "DERIVED",
      actualProgressBasis: "PHYSICAL", plannedProgressMethod: "LINEAR_WORKING_DAYS", plannedDatesSource: "ACTIVITY_BL_DATES",
    }, null);
    await approveConfig(db, user, draft.config.id);
  });
  ms.weightingSetup = tWeight;
  const [engine, tEngine] = await timed(() => calculateProgress(db, user, project.id, DATA_DATE));
  ms.progressEngine = tEngine;
  const [dash, tDash] = await timed(() =>
    getDashboard(db, user, { projectId: project.id, dataDate: null, filter: { disciplineId: null, areaId: null, contractorId: null }, granularity: "WEEK", manpowerRange: { from: null, to: null } }),
  );
  ms.dashboard = tDash;
  const [cpm, tCpm] = await timed(() => getScheduleAnalysis(db, user, project.id));
  ms.cpmAnalysis = tCpm;
  const [, tReport] = await timed(() => buildReport(db, user, { projectId: project.id, kind: "WEEKLY", dataDate: DATA_DATE, filter: { disciplineId: null, areaId: null, contractorId: null } }));
  ms.weeklyReport = tReport;
  const [file, tExport] = await timed(() => exportReport(db, user, project.id, "activities", null));
  ms.excelExport = tExport;

  // Primavera P6 XER of the same schedule into a second project (read + convert, validate, commit).
  const xer = new TextEncoder().encode(syntheticXer(schedule, code, DATA_DATE));
  const p6Project = await createProject(db, user, { code: `${code}-XER`, name: `${code} XER`, startDate: "2026-01-01", plannedFinishDate: "2029-12-31" });
  const [p6Info, tP6Read] = await timed(() => inspectFile(`${code}.xer`, xer));
  ms.p6XerRead = tP6Read;
  const p6Request: ImportRequest = {
    projectId: p6Project.id,
    dataDate: DATA_DATE,
    mode: "INITIAL_IMPORT",
    fileName: `${code}.xer`,
    selections: p6Info.sheets.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
    p6Project: code,
  };
  const [p6Preview, tP6Preview] = await timed(() => previewImport(db, user, p6Request, xer));
  ms.p6ValidateAndDiff = tP6Preview;
  if (!p6Preview.canCommit) throw new Error(`Synthetic XER not importable: ${JSON.stringify(p6Preview.issues.filter((i) => i.severity === "ERROR").slice(0, 5))}`);
  const [p6Commit, tP6Commit] = await timed(() => commitImport(db, user, p6Request, xer, p6Preview.stateToken));
  ms.p6ImportCommit = tP6Commit;
  if (!p6Commit.ok) throw new Error(p6Commit.message);
  ms.p6ImportTotal = ms.p6XerRead + ms.p6ValidateAndDiff + ms.p6ImportCommit;
  const p6Counts = (await pg.query<{ a: number; raw: number }>("select (select count(*)::int from public.activities where project_id = $1) a, (select count(*)::int from public.p6_raw_records where project_id = $1) raw", [p6Project.id])).rows[0]!;

  const counts = (await pg.query<{ a: number; r: number }>("select (select count(*)::int from public.activities where project_id = $1) a, (select count(*)::int from public.activity_relationships where project_id = $1) r", [project.id])).rows[0]!;
  await pg.close();
  return {
    activities: nAct,
    relationships: nRel,
    fileKB: Math.round(bytes.length / 1024),
    ms,
    checks: {
      importedActivities: counts.a,
      importedRelationships: counts.r,
      importWarnings: preview.issues.filter((i) => i.severity === "WARNING").length,
      overallActualPct: "ok" in engine && engine.ok ? Number(engine.overall.actualPct?.toFixed(3)) : null,
      sCurvePoints: dash.sCurve.length,
      cpmMessage: cpm.cpmMessage,
      longestPathLength: cpm.longestPath.length,
      dataDate: DATA_DATE,
      exportKB: Math.round(file.bytes.length / 1024),
      xerKB: Math.round(xer.length / 1024),
      xerGzipKB: Math.round(gzipSync(xer).length / 1024),
      p6ImportedActivities: p6Counts.a,
      p6RawRecords: p6Counts.raw,
    },
  };
}

it("benchmark", async () => {
const results: Result[] = [];
for (const [a, r] of SIZES) {
  process.stdout.write(`Benchmark ${a} activities / ${r} relationships ... `);
  const res = await run(a, r);
  results.push(res);
  console.log(JSON.stringify(res.ms), JSON.stringify(res.checks));
  // The measured work must be real: everything imported, progress between 0 and 100 %, a critical path.
  expect(res.checks).toMatchObject({ importedActivities: a, importedRelationships: r, cpmMessage: null, p6ImportedActivities: a });
  expect(res.checks.overallActualPct as number).toBeGreaterThan(0);
  expect(res.checks.overallActualPct as number).toBeLessThan(100);
  expect(res.checks.longestPathLength as number).toBeGreaterThan(0);
}
mkdirSync(new URL("../docs/acceptance/", import.meta.url), { recursive: true });
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
writeFileSync(
  new URL("../docs/acceptance/performance-results.json", import.meta.url),
  JSON.stringify({ generatedAt: new Date().toISOString(), app: pkg.version, node: process.version, cpu: cpus()[0]?.model, cores: cpus().length, memoryGB: Math.round(totalmem() / 2 ** 30), database: "PGlite (in-memory, single process)", results }, null, 2),
);
console.log("Wrote docs/acceptance/performance-results.json");
}, 3_600_000);
