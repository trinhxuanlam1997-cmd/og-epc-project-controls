/**
 * SYNTHETIC SAMPLE schedules for performance and acceptance tests (deterministic, fake data).
 * Produces rows in the layout of the P6-aligned Excel import template (01_Activities,
 * 02_Relationships, 03_Progress, 04_WBS) so the real import pipeline is exercised end to end.
 * Relationships always point from a lower to a higher activity index: the network is acyclic.
 */
import { createRandom } from "./random";

export interface SyntheticOptions {
  projectCode: string;
  activities: number;
  relationships: number;
  /** Data date (ISO). Activities before it are completed / in progress. */
  dataDate: string;
  projectStart: string;
  seed?: number;
}

export interface SyntheticSchedule {
  wbs: { code: string; name: string; parent: string | null; level: number }[];
  activities: Record<string, unknown>[];
  relationships: { pred: string; succ: string; type: "FS" | "SS" | "FF"; lag: number }[];
  progress: Record<string, unknown>[];
}

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Baseline span of a synthetic schedule (activities are spread evenly over it). */
export function syntheticSpanDays(activities: number): number {
  return Math.max(365, Math.ceil(activities / 8));
}

const DISCIPLINES = ["CIV", "STR", "PIP", "MEC", "ELE", "INS", "PNT", "INL"];
const AREAS = 10;

export function buildSyntheticSchedule(o: SyntheticOptions): SyntheticSchedule {
  const rnd = createRandom(o.seed ?? 20261212).next;
  const start = Date.parse(`${o.projectStart}T00:00:00Z`);
  const dd = Date.parse(`${o.dataDate}T00:00:00Z`);
  const spanDays = syntheticSpanDays(o.activities);

  const wbs: SyntheticSchedule["wbs"] = [{ code: o.projectCode, name: "Project", parent: null, level: 1 }];
  for (let a = 1; a <= AREAS; a++) {
    const area = `${o.projectCode}.A${String(a).padStart(2, "0")}`;
    wbs.push({ code: area, name: `Area ${a}`, parent: o.projectCode, level: 2 });
    for (const d of DISCIPLINES) wbs.push({ code: `${area}.${d}`, name: `Area ${a} ${d}`, parent: area, level: 3 });
  }

  const ids: string[] = [];
  const activities: Record<string, unknown>[] = [];
  const progress: Record<string, unknown>[] = [];
  for (let i = 0; i < o.activities; i++) {
    const id = `SYN-${String(i + 1).padStart(6, "0")}`;
    ids.push(id);
    const area = (i % AREAS) + 1;
    const disc = DISCIPLINES[Math.floor(i / AREAS) % DISCIPLINES.length]!;
    const wbsCode = `${o.projectCode}.A${String(area).padStart(2, "0")}.${disc}`;
    const dur = 5 + Math.floor(rnd() * 16);
    const blStart = start + Math.floor((i / o.activities) * spanDays) * DAY;
    const blFinish = blStart + (dur - 1) * DAY;
    const slip = Math.floor(rnd() * 10) * DAY;
    const curStart = blStart + slip;
    const curFinish = curStart + (dur - 1) * DAY;
    let status = "Not Started";
    let pct = 0;
    let actualStart: string | null = null;
    let actualFinish: string | null = null;
    if (curFinish < dd) {
      status = "Completed";
      pct = 100;
      actualStart = iso(curStart);
      actualFinish = iso(curFinish);
    } else if (curStart < dd) {
      status = "In Progress";
      pct = Math.min(95, Math.max(5, Math.round(((dd - curStart) / ((dur || 1) * DAY)) * 100)));
      actualStart = iso(curStart);
    }
    const remaining = status === "Completed" ? 0 : status === "In Progress" ? Math.max(1, Math.round(dur * (1 - pct / 100))) : dur;
    activities.push({
      "Project ID": o.projectCode,
      "WBS Code": wbsCode,
      "Activity ID": id,
      "Activity Name": `${disc} work package ${i + 1} (synthetic)`,
      "Activity Status": status,
      "Activity Type": "Task Dependent",
      Calendar: "7D",
      "Original Duration (d)": dur,
      "Actual Duration (d)": dur - remaining,
      "Remaining Duration (d)": remaining,
      "BL Start": iso(blStart),
      "BL Finish": iso(blFinish),
      "Current Start": iso(curStart),
      "Current Finish": iso(curFinish),
      "Actual Start": actualStart,
      "Actual Finish": actualFinish,
      "Physical % Complete": pct,
      "Duration % Complete": pct,
      "Data Date": o.dataDate,
      "Responsible Contractor": `SUB-${(area % 4) + 1}`,
      "Area / System": `Zone ${area}`,
      Remarks: "SYNTHETIC SAMPLE DATA",
    });
    if (status !== "Not Started") {
      progress.push({
        "Project ID": o.projectCode,
        "Data Date": o.dataDate,
        "WBS Code": wbsCode,
        "Activity ID": id,
        "Physical % Complete": pct,
        "Duration % Complete": pct,
        "Actual Start": actualStart,
        "Actual Finish": actualFinish,
        "Remaining Duration (d)": remaining,
        Remarks: "SYNTHETIC SAMPLE DATA",
      });
    }
  }

  // Logic consistent with the planned dates (as in a real schedule): a predecessor is an activity
  // planned to finish before the successor starts. Activities are spread evenly over the span, so
  // an index gap of ~30 days (max duration 20 + slip 9) guarantees that. Every activity after the
  // first month gets one predecessor (a connected network), then random extra links in a window.
  const relationships: SyntheticSchedule["relationships"] = [];
  const seen = new Set<string>();
  const perDay = o.activities / spanDays;
  const gap = Math.max(1, Math.ceil(30 * perDay));
  const window = Math.max(20, Math.ceil(60 * perDay));
  const add = (p: number, s: number) => {
    const key = `${p}>${s}`;
    if (p < 0 || p >= s || seen.has(key)) return false;
    seen.add(key);
    const r = rnd();
    relationships.push({ pred: ids[p]!, succ: ids[s]!, type: r < 0.85 ? "FS" : r < 0.93 ? "SS" : "FF", lag: r < 0.9 ? 0 : Math.floor(rnd() * 5) });
    return true;
  };
  const back = () => gap + Math.floor(rnd() * window);
  for (let s = gap; s < o.activities && relationships.length < o.relationships; s++) add(Math.max(0, s - back()), s);
  let guard = 0;
  while (relationships.length < o.relationships && guard++ < o.relationships * 20) {
    const s = gap + Math.floor(rnd() * Math.max(1, o.activities - gap));
    add(s - back(), s);
  }
  return { wbs, activities, relationships, progress };
}

