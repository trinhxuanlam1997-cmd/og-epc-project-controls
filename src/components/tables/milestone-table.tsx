import { StatusBadge } from "@/components/shared/status-badge";
import { MILESTONE_HEALTH } from "@/components/shared/status-mappings";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PHASE_LABELS } from "@/lib/constants/project-controls";
import type { MilestoneSnapshot } from "@/lib/domain/milestones";
import { formatDate, formatSignedNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export function MilestoneTable({ rows }: { rows: MilestoneSnapshot[] }) {
  return (
    <div className="overflow-x-auto">
      <Table className="text-xs">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead className="h-8">Milestone</TableHead>
            <TableHead className="h-8">Phase</TableHead>
            <TableHead className="h-8">Baseline</TableHead>
            <TableHead className="h-8">Actual / Forecast</TableHead>
            <TableHead className="h-8 text-right">Var. (d)</TableHead>
            <TableHead className="h-8">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                No milestones for this selection.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((m) => (
              <TableRow key={m.milestone.id}>
                <TableCell className="font-medium">{m.milestone.name}</TableCell>
                <TableCell>{PHASE_LABELS[m.milestone.phase]}</TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(m.milestone.baselineDate)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {m.actualDate ? (
                    <>
                      {formatDate(m.actualDate)} <span className="text-muted-foreground">(A)</span>
                    </>
                  ) : (
                    <>
                      {formatDate(m.forecastDate)} <span className="text-muted-foreground">(F)</span>
                    </>
                  )}
                </TableCell>
                <TableCell className={cn("text-right tabular-nums", m.varianceDays > 0 ? "text-critical" : "text-success")}>
                  {formatSignedNumber(m.varianceDays)}
                </TableCell>
                <TableCell>
                  <StatusBadge label={m.status} health={MILESTONE_HEALTH[m.status]} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
