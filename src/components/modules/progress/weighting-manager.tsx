"use client";

/**
 * Weighting configuration workflow (versions, draft editing, validation, approval).
 * Validation runs on the server against the current schedule after every save.
 */
import { CheckCircle2, CopyPlus, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { WeightingConfig } from "@/lib/domain/progress-engine/types";
import type { ConfigDetail, WeightingSettings } from "@/lib/services/progress/weighting-service";
import type { WeightingConfigSummary } from "@/lib/services/progress/progress-repository";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";
import {
  ACTIVITY_METHOD_LABEL,
  BASIS_LABEL,
  DATES_SOURCE_LABEL,
  describeConfig,
  GROUP_DIMENSION_LABEL,
  GROUP_METHOD_LABEL,
  PLANNED_METHOD_LABEL,
} from "./config-labels";
import { FindingsTable } from "./finding-list";

const STATUS_STYLE: Record<WeightingConfig["status"], string> = {
  APPROVED: "bg-success text-white",
  DRAFT: "bg-warning text-white",
  SUPERSEDED: "",
};

/** Defaults of a new configuration. Without an active baseline the planned dates come from BL Start / BL Finish. */
const emptySettings = (hasActiveBaseline = true): WeightingSettings => ({
  name: "",
  description: null,
  activityWeightMethod: "BUDGET_MANHOURS",
  groupDimension: "NONE",
  groupWbsLevel: null,
  groupWeightMethod: "DERIVED",
  actualProgressBasis: "PHYSICAL",
  plannedProgressMethod: "LINEAR_CALENDAR_DAYS",
  plannedDatesSource: hasActiveBaseline ? "ACTIVE_BASELINE" : "ACTIVITY_BL_DATES",
});

/** Planned % cannot be calculated from an active baseline the project does not have. */
const NO_BASELINE_WARNING =
  "This project has no active baseline: with “Active baseline” no planned dates exist, so Planned %, SV, PPI and delayed activities are not calculated. Use “BL Start / BL Finish of the activities” or lock a baseline first.";

const settingsOf = (c: WeightingConfigSummary): WeightingSettings => ({
  name: c.name,
  description: c.description,
  activityWeightMethod: c.activityWeightMethod,
  groupDimension: c.groupDimension,
  groupWbsLevel: c.groupWbsLevel,
  groupWeightMethod: c.groupWeightMethod,
  actualProgressBasis: c.actualProgressBasis,
  plannedProgressMethod: c.plannedProgressMethod,
  plannedDatesSource: c.plannedDatesSource,
});

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status}).`);
  return body;
}

function SettingsForm({ value, onChange, disabled }: { value: WeightingSettings; onChange: (s: WeightingSettings) => void; disabled?: boolean }) {
  const set = <K extends keyof WeightingSettings>(k: K, v: WeightingSettings[K]) => onChange({ ...value, [k]: v });
  const select = <T extends string>(id: string, label: string, k: keyof WeightingSettings, labels: Record<T, string>, hint?: string) => (
    <Field label={label} htmlFor={id} hint={hint}>
      <NativeSelect id={id} value={String(value[k] ?? "")} disabled={disabled} onChange={(e) => set(k, e.target.value as never)}>
        {Object.entries(labels).map(([k2, l]) => (
          <option key={k2} value={k2}>
            {l as string}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Field label="Configuration name" htmlFor="w-name">
        <TextInput id="w-name" value={value.name} disabled={disabled} onChange={(e) => set("name", e.target.value)} maxLength={200} />
      </Field>
      {select("w-act", "Activity weight", "activityWeightMethod", ACTIVITY_METHOD_LABEL)}
      {select("w-dim", "Group level (top-down)", "groupDimension", GROUP_DIMENSION_LABEL)}
      {value.groupDimension === "WBS" && (
        <Field label="WBS level" htmlFor="w-lvl" hint="1 = first level below the project root.">
          <TextInput id="w-lvl" type="number" min={1} max={20} value={value.groupWbsLevel ?? 1} disabled={disabled} onChange={(e) => set("groupWbsLevel", Number(e.target.value))} />
        </Field>
      )}
      {value.groupDimension !== "NONE" && select("w-gm", "Group weight", "groupWeightMethod", GROUP_METHOD_LABEL)}
      {select("w-basis", "Actual % basis", "actualProgressBasis", BASIS_LABEL)}
      {select("w-plan", "Planned % distribution", "plannedProgressMethod", PLANNED_METHOD_LABEL)}
      {select("w-src", "Planned dates from", "plannedDatesSource", DATES_SOURCE_LABEL)}
      <div className="sm:col-span-2 xl:col-span-4">
        <Field label="Description / approval reference (optional)" htmlFor="w-desc">
          <TextInput id="w-desc" value={value.description ?? ""} disabled={disabled} onChange={(e) => set("description", e.target.value || null)} maxLength={2000} />
        </Field>
      </div>
    </div>
  );
}

function WeightInputs({
  title,
  rows,
  values,
  onChange,
  disabled,
  groupLabels,
}: {
  title: string;
  rows: ConfigDetail["activityCandidates"];
  values: Record<string, string>;
  onChange: (key: string, v: string) => void;
  disabled: boolean;
  groupLabels?: Map<string, string>;
}) {
  const totals = useMemo(() => {
    const t = new Map<string, number>();
    for (const r of rows) {
      const k = r.groupKey ?? "PROJECT";
      t.set(k, (t.get(k) ?? 0) + (Number(values[`${r.level}:${r.refKey}`]) || 0));
    }
    return t;
  }, [rows, values]);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="max-h-[420px] overflow-auto rounded-md border">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Name</TableHead>
              {groupLabels && <TableHead>Group</TableHead>}
              <TableHead className="w-32 text-right">Weight %</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const key = `${r.level}:${r.refKey}`;
              return (
                <TableRow key={key}>
                  <TableCell className="font-mono text-xs whitespace-nowrap">{r.code}</TableCell>
                  <TableCell className="max-w-72 truncate" title={r.label}>
                    {r.label}
                  </TableCell>
                  {groupLabels && <TableCell className="text-xs whitespace-nowrap">{r.groupKey ? (groupLabels.get(r.groupKey) ?? r.groupKey) : "—"}</TableCell>}
                  <TableCell>
                    <TextInput
                      aria-label={`Weight of ${r.code}`}
                      type="number"
                      min={0}
                      max={100}
                      step="0.0001"
                      className="h-8 text-right"
                      value={values[key] ?? ""}
                      disabled={disabled}
                      onChange={(e) => onChange(key, e.target.value)}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {[...totals.entries()].map(([k, v]) => (
          <span key={k} className={cn("rounded border px-2 py-0.5 tabular-nums", Math.abs(v - 100) > 0.01 ? "border-critical text-critical" : "border-success text-success")}>
            {groupLabels ? (groupLabels.get(k) ?? (k === "PROJECT" ? "Total" : k)) : "Total"}: {v.toFixed(4).replace(/\.?0+$/, "")}%
          </span>
        ))}
      </div>
    </div>
  );
}

export function WeightingManager({
  projectId,
  initialConfigs,
  canEdit,
  canApprove,
  hasActiveBaseline,
}: {
  projectId: string;
  initialConfigs: WeightingConfigSummary[];
  canEdit: boolean;
  canApprove: boolean;
  hasActiveBaseline: boolean;
}) {
  const router = useRouter();
  const [configs, setConfigs] = useState(initialConfigs);
  const [selectedId, setSelectedId] = useState<string | null>(initialConfigs.find((c) => c.status === "DRAFT")?.id ?? initialConfigs[0]?.id ?? null);
  const [detail, setDetail] = useState<ConfigDetail | null>(null);
  const [settings, setSettings] = useState<WeightingSettings>(emptySettings());
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(initialConfigs.length === 0);
  const [newSettings, setNewSettings] = useState<WeightingSettings>({ ...emptySettings(hasActiveBaseline), name: "Weighting configuration v1" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const load = (d: ConfigDetail) => {
    setDetail(d);
    setSettings(settingsOf(d.config));
    setWeights(Object.fromEntries(d.weights.map((w) => [`${w.level}:${w.refKey}`, String(w.weight)])));
    setDirty(false);
  };

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    api<ConfigDetail>(`/api/weighting/${selectedId}`)
      .then((d) => active && (load(d), setError(null)))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [selectedId]);

  async function refreshList(selectId?: string) {
    const r = await api<{ configs: WeightingConfigSummary[] }>(`/api/weighting?project=${projectId}`);
    setConfigs(r.configs);
    if (selectId) setSelectedId(selectId);
  }

  async function act(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const create = (copyFrom: string | null, s: WeightingSettings) =>
    act("create", async () => {
      const d = await api<ConfigDetail>("/api/weighting", { method: "POST", body: JSON.stringify({ projectId, settings: s, copyFrom }) });
      setCreating(false);
      await refreshList(d.config.id);
      load(d);
      setNotice(`Draft v${d.config.version} created.`);
    });

  const save = () =>
    act("save", async () => {
      const list = Object.entries(weights)
        .filter(([, v]) => v.trim() !== "")
        .map(([k, v]) => {
          const [level, ...rest] = k.split(":");
          return { level, refKey: rest.join(":"), weight: Number(v) };
        });
      const d = await api<ConfigDetail>(`/api/weighting/${detail!.config.id}`, { method: "PATCH", body: JSON.stringify({ settings, weights: list }) });
      load(d);
      await refreshList();
      setNotice(d.validation.valid ? "Saved. The configuration is valid and can be approved." : "Saved. Correct the findings before approval.");
    });

  const approve = () =>
    act("approve", async () => {
      const d = await api<ConfigDetail>(`/api/weighting/${detail!.config.id}/approve`, { method: "POST" });
      load(d);
      await refreshList();
      setNotice(`Version ${d.config.version} approved. Progress is now calculated with it.`);
      router.refresh();
    });

  const remove = () =>
    act("delete", async () => {
      await api(`/api/weighting/${detail!.config.id}`, { method: "DELETE" });
      setDetail(null);
      const r = await api<{ configs: WeightingConfigSummary[] }>(`/api/weighting?project=${projectId}`);
      setConfigs(r.configs);
      setSelectedId(r.configs[0]?.id ?? null);
    });

  const isDraft = detail?.config.status === "DRAFT";
  const editable = Boolean(isDraft && canEdit);
  const groupLabels = useMemo(() => new Map((detail?.groupCandidates ?? []).map((g) => [g.refKey, g.label])), [detail]);
  const validationGroups = detail?.validation.groups ?? [];

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <section className="rounded-xl border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-primary">Configuration versions</h2>
            <p className="text-xs text-muted-foreground">Only the APPROVED version is used. Approved versions cannot be changed; create a new version to change the method or weights.</p>
          </div>
          {canEdit && (
            <Button type="button" variant="outline" onClick={() => setCreating((v) => !v)}>
              <Plus /> New configuration
            </Button>
          )}
        </div>
        {configs.length === 0 ? (
          <p className="mt-3 text-sm text-warning">No weighting configuration yet: progress is not calculated for this project.</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Version</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Approved</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {configs.map((c) => (
                  <TableRow key={c.id} className={cn("cursor-pointer", c.id === selectedId && "bg-primary/5")} onClick={() => setSelectedId(c.id)}>
                    <TableCell className="font-medium">v{c.version}</TableCell>
                    <TableCell>{c.name}</TableCell>
                    <TableCell>
                      <Badge className={STATUS_STYLE[c.status]} variant={c.status === "SUPERSEDED" ? "secondary" : "default"}>
                        {c.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-md text-xs whitespace-normal text-muted-foreground">{describeConfig(c)}</TableCell>
                    <TableCell className="text-xs whitespace-nowrap">{c.approvedAt ? `${c.approvedAt.slice(0, 10)}${c.approvedByName ? ` · ${c.approvedByName}` : ""}` : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {creating && canEdit && (
          <div className="mt-4 space-y-3 rounded-lg border border-dashed p-3">
            <h3 className="text-sm font-semibold">New draft configuration</h3>
            <SettingsForm value={newSettings} onChange={setNewSettings} />
            {!hasActiveBaseline && newSettings.plannedDatesSource === "ACTIVE_BASELINE" && <Notice tone="warning">{NO_BASELINE_WARNING}</Notice>}
            <div className="flex gap-2">
              <Button type="button" onClick={() => create(null, newSettings)} disabled={busy !== null || !newSettings.name.trim()}>
                {busy === "create" ? <Loader2 className="animate-spin" /> : <Plus />} Create draft
              </Button>
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </section>

      {detail && (
        <section className="space-y-4 rounded-xl border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-primary">
                v{detail.config.version} – {detail.config.name}{" "}
                <Badge className={STATUS_STYLE[detail.config.status]} variant={detail.config.status === "SUPERSEDED" ? "secondary" : "default"}>
                  {detail.config.status}
                </Badge>
              </h2>
              <p className="text-xs text-muted-foreground">
                {detail.validation.excludedActivities} milestone / LOE / WBS summary activities carry no weight.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!isDraft && canEdit && (
                <Button type="button" variant="outline" onClick={() => create(detail.config.id, { ...settingsOf(detail.config), name: `${detail.config.name} (revised)` })} disabled={busy !== null}>
                  <CopyPlus /> New version from this
                </Button>
              )}
              {editable && (
                <>
                  <Button type="button" variant="outline" onClick={save} disabled={busy !== null}>
                    {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save & validate
                  </Button>
                  <Button type="button" variant="ghost" onClick={remove} disabled={busy !== null}>
                    <Trash2 /> Delete draft
                  </Button>
                </>
              )}
              {isDraft && (
                <Button
                  type="button"
                  onClick={approve}
                  disabled={busy !== null || !canApprove || dirty || !detail.validation.valid}
                  title={!canApprove ? "Only a Project Admin or Planning Manager can approve." : dirty ? "Save first." : !detail.validation.valid ? "Correct the findings first." : ""}
                >
                  {busy === "approve" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Approve
                </Button>
              )}
            </div>
          </div>

          <SettingsForm
            value={settings}
            disabled={!editable}
            onChange={(s) => {
              setSettings(s);
              setDirty(true);
            }}
          />
          {!hasActiveBaseline && settings.plannedDatesSource === "ACTIVE_BASELINE" && <Notice tone="warning">{NO_BASELINE_WARNING}</Notice>}
          {editable && dirty && <Notice tone="warning">Unsaved changes. Save & validate to see the weights needed for the new settings.</Notice>}
          {isDraft && !canApprove && <Notice tone="info">You can prepare this draft; approval needs a Project Admin or Planning Manager.</Notice>}

          <WeightInputs
            title="Group weights (% of project, total 100)"
            rows={detail.groupCandidates}
            values={weights}
            disabled={!editable}
            onChange={(k, v) => {
              setWeights((w) => ({ ...w, [k]: v }));
              setDirty(true);
            }}
          />
          <WeightInputs
            title={`Activity weights (% within ${settings.groupDimension === "NONE" ? "the project" : "each group"}, total 100)`}
            rows={detail.activityCandidates}
            values={weights}
            disabled={!editable}
            groupLabels={settings.groupDimension === "NONE" ? undefined : groupLabels}
            onChange={(k, v) => {
              setWeights((w) => ({ ...w, [k]: v }));
              setDirty(true);
            }}
          />

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">
              Validation against the current schedule:{" "}
              <span className={detail.validation.valid ? "text-success" : "text-critical"}>{detail.validation.valid ? "valid" : "not valid"}</span>
            </h3>
            <FindingsTable findings={detail.validation.findings} />
            {validationGroups.length > 0 && detail.validation.valid && (
              <div className="flex flex-wrap gap-2 text-xs">
                {validationGroups.map((g) => (
                  <span key={g.key} className="rounded border px-2 py-0.5 tabular-nums">
                    {g.label}: {(g.weight * 100).toFixed(2)}% ({g.activityCount} act.)
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
