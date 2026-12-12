"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { IMPORT_MODES } from "@/lib/importers/import-types";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { createProjectRequest } from "./api";
import { Field, NativeSelect, Notice, TextInput } from "./controls";
import type { ImportMode, ProjectOption } from "./types";

export function ProjectPicker({
  projects,
  projectId,
  onSelect,
  onCreated,
}: {
  projects: ProjectOption[];
  projectId: string;
  onSelect: (id: string) => void;
  onCreated: (p: ProjectOption) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ code: "", name: "", client: "", startDate: "", plannedFinishDate: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = projects.find((p) => p.id === projectId);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const p = await createProjectRequest(form);
      onCreated(p);
      setCreating(false);
      setForm({ code: "", name: "", client: "", startDate: "", plannedFinishDate: "" });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full max-w-md">
          <Field label="Project" htmlFor="import-project">
            <NativeSelect id="import-project" value={projectId} onChange={(e) => onSelect(e.target.value)}>
              <option value="">— Select a project —</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.canEdit}>
                  {p.code} · {p.name}
                  {p.canEdit ? "" : " (read only)"}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Button type="button" variant="outline" onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
          <Plus /> New project
        </Button>
      </div>
      {selected && (
        <p className="text-xs text-muted-foreground">
          {selected.activityCount} activities in the database · current data date {selected.currentDataDate ? formatDate(selected.currentDataDate) : "not set"}
        </p>
      )}
      {creating && (
        <div className="grid gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Project ID (code)" hint="Must match the Project ID column of the file." htmlFor="np-code">
            <TextInput id="np-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. LSP-EPC" />
          </Field>
          <Field label="Project name" htmlFor="np-name">
            <TextInput id="np-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Client" htmlFor="np-client">
            <TextInput id="np-client" value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} />
          </Field>
          <Field label="Start date" htmlFor="np-start">
            <TextInput id="np-start" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          <Field label="Planned finish" htmlFor="np-finish">
            <TextInput id="np-finish" type="date" value={form.plannedFinishDate} onChange={(e) => setForm({ ...form, plannedFinishDate: e.target.value })} />
          </Field>
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-5">
            <Button type="button" onClick={submit} disabled={busy || !form.code || !form.name || !form.startDate || !form.plannedFinishDate}>
              Create project
            </Button>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
          {error && (
            <div className="sm:col-span-2 lg:col-span-5">
              <Notice tone="error">{error}</Notice>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function DataDatePicker({
  value,
  onChange,
  projectDate,
  fileDate,
}: {
  value: string;
  onChange: (d: string) => void;
  projectDate: string | null;
  fileDate: string | null;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-52">
        <Field label="Data Date (cut-off)" htmlFor="import-data-date">
          <TextInput id="import-data-date" type="date" value={value} onChange={(e) => onChange(e.target.value)} />
        </Field>
      </div>
      <div className="space-y-1 text-xs text-muted-foreground">
        {projectDate && <div>Project current data date: {formatDate(projectDate)}</div>}
        {fileDate && fileDate !== value && (
          <div className="text-warning">
            The file contains Data Date {formatDate(fileDate)}.{" "}
            <button type="button" className="font-medium underline" onClick={() => onChange(fileDate)}>
              Use it
            </button>
          </div>
        )}
        {fileDate && fileDate === value && <div className="text-success">Matches the Data Date in the file.</div>}
      </div>
    </div>
  );
}

export function ModePicker({ mode, onChange }: { mode: ImportMode | ""; onChange: (m: ImportMode) => void }) {
  return (
    <div role="radiogroup" aria-label="Import type" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {IMPORT_MODES.map((m) => (
        <button
          key={m.mode}
          type="button"
          role="radio"
          aria-checked={mode === m.mode}
          onClick={() => onChange(m.mode)}
          className={cn(
            "rounded-lg border p-3 text-left transition-colors hover:border-primary/50",
            mode === m.mode ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-background",
          )}
        >
          <div className="text-sm font-semibold text-primary">{m.label}</div>
          <div className="mt-1 text-xs text-muted-foreground">{m.description}</div>
        </button>
      ))}
    </div>
  );
}
