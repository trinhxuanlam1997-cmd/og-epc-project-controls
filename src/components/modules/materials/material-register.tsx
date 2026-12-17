"use client";

import { ChevronDown, ChevronRight, Loader2, Pencil, Plus, Save, Trash2, Undo2 } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Health } from "@/lib/domain/kpis";
import { MATERIAL_STATUS_LABEL, type MaterialStatus } from "@/lib/domain/materials/material-readiness";
import { formatDate, formatNumber } from "@/lib/format";
import type { ConstructionData, MaterialView } from "@/lib/services/construction/construction-service";
import { MATERIAL_CATEGORIES, MATERIAL_CATEGORY_LABEL, MATERIAL_UOMS, MOVEMENT_KINDS } from "@/lib/services/materials/material-options";
import type { MaterialCategory, MaterialTransactionKind, MaterialUom } from "@/lib/types/database";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useConstructionApi } from "../construction/use-post";

const fmt = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "—" : formatNumber(v, d));

export const MATERIAL_HEALTH: Record<MaterialStatus, Health> = {
  READY: "good",
  PARTIAL: "neutral",
  ON_ORDER: "neutral",
  AT_RISK: "warning",
  NO_NEED_DATE: "warning",
  LATE: "critical",
};

const RISK_REASON: Record<string, string> = {
  NO_ETA: "No ETA",
  ETA_AFTER_NEED_DATE: "ETA after need date",
  ETA_PASSED: "ETA passed, not received",
};

export function MaterialStatusBadge({ status, reason }: { status: MaterialStatus; reason?: string | null }) {
  return (
    <span title={reason ? RISK_REASON[reason] : undefined}>
      <StatusBadge label={MATERIAL_STATUS_LABEL[status]} health={MATERIAL_HEALTH[status]} />
    </span>
  );
}

type ItemForm = {
  id: string | null;
  activityId: string;
  code: string;
  description: string;
  category: MaterialCategory;
  uom: MaterialUom;
  requiredQuantity: string;
  needDate: string;
  supplier: string;
  poNumber: string;
  poDate: string;
  eta: string;
  remarks: string;
};
const EMPTY: ItemForm = { id: null, activityId: "", code: "", description: "", category: "PIPE", uom: "NOS", requiredQuantity: "", needDate: "", supplier: "", poNumber: "", poDate: "", eta: "", remarks: "" };
const toForm = (m: MaterialView): ItemForm => ({
  id: m.id,
  activityId: m.activity.id,
  code: m.code,
  description: m.description,
  category: m.category,
  uom: m.uom,
  requiredQuantity: String(m.requiredQuantity),
  needDate: m.needDateEntered ?? "",
  supplier: m.supplier ?? "",
  poNumber: m.poNumber ?? "",
  poDate: m.poDate ?? "",
  eta: m.eta ?? "",
  remarks: m.remarks ?? "",
});

