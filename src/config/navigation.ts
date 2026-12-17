import {
  AlertTriangle,
  CalendarRange,
  ClipboardList,
  Cog,
  FileSpreadsheet,
  FileText,
  Flame,
  Gauge,
  GitBranch,
  HardHat,
  Info,
  LifeBuoy,
  MapPinned,
  PackageCheck,
  PencilRuler,
  Truck,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export interface ModuleDefinition {
  slug: string;
  title: string;
  icon: LucideIcon;
  group: string;
  description: string;
  /** Roadmap phase in which the full module is delivered (see CLAUDE.md §9). */
  plannedPhase: string;
  /** Planned scope shown on module pages. */
  scope: string[];
}

export const MODULES: readonly ModuleDefinition[] = [
  {
    slug: "executive-summary",
    title: "Executive Summary",
    icon: Gauge,
    group: "Overview",
    description: "Project progress dashboard: KPIs, S-curve, discipline / area progress, manpower and milestones by data date.",
    plannedPhase: "Phase 5",
    scope: ["KPI cards", "Overall S-curve", "Discipline & area progress", "Manpower histogram", "Milestone summary", "Critical activities"],
  },
  {
    slug: "project-information",
    title: "Project Information",
    icon: Info,
    group: "Overview",
    description: "Project master data: contract, areas, WBS, discipline weighting and key dates.",
    plannedPhase: "Phase 2",
    scope: ["Project master data", "Area / unit breakdown", "WBS and discipline weighting", "Key contractual dates"],
  },
  {
    slug: "engineering",
    title: "Engineering",
    icon: PencilRuler,
    group: "Progress",
    description: "Engineering progress by deliverable, discipline and area.",
    plannedPhase: "Phase 5",
    scope: ["Deliverable register (MDR)", "Rules of credit / step progress", "IFR / IFA / IFC tracking", "Engineering S-curve"],
  },
  {
    slug: "procurement",
    title: "Procurement",
    icon: Truck,
    group: "Progress",
    description: "Procurement progress from requisition to delivery at site.",
    plannedPhase: "Phase 5",
    scope: ["Requisition / PO / FAT / delivery milestones", "Long lead item tracking", "Expediting status", "Procurement S-curve"],
  },
  {
    slug: "construction",
    title: "Construction",
    icon: HardHat,
    group: "Progress",
    description: "Construction dashboard and quantities: progress by discipline, productivity, manpower, workfront, constraints and recovery.",
    plannedPhase: "Phase 7",
    scope: ["Quantity-based progress (9 disciplines)", "Daily quantity and productivity factor", "Forecast completion", "Construction dashboard"],
  },
  {
    slug: "pre-commissioning",
    title: "Pre-commissioning",
    icon: Wrench,
    group: "Progress",
    description: "Pre-commissioning progress by system and subsystem.",
    plannedPhase: "Phase 5",
    scope: ["System / subsystem breakdown", "Check sheet (B-sheet) completion", "Punch list A/B", "Mechanical completion tracking"],
  },
  {
    slug: "commissioning",
    title: "Commissioning",
    icon: Flame,
    group: "Progress",
    description: "Commissioning and start-up progress to RFSU and first gas.",
    plannedPhase: "Phase 5",
    scope: ["Commissioning procedures (C-sheets)", "System handover", "RFSU readiness", "Performance test tracking"],
  },
  {
    slug: "schedule-management",
    title: "Schedule Management",
    icon: CalendarRange,
    group: "Schedule",
    description: "Progress calculation engine: weighting, planned / actual progress, SV / PPI, time analysis and history by data date.",
    plannedPhase: "Phase 4",
    scope: ["Weighting configuration (approved per project)", "Planned / actual / physical / duration %", "SV, PPI and time analysis", "History by data date"],
  },
  {
    slug: "critical-path",
    title: "Critical Path Analysis",
    icon: GitBranch,
    group: "Schedule",
    description: "Website CPM on working calendars, logic validation, P6 comparison, Gantt, delay analysis and schedule versions.",
    plannedPhase: "Phase 6",
    scope: ["CPM forward / backward pass", "Longest path", "Total float trend", "Relationship logic checks (open ends, lags)"],
  },
  {
    slug: "manpower",
    title: "Manpower Management",
    icon: Users,
    group: "Resources & Readiness",
    description: "Planned, actual and required manpower, shortage and overtime by discipline and contractor.",
    plannedPhase: "Phase 7",
    scope: ["Manpower entry", "Shortage and overtime", "By discipline / contractor", "Manpower histogram"],
  },
  {
    slug: "material-readiness",
    title: "Material Readiness",
    icon: PackageCheck,
    group: "Resources & Readiness",
    description: "Material availability against construction need dates.",
    plannedPhase: "Phase 12",
    scope: ["Material take-off vs received", "Need date vs delivery date", "Shortage list by work package", "Readiness %"],
  },
  {
    slug: "workfront-readiness",
    title: "Workfront Readiness",
    icon: MapPinned,
    group: "Resources & Readiness",
    description: "IFC drawing, material, permit, scaffolding, equipment, HSE, access and interface clearance per activity.",
    plannedPhase: "Phase 7",
    scope: ["8-condition readiness matrix", "Ready date and responsible", "Look-ahead (2–12 weeks)", "Readiness by condition"],
  },
  {
    slug: "constraint-register",
    title: "Constraint Register",
    icon: ClipboardList,
    group: "Controls",
    description: "Constraints raised against activities, owners and required dates.",
    plannedPhase: "Phase 7",
    scope: ["Raise / assign / close constraints", "Several impacted activities", "Schedule criticality from float", "Ageing and overdue tracking"],
  },
  {
    slug: "risk-register",
    title: "Risk Register",
    icon: AlertTriangle,
    group: "Controls",
    description: "Schedule risks with probability, impact and mitigation.",
    plannedPhase: "Phase 12",
    scope: ["Risk identification", "Probability × impact matrix", "Mitigation actions and owners", "Risk trend"],
  },
  {
    slug: "recovery-plan",
    title: "Recovery Plan",
    icon: LifeBuoy,
    group: "Controls",
    description: "Recovery actions for delayed activities / WBS, approval and tracking against the forecast.",
    plannedPhase: "Phase 7",
    scope: ["Original vs revised finish", "Required manpower / equipment", "Target productivity", "Approval and tracking"],
  },
  {
    slug: "progress-reports",
    title: "Progress Reports",
    icon: FileText,
    group: "Reporting",
    description: "Daily, weekly and monthly progress reports.",
    plannedPhase: "Phase 8",
    scope: ["Daily progress report", "Weekly report", "Monthly management report", "Automated narrative", "Revision approval", "Export to Excel / PDF / print"],
  },
  {
    slug: "data-import",
    title: "Data Import",
    icon: FileSpreadsheet,
    group: "Administration",
    description: "Excel and Primavera P6 import with validation and history.",
    plannedPhase: "Phase 3 (Excel) · Phase 11 (P6 XER/XML)",
    scope: ["Excel template import (ExcelJS)", "P6 XER / XML import", "Validation report before saving", "Import history (baseline never overwritten)"],
  },
  {
    slug: "system-settings",
    title: "System Settings",
    icon: Cog,
    group: "Administration",
    description: "Users, roles, permissions and project configuration.",
    plannedPhase: "Phase 9",
    scope: ["Users and roles", "Permissions (RLS)", "Audit log", "Security events"],
  },
];

export const MODULE_GROUPS: readonly string[] = [...new Set(MODULES.map((m) => m.group))];

export function getModule(slug: string): ModuleDefinition {
  const found = MODULES.find((m) => m.slug === slug);
  if (!found) throw new Error(`Unknown module: ${slug}`);
  return found;
}

