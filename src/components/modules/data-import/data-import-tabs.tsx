"use client";

import { CalendarRange, ClipboardList } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { ImportWizard } from "./import-wizard";
import { RegisterImport } from "./register-import";
import type { ProjectOption } from "./types";

type Tab = "SCHEDULE" | "REGISTER";

/** Data Import: schedule (Excel template / P6 XER / XML) or site & register data (Excel). */
export function DataImportTabs({ projects, initialProjectId, initialTab = "SCHEDULE" }: { projects: ProjectOption[]; initialProjectId: string; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const button = (t: Tab, label: string, Icon: typeof CalendarRange) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === t}
      onClick={() => setTab(t)}
      className={cn("inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium", tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
    >
      <Icon className="size-4" /> {label}
    </button>
  );
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="What to import" className="inline-flex gap-1 rounded-lg border bg-card p-1">
        {button("SCHEDULE", "Schedule (Excel / P6)", CalendarRange)}
        {button("REGISTER", "Site & register data", ClipboardList)}
      </div>
      {tab === "SCHEDULE" ? <ImportWizard initialProjects={projects} initialProjectId={initialProjectId} /> : <RegisterImport projects={projects} initialProjectId={initialProjectId} />}
    </div>
  );
}
