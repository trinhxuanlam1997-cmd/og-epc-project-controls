"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Error state of the module pages: nothing is shown from an incomplete calculation. */
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 rounded-lg border border-critical/40 bg-critical-soft py-16 text-center">
      <TriangleAlert className="size-8 text-critical" aria-hidden />
      <div>
        <p className="font-semibold text-critical">This page could not be displayed.</p>
        <p className="text-sm text-muted-foreground">No figures are shown from an incomplete calculation.{error.digest ? ` Reference: ${error.digest}` : ""}</p>
      </div>
      <Button type="button" variant="outline" onClick={reset}>
        <RotateCcw /> Try again
      </Button>
    </div>
  );
}
