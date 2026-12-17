/**
 * Normalised Primavera P6 data read from an XER or XML export. Both readers produce this shape so
 * the conversion to import sheets is format independent. Durations, lags and float stay in HOURS
 * here (as P6 stores them); conversion to days happens in p6-convert.ts.
 */
import { WorkbookReadError } from "../excel-reader";

export type P6Format = "XER" | "XML";

/** One source record kept as received (stored in p6_raw_records). */
export interface P6RawRecord {
  /** P6 table (XER) or element (XML) name, e.g. TASK / Activity. */
  table: string;
  /** XER: line number in the file; XML: 1-based position of the element of that kind. */
  line: number;
  /** P6 object id of the record (task_id, ObjectId…), used to filter by project. */
  objectId: string | null;
  /** P6 project object id the record belongs to (null for global records such as calendars). */
  projectObjectId: string | null;
  record: Record<string, unknown>;
  /** Business key (Activity ID, WBS code, calendar name, "PRED → SUCC"), set by the conversion. */
  recordKey?: string | null;
}

export interface P6Project {
  objectId: string;
  /** Project ID shown in P6 (proj_short_name / Id). */
  code: string;
  name: string | null;
  /** Data date as received, e.g. "2026-12-10 08:00". */
  dataDate: string | null;
  defaultCalendarId: string | null;
  /** XER critical_path_type: CT_TotFloat (default) / CT_DrivPath. */
  criticalPathType: string | null;
  /** Activities with total float ≤ this many hours are critical (XER critical_drtn_hr_cnt). */
  criticalFloatHours: number | null;
  line: number;
}

export interface P6Wbs {
  objectId: string;
  projectObjectId: string;
  parentObjectId: string | null;
  /** WBS code segment (wbs_short_name / Code). */
  code: string;
  name: string;
  /** XER proj_node_flag = Y: the node standing for the project itself. */
  isProjectNode: boolean;
  sequence: number;
  line: number;
}

export interface P6Activity {
  objectId: string;
  projectObjectId: string;
  wbsObjectId: string | null;
  calendarObjectId: string | null;
  code: string;
  name: string;
  /** Raw P6 type (TT_Task / "Task Dependent"…). */
  type: string | null;
  /** Raw P6 status (TK_Active / "In Progress"…). */
  status: string | null;
  plannedDurationHours: number | null;
  remainingDurationHours: number | null;
  actualDurationHours: number | null;
  plannedStart: string | null;
  plannedFinish: string | null;
  /** P6 Start / Finish when the export carries them (XML); otherwise derived. */
  start: string | null;
  finish: string | null;
  actualStart: string | null;
  actualFinish: string | null;
  earlyStart: string | null;
  earlyFinish: string | null;
  lateStart: string | null;
  lateFinish: string | null;
  totalFloatHours: number | null;
  freeFloatHours: number | null;
  physicalPct: number | null;
  drivingPath: boolean | null;
  constraintType: string | null;
  constraintDate: string | null;
  secondaryConstraintType: string | null;
  secondaryConstraintDate: string | null;
  line: number;
}

export interface P6Relationship {
  objectId: string | null;
  predecessorObjectId: string;
  successorObjectId: string;
  /** Raw P6 type (PR_FS / "Finish to Start"). */
  type: string;
  lagHours: number;
  line: number;
}

export interface P6Calendar {
  objectId: string;
  name: string;
  hoursPerDay: number | null;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  workWeek: number[];
  /** Hours worked on each weekday (index 0 = Sunday). */
  weekHours: number[];
  /** Exception dates (ISO) that are non-working. */
  nonWorkingDates: string[];
  /** Exception dates (ISO) that are working (e.g. a working Saturday). */
  workingDates: string[];
  /** False when the work pattern could not be read (Monday–Friday, 8 h assumed). */
  decoded: boolean;
  line: number;
}

export interface P6Data {
  format: P6Format;
  projects: P6Project[];
  wbs: P6Wbs[];
  activities: P6Activity[];
  relationships: P6Relationship[];
  calendars: P6Calendar[];
  raw: P6RawRecord[];
}

/** Unreadable / unsupported P6 file (answered as HTTP 400 like an unreadable workbook). */
export class P6ReadError extends WorkbookReadError {}
