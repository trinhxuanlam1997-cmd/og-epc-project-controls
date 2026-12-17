/**
 * Converts normalised P6 data (XER or XML) of ONE project into the import sheets of the Excel
 * template (WBS, Activities, Relationships, Milestones). The import pipeline then validates,
 * previews and commits them exactly like an Excel file. Pure: no I/O.
 *
 * Conversions are never silent: each one is reported as a WARNING (hours → days, time of day
 * dropped, Planned dates used as BL dates, derived critical flag, constraints not applied…).
 */
import { columnLetter, type CellData, type SheetData, type SheetRow, type WorkbookData } from "../excel-reader";
import { fieldDef } from "../field-definitions";
import type { ImportIssue, ImportMode, ImportSheetType } from "../import-types";
import { hoursPerDayOf, WEEKDAY_NAMES } from "./p6-calendar";
import { P6ReadError, type P6Activity, type P6Calendar, type P6Data, type P6Project, type P6RawRecord, type P6Relationship } from "./p6-types";

export const P6_SHEETS = {
  WBS: "04_WBS (P6)",
  ACTIVITIES: "01_Activities (P6)",
  RELATIONSHIPS: "02_Relationships (P6)",
  MILESTONES: "05_Milestones (P6)",
} as const satisfies Partial<Record<ImportSheetType, string>>;

export interface P6CalendarDef {
  /** Calendar code in the application (P6 calendar name, made unique). */
  code: string;
  p6CalendarId: string;
  workWeek: number[];
  hoursPerDay: number;
  nonWorkingDates: string[];
  workingDates: string[];
}

export interface P6ProjectSummary {
  objectId: string;
  code: string;
  name: string | null;
  dataDate: string | null;
  activityCount: number;
}

export interface P6Conversion {
  format: P6Data["format"];
  project: P6ProjectSummary;
  projects: P6ProjectSummary[];
  dataDate: string | null;
  workbook: WorkbookData;
  calendars: P6CalendarDef[];
  /** Code of the P6 project default calendar (null when not in the file). */
  defaultCalendarCode: string | null;
  /** Source records of the used tables for the selected project (stored in p6_raw_records). */
  raw: P6RawRecord[];
  issues: ImportIssue[];
}

export interface P6ConvertOptions {
  /** P6 project ID to import; default: the only (or first) project of the file. */
  projectCode?: string | null;
  /** Root WBS code of the target project (activities directly under the P6 project node go there). */
  rootWbsCode: string;
  mode: ImportMode;
}

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/;

/** "2026-01-05 08:00" / "2026-01-05T08:00:00" → "2026-01-05" (time of day dropped). */
export function p6Date(value: string | null): { date: string | null; midnightFinish: boolean; time: boolean } {
  if (value === null) return { date: null, midnightFinish: false, time: false };
  const m = DATE_RE.exec(value.trim());
  if (!m) return { date: null, midnightFinish: false, time: false };
  const hasTime = m[4] !== undefined;
  return { date: `${m[1]}-${m[2]}-${m[3]}`, midnightFinish: hasTime && m[4] === "00" && m[5] === "00", time: hasTime };
}

const prevDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Hours → days with the calendar's hours per day, rounded to 0.01 d. */
export function hoursToDays(hours: number | null, hoursPerDay: number): number | null {
  return hours === null ? null : round2(hours / hoursPerDay);
}

