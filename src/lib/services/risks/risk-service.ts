/**
 * Risk register view model at a date: risks with their review history, assessment at the date,
 * 5×5 matrix, monthly trend, mitigation actions and the schedule link (total float / critical of
 * the linked activity from the website CPM, as in the constraint register).
 */
import { withUserTransaction, type AppUser, type Database } from "@/lib/db";
import { constraintScheduleCriticality, type ScheduleCriticality } from "@/lib/domain/construction/registers";
import { buildTimeline } from "@/lib/domain/dashboard/timeline";
import { compareDates } from "@/lib/domain/dates";
import {
  actionTiming,
  assessmentAt,
  riskMatrix,
  riskRating,
  riskSnapshot,
  riskTrend,
  scoreChange,
  type ActionTiming,
  type RiskAssessment,
  type RiskRating,
  type RiskReviewInput,
  type RiskTrendPoint,
} from "@/lib/domain/risks/risk-register";
import type { ActivityStatus, RiskActionStatus, RiskStatus } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { ProjectNotFoundError } from "../import/schedule-state-repository";
import { analyseSchedule } from "../schedule/schedule-analysis-service";
import { loadSchedule } from "../schedule/schedule-repository";

import type { RiskResponse } from "./risk-options";
export type { RiskResponse } from "./risk-options";

export interface RiskActivity {
  id: string;
  activityId: string;
  name: string;
  status: ActivityStatus;
  totalFloat: number | null;
  critical: boolean;
}

export interface RiskReviewView extends RiskReviewInput {
  id: string;
  score: number;
  rating: RiskRating;
  notes: string | null;
  reviewedByName: string | null;
}

export interface RiskActionView {
  id: string;
  action: string;
  owner: string;
  dueDate: IsoDate;
  status: RiskActionStatus;
  completedDate: IsoDate | null;
  remarks: string | null;
  timing: ActionTiming;
}

export interface RiskView {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string | null;
  cause: string | null;
  effect: string | null;
  response: RiskResponse | null;
  mitigationPlan: string | null;
  owner: string | null;
  disciplineId: string | null;
  disciplineName: string | null;
  areaId: string | null;
  areaCode: string | null;
  identifiedDate: IsoDate;
  targetDate: IsoDate | null;
  closedDate: IsoDate | null;
  /** Current values of the register (latest review). */
  current: { probability: number; impact: number; score: number; rating: RiskRating; status: RiskStatus; scheduleImpactDays: number | null; costImpact: number | null };
  /** Assessment at the selected date (null: not identified or not assessed yet). */
  atDate: RiskAssessment | null;
  scoreChange: number | null;
  activity: RiskActivity | null;
  scheduleCriticality: ScheduleCriticality;
  reviews: RiskReviewView[];
  actions: RiskActionView[];
}

export interface RiskRegisterData {
  project: { id: string; code: string; name: string; dataDate: IsoDate | null; canManage: boolean };
  /** Date of the matrix and the "at date" assessments (selected reporting date, else data date). */
  asOf: IsoDate;
  disciplines: Array<{ id: string; name: string }>;
  areas: Array<{ id: string; code: string }>;
  activities: RiskActivity[];
  risks: RiskView[];
  matrix: number[][];
  snapshot: RiskTrendPoint;
  trend: RiskTrendPoint[];
  thresholds: { critical: number; near: number };
}

