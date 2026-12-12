"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MODULE_GROUPS, MODULES } from "@/config/navigation";
import { cn } from "@/lib/utils";
import { BrandLogo } from "./brand-logo";
import { useSelectionQuery } from "./use-selection-query";

export function AppSidebar() {
  const pathname = usePathname();
  const query = useSelectionQuery();

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
      <BrandLogo />
      <SidebarNav pathname={pathname} query={query} />
    </aside>
  );
}

export function SidebarNav({
  pathname,
  query,
  onNavigate,
}: {
  pathname: string;
  query: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2 py-3">
      {MODULE_GROUPS.map((group) => (
        <div key={group} className="mb-3">
          <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/70">
            {group}
          </div>
          <ul className="space-y-0.5">
            {MODULES.filter((m) => m.group === group).map((m) => {
              const href = `/${m.slug}`;
              const active = pathname === href;
              const Icon = m.icon;
              return (
                <li key={m.slug}>
                  <Link
                    href={`${href}${query}`}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm",
                      active
                        ? "bg-sidebar-active font-medium text-sidebar-active-foreground"
                        : "hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className="truncate">{m.title}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
