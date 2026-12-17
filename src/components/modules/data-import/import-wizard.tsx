"use client";

/**
 * Import Data wizard: Project → Data Date → Upload (Excel or Primavera P6 XER / XML) → Import Type →
 * Sheets → Column Mapping → Validate → Preview Changes → Confirm Import. Any change to an earlier step discards the preview,
 * so what is confirmed is always exactly what was validated. The server validates again on commit.
 */
import { CheckCircle2, FileSpreadsheet, Loader2, ShieldCheck, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SHEET_DEFS, MODE_SHEETS } from "@/lib/importers/field-definitions";
import { IMPORT_MODES } from "@/lib/importers/import-types";
import { commitUpload, downloadPostedReport, inspectUpload, isP6File, previewUpload, type ImportRequestBody } from "./api";
import { Field, Notice, Step, TextInput } from "./controls";
import { ExportPanel, ImportHistory } from "./history-and-export";
import { P6Panel } from "./p6-panel";
import { IssuesTable, PreviewPanel } from "./preview-panel";
import { DataDatePicker, ModePicker, ProjectPicker } from "./setup-steps";
import { ColumnMapper, mappingProblems, SheetSelector } from "./sheet-steps";
import type { CommitResponse, ImportMode, InspectResponse, PreviewResponse, ProjectOption, SheetChoice } from "./types";

