/**
 * SAMPLE DATA — a small, deterministic Primavera P6 schedule written both as XER and as XML
 * (samples/p6/OG_EPC_P6_Sample.xer / .xml, public/templates). It is NOT real project data.
 *
 * The P6 values in the files (early / late dates, total float) are produced by the small
 * independent scheduler below (day precision, working calendars, FS / SS / FF + lag, progress at
 * the data date), so the website CPM can be checked against them.
 */

export const P6_SAMPLE_PROJECT = { code: "SMP-P6", name: "SAMPLE DATA – P6 Import Demo (Gas Processing Unit)", start: "2026-09-07", dataDate: "2026-12-10" } as const;

interface SampleCalendar {
  id: number;
  name: string;
  /** Working intervals per weekday (0 = Sunday). */
  week: Array<Array<[string, string]>>;
  hoursPerDay: number;
  holidays: string[];
  workingExceptions: string[];
}

const DAY8: Array<[string, string]> = [["08:00", "12:00"], ["13:00", "17:00"]];
const DAY10: Array<[string, string]> = [["07:00", "12:00"], ["13:00", "18:00"]];

export const P6_SAMPLE_CALENDARS: SampleCalendar[] = [
  {
    id: 101,
    name: "5D-8H Office",
    week: [[], DAY8, DAY8, DAY8, DAY8, DAY8, []],
    hoursPerDay: 8,
    holidays: ["2026-09-02", "2027-01-01", "2027-02-15", "2027-02-16", "2027-02-17", "2027-02-18", "2027-02-19"],
    workingExceptions: [],
  },
  {
    id: 102,
    name: "6D-10H Site",
    week: [[], DAY10, DAY10, DAY10, DAY10, DAY10, DAY10],
    hoursPerDay: 10,
    holidays: ["2027-01-01", "2027-02-16", "2027-02-17", "2027-02-18"],
    workingExceptions: ["2026-12-20"],
  },
];

interface SampleWbs {
  id: number;
  parent: number | null;
  code: string;
  name: string;
  projectNode?: boolean;
}

export const P6_SAMPLE_WBS: SampleWbs[] = [
  { id: 1000, parent: null, code: "SMP-P6", name: P6_SAMPLE_PROJECT.name, projectNode: true },
  { id: 1100, parent: 1000, code: "E", name: "Engineering" },
  { id: 1110, parent: 1100, code: "PRO", name: "Process" },
  { id: 1120, parent: 1100, code: "PIP", name: "Piping" },
  { id: 1200, parent: 1000, code: "P", name: "Procurement" },
  { id: 1300, parent: 1000, code: "C", name: "Construction" },
  { id: 1310, parent: 1300, code: "CIV", name: "Civil" },
  { id: 1320, parent: 1300, code: "MEC", name: "Mechanical" },
];

type SampleType = "TT_Task" | "TT_Mile" | "TT_FinMile";

interface SampleActivity {
  id: number;
  code: string;
  name: string;
  wbs: number;
  calendar: number;
  type: SampleType;
  /** Original duration in working days. */
  duration: number;
  /** Progress at the data date: actual start delay (working days) and extra remaining days. */
  startDelay?: number;
  extraRemaining?: number;
  constraint?: { type: string; date: string };
}

