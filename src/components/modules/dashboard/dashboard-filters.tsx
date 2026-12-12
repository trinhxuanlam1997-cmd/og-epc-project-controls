"use client";

import { Download, Loader2, RotateCcw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { DASHBOARD_PARAMS } from "@/lib/services/dashboard/dashboard-params";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, TextInput } from "../data-import/controls";

interface Option {
  id: string;
  code: string;
  name: string;
}

const AREA_TYPE_LABEL: Record<string, string> = { ZONE: "Zone", UNIT: "Unit", MODULE: "Module", AREA: "Area" };
const FILTER_KEYS = [DASHBOARD_PARAMS.discipline, DASHBOARD_PARAMS.area, DASHBOARD_PARAMS.contractor, DASHBOARD_PARAMS.from, DASHBOARD_PARAMS.to];

/**
 * Dashboard filters kept in the URL: every KPI, chart and table of the page is rendered on the server
 * for the same filter set. Project and Data Date are selected in the header.
 */
export function DashboardFilters({
  disciplines,
  areas,
  contractors,
  children,
}: {
  disciplines: Option[];
  areas: Array<Option & { type: string; depth: number }>;
  contractors: Option[];
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const value = (k: string) => params.get(k) ?? "";

  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    startTransition(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
  };
  const active = FILTER_KEYS.some((k) => params.get(k));
  const exportHref = `/api/dashboard/export?${params.toString()}`;

  return (
    <div className="relative">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 shadow-xs">
        <div className="w-44">
          <Field label="Discipline" htmlFor="f-discipline">
            <NativeSelect id="f-discipline" value={value(DASHBOARD_PARAMS.discipline)} onChange={(e) => set({ [DASHBOARD_PARAMS.discipline]: e.target.value })} disabled={disciplines.length === 0}>
              <option value="">All disciplines</option>
              {disciplines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-60">
          <Field label="Area (zone / unit / module)" htmlFor="f-area">
            <NativeSelect id="f-area" value={value(DASHBOARD_PARAMS.area)} onChange={(e) => set({ [DASHBOARD_PARAMS.area]: e.target.value })} disabled={areas.length === 0}>
              <option value="">All areas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {"\u00a0\u00a0".repeat(a.depth)}
                  {AREA_TYPE_LABEL[a.type] ?? a.type}: {a.code} {a.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="w-52">
          <Field label="Contractor" htmlFor="f-contractor">
            <NativeSelect id="f-contractor" value={value(DASHBOARD_PARAMS.contractor)} onChange={(e) => set({ [DASHBOARD_PARAMS.contractor]: e.target.value })} disabled={contractors.length === 0}>
              <option value="">All contractors</option>
              {contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} {c.name !== c.code ? `– ${c.name}` : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div>
          <span className="text-xs font-medium text-muted-foreground">Period</span>
          <div role="radiogroup" aria-label="Period" className="mt-1 flex rounded-md border p-0.5">
            {(["week", "month"] as const).map((p) => {
              const selected = (value(DASHBOARD_PARAMS.period) || "week") === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => set({ [DASHBOARD_PARAMS.period]: p === "week" ? "" : p })}
                  className={cn("rounded px-3 py-1 text-sm font-medium", selected ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {p === "week" ? "Weekly" : "Monthly"}
                </button>
              );
            })}
          </div>
        </div>
        <div className="w-36">
          <Field label="Manpower from" htmlFor="f-from">
            <TextInput id="f-from" type="date" value={value(DASHBOARD_PARAMS.from)} onChange={(e) => set({ [DASHBOARD_PARAMS.from]: e.target.value })} />
          </Field>
        </div>
        <div className="w-36">
          <Field label="Manpower to" htmlFor="f-to">
            <TextInput id="f-to" type="date" value={value(DASHBOARD_PARAMS.to)} onChange={(e) => set({ [DASHBOARD_PARAMS.to]: e.target.value })} />
          </Field>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {active && (
            <Button type="button" variant="ghost" size="sm" onClick={() => set(Object.fromEntries(FILTER_KEYS.map((k) => [k, ""])))}>
              <RotateCcw /> Reset filters
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <a href={exportHref}>
              <Download /> Export Excel
            </a>
          </Button>
        </div>
      </div>
      {pending && (
        <div className="absolute inset-x-0 -bottom-7 flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" /> Updating dashboard…
        </div>
      )}
      <div className={cn("transition-opacity", pending && "pointer-events-none opacity-50")}>{children}</div>
    </div>
  );
}
