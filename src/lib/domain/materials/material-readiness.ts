/**
 * Material readiness (pure): balances of MTO items from their movements, readiness status against
 * the need date, activity roll-up (suggestion for the MATERIAL workfront condition) and the
 * readiness curve (items needed vs items fully received).
 *
 * Rules
 * - Only movements dated on or before the data date count. A reversal subtracts the entry it
 *   cancels, at the reversal's own date.
 * - received = Σ receipts; issued = Σ issues − Σ returns; in store = received − issued.
 * - Readiness % = min(100, received ÷ required). Shortage = max(0, required − received).
 * - Status (short items are never "ready"; nothing is assumed delivered):
 *     READY        received ≥ required
 *     LATE         short and the need date is on or before the data date
 *     NO_NEED_DATE short and no need date (activity without dates and no need date entered)
 *     AT_RISK      short, need date after the data date, and no ETA / ETA after the need date /
 *                  ETA already passed
 *     PARTIAL      short, part received, ETA on or before the need date
 *     ON_ORDER     nothing received yet, ETA on or before the need date
 */
import { addDays, compareDates, diffDays, weeklyDates } from "../dates";
import type { IsoDate } from "@/lib/types/project";

export type MaterialMovementKind = "RECEIPT" | "ISSUE" | "RETURN";

export interface MaterialMovement {
  id: string;
  kind: MaterialMovementKind;
  date: IsoDate;
  quantity: number;
  /** Set on a reversal entry: id of the entry it cancels. */
  reversesId: string | null;
}

export interface MaterialItemInput {
  requiredQuantity: number;
  needDate: IsoDate | null;
  eta: IsoDate | null;
  movements: readonly MaterialMovement[];
}

export type MaterialStatus = "READY" | "LATE" | "NO_NEED_DATE" | "AT_RISK" | "PARTIAL" | "ON_ORDER";
export type AtRiskReason = "NO_ETA" | "ETA_AFTER_NEED_DATE" | "ETA_PASSED";

export const MATERIAL_STATUS_LABEL: Record<MaterialStatus, string> = {
  READY: "Ready",
  LATE: "Late",
  NO_NEED_DATE: "No need date",
  AT_RISK: "At risk",
  PARTIAL: "Partial",
  ON_ORDER: "On order",
};

/** Worst first: used to roll items up to their activity. */
export const MATERIAL_STATUS_ORDER: readonly MaterialStatus[] = ["LATE", "AT_RISK", "NO_NEED_DATE", "ON_ORDER", "PARTIAL", "READY"];

export interface MaterialBalance {
  received: number;
  issued: number;
  inStore: number;
}

