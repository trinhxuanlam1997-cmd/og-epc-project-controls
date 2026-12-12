import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { inspectFile, commitImport, createProject, listImportBatches, previewImport, type ImportRequest } from "@/lib/services/import/import-service";
import { createTestDb } from "./helpers/harness";
import { createProjectAsMember } from "./helpers/fixtures";

const SAMPLE = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Import_Sample_Data.xlsx"));
const planner: AppUser = { id: "00000000-0000-4000-8000-0000000000a1", name: "Test Planner", email: "p@x.test", roleLabel: "Planner" };
const client: AppUser = { id: "00000000-0000-4000-8000-0000000000a2", name: "Test Client", email: "c@x.test", roleLabel: "Client" };

let pg: PGlite;
let db: Database;
let projectId: string;

async function requestFor(bytes: Uint8Array, mode: ImportRequest["mode"], dataDate = "2026-12-10", only?: string[]): Promise<ImportRequest> {
  const info = await inspectFile("sample.xlsx", bytes);
  return {
    projectId,
    dataDate,
    mode,
    fileName: "OG_EPC_P6_Import_Sample_Data.xlsx",
    selections: info.sheets
      .filter((s) => s.detectedType && (!only || only.includes(s.detectedType)))
      .map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
  };
}

/** Writes a copy of the sample with cells changed (sheet name → row → column → value). */
async function editedSample(edit: (wb: ExcelJS.Workbook) => void): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(SAMPLE.buffer.slice(0) as ArrayBuffer, { ignoreNodes: ["tableParts"] } as never);
  edit(wb);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const count = async (table: string) =>
  (await pg.query<{ n: number }>(`select count(*)::int n from public.${table} where project_id = $1`, [projectId])).rows[0]!.n;

beforeAll(async () => {
  pg = await createTestDb();
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, $2), ($3, $4)", [planner.id, planner.email, client.id, client.email]);
  projectId = (await createProjectAsMember(pg, planner.id, () => createProject(db, planner, { code: "LSP-EPC", name: "LSP EPC (test)", startDate: "2026-01-01", plannedFinishDate: "2027-12-31" }), "PROJECT_PLANNER")).id;
  await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'CLIENT')", [projectId, client.id]);
});
afterAll(async () => {
  await pg.close();
});

