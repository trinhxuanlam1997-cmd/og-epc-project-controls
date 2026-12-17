/** Applies a column mapping to a worksheet: typed values per row plus cell-level issues. */
import type { ColumnMapping } from "./column-mapping";
import { displayCell, type SheetData } from "./excel-reader";
import type { SheetDef } from "./field-definitions";
import type { ImportIssue, ParsedRow } from "./import-types";
import { parseCell } from "./value-parsers";

export interface ParsedSheet<T extends string = SheetDef["type"]> {
  sheet: string;
  def: SheetDef<T>;
  mapping: ColumnMapping;
  /** Field key → column letter of the mapped column. */
  columns: Record<string, string | null>;
  rows: ParsedRow[];
  issues: ImportIssue[];
}

const KEY_FIELDS: Record<string, readonly string[]> = {
  ACTIVITIES: ["activityId"],
  PROGRESS: ["activityId"],
  WBS: ["wbsCode"],
  MILESTONES: ["milestoneId"],
  RELATIONSHIPS: ["predecessorId", "successorId"],
};

/** Business key of a parsed row, e.g. "PIP-001" or "PIP-001 → PIP-002". */
export function recordKeyOf(def: SheetDef<string>, values: ParsedRow["values"]): string | null {
  const parts = (def.keyFields ?? KEY_FIELDS[def.type] ?? []).map((k) => values[k]).filter((v) => v !== null && v !== undefined && v !== "");
  return parts.length ? parts.map(String).join(" → ") : null;
}

export function parseSheet<T extends string>(sheet: SheetData, def: SheetDef<T>, mapping: ColumnMapping): ParsedSheet<T> {
  const issues: ImportIssue[] = [];
  const rows: ParsedRow[] = [];
  const headerByIndex = new Map(sheet.headers.map((h) => [h.index, h]));
  const mappedFields = def.fields.filter((f) => mapping[f.key] !== null && mapping[f.key] !== undefined);

  // Unique raw keys even when two columns share a header label.
  const rawKeys = new Map<number, string>();
  const seenLabels = new Map<string, number>();
  for (const h of sheet.headers) {
    const n = (seenLabels.get(h.label) ?? 0) + 1;
    seenLabels.set(h.label, n);
    rawKeys.set(h.index, n === 1 ? h.label : `${h.label} (${h.letter})`);
  }

  for (const row of sheet.rows) {
    const hasMappedContent = mappedFields.some((f) => row.cells.has(mapping[f.key]!));
    if (!hasMappedContent) continue;

    const raw: ParsedRow["raw"] = {};
    for (const [index, key] of rawKeys) {
      const cell = row.cells.get(index);
      if (!cell) raw[key] = null;
      else if (cell.error) raw[key] = cell.error;
      else if (cell.value instanceof Date) raw[key] = displayCell(cell);
      else raw[key] = cell.value;
    }

    const values: ParsedRow["values"] = {};
    const rowIssues: ImportIssue[] = [];
    for (const f of mappedFields) {
      const col = mapping[f.key]!;
      const cell = row.cells.get(col);
      if (!cell) {
        values[f.key] = null;
        continue;
      }
      const r = parseCell(f.kind, cell);
      const base = {
        sheet: sheet.name,
        row: row.rowNumber,
        column: headerByIndex.get(col)?.letter ?? null,
        field: f.label,
        value: displayCell(cell),
        recordKey: null,
      };
      if (r.ok) {
        values[f.key] = r.value === "" ? null : r.value;
        if (r.notice) rowIssues.push({ ...base, severity: "WARNING", code: "VALUE_CONVERTED", message: r.notice });
      } else {
        values[f.key] = null;
        rowIssues.push({
          ...base,
          severity: "ERROR",
          code: f.kind === "date" ? "INVALID_DATE_FORMAT" : "INVALID_VALUE",
          message: r.error,
        });
      }
    }
    const key = recordKeyOf(def, values);
    for (const issue of rowIssues) issue.recordKey = key;
    issues.push(...rowIssues);
    rows.push({
      sheet: sheet.name,
      rowNumber: row.rowNumber,
      values,
      mapped: new Set(mappedFields.map((f) => f.key)),
      raw,
      hasError: rowIssues.some((i) => i.severity === "ERROR"),
    });
  }
  const columns: Record<string, string | null> = {};
  for (const f of def.fields) {
    const col = mapping[f.key];
    columns[f.key] = col === null || col === undefined ? null : (headerByIndex.get(col)?.letter ?? null);
  }
  return { sheet: sheet.name, def, mapping, columns, rows, issues };
}
