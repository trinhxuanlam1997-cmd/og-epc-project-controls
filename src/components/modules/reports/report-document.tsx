/** The report document (rendering only): used by the web report and the printable / PDF view. */
import type { ReactNode } from "react";
import { ProductivityTrendChart } from "@/components/charts/construction-charts";
import { ManpowerForecastChart } from "@/components/charts/manpower-forecast-chart";
import { PlannedActualChart } from "@/components/charts/planned-actual-chart";
import { ProgressSCurveChart } from "@/components/charts/progress-s-curve-chart";
import { BRANDING } from "@/config/branding";
import type { NarrativeTone } from "@/lib/domain/reporting/narrative";
import { formatDate, formatNumber } from "@/lib/format";
import { isAvailable, type ActivityLine, type ReportModel, type Unavailable } from "@/lib/services/reporting/report-model";
import type { ReportIssueInfo } from "@/lib/services/reporting/report-params";
import { cn } from "@/lib/utils";

const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? "—" : formatNumber(v, d));
const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "—" : `${v.toFixed(d)}%`);
const signed = (v: number | null | undefined, unit = "") => (v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}${unit}`);
const dt = (iso: string | null | undefined) => (iso ? `${formatDate(iso.slice(0, 10))} ${iso.slice(11, 16)}` : "");

const TONE: Record<NarrativeTone, string> = {
  positive: "border-l-success",
  neutral: "border-l-muted-foreground/40",
  warning: "border-l-warning",
  negative: "border-l-critical",
};

function Section({ n, title, children, note }: { n: number; title: string; children: ReactNode; note?: string }) {
  return (
    <section className="report-section break-inside-avoid-page space-y-2 pt-4">
      <h2 className="border-b-2 border-primary pb-1 text-sm font-bold tracking-wide text-primary uppercase">
        {n}. {title}
      </h2>
      {children}
      {note && <p className="text-[10px] text-muted-foreground">{note}</p>}
    </section>
  );
}

function NotProduced({ s }: { s: Unavailable | undefined }) {
  return <p className="rounded border border-dashed px-3 py-2 text-xs text-muted-foreground italic">Not produced: {s?.reason ?? "no data"}.</p>;
}

function T({ head, rows, empty = "None.", align }: { head: string[]; rows: ReactNode[][]; empty?: string; align?: Array<"r" | undefined> }) {
  if (rows.length === 0) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <table className="report-table w-full border-collapse text-[11px]">
      <thead>
        <tr className="bg-primary text-primary-foreground">
          {head.map((h, i) => (
            <th key={h + i} className={cn("border border-primary px-1.5 py-1 text-left font-semibold", align?.[i] === "r" && "text-right")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="break-inside-avoid odd:bg-muted/40">
            {r.map((c, j) => (
              <td key={j} className={cn("border border-border px-1.5 py-0.5 align-top", align?.[j] === "r" && "text-right tabular-nums")}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Kpi({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className="rounded border border-border px-2 py-1.5">
      <div className="text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className={cn("text-base font-bold tabular-nums", tone === "good" && "text-success", tone === "bad" && "text-critical", tone === "warn" && "text-warning")}>{value}</div>
      {detail && <div className="text-[10px] text-muted-foreground">{detail}</div>}
    </div>
  );
}

const actHead = ["Activity ID", "Activity", "Discipline", "Area", "Start", "Finish", "TF (d)"];
const actRow = (a: ActivityLine): ReactNode[] => [<span key="i" className="font-mono">{a.activityId}</span>, a.name, a.discipline ?? "—", a.area ?? "—", formatDate(a.start), formatDate(a.finish), a.totalFloat ?? "—"];
const actAlign: Array<"r" | undefined> = [undefined, undefined, undefined, undefined, undefined, undefined, "r"];

export function ReportDocument({ model, issue }: { model: ReportModel; issue: ReportIssueInfo }) {
  const m = model;
  const p = m.progress;
  const file = m.documentNumber;
  let n = 0;
  const next = () => ++n;

  return (
    <article className="report-document mx-auto w-full max-w-[1000px] bg-white p-6 text-[12px] text-foreground print:max-w-none print:p-0">
      {/* Header */}
      <header className="flex items-start justify-between gap-4 border-b-4 border-primary pb-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={BRANDING.logo.src} alt={BRANDING.logo.alt} className="h-12 w-auto" />
        <div className="flex-1 text-center">
          <h1 className="text-lg font-bold text-primary uppercase">{m.title}</h1>
          <div className="text-sm font-semibold">
            {m.project.code} – {m.project.name}
          </div>
          {(m.project.client || m.project.location) && <div className="text-[11px] text-muted-foreground">{[m.project.client && `Client: ${m.project.client}`, m.project.location].filter(Boolean).join(" · ")}</div>}
        </div>
        {m.project.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={m.project.logo} alt={`${m.project.code} project logo`} className="h-12 w-auto max-w-[160px] object-contain" />
        ) : (
          <div className="flex h-12 min-w-[120px] items-center justify-center rounded border-2 border-primary px-2 text-sm font-bold text-primary">{m.project.code}</div>
        )}
      </header>

      {issue.preview && <div className="mt-2 rounded border-2 border-critical/60 bg-critical/5 px-3 py-1.5 text-center text-xs font-bold tracking-wide text-critical uppercase">Preview – not issued. Generate a revision and have it reviewed and approved to issue the report.</div>}
      {m.project.isSample && <div className="mt-2 rounded border border-warning/60 bg-warning/10 px-3 py-1 text-center text-[11px] font-semibold text-warning">SAMPLE DATA project – figures are fictitious</div>}

      {/* Identification */}
      <table className="mt-3 w-full border-collapse text-[11px]">
        <tbody>
          {[
            ["Document No.", m.documentNumber, "Revision", issue.revision],
            ["Reporting period", `${formatDate(m.period.start)} – ${formatDate(m.period.end)}`, "Status", issue.status],
            ["Data date", formatDate(m.dataDate), "Scope", m.scope.label],
            ["Generated", `${dt(m.generatedAt)} UTC`, "Weighting", p.weighting ?? "—"],
          ].map((r) => (
            <tr key={r[0]}>
              <th className="w-[16%] border border-border bg-muted px-2 py-1 text-left font-semibold">{r[0]}</th>
              <td className="w-[34%] border border-border px-2 py-1">{r[1]}</td>
              <th className="w-[16%] border border-border bg-muted px-2 py-1 text-left font-semibold">{r[2]}</th>
              <td className={cn("w-[34%] border border-border px-2 py-1", r[2] === "Status" && "font-bold")}>{r[3]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="mt-2 w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-primary text-primary-foreground">
            <th className="border border-primary px-2 py-1 text-left">Prepared By</th>
            <th className="border border-primary px-2 py-1 text-left">Reviewed By</th>
            <th className="border border-primary px-2 py-1 text-left">Approved By</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            {[issue.preparedBy, issue.reviewedBy, issue.approvedBy].map((s, i) => (
              <td key={i} className="h-12 border border-border px-2 py-1 align-top">
                <div className="font-semibold">{s?.name ?? ""}</div>
                <div className="text-[10px] text-muted-foreground">{s ? dt(s.at) : i === 0 ? "" : "Pending"}</div>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      {issue.comments.length > 0 && (
        <div className="mt-1 space-y-0.5 text-[11px]">
          {issue.comments.map((c) => (
            <div key={c.label}>
              <span className="font-semibold">{c.label} comments:</span> {c.text}
            </div>
          ))}
        </div>
      )}

      {/* Executive summary */}
      <Section n={next()} title={m.kind === "MONTHLY" ? "Project Executive Summary" : m.kind === "WEEKLY" ? "Executive Summary" : "Summary"} note="Automated narrative: each statement is derived from the figures shown in brackets. Delay causes are only cited when recorded in the database.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Kpi label="Planned" value={pct(p.planned)} detail={`at ${formatDate(m.dataDate)}`} />
          <Kpi label="Actual" value={pct(p.actual)} />
          <Kpi label="Variance" value={signed(p.variance, " pts")} tone={p.variance === null ? undefined : p.variance < -0.5 ? "bad" : "good"} />
          <Kpi label="PPI" value={p.ppi === null ? "—" : p.ppi.toFixed(2)} tone={p.ppi === null ? undefined : p.ppi < 0.95 ? "bad" : "good"} detail={`${p.activities.delayed} delayed · ${p.activities.critical} critical`} />
        </div>
        <ul className="space-y-1">
          {m.narrative.map((s) => (
            <li key={s.key} className={cn("border-l-4 bg-muted/30 py-1 pr-2 pl-2", TONE[s.tone])}>
              {s.text}
              {s.evidence.length > 0 && <span className="text-[10px] text-muted-foreground"> [{s.evidence.join("; ")}]</span>}
            </li>
          ))}
        </ul>
      </Section>

      {/* Progress */}
      <Section n={next()} title={m.kind === "DAILY" ? "Daily Progress" : m.kind === "WEEKLY" ? "Planned vs Actual" : "Overall Progress"}>
        {p.available ? (
          <T
            head={["Measure", "Planned", "Actual", "Variance"]}
            align={[undefined, "r", "r", "r"]}
            rows={[
              ["Cumulative progress at the data date", pct(p.planned), pct(p.actual), signed(p.variance, " pts")],
              ...(p.plannedInPeriod !== null ? [[`Progress in the period (curve points ${formatDate(p.periodFrom)} → ${formatDate(p.periodTo)})`, signed(p.plannedInPeriod, " pts"), signed(p.actualInPeriod, " pts"), p.actualInPeriod !== null ? signed(p.actualInPeriod - p.plannedInPeriod, " pts") : "—"]] : []),
              ...(p.forecastNext ? [[`Forecast at ${formatDate(p.forecastNext.date)}`, "", pct(p.forecastNext.pct), ""]] : []),
              ["Activities (total / completed / delayed / critical)", "", `${p.activities.total} / ${p.activities.completed} / ${p.activities.delayed} / ${p.activities.critical}`, ""],
            ]}
          />
        ) : (
          <NotProduced s={{ available: false, reason: p.reason ?? "no progress data" }} />
        )}
      </Section>

      {m.sCurve && m.sCurve.length > 1 && (
        <Section n={next()} title="S-Curve" note="Baseline, current planned, actual (to the data date) and forecast cumulative progress (%).">
          <ProgressSCurveChart points={m.sCurve} dataDate={m.dataDate} fileName={`${file}_s-curve`} />
        </Section>
      )}

      {m.baseline && (
        <Section n={next()} title="Baseline vs Current">
          {isAvailable(m.baseline) ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Kpi label="Baseline finish" value={formatDate(m.baseline.baselineFinish)} />
                <Kpi label="Forecast finish" value={formatDate(m.baseline.forecastFinish)} detail="Website CPM" />
                <Kpi label="Finish variance" value={m.baseline.finishVarianceDays === null ? "—" : `${m.baseline.finishVarianceDays > 0 ? "+" : ""}${m.baseline.finishVarianceDays} d`} tone={(m.baseline.finishVarianceDays ?? 0) > 0 ? "bad" : "good"} />
                <Kpi label="Activities slipped / improved" value={`${m.baseline.slipped} / ${m.baseline.improved}`} detail={`${m.baseline.unchanged} unchanged`} />
              </div>
              <T head={["Activity ID", "Activity", "Status", "Baseline finish", "Current finish", "Variance (d)"]} align={[undefined, undefined, undefined, undefined, undefined, "r"]} rows={m.baseline.topSlipping.map((r) => [<span key="i" className="font-mono">{r.activityId}</span>, r.name, r.status, formatDate(r.baselineFinish), formatDate(r.currentFinish), `+${r.finishVariance}`])} empty="No unfinished activity slipped against the baseline." />
            </>
          ) : (
            <NotProduced s={m.baseline} />
          )}
        </Section>
      )}

      {m.scheduleVariance && (
        <Section n={next()} title="Schedule Variance" note="SV = Actual − Planned (percentage points). Discipline SV with its weight in the scope.">
          <T head={["Discipline", "Weight", "SV (pts)"]} align={[undefined, "r", "r"]} rows={m.scheduleVariance.byDiscipline.map((d) => [d.label, pct(d.weight * 100), signed(d.variance)])} />
          <T head={["Period end", "Planned", "Actual", "SV (pts)"]} align={[undefined, "r", "r", "r"]} rows={m.scheduleVariance.trend.slice(-12).map((t) => [formatDate(t.date), pct(t.planned), pct(t.actual), signed(t.variance)])} />
        </Section>
      )}

      {m.criticalPath && (
        <Section n={next()} title="Critical Path Analysis">
          {isAvailable(m.criticalPath) ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Kpi label="Project early finish" value={formatDate(m.criticalPath.projectEarlyFinish)} detail={`Baseline ${formatDate(m.criticalPath.baselineFinish)}`} />
                <Kpi label="Critical / near-critical" value={`${m.criticalPath.critical} / ${m.criticalPath.nearCritical}`} />
                <Kpi label="Negative float" value={String(m.criticalPath.negativeFloat)} tone={m.criticalPath.negativeFloat > 0 ? "bad" : "good"} />
                <Kpi label="P6 critical flag" value={String(m.criticalPath.p6Critical)} detail={`${m.criticalPath.flagDifferences} differ from website`} />
              </div>
              <T head={["Driver (longest path)", "Activity", "Early start", "Early finish", "TF (d)"]} align={[undefined, undefined, undefined, undefined, "r"]} rows={m.criticalPath.drivers.map((d) => [<span key="i" className="font-mono">{d.activityId}</span>, d.name, formatDate(d.earlyStart), formatDate(d.earlyFinish), d.totalFloat ?? "—"])} />
              <p className="text-[10px] text-muted-foreground">{m.criticalPath.equivalence} Not supported: {m.criticalPath.unsupported.join(", ")}.</p>
            </>
          ) : (
            <NotProduced s={m.criticalPath} />
          )}
        </Section>
      )}

      {m.milestones && (
        <Section n={next()} title={m.kind === "MONTHLY" ? "Milestone Forecast" : "Milestone Status"} note={`Forecast = milestone forecast date recorded in the schedule (P6 / import); critical-activity and delay sections use website CPM dates and working-day delays, which can differ.${m.scope.filtered ? " Milestones are not filtered by discipline / area / contractor." : ""}`}>
          <T head={["Milestone", "Name", "Baseline", "Forecast", "Actual", "Var. (d)", "Status"]} align={[undefined, undefined, undefined, undefined, undefined, "r"]} rows={m.milestones.map((x) => [x.code, x.name, formatDate(x.baselineDate), formatDate(x.forecastDate), formatDate(x.actualDate), x.varianceDays === null ? "—" : `${x.varianceDays > 0 ? "+" : ""}${x.varianceDays}`, x.status])} />
        </Section>
      )}

      {m.disciplines && (
        <Section n={next()} title="Discipline Progress">
          <PlannedActualChart items={m.disciplines.filter((d) => d.hasActivities).map((d) => ({ label: d.label, planned: d.planned, actual: d.actual }))} fileName={`${file}_disciplines`} ariaLabel="Planned versus actual progress by discipline" />
          <T head={["Discipline", "Weight", "Planned", "Actual", "SV (pts)", "PPI"]} align={[undefined, "r", "r", "r", "r", "r"]} rows={m.disciplines.filter((d) => d.hasActivities).map((d) => [d.label, pct(d.weight * 100), pct(d.planned), pct(d.actual), signed(d.variance), d.ppi === null ? "—" : d.ppi.toFixed(2)])} />
        </Section>
      )}

      {m.keyActivities && (
        <Section n={next()} title="Key Activities">
          {isAvailable(m.keyActivities) ? (
            <>
              <h3 className="text-xs font-semibold">Started in the period ({m.keyActivities.started.length})</h3>
              <T head={actHead} align={actAlign} rows={m.keyActivities.started.map(actRow)} />
              <h3 className="text-xs font-semibold">Finished in the period ({m.keyActivities.finished.length})</h3>
              <T head={actHead} align={actAlign} rows={m.keyActivities.finished.map(actRow)} />
              <h3 className="text-xs font-semibold">In progress ({m.keyActivities.inProgress.length}, lowest float first)</h3>
              <T head={actHead} align={actAlign} rows={m.keyActivities.inProgress.slice(0, 25).map(actRow)} />
            </>
          ) : (
            <NotProduced s={m.keyActivities} />
          )}
        </Section>
      )}

      {m.critical && (
        <Section n={next()} title="Critical Activities" note="Unfinished activities critical by website CPM or by the imported P6 critical flag. Start / finish / TF = website CPM; delay = working days of forecast finish after baseline finish.">
          {isAvailable(m.critical) ? (
            <T head={[...actHead, "Baseline finish", "Delay (d)", "P6 flag"]} align={[...actAlign, undefined, "r"]} rows={m.critical.items.slice(0, 40).map((c) => [...actRow(c), formatDate(c.baselineFinish), c.delayDays ? `+${c.delayDays}` : "—", c.p6Critical ? "Yes" : "No"])} />
          ) : (
            <NotProduced s={m.critical} />
          )}
        </Section>
      )}

      {m.productivity && (
        <Section n={next()} title={m.kind === "DAILY" ? "Daily Productivity" : m.kind === "MONTHLY" ? "Productivity Analysis" : "Productivity"} note="PF = earned manhours (quantity × norm) ÷ actual manhours; > 1 = better than norm.">
          <div className="grid grid-cols-3 gap-2">
            <Kpi label="Productivity factor" value={m.productivity.factor === null ? "—" : m.productivity.factor.toFixed(2)} tone={m.productivity.factor === null ? undefined : m.productivity.factor >= 1 ? "good" : m.productivity.factor >= 0.9 ? "warn" : "bad"} />
            <Kpi label="Earned MH" value={num(m.productivity.earnedManhours)} />
            <Kpi label="Actual MH" value={num(m.productivity.actualManhours)} />
          </div>
          {m.productivity.trend.length > 1 && <ProductivityTrendChart points={m.productivity.trend.map((t) => ({ date: t.date, earnedManhours: t.earnedManhours, actualManhours: t.actualManhours, productivityFactor: t.factor }))} fileName={`${file}_productivity`} />}
          <T head={["Discipline", "Earned MH", "Actual MH", "PF"]} align={[undefined, "r", "r", "r"]} rows={m.productivity.byDiscipline.map((d) => [d.label, num(d.earnedManhours), num(d.actualManhours), d.factor === null ? "—" : d.factor.toFixed(2)])} empty="No installed quantity with manhours in the period." />
          {m.kind !== "MONTHLY" && (
            <T head={["Item", "Activity", "Unit", "Qty in period", "MH", "PF", "Cumulative", "%"]} align={[undefined, undefined, undefined, "r", "r", "r", "r", "r"]} rows={m.productivity.quantities.map((q) => [`${q.code} – ${q.description}`, q.activityId, q.uom, num(q.quantity, 1), num(q.manhours, 1), q.productivityFactor === null ? "—" : q.productivityFactor.toFixed(2), `${num(q.cumulative, 1)} / ${num(q.planned, 1)}`, pct(q.percent)])} empty="No quantity installed in the period." />
          )}
        </Section>
      )}

      {m.manpower && (
        <Section n={next()} title={m.kind === "MONTHLY" ? "Manpower Trend" : "Manpower"} note={`Persons on ${formatDate(m.manpower.date)}. Shortage = required (or planned) − actual, summed per record.`}>
          {m.manpower.totals ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Kpi label="Planned" value={num(m.manpower.totals.planned)} />
              <Kpi label="Actual" value={num(m.manpower.totals.actual)} tone={m.manpower.totals.actual < m.manpower.totals.planned ? "warn" : "good"} />
              <Kpi label="Required" value={num(m.manpower.totals.required)} />
              <Kpi label="Shortage" value={num(m.manpower.totals.shortage)} tone={m.manpower.totals.shortage > 0 ? "bad" : "good"} />
              <Kpi label="Overtime" value={`${num(m.manpower.totals.overtimeHours)} h`} />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No manpower recorded up to the data date.</p>
          )}
          {m.manpower.histogram.length > 0 && m.kind !== "DAILY" && <ManpowerForecastChart points={m.manpower.histogram} dataDate={m.dataDate} monthly={m.kind === "MONTHLY"} fileName={`${file}_manpower`} />}
          <div className="grid gap-2 sm:grid-cols-2">
            <T head={["Discipline", "Plan", "Actual", "Short", "OT (h)"]} align={[undefined, "r", "r", "r", "r"]} rows={m.manpower.byDiscipline.map((g) => [g.label, num(g.planned), num(g.actual), num(g.shortage), num(g.overtimeHours)])} />
            <T head={["Contractor", "Plan", "Actual", "Short", "OT (h)"]} align={[undefined, "r", "r", "r", "r"]} rows={m.manpower.byContractor.map((g) => [g.label, num(g.planned), num(g.actual), num(g.shortage), num(g.overtimeHours)])} />
          </div>
        </Section>
      )}

      {m.equipment && (
        <Section n={next()} title="Equipment" note="Confirmed daily site records only. Utilisation = working ÷ on site; availability = (on site − breakdown) ÷ on site. Several days = unit-days.">
          {isAvailable(m.equipment) ? (
            <T
              head={["Equipment", "Planned", "On site", "Working", "Breakdown", "Idle", "Utilisation", "Availability"]}
              align={[undefined, "r", "r", "r", "r", "r", "r", "r"]}
              rows={[...m.equipment.rows, m.equipment.total].map((e) => [e.type, e.planned, e.onSite, e.working, e.breakdown, e.idle, e.utilisation === null ? "—" : pct(e.utilisation * 100, 0), e.availability === null ? "—" : pct(e.availability * 100, 0)])}
            />
          ) : (
            <NotProduced s={m.equipment} />
          )}
        </Section>
      )}

      {m.hse && (
        <Section n={next()} title="HSE Information" note="Confirmed daily site records only. LTIFR per 1,000,000 manhours; TRIR per 200,000 manhours.">
          {isAvailable(m.hse) ? (
            <>
              <T
                head={["Indicator", "Period", "Project to date"]}
                align={[undefined, "r", "r"]}
                rows={[
                  ["Manhours worked", num(m.hse.summary.period.manhours), num(m.hse.summary.toDate.manhours)],
                  ["Lost time injuries (LTI)", m.hse.summary.period.lti, m.hse.summary.toDate.lti],
                  ["Total recordable injuries", m.hse.summary.period.recordable, m.hse.summary.toDate.recordable],
                  ["First aid cases", m.hse.summary.period.firstAid, m.hse.summary.toDate.firstAid],
                  ["Near misses", m.hse.summary.period.nearMiss, m.hse.summary.toDate.nearMiss],
                  ["HSE observations / toolbox talks", `${m.hse.summary.period.observations} / ${m.hse.summary.period.toolboxTalks}`, `${m.hse.summary.toDate.observations} / ${m.hse.summary.toDate.toolboxTalks}`],
                  ["Permits issued", m.hse.summary.period.permits, m.hse.summary.toDate.permits],
                  ["LTIFR / TRIR", `${num(m.hse.summary.period.ltifr, 2)} / ${num(m.hse.summary.period.trir, 2)}`, `${num(m.hse.summary.toDate.ltifr, 2)} / ${num(m.hse.summary.toDate.trir, 2)}`],
                  ["Manhours since last LTI", "", num(m.hse.summary.manhoursSinceLastLti)],
                ]}
              />
              <p className="text-[10px] text-muted-foreground">Records from {formatDate(m.hse.summary.firstRecord)} (project to date = recorded days).</p>
              {m.kind === "DAILY" && (
                <T head={["Date", "Weather", "Manhours", "HSE remarks", "Site remarks", "Confirmed by"]} rows={m.hse.days.map((d) => [formatDate(d.date), d.weather ?? "—", num(d.manhours), d.hseRemarks ?? "—", d.siteRemarks ?? "—", d.confirmedBy ?? "—"])} />
              )}
            </>
          ) : (
            <NotProduced s={m.hse} />
          )}
        </Section>
      )}

      {m.workfrontIssues && (
        <Section n={next()} title="Workfront Issues" note="Unfinished construction activities whose workfront is not ready (not assessed conditions are listed separately, never counted as ready).">
          {isAvailable(m.workfrontIssues) ? (
            <T head={["Activity ID", "Activity", "Discipline", "Area", "Start", "Not ready", "Not assessed"]} rows={m.workfrontIssues.items.map((w) => [<span key="i" className="font-mono">{w.activityId}</span>, w.name, w.discipline ?? "—", w.area ?? "—", w.status === "IN_PROGRESS" ? "In progress" : formatDate(w.start), w.notReady.join(", ") || "—", w.notAssessed.join(", ") || "—"])} empty="All assessed activities are ready." />
          ) : (
            <NotProduced s={m.workfrontIssues} />
          )}
        </Section>
      )}

      {m.delays && (
        <Section n={next()} title="Delay Analysis" note="Recorded factors = database evidence linked to the activity (constraints, workfront, productivity, manpower). They are factors, not a determination of cause.">
          {isAvailable(m.delays) ? (
            <T head={["Activity ID", "Activity", "Baseline finish", "Forecast", "Delay (d)", "TF", "Recovery", "Recorded factors"]} align={[undefined, undefined, undefined, undefined, "r", "r"]} rows={m.delays.items.slice(0, 30).map((d) => [<span key="i" className="font-mono">{d.activityId}</span>, d.name, formatDate(d.baselineFinish), formatDate(d.forecastFinish), `+${d.delayDays}`, d.totalFloat ?? "—", d.recoveryActions.join(", ") || "—", d.recordedFactors.length ? d.recordedFactors.join("; ") : <span key="n" className="text-muted-foreground italic">No cause recorded</span>])} empty="No activity forecast later than its baseline." />
          ) : (
            <NotProduced s={m.delays} />
          )}
        </Section>
      )}

      {m.constraints && (
        <Section n={next()} title={m.kind === "MONTHLY" ? "Risk and Constraint Summary" : "Constraints"}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Kpi label="Open" value={String(m.constraints.open)} />
            <Kpi label="Overdue" value={String(m.constraints.overdue)} tone={m.constraints.overdue ? "bad" : "good"} />
            <Kpi label="On critical" value={String(m.constraints.onCritical)} tone={m.constraints.onCritical ? "bad" : "good"} />
            <Kpi label="Raised in period" value={String(m.constraints.raisedInPeriod)} />
            <Kpi label="Closed in period" value={String(m.constraints.closedInPeriod)} />
          </div>
          <T head={["ID", "Description", "Discipline / Area", "Responsible", "Required", "Target", "Status", "Criticality", "Impacted"]} rows={m.constraints.openList.map((c) => [c.code, c.title, `${c.discipline ?? "—"} / ${c.area ?? "—"}`, c.responsible ?? "—", <span key="r" className={cn(c.overdue && "font-semibold text-critical")}>{formatDate(c.requiredDate)}{c.overdue ? " (overdue)" : ""}</span>, formatDate(c.targetClearanceDate), c.status, `${c.criticality} / sched. ${c.scheduleCriticality.replace("_", " ")}`, c.impacted.join(", ") || "—"])} empty="No open constraint at the data date." />
          {m.risks && m.kind === "MONTHLY" && <RiskBlock r={m.risks} />}
        </Section>
      )}

      {m.risks && m.kind === "WEEKLY" && (
        <Section n={next()} title="Top Risks" note="Assessment at the data date (latest dated review on or before it).">
          <RiskBlock r={m.risks} />
        </Section>
      )}

      {m.materials && (
        <Section n={next()} title="Material Shortage" note={isAvailable(m.materials) ? `MTO items not fully received with a need date up to ${formatDate(m.materials.lookaheadTo)} (need date = entered, or start of the activity).` : undefined}>
          {isAvailable(m.materials) ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Kpi label="MTO items" value={String(m.materials.items)} />
                <Kpi label="Ready" value={m.materials.readinessPercent === null ? "—" : `${m.materials.readinessPercent}%`} />
                <Kpi label="Late" value={String(m.materials.late)} tone={m.materials.late ? "bad" : "good"} />
                <Kpi label="At risk" value={String(m.materials.atRisk)} tone={m.materials.atRisk ? "bad" : "good"} />
                <Kpi label="Short in look-ahead" value={String(m.materials.shortages.length)} tone={m.materials.shortages.length ? "bad" : "good"} />
              </div>
              <T
                head={["Material", "Description", "Activity", "Discipline", "Required", "Received", "Shortage", "Need date", "ETA", "Status"]}
                align={[undefined, undefined, undefined, undefined, "r", "r", "r"]}
                rows={m.materials.shortages.slice(0, 40).map((x) => [x.code, x.description, <span key="a" className="font-mono">{x.activityId}</span>, x.discipline, `${x.required} ${x.uom}`, x.received, <span key="s" className="font-semibold text-critical">{x.shortage}</span>, formatDate(x.needDate), formatDate(x.eta), x.status])}
                empty="No material shortage in the look-ahead."
              />
            </>
          ) : (
            <NotProduced s={m.materials} />
          )}
        </Section>
      )}

      {m.recovery && (
        <Section n={next()} title={m.kind === "MONTHLY" ? "Recovery Plan" : "Recovery Actions"} note="Approved, in progress and completed actions. Gap = forecast finish (website CPM) − revised finish.">
          {isAvailable(m.recovery) ? (
            <>
              <T head={["ID", "Activity / WBS", "Action", "Original", "Revised", "Forecast", "Gap (d)", "Resources", "Responsible", "Status"]} align={[undefined, undefined, undefined, undefined, undefined, undefined, "r"]} rows={m.recovery.items.map((r) => [r.code, r.target, r.action, formatDate(r.originalFinish), formatDate(r.revisedFinish), formatDate(r.forecastFinish), r.gapDays === null ? "—" : <span key="g" className={cn(r.gapDays > 0 ? "font-semibold text-critical" : "text-success")}>{r.gapDays > 0 ? "+" : ""}{r.gapDays}</span>, [r.requiredManpower ? `${r.requiredManpower} persons` : null, r.requiredEquipment].filter(Boolean).join(", ") || "—", r.responsible, r.status.replace("_", " ")])} empty="No approved recovery action." />
              {m.recovery.awaitingApproval.length > 0 && <p className="text-[11px] text-muted-foreground">Awaiting approval (not reported as actions): {m.recovery.awaitingApproval.map((r) => `${r.code} – ${r.action}`).join("; ")}.</p>}
            </>
          ) : (
            <NotProduced s={m.recovery} />
          )}
        </Section>
      )}

      {m.lookahead && (
        <Section n={next()} title="Lookahead Schedule" note={isAvailable(m.lookahead) ? `Unfinished activities in progress or starting from ${formatDate(m.lookahead.from)} to ${formatDate(m.lookahead.to)} (website CPM dates).` : undefined}>
          {isAvailable(m.lookahead) ? (
            <T head={[...actHead, "Workfront"]} align={actAlign} rows={m.lookahead.items.slice(0, 60).map((l) => [...actRow(l), l.readiness ?? "—"])} />
          ) : (
            <NotProduced s={m.lookahead} />
          )}
        </Section>
      )}

      <Section n={next()} title="Data Basis">
        <ul className="list-disc space-y-0.5 pl-5 text-[11px]">
          {m.dataBasis.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
        {m.exclusions.length > 0 && (
          <>
            <h3 className="text-xs font-semibold">Excluded (not confirmed)</h3>
            <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-warning">
              {m.exclusions.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </>
        )}
      </Section>
      <footer className="mt-4 border-t pt-1 text-center text-[9px] text-muted-foreground">
        {m.documentNumber} · {issue.revision} · {issue.status} · Data date {formatDate(m.dataDate)} · {BRANDING.appTitle}
      </footer>
    </article>
  );
}

function RiskBlock({ r }: { r: NonNullable<ReportModel["risks"]> }) {
  return (
    <>
      <h3 className="pt-2 text-xs font-semibold">
        Risks: {r.open} active, {r.highScore} with score ≥ 15
        {r.expectedDelayDays !== undefined ? `, expected delay ${r.expectedDelayDays.toFixed(1)} days` : ""} ({r.byStatus.map((s) => `${s.status} ${s.count}`).join(", ")})
      </h3>
      <T
        head={["Risk", "Title", "P × I", "Score", "Rating", "Δ period", "Activity", "Status", "Owner", "Mitigation"]}
        align={[undefined, undefined, "r", "r", undefined, "r"]}
        rows={r.top.map((x) => [x.code, x.title, `${x.probability} × ${x.impact}`, x.score, x.rating ?? "—", x.scoreChange === undefined || x.scoreChange === null ? "—" : x.scoreChange > 0 ? `+${x.scoreChange}` : String(x.scoreChange), x.activityId ?? "—", x.status, x.owner ?? "—", x.mitigation ?? "—"])}
        empty="No active risk."
      />
      {r.overdueActions && (
        <>
          <h3 className="pt-2 text-xs font-semibold">Overdue mitigation actions ({r.overdueActions.length})</h3>
          <T
            head={["Risk", "Action", "Owner", "Due", "Days overdue", "Status"]}
            align={[undefined, undefined, undefined, undefined, "r"]}
            rows={r.overdueActions.slice(0, 30).map((a) => [a.riskCode, a.action, a.owner, formatDate(a.dueDate), <span key="d" className="font-semibold text-critical">{a.daysOverdue}</span>, a.status.replace("_", " ")])}
            empty="No overdue mitigation action."
          />
        </>
      )}
    </>
  );
}
