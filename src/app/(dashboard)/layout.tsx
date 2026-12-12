import type { ReactNode } from "react";
import { Suspense } from "react";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getProjectOptions } from "@/lib/services/context-service";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  const { options } = await getProjectOptions();

  return (
    <div className="min-h-screen">
      <Suspense fallback={<aside className="fixed inset-y-0 left-0 hidden w-64 bg-sidebar lg:block" />}>
        <AppSidebar />
      </Suspense>
      <div className="lg:pl-64">
        <AppHeader options={options} user={{ name: user.name, email: user.email, roleLabel: user.roleLabel }} />
        <main className="mx-auto max-w-[1800px] p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
