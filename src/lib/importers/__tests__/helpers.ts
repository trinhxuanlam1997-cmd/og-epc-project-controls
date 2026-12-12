/** Test helpers: build WorkbookData in memory and run the full pipeline. */
import { columnLetter, type CellData, type SheetData, type WorkbookData } from "../excel-reader";
import { buildImportPlan, type ImportPlanInput } from "../import-plan";
import { inspectWorkbook, parseSelectedSheets } from "../import-pipeline";
import { emptyExistingState, type ExistingState } from "../import-state";
import type { ImportMode } from "../import-types";

type Cell = string | number | boolean | Date | null;

export function sheet(name: string, headers: string[], rows: Cell[][]): SheetData {
  return {
    name,
    headerRowNumber: 1,
    headers: headers.map((label, i) => ({ index: i + 1, letter: columnLetter(i + 1), label })),
    rows: rows.map((r, i) => {
      const cells = new Map<number, CellData>();
      r.forEach((v, j) => {
        if (v !== null && v !== "") cells.set(j + 1, { value: v });
      });
      return { rowNumber: i + 2, cells };
    }),
  };
}

export const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

export const ACT_HEADERS = [
  "Project ID", "WBS Code", "Activity ID", "Activity Name", "Activity Status", "Activity Type", "Calendar",
  "Original Duration (d)", "Actual Duration (d)", "Remaining Duration (d)", "BL Start", "BL Finish",
  "Current Start", "Current Finish", "Actual Start", "Actual Finish", "Physical % Complete", "Data Date", "Critical Flag (P6)",
];

/** Activity row in ACT_HEADERS order. */
export function act(
  id: string,
  o: Partial<{
    project: string; wbs: string; name: string; status: string; type: string; cal: string; od: number; ad: number | null; rd: number | null;
    bls: string; blf: string; cs: string; cf: string; as: string | null; af: string | null; pct: number; dd: string | null; crit: string;
  }> = {},
): Cell[] {
  return [
    o.project ?? "TST", o.wbs ?? "W.1", id, o.name ?? `Activity ${id}`, o.status ?? "Not Started", o.type ?? "Task Dependent", o.cal ?? "STD",
    o.od ?? 5, o.ad ?? null, o.rd === undefined ? 5 : o.rd, d(o.bls ?? "2026-11-01"), d(o.blf ?? "2026-11-06"),
    d(o.cs ?? "2026-11-01"), d(o.cf ?? "2026-11-06"), o.as ? d(o.as) : null, o.af ? d(o.af) : null, o.pct ?? 0,
    o.dd === null ? null : d(o.dd ?? "2026-12-10"), o.crit ?? "No",
  ];
}

export const REL_HEADERS = ["Project ID", "Predecessor Activity ID", "Successor Activity ID", "Relationship Type", "Lag (d)", "Lag Calendar"];
export const rel = (p: string, s: string, type = "FS", lag: number | null = 0): Cell[] => ["TST", p, s, type, lag, null];

export const WBS_HEADERS = ["Project ID", "WBS Code", "WBS Name", "Parent WBS Code", "WBS Level"];
export const PROG_HEADERS = ["Project ID", "Data Date", "WBS Code", "Activity ID", "Physical % Complete", "Actual Start", "Actual Finish", "Remaining Duration (d)"];

export function testState(): ExistingState {
  const s = emptyExistingState("p-1", "TST", "Test Project");
  s.calendars = [{ id: "cal-1", code: "STD" }];
  return s;
}

export function runPlan(
  workbook: WorkbookData,
  mode: ImportMode,
  existing: ExistingState = testState(),
  extra: Partial<ImportPlanInput> = {},
  dataDate = "2026-12-10",
) {
  const info = inspectWorkbook(workbook);
  const selections = info
    .filter((s) => s.detectedType && s.mapping)
    .map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! }));
  const parsed = parseSelectedSheets(workbook, selections, mode);
  const result = buildImportPlan({ mode, dataDate, fileHash: null, existing, sheets: parsed.sheets, ...extra });
  return { ...result, issues: [...parsed.issues, ...result.issues], info };
}

export const codes = (issues: Array<{ code: string; severity: string }>, severity = "ERROR") =>
  issues.filter((i) => i.severity === severity).map((i) => i.code);
