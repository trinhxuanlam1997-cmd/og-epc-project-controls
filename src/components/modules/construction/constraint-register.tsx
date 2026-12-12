"use client";

import { Loader2, Pencil, Plus, Save } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import type { ConstraintView, ConstructionData } from "@/lib/services/construction/construction-service";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useConstructionApi } from "./use-post";

const CATEGORIES = ["ENGINEERING", "MATERIAL", "PERMIT", "WORKFRONT", "VENDOR_DATA", "MANPOWER", "EQUIPMENT", "OTHER"];
const SCHED_STYLE: Record<string, string> = { CRITICAL: "bg-critical text-white", NEAR_CRITICAL: "bg-warning text-white", NON_CRITICAL: "bg-success/15 text-success", UNKNOWN: "bg-muted text-muted-foreground" };
const PRIORITY_STYLE: Record<string, string> = { CRITICAL: "border-critical text-critical", HIGH: "border-warning text-warning", MEDIUM: "", LOW: "text-muted-foreground" };

type Form = {
  id: string | null;
  code: string;
  title: string;
  description: string;
  category: string;
  status: ConstraintView["status"];
  priority: ConstraintView["priority"];
  disciplineId: string;
  areaId: string;
  responsible: string;
  identifiedDate: string;
  requiredDate: string;
  targetClearanceDate: string;
  actualClearanceDate: string;
  resolution: string;
  impacted: string[];
};

