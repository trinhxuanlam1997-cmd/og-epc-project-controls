import { Info } from "lucide-react";
import { SAMPLE_DATA_NOTICE } from "@/lib/sample-data";

export function SampleDataNotice() {
  return (
    <div role="note" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-foreground">
      <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <span>
        <strong className="text-warning">SAMPLE DATA.</strong> {SAMPLE_DATA_NOTICE}
      </span>
    </div>
  );
}
