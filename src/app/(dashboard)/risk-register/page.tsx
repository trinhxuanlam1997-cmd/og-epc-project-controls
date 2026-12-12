import { ModulePage, type PageProps } from "@/components/modules/module-page";
import { PlannedModuleView } from "@/components/modules/planned-module-view";

export default function RiskRegisterPage({ searchParams }: PageProps) {
  return (
    <ModulePage
      slug="risk-register"
      searchParams={searchParams}
      render={(ctx) => (
        <PlannedModuleView
          slug="risk-register"
          ctx={ctx}
          intro="The schedule risk register (probability, impact, mitigation, owner) is delivered in Phase 8. Current delay indicators from the sample schedule are available now."
          related={["critical-path", "constraint-register", "executive-summary"]}
        />
      )}
    />
  );
}
