import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { commitImport, createProject, inspectFile, previewImport, type ImportRequest } from "@/lib/services/import/import-service";
import { addLogicException, getScheduleAnalysis, updateScheduleSettings } from "@/lib/services/schedule/schedule-analysis-service";
import { compareScheduleVersions, createSnapshot, CURRENT_VERSION, listSnapshots } from "@/lib/services/schedule/snapshot-service";
import { createTestDb } from "./helpers/harness";
import { createProjectAsMember } from "./helpers/fixtures";

const admin: AppUser = { id: "00000000-0000-4000-8000-0000000000e1", name: "Planning Manager", email: "a@x.test", roleLabel: "Admin" };
const engineer: AppUser = { id: "00000000-0000-4000-8000-0000000000e2", name: "Planning Engineer", email: "e@x.test", roleLabel: "Engineer" };
const SAMPLE = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Import_Sample_Data.xlsx"));

let pg: PGlite;
let db: Database;
let lsp: string;
let gpp: string;

async function importFile(bytes: Uint8Array, mode: ImportRequest["mode"], dataDate: string, only?: string[]) {
  const info = await inspectFile("f.xlsx", bytes);
  const request: ImportRequest = {
    projectId: lsp, dataDate, mode, fileName: `${mode}.xlsx`,
    selections: info.sheets.filter((s) => s.detectedType && (!only || only.includes(s.detectedType))).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
  };
  const preview = await previewImport(db, admin, request, bytes);
  const result = await commitImport(db, admin, request, bytes, preview.stateToken);
  if (!result.ok) throw new Error(result.message);
}

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, $2), ($3, $4)", [admin.id, admin.email, engineer.id, engineer.email]);
  lsp = (await createProjectAsMember(pg, admin.id, () => createProject(db, admin, { code: "LSP-EPC", name: "LSP", startDate: "2026-01-01", plannedFinishDate: "2027-06-30" }))).id;
  await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PROJECT_PLANNER')", [lsp, engineer.id]);
  gpp = (await pg.query<{ id: string }>("select id from public.projects where code = 'SMP-GPP'")).rows[0]!.id;
  await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PROJECT_PLANNER')", [gpp, engineer.id]);
  await importFile(SAMPLE, "INITIAL_IMPORT", "2026-12-10");
}, 120_000);
afterAll(async () => {
  await pg.close();
});