/** Column headers of the import template, per sheet. */
export const TEMPLATE_HEADERS = {
  activities: ["Project ID", "WBS Code", "Activity ID", "Activity Name", "Activity Status", "Activity Type", "Calendar", "Original Duration (d)", "Actual Duration (d)", "Remaining Duration (d)", "BL Start", "BL Finish", "Current Start", "Current Finish", "Actual Start", "Actual Finish", "Early Start", "Early Finish", "Late Start", "Late Finish", "Total Float (d)", "Free Float (d)", "Physical % Complete", "Duration % Complete", "Data Date", "Critical Flag (P6)", "Responsible Contractor", "Area / System", "Remarks"],
  relationships: ["Project ID", "Predecessor Activity ID", "Successor Activity ID", "Relationship Type", "Lag (d)", "Lag Calendar", "Remarks"],
  progress: ["Project ID", "Data Date", "WBS Code", "Activity ID", "Physical % Complete", "Duration % Complete", "Actual Start", "Actual Finish", "Remaining Duration (d)", "Progress Quantity", "UOM", "Remarks"],
  wbs: ["Project ID", "WBS Code", "WBS Name", "Parent WBS Code", "WBS Level", "Responsible Organization", "Remarks"],
} as const;

/** Excel workbook (.xlsx bytes) in the import template layout. Dates are written as real dates. */
export async function syntheticWorkbook(s: SyntheticSchedule, projectCode: string): Promise<Uint8Array> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const dateCols = new Set(["BL Start", "BL Finish", "Current Start", "Current Finish", "Actual Start", "Actual Finish", "Data Date"]);
  const sheet = (name: string, headers: readonly string[], rows: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow([...headers]);
    for (const r of rows) ws.addRow(headers.map((h) => (r[h] == null ? null : dateCols.has(h) ? new Date(`${String(r[h])}T00:00:00Z`) : r[h])));
  };
  sheet("01_Activities", TEMPLATE_HEADERS.activities, s.activities);
  sheet(
    "02_Relationships",
    TEMPLATE_HEADERS.relationships,
    s.relationships.map((r) => ({ "Project ID": projectCode, "Predecessor Activity ID": r.pred, "Successor Activity ID": r.succ, "Relationship Type": r.type, "Lag (d)": r.lag, "Lag Calendar": "7D", Remarks: "SYNTHETIC" })),
  );
  sheet("03_Progress", TEMPLATE_HEADERS.progress, s.progress);
  sheet(
    "04_WBS",
    TEMPLATE_HEADERS.wbs,
    s.wbs.map((w) => ({ "Project ID": projectCode, "WBS Code": w.code, "WBS Name": w.name, "Parent WBS Code": w.parent, "WBS Level": w.level, "Responsible Organization": "SYN", Remarks: "SYNTHETIC" })),
  );
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/**
 * The same SYNTHETIC schedule as a Primavera P6 XER export (one 7-day, 8 h/day calendar; durations
 * and lags in hours), for the P6 import benchmark. WBS codes are P6 segments below the project node.
 */
