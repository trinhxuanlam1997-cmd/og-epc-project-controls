"use client";

import { CheckCircle2, Eye, FileSpreadsheet, Loader2, Printer, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import type { ReportRevisionSummary } from "@/lib/services/reporting/report-service";
import { Notice, TextInput } from "../data-import/controls";
import { useReportApi } from "./use-report-api";

const TONE = { DRAFT: "neutral", REVIEWED: "warning", APPROVED: "good", REJECTED: "critical" } as const;
const KIND = { DAILY: "Daily", WEEKLY: "Weekly", MONTHLY: "Monthly" } as const;
const dt = (iso: string | null) => (iso ? `${formatDate(iso.slice(0, 10))} ${iso.slice(11, 16)}` : "");

/** Report revisions with the review / approval workflow (buttons shown by role; enforced by the database). */
export function RevisionList({ projectId, revisions, baseQuery, selectedId }: { projectId: string; revisions: ReportRevisionSummary[]; baseQuery: string; selectedId: string | null }) {
  const api = useReportApi(projectId);
  const [comment, setComment] = useState<Record<string, string>>({});
  const decide = (id: string, decision: "REVIEW" | "APPROVE" | "REJECT") => api.send("decide", { id, decision, comment: comment[id] ?? null });
  const q = (id: string) => {
    const p = new URLSearchParams(baseQuery);
    p.set("revision", id);
    p.delete("view");
    return p.toString();
  };
  if (revisions.length === 0) return <p className="text-sm text-muted-foreground">No report revision has been generated for this project yet.</p>;
  return (
    <div className="space-y-2">
      {api.error && <Notice tone="error">{api.error}</Notice>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-2 pr-2">Report</th>
              <th className="pr-2">Period</th>
              <th className="pr-2">Data date</th>
              <th className="pr-2">Scope</th>
              <th className="pr-2">Rev</th>
              <th className="pr-2">Status</th>
              <th className="pr-2">Prepared / Reviewed / Approved</th>
              <th className="pr-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {revisions.map((r) => (
              <tr key={r.id} className={`border-b align-top ${r.id === selectedId ? "bg-primary/5" : ""}`}>
                <td className="py-2 pr-2 font-medium">{KIND[r.kind]}</td>
                <td className="pr-2 whitespace-nowrap">
                  {formatDate(r.periodStart)} – {formatDate(r.periodEnd)}
                </td>
                <td className="pr-2">{formatDate(r.dataDate)}</td>
                <td className="pr-2 text-xs">{r.scopeLabel}</td>
                <td className="pr-2 tabular-nums">{r.revision}</td>
                <td className="pr-2">
                  <StatusBadge label={r.status} health={TONE[r.status]} />
                </td>
                <td className="pr-2 text-xs">
                  <div>P: {r.preparedByName} · {dt(r.preparedAt)}</div>
                  <div>R: {r.reviewedByName ? `${r.reviewedByName} · ${dt(r.reviewedAt)}` : "—"}</div>
                  <div>A: {r.approvedByName ? `${r.approvedByName} · ${dt(r.approvedAt)}` : "—"}</div>
                  {(r.reviewComments || r.approvalComments) && <div className="mt-0.5 text-muted-foreground italic">“{r.approvalComments ?? r.reviewComments}”</div>}
                </td>
                <td className="pr-2">
                  <div className="flex flex-wrap gap-1">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`?${q(r.id)}`} scroll={false}>
                        <Eye /> View
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <a href={`/api/reports/export?${q(r.id)}`} aria-label={`Excel revision ${r.revision}`}>
                        <FileSpreadsheet />
                      </a>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <a href={`/report-print?${q(r.id)}&print=1`} target="_blank" rel="noopener" aria-label={`PDF revision ${r.revision}`}>
                        <Printer />
                      </a>
                    </Button>
                  </div>
                  {(r.canReview || r.canApprove) && (
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <TextInput className="h-8 w-44" placeholder="Comment (required to reject)" value={comment[r.id] ?? ""} onChange={(e) => setComment({ ...comment, [r.id]: e.target.value })} aria-label="Decision comment" />
                      <Button size="sm" onClick={() => decide(r.id, r.canReview ? "REVIEW" : "APPROVE")} disabled={api.busy}>
                        {api.busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} {r.canReview ? "Review" : "Approve"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => decide(r.id, "REJECT")} disabled={api.busy}>
                        <XCircle /> Reject
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">Review: Planning Manager / Project Admin. Approval: Project Manager / Project Director / Project Admin. The preparer cannot review or approve their own report, and the reviewer cannot approve it. Clients see approved revisions only.</p>
    </div>
  );
}
