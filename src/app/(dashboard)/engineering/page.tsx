import { ModulePage, type PageProps } from "@/components/modules/module-page";
import { PhaseProgressView } from "@/components/modules/phase-progress-view";
import { buildPhaseView } from "@/lib/services/analytics-service";

export default function EngineeringPage({ searchParams }: PageProps) {
  return (
    <ModulePage
      slug="engineering"
      searchParams={searchParams}
      render={(ctx) => (
        <PhaseProgressView
          slug="engineering"
          view={buildPhaseView(ctx.dataset, "ENGINEERING", ctx.reportingDate)}
          reportingDate={ctx.reportingDate}
        />
      )}
    />
  );
}
