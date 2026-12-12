/** Excel report of the schedule analysis (website CPM next to the imported P6 values). */
import type ExcelJS from "exceljs";
import { LOGIC_RULES } from "@/lib/domain/cpm/logic-validation";
import { RECONCILED_FIELDS } from "@/lib/domain/cpm/schedule-review";
import type { ScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { addDataSheet, addInfoSheet, newWorkbook } from "./excel-writer";

export function buildScheduleAnalysisWorkbook(a: ScheduleAnalysis, exportedBy: string): ExcelJS.Workbook {
  const wb = newWorkbook();
  const s = a.settings;
  addInfoSheet(wb, "Schedule analysis – critical path", [
    ["Project", `${a.project.code} – ${a.project.name}`],
    ["Data Date", a.dataDate ?? "—"],
    ["CPM", a.cpmMessage ?? `Calculated · project early finish ${a.projectEarlyFinish ?? "—"} · backward pass from ${a.projectLateFinish ?? "—"}`],
    ["P6 comparison", a.equivalence.statement],
    ["Not reproduced like P6", a.equivalence.unsupported.join("; ") || "—"],
    ["Settings", `${s.progressMode}, lag calendar ${s.lagCalendar}, total float ${s.totalFloatMode}, critical = ${s.criticalDefinition === "TOTAL_FLOAT" ? `TF ≤ ${s.criticalThresholdDays} d` : "longest path"}, near critical TF ≤ ${s.nearCriticalThresholdDays} d, open ends critical ${s.openEndedCritical ? "yes" : "no"}, must finish by ${s.mustFinishBy ?? "—"}`],
    ["Exported by", exportedBy],
    ["Exported at (UTC)", new Date().toISOString().replace("T", " ").slice(0, 19)],
  ]);
  addDataSheet(wb, "Activities CPM", [
    { header: "Activity ID", type: "text", width: 16, value: (r) => r.activityId },
    { header: "Activity Name", type: "text", width: 36, value: (r) => r.name },
    { header: "Status", type: "text", value: (r) => r.status },
    { header: "Calendar", type: "text", value: (r) => r.calendarCode },
    { header: "Orig. Dur.", type: "number", value: (r) => r.originalDuration },
    { header: "Rem. Dur.", type: "number", value: (r) => r.remainingDuration },
    { header: "BL Start", type: "date", value: (r) => r.baselineStart },
    { header: "BL Finish", type: "date", value: (r) => r.baselineFinish },
    { header: "Actual Start", type: "date", value: (r) => r.actualStart },
    { header: "Actual Finish", type: "date", value: (r) => r.actualFinish },
    { header: "P6 Early Start", type: "date", value: (r) => r.p6.earlyStart },
    { header: "P6 Early Finish", type: "date", value: (r) => r.p6.earlyFinish },
    { header: "P6 Late Start", type: "date", value: (r) => r.p6.lateStart },
    { header: "P6 Late Finish", type: "date", value: (r) => r.p6.lateFinish },
    { header: "P6 Total Float", type: "number", value: (r) => r.p6.totalFloat },
    { header: "P6 Free Float", type: "number", value: (r) => r.p6.freeFloat },
    { header: "P6 Critical", type: "boolean", value: (r) => r.p6.critical },
    { header: "Web Early Start", type: "date", value: (r) => r.website?.remainingStart ?? r.website?.earlyStart },
    { header: "Web Early Finish", type: "date", value: (r) => r.website?.earlyFinish },
    { header: "Web Late Start", type: "date", value: (r) => r.website?.lateStart },
    { header: "Web Late Finish", type: "date", value: (r) => r.website?.lateFinish },
    { header: "Web Total Float", type: "number", value: (r) => r.website?.totalFloat },
    { header: "Web Free Float", type: "number", value: (r) => r.website?.freeFloat },
    { header: "Web Critical", type: "boolean", value: (r) => (r.website ? r.website.critical : null) },
    { header: "Near Critical", type: "boolean", value: (r) => (r.website ? r.website.nearCritical : null) },
    { header: "Longest Path", type: "boolean", value: (r) => (r.website ? r.website.onLongestPath : null) },
    { header: "Driving Predecessors", type: "text", width: 24, value: (r) => r.website?.drivers.join(", ") },
    { header: "Delay vs BL (wd)", type: "number", value: (r) => r.delayDays },
  ], a.rows);
  addDataSheet(wb, "Logic Findings", [
    { header: "Rule", type: "text", width: 26, value: (f) => LOGIC_RULES[f.rule].label },
    { header: "Severity", type: "text", value: (f) => f.severity },
    { header: "Activity", type: "text", value: (f) => f.activityId },
    { header: "Related", type: "text", value: (f) => f.relatedId },
    { header: "Message", type: "text", width: 70, value: (f) => f.message },
    { header: "Approved exception", type: "text", width: 40, value: (f) => (f.exception ? `${f.exception.reason} (${f.exception.approvedByName ?? ""} ${f.exception.approvedAt.slice(0, 10)})` : "") },
  ], a.logic.findings);
  if (a.reconciliation) {
    addDataSheet(wb, "P6 Reconciliation", [
      { header: "Activity", type: "text", value: (d) => d.activityId },
      { header: "Field", type: "text", value: (d) => RECONCILED_FIELDS.find((f) => f.key === d.field)!.label },
      { header: "P6", type: "text", value: (d) => (d.p6 === null ? null : String(d.p6)) },
      { header: "Website", type: "text", value: (d) => (d.website === null ? null : String(d.website)) },
    ], a.reconciliation.differences);
  }
  if (a.delays) {
    addDataSheet(wb, "Delayed Activities", [
      { header: "Activity", type: "text", value: (d) => d.activityId },
      { header: "Name", type: "text", width: 36, value: (d) => d.name },
      { header: "BL Finish", type: "date", value: (d) => d.baselineFinish },
      { header: "Forecast Finish", type: "date", value: (d) => d.forecastFinish },
      { header: "Delay (wd)", type: "number", value: (d) => d.delayDays },
      { header: "Total Float", type: "number", value: (d) => d.totalFloat },
      { header: "Driving path", type: "text", width: 50, value: (d) => d.drivingPath.join(" → ") },
    ], a.delays.delayed);
  }
  addDataSheet(wb, "Baseline vs Current", [
    { header: "Activity", type: "text", value: (v) => v.activityId },
    { header: "Name", type: "text", width: 36, value: (v) => v.name },
    { header: "BL Start", type: "date", value: (v) => v.baselineStart },
    { header: "Current Start", type: "date", value: (v) => v.currentStart },
    { header: "Start Var. (wd)", type: "number", value: (v) => v.startVariance },
    { header: "BL Finish", type: "date", value: (v) => v.baselineFinish },
    { header: "Current Finish", type: "date", value: (v) => v.currentFinish },
    { header: "Finish Var. (wd)", type: "number", value: (v) => v.finishVariance },
    { header: "BL Duration", type: "number", value: (v) => v.baselineDuration },
    { header: "Current Duration", type: "number", value: (v) => v.currentDuration },
    { header: "BL Total Float", type: "number", value: (v) => v.baselineTotalFloat },
    { header: "Current Total Float (P6)", type: "number", value: (v) => v.currentTotalFloat },
    { header: "Float Variation", type: "number", value: (v) => v.floatVariation },
  ], a.variance);
  return wb;
}