function ItemEditor({ data, initial, onDone }: { data: ConstructionData; initial: ItemForm; onDone: () => void }) {
  const api = useConstructionApi(data.project.id);
  const [form, setForm] = useState(initial);
  const set = (k: keyof ItemForm) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const save = async () => {
    const ok = await api.send("materials", {
      id: form.id,
      activityId: form.activityId,
      code: form.code,
      description: form.description,
      category: form.category,
      uom: form.uom,
      requiredQuantity: Number(form.requiredQuantity),
      needDate: form.needDate || null,
      supplier: form.supplier || null,
      poNumber: form.poNumber || null,
      poDate: form.poDate || null,
      eta: form.eta || null,
      remarks: form.remarks || null,
    });
    if (ok) onDone();
  };
  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <div className="xl:col-span-2">
          <Field label="Activity needing the material (WBS)" htmlFor="mi-act">
            <NativeSelect id="mi-act" value={form.activityId} onChange={set("activityId")}>
              <option value="">— Select activity —</option>
              {data.activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.activityId} · {a.name} ({a.wbsCode})
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Field label="Item code" htmlFor="mi-code">
          <TextInput id="mi-code" value={form.code} onChange={set("code")} />
        </Field>
        <div className="xl:col-span-2">
          <Field label="Description" htmlFor="mi-desc">
            <TextInput id="mi-desc" value={form.description} onChange={set("description")} />
          </Field>
        </div>
        <Field label="Category" htmlFor="mi-cat">
          <NativeSelect id="mi-cat" value={form.category} onChange={set("category")}>
            {MATERIAL_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Unit" htmlFor="mi-uom">
          <NativeSelect id="mi-uom" value={form.uom} onChange={set("uom")}>
            {MATERIAL_UOMS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Required quantity (MTO)" htmlFor="mi-qty">
          <TextInput id="mi-qty" type="number" min={0} step="0.001" value={form.requiredQuantity} onChange={set("requiredQuantity")} />
        </Field>
        <Field label="Need date (blank = activity start)" htmlFor="mi-need">
          <TextInput id="mi-need" type="date" value={form.needDate} onChange={set("needDate")} />
        </Field>
        <Field label="ETA at site" htmlFor="mi-eta">
          <TextInput id="mi-eta" type="date" value={form.eta} onChange={set("eta")} />
        </Field>
        <Field label="Supplier" htmlFor="mi-sup">
          <TextInput id="mi-sup" value={form.supplier} onChange={set("supplier")} />
        </Field>
        <Field label="PO number" htmlFor="mi-po">
          <TextInput id="mi-po" value={form.poNumber} onChange={set("poNumber")} />
        </Field>
        <Field label="PO date" htmlFor="mi-pod">
          <TextInput id="mi-pod" type="date" value={form.poDate} onChange={set("poDate")} />
        </Field>
        <div className="xl:col-span-3">
          <Field label="Remarks" htmlFor="mi-rem">
            <TextInput id="mi-rem" value={form.remarks} onChange={set("remarks")} />
          </Field>
        </div>
        <div className="flex items-end gap-2">
          <Button type="button" onClick={save} disabled={api.busy || !form.activityId || !form.code || !form.description || !form.requiredQuantity}>
            {api.busy ? <Loader2 className="animate-spin" /> : <Save />} {form.id ? "Save" : "Create"}
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </div>
      {api.error && <Notice tone="error">{api.error}</Notice>}
    </div>
  );
}

function Movements({ m, data }: { m: MaterialView; data: ConstructionData }) {
  const api = useConstructionApi(data.project.id);
  const canManage = data.project.canManage;
  const dataDate = data.project.dataDate;
  const [form, setForm] = useState({ kind: "RECEIPT" as MaterialTransactionKind, date: dataDate ?? "", quantity: "", reference: "", remarks: "" });
  const save = async () => {
    const ok = await api.send("material-movements", { materialId: m.id, kind: form.kind, date: form.date, quantity: Number(form.quantity), reference: form.reference || null, remarks: form.remarks || null });
    if (ok) setForm({ ...form, quantity: "", reference: "", remarks: "" });
  };
  const reverse = async (id: string, label: string) => {
    const reason = window.prompt(`Reverse ${label}? The entry is kept and a reversal entry is added on the date below.\nReason (optional):`, "");
    if (reason === null) return;
    await api.send("material-movements", { materialId: m.id, reversesId: id, date: form.date, remarks: reason || "Reversal" });
  };
  const kindLabel = Object.fromEntries(MOVEMENT_KINDS.map((k) => [k.key, k.label])) as Record<MaterialTransactionKind, string>;
  return (
    <div className="sticky left-0 w-[min(64rem,calc(100vw-19rem))] space-y-3 bg-muted/30 p-3 max-md:w-[calc(100vw-3rem)]">
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
        <div>
          <span className="text-muted-foreground">Supplier / PO: </span>
          {m.supplier ?? "—"} {m.poNumber ? `· ${m.poNumber}` : ""} {m.poDate ? `(${formatDate(m.poDate)})` : ""}
        </div>
        <div>
          <span className="text-muted-foreground">Need date: </span>
          {formatDate(m.needDate)} {m.needDateEntered ? "(entered)" : "(activity start)"}
        </div>
        <div>
          <span className="text-muted-foreground">In store: </span>
          {fmt(m.metrics.inStore)} {m.uom}
        </div>
        <div>
          <span className="text-muted-foreground">Issued (net): </span>
          {fmt(m.metrics.issued)} {m.uom}
        </div>
        <div>
          <span className="text-muted-foreground">Remarks: </span>
          {m.remarks ?? "—"}
        </div>
      </div>
      {canManage && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-44">
            <Field label="Movement" htmlFor={`k-${m.id}`}>
              <NativeSelect id={`k-${m.id}`} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as MaterialTransactionKind })}>
                {MOVEMENT_KINDS.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <div className="w-36">
            <Field label="Date" htmlFor={`d-${m.id}`}>
              <TextInput id={`d-${m.id}`} type="date" max={dataDate ?? undefined} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
          </div>
          <div className="w-32">
            <Field label={`Quantity (${m.uom})`} htmlFor={`q-${m.id}`}>
              <TextInput id={`q-${m.id}`} type="number" min={0} step="0.001" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </Field>
          </div>
          <div className="w-36">
            <Field label="Reference (MRR / MIV)" htmlFor={`ref-${m.id}`}>
              <TextInput id={`ref-${m.id}`} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
            </Field>
          </div>
          <div className="w-52">
            <Field label="Remarks" htmlFor={`r-${m.id}`}>
              <TextInput id={`r-${m.id}`} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            </Field>
          </div>
          <Button type="button" size="sm" onClick={save} disabled={api.busy || !form.date || form.quantity === ""}>
            {api.busy ? <Loader2 className="animate-spin" /> : <Save />} Record
          </Button>
        </div>
      )}
      {api.error && <Notice tone="error">{api.error}</Notice>}
      <div className="max-h-56 overflow-auto rounded border bg-background">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Movement</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead>Remarks</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...m.movements].reverse().map((x) => (
              <TableRow key={x.id} className={x.reversed ? "text-muted-foreground line-through" : undefined}>
                <TableCell className="text-xs">{formatDate(x.date)}</TableCell>
                <TableCell className="text-xs">
                  {x.reversesId ? `Reversal of ${kindLabel[x.kind].toLowerCase()}` : kindLabel[x.kind]}
                  {dataDate && x.date > dataDate && <span className="ml-1 text-warning">(after data date)</span>}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">{x.reversesId ? `−${fmt(x.quantity)}` : fmt(x.quantity)}</TableCell>
                <TableCell className="text-xs">{x.reference ?? ""}</TableCell>
                <TableCell className="text-xs">{x.remarks ?? ""}</TableCell>
                <TableCell>
                  {canManage && !x.reversesId && !x.reversed && (
                    <Button type="button" variant="ghost" size="icon-xs" aria-label={`Reverse entry of ${x.date}`} title="Reverse (adds a cancelling entry)" onClick={() => void reverse(x.id, `${kindLabel[x.kind].toLowerCase()} of ${formatDate(x.date)}`)}>
                      <Undo2 />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {m.movements.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-xs text-muted-foreground">
                  No movement recorded yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-[11px] text-muted-foreground">Movements are history: a wrong entry is cancelled by a reversal (kept in the list, struck through), never edited or deleted.</p>
    </div>
  );
}

export function MaterialRegister({ data }: { data: ConstructionData }) {
  const api = useConstructionApi(data.project.id);
  const canManage = data.project.canManage;
  const [discipline, setDiscipline] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<ItemForm | null>(null);
  const rows = useMemo(
    () =>
      data.materials.items.filter(
        (m) =>
          (!discipline || (m.activity.disciplineId ?? "NONE") === discipline) &&
          (!status || m.metrics.status === status) &&
          (!category || m.category === category) &&
          (!query || `${m.code} ${m.description} ${m.activity.activityId} ${m.poNumber ?? ""} ${m.supplier ?? ""}`.toLowerCase().includes(query.toLowerCase())),
      ),
    [data.materials.items, discipline, status, category, query],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Field label="Discipline" htmlFor="m-disc">
            <NativeSelect id="m-disc" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              <option value="">All disciplines</option>
              {data.materials.byDiscipline.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-40">
          <Field label="Status" htmlFor="m-status">
            <NativeSelect id="m-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {(Object.keys(MATERIAL_STATUS_LABEL) as MaterialStatus[]).map((s) => (
                <option key={s} value={s}>
                  {MATERIAL_STATUS_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-44">
          <Field label="Category" htmlFor="m-cat">
            <NativeSelect id="m-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {MATERIAL_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-56">
          <Field label="Search" htmlFor="m-q">
            <TextInput id="m-q" placeholder="Code, description, activity, PO…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </Field>
        </div>
        {canManage && !editing && (
          <Button type="button" variant="outline" onClick={() => setEditing(EMPTY)}>
            <Plus /> New material item
          </Button>
        )}
      </div>
      {editing && <ItemEditor key={editing.id ?? "new"} data={data} initial={editing} onDone={() => setEditing(null)} />}
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
          {data.materials.items.length === 0 ? "No material item yet. Create MTO items linked to the activities that need them, or import them from Excel." : "No item matches the filters."}
        </p>
      ) : (
        <div className="max-h-[640px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow>
                <TableHead />
                <TableHead>Item</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Required</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Shortage</TableHead>
                <TableHead className="text-right">Ready %</TableHead>
                <TableHead>Need date</TableHead>
                <TableHead>ETA</TableHead>
                <TableHead className="text-right">Margin (d)</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((m) => {
                const x = m.metrics;
                const isOpen = open === m.id;
                return (
                  <Fragment key={m.id}>
                    <TableRow className="cursor-pointer" onClick={() => setOpen(isOpen ? null : m.id)}>
                      <TableCell>{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono">{m.code}</div>
                        <div className="max-w-64 truncate text-muted-foreground" title={m.description}>
                          {m.description}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono">{m.activity.activityId}</div>
                        <div className="text-muted-foreground">
                          {m.disciplineName} · {m.activity.wbsCode}
                          {m.activity.critical && <span className="ml-1 font-semibold text-critical">critical</span>}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">{MATERIAL_CATEGORY_LABEL[m.category]}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {fmt(m.requiredQuantity)} {m.uom}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmt(x.received)}</TableCell>
                      <TableCell className={x.shortage > 0 ? "text-right text-xs font-semibold text-critical tabular-nums" : "text-right text-xs tabular-nums"}>{fmt(x.shortage)}</TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">{x.readinessPercent.toFixed(0)}%</TableCell>
                      <TableCell className="text-xs">
                        {formatDate(m.needDate)}
                        {!m.needDateEntered && <span className="ml-1 text-[10px] text-muted-foreground">act.</span>}
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(m.eta)}</TableCell>
                      <TableCell className={x.etaMarginDays !== null && x.etaMarginDays < 0 ? "text-right text-xs font-semibold text-critical tabular-nums" : "text-right text-xs tabular-nums"}>{x.status === "READY" ? "—" : (x.etaMarginDays ?? "—")}</TableCell>
                      <TableCell>
                        <MaterialStatusBadge status={x.status} reason={x.atRiskReason} />
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {canManage && (
                          <div className="flex gap-0.5">
                            <Button type="button" variant="ghost" size="icon-xs" aria-label={`Edit ${m.code}`} onClick={() => setEditing(toForm(m))}>
                              <Pencil />
                            </Button>
                            {m.movements.length === 0 && (
                              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Delete ${m.code}`} onClick={() => { if (window.confirm(`Delete material item ${m.code}?`)) void api.send("materials", { id: m.id }, "DELETE"); }}>
                                <Trash2 />
                              </Button>
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow>
                        <TableCell colSpan={13} className="p-0">
                          <Movements m={m} data={data} />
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
        Received = receipts up to the data date. Ready % = received ÷ required (max 100 %). Need date = entered need date, otherwise the start of the activity (actual start once started, website CPM start otherwise). Margin = need date − ETA. Status: Late = short at or after the need date; At risk = no ETA, ETA after the need date or ETA passed; Partial / On order = short but the ETA meets the need date.
      </p>
    </div>
  );
}
