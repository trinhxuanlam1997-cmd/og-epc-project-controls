/** Excel export of a daily / weekly / monthly report (cover with logos and signatures + one sheet per section). */
import type ExcelJS from "exceljs";
import { isAvailable, type ReportModel, type Unavailable } from "@/lib/services/reporting/report-model";
import type { ReportIssueInfo } from "@/lib/services/reporting/report-params";
import { addDataSheet, newWorkbook, type SheetColumn } from "./excel-writer";

const NAVY = "FF0B2A5B";
const GREY = "FF5B6576";

function addLogo(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, image: { bytes: Uint8Array | null; dataUrl: string | null }, col: number) {
  let id: number | null = null;
  if (image.bytes) id = wb.addImage({ buffer: image.bytes as unknown as ExcelJS.Buffer, extension: "png" });
  else if (image.dataUrl) {
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(image.dataUrl);
    if (m) id = wb.addImage({ base64: m[2]!, extension: m[1] === "png" ? "png" : "jpeg" });
  }
  if (id !== null) ws.addImage(id, { tl: { col, row: 0.2 }, ext: { width: 150, height: 50 } });
}

const fmtDateTime = (iso: string | null | undefined) => (iso ? iso.slice(0, 16).replace("T", " ") : "");

export function buildReportWorkbook(model: ReportModel, issue: ReportIssueInfo, companyLogo: Uint8Array | null): ExcelJS.Workbook {
  const wb = newWorkbook();
  wb.title = model.title;

  // ---- Cover -------------------------------------------------------------------------------------
  const ws = wb.addWorksheet("Cover", { pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 24 }, { width: 34 }, { width: 24 }, { width: 34 }];
  addLogo(wb, ws, { bytes: companyLogo, dataUrl: null }, 0);
  addLogo(wb, ws, { bytes: null, dataUrl: model.project.logo }, 3);
  ws.getRow(1).height = 48;
  ws.addRow([]);
  const title = ws.addRow([model.title]);
  title.font = { bold: true, size: 16, color: { argb: NAVY } };
  ws.mergeCells(title.number, 1, title.number, 4);
  const proj = ws.addRow([`${model.project.code} – ${model.project.name}`]);
  proj.font = { bold: true, size: 12 };
  ws.mergeCells(proj.number, 1, proj.number, 4);
  if (issue.preview) {
    const p = ws.addRow(["PREVIEW – NOT ISSUED. Generate and approve a revision to issue this report."]);
    p.font = { bold: true, color: { argb: "FFB42318" } };
    ws.mergeCells(p.number, 1, p.number, 4);
  }
  if (model.project.isSample) {
    const s = ws.addRow(["SAMPLE DATA project – figures are fictitious."]);
    s.font = { bold: true, color: { argb: "FFB54708" } };
    ws.mergeCells(s.number, 1, s.number, 4);
  }
  ws.addRow([]);
  const info: Array<[string, string, string, string]> = [
    ["Document No.", model.documentNumber, "Revision", issue.revision],
    ["Reporting period", `${model.period.start} to ${model.period.end}`, "Status", issue.status],
    ["Data date", model.dataDate, "Scope", model.scope.label],
    ["Client", model.project.client ?? "—", "Location", model.project.location ?? "—"],
    ["Generated", `${fmtDateTime(model.generatedAt)} UTC by ${model.generatedBy}`, "Weighting", model.progress.weighting ?? "—"],
  ];
  for (const r of info) {
    const row = ws.addRow(r);
    row.getCell(1).font = { bold: true, color: { argb: GREY } };
    row.getCell(3).font = { bold: true, color: { argb: GREY } };
  }
  ws.addRow([]);
  const sigHead = ws.addRow(["", "Name", "Date", "Signature"]);
  sigHead.font = { bold: true, color: { argb: "FFFFFFFF" } };
  sigHead.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  for (const [label, s] of [["Prepared By", issue.preparedBy], ["Reviewed By", issue.reviewedBy], ["Approved By", issue.approvedBy]] as const) {
    const row = ws.addRow([label, s?.name ?? "", s ? fmtDateTime(s.at) : "", ""]);
    row.getCell(1).font = { bold: true };
    row.height = 24;
    row.eachCell({ includeEmpty: true }, (c) => (c.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }));
  }
  for (const c of issue.comments) ws.addRow([`${c.label} comments`, c.text]).getCell(1).font = { bold: true };

  const block = (heading: string, lines: string[]) => {
    if (lines.length === 0) return;
    ws.addRow([]);
    ws.addRow([heading]).font = { bold: true, size: 12, color: { argb: NAVY } };
    for (const l of lines) {
      const r = ws.addRow([l]);
      ws.mergeCells(r.number, 1, r.number, 4);
      r.alignment = { wrapText: true, vertical: "top" };
      r.height = Math.max(15, Math.ceil(l.length / 110) * 15);
    }
  };
  block("Executive summary (automated narrative)", model.narrative.map((s) => `• ${s.text}${s.evidence.length ? `  [${s.evidence.join("; ")}]` : ""}`));
  const p = model.progress;
  block("Overall progress", p.available
    ? [`Planned ${p.planned}% · Actual ${p.actual}% · Variance ${p.variance} pts · PPI ${p.ppi ?? "—"}${p.plannedInPeriod !== null ? ` · Period planned ${p.plannedInPeriod} pts / achieved ${p.actualInPeriod} pts (curve points ${p.periodFrom ?? "start"} → ${p.periodTo})` : ""}`]
    : [`Not available: ${p.reason}`]);
  block("Data basis (confirmed data only)", model.dataBasis);
  block("Excluded data", model.exclusions);
  const unavailable = (Object.entries(model) as Array<[string, unknown]>)
    .filter(([, v]) => v && typeof v === "object" && (v as Unavailable).available === false)
    .map(([k, v]) => `${k}: ${(v as Unavailable).reason}`);
  block("Sections not produced", unavailable);

  // ---- Data sheets ---------------------------------------------------------------------------------
  const sheet = <T,>(name: string, cols: ReadonlyArray<SheetColumn<T>>, rows: readonly T[] | undefined) => {
    if (rows && rows.length) addDataSheet(wb, name, cols, rows);
  };
  if (model.sCurve) sheet("S-Curve", [
    { header: "Date", type: "date", value: (r) => r.date },
    { header: "Baseline %", type: "percent", value: (r) => r.baseline },
    { header: "Current planned %", type: "percent", value: (r) => r.currentPlanned },
    { header: "Actual %", type: "percent", value: (r) => r.actual },
    { header: "Forecast %", type: "percent", value: (r) => r.forecast },
  ], model.sCurve);
  sheet("Disciplines", [
    { header: "Discipline", type: "text", width: 22, value: (r) => r.label },
    { header: "Weight %", type: "percent", value: (r) => r.weight * 100 },
    { header: "Planned %", type: "percent", value: (r) => r.planned },
    { header: "Actual %", type: "percent", value: (r) => r.actual },
    { header: "Variance (pts)", type: "number", value: (r) => r.variance },
    { header: "PPI", type: "number", value: (r) => r.ppi },
  ], model.disciplines?.filter((d) => d.hasActivities));
  if (model.productivity) {
    sheet("Productivity", [
      { header: "Item", type: "text", width: 18, value: (r) => r.code },
      { header: "Description", type: "text", width: 30, value: (r) => r.description },
      { header: "Activity", type: "text", width: 16, value: (r) => r.activityId },
      { header: "Discipline", type: "text", value: (r) => r.discipline },
      { header: "Unit", type: "text", value: (r) => r.uom },
      { header: "Qty in period", type: "number", value: (r) => r.quantity },
      { header: "Manhours", type: "number", value: (r) => r.manhours },
      { header: "PF", type: "number", value: (r) => r.productivityFactor },
      { header: "Cumulative", type: "number", value: (r) => r.cumulative },
      { header: "Planned", type: "number", value: (r) => r.planned },
      { header: "% complete", type: "percent", value: (r) => r.percent },
    ], model.productivity.quantities);
    sheet("Productivity by discipline", [
      { header: "Discipline", type: "text", width: 22, value: (r) => r.label },
      { header: "Earned MH", type: "number", value: (r) => r.earnedManhours },
      { header: "Actual MH", type: "number", value: (r) => r.actualManhours },
      { header: "PF", type: "number", value: (r) => r.factor },
    ], [...model.productivity.byDiscipline, { label: "Total", earnedManhours: model.productivity.earnedManhours, actualManhours: model.productivity.actualManhours, factor: model.productivity.factor }]);
    sheet("Productivity trend", [
      { header: "Date", type: "date", value: (r) => r.date },
      { header: "Earned MH", type: "number", value: (r) => r.earnedManhours },
      { header: "Actual MH", type: "number", value: (r) => r.actualManhours },
      { header: "PF", type: "number", value: (r) => r.factor },
    ], model.productivity.trend);
  }
  if (model.manpower) {
    const mcols = (first: string): ReadonlyArray<SheetColumn<NonNullable<ReportModel["manpower"]>["byDiscipline"][number]>> => [
      { header: first, type: "text", width: 24, value: (r) => r.label },
      { header: "Planned", type: "integer", value: (r) => r.planned },
      { header: "Actual", type: "integer", value: (r) => r.actual },
      { header: "Required", type: "integer", value: (r) => r.required },
      { header: "Shortage", type: "integer", value: (r) => r.shortage },
      { header: "Overtime (h)", type: "number", value: (r) => r.overtimeHours },
    ];
    sheet("Manpower by discipline", mcols("Discipline"), model.manpower.byDiscipline);
    sheet("Manpower by contractor", mcols("Contractor"), model.manpower.byContractor);
    sheet("Manpower histogram", [
      { header: "Date", type: "date", value: (r) => r.date },
      { header: "Planned", type: "integer", value: (r) => r.planned },
      { header: "Actual", type: "integer", value: (r) => r.actual },
      { header: "Forecast", type: "integer", value: (r) => r.forecast },
    ], model.manpower.histogram);
  }
  if (isAvailable(model.equipment)) sheet("Equipment", [
    { header: "Equipment type", type: "text", width: 24, value: (r) => r.type },
    { header: "Planned", type: "integer", value: (r) => r.planned },
    { header: "On site", type: "integer", value: (r) => r.onSite },
    { header: "Working", type: "integer", value: (r) => r.working },
    { header: "Breakdown", type: "integer", value: (r) => r.breakdown },
    { header: "Idle", type: "integer", value: (r) => r.idle },
    { header: "Shortfall", type: "integer", value: (r) => r.shortfall },
    { header: "Hours", type: "number", value: (r) => r.hours },
    { header: "Utilisation %", type: "percent", value: (r) => (r.utilisation === null ? null : r.utilisation * 100) },
    { header: "Availability %", type: "percent", value: (r) => (r.availability === null ? null : r.availability * 100) },
  ], [...model.equipment.rows, model.equipment.total]);
  if (isAvailable(model.hse)) {
    const s = model.hse.summary;
    sheet("HSE", [
      { header: "Indicator", type: "text", width: 30, value: (r) => r[0] },
      { header: "Period", type: "number", value: (r) => r[1] },
      { header: "Project to date", type: "number", value: (r) => r[2] },
    ], [
      ["Manhours worked", s.period.manhours, s.toDate.manhours],
      ["Lost time injuries (LTI)", s.period.lti, s.toDate.lti],
      ["Total recordable injuries", s.period.recordable, s.toDate.recordable],
      ["First aid cases", s.period.firstAid, s.toDate.firstAid],
      ["Near misses", s.period.nearMiss, s.toDate.nearMiss],
      ["HSE observations", s.period.observations, s.toDate.observations],
      ["Toolbox talks", s.period.toolboxTalks, s.toDate.toolboxTalks],
      ["Permits issued", s.period.permits, s.toDate.permits],
      ["LTIFR (per 1,000,000 MH)", s.period.ltifr, s.toDate.ltifr],
      ["TRIR (per 200,000 MH)", s.period.trir, s.toDate.trir],
      ["Manhours since last LTI", null, s.manhoursSinceLastLti],
    ] as Array<[string, number | null, number | null]>);
    sheet("Site diary", [
      { header: "Date", type: "date", value: (r) => r.date },
      { header: "Weather", type: "text", width: 22, value: (r) => r.weather },
      { header: "Manhours", type: "number", value: (r) => r.manhours },
      { header: "HSE remarks", type: "text", width: 40, value: (r) => r.hseRemarks },
      { header: "Site remarks", type: "text", width: 40, value: (r) => r.siteRemarks },
      { header: "Confirmed by", type: "text", width: 22, value: (r) => r.confirmedBy },
    ], model.hse.days);
  }
  const actCols: ReadonlyArray<SheetColumn<{ activityId: string; name: string; discipline: string | null; area: string | null; status: string; start: string | null; finish: string | null; totalFloat: number | null; critical: boolean }>> = [
    { header: "Activity ID", type: "text", width: 18, value: (r) => r.activityId },
    { header: "Activity name", type: "text", width: 40, value: (r) => r.name },
    { header: "Discipline", type: "text", value: (r) => r.discipline },
    { header: "Area", type: "text", value: (r) => r.area },
    { header: "Status", type: "text", value: (r) => r.status },
    { header: "Start", type: "date", value: (r) => r.start },
    { header: "Finish", type: "date", value: (r) => r.finish },
    { header: "Total float (d)", type: "number", value: (r) => r.totalFloat },
    { header: "Critical", type: "boolean", value: (r) => r.critical },
  ];
  if (isAvailable(model.keyActivities)) {
    sheet("Started in period", actCols, model.keyActivities.started);
    sheet("Finished in period", actCols, model.keyActivities.finished);
    sheet("In progress", actCols, model.keyActivities.inProgress);
  }
  if (isAvailable(model.workfrontIssues)) sheet("Workfront issues", [
    { header: "Activity ID", type: "text", width: 18, value: (r) => r.activityId },
    { header: "Activity name", type: "text", width: 40, value: (r) => r.name },
    { header: "Discipline", type: "text", value: (r) => r.discipline },
    { header: "Area", type: "text", value: (r) => r.area },
    { header: "Start", type: "date", value: (r) => r.start },
    { header: "Not ready", type: "text", width: 40, value: (r) => r.notReady.join(", ") },
    { header: "Not assessed", type: "text", width: 40, value: (r) => r.notAssessed.join(", ") },
  ], model.workfrontIssues.items);
  if (model.constraints) sheet("Constraints", [
    { header: "Constraint ID", type: "text", value: (r) => r.code },
    { header: "Description", type: "text", width: 40, value: (r) => r.title },
    { header: "Category", type: "text", value: (r) => r.category },
    { header: "Discipline", type: "text", value: (r) => r.discipline },
    { header: "Area", type: "text", value: (r) => r.area },
    { header: "Responsible", type: "text", width: 22, value: (r) => r.responsible },
    { header: "Identified", type: "date", value: (r) => r.identifiedDate },
    { header: "Required", type: "date", value: (r) => r.requiredDate },
    { header: "Target clearance", type: "date", value: (r) => r.targetClearanceDate },
    { header: "Actual clearance", type: "date", value: (r) => r.actualClearanceDate },
    { header: "Status", type: "text", value: (r) => r.status },
    { header: "Overdue", type: "boolean", value: (r) => r.overdue },
    { header: "Criticality", type: "text", value: (r) => r.criticality },
    { header: "Schedule criticality", type: "text", value: (r) => r.scheduleCriticality },
    { header: "Impacted activities", type: "text", width: 30, value: (r) => r.impacted.join(", ") },
  ], [...model.constraints.openList, ...model.constraints.closedInPeriodList]);
  if (isAvailable(model.critical)) sheet("Critical activities", [
    ...actCols,
    { header: "Baseline finish", type: "date", value: (r) => r.baselineFinish },
    { header: "Delay (d)", type: "number", value: (r) => r.delayDays },
    { header: "Longest path", type: "boolean", value: (r) => r.onLongestPath },
    { header: "P6 critical flag", type: "boolean", value: (r) => r.p6Critical },
  ], model.critical.items);
  sheet("Milestones", [
    { header: "Milestone", type: "text", value: (r) => r.code },
    { header: "Name", type: "text", width: 40, value: (r) => r.name },
    { header: "Baseline", type: "date", value: (r) => r.baselineDate },
    { header: "Forecast", type: "date", value: (r) => r.forecastDate },
    { header: "Actual", type: "date", value: (r) => r.actualDate },
    { header: "Variance (d)", type: "number", value: (r) => r.varianceDays },
    { header: "Status", type: "text", width: 18, value: (r) => r.status },
  ], model.milestones);
  if (isAvailable(model.recovery)) sheet("Recovery actions", [
    { header: "Recovery ID", type: "text", value: (r) => r.code },
    { header: "Activity / WBS", type: "text", width: 36, value: (r) => r.target },
    { header: "Recovery action", type: "text", width: 44, value: (r) => r.action },
    { header: "Original finish", type: "date", value: (r) => r.originalFinish },
    { header: "Revised finish", type: "date", value: (r) => r.revisedFinish },
    { header: "Forecast finish", type: "date", value: (r) => r.forecastFinish },
    { header: "Gap (d)", type: "number", value: (r) => r.gapDays },
    { header: "Required manpower", type: "integer", value: (r) => r.requiredManpower },
    { header: "Required equipment", type: "text", width: 24, value: (r) => r.requiredEquipment },
    { header: "Responsible", type: "text", width: 22, value: (r) => r.responsible },
    { header: "Status", type: "text", value: (r) => r.status },
  ], [...model.recovery.items, ...model.recovery.awaitingApproval]);
  if (isAvailable(model.lookahead)) sheet("Look-ahead", [...actCols, { header: "Workfront readiness", type: "text", width: 40, value: (r) => r.readiness }], model.lookahead.items);
  if (isAvailable(model.baseline)) sheet("Baseline vs current", [
    { header: "Activity ID", type: "text", width: 18, value: (r) => r.activityId },
    { header: "Activity name", type: "text", width: 40, value: (r) => r.name },
    { header: "Status", type: "text", value: (r) => r.status },
    { header: "Baseline finish", type: "date", value: (r) => r.baselineFinish },
    { header: "Current finish", type: "date", value: (r) => r.currentFinish },
    { header: "Finish variance (d)", type: "number", value: (r) => r.finishVariance },
  ], model.baseline.topSlipping);
  if (model.scheduleVariance) sheet("Schedule variance", [
    { header: "Date", type: "date", value: (r) => r.date },
    { header: "Planned %", type: "percent", value: (r) => r.planned },
    { header: "Actual %", type: "percent", value: (r) => r.actual },
    { header: "SV (pts)", type: "number", value: (r) => r.variance },
  ], model.scheduleVariance.trend);
  if (isAvailable(model.criticalPath)) sheet("Critical path drivers", [
    { header: "Activity ID", type: "text", width: 18, value: (r) => r.activityId },
    { header: "Activity name", type: "text", width: 40, value: (r) => r.name },
    { header: "Early start", type: "date", value: (r) => r.earlyStart },
    { header: "Early finish", type: "date", value: (r) => r.earlyFinish },
    { header: "Total float (d)", type: "number", value: (r) => r.totalFloat },
  ], model.criticalPath.drivers);
  if (isAvailable(model.delays)) sheet("Delay analysis", [
    { header: "Activity ID", type: "text", width: 18, value: (r) => r.activityId },
    { header: "Activity name", type: "text", width: 36, value: (r) => r.name },
    { header: "Discipline", type: "text", value: (r) => r.discipline },
    { header: "Baseline finish", type: "date", value: (r) => r.baselineFinish },
    { header: "Forecast finish", type: "date", value: (r) => r.forecastFinish },
    { header: "Delay (d)", type: "number", value: (r) => r.delayDays },
    { header: "Total float (d)", type: "number", value: (r) => r.totalFloat },
    { header: "Critical", type: "boolean", value: (r) => r.critical },
    { header: "Recovery actions", type: "text", width: 26, value: (r) => r.recoveryActions.join(", ") },
    { header: "Recorded factors (database evidence)", type: "text", width: 60, value: (r) => r.recordedFactors.join("; ") || "No cause recorded" },
  ], model.delays.items);
  if (model.risks) sheet("Risks", [
    { header: "Risk ID", type: "text", value: (r) => r.code },
    { header: "Title", type: "text", width: 40, value: (r) => r.title },
    { header: "Category", type: "text", value: (r) => r.category },
    { header: "P", type: "integer", value: (r) => r.probability },
    { header: "I", type: "integer", value: (r) => r.impact },
    { header: "Score", type: "integer", value: (r) => r.score },
    { header: "Rating", type: "text", value: (r) => r.rating },
    { header: "Score change in period", type: "integer", value: (r) => r.scoreChange },
    { header: "Schedule impact (d)", type: "number", value: (r) => r.scheduleImpactDays },
    { header: "Activity ID", type: "text", width: 18, value: (r) => r.activityId },
    { header: "Status", type: "text", value: (r) => r.status },
    { header: "Owner", type: "text", width: 22, value: (r) => r.owner },
    { header: "Mitigation", type: "text", width: 44, value: (r) => r.mitigation },
    { header: "Target date", type: "date", value: (r) => r.targetDate },
  ], model.risks.top);
  if (model.risks?.overdueActions) sheet("Overdue mitigation", [
    { header: "Risk ID", type: "text", value: (r) => r.riskCode },
    { header: "Risk", type: "text", width: 36, value: (r) => r.riskTitle },
    { header: "Action", type: "text", width: 44, value: (r) => r.action },
    { header: "Owner", type: "text", width: 22, value: (r) => r.owner },
    { header: "Due date", type: "date", value: (r) => r.dueDate },
    { header: "Days overdue", type: "integer", value: (r) => r.daysOverdue },
    { header: "Status", type: "text", value: (r) => r.status },
  ], model.risks.overdueActions);
  if (isAvailable(model.materials)) sheet("Material shortage", [
    { header: "Material", type: "text", width: 16, value: (r) => r.code },
    { header: "Description", type: "text", width: 36, value: (r) => r.description },
    { header: "Activity ID", type: "text", width: 18, value: (r) => r.activityId },
    { header: "Discipline", type: "text", value: (r) => r.discipline },
    { header: "UOM", type: "text", value: (r) => r.uom },
    { header: "Required", type: "number", value: (r) => r.required },
    { header: "Received", type: "number", value: (r) => r.received },
    { header: "Shortage", type: "number", value: (r) => r.shortage },
    { header: "Need date", type: "date", value: (r) => r.needDate },
    { header: "ETA", type: "date", value: (r) => r.eta },
    { header: "Status", type: "text", value: (r) => r.status },
  ], model.materials.shortages);
  return wb;
}
