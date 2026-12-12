/**
 * SAMPLE DATA templates for a typical onshore/offshore O&G EPC project.
 * All names, quantities and durations are illustrative only — NOT real project data.
 */
import type { ConstraintCategory, Discipline, ProjectPhase } from "@/lib/types/project";

export interface ActivityTemplate {
  code: string;
  name: string;
  discipline: Discipline;
  phase: ProjectPhase;
  /** Planned start, weeks from project start (before area stagger). */
  startWeek: number;
  durationWeeks: number;
  manhoursPerArea: number;
  headcountPerArea: number;
}

export const ACTIVITY_TEMPLATES: readonly ActivityTemplate[] = [
  { code: "ENG-PRO", name: "Process Design & P&ID Development", discipline: "Engineering", phase: "ENGINEERING", startWeek: 0, durationWeeks: 22, manhoursPerArea: 6000, headcountPerArea: 12 },
  { code: "ENG-CST", name: "Civil & Structural Design", discipline: "Engineering", phase: "ENGINEERING", startWeek: 6, durationWeeks: 26, manhoursPerArea: 5000, headcountPerArea: 10 },
  { code: "ENG-PIP", name: "Piping Design, 3D Model & Isometrics", discipline: "Engineering", phase: "ENGINEERING", startWeek: 10, durationWeeks: 34, manhoursPerArea: 9000, headcountPerArea: 18 },
  { code: "ENG-EIN", name: "Electrical & Instrument Design", discipline: "Engineering", phase: "ENGINEERING", startWeek: 14, durationWeeks: 32, manhoursPerArea: 7000, headcountPerArea: 14 },
  { code: "PRC-LLI", name: "Long Lead Equipment – PO, Fabrication & Delivery", discipline: "Procurement", phase: "PROCUREMENT", startWeek: 12, durationWeeks: 52, manhoursPerArea: 3000, headcountPerArea: 4 },
  { code: "PRC-BLK", name: "Bulk Materials (Piping, E&I) – PO & Delivery", discipline: "Procurement", phase: "PROCUREMENT", startWeek: 24, durationWeeks: 46, manhoursPerArea: 2500, headcountPerArea: 3 },
  { code: "CIV-FDN", name: "Piling & Foundations", discipline: "Civil", phase: "CONSTRUCTION", startWeek: 30, durationWeeks: 28, manhoursPerArea: 20000, headcountPerArea: 60 },
  { code: "STR-ERC", name: "Steel Structure & Pipe Rack Erection", discipline: "Structural", phase: "CONSTRUCTION", startWeek: 44, durationWeeks: 30, manhoursPerArea: 18000, headcountPerArea: 45 },
  { code: "MEC-SET", name: "Equipment Setting & Alignment", discipline: "Mechanical", phase: "CONSTRUCTION", startWeek: 54, durationWeeks: 28, manhoursPerArea: 12000, headcountPerArea: 30 },
  { code: "PIP-FAB", name: "Pipe Spool Fabrication", discipline: "Piping", phase: "CONSTRUCTION", startWeek: 40, durationWeeks: 36, manhoursPerArea: 25000, headcountPerArea: 55 },
  { code: "PIP-ERC", name: "Piping Erection & Hydrotest", discipline: "Piping", phase: "CONSTRUCTION", startWeek: 56, durationWeeks: 42, manhoursPerArea: 40000, headcountPerArea: 80 },
  { code: "ELE-CBL", name: "Cable Tray, Cable Pulling & Termination", discipline: "Electrical", phase: "CONSTRUCTION", startWeek: 62, durationWeeks: 38, manhoursPerArea: 22000, headcountPerArea: 50 },
  { code: "INS-INS", name: "Instrument Installation & Tubing", discipline: "Instrument", phase: "CONSTRUCTION", startWeek: 68, durationWeeks: 36, manhoursPerArea: 18000, headcountPerArea: 40 },
  { code: "PCM-SYS", name: "Flushing, Reinstatement & Loop Checks", discipline: "Pre-commissioning", phase: "PRE_COMMISSIONING", startWeek: 92, durationWeeks: 24, manhoursPerArea: 9000, headcountPerArea: 30 },
  { code: "COM-SUP", name: "Commissioning & Start-up", discipline: "Commissioning", phase: "COMMISSIONING", startWeek: 112, durationWeeks: 14, manhoursPerArea: 6000, headcountPerArea: 20 },
];

