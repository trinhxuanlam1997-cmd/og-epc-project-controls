/**
 * Writes of the risk register. A risk is never deleted (close it); every change of its assessment
 * (probability, impact, status, impacts) adds a dated review to its history. Inputs are validated
 * here; permissions (can_manage_controls) and append-only history are enforced by the database.
 */
import type { AppUser, Database, Queryable } from "@/lib/db";
import { ConstructionWriteError, date, num, obj, oneOf, run, text, touched, uuid } from "../construction/construction-mutations";
import { RISK_ACTION_STATUSES, RISK_RESPONSES, RISK_STATUSES } from "./risk-options";


async function projectDataDate(tx: Queryable, projectId: string): Promise<string | null> {
  const r = (await tx.query<{ d: string | null }>("select current_data_date::text as d from public.projects where id = $1", [projectId])).rows[0];
  if (!r) throw new ConstructionWriteError("Project not found.");
  return r.d;
}

function notAfter(d: string | null, limit: string | null, what: string) {
  if (d && limit && d > limit) throw new ConstructionWriteError(`${what} ${d} is after the project data date ${limit}.`);
}

/**
 * Creates or updates a risk. A review is added when the risk is new, when its assessment changed,
 * or when `recordReview` is set (re-assessed without change). The review date must not be before
 * the identified date or the previous review, nor after the data date.
 */
