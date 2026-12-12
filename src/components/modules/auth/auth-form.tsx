"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const inputClass = "h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** Posts JSON to an /api/auth action; shows the server's message on failure. */
export function useAuthPost() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function post(action: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : `Request failed (${res.status}).`);
        return null;
      }
      return data;
    } catch {
      setError("The server could not be reached.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, post };
}

export function AuthCard({ title, children, onSubmit, footer }: { title: string; children: ReactNode; onSubmit: (e: FormEvent<HTMLFormElement>) => void; footer?: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {children}
        </form>
        {footer && <div className="mt-4 text-center text-sm text-muted-foreground">{footer}</div>}
      </CardContent>
    </Card>
  );
}

export function Notice({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return <p role={tone === "error" ? "alert" : "status"} className={tone === "error" ? "rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" : "rounded-md bg-muted px-3 py-2 text-sm"}>{children}</p>;
}

export { Button };
