import { PageHeader } from "@/components/shared/page-header";
import { ImportWizard } from "@/components/modules/data-import/import-wizard";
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
      <PageHeader title={`${moduleDef.title} – Excel (P6) Import / Export`} description="Import schedules from the P6-aligned Excel template with validation, preview and history; export schedule reports." />
      <Notice tone="info">
        Data on this page is stored in the database (local development database until Supabase is connected). The dashboards still show SAMPLE DATA;
        connecting them to imported schedules is part of the next phases.
      </Notice>
      {loadError ? <Notice tone="error">{loadError}</Notice> : <ImportWizard initialProjects={projects} initialProjectId={initial} />}
    </div>
  );
}
