import type { ProjectDataSource } from "./data-source";
import { sampleDataSource } from "./sample-data-source";

/** Active data source. Phase 1 uses SAMPLE DATA only; database source is added with the DB phase. */
export function getDataSource(): ProjectDataSource {
  return sampleDataSource;
}

export type { ProjectDataSource } from "./data-source";
