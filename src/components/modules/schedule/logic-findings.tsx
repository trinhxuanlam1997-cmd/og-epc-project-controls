"use client";

import { Check, Loader2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LOGIC_RULES, type LogicFinding, type LogicRule } from "@/lib/domain/cpm/logic-validation";
import { cn } from "@/lib/utils";
import { Notice, TextInput } from "../data-import/controls";

export function LogicFindings({
  projectId,
  findings,
  counts,
  exceptionIds,
  canApprove,
}: {
  projectId: string;
  findings: LogicFinding[];
  counts: Record<LogicRule, number>;
  /** Exception id by "rule|activity|related" (to remove). */
  exceptionIds: Record<string, string>;
  canApprove: boolean;
}) {
  const router = useRouter();
  const [rule, setRule] = useState<LogicRule | "ALL">("ALL");
  const [editing, setEditing] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useMemo(() => findings.filter((f) => rule === "ALL" || f.rule === rule), [findings, rule]);
  const key = (f: LogicFinding) => `${f.rule}|${f.activityId}|${f.relatedId}`;

  async function call(url: string, init: RequestInit) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      if (!res.ok && res.status !== 204) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Request failed.");
      setEditing(null);
      setReason("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">
        <button type="button" onClick={() => setRule("ALL")} className={cn("rounded-md border px-2.5 py-1 text-xs", rule === "ALL" ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
          All ({findings.length})
        </button>
        {(Object.keys(LOGIC_RULES) as LogicRule[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRule(r)}
            className={cn("rounded-md border px-2.5 py-1 text-xs", rule === r ? "border-primary bg-primary text-primary-foreground" : "bg-background", counts[r] > 0 && rule !== r && (LOGIC_RULES[r].severity === "ERROR" ? "border-critical text-critical" : "border-warning text-warning"))}
            title={LOGIC_RULES[r].description}
          >
            {LOGIC_RULES[r].label} ({counts[r]})
          </button>
        ))}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!canApprove && <p className="text-xs text-muted-foreground">Approving exceptions requires a Project Admin or Planning Manager.</p>}
      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">No finding for this rule.</p>
      ) : (
        <div className="max-h-[560px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 bg-card">
              <TableRow>
                <TableHead>Rule</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead>Related</TableHead>
                <TableHead className="min-w-72">Finding</TableHead>
                <TableHead className="min-w-64">Exception</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((f, i) => (
                <TableRow key={`${key(f)}-${i}`} className={cn(f.exception && "opacity-60")}>
                  <TableCell className="whitespace-nowrap">
                    <Badge className={f.severity === "ERROR" ? "bg-critical text-white" : "bg-warning text-white"}>{LOGIC_RULES[f.rule].label}</Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{f.activityId}</TableCell>
                  <TableCell className="font-mono text-xs">{f.relatedId || "—"}</TableCell>
                  <TableCell className="text-xs whitespace-normal">{f.message}</TableCell>
                  <TableCell className="text-xs whitespace-normal">
                    {f.exception ? (
                      <div className="flex items-start gap-2">
                        <span>
                          <span className="font-semibold text-success">Approved:</span> {f.exception.reason}{" "}
                          <span className="text-muted-foreground">
                            ({f.exception.approvedByName ?? ""} {f.exception.approvedAt.slice(0, 10)})
                          </span>
                        </span>
                        {canApprove && exceptionIds[key(f)] && (
                          <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => call(`/api/schedule/exceptions/${exceptionIds[key(f)]}`, { method: "DELETE" })}>
                            <Undo2 /> Revoke
                          </Button>
                        )}
                      </div>
                    ) : editing === `${key(f)}-${i}` ? (
                      <div className="flex gap-1">
                        <TextInput aria-label="Reason for the exception" className="h-7 text-xs" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (min. 5 characters)" />
                        <Button
                          type="button"
                          size="xs"
                          disabled={busy || reason.trim().length < 5}
                          onClick={() => call("/api/schedule/exceptions", { method: "POST", body: JSON.stringify({ projectId, rule: f.rule, activityCode: f.activityId, relatedCode: f.relatedId, reason }) })}
                        >
                          {busy ? <Loader2 className="animate-spin" /> : <Check />} Approve
                        </Button>
                      </div>
                    ) : canApprove && f.rule !== "CIRCULAR_LOGIC" ? (
                      <Button type="button" variant="outline" size="xs" onClick={() => setEditing(`${key(f)}-${i}`)}>
                        Mark as approved exception
                      </Button>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
