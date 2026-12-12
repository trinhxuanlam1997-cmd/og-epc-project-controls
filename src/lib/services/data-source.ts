import type { Project, ProjectDataset } from "@/lib/types/project";

export type DataSourceKind = "sample" | "database";

/**
 * Abstraction over where project data comes from.
 * Phase 1: in-memory SAMPLE DATA. Later phases: Supabase/PostgreSQL (P6 imports, progress updates).
 */
export interface ProjectDataSource {
  readonly kind: DataSourceKind;
  readonly label: string;
  listProjects(): Promise<Project[]>;
  getDataset(projectId: string): Promise<ProjectDataset | null>;
}
