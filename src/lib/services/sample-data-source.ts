import { getSampleDatasets, SAMPLE_DATA_LABEL } from "@/lib/sample-data";
import type { ProjectDataSource } from "./data-source";

/** Read-only data source backed by generated SAMPLE DATA. */
export const sampleDataSource: ProjectDataSource = {
  kind: "sample",
  label: SAMPLE_DATA_LABEL,
  async listProjects() {
    return getSampleDatasets().map((d) => d.project);
  },
  async getDataset(projectId) {
    return getSampleDatasets().find((d) => d.project.id === projectId) ?? null;
  },
};
