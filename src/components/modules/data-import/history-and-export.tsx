"use client";

import { Download, FileDown, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EXPORT_REPORTS } from "@/lib/exporters/export-reports";
import { IMPORT_MODES } from "@/lib/importers/import-types";
import { formatDate } from "@/lib/format";
import { fetchBatches } from "./api";
import { Field, Notice, TextInput } from "./controls";
import type { ImportBatchSummary } from "./types";

const STATUS_STYLE: Record<string, string> = {
  COMMITTED: "bg-success text-white",
  FAILED: "bg-critical text-white",
  ROLLED_BACK: "bg-critical text-white",
};

export function ImportHistory({ projectId, refreshKey }: { projectId: string; refreshKey: number }) {
  const [batches, setBatches] = useState<ImportBatchSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setBatches(await fetchBatches(projectId));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectId]);

  useEffect(() => {
    let active = true;
    fetchBatches(projectId)
      .then((b) => active && (setBatches(b), setError(null)))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [projectId, refreshKey]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!batches) return <p className="text-sm text-muted-foreground">Loading import history…</p>;
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={load}>
          <RefreshCw /> Refresh
        </Button>
      </div>
      {batches.length === 0 ? (
        <p className="text-sm text-muted-foreground">No imports yet for this project.</p>
      ) : (
        <div className="max-h-[420px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 bg-card">
              <TableRow>
                <TableHead>Import Batch ID</TableHead>
                <TableHead>Imported At (UTC)</TableHead>
                <TableHead>Imported By</TableHead>
                <TableHead>File Name</TableHead>
                <TableHead>Import Type</TableHead>
                <TableHead>Data Date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Errors</TableHead>
                <TableHead className="text-right">Warnings</TableHead>
                <TableHead>Report</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {batches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-mono text-xs" title={b.id}>
                    {b.id.slice(0, 8)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{b.importedAt.replace("T", " ").slice(0, 16)}</TableCell>
                  <TableCell className="whitespace-nowrap">{b.importedBy ?? "—"}</TableCell>
                  <TableCell className="max-w-56 truncate" title={b.fileName ?? ""}>
                    {b.fileName ?? "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{IMPORT_MODES.find((m) => m.mode === b.mode)?.label ?? b.target}</TableCell>
                  <TableCell className="whitespace-nowrap">{b.dataDate ? formatDate(b.dataDate) : "—"}</TableCell>
                  <TableCell>
                    <Badge className={STATUS_STYLE[b.status] ?? ""} variant={STATUS_STYLE[b.status] ? "default" : "secondary"} title={b.errorMessage ?? ""}>
                      {b.status.replace("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{b.totalRows}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.errorCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.warningCount}</TableCell>
                  <TableCell>
                    {b.status !== "PENDING" && (
                      <a className="inline-flex items-center gap-1 text-xs font-medium text-primary underline" href={`/api/import/error-report?batch=${b.id}`}>
                        <FileDown className="size-3" /> .xlsx
                      </a>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export function ExportPanel({ projectId, defaultDate }: { projectId: string; defaultDate: string | null }) {
  const [date, setDate] = useState(defaultDate ?? "");
  const query = (report: string) => `/api/export/${report}?project=${encodeURIComponent(projectId)}${date ? `&date=${date}` : ""}`;
  return (
    <div className="space-y-3">
      <div className="w-52">
        <Field label="Data Date for the export" hint="Progress Update and Milestone status use this date." htmlFor="export-date">
          <TextInput id="export-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {EXPORT_REPORTS.map((r) => (
          <a
            key={r.report}
            href={query(r.report)}
            className="group flex flex-col gap-1 rounded-lg border bg-background p-3 transition-colors hover:border-primary/60"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Download className="size-4" /> {r.label}
            </span>
            <span className="text-xs text-muted-foreground">{r.description}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
