/**
 * Automated report narrative. Every statement is derived from the facts passed in and carries its
 * evidence (the figures it is based on). Delay causes are never inferred: only factors recorded in
 * the database (linked constraints, workfront conditions not ready, productivity below norm) are
 * cited, and a delay without any recorded factor is reported as "cause not recorded".
 */
import type { ReportKind } from "./periods";

export type NarrativeTone = "positive" | "neutral" | "warning" | "negative";

export interface NarrativeStatement {
  key: string;
  tone: NarrativeTone;
  text: string;
  evidence: string[];
}

export interface DelayedCriticalActivity {
  activityId: string;
  name: string;
  delayDays: number;
  /** Discipline name (for grouping). */
  discipline: string | null;
  /** An APPROVED / IN_PROGRESS recovery action is linked to the activity (or its WBS). */
  hasActiveRecovery: boolean;
  /** Factors recorded in the database for this activity (e.g. "Open constraint CR-011 (Engineering)"). */
  recordedFactors: string[];
}

export interface NarrativeFacts {
  kind: ReportKind;
  /** Tolerance on the schedule variance, in percentage points. */
  svTolerance: number;
  progress: {
    available: boolean;
    unavailableReason: string | null;
    planned: number | null;
    actual: number | null;
    variance: number | null;
    plannedInPeriod: number | null;
    actualInPeriod: number | null;
  };
  /** Discipline weight = share of the (filtered) scope 0–1; variance in percentage points. */
  /** `unassigned` = activities without a discipline: never named as the driving discipline. */
  disciplines: ReadonlyArray<{ label: string; weight: number; variance: number | null; unassigned?: boolean }>;
  /** Null when the schedule analysis is not available for the data date. */
  critical: { criticalCount: number; delayed: readonly DelayedCriticalActivity[] } | null;
  workfront: { activities: number; notReady: number; blockingByCondition: ReadonlyArray<{ label: string; count: number }> } | null;
  milestones: { total: number; overdue: number; delayed: number; achievedInPeriod: number } | null;
  manpower: { planned: number; actual: number; shortage: number } | null;
  productivity: { factor: number | null; periodManhours: number } | null;
  constraints: { open: number; overdue: number; onCritical: number; raisedInPeriod: number; closedInPeriod: number } | null;
  recovery: { active: number; behind: number; awaitingApproval: number } | null;
  /** Material items short within the look-ahead (null = not reported). Optional for older callers. */
  materials?: { items: number; late: number; shortItems: number; lookaheadTo: string } | null;
  /** Active risks at the data date (null = not reported). Optional for older callers. */
  risks?: { active: number; extremeOrHigh: number; expectedDelayDays: number; overdueActions: number } | null;
  hse: { lti: number; recordable: number; firstAid: number; nearMiss: number; manhours: number } | null;
  /** Data not available for the report (shown as statements, never replaced by assumptions). */
  dataGaps: readonly string[];
}

