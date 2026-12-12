import type { Discipline, ProjectPhase } from "@/lib/types/project";

export const DISCIPLINE_ORDER: readonly Discipline[] = [
  "Engineering",
  "Procurement",
  "Civil",
  "Structural",
  "Mechanical",
  "Piping",
  "Electrical",
  "Instrument",
  "Pre-commissioning",
  "Commissioning",
];

export const PHASE_ORDER: readonly ProjectPhase[] = [
  "ENGINEERING",
  "PROCUREMENT",
  "CONSTRUCTION",
  "PRE_COMMISSIONING",
  "COMMISSIONING",
];

export const PHASE_LABELS: Record<ProjectPhase, string> = {
  ENGINEERING: "Engineering",
  PROCUREMENT: "Procurement",
  CONSTRUCTION: "Construction",
  PRE_COMMISSIONING: "Pre-commissioning",
  COMMISSIONING: "Commissioning",
};
