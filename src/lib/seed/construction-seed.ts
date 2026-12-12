/**
 * SAMPLE DATA for the construction management module (Phase 7): quantities and weekly installed
 * quantities derived from the sample progress, workfront checks, impacted activities of the
 * constraints and a few recovery actions. Fictitious data for demonstration and tests.
 */
import { currentPercentAt } from "@/lib/domain/activity-snapshot";
import { addDays, compareDates, diffDays } from "@/lib/domain/dates";
import { createRandom } from "@/lib/sample-data/random";
import type {
  ConstraintActivityRow,
  ConstraintRow,
  ConstructionQuantityRow,
  QuantityProgressRow,
  QuantityUom,
  RecoveryActionRow,
  WorkfrontCheckRow,
  WorkfrontCondition,
} from "@/lib/types/database";
import type { Activity, IsoDate, ProjectDataset } from "@/lib/types/project";

/** Quantity items per activity template: share of the budget manhours and norm (MH / unit). */
const QUANTITY_TEMPLATES: Record<string, Array<{ suffix: string; description: string; uom: QuantityUom; share: number; norm: number }>> = {
  "CIV-FDN": [{ suffix: "Q1", description: "Foundation concrete", uom: "M3", share: 1, norm: 8 }],
  "STR-ERC": [{ suffix: "Q1", description: "Structural steel erection", uom: "TON", share: 1, norm: 25 }],
  "MEC-SET": [{ suffix: "Q1", description: "Equipment setting", uom: "NOS", share: 1, norm: 60 }],
  "PIP-FAB": [{ suffix: "Q1", description: "Spool fabrication", uom: "DI", share: 1, norm: 2.5 }],
  "PIP-ERC": [
    { suffix: "Q1", description: "Pipe erection", uom: "INCH_DIA", share: 0.7, norm: 3 },
    { suffix: "Q2", description: "Field welds", uom: "WELD", share: 0.3, norm: 12 },
  ],
  "ELE-CBL": [{ suffix: "Q1", description: "Cable pulling", uom: "METER", share: 1, norm: 0.4 }],
  "INS-INS": [{ suffix: "Q1", description: "Instrument installation", uom: "NOS", share: 1, norm: 10 }],
};

const CONDITIONS: readonly WorkfrontCondition[] = ["IFC_DRAWING", "MATERIAL", "WORK_PERMIT", "SCAFFOLDING", "EQUIPMENT", "HSE_CLEARANCE", "ACCESS", "INTERFACE"];
const RESPONSIBLE: Record<WorkfrontCondition, string> = {
  IFC_DRAWING: "Engineering",
  MATERIAL: "Procurement / Warehouse",
  WORK_PERMIT: "HSE / Permit Office",
  SCAFFOLDING: "Scaffolding Contractor",
  EQUIPMENT: "Construction Equipment",
  HSE_CLEARANCE: "HSE",
  ACCESS: "Site Management",
  INTERFACE: "Interface Coordinator",
};
/** Probability that a condition is already ready for an activity that has not started. */
const READY_PROBABILITY: Record<WorkfrontCondition, number> = {
  IFC_DRAWING: 0.9,
  MATERIAL: 0.7,
  WORK_PERMIT: 0.5,
  SCAFFOLDING: 0.6,
  EQUIPMENT: 0.75,
  HSE_CLEARANCE: 0.6,
  ACCESS: 0.85,
  INTERFACE: 0.7,
};
const SCAFFOLD_NOT_NEEDED = new Set(["CIV-FDN", "PIP-FAB", "MEC-SET", "ELE-CBL"]);
const REMAINING_WORK_CONDITIONS: ReadonlySet<WorkfrontCondition> = new Set(["MATERIAL", "WORK_PERMIT", "SCAFFOLDING", "INTERFACE"]);

export interface ConstructionSeedInput {
  dataset: ProjectDataset;
  projectId: string;
  id: (...parts: Array<string | number>) => string;
  activityUuid: (activityCode: string) => string;
  /** Reporting period ends, oldest first, up to the data date. */
  periodEnds: readonly IsoDate[];
  constraints: readonly ConstraintRow[];
  seed: number;
}