const STATUS: Record<string, string> = { TK_NOTSTART: "Not Started", TK_ACTIVE: "In Progress", TK_COMPLETE: "Completed" };
const TYPE: Record<string, string> = {
  TT_TASK: "Task Dependent", TT_RSRC: "Resource Dependent", TT_LOE: "Level of Effort",
  TT_MILE: "Start Milestone", TT_FINMILE: "Finish Milestone", TT_WBS: "WBS Summary",
};
const REL: Record<string, string> = {
  PR_FS: "FS", PR_SS: "SS", PR_FF: "FF", PR_SF: "SF",
  "FINISH TO START": "FS", "START TO START": "SS", "FINISH TO FINISH": "FF", "START TO FINISH": "SF",
};
const CONSTRAINT: Record<string, string> = {
  CS_MSO: "Start On", CS_MSOA: "Start On or After", CS_MSOB: "Start On or Before", CS_MEO: "Finish On",
  CS_MEOA: "Finish On or After", CS_MEOB: "Finish On or Before", CS_ALAP: "As Late As Possible",
  CS_MANDSTART: "Mandatory Start", CS_MANDFIN: "Mandatory Finish",
};

export const statusLabel = (s: string | null) => (s === null ? null : (STATUS[s.toUpperCase()] ?? s));
export const typeLabel = (t: string | null) => (t === null ? null : (TYPE[t.toUpperCase()] ?? t));
export const relationshipType = (t: string) => REL[t.trim().toUpperCase()] ?? t;
export const constraintLabel = (c: string) => CONSTRAINT[c.toUpperCase()] ?? c;

const isMilestone = (type: string | null) => {
  const t = typeLabel(type);
  return t === "Start Milestone" || t === "Finish Milestone";
};

// ---------------------------------------------------------------------------
// Virtual sheets
// ---------------------------------------------------------------------------
type CellValue = string | number | boolean | null;

function buildSheet(name: string, type: ImportSheetType, keys: readonly string[], rows: Array<{ line: number; values: Record<string, CellValue> }>): SheetData {
  const headers = keys.map((k, i) => ({ index: i + 1, letter: columnLetter(i + 1), label: fieldDef(type, k).label }));
  const out: SheetRow[] = rows.map((r) => {
    const cells = new Map<number, CellData>();
    keys.forEach((k, i) => {
      const v = r.values[k];
      if (v !== null && v !== undefined && v !== "") cells.set(i + 1, { value: v });
    });
    return { rowNumber: r.line, cells };
  });
  return { name, headerRowNumber: 1, headers, rows: out };
}

function columnOf(keys: readonly string[], key: string): string | null {
  const i = keys.indexOf(key);
  return i >= 0 ? columnLetter(i + 1) : null;
}

const ACTIVITY_KEYS = [
  "wbsCode", "activityId", "activityName", "status", "activityType", "calendar",
  "originalDuration", "actualDuration", "remainingDuration", "blStart", "blFinish",
  "currentStart", "currentFinish", "actualStart", "actualFinish", "earlyStart", "earlyFinish",
  "lateStart", "lateFinish", "totalFloat", "freeFloat", "physicalPct", "criticalFlag",
] as const;
const WBS_KEYS = ["wbsCode", "wbsName", "parentWbsCode"] as const;
const RELATIONSHIP_KEYS = ["predecessorId", "successorId", "relationshipType", "lag"] as const;
const MILESTONE_KEYS = ["milestoneId", "milestoneName", "wbsCode", "baselineDate", "currentDate", "actualDate", "totalFloat"] as const;

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------
export function summarizeProjects(data: P6Data): P6ProjectSummary[] {
  const counts = new Map<string, number>();
  for (const a of data.activities) counts.set(a.projectObjectId, (counts.get(a.projectObjectId) ?? 0) + 1);
  return data.projects.map((p) => ({ objectId: p.objectId, code: p.code, name: p.name, dataDate: p6Date(p.dataDate).date, activityCount: counts.get(p.objectId) ?? 0 }));
}

