import { riskRating, type RiskRating } from "@/lib/domain/risks/risk-register";
import { IMPACT_LABEL, PROBABILITY_LABEL } from "@/lib/services/risks/risk-options";
import { cn } from "@/lib/utils";

export const RATING_CELL: Record<RiskRating, string> = {
  EXTREME: "bg-[#8e1b1b] text-white",
  HIGH: "bg-critical/85 text-white",
  MEDIUM: "bg-warning/80 text-white",
  LOW: "bg-success/70 text-white",
};

export const RATING_BADGE: Record<RiskRating, string> = {
  EXTREME: "bg-[#8e1b1b] text-white",
  HIGH: "bg-critical text-white",
  MEDIUM: "bg-warning text-white",
  LOW: "bg-success/15 text-success",
};

/** 5×5 probability × impact heat map; each cell shows the number of active risks. */
export function RiskMatrix({ cells }: { cells: number[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-center text-xs" aria-label="Risk matrix: probability by impact, number of active risks per cell">
        <tbody>
          {[5, 4, 3, 2, 1].map((p) => (
            <tr key={p}>
              <th scope="row" className="w-28 pr-1 text-right font-normal text-muted-foreground" title={PROBABILITY_LABEL[p]}>
                P{p} <span className="hidden sm:inline">{PROBABILITY_LABEL[p]?.split(" (")[0]}</span>
              </th>
              {[1, 2, 3, 4, 5].map((i) => {
                const count = cells[p - 1]?.[i - 1] ?? 0;
                const rating = riskRating(p * i);
                return (
                  <td key={i} className={cn("h-11 rounded font-semibold tabular-nums", RATING_CELL[rating], count === 0 && "opacity-35")} title={`P${p} × I${i} = ${p * i} (${rating}) — ${count} risk(s)`}>
                    {count || ""}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr>
            <td />
            {[1, 2, 3, 4, 5].map((i) => (
              <th key={i} scope="col" className="pt-1 font-normal text-muted-foreground">
                I{i} <span className="hidden sm:inline">{IMPACT_LABEL[i]}</span>
              </th>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-muted-foreground">Score = probability × impact: Low 1–4 · Medium 5–9 · High 10–16 · Extreme 20–25. Active risks (Open, Mitigating) only.</p>
    </div>
  );
}
