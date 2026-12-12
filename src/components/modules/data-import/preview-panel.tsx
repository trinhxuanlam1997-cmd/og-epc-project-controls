"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ImportIssue, PreviewResponse } from "./types";

type TabKey = "invalid" | "warnings" | "newActivities" | "updatedActivities" | "deletedActivities" | "newRelationships" | "updatedRelationships" | "other";

const PAGE = 100;

function fmt(v: unknown): string {
  if (v === null || v === undefined || v === "") return "blank";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

function SummaryTile({ label, value, tone, active, onClick }: { label: string; value: number; tone?: "critical" | "warning" | "success"; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-lg border bg-background p-3 text-left transition-colors hover:border-primary/50",
        active && "border-primary ring-1 ring-primary",
      )}
    >
      <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", tone === "critical" && value > 0 && "text-critical", tone === "warning" && value > 0 && "text-warning", tone === "success" && "text-success")}>
        {value}
      </div>
    </button>
  );
}

export function IssuesTable({ issues }: { issues: ImportIssue[] }) {
  const [limit, setLimit] = useState(PAGE);
  if (issues.length === 0) return <p className="py-4 text-sm text-muted-foreground">None.</p>;
  return (
    <div className="space-y-2">
      <div className="max-h-[480px] overflow-auto rounded-md border">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Severity</TableHead>
              <TableHead>Sheet</TableHead>
              <TableHead className="text-right">Row</TableHead>
              <TableHead>Cell</TableHead>
              <TableHead>Field</TableHead>
              <TableHead className="min-w-72">Reason</TableHead>
              <TableHead>Value</TableHead>
              <TableHead>Record</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {issues.slice(0, limit).map((i, idx) => (
              <TableRow key={`${i.code}-${i.sheet}-${i.row}-${i.column}-${idx}`}>
                <TableCell>
                  <Badge className={i.severity === "ERROR" ? "bg-critical text-white" : "bg-warning text-white"}>{i.severity}</Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">{i.sheet || "File"}</TableCell>
                <TableCell className="text-right tabular-nums">{i.row ?? "—"}</TableCell>
                <TableCell className="font-mono text-xs">{i.column && i.row ? `${i.column}${i.row}` : (i.column ?? "—")}</TableCell>
                <TableCell className="whitespace-nowrap">{i.field ?? "—"}</TableCell>
                <TableCell className="text-xs whitespace-normal">
                  <span className="mr-1 font-mono text-[10px] text-muted-foreground">{i.code}</span>
                  {i.message}
                </TableCell>
                <TableCell className="max-w-40 truncate" title={i.value ?? ""}>
                  {i.value ?? ""}
                </TableCell>
                <TableCell className="whitespace-nowrap">{i.recordKey ?? ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {issues.length > limit && (
        <Button type="button" variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE * 5)}>
          Show more ({issues.length - limit} remaining)
        </Button>
      )}
    </div>
  );
}

function SimpleTable({ headers, rows, empty = "None." }: { headers: string[]; rows: Array<Array<ReactNode>>; empty?: string }) {
  const [limit, setLimit] = useState(PAGE);
  if (rows.length === 0) return <p className="py-4 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="space-y-2">
      <div className="max-h-[480px] overflow-auto rounded-md border">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              {headers.map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, limit).map((r, i) => (
              <TableRow key={i}>
                {r.map((c, j) => (
                  <TableCell key={j} className="align-top text-xs whitespace-normal">
                    {c}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {rows.length > limit && (
        <Button type="button" variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE * 5)}>
          Show more ({rows.length - limit} remaining)
        </Button>
      )}
    </div>
  );
}

function Changes({ changes }: { changes: Array<{ label: string; from: unknown; to: unknown }> }) {
  return (
    <ul className="space-y-0.5">
      {changes.map((c) => (
        <li key={c.label}>
          <span className="font-medium">{c.label}:</span> <span className="text-muted-foreground line-through">{fmt(c.from)}</span> → <span className="font-medium text-primary">{fmt(c.to)}</span>
        </li>
      ))}
    </ul>
  );
}

export function PreviewPanel({
  preview,
  selectedDeletions,
  onToggleDeletion,
}: {
  preview: PreviewResponse;
  selectedDeletions: { activities: Set<string>; relationships: Set<string> };
  onToggleDeletion: (kind: "ACTIVITY" | "RELATIONSHIP", key: string, on: boolean) => void;
}) {
  const { summary, plan, issues } = preview;
  const errors = useMemo(() => issues.filter((i) => i.severity === "ERROR"), [issues]);
  const warnings = useMemo(() => issues.filter((i) => i.severity === "WARNING"), [issues]);
  const [tab, setTab] = useState<TabKey>(errors.length ? "invalid" : "newActivities");

  const acts = plan.activities;
  const newActs = acts.filter((a) => a.action === "INSERT");
  const updActs = acts.filter((a) => a.action === "UPDATE");
  const notInFileActs = plan.deletions.filter((d) => d.kind === "ACTIVITY");
  const notInFileRels = plan.deletions.filter((d) => d.kind === "RELATIONSHIP");
  const newRels = plan.relationships.filter((r) => r.action === "INSERT");
  const updRels = plan.relationships.filter((r) => r.action === "UPDATE");
  const fullRefresh = plan.mode === "FULL_REFRESH";
  const deletedCount = selectedDeletions.activities.size;

  const tiles: Array<{ key: TabKey; label: string; value: number; tone?: "critical" | "warning" | "success" }> = [
    { key: "newActivities", label: "New Activities", value: summary.newActivities },
    { key: "updatedActivities", label: "Updated Activities", value: summary.updatedActivities },
    { key: "deletedActivities", label: fullRefresh ? "Deleted Activities" : "Not in file (kept)", value: fullRefresh ? deletedCount : summary.activitiesNotInFile, tone: fullRefresh ? "critical" : undefined },
    { key: "newRelationships", label: "New Relationships", value: summary.newRelationships },
    { key: "updatedRelationships", label: "Updated Relationships", value: summary.updatedRelationships },
    { key: "invalid", label: "Invalid Records", value: summary.invalidRecords, tone: "critical" },
    { key: "warnings", label: "Warning Records", value: summary.warningRecords, tone: "warning" },
    { key: "other", label: "WBS · Milestones · Progress", value: summary.newWbs + summary.updatedWbs + summary.newMilestones + summary.updatedMilestones + summary.progressRecords },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        {tiles.map((t) => (
          <SummaryTile key={t.key} label={t.label} value={t.value} tone={t.tone} active={tab === t.key} onClick={() => setTab(t.key)} />
        ))}
      </div>

      {tab === "invalid" && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Errors ({errors.length}) — these rows block the import</h3>
          <IssuesTable issues={errors} />
        </div>
      )}
      {tab === "warnings" && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Warnings ({warnings.length}) — imported as reported, review before confirming</h3>
          <IssuesTable issues={warnings} />
        </div>
      )}
      {tab === "newActivities" && (
        <SimpleTable
          headers={["Activity ID", "Activity Name", "WBS", "Status", "Current Start", "Current Finish", "Physical %", "Total Float"]}
          rows={newActs.map((a) => [a.activityId, a.state.activityName, a.state.wbsCode, a.state.status.replace("_", " "), fmt(a.state.currentStart), fmt(a.state.currentFinish), a.state.physicalPct, fmt(a.state.totalFloat)])}
        />
      )}
      {tab === "updatedActivities" && (
        <SimpleTable headers={["Activity ID", "Excel row", "Changes (old → new)"]} rows={updActs.map((a) => [a.activityId, a.row ? `${a.sheet} ${a.row}` : "", <Changes key={a.activityId} changes={a.changes} />])} />
      )}
      {tab === "deletedActivities" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {fullRefresh
              ? "Activities in the project that are not in the file. Nothing is deleted automatically: tick only the activities you want to delete, then validate again. Activities with progress history cannot be deleted."
              : "Activities in the project that are not in the file. This import type never deletes; they are kept unchanged."}
          </p>
          <SimpleTable
            headers={[fullRefresh ? "Delete" : "", "Activity ID", "Activity Name", "Note"]}
            rows={notInFileActs.map((d) => [
              fullRefresh ? (
                <input
                  key={d.key}
                  type="checkbox"
                  className="size-4 accent-[var(--critical)]"
                  aria-label={`Delete activity ${d.key}`}
                  disabled={!d.deletable}
                  checked={selectedDeletions.activities.has(d.key)}
                  onChange={(e) => onToggleDeletion("ACTIVITY", d.key, e.target.checked)}
                />
              ) : (
                ""
              ),
              d.key,
              d.description,
              d.reason ?? "",
            ])}
          />
        </div>
      )}
      {tab === "newRelationships" && (
        <SimpleTable headers={["Predecessor", "Successor", "Type", "Lag (d)", "Lag Calendar", "Excel row"]} rows={newRels.map((r) => [r.predecessor, r.successor, r.type, r.lag, r.lagCalendar ?? "", r.row ?? ""])} />
      )}
      {tab === "updatedRelationships" && (
        <div className="space-y-4">
          <SimpleTable headers={["Relationship", "Excel row", "Changes (old → new)"]} rows={updRels.map((r) => [r.key, r.row ?? "", <Changes key={r.key} changes={r.changes} />])} />
          {notInFileRels.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Relationships not in the file ({notInFileRels.length})</h3>
              <SimpleTable
                headers={[fullRefresh ? "Delete" : "", "Relationship", "Type / lag", "Note"]}
                rows={notInFileRels.map((d) => [
                  fullRefresh ? (
                    <input
                      key={d.key}
                      type="checkbox"
                      className="size-4 accent-[var(--critical)]"
                      aria-label={`Delete relationship ${d.key}`}
                      disabled={!d.deletable || d.reason === "Deleted with its activity."}
                      checked={selectedDeletions.relationships.has(d.key) || d.reason === "Deleted with its activity."}
                      onChange={(e) => onToggleDeletion("RELATIONSHIP", d.key, e.target.checked)}
                    />
                  ) : (
                    ""
                  ),
                  d.key,
                  d.description,
                  d.reason ?? "",
                ])}
              />
            </div>
          )}
        </div>
      )}
      {tab === "other" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">WBS ({plan.wbs.filter((w) => w.action !== "UNCHANGED").length} changes)</h3>
            {plan.rootWbs.create && plan.wbs.length > 0 && <p className="text-xs text-warning">Project root WBS “{plan.rootWbs.code}” will be created.</p>}
            <SimpleTable headers={["WBS Code", "Name", "Parent", "Action"]} rows={plan.wbs.filter((w) => w.action !== "UNCHANGED").map((w) => [w.code, w.name, w.parentCode ?? "", w.action])} />
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Milestones ({plan.milestones.filter((m) => m.action !== "UNCHANGED").length} changes)</h3>
            <SimpleTable
              headers={["Milestone", "Name", "Baseline", "Forecast", "Actual", "Action"]}
              rows={plan.milestones.filter((m) => m.action !== "UNCHANGED").map((m) => [m.code, m.name, fmt(m.baselineDate), fmt(m.forecastDate ?? m.scheduledDate), fmt(m.actualDate), m.action])}
            />
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Progress history records to append ({plan.progress.length})</h3>
            <SimpleTable
              headers={["Activity ID", "Data Date", "Rev.", "Status", "Physical %", "Actual Start", "Actual Finish", "Remaining"]}
              rows={plan.progress.map((p) => [p.activityId, fmt(p.dataDate), p.revision, p.status.replace("_", " "), p.physicalPct, fmt(p.actualStart), fmt(p.actualFinish), fmt(p.remainingDuration)])}
            />
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Master data to create</h3>
            <SimpleTable
              headers={["Type", "Code", "Detail"]}
              rows={[
                ...plan.calendarsToCreate.map((c) => ["Calendar", c.code, `${c.workWeek.length}-day week, ${c.hoursPerDay} h/day`]),
                ...plan.subcontractorsToCreate.map((c) => ["Subcontractor", c, "Name = code; complete it in master data"]),
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
