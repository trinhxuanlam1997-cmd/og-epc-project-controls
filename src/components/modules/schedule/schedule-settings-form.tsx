"use client";

import { Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ScheduleSettings } from "@/lib/services/schedule/schedule-repository";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";

const OPTIONS = {
  progressMode: { RETAINED_LOGIC: "Retained Logic", PROGRESS_OVERRIDE: "Progress Override" },
  lagCalendar: { PREDECESSOR: "Predecessor activity calendar", SUCCESSOR: "Successor activity calendar", TWENTY_FOUR_HOUR: "24-hour calendar", PROJECT_DEFAULT: "Project default calendar" },
  totalFloatMode: { FINISH_FLOAT: "Finish Float = Late Finish − Early Finish", START_FLOAT: "Start Float = Late Start − Early Start", SMALLEST: "Smallest of Start Float and Finish Float" },
  criticalDefinition: { TOTAL_FLOAT: "Total Float ≤ critical threshold", LONGEST_PATH: "Longest Path" },
} as const;

export function ScheduleSettingsForm({ projectId, settings, canEdit }: { projectId: string; settings: ScheduleSettings; canEdit: boolean }) {
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const set = <K extends keyof ScheduleSettings>(k: K, v: ScheduleSettings[K]) => setS({ ...s, [k]: v });

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/schedule/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, settings: s }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Save failed.");
      setMsg({ tone: "success", text: "Settings saved. The analysis is recalculated." });
      router.refresh();
    } catch (e) {
      setMsg({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const select = <K extends keyof typeof OPTIONS>(k: K, label: string) => (
    <Field label={label} htmlFor={`ss-${k}`}>
      <NativeSelect id={`ss-${k}`} value={s[k] as string} disabled={!canEdit} onChange={(e) => set(k, e.target.value as ScheduleSettings[K])}>
        {Object.entries(OPTIONS[k]).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {select("progressMode", "Progressed activities (scheduling option)")}
        {select("lagCalendar", "Calendar for relationship lag")}
        {select("totalFloatMode", "Compute total float as")}
        {select("criticalDefinition", "Website critical activities")}
        <Field label="Critical threshold – Total Float ≤ (working days)" htmlFor="ss-crit" hint="Typical: 0, 5 or 10.">
          <TextInput id="ss-crit" type="number" step="1" value={s.criticalThresholdDays} disabled={!canEdit} onChange={(e) => set("criticalThresholdDays", Number(e.target.value))} />
        </Field>
        <Field label="Near-critical threshold – Total Float ≤ (working days)" htmlFor="ss-near">
          <TextInput id="ss-near" type="number" step="1" value={s.nearCriticalThresholdDays} disabled={!canEdit} onChange={(e) => set("nearCriticalThresholdDays", Number(e.target.value))} />
        </Field>
        <Field label="Project must finish by (backward pass)" htmlFor="ss-mfb" hint="Blank = project early finish.">
          <TextInput id="ss-mfb" type="date" value={s.mustFinishBy ?? ""} disabled={!canEdit} onChange={(e) => set("mustFinishBy", e.target.value || null)} />
        </Field>
        <Field label="Excessive lag above (working days)" htmlFor="ss-lag">
          <TextInput id="ss-lag" type="number" step="1" min={0} value={s.excessiveLagDays} disabled={!canEdit} onChange={(e) => set("excessiveLagDays", Number(e.target.value))} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={s.openEndedCritical} disabled={!canEdit} onChange={(e) => set("openEndedCritical", e.target.checked)} />
          Make open-ended activities critical
        </label>
      </div>
      {canEdit ? (
        <Button type="button" onClick={save} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Save />} Save settings
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only a Project Admin or Planning Manager can change the schedule calculation settings.</p>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Notice tone="info">
        Supported like P6: FS / SS / FF / SF, positive and negative lag, activity and lag calendars (work week + holidays), Retained Logic / Progress Override, must-finish-by, open-ended option,
        total float modes. Not reproduced: hourly scheduling and partial working days, activity date constraints, Level of Effort / WBS Summary scheduling, resource levelling, the
        “Actual Dates” option, multiple float paths.
      </Notice>
    </div>
  );
}