export function ImportWizard({ initialProjects, initialProjectId }: { initialProjects: ProjectOption[]; initialProjectId: string }) {
  const [projects, setProjects] = useState(initialProjects);
  const [projectId, setProjectId] = useState(initialProjectId);
  const project = projects.find((p) => p.id === projectId) ?? null;
  const [dataDate, setDataDate] = useState(project?.currentDataDate ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [inspect, setInspect] = useState<InspectResponse | null>(null);
  const [mode, setMode] = useState<ImportMode | "">("");
  const [choices, setChoices] = useState<SheetChoice[]>([]);
  const [baselineSource, setBaselineSource] = useState("");
  const [notes, setNotes] = useState("");
  const [p6Project, setP6Project] = useState("");
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [deletions, setDeletions] = useState({ activities: new Set<string>(), relationships: new Set<string>() });
  const [validatedDeletions, setValidatedDeletions] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [result, setResult] = useState<CommitResponse | null>(null);
  const [busy, setBusy] = useState<"inspect" | "preview" | "commit" | "report" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyKey, setHistoryKey] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  /** Discards the validation result (any earlier step changed). */
  const invalidate = () => {
    setPreview(null);
    setReviewed(false);
    setResult(null);
  };

  const selectProject = (id: string) => {
    setProjectId(id);
    const p = projects.find((x) => x.id === id);
    setDataDate(inspect?.suggestedDataDate ?? p?.currentDataDate ?? "");
    setDeletions({ activities: new Set(), relationships: new Set() });
    invalidate();
  };

  const chooseMode = (m: ImportMode) => {
    setMode(m);
    if (inspect) setChoices(defaultChoices(inspect, m));
    setDeletions({ activities: new Set(), relationships: new Set() });
    invalidate();
  };

  async function onFile(f: File | null) {
    setError(null);
    invalidate();
    setInspect(null);
    setChoices([]);
    setFile(f);
    if (!f) return;
    setBusy("inspect");
    try {
      const info = await inspectUpload(f);
      setInspect(info);
      setP6Project(info.p6?.project.code ?? "");
      if ((!dataDate || info.p6) && info.suggestedDataDate) setDataDate(info.suggestedDataDate);
      if (mode) setChoices(defaultChoices(info, mode));
    } catch (e) {
      setError((e as Error).message);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } finally {
      setBusy(null);
    }
  }

  /** P6 file with several projects: read the chosen one. */
  async function selectP6Project(code: string) {
    if (!file) return;
    setError(null);
    invalidate();
    setBusy("inspect");
    try {
      const info = await inspectUpload(file, code);
      setInspect(info);
      setP6Project(info.p6?.project.code ?? code);
      if (info.suggestedDataDate) setDataDate(info.suggestedDataDate);
      if (mode) setChoices(defaultChoices(info, mode));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const isP6 = Boolean(inspect?.p6);
  const deletionKey = `${[...deletions.activities].sort().join(",")}|${[...deletions.relationships].sort().join(",")}`;
  const request = (): ImportRequestBody => ({
    projectId,
    dataDate,
    mode,
    fileName: file?.name ?? "",
    selections: choices,
    selectedDeletions: { activities: [...deletions.activities], relationships: [...deletions.relationships] },
    baselineSource: baselineSource || null,
    p6Project: isP6 ? p6Project || null : null,
    notes: notes || null,
  });

  async function validate() {
    if (!file) return;
    setBusy("preview");
    setError(null);
    setResult(null);
    setReviewed(false);
    try {
      setPreview(await previewUpload(file, request()));
      setValidatedDeletions(deletionKey);
    } catch (e) {
      setError((e as Error).message);
      setPreview(null);
    } finally {
      setBusy(null);
    }
  }

  async function confirmImport() {
    if (!file || !preview) return;
    setBusy("commit");
    setError(null);
    try {
      const r = await commitUpload(file, request(), preview.stateToken);
      setResult(r);
      setHistoryKey((k) => k + 1);
      if (r.ok) {
        setProjects((ps) => ps.map((p) => (p.id === projectId ? { ...p, activityCount: p.activityCount + r.counts.activitiesInserted - r.counts.activitiesDeleted, currentDataDate: !p.currentDataDate || dataDate > p.currentDataDate ? dataDate : p.currentDataDate } : p)));
        setPreview(null);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function downloadReport() {
    if (!preview) return;
    setBusy("report");
    try {
      await downloadPostedReport("/api/import/error-report", { fileName: file?.name, projectCode: project?.code, issues: preview.issues }, "Import_Validation.xlsx");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const toggleDeletion = (kind: "ACTIVITY" | "RELATIONSHIP", key: string, on: boolean) => {
    setDeletions((d) => {
      const next = { activities: new Set(d.activities), relationships: new Set(d.relationships) };
      const set = kind === "ACTIVITY" ? next.activities : next.relationships;
      if (on) set.add(key);
      else set.delete(key);
      return next;
    });
  };

  const mappingOk = useMemo(
    () => Boolean(inspect && mode && choices.length > 0 && choices.every((c) => mappingProblems(inspect, mode, c).length === 0)),
    [inspect, mode, choices],
  );
  const requiredSheetsOk = mode ? MODE_SHEETS[mode].required.every((t) => choices.some((c) => c.type === t)) : false;
  const ready = {
    project: Boolean(project?.canEdit),
    date: /^\d{4}-\d{2}-\d{2}$/.test(dataDate),
    file: Boolean(file && inspect),
    mode: Boolean(mode),
  };
  const canValidate = ready.project && ready.date && ready.file && ready.mode && choices.length > 0 && requiredSheetsOk && mappingOk;
  const previewStale = preview !== null && validatedDeletions !== deletionKey;
  const state = (done: boolean, enabled: boolean) => (done ? "done" : enabled ? "active" : "locked") as "done" | "active" | "locked";
  const modeLabel = IMPORT_MODES.find((m) => m.mode === mode)?.label;

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}

      <Step number={1} title="Select Project" description="Imports are written to this project only; the Project ID column of the file must match." state={state(ready.project, true)}>
        <ProjectPicker
          projects={projects}
          projectId={projectId}
          onSelect={selectProject}
          onCreated={(p) => {
            setProjects((ps) => [...ps, p].sort((a, b) => a.code.localeCompare(b.code)));
            selectProject(p.id);
            setProjectId(p.id);
          }}
        />
      </Step>

      <Step number={2} title="Select Data Date" description="Status date of the schedule update. Every row must carry the same Data Date." state={state(ready.date && ready.project, ready.project)}>
        <DataDatePicker
          value={dataDate}
          onChange={(d) => {
            setDataDate(d);
            invalidate();
          }}
          projectDate={project?.currentDataDate ?? null}
          fileDate={inspect?.suggestedDataDate ?? null}
        />
      </Step>

      <Step
        number={3}
        title="Upload Schedule File"
        description="Excel workbook in the P6-aligned template (.xlsx, max 20 MB), or a Primavera P6 export: XER (.xer) or XML (.xml)."
        state={state(ready.file, ready.project)}
        actions={
          <div className="flex gap-3">
            <a href="/templates/OG_EPC_P6_Import_Template_Blank.xlsx" className="inline-flex items-center gap-1 text-xs font-medium text-primary underline" download>
              <FileSpreadsheet className="size-3.5" /> Blank template
            </a>
            <a href="/templates/OG_EPC_P6_Import_Sample_Data.xlsx" className="inline-flex items-center gap-1 text-xs font-medium text-primary underline" download>
              <FileSpreadsheet className="size-3.5" /> Sample data file
            </a>
            <a href="/templates/OG_EPC_P6_Sample.xer" className="inline-flex items-center gap-1 text-xs font-medium text-primary underline" download>
              <FileSpreadsheet className="size-3.5" /> P6 sample (.xer)
            </a>
            <a href="/templates/OG_EPC_P6_Sample.xml" className="inline-flex items-center gap-1 text-xs font-medium text-primary underline" download>
              <FileSpreadsheet className="size-3.5" /> P6 sample (.xml)
            </a>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xer,.xml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            id="import-file"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          />
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()} disabled={busy === "inspect"}>
            {busy === "inspect" ? <Loader2 className="animate-spin" /> : <Upload />} {file ? "Choose another file" : "Choose Excel or P6 file"}
          </Button>
          {file && inspect && (
            <span className="text-sm">
              <span className="font-medium">{file.name}</span> · {(file.size / 1024).toFixed(0)} KB · {isP6File(file.name) ? `P6 ${inspect.p6?.format ?? ""}` : `${inspect.sheets.length} sheets`} ·{" "}
              <span className="font-mono text-xs text-muted-foreground" title="SHA-256">
                {inspect.fileHash.slice(0, 12)}…
              </span>
            </span>
          )}
        </div>
        {inspect?.p6 && (
          <div className="mt-3">
            <P6Panel p6={inspect.p6} selectedProject={p6Project} appProjectCode={project?.code ?? null} busy={busy !== null} onSelectProject={selectP6Project} />
          </div>
        )}
      </Step>

      <Step number={4} title="Select Import Type" state={state(ready.mode, ready.file)}>
        <ModePicker mode={mode} onChange={chooseMode} />
      </Step>

      <Step
        number={5}
        title="Select Sheet"
        description="Sheets are detected by name and headers; change the target if needed."
        state={state(choices.length > 0 && requiredSheetsOk, ready.file && ready.mode)}
      >
        {inspect && mode && (
          <SheetSelector
            inspect={inspect}
            mode={mode}
            choices={choices}
            onChange={(c) => {
              setChoices(c);
              invalidate();
            }}
          />
        )}
      </Step>

      <Step
        number={6}
        title="Column Mapping"
        description="Template columns are mapped automatically (P6 export labels included). Required fields are marked *."
        state={state(mappingOk, choices.length > 0)}
      >
        {inspect && mode && choices.length > 0 && (
          <div className="space-y-4">
            {isP6 ? (
              <Notice tone="info">
                Primavera P6 file: the P6 fields are mapped automatically (TASK → Activities, TASKPRED → Relationships, PROJWBS → WBS, milestones from milestone
                activities). Durations, lags and float are converted from hours to days; every conversion is listed as a warning in the validation.
              </Notice>
            ) : (
              <ColumnMapper
                inspect={inspect}
                mode={mode}
                choices={choices}
                onChange={(c) => {
                  setChoices(c);
                  invalidate();
                }}
              />
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="P6 baseline used for BL Start / BL Finish (optional)" hint="Recorded on the import batch, e.g. BL1 – Approved Rev.0." htmlFor="bl-source">
                <TextInput id="bl-source" value={baselineSource} onChange={(e) => setBaselineSource(e.target.value)} maxLength={100} />
              </Field>
              <Field label="Notes (optional)" htmlFor="import-notes">
                <TextInput id="import-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
              </Field>
            </div>
          </div>
        )}
      </Step>

      <Step
        number={7}
        title="Validate Data"
        description="Checks every row before anything is written. Nothing is changed in this step."
        state={state(Boolean(preview) && !previewStale, canValidate)}
        actions={
          <Button type="button" onClick={validate} disabled={!canValidate || busy !== null}>
            {busy === "preview" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {preview ? "Validate again" : "Validate data"}
          </Button>
        }
      >
        {preview && (
          <div className="flex flex-wrap items-center gap-3">
            {preview.canCommit ? (
              <Notice tone="success">
                No errors in {preview.summary.totalRows} rows. {preview.summary.warningCount} warning(s) to review.
              </Notice>
            ) : (
              <Notice tone="error">
                {preview.summary.errorCount} error(s)
                {preview.summary.invalidRecords > 0 ? ` in ${preview.summary.invalidRecords} row(s)` : " at file level"}. Correct the file (or the mapping) and validate again — nothing will be imported.
              </Notice>
            )}
            <Button type="button" variant="outline" size="sm" onClick={downloadReport} disabled={busy !== null || preview.issues.length === 0}>
              <FileSpreadsheet /> Download validation report (.xlsx)
            </Button>
          </div>
        )}
      </Step>

      <Step number={8} title="Preview Changes" description="What the import will do. Records missing from the file are never deleted automatically." state={state(false, Boolean(preview))}>
        {preview && <PreviewPanel preview={preview} selectedDeletions={deletions} onToggleDeletion={toggleDeletion} />}
      </Step>

      <Step number={9} title="Confirm Import" description="Runs in one transaction: either everything is imported, or nothing." state={state(Boolean(result?.ok), Boolean(preview) || Boolean(result))}>
        {preview && (
          <div className="space-y-3">
            {previewStale && <Notice tone="warning">The deletion selection changed. Validate again before importing.</Notice>}
            <p className="text-sm">
              {modeLabel} into <span className="font-semibold">{project?.code}</span> · Data Date <span className="font-semibold">{dataDate}</span> ·{" "}
              {preview.summary.newActivities} new, {preview.summary.updatedActivities} updated
              {preview.plan.mode === "FULL_REFRESH" ? `, ${deletions.activities.size} deleted` : ""} activities · {preview.summary.newRelationships} new,{" "}
              {preview.summary.updatedRelationships} updated relationships · {preview.summary.progressRecords} progress records.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} disabled={!preview.canCommit} />
              I have reviewed the changes and warnings.
            </label>
            <Button type="button" onClick={confirmImport} disabled={!preview.canCommit || !reviewed || previewStale || busy !== null}>
              {busy === "commit" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Confirm import
            </Button>
          </div>
        )}
        {result?.ok && (
          <Notice tone="success">
            Imported successfully — batch <span className="font-mono">{result.batchId.slice(0, 8)}</span>: {result.counts.activitiesInserted} activities added, {result.counts.activitiesUpdated} updated
            {result.counts.activitiesDeleted ? `, ${result.counts.activitiesDeleted} deleted` : ""}; {result.counts.relationshipsInserted} relationships added, {result.counts.relationshipsUpdated} updated; {result.counts.progressInserted} progress records;{" "}
            {result.counts.rawRows} source rows stored
            {result.counts.p6RawRecords !== undefined
              ? `; P6: ${result.counts.p6RawRecords} raw records kept, ${(result.counts.p6CalendarsCreated ?? 0) + result.counts.calendarsCreated} calendar(s) created, ${result.counts.p6CalendarsUpdated ?? 0} updated, ${result.counts.calendarExceptionsInserted ?? 0} calendar exception(s) added`
              : ""}
            .
          </Notice>
        )}
        {result && !result.ok && (
          <div className="space-y-2">
            <Notice tone="error">
              Import not completed ({result.reason === "STALE" ? "schedule changed" : result.reason === "VALIDATION" ? "validation" : "rolled back"}): {result.message} No data was changed.
            </Notice>
            {result.issues.some((i) => i.severity === "ERROR") && <IssuesTable issues={result.issues.filter((i) => i.severity === "ERROR")} />}
          </div>
        )}
      </Step>

      {project && (
        <div className="grid gap-4">
          <section className="rounded-xl border bg-card p-4 shadow-xs">
            <h2 className="text-sm font-semibold text-primary">Import History — {project.code}</h2>
            <p className="mb-3 text-xs text-muted-foreground">Every import is kept as a batch (who, when, file, data date, status). Earlier periods are never overwritten.</p>
            <ImportHistory projectId={project.id} refreshKey={historyKey} />
          </section>
          <section className="rounded-xl border bg-card p-4 shadow-xs">
            <h2 className="text-sm font-semibold text-primary">Export to Excel — {project.code}</h2>
            <p className="mb-3 text-xs text-muted-foreground">Activities, Relationships and Progress use the import template layout and can be imported again.</p>
            <ExportPanel key={project.id} projectId={project.id} defaultDate={project.currentDataDate} />
          </section>
        </div>
      )}
    </div>
  );
}

/** Detected sheets allowed for the mode, one per type. */
function defaultChoices(inspect: InspectResponse, mode: ImportMode): SheetChoice[] {
  const allowed = MODE_SHEETS[mode].allowed;
  const out: SheetChoice[] = [];
  for (const s of inspect.sheets) {
    if (!s.detectedType || !s.mapping || !allowed.includes(s.detectedType) || out.some((c) => c.type === s.detectedType)) continue;
    if (s.rowCount === 0) continue;
    // Progress Update: prefer 03_Progress when present.
    if (mode === "PROGRESS_UPDATE" && s.detectedType === "ACTIVITIES" && inspect.sheets.some((x) => x.detectedType === "PROGRESS" && x.rowCount > 0)) continue;
    out.push({ sheetName: s.name, type: s.detectedType, mapping: { ...s.mapping } });
  }
  return out.sort((a, b) => SHEET_DEFS[a.type].templateName.localeCompare(SHEET_DEFS[b.type].templateName));
}
