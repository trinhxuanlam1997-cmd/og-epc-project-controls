import { ModulePage, type PageProps } from "@/components/modules/module-page";
import { PhaseProgressView } from "@/components/modules/phase-progress-view";
import { buildPhaseView } from "@/lib/services/analytics-service";

export default function ProcurementPage({ searchParams }: PageProps) {
  return (
    <ModulePage
      slug="procurement"
      searchParams={searchParams}
      render={(ctx) => (
        <PhaseProgressView
          slug="procurement"
          view={buildPhaseView(ctx.dataset, "PROCUREMENT", ctx.reportingDate)}
          reportingDate={ctx.reportingDate}
        />
      )}
    />
  );
}
