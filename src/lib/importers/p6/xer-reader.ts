/**
 * Primavera P6 XER reader (pure). XER is a tab-separated text export:
 *   ERMHDR <tab> version …
 *   %T <tab> TABLE        table start
 *   %F <tab> field …      field names
 *   %R <tab> value …      one record
 *   %E                    end of file
 * Only the tables the application uses are read (PROJECT, CALENDAR, PROJWBS, TASK, TASKPRED);
 * every other table is skipped. Values are kept as text in the raw records.
 */
import { decodeClndrData, workWeekOf } from "./p6-calendar";
import { P6ReadError, type P6Activity, type P6Calendar, type P6Data, type P6Project, type P6RawRecord, type P6Relationship, type P6Wbs } from "./p6-types";

export const XER_TABLES = ["PROJECT", "CALENDAR", "PROJWBS", "TASK", "TASKPRED"] as const;
type XerTable = (typeof XER_TABLES)[number];

export interface XerRecord {
  line: number;
  values: Record<string, string>;
}

/** Decodes file bytes: UTF-8 when valid, otherwise Windows-1252 (P6's usual export encoding). */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Splits an XER file into the used tables. Throws P6ReadError when the file is not an XER export. */
export function readXerTables(text: string): Map<XerTable, XerRecord[]> {
  const lines = text.split(/\r?\n/);
  if (!lines[0]?.startsWith("ERMHDR")) throw new P6ReadError("The file is not a Primavera P6 XER export (missing ERMHDR header).");
  const wanted = new Set<string>(XER_TABLES);
  const tables = new Map<XerTable, XerRecord[]>();
  let current: XerTable | null = null;
  let fields: string[] | null = null;
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n]!;
    if (line.startsWith("%T\t")) {
      const name = line.slice(3).trim();
      current = wanted.has(name) ? (name as XerTable) : null;
      fields = null;
      if (current && !tables.has(current)) tables.set(current, []);
    } else if (!current) {
      continue;
    } else if (line.startsWith("%F\t")) {
      fields = line.slice(3).split("\t").map((f) => f.trim());
    } else if (line.startsWith("%R\t")) {
      if (!fields) throw new P6ReadError(`XER line ${n + 1}: record before the field list of table ${current}.`);
      const parts = line.slice(3).split("\t");
      const values: Record<string, string> = {};
      fields.forEach((f, i) => {
        values[f] = parts[i] ?? "";
      });
      tables.get(current)!.push({ line: n + 1, values });
    } else if (line.startsWith("%E")) {
      break;
    }
  }
  return tables;
}

