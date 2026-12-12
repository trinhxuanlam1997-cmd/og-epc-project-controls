"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidebarNav } from "./app-sidebar";
import { BrandLogo } from "./brand-logo";
import { useSelectionQuery } from "./use-selection-query";

/** Navigation drawer for screens narrower than the fixed desktop sidebar. */
export function MobileNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const query = useSelectionQuery();

  return (
    <div className="lg:hidden">
      <Button variant="ghost" size="icon" aria-label="Open navigation" onClick={() => setOpen(true)}>
        <Menu className="size-5" />
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 flex">
          <div className="flex w-72 flex-col bg-sidebar text-sidebar-foreground">
            <div className="relative">
              <BrandLogo />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close navigation"
                className="absolute top-3.5 right-2 text-primary"
                onClick={() => setOpen(false)}
              >
                <X className="size-5" />
              </Button>
            </div>
            <SidebarNav pathname={pathname} query={query} onNavigate={() => setOpen(false)} />
          </div>
          <button type="button" aria-label="Close navigation" className="flex-1 bg-black/40" onClick={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
