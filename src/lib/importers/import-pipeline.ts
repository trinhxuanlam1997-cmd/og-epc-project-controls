/** Workbook inspection (sheet detection + automatic mapping) and parsing of the selected sheets. */
import { autoMapColumns, checkMapping, detectSheetType, type ColumnMapping } from "./column-mapping";
import { displayCell, type HeaderCell, type WorkbookData } from "./excel-reader";
import { SHEET_DEFS } from "./field-definitions";
import type { ImportIssue, ImportMode, ImportSheetType } from "./import-types";
import { parseSheet, type ParsedSheet } from "./parse-sheet";

export interface SheetInfo {
  name: string;
  headerRow: number;
  headers: HeaderCell[];
  rowCount: number;
  detectedType: ImportSheetType | null;
  /** Automatic mapping for the detected type (null when not detected). */
  mapping: ColumnMapping | null;
  /** First data row as text, by column index (helps checking the mapping). */
  sample: Record<number, string>;
}

export function inspectWorkbook(workbook: WorkbookData): SheetInfo[] {
  return workbook.sheets.map((s) => {
    const detectedType = detectSheetType(s);
    return {
      name: s.name,
      headerRow: s.headerRowNumber,
      headers: s.headers,
      rowCount: s.rows.length,
      detectedType,
      mapping: detectedType ? autoMapColumns(SHEET_DEFS[detectedType], s.headers) : null,
      sample: Object.fromEntries([...(s.rows[0]?.cells.entries() ?? [])].map(([i, c]) => [i, displayCell(c)])),
    };
  });
}

/**
 * Data Date suggested from the file: the latest valid date in the Data Date column of the detected
 * activities / progress sheets (the user confirms or changes it).
 */
export function suggestDataDate(workbook: WorkbookData, sheets: readonly SheetInfo[]): string | null {
  let best: string | null = null;
  for (const info of sheets) {
    if ((info.detectedType !== "ACTIVITIES" && info.detectedType !== "PROGRESS") || !info.mapping) continue;
    const sheet = workbook.sheets.find((s) => s.name === info.name);
    if (!sheet) continue;
    const parsed = parseSheet(sheet, SHEET_DEFS[info.detectedType], info.mapping);
    for (const row of parsed.rows) {
      const d = row.values.dataDate;
      if (typeof d === "string" && (!best || d > best)) best = d;
    }
  }
  return best;
}

export interface SheetSelection {
  sheetName: string;
  type: ImportSheetType;
  mapping: ColumnMapping;
}

export interface ParseResult {
  sheets: ParsedSheet[];
  /** Selection / mapping problems (sheet level). */
  issues: ImportIssue[];
}

/** Parses the selected sheets with their mappings. Mapping problems are returned as ERROR issues. */
export function parseSelectedSheets(workbook: WorkbookData, selections: readonly SheetSelection[], mode: ImportMode): ParseResult {
  const issues: ImportIssue[] = [];
  const sheets: ParsedSheet[] = [];
  const seenTypes = new Set<ImportSheetType>();
  const base = { row: null, column: null, value: null, recordKey: null } as const;
  for (const sel of selections) {
    const sheet = workbook.sheets.find((s) => s.name === sel.sheetName);
    if (!sheet) {
      issues.push({ ...base, severity: "ERROR", code: "SHEET_NOT_FOUND", sheet: sel.sheetName, field: null, message: `Sheet "${sel.sheetName}" is not in the workbook.` });
      continue;
    }
    if (seenTypes.has(sel.type)) {
      issues.push({ ...base, severity: "ERROR", code: "SHEET_TYPE_REPEATED", sheet: sel.sheetName, field: null, message: `Only one sheet can be imported as ${SHEET_DEFS[sel.type].label}.` });
      continue;
    }
    seenTypes.add(sel.type);
    const def = SHEET_DEFS[sel.type];
    // Keep only known fields; unknown keys are ignored.
    const mapping: ColumnMapping = {};
    for (const f of def.fields) mapping[f.key] = sel.mapping[f.key] ?? null;
    const problems = checkMapping(def, mode, mapping, sheet.headers);
    if (problems.length) {
      for (const p of problems) {
        issues.push({ ...base, severity: "ERROR", code: "COLUMN_MAPPING", sheet: sheet.name, field: p.field, message: p.message });
      }
      continue;
    }
    sheets.push(parseSheet(sheet, def, mapping));
  }
  return { sheets, issues };
}
