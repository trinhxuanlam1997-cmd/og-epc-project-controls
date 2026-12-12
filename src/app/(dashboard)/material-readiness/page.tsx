import { ModulePage, type PageProps } from "@/components/modules/module-page";
import { PlannedModuleView } from "@/components/modules/planned-module-view";

export default function MaterialReadinessPage({ searchParams }: PageProps) {
  return (
    <ModulePage
      slug="material-readiness"
      searchParams={searchParams}
      render={(ctx) => (
        <PlannedModuleView
          slug="material-readiness"
          ctx={ctx}
          intro="Material readiness compares material take-off, receipts and need dates per work package. Data entry and calculations are delivered in Phase 7; procurement progress from the sample schedule is available now."
          related={["procurement", "construction", "constraint-register"]}
        />
      )}
    />
  );
}