const blank = (v: string | undefined): string | null => (v === undefined || v.trim() === "" ? null : v.trim());
const num = (v: string | undefined): number | null => {
  const t = blank(v);
  if (t === null) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Reads an XER file into the normalised P6 shape. */
export function readXer(bytes: Uint8Array): P6Data {
  const tables = readXerTables(decodeText(bytes));
  const rows = (t: XerTable) => tables.get(t) ?? [];
  const raw: P6RawRecord[] = [];

  const projects: P6Project[] = rows("PROJECT").map((r) => {
    const v = r.values;
    raw.push({ table: "PROJECT", line: r.line, objectId: blank(v.proj_id), projectObjectId: blank(v.proj_id), record: v });
    return {
      objectId: v.proj_id ?? "",
      code: blank(v.proj_short_name) ?? v.proj_id ?? "",
      name: null,
      dataDate: blank(v.last_recalc_date),
      defaultCalendarId: blank(v.clndr_id),
      criticalPathType: blank(v.critical_path_type),
      criticalFloatHours: num(v.critical_drtn_hr_cnt),
      line: r.line,
    };
  });

  const calendars: P6Calendar[] = rows("CALENDAR").map((r) => {
    const v = r.values;
    raw.push({ table: "CALENDAR", line: r.line, objectId: blank(v.clndr_id), projectObjectId: blank(v.proj_id), record: v });
    const decoded = decodeClndrData(v.clndr_data ?? "");
    const weekHours = decoded?.weekHours ?? [0, 8, 8, 8, 8, 8, 0];
    return {
      objectId: v.clndr_id ?? "",
      name: blank(v.clndr_name) ?? `Calendar ${v.clndr_id}`,
      hoursPerDay: num(v.day_hr_cnt),
      workWeek: workWeekOf(weekHours),
      weekHours,
      nonWorkingDates: decoded?.nonWorkingDates ?? [],
      workingDates: decoded?.workingDates ?? [],
      decoded: decoded !== null,
      line: r.line,
    };
  });

  const wbs: P6Wbs[] = rows("PROJWBS").map((r) => {
    const v = r.values;
    raw.push({ table: "PROJWBS", line: r.line, objectId: blank(v.wbs_id), projectObjectId: blank(v.proj_id), record: v });
    return {
      objectId: v.wbs_id ?? "",
      projectObjectId: v.proj_id ?? "",
      parentObjectId: blank(v.parent_wbs_id),
      code: blank(v.wbs_short_name) ?? "",
      name: blank(v.wbs_name) ?? "",
      isProjectNode: (v.proj_node_flag ?? "").trim().toUpperCase() === "Y",
      sequence: num(v.seq_num) ?? 0,
      line: r.line,
    };
  });

  const projectName = new Map(wbs.filter((w) => w.isProjectNode).map((w) => [w.projectObjectId, w.name]));
  for (const p of projects) p.name = projectName.get(p.objectId) ?? null;

  const activities: P6Activity[] = rows("TASK").map((r) => {
    const v = r.values;
    raw.push({ table: "TASK", line: r.line, objectId: blank(v.task_id), projectObjectId: blank(v.proj_id), record: v });
    const driving = blank(v.driving_path_flag);
    return {
      objectId: v.task_id ?? "",
      projectObjectId: v.proj_id ?? "",
      wbsObjectId: blank(v.wbs_id),
      calendarObjectId: blank(v.clndr_id),
      code: blank(v.task_code) ?? "",
      name: blank(v.task_name) ?? "",
      type: blank(v.task_type),
      status: blank(v.status_code),
      plannedDurationHours: num(v.target_drtn_hr_cnt),
      remainingDurationHours: num(v.remain_drtn_hr_cnt),
      actualDurationHours: null,
      plannedStart: blank(v.target_start_date),
      plannedFinish: blank(v.target_end_date),
      start: null,
      finish: null,
      actualStart: blank(v.act_start_date),
      actualFinish: blank(v.act_end_date),
      earlyStart: blank(v.early_start_date),
      earlyFinish: blank(v.early_end_date),
      lateStart: blank(v.late_start_date),
      lateFinish: blank(v.late_end_date),
      totalFloatHours: num(v.total_float_hr_cnt),
      freeFloatHours: num(v.free_float_hr_cnt),
      physicalPct: num(v.phys_complete_pct),
      drivingPath: driving === null ? null : driving.toUpperCase() === "Y",
      constraintType: blank(v.cstr_type),
      constraintDate: blank(v.cstr_date),
      secondaryConstraintType: blank(v.cstr_type2),
      secondaryConstraintDate: blank(v.cstr_date2),
      line: r.line,
    };
  });

  const relationships: P6Relationship[] = rows("TASKPRED").map((r) => {
    const v = r.values;
    raw.push({ table: "TASKPRED", line: r.line, objectId: blank(v.task_pred_id), projectObjectId: blank(v.proj_id), record: v });
    return {
      objectId: blank(v.task_pred_id),
      predecessorObjectId: v.pred_task_id ?? "",
      successorObjectId: v.task_id ?? "",
      type: blank(v.pred_type) ?? "PR_FS",
      lagHours: num(v.lag_hr_cnt) ?? 0,
      line: r.line,
    };
  });

  if (projects.length === 0) throw new P6ReadError("The XER file contains no project (table PROJECT is missing or empty).");
  return { format: "XER", projects, wbs, activities, relationships, calendars, raw };
}
