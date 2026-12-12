import type { ProjectDataset } from "@/lib/types/project";
import { buildSampleDataset } from "./build-dataset";
import { SAMPLE_PROJECT_SPECS } from "./projects";

export const SAMPLE_DATA_LABEL = "SAMPLE DATA";
export const SAMPLE_DATA_NOTICE =
  "All figures shown are SAMPLE DATA generated for demonstration. They do not represent any real project.";

let cache: ProjectDataset[] | null = null;

/** All sample datasets (generated once, deterministic). */
export function getSampleDatasets(): ProjectDataset[] {
  cache ??= SAMPLE_PROJECT_SPECS.map(buildSampleDataset);
  return cache;
}
