import { formatDate } from "@/lib/format";
import type { IsoDate, Project } from "@/lib/types/project";

export function PageHeader({
  title,
  description,
  project,
  reportingDate,
}: {
  title: string;
  description: string;
  project?: Project;
  reportingDate?: IsoDate;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-primary">{title}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      {project && reportingDate && (
        <div className="text-right text-xs text-muted-foreground">
          <div className="font-medium text-foreground">
            {project.code} · {project.name}
          </div>
          <div>
            Reporting date: <span className="font-medium text-foreground">{formatDate(reportingDate)}</span> · Data date:{" "}
            {formatDate(project.dataDate)}
          </div>
        </div>
      )}
    </div>
  );
}
