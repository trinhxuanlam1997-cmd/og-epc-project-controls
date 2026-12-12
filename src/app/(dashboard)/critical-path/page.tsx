import Link from "next/link";
import { Download } from "lucide-react";
import { Notice } from "@/components/modules/data-import/controls";
import type { PageProps } from "@/components/modules/module-page";
import { GanttView } from "@/components/modules/schedule/gantt-view";
import { LogicFindings } from "@/components/modules/schedule/logic-findings";
import { BaselineView, DelayView, EquivalenceNotice, OverviewView } from "@/components/modules/schedule/schedule-analysis-views";
import { ScheduleSettingsForm } from "@/components/modules/schedule/schedule-settings-form";
import { VersionCompare } from "@/components/modules/schedule/version-compare";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { getModule } from "@/config/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { formatDate } from "@/lib/format";
import type { SearchParamsRecord } from "@/lib/navigation/selection";
import { getSelection } from "@/lib/services/context-service";
import { loadSchedule } from "@/lib/services/schedule/schedule-repository";
import { analyseSchedule, type ScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { listSnapshots, type SnapshotSummary } from "@/lib/services/schedule/snapshot-service";
import { withUserTransaction } from "@/lib/db";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "gantt", label: "Gantt & Logic Trace" },
  { key: "logic", label: "Logic Validation" },
  { key: "baseline", label: "Baseline vs Current" },
  { key: "delay", label: "Delay Analysis" },
  { key: "compare", label: "Schedule Comparison" },
  { key: "settings", label: "Settings" },
] as const;
type Tab = (typeof TABS)[number]["key"];

type Loaded =
  | { kind: "ok"; a: ScheduleAnalysis; exceptionIds: Record<string, string>; snapshots: SnapshotSummary[] | null; code: string }
  | { kind: "empty" }
  | { kind: "error" };

async function load(params: SearchParamsRecord, tab: Tab): Promise<Loaded> {
  try {
    const selection = await getSelection(params);
    const projectId = selection?.project.dbId;
    if (!selection || !projectId) return { kind: "empty" };
    const db = await getDatabase();
    const user = await getCurrentUser();
    const { a, exceptionIds } = await withUserTransaction(db, user, async (tx) => {
      const data = await loadSchedule(tx, projectId);
      return { a: analyseSchedule(data), exceptionIds: Object.fromEntries(data.exceptions.map((e) => [`${e.rule}|${e.activityCode}|${e.relatedCode}`, e.id])) };
    });
    const snapshots = tab === "compare" ? await listSnapshots(db, user, projectId) : null;
    return { kind: "ok", a, exceptionIds, snapshots, code: selection.project.code };
  } catch (error) {
    console.error(error);
    return { kind: "error" };
  }
}

export default async function CriticalPathPage({ searchParams }: PageProps) {
  const moduleDef = getModule("critical-path");
  const params = await searchParams;
  const tabParam = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const tab: Tab = TABS.some((t) => t.key === tabParam) ? (tabParam as Tab) : "overview";
  const loaded = await load(params, tab);
  const query = (t: Tab) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && k !== "tab") q.set(k, v);
    if (t !== "overview") q.set("tab", t);
    return `?${q.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-primary">{moduleDef.title} – Schedule Logic &amp; CPM</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{moduleDef.description}</p>
        </div>
        {loaded.kind === "ok" && (
          <div className="flex items-center gap-3">
            <div className="rounded-lg border-2 border-primary/20 bg-card px-4 py-2 text-right">
              <div className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Data Date (schedule)</div>
              <div className="text-lg font-semibold text-primary tabular-nums">{formatDate(loaded.a.dataDate)}</div>
              <div className="text-xs text-muted-foreground">{loaded.a.project.code}</div>
            </div>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/schedule/export?project=${encodeURIComponent(loaded.code)}`}>
                <Download /> Export Excel
              </a>
            </Button>
          </div>
        )}
      </div>
      {loaded.kind === "error" && <Notice tone="error">The schedule analysis could not be loaded. See the server log.</Notice>}
      {loaded.kind === "empty" && <NoData message="No project is available." />}
      {loaded.kind === "ok" && loaded.a.rows.length === 0 && <NoData message="The project has no activities. Import a schedule in Data Import." />}
      {loaded.kind === "ok" && loaded.a.rows.length > 0 && (
        <>
          <nav aria-label="Analysis views" className="flex flex-wrap gap-1 border-b pb-2">
            {TABS.map((t) => (
              <Link
                key={t.key}
                href={query(t.key)}
                scroll={false}
                aria-current={tab === t.key ? "page" : undefined}
                className={cn("rounded-md px-3 py-1.5 text-sm font-medium", tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
              >
                {t.label}
                {t.key === "logic" && ` (${Object.values(loaded.a.logic.counts).reduce((x, y) => x + y, 0)})`}
              </Link>
            ))}
          </nav>
          {tab === "overview" && <OverviewView a={loaded.a} />}
          {tab === "gantt" && (
            <SectionCard title="Gantt chart – critical path" description="Website CPM dates. Select an activity to trace its predecessors and successors.">
              <div className="mb-3">
                <EquivalenceNotice a={loaded.a} />
              </div>
              {loaded.a.cpmMessage ? <Notice tone="error">{loaded.a.cpmMessage}</Notice> : <GanttView analysis={loaded.a} />}
            </SectionCard>
          )}
          {tab === "logic" && (
            <SectionCard title="Logic validation" description="Network checks on unfinished activities. Approved exceptions stay visible but are not counted.">
              <LogicFindings projectId={loaded.a.project.id} findings={loaded.a.logic.findings} counts={loaded.a.logic.counts} exceptionIds={loaded.exceptionIds} canApprove={loaded.a.project.canApprove} />
            </SectionCard>
          )}
          {tab === "baseline" && <BaselineView a={loaded.a} />}
          {tab === "delay" && <DelayView a={loaded.a} />}
          {tab === "compare" && (
            <SectionCard title="Schedule version comparison" description="Versions are saved after every schedule import (and on request). Compare any two versions or a version with the live schedule.">
              <VersionCompare key={loaded.snapshots?.[0]?.id ?? "none"} projectId={loaded.a.project.id} snapshots={loaded.snapshots ?? []} canEdit={loaded.a.project.canEdit} />
            </SectionCard>
          )}
          {tab === "settings" && (
            <SectionCard title="Schedule calculation settings" description="Applied by the website CPM. They do not change the imported P6 values.">
              <ScheduleSettingsForm key={JSON.stringify(loaded.a.settings)} projectId={loaded.a.project.id} settings={loaded.a.settings} canEdit={loaded.a.project.canApprove} />
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
