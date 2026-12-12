/** Shared ExcelJS helpers: styled data sheets (header, freeze, filter, formats) and info sheet. */
import ExcelJS from "exceljs";
import type { IsoDate } from "@/lib/types/project";

export type ColumnType = "text" | "date" | "number" | "integer" | "percent" | "boolean";

export interface SheetColumn<T> {
  header: string;
  width?: number;
  type: ColumnType;
  value: (row: T) => string | number | boolean | IsoDate | null | undefined;
}

const NAVY = "FF0B2A5B";
const WHITE = "FFFFFFFF";

export function newWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "O&G EPC Project Controls";
  wb.created = new Date();
  return wb;
}

/** ISO date → Excel date cell (UTC midnight). */
export function excelDate(iso: IsoDate | null | undefined): Date | null {
  return iso ? new Date(`${iso}T00:00:00Z`) : null;
}

const NUM_FMT: Partial<Record<ColumnType, string>> = {
  date: "yyyy-mm-dd",
  number: "0.##",
  integer: "0",
  percent: "0.##",
};

export function addDataSheet<T>(wb: ExcelJS.Workbook, name: string, columns: ReadonlyArray<SheetColumn<T>>, rows: readonly T[]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = columns.map((c) => ({ header: c.header, width: c.width ?? Math.max(12, c.header.length + 2) }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: WHITE } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  header.alignment = { vertical: "middle", wrapText: true };
  header.height = 30;
  for (const row of rows) {
    ws.addRow(
      columns.map((c) => {
        const v = c.value(row);
        if (v === undefined || v === null || v === "") return null;
        if (c.type === "date") return excelDate(String(v));
        if (c.type === "boolean") return v === true ? "Yes" : "No";
        return v;
      }),
    );
  }
  columns.forEach((c, i) => {
    const fmt = NUM_FMT[c.type];
    if (fmt) ws.getColumn(i + 1).numFmt = fmt;
  });
  if (columns.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rows.length + 1), column: columns.length } };
  return ws;
}

/** First sheet with report identification (keeps data sheets in importable template layout). */
export function addInfoSheet(wb: ExcelJS.Workbook, title: string, entries: ReadonlyArray<[string, string]>): ExcelJS.Worksheet {
  const ws = wb.addWorksheet("00_Info");
  ws.columns = [{ width: 26 }, { width: 80 }];
  const t = ws.addRow([title]);
  t.font = { bold: true, size: 14, color: { argb: NAVY } };
  ws.addRow([]);
  for (const [k, v] of entries) {
    const r = ws.addRow([k, v]);
    r.getCell(1).font = { bold: true };
  }
  return ws;
}

export async function workbookToBuffer(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/** Safe download file name. */
export function fileNamePart(text: string): string {
  return text.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "export";
}
