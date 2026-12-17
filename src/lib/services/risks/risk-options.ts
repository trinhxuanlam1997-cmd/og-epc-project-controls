/** Risk register option lists (client-safe: no database import). */
import type { RiskActionStatus, RiskStatus } from "@/lib/types/database";

export type RiskResponse = "AVOID" | "MITIGATE" | "TRANSFER" | "ACCEPT";

export const RISK_STATUSES: readonly RiskStatus[] = ["OPEN", "MITIGATING", "OCCURRED", "CLOSED"];
export const RISK_STATUS_LABEL: Record<RiskStatus, string> = { OPEN: "Open", MITIGATING: "Mitigating", OCCURRED: "Occurred (issue)", CLOSED: "Closed" };
export const RISK_RESPONSES: readonly RiskResponse[] = ["AVOID", "MITIGATE", "TRANSFER", "ACCEPT"];
export const RISK_RESPONSE_LABEL: Record<RiskResponse, string> = { AVOID: "Avoid", MITIGATE: "Mitigate", TRANSFER: "Transfer", ACCEPT: "Accept" };
export const RISK_ACTION_STATUSES: readonly RiskActionStatus[] = ["OPEN", "IN_PROGRESS", "DONE", "CANCELLED"];
export const RISK_ACTION_STATUS_LABEL: Record<RiskActionStatus, string> = { OPEN: "Open", IN_PROGRESS: "In progress", DONE: "Done", CANCELLED: "Cancelled" };
export const PROBABILITY_LABEL: Record<number, string> = { 1: "Rare (≤ 20 %)", 2: "Unlikely (20–40 %)", 3: "Possible (40–60 %)", 4: "Likely (60–80 %)", 5: "Almost certain (> 80 %)" };
export const IMPACT_LABEL: Record<number, string> = { 1: "Negligible", 2: "Minor", 3: "Moderate", 4: "Major", 5: "Severe" };
