/**
 * Schedule exports. Activities / Relationships / Progress use the import template layout
 * (01_Activities, 02_Relationships, 03_Progress) so an exported file can be re-imported.
 */
import type ExcelJS from "exceljs";
import {
  CRITICAL_REASON_LABEL,
  evaluateMilestone,
  MILESTONE_STATUS_LABEL,
  selectCriticalActivities,
} from "@/lib/domain/schedule-reports";
import { SHEET_DEFS } from "@/lib/importers/field-definitions";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { addDataSheet, addInfoSheet, newWorkbook, type SheetColumn } from "./excel-writer";

export { EXPORT_REPORTS, type ExportReport } from "./export-reports";
import { EXPORT_REPORTS, type ExportReport } from "./export-reports";

export interface ExportActivity {
  activityId: string;
  wbsCode: string;
  activityName: string;
  status: ActivityStatus;
  activityType: ActivityType;
  calendar: string | null;
  originalDuration: number;
  actualDuration: number | null;
  remainingDuration: number | null;
  blStart: IsoDate | null;
  blFinish: IsoDate | null;
  currentStart: IsoDate | null;
  currentFinish: IsoDate | null;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  earlyStart: IsoDate | null;
  earlyFinish: IsoDate | null;
  lateStart: IsoDate | null;
  lateFinish: IsoDate | null;
  totalFloat: number | null;
  freeFloat: number | null;
  physicalPct: number;
  durationPct: number;
  criticalFlag: boolean;
  responsibleContractor: string | null;
  area: string | null;
  system: string | null;
}

export interface ExportRelationship {
  predecessor: string;
  successor: string;
  type: RelationshipType;
  lag: number;
  lagCalendar: string | null;
}

export interface ExportProgress {
  dataDate: IsoDate;
  wbsCode: string;
  activityId: string;
  activityName: string;
  revision: number;
  status: ActivityStatus;
  physicalPct: number;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  remainingDuration: number | null;
  remarks: string | null;
}

export interface ExportMilestone {
  code: string;
  name: string;
  wbsCode: string | null;
  baselineDate: IsoDate;
  scheduledDate: IsoDate | null;
  forecastDate: IsoDate | null;
  actualDate: IsoDate | null;
  totalFloat: number | null;
}

export interface ExportData {
  project: { code: string; name: string };
  dataDate: IsoDate;
  exportedBy: string;
  exportedAt: Date;
  criticalThresholdDays: number;
  activities: ExportActivity[];
  relationships: ExportRelationship[];
  progress: ExportProgress[];
  milestones: ExportMilestone[];
}

const STATUS_TEXT: Record<ActivityStatus, string> = { NOT_STARTED: "Not Started", IN_PROGRESS: "In Progress", COMPLETED: "Completed" };
const TYPE_TEXT: Record<ActivityType, string> = {
  TASK_DEPENDENT: "Task Dependent",
  RESOURCE_DEPENDENT: "Resource Dependent",
  LEVEL_OF_EFFORT: "Level of Effort",
  START_MILESTONE: "Start Milestone",
  FINISH_MILESTONE: "Finish Milestone",
  WBS_SUMMARY: "WBS Summary",
};

const label = (type: keyof typeof SHEET_DEFS, key: string) => SHEET_DEFS[type].fields.find((f) => f.key === key)!.label;

