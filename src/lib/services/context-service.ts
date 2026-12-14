import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { databaseKind, getDatabase } from "@/lib/db";
import { reportingDatesFor } from "@/lib/domain/reporting-period";
import {
  DATE_PARAM,
  PROJECT_PARAM,
  resolveSelection,
  type ProjectOption,
  type SearchParamsRecord,
  type Selection,
} from "@/lib/navigation/selection";
import type { IsoDate, ProjectDataset } from "@/lib/types/project";
import { getDataSource } from "./index";
import { listProjectOptions } from "./project-options";

export interface ReportingContext {
  dataset: ProjectDataset;
  reportingDate: IsoDate;
  dataSourceKind: "sample" | "database";
  dataSourceLabel: string;
}

/** Sample-data options (used when the database cannot be opened). */
async function sampleOptions(): Promise<ProjectOption[]> {
  const projects = await getDataSource().listProjects();
  return projects.map((p) => ({ id: p.code, code: p.code, name: p.name, reportingDates: reportingDatesFor(p), isSample: true }));
}

/**
 * Project options for the header selectors: database projects (falls back to SAMPLE DATA).
 * Cached per request (layout and page both need them).
 */
export const getProjectOptions = cache(async (): Promise<{ options: ProjectOption[]; source: "database" | "sample" }> => {
  try {
    const options = await listProjectOptions(await getDatabase(), await getCurrentUser());
    return { options, source: "database" };
  } catch (error) {
    unstable_rethrow(error); // sign-in redirects are not database failures
    // A real database (Supabase) never falls back to SAMPLE DATA: the failure must be visible.
    if (databaseKind() === "postgres") throw error;
    console.error("Project options from the database failed; using SAMPLE DATA.", error);
    return { options: await sampleOptions(), source: "sample" };
  }
});

/** Project and reporting date selected in the header (URL ?project=<code>&date=). */
export async function getSelection(searchParams: SearchParamsRecord): Promise<Selection | null> {
  const { options } = await getProjectOptions();
  return resolveSelection(options, searchParams[PROJECT_PARAM], searchParams[DATE_PARAM]);
}

/**
 * Context of the modules that still use SAMPLE DATA (not yet connected to the database): the
 * sample dataset of the selected project, when the selected project is a sample project.
 * Returns null for other projects so that no sample figures are shown for real projects.
 */
export async function getReportingContext(searchParams: SearchParamsRecord): Promise<ReportingContext | null> {
  const selection = await getSelection(searchParams);
  if (!selection) return null;
  const source = getDataSource();
  const sample = (await source.listProjects()).find((p) => p.code === selection.project.code);
  if (!sample) return null;
  const dataset = await source.getDataset(sample.id);
  if (!dataset) return null;
  const dates = reportingDatesFor(sample);
  return {
    dataset,
    reportingDate: dates.includes(selection.reportingDate) ? selection.reportingDate : (dates[0] ?? selection.reportingDate),
    dataSourceKind: source.kind,
    dataSourceLabel: source.label,
  };
}