describe("Excel import service", () => {
  it("preview writes nothing", async () => {
    const preview = await previewImport(db, planner, await requestFor(SAMPLE, "INITIAL_IMPORT"), SAMPLE);
    expect(preview.canCommit).toBe(true);
    expect(preview.summary).toMatchObject({ newActivities: 5, newRelationships: 4, newWbs: 2, newMilestones: 1 });
    expect(await count("activities")).toBe(0);
    expect(await count("import_batches")).toBe(0);
  });

  it("a read-only user cannot import; the transaction leaves no partial data", async () => {
    const request = await requestFor(SAMPLE, "INITIAL_IMPORT");
    const preview = await previewImport(db, client, request, SAMPLE);
    const result = await commitImport(db, client, request, SAMPLE, preview.stateToken);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.reason).toBe("FAILED");
    for (const table of ["activities", "wbs", "activity_relationships", "progress_updates", "import_rows", "project_calendars"]) {
      expect(await count(table), table).toBe(0);
    }
  });

  it("refuses to commit when the schedule changed after the preview", async () => {
    const request = await requestFor(SAMPLE, "INITIAL_IMPORT");
    const result = await commitImport(db, planner, request, SAMPLE, "stale-token");
    expect(result).toMatchObject({ ok: false, reason: "STALE" });
  });

  it("Initial Import commits everything in one batch with raw rows and history", async () => {
    const request = await requestFor(SAMPLE, "INITIAL_IMPORT");
    const preview = await previewImport(db, planner, request, SAMPLE);
    const result = await commitImport(db, planner, request, SAMPLE, preview.stateToken);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.counts).toMatchObject({
      activitiesInserted: 5, relationshipsInserted: 4, wbsInserted: 3, milestonesInserted: 1, progressInserted: 3,
      calendarsCreated: 1, subcontractorsCreated: 1,
    });
    const batch = (await pg.query<Record<string, unknown>>("select * from public.import_batches where id = $1", [result.batchId])).rows[0]!;
    expect(batch).toMatchObject({ status: "COMMITTED", import_mode: "INITIAL_IMPORT", source_type: "EXCEL", file_name: "OG_EPC_P6_Import_Sample_Data.xlsx", imported_by: planner.id });
    expect((batch.data_date as Date).toISOString().slice(0, 10)).toBe("2026-12-10");
    // Raw source rows are kept exactly as read (P6 data unchanged).
    const raw = (await pg.query<{ raw: Record<string, unknown> }>(
      "select raw from public.import_rows where import_batch_id = $1 and record_key = 'PIP-002' and record_type = 'ACTIVITY'", [result.batchId])).rows[0]!.raw;
    expect(raw).toMatchObject({ "Activity ID": "PIP-002", "Area / System": "Zone 1 / Piping", "Total Float (d)": -5, "Critical Flag (P6)": "Yes" });
    expect(await count("import_rows")).toBe(15); // 5 activities + 4 relationships + 3 progress + 2 WBS + 1 milestone
    const a = (await pg.query<Record<string, unknown>>(
      "select activity_status, physical_percent_complete::float8 pct, total_float::float8 tf, critical_flag_p6, actual_start::text from public.activities where activity_id = 'PIP-002'")).rows[0]!;
    expect(a).toEqual({ activity_status: "IN_PROGRESS", pct: 50, tf: -5, critical_flag_p6: true, actual_start: "2026-10-11" });
    const project = (await pg.query<{ d: string }>("select current_data_date::text d from public.projects where id = $1", [projectId])).rows[0]!;
    expect(project.d).toBe("2026-12-10");
    // Audit trail records who changed what.
    const audit = (await pg.query<{ n: number }>("select count(*)::int n from public.audit_log where project_id = $1 and changed_by = $2", [projectId, planner.id])).rows[0]!;
    expect(audit.n).toBeGreaterThan(10);
  });

  it("the same file cannot be imported twice", async () => {
    const request = await requestFor(SAMPLE, "UPDATE_SCHEDULE");
    const preview = await previewImport(db, planner, request, SAMPLE);
    expect(preview.issues.map((i) => i.code)).toContain("FILE_ALREADY_IMPORTED");
  });

  it("Progress Update appends a new period and updates progress only", async () => {
    const next = await editedSample((wb) => {
      const ws = wb.getWorksheet("03_Progress")!;
      for (const r of [2, 3, 4]) ws.getCell(r, 2).value = new Date(Date.UTC(2026, 11, 17));
      ws.getCell(3, 5).value = 80; // PIP-002 50 → 80
      ws.getCell(3, 9).value = 2;
      ws.getCell(4, 5).value = 10; // PIP-003 starts
      ws.getCell(4, 7).value = new Date(Date.UTC(2026, 11, 15));
      ws.getCell(4, 9).value = 7;
    });
    const request = await requestFor(next, "PROGRESS_UPDATE", "2026-12-17", ["PROGRESS"]);
    const preview = await previewImport(db, planner, request, next);
    expect(preview.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
    expect(preview.summary).toMatchObject({ newActivities: 0, updatedActivities: 2 });
    const result = await commitImport(db, planner, request, next, preview.stateToken);
    expect(result.ok).toBe(true);
    const history = (await pg.query<{ data_date: string; pct: number }>(
      `select u.data_date::text, u.physical_percent_complete::float8 pct from public.progress_updates u
       join public.activities a on a.id = u.activity_id where a.activity_id = 'PIP-002' order by u.data_date`)).rows;
    expect(history).toEqual([{ data_date: "2026-12-10", pct: 50 }, { data_date: "2026-12-17", pct: 80 }]);
    const pip3 = (await pg.query<{ s: string; d: string }>("select activity_status s, current_finish::text d from public.activities where activity_id = 'PIP-003'")).rows[0]!;
    expect(pip3).toEqual({ s: "IN_PROGRESS", d: "2026-12-25" }); // schedule dates untouched
  });

  it("an invalid file is refused with row-level errors and recorded as FAILED", async () => {
    const bad = await editedSample((wb) => {
      const ws = wb.getWorksheet("01_Activities")!;
      ws.getCell(3, 3).value = "PIP-001"; // duplicate Activity ID
      ws.getCell(4, 23).value = 150; // Physical % out of range
    });
    const request = await requestFor(bad, "UPDATE_SCHEDULE", "2026-12-17");
    const preview = await previewImport(db, planner, request, bad);
    expect(preview.canCommit).toBe(false);
    const errs = preview.issues.filter((i) => i.severity === "ERROR").map((i) => `${i.code}@${i.sheet}!${i.column}${i.row}`);
    expect(errs).toEqual(expect.arrayContaining(["DUPLICATE_ACTIVITY_ID@01_Activities!C2", "DUPLICATE_ACTIVITY_ID@01_Activities!C3", "INVALID_PERCENTAGE@01_Activities!W4"]));
    const result = await commitImport(db, planner, request, bad, preview.stateToken);
    expect(result).toMatchObject({ ok: false, reason: "VALIDATION" });
    const history = await listImportBatches(db, planner, projectId);
    // The read-only attempt is not recorded: RLS also prevents that user from writing a batch.
    expect(history.map((h) => h.status)).toEqual(["FAILED", "COMMITTED", "COMMITTED"]);
  });
});

