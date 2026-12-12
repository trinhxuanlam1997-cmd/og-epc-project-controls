import { StatusBadge } from "@/components/shared/status-badge";
import { CONSTRAINT_HEALTH } from "@/components/shared/status-mappings";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import type { ConstraintRow } from "@/lib/services/analytics-service";

export function ConstraintTable({ rows }: { rows: ConstraintRow[] }) {
  return (
    <div className="overflow-x-auto">
      <Table className="text-xs">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead className="h-8">ID</TableHead>
            <TableHead className="h-8">Constraint</TableHead>
            <TableHead className="h-8">Category</TableHead>
            <TableHead className="h-8">Discipline</TableHead>
            <TableHead className="h-8">Area</TableHead>
            <TableHead className="h-8">Owner</TableHead>
            <TableHead className="h-8">Raised</TableHead>
            <TableHead className="h-8">Required</TableHead>
            <TableHead className="h-8">Closed</TableHead>
            <TableHead className="h-8">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={10} className="py-6 text-center text-muted-foreground">
                No constraints raised by this reporting date.
              </TableCell>
            </TableRow>
          ) : (
            rows.map(({ constraint: c, areaName, status }) => (
              <TableRow key={c.id}>
                <TableCell className="font-mono whitespace-nowrap">{c.id}</TableCell>
                <TableCell className="max-w-[20rem] truncate" title={c.title}>
                  {c.title}
                </TableCell>
                <TableCell>{c.category}</TableCell>
                <TableCell>{c.discipline}</TableCell>
                <TableCell className="whitespace-nowrap">{areaName}</TableCell>
                <TableCell className="whitespace-nowrap">{c.owner}</TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(c.raisedDate)}</TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(c.requiredDate)}</TableCell>
                <TableCell className="whitespace-nowrap">{status === "Closed" ? formatDate(c.closedDate) : "—"}</TableCell>
                <TableCell>
                  <StatusBadge label={status} health={CONSTRAINT_HEALTH[status]} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