const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function getRiskRegister(db: Database, user: AppUser, projectId: string, options: { asOf?: IsoDate | null } = {}): Promise<RiskRegisterData> {
  return withUserTransaction(db, user, async (tx) => {
    const p = (
      await tx.query<Record<string, unknown>>("select id, code, name, current_data_date::text as d, app.can_manage_controls(id) as can_manage from public.projects where id = $1", [projectId])
    ).rows[0];
    if (!p) throw new ProjectNotFoundError("Project not found or you are not a member of it.");
    const dataDate = s(p.d);
    const schedule = analyseSchedule(await loadSchedule(tx, projectId));
    const [disc, areas, acts, risks, reviews, actions] = await Promise.all([
      tx.query<{ id: string; name: string }>("select id, name from public.disciplines where project_id = $1 order by sort_order, code", [projectId]),
      tx.query<{ id: string; code: string }>("select id, code from public.areas where project_id = $1 order by sort_order, code", [projectId]),
      tx.query<{ id: string; activity_id: string; activity_name: string; activity_status: ActivityStatus }>(
        "select id, activity_id, activity_name, activity_status from public.activities where project_id = $1 order by activity_id",
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        `select id, code, title, description, category, cause, effect, probability, impact, risk_score, status::text, response_strategy::text, mitigation_plan, owner,
                activity_id, discipline_id, area_id, identified_date::text, target_date::text, closed_date::text, schedule_impact_days::float8, cost_impact::float8
         from public.risks where project_id = $1 order by code`,
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        `select id, risk_id, review_date::text, probability, impact, status::text, schedule_impact_days::float8, cost_impact::float8, notes, reviewed_by_name, created_at
         from public.risk_reviews where project_id = $1 order by review_date, created_at`,
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        "select id, risk_id, action, owner, due_date::text, status::text, completed_date::text, remarks from public.risk_actions where project_id = $1 order by due_date, created_at",
        [projectId],
      ),
    ]);

    const asOf = options.asOf && dataDate && compareDates(options.asOf, dataDate) <= 0 ? options.asOf : (dataDate ?? options.asOf ?? new Date().toISOString().slice(0, 10));
    const rowByCode = new Map(schedule.rows.map((r) => [r.activityId, r]));
    const activities: RiskActivity[] = acts.rows.map((a) => {
      const r = rowByCode.get(a.activity_id);
      return { id: a.id, activityId: a.activity_id, name: a.activity_name, status: a.activity_status, totalFloat: r?.website?.totalFloat ?? r?.p6.totalFloat ?? null, critical: r?.website?.critical ?? r?.p6.critical ?? false };
    });
    const activityById = new Map(activities.map((a) => [a.id, a]));
    const discName = new Map(disc.rows.map((d) => [d.id, d.name]));
    const areaCode = new Map(areas.rows.map((a) => [a.id, a.code]));
    const thresholds = { critical: schedule.settings.criticalThresholdDays, near: schedule.settings.nearCriticalThresholdDays };

    const reviewsBy = new Map<string, RiskReviewView[]>();
    for (const r of reviews.rows) {
      const score = Number(r.probability) * Number(r.impact);
      const v: RiskReviewView = {
        id: String(r.id),
        reviewDate: String(r.review_date),
        recordedAt: new Date(r.created_at as string).toISOString(),
        probability: Number(r.probability),
        impact: Number(r.impact),
        status: r.status as RiskStatus,
        scheduleImpactDays: n(r.schedule_impact_days),
        costImpact: n(r.cost_impact),
        score,
        rating: riskRating(score),
        notes: s(r.notes),
        reviewedByName: s(r.reviewed_by_name),
      };
      reviewsBy.set(String(r.risk_id), [...(reviewsBy.get(String(r.risk_id)) ?? []), v]);
    }
    const actionsBy = new Map<string, RiskActionView[]>();
    for (const a of actions.rows) {
      const v: RiskActionView = {
        id: String(a.id),
        action: String(a.action),
        owner: String(a.owner),
        dueDate: String(a.due_date),
        status: a.status as RiskActionStatus,
        completedDate: s(a.completed_date),
        remarks: s(a.remarks),
        timing: actionTiming({ status: a.status as RiskActionStatus, dueDate: String(a.due_date), completedDate: s(a.completed_date) }, asOf),
      };
      actionsBy.set(String(a.risk_id), [...(actionsBy.get(String(a.risk_id)) ?? []), v]);
    }

    const riskViews: RiskView[] = risks.rows.map((r) => {
      const history = reviewsBy.get(String(r.id)) ?? [];
      const identifiedDate = String(r.identified_date);
      const activity = r.activity_id ? (activityById.get(String(r.activity_id)) ?? null) : null;
      const score = Number(r.probability) * Number(r.impact);
      const identified = compareDates(identifiedDate, asOf) <= 0;
      return {
        id: String(r.id),
        code: String(r.code),
        title: String(r.title),
        description: s(r.description),
        category: s(r.category),
        cause: s(r.cause),
        effect: s(r.effect),
        response: (r.response_strategy as RiskResponse | null) ?? null,
        mitigationPlan: s(r.mitigation_plan),
        owner: s(r.owner),
        disciplineId: s(r.discipline_id),
        disciplineName: r.discipline_id ? (discName.get(String(r.discipline_id)) ?? null) : null,
        areaId: s(r.area_id),
        areaCode: r.area_id ? (areaCode.get(String(r.area_id)) ?? null) : null,
        identifiedDate,
        targetDate: s(r.target_date),
        closedDate: s(r.closed_date),
        current: { probability: Number(r.probability), impact: Number(r.impact), score, rating: riskRating(score), status: r.status as RiskStatus, scheduleImpactDays: n(r.schedule_impact_days), costImpact: n(r.cost_impact) },
        atDate: identified ? assessmentAt(history, asOf) : null,
        scoreChange: identified ? scoreChange(history, asOf) : null,
        activity,
        scheduleCriticality: activity && activity.status !== "COMPLETED" ? constraintScheduleCriticality([activity.totalFloat], thresholds.critical, thresholds.near).criticality : "UNKNOWN",
        reviews: history,
        actions: actionsBy.get(String(r.id)) ?? [],
      };
    });

    const atDate = riskViews.map((r) => ({ identifiedDate: r.identifiedDate, reviews: r.reviews }));
    const first = riskViews.map((r) => r.identifiedDate).sort(compareDates)[0];
    const trendDates = first && compareDates(first, asOf) <= 0 ? buildTimeline(first, asOf, asOf, "MONTH") : [];
    return {
      project: { id: String(p.id), code: String(p.code), name: String(p.name), dataDate, canManage: p.can_manage === true },
      asOf,
      disciplines: disc.rows,
      areas: areas.rows,
      activities,
      risks: riskViews,
      matrix: riskMatrix(atDate, asOf),
      snapshot: riskSnapshot(atDate, asOf),
      trend: riskTrend(atDate, trendDates, asOf),
      thresholds,
    };
  });
}
