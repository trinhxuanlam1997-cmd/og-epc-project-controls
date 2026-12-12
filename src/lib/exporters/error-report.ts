/** Import error report workbook: every issue with sheet, Excel row, column/cell and reason. */
import type ExcelJS from "exceljs";
import type { ImportIssue } from "@/lib/importers/import-types";
import { addDataSheet, addInfoSheet, newWorkbook } from "./excel-writer";

export function buildErrorReport(input: { fileName: string; projectCode?: string | null; generatedAt: Date; issues: readonly ImportIssue[] }): ExcelJS.Workbook {
  const wb = newWorkbook();
  const errors = input.issues.filter((i) => i.severity === "ERROR");
  const warnings = input.issues.filter((i) => i.severity === "WARNING");
  const rows = new Set(errors.filter((i) => i.row !== null).map((i) => `${i.sheet}:${i.row}`));
  addInfoSheet(wb, "Import validation report", [
    ["File", input.fileName],
    ["Project", input.projectCode ?? ""],
    ["Generated at (UTC)", input.generatedAt.toISOString().replace("T", " ").slice(0, 19)],
    ["Errors", String(errors.length)],
    ["Invalid rows", String(rows.size)],
    ["Warnings", String(warnings.length)],
    ["Result", errors.length ? "NOT IMPORTABLE – correct the errors and validate again." : "No errors – the file can be imported."],
  ]);
  const ws = addDataSheet<ImportIssue>(
    wb,
    "Issues",
    [
      { header: "Severity", type: "text", value: (i) => i.severity },
      { header: "Sheet", type: "text", width: 18, value: (i) => i.sheet || "(file)" },
      { header: "Excel Row", type: "integer", value: (i) => i.row },
      { header: "Column", type: "text", width: 9, value: (i) => i.column },
      { header: "Cell", type: "text", width: 9, value: (i) => (i.column && i.row ? `${i.column}${i.row}` : null) },
      { header: "Field", type: "text", width: 24, value: (i) => i.field },
      { header: "Value", type: "text", width: 20, value: (i) => i.value },
      { header: "Record", type: "text", width: 22, value: (i) => i.recordKey },
      { header: "Rule", type: "text", width: 28, value: (i) => i.code },
      { header: "Reason", type: "text", width: 90, value: (i) => i.message },
    ],
    [...errors, ...warnings],
  );
  [...errors, ...warnings].forEach((issue, idx) => {
    ws.getCell(idx + 2, 1).font = { bold: true, color: { argb: issue.severity === "ERROR" ? "FFC62828" : "FFE67E00" } };
  });
  return wb;
}