export function ConstraintRegister({ data }: { data: ConstructionData }) {
  const api = useConstructionApi(data.project.id);
  const [status, setStatus] = useState("OPEN_ALL");
  const [form, setForm] = useState<Form | null>(null);
  const [search, setSearch] = useState("");
  const rows = useMemo(() => data.constraints.filter((c) => status === "ALL" || (status === "OPEN_ALL" ? c.timing.open : c.status === status)), [data.constraints, status]);
  const disc = new Map(data.disciplines.map((d) => [d.id, d.name]));
  const area = new Map(data.areas.map((a) => [a.id, a.code]));

  const blank = (): Form => ({
    id: null,
    code: `CON-${String(data.constraints.length + 1).padStart(3, "0")}`,
    title: "",
    description: "",
    category: "MATERIAL",
    status: "OPEN",
    priority: "MEDIUM",
    disciplineId: "",
    areaId: "",
    responsible: "",
    identifiedDate: data.project.dataDate ?? "",
    requiredDate: "",
    targetClearanceDate: "",
    actualClearanceDate: "",
    resolution: "",
    impacted: [],
  });
  const editRow = (c: ConstraintView): Form => ({
    id: c.id,
    code: c.code,
    title: c.title,
    description: c.description ?? "",
    category: c.category,
    status: c.status,
    priority: c.priority,
    disciplineId: c.disciplineId ?? "",
    areaId: c.areaId ?? "",
    responsible: c.responsible ?? "",
    identifiedDate: c.identifiedDate,
    requiredDate: c.requiredDate,
    targetClearanceDate: c.targetClearanceDate ?? "",
    actualClearanceDate: c.actualClearanceDate ?? "",
    resolution: c.resolution ?? "",
    impacted: c.impacted.map((a) => a.id),
  });
  const save = async () => {
    if (!form) return;
    const ok = await api.send("constraints", {
      id: form.id,
      code: form.code,
      title: form.title,
      description: form.description || null,
      category: form.category,
      status: form.status,
      priority: form.priority,
      disciplineId: form.disciplineId || null,
      areaId: form.areaId || null,
      responsible: form.responsible || null,
      identifiedDate: form.identifiedDate,
      requiredDate: form.requiredDate,
      targetClearanceDate: form.targetClearanceDate || null,
      actualClearanceDate: form.actualClearanceDate || null,
      resolution: form.resolution || null,
      impactedActivityIds: form.impacted,
    });
    if (ok) setForm(null);
  };
  const set = (k: keyof Form, v: string | string[]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const closing = form?.status === "CLOSED" || form?.status === "CANCELLED";
  const candidates = data.activities.filter((a) => a.status !== "COMPLETED" && (!search || `${a.activityId} ${a.name}`.toLowerCase().includes(search.toLowerCase()))).slice(0, 200);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Field label="Status" htmlFor="cr-status">
            <NativeSelect id="cr-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="OPEN_ALL">Open + in progress</option>
              <option value="ALL">All</option>
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="CLOSED">Closed</option>
              <option value="CANCELLED">Cancelled</option>
            </NativeSelect>
          </Field>
        </div>
        {data.project.canManage && (
          <Button type="button" variant="outline" onClick={() => setForm(blank())}>
            <Plus /> New constraint
          </Button>
        )}
      </div>
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {form && (
        <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <h3 className="text-sm font-semibold">{form.id ? `Edit ${form.code}` : "New constraint"}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Constraint ID" htmlFor="cf-code"><TextInput id="cf-code" value={form.code} onChange={(e) => set("code", e.target.value)} /></Field>
            <div className="sm:col-span-2 xl:col-span-3">
              <Field label="Description" htmlFor="cf-title"><TextInput id="cf-title" value={form.title} onChange={(e) => set("title", e.target.value)} /></Field>
            </div>
            <Field label="Category" htmlFor="cf-cat">
              <NativeSelect id="cf-cat" value={form.category} onChange={(e) => set("category", e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c.replace("_", " ")}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Discipline" htmlFor="cf-disc">
              <NativeSelect id="cf-disc" value={form.disciplineId} onChange={(e) => set("disciplineId", e.target.value)}>
                <option value="">—</option>
                {data.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Area" htmlFor="cf-area">
              <NativeSelect id="cf-area" value={form.areaId} onChange={(e) => set("areaId", e.target.value)}>
                <option value="">—</option>
                {data.areas.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Responsible party" htmlFor="cf-resp"><TextInput id="cf-resp" value={form.responsible} onChange={(e) => set("responsible", e.target.value)} /></Field>
            <Field label="Identified date" htmlFor="cf-id"><TextInput id="cf-id" type="date" value={form.identifiedDate} onChange={(e) => set("identifiedDate", e.target.value)} /></Field>
            <Field label="Required date" htmlFor="cf-req"><TextInput id="cf-req" type="date" value={form.requiredDate} onChange={(e) => set("requiredDate", e.target.value)} /></Field>
            <Field label="Target clearance date" htmlFor="cf-tgt"><TextInput id="cf-tgt" type="date" value={form.targetClearanceDate} onChange={(e) => set("targetClearanceDate", e.target.value)} /></Field>
            <Field label="Criticality" htmlFor="cf-pri">
              <NativeSelect id="cf-pri" value={form.priority} onChange={(e) => set("priority", e.target.value)}>
                {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((p) => <option key={p} value={p}>{p}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Status" htmlFor="cf-st">
              <NativeSelect id="cf-st" value={form.status} onChange={(e) => set("status", e.target.value)}>
                {["OPEN", "IN_PROGRESS", "CLOSED", "CANCELLED"].map((p) => <option key={p} value={p}>{p.replace("_", " ")}</option>)}
              </NativeSelect>
            </Field>
            {closing && <Field label="Actual clearance date" htmlFor="cf-act"><TextInput id="cf-act" type="date" value={form.actualClearanceDate} onChange={(e) => set("actualClearanceDate", e.target.value)} /></Field>}
            {closing && <div className="sm:col-span-2"><Field label="Resolution" htmlFor="cf-res"><TextInput id="cf-res" value={form.resolution} onChange={(e) => set("resolution", e.target.value)} /></Field></div>}
          </div>
          <div className="space-y-1">
            <div className="flex items-end gap-2">
              <div className="w-72">
                <Field label={`Impacted activities (${form.impacted.length} selected)`} htmlFor="cf-search"><TextInput id="cf-search" placeholder="Search activity ID or name" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
              </div>
            </div>
            <div className="max-h-44 overflow-auto rounded border bg-background p-2 text-xs">
              {candidates.map((a) => (
                <label key={a.id} className="flex items-center gap-2 py-0.5">
                  <input type="checkbox" className="accent-[var(--primary)]" checked={form.impacted.includes(a.id)} onChange={(e) => set("impacted", e.target.checked ? [...form.impacted, a.id] : form.impacted.filter((x) => x !== a.id))} />
                  <span className="font-mono">{a.activityId}</span> {a.name} <span className="text-muted-foreground">TF {a.totalFloat ?? "—"} d</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="button" onClick={save} disabled={api.busy || !form.code || !form.title || !form.identifiedDate || !form.requiredDate || (closing && !form.actualClearanceDate)}>
              {api.busy ? <Loader2 className="animate-spin" /> : <Save />} Save
            </Button>
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No constraint in this selection.</p>
      ) : (
        <div className="max-h-[620px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow>
                {["ID", "Description", "Discipline / Area", "Responsible", "Identified", "Required", "Target", "Actual", "Status", "Impacted activities", "Criticality", ""].map((h) => <TableHead key={h}>{h}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono text-xs">{c.code}</TableCell>
                  <TableCell className="max-w-64 text-xs whitespace-normal">{c.title}<div className="text-muted-foreground">{c.category.replace("_", " ")}</div></TableCell>
                  <TableCell className="text-xs">{c.disciplineId ? disc.get(c.disciplineId) : "—"}<div className="text-muted-foreground">{c.areaId ? area.get(c.areaId) : ""}</div></TableCell>
                  <TableCell className="text-xs">{c.responsible ?? "—"}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{formatDate(c.identifiedDate)}</TableCell>
                  <TableCell className={cn("text-xs whitespace-nowrap", c.timing.overdue && "font-semibold text-critical")}>{formatDate(c.requiredDate)}{c.timing.overdue && <div>overdue</div>}</TableCell>
                  <TableCell className={cn("text-xs whitespace-nowrap", c.timing.targetLate && "text-warning")}>{formatDate(c.targetClearanceDate)}{c.timing.targetLate && <div>after need</div>}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{formatDate(c.actualClearanceDate)}</TableCell>
                  <TableCell><Badge variant="outline">{c.status.replace("_", " ")}</Badge></TableCell>
                  <TableCell className="max-w-48 text-xs whitespace-normal">{c.impacted.map((a) => a.activityId).join(", ") || "—"}</TableCell>
                  <TableCell className="space-y-1 text-xs">
                    <Badge variant="outline" className={PRIORITY_STYLE[c.priority]}>{c.priority}</Badge>
                    {c.timing.open && c.impacted.length > 0 && c.impacted.every((a) => a.status === "COMPLETED") && (
                      <Badge variant="outline" className="border-warning text-warning" title="All impacted activities are complete: review and close the constraint.">Activities complete – review</Badge>
                    )}
                    {c.timing.open && <Badge className={SCHED_STYLE[c.scheduleCriticality]} title={`Smallest float of impacted activities: ${c.minFloat ?? "—"} d`}>Schedule: {c.scheduleCriticality.replace("_", " ")}</Badge>}
                  </TableCell>
                  <TableCell>
                    {data.project.canManage && (
                      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Edit ${c.code}`} onClick={() => setForm(editRow(c))}><Pencil /></Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Criticality = assigned by the team; Schedule criticality = from the smallest total float (website CPM) of the open impacted activities (critical ≤ {data.thresholds.critical} d, near critical ≤ {data.thresholds.near} d). UNKNOWN = no unfinished impacted activity with a computed float.</p>
    </div>
  );
}
