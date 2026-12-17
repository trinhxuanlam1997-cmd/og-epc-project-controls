"use client";

import { Check, Loader2, Minus, Save, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WORKFRONT_CONDITIONS } from "@/lib/domain/construction/registers";
import { formatDate } from "@/lib/format";
import type { ConstructionData, WorkfrontRow } from "@/lib/services/construction/construction-service";
import type { ReadinessStatus, WorkfrontCondition } from "@/lib/types/database";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { useConstructionApi } from "./use-post";

/** Material suggestion from the MTO items of the activity (shown, never written). */
function MaterialHint({ row }: { row: WorkfrontRow }) {
  const m = row.material;
  if (!m) return null;
  const assessed = row.checks.MATERIAL?.status;
  const differs = (assessed === "READY" && m.suggestion !== "READY") || (assessed === "NOT_READY" && m.suggestion === "READY");
  return (
    <span
      className={cn("block text-center text-[10px] leading-tight tabular-nums", m.suggestion === "READY" ? "text-success" : "text-critical", differs && "font-semibold underline decoration-dotted")}
      title={`MTO: ${m.readyItems} of ${m.items} item(s) fully received${differs ? " — differs from the assessed status" : ""}`}
    >
      MTO {m.readyItems}/{m.items}
    </span>
  );
}

function Cell({ status }: { status: ReadinessStatus | undefined }) {
  if (status === "READY") return <Check className="mx-auto size-4 text-success" aria-label="Ready" />;
  if (status === "NOT_READY") return <X className="mx-auto size-4 text-critical" aria-label="Not ready" />;
  if (status === "NOT_APPLICABLE") return <Minus className="mx-auto size-4 text-muted-foreground" aria-label="Not applicable" />;
  return <span className="block text-center text-[10px] font-semibold text-warning" aria-label="Not assessed">?</span>;
}

