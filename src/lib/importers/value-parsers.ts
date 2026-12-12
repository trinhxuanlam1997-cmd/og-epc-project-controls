/**
 * Converts Excel cell values to typed values. A parser never changes data silently: a value that is
 * converted from another representation returns a `notice` that is reported as a WARNING.
 */
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import type { CellData } from "./excel-reader";
import type { FieldKind, ParsedValue } from "./import-types";

export type ParseResult = { ok: true; value: ParsedValue; notice?: string } | { ok: false; error: string };

const ok = (value: ParsedValue, notice?: string): ParseResult => (notice ? { ok: true, value, notice } : { ok: true, value });
const fail = (error: string): ParseResult => ({ ok: false, error });

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Builds an ISO date when y/m/d form a real calendar date. */
export function makeIsoDate(year: number, month: number, day: number): IsoDate | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Excel serial day number (1900 date system) → ISO date. */
export function excelSerialToIso(serial: number): IsoDate {
  const ms = Math.round((Math.floor(serial) - 25569) * 86_400_000);
  return new Date(ms).toISOString().slice(0, 10);
}

const EXCEL_SERIAL_MIN = 18264; // 1950-01-01
const EXCEL_SERIAL_MAX = 109574; // 2199-12-31

export function parseDateText(input: string): ParseResult {
  // P6 marks actual dates with " A" and constrained dates with "*": these are display markers.
  const text = input.trim().replace(/\s*\*$/, "").replace(/\s+A$/i, "").trim();
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (m) {
    const iso = makeIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
    return iso ? ok(iso) : fail(`"${input}" is not a valid calendar date.`);
  }
  m = text.match(/^(\d{1,2})[-\s/.]([A-Za-z]{3,4})[a-z]*[-\s/.,]+(\d{2}|\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (m) {
    const month = MONTHS[m[2]!.toLowerCase()];
    let year = Number(m[3]);
    if (m[3]!.length === 2) year += year < 70 ? 2000 : 1900;
    const iso = month ? makeIsoDate(year, month, Number(m[1])) : null;
    return iso ? ok(iso) : fail(`"${input}" is not a valid calendar date.`);
  }
  if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(text)) {
    return fail(`"${input}" is ambiguous (day/month order depends on regional settings). Use YYYY-MM-DD or an Excel date cell.`);
  }
  return fail(`"${input}" is not a recognised date. Use YYYY-MM-DD or an Excel date cell.`);
}

export function parseDate(cell: CellData): ParseResult {
  const v = cell.value;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return fail("Invalid date value.");
    const iso = v.toISOString().slice(0, 10);
    const year = Number(iso.slice(0, 4));
    if (year < 1900 || year > 2200) return fail(`Date ${iso} is out of range.`);
    return ok(iso);
  }
  if (typeof v === "number") {
    if (v >= EXCEL_SERIAL_MIN && v <= EXCEL_SERIAL_MAX) {
      const iso = excelSerialToIso(v);
      return ok(iso, `Number ${v} read as Excel date serial → ${iso}. Format the cell as a date to avoid ambiguity.`);
    }
    return fail(`Number ${v} is not a date.`);
  }
  if (typeof v === "string") return parseDateText(v);
  return fail(`Value "${String(v)}" is not a date.`);
}

export function parseNumberValue(cell: CellData): ParseResult {
  const v = cell.value;
  if (typeof v === "number") return Number.isFinite(v) ? ok(v) : fail("Not a finite number.");
  if (typeof v === "string") {
    const text = v.trim().replace(/\s*(d|days?)$/i, "");
    const normalized = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text) ? text.replaceAll(",", "") : text;
    if (/^[-+]?\d+(\.\d+)?$/.test(normalized)) return ok(Number(normalized));
    return fail(`"${v}" is not a number.`);
  }
  return fail(`Value "${String(v)}" is not a number.`);
}

export function parsePercent(cell: CellData): ParseResult {
  const v = cell.value;
  if (typeof v === "string" && /%\s*$/.test(v)) {
    const r = parseNumberValue({ value: v.replace(/%\s*$/, "") });
    return r;
  }
  const r = parseNumberValue(cell);
  if (!r.ok) return r;
  const n = r.value as number;
  if (cell.numFmt?.includes("%") && n >= 0 && n <= 1) {
    const pct = Math.round(n * 100 * 1e6) / 1e6;
    return ok(pct, `Cell formatted as percentage (${n}) read as ${pct}%. The template expects 0–100.`);
  }
  return r;
}

