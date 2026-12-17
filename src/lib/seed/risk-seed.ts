/**
 * SAMPLE DATA: review history and mitigation actions of the SAMPLE risks (deterministic).
 * The last review of each risk equals its current register values, so the history replays to the
 * register. Reviews are about every 6 weeks from the identified date up to the data date
 * (closed risks: up to the closed date, the last review being the closure).
 */
import { addDays, compareDates } from "@/lib/domain/dates";
import type { RiskActionRow, RiskReviewRow, RiskRow } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";

export interface RiskSeed {
  risk_reviews: RiskReviewRow[];
  risk_actions: RiskActionRow[];
}

const REVIEW_INTERVAL_DAYS = 42;

/** Probability at identification relative to the current one (index of the SAMPLE risk). */
const INITIAL_PROBABILITY_SHIFT = [1, 0, -1, 1, 1, 1, 0, 0];

const ACTION_TEMPLATES: ReadonlyArray<readonly string[]> = [
  ["Weekly expediting call with the equipment vendor (SAMPLE)", "Third-party inspection at vendor shop (SAMPLE)", "Re-sequence foundations to follow delivery (SAMPLE)"],
  ["Prepare monsoon work plan and drainage (SAMPLE)", "Pre-fabricate spools in covered shop (SAMPLE)"],
  ["Mobilise additional welder qualification tests (SAMPLE)", "Second subcontractor for small-bore piping (SAMPLE)"],
  ["Weekly IFC drawing review workshop with client (SAMPLE)"],
  ["Agree hot-work windows with operations (SAMPLE)", "Use cold-cut methods where possible (SAMPLE)"],
  ["Freeze vendor data at IFC stage (SAMPLE)"],
  ["Pre-clearance of customs documents (SAMPLE)", "Local stock for critical bulks (SAMPLE)"],
  ["Commissioning spares list sign-off (SAMPLE)", "Expedite spares purchase orders (SAMPLE)"],
];

export function buildRiskSeed(input: { risks: readonly RiskRow[]; dataDate: IsoDate; id: (...parts: Array<string | number>) => string }): RiskSeed {
  const { risks, dataDate, id } = input;
  const risk_reviews: RiskReviewRow[] = [];
  const risk_actions: RiskActionRow[] = [];

  risks.forEach((r, i) => {
    const end = r.status === "CLOSED" && r.closed_date ? r.closed_date : dataDate;
    const dates: IsoDate[] = [];
    for (let d = r.identified_date; compareDates(d, end) < 0; d = addDays(d, REVIEW_INTERVAL_DAYS)) dates.push(d);
    if (dates.length === 0 || dates[dates.length - 1] !== end) dates.push(end);
    const p0 = Math.min(5, Math.max(1, r.probability + (INITIAL_PROBABILITY_SHIFT[i] ?? 0)));
    const days = r.schedule_impact_days === null ? null : Number(r.schedule_impact_days);
    const cost = r.cost_impact === null ? null : Number(r.cost_impact);
    dates.forEach((date, k) => {
      const last = k === dates.length - 1;
      const t = dates.length === 1 ? 1 : k / (dates.length - 1);
      const probability = last ? r.probability : Math.round(p0 + (r.probability - p0) * t);
      const status: RiskRow["status"] = last ? r.status : r.status === "OPEN" || k === 0 ? "OPEN" : "MITIGATING";
      const factor = last ? 1 : 1.25 - 0.25 * t;
      risk_reviews.push({
        id: id("risk-review", i + 1, k + 1),
        project_id: r.project_id,
        risk_id: r.id,
        review_date: date,
        probability,
        impact: r.impact,
        status,
        schedule_impact_days: days === null ? null : Math.round(days * factor),
        cost_impact: cost === null ? null : Math.round(cost * factor),
        notes: k === 0 ? "Initial assessment (SAMPLE)" : last && r.status === "CLOSED" ? "Risk closed (SAMPLE)" : "Periodic risk review (SAMPLE)",
        reviewed_by: null,
        reviewed_by_name: "SAMPLE Risk Manager",
      });
    });

    (ACTION_TEMPLATES[i] ?? []).forEach((action, k) => {
      const due = addDays(r.identified_date, 30 + 45 * k);
      let status: RiskActionRow["status"];
      let completed: IsoDate | null = null;
      if (r.status === "CLOSED") {
        status = "DONE";
        completed = r.closed_date && compareDates(due, r.closed_date) > 0 ? r.closed_date : due;
      } else if (compareDates(addDays(due, 20), dataDate) <= 0 && k % 2 === 0) {
        status = "DONE";
        completed = addDays(due, 5);
      } else if (compareDates(due, dataDate) < 0) {
        status = "IN_PROGRESS"; // overdue
      } else {
        status = "OPEN";
      }
      risk_actions.push({
        id: id("risk-action", i + 1, k + 1),
        project_id: r.project_id,
        risk_id: r.id,
        action,
        owner: r.owner ?? "SAMPLE Owner",
        due_date: due,
        status,
        completed_date: completed,
        remarks: null,
      });
    });
  });
  return { risk_reviews, risk_actions };
}