export const P6_SAMPLE_ACTIVITIES: SampleActivity[] = [
  { id: 1, code: "MS-000", name: "Project Start (NTP)", wbs: 1000, calendar: 101, type: "TT_Mile", duration: 0 },
  { id: 2, code: "ENG-100", name: "Process Design Basis", wbs: 1110, calendar: 101, type: "TT_Task", duration: 15 },
  { id: 3, code: "ENG-110", name: "P&ID – Issued for Construction", wbs: 1110, calendar: 101, type: "TT_Task", duration: 20, startDelay: 2 },
  { id: 4, code: "ENG-200", name: "Piping GA – Issued for Construction", wbs: 1120, calendar: 101, type: "TT_Task", duration: 25, startDelay: 1, extraRemaining: 4 },
  { id: 5, code: "ENG-210", name: "Piping Isometrics – IFC", wbs: 1120, calendar: 101, type: "TT_Task", duration: 20 },
  { id: 6, code: "PRC-100", name: "Pipe & Fittings – Purchase Order", wbs: 1200, calendar: 101, type: "TT_Task", duration: 10 },
  { id: 7, code: "PRC-110", name: "Pipe & Fittings – Delivery to Site", wbs: 1200, calendar: 101, type: "TT_Task", duration: 40, constraint: { type: "CS_MSOA", date: "2026-12-01" } },
  { id: 8, code: "CON-100", name: "Site Preparation", wbs: 1310, calendar: 102, type: "TT_Task", duration: 12 },
  { id: 9, code: "CON-110", name: "Equipment & Rack Foundations", wbs: 1310, calendar: 102, type: "TT_Task", duration: 30, extraRemaining: 3 },
  { id: 10, code: "CON-200", name: "Pipe Rack Erection", wbs: 1320, calendar: 102, type: "TT_Task", duration: 25 },
  { id: 11, code: "CON-210", name: "Piping Installation", wbs: 1320, calendar: 102, type: "TT_Task", duration: 45 },
  { id: 12, code: "CON-220", name: "Hydrotest & Reinstatement", wbs: 1320, calendar: 102, type: "TT_Task", duration: 10 },
  { id: 13, code: "MS-900", name: "Mechanical Completion", wbs: 1000, calendar: 101, type: "TT_FinMile", duration: 0 },
];

interface SampleRel {
  id: number;
  pred: number;
  succ: number;
  type: "PR_FS" | "PR_SS" | "PR_FF";
  /** Lag in working days of the predecessor calendar. */
  lag: number;
}

export const P6_SAMPLE_RELATIONSHIPS: SampleRel[] = [
  { id: 1, pred: 1, succ: 2, type: "PR_FS", lag: 0 },
  { id: 2, pred: 2, succ: 3, type: "PR_FS", lag: 0 },
  { id: 3, pred: 3, succ: 4, type: "PR_SS", lag: 10 },
  { id: 4, pred: 4, succ: 5, type: "PR_SS", lag: 10 },
  // P6 allows one relationship between two activities: the FF link uses the next activity.
  { id: 5, pred: 5, succ: 6, type: "PR_FF", lag: 5 },
  { id: 6, pred: 3, succ: 6, type: "PR_FS", lag: 0 },
  { id: 7, pred: 6, succ: 7, type: "PR_FS", lag: 0 },
  { id: 8, pred: 1, succ: 8, type: "PR_FS", lag: 5 },
  { id: 9, pred: 8, succ: 9, type: "PR_FS", lag: 0 },
  { id: 10, pred: 9, succ: 10, type: "PR_FS", lag: 0 },
  { id: 11, pred: 4, succ: 10, type: "PR_FS", lag: 0 },
  { id: 12, pred: 10, succ: 11, type: "PR_SS", lag: 10 },
  { id: 13, pred: 7, succ: 11, type: "PR_FS", lag: 0 },
  { id: 14, pred: 11, succ: 12, type: "PR_FS", lag: 0 },
  { id: 15, pred: 12, succ: 13, type: "PR_FS", lag: 0 },
  { id: 16, pred: 5, succ: 13, type: "PR_FS", lag: 0 },
];

// ---------------------------------------------------------------------------
// Independent day-precision scheduler. Time t = days since 1970-01-01; start of day D = D,
// end of the working day D = D + 1.
// ---------------------------------------------------------------------------
const DAY_MS = 86_400_000;
const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
const isoOf = (d: number) => new Date(d * DAY_MS).toISOString().slice(0, 10);

