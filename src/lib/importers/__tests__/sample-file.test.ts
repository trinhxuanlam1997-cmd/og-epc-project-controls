import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readWorkbook, WorkbookReadError } from "../excel-reader";
import { buildImportPlan } from "../import-plan";
import { inspectWorkbook, parseSelectedSheets, suggestDataDate } from "../import-pipeline";
import { emptyExistingState } from "../import-state";

const SAMPLE = "samples/p6/OG_EPC_P6_Import_Sample_Data.xlsx";
const BLANK = "samples/p6/OG_EPC_P6_Import_Template_Blank.xlsx";

describe("OG_EPC_P6_Import_Sample_Data.xlsx", () => {
  it("is read despite its Excel Tables with absolute part paths", async () => {
    const wb = await readWorkbook(readFileSync(SAMPLE));
    expect(wb.sheets.map((s) => s.name)).toEqual([
      "00_README", "01_Activities", "02_Relationships", "03_Progress", "04_WBS", "05_Milestones", "06_Data_Dictionary",
    ]);
  });

  it("detects the five import sheets and maps every template column automatically", async () => {
    const info = inspectWorkbook(await readWorkbook(readFileSync(SAMPLE)));
    const detected = Object.fromEntries(info.map((s) => [s.name, s.detectedType]));
    expect(detected).toEqual({
      "00_README": null,
      "01_Activities": "ACTIVITIES",
      "02_Relationships": "RELATIONSHIPS",
      "03_Progress": "PROGRESS",
      "04_WBS": "WBS",
      "05_Milestones": "MILESTONES",
      "06_Data_Dictionary": null,
    });
    for (const s of info.filter((x) => x.mapping)) {
      const unmapped = Object.entries(s.mapping!).filter(([, v]) => v === null).map(([k]) => k);
      expect(unmapped, s.name).toEqual([]);
    }
  });

  it("plans an Initial Import of LSP-EPC with no errors", async () => {
    const wb = await readWorkbook(readFileSync(SAMPLE));
    const info = inspectWorkbook(wb);
    const selections = info.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! }));
    const parsed = parseSelectedSheets(wb, selections, "INITIAL_IMPORT");
    expect(parsed.issues).toEqual([]);
    const result = buildImportPlan({
      mode: "INITIAL_IMPORT",
      dataDate: "2026-12-10",
      fileHash: null,
      existing: emptyExistingState("p", "LSP-EPC", "Sample LSP project"),
      sheets: parsed.sheets,
    });
    expect(result.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
    expect(result.canCommit).toBe(true);
    expect(result.summary).toMatchObject({
      newWbs: 2,
      newActivities: 5,
      newRelationships: 4,
      newMilestones: 1,
      invalidRecords: 0,
    });
    // PIP-001 (completed) and PIP-002 (in progress) from 03_Progress; PIP-003 has no progress yet but a row exists (0 %).
    expect(result.plan.progress.map((p) => `${p.activityId}:${p.status}:${p.physicalPct}`).sort()).toEqual([
      "PIP-001:COMPLETED:100",
      "PIP-002:IN_PROGRESS:50",
      "PIP-003:NOT_STARTED:0",
    ]);
    expect(result.plan.rootWbs).toEqual({ code: "LSP-EPC", name: "Sample LSP project", create: true });
    expect(result.plan.calendarsToCreate).toEqual([{ code: "6D-10H", workWeek: [1, 2, 3, 4, 5, 6], hoursPerDay: 10 }]);
    expect(result.plan.subcontractorsToCreate).toEqual(["POS"]);
    // Everything that is not imported as-is is announced as a warning.
    const warnings = new Set(result.issues.filter((i) => i.severity === "WARNING").map((i) => i.code));
    for (const code of ["NEW_CALENDAR", "NEW_SUBCONTRACTOR", "AREA_SYSTEM_NOT_MATCHED", "ROOT_WBS_CREATED", "MISSING_PREDECESSOR", "MISSING_SUCCESSOR", "STATUS_DERIVED"]) {
      expect(warnings, code).toContain(code);
    }
    const pip2 = result.plan.activities.find((a) => a.activityId === "PIP-002")!;
    expect(pip2.state).toMatchObject({ status: "IN_PROGRESS", physicalPct: 50, totalFloat: -5, criticalFlag: true, actualStart: "2026-10-11", actualFinish: null });
  });

  it("suggests the Data Date found in the file", async () => {
    const wb = await readWorkbook(readFileSync(SAMPLE));
    expect(suggestDataDate(wb, inspectWorkbook(wb))).toBe("2026-12-10");
  });

  it("detects nothing to import in the blank template", async () => {
    const info = inspectWorkbook(await readWorkbook(readFileSync(BLANK)));
    expect(info.filter((s) => s.detectedType).map((s) => s.rowCount)).toEqual([0, 0, 0, 0, 0]);
  });

  it("rejects files that are not .xlsx", async () => {
    await expect(readWorkbook(new TextEncoder().encode("a,b,c"))).rejects.toBeInstanceOf(WorkbookReadError);
    await expect(readWorkbook(new Uint8Array())).rejects.toThrow(/empty/);
  });
});
