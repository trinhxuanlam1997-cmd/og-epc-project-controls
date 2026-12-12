import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { GroupProgress } from "@/lib/domain/grouping";
import { formatNumber, formatPercent, formatSignedPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

export function GroupProgressTable({ groups, groupLabel }: { groups: GroupProgress[]; groupLabel: string }) {
  return (
    <div className="overflow-x-auto">
      <Table className="text-xs">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead className="h-8">{groupLabel}</TableHead>
            <TableHead className="h-8 text-right">Activities</TableHead>
            <TableHead className="h-8 text-right">Budget MH</TableHead>
            <TableHead className="h-8 text-right">Weight</TableHead>
            <TableHead className="h-8 text-right">Planned</TableHead>
            <TableHead className="h-8 text-right">Actual</TableHead>
            <TableHead className="h-8 text-right">Variance</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((g) => (
            <TableRow key={g.key}>
              <TableCell className="font-medium">{g.key}</TableCell>
              <TableCell className="text-right tabular-nums">{g.activityCount}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(g.weight)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatPercent(g.weightShare)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatPercent(g.planned)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatPercent(g.actual)}</TableCell>
              <TableCell className={cn("text-right tabular-nums", g.variance < 0 ? "text-critical" : "text-success")}>
                {formatSignedPercent(g.variance)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
