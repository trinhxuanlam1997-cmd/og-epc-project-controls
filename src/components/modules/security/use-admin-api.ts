"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** POST to /api/{admin|auth}/<action>; refreshes the server-rendered page on success. */
export function useAdminApi(base: "admin" | "auth" = "admin") {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function call(action: string, body: Record<string, unknown>, refresh = true): Promise<Record<string, unknown> | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/${base}/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.status === 401) {
        // Full page load after a session change: no cached server components of the previous user.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/login?expired=1");
        return null;
      }
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : `Request failed (${res.status}).`);
        return null;
      }
      if (refresh) router.refresh();
      return data;
    } catch {
      setError("The server could not be reached.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, call };
}

export const fieldClass = "h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
