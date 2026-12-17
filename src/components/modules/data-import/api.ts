/** Browser-side calls to the import / export API. */
import type { CommitResponse, ImportBatchSummary, InspectResponse, PreviewResponse, ProjectOption } from "./types";

export interface ImportRequestBody {
  projectId: string;
  dataDate: string;
  mode: string;
  fileName: string;
  selections: Array<{ sheetName: string; type: string; mapping: Record<string, number | null> }>;
  selectedDeletions?: { activities: string[]; relationships: string[] };
  baselineSource?: string | null;
  p6Project?: string | null;
  notes?: string | null;
}

async function asJson<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({ error: `Server returned ${res.status}.` }))) as T & { error?: string };
  if (!res.ok && body && typeof body === "object" && "error" in body && body.error) throw new Error(body.error);
  return body;
}

export const isP6File = (name: string) => /\.(xer|xml)$/i.test(name);

/**
 * P6 exports are text and compress ~10×: they are gzip-compressed in the browser before upload
 * (the server decompresses with a size limit), which keeps large schedules under the hosting
 * request-size limit. Excel workbooks are already compressed and are sent as they are.
 */
const compressed = new WeakMap<File, Promise<File>>();
function uploadFile(file: File): Promise<File> {
  if (!isP6File(file.name) || typeof CompressionStream === "undefined") return Promise.resolve(file);
  let p = compressed.get(file);
  if (!p) {
    p = new Response(file.stream().pipeThrough(new CompressionStream("gzip")))
      .blob()
      .then((blob) => new File([blob], file.name, { type: "application/gzip" }));
    compressed.set(file, p);
  }
  return p;
}

async function form(file: File, extra: Record<string, string> = {}): Promise<FormData> {
  const f = new FormData();
  f.set("file", await uploadFile(file));
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
}

export async function inspectUpload(file: File, p6Project: string | null = null): Promise<InspectResponse> {
  return asJson(await fetch("/api/import/inspect", { method: "POST", body: await form(file, p6Project ? { p6Project } : {}) }));
}

export async function previewUpload(file: File, request: ImportRequestBody): Promise<PreviewResponse> {
  return asJson(await fetch("/api/import/preview", { method: "POST", body: await form(file, { request: JSON.stringify(request) }) }));
}

export async function commitUpload(file: File, request: ImportRequestBody, stateToken: string): Promise<CommitResponse> {
  const res = await fetch("/api/import/commit", { method: "POST", body: await form(file, { request: JSON.stringify(request), stateToken }) });
  const body = (await res.json()) as CommitResponse & { error?: string };
  if (body.error) throw new Error(body.error);
  return body;
}

export async function fetchProjects(): Promise<ProjectOption[]> {
  return (await asJson<{ projects: ProjectOption[] }>(await fetch("/api/projects", { cache: "no-store" }))).projects;
}

export async function createProjectRequest(input: { code: string; name: string; startDate: string; plannedFinishDate: string; client?: string }): Promise<ProjectOption> {
  const res = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  return (await asJson<{ project: ProjectOption }>(res)).project;
}

export async function fetchBatches(projectId: string): Promise<ImportBatchSummary[]> {
  return (await asJson<{ batches: ImportBatchSummary[] }>(await fetch(`/api/import/batches?project=${encodeURIComponent(projectId)}`, { cache: "no-store" }))).batches;
}

/** Posts JSON and saves the returned xlsx file. */
export async function downloadPostedReport(url: string, body: unknown, fallbackName: string): Promise<void> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Download failed.");
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
