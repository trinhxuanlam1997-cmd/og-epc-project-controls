/**
 * Builds the import plan: validates the parsed sheets against each other and against the project's
 * current schedule, then lists what the import would insert / update / leave unchanged and which
 * existing records are not in the file. Pure function — the import service loads the existing
 * state and executes the plan in one transaction.
 *
 * Principles (CLAUDE.md §5, §7):
 * - Nothing is changed silently: every conversion, default or derived value is reported as a WARNING.
 * - Records missing from the file are never deleted automatically (only explicit selections in
 *   FULL_REFRESH, and never activities with progress history).
 * - The baseline is never modified (milestone register baseline dates are kept; differences warned).
 */
import { compareDates } from "@/lib/domain/dates";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { findCycles } from "@/lib/validation/schedule-integrity";
import { MODE_SHEETS, SHEET_DEFS } from "./field-definitions";
import {
  ACTIVITY_COMPARE_FIELDS,
  type ActivityState,
  type ExistingActivity,
  type ExistingProgress,
  type ExistingState,
} from "./import-state";
import type { ImportIssue, ImportMode, ImportSheetType, IssueSeverity, ParsedRow, ParsedValue } from "./import-types";
import type { ParsedSheet } from "./parse-sheet";

// ---------------------------------------------------------------------------
// Plan types
// ---------------------------------------------------------------------------
export type RecordAction = "INSERT" | "UPDATE" | "UNCHANGED";

export interface FieldChange {
  field: string;
  label: string;
  from: ParsedValue;
  to: ParsedValue;
}

interface SourceRef {
  sheet: string | null;
  row: number | null;
}

export interface WbsChange extends SourceRef {
  code: string;
  name: string;
  parentCode: string | null;
  depth: number;
  action: RecordAction;
  changes: FieldChange[];
  existingId: string | null;
}

export interface ActivityChange extends SourceRef {
  activityId: string;
  action: RecordAction;
  state: ActivityState;
  changes: FieldChange[];
  existingId: string | null;
}

export interface RelationshipChange extends SourceRef {
  key: string;
  predecessor: string;
  successor: string;
  type: RelationshipType;
  lag: number;
  lagCalendar: string | null;
  action: RecordAction;
  changes: FieldChange[];
  existingId: string | null;
}

export interface MilestoneChange extends SourceRef {
  code: string;
  name: string;
  wbsCode: string | null;
  baselineDate: IsoDate;
  scheduledDate: IsoDate | null;
  forecastDate: IsoDate | null;
  actualDate: IsoDate | null;
  totalFloat: number | null;
  activityId: string | null;
  action: RecordAction;
  changes: FieldChange[];
  existingId: string | null;
}

export interface ProgressEntry extends SourceRef {
  activityId: string;
  dataDate: IsoDate;
  revision: number;
  status: ActivityStatus;
  physicalPct: number;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  remainingDuration: number | null;
  remarks: string | null;
  /** True for the period of the selected data date. */
  isCurrent: boolean;
}

export interface DeletionCandidate {
  kind: "ACTIVITY" | "RELATIONSHIP";
  key: string;
  existingId: string;
  description: string;
  deletable: boolean;
  reason: string | null;
  selected: boolean;
}

export type ImportRecordType = "WBS" | "ACTIVITY" | "RELATIONSHIP" | "PROGRESS" | "MILESTONE";

export interface PlannedRow {
  sheet: string;
  row: number;
  recordType: ImportRecordType;
  recordKey: string | null;
  action: "INSERT" | "UPDATE" | "UNCHANGED" | "SKIPPED";
  raw: ParsedRow["raw"];
}

export interface ImportSummary {
  totalRows: number;
  newWbs: number;
  updatedWbs: number;
  newActivities: number;
  updatedActivities: number;
  unchangedActivities: number;
  activitiesNotInFile: number;
  deletedActivities: number;
  newRelationships: number;
  updatedRelationships: number;
  unchangedRelationships: number;
  relationshipsNotInFile: number;
  deletedRelationships: number;
  newMilestones: number;
  updatedMilestones: number;
  progressRecords: number;
  invalidRecords: number;
  warningRecords: number;
  errorCount: number;
  warningCount: number;
}

export interface ImportPlan {
  mode: ImportMode;
  dataDate: IsoDate;
  projectCode: string;
  /** Project root WBS; `fromFile`: the WBS sheet contains the root itself (same code as the root). */
  rootWbs: { code: string; name: string; create: boolean; fromFile?: boolean };
  calendarsToCreate: Array<{ code: string; workWeek: number[]; hoursPerDay: number }>;
  subcontractorsToCreate: string[];
  wbs: WbsChange[];
  activities: ActivityChange[];
  relationships: RelationshipChange[];
  milestones: MilestoneChange[];
  progress: ProgressEntry[];
  deletions: DeletionCandidate[];
  rows: PlannedRow[];
}

export interface ImportPlanInput {
  mode: ImportMode;
  dataDate: IsoDate;
  fileHash: string | null;
  existing: ExistingState;
  sheets: readonly ParsedSheet[];
  /** Explicit deletion selections (FULL_REFRESH only): activity IDs and relationship keys. */
  selectedDeletions?: { activities?: readonly string[]; relationships?: readonly string[] };
}

export interface ImportPlanResult {
  plan: ImportPlan;
  issues: ImportIssue[];
  summary: ImportSummary;
  /** True when there is no ERROR and the plan may be committed. */
  canCommit: boolean;
}

/** Import target recorded on the batch (and used for the duplicate file check). */
export function importTargetOf(mode: ImportMode): "PROGRESS" | "CURRENT_SCHEDULE" {
  return mode === "PROGRESS_UPDATE" ? "PROGRESS" : "CURRENT_SCHEDULE";
}

export function relationshipKey(predecessor: string, successor: string): string {
  return `${predecessor} → ${successor}`;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const up = (s: string) => s.trim().toUpperCase();

function str(row: ParsedRow, key: string): string | null {
  const v = row.values[key];
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}
function num(row: ParsedRow, key: string): number | null {
  const v = row.values[key];
  return typeof v === "number" ? v : null;
}
function date(row: ParsedRow, key: string): IsoDate | null {
  const v = row.values[key];
  return typeof v === "string" && v !== "" ? v : null;
}
const has = (row: ParsedRow, key: string) => row.mapped.has(key);

function sameValue(a: ParsedValue | undefined, b: ParsedValue | undefined): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-9;
  return (a ?? null) === (b ?? null);
}

export function deriveStatus(actualStart: IsoDate | null, actualFinish: IsoDate | null): ActivityStatus {
  if (actualFinish) return "COMPLETED";
  if (actualStart) return "IN_PROGRESS";
  return "NOT_STARTED";
}

const MILESTONE_TYPES: ReadonlySet<ActivityType> = new Set(["START_MILESTONE", "FINISH_MILESTONE"]);
const OPEN_END_EXEMPT: ReadonlySet<ActivityType> = new Set(["LEVEL_OF_EFFORT", "WBS_SUMMARY"]);
const STATUS_LABEL: Record<ActivityStatus, string> = { NOT_STARTED: "Not Started", IN_PROGRESS: "In Progress", COMPLETED: "Completed" };

/** Infers a work week from calendar codes such as "6D-10H" / "5D8H"; defaults to 5 days, 8 hours. */
export function inferCalendar(code: string): { workWeek: number[]; hoursPerDay: number; inferred: boolean } {
  const days = code.match(/(\d)\s*D/i);
  const hours = code.match(/(\d{1,2})\s*H/i);
  const d = days ? Number(days[1]) : null;
  const h = hours ? Number(hours[1]) : null;
  const workWeek = d === 7 ? [0, 1, 2, 3, 4, 5, 6] : d === 6 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
  const hoursPerDay = h !== null && h >= 1 && h <= 24 ? h : 8;
  return { workWeek, hoursPerDay, inferred: (d !== null && d >= 5 && d <= 7) || h !== null };
}

