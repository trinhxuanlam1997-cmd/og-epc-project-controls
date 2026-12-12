"use client";

import { FileSpreadsheet, FilePlus2, Loader2, Printer, RotateCcw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { DASHBOARD_PARAMS } from "@/lib/services/dashboard/dashboard-params";
import { REPORT_PARAMS } from "@/lib/services/reporting/report-params";
import type { ReportFilterOptions } from "@/lib/services/reporting/report-service";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useReportApi } from "./use-report-api";

const KINDS = [
  { key: "DAILY", label: "Daily Report" },
  { key: "WEEKLY", label: "Weekly Report" },
  { key: "MONTHLY", label: "Monthly Report" },
] as const;
const AREA_TYPE: Record<string, string> = { ZONE: "Zone", UNIT: "Unit", MODULE: "Module", AREA: "Area" };

/** Report type, reporting period and scope filters (kept in the URL) + export / generate actions. */
export function ReportControls({ projectId, dataDate, options, canPrepare, periodLabel }: { projectId: string; dataDate: string; options: ReportFilterOptions; canPrepare: boolean; periodLabel: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const api = useReportApi(projectId);
  const [comments, setComments] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const v = (k: string) => params.get(k) ?? "";
  const kind = (v(REPORT_PARAMS.kind) || "WEEKLY").toUpperCase();
  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    next.delete(REPORT_PARAMS.revision);
    for (const [k, val] of Object.entries(changes)) {
      if (val) next.set(k, val);
      else next.delete(k);
    }
    setCreated(null);
    startTransition(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
  };
  const previewQs = () => {
    const q = new URLSearchParams(params.toString());
    q.delete(REPORT_PARAMS.revision);
    q.delete("view");
    return q.toString();
  };
  const filtered = [DASHBOARD_PARAMS.discipline, DASHBOARD_PARAMS.area, DASHBOARD_PARAMS.contractor, REPORT_PARAMS.periodEnd].some((k) => v(k));

  const generate = async () => {
    const r = await api.send<{ id: string; revision: number }>("generate", {
      kind,
      dataDate,
      periodEnd: v(REPORT_PARAMS.periodEnd) || dataDate,
      disciplineId: v(DASHBOARD_PARAMS.discipline) || null,
      areaId: v(DASHBOARD_PARAMS.area) || null,
      contractorId: v(DASHBOARD_PARAMS.contractor) || null,
      comments: comments || null,
    });
    if (r) {
      setComments("");
      setCreated(`Revision ${r.revision} created as DRAFT. It must be reviewed (Planning Manager) and approved (Project Manager / Director) by other users before it is issued.`);
      const next = new URLSearchParams(params.toString());
      next.set(REPORT_PARAMS.revision, r.id);
      next.delete("view");
      router.push(`${pathname}?${next.toString()}`, { scroll: false });
    }
  };

  return (
    <div className="space-y-2">
      <div role="tablist" aria-label="Report type" className="flex flex-wrap gap-1">
        {KINDS.map((k) => (
          <button key={k.key} type="button" role="tab" aria-selected={kind === k.key} onClick={() => set({ [REPORT_PARAMS.kind]: k.key === "WEEKLY" ? "" : k.key })} className={cn("rounded-md border px-4 py-1.5 text-sm font-semibold", kind === k.key ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground")}>
            {k.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 shadow-xs">
        <div className="w-40">
          <Field label="Period ending" hint={periodLabel} htmlFor="r-end">
            <TextInput id="r-end" type="date" max={dataDate} value={v(REPORT_PARAMS.periodEnd) || dataDate} onChange={(e) => set({ [REPORT_PARAMS.periodEnd]: e.target.value === dataDate ? "" : e.target.value })} />
          </Field>
        </div>
        <div className="w-44">
          <Field label="Discipline" htmlFor="r-disc">
            <NativeSelect id="r-disc" value={v(DASHBOARD_PARAMS.discipline)} onChange={(e) => set({ [DASHBOARD_PARAMS.discipline]: e.target.value })} disabled={options.disciplines.length === 0}>
              <option value="">All disciplines</option>
              {options.disciplines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-56">
          <Field label="Area" htmlFor="r-area">
            <NativeSelect id="r-area" value={v(DASHBOARD_PARAMS.area)} onChange={(e) => set({ [DASHBOARD_PARAMS.area]: e.target.value })} disabled={options.areas.length === 0}>
              <option value="">All areas</option>
              {options.areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {"\u00a0\u00a0".repeat(a.depth)}
                  {AREA_TYPE[a.type] ?? a.type}: {a.code} {a.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-48">
          <Field label="Contractor" htmlFor="r-con">
            <NativeSelect id="r-con" value={v(DASHBOARD_PARAMS.contractor)} onChange={(e) => set({ [DASHBOARD_PARAMS.contractor]: e.target.value })} disabled={options.contractors.length === 0}>
              <option value="">All contractors</option>
              {options.contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                  {c.name !== c.code ? ` – ${c.name}` : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {filtered && (
          <Button type="button" variant="ghost" size="sm" onClick={() => set({ [DASHBOARD_PARAMS.discipline]: "", [DASHBOARD_PARAMS.area]: "", [DASHBOARD_PARAMS.contractor]: "", [REPORT_PARAMS.periodEnd]: "" })}>
            <RotateCcw /> Reset
          </Button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-muted-foreground">Preview:</span>
          <Button asChild variant="outline" size="sm">
            <a href={`/api/reports/export?${previewQs()}`}>
              <FileSpreadsheet /> Excel
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`/report-print?${previewQs()}&print=1`} target="_blank" rel="noopener">
              <Printer /> PDF / Print
            </a>
          </Button>
        </div>
      </div>
      {canPrepare && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed bg-card p-3">
          <div className="min-w-64 flex-1">
            <Field label="Preparer comments (optional)" htmlFor="r-comments">
              <TextInput id="r-comments" value={comments} maxLength={4000} onChange={(e) => setComments(e.target.value)} placeholder="e.g. Week 48 progress report" />
            </Field>
          </div>
          <Button type="button" onClick={generate} disabled={api.busy}>
            {api.busy ? <Loader2 className="animate-spin" /> : <FilePlus2 />} Generate revision
          </Button>
          <p className="w-full text-[11px] text-muted-foreground">Generating freezes the current figures (confirmed data only) as a new DRAFT revision with Prepared By = you. Revision numbers increase per report type, period and scope.</p>
        </div>
      )}
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {created && <Notice tone="success">{created}</Notice>}
      {pending && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" /> Building report…
        </div>
      )}
    </div>
  );
}