export function parseBoolean(cell: CellData): ParseResult {
  const v = cell.value;
  if (typeof v === "boolean") return ok(v);
  if (typeof v === "number" && (v === 0 || v === 1)) return ok(v === 1);
  if (typeof v === "string") {
    const t = v.trim().toLowerCase();
    if (["yes", "y", "true", "1", "x"].includes(t)) return ok(true);
    if (["no", "n", "false", "0"].includes(t)) return ok(false);
  }
  return fail(`"${String(v)}" is not Yes/No/True/False.`);
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, " ");

const STATUS_MAP: Record<string, ActivityStatus> = {
  "not started": "NOT_STARTED", notstarted: "NOT_STARTED", "tk notstart": "NOT_STARTED",
  "in progress": "IN_PROGRESS", inprogress: "IN_PROGRESS", started: "IN_PROGRESS", "tk active": "IN_PROGRESS", active: "IN_PROGRESS",
  completed: "COMPLETED", complete: "COMPLETED", finished: "COMPLETED", "tk complete": "COMPLETED",
};

const TYPE_MAP: Record<string, ActivityType> = {
  "task dependent": "TASK_DEPENDENT", task: "TASK_DEPENDENT", "tt task": "TASK_DEPENDENT",
  "resource dependent": "RESOURCE_DEPENDENT", "tt rsrc": "RESOURCE_DEPENDENT",
  "level of effort": "LEVEL_OF_EFFORT", loe: "LEVEL_OF_EFFORT", "tt loe": "LEVEL_OF_EFFORT",
  "start milestone": "START_MILESTONE", "tt mile": "START_MILESTONE",
  "finish milestone": "FINISH_MILESTONE", "tt finmile": "FINISH_MILESTONE",
  "wbs summary": "WBS_SUMMARY", "tt wbs": "WBS_SUMMARY",
};

const REL_MAP: Record<string, RelationshipType> = {
  fs: "FS", ss: "SS", ff: "FF", sf: "SF",
  "pr fs": "FS", "pr ss": "SS", "pr ff": "FF", "pr sf": "SF",
  "finish to start": "FS", "start to start": "SS", "finish to finish": "FF", "start to finish": "SF",
};

function parseEnum<T extends string>(cell: CellData, map: Record<string, T>, allowed: string): ParseResult {
  const text = typeof cell.value === "string" ? cell.value : String(cell.value);
  const hit = map[norm(text)];
  return hit ? ok(hit) : fail(`"${text}" is not a valid value. Allowed: ${allowed}.`);
}

export function parseText(cell: CellData): ParseResult {
  const v = cell.value;
  if (v instanceof Date) return ok(v.toISOString().slice(0, 10));
  if (typeof v === "number") return ok(Number.isInteger(v) ? String(v) : String(v));
  if (typeof v === "boolean") return ok(v ? "TRUE" : "FALSE");
  return ok(String(v).trim());
}

/** Parses one cell for a field kind. Blank cells are handled by the caller (value null). */
export function parseCell(kind: FieldKind, cell: CellData): ParseResult {
  if (cell.error) return fail(`Cell contains an Excel error (${cell.error}).`);
  switch (kind) {
    case "text":
      return parseText(cell);
    case "date":
      return parseDate(cell);
    case "number":
      return parseNumberValue(cell);
    case "integer": {
      const r = parseNumberValue(cell);
      if (r.ok && !Number.isInteger(r.value)) return fail(`${String(r.value)} is not a whole number.`);
      return r;
    }
    case "percent":
      return parsePercent(cell);
    case "boolean":
      return parseBoolean(cell);
    case "activityStatus":
      return parseEnum(cell, STATUS_MAP, "Not Started, In Progress, Completed");
    case "activityType":
      return parseEnum(cell, TYPE_MAP, "Task Dependent, Resource Dependent, Level of Effort, Start Milestone, Finish Milestone, WBS Summary");
    case "relationshipType":
      return parseEnum(cell, REL_MAP, "FS, SS, FF, SF");
  }
}