const pct = (v: number) => `${v.toFixed(1)}%`;
const pts = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)} pts`;
const list = (items: readonly string[], max = 5) => (items.length <= max ? items.join(", ") : `${items.slice(0, max).join(", ")} and ${items.length - max} more`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildNarrative(f: NarrativeFacts): NarrativeStatement[] {
  const out: NarrativeStatement[] = [];

  // 1. Overall progress.
  const p = f.progress;
  if (!p.available || p.planned === null || p.actual === null || p.variance === null) {
    out.push({ key: "progress-unavailable", tone: "warning", text: `Progress is not reported: ${p.unavailableReason ?? "no progress data for the data date"}.`, evidence: [] });
  } else {
    const evidence = [`Planned ${pct(p.planned)}`, `Actual ${pct(p.actual)}`, `Variance ${pts(p.variance)}`];
    if (p.plannedInPeriod !== null && p.actualInPeriod !== null) evidence.push(`Period: planned ${pts(p.plannedInPeriod)}, achieved ${pts(p.actualInPeriod)}`);
    if (p.variance < -f.svTolerance) {
      out.push({ key: "progress-behind", tone: "negative", text: `Actual progress (${pct(p.actual)}) is behind planned progress (${pct(p.planned)}) by ${Math.abs(p.variance).toFixed(1)} percentage points.`, evidence });
    } else if (p.variance > f.svTolerance) {
      out.push({ key: "progress-ahead", tone: "positive", text: `Actual progress (${pct(p.actual)}) is ahead of planned progress (${pct(p.planned)}) by ${p.variance.toFixed(1)} percentage points.`, evidence });
    } else {
      out.push({ key: "progress-on-plan", tone: "positive", text: `Actual progress (${pct(p.actual)}) is in line with planned progress (${pct(p.planned)}).`, evidence });
    }
    if (p.plannedInPeriod !== null && p.actualInPeriod !== null && p.plannedInPeriod > 0) {
      const ratio = p.actualInPeriod / p.plannedInPeriod;
      if (ratio < 0.9) {
        out.push({ key: "period-progress-low", tone: "warning", text: `Progress achieved in the period (${pts(p.actualInPeriod)}) is below the period plan (${pts(p.plannedInPeriod)}).`, evidence: [`Achieved ÷ planned in period = ${(ratio * 100).toFixed(0)}%`] });
      }
    }

    // 2. Disciplines driving the variance (contribution = weight × discipline variance).
    if (p.variance < -f.svTolerance) {
      const contributions = f.disciplines
        .filter((d) => d.variance !== null && d.weight > 0)
        .map((d) => ({ label: d.label, value: d.weight * d.variance!, variance: d.variance!, unassigned: d.unassigned === true }))
        .filter((c) => c.value < 0)
        .sort((a, b) => a.value - b.value);
      const totalNegative = contributions.reduce((s, c) => s + c.value, 0);
      const top = contributions[0];
      if (top && totalNegative < 0) {
        const share = top.value / totalNegative;
        const evidence = contributions.slice(0, 4).map((c) => `${c.label}: discipline variance ${pts(c.variance)}, contribution ${pts(c.value)} to the overall variance`);
        if (top.unassigned && share >= 0.4) {
          out.push({ key: "variance-unassigned", tone: "warning", text: `${(share * 100).toFixed(0)}% of the negative schedule variance comes from activities without a discipline: the driving discipline cannot be identified until disciplines are assigned.`, evidence });
        } else if (share >= 0.4) {
          out.push({ key: "variance-driver", tone: "negative", text: `${top.label} activities are driving the current schedule variance (${(share * 100).toFixed(0)}% of the negative contribution).`, evidence });
        } else {
          out.push({ key: "variance-spread", tone: "warning", text: `The schedule variance is spread over several disciplines, mainly ${list(contributions.filter((c) => !c.unassigned).slice(0, 3).map((c) => c.label))}.`, evidence });
        }
      }
    }
  }

  // 3. Critical activities and recovery.
  if (f.critical) {
    const delayed = f.critical.delayed;
    const uncovered = delayed.filter((d) => !d.hasActiveRecovery);
    if (delayed.length === 0) {
      out.push({ key: "critical-ok", tone: "positive", text: `No critical activity is forecast to finish later than its baseline.`, evidence: [`${plural(f.critical.criticalCount, "critical activity", "critical activities")}`] });
    } else if (uncovered.length > 0) {
      out.push({
        key: "critical-recovery-needed",
        tone: "negative",
        text: `${uncovered.length === 1 ? "One critical activity requires" : `${uncovered.length} critical activities require`} recovery actions: forecast (website CPM) later than baseline with no approved recovery action.`,
        evidence: uncovered.slice(0, 8).map((d) => `${d.activityId} ${d.name}: +${d.delayDays} d`),
      });
    } else {
      out.push({ key: "critical-covered", tone: "warning", text: `${plural(delayed.length, "delayed critical activity", "delayed critical activities")} ${delayed.length === 1 ? "is" : "are"} covered by approved recovery actions.`, evidence: delayed.slice(0, 8).map((d) => `${d.activityId}: +${d.delayDays} d`) });
    }
    // Recorded factors only.
    const withFactors = delayed.filter((d) => d.recordedFactors.length > 0);
    for (const d of withFactors.slice(0, 5)) {
      out.push({ key: `delay-factors-${d.activityId}`, tone: "warning", text: `Recorded factors for the delay of ${d.activityId} (+${d.delayDays} d): ${d.recordedFactors.join("; ")}.`, evidence: d.recordedFactors });
    }
    const unexplained = delayed.filter((d) => d.recordedFactors.length === 0);
    if (unexplained.length > 0) {
      out.push({
        key: "delay-cause-not-recorded",
        tone: "neutral",
        text: `No delay cause is recorded in the database for ${plural(unexplained.length, "delayed critical activity", "delayed critical activities")} (${list(unexplained.map((d) => d.activityId))}); the cause is to be confirmed by the project team.`,
        evidence: [],
      });
    }
  }

  // 4. Workfront readiness: the most frequent blocking condition.
  if (f.workfront && f.workfront.activities > 0) {
    const w = f.workfront;
    const top = [...w.blockingByCondition].sort((a, b) => b.count - a.count)[0];
    if (w.notReady === 0) {
      out.push({ key: "workfront-ready", tone: "positive", text: `All ${w.activities} assessed construction activities have their workfront ready.`, evidence: [] });
    } else if (top && top.count > 0) {
      out.push({
        key: "workfront-blocking",
        tone: "warning",
        text: `${top.label} is affecting workfront readiness: it blocks ${plural(top.count, "activity", "activities")} of the ${w.notReady} not ready.`,
        evidence: w.blockingByCondition.filter((c) => c.count > 0).slice(0, 5).map((c) => `${c.label}: ${c.count}`),
      });
    }
  }

  // 5. Milestones.
  if (f.milestones && f.milestones.total > 0) {
    const m = f.milestones;
    if (m.overdue > 0 || m.delayed > 0) {
      out.push({ key: "milestones-late", tone: "negative", text: `${plural(m.overdue, "milestone")} overdue and ${plural(m.delayed, "milestone")} forecast later than baseline (milestone forecast dates).`, evidence: [`${m.total} milestones in the report`] });
    } else {
      out.push({ key: "milestones-ok", tone: "positive", text: `No milestone is overdue or forecast later than baseline (milestone forecast dates).`, evidence: [`${m.total} milestones in the report`] });
    }
    if (m.achievedInPeriod > 0) out.push({ key: "milestones-achieved", tone: "positive", text: `${plural(m.achievedInPeriod, "milestone")} achieved in the period.`, evidence: [] });
  }

  // 6. Manpower and productivity.
  if (f.manpower && f.manpower.planned > 0) {
    const m = f.manpower;
    const ratio = m.actual / m.planned;
    if (ratio < 0.95 || m.shortage > 0) {
      out.push({ key: "manpower-short", tone: ratio < 0.9 ? "negative" : "warning", text: `Actual manpower (${m.actual}) is ${ratio < 1 ? `${((1 - ratio) * 100).toFixed(0)}% below` : "at"} plan (${m.planned}); recorded shortage ${m.shortage} persons.`, evidence: [`Actual ÷ planned = ${(ratio * 100).toFixed(0)}%`] });
    } else {
      out.push({ key: "manpower-ok", tone: "positive", text: `Actual manpower (${m.actual}) meets the plan (${m.planned}).`, evidence: [] });
    }
  }
  if (f.productivity && f.productivity.factor !== null && f.productivity.periodManhours > 0) {
    const pf = f.productivity.factor;
    out.push({
      key: "productivity",
      tone: pf >= 1 ? "positive" : pf >= 0.9 ? "warning" : "negative",
      text: pf >= 1 ? `Construction productivity is at or better than norm (PF ${pf.toFixed(2)}).` : `Construction productivity is below norm (PF ${pf.toFixed(2)}).`,
      evidence: [`Earned ÷ actual manhours in the period, ${Math.round(f.productivity.periodManhours)} actual MH`],
    });
  }

  // 7. Constraints and recovery.
  if (f.constraints) {
    const c = f.constraints;
    if (c.open > 0) {
      out.push({
        key: "constraints-open",
        tone: c.onCritical > 0 || c.overdue > 0 ? "negative" : "warning",
        text: `${plural(c.open, "constraint")} open, of which ${c.overdue} overdue and ${c.onCritical} on critical activities.`,
        evidence: [`Raised in period: ${c.raisedInPeriod}`, `Closed in period: ${c.closedInPeriod}`],
      });
    } else {
      out.push({ key: "constraints-none", tone: "positive", text: `No open constraint.`, evidence: [] });
    }
  }
  if (f.recovery && (f.recovery.active > 0 || f.recovery.awaitingApproval > 0)) {
    const r = f.recovery;
    out.push({
      key: "recovery-status",
      tone: r.behind > 0 ? "warning" : "neutral",
      text: `${plural(r.active, "recovery action")} active${r.behind > 0 ? `, ${r.behind} forecast later than the revised finish` : ""}${r.awaitingApproval > 0 ? `; ${r.awaitingApproval} awaiting approval` : ""}.`,
      evidence: [],
    });
  }

  // 7b. Materials and risks.
  if (f.materials && f.materials.items > 0) {
    const m = f.materials;
    out.push(
      m.shortItems > 0 || m.late > 0
        ? {
            key: "materials-short",
            tone: m.late > 0 ? "negative" : "warning",
            text: `${plural(m.shortItems, "material item")} not fully received with a need date up to ${m.lookaheadTo}${m.late > 0 ? `, ${m.late} already late` : ""}.`,
            evidence: [`${m.items} MTO items tracked`],
          }
        : { key: "materials-ok", tone: "positive", text: `No material shortage up to ${m.lookaheadTo}.`, evidence: [`${m.items} MTO items tracked`] },
    );
  }
  if (f.risks && (f.risks.active > 0 || f.risks.overdueActions > 0)) {
    const r = f.risks;
    out.push({
      key: "risks-active",
      tone: r.extremeOrHigh > 0 || r.overdueActions > 0 ? "warning" : "neutral",
      text: `${plural(r.active, "active risk")} (${r.extremeOrHigh} Extreme / High)${r.overdueActions > 0 ? `; ${plural(r.overdueActions, "mitigation action")} overdue` : ""}.`,
      evidence: [`Expected schedule delay Σ probability × impact: ${r.expectedDelayDays.toFixed(1)} days`],
    });
  }

  // 8. HSE.
  if (f.hse) {
    const h = f.hse;
    if (h.lti > 0 || h.recordable > 0) {
      out.push({ key: "hse-incident", tone: "negative", text: `${plural(h.recordable, "recordable injury", "recordable injuries")} (${h.lti} LTI) reported in the period.`, evidence: [`${Math.round(h.manhours)} manhours worked`] });
    } else {
      out.push({ key: "hse-ok", tone: "positive", text: `No lost time or recordable injury in the period (${Math.round(h.manhours).toLocaleString("en-US")} manhours).`, evidence: [`Near misses: ${h.nearMiss}`, `First aid cases: ${h.firstAid}`] });
    }
  }

  for (const gap of f.dataGaps) out.push({ key: `gap-${gap}`, tone: "neutral", text: gap, evidence: [] });
  return out;
}