export interface ConstructionSeed {
  construction_quantities: ConstructionQuantityRow[];
  quantity_progress: QuantityProgressRow[];
  workfront_checks: WorkfrontCheckRow[];
  constraint_activities: ConstraintActivityRow[];
  recovery_actions: RecoveryActionRow[];
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const templateOf = (a: Activity) => a.id.slice(a.areaCode.length + 1);

export function buildConstructionSeed(input: ConstructionSeedInput): ConstructionSeed {
  const { dataset, projectId, id, activityUuid } = input;
  const rnd = createRandom(input.seed);
  const dataDate = dataset.project.dataDate;
  const construction = dataset.activities.filter((a) => QUANTITY_TEMPLATES[templateOf(a)]);

  // Quantities and weekly installed quantities (follow the sample progress curve).
  const construction_quantities: ConstructionQuantityRow[] = [];
  const quantity_progress: QuantityProgressRow[] = [];
  for (const a of construction) {
    const productivityFactor = rnd.range(0.82, 1.12);
    for (const t of QUANTITY_TEMPLATES[templateOf(a)]!) {
      const planned = round((a.budgetManhours * t.share) / t.norm, 1);
      if (planned <= 0) continue;
      const qid = id("quantity", a.id, t.suffix);
      construction_quantities.push({
        id: qid,
        project_id: projectId,
        activity_id: activityUuid(a.id),
        code: `${a.id}-${t.suffix}`,
        description: `${t.description} – ${a.areaCode}`,
        uom: t.uom,
        planned_quantity: planned,
        norm_manhours_per_unit: t.norm,
      });
      let previous = 0;
      for (const end of input.periodEnds) {
        const pct = currentPercentAt(a, end);
        const cumulative = pct >= 100 ? planned : round((planned * pct) / 100, 1);
        const qty = round(cumulative - previous, 1);
        if (qty <= 0) continue;
        previous = cumulative;
        quantity_progress.push({
          id: id("quantity-progress", qid, end),
          project_id: projectId,
          quantity_id: qid,
          report_date: end,
          quantity: qty,
          manhours: round((qty * t.norm) / productivityFactor, 1),
          remarks: null,
        });
      }
    }
  }

  // Workfront checks of unfinished construction activities.
  const workfront_checks: WorkfrontCheckRow[] = [];
  for (const a of construction) {
    if (compareDates(a.currentFinish, dataDate) <= 0) continue;
    const started = compareDates(a.currentStart, dataDate) <= 0;
    const weeksToStart = Math.max(0, Math.round(diffDays(dataDate, a.currentStart) / 7));
    for (const condition of CONDITIONS) {
      let status: WorkfrontCheckRow["status"];
      if (condition === "SCAFFOLDING" && SCAFFOLD_NOT_NEEDED.has(templateOf(a))) status = "NOT_APPLICABLE";
      // Started activities: the remaining work can still be blocked (material for the rest, permit renewal…).
      else if (started) status = REMAINING_WORK_CONDITIONS.has(condition) && rnd.next() < 0.18 ? "NOT_READY" : "READY";
      else status = rnd.next() < READY_PROBABILITY[condition] - Math.min(0.3, weeksToStart * 0.02) ? "READY" : "NOT_READY";
      workfront_checks.push({
        id: id("workfront", a.id, condition),
        project_id: projectId,
        activity_id: activityUuid(a.id),
        condition,
        status,
        required_date: a.currentStart,
        ready_date: status === "READY" ? (started ? addDays(a.currentStart, -rnd.int(3, 20)) : addDays(dataDate, -rnd.int(0, 30))) : null,
        responsible: RESPONSIBLE[condition],
        remarks: status === "NOT_READY" ? "SAMPLE – pending" : null,
      });
    }
  }

  // Impacted activities: the constraint's activity plus the same template in the next area.
  const constraint_activities: ConstraintActivityRow[] = [];
  const areas = dataset.project.areas.map((x) => x.code);
  for (const c of input.constraints) {
    if (!c.activity_id) continue;
    const primary = dataset.activities.find((a) => activityUuid(a.id) === c.activity_id);
    const links = new Set([c.activity_id]);
    if (primary) {
      const nextArea = areas[(areas.indexOf(primary.areaCode) + 1) % areas.length];
      const other = dataset.activities.find((a) => a.areaCode === nextArea && templateOf(a) === templateOf(primary));
      if (other && rnd.next() < 0.5) links.add(activityUuid(other.id));
    }
    for (const activityId of links) {
      constraint_activities.push({ id: id("constraint-activity", c.id, activityId), project_id: projectId, constraint_id: c.id, activity_id: activityId });
    }
  }

  // Recovery actions for the most delayed unfinished construction activities.
  const delayed = construction
    .filter((a) => compareDates(a.currentFinish, dataDate) > 0 && compareDates(a.currentFinish, a.plannedFinish) > 0)
    .sort((x, y) => diffDays(y.plannedFinish, y.currentFinish) - diffDays(x.plannedFinish, x.currentFinish))
    .slice(0, 4);
  const STATUSES: RecoveryActionRow["status"][] = ["IN_PROGRESS", "APPROVED", "PROPOSED", "COMPLETED"];
  const ACTIONS = [
    { action: "Add a second shift and extend working hours to 10 h/day", equipment: "Additional lighting towers", manpower: 12 },
    { action: "Mobilise additional crew and a second crane", equipment: "1 × 50 t mobile crane", manpower: 8 },
    { action: "Re-sequence work fronts to start the next area in parallel", equipment: null, manpower: 6 },
    { action: "Prefabricate at the yard to reduce field work", equipment: "Flatbed trailer", manpower: 4 },
  ];
  const recovery_actions: RecoveryActionRow[] = delayed.map((a, i) => {
    const status = STATUSES[i % STATUSES.length]!;
    const slip = diffDays(a.plannedFinish, a.currentFinish);
    const t = QUANTITY_TEMPLATES[templateOf(a)]![0]!;
    const plannedQty = (a.budgetManhours * t.share) / t.norm;
    const plannedDays = Math.max(1, diffDays(a.plannedStart, a.plannedFinish));
    return {
      id: id("recovery", i + 1),
      project_id: projectId,
      code: `RCV-${String(i + 1).padStart(3, "0")}`,
      activity_id: activityUuid(a.id),
      wbs_id: null,
      action: ACTIONS[i % ACTIONS.length]!.action,
      original_finish: a.currentFinish,
      revised_finish: addDays(a.currentFinish, -Math.max(1, Math.round(slip * 0.6))),
      required_manpower: ACTIONS[i % ACTIONS.length]!.manpower,
      required_equipment: ACTIONS[i % ACTIONS.length]!.equipment,
      target_productivity: round((plannedQty / plannedDays) * 1.2, 2),
      productivity_uom: t.uom,
      responsible: "Construction Manager",
      status,
      due_date: addDays(dataDate, 14 + i * 7),
      approved_by: null,
      approved_by_name: status === "PROPOSED" ? null : "Project Manager (sample)",
      approved_at: status === "PROPOSED" ? null : `${addDays(dataDate, -10 - i)}T09:00:00Z`,
      remarks: "SAMPLE DATA",
    };
  });

  return { construction_quantities, quantity_progress, workfront_checks, constraint_activities, recovery_actions };
}
