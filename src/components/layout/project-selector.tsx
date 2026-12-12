"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PROJECT_PARAM, resolveSelection, type ProjectOption } from "@/lib/navigation/selection";

export function ProjectSelector({ options }: { options: ProjectOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selection = resolveSelection(options, searchParams.get(PROJECT_PARAM), null);
  if (!selection) return null;

  const onChange = (projectId: string) => {
    // A new project starts at its own latest reporting date.
    const params = new URLSearchParams({ [PROJECT_PARAM]: projectId });
    router.push(`${pathname}?${params.toString()}`);
  };

  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Project</span>
      <Select value={selection.project.id} onValueChange={onChange}>
        <SelectTrigger size="sm" className="w-[min(26rem,42vw)] bg-white" aria-label="Select project">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {options.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              <span className="font-medium">{p.code}</span>
              <span className="text-muted-foreground">{p.name}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
