import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Finding } from "@/lib/domain/progress-engine/types";

export function FindingsTable({ findings, limit = 300 }: { findings: Finding[]; limit?: number }) {
  if (findings.length === 0) return <p className="text-sm text-muted-foreground">No findings.</p>;
  return (
    <div className="max-h-96 overflow-auto rounded-md border">
      <Table>
        <TableHeader className="sticky top-0 bg-card">
          <TableRow>
            <TableHead>Severity</TableHead>
            <TableHead>Activity / group</TableHead>
            <TableHead>Rule</TableHead>
            <TableHead className="min-w-80">Message</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {findings.slice(0, limit).map((f, i) => (
            <TableRow key={`${f.code}-${f.activityId ?? f.groupKey ?? ""}-${i}`}>
              <TableCell>
                <Badge className={f.severity === "ERROR" ? "bg-critical text-white" : "bg-warning text-white"}>{f.severity}</Badge>
              </TableCell>
              <TableCell className="whitespace-nowrap">{f.activityId ?? f.groupKey ?? "—"}</TableCell>
              <TableCell className="font-mono text-xs">{f.code}</TableCell>
              <TableCell className="text-xs whitespace-normal">{f.message}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {findings.length > limit && <p className="p-2 text-xs text-muted-foreground">{findings.length - limit} more not shown.</p>}
    </div>
  );
}
