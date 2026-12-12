"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** POST / DELETE helper for /api/reports/[action]; refreshes the server view on success. */
export function useReportApi(projectId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send<T = Record<string, unknown>>(action: string, body: Record<string, unknown>, method: "POST" | "DELETE" = "POST"): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      const url = method === "DELETE" ? `/api/reports/${action}?project=${projectId}&id=${encodeURIComponent(String(body.id ?? ""))}` : `/api/reports/${action}`;
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify({ projectId, ...body }) : undefined });
      if (!res.ok && res.status !== 204) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Request failed (${res.status}).`);
      const json = res.status === 204 ? {} : ((await res.json()) as T);
      router.refresh();
      return json as T;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { send, busy, error, setError };
}
