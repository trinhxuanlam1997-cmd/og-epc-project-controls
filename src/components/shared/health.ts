import type { Health } from "@/lib/domain/kpis";

/** Tailwind classes for a health state (shared by KPI cards and badges). */
export const HEALTH_STYLES: Record<Health, { text: string; bg: string; border: string; dot: string }> = {
  good: { text: "text-success", bg: "bg-success-soft", border: "border-l-success", dot: "bg-success" },
  warning: { text: "text-warning", bg: "bg-warning-soft", border: "border-l-warning", dot: "bg-warning" },
  critical: { text: "text-critical", bg: "bg-critical-soft", border: "border-l-critical", dot: "bg-critical" },
  neutral: { text: "text-primary", bg: "bg-info-soft", border: "border-l-primary", dot: "bg-primary" },
};
