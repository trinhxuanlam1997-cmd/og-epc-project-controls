"use client";

import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronRight, Loader2, Minus, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RISK_RATING_LABEL, riskRating, type RiskRating } from "@/lib/domain/risks/risk-register";
import { formatDate, formatNumber } from "@/lib/format";
import {
  IMPACT_LABEL,
  PROBABILITY_LABEL,
  RISK_ACTION_STATUSES,
  RISK_ACTION_STATUS_LABEL,
  RISK_RESPONSES,
  RISK_RESPONSE_LABEL,
  RISK_STATUSES,
  RISK_STATUS_LABEL,
} from "@/lib/services/risks/risk-options";
import type { RiskActionView, RiskRegisterData, RiskView } from "@/lib/services/risks/risk-service";
import { cn } from "@/lib/utils";
import { useConstructionApi } from "../construction/use-post";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import { RATING_BADGE } from "./risk-matrix";

const SCHED_STYLE: Record<string, string> = { CRITICAL: "bg-critical text-white", NEAR_CRITICAL: "bg-warning text-white", NON_CRITICAL: "bg-success/15 text-success", UNKNOWN: "bg-muted text-muted-foreground" };
const TIMING_STYLE: Record<RiskActionView["timing"], string> = { OVERDUE: "bg-critical text-white", DUE_SOON: "bg-warning text-white", ON_TRACK: "bg-primary/10 text-primary", DONE: "bg-success/15 text-success", CANCELLED: "bg-muted text-muted-foreground" };
const TIMING_LABEL: Record<RiskActionView["timing"], string> = { OVERDUE: "Overdue", DUE_SOON: "Due ≤ 14 d", ON_TRACK: "On track", DONE: "Done", CANCELLED: "Cancelled" };

export function RatingBadge({ rating, score }: { rating: RiskRating; score?: number }) {
  return <Badge className={cn("tabular-nums", RATING_BADGE[rating])}>{score !== undefined ? `${score} · ` : ""}{RISK_RATING_LABEL[rating]}</Badge>;
}

function Trend({ change }: { change: number | null }) {
  if (change === null) return <span className="text-muted-foreground">—</span>;
  if (change > 0) return <span className="inline-flex items-center text-critical" title={`Score +${change} since the previous review`}><ArrowUpRight className="size-3.5" />+{change}</span>;
  if (change < 0) return <span className="inline-flex items-center text-success" title={`Score ${change} since the previous review`}><ArrowDownRight className="size-3.5" />{change}</span>;
  return <span className="inline-flex items-center text-muted-foreground" title="No change since the previous review"><Minus className="size-3.5" />0</span>;
}

type RiskForm = {
  id: string | null;
  code: string;
  title: string;
  description: string;
  category: string;
  cause: string;
  effect: string;
  probability: string;
  impact: string;
  status: RiskView["current"]["status"];
  response: string;
  mitigationPlan: string;
  owner: string;
  activityId: string;
  disciplineId: string;
  areaId: string;
  identifiedDate: string;
  targetDate: string;
  closedDate: string;
  scheduleImpactDays: string;
  costImpact: string;
  reviewDate: string;
  reviewNotes: string;
  recordReview: boolean;
};

type ActionForm = { id: string | null; riskId: string; action: string; owner: string; dueDate: string; status: RiskActionView["status"]; completedDate: string; remarks: string };