function activityColumns(data: ExportData): Array<SheetColumn<ExportActivity>> {
  const L = (k: string) => label("ACTIVITIES", k);
  return [
    { header: L("projectId"), type: "text", value: () => data.project.code },
    { header: L("wbsCode"), type: "text", width: 16, value: (a) => a.wbsCode },
    { header: L("activityId"), type: "text", width: 16, value: (a) => a.activityId },
    { header: L("activityName"), type: "text", width: 40, value: (a) => a.activityName },
    { header: L("status"), type: "text", value: (a) => STATUS_TEXT[a.status] },
    { header: L("activityType"), type: "text", width: 18, value: (a) => TYPE_TEXT[a.activityType] },
    { header: L("calendar"), type: "text", value: (a) => a.calendar },
    { header: L("originalDuration"), type: "number", value: (a) => a.originalDuration },
    { header: L("actualDuration"), type: "number", value: (a) => a.actualDuration },
    { header: L("remainingDuration"), type: "number", value: (a) => a.remainingDuration },
    { header: L("blStart"), type: "date", value: (a) => a.blStart },
    { header: L("blFinish"), type: "date", value: (a) => a.blFinish },
    { header: L("currentStart"), type: "date", value: (a) => a.currentStart },
    { header: L("currentFinish"), type: "date", value: (a) => a.currentFinish },
    { header: L("actualStart"), type: "date", value: (a) => a.actualStart },
    { header: L("actualFinish"), type: "date", value: (a) => a.actualFinish },
    { header: L("earlyStart"), type: "date", value: (a) => a.earlyStart },
    { header: L("earlyFinish"), type: "date", value: (a) => a.earlyFinish },
    { header: L("lateStart"), type: "date", value: (a) => a.lateStart },
    { header: L("lateFinish"), type: "date", value: (a) => a.lateFinish },
    { header: L("totalFloat"), type: "number", value: (a) => a.totalFloat },
    { header: L("freeFloat"), type: "number", value: (a) => a.freeFloat },
    { header: L("physicalPct"), type: "percent", value: (a) => a.physicalPct },
    { header: L("durationPct"), type: "percent", value: (a) => a.durationPct },
    { header: L("dataDate"), type: "date", value: () => data.dataDate },
    { header: L("criticalFlag"), type: "boolean", value: (a) => a.criticalFlag },
    { header: L("responsibleContractor"), type: "text", value: (a) => a.responsibleContractor },
    { header: L("areaSystem"), type: "text", value: (a) => [a.area, a.system].filter(Boolean).join(" / ") || null },
    { header: L("remarks"), type: "text", value: () => null },
  ];
}