export interface MaterialMetrics extends MaterialBalance {
  status: MaterialStatus;
  atRiskReason: AtRiskReason | null;
  readinessPercent: number;
  shortage: number;
  /** Received above the required quantity (surplus). */
  excess: number;
  /** Need date − ETA in calendar days (negative = ETA after the need date). */
  etaMarginDays: number | null;
  /** Date the received quantity first reached the required quantity (on or before the data date). */
  fullyReceivedDate: IsoDate | null;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Signed effect of each movement on (received, issued). */
function effects(movements: readonly MaterialMovement[]): Array<{ date: IsoDate; received: number; issued: number }> {
  return movements.map((m) => {
    const sign = m.reversesId ? -1 : 1;
    if (m.kind === "RECEIPT") return { date: m.date, received: sign * m.quantity, issued: 0 };
    if (m.kind === "ISSUE") return { date: m.date, received: 0, issued: sign * m.quantity };
    return { date: m.date, received: 0, issued: -sign * m.quantity };
  });
}

/** Balance from the movements dated on or before `asOf` (all movements when null). */
export function materialBalance(movements: readonly MaterialMovement[], asOf: IsoDate | null): MaterialBalance {
  let received = 0;
  let issued = 0;
  for (const e of effects(movements)) {
    if (asOf && compareDates(e.date, asOf) > 0) continue;
    received += e.received;
    issued += e.issued;
  }
  return { received: round3(received), issued: round3(issued), inStore: round3(received - issued) };
}

/**
 * First date at which the running balance becomes inconsistent (negative received, issued or in
 * store), or null. Same-day movements are applied together (the order within a day is unknown).
 */
export function firstInconsistentBalance(movements: readonly MaterialMovement[]): { date: IsoDate; balance: MaterialBalance } | null {
  const byDate = new Map<IsoDate, { received: number; issued: number }>();
  for (const e of effects(movements)) {
    const d = byDate.get(e.date) ?? { received: 0, issued: 0 };
    d.received += e.received;
    d.issued += e.issued;
    byDate.set(e.date, d);
  }
  let received = 0;
  let issued = 0;
  for (const date of [...byDate.keys()].sort(compareDates)) {
    const d = byDate.get(date)!;
    received = round3(received + d.received);
    issued = round3(issued + d.issued);
    if (received < 0 || issued < 0 || received - issued < -1e-9) return { date, balance: { received, issued, inStore: round3(received - issued) } };
  }
  return null;
}

/** Receipts are refused above this multiple of the required quantity (revise the MTO first). */
export const MAX_RECEIPT_FACTOR = 1.5;

/**
 * Why a new movement (or reversal) cannot be recorded, or null. Checks the date against the data
 * date, the running balance and the over-receipt limit.
 */
export function movementError(item: { requiredQuantity: number; movements: readonly MaterialMovement[] }, next: MaterialMovement, dataDate: IsoDate | null): string | null {
  if (!(next.quantity > 0)) return "Quantity must be greater than zero.";
  if (dataDate && compareDates(next.date, dataDate) > 0) return `The date ${next.date} is after the project data date ${dataDate}.`;
  if (next.reversesId) {
    const original = item.movements.find((m) => m.id === next.reversesId);
    if (!original || original.reversesId) return "Only an original entry can be reversed.";
    if (item.movements.some((m) => m.reversesId === next.reversesId)) return "This entry has already been reversed.";
    if (compareDates(next.date, original.date) < 0) return "A reversal cannot be dated before the entry it cancels.";
  }
  const all = [...item.movements, next];
  const bad = firstInconsistentBalance(all);
  if (bad) {
    return `On ${bad.date} the balance would be inconsistent (received ${bad.balance.received}, issued ${bad.balance.issued}, in store ${bad.balance.inStore}): issues cannot exceed receipts and returns cannot exceed issues.`;
  }
  const total = materialBalance(all, null);
  if (total.received > item.requiredQuantity * MAX_RECEIPT_FACTOR + 1e-9) {
    return `Received quantity ${total.received} would exceed ${MAX_RECEIPT_FACTOR * 100} % of the required quantity ${item.requiredQuantity}. Revise the required quantity first.`;
  }
  return null;
}

function fullyReceivedDate(item: MaterialItemInput, dataDate: IsoDate): IsoDate | null {
  const receipts = effects(item.movements)
    .filter((e) => e.received !== 0 && compareDates(e.date, dataDate) <= 0)
    .sort((a, b) => compareDates(a.date, b.date));
  let received = 0;
  let reached: IsoDate | null = null;
  // A later reversal can take the item below the required quantity again: the date is the last
  // time the balance reached it.
  for (const e of receipts) {
    const before = received;
    received = round3(received + e.received);
    if (received + 1e-9 >= item.requiredQuantity && before + 1e-9 < item.requiredQuantity) reached = e.date;
    if (received + 1e-9 < item.requiredQuantity) reached = null;
  }
  return reached;
}

export function materialMetrics(item: MaterialItemInput, dataDate: IsoDate): MaterialMetrics {
  const balance = materialBalance(item.movements, dataDate);
  const q = item.requiredQuantity;
  const shortage = round3(Math.max(0, q - balance.received));
  const excess = round3(Math.max(0, balance.received - q));
  const readinessPercent = q > 0 ? Math.min(100, (balance.received / q) * 100) : 0;
  const etaMarginDays = item.needDate && item.eta ? diffDays(item.eta, item.needDate) : null;
  let status: MaterialStatus;
  let atRiskReason: AtRiskReason | null = null;
  if (shortage <= 1e-9) status = "READY";
  else if (!item.needDate) status = "NO_NEED_DATE";
  else if (compareDates(item.needDate, dataDate) <= 0) status = "LATE";
  else if (!item.eta) [status, atRiskReason] = ["AT_RISK", "NO_ETA"];
  else if (compareDates(item.eta, item.needDate) > 0) [status, atRiskReason] = ["AT_RISK", "ETA_AFTER_NEED_DATE"];
  else if (compareDates(item.eta, dataDate) < 0) [status, atRiskReason] = ["AT_RISK", "ETA_PASSED"];
  else status = balance.received > 0 ? "PARTIAL" : "ON_ORDER";
  return { ...balance, status, atRiskReason, readinessPercent, shortage, excess, etaMarginDays, fullyReceivedDate: status === "READY" ? fullyReceivedDate(item, dataDate) : null };
}

// ---------------------------------------------------------------------------------------------
// Activity roll-up
// ---------------------------------------------------------------------------------------------
export interface ActivityMaterialReadiness {
  items: number;
  readyItems: number;
  /** Ready items ÷ items (units of different items are not added). */
  percentReady: number;
  status: MaterialStatus;
  /** Suggestion for the MATERIAL workfront condition (the user confirms it). */
  suggestion: "READY" | "NOT_READY";
}

export function activityMaterialReadiness(statuses: readonly MaterialStatus[]): ActivityMaterialReadiness | null {
  if (statuses.length === 0) return null;
  const readyItems = statuses.filter((s) => s === "READY").length;
  const status = MATERIAL_STATUS_ORDER.find((s) => statuses.includes(s))!;
  return { items: statuses.length, readyItems, percentReady: (readyItems / statuses.length) * 100, status, suggestion: readyItems === statuses.length ? "READY" : "NOT_READY" };
}

// ---------------------------------------------------------------------------------------------
// Readiness curve (item counts)
// ---------------------------------------------------------------------------------------------
export interface ReadinessCurvePoint {
  date: IsoDate;
  /** Items whose need date is on or before the date. */
  required: number;
  /** Items fully received by the date (up to the data date; null after it). */
  received: number | null;
  /** From the data date: items received, plus short items whose ETA is on or before the date. */
  forecast: number | null;
}

/**
 * Weekly curve from `start` to `end` (week ending dates). Units of different items are not added:
 * the curve counts items. The forecast assumes the full shortage arrives on the ETA.
 */
export function readinessCurve(items: ReadonlyArray<MaterialItemInput & { metrics: MaterialMetrics }>, dataDate: IsoDate, start: IsoDate, end: IsoDate): ReadinessCurvePoint[] {
  if (compareDates(end, start) < 0) return [];
  // Weekly points, plus the data date and the end date, so the actual and forecast lines meet.
  const inRange = compareDates(dataDate, start) >= 0 && compareDates(dataDate, end) <= 0;
  const dates = [...new Set([...weeklyDates(start, end), ...(inRange ? [dataDate] : []), end])].sort(compareDates);
  const lastBeforeDataDate = [...dates].reverse().find((d) => compareDates(d, dataDate) <= 0);
  const points = dates.map((date): ReadinessCurvePoint => {
    const required = items.filter((i) => i.needDate && compareDates(i.needDate, date) <= 0).length;
    const past = compareDates(date, dataDate) <= 0;
    const received = past ? items.filter((i) => materialBalance(i.movements, date).received + 1e-9 >= i.requiredQuantity).length : null;
    const forecast = past
      ? null
      : items.filter((i) => i.metrics.status === "READY" || (i.eta && compareDates(i.eta, date) <= 0 && compareDates(i.eta, dataDate) >= 0)).length;
    return { date, required, received, forecast };
  });
  // The forecast line starts at the last actual point so the two lines join.
  const join = points.find((p) => p.date === lastBeforeDataDate);
  if (join) join.forecast = join.received;
  return points;
}

/** Short items needed within the look-ahead window (need date ≤ data date + weeks), worst first. */
export function lookAheadShortages<T extends { needDate: IsoDate | null; metrics: MaterialMetrics }>(items: readonly T[], dataDate: IsoDate, weeks: number): T[] {
  const until = addDays(dataDate, weeks * 7);
  return items
    .filter((i) => i.metrics.status !== "READY" && i.needDate && compareDates(i.needDate, until) <= 0)
    .sort((a, b) => MATERIAL_STATUS_ORDER.indexOf(a.metrics.status) - MATERIAL_STATUS_ORDER.indexOf(b.metrics.status) || compareDates(a.needDate!, b.needDate!));
}
