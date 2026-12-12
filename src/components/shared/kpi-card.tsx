import type { LucideIcon } from "lucide-react";
import type { Health } from "@/lib/domain/kpis";
import { cn } from "@/lib/utils";
import { HEALTH_STYLES } from "./health";

export function KpiCard({
  label,
  value,
  detail,
  health = "neutral",
  icon: Icon,
}: {
  label: string;
  value: string;
  detail?: string;
  health?: Health;
  icon?: LucideIcon;
}) {
  const style = HEALTH_STYLES[health];
  return (
    <div className={cn("rounded-lg border border-l-4 bg-card px-4 py-3 shadow-xs", style.border)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
        {Icon && <Icon className={cn("size-4", style.text)} aria-hidden />}
      </div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", health === "neutral" ? "text-foreground" : style.text)}>
        {value}
      </div>
      {detail && <div className="mt-0.5 text-xs text-muted-foreground">{detail}</div>}
    </div>
  );
}
