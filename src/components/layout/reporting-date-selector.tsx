"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate } from "@/lib/format";
import { DATE_PARAM, PROJECT_PARAM, resolveSelection, type ProjectOption } from "@/lib/navigation/selection";

export function ReportingDateSelector({ options }: { options: ProjectOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selection = resolveSelection(options, searchParams.get(PROJECT_PARAM), searchParams.get(DATE_PARAM));
  if (!selection) return null;

  const onChange = (date: string) => {
    const params = new URLSearchParams({ [PROJECT_PARAM]: selection.project.id, [DATE_PARAM]: date });
    router.push(`${pathname}?${params.toString()}`);
  };

  return (
    <div className="flex flex-col">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Reporting date (cut-off)</span>
      <Select value={selection.reportingDate} onValueChange={onChange}>
        <SelectTrigger size="sm" className="w-40 bg-white" aria-label="Select reporting date">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" className="max-h-72">
          {selection.project.reportingDates.map((d, i) => (
            <SelectItem key={d} value={d}>
              {formatDate(d)}
              {i === 0 ? <span className="text-xs text-muted-foreground">(latest)</span> : null}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
