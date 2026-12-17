"use client";

/** Primavera P6 file summary in the import wizard: project in the file, data date, calendars, conversion notes. */
import { Field, NativeSelect, Notice } from "./controls";
import type { InspectResponse } from "./types";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function P6Panel({
  p6,
  selectedProject,
  appProjectCode,
  busy,
  onSelectProject,
}: {
  p6: NonNullable<InspectResponse["p6"]>;
  selectedProject: string;
  appProjectCode: string | null;
  busy: boolean;
  onSelectProject: (code: string) => void;
}) {
  const project = p6.project;
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Primavera P6 {p6.format}</p>
          <p className="font-semibold">
            {project.code}
            {project.name ? ` – ${project.name}` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {project.activityCount} activities · P6 data date {project.dataDate ?? "—"}
          </p>
        </div>
        {p6.projects.length > 1 && (
          <Field label="P6 project to import" htmlFor="p6-project">
            <NativeSelect id="p6-project" value={selectedProject} disabled={busy} onChange={(e) => onSelectProject(e.target.value)}>
              {p6.projects.map((p) => (
                <option key={p.objectId} value={p.code}>
                  {p.code} ({p.activityCount} activities)
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>
      {appProjectCode && appProjectCode.toUpperCase() !== project.code.toUpperCase() && (
        <Notice tone="warning">
          The P6 project ID ({project.code}) differs from the selected project ({appProjectCode}). Check that this is the right schedule before importing.
        </Notice>
      )}
      {p6.calendars.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Calendars imported from P6 (used by the website CPM)</p>
          <ul className="space-y-0.5 text-xs">
            {p6.calendars.map((c) => (
              <li key={c.code}>
                <span className="font-medium">{c.code}</span> — {c.workWeek.map((d) => DAYS[d]).join(", ")} · {c.hoursPerDay} h/day · {c.holidays} holiday(s)
                {c.workingExceptions ? ` · ${c.workingExceptions} working exception(s)` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p6.notes.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Conversion notes ({p6.notes.length})</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
            {p6.notes.map((n, i) => (
              <li key={i}>{n.message}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
