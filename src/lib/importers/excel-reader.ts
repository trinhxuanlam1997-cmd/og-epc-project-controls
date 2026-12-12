/**
 * Reads an .xlsx workbook (ExcelJS) into plain sheet/row/cell data. No database access.
 *
 * Notes on real-world files:
 * - Workbooks written by some tools reference Excel Tables with absolute part paths
 *   ("/xl/tables/table1.xml"), which ExcelJS cannot resolve. Table definitions are not needed to
 *   read cell values, so the <tableParts> node is ignored.
 * - Dates come back as JS Dates at UTC midnight for date-formatted cells.
 */
import ExcelJS from "exceljs";
import { checkXlsxArchive } from "./zip-guard";

export type CellPrimitive = string | number | boolean | Date | null;

export interface CellData {
  value: CellPrimitive;
  /** Excel number format of the cell (used to detect percent / date formatted numbers). */
  numFmt?: string;
  /** Set when the cell holds an Excel error (#N/A, #REF!…). */
  error?: string;
}

export interface HeaderCell {
  /** 1-based column index. */
  index: number;
  /** Column letter, e.g. "C". */
  letter: string;
  label: string;
}

export interface SheetRow {
  /** Excel row number (1-based). */
  rowNumber: number;
  /** Cells by 1-based column index. */
  cells: Map<number, CellData>;
}

export interface SheetData {
  name: string;
  headerRowNumber: number;
  headers: HeaderCell[];
  rows: SheetRow[];
}

export interface WorkbookData {
  sheets: SheetData[];
}

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_ROWS_PER_SHEET = 100_000;

export class WorkbookReadError extends Error {}

export function columnLetter(index: number): string {
  let n = index;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function toCellData(cell: ExcelJS.Cell): CellData | null {
  const raw = cell.value as unknown;
  const numFmt = cell.numFmt || undefined;
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) return { value: raw, numFmt };
  if (typeof raw === "string") return raw.trim() === "" ? null : { value: raw, numFmt };
  if (typeof raw === "number" || typeof raw === "boolean") return { value: raw, numFmt };
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if ("error" in obj) return { value: null, error: String(obj.error), numFmt };
    if ("richText" in obj && Array.isArray(obj.richText)) {
      const text = (obj.richText as Array<{ text: string }>).map((r) => r.text).join("");
      return text.trim() === "" ? null : { value: text, numFmt };
    }
    if ("formula" in obj || "sharedFormula" in obj) {
      const result = obj.result as unknown;
      if (result === undefined || result === null) return null;
      if (typeof result === "object" && result !== null && "error" in result) {
        return { value: null, error: String((result as { error: unknown }).error), numFmt };
      }
      if (result instanceof Date || typeof result === "string" || typeof result === "number" || typeof result === "boolean") {
        return { value: result, numFmt };
      }
      return null;
    }
    if ("text" in obj) return { value: String(obj.text), numFmt }; // hyperlink
  }
  return { value: String(raw), numFmt };
}

function cellText(cell: CellData | undefined): string {
  if (!cell || cell.value === null) return "";
  if (cell.value instanceof Date) return cell.value.toISOString().slice(0, 10);
  return String(cell.value).trim();
}

/** Reads all worksheets. The header row is the first non-empty row of each sheet. */
export async function readWorkbook(buffer: ArrayBuffer | Uint8Array): Promise<WorkbookData> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength === 0) throw new WorkbookReadError("The file is empty.");
  if (bytes.byteLength > MAX_FILE_BYTES) throw new WorkbookReadError(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  // xlsx files are zip archives ("PK" signature).
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new WorkbookReadError("The file is not an Excel .xlsx workbook (legacy .xls and CSV are not supported).");
  }

  const archive = checkXlsxArchive(bytes);
  if (!archive.ok) throw new WorkbookReadError(archive.reason);

  const workbook = new ExcelJS.Workbook();
  try {
    const options = { ignoreNodes: ["tableParts"] } as unknown as Parameters<typeof workbook.xlsx.load>[1];
    await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, options);
  } catch (error) {
    throw new WorkbookReadError(`The workbook could not be read: ${(error as Error).message}`);
  }

  const sheets: SheetData[] = [];
  for (const ws of workbook.worksheets) {
    const rows: SheetRow[] = [];
    let header: SheetRow | null = null;
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cells = new Map<number, CellData>();
      row.eachCell({ includeEmpty: false }, (cell, col) => {
        const data = toCellData(cell);
        if (data) cells.set(col, data);
      });
      if (cells.size === 0) return;
      if (!header) header = { rowNumber, cells };
      else rows.push({ rowNumber, cells });
    });
    if (rows.length > MAX_ROWS_PER_SHEET) {
      throw new WorkbookReadError(`Sheet "${ws.name}" has more than ${MAX_ROWS_PER_SHEET} rows.`);
    }
    const headerRow = header as SheetRow | null;
    const headers: HeaderCell[] = headerRow
      ? [...headerRow.cells.entries()]
          .map(([index, cell]) => ({ index, letter: columnLetter(index), label: cellText(cell) }))
          .filter((h) => h.label !== "")
          .sort((a, b) => a.index - b.index)
      : [];
    sheets.push({ name: ws.name, headerRowNumber: headerRow?.rowNumber ?? 1, headers, rows });
  }
  return { sheets };
}

/** Text of a cell as shown to users in reports (dates as YYYY-MM-DD). */
export function displayCell(cell: CellData | undefined): string {
  if (!cell) return "";
  if (cell.error) return cell.error;
  return cellText(cell);
}
