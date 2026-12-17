/**
 * Working-time arithmetic for the CPM engine (day precision).
 *
 * Time points are the START of a date ("morning"). An activity working on days S…F has its start
 * point at S and its finish point at the morning after F. A start point therefore always falls on a
 * working day; a finish point always directly follows a working day. Displayed finish date = finish
 * point − 1 day.
 */
import { addDays, compareDates } from "../dates";
import type { IsoDate } from "@/lib/types/project";

export interface WorkCalendar {
  code: string;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  workWeek: readonly number[];
  holidays: ReadonlySet<IsoDate>;
  /** Working exceptions: dates worked although the work week (or a holiday) says otherwise (P6). */
  workingDays?: ReadonlySet<IsoDate>;
}

export const CALENDAR_24H: WorkCalendar = { code: "24H", workWeek: [0, 1, 2, 3, 4, 5, 6], holidays: new Set() };

const GUARD = 366 * 100;

function weekday(d: IsoDate): number {
  return new Date(`${d}T00:00:00Z`).getUTCDay();
}

export function isWorkingDay(cal: WorkCalendar, d: IsoDate): boolean {
  if (cal.workingDays?.has(d)) return true;
  return cal.workWeek.includes(weekday(d)) && !cal.holidays.has(d);
}

function assertUsable(cal: WorkCalendar) {
  if (cal.workWeek.length === 0) throw new Error(`Calendar ${cal.code} has no working days`);
}

/** Earliest start point at or after `p`: the first working day on or after p. */
function snapStartSlow(cal: WorkCalendar, p: IsoDate): IsoDate {
  assertUsable(cal);
  let d = p;
  for (let i = 0; i < GUARD; i++, d = addDays(d, 1)) if (isWorkingDay(cal, d)) return d;
  throw new Error("No working day found");
}

/** Latest start point at or before `p`. */
function snapStartBackSlow(cal: WorkCalendar, p: IsoDate): IsoDate {
  assertUsable(cal);
  let d = p;
  for (let i = 0; i < GUARD; i++, d = addDays(d, -1)) if (isWorkingDay(cal, d)) return d;
  throw new Error("No working day found");
}

/** Earliest finish point at or after `p` (a point that directly follows a working day). */
function snapFinishSlow(cal: WorkCalendar, p: IsoDate): IsoDate {
  assertUsable(cal);
  let b = p;
  for (let i = 0; i < GUARD; i++, b = addDays(b, 1)) if (isWorkingDay(cal, addDays(b, -1))) return b;
  throw new Error("No working day found");
}

/** Latest finish point at or before `p`. */
function snapFinishBackSlow(cal: WorkCalendar, p: IsoDate): IsoDate {
  assertUsable(cal);
  let b = p;
  for (let i = 0; i < GUARD; i++, b = addDays(b, -1)) if (isWorkingDay(cal, addDays(b, -1))) return b;
  throw new Error("No working day found");
}

/**
 * Moves `n` working days from point `p`. n > 0: the point after the n-th working day on or after p.
 * n < 0: the start of the |n|-th working day before p. n = 0: p.
 */
function addWorkSlow(cal: WorkCalendar, p: IsoDate, n: number): IsoDate {
  assertUsable(cal);
  if (n === 0) return p;
  let count = 0;
  if (n > 0) {
    let d = p;
    for (let i = 0; i < GUARD; i++, d = addDays(d, 1)) {
      if (isWorkingDay(cal, d) && ++count === n) return addDays(d, 1);
    }
  } else {
    let d = addDays(p, -1);
    for (let i = 0; i < GUARD; i++, d = addDays(d, -1)) {
      if (isWorkingDay(cal, d) && ++count === -n) return d;
    }
  }
  throw new Error("Working-day move exceeded 100 years");
}

/** Signed number of working days from point a to point b (days in [a, b), negative when b < a). */
function workBetweenSlow(cal: WorkCalendar, a: IsoDate, b: IsoDate): number {
  const sign = compareDates(b, a) >= 0 ? 1 : -1;
  const [from, to] = sign > 0 ? [a, b] : [b, a];
  let count = 0;
  for (let d = from; compareDates(d, to) < 0; d = addDays(d, 1)) if (isWorkingDay(cal, d)) count++;
  return count === 0 ? 0 : sign * count;
}

// ---- Indexed calendar ------------------------------------------------------------------------
// cum[i] = number of working days in [BASE, BASE + i). Built once per calendar object (≈ 0.3 MB for
// 1950–2150); turns every query above into O(1) / O(log n). Points outside the range use the
// day-by-day implementations, which define the semantics (tests compare both).

const DAY_MS = 86_400_000;
const BASE_DAY = Date.UTC(1950, 0, 1) / DAY_MS;
const END_DAY = Date.UTC(2150, 0, 1) / DAY_MS;
const SPAN = END_DAY - BASE_DAY;

const dayIndexCache = new Map<string, number>();
function dayIndex(d: IsoDate): number {
  let v = dayIndexCache.get(d);
  if (v === undefined) {
    v = Date.parse(`${d}T00:00:00Z`) / DAY_MS - BASE_DAY;
    if (dayIndexCache.size > 200_000) dayIndexCache.clear();
    dayIndexCache.set(d, v);
  }
  return v;
}
const isoCache: (IsoDate | undefined)[] = [];
function isoOf(i: number): IsoDate {
  let v = isoCache[i];
  if (v === undefined) {
    v = new Date((BASE_DAY + i) * DAY_MS).toISOString().slice(0, 10);
    isoCache[i] = v;
  }
  return v;
}

