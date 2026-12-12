"use client";

import { Database } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { PROJECT_PARAM, resolveSelection, type ProjectOption } from "@/lib/navigation/selection";
import { SAMPLE_DATA_LABEL } from "@/lib/sample-data";

/** Shown only while the selected project is a SAMPLE DATA project. */
export function SampleDataBadge({ options }: { options: ProjectOption[] }) {
  const params = useSearchParams();
  const selection = resolveSelection(options, params.get(PROJECT_PARAM), null);
  if (!selection?.project.isSample) return null;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning-soft px-2 py-1 text-xs font-semibold text-warning"
      title="The selected project is generated sample data"
    >
      <Database className="size-3.5" aria-hidden />
      {SAMPLE_DATA_LABEL}
    </span>
  );
}