export async function saveRisk(db: Database, user: AppUser, projectId: string, body: unknown): Promise<string> {
  const o = obj(body);
  const id = uuid(o.id, "Risk", true);
  const f = {
    code: text(o.code, "Risk ID", 30)!,
    title: text(o.title, "Title", 300)!,
    description: text(o.description, "Description", 4000, true),
    category: text(o.category, "Category", 100, true),
    cause: text(o.cause, "Cause", 2000, true),
    effect: text(o.effect, "Effect", 2000, true),
    probability: num(o.probability, "Probability", { min: 1, max: 5, integer: true })!,
    impact: num(o.impact, "Impact", { min: 1, max: 5, integer: true })!,
    status: oneOf(o.status, RISK_STATUSES, "Status"),
    response: o.response === null || o.response === undefined || o.response === "" ? null : oneOf(o.response, RISK_RESPONSES, "Response"),
    mitigationPlan: text(o.mitigationPlan, "Mitigation plan", 4000, true),
    owner: text(o.owner, "Owner", 200, true),
    activityId: uuid(o.activityId, "Activity", true),
    disciplineId: uuid(o.disciplineId, "Discipline", true),
    areaId: uuid(o.areaId, "Area", true),
    identifiedDate: date(o.identifiedDate, "Identified date")!,
    targetDate: date(o.targetDate, "Target date", true),
    closedDate: date(o.closedDate, "Closed date", true),
    scheduleImpactDays: num(o.scheduleImpactDays, "Schedule impact (days)", { min: 0, max: 3650, optional: true }),
    costImpact: num(o.costImpact, "Cost impact", { min: 0, optional: true }),
  };
  const reviewDate = date(o.reviewDate, "Review date", true);
  const reviewNotes = text(o.reviewNotes, "Review notes", 2000, true);
  const recordReview = o.recordReview === true;
  if (f.status === "CLOSED" && !f.closedDate) throw new ConstructionWriteError("A closed risk needs its closed date.");
  if (f.status !== "CLOSED" && f.closedDate) throw new ConstructionWriteError("Only a closed risk has a closed date.");

  return run(db, user, async (tx) => {
    const dataDate = await projectDataDate(tx, projectId);
    notAfter(f.identifiedDate, dataDate, "Identified date");
    notAfter(f.closedDate, dataDate, "Closed date");
    let current: Record<string, unknown> | undefined;
    if (id) {
      current = (await tx.query<Record<string, unknown>>(
        "select probability, impact, status::text, schedule_impact_days::float8, cost_impact::float8 from public.risks where id = $1 and project_id = $2 for update",
        [id, projectId],
      )).rows[0];
      if (!current) throw new ConstructionWriteError("Risk not found, or you do not have permission to change it.");
    }
    const changed =
      !current ||
      Number(current.probability) !== f.probability ||
      Number(current.impact) !== f.impact ||
      current.status !== f.status ||
      (current.schedule_impact_days ?? null) !== f.scheduleImpactDays ||
      (current.cost_impact ?? null) !== f.costImpact;
    const review = changed || recordReview;
    const effectiveReviewDate = reviewDate ?? (f.status === "CLOSED" ? f.closedDate : null) ?? dataDate;
    if (review) {
      if (!effectiveReviewDate) throw new ConstructionWriteError("Enter the review date (the project has no data date).");
      notAfter(effectiveReviewDate, dataDate, "Review date");
      if (effectiveReviewDate < f.identifiedDate) throw new ConstructionWriteError(`The review date ${effectiveReviewDate} is before the identified date ${f.identifiedDate}.`);
      if (id) {
        const last = (await tx.query<{ d: string | null }>("select max(review_date)::text as d from public.risk_reviews where risk_id = $1", [id])).rows[0]!.d;
        if (last && effectiveReviewDate < last) throw new ConstructionWriteError(`The review date ${effectiveReviewDate} is before the previous review (${last}). Reviews are kept in date order.`);
      }
    }
    const values = [
      f.code, f.title, f.description, f.category, f.cause, f.effect, f.probability, f.impact, f.status, f.response, f.mitigationPlan, f.owner,
      f.activityId, f.disciplineId, f.areaId, f.identifiedDate, f.targetDate, f.closedDate, f.scheduleImpactDays, f.costImpact,
    ];
    let riskId: string;
    if (id) {
      touched(
        await tx.query(
          `update public.risks set code = $2, title = $3, description = $4, category = $5, cause = $6, effect = $7, probability = $8, impact = $9, status = $10,
                  response_strategy = $11, mitigation_plan = $12, owner = $13, activity_id = $14, discipline_id = $15, area_id = $16, identified_date = $17,
                  target_date = $18, closed_date = $19, schedule_impact_days = $20, cost_impact = $21
           where id = $1 and project_id = $22`,
          [id, ...values, projectId],
        ),
      );
      riskId = id;
    } else {
      riskId = (
        await tx.query<{ id: string }>(
          `insert into public.risks (code, title, description, category, cause, effect, probability, impact, status, response_strategy, mitigation_plan, owner,
                                     activity_id, discipline_id, area_id, identified_date, target_date, closed_date, schedule_impact_days, cost_impact, project_id)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21) returning id`,
          [...values, projectId],
        )
      ).rows[0]!.id;
    }
    if (review) {
      await tx.query(
        `insert into public.risk_reviews (project_id, risk_id, review_date, probability, impact, status, schedule_impact_days, cost_impact, notes, reviewed_by_name)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [projectId, riskId, effectiveReviewDate, f.probability, f.impact, f.status, f.scheduleImpactDays, f.costImpact, reviewNotes ?? (id ? (changed ? "Re-assessed" : "Reviewed, no change") : "Initial assessment"), user.name],
      );
    }
    return riskId;
  });
}

export async function saveRiskAction(db: Database, user: AppUser, projectId: string, body: unknown): Promise<string> {
  const o = obj(body);
  const id = uuid(o.id, "Action", true);
  const riskId = uuid(o.riskId, "Risk")!;
  const action = text(o.action, "Action", 1000)!;
  const owner = text(o.owner, "Owner", 200)!;
  const dueDate = date(o.dueDate, "Due date")!;
  const status = oneOf(o.status ?? "OPEN", RISK_ACTION_STATUSES, "Status");
  const completedDate = date(o.completedDate, "Completed date", true);
  const remarks = text(o.remarks, "Remarks", 2000, true);
  const closed = status === "DONE" || status === "CANCELLED";
  if (closed && !completedDate) throw new ConstructionWriteError("A done or cancelled action needs its completion date.");
  if (!closed && completedDate) throw new ConstructionWriteError("Only a done or cancelled action has a completion date.");
  return run(db, user, async (tx) => {
    notAfter(completedDate, await projectDataDate(tx, projectId), "Completion date");
    const risk = (await tx.query("select 1 from public.risks where id = $1 and project_id = $2", [riskId, projectId])).rows[0];
    if (!risk) throw new ConstructionWriteError("Risk not found.");
    if (id) {
      touched(
        await tx.query("update public.risk_actions set action = $2, owner = $3, due_date = $4, status = $5, completed_date = $6, remarks = $7 where id = $1 and project_id = $8 and risk_id = $9", [
          id, action, owner, dueDate, status, completedDate, remarks, projectId, riskId,
        ]),
      );
      return id;
    }
    return (
      await tx.query<{ id: string }>(
        "insert into public.risk_actions (project_id, risk_id, action, owner, due_date, status, completed_date, remarks) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id",
        [projectId, riskId, action, owner, dueDate, status, completedDate, remarks],
      )
    ).rows[0]!.id;
  });
}

/** Deletes an action entered by mistake: only while it is still OPEN (the audit log keeps it). */
export async function deleteRiskAction(db: Database, user: AppUser, projectId: string, id: string): Promise<void> {
  const actionId = uuid(id, "Action")!;
  await run(db, user, async (tx) => {
    const r = (await tx.query<{ status: string }>("select status::text from public.risk_actions where id = $1 and project_id = $2", [actionId, projectId])).rows[0];
    if (!r) throw new ConstructionWriteError("Action not found, or you do not have permission to change it.");
    if (r.status !== "OPEN") throw new ConstructionWriteError("Only an open action can be deleted; cancel it instead.");
    touched(await tx.query("delete from public.risk_actions where id = $1 and project_id = $2", [actionId, projectId]));
  });
}