const indexes = new WeakMap<WorkCalendar, Int32Array>();
function cumulative(cal: WorkCalendar): Int32Array {
  let cum = indexes.get(cal);
  if (!cum) {
    assertUsable(cal);
    cum = new Int32Array(SPAN + 1);
    const work = new Array<boolean>(7).fill(false);
    for (const w of cal.workWeek) work[w] = true;
    const firstWeekday = new Date(BASE_DAY * DAY_MS).getUTCDay();
    const holidays = new Set<number>();
    for (const h of cal.holidays) {
      const i = dayIndex(h);
      if (Number.isInteger(i) && i >= 0 && i < SPAN) holidays.add(i);
    }
    const extra = new Set<number>();
    for (const w of cal.workingDays ?? []) {
      const i = dayIndex(w);
      if (Number.isInteger(i) && i >= 0 && i < SPAN) extra.add(i);
    }
    for (let i = 0; i < SPAN; i++) cum[i + 1] = cum[i]! + ((work[(firstWeekday + i) % 7] && !holidays.has(i)) || extra.has(i) ? 1 : 0);
    indexes.set(cal, cum);
  }
  return cum;
}
/** First index m in [lo, SPAN] with cum[m] >= k, or -1. */
function lowerBound(cum: Int32Array, k: number, lo: number): number {
  let hi = SPAN;
  if (lo > hi || cum[hi]! < k) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cum[mid]! >= k) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
const inRange = (i: number) => Number.isInteger(i) && i >= 1 && i < SPAN;

/** Earliest start point at or after `p`: the first working day on or after p. */
export function snapStart(cal: WorkCalendar, p: IsoDate): IsoDate {
  const i = dayIndex(p);
  if (inRange(i)) {
    const cum = cumulative(cal);
    const m = lowerBound(cum, cum[i]! + 1, i + 1);
    if (m > 0) return isoOf(m - 1);
  }
  return snapStartSlow(cal, p);
}

/** Latest start point at or before `p`. */
export function snapStartBack(cal: WorkCalendar, p: IsoDate): IsoDate {
  const i = dayIndex(p);
  if (inRange(i)) {
    const cum = cumulative(cal);
    const k = cum[i + 1]!;
    if (k > 0) {
      const m = lowerBound(cum, k, 1);
      if (m > 0) return isoOf(m - 1);
    }
  }
  return snapStartBackSlow(cal, p);
}

/** Earliest finish point at or after `p` (a point that directly follows a working day). */
export function snapFinish(cal: WorkCalendar, p: IsoDate): IsoDate {
  const i = dayIndex(p);
  if (inRange(i - 1)) return isoOf(dayIndex(snapStart(cal, isoOf(i - 1))) + 1);
  return snapFinishSlow(cal, p);
}

/** Latest finish point at or before `p`. */
export function snapFinishBack(cal: WorkCalendar, p: IsoDate): IsoDate {
  const i = dayIndex(p);
  if (inRange(i - 1)) return isoOf(dayIndex(snapStartBack(cal, isoOf(i - 1))) + 1);
  return snapFinishBackSlow(cal, p);
}

/**
 * Moves `n` working days from point `p`. n > 0: the point after the n-th working day on or after p.
 * n < 0: the start of the |n|-th working day before p. n = 0: p.
 */
export function addWork(cal: WorkCalendar, p: IsoDate, n: number): IsoDate {
  assertUsable(cal);
  if (n === 0) return p;
  const i = dayIndex(p);
  if (inRange(i) && Number.isInteger(n)) {
    const cum = cumulative(cal);
    if (n > 0) {
      const m = lowerBound(cum, cum[i]! + n, i + 1);
      if (m > 0) return isoOf(m);
    } else {
      const k = cum[i]! + n + 1;
      if (k >= 1) {
        const m = lowerBound(cum, k, 1);
        if (m > 0) return isoOf(m - 1);
      }
    }
  }
  return addWorkSlow(cal, p, n);
}

/** Signed number of working days from point a to point b (days in [a, b), negative when b < a). */
export function workBetween(cal: WorkCalendar, a: IsoDate, b: IsoDate): number {
  const ia = dayIndex(a);
  const ib = dayIndex(b);
  if (Number.isInteger(ia) && Number.isInteger(ib) && ia >= 0 && ib >= 0 && ia <= SPAN && ib <= SPAN && cal.workWeek.length > 0) {
    const cum = cumulative(cal);
    return cum[ib]! - cum[ia]!;
  }
  return workBetweenSlow(cal, a, b);
}

/** Day-by-day reference implementations (exported for tests only). */
export const referenceCalendarMath = {
  snapStart: snapStartSlow,
  snapStartBack: snapStartBackSlow,
  snapFinish: snapFinishSlow,
  snapFinishBack: snapFinishBackSlow,
  addWork: addWorkSlow,
  workBetween: workBetweenSlow,
};

/** Displayed finish date of a finish point. */
export function finishDate(p: IsoDate): IsoDate {
  return addDays(p, -1);
}

/** Finish point of a displayed finish date. */
export function finishPoint(date: IsoDate): IsoDate {
  return addDays(date, 1);
}
