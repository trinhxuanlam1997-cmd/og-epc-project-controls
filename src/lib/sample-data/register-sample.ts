/**
 * SAMPLE DATA rows of the "Site & register data" sample workbook
 * (public/templates/OG_EPC_Site_Register_Sample_Data.xlsx). They use the codes of the SAMPLE project
 * SMP-GPP (quantity items, activities, disciplines, areas, contractors, risks) so the file imports
 * into the SAMPLE project as it is. Deterministic; NOT real project data.
 */
import { addDays } from "@/lib/domain/dates";
import { buildSeedPlan, type SeedStep } from "@/lib/seed/build-seed";
import type { RegisterSheetType } from "@/lib/importers/register/register-sheets";
import type { DatabaseTables } from "@/lib/types/database";

export type SampleCell = string | number | null;
/** Sheet type → rows (field key → value; dates as YYYY-MM-DD). */
export type RegisterSampleRows = Record<RegisterSheetType, Array<Record<string, SampleCell>>>;

const PROJECT = "SMP-GPP";

function rowsOf<T extends keyof DatabaseTables>(steps: readonly SeedStep[], table: T): DatabaseTables[T][] {
  return steps.flatMap((s) => (s.kind === "insert" && s.table === table ? (s.rows as DatabaseTables[T][]) : []));
}

