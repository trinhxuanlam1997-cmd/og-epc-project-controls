"use client";

import { GitCompare, Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { VersionComparison } from "@/lib/domain/cpm/schedule-review";
import { formatDate } from "@/lib/format";
import type { SnapshotSummary } from "@/lib/services/schedule/snapshot-service";
import { Field, NativeSelect, Notice, TextInput } from "../data-import/controls";

function Section({ title, headers, rows }: { title: string; headers: string[]; rows: Array<Array<string | number | null>> }) {
  return (
    <div className="space-y-1">
      <h4 className="text-sm font-semibold">
        {title} <span className="font-normal text-muted-foreground">({rows.length})</span>
      </h4>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">None.</p>
      ) : (
        <div className="max-h-72 overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 bg-card">
              <TableRow>
                {headers.map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  {r.map((c, j) => (
                    <TableCell key={j} className="text-xs">
                      {c ?? "—"}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

const signed = (n: number | null) => (n === null ? null : `${n > 0 ? "+" : ""}${n}`);

export function VersionCompare({ projectId, snapshots, canEdit }: { projectId: string; snapshots: SnapshotSummary[]; canEdit: boolean }) {
  const router = useRouter();
  const [from, setFrom] = useState(snapshots[0]?.id ?? "");
  const [to, setTo] = useState("CURRENT");
  const [label, setLabel] = useState("");
  const [result, setResult] = useState<VersionComparison | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function compare() {
    setBusy("compare");
    setError(null);
    try {
      const res = await fetch(`/api/schedule/compare?project=${projectId}&from=${from}&to=${to}`);
      const body = (await res.json()) as VersionComparison & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Comparison failed.");
      setResult(body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      const res = await fetch("/api/schedule/snapshots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, label }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Save failed.");
      setLabel("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const options = [{ id: "CURRENT", label: "Current schedule (live)" }, ...snapshots.map((s) => ({ id: s.id, label: `${s.label} · ${s.createdAt.slice(0, 16).replace("T", " ")}` }))];

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-80">
          <Field label="From version" htmlFor="vc-from">
            <NativeSelect id="vc-from" value={from} onChange={(e) => setFrom(e.target.value)}>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-80">
          <Field label="To version" htmlFor="vc-to">
            <NativeSelect id="vc-to" value={to} onChange={(e) => setTo(e.target.value)}>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Button type="button" onClick={compare} disabled={busy !== null || !from || from === to}>
          {busy === "compare" ? <Loader2 className="animate-spin" /> : <GitCompare />} Compare
        </Button>
      </div>
      {snapshots.length === 0 && <p className="text-sm text-muted-foreground">No saved version yet. Versions are saved automatically after each schedule import, or below.</p>}
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-80">
            <Field label="Save the current schedule as a version" htmlFor="vc-label">
              <TextInput id="vc-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Week 49 update – before recovery" maxLength={200} />
            </Field>
          </div>
          <Button type="button" variant="outline" onClick={save} disabled={busy !== null || label.trim().length < 3}>
            {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save version
          </Button>
        </div>
      )}
      {result && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Section title="Added activities" headers={["Activity", "Name"]} rows={result.addedActivities.map((a) => [a.activityId, a.name])} />
          <Section title="Deleted activities" headers={["Activity", "Name"]} rows={result.deletedActivities.map((a) => [a.activityId, a.name])} />
          <Section title="Duration changes" headers={["Activity", "Field", "From", "To"]} rows={result.durationChanges.map((d) => [d.activityId, d.field, d.from, d.to])} />
          <Section title="Date changes" headers={["Activity", "Field", "From", "To", "Days"]} rows={result.dateChanges.map((d) => [d.activityId, d.field, formatDate(d.from), formatDate(d.to), signed(d.days)])} />
          <Section title="Float changes (P6 total float)" headers={["Activity", "From", "To", "Change"]} rows={result.floatChanges.map((d) => [d.activityId, d.from, d.to, signed(d.change)])} />
          <Section
            title="Modified relationships"
            headers={["Relationship", "From", "To"]}
            rows={result.modifiedRelationships.map((m) => [`${m.to.predecessor} → ${m.to.successor}`, `${m.from.type} ${signed(m.from.lag)}`, `${m.to.type} ${signed(m.to.lag)}`])}
          />
          <Section title="Added relationships" headers={["Relationship", "Type", "Lag"]} rows={result.addedRelationships.map((r) => [`${r.predecessor} → ${r.successor}`, r.type, r.lag])} />
          <Section title="Deleted relationships" headers={["Relationship", "Type", "Lag"]} rows={result.deletedRelationships.map((r) => [`${r.predecessor} → ${r.successor}`, r.type, r.lag])} />
        </div>
      )}
    </div>
  );
}
