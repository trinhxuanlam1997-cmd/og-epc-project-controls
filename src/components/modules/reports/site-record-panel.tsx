"use client";

import { CheckCircle2, Loader2, Lock, Plus, Save, Trash2, Unlock } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import type { ReportFilterOptions, SiteDay } from "@/lib/services/reporting/report-service";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useReportApi } from "./use-report-api";

type Num = "manhoursWorked" | "lti" | "recordable" | "firstAid" | "nearMiss" | "observations" | "toolboxTalks" | "permits";
const NUM_FIELDS: Array<[Num, string]> = [
  ["manhoursWorked", "Manhours worked"],
  ["lti", "LTI"],
  ["recordable", "Recordable injuries"],
  ["firstAid", "First aid cases"],
  ["nearMiss", "Near misses"],
  ["observations", "HSE observations"],
  ["toolboxTalks", "Toolbox talks"],
  ["permits", "Permits issued"],
];

function fromDay(day: SiteDay) {
  const r = day.record;
  return {
    weather: r?.weather ?? "",
    manhoursWorked: r ? String(r.manhoursWorked) : "",
    lti: r ? String(r.lti) : "0",
    recordable: r ? String(r.recordable) : "0",
    firstAid: r ? String(r.firstAid) : "0",
    nearMiss: r ? String(r.nearMiss) : "0",
    observations: r ? String(r.observations) : "0",
    toolboxTalks: r ? String(r.toolboxTalks) : "0",
    permits: r ? String(r.permits) : "0",
    hseRemarks: r?.hseRemarks ?? "",
    siteRemarks: r?.siteRemarks ?? "",
  };
}
const EMPTY_EQ = { type: "", description: "", contractorId: "", planned: "", onSite: "", working: "", breakdown: "0", hours: "", remarks: "" };

/**
 * Daily site record (HSE + equipment). Reports use CONFIRMED days only; a confirmed day is locked
 * (reopen: Planning Manager / Project Admin). Dates after the data date are refused.
 */