describe("Excel export", () => {
  it("exports the five reports from the imported project", async () => {
    const { exportReport } = await import("@/lib/services/export/export-service");
    const { readWorkbook } = await import("@/lib/importers/excel-reader");
    const sheetsOf = async (report: Parameters<typeof exportReport>[3], date: string | null = null) => {
      const file = await exportReport(db, planner, projectId, report, date);
      const wb = await readWorkbook(file.bytes);
      return { file, wb, data: wb.sheets[1]! };
    };
    const acts = await sheetsOf("activities");
    expect(acts.file.fileName).toBe("LSP-EPC_activities_2026-12-17.xlsx");
    expect(acts.wb.sheets.map((s) => s.name)).toEqual(["00_Info", "01_Activities"]);
    expect(acts.data.rows).toHaveLength(5);
    expect(acts.data.headers.map((h) => h.label)).toEqual((await readWorkbook(readFileSync("samples/p6/OG_EPC_P6_Import_Template_Blank.xlsx"))).sheets[1]!.headers.map((h) => h.label));

    expect((await sheetsOf("relationships")).data.rows).toHaveLength(4);
    const progress = await sheetsOf("progress", "2026-12-10");
    expect(progress.data.rows).toHaveLength(3);
    const critical = await sheetsOf("critical");
    expect(critical.data.rows.map((r) => r.cells.get(1)?.value)).toEqual(["PIP-002", "PIP-003", "PIP-004", "PIP-005"]);
    const ms = await sheetsOf("milestones");
    expect(ms.data.rows[0]!.cells.get(10)?.value).toBe("Forecast delayed");
    expect(ms.data.rows[0]!.cells.get(8)?.value).toBe(57);
  });

  it("an exported schedule can be imported again (round trip)", async () => {
    const { exportReport } = await import("@/lib/services/export/export-service");
    const other = await createProjectAsMember(pg, planner.id, () => createProject(db, planner, { code: "LSP-COPY", name: "Copy", startDate: "2026-01-01", plannedFinishDate: "2027-12-31" }), "PROJECT_PLANNER");
    const merged = new ExcelJS.Workbook();
    for (const report of ["activities", "relationships"] as const) {
      const file = await exportReport(db, planner, projectId, report, null);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.bytes.buffer.slice(0) as ArrayBuffer);
      const src = wb.worksheets[1]!;
      const dst = merged.addWorksheet(src.name);
      src.eachRow((row, n) => {
        dst.getRow(n).values = row.values as ExcelJS.CellValue[];
      });
      dst.getRow(1).getCell(1).value = "Project ID";
      src.eachRow((row, n) => {
        if (n > 1) dst.getRow(n).getCell(1).value = "LSP-COPY";
      });
    }
    // WBS of the copy: same codes.
    const wbs = merged.addWorksheet("04_WBS");
    wbs.addRow(["Project ID", "WBS Code", "WBS Name", "Parent WBS Code", "WBS Level"]);
    wbs.addRow(["LSP-COPY", "WBS-C", "Construction", null, 1]);
    wbs.addRow(["LSP-COPY", "WBS-C.01", "Piping", "WBS-C", 2]);
    const bytes = new Uint8Array(await merged.xlsx.writeBuffer());
    const info = await inspectFile("copy.xlsx", bytes);
    const request: ImportRequest = {
      projectId: other.id,
      dataDate: "2026-12-17",
      mode: "INITIAL_IMPORT",
      fileName: "copy.xlsx",
      selections: info.sheets.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
    };
    const preview = await previewImport(db, planner, request, bytes);
    expect(preview.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
    expect(preview.summary).toMatchObject({ newActivities: 5, newRelationships: 4 });
    const result = await commitImport(db, planner, request, bytes, preview.stateToken);
    expect(result.ok).toBe(true);
    const compare = `select a.activity_id, a.activity_status, a.physical_percent_complete::float8, a.current_start::text, a.current_finish::text,
                            a.baseline_start::text, a.total_float::float8, a.critical_flag_p6
                     from public.activities a join public.projects p on p.id = a.project_id where p.code = $1 order by 1`;
    expect((await pg.query(compare, ["LSP-COPY"])).rows).toEqual((await pg.query(compare, ["LSP-EPC"])).rows);
  });

  it("error report lists every issue with sheet, row, cell and reason", async () => {
    const { buildErrorReport } = await import("@/lib/exporters/error-report");
    const { readWorkbook } = await import("@/lib/importers/excel-reader");
    const wb = buildErrorReport({
      fileName: "bad.xlsx",
      generatedAt: new Date("2026-12-11T00:00:00Z"),
      issues: [
        { severity: "WARNING", code: "NEW_CALENDAR", sheet: "01_Activities", row: null, column: null, field: "Calendar", value: "6D", recordKey: null, message: "will be created" },
        { severity: "ERROR", code: "DUPLICATE_ACTIVITY_ID", sheet: "01_Activities", row: 3, column: "C", field: "Activity ID", value: "PIP-001", recordKey: "PIP-001", message: "appears 2 times" },
      ],
    });
    const read = await readWorkbook(new Uint8Array(await wb.xlsx.writeBuffer()));
    const issues = read.sheets[1]!;
    expect(issues.rows[0]!.cells.get(1)?.value).toBe("ERROR");
    expect(issues.rows[0]!.cells.get(5)?.value).toBe("C3");
    expect(issues.rows[0]!.cells.get(10)?.value).toBe("appears 2 times");
  });
});
