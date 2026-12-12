import { clampPercent } from "@/lib/domain/progress";
import { formatPercent } from "@/lib/format";

/** Compact inline progress bar for table cells. */
export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full bg-primary" style={{ width: `${clampPercent(value)}%` }} />
      </div>
      <span className="w-12 text-right tabular-nums">{formatPercent(value)}</span>
    </div>
  );
}
