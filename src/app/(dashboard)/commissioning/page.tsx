import { ModulePage, type PageProps } from "@/components/modules/module-page";
import { PhaseProgressView } from "@/components/modules/phase-progress-view";
import { buildPhaseView } from "@/lib/services/analytics-service";

export default function CommissioningPage({ searchParams }: PageProps) {
  return (
    <ModulePage
      slug="commissioning"
      searchParams={searchParams}
      render={(ctx) => (
        <PhaseProgressView
          slug="commissioning"
          view={buildPhaseView(ctx.dataset, "COMMISSIONING", ctx.reportingDate)}
          reportingDate={ctx.reportingDate}
        />
      )}
    />
  );
}
