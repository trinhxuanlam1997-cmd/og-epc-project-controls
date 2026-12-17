/** Inspection (sheet detection + automatic mapping) and parsing of a "Site & register data" workbook. */
import { autoMapColumns, type ColumnMapping } from "../column-mapping";
import { displayCell, type HeaderCell, type WorkbookData } from "../excel-reader";
import type { ImportIssue } from "../import-types";
import { parseSheet, type ParsedSheet } from "../parse-sheet";
import { detectRegisterSheet, REGISTER_SHEET_DEFS, registerMappingProblems, type RegisterSheetType } from "./register-sheets";

export interface RegisterSheetInfo {
  name: string;
  headerRow: number;
  headers: HeaderCell[];
  rowCount: number;
  detectedType: RegisterSheetType | null;
  mapping: ColumnMapping | null;
  sample: Record<number, string>;
}

export interface RegisterSheetSelection {
  sheetName: string;
  type: RegisterSheetType;
  mapping: ColumnMapping;
}

export function inspectRegisterWorkbook(workbook: WorkbookData): RegisterSheetInfo[] {
  return workbook.sheets.map((s) => {
    const detectedType = detectRegisterSheet(s);
    return {
      name: s.name,
      headerRow: s.headerRowNumber,
      headers: s.headers,
      rowCount: s.rows.length,
      detectedType,
      mapping: detectedType ? autoMapColumns(REGISTER_SHEET_DEFS[detectedType], s.headers) : null,
      sample: Object.fromEntries([...(s.rows[0]?.cells.entries() ?? [])].map(([i, c]) => [i, displayCell(c)])),
    };
  });
}

/** Default selection: every detected sheet with its automatic mapping. */
export function defaultRegisterSelections(sheets: readonly RegisterSheetInfo[]): RegisterSheetSelection[] {
  return sheets.filter((s) => s.detectedType && s.mapping).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! }));
}

export function parseRegisterSheets(workbook: WorkbookData, selections: readonly RegisterSheetSelection[]): { sheets: ParsedSheet<RegisterSheetType>[]; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const sheets: ParsedSheet<RegisterSheetType>[] = [];
  const seen = new Set<RegisterSheetType>();
  const base = { row: null, column: null, value: null, recordKey: null } as const;
  for (const sel of selections) {
    const sheet = workbook.sheets.find((s) => s.name === sel.sheetName);
    if (!sheet) {
      issues.push({ ...base, severity: "ERROR", code: "SHEET_NOT_FOUND", sheet: sel.sheetName, field: null, message: `Sheet "${sel.sheetName}" is not in the workbook.` });
      continue;
    }
    if (seen.has(sel.type)) {
      issues.push({ ...base, severity: "ERROR", code: "SHEET_TYPE_REPEATED", sheet: sel.sheetName, field: null, message: `Only one sheet can be imported as ${REGISTER_SHEET_DEFS[sel.type].label}.` });
      continue;
    }
    seen.add(sel.type);
    const def = REGISTER_SHEET_DEFS[sel.type];
    const mapping: ColumnMapping = {};
    for (const f of def.fields) mapping[f.key] = sel.mapping[f.key] ?? null;
    const problems = registerMappingProblems(def, mapping, sheet.headers);
    if (problems.length) {
      for (const p of problems) issues.push({ ...base, severity: "ERROR", code: "COLUMN_MAPPING", sheet: sheet.name, field: p.field, message: p.message });
      continue;
    }
    sheets.push(parseSheet(sheet, def, mapping));
  }
  return { sheets, issues };
}