class WorkDays {
  private readonly days: number[] = [];
  private readonly index = new Map<number, number>();
  constructor(cal: SampleCalendar, from: string, to: string) {
    const hol = new Set(cal.holidays.map(dayOf));
    const extra = new Set(cal.workingExceptions.map(dayOf));
    for (let d = dayOf(from); d <= dayOf(to); d++) {
      const weekday = new Date(d * DAY_MS).getUTCDay();
      if ((cal.week[weekday]!.length > 0 && !hol.has(d)) || extra.has(d)) {
        this.index.set(d, this.days.length);
        this.days.push(d);
      }
    }
  }
  /** First working day starting at or after t. */
  nextStart(t: number): number {
    for (let d = Math.ceil(t); ; d++) if (this.index.has(d)) return d;
  }
  /** End of the last working day ending at or before t. */
  prevEnd(t: number): number {
    for (let d = Math.floor(t) - 1; ; d--) if (this.index.has(d)) return d + 1;
  }
  /** End of n working days starting at t (n = 0 → t). */
  forward(t: number, n: number): number {
    if (n <= 0) return t;
    const i = this.index.get(this.nextStart(t))!;
    return this.days[i + n - 1]! + 1;
  }
  /** Start of n working days ending at t (n = 0 → t). */
  backward(t: number, n: number): number {
    if (n <= 0) return t;
    const i = this.index.get(this.prevEnd(t) - 1)!;
    return this.days[i - n + 1]!;
  }
  /** Working days in [a, b) (negative when b < a). */
  count(a: number, b: number): number {
    if (b < a) return -this.count(b, a);
    let n = 0;
    for (let d = Math.ceil(a); d < b; d++) if (this.index.has(d)) n++;
    return n;
  }
}

export interface ScheduledActivity {
  activity: SampleActivity;
  status: "TK_NotStart" | "TK_Active" | "TK_Complete";
  plannedStart: number;
  plannedFinish: number;
  actualStart: number | null;
  actualFinish: number | null;
  earlyStart: number | null;
  earlyFinish: number | null;
  lateStart: number | null;
  lateFinish: number | null;
  remaining: number;
  totalFloat: number | null;
  physicalPct: number;
}

