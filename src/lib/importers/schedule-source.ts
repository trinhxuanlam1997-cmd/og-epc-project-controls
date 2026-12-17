/**
 * Schedule source files: Excel workbook (.xlsx) or Primavera P6 export (.xer / .xml).
 * A P6 file is converted into the import sheets of the Excel template, so the same validation,
 * preview and commit apply. For P6 the column mapping is fixed (generated sheets) and recomputed
 * on the server; the user chooses which sheets (WBS, Activities…) to import.
 */
import { autoMapColumns } from "./column-mapping";
import { readWorkbook, type WorkbookData } from "./excel-reader";
import { SHEET_DEFS } from "./field-definitions";
import type { ImportMode } from "./import-types";
import type { SheetSelection } from "./import-pipeline";
import { convertP6, P6_SHEETS, type P6Conversion } from "./p6/p6-convert";
import { P6ReadError, type P6Data } from "./p6/p6-types";
import { readXer } from "./p6/xer-reader";
import { readP6Xml } from "./p6/xml-reader";

export type ScheduleFileKind = "EXCEL" | "P6_XER" | "P6_XML";

export function fileKindOf(fileName: string): ScheduleFileKind | null {
  if (/\.xlsx$/i.test(fileName)) return "EXCEL";
  if (/\.xer$/i.test(fileName)) return "P6_XER";
  if (/\.xml$/i.test(fileName)) return "P6_XML";
  return null;
}

export function readP6(kind: "P6_XER" | "P6_XML", bytes: Uint8Array): P6Data {
  if (bytes.byteLength === 0) throw new P6ReadError("The file is empty.");
  return kind === "P6_XER" ? readXer(bytes) : readP6Xml(bytes);
}

export interface ScheduleSource {
  kind: ScheduleFileKind;
  workbook: WorkbookData;
  p6: P6Conversion | null;
}

export interface SourceOptions {
  /** P6 project to import (P6 files with several projects). */
  p6Project?: string | null;
  /** Root WBS code of the target project. */
  rootWbsCode: string;
  mode: ImportMode;
}

export async function readScheduleSource(fileName: string, bytes: Uint8Array, options: SourceOptions): Promise<ScheduleSource> {
  const kind = fileKindOf(fileName);
  if (kind === null) throw new P6ReadError("Upload an Excel workbook (.xlsx) or a Primavera P6 export (.xer / .xml).");
  if (kind === "EXCEL") return { kind, workbook: await readWorkbook(bytes), p6: null };
  const p6 = convertP6(readP6(kind, bytes), { projectCode: options.p6Project ?? null, rootWbsCode: options.rootWbsCode, mode: options.mode });
  return { kind, workbook: p6.workbook, p6 };
}

/**
 * Sheet selections for a P6 source: the sheet types the user selected, applied to the generated
 * sheets with their automatic mapping (client mappings are not used for generated sheets).
 */
export function p6Selections(workbook: WorkbookData, requested: readonly SheetSelection[]): SheetSelection[] {
  const types = new Set(requested.map((s) => s.type));
  const out: SheetSelection[] = [];
  for (const sheet of workbook.sheets) {
    const type = sheetTypeOfP6(sheet.name);
    if (type && types.has(type)) out.push({ sheetName: sheet.name, type, mapping: autoMapColumns(SHEET_DEFS[type], sheet.headers) });
  }
  return out;
}


export function sheetTypeOfP6(sheetName: string): keyof typeof P6_SHEETS | null {
  for (const [type, name] of Object.entries(P6_SHEETS)) if (name === sheetName) return type as keyof typeof P6_SHEETS;
  return null;
}