export function buildRegisterSampleRows(): { projectCode: string; dataDate: string; rows: RegisterSampleRows } {
  const steps = buildSeedPlan().steps;
  const project = rowsOf(steps, "projects").find((p) => p.code === PROJECT)!;
  const pid = project.id;
  const dd = project.current_data_date!;
  const day = addDays(dd, -2); // the DRAFT day of the SAMPLE site records
  const of = <T extends keyof DatabaseTables>(t: T) => rowsOf(steps, t).filter((r) => (r as { project_id?: string }).project_id === pid);

  const activities = of("activities");
  const actCode = new Map(activities.map((a) => [a.id, a.activity_id]));
  const disciplines = of("disciplines");
  const discCode = new Map(disciplines.map((d) => [d.id, d.code]));
  const areaCode = new Map(of("areas").map((a) => [a.id, a.code]));
  const subCode = new Map(of("subcontractors").map((s) => [s.id, s.code]));

  // Quantities: three items with progress on the DRAFT day (the file replaces them: WARNING).
  // (SAMPLE quantities and manpower are recorded weekly: the latest recorded date is used.)
  const allProgress = of("quantity_progress");
  const qDay = allProgress.map((p) => p.report_date).filter((d) => d <= dd).sort().at(-1)!;
  const progress = allProgress.filter((p) => p.report_date === qDay);
  const quantities = new Map(of("construction_quantities").map((q) => [q.id, q]));
  const quantityRows = progress.slice(0, 3).map((p) => ({
    quantityCode: quantities.get(p.quantity_id)!.code,
    reportDate: qDay,
    quantity: Math.round(Number(p.quantity) * 1.1 * 100) / 100,
    manhours: p.manhours === null ? null : Math.round(Number(p.manhours) * 1.05),
    remarks: "SAMPLE DATA – corrected site report",
  }));

  // Manpower: two lines of that day (update existing records).
  const manpower = of("manpower_updates").filter((m) => m.category === "DIRECT" && m.discipline_id && m.report_date <= dd);
  const mDay = manpower.map((m) => m.report_date).sort().at(-1)!;
  const manpowerRows = manpower
    .filter((m) => m.report_date === mDay)
    .slice(0, 2)
    .map((m) => ({
      reportDate: mDay,
      discipline: discCode.get(m.discipline_id!)!,
      area: m.area_id ? areaCode.get(m.area_id)! : null,
      contractor: m.subcontractor_id ? subCode.get(m.subcontractor_id)! : null,
      planned: m.planned_headcount,
      actual: (m.actual_headcount ?? m.planned_headcount) + 2,
      required: m.required_headcount ?? null,
      overtimeHours: 12,
      remarks: "SAMPLE DATA",
    }));

  const contractor = of("subcontractors")[0]!.code;
  const constructionActivity = activities.find((a) => a.activity_status === "IN_PROGRESS" && /-(PIP|ELE|INS|MEC)-/.test(a.activity_id)) ?? activities[0]!;
  const risk = of("risks").find((r) => r.status === "OPEN")!;

  return {
    projectCode: PROJECT,
    dataDate: dd,
    rows: {
      QUANTITY_PROGRESS: quantityRows,
      MANPOWER: manpowerRows,
      SITE_RECORDS: [
        {
          reportDate: day,
          weather: "Fine",
          manhoursWorked: 9800,
          lti: 0,
          recordable: 0,
          firstAid: 1,
          nearMiss: 1,
          observations: 14,
          toolboxTalks: 12,
          permits: 22,
          hseRemarks: "SAMPLE DATA – first aid case (eye irritation), closed out",
          siteRemarks: "SAMPLE DATA",
        },
      ],
      EQUIPMENT: [
        { reportDate: day, equipmentType: "Crawler crane 100 t", description: "SAMPLE DATA", contractor, planned: 2, onSite: 2, working: 2, breakdown: 0, hours: 18, remarks: null },
        { reportDate: day, equipmentType: "Welding machine", description: "SAMPLE DATA", contractor, planned: 12, onSite: 11, working: 10, breakdown: 1, hours: 85, remarks: "1 unit awaiting spare parts" },
      ],
      MATERIAL_ITEMS: [
        {
          code: "MTO-IMP-001",
          description: "Gate valves 6\" #300 (SAMPLE)",
          activityId: actCode.get(constructionActivity.id)!,
          category: "VALVE",
          uom: "NOS",
          requiredQuantity: 24,
          needDate: addDays(dd, 21),
          supplier: "SAMPLE Valve Supplier",
          poNumber: "PO-SMP-IMP-01",
          poDate: addDays(dd, -90),
          eta: addDays(dd, 10),
          remarks: "SAMPLE DATA",
        },
        {
          code: "MTO-IMP-002",
          description: "Stud bolts & gaskets set (SAMPLE)",
          activityId: actCode.get(constructionActivity.id)!,
          category: "Flanges & Bolting",
          uom: "SET",
          requiredQuantity: 60,
          needDate: addDays(dd, 7),
          supplier: "SAMPLE Bolting Supplier",
          poNumber: "PO-SMP-IMP-02",
          poDate: addDays(dd, -60),
          eta: addDays(dd, -5),
          remarks: "SAMPLE DATA",
        },
      ],
      MATERIAL_MOVEMENTS: [
        { materialCode: "MTO-IMP-001", kind: "RECEIPT", date: addDays(dd, -12), quantity: 10, reference: "MRR-SMP-901", remarks: "SAMPLE DATA" },
        { materialCode: "MTO-IMP-002", kind: "RECEIPT", date: addDays(dd, -6), quantity: 60, reference: "MRR-SMP-902", remarks: "SAMPLE DATA" },
        { materialCode: "MTO-IMP-002", kind: "ISSUE", date: addDays(dd, -3), quantity: 20, reference: "MIV-SMP-903", remarks: "SAMPLE DATA" },
      ],
      RISKS: [
        {
          code: risk.code,
          title: risk.title,
          category: risk.category,
          cause: null,
          effect: null,
          probability: Math.max(1, risk.probability - 1),
          impact: risk.impact,
          status: "MITIGATING",
          response: risk.response_strategy,
          mitigationPlan: "SAMPLE DATA – mitigation updated at the monthly risk review",
          owner: risk.owner,
          activityId: risk.activity_id ? actCode.get(risk.activity_id)! : null,
          discipline: risk.discipline_id ? discCode.get(risk.discipline_id)! : null,
          area: null,
          identifiedDate: risk.identified_date,
          targetDate: risk.target_date,
          closedDate: null,
          scheduleImpactDays: risk.schedule_impact_days,
          costImpact: risk.cost_impact,
          reviewDate: dd,
        },
        {
          code: "RSK-101",
          title: "Late arrival of gate valves for tie-ins (SAMPLE)",
          category: "Procurement",
          cause: "Vendor test failure",
          effect: "Tie-in window missed",
          probability: 3,
          impact: 4,
          status: "Open",
          response: "Mitigate",
          mitigationPlan: "Expedite re-test; use stock valves for first tie-ins",
          owner: "Procurement Lead",
          activityId: actCode.get(constructionActivity.id)!,
          discipline: discCode.get(constructionActivity.discipline_id ?? "") ?? null,
          area: null,
          identifiedDate: addDays(dd, -10),
          targetDate: addDays(dd, 30),
          closedDate: null,
          scheduleImpactDays: 12,
          costImpact: 45000,
          reviewDate: null,
        },
      ],
    },
  };
}
