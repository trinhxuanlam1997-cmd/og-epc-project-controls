/**
 * "Site & register data" import workbook (ExcelJS): README + one sheet per register type with the
 * template columns. Blank template, or SAMPLE file filled with SAMPLE DATA rows.
 */
import type ExcelJS from "exceljs";
import { MATERIAL_CATEGORY_OPTIONS, MATERIAL_UOM_OPTIONS } from "@/lib/importers/register/register-plan";
import { REGISTER_SHEET_DEFS, REGISTER_SHEET_ORDER, type RegisterSheetType } from "@/lib/importers/register/register-sheets";
import { excelDate, newWorkbook } from "./excel-writer";

type Cell = string | number | null;

const NAVY = "FF0B2A5B";
const RED = "FFC62828";

const NOTES: Record<RegisterSheetType, string> = {
  QUANTITY_PROGRESS: "Quantity installed per item and day. Quantity Code = existing item of the Construction page. A day already recorded is replaced (WARNING). Cumulative ≤ 150 % of the planned quantity; no date after the Data Date.",
  MANPOWER: "Direct manpower per day, discipline (code or name), area and contractor (codes). Same key = replaced. Actual manpower cannot be after the Data Date (planned can).",
  SITE_RECORDS: "One row per day (HSE, weather). Imported days are DRAFT; confirm them on the Progress Reports page. A CONFIRMED day is refused. Blank counts = 0 (WARNING).",
  EQUIPMENT: "Equipment per day, type and contractor. Working + breakdown ≤ units on site. A CONFIRMED day is refused.",
  MATERIAL_ITEMS: "MTO items linked to an activity (Activity ID). Category / UOM codes in README. Existing code = updated. Need date blank = start of the activity.",
  MATERIAL_MOVEMENTS: "RECEIPT / ISSUE / RETURN appended to the item history (never edited). Issues ≤ receipts, returns ≤ issues, receipts ≤ 150 % of required. A movement already recorded (same item, movement, date, quantity, reference) is refused. Corrections = reversal in the application.",
  RISKS: "Risk ID unique in the project. Probability and Impact 1–5. Status OPEN / MITIGATING / OCCURRED / CLOSED (closed needs Closed Date). A changed assessment adds a dated review (Review Date, default = Data Date).",
};

export function buildRegisterWorkbook(options: { sample?: { projectCode: string; dataDate: string; rows: Partial<Record<RegisterSheetType, Array<Record<string, Cell>>>> } } = {}): ExcelJS.Workbook {
  const wb = newWorkbook();
  const readme = wb.addWorksheet("README");
  readme.columns = [{ width: 26 }, { width: 120 }];
  const title = readme.addRow([options.sample ? "O&G EPC – Site & Register Data import – SAMPLE DATA" : "O&G EPC – Site & Register Data import template"]);
  title.font = { bold: true, size: 14, color: { argb: NAVY } };
  if (options.sample) {
    const s = readme.addRow(["SAMPLE DATA", `Fictitious rows for the SAMPLE project ${options.sample.projectCode} (Data Date ${options.sample.dataDate}). Not real project data.`]);
    s.font = { bold: true, color: { argb: RED } };
  }
  readme.addRow([]);
  readme.addRow(["How to import", "Data Import → Site & register data: upload this file, check the sheets and column mapping, validate (nothing is written), then import (one transaction)."]);
  readme.addRow(["Dates", "Excel dates or YYYY-MM-DD. Nothing may be dated after the project Data Date unless stated."]);
  readme.addRow(["Codes", "Activity ID, discipline, area, contractor, quantity, material and risk codes must exist in the project (materials may be created by the Material Items sheet of the same file)."]);
  readme.addRow(["Category codes", MATERIAL_CATEGORY_OPTIONS.map((o) => `${o.key} (${o.label})`).join(", ")]);
  readme.addRow(["UOM codes", MATERIAL_UOM_OPTIONS.map((o) => o.key).join(", ")]);
  readme.addRow([]);
  for (const type of REGISTER_SHEET_ORDER) {
    const def = REGISTER_SHEET_DEFS[type];
    const r = readme.addRow([`${def.templateName}`, NOTES[type]]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).alignment = { wrapText: true };
  }

  const displayOrder: RegisterSheetType[] = ["QUANTITY_PROGRESS", "MANPOWER", "SITE_RECORDS", "EQUIPMENT", "MATERIAL_ITEMS", "MATERIAL_MOVEMENTS", "RISKS"];
  for (const type of displayOrder) {
    const def = REGISTER_SHEET_DEFS[type];
    const ws = wb.addWorksheet(def.templateName, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = def.fields.map((f) => ({ header: f.label, width: Math.max(14, f.label.length + 4) }));
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    header.height = 30;
    header.alignment = { vertical: "middle", wrapText: true };
    def.fields.forEach((f, i) => {
      if (f.required) ws.getRow(1).getCell(i + 1).note = "Required";
      if (f.kind === "date") ws.getColumn(i + 1).numFmt = "yyyy-mm-dd";
    });
    for (const row of options.sample?.rows[type] ?? []) {
      ws.addRow(def.fields.map((f) => {
        const v = row[f.key] ?? null;
        return f.kind === "date" && typeof v === "string" ? excelDate(v) : v;
      }));
    }
  }
  return wb;
}
