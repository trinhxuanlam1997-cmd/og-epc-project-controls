import Link from "next/link";
import { ConstructionDashboard } from "@/components/modules/construction/construction-dashboard";
import { loadConstruction } from "@/components/modules/construction/load";
import { ConstructionPageFrame } from "@/components/modules/construction/page-frame";
import { QuantitiesView } from "@/components/modules/construction/quantities-view";
import type { PageProps } from "@/components/modules/module-page";
import { SectionCard } from "@/components/shared/section-card";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ConstructionPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const tab = params.tab === "quantities" ? "quantities" : "dashboard";
  const load = await loadConstruction(params);
  const href = (t: string) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && k !== "tab") q.set(k, v);
    if (t !== "dashboard") q.set("tab", t);
    return `?${q.toString()}`;
  };
  return (
    <ConstructionPageFrame title="Construction Management" description="Construction progress, quantities and productivity, manpower, workfront readiness, constraints and recovery — linked to the activities and WBS." load={load}>
      {(data) => (
        <>
          <nav aria-label="Construction views" className="flex gap-1 border-b pb-2">
            {[
              { key: "dashboard", label: "Dashboard" },
              { key: "quantities", label: `Quantities & Productivity (${data.quantities.length})` },
            ].map((t) => (
              <Link key={t.key} href={href(t.key)} scroll={false} aria-current={tab === t.key ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                {t.label}
              </Link>
            ))}
          </nav>
          {tab === "dashboard" ? (
            <ConstructionDashboard data={data} />
          ) : (
            <SectionCard title="Quantities & Productivity" description="Planned and installed quantities per activity (DI, Inch Dia, Ton, Meter, Lot, Nos, m3, Weld). Click a row to enter the daily quantity.">
              <QuantitiesView data={data} />
            </SectionCard>
          )}
        </>
      )}
    </ConstructionPageFrame>
  );
}
