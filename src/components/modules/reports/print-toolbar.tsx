"use client";

import { ArrowLeft, Printer } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** Toolbar of the printable report (hidden when printing). `autoPrint` opens the print dialog (Save as PDF). */
export function PrintToolbar({ backHref, autoPrint, label }: { backHref: string; autoPrint: boolean; label: string }) {
  useEffect(() => {
    if (!autoPrint) return;
    // Let the charts finish their first render before printing.
    const t = window.setTimeout(() => window.print(), 1200);
    return () => window.clearTimeout(t);
  }, [autoPrint]);
  return (
    <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-white/95 px-4 py-2 print:hidden">
      <a href={backHref} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
        <ArrowLeft className="size-4" /> Back to Progress Reports
      </a>
      <span className="truncate text-xs text-muted-foreground">{label} · use “Save as PDF” in the print dialog for a PDF file (A4)</span>
      <Button size="sm" onClick={() => window.print()}>
        <Printer className="size-4" /> Print / PDF
      </Button>
    </div>
  );
}
