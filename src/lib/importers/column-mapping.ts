/** Automatic column mapping (file header → template field) and mapping checks. */
import type { HeaderCell, SheetData } from "./excel-reader";
import { requiredFields, SHEET_DEFS, SHEET_TYPES_IN_ORDER, type SheetDef } from "./field-definitions";
import type { ImportMode, ImportSheetType } from "./import-types";

/** Field key → 1-based column index (null = not mapped). */
export type ColumnMapping = Record<string, number | null>;

/** Normalises a header for comparison: lowercase, "(d)"/"(p6)" units removed, punctuation collapsed. */
export function normalizeHeader(text: string): string {
  return text
    .toLowerCase()
    .replace(/\((d|days|p6|%)\)/g, " ")
    .replace(/[^a-z0-9%]+/g, " ")
    .trim();
}

export function autoMapColumns(def: SheetDef<string>, headers: readonly HeaderCell[]): ColumnMapping {
  const byNormal = new Map<string, number>();
  for (const h of headers) {
    const n = normalizeHeader(h.label);
    if (n && !byNormal.has(n)) byNormal.set(n, h.index);
  }
  const used = new Set<number>();
  const mapping: ColumnMapping = {};
  // Pass 1: exact template labels; pass 2: aliases (so a template column is never taken by an alias).
  for (const f of def.fields) {
    const idx = byNormal.get(normalizeHeader(f.label));
    mapping[f.key] = idx !== undefined && !used.has(idx) ? idx : null;
    if (mapping[f.key] !== null) used.add(idx!);
  }
  for (const f of def.fields) {
    if (mapping[f.key] !== null) continue;
    for (const alias of f.aliases ?? []) {
      const idx = byNormal.get(normalizeHeader(alias));
      if (idx !== undefined && !used.has(idx)) {
        mapping[f.key] = idx;
        used.add(idx);
        break;
      }
    }
  }
  return mapping;
}

/** Number of template fields whose label matches a header (for sheet detection). */
export function headerScore(def: SheetDef<string>, headers: readonly HeaderCell[]): number {
  const labels = new Set(headers.map((h) => normalizeHeader(h.label)));
  return def.fields.filter((f) => labels.has(normalizeHeader(f.label))).length;
}

/** Detects which import sheet a worksheet holds, by name first, then by headers. */
export function detectSheetType(sheet: Pick<SheetData, "name" | "headers">): ImportSheetType | null {
  for (const type of SHEET_TYPES_IN_ORDER) {
    const def = SHEET_DEFS[type];
    if (def.namePatterns.some((p) => p.test(sheet.name.trim()))) {
      // A name match must still look like the sheet (protects README / dictionary tabs).
      if (headerScore(def, sheet.headers) >= 2) return type;
    }
  }
  let best: { type: ImportSheetType; score: number } | null = null;
  for (const type of SHEET_TYPES_IN_ORDER) {
    const score = headerScore(SHEET_DEFS[type], sheet.headers);
    if (score >= 3 && (!best || score > best.score)) best = { type, score };
  }
  return best?.type ?? null;
}

export interface MappingProblem {
  field: string;
  message: string;
}

/** Checks a mapping: required fields mapped, columns exist, no column used twice. */
export function checkMapping(def: SheetDef, mode: ImportMode, mapping: ColumnMapping, headers: readonly HeaderCell[]): MappingProblem[] {
  const problems: MappingProblem[] = [];
  const valid = new Set(headers.map((h) => h.index));
  const usedBy = new Map<number, string>();
  for (const f of def.fields) {
    const col = mapping[f.key] ?? null;
    if (col === null) continue;
    if (!valid.has(col)) {
      problems.push({ field: f.label, message: `Mapped column ${col} does not exist in sheet.` });
      continue;
    }
    const other = usedBy.get(col);
    if (other) problems.push({ field: f.label, message: `Column is already mapped to "${other}".` });
    else usedBy.set(col, f.label);
  }
  for (const f of requiredFields(def, mode)) {
    if ((mapping[f.key] ?? null) === null) problems.push({ field: f.label, message: "Required field is not mapped to a column." });
  }
  return problems;
}
