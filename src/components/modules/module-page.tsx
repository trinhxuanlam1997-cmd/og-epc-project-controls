import type { ReactNode } from "react";
import { NoData } from "@/components/shared/no-data";
import { PageHeader } from "@/components/shared/page-header";
import { SampleDataNotice } from "@/components/shared/sample-data-notice";
import { getModule } from "@/config/navigation";
import type { SearchParamsRecord } from "@/lib/navigation/selection";
import { getReportingContext, type ReportingContext } from "@/lib/services/context-service";

/** Standard module page frame: resolves project/date from the URL, renders header, notice and content. */
export async function ModulePage({
  slug,
  searchParams,
  render,
}: {
  slug: string;
  searchParams: Promise<SearchParamsRecord>;
  render: (ctx: ReportingContext) => ReactNode;
}) {
  const moduleDef = getModule(slug);
  const ctx = await getReportingContext(await searchParams);

  return (
    <div className="space-y-4">
      <PageHeader
        title={moduleDef.title}
        description={moduleDef.description}
        project={ctx?.dataset.project}
        reportingDate={ctx?.reportingDate}
      />
      {ctx?.dataSourceKind === "sample" && <SampleDataNotice />}
      {ctx ? render(ctx) : <NoData message="This module is not connected to database data yet (planned phase). It shows SAMPLE DATA only for the sample projects." />}
    </div>
  );
}

export interface PageProps {
  searchParams: Promise<SearchParamsRecord>;
}
