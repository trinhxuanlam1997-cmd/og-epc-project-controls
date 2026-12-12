import { ModulePage, type PageProps } from "@/components/modules/module-page";
import { ModuleScopeNote } from "@/components/modules/module-scope-note";
import { SectionCard } from "@/components/shared/section-card";
import { GroupProgressTable } from "@/components/tables/group-progress-table";
import { diffDays } from "@/lib/domain/dates";
import { formatDate, formatNumber } from "@/lib/format";
import { buildProjectInformationView } from "@/lib/services/analytics-service";

export default function ProjectInformationPage({ searchParams }: PageProps) {
  return (
    <ModulePage
      slug="project-information"
      searchParams={searchParams}
      render={(ctx) => {
        const { project } = ctx.dataset;
        const view = buildProjectInformationView(ctx.dataset, ctx.reportingDate);
        const facts: [string, string][] = [
          ["Project code", project.code],
          ["Project name", project.name],
          ["Client", project.client],
          ["Location", project.location],
          ["Contract type", project.contractType],
          ["Start date", formatDate(project.startDate)],
          ["Baseline finish", formatDate(project.plannedFinishDate)],
          ["Duration", `${formatNumber(Math.round(diffDays(project.startDate, project.plannedFinishDate) / 7))} weeks`],
          ["Latest data date", formatDate(project.dataDate)],
          ["Schedule activities", formatNumber(view.activityCount)],
          ["Milestones", formatNumber(view.milestoneCount)],
          ["Total budget man-hours", formatNumber(view.totalManhours)],
        ];
        return (
          <div className="space-y-4">
            <div className="grid gap-4 xl:grid-cols-3">
              <SectionCard title="Project Details" description={project.description} className="xl:col-span-2">
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                  {facts.map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3 border-b border-dashed py-1">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="text-right font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
              </SectionCard>
              <SectionCard title="Areas / Units">
                <ul className="space-y-1.5 text-sm">
                  {project.areas.map((a) => (
                    <li key={a.code} className="flex gap-3">
                      <span className="w-14 font-mono text-xs text-muted-foreground">{a.code}</span>
                      <span>{a.name}</span>
                    </li>
                  ))}
                </ul>
              </SectionCard>
            </div>
            <SectionCard title="Discipline Weighting" description="Weight = share of total budget man-hours; progress at reporting date">
              <GroupProgressTable groups={view.disciplineWeights} groupLabel="Discipline" />
            </SectionCard>
            <SectionCard title="Area Weighting">
              <GroupProgressTable groups={view.areaWeights} groupLabel="Area" />
            </SectionCard>
            <ModuleScopeNote slug="project-information" />
          </div>
        );
      }}
    />
  );
}
