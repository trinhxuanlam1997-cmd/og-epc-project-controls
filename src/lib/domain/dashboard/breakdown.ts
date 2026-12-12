/** Progress breakdowns by any dimension, from engine activity rows (weights of the whole project). */
import type { ActivityRow } from "../progress-engine/engine";
import { rollUp, type GroupProgress } from "../progress-engine/rollup";

export function progressByKey(
  rows: readonly ActivityRow[],
  keyOf: (row: ActivityRow) => { key: string; label: string; order?: number } | null,
  options: { includeUnassigned?: boolean } = {},
): GroupProgress[] {
  const weights = new Map(rows.map((r) => [r.activityUuid, r.weightPct / 100]));
  const groups = new Map<string, { label: string; order: number; rows: ActivityRow[] }>();
  for (const r of rows) {
    if (r.weightPct <= 0) continue;
    const g = keyOf(r) ?? (options.includeUnassigned ? { key: "UNASSIGNED", label: "Unassigned", order: 1e9 } : null);
    if (!g) continue;
    const entry = groups.get(g.key) ?? { label: g.label, order: g.order ?? 0, rows: [] };
    entry.rows.push(r);
    groups.set(g.key, entry);
  }
  return [...groups.entries()]
    .sort(([, a], [, b]) => a.order - b.order || a.label.localeCompare(b.label))
    .map(([key, g]) => rollUp(key, g.label, g.rows, weights));
}
