"use client";

import { CheckCircle2, Loader2, Pencil, Plus, Save } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatNumber } from "@/lib/format";
import type { ConstructionData, RecoveryView } from "@/lib/services/construction/construction-service";
import { UOM_LABEL } from "@/lib/services/construction/uom";
import type { QuantityUom, RecoveryStatus } from "@/lib/types/database";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useConstructionApi } from "./use-post";

const STATUS_STYLE: Record<RecoveryStatus, string> = {
  PROPOSED: "bg-warning/15 text-warning",
  APPROVED: "bg-primary/10 text-primary",
  IN_PROGRESS: "bg-primary text-primary-foreground",
  COMPLETED: "bg-success text-white",
  CANCELLED: "bg-muted text-muted-foreground",
};

type Form = {
  id: string | null;
  code: string;
  activityId: string;
  wbsId: string;
  action: string;
  originalFinish: string;
  revisedFinish: string;
  requiredManpower: string;
  requiredEquipment: string;
  targetProductivity: string;
  productivityUom: string;
  responsible: string;
  status: RecoveryStatus;
  dueDate: string;
  remarks: string;
};

/** Statuses an editor may choose, given the current status (approval has its own action). */
function allowedStatuses(current: RecoveryStatus | null): RecoveryStatus[] {
  if (current === null) return ["PROPOSED"];
  if (current === "PROPOSED") return ["PROPOSED", "CANCELLED"];
  if (current === "APPROVED") return ["APPROVED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
  return [current, ...(["IN_PROGRESS", "COMPLETED", "CANCELLED"] as RecoveryStatus[]).filter((s) => s !== current)];
}

export function RecoveryPlan({ data }: { data: ConstructionData }) {
  const api = useConstructionApi(data.project.id);
  const [form, setForm] = useState<Form | null>(null);
  const [current, setCurrent] = useState<RecoveryStatus | null>(null);
  const canManage = data.project.canManage;
  const actById = new Map(data.activities.map((a) => [a.id, a]));

  const blank = (): Form => ({ id: null, code: `RCV-${String(data.recovery.length + 1).padStart(3, "0")}`, activityId: "", wbsId: "", action: "", originalFinish: "", revisedFinish: "", requiredManpower: "", requiredEquipment: "", targetProductivity: "", productivityUom: "", responsible: "", status: "PROPOSED", dueDate: "", remarks: "" });
  const fromRow = (r: RecoveryView): Form => ({
    id: r.id,
    code: r.code,
    activityId: r.activity?.id ?? "",
    wbsId: r.wbs?.id ?? "",
    action: r.action,
    originalFinish: r.originalFinish,
    revisedFinish: r.revisedFinish,
    requiredManpower: r.requiredManpower === null ? "" : String(r.requiredManpower),
    requiredEquipment: r.requiredEquipment ?? "",
    targetProductivity: r.targetProductivity === null ? "" : String(r.targetProductivity),
    productivityUom: r.productivityUom ?? "",
    responsible: r.responsible,
    status: r.status,
    dueDate: r.dueDate ?? "",
    remarks: r.remarks ?? "",
  });
  const set = (k: keyof Form, v: string) =>
    setForm((f) => {
      if (!f) return f;
      const next = { ...f, [k]: v };
      // Original finish defaults to the activity's current forecast finish.
      if (k === "activityId" && !f.originalFinish && v) next.originalFinish = actById.get(v)?.finish ?? "";
      return next;
    });
  const save = async () => {
    if (!form) return;
    const ok = await api.send("recovery", {
      id: form.id,
      code: form.code,
      activityId: form.activityId || null,
      wbsId: form.wbsId || null,
      action: form.action,
      originalFinish: form.originalFinish,
      revisedFinish: form.revisedFinish,
      requiredManpower: form.requiredManpower === "" ? null : Number(form.requiredManpower),
      requiredEquipment: form.requiredEquipment || null,
      targetProductivity: form.targetProductivity === "" ? null : Number(form.targetProductivity),
      productivityUom: form.productivityUom || null,
      responsible: form.responsible,
      status: form.status,
      dueDate: form.dueDate || null,
      remarks: form.remarks || null,
    });
    if (ok) setForm(null);
  };

  return (
    <div className="space-y-3">
      {canManage && (
        <Button type="button" variant="outline" onClick={() => { setCurrent(null); setForm(blank()); }}>
          <Plus /> New recovery action
        </Button>
      )}
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {form && (
        <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <h3 className="text-sm font-semibold">{form.id ? `Edit ${form.code}` : "New recovery action (starts as PROPOSED)"}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Recovery ID" htmlFor="rf-code"><TextInput id="rf-code" value={form.code} onChange={(e) => set("code", e.target.value)} /></Field>
            <Field label="Activity" htmlFor="rf-act">
              <NativeSelect id="rf-act" value={form.activityId} onChange={(e) => set("activityId", e.target.value)}>
                <option value="">—</option>
                {data.activities.filter((a) => a.status !== "COMPLETED").map((a) => <option key={a.id} value={a.id}>{a.activityId} · {a.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="or WBS" htmlFor="rf-wbs">
              <NativeSelect id="rf-wbs" value={form.wbsId} onChange={(e) => set("wbsId", e.target.value)}>
                <option value="">—</option>
                {data.wbs.map((w) => <option key={w.id} value={w.id}>{w.code} {w.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Responsible party" htmlFor="rf-resp"><TextInput id="rf-resp" value={form.responsible} onChange={(e) => set("responsible", e.target.value)} /></Field>
            <div className="sm:col-span-2 xl:col-span-4">
              <Field label="Recovery action" htmlFor="rf-action"><TextInput id="rf-action" value={form.action} onChange={(e) => set("action", e.target.value)} /></Field>
            </div>
            <Field label="Original finish" htmlFor="rf-of"><TextInput id="rf-of" type="date" value={form.originalFinish} onChange={(e) => set("originalFinish", e.target.value)} /></Field>
            <Field label="Revised finish" htmlFor="rf-rf"><TextInput id="rf-rf" type="date" value={form.revisedFinish} onChange={(e) => set("revisedFinish", e.target.value)} /></Field>
            <Field label="Required manpower" htmlFor="rf-mp"><TextInput id="rf-mp" type="number" min={0} value={form.requiredManpower} onChange={(e) => set("requiredManpower", e.target.value)} /></Field>
            <Field label="Required equipment" htmlFor="rf-eq"><TextInput id="rf-eq" value={form.requiredEquipment} onChange={(e) => set("requiredEquipment", e.target.value)} /></Field>
            <Field label="Target productivity (per day)" htmlFor="rf-tp"><TextInput id="rf-tp" type="number" min={0} step="0.1" value={form.targetProductivity} onChange={(e) => set("targetProductivity", e.target.value)} /></Field>
            <Field label="Productivity unit" htmlFor="rf-uom">
              <NativeSelect id="rf-uom" value={form.productivityUom} onChange={(e) => set("productivityUom", e.target.value)}>
                <option value="">—</option>
                {(Object.keys(UOM_LABEL) as QuantityUom[]).map((u) => <option key={u} value={u}>{UOM_LABEL[u]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Due date" htmlFor="rf-due"><TextInput id="rf-due" type="date" value={form.dueDate} onChange={(e) => set("dueDate", e.target.value)} /></Field>
            <Field label="Recovery status" htmlFor="rf-st">
              <NativeSelect id="rf-st" value={form.status} onChange={(e) => set("status", e.target.value)}>
                {allowedStatuses(current).map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
              </NativeSelect>
            </Field>
            <div className="sm:col-span-2 xl:col-span-4">
              <Field label="Remarks" htmlFor="rf-rem"><TextInput id="rf-rem" value={form.remarks} onChange={(e) => set("remarks", e.target.value)} /></Field>
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="button" onClick={save} disabled={api.busy || !form.code || !form.action || !form.responsible || !form.originalFinish || !form.revisedFinish || (!form.activityId && !form.wbsId)}>
              {api.busy ? <Loader2 className="animate-spin" /> : <Save />} Save
            </Button>
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {data.recovery.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No recovery action yet.</p>
      ) : (
        <div className="max-h-[620px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow>
                {["ID", "Activity / WBS", "Recovery action", "Original finish", "Revised finish", "Forecast finish", "Gap (d)", "Manpower / Equipment", "Target productivity", "Responsible", "Status", ""].map((h) => <TableHead key={h}>{h}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.recovery.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono text-xs">{r.code}</TableCell>
                  <TableCell className="text-xs">{r.activity ? <><div className="font-mono">{r.activity.activityId}</div><div className="text-muted-foreground">{r.activity.wbsCode}</div></> : r.wbs ? `${r.wbs.code} (WBS)` : "—"}</TableCell>
                  <TableCell className="max-w-72 text-xs whitespace-normal">{r.action}{r.remarks && <div className="text-muted-foreground">{r.remarks}</div>}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{formatDate(r.originalFinish)}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{formatDate(r.revisedFinish)}<div className="text-muted-foreground">{r.tracking.plannedRecoveryDays > 0 ? `recover ${r.tracking.plannedRecoveryDays} d` : ""}</div></TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{formatDate(r.currentForecastFinish)}</TableCell>
                  <TableCell className={cn("text-xs font-semibold tabular-nums", r.tracking.gapToRevisedDays !== null && (r.tracking.gapToRevisedDays > 0 ? "text-critical" : "text-success"))}>
                    {r.tracking.gapToRevisedDays === null ? "—" : `${r.tracking.gapToRevisedDays > 0 ? "+" : ""}${r.tracking.gapToRevisedDays}`}
                    {r.tracking.onTrack !== null && <div className="font-normal">{r.tracking.onTrack ? "on track" : "behind"}</div>}
                  </TableCell>
                  <TableCell className="text-xs whitespace-normal">{r.requiredManpower === null ? "—" : `${formatNumber(r.requiredManpower)} persons`}<div className="text-muted-foreground">{r.requiredEquipment ?? ""}</div></TableCell>
                  <TableCell className="text-xs">{r.targetProductivity === null ? "—" : `${formatNumber(r.targetProductivity, 1)} ${r.productivityUom ? UOM_LABEL[r.productivityUom] : ""}/day`}</TableCell>
                  <TableCell className="text-xs">{r.responsible}{r.dueDate && <div className={cn("text-muted-foreground", r.tracking.overdue && "font-semibold text-critical")}>due {formatDate(r.dueDate)}{r.tracking.overdue ? " · overdue" : ""}</div>}</TableCell>
                  <TableCell className="text-xs">
                    <Badge className={STATUS_STYLE[r.status]}>{r.status.replace("_", " ")}</Badge>
                    {r.approvedByName && <div className="mt-1 text-muted-foreground">by {r.approvedByName}</div>}
                  </TableCell>
                  <TableCell className="space-x-1 whitespace-nowrap">
                    {r.status === "PROPOSED" && data.project.canApproveRecovery && (
                      <Button type="button" size="xs" variant="outline" disabled={api.busy} onClick={() => api.send("recovery-approve", { id: r.id })}>
                        <CheckCircle2 /> Approve
                      </Button>
                    )}
                    {canManage && (
                      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Edit ${r.code}`} onClick={() => { setCurrent(r.status); setForm(fromRow(r)); }}>
                        <Pencil />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Forecast finish = current website CPM early finish of the activity. Gap = forecast − revised finish. Approval by Project Admin, Project Manager or Project Director only (checked in the database).
        {!data.project.canApproveRecovery && " Your role can propose but not approve."}
      </p>
    </div>
  );
}
