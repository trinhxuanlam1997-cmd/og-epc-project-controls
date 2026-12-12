import { ConstraintRegister } from "@/components/modules/construction/constraint-register";
import { loadConstruction } from "@/components/modules/construction/load";
import { ConstructionPageFrame } from "@/components/modules/construction/page-frame";
import type { PageProps } from "@/components/modules/module-page";
import { KpiCard } from "@/components/shared/kpi-card";
import { SectionCard } from "@/components/shared/section-card";

export const dynamic = "force-dynamic";

export default async function ConstraintRegisterPage({ searchParams }: PageProps) {
  const load = await loadConstruction(await searchParams);
  return (
    <ConstructionPageFrame title="Constraint Register" description="Constraints with responsible party, dates, impacted activities and criticality (assigned and from the schedule)." load={load}>
      {(data) => {
        const open = data.constraints.filter((c) => c.timing.open);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <KpiCard label="Open Constraints" value={String(open.length)} detail={`${data.constraints.length} in the register`} health={open.length ? "warning" : "good"} />
              <KpiCard label="On Critical Activities" value={String(open.filter((c) => c.scheduleCriticality === "CRITICAL").length)} detail="Impacted activity TF ≤ critical threshold" health={open.some((c) => c.scheduleCriticality === "CRITICAL") ? "critical" : "good"} />
              <KpiCard label="Overdue" value={String(open.filter((c) => c.timing.overdue).length)} detail="Required date passed" health={open.some((c) => c.timing.overdue) ? "critical" : "good"} />
              <KpiCard label="Average Age" value={open.length ? `${Math.round(open.reduce((s, c) => s + c.timing.ageDays, 0) / open.length)} d` : "—"} detail="Open constraints" />
            </div>
            <SectionCard title="Register">
              <ConstraintRegister data={data} />
            </SectionCard>
          </div>
        );
      }}
    </ConstructionPageFrame>
  );
}
