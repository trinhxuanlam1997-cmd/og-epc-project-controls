import { loadConstruction } from "@/components/modules/construction/load";
import { ConstructionPageFrame } from "@/components/modules/construction/page-frame";
import { RecoveryPlan } from "@/components/modules/construction/recovery-plan";
import type { PageProps } from "@/components/modules/module-page";
import { KpiCard } from "@/components/shared/kpi-card";
import { SectionCard } from "@/components/shared/section-card";

export const dynamic = "force-dynamic";

export default async function RecoveryPlanPage({ searchParams }: PageProps) {
  const load = await loadConstruction(await searchParams);
  return (
    <ConstructionPageFrame title="Recovery Plan" description="Recovery actions against delayed activities / WBS: revised finish, resources, target productivity, approval and tracking." load={load}>
      {(data) => {
        const active = data.recovery.filter((r) => r.status === "APPROVED" || r.status === "IN_PROGRESS");
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <KpiCard label="Awaiting Approval" value={String(data.recovery.filter((r) => r.status === "PROPOSED").length)} detail="Proposed actions" />
              <KpiCard label="Active" value={String(active.length)} detail="Approved + in progress" />
              <KpiCard label="Behind Revised Finish" value={String(active.filter((r) => r.tracking.onTrack === false).length)} detail="Forecast later than revised finish" health={active.some((r) => r.tracking.onTrack === false) ? "critical" : "good"} />
              <KpiCard label="Completed" value={String(data.recovery.filter((r) => r.status === "COMPLETED").length)} detail={`${data.recovery.length} in total`} />
            </div>
            <SectionCard title="Recovery Actions">
              <RecoveryPlan data={data} />
            </SectionCard>
          </div>
        );
      }}
    </ConstructionPageFrame>
  );
}
