/** HSE statistics and equipment utilisation from confirmed daily site records. */
import { compareDates, diffDays } from "@/lib/domain/dates";
import type { IsoDate } from "@/lib/types/project";

export interface HseRecord {
  date: IsoDate;
  manhours: number;
  lti: number;
  recordable: number;
  firstAid: number;
  nearMiss: number;
  observations: number;
  toolboxTalks: number;
  permits: number;
}

export interface HseTotals {
  days: number;
  manhours: number;
  lti: number;
  recordable: number;
  firstAid: number;
  nearMiss: number;
  observations: number;
  toolboxTalks: number;
  permits: number;
  /** LTI × 1,000,000 ÷ manhours (null without manhours). */
  ltifr: number | null;
  /** Recordable × 200,000 ÷ manhours (null without manhours). */
  trir: number | null;
}

export function hseTotals(records: readonly HseRecord[]): HseTotals {
  const sum = (k: keyof Omit<HseRecord, "date">) => records.reduce((s, r) => s + r[k], 0);
  const manhours = sum("manhours");
  const lti = sum("lti");
  const recordable = sum("recordable");
  return {
    days: records.length,
    manhours,
    lti,
    recordable,
    firstAid: sum("firstAid"),
    nearMiss: sum("nearMiss"),
    observations: sum("observations"),
    toolboxTalks: sum("toolboxTalks"),
    permits: sum("permits"),
    ltifr: manhours > 0 ? (lti * 1_000_000) / manhours : null,
    trir: manhours > 0 ? (recordable * 200_000) / manhours : null,
  };
}

export interface HseSummary {
  period: HseTotals;
  toDate: HseTotals;
  /** Manhours worked since the last LTI (all recorded manhours when none). */
  manhoursSinceLastLti: number;
  lastLti: IsoDate | null;
  /** Days from the last recordable injury to the period end (null when none recorded). */
  daysSinceLastRecordable: number | null;
  firstRecord: IsoDate | null;
}

/** Period and to-date statistics; records after the period end are ignored. */
export function hseSummary(records: readonly HseRecord[], period: { start: IsoDate; end: IsoDate }): HseSummary {
  const toDate = records.filter((r) => compareDates(r.date, period.end) <= 0).sort((a, b) => compareDates(a.date, b.date));
  const inPeriod = toDate.filter((r) => compareDates(r.date, period.start) >= 0);
  const lastLti = [...toDate].reverse().find((r) => r.lti > 0)?.date ?? null;
  const lastRecordable = [...toDate].reverse().find((r) => r.recordable > 0)?.date ?? null;
  return {
    period: hseTotals(inPeriod),
    toDate: hseTotals(toDate),
    manhoursSinceLastLti: toDate.filter((r) => !lastLti || compareDates(r.date, lastLti) > 0).reduce((s, r) => s + r.manhours, 0),
    lastLti,
    daysSinceLastRecordable: lastRecordable ? diffDays(lastRecordable, period.end) : null,
    firstRecord: toDate[0]?.date ?? null,
  };
}

export interface EquipmentLine {
  type: string;
  planned: number;
  onSite: number;
  working: number;
  breakdown: number;
  hours: number | null;
}

export interface EquipmentSummaryRow {
  type: string;
  planned: number;
  onSite: number;
  working: number;
  breakdown: number;
  idle: number;
  hours: number;
  /** Planned − on site (positive = shortfall). */
  shortfall: number;
  /** Working ÷ on site. */
  utilisation: number | null;
  /** (On site − breakdown) ÷ on site. */
  availability: number | null;
}

/** Totals per equipment type (unit-days when several days are combined). */
export function equipmentSummary(lines: readonly EquipmentLine[]): { rows: EquipmentSummaryRow[]; total: EquipmentSummaryRow } {
  const make = (type: string, ls: readonly EquipmentLine[]): EquipmentSummaryRow => {
    const planned = ls.reduce((s, l) => s + l.planned, 0);
    const onSite = ls.reduce((s, l) => s + l.onSite, 0);
    const working = ls.reduce((s, l) => s + l.working, 0);
    const breakdown = ls.reduce((s, l) => s + l.breakdown, 0);
    return {
      type,
      planned,
      onSite,
      working,
      breakdown,
      idle: Math.max(0, onSite - working - breakdown),
      hours: ls.reduce((s, l) => s + (l.hours ?? 0), 0),
      shortfall: planned - onSite,
      utilisation: onSite > 0 ? working / onSite : null,
      availability: onSite > 0 ? (onSite - breakdown) / onSite : null,
    };
  };
  const types = [...new Set(lines.map((l) => l.type))].sort((a, b) => a.localeCompare(b));
  return { rows: types.map((t) => make(t, lines.filter((l) => l.type === t))), total: make("Total", lines) };
}
