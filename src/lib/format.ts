import type { IsoDate } from "@/lib/types/project";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-27" → "27-Nov-26" (common P6 / project controls style). */
export function formatDate(date: IsoDate | null | undefined): string {
  if (!date) return "—";
  const [y, m, d] = date.split("-");
  const month = MONTHS[Number(m) - 1];
  if (!y || !d || !month) return date;
  return `${d}-${month}-${y.slice(2)}`;
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

/** Signed value with explicit "+" for positives, e.g. "+1.2%" / "-3.4%". */
export function formatSignedPercent(value: number, digits = 1): string {
  const fixed = value.toFixed(digits);
  const isZero = Number(fixed) === 0;
  return `${!isZero && value > 0 ? "+" : ""}${isZero ? (0).toFixed(digits) : fixed}%`;
}

export function formatNumber(value: number, digits = 0): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatSignedNumber(value: number): string {
  return `${value > 0 ? "+" : ""}${formatNumber(value)}`;
}

export function formatIndex(value: number | null, digits = 2): string {
  return value === null ? "—" : value.toFixed(digits);
}
