/**
 * Risk register (pure): 5×5 rating, the risk as assessed at a date (from its review history),
 * probability × impact matrix, trend per period and overdue mitigation actions.
 *
 * Rules
 * - Score = probability × impact (1–25). Rating: Low 1–4, Medium 5–9, High 10–16, Extreme 20–25.
 * - A risk exists at a date when it was identified on or before it; its assessment at that date is
 *   the latest review dated on or before it (same date: the last recorded). A risk with no review
 *   by then is "not assessed" and is not placed in the matrix.
 * - Active = OPEN or MITIGATING (OCCURRED risks are issues: counted apart; CLOSED excluded).
 * - Expected schedule impact = Σ probability % × schedule impact days of active risks, with the
 *   probability bands 1 = 10 %, 2 = 30 %, 3 = 50 %, 4 = 70 %, 5 = 90 % (mid-points of the 5 bands).
 * - Mitigation action overdue = OPEN / IN_PROGRESS with due date before the data date.
 */
import { compareDates } from "../dates";
import type { RiskActionStatus, RiskStatus } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";

export type RiskRating = "LOW" | "MEDIUM" | "HIGH" | "EXTREME";

export const RISK_RATING_LABEL: Record<RiskRating, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", EXTREME: "Extreme" };
export const RISK_RATINGS: readonly RiskRating[] = ["EXTREME", "HIGH", "MEDIUM", "LOW"];
/** Probability band mid-points (1–5 → %). */
export const PROBABILITY_PERCENT: Readonly<Record<number, number>> = { 1: 10, 2: 30, 3: 50, 4: 70, 5: 90 };
export const ACTIVE_RISK_STATUSES: readonly RiskStatus[] = ["OPEN", "MITIGATING"];

function assertScale(v: number, what: string) {
  if (!Number.isInteger(v) || v < 1 || v > 5) throw new Error(`${what} must be a whole number from 1 to 5`);
}

export function riskScore(probability: number, impact: number): number {
  assertScale(probability, "Probability");
  assertScale(impact, "Impact");
  return probability * impact;
}

export function riskRating(score: number): RiskRating {
  if (!Number.isInteger(score) || score < 1 || score > 25) throw new Error("Score must be 1–25");
  if (score >= 20) return "EXTREME";
  if (score >= 10) return "HIGH";
  if (score >= 5) return "MEDIUM";
  return "LOW";
}

export interface RiskReviewInput {
  reviewDate: IsoDate;
  /** Recording order of reviews dated the same day (e.g. created_at). */
  recordedAt: string;
  probability: number;
  impact: number;
  status: RiskStatus;
  scheduleImpactDays: number | null;
  costImpact: number | null;
}

export interface RiskAssessment {
  probability: number;
  impact: number;
  score: number;
  rating: RiskRating;
  status: RiskStatus;
  scheduleImpactDays: number | null;
  costImpact: number | null;
  reviewDate: IsoDate;
}

/** Latest review on or before `date` (null when the risk was not assessed yet). */
export function assessmentAt(reviews: readonly RiskReviewInput[], date: IsoDate): RiskAssessment | null {
  let best: RiskReviewInput | null = null;
  for (const r of reviews) {
    if (compareDates(r.reviewDate, date) > 0) continue;
    if (!best || compareDates(r.reviewDate, best.reviewDate) > 0 || (r.reviewDate === best.reviewDate && r.recordedAt > best.recordedAt)) best = r;
  }
  if (!best) return null;
  const score = riskScore(best.probability, best.impact);
  return { probability: best.probability, impact: best.impact, score, rating: riskRating(score), status: best.status, scheduleImpactDays: best.scheduleImpactDays, costImpact: best.costImpact, reviewDate: best.reviewDate };
}

/** Score change since the previous review dated before the latest one (trend arrow). */
export function scoreChange(reviews: readonly RiskReviewInput[], date: IsoDate): number | null {
  const now = assessmentAt(reviews, date);
  if (!now) return null;
  const before = reviews.filter((r) => compareDates(r.reviewDate, now.reviewDate) < 0);
  const prev = before.length ? assessmentAt(before, now.reviewDate) : null;
  return prev ? now.score - prev.score : null;
}

export interface RiskAtDate {
  identifiedDate: IsoDate;
  reviews: readonly RiskReviewInput[];
}

/** 5×5 matrix of active risks at a date: cells[probability − 1][impact − 1] = count. */
export function riskMatrix(risks: readonly RiskAtDate[], date: IsoDate): number[][] {
  const cells = Array.from({ length: 5 }, () => Array<number>(5).fill(0));
  for (const r of risks) {
    if (compareDates(r.identifiedDate, date) > 0) continue;
    const a = assessmentAt(r.reviews, date);
    if (!a || !ACTIVE_RISK_STATUSES.includes(a.status)) continue;
    cells[a.probability - 1]![a.impact - 1]!++;
  }
  return cells;
}

export interface RiskTrendPoint {
  date: IsoDate;
  low: number;
  medium: number;
  high: number;
  extreme: number;
  /** OCCURRED risks (became issues). */
  occurred: number;
  closed: number;
  /** Σ score of active risks. */
  exposure: number;
  /** Σ probability % × schedule impact days of active risks (days). */
  expectedDelayDays: number;
}

export function riskSnapshot(risks: readonly RiskAtDate[], date: IsoDate): RiskTrendPoint {
  const p: RiskTrendPoint = { date, low: 0, medium: 0, high: 0, extreme: 0, occurred: 0, closed: 0, exposure: 0, expectedDelayDays: 0 };
  for (const r of risks) {
    if (compareDates(r.identifiedDate, date) > 0) continue;
    const a = assessmentAt(r.reviews, date);
    if (!a) continue;
    if (a.status === "CLOSED") p.closed++;
    else if (a.status === "OCCURRED") p.occurred++;
    else {
      p[a.rating === "LOW" ? "low" : a.rating === "MEDIUM" ? "medium" : a.rating === "HIGH" ? "high" : "extreme"]++;
      p.exposure += a.score;
      p.expectedDelayDays += ((PROBABILITY_PERCENT[a.probability] ?? 0) / 100) * (a.scheduleImpactDays ?? 0);
    }
  }
  p.expectedDelayDays = Math.round(p.expectedDelayDays * 10) / 10;
  return p;
}

/** Trend at each period end (ascending, only dates on or before `upTo`). */
export function riskTrend(risks: readonly RiskAtDate[], periodEnds: readonly IsoDate[], upTo: IsoDate): RiskTrendPoint[] {
  return [...periodEnds]
    .filter((d) => compareDates(d, upTo) <= 0)
    .sort(compareDates)
    .map((d) => riskSnapshot(risks, d));
}

export interface RiskActionInput {
  status: RiskActionStatus;
  dueDate: IsoDate;
  completedDate: IsoDate | null;
}

export type ActionTiming = "DONE" | "CANCELLED" | "OVERDUE" | "DUE_SOON" | "ON_TRACK";

/** Timing of a mitigation action at the data date (due soon = within `soonDays`). */
export function actionTiming(a: RiskActionInput, dataDate: IsoDate, soonDays = 14): ActionTiming {
  if (a.status === "DONE") return "DONE";
  if (a.status === "CANCELLED") return "CANCELLED";
  if (compareDates(a.dueDate, dataDate) < 0) return "OVERDUE";
  const soon = new Date(Date.parse(`${dataDate}T00:00:00Z`) + soonDays * 86_400_000).toISOString().slice(0, 10);
  return compareDates(a.dueDate, soon) <= 0 ? "DUE_SOON" : "ON_TRACK";
}