export function scheduleP6Sample(): ScheduledActivity[] {
  const cals = new Map(P6_SAMPLE_CALENDARS.map((c) => [c.id, new WorkDays(c, "2026-06-01", "2029-12-31")]));
  const acts = P6_SAMPLE_ACTIVITIES;
  const calOf = (a: SampleActivity) => cals.get(a.calendar)!;
  const byId = new Map(acts.map((a) => [a.id, a]));
  const preds = (id: number) => P6_SAMPLE_RELATIONSHIPS.filter((r) => r.succ === id);
  const succs = (id: number) => P6_SAMPLE_RELATIONSHIPS.filter((r) => r.pred === id);
  const projectStart = dayOf(P6_SAMPLE_PROJECT.start);
  const dataDate = dayOf(P6_SAMPLE_PROJECT.dataDate);

  /** Forward pass; `fixed` gives actual dates / remaining work of progressed activities. */
  const forward = (
    fixed: Map<number, { es: number; ef: number } | { es: number; remaining: number }>,
    floor: number,
    minStart: Map<number, number> = new Map(),
    durationOf: (a: SampleActivity) => number = (a) => a.duration,
  ) => {
    const es = new Map<number, number>();
    const ef = new Map<number, number>();
    for (const a of acts) {
      const cal = calOf(a);
      const f = fixed.get(a.id);
      if (f && "ef" in f) {
        es.set(a.id, f.es);
        ef.set(a.id, f.ef);
        continue;
      }
      if (f) {
        es.set(a.id, f.es);
        ef.set(a.id, cal.forward(Math.max(floor, f.es), f.remaining));
        continue;
      }
      let start = Math.max(floor, minStart.get(a.id) ?? floor);
      const dur = durationOf(a);
      for (const r of preds(a.id)) {
        const p = byId.get(r.pred)!;
        const pc = calOf(p);
        if (r.type === "PR_FS") start = Math.max(start, pc.forward(ef.get(p.id)!, r.lag));
        if (r.type === "PR_SS") start = Math.max(start, pc.forward(es.get(p.id)!, r.lag));
        if (r.type === "PR_FF") start = Math.max(start, cal.backward(pc.forward(ef.get(p.id)!, r.lag), dur));
      }
      if (a.type === "TT_FinMile") {
        es.set(a.id, start);
        ef.set(a.id, start);
        continue;
      }
      const s = dur > 0 || a.type === "TT_Mile" ? cal.nextStart(start) : start;
      es.set(a.id, s);
      ef.set(a.id, cal.forward(s, dur));
    }
    return { es, ef };
  };

  // 1. Plan (no progress) from the project start.
  const plan = forward(new Map(), projectStart);

  // 2. As-built: the plan re-run with the sample's deviations (late starts, longer durations), so
  //    actual progress always respects the logic (no out-of-sequence progress).
  const delayed = new Map(acts.filter((a) => a.startDelay).map((a) => [a.id, calOf(a).nextStart(calOf(a).forward(plan.es.get(a.id)!, a.startDelay!))]));
  const asBuilt = forward(new Map(), projectStart, delayed, (a) => a.duration + (a.extraRemaining ?? 0));
  const fixed = new Map<number, { es: number; ef: number } | { es: number; remaining: number }>();
  const status = new Map<number, ScheduledActivity["status"]>();
  for (const a of acts) {
    const cal = calOf(a);
    const as = asBuilt.es.get(a.id)!;
    const af = asBuilt.ef.get(a.id)!;
    if (as >= dataDate) {
      status.set(a.id, "TK_NotStart");
    } else if (af <= dataDate) {
      status.set(a.id, "TK_Complete");
      fixed.set(a.id, { es: as, ef: af });
    } else {
      status.set(a.id, "TK_Active");
      fixed.set(a.id, { es: as, remaining: Math.max(1, cal.count(dataDate, af)) });
    }
  }
  const current = forward(fixed, dataDate);

  // 3. Backward pass from the latest early finish.
  const projectFinish = Math.max(...acts.map((a) => current.ef.get(a.id)!));
  const ls = new Map<number, number>();
  const lf = new Map<number, number>();
  for (const a of [...acts].reverse()) {
    const cal = calOf(a);
    let finish = projectFinish;
    for (const r of succs(a.id)) {
      const s = byId.get(r.succ)!;
      if (status.get(s.id) === "TK_Complete") continue;
      if (r.type === "PR_FS") finish = Math.min(finish, cal.backward(ls.get(s.id)!, r.lag));
      if (r.type === "PR_FF") finish = Math.min(finish, cal.backward(lf.get(s.id)!, r.lag));
      // SS constrains the start of an activity that has not started; once started, it no longer
      // limits its finish (P6 behaviour).
      if (r.type === "PR_SS" && status.get(a.id) !== "TK_Active") finish = Math.min(finish, cal.forward(cal.backward(ls.get(s.id)!, r.lag), remainingOf(a)));
    }
    if (a.type === "TT_Mile") {
      ls.set(a.id, finish);
      lf.set(a.id, finish);
      continue;
    }
    const f = a.duration > 0 || a.type === "TT_FinMile" ? (a.type === "TT_FinMile" ? finish : cal.prevEnd(finish)) : finish;
    lf.set(a.id, f);
    ls.set(a.id, cal.backward(f, remainingOf(a)));
  }
  function remainingOf(a: SampleActivity): number {
    const f = fixed.get(a.id);
    return f && "remaining" in f ? f.remaining : a.duration;
  }

  return acts.map((a) => {
    const cal = calOf(a);
    const st = status.get(a.id)!;
    const f = fixed.get(a.id);
    const remaining = st === "TK_Complete" ? 0 : remainingOf(a);
    const done = st === "TK_Active" ? cal.count(f!.es, dataDate) : 0;
    return {
      activity: a,
      status: st,
      plannedStart: plan.es.get(a.id)!,
      plannedFinish: plan.ef.get(a.id)!,
      actualStart: st === "TK_NotStart" ? null : current.es.get(a.id)!,
      actualFinish: st === "TK_Complete" ? current.ef.get(a.id)! : null,
      earlyStart: st === "TK_Complete" ? null : st === "TK_Active" ? dataDate : current.es.get(a.id)!,
      earlyFinish: st === "TK_Complete" ? null : current.ef.get(a.id)!,
      lateStart: st === "TK_Complete" ? null : ls.get(a.id)!,
      lateFinish: st === "TK_Complete" ? null : lf.get(a.id)!,
      remaining,
      totalFloat: st === "TK_Complete" ? null : cal.count(current.ef.get(a.id)!, lf.get(a.id)!),
      physicalPct: st === "TK_Complete" ? 100 : st === "TK_NotStart" ? 0 : Math.round((done / (done + remaining)) * 100),
    };
  });
}

