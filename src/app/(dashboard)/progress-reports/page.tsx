import Link from "next/link";
import type { PageProps } from "@/components/modules/module-page";
import { Notice } from "@/components/modules/data-import/controls";
import { LogoPanel } from "@/components/modules/reports/logo-panel";
import { ReportControls } from "@/components/modules/reports/report-controls";
import { ReportDocument } from "@/components/modules/reports/report-document";
import { RevisionList } from "@/components/modules/reports/revision-list";
import { SiteRecordPanel } from "@/components/modules/reports/site-record-panel";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { isIsoDate } from "@/lib/domain/dates";
import { resolvePeriod } from "@/lib/domain/reporting/periods";
import { formatDate } from "@/lib/format";
import { getSelection } from "@/lib/services/context-service";
import { ReportRequestError } from "@/lib/services/reporting/report-builder";
import { loadReportForView, type LoadedReport } from "@/lib/services/reporting/report-loader";
import { parseReportParams } from "@/lib/services/reporting/report-params";
import { getReportFilterOptions, getReportPermissions, getSiteDay, listReportRevisions } from "@/lib/services/reporting/report-service";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const VIEWS = ["report", "revisions", "site", "logo"] as const;
type View = (typeof VIEWS)[number];

export default async function ProgressReportsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const selection = await getSelection(params);
  const header = (
    <div>
      <h1 className="text-xl font-semibold tracking-tight text-primary">Progress Reports</h1>
      <p className="mt-0.5 text-sm text-muted-foreground">Daily, weekly and monthly reports generated from confirmed data, with automated narrative, revision workflow (Prepared / Reviewed / Approved) and Excel / PDF / print export.</p>
    </div>
  );
  if (!selection?.project.dbId) return <div className="space-y-4">{header}<NoData message="Select a project connected to the database." /></div>;

  const projectId = selection.project.dbId;
  const dataDate = selection.reportingDate;
  const view: View = (VIEWS as readonly string[]).includes(String(params.view)) ? (params.view as View) : "report";
  const rp = parseReportParams(params);
  const db = await getDatabase();
  const user = await getCurrentUser();
  const [perm, options, revisions] = await Promise.all([getReportPermissions(db, user, projectId), getReportFilterOptions(db, user, projectId), listReportRevisions(db, user, projectId)]);
  const period = resolvePeriod(rp.kind, rp.periodEnd && rp.periodEnd <= dataDate ? rp.periodEnd : dataDate);

  const qs = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const href = (v: View) => {
    const q = new URLSearchParams(qs);
    if (v === "report") q.delete("view");
    else q.set("view", v);
    return `?${q.toString()}`;
  };

  let loaded: LoadedReport | null = null;
  let loadError: string | null = null;
  if (view === "report") {
    try {
      loaded = await loadReportForView(db, user, projectId, dataDate, rp);
      if (!loaded) loadError = "The selected revision was not found or is not issued to you.";
    } catch (e) {
      if (e instanceof ReportRequestError) loadError = e.message;
      else {
        console.error(e);
        loadError = "The report could not be built. See the server log.";
      }
    }
  }
  const siteDate = typeof params.siteDate === "string" && isIsoDate(params.siteDate) && params.siteDate <= dataDate ? params.siteDate : dataDate;
  const siteDay = view === "site" ? await getSiteDay(db, user, projectId, siteDate) : null;
  const previewQuery = (() => {
    const q = new URLSearchParams(qs);
    q.delete("revision");
    q.delete("view");
    return q.toString();
  })();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <div className="rounded-lg border-2 border-primary/20 bg-card px-4 py-2 text-right">
          <div className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Data Date</div>
          <div className="text-lg font-semibold text-primary tabular-nums">{formatDate(dataDate)}</div>
          <div className="text-xs text-muted-foreground">
            {selection.project.code} · {selection.project.name}
          </div>
        </div>
      </div>
      {selection.project.isSample && <Notice tone="warning">SAMPLE DATA project: the report figures, HSE and equipment records are generated for demonstration.</Notice>}

      <ReportControls projectId={projectId} dataDate={dataDate} options={options} canPrepare={perm.canPrepare} periodLabel={`${formatDate(period.start)} – ${formatDate(period.end)}`} />

      <nav aria-label="Report views" className="flex flex-wrap gap-1 border-b pb-2">
        {[
          { key: "report" as const, label: rp.revisionId ? "Report (revision)" : "Report preview" },
          { key: "revisions" as const, label: `Revisions & approval (${revisions.length})` },
          { key: "site" as const, label: "Daily site record (HSE / Equipment)" },
          { key: "logo" as const, label: "Report logo" },
        ].map((t) => (
          <Link key={t.key} href={href(t.key)} scroll={false} aria-current={view === t.key ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", view === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
            {t.label}
          </Link>
        ))}
      </nav>

      {view === "report" && (
        <>
          {loadError && <Notice tone="error">{loadError}</Notice>}
          {loaded?.revision && (
            <Notice tone={loaded.revision.status === "APPROVED" ? "success" : "info"}>
              Viewing stored revision {loaded.revision.revision} ({loaded.revision.status}) – content frozen when generated.{" "}
              <a className="font-semibold underline" href={`/api/reports/export?${qs.toString()}`}>
                Excel
              </a>{" "}
              ·{" "}
              <a className="font-semibold underline" href={`/report-print?${qs.toString()}&print=1`} target="_blank" rel="noopener">
                PDF / Print
              </a>{" "}
              ·{" "}
              <Link className="font-semibold underline" href={`?${previewQuery}`} scroll={false}>
                Back to live preview
              </Link>
            </Notice>
          )}
          {loaded && (
            <div className="overflow-x-auto rounded-xl border bg-muted/30 p-2 shadow-xs">
              <ReportDocument model={loaded.model} issue={loaded.issue} />
            </div>
          )}
        </>
      )}
      {view === "revisions" && (
        <SectionCard title="Report revisions" description="Stored revisions (content frozen at generation). Review and approval are recorded with name and time.">
          <RevisionList projectId={projectId} revisions={revisions} baseQuery={qs.toString()} selectedId={rp.revisionId} />
        </SectionCard>
      )}
      {view === "site" && siteDay && (
        <SectionCard title="Daily site record" description="HSE information and equipment of the day. Reports use CONFIRMED days only.">
          <SiteRecordPanel key={siteDay.date} projectId={projectId} day={siteDay} dataDate={dataDate} options={options} canEdit={perm.canPrepare} canReopen={perm.canReopenSiteRecords} />
        </SectionCard>
      )}
      {view === "logo" && (
        <SectionCard title="Report logo" description="Company logo (left) and project logo (right) appear on every report header and Excel cover.">
          <LogoPanel projectId={projectId} logo={options.logo} canSet={perm.canSetLogo} />
        </SectionCard>
      )}
    </div>
  );
}