export function convertP6(data: P6Data, options: P6ConvertOptions): P6Conversion {
  const issues: ImportIssue[] = [];
  const warn = (code: string, sheet: string, message: string, at: Partial<Pick<ImportIssue, "row" | "column" | "field" | "value" | "recordKey">> = {}) =>
    issues.push({ severity: "WARNING", code, sheet, row: at.row ?? null, column: at.column ?? null, field: at.field ?? null, value: at.value ?? null, recordKey: at.recordKey ?? null, message });

  // --- project ------------------------------------------------------------------------
  const projects = summarizeProjects(data);
  let project: P6Project | undefined;
  if (options.projectCode) {
    project = data.projects.find((p) => p.code === options.projectCode) ?? data.projects.find((p) => p.code.toUpperCase() === options.projectCode!.toUpperCase());
    if (!project) throw new P6ReadError(`Project "${options.projectCode}" is not in the P6 file (projects: ${data.projects.map((p) => p.code).join(", ")}).`);
  } else {
    project = data.projects[0]!;
  }
  if (data.projects.length > 1) {
    warn("P6_PROJECT_SELECTED", P6_SHEETS.ACTIVITIES, `The file contains ${data.projects.length} projects (${data.projects.map((p) => p.code).join(", ")}); only "${project.code}" is imported.`);
  }
  const summary = projects.find((p) => p.objectId === project.objectId)!;
  const dataDate = p6Date(project.dataDate).date;

  const activities = data.activities.filter((a) => a.projectObjectId === project.objectId);
  const wbsList = data.wbs.filter((w) => w.projectObjectId === project.objectId);
  const activityById = new Map(activities.map((a) => [a.objectId, a]));

  // --- calendars ------------------------------------------------------------------------
  const calendarById = new Map(data.calendars.map((c) => [c.objectId, c]));
  const usedCalendarIds = new Set<string>();
  for (const a of activities) if (a.calendarObjectId && calendarById.has(a.calendarObjectId)) usedCalendarIds.add(a.calendarObjectId);
  if (project.defaultCalendarId && calendarById.has(project.defaultCalendarId)) usedCalendarIds.add(project.defaultCalendarId);
  const usedCalendars = data.calendars.filter((c) => usedCalendarIds.has(c.objectId));
  const nameCount = new Map<string, number>();
  for (const c of usedCalendars) nameCount.set(c.name.toUpperCase(), (nameCount.get(c.name.toUpperCase()) ?? 0) + 1);
  const calendarCode = new Map<string, string>();
  const calendars: P6CalendarDef[] = usedCalendars.map((c: P6Calendar) => {
    const duplicate = (nameCount.get(c.name.toUpperCase()) ?? 0) > 1;
    const code = duplicate ? `${c.name} [${c.objectId}]` : c.name;
    if (duplicate) warn("P6_CALENDAR_NAME_DUPLICATE", P6_SHEETS.ACTIVITIES, `Several P6 calendars are named "${c.name}"; calendar ${c.objectId} is imported as "${code}".`);
    calendarCode.set(c.objectId, code);
    const hoursPerDay = hoursPerDayOf(c.hoursPerDay, c.weekHours);
    const workWeek = c.workWeek.length ? c.workWeek : [1, 2, 3, 4, 5];
    if (!c.decoded) warn("P6_CALENDAR_UNREADABLE", P6_SHEETS.ACTIVITIES, `The work pattern of P6 calendar "${c.name}" could not be read; Monday–Friday is assumed. Check the calendar in P6.`);
    else if (c.workWeek.length === 0) warn("P6_CALENDAR_NO_WORKDAY", P6_SHEETS.ACTIVITIES, `P6 calendar "${c.name}" has no working weekday; Monday–Friday is assumed.`);
    const unevenDays = c.weekHours.filter((h) => h > 0 && Math.abs(h - hoursPerDay) > 1e-6);
    if (unevenDays.length) {
      warn("P6_CALENDAR_UNEVEN_HOURS", P6_SHEETS.ACTIVITIES, `P6 calendar "${c.name}" has working days of different lengths (${c.weekHours.map((h, d) => `${WEEKDAY_NAMES[d]!.slice(0, 3)} ${h} h`).filter((_, d) => c.weekHours[d]! > 0).join(", ")}); the website CPM counts whole working days and uses ${hoursPerDay} h/day to convert hours.`);
    }
    if (c.workingDates.length) {
      warn("P6_CALENDAR_WORKING_EXCEPTIONS", P6_SHEETS.ACTIVITIES, `P6 calendar "${c.name}" has ${c.workingDates.length} working exception day(s) (e.g. ${c.workingDates.slice(0, 3).join(", ")}). They are imported and used by the website CPM (not by the planned progress curve of the progress engine, which counts the work week and holidays).`);
    }
    return { code, p6CalendarId: c.objectId, workWeek, hoursPerDay, nonWorkingDates: c.nonWorkingDates, workingDates: c.workingDates };
  });
  const hoursById = new Map(calendars.map((c) => [c.p6CalendarId, c.hoursPerDay]));
  const defaultHours = (project.defaultCalendarId && hoursById.get(project.defaultCalendarId)) || 8;
  const hoursOf = (a: P6Activity | undefined) => (a?.calendarObjectId ? hoursById.get(a.calendarObjectId) : undefined) ?? defaultHours;

  // --- WBS (codes = path of P6 short names below the project node) --------------------------
  const wbsById = new Map(wbsList.map((w) => [w.objectId, w]));
  const pathCache = new Map<string, string | null>();
  const wbsPath = (id: string | null, depth = 0): string | null => {
    if (id === null) return null;
    if (pathCache.has(id)) return pathCache.get(id)!;
    const w = wbsById.get(id);
    if (!w || w.isProjectNode || depth > 50) {
      pathCache.set(id, null);
      return null;
    }
    const parent = wbsPath(w.parentObjectId, depth + 1);
    const code = parent ? `${parent}.${w.code}` : w.code;
    pathCache.set(id, code);
    return code;
  };
  const wbsRows = [...wbsList]
    .filter((w) => !w.isProjectNode)
    .sort((a, b) => (wbsPath(a.objectId) ?? "").split(".").length - (wbsPath(b.objectId) ?? "").split(".").length || a.sequence - b.sequence)
    .map((w) => ({ line: w.line, values: { wbsCode: wbsPath(w.objectId), wbsName: w.name || w.code, parentWbsCode: wbsPath(w.parentObjectId) } as Record<string, CellValue> }));

  // --- activities ---------------------------------------------------------------------------
  let timeDropped = 0;
  let midnightFinishes = 0;
  let derivedCurrent = 0;
  let milestoneDates = 0;
  const includeBaseline = options.mode === "INITIAL_IMPORT";
  const activityKeys = ACTIVITY_KEYS.filter((k) => (includeBaseline || (k !== "blStart" && k !== "blFinish")) && (data.format === "XML" || k !== "actualDuration"));
  const critPathType = project.criticalPathType ?? "CT_TotFloat";
  const critLimitHours = project.criticalFloatHours ?? 0;
  const pctAll = activities.map((a) => a.physicalPct).filter((p): p is number => p !== null);
  const pctAsFraction = data.format === "XML" && pctAll.length > 0 && pctAll.every((p) => p >= 0 && p <= 1) && pctAll.some((p) => p > 0 && p < 1);
  if (pctAsFraction) warn("P6_PERCENT_FRACTION", P6_SHEETS.ACTIVITIES, "Physical % Complete values in the XML are fractions (0–1); they are multiplied by 100.");

  const date = (v: string | null, finish = false): string | null => {
    const d = p6Date(v);
    if (d.time) timeDropped++;
    if (finish && d.midnightFinish && d.date) {
      midnightFinishes++;
      return prevDay(d.date);
    }
    return d.date;
  };

  const activityRows = activities.map((a) => {
    const h = hoursOf(a);
    const actCol = (k: (typeof ACTIVITY_KEYS)[number]) => columnOf(activityKeys, k);
    if (a.calendarObjectId && !calendarCode.has(a.calendarObjectId)) {
      warn("P6_UNKNOWN_CALENDAR", P6_SHEETS.ACTIVITIES, `Calendar ${a.calendarObjectId} of activity ${a.code} is not in the file; the project default calendar is used.`, { row: a.line, column: actCol("calendar"), field: "Calendar", recordKey: a.code });
    }
    const od = hoursToDays(a.plannedDurationHours, h);
    const rd = hoursToDays(a.remainingDurationHours, h);
    for (const [label, hours, days] of [["Original Duration", a.plannedDurationHours, od], ["Remaining Duration", a.remainingDurationHours, rd]] as const) {
      if (hours !== null && days !== null && Math.abs(hours / h - Math.round(hours / h)) > 1e-6) {
        warn("P6_FRACTIONAL_DAYS", P6_SHEETS.ACTIVITIES, `${label} ${hours} h ÷ ${h} h/day = ${round2(hours / h)} d (not a whole number of days; the website CPM works in whole days).`, { row: a.line, column: actCol(label === "Original Duration" ? "originalDuration" : "remainingDuration"), field: label, value: String(hours), recordKey: a.code });
      }
    }
    for (const [type, cDate] of [[a.constraintType, a.constraintDate], [a.secondaryConstraintType, a.secondaryConstraintDate]] as const) {
      if (type) {
        warn("P6_CONSTRAINT_NOT_APPLIED", P6_SHEETS.ACTIVITIES, `P6 constraint "${constraintLabel(type)}"${cDate ? ` ${p6Date(cDate).date ?? cDate}` : ""} is kept in the raw P6 data but not applied by the website CPM.`, { row: a.line, recordKey: a.code });
      }
    }
    const tf = hoursToDays(a.totalFloatHours, h);
    const critical =
      critPathType === "CT_DrivPath" && a.drivingPath !== null ? a.drivingPath : a.totalFloatHours === null ? false : a.totalFloatHours <= critLimitHours + 1e-9;

    // A P6 milestone has one date: start milestones only carry start dates, finish milestones
    // only finish dates. The other date of the pair is the same day.
    const milestone = typeLabel(a.type);
    const pair = (start: string | null, finish: string | null): [string | null, string | null] => {
      if (milestone === "Start Milestone") return [start, start ?? finish];
      if (milestone === "Finish Milestone") return [start ?? finish, finish];
      return [start, finish];
    };
    const status = statusLabel(a.status);
    let [actualStart, actualFinish] = pair(date(a.actualStart), date(a.actualFinish, true));
    if (milestone === "Start Milestone" && status !== "Completed") actualFinish = null;
    if (milestone !== null && milestone.endsWith("Milestone") && status === "Not Started") [actualStart, actualFinish] = [null, null];
    if (milestone !== null && milestone.endsWith("Milestone") && (actualStart !== date(a.actualStart) || actualFinish !== date(a.actualFinish, true))) milestoneDates++;
    const [earlyStart, earlyFinish] = pair(date(a.earlyStart), date(a.earlyFinish, true));
    const [lateStart, lateFinish] = pair(date(a.lateStart), date(a.lateFinish, true));
    const [plannedStart, plannedFinish] = pair(date(a.plannedStart), date(a.plannedFinish, true));
    let [currentStart, currentFinish] = pair(date(a.start), date(a.finish, true));
    if (currentStart === null) {
      currentStart = actualStart ?? earlyStart ?? plannedStart;
      if (currentStart !== null) derivedCurrent++;
    }
    if (currentFinish === null) currentFinish = actualFinish ?? earlyFinish ?? plannedFinish;

    const values: Record<string, CellValue> = {
      wbsCode: wbsPath(a.wbsObjectId) ?? options.rootWbsCode,
      activityId: a.code,
      activityName: a.name,
      status,
      activityType: typeLabel(a.type),
      calendar: a.calendarObjectId ? (calendarCode.get(a.calendarObjectId) ?? null) : null,
      originalDuration: od,
      actualDuration: hoursToDays(a.actualDurationHours, h),
      remainingDuration: rd,
      blStart: includeBaseline ? plannedStart : null,
      blFinish: includeBaseline ? plannedFinish : null,
      currentStart,
      currentFinish,
      actualStart,
      actualFinish,
      earlyStart,
      earlyFinish,
      lateStart,
      lateFinish,
      totalFloat: tf,
      freeFloat: hoursToDays(a.freeFloatHours, h),
      physicalPct: a.physicalPct === null ? null : pctAsFraction ? round2(a.physicalPct * 100) : a.physicalPct,
      criticalFlag: critical,
    };
    return { line: a.line, values };
  });

  const rowByLine = new Map(activityRows.map((r) => [r.line, r.values]));

  // --- relationships (both activities in the selected project) ------------------------------
  const relationships: P6Relationship[] = [];
  for (const r of data.relationships) {
    const pred = activityById.get(r.predecessorObjectId);
    const succ = activityById.get(r.successorObjectId);
    if (pred && succ) relationships.push(r);
    else if (pred || succ) {
      warn("P6_EXTERNAL_RELATIONSHIP", P6_SHEETS.RELATIONSHIPS, `Relationship with an activity of another project (${pred ? `successor object ${r.successorObjectId}` : `predecessor object ${r.predecessorObjectId}`}) is not imported.`, { row: r.line, recordKey: (pred ?? succ)!.code });
    }
  }
  const relationshipRows = relationships.map((r) => {
    const pred = activityById.get(r.predecessorObjectId)!;
    const succ = activityById.get(r.successorObjectId)!;
    // P6 default: lag counted on the predecessor's calendar.
    const h = hoursOf(pred);
    const lag = hoursToDays(r.lagHours, h) ?? 0;
    if (Math.abs(r.lagHours / h - Math.round(r.lagHours / h)) > 1e-6) {
      warn("P6_FRACTIONAL_DAYS", P6_SHEETS.RELATIONSHIPS, `Lag ${r.lagHours} h ÷ ${h} h/day = ${lag} d (not a whole number of days).`, { row: r.line, column: columnOf(RELATIONSHIP_KEYS, "lag"), field: "Lag", value: String(r.lagHours), recordKey: `${pred.code} → ${succ.code}` });
    }
    return { line: r.line, values: { predecessorId: pred.code, successorId: succ.code, relationshipType: relationshipType(r.type), lag } as Record<string, CellValue> };
  });

  // --- milestones (milestone activities with a planned date) ---------------------------------
  const milestoneRows = activities.filter((a) => isMilestone(a.type)).flatMap((a) => {
    const finish = typeLabel(a.type) === "Finish Milestone";
    const planned = finish ? date(a.plannedFinish, true) : date(a.plannedStart);
    if (!planned) return [];
    const row = rowByLine.get(a.line)!;
    return [{
      line: a.line,
      values: {
        milestoneId: a.code,
        milestoneName: a.name,
        wbsCode: row.wbsCode,
        baselineDate: planned,
        currentDate: finish ? row.currentFinish : row.currentStart,
        actualDate: finish ? row.actualFinish : row.actualStart,
        totalFloat: row.totalFloat,
      } as Record<string, CellValue>,
    }];
  });

  // --- file-level notes -----------------------------------------------------------------
  const S = P6_SHEETS.ACTIVITIES;
  warn("P6_HOURS_TO_DAYS", S, `P6 stores durations, lags and float in hours. They are converted to days with each activity's calendar hours per day (${[...new Set(calendars.map((c) => `${c.code}: ${c.hoursPerDay} h`))].join(", ") || `default ${defaultHours} h`}), rounded to 0.01 d.`);
  if (timeDropped) warn("P6_TIME_DROPPED", S, `${timeDropped} P6 date-time value(s) were reduced to the date (the website works by day).`);
  if (midnightFinishes) warn("P6_MIDNIGHT_FINISH", S, `${midnightFinishes} finish date(s) at 00:00 were read as the end of the previous day.`);
  if (milestoneDates) warn("P6_MILESTONE_DATES", S, `${milestoneDates} milestone(s): the missing start / finish date was set to the milestone's single P6 date.`);
  if (derivedCurrent && data.format === "XER") warn("P6_CURRENT_DATES_DERIVED", S, "Current Start / Finish = Actual dates when present, otherwise Early dates (XER has no separate Start / Finish fields).");
  warn(
    "P6_CRITICAL_DERIVED",
    S,
    critPathType === "CT_DrivPath"
      ? "Critical Flag (P6) = P6 driving path flag (project critical setting: Longest Path)."
      : `Critical Flag (P6) = Total Float ≤ ${round2(critLimitHours / defaultHours)} d (project critical setting: Total Float ≤ ${critLimitHours} h).`,
  );
  if (includeBaseline) {
    warn("P6_BL_FROM_PLANNED", S, "BL Start / BL Finish are taken from P6 Planned Start / Planned Finish (the export carries no baseline project). Lock a baseline in the application to freeze them.");
  } else {
    warn("P6_BL_NOT_CHANGED", S, "BL Start / BL Finish are not changed by this import (P6 Planned dates move when the schedule is recalculated).");
  }
  if (!dataDate) warn("P6_NO_DATA_DATE", S, "The P6 project has no data date; enter the Data Date of this update.");

  // --- raw records of the selected project ---------------------------------------------------
  const keptRelationships = new Set(relationships.map((r) => `${r.line}`));
  const relationshipTables = new Set(["TASKPRED", "Relationship"]);
  const calendarTables = new Set(["CALENDAR", "Calendar"]);
  const relationshipKey = new Map(relationships.map((r) => [r.line, `${activityById.get(r.predecessorObjectId)!.code} → ${activityById.get(r.successorObjectId)!.code}`]));
  const keyOf = (r: P6RawRecord): string | null => {
    const id = r.objectId ?? "";
    switch (r.table) {
      case "TASK":
      case "Activity":
        return activityById.get(id)?.code ?? null;
      case "PROJWBS":
      case "WBS":
        return wbsPath(id) ?? (wbsById.get(id)?.isProjectNode ? options.rootWbsCode : null);
      case "CALENDAR":
      case "Calendar":
        return calendarCode.get(id) ?? null;
      case "TASKPRED":
      case "Relationship":
        return relationshipKey.get(r.line) ?? null;
      default:
        return project.code;
    }
  };
  const raw = data.raw
    .filter((r) => {
      if (relationshipTables.has(r.table)) return keptRelationships.has(`${r.line}`);
      if (calendarTables.has(r.table)) return r.objectId !== null && usedCalendarIds.has(r.objectId);
      return r.projectObjectId === project.objectId;
    })
    .map((r) => ({ ...r, recordKey: keyOf(r) }));

  // Columns the source does not provide are left out, so the import never clears existing values
  // with blanks that only mean "not in this format": BL dates outside Initial Import, Actual
  // Duration in XER.
  const sheets: SheetData[] = [buildSheet(P6_SHEETS.WBS, "WBS", WBS_KEYS, wbsRows), buildSheet(P6_SHEETS.ACTIVITIES, "ACTIVITIES", activityKeys, activityRows), buildSheet(P6_SHEETS.RELATIONSHIPS, "RELATIONSHIPS", RELATIONSHIP_KEYS, relationshipRows)];
  if (milestoneRows.length) sheets.push(buildSheet(P6_SHEETS.MILESTONES, "MILESTONES", MILESTONE_KEYS, milestoneRows));

  const defaultCalendarCode = project.defaultCalendarId ? (calendarCode.get(project.defaultCalendarId) ?? null) : null;
  return { format: data.format, project: summary, projects, dataDate, workbook: { sheets }, calendars, defaultCalendarCode, raw, issues };
}

