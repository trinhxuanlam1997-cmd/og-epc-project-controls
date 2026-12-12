/** Excel export of the dashboard (same scope as the screen: project, data date and filters). */
import type ExcelJS from "exceljs";
import type { GroupProgress } from "@/lib/domain/progress-engine/rollup";
import { AREA_LEVELS, type DashboardData } from "@/lib/services/dashboard/dashboard-service";
import { addDataSheet, addInfoSheet, newWorkbook, type SheetColumn } from "./excel-writer";

const r2 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 100) / 100);

const groupColumns = (first: string): Array<SheetColumn<GroupProgress>> => [
  { header: first, type: "text", width: 36, value: (g) => g.label },
  { header: "Weight (% of project)", type: "number", value: (g) => r2(g.weight * 100) },
  { header: "Activities", type: "integer", value: (g) => g.activityCount },
  { header: "Planned %", type: "percent", value: (g) => r2(g.plannedPct) },
  { header: "Actual %", type: "percent", value: (g) => r2(g.actualPct) },
  { header: "SV (pts)", type: "number", value: (g) => r2(g.scheduleVariance) },
  { header: "PPI", type: "number", value: (g) => (g.ppi === null ? null : Math.round(g.ppi * 1000) / 1000) },
];

export function buildDashboardWorkbook(d: DashboardData, labels: { discipline: string; area: string; contractor: string }, exportedBy: string): ExcelJS.Workbook {
  const wb = newWorkbook();
  const k = d.kpis;
  addInfoSheet(wb, "Project progress dashboard", [
    ["Project", `${d.project.code} – ${d.project.name}${d.project.isSample ? " (SAMPLE DATA)" : ""}`],
    ["Data Date", d.dataDate ?? "—"],
    ["Discipline filter", labels.discipline],
    ["Area filter", labels.area],
    ["Contractor filter", labels.contractor],
    ["Period", d.granularity === "WEEK" ? "Weekly" : "Monthly"],
    ["Weighting", d.weighting ? `v${d.weighting.version} – ${d.weighting.name}` : "No approved weighting configuration"],
    ["Progress", d.progressMessage ?? "Calculated"],
    ["Exported by", exportedBy],
    ["Exported at (UTC)", new Date().toISOString().replace("T", " ").slice(0, 19)],
  ]);
  const kpis: Array<{ kpi: string; value: string | number | null; unit: string; note: string }> = [
    { kpi: "Planned Progress", value: r2(k.plannedPct), unit: "%", note: "Baseline, weighted" },
    { kpi: "Actual Progress", value: r2(k.actualPct), unit: "%", note: "Weighted" },
    { kpi: "Forecast Progress", value: r2(k.forecast?.pct), unit: "%", note: k.forecast ? `Forecast at ${k.forecast.date}` : "" },
    { kpi: "Schedule Variance", value: r2(k.scheduleVariance), unit: "pts", note: "Actual − Planned" },
    { kpi: "PPI", value: k.ppi === null ? null : Math.round(k.ppi * 1000) / 1000, unit: "", note: k.ppiStatus },
    { kpi: "Total Activities", value: k.totalActivities, unit: "", note: "" },
    { kpi: "Completed Activities", value: k.completedActivities, unit: "", note: "" },
    { kpi: "Delayed Activities", value: k.delayedActivities, unit: "", note: "Forecast finish after baseline finish" },
    { kpi: "Critical Activities", value: k.criticalActivities, unit: "", note: `Total float ≤ ${d.criticalThresholdDays} d or P6 critical flag` },
    { kpi: "Total Manpower", value: k.manpower?.actual ?? null, unit: "persons", note: k.manpower ? `Actual at ${k.manpower.date}` : "No manpower recorded" },
    { kpi: "Open Constraints", value: k.openConstraints, unit: "", note: "Open at the data date" },
  ];
  addDataSheet(wb, "KPIs", [
    { header: "KPI", type: "text", width: 24, value: (r) => r.kpi },
    { header: "Value", type: "number", value: (r) => r.value },
    { header: "Unit", type: "text", width: 10, value: (r) => r.unit },
    { header: "Note", type: "text", width: 50, value: (r) => r.note },
  ], kpis);
  addDataSheet(wb, "S-Curve", [
    { header: "Date", type: "date", value: (p) => p.date },
    { header: "Baseline %", type: "percent", value: (p) => r2(p.baseline) },
    { header: "Current Planned %", type: "percent", value: (p) => r2(p.currentPlanned) },
    { header: "Actual %", type: "percent", value: (p) => r2(p.actual) },
    { header: "Forecast %", type: "percent", value: (p) => r2(p.forecast) },
  ], d.sCurve);
  addDataSheet(wb, "Discipline Progress", groupColumns("Discipline"), d.disciplines);
  const areaRows = AREA_LEVELS.flatMap(({ level, label }) => d.areas[level].map((g) => ({ ...g, level: label })));
  addDataSheet(wb, "Area Progress", [{ header: "Level", type: "text", width: 12, value: (g) => g.level }, ...(groupColumns("Area / System") as Array<SheetColumn<(typeof areaRows)[number]>>)], areaRows);
  addDataSheet(wb, "Manpower", [
    { header: d.granularity === "WEEK" ? "Week (report date)" : "Month end", type: "date", value: (p) => p.date },
    { header: d.granularity === "WEEK" ? "Planned (persons)" : "Planned (avg persons)", type: "number", value: (p) => p.planned },
    { header: "Actual", type: "number", value: (p) => p.actual },
    { header: "Forecast", type: "number", value: (p) => p.forecast },
  ], d.manpower.points);
  addDataSheet(wb, "Milestones", [
    { header: "Milestone ID", type: "text", value: (m) => m.code },
    { header: "Milestone", type: "text", width: 40, value: (m) => m.name },
    { header: "Baseline Date", type: "date", value: (m) => m.baselineDate },
    { header: "Current Date", type: "date", value: (m) => m.currentDate },
    { header: "Forecast Date", type: "date", value: (m) => m.forecastDate },
    { header: "Actual Date", type: "date", value: (m) => m.actualDate },
    { header: "Variance (d)", type: "integer", value: (m) => m.varianceDays },
    { header: "Status", type: "text", width: 18, value: (m) => m.statusLabel },
  ], d.milestones);
  return wb;
}
