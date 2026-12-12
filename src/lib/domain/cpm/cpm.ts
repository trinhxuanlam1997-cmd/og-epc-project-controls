/**
 * Critical Path Method on working calendars (day precision).
 *
 * Forward pass  → Early Start / Early Finish (respecting the data date and actual progress)
 * Backward pass → Late Start / Late Finish (from the project finish or a must-finish-by date)
 * Floats        → Total Float (finish / start / smallest, in working days of the activity calendar)
 *                 Free Float (smallest relationship free float to the successors)
 * Drivers       → relationships that determine an activity's early dates; longest path = chain
 *                 of drivers ending at the project early finish.
 *
 * Relationship arithmetic (lag in working days of the lag calendar):
 *   FS: start(s)  ≥ finish(p) + lag      SS: start(s)  ≥ start(p) + lag
 *   FF: finish(s) ≥ finish(p) + lag      SF: finish(s) ≥ start(p) + lag
 * Completed activities keep their actual dates. In-progress activities keep their actual start; the
 * remaining duration starts at the data date (Retained Logic: also after the predecessors allow it).
 */
import { addDays, compareDates } from "../dates";
import { findCycles } from "@/lib/validation/schedule-integrity";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { addWork, CALENDAR_24H, finishDate, finishPoint, snapFinish, snapFinishBack, snapStart, snapStartBack, workBetween, type WorkCalendar } from "./work-calendar";

export interface CpmActivity {
  id: string;
  name: string;
  type: ActivityType;
  status: ActivityStatus;
  calendar: WorkCalendar | null;
  originalDuration: number;
  remainingDuration: number | null;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
}

export interface CpmRelationship {
  predecessor: string;
  successor: string;
  type: RelationshipType;
  lag: number;
  /** Lag calendar of the relationship (overrides the settings option). */
  lagCalendar: WorkCalendar | null;
}

export interface CpmSettings {
  dataDate: IsoDate;
  progressMode: "RETAINED_LOGIC" | "PROGRESS_OVERRIDE";
  lagCalendar: "PREDECESSOR" | "SUCCESSOR" | "TWENTY_FOUR_HOUR" | "PROJECT_DEFAULT";
  totalFloatMode: "FINISH_FLOAT" | "START_FLOAT" | "SMALLEST";
  criticalDefinition: "TOTAL_FLOAT" | "LONGEST_PATH";
  openEndedCritical: boolean;
  mustFinishBy: IsoDate | null;
  criticalThresholdDays: number;
  nearCriticalThresholdDays: number;
  projectCalendar: WorkCalendar | null;
}

export interface CpmDriver {
  /** Predecessor Activity ID, or "DATA_DATE" when the data date drives the activity. */
  from: string;
  type: RelationshipType | "DATA_DATE";
  lag: number;
}

export interface CpmActivityResult {
  id: string;
  /** False for completed / unscheduled activities (no late dates or float). */
  scheduled: boolean;
  earlyStart: IsoDate | null;
  earlyFinish: IsoDate | null;
  /** In-progress: start of the remaining work. */
  remainingStart: IsoDate | null;
  /** In-progress: late start of the remaining work. */
  lateStart: IsoDate | null;
  lateFinish: IsoDate | null;
  totalFloat: number | null;
  freeFloat: number | null;
  isCritical: boolean;
  isNearCritical: boolean;
  onLongestPath: boolean;
  drivers: CpmDriver[];
}

export interface CpmRelationshipResult extends Omit<CpmRelationship, "lagCalendar"> {
  /** Working days the predecessor can slip without delaying the successor (null when not applicable). */
  freeFloat: number | null;
  driving: boolean;
}

export interface CpmWarning {
  code: string;
  message: string;
  activityId?: string;
}

export type CpmResult =
  | {
      ok: true;
      activities: Map<string, CpmActivityResult>;
      relationships: CpmRelationshipResult[];
      projectStart: IsoDate | null;
      projectEarlyFinish: IsoDate | null;
      /** Finish point used by the backward pass (must-finish-by or early finish), as a date. */
      projectLateFinish: IsoDate | null;
      longestPath: string[];
      warnings: CpmWarning[];
      /** Features present in the schedule that the engine does not reproduce like P6. */
      unsupported: string[];
    }
  | { ok: false; reason: "CIRCULAR_LOGIC"; message: string; cycles: string[][]; warnings: CpmWarning[] };

