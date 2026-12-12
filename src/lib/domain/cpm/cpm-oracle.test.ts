/**
 * Phase 10 acceptance – INCORRECT CRITICAL PATH RESULTS: the CPM engine is compared with an
 * independent, deliberately simple longest-path computation (integer day indexes, 7-day calendar,
 * FS / SS / FF relationships with lags) on randomly generated acyclic networks.
 */
import { describe, expect, it } from "vitest";
import { createRandom } from "@/lib/sample-data/random";
import { runCpm, type CpmActivity, type CpmRelationship } from "./cpm";
import type { WorkCalendar } from "./work-calendar";

const SEVEN: WorkCalendar = { code: "7D", workWeek: [0, 1, 2, 3, 4, 5, 6], holidays: new Set() };
const DATA_DATE = "2026-01-05";
const day = (n: number) => new Date(Date.parse(`${DATA_DATE}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Rel = { p: number; s: number; type: "FS" | "SS" | "FF"; lag: number };

/** Oracle: start index = first working day, finish index = last working day (inclusive). */
function oracle(dur: number[], rels: Rel[]) {
  const n = dur.length;
  const es = new Array<number>(n).fill(0);
  const ef = new Array<number>(n).fill(0);
  const preds = Array.from({ length: n }, () => [] as Rel[]);
  const succs = Array.from({ length: n }, () => [] as Rel[]);
  for (const r of rels) {
    preds[r.s]!.push(r);
    succs[r.p]!.push(r);
  }
  // Nodes are numbered in topological order (relationships go from lower to higher index).
  for (let i = 0; i < n; i++) {
    let start = 0;
    for (const r of preds[i]!) {
      if (r.type === "FS") start = Math.max(start, ef[r.p]! + 1 + r.lag);
      if (r.type === "SS") start = Math.max(start, es[r.p]! + r.lag);
      if (r.type === "FF") start = Math.max(start, ef[r.p]! + r.lag - dur[i]! + 1);
    }
    es[i] = start;
    ef[i] = start + dur[i]! - 1;
  }
  const finish = Math.max(...ef);
  const ls = new Array<number>(n).fill(0);
  const lf = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let late = finish;
    for (const r of succs[i]!) {
      if (r.type === "FS") late = Math.min(late, ls[r.s]! - 1 - r.lag);
      if (r.type === "SS") late = Math.min(late, ls[r.s]! - r.lag + dur[i]! - 1);
      if (r.type === "FF") late = Math.min(late, lf[r.s]! - r.lag);
    }
    lf[i] = late;
    ls[i] = late - dur[i]! + 1;
  }
  return { es, ef, ls, lf, tf: ls.map((v, i) => v - es[i]!), finish };
}

function network(seed: number, n: number, m: number) {
  const rnd = createRandom(seed);
  const dur = Array.from({ length: n }, () => rnd.int(1, 15));
  const rels: Rel[] = [];
  const seen = new Set<string>();
  for (let s = 1; s < n; s++) {
    const p = s - 1 - Math.floor(rnd.next() * Math.min(s, 3));
    seen.add(`${p}>${s}`);
    rels.push({ p, s, type: "FS", lag: 0 });
  }
  while (rels.length < m) {
    const s = rnd.int(1, n - 1);
    const p = rnd.int(Math.max(0, s - 30), s - 1);
    if (seen.has(`${p}>${s}`)) continue;
    seen.add(`${p}>${s}`);
    const t = rnd.next();
    rels.push({ p, s, type: t < 0.7 ? "FS" : t < 0.85 ? "SS" : "FF", lag: rnd.int(0, 3) });
  }
  return { dur, rels };
}

describe("acceptance: CPM results equal an independent longest-path oracle", () => {
  for (const [seed, n, m] of [[1, 30, 60], [2, 200, 500], [3, 500, 1500], [4, 1000, 4000]] as const) {
    it(`random network #${seed}: ${n} activities, ${m} relationships`, () => {
      const { dur, rels } = network(seed, n, m);
      const acts: CpmActivity[] = dur.map((d, i) => ({ id: `A${i}`, name: `A${i}`, type: "TASK_DEPENDENT", status: "NOT_STARTED", calendar: SEVEN, originalDuration: d, remainingDuration: d, actualStart: null, actualFinish: null }));
      const cpmRels: CpmRelationship[] = rels.map((r) => ({ predecessor: `A${r.p}`, successor: `A${r.s}`, type: r.type, lag: r.lag, lagCalendar: null }));
      const result = runCpm(acts, cpmRels, {
        dataDate: DATA_DATE, progressMode: "RETAINED_LOGIC", lagCalendar: "PREDECESSOR", totalFloatMode: "FINISH_FLOAT", criticalDefinition: "TOTAL_FLOAT",
        openEndedCritical: false, mustFinishBy: null, criticalThresholdDays: 0, nearCriticalThresholdDays: 10, projectCalendar: SEVEN,
      });
      if (!result.ok) throw new Error(result.message);
      const o = oracle(dur, rels);
      expect(result.projectEarlyFinish).toBe(day(o.finish));
      let critical = 0;
      for (let i = 0; i < n; i++) {
        const a = result.activities.get(`A${i}`)!;
        // Finish float (P6 default) = LF − EF; equal to LS − ES for fixed durations.
        expect([a.earlyStart, a.earlyFinish, a.lateStart, a.lateFinish, a.totalFloat], `A${i}`).toEqual([day(o.es[i]!), day(o.ef[i]!), day(o.ls[i]!), day(o.lf[i]!), o.tf[i]]);
        if (o.tf[i] === 0) {
          critical++;
          expect(a.isCritical, `A${i} critical`).toBe(true);
        }
      }
      expect(critical).toBeGreaterThan(0);
    });
  }
});
