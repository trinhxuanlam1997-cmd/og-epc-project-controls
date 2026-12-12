"use client";

import { useState } from "react";
import { PlannedActualChart } from "@/components/charts/planned-actual-chart";
import { NoData } from "@/components/shared/no-data";
import { cn } from "@/lib/utils";

interface LevelData {
  level: string;
  label: string;
  items: Array<{ label: string; planned: number | null; actual: number | null }>;
}

export function AreaProgressTabs({ levels, fileName }: { levels: LevelData[]; fileName: string }) {
  const firstWithData = levels.find((l) => l.items.length > 0)?.level ?? levels[0]?.level ?? "";
  const [selected, setSelected] = useState(firstWithData);
  const current = levels.find((l) => l.level === selected);
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Area level" className="flex flex-wrap gap-1">
        {levels.map((l) => (
          <button
            key={l.level}
            type="button"
            role="tab"
            aria-selected={l.level === selected}
            onClick={() => setSelected(l.level)}
            className={cn("rounded-md border px-3 py-1 text-sm", l.level === selected ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-foreground")}
          >
            {l.label} <span className="text-xs opacity-75">({l.items.length})</span>
          </button>
        ))}
      </div>
      {current && current.items.length > 0 ? (
        <PlannedActualChart items={current.items} fileName={`${fileName}_${current.level.toLowerCase()}`} ariaLabel={`Planned versus actual progress by ${current.label}`} />
      ) : (
        <NoData message={`No ${current?.label.toLowerCase() ?? "area"} is defined for the activities in this selection.`} />
      )}
    </div>
  );
}
