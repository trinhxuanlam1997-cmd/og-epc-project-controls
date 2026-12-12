"use client";

import { ChevronDown, ChevronRight, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatNumber } from "@/lib/format";
import type { ConstructionData, QuantityView } from "@/lib/services/construction/construction-service";
import { UOM_LABEL } from "@/lib/services/construction/uom";
import type { QuantityUom } from "@/lib/types/database";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useConstructionApi } from "./use-post";

const fmt = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "—" : formatNumber(v, d));

function ProgressEntry({ q, dataDate, projectId, canEdit }: { q: QuantityView; dataDate: string | null; projectId: string; canEdit: boolean }) {
  const api = useConstructionApi(projectId);
  const [form, setForm] = useState({ reportDate: dataDate ?? "", quantity: "", manhours: "", remarks: "" });
  const save = async () => {
    const ok = await api.send("quantity-progress", {
      quantityId: q.id,
      reportDate: form.reportDate,
      quantity: Number(form.quantity),
      manhours: form.manhours === "" ? null : Number(form.manhours),
      remarks: form.remarks || null,
    });
    if (ok) setForm({ ...form, quantity: "", manhours: "", remarks: "" });
  };
  return (
    <div className="sticky left-0 w-[min(60rem,calc(100vw-19rem))] space-y-3 bg-muted/30 p-3 max-md:w-[calc(100vw-3rem)]">
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-36">
            <Field label="Date" htmlFor={`d-${q.id}`}>
              <TextInput id={`d-${q.id}`} type="date" max={dataDate ?? undefined} value={form.reportDate} onChange={(e) => setForm({ ...form, reportDate: e.target.value })} />
            </Field>
          </div>
          <div className="w-32">
            <Field label={`Quantity (${UOM_LABEL[q.uom]})`} htmlFor={`q-${q.id}`}>
              <TextInput id={`q-${q.id}`} type="number" min={0} step="0.1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </Field>
          </div>
          <div className="w-28">
            <Field label="Manhours" htmlFor={`m-${q.id}`}>
              <TextInput id={`m-${q.id}`} type="number" min={0} step="0.5" value={form.manhours} onChange={(e) => setForm({ ...form, manhours: e.target.value })} />
            </Field>
          </div>
          <div className="w-56">
            <Field label="Remarks" htmlFor={`r-${q.id}`}>
              <TextInput id={`r-${q.id}`} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            </Field>
          </div>
          <Button type="button" size="sm" onClick={save} disabled={api.busy || !form.reportDate || form.quantity === ""}>
            {api.busy ? <Loader2 className="animate-spin" /> : <Save />} Save quantity
          </Button>
          <span className="text-[11px] text-muted-foreground">One record per date; saving the same date replaces it.</span>
        </div>
      )}
      {api.error && <Notice tone="error">{api.error}</Notice>}
      <div className="max-h-56 overflow-auto rounded border bg-background">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Manhours</TableHead>
              <TableHead className="text-right">Units / MH</TableHead>
              <TableHead>Remarks</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...q.records].reverse().map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-xs">{formatDate(r.date)}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{fmt(r.quantity)}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{fmt(r.manhours)}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{r.manhours ? fmt(r.quantity / r.manhours, 3) : "—"}</TableCell>
                <TableCell className="text-xs">{r.remarks ?? ""}</TableCell>
                <TableCell>
                  {canEdit && (
                    <Button type="button" variant="ghost" size="icon-xs" aria-label={`Delete record of ${r.date}`} onClick={() => { if (window.confirm(`Delete the quantity record of ${formatDate(r.date)}?`)) void api.send("quantity-progress", { id: r.id }, "DELETE"); }}>
                      <Trash2 />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {q.records.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-xs text-muted-foreground">
                  No quantity recorded yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function QuantitiesView({ data }: { data: ConstructionData }) {
  const projectId = data.project.id;
  const canEdit = data.project.canEdit;
  const api = useConstructionApi(projectId);
  const [discipline, setDiscipline] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ activityId: "", code: "", description: "", uom: "DI" as QuantityUom, plannedQuantity: "", normManhoursPerUnit: "" });
  const rows = useMemo(() => data.quantities.filter((q) => !discipline || q.activity.disciplineId === discipline), [data.quantities, discipline]);
  const activityOptions = data.activities.filter((a) => a.status !== "COMPLETED");

  const create = async () => {
    const ok = await api.send("quantities", {
      activityId: form.activityId,
      code: form.code,
      description: form.description,
      uom: form.uom,
      plannedQuantity: Number(form.plannedQuantity),
      normManhoursPerUnit: form.normManhoursPerUnit === "" ? null : Number(form.normManhoursPerUnit),
    });
    if (ok) {
      setCreating(false);
      setForm({ activityId: "", code: "", description: "", uom: "DI", plannedQuantity: "", normManhoursPerUnit: "" });
    }
  };

  return (
    <div className="space-y-3">
      {data.missingStandardDisciplines.length > 0 && (
        <Notice tone="info">
          Missing construction disciplines: {data.missingStandardDisciplines.join(", ")}.{" "}
          {canEdit && (
            <button type="button" className="font-semibold underline" onClick={() => api.send("disciplines", {})} disabled={api.busy}>
              Add the standard construction disciplines
            </button>
          )}
        </Notice>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Field label="Discipline" htmlFor="q-disc">
            <NativeSelect id="q-disc" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              <option value="">All disciplines</option>
              {data.disciplines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {canEdit && (
          <Button type="button" variant="outline" onClick={() => setCreating((v) => !v)}>
            <Plus /> New quantity item
          </Button>
        )}
      </div>
      {creating && (
        <div className="grid gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="xl:col-span-2">
            <Field label="Activity (WBS)" htmlFor="nq-act">
              <NativeSelect id="nq-act" value={form.activityId} onChange={(e) => setForm({ ...form, activityId: e.target.value })}>
                <option value="">— Select activity —</option>
                {activityOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.activityId} · {a.name} ({a.wbsCode})
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Item code" htmlFor="nq-code">
            <TextInput id="nq-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          </Field>
          <Field label="Description" htmlFor="nq-desc">
            <TextInput id="nq-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Unit" htmlFor="nq-uom">
            <NativeSelect id="nq-uom" value={form.uom} onChange={(e) => setForm({ ...form, uom: e.target.value as QuantityUom })}>
              {(Object.keys(UOM_LABEL) as QuantityUom[]).map((u) => (
                <option key={u} value={u}>
                  {UOM_LABEL[u]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Planned quantity" htmlFor="nq-plan">
            <TextInput id="nq-plan" type="number" min={0} step="0.1" value={form.plannedQuantity} onChange={(e) => setForm({ ...form, plannedQuantity: e.target.value })} />
          </Field>
          <Field label="Norm (MH / unit, optional)" htmlFor="nq-norm">
            <TextInput id="nq-norm" type="number" min={0} step="0.01" value={form.normManhoursPerUnit} onChange={(e) => setForm({ ...form, normManhoursPerUnit: e.target.value })} />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="button" onClick={create} disabled={api.busy || !form.activityId || !form.code || !form.description || !form.plannedQuantity}>
              Create
            </Button>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No quantity item{discipline ? " for this discipline" : ""}. Create items linked to the activities to measure productivity.</p>
      ) : (
        <div className="max-h-[640px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow>
                <TableHead />
                <TableHead>Item</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead>Unit</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="text-right">Cumulative</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="text-right">%</TableHead>
                <TableHead className="text-right">Last day</TableHead>
                <TableHead className="text-right">Avg / day</TableHead>
                <TableHead className="text-right">Plan / day</TableHead>
                <TableHead className="text-right">Units / MH</TableHead>
                <TableHead className="text-right">PF</TableHead>
                <TableHead>Forecast completion</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((q) => {
                const m = q.metrics;
                const isOpen = open === q.id;
                return (
                  <Fragment key={q.id}>
                    <TableRow className="cursor-pointer" onClick={() => setOpen(isOpen ? null : q.id)}>
                      <TableCell>{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono">{q.code}</div>
                        <div className="text-muted-foreground">{q.description}</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono">{q.activity.activityId}</div>
                        <div className="text-muted-foreground">{q.disciplineName} · {q.activity.wbsCode}</div>
                      </TableCell>
                      <TableCell className="text-xs">{UOM_LABEL[q.uom]}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmt(q.plannedQuantity)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmt(m.cumulativeQuantity)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmt(m.remainingQuantity)}</TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">{m.percentComplete.toFixed(1)}%</TableCell>
                      <TableCell className="text-right text-xs tabular-nums" title={m.lastDate ? formatDate(m.lastDate) : ""}>{fmt(m.lastQuantity)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmt(m.averageDailyRate, 2)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmt(m.plannedDailyRate, 2)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmt(m.productivityRate, 3)}</TableCell>
                      <TableCell className={cn("text-right text-xs font-semibold tabular-nums", m.productivityFactor !== null && (m.productivityFactor >= 1 ? "text-success" : m.productivityFactor < 0.9 ? "text-critical" : "text-warning"))}>{fmt(m.productivityFactor, 2)}</TableCell>
                      <TableCell className="text-xs">{m.forecastNote === "COMPLETE" ? "Complete" : m.forecastNote === "NO_RECENT_PROGRESS" ? <span className="text-warning">No progress in 14 d</span> : formatDate(m.forecastCompletion)}</TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow>
                        <TableCell colSpan={14} className="p-0">
                          <ProgressEntry q={q} dataDate={data.project.dataDate} projectId={projectId} canEdit={canEdit} />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Avg / day = quantity of the last 14 days ÷ working days (activity calendar). Forecast completion = remaining ÷ Avg / day in working days after the data date. PF = earned manhours (quantity × norm) ÷ actual manhours.
      </p>
    </div>
  );
}
