import type { Health } from "@/lib/domain/kpis";
import { cn } from "@/lib/utils";
import { HEALTH_STYLES } from "./health";

export function StatusBadge({ label, health }: { label: string; health: Health }) {
  const style = HEALTH_STYLES[health];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", style.bg, style.text)}>
      <span className={cn("size-1.5 rounded-full", style.dot)} aria-hidden />
      {label}
    </span>
  );
}
