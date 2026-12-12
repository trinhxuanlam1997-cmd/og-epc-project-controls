/**
 * Phase 10 acceptance – FILE UPLOAD SECURITY: only real .xlsx workbooks within the limits are read;
 * everything else is refused before any parsing / database access.
 */
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, MAX_ROWS_PER_SHEET, readWorkbook, WorkbookReadError } from "../excel-reader";
import { checkXlsxArchive, MAX_UNCOMPRESSED_BYTES } from "../zip-guard";

const SAMPLE = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Import_Sample_Data.xlsx"));

/** Minimal zip writer (deflate) to craft hostile archives. */
function zip(entries: { name: string; data: Uint8Array; declaredSize?: number }[]): Uint8Array {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const body = deflateRawSync(e.data);
    const size = e.declaredSize ?? e.data.length;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(name.length, 26);
    local.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, dir, end]));
}
const xml = (s: string) => new TextEncoder().encode(s);

async function refused(bytes: Uint8Array, message: RegExp) {
  await expect(readWorkbook(bytes)).rejects.toBeInstanceOf(WorkbookReadError);
  await expect(readWorkbook(bytes)).rejects.toThrow(message);
}

describe("acceptance: file upload security", () => {
  it("the real sample workbook passes the archive checks", async () => {
    const check = checkXlsxArchive(SAMPLE);
    expect(check.ok).toBe(true);
    expect((await readWorkbook(SAMPLE)).sheets.length).toBeGreaterThan(3);
  });

  it("empty, oversized and non-zip files (CSV, legacy .xls, HTML, executable) are refused", async () => {
    await refused(new Uint8Array(), /empty/);
    await refused(new Uint8Array(MAX_FILE_BYTES + 1).fill(0x50), /larger than 20 MB/);
    await refused(xml("Activity ID,Name\nA1,Test\n"), /not an Excel .xlsx/);
    await refused(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), /not an Excel .xlsx/);
    await refused(xml("<html><script>alert(1)</script></html>"), /not an Excel .xlsx/);
    await refused(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]), /not an Excel .xlsx/);
  });

  it("corrupt or truncated archives are refused", async () => {
    await refused(SAMPLE.slice(0, Math.floor(SAMPLE.length / 2)), /not a valid .xlsx archive/);
    await refused(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]), /not a valid .xlsx archive/);
  });

  it("a zip that is not a workbook, or with path-traversal part names, is refused", async () => {
    await refused(zip([{ name: "readme.txt", data: xml("hello") }]), /not an Excel workbook/);
    await refused(zip([{ name: "[Content_Types].xml", data: xml("<Types/>") }, { name: "xl/../../evil.sh", data: xml("rm -rf /") }]), /invalid part name/);
  });

  it("zip bombs are refused from the central directory, before decompression", async () => {
    const big = new Uint8Array(40 * 1024 * 1024); // 40 MB of zeros → ~40 KB compressed
    const bomb = zip([{ name: "[Content_Types].xml", data: xml("<Types/>") }, { name: "xl/worksheets/sheet1.xml", data: big }]);
    expect(bomb.length).toBeLessThan(200 * 1024);
    await refused(bomb, /abnormal compression ratio/);
    const declared = zip([{ name: "[Content_Types].xml", data: xml("<Types/>") }, { name: "xl/worksheets/sheet1.xml", data: xml("<x/>"), declaredSize: MAX_UNCOMPRESSED_BYTES + 1 }]);
    await refused(declared, /expands to/);
  });

  it("a sheet above the row limit is refused", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("01_Activities");
    ws.addRow(["Activity ID"]);
    for (let i = 0; i <= MAX_ROWS_PER_SHEET; i++) ws.addRow([`A${i}`]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    await refused(bytes, /more than 100000 rows/);
  }, 120_000);

  it("formula cells are read as values, never evaluated", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("01_Activities");
    ws.addRow(["Activity ID", "Activity Name"]);
    ws.addRow(["A1", { formula: 'HYPERLINK("http://evil.test","x")', result: "x" }]);
    ws.addRow(["A2", "=cmd|' /C calc'!A0"]);
    const data = await readWorkbook(new Uint8Array(await wb.xlsx.writeBuffer()));
    const rows = data.sheets[0]!.rows;
    expect(rows.map((r) => r.cells.get(2)?.value)).toEqual(["x", "=cmd|' /C calc'!A0"]);
  });
});
