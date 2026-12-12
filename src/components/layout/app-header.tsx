import { Suspense } from "react";
import type { ProjectOption } from "@/lib/navigation/selection";
import { MobileNav } from "./mobile-nav";
import { ProjectSelector } from "./project-selector";
import { ReportingDateSelector } from "./reporting-date-selector";
import { SampleDataBadge } from "./sample-data-badge";
import { UserProfile } from "./user-profile";

export interface HeaderUser {
  name: string;
  email: string;
  roleLabel: string;
}

export function AppHeader({ options, user }: { options: ProjectOption[]; user: HeaderUser }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-4 border-b bg-card px-4 lg:px-6">
      <Suspense fallback={null}>
        <MobileNav />
      </Suspense>
      <Suspense fallback={<div className="h-10 w-64" />}>
        <div className="flex min-w-0 flex-1 items-end gap-4">
          <ProjectSelector options={options} />
          <ReportingDateSelector options={options} />
        </div>
      </Suspense>
      <div className="flex items-center gap-4">
        <Suspense fallback={null}>
          <SampleDataBadge options={options} />
        </Suspense>
        <UserProfile user={user} />
      </div>
    </header>
  );
}
