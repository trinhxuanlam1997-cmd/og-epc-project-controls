import { DashboardFilters } from "@/components/modules/dashboard/dashboard-filters";
import { ProgressDashboardView } from "@/components/modules/dashboard/progress-dashboard-view";
import { Notice } from "@/components/modules/data-import/controls";
import type { PageProps } from "@/components/modules/module-page";
import { NoData } from "@/components/shared/no-data";
import { getModule } from "@/config/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { formatDate } from "@/lib/format";
import type { SearchParamsRecord } from "@/lib/navigation/selection";
import { getSelection } from "@/lib/services/context-service";
import { parseDashboardParams } from "@/lib/services/dashboard/dashboard-params";
import { getDashboard, type DashboardData } from "@/lib/services/dashboard/dashboard-service";

export const dynamic = "force-dynamic";

type Loaded = { kind: "ok"; data: DashboardData } | { kind: "empty" } | { kind: "error" };

async function load(params: SearchParamsRecord): Promise<Loaded> {
  try {
    const selection = await getSelection(params);
    if (!selection?.project.dbId) return { kind: "empty" };
    const data = await getDashboard(await getDatabase(), await getCurrentUser(), {
      projectId: selection.project.dbId,
      dataDate: selection.reportingDate,
      ...parseDashboardParams(params),
    });
    return { kind: "ok", data };
  } catch (error) {
    console.error(error);
    return { kind: "error" };
  }
}

export default async function ExecutiveSummaryPage({ searchParams }: PageProps) {
  const moduleDef = getModule("executive-summary");
  const loaded = await load(await searchParams);
  const data = loaded.kind === "ok" ? loaded.data : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-primary">{moduleDef.title} – Project Progress Dashboard</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{moduleDef.description}</p>
        </div>
        {data && (
          <div className="rounded-lg border-2 border-primary/20 bg-card px-4 py-2 text-right">
            <div className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Data Date</div>
            <div className="text-lg font-semibold text-primary tabular-nums">{formatDate(data.dataDate)}</div>
            <div className="text-xs text-muted-foreground">
              {data.project.code} · {data.project.name}
            </div>
          </div>
        )}
      </div>
      {data?.project.isSample && <Notice tone="warning">SAMPLE DATA project: all figures are generated for demonstration and do not represent a real project.</Notice>}
      {loaded.kind === "error" && <Notice tone="error">The dashboard could not be loaded. Try again; if it persists, see the server log.</Notice>}
      {loaded.kind === "empty" && <NoData message="No project is available. Create a project and import a schedule in Data Import." />}
      {data && (
        <DashboardFilters disciplines={data.options.disciplines} areas={data.options.areas} contractors={data.options.contractors}>
          <div className="pt-4">
            <ProgressDashboardView data={data} />
          </div>
        </DashboardFilters>
      )}
    </div>
  );
}