export function syntheticXer(s: SyntheticSchedule, projectCode: string, dataDate: string): string {
  const H = 8;
  const lines: string[] = [`ERMHDR\t19.12\t${dataDate}\tProject\tSYNTHETIC\tSYNTHETIC SAMPLE DATA`];
  const table = (name: string, fields: string[], rows: Array<Array<string | number>>) => {
    lines.push(`%T\t${name}`, `%F\t${fields.join("\t")}`);
    for (const r of rows) lines.push(`%R\t${r.join("\t")}`);
  };
  const days = [1, 2, 3, 4, 5, 6, 7].map((d) => `(0||${d}()((0||0(s|08:00|f|16:00)())))`).join("");
  table("PROJECT", ["proj_id", "proj_short_name", "last_recalc_date", "clndr_id", "critical_drtn_hr_cnt", "critical_path_type"], [[1, projectCode, `${dataDate} 08:00`, 1, 0, "CT_TotFloat"]]);
  table("CALENDAR", ["clndr_id", "clndr_name", "day_hr_cnt", "clndr_data"], [[1, "7D", H, `(0||CalendarData()((0||DaysOfWeek()(${days}))(0||Exceptions()())))`]]);
  const wbsId = new Map<string, number>();
  const segment = (code: string) => code.slice(code.lastIndexOf(".") + 1);
  table(
    "PROJWBS",
    ["wbs_id", "proj_id", "parent_wbs_id", "wbs_short_name", "wbs_name", "proj_node_flag", "seq_num"],
    s.wbs.map((w, i) => {
      wbsId.set(w.code, i + 1);
      return [i + 1, 1, w.parent ? wbsId.get(w.parent)! : "", w.parent ? segment(w.code) : projectCode, w.name, w.parent ? "N" : "Y", i];
    }),
  );
  const taskId = new Map<string, number>();
  const STATUS: Record<string, string> = { "Not Started": "TK_NotStart", "In Progress": "TK_Active", Completed: "TK_Complete" };
  const at = (d: unknown, t: string) => (d ? `${String(d)} ${t}` : "");
  table(
    "TASK",
    ["task_id", "proj_id", "wbs_id", "clndr_id", "task_code", "task_name", "task_type", "status_code", "target_drtn_hr_cnt", "remain_drtn_hr_cnt", "target_start_date", "target_end_date", "act_start_date", "act_end_date", "early_start_date", "early_end_date", "phys_complete_pct"],
    s.activities.map((a, i) => {
      const id = String(a["Activity ID"]);
      taskId.set(id, i + 1);
      return [
        i + 1, 1, wbsId.get(String(a["WBS Code"]))!, 1, id, String(a["Activity Name"]), "TT_Task", STATUS[String(a["Activity Status"])]!,
        Number(a["Original Duration (d)"]) * H, Number(a["Remaining Duration (d)"]) * H,
        at(a["BL Start"], "08:00"), at(a["BL Finish"], "16:00"), at(a["Actual Start"], "08:00"), at(a["Actual Finish"], "16:00"),
        at(a["Current Start"], "08:00"), at(a["Current Finish"], "16:00"), Number(a["Physical % Complete"]),
      ];
    }),
  );
  table(
    "TASKPRED",
    ["task_pred_id", "task_id", "pred_task_id", "proj_id", "pred_type", "lag_hr_cnt"],
    s.relationships.map((r, i) => [i + 1, taskId.get(r.succ)!, taskId.get(r.pred)!, 1, `PR_${r.type}`, r.lag * H]),
  );
  lines.push("%E");
  return lines.join("\r\n") + "\r\n";
}
