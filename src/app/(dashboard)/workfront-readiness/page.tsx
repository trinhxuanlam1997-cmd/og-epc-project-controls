import { ReadinessByConditionChart } from "@/components/charts/construction-charts";
import { loadConstruction } from "@/components/modules/construction/load";
import { ConstructionPageFrame } from "@/components/modules/construction/page-frame";
import { WorkfrontMatrix } from "@/components/modules/construction/workfront-matrix";
import type { PageProps } from "@/components/modules/module-page";
import { KpiCard } from "@/components/shared/kpi-card";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { WORKFRONT_CONDITIONS } from "@/lib/domain/construction/registers";
import { CONSTRUCTION_DISCIPLINES } from "@/lib/services/construction/construction-service";

export const dynamic = "force-dynamic";

export default async function WorkfrontPage({ searchParams }: PageProps) {
  const load = await loadConstruction(await searchParams);
  return (
    <ConstructionPageFrame title="Workfront Readiness" description="IFC drawing, material, work permit, scaffolding, equipment, HSE clearance, access and interface clearance per activity." load={load}>
      {(data) => {
        const ready = data.workfront.filter((w) => w.readiness.status === "READY").length;
        const next4 = data.workfront.filter((w) => w.activity.status === "NOT_STARTED" && w.weeksToStart !== null && w.weeksToStart <= 4);
        const rows = WORKFRONT_CONDITIONS.map((c) => {
          const r = { label: c.label, ready: 0, notReady: 0, notApplicable: 0, notAssessed: 0 };
          for (const w of data.workfront) {
            const s = w.checks[c.key]?.status;
            if (s === "READY") r.ready++;
            else if (s === "NOT_READY") r.notReady++;
            else if (s === "NOT_APPLICABLE") r.notApplicable++;
            else r.notAssessed++;
          }
          return r;
        });
        const mostBlocking = [...rows].sort((a, b) => b.notReady + b.notAssessed - (a.notReady + a.notAssessed))[0];
        if (data.workfront.length === 0) {
          return (
            <NoData
              message={`No activity in the workfront scope: unfinished activities of the construction disciplines (${CONSTRUCTION_DISCIPLINES.map((d) => d.code).join(", ")}), or activities with workfront checks or MTO items, starting within 52 weeks of the data date.${
                data.missingStandardDisciplines.length > 0 ? ` This project has no discipline with the standard code for: ${data.missingStandardDisciplines.join(", ")} (add them on the Construction page and assign them to activities).` : ""
              }`}
            />
          );
        }
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <KpiCard label="Activities Ready" value={`${ready} / ${data.workfront.length}`} detail="Unfinished construction activities" health={ready < data.workfront.length ? "warning" : "good"} />
              <KpiCard label="Starting in 4 Weeks" value={String(next4.length)} detail={`${next4.filter((w) => w.readiness.status !== "READY").length} not ready`} health={next4.some((w) => w.readiness.status !== "READY") ? "critical" : "good"} />
              <KpiCard label="Blocking Conditions" value={String(data.workfront.reduce((s, w) => s + w.readiness.blocking.length, 0))} detail="Not ready or not assessed" />
              <KpiCard label="Most Blocking" value={mostBlocking && mostBlocking.notReady + mostBlocking.notAssessed > 0 ? mostBlocking.label : "—"} detail="Condition with most open items" />
            </div>
            <SectionCard title="Readiness by Condition">
              <ReadinessByConditionChart rows={rows} fileName={`${data.project.code}_workfront`} />
            </SectionCard>
            <SectionCard title="Workfront Readiness Matrix" description="Activities linked to the schedule (start = website CPM early start).">
              <WorkfrontMatrix data={data} />
            </SectionCard>
          </div>
        );
      }}
    </ConstructionPageFrame>
  );
}
