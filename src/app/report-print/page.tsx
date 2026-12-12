import type { Metadata } from "next";
import { PrintToolbar } from "@/components/modules/reports/print-toolbar";
import { ReportDocument } from "@/components/modules/reports/report-document";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getSelection } from "@/lib/services/context-service";
import { hasAccess } from "@/lib/services/security/access-service";
import { ReportRequestError } from "@/lib/services/reporting/report-builder";
import { loadReportForView } from "@/lib/services/reporting/report-loader";
import { parseReportParams } from "@/lib/services/reporting/report-params";

export const metadata: Metadata = { title: "Progress Report – print" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Printable web report (A4). PDF = the browser's “Save as PDF”. Same content as the Excel export. */
export default async function ReportPrintPage({ searchParams }: Props) {
  const params = await searchParams;
  const qs = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === "string" && k !== "print" ? [[k, v]] : [])));
  const back = `/progress-reports?${qs.toString()}`;
  const selection = await getSelection(params);
  if (!selection?.project.dbId) return <Message back={back} text="Select a project connected to the database." />;
  const db = await getDatabase();
  const user = await getCurrentUser();
  // Printing / Save as PDF is an export.
  if (!(await hasAccess(db, user, selection.project.dbId, "exportData"))) return <Message back={back} text="You do not have the Export Data permission on this project." />;
  let loaded;
  try {
    loaded = await loadReportForView(db, user, selection.project.dbId, selection.reportingDate, parseReportParams(params));
  } catch (e) {
    if (e instanceof ReportRequestError) return <Message back={back} text={e.message} />;
    throw e;
  }
  if (!loaded) return <Message back={back} text="Report revision not found (or not issued to you)." />;
  return (
    <div className="min-h-screen bg-muted/40 print:bg-white">
      <PrintToolbar backHref={back} autoPrint={params.print === "1"} label={`${loaded.model.documentNumber} · ${loaded.issue.revision}`} />
      <div className="py-4 print:py-0">
        <ReportDocument model={loaded.model} issue={loaded.issue} />
      </div>
    </div>
  );
}

function Message({ back, text }: { back: string; text: string }) {
  return (
    <div className="mx-auto max-w-xl p-8 text-sm">
      <p className="mb-3">{text}</p>
      <a href={back} className="text-primary hover:underline">
        Back to Progress Reports
      </a>
    </div>
  );
}
