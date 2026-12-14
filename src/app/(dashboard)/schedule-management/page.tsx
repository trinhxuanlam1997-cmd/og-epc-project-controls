import { Notice } from "@/components/modules/data-import/controls";
import type { PageProps } from "@/components/modules/module-page";
import { ProgressAnalysisView } from "@/components/modules/progress/progress-analysis-view";
import { ProgressToolbar } from "@/components/modules/progress/progress-toolbar";
import { WeightingManager } from "@/components/modules/progress/weighting-manager";
import { PageHeader } from "@/components/shared/page-header";
import { getModule } from "@/config/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import type { SearchParamsRecord } from "@/lib/navigation/selection";
import { getSelection } from "@/lib/services/context-service";
import type { WeightingConfigSummary } from "@/lib/services/progress/progress-repository";
import { getProgressPage, type ProgressPageData } from "@/lib/services/progress/progress-service";
import { listWeightingConfigs } from "@/lib/services/progress/weighting-service";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Loaded =
  | { kind: "error" }
  | { kind: "empty" }
  | { kind: "ok"; page: ProgressPageData; configs: WeightingConfigSummary[] | null };

async function load(params: SearchParamsRecord, view: "progress" | "weighting"): Promise<Loaded> {
  try {
    const db = await getDatabase();
    const user = await getCurrentUser();
    const selection = await getSelection(params);
    const projectId = selection?.project.dbId;
    if (!selection || !projectId) return { kind: "empty" };
    const page = await getProgressPage(db, user, projectId, selection.reportingDate);
    const configs = view === "weighting" ? (await listWeightingConfigs(db, user, projectId)).configs : null;
    return { kind: "ok", page, configs };
  } catch (error) {
    console.error(error);
    return { kind: "error" };
  }
}

export default async function ScheduleManagementPage({ searchParams }: PageProps) {
  const moduleDef = getModule("schedule-management");
  const params = await searchParams;
  const view = one(params.view) === "weighting" ? "weighting" : "progress";
  const loaded = await load(params, view);

  return (
    <div className="space-y-4">
      <PageHeader title={`${moduleDef.title} – Progress Calculation`} description={moduleDef.description} />
      <Notice tone="info">
        Calculated from the database (imported schedules and progress history) with the project’s approved weighting configuration. Select the project and Data Date in the header.
      </Notice>
      {loaded.kind === "error" && <Notice tone="error">Progress could not be calculated. See the server log.</Notice>}
      {loaded.kind === "empty" && <Notice tone="warning">No project in the database. Create one and import a schedule in Data Import.</Notice>}
      {loaded.kind === "ok" && (
        <>
          <ProgressToolbar view={view} project={`${loaded.page.project.code} · ${loaded.page.project.name}`} dataDate={loaded.page.dataDate} />
          {loaded.configs ? (
            <WeightingManager
              key={loaded.page.project.id}
              projectId={loaded.page.project.id}
              initialConfigs={loaded.configs}
              canEdit={loaded.page.project.canEdit}
              canApprove={loaded.page.project.canApprove}
              hasActiveBaseline={loaded.page.project.activeBaseline !== null}
            />
          ) : (
            <ProgressAnalysisView data={loaded.page} />
          )}
        </>
      )}
    </div>
  );
}
