"use client";

import { CheckCircle2, Download, FileSpreadsheet, Loader2, ShieldCheck, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { RegisterSheetInfo, RegisterSheetSelection } from "@/lib/importers/register/register-pipeline";
import { REGISTER_SHEET_DEFS, type RegisterSheetType } from "@/lib/importers/register/register-sheets";
import type { RegisterCommitResult, RegisterInspectResult, RegisterPreviewResult } from "@/lib/services/import/register-import-service";
import { downloadPostedReport } from "./api";
import { Field, NativeSelect, Notice, TextInput } from "./controls";
import type { ProjectOption } from "./types";

const TYPES = Object.keys(REGISTER_SHEET_DEFS) as RegisterSheetType[];
const MAX_SHOWN_ISSUES = 300;

async function post<T>(step: string, file: File, extra: Record<string, string> = {}): Promise<{ status: number; body: T }> {
  const f = new FormData();
  f.set("file", file);
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  const res = await fetch(`/api/import/register/${step}`, { method: "POST", body: f });
  const body = (await res.json().catch(() => ({ error: `Server returned ${res.status}.` }))) as T & { error?: string };
  if (body && typeof body === "object" && "error" in body && body.error) throw new Error(body.error);
  return { status: res.status, body };
}

export function RegisterImport({ projects, initialProjectId }: { projects: ProjectOption[]; initialProjectId: string }) {
  const editable = projects.filter((p) => p.canEdit);
  const [projectId, setProjectId] = useState(initialProjectId || editable[0]?.id || "");
  const [file, setFile] = useState<File | null>(null);
  const [inspect, setInspect] = useState<RegisterInspectResult | null>(null);
  const [choices, setChoices] = useState<Record<string, { type: RegisterSheetType | ""; mapping: Record<string, number | null> }>>({});
  const [preview, setPreview] = useState<RegisterPreviewResult | null>(null);
  const [result, setResult] = useState<RegisterCommitResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const project = projects.find((p) => p.id === projectId);

  const selections: RegisterSheetSelection[] = useMemo(
    () => Object.entries(choices).flatMap(([sheetName, c]) => (c.type ? [{ sheetName, type: c.type, mapping: c.mapping }] : [])),
    [choices],
  );
  const requestBody = () => JSON.stringify({ projectId, fileName: file?.name ?? "", selections });
  const reset = () => {
    setPreview(null);
    setResult(null);
  };

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  }

  const onFile = async (f: File | null) => {
    setFile(f);
    setInspect(null);
    setChoices({});
    reset();
    if (!f) return;
    const r = await run("inspect", () => post<RegisterInspectResult>("inspect", f));
    if (!r) return;
    setInspect(r.body);
    setChoices(Object.fromEntries(r.body.sheets.map((s) => [s.name, { type: s.detectedType ?? "", mapping: s.mapping ?? {} }])));
  };
  const changeType = (s: RegisterSheetInfo, type: RegisterSheetType | "") => {
    reset();
    const auto = type && type === s.detectedType && s.mapping ? s.mapping : {};
    // A changed type starts from matching header labels (the server re-checks the mapping).
    const mapping: Record<string, number | null> = {};
    if (type) for (const f of REGISTER_SHEET_DEFS[type].fields) mapping[f.key] = auto[f.key] ?? s.headers.find((h) => h.label.trim().toLowerCase() === f.label.toLowerCase())?.index ?? null;
    setChoices((c) => ({ ...c, [s.name]: { type, mapping } }));
  };
  const changeColumn = (sheet: string, key: string, col: number | null) => {
    reset();
    setChoices((c) => ({ ...c, [sheet]: { ...c[sheet]!, mapping: { ...c[sheet]!.mapping, [key]: col } } }));
  };
  const validate = async () => {
    if (!file) return;
    setResult(null);
    const r = await run("preview", () => post<RegisterPreviewResult>("preview", file, { request: requestBody() }));
    if (r) setPreview(r.body);
  };
  const commit = async () => {
    if (!file || !preview) return;
    const r = await run("commit", () => post<RegisterCommitResult>("commit", file, { request: requestBody(), stateToken: preview.stateToken }));
    if (r) {
      setResult(r.body);
      setPreview(null);
    }
  };

  const issues = result && !result.ok ? result.issues : (preview?.issues ?? []);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm">
        <FileSpreadsheet className="size-5 text-primary" />
        <span>Quantities, manpower, daily site records, equipment, material items / movements and risks from one Excel workbook.</span>
        <a className="inline-flex items-center gap-1 text-primary underline" href="/templates/OG_EPC_Site_Register_Template.xlsx" download>
          <Download className="size-4" /> Blank template
        </a>
        <a className="inline-flex items-center gap-1 text-primary underline" href="/templates/OG_EPC_Site_Register_Sample_Data.xlsx" download>
          <Download className="size-4" /> SAMPLE file (project SMP-GPP)
        </a>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Project" htmlFor="ri-project">
          <NativeSelect id="ri-project" value={projectId} onChange={(e) => { setProjectId(e.target.value); reset(); }}>
            {editable.length === 0 && <option value="">No project you can import into</option>}
            {editable.map((p) => <option key={p.id} value={p.id}>{p.code} – {p.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Data Date (from the project)" htmlFor="ri-dd">
          <TextInput id="ri-dd" value={project?.currentDataDate ?? "— (no data date)"} readOnly />
        </Field>
        <Field label="Excel workbook (.xlsx)" htmlFor="ri-file">
          <TextInput id="ri-file" type="file" accept=".xlsx" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        Rules are those of manual entry: nothing after the Data Date, quantities ≤ 150 % of plan, CONFIRMED days locked, material movements appended (never edited), a changed risk
        assessment adds a dated review. Validation writes nothing; the import is one transaction (all or nothing) and is recorded in the import history.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {busy === "inspect" && <Notice tone="info">Reading the workbook…</Notice>}

      {inspect && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">Sheets and column mapping</h3>
          {inspect.sheets.map((s) => {
            const c = choices[s.name];
            const def = c?.type ? REGISTER_SHEET_DEFS[c.type] : null;
            return (
              <div key={s.name} className="rounded-lg border bg-card p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-48 text-sm">
                    <div className="font-medium">{s.name}</div>
                    <div className="text-xs text-muted-foreground">{s.rowCount} row(s) · header row {s.headerRow}</div>
                  </div>
                  <div className="w-64">
                    <Field label="Import as" htmlFor={`ri-type-${s.name}`}>
                      <NativeSelect id={`ri-type-${s.name}`} value={c?.type ?? ""} onChange={(e) => changeType(s, e.target.value as RegisterSheetType | "")}>
                        <option value="">— do not import —</option>
                        {TYPES.map((t) => <option key={t} value={t}>{REGISTER_SHEET_DEFS[t].label}</option>)}
                      </NativeSelect>
                    </Field>
                  </div>
                </div>
                {def && c && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {def.fields.map((f) => (
                      <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} htmlFor={`ri-${s.name}-${f.key}`}>
                        <NativeSelect id={`ri-${s.name}-${f.key}`} value={c.mapping[f.key] ?? ""} onChange={(e) => changeColumn(s.name, f.key, e.target.value ? Number(e.target.value) : null)}>
                          <option value="">— not mapped —</option>
                          {s.headers.map((h) => <option key={h.index} value={h.index}>{h.letter}: {h.label}</option>)}
                        </NativeSelect>
                      </Field>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={validate} disabled={!!busy || !projectId || selections.length === 0}>
              {busy === "preview" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Validate (nothing is written)
            </Button>
            <Button type="button" variant="default" onClick={commit} disabled={!!busy || !preview?.canCommit}>
              {busy === "commit" ? <Loader2 className="animate-spin" /> : <Upload />} Import
            </Button>
          </div>
        </div>
      )}

      {preview && (
        <div className="space-y-2">
          <Notice tone={preview.canCommit ? "success" : "error"}>
            {preview.canCommit
              ? `Ready to import: ${preview.summary.inserts} new and ${preview.summary.updates} updated record(s), ${preview.summary.warningCount} warning(s).`
              : `Not importable: ${preview.summary.errorCount} error(s). Fix the file and validate again.`}
          </Notice>
          <SheetSummary sheets={preview.sheets} />
        </div>
      )}
      {result?.ok && (
        <Notice tone="success">
          <CheckCircle2 className="mr-1 inline size-4" /> Imported: {result.summary.inserts} new and {result.summary.updates} updated record(s). Batch {result.batchId.slice(0, 8)} is in the import history.
        </Notice>
      )}
      {result?.ok && <SheetSummary sheets={result.sheets} />}
      {result && !result.ok && <Notice tone="error">{result.message}{result.reason === "STALE" ? "" : " Nothing was written."}</Notice>}

      {issues.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">Validation report ({issues.filter((i) => i.severity === "ERROR").length} errors, {issues.filter((i) => i.severity === "WARNING").length} warnings)</h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void run("report", () => downloadPostedReport("/api/import/error-report", { fileName: file?.name ?? "import.xlsx", projectCode: project?.code ?? null, issues }, "Import_Validation.xlsx"))}
            >
              <Download /> Excel report
            </Button>
          </div>
          <div className="max-h-96 overflow-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead>Severity</TableHead>
                  <TableHead>Sheet</TableHead>
                  <TableHead>Row</TableHead>
                  <TableHead>Column</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead>Message</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {issues.slice(0, MAX_SHOWN_ISSUES).map((i, k) => (
                  <TableRow key={k}>
                    <TableCell><Badge className={i.severity === "ERROR" ? "bg-critical text-white" : "bg-warning text-white"}>{i.severity}</Badge></TableCell>
                    <TableCell className="text-xs">{i.sheet}</TableCell>
                    <TableCell className="text-xs tabular-nums">{i.row ?? "—"}</TableCell>
                    <TableCell className="text-xs">{i.column ?? "—"}{i.field ? ` · ${i.field}` : ""}</TableCell>
                    <TableCell className="font-mono text-xs">{i.recordKey ?? ""}</TableCell>
                    <TableCell className="text-xs">{i.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {issues.length > MAX_SHOWN_ISSUES && <p className="text-xs text-muted-foreground">First {MAX_SHOWN_ISSUES} shown; the Excel report lists all.</p>}
        </div>
      )}
    </div>
  );
}

function SheetSummary({ sheets }: { sheets: RegisterPreviewResult["sheets"] }) {
  return (
    <div className="overflow-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Sheet</TableHead>
            <TableHead>Imported as</TableHead>
            <TableHead className="text-right">Rows</TableHead>
            <TableHead className="text-right">New</TableHead>
            <TableHead className="text-right">Updated</TableHead>
            <TableHead className="text-right">Rows with errors</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sheets.map((s) => (
            <TableRow key={s.sheet}>
              <TableCell className="text-xs">{s.sheet}</TableCell>
              <TableCell className="text-xs">{REGISTER_SHEET_DEFS[s.type].label}</TableCell>
              <TableCell className="text-right text-xs tabular-nums">{s.rows}</TableCell>
              <TableCell className="text-right text-xs tabular-nums">{s.inserts}</TableCell>
              <TableCell className="text-right text-xs tabular-nums">{s.updates}</TableCell>
              <TableCell className={s.errorRows ? "text-right text-xs font-semibold text-critical tabular-nums" : "text-right text-xs tabular-nums"}>{s.errorRows}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