function defaultActivityState(activityId: string): ActivityState {
  return {
    activityId,
    wbsCode: "",
    activityName: "",
    status: "NOT_STARTED",
    activityType: "TASK_DEPENDENT",
    calendar: null,
    originalDuration: 0,
    actualDuration: null,
    remainingDuration: null,
    blStart: null,
    blFinish: null,
    currentStart: null,
    currentFinish: null,
    actualStart: null,
    actualFinish: null,
    earlyStart: null,
    earlyFinish: null,
    lateStart: null,
    lateFinish: null,
    totalFloat: null,
    freeFloat: null,
    physicalPct: 0,
    durationPct: 0,
    criticalFlag: false,
    responsibleContractor: null,
    areaCode: null,
    systemCode: null,
  };
}

function stateOf(e: ExistingActivity): ActivityState {
  const { id: _id, hasProgressHistory: _h, ...state } = e;
  void _id;
  void _h;
  return { ...state };
}

function activityChanges(before: ActivityState, after: ActivityState, progressOnly = false): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const f of ACTIVITY_COMPARE_FIELDS) {
    if (progressOnly && !f.progress) continue;
    if (!sameValue(before[f.key], after[f.key])) changes.push({ field: f.key, label: f.label, from: before[f.key], to: after[f.key] });
  }
  return changes;
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------
export function buildImportPlan(input: ImportPlanInput): ImportPlanResult {
  const { mode, dataDate, existing } = input;
  const issues: ImportIssue[] = [];
  const sheetByType = new Map<ImportSheetType, ParsedSheet>();
  for (const s of input.sheets) sheetByType.set(s.def.type, s);
  const plannedRows = new Map<string, PlannedRow>();

  for (const s of input.sheets) issues.push(...s.issues);

  const push = (i: Partial<ImportIssue> & Pick<ImportIssue, "severity" | "code" | "message">) =>
    issues.push({ sheet: "", row: null, column: null, field: null, value: null, recordKey: null, ...i });

  const cellIssue = (
    ps: ParsedSheet,
    row: ParsedRow,
    fieldKey: string | null,
    severity: IssueSeverity,
    code: string,
    message: string,
    recordKey: string | null,
  ) => {
    const def = fieldKey ? ps.def.fields.find((f) => f.key === fieldKey) : undefined;
    const v = fieldKey ? row.values[fieldKey] : undefined;
    push({
      severity,
      code,
      message,
      sheet: ps.sheet,
      row: row.rowNumber,
      column: fieldKey ? (ps.columns[fieldKey] ?? null) : null,
      field: def?.label ?? null,
      value: v === undefined || v === null ? null : String(v),
      recordKey,
    });
  };

  const registerRow = (ps: ParsedSheet, row: ParsedRow, recordType: ImportRecordType, recordKey: string | null, action: PlannedRow["action"]) => {
    plannedRows.set(`${ps.sheet}\u0000${row.rowNumber}`, { sheet: ps.sheet, row: row.rowNumber, recordType, recordKey, action, raw: row.raw });
  };

  // -------------------------------------------------------------------------
  // File level
  // -------------------------------------------------------------------------
  const allowed = MODE_SHEETS[mode];
  if (input.sheets.length === 0) push({ severity: "ERROR", code: "NO_SHEETS", message: "Select at least one sheet to import." });
  for (const type of allowed.required) {
    if (!sheetByType.has(type)) {
      push({ severity: "ERROR", code: "MISSING_SHEET", message: `${SHEET_DEFS[type].templateName} is required for this import mode.` });
    }
  }
  for (const s of input.sheets) {
    if (!allowed.allowed.includes(s.def.type)) {
      push({ severity: "ERROR", code: "SHEET_NOT_ALLOWED", sheet: s.sheet, message: `${s.def.label} sheet cannot be used in this import mode.` });
    }
    if (s.rows.length === 0) push({ severity: "WARNING", code: "EMPTY_SHEET", sheet: s.sheet, message: "The sheet has no data rows." });
  }
  const target = importTargetOf(mode);
  const duplicateFile = input.fileHash ? existing.committedFiles.find((f) => f.hash === input.fileHash && f.target === target) : undefined;
  if (duplicateFile) {
    push({
      severity: "ERROR",
      code: "FILE_ALREADY_IMPORTED",
      message: `This file was already imported for this project (batch ${duplicateFile.batchId.slice(0, 8)}, "${duplicateFile.fileName ?? "unknown"}").`,
    });
  }
  if (mode === "INITIAL_IMPORT" && existing.activities.length > 0) {
    push({
      severity: "ERROR",
      code: "PROJECT_NOT_EMPTY",
      message: `Project already has ${existing.activities.length} activities. Use "Update Existing Schedule" or "Full Schedule Refresh".`,
    });
  }
  if (existing.currentDataDate && compareDates(dataDate, existing.currentDataDate) < 0) {
    push({
      severity: "WARNING",
      code: "DATA_DATE_EARLIER",
      message: `Selected Data Date ${dataDate} is earlier than the project's current data date ${existing.currentDataDate}.`,
    });
  }

  // Project ID on every sheet must be the selected project.
  for (const ps of input.sheets) {
    if (!ps.mapping.projectId) continue;
    let blank = 0;
    for (const row of ps.rows) {
      const pid = str(row, "projectId");
      if (pid === null) blank++;
      else if (up(pid) !== up(existing.projectCode)) {
        cellIssue(ps, row, "projectId", "ERROR", "PROJECT_ID_MISMATCH", `Project ID "${pid}" is not the selected project "${existing.projectCode}".`, null);
      }
    }
    if (blank > 0) {
      push({ severity: "WARNING", code: "BLANK_PROJECT_ID", sheet: ps.sheet, field: "Project ID", message: `${blank} row(s) have no Project ID; the selected project ${existing.projectCode} is used.` });
    }
  }

  const scheduleMode = mode !== "PROGRESS_UPDATE";

  // -------------------------------------------------------------------------
  // WBS
  // -------------------------------------------------------------------------
  const existingWbs = new Map(existing.wbs.map((w) => [w.code, w]));
  const existingRoots = existing.wbs.filter((w) => w.parentCode === null);
  const rootExisting = existingRoots.find((w) => w.code === existing.projectCode) ?? existingRoots[0];
  const rootWbs: ImportPlan["rootWbs"] = rootExisting
    ? { code: rootExisting.code, name: rootExisting.name, create: false }
    : { code: existing.projectCode, name: existing.projectName, create: true };

  const wbsChanges: WbsChange[] = [];
  const fileWbs = new Map<string, { name: string; parentCode: string | null; level: number | null; row: ParsedRow; ps: ParsedSheet }>();
  const wbsSheet = scheduleMode ? sheetByType.get("WBS") : undefined;
  if (wbsSheet) {
    const counts = new Map<string, number>();
    for (const row of wbsSheet.rows) {
      const code = str(row, "wbsCode");
      if (code) counts.set(up(code), (counts.get(up(code)) ?? 0) + 1);
    }
    for (const row of wbsSheet.rows) {
      const code = str(row, "wbsCode");
      const name = str(row, "wbsName");
      if (!code) {
        cellIssue(wbsSheet, row, "wbsCode", "ERROR", "MISSING_WBS_CODE", "WBS Code is required.", null);
        continue;
      }
      if ((counts.get(up(code)) ?? 0) > 1) {
        cellIssue(wbsSheet, row, "wbsCode", "ERROR", "DUPLICATE_WBS_CODE", `WBS Code "${code}" appears ${counts.get(up(code))} times in the sheet.`, code);
        continue;
      }
      if (!name) cellIssue(wbsSheet, row, "wbsName", "ERROR", "MISSING_WBS_NAME", "WBS Name is required.", code);
      // A row with the project root code IS the root WBS: never a second element with the same code.
      if (up(code) === up(rootWbs.code)) {
        if (str(row, "parentWbsCode") !== null) {
          cellIssue(wbsSheet, row, "parentWbsCode", "ERROR", "ROOT_WBS_PARENT", `WBS "${code}" is the project root WBS and cannot have a parent.`, code);
          continue;
        }
        if (rootWbs.create) {
          if (name) rootWbs.name = name;
          rootWbs.fromFile = true;
        } else if (name && name !== rootWbs.name) {
          cellIssue(wbsSheet, row, "wbsName", "WARNING", "ROOT_WBS_NAME_KEPT", `The project root WBS keeps its name "${rootWbs.name}" (the file has "${name}").`, code);
        }
        registerRow(wbsSheet, row, "WBS", rootWbs.code, rootWbs.create ? "INSERT" : "UNCHANGED");
        continue;
      }
      let parentCode = str(row, "parentWbsCode");
      if (parentCode === null && code !== rootWbs.code) parentCode = rootWbs.code;
      if (parentCode !== null && up(parentCode) === up(code)) {
        cellIssue(wbsSheet, row, "parentWbsCode", "ERROR", "CIRCULAR_WBS", "A WBS element cannot be its own parent.", code);
        continue;
      }
      fileWbs.set(code, { name: name ?? "", parentCode, level: num(row, "wbsLevel"), row, ps: wbsSheet });
    }
    if (fileWbs.size > 0 && rootWbs.create && !rootWbs.fromFile) {
      push({ severity: "WARNING", code: "ROOT_WBS_CREATED", sheet: wbsSheet.sheet, message: `Project root WBS "${rootWbs.code}" will be created; top-level WBS elements are placed under it.` });
    }
  }
  const allWbsCodes = new Set<string>([rootWbs.code, ...existingWbs.keys(), ...fileWbs.keys()]);
  const parentOf = (code: string): string | null => fileWbs.get(code)?.parentCode ?? existingWbs.get(code)?.parentCode ?? null;
  const depthOf = (code: string): number | null => {
    let depth = 0;
    let current: string | null = code;
    const seen = new Set<string>();
    while (current !== null && current !== rootWbs.code) {
      if (seen.has(current)) return null;
      seen.add(current);
      current = parentOf(current);
      depth++;
    }
    return depth;
  };
  for (const [code, w] of fileWbs) {
    if (w.parentCode !== null && !allWbsCodes.has(w.parentCode)) {
      cellIssue(w.ps, w.row, "parentWbsCode", "ERROR", "MISSING_WBS", `Parent WBS "${w.parentCode}" does not exist in the WBS sheet or the project.`, code);
      continue;
    }
    const depth = depthOf(code);
    if (depth === null) {
      cellIssue(w.ps, w.row, "parentWbsCode", "ERROR", "CIRCULAR_WBS", `WBS "${code}" is part of a circular parent chain.`, code);
      continue;
    }
    if (w.level !== null && w.level !== depth) {
      cellIssue(w.ps, w.row, "wbsLevel", "WARNING", "WBS_LEVEL_MISMATCH", `WBS Level ${w.level} does not match its position in the hierarchy (level ${depth} below the project). Level is calculated from the parent.`, code);
    }
    const old = existingWbs.get(code);
    const changes: FieldChange[] = [];
    if (old) {
      if (old.name !== w.name) changes.push({ field: "wbsName", label: "WBS Name", from: old.name, to: w.name });
      if (old.parentCode !== w.parentCode) changes.push({ field: "parentWbsCode", label: "Parent WBS Code", from: old.parentCode, to: w.parentCode });
    }
    const action: RecordAction = old ? (changes.length ? "UPDATE" : "UNCHANGED") : "INSERT";
    wbsChanges.push({ code, name: w.name, parentCode: w.parentCode, depth, action, changes, existingId: old?.id ?? null, sheet: w.ps.sheet, row: w.row.rowNumber });
    registerRow(w.ps, w.row, "WBS", code, action);
  }
  wbsChanges.sort((a, b) => a.depth - b.depth);

  // -------------------------------------------------------------------------
  // Activities
  // -------------------------------------------------------------------------
  const existingActivities = new Map(existing.activities.map((a) => [a.activityId, a]));
  const existingActivitiesUpper = new Map(existing.activities.map((a) => [up(a.activityId), a]));
  const calendarsUpper = new Map(existing.calendars.map((c) => [up(c.code), c.code]));
  const contractorsUpper = new Map(existing.subcontractors.map((c) => [up(c.code), c.code]));
  const areasUpper = new Map(existing.areas.map((a) => [up(a.code), a.code]));
  const systemsUpper = new Map(existing.systems.map((s) => [up(s.code), s.code]));
  const newCalendars = new Map<string, { code: string; workWeek: number[]; hoursPerDay: number; inferred: boolean }>();
  const newContractors = new Map<string, string>();

  const resolveCalendar = (code: string | null): string | null => {
    if (code === null) return null;
    const known = calendarsUpper.get(up(code)) ?? newCalendars.get(up(code))?.code;
    if (known) return known;
    newCalendars.set(up(code), { code, ...inferCalendar(code) });
    return code;
  };
  const resolveContractor = (code: string | null): string | null => {
    if (code === null) return null;
    const known = contractorsUpper.get(up(code)) ?? newContractors.get(up(code));
    if (known) return known;
    newContractors.set(up(code), code);
    return code;
  };
  const unmatchedAreaSystem = new Set<string>();
  const resolveAreaSystem = (text: string | null): { areaCode: string | null; systemCode: string | null } => {
    if (text === null) return { areaCode: null, systemCode: null };
    const parts = [text, ...text.split("/").map((p) => p.trim())].filter(Boolean);
    const areaCode = parts.map((p) => areasUpper.get(up(p))).find(Boolean) ?? null;
    const systemCode = parts.map((p) => systemsUpper.get(up(p))).find(Boolean) ?? null;
    if (!areaCode && !systemCode) unmatchedAreaSystem.add(text);
    return { areaCode, systemCode };
  };

  /** Validates the final values of an activity (from either sheet). */
  const validateActivityValues = (ps: ParsedSheet, row: ParsedRow, s: ActivityState, rowDataDate: IsoDate) => {
    const key = s.activityId;
    const pairs: Array<[keyof ActivityState, keyof ActivityState, string, string]> = [
      ["blStart", "blFinish", "INVALID_BASELINE_DATES", "BL Start is after BL Finish"],
      ["currentStart", "currentFinish", "INVALID_ACTIVITY_DATES", "Current Start is after Current Finish"],
      ["earlyStart", "earlyFinish", "INVALID_ACTIVITY_DATES", "Early Start is after Early Finish"],
      ["lateStart", "lateFinish", "INVALID_ACTIVITY_DATES", "Late Start is after Late Finish"],
      ["actualStart", "actualFinish", "INVALID_ACTUAL_DATES", "Actual Start is after Actual Finish"],
    ];
    for (const [a, b, code, msg] of pairs) {
      const va = s[a] as IsoDate | null;
      const vb = s[b] as IsoDate | null;
      if (va && vb && compareDates(va, vb) > 0) cellIssue(ps, row, a, "ERROR", code, `${msg} (${va} > ${vb}).`, key);
    }
    if (s.actualFinish && !s.actualStart) cellIssue(ps, row, "actualStart", "ERROR", "INVALID_ACTUAL_DATES", "Actual Finish is given but Actual Start is blank.", key);
    for (const f of ["actualStart", "actualFinish"] as const) {
      const v = s[f];
      if (v && compareDates(v, rowDataDate) > 0) {
        cellIssue(ps, row, f, "ERROR", "ACTUAL_AFTER_DATA_DATE", `${f === "actualStart" ? "Actual Start" : "Actual Finish"} ${v} is after the Data Date ${rowDataDate}.`, key);
      }
    }
    for (const f of ["physicalPct", "durationPct"] as const) {
      if (s[f] < 0 || s[f] > 100) cellIssue(ps, row, f, "ERROR", "INVALID_PERCENTAGE", `${f === "physicalPct" ? "Physical" : "Duration"} % Complete ${s[f]} is outside 0–100.`, key);
    }
    if (s.remainingDuration !== null && s.remainingDuration < 0) {
      cellIssue(ps, row, "remainingDuration", "ERROR", "NEGATIVE_REMAINING_DURATION", `Remaining Duration ${s.remainingDuration} is negative.`, key);
    }
    if (s.originalDuration < 0) cellIssue(ps, row, "originalDuration", "ERROR", "INVALID_DURATION", `Original Duration ${s.originalDuration} is negative.`, key);
    if (s.actualDuration !== null && s.actualDuration < 0) cellIssue(ps, row, "actualDuration", "ERROR", "INVALID_DURATION", `Actual Duration ${s.actualDuration} is negative.`, key);
    if (MILESTONE_TYPES.has(s.activityType) && s.originalDuration !== 0) {
      cellIssue(ps, row, "originalDuration", "ERROR", "MILESTONE_DURATION", `A milestone must have zero duration (found ${s.originalDuration}).`, key);
    }
    // Status must agree with the actual dates (P6 semantics).
    const label = STATUS_LABEL[s.status];
    if (s.actualFinish && s.status !== "COMPLETED") {
      cellIssue(ps, row, "status", "ERROR", "STATUS_MISMATCH", `Activity has Actual Finish ${s.actualFinish} but status is "${label}".`, key);
    } else if (s.status === "COMPLETED" && !s.actualFinish) {
      cellIssue(ps, row, "status", "ERROR", "STATUS_MISMATCH", "Status is \"Completed\" but Actual Finish is blank.", key);
    } else if (s.status === "IN_PROGRESS" && !s.actualStart) {
      cellIssue(ps, row, "status", "ERROR", "STATUS_MISMATCH", "Status is \"In Progress\" but Actual Start is blank.", key);
    } else if (s.status === "NOT_STARTED" && s.actualStart) {
      cellIssue(ps, row, "status", "ERROR", "STATUS_MISMATCH", `Status is "Not Started" but Actual Start is ${s.actualStart}.`, key);
    }
    if (s.status === "COMPLETED" && s.physicalPct < 100) {
      cellIssue(ps, row, "physicalPct", "WARNING", "PROGRESS_STATUS_MISMATCH", `Completed activity has Physical % Complete ${s.physicalPct}.`, key);
    }
    if (s.status === "NOT_STARTED" && s.physicalPct > 0) {
      cellIssue(ps, row, "physicalPct", "WARNING", "PROGRESS_STATUS_MISMATCH", `Not started activity has Physical % Complete ${s.physicalPct}.`, key);
    }
    if (s.status === "COMPLETED" && (s.remainingDuration ?? 0) > 0) {
      cellIssue(ps, row, "remainingDuration", "WARNING", "PROGRESS_STATUS_MISMATCH", `Completed activity has Remaining Duration ${s.remainingDuration}.`, key);
    }
  };

  const deletedActivityIds = new Set<string>(
    mode === "FULL_REFRESH" ? (input.selectedDeletions?.activities ?? []) : [],
  );
  const activityChanges_: ActivityChange[] = [];
  const activityChangeById = new Map<string, ActivityChange>();
  const fileActivityIds = new Set<string>();
  const fileActivityRows = new Map<string, { ps: ParsedSheet; row: ParsedRow }>();
  const actSheet = sheetByType.get("ACTIVITIES");
  let statusDerived = 0;
  let typeDefaulted = 0;
  let durationDefaulted = 0;
  let dataDateBlank = 0;
  let baselineDiffers = 0;

  if (actSheet) {
    const counts = new Map<string, number>();
    for (const row of actSheet.rows) {
      const id = str(row, "activityId");
      if (id) counts.set(up(id), (counts.get(up(id)) ?? 0) + 1);
    }
    const ignoredFields = scheduleMode
      ? []
      : actSheet.def.fields.filter((f) => !f.progress && !["projectId", "wbsCode", "activityName", "remarks"].includes(f.key) && actSheet.mapping[f.key]);
    if (ignoredFields.length) {
      push({
        severity: "WARNING",
        code: "FIELDS_IGNORED",
        sheet: actSheet.sheet,
        message: `Progress Update changes progress fields only; these mapped columns are not imported: ${ignoredFields.map((f) => f.label).join(", ")}.`,
      });
    }

    for (const row of actSheet.rows) {
      const id = str(row, "activityId");
      if (!id) {
        cellIssue(actSheet, row, "activityId", "ERROR", "MISSING_ACTIVITY_ID", "Activity ID is required.", null);
        registerRow(actSheet, row, "ACTIVITY", null, "SKIPPED");
        continue;
      }
      fileActivityIds.add(id);
      fileActivityRows.set(id, { ps: actSheet, row });
      if ((counts.get(up(id)) ?? 0) > 1) {
        cellIssue(actSheet, row, "activityId", "ERROR", "DUPLICATE_ACTIVITY_ID", `Activity ID "${id}" appears ${counts.get(up(id))} times in the sheet (IDs are compared without letter case).`, id);
        registerRow(actSheet, row, "ACTIVITY", id, "SKIPPED");
        continue;
      }
      let old = existingActivities.get(id);
      const caseVariant = !old ? existingActivitiesUpper.get(up(id)) : undefined;
      if (caseVariant) {
        cellIssue(actSheet, row, "activityId", "ERROR", "DUPLICATE_ACTIVITY_ID", `Activity ID "${id}" differs only by letter case from existing activity "${caseVariant.activityId}".`, id);
        registerRow(actSheet, row, "ACTIVITY", id, "SKIPPED");
        continue;
      }
      if (old && deletedActivityIds.has(id)) old = undefined;
      if (!scheduleMode && !old) {
        cellIssue(actSheet, row, "activityId", "ERROR", "ACTIVITY_NOT_FOUND", `Activity "${id}" does not exist in the project. Progress Update cannot create activities.`, id);
        registerRow(actSheet, row, "ACTIVITY", id, "SKIPPED");
        continue;
      }

      const base = old ? stateOf(old) : defaultActivityState(id);
      const s: ActivityState = { ...base, activityId: id };
      const keysToApply = scheduleMode
        ? ACTIVITY_COMPARE_FIELDS.map((f) => f.key)
        : ACTIVITY_COMPARE_FIELDS.filter((f) => f.progress).map((f) => f.key);
      for (const key of keysToApply) {
        if (key === "areaCode" || key === "systemCode" || key === "status" || key === "calendar" || key === "responsibleContractor") continue;
        if (!has(row, key)) continue;
        const v = row.values[key];
        switch (key) {
          case "wbsCode":
          case "activityName":
            if (v !== null) s[key] = String(v);
            break;
          case "activityType":
            if (v !== null) s.activityType = v as ActivityType;
            break;
          case "originalDuration":
          case "physicalPct":
          case "durationPct":
            if (typeof v === "number") s[key] = v;
            break;
          case "criticalFlag":
            if (typeof v === "boolean") s.criticalFlag = v;
            break;
          default:
            (s as unknown as Record<string, ParsedValue>)[key] = v ?? null;
        }
      }
      if (scheduleMode) {
        if (has(row, "calendar")) s.calendar = resolveCalendar(str(row, "calendar"));
        if (has(row, "responsibleContractor")) s.responsibleContractor = resolveContractor(str(row, "responsibleContractor"));
        if (has(row, "areaSystem")) Object.assign(s, resolveAreaSystem(str(row, "areaSystem")));
        if (!old && (!has(row, "activityType") || row.values.activityType === null)) typeDefaulted++;
        if (!old && (!has(row, "originalDuration") || row.values.originalDuration === null) && !MILESTONE_TYPES.has(s.activityType)) durationDefaulted++;
      }
      const statusGiven = has(row, "status") && row.values.status !== null;
      if (statusGiven) s.status = row.values.status as ActivityStatus;
      else if (!old || has(row, "actualStart") || has(row, "actualFinish")) {
        s.status = deriveStatus(s.actualStart, s.actualFinish);
        statusDerived++;
      }

      // Data Date column must equal the selected data date.
      if (has(row, "dataDate")) {
        const rowDate = date(row, "dataDate");
        if (rowDate === null) {
          if (row.values.dataDate === null && !row.hasError) dataDateBlank++;
        } else if (rowDate !== dataDate) {
          cellIssue(actSheet, row, "dataDate", "ERROR", "DATA_DATE_MISMATCH", `Data Date ${rowDate} differs from the selected Data Date ${dataDate}. One schedule update must have one data date.`, id);
        }
      }

      if (scheduleMode) {
        if (!s.activityName) cellIssue(actSheet, row, "activityName", "ERROR", "MISSING_ACTIVITY_NAME", "Activity Name is required.", id);
        if (!s.wbsCode) cellIssue(actSheet, row, "wbsCode", "ERROR", "MISSING_WBS", "WBS Code is required.", id);
        else if (!allWbsCodes.has(s.wbsCode)) {
          cellIssue(actSheet, row, "wbsCode", "ERROR", "MISSING_WBS", `WBS Code "${s.wbsCode}" does not exist in the WBS sheet or the project.`, id);
        }
        const bl = existing.activeBaseline?.dates.get(id);
        if (bl && ((s.blStart && s.blStart !== bl.start) || (s.blFinish && s.blFinish !== bl.finish))) baselineDiffers++;
      }
      validateActivityValues(actSheet, row, s, dataDate);

      const changes = old ? activityChanges(stateOf(old), s, !scheduleMode) : [];
      const action: RecordAction = old ? (changes.length ? "UPDATE" : "UNCHANGED") : "INSERT";
      const change: ActivityChange = { activityId: id, action, state: s, changes, existingId: old?.id ?? null, sheet: actSheet.sheet, row: row.rowNumber };
      activityChanges_.push(change);
      activityChangeById.set(id, change);
      registerRow(actSheet, row, "ACTIVITY", id, action);
    }

    if (statusDerived) {
      push({ severity: "WARNING", code: "STATUS_DERIVED", sheet: actSheet.sheet, field: "Activity Status", message: `Activity Status is blank or not mapped for ${statusDerived} activity(ies); it is derived from Actual Start / Actual Finish.` });
    }
    if (typeDefaulted) {
      push({ severity: "WARNING", code: "DEFAULT_VALUE", sheet: actSheet.sheet, field: "Activity Type", message: `Activity Type is blank for ${typeDefaulted} new activity(ies); "Task Dependent" is used.` });
    }
    if (durationDefaulted) {
      push({ severity: "WARNING", code: "DEFAULT_VALUE", sheet: actSheet.sheet, field: "Original Duration (d)", message: `Original Duration is blank for ${durationDefaulted} new activity(ies); 0 is used.` });
    }
    if (dataDateBlank) {
      push({ severity: "WARNING", code: "BLANK_DATA_DATE", sheet: actSheet.sheet, field: "Data Date", message: `${dataDateBlank} row(s) have no Data Date; the selected Data Date ${dataDate} is used.` });
    }
    if (baselineDiffers && existing.activeBaseline) {
      push({
        severity: "WARNING",
        code: "BASELINE_DIFFERS",
        sheet: actSheet.sheet,
        field: "BL Start / BL Finish",
        message: `${baselineDiffers} activity(ies) have BL dates different from the active baseline "${existing.activeBaseline.name}". The BL columns are stored as P6 source values; the baseline itself is not changed.`,
      });
    }
    for (const c of newCalendars.values()) {
      push({
        severity: "WARNING",
        code: "NEW_CALENDAR",
        sheet: actSheet.sheet,
        field: "Calendar",
        value: c.code,
        message: c.inferred
          ? `Calendar "${c.code}" does not exist and will be created (${c.workWeek.length}-day week, ${c.hoursPerDay} h/day, read from the code).`
          : `Calendar "${c.code}" does not exist and will be created with a 5-day week, 8 h/day. Review it in project settings.`,
      });
    }
    for (const code of newContractors.values()) {
      push({ severity: "WARNING", code: "NEW_SUBCONTRACTOR", sheet: actSheet.sheet, field: "Responsible Contractor", value: code, message: `Responsible Contractor "${code}" does not exist and will be created as a subcontractor.` });
    }
    for (const text of unmatchedAreaSystem) {
      push({
        severity: "WARNING",
        code: "AREA_SYSTEM_NOT_MATCHED",
        sheet: actSheet.sheet,
        field: "Area / System",
        value: text,
        message: `Area / System "${text}" does not match an area or system code of the project; the value is kept in the raw import data only.`,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Progress sheet
  // -------------------------------------------------------------------------
  const progressByKey = new Map<string, ExistingProgress>();
  const progressByActivity = new Map<string, ExistingProgress[]>();
  for (const p of existing.progress) {
    progressByKey.set(`${p.activityId}\u0000${p.dataDate}`, p);
    const list = progressByActivity.get(p.activityId) ?? [];
    list.push(p);
    progressByActivity.set(p.activityId, list);
  }
  const progressEntries: ProgressEntry[] = [];
  const progressCurrentFromSheet = new Set<string>();
  const knownActivity = (id: string) =>
    (existingActivities.has(id) && !deletedActivityIds.has(id)) || (scheduleMode && fileActivityIds.has(id));

  const nextRevision = (activityId: string, d: IsoDate) => (progressByKey.get(`${activityId}\u0000${d}`)?.revision ?? 0) + 1;
  const sameProgress = (a: Pick<ProgressEntry, "status" | "physicalPct" | "actualStart" | "actualFinish" | "remainingDuration">, b: ExistingProgress) =>
    a.status === b.status &&
    sameValue(a.physicalPct, b.physicalPct) &&
    a.actualStart === b.actualStart &&
    a.actualFinish === b.actualFinish &&
    sameValue(a.remainingDuration, b.remainingDuration);

  const progSheet = sheetByType.get("PROGRESS");
  if (progSheet) {
    let derived = 0;
    let history = 0;
    const counts = new Map<string, number>();
    for (const row of progSheet.rows) {
      const id = str(row, "activityId");
      const d = date(row, "dataDate");
      if (id && d) counts.set(`${up(id)}\u0000${d}`, (counts.get(`${up(id)}\u0000${d}`) ?? 0) + 1);
    }
    // Rows in date order so that "previous period" checks see earlier file rows.
    const ordered = [...progSheet.rows].sort((a, b) => (date(a, "dataDate") ?? "").localeCompare(date(b, "dataDate") ?? "") || a.rowNumber - b.rowNumber);
    const lastPct = new Map<string, { date: IsoDate; pct: number }>();
    for (const p of [...existing.progress].sort((a, b) => a.dataDate.localeCompare(b.dataDate))) {
      lastPct.set(p.activityId, { date: p.dataDate, pct: p.physicalPct });
    }
    for (const row of ordered) {
      const id = str(row, "activityId");
      const d = date(row, "dataDate");
      const key = id ? `${id}${d ? ` @ ${d}` : ""}` : null;
      if (!id) {
        cellIssue(progSheet, row, "activityId", "ERROR", "MISSING_ACTIVITY_ID", "Activity ID is required.", null);
        registerRow(progSheet, row, "PROGRESS", null, "SKIPPED");
        continue;
      }
      if (!d) {
        if (row.values.dataDate === null) cellIssue(progSheet, row, "dataDate", "ERROR", "MISSING_DATA_DATE", "Data Date is required on progress rows.", key);
        registerRow(progSheet, row, "PROGRESS", key, "SKIPPED");
        continue;
      }
      if (!knownActivity(id)) {
        cellIssue(progSheet, row, "activityId", "ERROR", "ACTIVITY_NOT_FOUND", `Activity "${id}" does not exist in the project${scheduleMode ? " or the Activities sheet" : ""}.`, key);
        registerRow(progSheet, row, "PROGRESS", key, "SKIPPED");
        continue;
      }
      if ((counts.get(`${up(id)}\u0000${d}`) ?? 0) > 1) {
        cellIssue(progSheet, row, "activityId", "ERROR", "DUPLICATE_PROGRESS", `Activity "${id}" has ${counts.get(`${up(id)}\u0000${d}`)} progress rows for Data Date ${d}.`, key);
        registerRow(progSheet, row, "PROGRESS", key, "SKIPPED");
        continue;
      }
      if (compareDates(d, dataDate) > 0) {
        cellIssue(progSheet, row, "dataDate", "ERROR", "DATA_DATE_MISMATCH", `Data Date ${d} is after the selected Data Date ${dataDate}.`, key);
        registerRow(progSheet, row, "PROGRESS", key, "SKIPPED");
        continue;
      }
      const isCurrent = d === dataDate;
      if (!isCurrent) history++;
      const physicalPct = num(row, "physicalPct");
      if (physicalPct === null) {
        if (row.values.physicalPct === null) cellIssue(progSheet, row, "physicalPct", "ERROR", "MISSING_VALUE", "Physical % Complete is required on progress rows.", key);
        registerRow(progSheet, row, "PROGRESS", key, "SKIPPED");
        continue;
      }

      // Base: the activity as it will be after this import (file activity or existing).
      const baseState = activityChangeById.get(id)?.state ?? (existingActivities.get(id) ? stateOf(existingActivities.get(id)!) : defaultActivityState(id));
      const actualStart = has(row, "actualStart") ? date(row, "actualStart") : isCurrent ? baseState.actualStart : null;
      const actualFinish = has(row, "actualFinish") ? date(row, "actualFinish") : isCurrent ? baseState.actualFinish : null;
      const remainingDuration = has(row, "remainingDuration") ? num(row, "remainingDuration") : isCurrent ? baseState.remainingDuration : null;
      const status = deriveStatus(actualStart, actualFinish);
      derived++;
      const durationPct = has(row, "durationPct") ? num(row, "durationPct") : null;

      const s: ActivityState = { ...baseState, activityId: id, actualStart, actualFinish, remainingDuration, physicalPct, status, durationPct: durationPct ?? baseState.durationPct };
      validateActivityValues(progSheet, row, s, d);

      const fileWbsCode = str(row, "wbsCode");
      if (fileWbsCode && baseState.wbsCode && fileWbsCode !== baseState.wbsCode) {
        cellIssue(progSheet, row, "wbsCode", "WARNING", "WBS_MISMATCH", `WBS Code "${fileWbsCode}" differs from the activity's WBS "${baseState.wbsCode}". The progress row is matched by Activity ID.`, key);
      }
      const prev = lastPct.get(id);
      if (prev && compareDates(prev.date, d) < 0 && physicalPct < prev.pct) {
        cellIssue(progSheet, row, "physicalPct", "WARNING", "PROGRESS_DECREASE", `Physical % Complete decreases from ${prev.pct} (${prev.date}) to ${physicalPct}.`, key);
      }
      lastPct.set(id, { date: d, pct: physicalPct });

      // Current period from both sheets must agree.
      const fromActivities = activityChangeById.get(id);
      if (isCurrent && fromActivities && actSheet) {
        const actRow = fileActivityRows.get(id)?.row;
        const conflicts: string[] = [];
        const check = (field: "physicalPct" | "actualStart" | "actualFinish" | "remainingDuration", label: string) => {
          if (actRow && has(actRow, field) && has(row, field) && !sameValue(fromActivities.state[field], s[field])) {
            conflicts.push(`${label} ${String(fromActivities.state[field] ?? "blank")} vs ${String(s[field] ?? "blank")}`);
          }
        };
        check("physicalPct", "Physical %");
        check("actualStart", "Actual Start");
        check("actualFinish", "Actual Finish");
        check("remainingDuration", "Remaining Duration");
        if (conflicts.length) {
          cellIssue(progSheet, row, "physicalPct", "ERROR", "PROGRESS_CONFLICT", `Progress differs from ${actSheet.sheet} for the same Data Date: ${conflicts.join("; ")}.`, key);
        }
      }

      const entry: Omit<ProgressEntry, "revision"> = {
        activityId: id,
        dataDate: d,
        status,
        physicalPct,
        actualStart,
        actualFinish,
        remainingDuration,
        remarks: str(row, "remarks"),
        isCurrent,
        sheet: progSheet.sheet,
        row: row.rowNumber,
      };
      const existingRecord = progressByKey.get(`${id}\u0000${d}`);
      if (existingRecord && sameProgress(entry, existingRecord)) {
        registerRow(progSheet, row, "PROGRESS", key, "UNCHANGED");
      } else {
        if (existingRecord && !isCurrent) {
          cellIssue(progSheet, row, "physicalPct", "WARNING", "HISTORY_CORRECTION", `A progress record for ${d} already exists (revision ${existingRecord.revision}); this row is stored as revision ${existingRecord.revision + 1}. Earlier revisions are kept.`, key);
        }
        progressEntries.push({ ...entry, revision: nextRevision(id, d) });
        registerRow(progSheet, row, "PROGRESS", key, existingRecord ? "UPDATE" : "INSERT");
      }

      if (isCurrent) {
        progressCurrentFromSheet.add(id);
        // Apply the current period to the activity when it is not imported from the Activities sheet.
        if (!fromActivities) {
          const old = existingActivities.get(id)!;
          const before = stateOf(old);
          const after: ActivityState = { ...before, status, physicalPct, actualStart, actualFinish, remainingDuration, durationPct: durationPct ?? before.durationPct };
          const changes = activityChanges(before, after, true);
          const change: ActivityChange = { activityId: id, action: changes.length ? "UPDATE" : "UNCHANGED", state: after, changes, existingId: old.id, sheet: progSheet.sheet, row: row.rowNumber };
          activityChanges_.push(change);
          activityChangeById.set(id, change);
        }
      }
    }
    if (derived) {
      push({ severity: "WARNING", code: "STATUS_DERIVED", sheet: progSheet.sheet, field: "Activity Status", message: `${progSheet.sheet} has no status column: the status of ${derived} row(s) is derived from Actual Start / Actual Finish.` });
    }
    if (history) {
      push({ severity: "WARNING", code: "HISTORY_ROWS", sheet: progSheet.sheet, field: "Data Date", message: `${history} row(s) are for earlier data dates; they are stored as progress history and do not change the current schedule.` });
    }
  }

  // Progress history from the Activities sheet (current period) when 03_Progress does not cover it.
  if (actSheet) {
    for (const c of activityChanges_) {
      if (c.sheet !== actSheet.sheet || progressCurrentFromSheet.has(c.activityId)) continue;
      const s = c.state;
      const existingRecord = progressByKey.get(`${c.activityId}\u0000${dataDate}`);
      const progressFieldsChanged = c.action === "INSERT" ? s.status !== "NOT_STARTED" : c.changes.some((ch) => ACTIVITY_COMPARE_FIELDS.find((f) => f.key === ch.field)?.progress);
      const entry = {
        status: s.status,
        physicalPct: s.physicalPct,
        actualStart: s.actualStart,
        actualFinish: s.actualFinish,
        remainingDuration: s.remainingDuration,
      };
      if (existingRecord) {
        if (sameProgress(entry, existingRecord)) continue;
      } else {
        const startedWithoutHistory = s.status !== "NOT_STARTED" && !progressByActivity.has(c.activityId);
        if (!progressFieldsChanged && !startedWithoutHistory) continue;
      }
      progressEntries.push({
        activityId: c.activityId,
        dataDate,
        revision: nextRevision(c.activityId, dataDate),
        ...entry,
        remarks: null,
        isCurrent: true,
        sheet: c.sheet,
        row: c.row,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Relationships
  // -------------------------------------------------------------------------
  const relSheet = scheduleMode ? sheetByType.get("RELATIONSHIPS") : undefined;
  const existingRels = new Map(existing.relationships.map((r) => [relationshipKey(r.predecessor, r.successor), r]));
  const finalActivityIds = new Set<string>([...existing.activities.map((a) => a.activityId).filter((id) => !deletedActivityIds.has(id)), ...fileActivityIds]);
  const relChanges: RelationshipChange[] = [];
  const fileRelKeys = new Set<string>();
  const relRowByKey = new Map<string, { ps: ParsedSheet; row: ParsedRow }>();
  if (relSheet) {
    let lagDefaulted = 0;
    const counts = new Map<string, number>();
    for (const row of relSheet.rows) {
      const p = str(row, "predecessorId");
      const s = str(row, "successorId");
      if (p && s) counts.set(relationshipKey(p, s), (counts.get(relationshipKey(p, s)) ?? 0) + 1);
    }
    for (const row of relSheet.rows) {
      const pred = str(row, "predecessorId");
      const succ = str(row, "successorId");
      const key = pred && succ ? relationshipKey(pred, succ) : null;
      let bad = row.hasError;
      if (!pred) {
        cellIssue(relSheet, row, "predecessorId", "ERROR", "MISSING_ACTIVITY_ID", "Predecessor Activity ID is required.", key);
        bad = true;
      }
      if (!succ) {
        cellIssue(relSheet, row, "successorId", "ERROR", "MISSING_ACTIVITY_ID", "Successor Activity ID is required.", key);
        bad = true;
      }
      const type = row.values.relationshipType as RelationshipType | null | undefined;
      if (!type) {
        if (row.values.relationshipType === null && !row.hasError) {
          cellIssue(relSheet, row, "relationshipType", "ERROR", "MISSING_VALUE", "Relationship Type is required (FS, SS, FF or SF).", key);
        }
        bad = true;
      }
      if (!pred || !succ || !key) {
        registerRow(relSheet, row, "RELATIONSHIP", key, "SKIPPED");
        continue;
      }
      fileRelKeys.add(key);
      if (pred === succ) {
        cellIssue(relSheet, row, "successorId", "ERROR", "SELF_RELATIONSHIP", `Activity "${pred}" cannot be its own predecessor.`, key);
        bad = true;
      }
      if ((counts.get(key) ?? 0) > 1) {
        cellIssue(relSheet, row, "predecessorId", "ERROR", "DUPLICATE_RELATIONSHIP", `Relationship ${key} appears ${counts.get(key)} times. Only one relationship is allowed between two activities.`, key);
        bad = true;
      }
      for (const [field, id, label] of [["predecessorId", pred, "Predecessor"], ["successorId", succ, "Successor"]] as const) {
        if (!finalActivityIds.has(id)) {
          const hint = [...finalActivityIds].find((x) => up(x) === up(id));
          cellIssue(
            relSheet,
            row,
            field,
            "ERROR",
            "UNKNOWN_RELATIONSHIP_ACTIVITY",
            deletedActivityIds.has(id)
              ? `${label} "${id}" is selected for deletion.`
              : `${label} "${id}" does not exist in ${actSheet ? `${actSheet.sheet} or ` : ""}the project${hint ? ` (did you mean "${hint}"?)` : ""}.`,
            key,
          );
          bad = true;
        }
      }
      let lag = num(row, "lag");
      if (lag === null) {
        if (!has(row, "lag") || row.values.lag === null) lagDefaulted++;
        lag = 0;
      }
      const lagCalendar = has(row, "lagCalendar") ? resolveCalendar(str(row, "lagCalendar")) : (existingRels.get(key)?.lagCalendar ?? null);
      if (bad || !type) {
        registerRow(relSheet, row, "RELATIONSHIP", key, "SKIPPED");
        continue;
      }
      relRowByKey.set(key, { ps: relSheet, row });
      const old = existingRels.get(key);
      const changes: FieldChange[] = [];
      if (old) {
        if (old.type !== type) changes.push({ field: "relationshipType", label: "Relationship Type", from: old.type, to: type });
        if (!sameValue(old.lag, lag)) changes.push({ field: "lag", label: "Lag (d)", from: old.lag, to: lag });
        if ((old.lagCalendar ?? null) !== lagCalendar) changes.push({ field: "lagCalendar", label: "Lag Calendar", from: old.lagCalendar, to: lagCalendar });
      }
      const action: RecordAction = old ? (changes.length ? "UPDATE" : "UNCHANGED") : "INSERT";
      relChanges.push({ key, predecessor: pred, successor: succ, type, lag, lagCalendar, action, changes, existingId: old?.id ?? null, sheet: relSheet.sheet, row: row.rowNumber });
      registerRow(relSheet, row, "RELATIONSHIP", key, action);
    }
    if (lagDefaulted) {
      push({ severity: "WARNING", code: "DEFAULT_VALUE", sheet: relSheet.sheet, field: "Lag (d)", message: `Lag is blank for ${lagDefaulted} relationship(s); 0 is used.` });
    }
    // Calendars first referenced as lag calendars.
    for (const c of newCalendars.values()) {
      if (!issues.some((i) => i.code === "NEW_CALENDAR" && i.value === c.code)) {
        push({ severity: "WARNING", code: "NEW_CALENDAR", sheet: relSheet.sheet, field: "Lag Calendar", value: c.code, message: `Calendar "${c.code}" does not exist and will be created (${c.workWeek.length}-day week, ${c.hoursPerDay} h/day).` });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Records not in the file (never deleted automatically)
  // -------------------------------------------------------------------------
  const deletions: DeletionCandidate[] = [];
  if (scheduleMode && mode !== "INITIAL_IMPORT") {
    const selectedRels = new Set(mode === "FULL_REFRESH" ? (input.selectedDeletions?.relationships ?? []) : []);
    if (actSheet) {
      for (const a of existing.activities) {
        if (fileActivityIds.has(a.activityId)) continue;
        const deletable = mode === "FULL_REFRESH" && !a.hasProgressHistory;
        deletions.push({
          kind: "ACTIVITY",
          key: a.activityId,
          existingId: a.id,
          description: a.activityName,
          deletable,
          reason:
            mode !== "FULL_REFRESH"
              ? "Update mode never deletes; the activity is kept."
              : a.hasProgressHistory
                ? "Has progress history; kept for the audit trail."
                : null,
          selected: deletable && deletedActivityIds.has(a.activityId),
        });
      }
      for (const id of deletedActivityIds) {
        const c = deletions.find((d) => d.kind === "ACTIVITY" && d.key === id);
        if (!c || !c.deletable) push({ severity: "ERROR", code: "INVALID_DELETION", recordKey: id, message: `Activity "${id}" cannot be deleted${c?.reason ? `: ${c.reason}` : " (it is in the file or does not exist)"}.` });
      }
    }
    if (relSheet) {
      for (const r of existing.relationships) {
        const key = relationshipKey(r.predecessor, r.successor);
        if (fileRelKeys.has(key)) continue;
        const cascaded = deletedActivityIds.has(r.predecessor) || deletedActivityIds.has(r.successor);
        deletions.push({
          kind: "RELATIONSHIP",
          key,
          existingId: r.id,
          description: `${r.type}${r.lag ? ` ${r.lag > 0 ? "+" : ""}${r.lag}d` : ""}`,
          deletable: mode === "FULL_REFRESH",
          reason: mode !== "FULL_REFRESH" ? "Update mode never deletes; the relationship is kept." : cascaded ? "Deleted with its activity." : null,
          selected: mode === "FULL_REFRESH" && (selectedRels.has(key) || cascaded),
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Network checks: loops and open ends
  // -------------------------------------------------------------------------
  if (scheduleMode && (relSheet || actSheet)) {
    const removedRels = new Set(deletions.filter((d) => d.kind === "RELATIONSHIP" && d.selected).map((d) => d.key));
    const edges = new Map<string, string[]>();
    const preds = new Map<string, number>();
    const addEdge = (p: string, s: string) => {
      if (!finalActivityIds.has(p) || !finalActivityIds.has(s) || p === s) return;
      const list = edges.get(p) ?? [];
      if (!list.includes(s)) {
        list.push(s);
        preds.set(s, (preds.get(s) ?? 0) + 1);
      }
      edges.set(p, list);
    };
    for (const r of existing.relationships) {
      const key = relationshipKey(r.predecessor, r.successor);
      if (!removedRels.has(key)) addEdge(r.predecessor, r.successor);
    }
    for (const r of relChanges) addEdge(r.predecessor, r.successor);

    if (relSheet) {
      const cycles = findCycles([...finalActivityIds], edges);
      for (const cycle of cycles) {
        const members = new Set(cycle);
        const path = cycle.join(" → ");
        let located = false;
        for (const r of relChanges) {
          if (members.has(r.predecessor) && members.has(r.successor)) {
            const src = relRowByKey.get(r.key);
            if (src) {
              cellIssue(src.ps, src.row, "predecessorId", "ERROR", "CIRCULAR_RELATIONSHIP", `Relationship ${r.key} is part of a logic loop: ${path}.`, r.key);
              located = true;
            }
          }
        }
        if (!located) push({ severity: "ERROR", code: "CIRCULAR_RELATIONSHIP", sheet: relSheet.sheet, message: `Logic loop between activities: ${path}.` });
      }
    }

    if (actSheet) {
      for (const c of activityChanges_) {
        if (c.sheet !== actSheet.sheet || OPEN_END_EXEMPT.has(c.state.activityType)) continue;
        const src = fileActivityRows.get(c.activityId);
        if (!src) continue;
        if (c.state.activityType !== "START_MILESTONE" && !preds.get(c.activityId)) {
          cellIssue(src.ps, src.row, "activityId", "WARNING", "MISSING_PREDECESSOR", `Activity "${c.activityId}" has no predecessor (open start).`, c.activityId);
        }
        if (c.state.activityType !== "FINISH_MILESTONE" && !(edges.get(c.activityId)?.length)) {
          cellIssue(src.ps, src.row, "activityId", "WARNING", "MISSING_SUCCESSOR", `Activity "${c.activityId}" has no successor (open end).`, c.activityId);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Milestones
  // -------------------------------------------------------------------------
  const msSheet = scheduleMode ? sheetByType.get("MILESTONES") : undefined;
  const msChanges: MilestoneChange[] = [];
  if (msSheet) {
    const existingMs = new Map(existing.milestones.map((m) => [m.code, m]));
    const counts = new Map<string, number>();
    for (const row of msSheet.rows) {
      const id = str(row, "milestoneId");
      if (id) counts.set(up(id), (counts.get(up(id)) ?? 0) + 1);
    }
    for (const row of msSheet.rows) {
      const code = str(row, "milestoneId");
      if (!code) {
        cellIssue(msSheet, row, "milestoneId", "ERROR", "MISSING_MILESTONE_ID", "Milestone ID is required.", null);
        registerRow(msSheet, row, "MILESTONE", null, "SKIPPED");
        continue;
      }
      let bad = row.hasError;
      if ((counts.get(up(code)) ?? 0) > 1) {
        cellIssue(msSheet, row, "milestoneId", "ERROR", "DUPLICATE_MILESTONE_ID", `Milestone ID "${code}" appears ${counts.get(up(code))} times.`, code);
        bad = true;
      }
      const old = existingMs.get(code);
      const name = str(row, "milestoneName") ?? old?.name ?? null;
      if (!name) {
        cellIssue(msSheet, row, "milestoneName", "ERROR", "MISSING_VALUE", "Milestone Name is required.", code);
        bad = true;
      }
      let baselineDate = date(row, "baselineDate");
      if (!baselineDate && !old) {
        if (row.values.baselineDate === null || row.values.baselineDate === undefined) {
          cellIssue(msSheet, row, "baselineDate", "ERROR", "MISSING_VALUE", "Baseline Date is required for a new milestone.", code);
        }
        bad = true;
      }
      if (old && baselineDate && baselineDate !== old.baselineDate) {
        cellIssue(msSheet, row, "baselineDate", "WARNING", "MILESTONE_BASELINE_KEPT", `Baseline Date ${baselineDate} differs from the register (${old.baselineDate}). The register baseline is not overwritten.`, code);
      }
      if (old) baselineDate = old.baselineDate;
      const wbsCode = has(row, "wbsCode") ? str(row, "wbsCode") : (old?.wbsCode ?? null);
      if (wbsCode && !allWbsCodes.has(wbsCode)) {
        cellIssue(msSheet, row, "wbsCode", "ERROR", "MISSING_WBS", `WBS Code "${wbsCode}" does not exist in the WBS sheet or the project.`, code);
        bad = true;
      }
      const pick = (key: "currentDate" | "forecastDate" | "actualDate", prev: IsoDate | null | undefined) => (has(row, key) ? date(row, key) : (prev ?? null));
      const scheduledDate = pick("currentDate", old?.scheduledDate);
      const forecastDate = pick("forecastDate", old?.forecastDate);
      const actualDate = pick("actualDate", old?.actualDate);
      const totalFloat = has(row, "totalFloat") ? num(row, "totalFloat") : (old?.totalFloat ?? null);
      if (actualDate && compareDates(actualDate, dataDate) > 0) {
        cellIssue(msSheet, row, "actualDate", "ERROR", "ACTUAL_AFTER_DATA_DATE", `Actual Date ${actualDate} is after the Data Date ${dataDate}.`, code);
        bad = true;
      }
      const status = str(row, "status");
      if (status) {
        const achieved = /^(achieved|completed?|actual|done)$/i.test(status);
        if (achieved && !actualDate) cellIssue(msSheet, row, "status", "WARNING", "STATUS_MISMATCH", `Status "${status}" but Actual Date is blank.`, code);
        if (!achieved && actualDate) cellIssue(msSheet, row, "status", "WARNING", "STATUS_MISMATCH", `Actual Date ${actualDate} is given but status is "${status}".`, code);
      }
      const activityId = finalActivityIds.has(code) ? code : null;
      if (bad || !name || !baselineDate) {
        registerRow(msSheet, row, "MILESTONE", code, "SKIPPED");
        continue;
      }
      const next = { name, wbsCode, scheduledDate, forecastDate, actualDate, totalFloat };
      const changes: FieldChange[] = [];
      if (old) {
        const labels: Record<keyof typeof next, string> = {
          name: "Milestone Name",
          wbsCode: "WBS Code",
          scheduledDate: "Current Date",
          forecastDate: "Forecast Date",
          actualDate: "Actual Date",
          totalFloat: "Total Float (d)",
        };
        for (const k of Object.keys(next) as Array<keyof typeof next>) {
          if (!sameValue(old[k], next[k])) changes.push({ field: k, label: labels[k], from: old[k], to: next[k] });
        }
      }
      const action: RecordAction = old ? (changes.length ? "UPDATE" : "UNCHANGED") : "INSERT";
      msChanges.push({ code, ...next, baselineDate, activityId, action, changes, existingId: old?.id ?? null, sheet: msSheet.sheet, row: row.rowNumber });
      registerRow(msSheet, row, "MILESTONE", code, action);
    }
  }

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  const rowKey = (i: ImportIssue) => `${i.sheet}\u0000${i.row}`;
  const errorRows = new Set(issues.filter((i) => i.severity === "ERROR" && i.row !== null).map(rowKey));
  const warningRows = new Set(issues.filter((i) => i.severity === "WARNING" && i.row !== null).map(rowKey).filter((k) => !errorRows.has(k)));
  const count = <T extends { action: RecordAction }>(list: readonly T[], action: RecordAction) => list.filter((x) => x.action === action).length;
  const actsFromActivitySheet = activityChanges_.filter((a) => a.sheet === actSheet?.sheet);
  const summary: ImportSummary = {
    totalRows: input.sheets.reduce((s, x) => s + x.rows.length, 0),
    newWbs: count(wbsChanges, "INSERT"),
    updatedWbs: count(wbsChanges, "UPDATE"),
    newActivities: count(activityChanges_, "INSERT"),
    updatedActivities: count(activityChanges_, "UPDATE"),
    unchangedActivities: count(actsFromActivitySheet, "UNCHANGED"),
    activitiesNotInFile: deletions.filter((d) => d.kind === "ACTIVITY").length,
    deletedActivities: deletions.filter((d) => d.kind === "ACTIVITY" && d.selected).length,
    newRelationships: count(relChanges, "INSERT"),
    updatedRelationships: count(relChanges, "UPDATE"),
    unchangedRelationships: count(relChanges, "UNCHANGED"),
    relationshipsNotInFile: deletions.filter((d) => d.kind === "RELATIONSHIP").length,
    deletedRelationships: deletions.filter((d) => d.kind === "RELATIONSHIP" && d.selected).length,
    newMilestones: count(msChanges, "INSERT"),
    updatedMilestones: count(msChanges, "UPDATE"),
    progressRecords: progressEntries.length,
    invalidRecords: errorRows.size,
    warningRecords: warningRows.size,
    errorCount: issues.filter((i) => i.severity === "ERROR").length,
    warningCount: issues.filter((i) => i.severity === "WARNING").length,
  };

  // Rows with errors are reported as skipped.
  for (const pr of plannedRows.values()) {
    if (errorRows.has(`${pr.sheet}\u0000${pr.row}`)) pr.action = "SKIPPED";
  }
  issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "ERROR" ? -1 : 1) || a.sheet.localeCompare(b.sheet) || (a.row ?? 0) - (b.row ?? 0));

  return {
    plan: {
      mode,
      dataDate,
      projectCode: existing.projectCode,
      rootWbs,
      calendarsToCreate: [...newCalendars.values()].map(({ code, workWeek, hoursPerDay }) => ({ code, workWeek, hoursPerDay })),
      subcontractorsToCreate: [...newContractors.values()],
      wbs: wbsChanges,
      activities: activityChanges_,
      relationships: relChanges,
      milestones: msChanges,
      progress: progressEntries,
      deletions,
      rows: [...plannedRows.values()].sort((a, b) => a.sheet.localeCompare(b.sheet) || a.row - b.row),
    },
    issues,
    summary,
    canCommit: summary.errorCount === 0,
  };
}
