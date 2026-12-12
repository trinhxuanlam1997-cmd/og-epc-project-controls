"use client";

import { Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "../data-import/controls";

/** Saves the calculation of the selected data date as the reporting period snapshot. */
export function SaveSnapshotButton({ projectId, dataDate, disabled }: { projectId: string; dataDate: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/progress/snapshot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, dataDate }) });
      const body = (await res.json()) as { error?: string; rows?: number; periodCreated?: boolean };
      if (!res.ok) throw new Error(body.error ?? "Save failed.");
      setMessage({ tone: "success", text: `Saved ${body.rows} progress records${body.periodCreated ? " (new reporting period created)" : ""}.` });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" onClick={save} disabled={busy || disabled}>
        {busy ? <Loader2 className="animate-spin" /> : <Save />} Save progress for this Data Date
      </Button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
