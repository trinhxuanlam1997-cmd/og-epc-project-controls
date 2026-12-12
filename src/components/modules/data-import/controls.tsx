/** Small form controls styled like shadcn/ui inputs (native elements for accessibility). */
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

const control =
  "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50";

export function TextInput({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, className)} {...props} />;
}

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(control, "pr-8", className)} {...props} />;
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Numbered wizard step frame. */
export function Step({
  number,
  title,
  description,
  state,
  children,
  actions,
}: {
  number: number;
  title: string;
  description?: string;
  state: "active" | "done" | "locked";
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`step-${number}`}
      className={cn("min-w-0 rounded-xl border bg-card p-4 shadow-xs", state === "locked" && "opacity-60")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
              state === "done" ? "bg-success text-white" : state === "active" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            {number}
          </span>
          <div className="min-w-0">
            <h2 id={`step-${number}`} className="text-sm font-semibold text-primary">
              {title}
            </h2>
            {description && <p className="text-xs text-muted-foreground">{description}</p>}
          </div>
        </div>
        {actions}
      </div>
      {state !== "locked" && children && <div className="mt-4">{children}</div>}
    </section>
  );
}

export function Notice({ tone, children }: { tone: "error" | "warning" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-critical/40 bg-critical/5 text-critical",
    warning: "border-warning/40 bg-warning/5 text-warning",
    success: "border-success/40 bg-success/5 text-success",
    info: "border-primary/20 bg-primary/5 text-primary",
  }[tone];
  return <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-md border px-3 py-2 text-sm", styles)}>{children}</div>;
}
