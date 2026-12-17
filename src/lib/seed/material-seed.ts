/**
 * SAMPLE DATA for material readiness (Phase 12): MTO items of the construction activities and
 * their receipts / issues. Fictitious data for demonstration and tests. Every generated movement
 * respects the rules of the application (dated on or before the data date, issues never above
 * receipts, receipts ≤ 150 % of the required quantity) — checked by the seed test.
 */
import { currentPercentAt } from "@/lib/domain/activity-snapshot";
import { addDays, compareDates, diffDays } from "@/lib/domain/dates";
import { createRandom } from "@/lib/sample-data/random";
import type { MaterialCategory, MaterialItemRow, MaterialTransactionRow, MaterialUom } from "@/lib/types/database";
import type { Activity, IsoDate, ProjectDataset } from "@/lib/types/project";

/** MTO lines per activity template: quantity per budget manhour. */
const MTO_TEMPLATES: Record<string, Array<{ suffix: string; description: string; category: MaterialCategory; uom: MaterialUom; perManhour: number; supplier: string }>> = {
  "CIV-FDN": [
    { suffix: "M1", description: "Reinforcement bar", category: "STEEL", uom: "TON", perManhour: 0.004, supplier: "SAMPLE Steel Co." },
    { suffix: "M2", description: "Ready-mix concrete", category: "CIVIL", uom: "M3", perManhour: 0.12, supplier: "SAMPLE Concrete" },
  ],
  "STR-ERC": [
    { suffix: "M1", description: "Structural steel members", category: "STEEL", uom: "TON", perManhour: 0.04, supplier: "SAMPLE Fabricator" },
    { suffix: "M2", description: "High-strength bolt sets", category: "FLANGE_BOLTING", uom: "SET", perManhour: 0.6, supplier: "SAMPLE Fasteners" },
  ],
  "MEC-SET": [{ suffix: "M1", description: "Rotating / static equipment", category: "EQUIPMENT", uom: "NOS", perManhour: 0.004, supplier: "SAMPLE Equipment Vendor" }],
  "PIP-FAB": [
    { suffix: "M1", description: "Carbon steel pipe", category: "PIPE", uom: "METER", perManhour: 0.5, supplier: "SAMPLE Pipe Mill" },
    { suffix: "M2", description: "Butt-weld fittings", category: "FITTING", uom: "NOS", perManhour: 0.15, supplier: "SAMPLE Fittings" },
  ],
  "PIP-ERC": [
    { suffix: "M1", description: "Gate / globe valves", category: "VALVE", uom: "NOS", perManhour: 0.005, supplier: "SAMPLE Valves" },
    { suffix: "M2", description: "Gaskets and stud bolts", category: "FLANGE_BOLTING", uom: "SET", perManhour: 0.025, supplier: "SAMPLE Fasteners" },
  ],
  "ELE-CBL": [{ suffix: "M1", description: "Power and control cable", category: "CABLE", uom: "METER", perManhour: 0.8, supplier: "SAMPLE Cables" }],
  "INS-INS": [{ suffix: "M1", description: "Field instruments", category: "INSTRUMENT", uom: "NOS", perManhour: 0.008, supplier: "SAMPLE Instruments" }],
};

export interface MaterialSeedInput {
  dataset: ProjectDataset;
  projectId: string;
  id: (...parts: Array<string | number>) => string;
  activityUuid: (activityCode: string) => string;
  seed: number;
}

export interface MaterialSeed {
  material_items: MaterialItemRow[];
  material_transactions: MaterialTransactionRow[];
}

const templateOf = (a: Activity) => a.id.slice(a.areaCode.length + 1);
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const later = (a: IsoDate, b: IsoDate) => (compareDates(a, b) >= 0 ? a : b);
const earlier = (a: IsoDate, b: IsoDate) => (compareDates(a, b) <= 0 ? a : b);