const UNSCHEDULED_TYPES: ReadonlySet<ActivityType> = new Set(["LEVEL_OF_EFFORT", "WBS_SUMMARY"]);
const max = (dates: IsoDate[]) => dates.reduce((m, d) => (compareDates(d, m) > 0 ? d : m));
const min = (dates: IsoDate[]) => dates.reduce((m, d) => (compareDates(d, m) < 0 ? d : m));

interface Times {
  es: IsoDate; // start point (actual start for started activities)
  ef: IsoDate; // finish point
  rs: IsoDate; // start point of the (remaining) work that is scheduled
  ls?: IsoDate;
  lf?: IsoDate;
}

export function runCpm(activities: readonly CpmActivity[], relationships: readonly CpmRelationship[], settings: CpmSettings): CpmResult {
  const warnings: CpmWarning[] = [];
  const unsupported = new Set<string>(["Day-precision scheduling (P6 schedules in hours)", "Activity date constraints are not imported / applied"]);
  const byId = new Map(activities.filter((a) => !UNSCHEDULED_TYPES.has(a.type)).map((a) => [a.id, a]));
  for (const a of activities) {
    if (UNSCHEDULED_TYPES.has(a.type)) {
      unsupported.add("Level of Effort / WBS Summary activities are not scheduled");
      warnings.push({ code: "NOT_SCHEDULED", message: `${a.type === "LEVEL_OF_EFFORT" ? "Level of Effort" : "WBS Summary"} activity is not scheduled by the website CPM; its relationships are ignored.`, activityId: a.id });
    }
    if (a.type === "RESOURCE_DEPENDENT") unsupported.add("Resource Dependent activities are scheduled on their own calendar like Task Dependent");
  }

  const calOf = (a: CpmActivity): WorkCalendar => {
    if (a.calendar) return a.calendar;
    if (settings.projectCalendar) return settings.projectCalendar;
    return CALENDAR_24H;
  };
  for (const a of byId.values()) {
    if (!a.calendar) {
      warnings.push({ code: "CALENDAR_MISSING", message: settings.projectCalendar ? `No calendar: the project default calendar ${settings.projectCalendar.code} is used.` : "No calendar and no project default calendar: every day is a working day.", activityId: a.id });
    }
  }
  const days = (n: number, what: string, id: string) => {
    if (!Number.isInteger(n)) {
      unsupported.add("Fractional-day durations / lags (rounded to whole working days)");
      warnings.push({ code: "ROUNDED", message: `${what} ${n} rounded to ${Math.round(n)} working day(s).`, activityId: id });
    }
    return Math.round(n);
  };

  const rels = relationships.filter((r) => byId.has(r.predecessor) && byId.has(r.successor) && r.predecessor !== r.successor);
  const preds = new Map<string, CpmRelationship[]>();
  const succs = new Map<string, CpmRelationship[]>();
  // Adjacency lists in input order (push, not spread: linear in the number of relationships).
  for (const r of rels) {
    const pl = preds.get(r.successor);
    if (pl) pl.push(r);
    else preds.set(r.successor, [r]);
    const sl = succs.get(r.predecessor);
    if (sl) sl.push(r);
    else succs.set(r.predecessor, [r]);
  }

  // Topological order (Kahn); a remainder means logic loops.
  const indegree = new Map([...byId.keys()].map((id) => [id, 0]));
  for (const r of rels) indegree.set(r.successor, (indegree.get(r.successor) ?? 0) + 1);
  const queue = [...byId.keys()].filter((id) => indegree.get(id) === 0).sort();
  const order: string[] = [];
  // FIFO with a read index (Array.shift is O(n) per call).
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    order.push(id);
    for (const r of succs.get(id) ?? []) {
      const n = indegree.get(r.successor)! - 1;
      indegree.set(r.successor, n);
      if (n === 0) queue.push(r.successor);
    }
  }
  if (order.length < byId.size) {
    const edges = new Map<string, string[]>();
    for (const r of rels) {
      const list = edges.get(r.predecessor);
      if (list) list.push(r.successor);
      else edges.set(r.predecessor, [r.successor]);
    }
    const ordered = new Set(order);
    const cycles = findCycles([...byId.keys()].filter((id) => !ordered.has(id)), edges);
    return { ok: false, reason: "CIRCULAR_LOGIC", message: "The network contains circular logic; early and late dates cannot be calculated.", cycles, warnings };
  }

  const lagCal = (r: CpmRelationship): WorkCalendar => {
    if (r.lagCalendar) return r.lagCalendar;
    switch (settings.lagCalendar) {
      case "PREDECESSOR":
        return calOf(byId.get(r.predecessor)!);
      case "SUCCESSOR":
        return calOf(byId.get(r.successor)!);
      case "TWENTY_FOUR_HOUR":
        return CALENDAR_24H;
      case "PROJECT_DEFAULT":
        return settings.projectCalendar ?? CALENDAR_24H;
    }
  };
  const remainingOf = (a: CpmActivity): number => {
    if (a.status === "NOT_STARTED") return days(a.remainingDuration ?? a.originalDuration, "Duration", a.id);
    if (a.remainingDuration === null) {
      warnings.push({ code: "REMAINING_MISSING", message: "In progress without remaining duration: original duration used.", activityId: a.id });
      return days(a.originalDuration, "Duration", a.id);
    }
    return days(a.remainingDuration, "Remaining duration", a.id);
  };

  // ---------------------------------------------------------------------------------------------
  // Forward pass
  // ---------------------------------------------------------------------------------------------
  const t = new Map<string, Times>();
  const drivers = new Map<string, CpmDriver[]>();
  for (const id of order) {
    const a = byId.get(id)!;
    const cal = calOf(a);
    if (a.status === "COMPLETED" && a.actualStart && a.actualFinish) {
      t.set(id, { es: a.actualStart, ef: finishPoint(a.actualFinish), rs: a.actualStart });
      continue;
    }
    if (a.status === "COMPLETED") warnings.push({ code: "ACTUALS_MISSING", message: "Completed without actual dates: scheduled as not started.", activityId: id });

    const started = a.status === "IN_PROGRESS" && a.actualStart;
    const dur = remainingOf(a);
    const isStartMs = a.type === "START_MILESTONE";
    const isFinishMs = a.type === "FINISH_MILESTONE";
    const ignorePreds = started && settings.progressMode === "PROGRESS_OVERRIDE";

    // Candidate start points (already converted from finish constraints) with their driver.
    const candidates: Array<{ point: IsoDate; driver: CpmDriver }> = [];
    const dd = isFinishMs ? snapFinish(cal, addDays(snapStart(cal, settings.dataDate), 1)) : snapStart(cal, settings.dataDate);
    candidates.push({ point: dd, driver: { from: "DATA_DATE", type: "DATA_DATE", lag: 0 } });
    if (!ignorePreds) {
      for (const r of preds.get(id) ?? []) {
        const p = t.get(r.predecessor)!;
        const lag = days(r.lag, "Lag", id);
        const lc = lagCal(r);
        const raw = r.type === "FS" ? addWork(lc, p.ef, lag) : r.type === "SS" ? addWork(lc, p.es, lag) : r.type === "FF" ? addWork(lc, p.ef, lag) : addWork(lc, p.es, lag);
        const finishConstraint = r.type === "FF" || r.type === "SF";
        let point: IsoDate;
        if (isStartMs) point = snapStart(cal, raw);
        else if (isFinishMs) point = snapFinish(cal, raw);
        else point = finishConstraint ? snapStart(cal, addWork(cal, snapFinish(cal, raw), -dur)) : snapStart(cal, raw);
        candidates.push({ point, driver: { from: r.predecessor, type: r.type, lag: r.lag } });
      }
    }
    const rs = max(candidates.map((c) => c.point));
    drivers.set(id, candidates.filter((c) => c.point === rs).map((c) => c.driver));
    const ef = isStartMs || isFinishMs ? rs : addWork(cal, rs, dur);
    t.set(id, { es: started ? a.actualStart! : rs, ef, rs });
  }

  const allFinish = [...t.values()].map((x) => x.ef);
  const projectEF = allFinish.length ? max(allFinish) : null;
  const backwardFrom = settings.mustFinishBy ? finishPoint(settings.mustFinishBy) : projectEF;

  // ---------------------------------------------------------------------------------------------
  // Backward pass (not for completed activities)
  // ---------------------------------------------------------------------------------------------
  const isDone = (id: string) => byId.get(id)!.status === "COMPLETED" && Boolean(byId.get(id)!.actualFinish);
  for (const id of [...order].reverse()) {
    if (isDone(id)) continue;
    const a = byId.get(id)!;
    const cal = calOf(a);
    const times = t.get(id)!;
    const started = a.status === "IN_PROGRESS" && Boolean(a.actualStart);
    const dur = remainingOf(a);
    const isStartMs = a.type === "START_MILESTONE";
    const isFinishMs = a.type === "FINISH_MILESTONE";
    const finishLimits: IsoDate[] = [];
    let hasSuccessor = false;
    for (const r of succs.get(id) ?? []) {
      if (isDone(r.successor)) continue;
      const s = t.get(r.successor)!;
      if (!s.ls || !s.lf) continue;
      hasSuccessor = true;
      const lag = days(r.lag, "Lag", r.successor);
      const lc = lagCal(r);
      if (r.type === "FS") finishLimits.push(isStartMs ? addWork(lc, s.ls, -lag) : addWork(lc, s.ls, -lag));
      else if (r.type === "FF") finishLimits.push(addWork(lc, s.lf, -lag));
      else if (!started) {
        // SS / SF constrain the start of an activity that has not started.
        const limit = addWork(lc, r.type === "SS" ? s.ls : s.lf, -lag);
        finishLimits.push(isStartMs || isFinishMs ? limit : addWork(cal, snapStartBack(cal, limit), dur));
      }
    }
    // No successor constrains the finish (open end, or only SS / SF successors of a started activity):
    // the finish is limited by the project finish only.
    if (finishLimits.length === 0 && backwardFrom) finishLimits.push(settings.openEndedCritical && !hasSuccessor ? times.ef : backwardFrom);
    if (finishLimits.length === 0) continue;
    const limit = min(finishLimits);
    let lf: IsoDate;
    let ls: IsoDate;
    if (isStartMs) {
      lf = ls = snapStartBack(cal, limit);
    } else if (isFinishMs) {
      lf = ls = snapFinishBack(cal, limit);
    } else {
      lf = snapFinishBack(cal, limit);
      ls = addWork(cal, lf, -dur);
    }
    t.set(id, { ...times, ls, lf });
  }

  // ---------------------------------------------------------------------------------------------
  // Floats, relationship free float and drivers
  // ---------------------------------------------------------------------------------------------
  const relResults: CpmRelationshipResult[] = rels.map((r) => {
    const p = t.get(r.predecessor)!;
    const s = t.get(r.successor)!;
    const pa = byId.get(r.predecessor)!;
    const driving = (drivers.get(r.successor) ?? []).some((d) => d.from === r.predecessor);
    if (isDone(r.successor) || isDone(r.predecessor)) return { predecessor: r.predecessor, successor: r.successor, type: r.type, lag: r.lag, freeFloat: null, driving };
    const pcal = calOf(pa);
    const lc = lagCal(r);
    const lag = Math.round(r.lag);
    let ff: number | null = null;
    if (r.type === "FS") ff = workBetween(pcal, p.ef, snapFinishBack(pcal, addWork(lc, s.rs, -lag)));
    else if (r.type === "FF") ff = workBetween(pcal, p.ef, snapFinishBack(pcal, addWork(lc, s.ef, -lag)));
    else if (pa.status === "NOT_STARTED") ff = workBetween(pcal, p.rs, snapStartBack(pcal, addWork(lc, r.type === "SS" ? s.rs : s.ef, -lag)));
    return { predecessor: r.predecessor, successor: r.successor, type: r.type, lag: r.lag, freeFloat: ff, driving };
  });

  // Minimum relationship free float per predecessor (one pass instead of a filter per activity).
  const minOutgoingFreeFloat = new Map<string, number>();
  for (const r of relResults) {
    if (r.freeFloat === null) continue;
    const cur = minOutgoingFreeFloat.get(r.predecessor);
    if (cur === undefined || r.freeFloat < cur) minOutgoingFreeFloat.set(r.predecessor, r.freeFloat);
  }

  const results = new Map<string, CpmActivityResult>();
  for (const a of activities) {
    const times = t.get(a.id);
    if (!times) {
      results.set(a.id, { id: a.id, scheduled: false, earlyStart: null, earlyFinish: null, remainingStart: null, lateStart: null, lateFinish: null, totalFloat: null, freeFloat: null, isCritical: false, isNearCritical: false, onLongestPath: false, drivers: [] });
      continue;
    }
    const cal = calOf(a);
    const done = isDone(a.id);
    const isMs = a.type === "START_MILESTONE" || a.type === "FINISH_MILESTONE";
    const showFinish = (p: IsoDate) => (a.type === "START_MILESTONE" ? p : finishDate(p));
    let tf: number | null = null;
    if (!done && times.lf && times.ls) {
      const finishFloat = workBetween(cal, times.ef, times.lf);
      const startFloat = workBetween(cal, times.rs, times.ls);
      tf = settings.totalFloatMode === "FINISH_FLOAT" ? finishFloat : settings.totalFloatMode === "START_FLOAT" ? startFloat : Math.min(startFloat, finishFloat);
    }
    const outgoingMin = minOutgoingFreeFloat.get(a.id);
    const freeFloat = done ? null : outgoingMin !== undefined ? outgoingMin : tf;
    results.set(a.id, {
      id: a.id,
      scheduled: !done,
      earlyStart: isMs && a.type === "FINISH_MILESTONE" ? finishDate(times.es) : times.es,
      earlyFinish: done ? a.actualFinish : showFinish(times.ef),
      remainingStart: a.status === "IN_PROGRESS" ? times.rs : null,
      lateStart: done || !times.ls ? null : a.type === "FINISH_MILESTONE" ? finishDate(times.ls) : times.ls,
      lateFinish: done || !times.lf ? null : showFinish(times.lf),
      totalFloat: tf,
      freeFloat,
      isCritical: false,
      isNearCritical: false,
      onLongestPath: false,
      drivers: drivers.get(a.id) ?? [],
    });
  }

  // Longest path: from the activities finishing at the project early finish, back through drivers.
  const longest = new Set<string>();
  if (projectEF) {
    const stack = [...t.entries()].filter(([id, x]) => x.ef === projectEF && !isDone(id)).map(([id]) => id);
    while (stack.length) {
      const id = stack.pop()!;
      if (longest.has(id) || isDone(id)) continue;
      longest.add(id);
      for (const d of drivers.get(id) ?? []) if (d.from !== "DATA_DATE") stack.push(d.from);
    }
  }
  for (const r of results.values()) {
    if (!r.scheduled) continue;
    r.onLongestPath = longest.has(r.id);
    r.isCritical = settings.criticalDefinition === "LONGEST_PATH" ? r.onLongestPath : r.totalFloat !== null && r.totalFloat <= settings.criticalThresholdDays;
    r.isNearCritical = !r.isCritical && r.totalFloat !== null && r.totalFloat <= settings.nearCriticalThresholdDays;
  }
  const longestPath = order.filter((id) => longest.has(id));

  if (settings.progressMode === "RETAINED_LOGIC") unsupported.add("Retained Logic is applied to the remaining duration of progressed activities (verify against the P6 option used)");
  const seen = new Set<string>();
  const uniqueWarnings = warnings.filter((w) => {
    const key = `${w.code}|${w.activityId ?? ""}|${w.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ok: true,
    activities: results,
    relationships: relResults,
    projectStart: order.length ? min([...t.values()].map((x) => x.es)) : null,
    projectEarlyFinish: projectEF ? finishDate(projectEF) : null,
    projectLateFinish: backwardFrom ? finishDate(backwardFrom) : null,
    longestPath,
    warnings: uniqueWarnings,
    unsupported: [...unsupported],
  };
}