export function SiteRecordPanel({ projectId, day, dataDate, options, canEdit, canReopen }: { projectId: string; day: SiteDay; dataDate: string; options: ReportFilterOptions; canEdit: boolean; canReopen: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const api = useReportApi(projectId);
  const [f, setF] = useState(() => fromDay(day));
  const [eq, setEq] = useState(EMPTY_EQ);
  const [msg, setMsg] = useState<string | null>(null);
  const confirmed = day.record?.status === "CONFIRMED";
  const locked = confirmed || !canEdit;

  const goto = (date: string) => {
    const q = new URLSearchParams(params.toString());
    q.set("siteDate", date);
    router.push(`${pathname}?${q.toString()}`, { scroll: false });
  };
  const save = async () => {
    setMsg(null);
    const body: Record<string, unknown> = { reportDate: day.date, weather: f.weather || null, hseRemarks: f.hseRemarks || null, siteRemarks: f.siteRemarks || null };
    for (const [k] of NUM_FIELDS) body[k] = f[k] === "" ? 0 : Number(f[k]);
    if (await api.send("site-record", body)) setMsg("Saved as DRAFT. Confirm the day to use it in reports.");
  };
  const status = async (s: "CONFIRMED" | "DRAFT") => {
    setMsg(null);
    if (await api.send("site-status", { reportDate: day.date, status: s })) setMsg(s === "CONFIRMED" ? "Day confirmed and locked: it is now used by the reports." : "Day reopened as DRAFT: it is excluded from reports until confirmed again.");
  };
  const addEq = async () => {
    const ok = await api.send("equipment", {
      reportDate: day.date,
      type: eq.type,
      description: eq.description || null,
      contractorId: eq.contractorId || null,
      planned: Number(eq.planned || 0),
      onSite: Number(eq.onSite || 0),
      working: Number(eq.working || 0),
      breakdown: Number(eq.breakdown || 0),
      hours: eq.hours === "" ? null : Number(eq.hours),
      remarks: eq.remarks || null,
    });
    if (ok) setEq(EMPTY_EQ);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <Field label="Site date" htmlFor="s-date">
            <TextInput id="s-date" type="date" max={dataDate} value={day.date} onChange={(e) => e.target.value && goto(e.target.value)} />
          </Field>
        </div>
        <div className="flex items-center gap-2 pb-1">
          {day.record ? <StatusBadge label={day.record.status} health={confirmed ? "good" : "warning"} /> : <StatusBadge label="NOT ENTERED" health="neutral" />}
          {confirmed && day.record?.confirmedByName && (
            <span className="text-xs text-muted-foreground">
              Confirmed by {day.record.confirmedByName} · {day.record.confirmedAt?.slice(0, 16).replace("T", " ")}
            </span>
          )}
        </div>
        <div className="ml-auto flex flex-wrap gap-1 pb-1">
          {day.recent.map((r) => (
            <button key={r.date} type="button" onClick={() => goto(r.date)} className={`rounded border px-1.5 py-0.5 text-[11px] ${r.date === day.date ? "border-primary font-semibold" : ""} ${r.status === "CONFIRMED" ? "text-success" : "text-warning"}`} title={r.status}>
              {formatDate(r.date)}
            </button>
          ))}
        </div>
      </div>
      {!canEdit && <Notice tone="info">Your role can view but not enter daily site records (Project Control / Planning roles and Project Manager can enter them).</Notice>}
      {confirmed && <Notice tone="info">This day is confirmed and locked{canReopen ? "." : ": a Planning Manager or Project Admin can reopen it."}</Notice>}

      <fieldset disabled={locked || api.busy} className="space-y-3">
        <legend className="text-sm font-semibold text-primary">HSE information</legend>
        <div className="flex flex-wrap gap-2">
          <div className="w-56">
            <Field label="Weather" htmlFor="s-weather">
              <TextInput id="s-weather" value={f.weather} maxLength={200} onChange={(e) => setF({ ...f, weather: e.target.value })} />
            </Field>
          </div>
          {NUM_FIELDS.map(([k, label]) => (
            <div key={k} className="w-32">
              <Field label={label} htmlFor={`s-${k}`}>
                <TextInput id={`s-${k}`} type="number" min={0} step={k === "manhoursWorked" ? "0.5" : "1"} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
              </Field>
            </div>
          ))}
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <Field label="HSE remarks" htmlFor="s-hse">
            <TextInput id="s-hse" value={f.hseRemarks} maxLength={2000} onChange={(e) => setF({ ...f, hseRemarks: e.target.value })} />
          </Field>
          <Field label="Site remarks" htmlFor="s-site">
            <TextInput id="s-site" value={f.siteRemarks} maxLength={2000} onChange={(e) => setF({ ...f, siteRemarks: e.target.value })} />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button type="button" onClick={save}>
            {api.busy ? <Loader2 className="animate-spin" /> : <Save />} Save draft
          </Button>
          {day.record && !confirmed && (
            <Button type="button" variant="outline" onClick={() => status("CONFIRMED")}>
              <CheckCircle2 /> Confirm day
            </Button>
          )}
        </div>
      </fieldset>
      {confirmed && canReopen && (
        <Button type="button" variant="outline" onClick={() => status("DRAFT")} disabled={api.busy}>
          <Unlock /> Reopen day
        </Button>
      )}

      <div className="space-y-2">
        <h3 className="flex items-center gap-1 text-sm font-semibold text-primary">Equipment {locked && <Lock className="size-3.5 text-muted-foreground" />}</h3>
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 pr-2">Type</th>
              <th className="pr-2">Description</th>
              <th className="pr-2">Contractor</th>
              <th className="pr-2 text-right">Planned</th>
              <th className="pr-2 text-right">On site</th>
              <th className="pr-2 text-right">Working</th>
              <th className="pr-2 text-right">Breakdown</th>
              <th className="pr-2 text-right">Hours</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {day.equipment.map((e) => (
              <tr key={e.id} className="border-b">
                <td className="py-1 pr-2">{e.type}</td>
                <td className="pr-2 text-xs">{e.description ?? "—"}</td>
                <td className="pr-2 text-xs">{options.contractors.find((c) => c.id === e.contractorId)?.code ?? "—"}</td>
                <td className="pr-2 text-right tabular-nums">{e.planned}</td>
                <td className="pr-2 text-right tabular-nums">{e.onSite}</td>
                <td className="pr-2 text-right tabular-nums">{e.working}</td>
                <td className="pr-2 text-right tabular-nums">{e.breakdown}</td>
                <td className="pr-2 text-right tabular-nums">{e.hours ?? "—"}</td>
                <td>
                  {!locked && (
                    <Button size="sm" variant="ghost" aria-label={`Delete ${e.type}`} onClick={() => api.send("equipment", { id: e.id }, "DELETE")}>
                      <Trash2 />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {day.equipment.length === 0 && (
              <tr>
                <td colSpan={9} className="py-2 text-xs text-muted-foreground">
                  No equipment recorded for this day.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {!locked && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-44">
              <Field label="Equipment type" htmlFor="e-type">
                <TextInput id="e-type" value={eq.type} onChange={(e) => setEq({ ...eq, type: e.target.value })} placeholder="e.g. Mobile crane" />
              </Field>
            </div>
            <div className="w-40">
              <Field label="Description" htmlFor="e-desc">
                <TextInput id="e-desc" value={eq.description} onChange={(e) => setEq({ ...eq, description: e.target.value })} />
              </Field>
            </div>
            <div className="w-40">
              <Field label="Contractor" htmlFor="e-con">
                <NativeSelect id="e-con" value={eq.contractorId} onChange={(e) => setEq({ ...eq, contractorId: e.target.value })}>
                  <option value="">— None —</option>
                  {options.contractors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            {(["planned", "onSite", "working", "breakdown", "hours"] as const).map((k) => (
              <div key={k} className="w-24">
                <Field label={{ planned: "Planned", onSite: "On site", working: "Working", breakdown: "Breakdown", hours: "Hours" }[k]} htmlFor={`e-${k}`}>
                  <TextInput id={`e-${k}`} type="number" min={0} step={k === "hours" ? "0.5" : "1"} value={eq[k]} onChange={(e) => setEq({ ...eq, [k]: e.target.value })} />
                </Field>
              </div>
            ))}
            <Button type="button" variant="outline" onClick={addEq} disabled={api.busy || !eq.type.trim()}>
              <Plus /> Add
            </Button>
          </div>
        )}
      </div>
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {msg && <Notice tone="success">{msg}</Notice>}
    </div>
  );
}