export function buildMaterialSeed(input: MaterialSeedInput): MaterialSeed {
  const { dataset, projectId, id, activityUuid } = input;
  const rnd = createRandom(input.seed);
  const dataDate = dataset.project.dataDate;
  const material_items: MaterialItemRow[] = [];
  const material_transactions: MaterialTransactionRow[] = [];
  const move = (itemId: string, n: number, kind: MaterialTransactionRow["kind"], date: IsoDate, quantity: number, reference: string, reversesId: string | null = null, remarks: string | null = null) => {
    const row: MaterialTransactionRow = {
      id: id("material-move", itemId, n),
      project_id: projectId,
      material_id: itemId,
      kind,
      transaction_date: date,
      quantity,
      reference,
      remarks,
      reverses_id: reversesId,
      entered_by: null,
    };
    material_transactions.push(row);
    return row;
  };

  // Construction activities that finish after (data date − 60 days): recent and upcoming work.
  const activities = dataset.activities.filter((a) => MTO_TEMPLATES[templateOf(a)] && compareDates(a.currentFinish, addDays(dataDate, -60)) >= 0);
  let poNo = 0;
  let reversalDone = false;
  for (const a of activities) {
    const started = compareDates(a.currentStart, dataDate) <= 0;
    for (const t of MTO_TEMPLATES[templateOf(a)]!) {
      const decimals = t.uom === "TON" || t.uom === "M3" ? 1 : 0;
      const required = Math.max(t.uom === "NOS" || t.uom === "SET" ? 1 : 0.5, round(a.budgetManhours * t.perManhour * rnd.range(0.8, 1.2), decimals));
      const itemId = id("material", a.id, t.suffix);
      // Most items are needed at the activity start; a few one week earlier. Activities in progress
      // with enough remaining duration need part of their MTO later (material for the remaining
      // work): those items have an entered need date after the data date.
      const remainingDays = diffDays(dataDate, a.currentFinish);
      const laterNeed = started && remainingDays > 21 && rnd.next() < 0.6;
      const enteredNeed = laterNeed ? addDays(dataDate, rnd.int(7, Math.min(45, remainingDays - 7))) : rnd.next() < 0.15 ? addDays(a.currentStart, -7) : null;
      const need = enteredNeed ?? a.currentStart;
      const futureNeed = compareDates(need, dataDate) > 0;
      const poDate = addDays(later(need, a.currentStart), -rnd.int(90, 150));
      // Scenario: ready, partial, on order, ETA late, no ETA (future need) / full or short (needed now).
      const r = rnd.next();
      const scenario = !futureNeed ? (rnd.next() < 0.12 ? "SHORT" : "FULL") : r < 0.3 ? "FULL" : r < 0.6 ? "PARTIAL" : r < 0.78 ? "ON_ORDER" : r < 0.93 ? "ETA_LATE" : "NO_ETA";
      const firstReceipt = later(addDays(poDate, 30), addDays(need, -90));
      const lastReceipt = earlier(dataDate, addDays(need, -3));
      const canReceive = compareDates(firstReceipt, lastReceipt) <= 0;
      const share = scenario === "FULL" ? 1 : scenario === "SHORT" ? rnd.range(0.6, 0.9) : scenario === "PARTIAL" ? rnd.range(0.3, 0.7) : 0;
      const toReceive = canReceive ? round(required * share, decimals) : 0;
      let eta: IsoDate | null;
      if (toReceive >= required) eta = null;
      else if (scenario === "ETA_LATE") eta = addDays(need, rnd.int(5, 25));
      else if (scenario === "NO_ETA") eta = null;
      else if (scenario === "SHORT") eta = addDays(dataDate, rnd.int(3, 21));
      else eta = later(addDays(dataDate, 1), addDays(need, -rnd.int(3, 20)));
      material_items.push({
        id: itemId,
        project_id: projectId,
        activity_id: activityUuid(a.id),
        code: `MTO-${a.id}-${t.suffix}`,
        description: `${t.description} – ${a.areaCode} (SAMPLE)`,
        category: t.category,
        uom: t.uom,
        required_quantity: required,
        need_date: enteredNeed,
        supplier: t.supplier,
        po_number: `PO-SMP-${String(++poNo).padStart(4, "0")}`,
        po_date: poDate,
        eta,
        remarks: scenario === "ETA_LATE" ? "SAMPLE – vendor reports late shipment" : scenario === "NO_ETA" ? "SAMPLE – awaiting vendor confirmation" : null,
      });
      if (toReceive <= 0) continue;
      // 1–3 receipts between the first and last possible receipt date.
      const parts = Math.min(3, Math.max(1, rnd.int(1, 3)));
      const span = Math.max(0, diffDays(firstReceipt, lastReceipt));
      let n = 0;
      let received = 0;
      const receiptDates: IsoDate[] = [];
      for (let p = 0; p < parts; p++) {
        const qty = p === parts - 1 ? round(toReceive - received, decimals) : round(toReceive / parts, decimals);
        if (qty <= 0) continue;
        const date = addDays(firstReceipt, Math.round((span * (p + 1)) / parts));
        receiptDates.push(date);
        move(itemId, ++n, "RECEIPT", date, qty, `MRR-${a.id}-${p + 1}`);
        received = round(received + qty, decimals);
      }
      // Example of a corrected mistake: a duplicated receipt reversed the next day.
      if (!reversalDone && parts >= 2 && compareDates(addDays(receiptDates[0]!, 1), dataDate) <= 0 && required >= 2) {
        const wrong = move(itemId, ++n, "RECEIPT", receiptDates[0]!, round(Math.min(required * 0.4, required - 1), decimals) || 1, `MRR-${a.id}-DUP`);
        move(itemId, ++n, "RECEIPT", addDays(receiptDates[0]!, 1), wrong.quantity, `MRR-${a.id}-DUP`, wrong.id, "SAMPLE – duplicate MRR entered twice");
        reversalDone = true;
      }
      // Issues to construction once the activity has started (never more than received).
      if (started) {
        const pct = currentPercentAt(a, dataDate);
        const issued = round(Math.min(received, required * Math.min(1, pct / 100 + 0.1)), decimals);
        const issueDate = later(a.currentStart, receiptDates.at(-1)!);
        if (issued > 0 && compareDates(issueDate, dataDate) <= 0) move(itemId, ++n, "ISSUE", issueDate, issued, `MIV-${a.id}`);
      }
    }
  }
  return { material_items, material_transactions };
}