export function RiskRegister({ data }: { data: RiskRegisterData }) {
  const api = useConstructionApi(data.project.id, "/api/risks");
  const [status, setStatus] = useState("ACTIVE");
  const [rating, setRating] = useState("ALL");
  const [discipline, setDiscipline] = useState("ALL");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<RiskForm | null>(null);
  const [actionForm, setActionForm] = useState<ActionForm | null>(null);
  const [activitySearch, setActivitySearch] = useState("");
  const dataDate = data.project.dataDate ?? "";

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.risks
      .filter((r) => (status === "ALL" ? true : status === "ACTIVE" ? r.current.status === "OPEN" || r.current.status === "MITIGATING" : r.current.status === status))
      .filter((r) => rating === "ALL" || r.current.rating === rating)
      .filter((r) => discipline === "ALL" || (discipline === "NONE" ? !r.disciplineId : r.disciplineId === discipline))
      .filter((r) => !q || `${r.code} ${r.title} ${r.owner ?? ""} ${r.category ?? ""} ${r.activity?.activityId ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => b.current.score - a.current.score || a.code.localeCompare(b.code));
  }, [data.risks, status, rating, discipline, search]);

  const blank = (): RiskForm => ({
    id: null,
    code: `RSK-${String(data.risks.length + 1).padStart(3, "0")}`,
    title: "",
    description: "",
    category: "",
    cause: "",
    effect: "",
    probability: "3",
    impact: "3",
    status: "OPEN",
    response: "MITIGATE",
    mitigationPlan: "",
    owner: "",
    activityId: "",
    disciplineId: "",
    areaId: "",
    identifiedDate: dataDate,
    targetDate: "",
    closedDate: "",
    scheduleImpactDays: "",
    costImpact: "",
    reviewDate: dataDate,
    reviewNotes: "",
    recordReview: false,
  });
  const edit = (r: RiskView): RiskForm => ({
    id: r.id,
    code: r.code,
    title: r.title,
    description: r.description ?? "",
    category: r.category ?? "",
    cause: r.cause ?? "",
    effect: r.effect ?? "",
    probability: String(r.current.probability),
    impact: String(r.current.impact),
    status: r.current.status,
    response: r.response ?? "",
    mitigationPlan: r.mitigationPlan ?? "",
    owner: r.owner ?? "",
    activityId: r.activity?.id ?? "",
    disciplineId: r.disciplineId ?? "",
    areaId: r.areaId ?? "",
    identifiedDate: r.identifiedDate,
    targetDate: r.targetDate ?? "",
    closedDate: r.closedDate ?? "",
    scheduleImpactDays: r.current.scheduleImpactDays === null ? "" : String(r.current.scheduleImpactDays),
    costImpact: r.current.costImpact === null ? "" : String(r.current.costImpact),
    reviewDate: dataDate,
    reviewNotes: "",
    recordReview: false,
  });
  const set = <K extends keyof RiskForm>(k: K, v: RiskForm[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const setA = <K extends keyof ActionForm>(k: K, v: ActionForm[K]) => setActionForm((f) => (f ? { ...f, [k]: v } : f));
  const save = async () => {
    if (!form) return;
    const ok = await api.send("risks", {
      ...form,
      probability: Number(form.probability),
      impact: Number(form.impact),
      response: form.response || null,
      activityId: form.activityId || null,
      disciplineId: form.disciplineId || null,
      areaId: form.areaId || null,
      targetDate: form.targetDate || null,
      closedDate: form.status === "CLOSED" ? form.closedDate || null : null,
      scheduleImpactDays: form.scheduleImpactDays === "" ? null : Number(form.scheduleImpactDays),
      costImpact: form.costImpact === "" ? null : Number(form.costImpact),
      reviewDate: form.reviewDate || null,
    });
    if (ok) setForm(null);
  };
  const saveAction = async () => {
    if (!actionForm) return;
    const closed = actionForm.status === "DONE" || actionForm.status === "CANCELLED";
    const ok = await api.send("actions", { ...actionForm, completedDate: closed ? actionForm.completedDate || null : null, remarks: actionForm.remarks || null });
    if (ok) setActionForm(null);
  };
  const score = form ? Number(form.probability) * Number(form.impact) : 0;
  const activityOptions = form
    ? data.activities.filter((a) => a.id === form.activityId || (!activitySearch || `${a.activityId} ${a.name}`.toLowerCase().includes(activitySearch.toLowerCase()))).slice(0, 200)
    : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Field label="Status" htmlFor="rk-status">
            <NativeSelect id="rk-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="ACTIVE">Active (open + mitigating)</option>
              <option value="ALL">All</option>
              {RISK_STATUSES.map((s) => <option key={s} value={s}>{RISK_STATUS_LABEL[s]}</option>)}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-36">
          <Field label="Rating" htmlFor="rk-rating">
            <NativeSelect id="rk-rating" value={rating} onChange={(e) => setRating(e.target.value)}>
              <option value="ALL">All ratings</option>
              {(["EXTREME", "HIGH", "MEDIUM", "LOW"] as const).map((r) => <option key={r} value={r}>{RISK_RATING_LABEL[r]}</option>)}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-44">
          <Field label="Discipline" htmlFor="rk-disc">
            <NativeSelect id="rk-disc" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              <option value="ALL">All disciplines</option>
              {data.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="NONE">No discipline</option>
            </NativeSelect>
          </Field>
        </div>
        <div className="w-56">
          <Field label="Search" htmlFor="rk-search"><TextInput id="rk-search" placeholder="ID, title, owner, activity…" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        </div>
        {data.project.canManage && (
          <Button type="button" variant="outline" onClick={() => { setForm(blank()); setActivitySearch(""); }}>
            <Plus /> New risk
          </Button>
        )}
      </div>
      {api.error && <Notice tone="error">{api.error}</Notice>}

      {form && (
        <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{form.id ? `Edit ${form.code}` : "New risk"}</h3>
            {score >= 1 && <RatingBadge rating={riskRating(score)} score={score} />}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Risk ID" htmlFor="rf-code"><TextInput id="rf-code" value={form.code} onChange={(e) => set("code", e.target.value)} /></Field>
            <div className="sm:col-span-2 xl:col-span-3"><Field label="Title" htmlFor="rf-title"><TextInput id="rf-title" value={form.title} onChange={(e) => set("title", e.target.value)} /></Field></div>
            <Field label="Category" htmlFor="rf-cat"><TextInput id="rf-cat" placeholder="e.g. Procurement, HSE" value={form.category} onChange={(e) => set("category", e.target.value)} /></Field>
            <Field label="Cause" htmlFor="rf-cause"><TextInput id="rf-cause" value={form.cause} onChange={(e) => set("cause", e.target.value)} /></Field>
            <Field label="Effect" htmlFor="rf-effect"><TextInput id="rf-effect" value={form.effect} onChange={(e) => set("effect", e.target.value)} /></Field>
            <Field label="Owner" htmlFor="rf-owner"><TextInput id="rf-owner" value={form.owner} onChange={(e) => set("owner", e.target.value)} /></Field>
            <Field label="Probability" htmlFor="rf-p">
              <NativeSelect id="rf-p" value={form.probability} onChange={(e) => set("probability", e.target.value)}>
                {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{v} — {PROBABILITY_LABEL[v]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Impact" htmlFor="rf-i">
              <NativeSelect id="rf-i" value={form.impact} onChange={(e) => set("impact", e.target.value)}>
                {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{v} — {IMPACT_LABEL[v]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Schedule impact (days)" htmlFor="rf-days"><TextInput id="rf-days" type="number" min={0} value={form.scheduleImpactDays} onChange={(e) => set("scheduleImpactDays", e.target.value)} /></Field>
            <Field label="Cost impact" htmlFor="rf-cost"><TextInput id="rf-cost" type="number" min={0} value={form.costImpact} onChange={(e) => set("costImpact", e.target.value)} /></Field>
            <Field label="Status" htmlFor="rf-st">
              <NativeSelect id="rf-st" value={form.status} onChange={(e) => set("status", e.target.value as RiskForm["status"])}>
                {RISK_STATUSES.map((s) => <option key={s} value={s}>{RISK_STATUS_LABEL[s]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Response" htmlFor="rf-resp">
              <NativeSelect id="rf-resp" value={form.response} onChange={(e) => set("response", e.target.value)}>
                <option value="">—</option>
                {RISK_RESPONSES.map((s) => <option key={s} value={s}>{RISK_RESPONSE_LABEL[s]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Identified date" htmlFor="rf-idd"><TextInput id="rf-idd" type="date" max={dataDate || undefined} value={form.identifiedDate} onChange={(e) => set("identifiedDate", e.target.value)} /></Field>
            <Field label="Target date" htmlFor="rf-tgt"><TextInput id="rf-tgt" type="date" value={form.targetDate} onChange={(e) => set("targetDate", e.target.value)} /></Field>
            {form.status === "CLOSED" && <Field label="Closed date" htmlFor="rf-cl"><TextInput id="rf-cl" type="date" max={dataDate || undefined} value={form.closedDate} onChange={(e) => set("closedDate", e.target.value)} /></Field>}
            <Field label="Discipline" htmlFor="rf-disc">
              <NativeSelect id="rf-disc" value={form.disciplineId} onChange={(e) => set("disciplineId", e.target.value)}>
                <option value="">—</option>
                {data.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Area" htmlFor="rf-area">
              <NativeSelect id="rf-area" value={form.areaId} onChange={(e) => set("areaId", e.target.value)}>
                <option value="">—</option>
                {data.areas.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Find activity" htmlFor="rf-asearch"><TextInput id="rf-asearch" placeholder="Activity ID or name" value={activitySearch} onChange={(e) => setActivitySearch(e.target.value)} /></Field>
            <div className="sm:col-span-2">
              <Field label="Linked activity (schedule link: TF / critical)" htmlFor="rf-act">
                <NativeSelect id="rf-act" value={form.activityId} onChange={(e) => set("activityId", e.target.value)}>
                  <option value="">— none —</option>
                  {activityOptions.map((a) => <option key={a.id} value={a.id}>{a.activityId} · {a.name} (TF {a.totalFloat ?? "—"} d{a.critical ? ", critical" : ""})</option>)}
                </NativeSelect>
              </Field>
            </div>
            <div className="sm:col-span-2 xl:col-span-4"><Field label="Description" htmlFor="rf-desc"><TextInput id="rf-desc" value={form.description} onChange={(e) => set("description", e.target.value)} /></Field></div>
            <div className="sm:col-span-2 xl:col-span-4"><Field label="Mitigation plan" htmlFor="rf-mit"><TextInput id="rf-mit" value={form.mitigationPlan} onChange={(e) => set("mitigationPlan", e.target.value)} /></Field></div>
          </div>
          <div className="grid gap-3 rounded-md border bg-background p-3 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Review date" htmlFor="rf-rd"><TextInput id="rf-rd" type="date" max={dataDate || undefined} value={form.reviewDate} onChange={(e) => set("reviewDate", e.target.value)} /></Field>
            <div className="sm:col-span-2"><Field label="Review notes" htmlFor="rf-rn"><TextInput id="rf-rn" value={form.reviewNotes} onChange={(e) => set("reviewNotes", e.target.value)} /></Field></div>
            {form.id && (
              <label className="flex items-center gap-2 self-end pb-2 text-xs">
                <input type="checkbox" className="accent-[var(--primary)]" checked={form.recordReview} onChange={(e) => set("recordReview", e.target.checked)} /> Record a review even if nothing changed
              </label>
            )}
            <p className="text-[11px] text-muted-foreground sm:col-span-2 xl:col-span-4">
              A change of probability, impact, status, schedule or cost impact is saved as a dated review (history, trend and matrix at any date). Reviews cannot be edited or deleted.
            </p>
          </div>
          <div className="flex gap-2">
            <Button type="button" onClick={save} disabled={api.busy || !form.code || !form.title || !form.identifiedDate || (form.status === "CLOSED" && !form.closedDate)}>
              {api.busy ? <Loader2 className="animate-spin" /> : <Save />} Save
            </Button>
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No risk in this selection.</p>
      ) : (
        <div className="max-h-[720px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow>
                <TableHead className="w-6" />
                <TableHead>Risk</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead className="text-center">P × I</TableHead>
                <TableHead>Rating</TableHead>
                <TableHead>Trend</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead>Schedule</TableHead>
                <TableHead className="text-right">Sched. (d)</TableHead>
                <TableHead>Actions</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const overdue = r.actions.filter((a) => a.timing === "OVERDUE").length;
                const openActions = r.actions.filter((a) => a.status === "OPEN" || a.status === "IN_PROGRESS").length;
                const expanded = open === r.id;
                return (
                  <Fragment key={r.id}>
                    <TableRow className="cursor-pointer" onClick={() => setOpen(expanded ? null : r.id)}>
                      <TableCell>{expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</TableCell>
                      <TableCell className="max-w-80 text-xs">
                        <div className="font-mono">{r.code}</div>
                        <div className="truncate" title={r.title}>{r.title}</div>
                        <div className="text-muted-foreground">{[r.category, r.disciplineName, r.areaCode].filter(Boolean).join(" · ")}</div>
                      </TableCell>
                      <TableCell className="text-xs">{r.owner ?? "—"}</TableCell>
                      <TableCell className="text-center text-xs tabular-nums">{r.current.probability} × {r.current.impact}</TableCell>
                      <TableCell><RatingBadge rating={r.current.rating} score={r.current.score} /></TableCell>
                      <TableCell className="text-xs"><Trend change={r.scoreChange} /></TableCell>
                      <TableCell className="text-xs">{RISK_STATUS_LABEL[r.current.status]}</TableCell>
                      <TableCell className="max-w-56 text-xs">{r.activity ? <><span className="font-mono">{r.activity.activityId}</span> <span className="text-muted-foreground">TF {r.activity.totalFloat ?? "—"} d</span></> : "—"}</TableCell>
                      <TableCell><Badge className={SCHED_STYLE[r.scheduleCriticality]}>{r.scheduleCriticality.replace("_", " ")}</Badge></TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{r.current.scheduleImpactDays ?? "—"}</TableCell>
                      <TableCell className="text-xs">
                        {openActions} open{overdue ? <Badge className="ml-1 bg-critical text-white">{overdue} overdue</Badge> : null}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {data.project.canManage && (
                          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Edit ${r.code}`} onClick={() => { setForm(edit(r)); setActivitySearch(""); }}>
                            <Pencil />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                    {expanded && (
                      <TableRow>
                        <TableCell colSpan={12} className="bg-muted/30 p-3">
                          <RiskDetail
                            risk={r}
                            canManage={data.project.canManage}
                            busy={api.busy}
                            actionForm={actionForm?.riskId === r.id ? actionForm : null}
                            dataDate={dataDate}
                            onNewAction={() => setActionForm({ id: null, riskId: r.id, action: "", owner: r.owner ?? "", dueDate: "", status: "OPEN", completedDate: "", remarks: "" })}
                            onEditAction={(a) => setActionForm({ id: a.id, riskId: r.id, action: a.action, owner: a.owner, dueDate: a.dueDate, status: a.status, completedDate: a.completedDate ?? "", remarks: a.remarks ?? "" })}
                            onDeleteAction={(a) => { if (window.confirm(`Delete action "${a.action}"? Only open actions can be deleted; the audit log keeps it.`)) void api.send("actions", { id: a.id }, "DELETE"); }}
                            setA={setA}
                            onSaveAction={saveAction}
                            onCancelAction={() => setActionForm(null)}
                          />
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
    </div>
  );
}

function RiskDetail({
  risk: r,
  canManage,
  busy,
  actionForm,
  dataDate,
  onNewAction,
  onEditAction,
  onDeleteAction,
  setA,
  onSaveAction,
  onCancelAction,
}: {
  risk: RiskView;
  canManage: boolean;
  busy: boolean;
  actionForm: ActionForm | null;
  dataDate: string;
  onNewAction: () => void;
  onEditAction: (a: RiskActionView) => void;
  onDeleteAction: (a: RiskActionView) => void;
  setA: <K extends keyof ActionForm>(k: K, v: ActionForm[K]) => void;
  onSaveAction: () => void;
  onCancelAction: () => void;
}) {
  const closing = actionForm?.status === "DONE" || actionForm?.status === "CANCELLED";
  return (
    <div className="space-y-3 text-xs">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <p><span className="text-muted-foreground">Cause:</span> {r.cause ?? "—"}</p>
        <p><span className="text-muted-foreground">Effect:</span> {r.effect ?? "—"}</p>
        <p><span className="text-muted-foreground">Response:</span> {r.response ? RISK_RESPONSE_LABEL[r.response] : "—"} · <span className="text-muted-foreground">Mitigation:</span> {r.mitigationPlan ?? "—"}</p>
        <p>
          <span className="text-muted-foreground">Identified</span> {formatDate(r.identifiedDate)} · <span className="text-muted-foreground">target</span> {formatDate(r.targetDate)}
          {r.closedDate ? <> · <span className="text-muted-foreground">closed</span> {formatDate(r.closedDate)}</> : null} · <span className="text-muted-foreground">cost impact</span> {r.current.costImpact === null ? "—" : formatNumber(r.current.costImpact, 0)}
        </p>
        {r.activity && <p className="sm:col-span-2"><span className="text-muted-foreground">Activity:</span> <span className="font-mono">{r.activity.activityId}</span> {r.activity.name} · TF {r.activity.totalFloat ?? "—"} d (website CPM){r.activity.critical ? " · critical" : ""} · {r.activity.status.replace("_", " ").toLowerCase()}</p>}
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <div>
          <h4 className="mb-1 font-semibold">Review history ({r.reviews.length})</h4>
          {r.reviews.length === 0 ? (
            <p className="text-muted-foreground">Not reviewed yet.</p>
          ) : (
            <div className="max-h-56 overflow-auto rounded border bg-background">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-center">P × I</TableHead>
                    <TableHead>Rating</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Sched. (d)</TableHead>
                    <TableHead>Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...r.reviews].reverse().map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="tabular-nums">{formatDate(v.reviewDate)}</TableCell>
                      <TableCell className="text-center tabular-nums">{v.probability} × {v.impact}</TableCell>
                      <TableCell><RatingBadge rating={v.rating} score={v.score} /></TableCell>
                      <TableCell>{RISK_STATUS_LABEL[v.status]}</TableCell>
                      <TableCell className="text-right tabular-nums">{v.scheduleImpactDays ?? "—"}</TableCell>
                      <TableCell className="max-w-64 truncate" title={v.notes ?? ""}>{v.notes ?? ""}{v.reviewedByName ? <span className="text-muted-foreground"> — {v.reviewedByName}</span> : null}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
        <div>
          <div className="mb-1 flex items-center gap-2">
            <h4 className="font-semibold">Mitigation actions ({r.actions.length})</h4>
            {canManage && <Button type="button" size="sm" variant="outline" onClick={onNewAction}><Plus /> Add action</Button>}
          </div>
          {actionForm && (
            <div className="mb-2 grid gap-2 rounded border border-primary/30 bg-background p-2 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="Action" htmlFor="ra-act"><TextInput id="ra-act" value={actionForm.action} onChange={(e) => setA("action", e.target.value)} /></Field></div>
              <Field label="Owner" htmlFor="ra-own"><TextInput id="ra-own" value={actionForm.owner} onChange={(e) => setA("owner", e.target.value)} /></Field>
              <Field label="Due date" htmlFor="ra-due"><TextInput id="ra-due" type="date" value={actionForm.dueDate} onChange={(e) => setA("dueDate", e.target.value)} /></Field>
              <Field label="Status" htmlFor="ra-st">
                <NativeSelect id="ra-st" value={actionForm.status} onChange={(e) => setA("status", e.target.value as ActionForm["status"])}>
                  {RISK_ACTION_STATUSES.map((s) => <option key={s} value={s}>{RISK_ACTION_STATUS_LABEL[s]}</option>)}
                </NativeSelect>
              </Field>
              {closing && <Field label="Completion date" htmlFor="ra-cd"><TextInput id="ra-cd" type="date" max={dataDate || undefined} value={actionForm.completedDate} onChange={(e) => setA("completedDate", e.target.value)} /></Field>}
              <div className="sm:col-span-2"><Field label="Remarks" htmlFor="ra-rm"><TextInput id="ra-rm" value={actionForm.remarks} onChange={(e) => setA("remarks", e.target.value)} /></Field></div>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="button" size="sm" onClick={onSaveAction} disabled={busy || !actionForm.action || !actionForm.owner || !actionForm.dueDate || (closing && !actionForm.completedDate)}>
                  {busy ? <Loader2 className="animate-spin" /> : <Save />} Save action
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={onCancelAction}>Cancel</Button>
              </div>
            </div>
          )}
          {r.actions.length === 0 ? (
            <p className="text-muted-foreground">No mitigation action.</p>
          ) : (
            <div className="max-h-56 overflow-auto rounded border bg-background">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Action</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.actions.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="max-w-64 truncate" title={a.remarks ? `${a.action} — ${a.remarks}` : a.action}>{a.action}</TableCell>
                      <TableCell>{a.owner}</TableCell>
                      <TableCell className="tabular-nums">{formatDate(a.dueDate)}</TableCell>
                      <TableCell><Badge className={TIMING_STYLE[a.timing]}>{TIMING_LABEL[a.timing]}</Badge>{a.completedDate ? <span className="ml-1 text-muted-foreground">{formatDate(a.completedDate)}</span> : null}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {canManage && (
                          <>
                            <Button type="button" size="icon-sm" variant="ghost" aria-label="Edit action" onClick={() => onEditAction(a)}><Pencil /></Button>
                            {a.status === "OPEN" && <Button type="button" size="icon-sm" variant="ghost" aria-label="Delete action" onClick={() => onDeleteAction(a)}><Trash2 /></Button>}
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
