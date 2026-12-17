import type { ReactNode } from "react";
import { NoData } from "@/components/shared/no-data";
import { formatDate } from "@/lib/format";
import { Notice } from "../data-import/controls";
import type { ConstructionLoad } from "./load";

export function ConstructionPageFrame({ title, description, load, children }: { title: string; description: string; load: ConstructionLoad; children: (data: Extract<ConstructionLoad, { kind: "ok" }>["data"]) => ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-primary">{title}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
        {load.kind === "ok" && (
          <div className="rounded-lg border-2 border-primary/20 bg-card px-4 py-2 text-right">
            <div className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Data Date</div>
            <div className="text-lg font-semibold text-primary tabular-nums">{formatDate(load.data.project.dataDate)}</div>
            <div className="text-xs text-muted-foreground">
              {load.data.project.code} · {load.data.project.name}
            </div>
          </div>
        )}
      </div>
      {load.kind === "ok" && load.isSample && <Notice tone="warning">SAMPLE DATA project: construction quantities, materials, workfront, manpower, constraints and recovery actions are generated for demonstration.</Notice>}
      {load.kind === "error" && <Notice tone="error">The construction data could not be loaded. See the server log.</Notice>}
      {load.kind === "empty" && <NoData message="No project is available." />}
      {load.kind === "ok" && load.data.activities.length === 0 && <NoData message="The project has no activities. Import a schedule first: construction records are linked to activities." />}
      {load.kind === "ok" && load.data.activities.length > 0 && children(load.data)}
    </div>
  );
}
