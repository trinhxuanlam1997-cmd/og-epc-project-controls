import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusBadge } from "@/components/shared/status-badge";
import { activityHealth, floatHealth } from "@/components/shared/status-mappings";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ActivitySnapshot } from "@/lib/domain/activity-snapshot";
import { formatDate, formatSignedPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Activity table (baseline vs current). Used for critical activities and full schedule listings.
 * `compact` hides baseline start/current start columns.
 */
export function ActivityTable({
  rows,
  compact = false,
  emptyMessage = "No activities.",
}: {
  rows: ActivitySnapshot[];
  compact?: boolean;
  emptyMessage?: string;
}) {
  return (
    <div className="overflow-x-auto">
      <Table className="text-xs">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead className="h-8">Activity ID</TableHead>
            <TableHead className="h-8">Activity Name</TableHead>
            <TableHead className="h-8">Discipline</TableHead>
            {!compact && <TableHead className="h-8">BL Start</TableHead>}
            <TableHead className="h-8">BL Finish</TableHead>
            {!compact && <TableHead className="h-8">Cur. Start</TableHead>}
            <TableHead className="h-8">Cur. Finish</TableHead>
            <TableHead className="h-8 text-right">TF (d)</TableHead>
            <TableHead className="h-8">Actual %</TableHead>
            <TableHead className="h-8 text-right">Var.</TableHead>
            <TableHead className="h-8">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={compact ? 9 : 11} className="py-6 text-center text-muted-foreground">
                {emptyMessage}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((s) => (
              <TableRow key={s.activity.id}>
                <TableCell className="font-mono whitespace-nowrap">{s.activity.id}</TableCell>
                <TableCell className="max-w-[22rem] truncate" title={s.activity.name}>
                  {s.activity.name}
                </TableCell>
                <TableCell>{s.activity.discipline}</TableCell>
                {!compact && <TableCell className="whitespace-nowrap">{formatDate(s.activity.plannedStart)}</TableCell>}
                <TableCell className="whitespace-nowrap">{formatDate(s.activity.plannedFinish)}</TableCell>
                {!compact && <TableCell className="whitespace-nowrap">{formatDate(s.activity.currentStart)}</TableCell>}
                <TableCell className={cn("whitespace-nowrap", s.finishVarianceDays > 0 && "text-critical")}>
                  {formatDate(s.activity.currentFinish)}
                </TableCell>
                <TableCell className="text-right">
                  <StatusBadge label={String(s.totalFloat)} health={floatHealth(s.totalFloat)} />
                </TableCell>
                <TableCell>
                  <ProgressBar value={s.actualPercent} />
                </TableCell>
                <TableCell className={cn("text-right tabular-nums", s.variance < 0 ? "text-critical" : "text-success")}>
                  {formatSignedPercent(s.variance)}
                </TableCell>
                <TableCell>
                  <StatusBadge label={s.isCritical ? `${s.status} · Critical` : s.status} health={activityHealth(s)} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