export function WorkfrontMatrix({ data }: { data: ConstructionData }) {
  const api = useConstructionApi(data.project.id);
  const [weeks, setWeeks] = useState("6");
  const [discipline, setDiscipline] = useState("");
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const [edit, setEdit] = useState<{ row: WorkfrontRow; condition: WorkfrontCondition } | null>(null);
  const [form, setForm] = useState({ status: "READY" as ReadinessStatus, readyDate: "", requiredDate: "", responsible: "", remarks: "" });

  const rows = useMemo(
    () =>
      data.workfront.filter(
        (w) =>
          (weeks === "all" || w.weeksToStart === null || w.weeksToStart <= Number(weeks)) &&
          (!discipline || w.activity.disciplineId === discipline) &&
          (!onlyBlocked || w.readiness.status !== "READY"),
      ),
    [data.workfront, weeks, discipline, onlyBlocked],
  );

  const open = (row: WorkfrontRow, condition: WorkfrontCondition) => {
    if (!data.project.canManage) return;
    const c = row.checks[condition];
    setEdit({ row, condition });
    setForm({ status: c?.status ?? "NOT_READY", readyDate: c?.readyDate ?? data.project.dataDate ?? "", requiredDate: c?.requiredDate ?? row.activity.start ?? "", responsible: c?.responsible ?? "", remarks: c?.remarks ?? "" });
  };
  const save = async () => {
    if (!edit) return;
    const ok = await api.send("workfront", {
      activityId: edit.row.activity.id,
      condition: edit.condition,
      status: form.status,
      readyDate: form.status === "READY" ? form.readyDate : null,
      requiredDate: form.requiredDate || null,
      responsible: form.responsible || null,
      remarks: form.remarks || null,
    });
    if (ok) setEdit(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <Field label="Look-ahead (start within)" htmlFor="wf-weeks">
            <NativeSelect id="wf-weeks" value={weeks} onChange={(e) => setWeeks(e.target.value)}>
              <option value="2">2 weeks</option>
              <option value="4">4 weeks</option>
              <option value="6">6 weeks</option>
              <option value="12">12 weeks</option>
              <option value="all">All unfinished</option>
            </NativeSelect>
          </Field>
        </div>
        <div className="w-48">
          <Field label="Discipline" htmlFor="wf-disc">
            <NativeSelect id="wf-disc" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              <option value="">All disciplines</option>
              {data.disciplines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={onlyBlocked} onChange={(e) => setOnlyBlocked(e.target.checked)} /> Not ready only
        </label>
        <span className="ml-auto pb-2 text-xs text-muted-foreground">
          {rows.filter((r) => r.readiness.status === "READY").length} ready / {rows.length} activities
        </span>
      </div>
      {api.error && <Notice tone="error">{api.error}</Notice>}
      {edit && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <div className="w-full text-sm">
            <span className="font-mono font-semibold">{edit.row.activity.activityId}</span> {edit.row.activity.name} — <span className="font-semibold">{WORKFRONT_CONDITIONS.find((c) => c.key === edit.condition)!.label}</span>
          </div>
          {edit.condition === "MATERIAL" && edit.row.material && (
            <div className="w-full">
              <Notice tone={edit.row.material.suggestion === "READY" ? "success" : "warning"}>
                Material register suggests <strong>{edit.row.material.suggestion === "READY" ? "Ready" : "Not ready"}</strong>: {edit.row.material.readyItems} of {edit.row.material.items} MTO item(s) fully received. The status below is your assessment; it is not changed automatically.
              </Notice>
            </div>
          )}
          <div className="w-40">
            <Field label="Status" htmlFor="wf-status">
              <NativeSelect id="wf-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ReadinessStatus })}>
                <option value="READY">Ready</option>
                <option value="NOT_READY">Not ready</option>
                <option value="NOT_APPLICABLE">Not applicable</option>
              </NativeSelect>
            </Field>
          </div>
          {form.status === "READY" && (
            <div className="w-36">
              <Field label="Ready date" htmlFor="wf-ready">
                <TextInput id="wf-ready" type="date" value={form.readyDate} onChange={(e) => setForm({ ...form, readyDate: e.target.value })} />
              </Field>
            </div>
          )}
          <div className="w-36">
            <Field label="Required date" htmlFor="wf-req">
              <TextInput id="wf-req" type="date" value={form.requiredDate} onChange={(e) => setForm({ ...form, requiredDate: e.target.value })} />
            </Field>
          </div>
          <div className="w-48">
            <Field label="Responsible" htmlFor="wf-resp">
              <TextInput id="wf-resp" value={form.responsible} onChange={(e) => setForm({ ...form, responsible: e.target.value })} />
            </Field>
          </div>
          <div className="w-56">
            <Field label="Remarks" htmlFor="wf-rem">
              <TextInput id="wf-rem" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            </Field>
          </div>
          <Button type="button" size="sm" onClick={save} disabled={api.busy || (form.status === "READY" && !form.readyDate)}>
            {api.busy ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEdit(null)}>
            Cancel
          </Button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No unfinished construction activity in this selection.</p>
      ) : (
        <div className="max-h-[620px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow>
                <TableHead>Activity</TableHead>
                <TableHead>Discipline / Area</TableHead>
                <TableHead>Start</TableHead>
                {WORKFRONT_CONDITIONS.map((c) => (
                  <TableHead key={c.key} className="w-20 text-center text-[11px] leading-tight whitespace-normal">
                    {c.label}
                  </TableHead>
                ))}
                <TableHead className="text-right">Ready</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((w) => (
                <TableRow key={w.activity.id}>
                  <TableCell className="text-xs">
                    <div className="font-mono">{w.activity.activityId}</div>
                    <div className="max-w-56 truncate text-muted-foreground" title={w.activity.name}>{w.activity.name}</div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {w.disciplineName}
                    <div className="text-muted-foreground">{w.areaCode}</div>
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">
                    {w.activity.status === "IN_PROGRESS" ? (
                      "In progress"
                    ) : (
                      <>
                        {formatDate(w.activity.start)}
                        <div className="text-muted-foreground">{w.weeksToStart !== null ? `in ${w.weeksToStart} wk` : ""}</div>
                      </>
                    )}
                  </TableCell>
                  {WORKFRONT_CONDITIONS.map((c) => (
                    <TableCell key={c.key} className="p-0">
                      <button
                        type="button"
                        onClick={() => open(w, c.key)}
                        disabled={!data.project.canManage}
                        title={w.checks[c.key]?.remarks ?? w.checks[c.key]?.responsible ?? ""}
                        className={cn("h-10 w-full hover:bg-muted", edit?.row.activity.id === w.activity.id && edit.condition === c.key && "bg-primary/10")}
                        aria-label={`${c.label} of ${w.activity.activityId}: ${w.checks[c.key]?.status ?? "not assessed"}`}
                      >
                        <Cell status={w.checks[c.key]?.status} />
                        {c.key === "MATERIAL" && <MaterialHint row={w} />}
                      </button>
                    </TableCell>
                  ))}
                  <TableCell className={cn("text-right text-xs font-semibold tabular-nums", w.readiness.status === "READY" ? "text-success" : "text-critical")}>
                    {w.readiness.percentReady === null ? "—" : `${Math.round(w.readiness.percentReady)}%`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">✓ ready · ✗ not ready · – not applicable · ? not assessed (counts as not ready). MTO x/y under Material = items fully received (suggestion from the material register; underlined when it differs from the assessment). {data.project.canManage ? "Click a cell to update." : "Read only for your role."}</p>
    </div>
  );
}