export interface MilestoneTemplate {
  code: string;
  name: string;
  phase: ProjectPhase;
  week: number;
}

export const MILESTONE_TEMPLATES: readonly MilestoneTemplate[] = [
  { code: "MS-01", name: "Notice to Proceed (NTP)", phase: "ENGINEERING", week: 0 },
  { code: "MS-02", name: "P&ID Issued for Design (IFD)", phase: "ENGINEERING", week: 18 },
  { code: "MS-03", name: "All Long Lead Items Ordered", phase: "PROCUREMENT", week: 26 },
  { code: "MS-04", name: "Site Mobilization", phase: "CONSTRUCTION", week: 29 },
  { code: "MS-05", name: "First Concrete Pour", phase: "CONSTRUCTION", week: 33 },
  { code: "MS-06", name: "Piping Isometrics 90% IFC", phase: "ENGINEERING", week: 40 },
  { code: "MS-07", name: "Major Equipment Delivered to Site", phase: "PROCUREMENT", week: 62 },
  { code: "MS-08", name: "Steel Structure Erection Complete", phase: "CONSTRUCTION", week: 80 },
  { code: "MS-09", name: "Hydrotest Complete – Area 100", phase: "CONSTRUCTION", week: 98 },
  { code: "MS-10", name: "Mechanical Completion (MC)", phase: "PRE_COMMISSIONING", week: 112 },
  { code: "MS-11", name: "Ready for Start-Up (RFSU)", phase: "COMMISSIONING", week: 122 },
  { code: "MS-12", name: "First Gas / Provisional Acceptance", phase: "COMMISSIONING", week: 130 },
];

export interface ConstraintTemplate {
  title: string;
  category: ConstraintCategory;
  discipline: Discipline;
  owner: string;
}

export const CONSTRAINT_TEMPLATES: readonly ConstraintTemplate[] = [
  { title: "Vendor data for compressor package not received", category: "Vendor Data", discipline: "Engineering", owner: "Engineering Manager" },
  { title: "IFC isometrics pending client comments", category: "Engineering", discipline: "Piping", owner: "Lead Piping Engineer" },
  { title: "Excavation permit pending approval", category: "Permit", discipline: "Civil", owner: "HSE Manager" },
  { title: "Anchor bolts delivery delayed", category: "Material", discipline: "Civil", owner: "Procurement Manager" },
  { title: "Pipe rack steel short shipment", category: "Material", discipline: "Structural", owner: "Material Controller" },
  { title: "Crane (250T) availability for heavy lift", category: "Equipment", discipline: "Mechanical", owner: "Construction Manager" },
  { title: "Workfront not released by civil (foundations curing)", category: "Workfront", discipline: "Mechanical", owner: "Area Superintendent" },
  { title: "Alloy steel fittings (P91) late delivery", category: "Material", discipline: "Piping", owner: "Expediting Lead" },
  { title: "Insufficient certified welders (6G)", category: "Manpower", discipline: "Piping", owner: "Subcontract Manager" },
  { title: "Hot work permit restriction in live area", category: "Permit", discipline: "Piping", owner: "HSE Manager" },
  { title: "Cable schedule revision pending", category: "Engineering", discipline: "Electrical", owner: "Lead Electrical Engineer" },
  { title: "Cable drums held at customs", category: "Material", discipline: "Electrical", owner: "Logistics Coordinator" },
  { title: "Instrument hook-up drawings not IFC", category: "Engineering", discipline: "Instrument", owner: "Lead Instrument Engineer" },
  { title: "Calibration lab accreditation pending", category: "Vendor Data", discipline: "Instrument", owner: "QA/QC Manager" },
  { title: "Test packs not ready for hydrotest", category: "Workfront", discipline: "Pre-commissioning", owner: "Completion Manager" },
  { title: "Flushing water source not confirmed", category: "Workfront", discipline: "Pre-commissioning", owner: "Commissioning Lead" },
];
