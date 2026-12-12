import { ModulePage, type PageProps } from "@/components/modules/module-page";
import { PhaseProgressView } from "@/components/modules/phase-progress-view";
import { buildPhaseView } from "@/lib/services/analytics-service";

export default function PreCommissioningPage({ searchParams }: PageProps) {
  return (
    <ModulePage
      slug="pre-commissioning"
      searchParams={searchParams}
      render={(ctx) => (
        <PhaseProgressView
          slug="pre-commissioning"
          view={buildPhaseView(ctx.dataset, "PRE_COMMISSIONING", ctx.reportingDate)}
          reportingDate={ctx.reportingDate}
        />
      )}
    />
  );
}
