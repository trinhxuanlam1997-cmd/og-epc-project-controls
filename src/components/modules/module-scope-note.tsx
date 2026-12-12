import { CalendarClock } from "lucide-react";
import { getModule } from "@/config/navigation";

/** States what this module shows today and what is planned for later phases. */
export function ModuleScopeNote({ slug, intro }: { slug: string; intro?: string }) {
  const m = getModule(slug);
  return (
    <section className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-primary">
        <CalendarClock className="size-4" aria-hidden />
        Planned module scope — {m.plannedPhase}
      </div>
      {intro && <p className="mt-1 text-xs text-muted-foreground">{intro}</p>}
      <ul className="mt-2 grid gap-1 text-xs text-foreground sm:grid-cols-2">
        {m.scope.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
