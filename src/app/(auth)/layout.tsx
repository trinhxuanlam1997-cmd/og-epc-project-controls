import type { ReactNode } from "react";

/** Public pages (sign-in, password reset): outside the dashboard layout. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">O&amp;G EPC</div>
          <div className="text-lg font-semibold">Integrated Project Controls</div>
        </div>
        {children}
      </div>
    </div>
  );
}