// ---------------------------------------------------------------------------
// Writers
// ---------------------------------------------------------------------------
const calById = new Map(P6_SAMPLE_CALENDARS.map((c) => [c.id, c]));
const startTime = (calId: number) => calById.get(calId)!.week[1]![0]![0];
const finishTime = (calId: number) => {
  const day = calById.get(calId)!.week[1]!;
  return day[day.length - 1]![1];
};
/** Start point → "YYYY-MM-DD HH:MM" (start of the working day). */
const startText = (t: number | null, calId: number) => (t === null ? "" : `${isoOf(Math.ceil(t))} ${startTime(calId)}`);
/** Finish point (end of day) → last working day at the calendar's finish time. */
const finishText = (t: number | null, calId: number) => (t === null ? "" : `${isoOf(Math.ceil(t) - 1)} ${finishTime(calId)}`);
const SERIAL0 = dayOf("1899-12-30");

function clndrData(c: SampleCalendar): string {
  const days = c.week
    .map((ivs, d) => `(0||${d + 1}()(${ivs.map(([s, f], i) => `(0||${i}(s|${s}|f|${f})())`).join("")}))`)
    .join("");
  const exceptions = [
    ...c.holidays.map((h) => ({ d: dayOf(h) - SERIAL0, work: false })),
    ...c.workingExceptions.map((h) => ({ d: dayOf(h) - SERIAL0, work: true })),
  ]
    .sort((a, b) => a.d - b.d)
    .map((e, i) => `(0||${i}(d|${e.d})(${e.work ? c.week[1]!.map(([s, f], k) => `(0||${k}(s|${s}|f|${f})())`).join("") : ""}))`)
    .join("");
  // P6 writes line breaks inside clndr_data as 0x7F.
  return `(0||CalendarData()(\u007f (0||DaysOfWeek()(${days}))\u007f (0||VIEW(ShowTotal|Y)())\u007f (0||Exceptions()(${exceptions}))))`;
}

export function buildP6SampleXer(): string {
  const sched = scheduleP6Sample();
  const lines: string[] = [];
  const table = (name: string, fields: string[], rows: Array<Array<string | number>>) => {
    lines.push(`%T\t${name}`, `%F\t${fields.join("\t")}`);
    for (const r of rows) lines.push(`%R\t${r.join("\t")}`);
  };
  const p = P6_SAMPLE_PROJECT;
  lines.push("ERMHDR\t19.12\t2026-12-10\tProject\tSAMPLE\tSAMPLE DATA\tdbxDatabaseNoName\tProject Management\tUSD");
  table("CURRTYPE", ["curr_id", "curr_type", "curr_short_name"], [[1, "US Dollar", "USD"]]);
  table("PROJECT", ["proj_id", "proj_short_name", "plan_start_date", "last_recalc_date", "clndr_id", "critical_drtn_hr_cnt", "critical_path_type", "def_complete_pct_type"], [
    [500, p.code, `${p.start} 08:00`, `${p.dataDate} 08:00`, 101, 0, "CT_TotFloat", "CP_Phys"],
  ]);
  table(
    "CALENDAR",
    ["clndr_id", "default_flag", "clndr_name", "proj_id", "base_clndr_id", "clndr_type", "day_hr_cnt", "week_hr_cnt", "clndr_data"],
    P6_SAMPLE_CALENDARS.map((c) => [c.id, c.id === 101 ? "Y" : "N", c.name, "", "", "CA_Base", c.hoursPerDay, c.hoursPerDay * c.week.filter((d) => d.length).length, clndrData(c)]),
  );
  table(
    "PROJWBS",
    ["wbs_id", "proj_id", "seq_num", "proj_node_flag", "status_code", "wbs_short_name", "wbs_name", "parent_wbs_id"],
    P6_SAMPLE_WBS.map((w, i) => [w.id, 500, i * 10, w.projectNode ? "Y" : "N", "WS_Open", w.code, w.name, w.parent ?? ""]),
  );
  table(
    "TASK",
    [
      "task_id", "proj_id", "wbs_id", "clndr_id", "phys_complete_pct", "complete_pct_type", "task_type", "duration_type", "status_code",
      "task_code", "task_name", "total_float_hr_cnt", "free_float_hr_cnt", "remain_drtn_hr_cnt", "target_drtn_hr_cnt", "cstr_date",
      "act_start_date", "act_end_date", "late_start_date", "late_end_date", "early_start_date", "early_end_date", "restart_date", "reend_date",
      "target_start_date", "target_end_date", "cstr_type", "driving_path_flag",
    ],
    sched.map((s) => {
      const a = s.activity;
      const h = calById.get(a.calendar)!.hoursPerDay;
      const fin = a.type === "TT_Mile" ? startText : finishText;
      return [
        a.id, 500, a.wbs, a.calendar, s.physicalPct, "CP_Phys", a.type, "DT_FixedDrtn", s.status,
        a.code, a.name, s.totalFloat === null ? "" : s.totalFloat * h, "", s.remaining * h, a.duration * h, a.constraint ? `${a.constraint.date} 08:00` : "",
        a.type === "TT_FinMile" ? "" : startText(s.actualStart, a.calendar), a.type === "TT_Mile" ? "" : finishText(s.actualFinish, a.calendar),
        a.type === "TT_FinMile" ? "" : startText(s.lateStart, a.calendar), fin(s.lateFinish, a.calendar),
        a.type === "TT_FinMile" ? "" : startText(s.earlyStart, a.calendar), fin(s.earlyFinish, a.calendar),
        a.type === "TT_FinMile" ? "" : startText(s.earlyStart, a.calendar), fin(s.earlyFinish, a.calendar),
        a.type === "TT_FinMile" ? "" : startText(s.plannedStart, a.calendar), fin(s.plannedFinish, a.calendar),
        a.constraint?.type ?? "", s.totalFloat !== null && s.totalFloat <= 0 ? "Y" : "N",
      ];
    }),
  );
  table(
    "TASKPRED",
    ["task_pred_id", "task_id", "pred_task_id", "proj_id", "pred_proj_id", "pred_type", "lag_hr_cnt"],
    P6_SAMPLE_RELATIONSHIPS.map((r) => [r.id, r.succ, r.pred, 500, 500, r.type, r.lag * calById.get(P6_SAMPLE_ACTIVITIES.find((a) => a.id === r.pred)!.calendar)!.hoursPerDay]),
  );
  lines.push("%E");
  return lines.join("\r\n") + "\r\n";
}

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const xmlDate = (text: string) => (text ? `${text.replace(" ", "T")}:00` : "");

