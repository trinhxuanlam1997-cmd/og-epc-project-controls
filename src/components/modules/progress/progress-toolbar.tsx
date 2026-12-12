"use client";

import { Loader2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/** View switch of the Schedule Management page; project and Data Date come from the header. */
export function ProgressToolbar({ view, project, dataDate }: { view: "progress" | "weighting"; project: string; dataDate: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const go = (v: "progress" | "weighting") => {
    const next = new URLSearchParams(params.toString());
    if (v === "progress") next.delete("view");
    else next.set("view", v);
    startTransition(() => router.push(`${pathname}?${next.toString()}`));
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 shadow-xs">
      <div className="text-sm">
        <span className="font-semibold text-primary">{project}</span>
        <span className="text-muted-foreground"> · Data Date </span>
        <span className="font-semibold">{formatDate(dataDate)}</span>
      </div>
      <div role="tablist" aria-label="View" className="ml-auto flex rounded-md border p-0.5">
        {(["progress", "weighting"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => go(v)}
            className={cn("rounded px-3 py-1.5 text-sm font-medium", view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {v === "progress" ? "Progress Analysis" : "Weighting Configuration"}
          </button>
        ))}
      </div>
      {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
    </div>
  );
}
