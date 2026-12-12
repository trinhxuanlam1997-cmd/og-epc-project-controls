import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SectionCard } from "@/components/shared/section-card";
import { getModule } from "@/config/navigation";
import { selectionQuery } from "@/lib/navigation/selection";
import type { ReportingContext } from "@/lib/services/context-service";
import { ModuleScopeNote } from "./module-scope-note";

/**
 * Page body for modules whose data entry/calculation is delivered in a later phase.
 * Shows the planned scope plus links to modules that already display related sample data.
 */
export function PlannedModuleView({
  slug,
  ctx,
  intro,
  related = [],
  children,
}: {
  slug: string;
  ctx: ReportingContext;
  intro: string;
  related?: string[];
  children?: ReactNode;
}) {
  const query = selectionQuery({ projectId: ctx.dataset.project.id, reportingDate: ctx.reportingDate });
  return (
    <div className="space-y-4">
      <ModuleScopeNote slug={slug} intro={intro} />
      {children}
      {related.length > 0 && (
        <SectionCard title="Related information available now">
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {related.map((r) => {
              const m = getModule(r);
              const Icon = m.icon;
              return (
                <li key={r}>
                  <Link
                    href={`/${m.slug}${query}`}
                    className="flex items-start gap-3 rounded-md border p-3 hover:border-primary/40 hover:bg-accent"
                  >
                    <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-primary">{m.title}</span>
                      <span className="block text-xs text-muted-foreground">{m.description}</span>
                    </span>
                    <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}