export function buildExportWorkbook(report: ExportReport, data: ExportData): ExcelJS.Workbook {
  const wb = newWorkbook();
  const meta = EXPORT_REPORTS.find((r) => r.report === report)!;
  const info: Array<[string, string]> = [
    ["Project", `${data.project.code} – ${data.project.name}`],
    ["Data Date", data.dataDate],
    ["Report", meta.label],
    ["Description", meta.description],
    ["Exported by", data.exportedBy],
    ["Exported at (UTC)", data.exportedAt.toISOString().replace("T", " ").slice(0, 19)],
  ];

  switch (report) {
    case "activities": {
      addInfoSheet(wb, "Activities export", [...info, ["Records", String(data.activities.length)]]);
      addDataSheet(wb, SHEET_DEFS.ACTIVITIES.templateName, activityColumns(data), data.activities);
      break;
    }
    case "relationships": {
      addInfoSheet(wb, "Relationships export", [...info, ["Records", String(data.relationships.length)]]);
      const L = (k: string) => label("RELATIONSHIPS", k);
      addDataSheet<ExportRelationship>(
        wb,
        SHEET_DEFS.RELATIONSHIPS.templateName,
        [
          { header: L("projectId"), type: "text", value: () => data.project.code },
          { header: L("predecessorId"), type: "text", width: 22, value: (r) => r.predecessor },
          { header: L("successorId"), type: "text", width: 22, value: (r) => r.successor },
          { header: L("relationshipType"), type: "text", value: (r) => r.type },
          { header: L("lag"), type: "number", value: (r) => r.lag },
          { header: L("lagCalendar"), type: "text", value: (r) => r.lagCalendar },
          { header: L("remarks"), type: "text", value: () => null },
        ],
        data.relationships,
      );
      break;
    }
    case "progress": {
      addInfoSheet(wb, "Progress update export", [...info, ["Records", String(data.progress.length)], ["Note", "Latest revision of each activity for the data date."]]);
      const L = (k: string) => label("PROGRESS", k);
      addDataSheet<ExportProgress>(
        wb,
        SHEET_DEFS.PROGRESS.templateName,
        [
          { header: L("projectId"), type: "text", value: () => data.project.code },
          { header: L("dataDate"), type: "date", value: (p) => p.dataDate },
          { header: L("wbsCode"), type: "text", width: 16, value: (p) => p.wbsCode },
          { header: L("activityId"), type: "text", width: 16, value: (p) => p.activityId },
          { header: L("physicalPct"), type: "percent", value: (p) => p.physicalPct },
          { header: L("durationPct"), type: "percent", value: () => null },
          { header: L("actualStart"), type: "date", value: (p) => p.actualStart },
          { header: L("actualFinish"), type: "date", value: (p) => p.actualFinish },
          { header: L("remainingDuration"), type: "number", value: (p) => p.remainingDuration },
          { header: L("progressQuantity"), type: "number", value: () => null },
          { header: L("uom"), type: "text", value: () => null },
          { header: L("remarks"), type: "text", width: 30, value: (p) => p.remarks },
        ],
        data.progress,
      );
      break;
    }
    case "critical": {
      const critical = selectCriticalActivities(
        data.activities.map((a) => ({ ...a, criticalFlagP6: a.criticalFlag })),
        data.criticalThresholdDays,
      );
      addInfoSheet(wb, "Critical activities", [
        ...info,
        ["Selection", `Not completed, and total float ≤ ${data.criticalThresholdDays} d or P6 critical flag`],
        ["Records", String(critical.length)],
        ["Note", "Total float and critical flag are P6 source values; network critical path analysis is delivered in Phase 6."],
      ]);
      addDataSheet(
        wb,
        "Critical Activities",
        [
          { header: "Activity ID", type: "text", width: 16, value: (a) => a.activityId },
          { header: "Activity Name", type: "text", width: 40, value: (a) => a.activityName },
          { header: "WBS Code", type: "text", width: 16, value: (a) => a.wbsCode },
          { header: "Status", type: "text", value: (a) => STATUS_TEXT[a.status] },
          { header: "Total Float (d)", type: "number", value: (a) => a.totalFloat },
          { header: "Critical Flag (P6)", type: "boolean", value: (a) => a.criticalFlag },
          { header: "Reason", type: "text", width: 40, value: (a) => a.reasons.map((r) => CRITICAL_REASON_LABEL[r]).join("; ") },
          { header: "Current Start", type: "date", value: (a) => a.currentStart },
          { header: "Current Finish", type: "date", value: (a) => a.currentFinish },
          { header: "BL Finish", type: "date", value: (a) => a.blFinish },
          { header: "Physical % Complete", type: "percent", value: (a) => a.physicalPct },
          { header: "Remaining Duration (d)", type: "number", value: (a) => a.remainingDuration },
          { header: "Responsible Contractor", type: "text", value: (a) => a.responsibleContractor },
        ],
        critical,
      );
      break;
    }
    case "milestones": {
      const rows = data.milestones.map((m) => ({ ...m, ...evaluateMilestone(m, data.dataDate) }));
      addInfoSheet(wb, "Milestone report", [...info, ["Records", String(rows.length)], ["Variance", "Calendar days of actual (or forecast) date against the baseline date; + = late."]]);
      const ws = addDataSheet(
        wb,
        "Milestone Report",
        [
          { header: "Milestone ID", type: "text", width: 14, value: (m) => m.code },
          { header: "Milestone Name", type: "text", width: 40, value: (m) => m.name },
          { header: "WBS Code", type: "text", width: 14, value: (m) => m.wbsCode },
          { header: "Baseline Date", type: "date", value: (m) => m.baselineDate },
          { header: "Current Date", type: "date", value: (m) => m.scheduledDate },
          { header: "Forecast Date", type: "date", value: (m) => m.forecastDate },
          { header: "Actual Date", type: "date", value: (m) => m.actualDate },
          { header: "Variance (d)", type: "integer", value: (m) => m.varianceDays },
          { header: "Total Float (d)", type: "number", value: (m) => m.totalFloat },
          { header: "Status", type: "text", width: 18, value: (m) => MILESTONE_STATUS_LABEL[m.status] },
        ],
        rows,
      );
      const colors: Record<string, string> = { OVERDUE: "FFC62828", DELAYED: "FFE67E00", ACHIEVED_LATE: "FFE67E00", ACHIEVED: "FF2E7D32", ON_TRACK: "FF2E7D32" };
      rows.forEach((m, i) => {
        const argb = colors[m.status];
        if (argb) ws.getCell(i + 2, 10).font = { bold: true, color: { argb } };
      });
      break;
    }
  }
  return wb;
}
