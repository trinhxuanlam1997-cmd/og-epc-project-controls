/** Export report catalogue (no ExcelJS import: safe for client components). */
export type ExportReport = "activities" | "relationships" | "progress" | "critical" | "milestones";

export const EXPORT_REPORTS: ReadonlyArray<{ report: ExportReport; label: string; description: string }> = [
  { report: "activities", label: "Activities", description: "All activities in the 01_Activities template layout (re-importable)." },
  { report: "relationships", label: "Relationships", description: "One row per relationship in the 02_Relationships layout." },
  { report: "progress", label: "Progress Update", description: "Progress records of the selected data date (03_Progress layout)." },
  { report: "critical", label: "Critical Activities", description: "Remaining activities with float ≤ critical threshold or P6 critical flag." },
  { report: "milestones", label: "Milestone Report", description: "Baseline vs forecast / actual dates with variance and status." },
];
