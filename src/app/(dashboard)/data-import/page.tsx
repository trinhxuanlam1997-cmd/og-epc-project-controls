import { PageHeader } from "@/components/shared/page-header";
import { DataImportTabs } from "@/components/modules/data-import/data-import-tabs";
import { Notice } from "@/components/modules/data-import/controls";
import { getModule } from "@/config/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { PageProps } from "@/components/modules/module-page";
import { getSelection } from "@/lib/services/context-service";
import { listProjects, type ProjectOption } from "@/lib/services/import/import-service";

export const dynamic = "force-dynamic";

export default async function DataImportPage({ searchParams }: PageProps) {
  const moduleDef = getModule("data-import");
  const selection = await getSelection(await searchParams);
  let projects: ProjectOption[] = [];
  let loadError: string | null = null;
  try {
    projects = await listProjects(await getDatabase(), await getCurrentUser());
  } catch (error) {
    console.error(error);
    loadError = "The database could not be opened. See the server log.";
  }
  // Pre-select the project chosen in the header when it exists in the database.
  const initial = projects.find((p) => p.code === selection?.project.code && p.canEdit)?.id ?? "";

  return (
    <div className="space-y-4">
      <PageHeader
        title={`${moduleDef.title} – Import / Export`}
        description="Import schedules (P6-aligned Excel template, Primavera P6 XER / XML) or site & register data (quantities, manpower, site records, equipment, materials, risks) with validation, preview and history; export schedule reports."
      />
      {loadError ? (
        <Notice tone="error">{loadError}</Notice>
      ) : (
        <DataImportTabs projects={projects} initialProjectId={initial} initialTab={(await searchParams).tab === "register" ? "REGISTER" : "SCHEDULE"} />
      )}
    </div>
  );
}