export function buildP6SampleXml(): string {
  const sched = scheduleP6Sample();
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- SAMPLE DATA: not a real project -->", '<APIBusinessObjects xmlns="http://xmlns.oracle.com/Primavera/P6/V19.12/API/BusinessObjects">'];
  const el = (indent: string, name: string, value: string | number | null) =>
    value === null || value === "" ? `${indent}<${name}/>` : `${indent}<${name}>${xmlEscape(String(value))}</${name}>`;
  const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  for (const c of P6_SAMPLE_CALENDARS) {
    out.push("  <Calendar>", el("    ", "ObjectId", c.id), el("    ", "Name", c.name), el("    ", "Type", "Global"), el("    ", "HoursPerDay", c.hoursPerDay), "    <StandardWorkWeek>");
    c.week.forEach((ivs, d) => {
      out.push("      <StandardWorkHours>", el("        ", "DayOfWeek", WEEK[d]!));
      if (ivs.length === 0) out.push("        <WorkTime/>");
      for (const [s, f] of ivs) out.push("        <WorkTime>", el("          ", "Start", `${s}:00`), el("          ", "Finish", `${f}:00`), "        </WorkTime>");
      out.push("      </StandardWorkHours>");
    });
    out.push("    </StandardWorkWeek>", "    <HolidayOrExceptions>");
    for (const h of c.holidays) out.push("      <HolidayOrException>", el("        ", "Date", `${h}T00:00:00`), "        <WorkTime/>", "      </HolidayOrException>");
    for (const h of c.workingExceptions) {
      out.push("      <HolidayOrException>", el("        ", "Date", `${h}T00:00:00`));
      for (const [s, f] of c.week[1]!) out.push("        <WorkTime>", el("          ", "Start", `${s}:00`), el("          ", "Finish", `${f}:00`), "        </WorkTime>");
      out.push("      </HolidayOrException>");
    }
    out.push("    </HolidayOrExceptions>", "  </Calendar>");
  }
  const p = P6_SAMPLE_PROJECT;
  out.push(
    "  <Project>",
    el("    ", "ObjectId", 500),
    el("    ", "Id", p.code),
    el("    ", "Name", p.name),
    el("    ", "PlannedStartDate", `${p.start}T08:00:00`),
    el("    ", "DataDate", `${p.dataDate}T08:00:00`),
    el("    ", "ActivityDefaultCalendarObjectId", 101),
    el("    ", "CriticalActivityPathType", "Critical Float"),
    el("    ", "CriticalActivityFloatLimit", 0),
  );
  for (const w of P6_SAMPLE_WBS.filter((x) => !x.projectNode)) {
    out.push("    <WBS>", el("      ", "ObjectId", w.id), el("      ", "Code", w.code), el("      ", "Name", w.name), el("      ", "ParentObjectId", w.parent === 1000 ? "" : w.parent), el("      ", "ProjectObjectId", 500), "    </WBS>");
  }
  const TYPES: Record<SampleType, string> = { TT_Task: "Task Dependent", TT_Mile: "Start Milestone", TT_FinMile: "Finish Milestone" };
  const STATUS = { TK_NotStart: "Not Started", TK_Active: "In Progress", TK_Complete: "Completed" } as const;
  for (const s of sched) {
    const a = s.activity;
    const h = calById.get(a.calendar)!.hoursPerDay;
    const fin = a.type === "TT_Mile" ? startText : finishText;
    const start = a.type === "TT_FinMile" ? "" : startText(s.actualStart ?? s.earlyStart, a.calendar);
    const finish = a.type === "TT_Mile" ? "" : fin(s.actualFinish ?? s.earlyFinish, a.calendar);
    out.push(
      "    <Activity>",
      el("      ", "ObjectId", a.id),
      el("      ", "Id", a.code),
      el("      ", "Name", a.name),
      el("      ", "Type", TYPES[a.type]),
      el("      ", "Status", STATUS[s.status]),
      el("      ", "WBSObjectId", a.wbs === 1000 ? "" : a.wbs),
      el("      ", "CalendarObjectId", a.calendar),
      el("      ", "PlannedDuration", a.duration * h),
      el("      ", "RemainingDuration", s.remaining * h),
      el("      ", "PlannedStartDate", xmlDate(a.type === "TT_FinMile" ? "" : startText(s.plannedStart, a.calendar))),
      el("      ", "PlannedFinishDate", xmlDate(fin(s.plannedFinish, a.calendar))),
      el("      ", "StartDate", xmlDate(start)),
      el("      ", "FinishDate", xmlDate(finish)),
      el("      ", "ActualStartDate", xmlDate(a.type === "TT_FinMile" ? "" : startText(s.actualStart, a.calendar))),
      el("      ", "ActualFinishDate", xmlDate(a.type === "TT_Mile" ? "" : finishText(s.actualFinish, a.calendar))),
      el("      ", "EarlyStartDate", xmlDate(a.type === "TT_FinMile" ? "" : startText(s.earlyStart, a.calendar))),
      el("      ", "EarlyFinishDate", xmlDate(fin(s.earlyFinish, a.calendar))),
      el("      ", "LateStartDate", xmlDate(a.type === "TT_FinMile" ? "" : startText(s.lateStart, a.calendar))),
      el("      ", "LateFinishDate", xmlDate(fin(s.lateFinish, a.calendar))),
      el("      ", "TotalFloat", s.totalFloat === null ? "" : s.totalFloat * h),
      el("      ", "PhysicalPercentComplete", s.physicalPct),
      el("      ", "PrimaryConstraintType", a.constraint ? "Start On or After" : ""),
      el("      ", "PrimaryConstraintDate", a.constraint ? `${a.constraint.date}T08:00:00` : ""),
      "    </Activity>",
    );
  }
  const XML_REL = { PR_FS: "Finish to Start", PR_SS: "Start to Start", PR_FF: "Finish to Finish" } as const;
  for (const r of P6_SAMPLE_RELATIONSHIPS) {
    const h = calById.get(P6_SAMPLE_ACTIVITIES.find((a) => a.id === r.pred)!.calendar)!.hoursPerDay;
    out.push(
      "    <Relationship>",
      el("      ", "ObjectId", r.id),
      el("      ", "PredecessorActivityObjectId", r.pred),
      el("      ", "SuccessorActivityObjectId", r.succ),
      el("      ", "Type", XML_REL[r.type]),
      el("      ", "Lag", r.lag * h),
      "    </Relationship>",
    );
  }
  out.push("  </Project>", "</APIBusinessObjects>");
  return out.join("\n") + "\n";
}
