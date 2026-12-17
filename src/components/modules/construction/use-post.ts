"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** POST / DELETE helper for the construction (or risk) API: refreshes the server view on success. */
export function useConstructionApi(projectId: string, base = "/api/construction") {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(resource: string, body: Record<string, unknown>, method: "POST" | "DELETE" = "POST"): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const url = method === "DELETE" ? `${base}/${resource}?project=${projectId}&id=${encodeURIComponent(String(body.id ?? ""))}` : `${base}/${resource}`;
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify({ projectId, ...body }) : undefined });
      if (!res.ok && res.status !== 204) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Request failed (${res.status}).`);
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { send, busy, error, setError };
}
