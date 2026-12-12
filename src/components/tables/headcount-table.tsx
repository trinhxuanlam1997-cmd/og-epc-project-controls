import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { GroupHeadcount } from "@/lib/domain/manpower";
import { formatNumber, formatSignedNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export function HeadcountTable({ rows }: { rows: GroupHeadcount[] }) {
  const total = rows.reduce((acc, r) => ({ planned: acc.planned + r.planned, current: acc.current + r.current }), { planned: 0, current: 0 });
  return (
    <div className="overflow-x-auto">
      <Table className="text-xs">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead className="h-8">Discipline</TableHead>
            <TableHead className="h-8 text-right">Planned</TableHead>
            <TableHead className="h-8 text-right">Actual</TableHead>
            <TableHead className="h-8 text-right">Variance</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell className="font-medium">{r.key}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(r.planned)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(r.current)}</TableCell>
              <TableCell className={cn("text-right tabular-nums", r.variance < 0 ? "text-critical" : r.variance > 0 ? "text-success" : "")}>
                {formatSignedNumber(r.variance)}
              </TableCell>
            </TableRow>
          ))}
          <TableRow className="bg-muted/40 font-semibold">
            <TableCell>Total</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(total.planned)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(total.current)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatSignedNumber(total.current - total.planned)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}