describe("Excel sample schedule (LSP-EPC)", () => {
  it("calculates the CPM on the 6-day calendar and keeps the P6 fields unchanged", async () => {
    const a = await getScheduleAnalysis(db, engineer, lsp);
    expect(a.cpmMessage).toBeNull();
    const row = (id: string) => a.rows.find((r) => r.activityId === id)!;
    // PIP-002: remaining 6 d from Thu 10-Dec on Mon–Sat → Thu, Fri, Sat, Mon, Tue, Wed 16-Dec.
    expect(row("PIP-002").website).toMatchObject({ remainingStart: "2026-12-10", earlyFinish: "2026-12-16" });
    // PIP-003: 8 d from Thu 17-Dec → Fri 25-Dec (no holiday defined in the imported calendar).
    expect(row("PIP-003").website).toMatchObject({ earlyStart: "2026-12-17", earlyFinish: "2026-12-25" });
    expect(row("PIP-001").website).toBeNull(); // completed: not rescheduled
    expect(row("PIP-002").p6).toMatchObject({ earlyFinish: "2026-12-15", totalFloat: -5, critical: true });
    expect(a.longestPath).toEqual(["PIP-002", "PIP-003", "PIP-004", "PIP-005"]);
  });

  it("reconciles with the imported P6 values and does not claim equivalence when they differ", async () => {
    const a = await getScheduleAnalysis(db, engineer, lsp);
    expect(a.reconciliation!.compared).toBe(4);
    expect(a.reconciliation!.allMatched).toBe(false);
    expect(a.reconciliation!.differences.some((d) => d.activityId === "PIP-002" && d.field === "earlyFinish" && d.p6 === "2026-12-15" && d.website === "2026-12-16")).toBe(true);
    expect(a.equivalence.claimed).toBe(false);
    expect(a.equivalence.statement).toMatch(/NOT equivalent/);
    expect(a.equivalence.unsupported.join(" ")).toMatch(/Day-precision/);
    // P6 flags and the website flag are reported separately.
    expect(a.summary.p6Critical).toBe(4);
  });

  it("logic validation finds the open finish; an approved exception removes it from the open count", async () => {
    let a = await getScheduleAnalysis(db, engineer, lsp);
    expect(a.logic.counts.OPEN_FINISH).toBe(1);
    expect(a.logic.findings.find((f) => f.rule === "OPEN_FINISH")!.activityId).toBe("PIP-005");
    // A Planning Engineer cannot approve exceptions.
    await expect(addLogicException(db, engineer, { projectId: lsp, rule: "OPEN_FINISH", activityCode: "PIP-005", relatedCode: "", reason: "Last activity of the sample scope" })).rejects.toThrow();
    await addLogicException(db, admin, { projectId: lsp, rule: "OPEN_FINISH", activityCode: "PIP-005", relatedCode: "", reason: "Last activity of the sample scope" });
    a = await getScheduleAnalysis(db, engineer, lsp);
    expect(a.logic.counts.OPEN_FINISH).toBe(0);
    expect(a.logic.exceptionsApplied).toBe(1);
  });

  it("settings: must-finish-by gives negative float; only an admin / planning manager may change settings", async () => {
    const before = await getScheduleAnalysis(db, engineer, lsp);
    const s = { ...before.settings, mustFinishBy: "2026-12-26" };
    await expect(updateScheduleSettings(db, engineer, lsp, s)).rejects.toThrow(/Planning Manager/);
    await updateScheduleSettings(db, admin, lsp, s);
    const after = await getScheduleAnalysis(db, engineer, lsp);
    // Project early finish Sat 02-Jan-27 (the imported 6D calendar has no holidays); must finish Sat 26-Dec → −6 working days.
    expect(after.projectEarlyFinish).toBe("2027-01-02");
    expect(after.rows.find((r) => r.activityId === "PIP-005")!.website!.totalFloat).toBe(-6);
    expect(after.summary.negativeFloat).toBe(4);
    expect(after.delays!.negativeFloat.length).toBe(4);
    await updateScheduleSettings(db, admin, lsp, before.settings);
  });

  it("baseline vs current variances and delayed activities", async () => {
    const a = await getScheduleAnalysis(db, engineer, lsp);
    const v = a.variance.find((x) => x.activityId === "PIP-005")!;
    // BL 04→06-Nov (3 d), current 31-Dec → 04-Jan (Thu, Fri, Sat, Mon = 4 working days on 6D calendar)
    expect(v).toMatchObject({ baselineDuration: 3, currentDuration: 4, durationVariance: 1 });
    expect(v.finishVariance).toBeGreaterThan(0);
    expect(a.summary.delayed).toBe(4);
    expect(a.delays!.delayed[0]!.drivingPath.at(0)).toBe("PIP-002");
  });

  it("each import is kept as a schedule version; versions can be compared", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(SAMPLE.buffer.slice(0) as ArrayBuffer, { ignoreNodes: ["tableParts"] } as never);
    const ws = wb.getWorksheet("01_Activities")!;
    ws.getCell(4, 8).value = 10; // PIP-003 original duration 8 → 10
    ws.getCell(4, 10).value = 10;
    ws.getCell(4, 14).value = new Date(Date.UTC(2026, 11, 29)); // current finish
    for (let r = 2; r <= 6; r++) ws.getCell(r, 1).value = "LSP-EPC";
    const rels = wb.getWorksheet("02_Relationships")!;
    rels.getCell(4, 5).value = 2; // PIP-003 → PIP-004 lag 0 → 2
    await importFile(new Uint8Array(await wb.xlsx.writeBuffer()), "UPDATE_SCHEDULE", "2026-12-10", ["ACTIVITIES", "RELATIONSHIPS"]);
    await createSnapshot(db, admin, lsp, "Manual version");
    const versions = await listSnapshots(db, engineer, lsp);
    expect(versions.map((v) => v.source)).toEqual(["MANUAL", "IMPORT", "IMPORT"]);
    expect(versions[2]!.activities).toBe(5);
    const c = await compareScheduleVersions(db, engineer, lsp, versions[2]!.id, CURRENT_VERSION);
    expect(c.durationChanges.map((d) => [d.activityId, d.field, d.from, d.to])).toEqual([["PIP-003", "Original Duration", 8, 10], ["PIP-003", "Remaining Duration", 8, 10]]);
    expect(c.dateChanges.map((d) => [d.activityId, d.field, d.days])).toEqual([["PIP-003", "Finish", 4]]);
    expect(c.modifiedRelationships.map((m) => [m.from.lag, m.to.lag])).toEqual([[0, 2]]);
    expect(c.addedActivities).toEqual([]);
  });
});

describe("multi-period SAMPLE project (SMP-GPP)", () => {
  it("valid network, website critical path and flag comparison", async () => {
    const a = await getScheduleAnalysis(db, engineer, gpp);
    expect(a.cpmMessage).toBeNull();
    expect(a.logic.networkValid).toBe(true);
    expect(a.logic.counts.CIRCULAR_LOGIC).toBe(0);
    expect(a.longestPath.at(-1)).toBe("MS-12");
    expect(a.summary.websiteCritical).toBeGreaterThan(0);
    expect(a.rows.filter((r) => r.website).every((r) => r.website!.totalFloat !== null)).toBe(true);
  });
});
