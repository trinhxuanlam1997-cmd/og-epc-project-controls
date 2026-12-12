/**
 * Weighting configuration workflow: create a DRAFT, set method and weights, validate it against
 * the current schedule, approve (Project Admin / Planning Manager — enforced by the database).
 * Approved versions are immutable; a new approval supersedes the previous one.
 */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { buildWeights, GROUP_LEVEL, groupOf, type WeightingResult } from "@/lib/domain/progress-engine/weighting";
import { UNWEIGHTED_TYPES, type ManualWeight, type WeightingConfig } from "@/lib/domain/progress-engine/types";
import type { WeightLevel } from "@/lib/types/database";
import { CONFIG_SELECT, loadEngineActivities, loadProjectHeader, loadWeights, toConfig, type ProjectHeader, type WeightingConfigSummary } from "./progress-repository";

export class WeightingError extends Error {}

export type WeightingSettings = Pick<
  WeightingConfig,
  "activityWeightMethod" | "groupDimension" | "groupWbsLevel" | "groupWeightMethod" | "actualProgressBasis" | "plannedProgressMethod" | "plannedDatesSource"
> & { name: string; description: string | null };

export interface WeightCandidate {
  level: WeightLevel;
  refKey: string;
  code: string;
  label: string;
  /** Group of an activity candidate. */
  groupKey: string | null;
  weight: number | null;
}

export interface ConfigDetail {
  project: ProjectHeader;
  config: WeightingConfigSummary;
  weights: ManualWeight[];
  /** Records that need a manual weight under this configuration. */
  groupCandidates: WeightCandidate[];
  activityCandidates: WeightCandidate[];
  validation: Pick<WeightingResult, "valid" | "findings" | "groups" | "excludedActivities">;
}

export async function listWeightingConfigs(db: Database, user: AppUser, projectId: string): Promise<{ project: ProjectHeader; configs: WeightingConfigSummary[] }> {
  return withUserTransaction(db, user, async (tx) => {
    const project = await loadProjectHeader(tx, projectId);
    const r = await tx.query<Record<string, unknown>>(`${CONFIG_SELECT} where c.project_id = $1 order by c.version desc`, [projectId]);
    return { project, configs: r.rows.map(toConfig) };
  });
}

async function configRow(tx: Queryable, configId: string): Promise<{ projectId: string; config: WeightingConfigSummary }> {
  const r = await tx.query<Record<string, unknown>>(`${CONFIG_SELECT} where c.id = $1`, [configId]);
  const row = r.rows[0];
  if (!row) throw new WeightingError("Weighting configuration not found.");
  return { projectId: String(row.project_id), config: toConfig(row) };
}

async function detail(tx: Queryable, configId: string): Promise<ConfigDetail> {
  const { projectId, config } = await configRow(tx, configId);
  const project = await loadProjectHeader(tx, projectId);
  const [activities, weights] = await Promise.all([loadEngineActivities(tx, projectId, project.activeBaseline?.id ?? null), loadWeights(tx, configId)]);
  const weightOf = (level: WeightLevel, key: string) => weights.find((w) => w.level === level && w.refKey === key)?.weight ?? null;

  const groupCandidates: WeightCandidate[] = [];
  if (config.groupDimension !== "NONE" && config.groupWeightMethod === "MANUAL") {
    const level = GROUP_LEVEL[config.groupDimension];
    const seen = new Set<string>();
    for (const a of activities) {
      if (UNWEIGHTED_TYPES.has(a.type)) continue;
      const g = groupOf(a, config);
      if (!g || seen.has(g.key)) continue;
      seen.add(g.key);
      groupCandidates.push({ level, refKey: g.key, code: g.label.split(" ")[0] ?? g.key, label: g.label, groupKey: null, weight: weightOf(level, g.key) });
    }
    groupCandidates.sort((a, b) => a.label.localeCompare(b.label));
  }
  const activityCandidates: WeightCandidate[] =
    config.activityWeightMethod === "MANUAL"
      ? activities
          .filter((a) => !UNWEIGHTED_TYPES.has(a.type))
          .map((a) => ({ level: "ACTIVITY" as const, refKey: a.uuid, code: a.activityId, label: a.name, groupKey: groupOf(a, config)?.key ?? null, weight: weightOf("ACTIVITY", a.uuid) }))
      : [];
  const validation = buildWeights(activities, config, weights);
  return {
    project,
    config,
    weights,
    groupCandidates,
    activityCandidates,
    validation: { valid: validation.valid, findings: validation.findings, groups: validation.groups, excludedActivities: validation.excludedActivities },
  };
}

export async function getConfigDetail(db: Database, user: AppUser, configId: string): Promise<ConfigDetail> {
  return withUserTransaction(db, user, (tx) => detail(tx, configId));
}

export async function createDraftConfig(db: Database, user: AppUser, projectId: string, settings: WeightingSettings, copyFrom: string | null): Promise<ConfigDetail> {
  return withUserTransaction(db, user, async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [`weighting:${projectId}`]);
    const version = (await tx.query<{ v: number }>("select coalesce(max(version), 0) + 1 as v from public.progress_weighting_configs where project_id = $1", [projectId])).rows[0]!.v;
    const created = await tx.query<{ id: string }>(
      `insert into public.progress_weighting_configs
         (project_id, version, name, description, activity_weight_method, group_dimension, group_wbs_level, group_weight_method,
          actual_progress_basis, planned_progress_method, planned_dates_source)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [
        projectId,
        version,
        settings.name,
        settings.description,
        settings.activityWeightMethod,
        settings.groupDimension,
        settings.groupDimension === "WBS" ? settings.groupWbsLevel : null,
        settings.groupDimension === "NONE" ? "DERIVED" : settings.groupWeightMethod,
        settings.actualProgressBasis,
        settings.plannedProgressMethod,
        settings.plannedDatesSource,
      ],
    );
    const id = created.rows[0]!.id;
    if (copyFrom) {
      const source = await configRow(tx, copyFrom);
      if (source.projectId !== projectId) throw new WeightingError("The source configuration belongs to another project.");
      await tx.query(
        `insert into public.progress_weights (project_id, config_id, level, ref_key, weight)
         select project_id, $1, level, ref_key, weight from public.progress_weights where config_id = $2`,
        [id, copyFrom],
      );
    }
    return detail(tx, id);
  });
}

async function requireDraft(tx: Queryable, configId: string) {
  const row = await configRow(tx, configId);
  if (row.config.status !== "DRAFT") throw new WeightingError("Only a DRAFT configuration can be changed. Create a new version instead.");
  return row;
}

export async function updateDraftConfig(
  db: Database,
  user: AppUser,
  configId: string,
  changes: { settings?: WeightingSettings; weights?: ManualWeight[] },
): Promise<ConfigDetail> {
  return withUserTransaction(db, user, async (tx) => {
    const { projectId } = await requireDraft(tx, configId);
    if (changes.settings) {
      const s = changes.settings;
      await tx.query(
        `update public.progress_weighting_configs set name = $2, description = $3, activity_weight_method = $4, group_dimension = $5,
           group_wbs_level = $6, group_weight_method = $7, actual_progress_basis = $8, planned_progress_method = $9, planned_dates_source = $10
         where id = $1`,
        [
          configId,
          s.name,
          s.description,
          s.activityWeightMethod,
          s.groupDimension,
          s.groupDimension === "WBS" ? s.groupWbsLevel : null,
          s.groupDimension === "NONE" ? "DERIVED" : s.groupWeightMethod,
          s.actualProgressBasis,
          s.plannedProgressMethod,
          s.plannedDatesSource,
        ],
      );
    }
    if (changes.weights) {
      await tx.query("delete from public.progress_weights where config_id = $1", [configId]);
      const valid = changes.weights.filter((w) => Number.isFinite(w.weight));
      for (let i = 0; i < valid.length; i += 500) {
        const part = valid.slice(i, i + 500);
        const params: unknown[] = [];
        const values = part.map((w) => {
          params.push(projectId, configId, w.level, w.refKey, w.weight);
          const b = params.length - 4;
          return `($${b}, $${b + 1}, $${b + 2}, $${b + 3}, $${b + 4})`;
        });
        await tx.query(`insert into public.progress_weights (project_id, config_id, level, ref_key, weight) values ${values.join(", ")}`, params);
      }
    }
    return detail(tx, configId);
  });
}

export async function deleteDraftConfig(db: Database, user: AppUser, configId: string): Promise<void> {
  await withUserTransaction(db, user, async (tx) => {
    await requireDraft(tx, configId);
    await tx.query("delete from public.progress_weighting_configs where id = $1", [configId]);
  });
}

/**
 * Approves a DRAFT after validating it against the current schedule (missing / invalid weights,
 * totals of 100 %). The previously approved version becomes SUPERSEDED.
 */
export async function approveConfig(db: Database, user: AppUser, configId: string): Promise<ConfigDetail> {
  return withUserTransaction(db, user, async (tx) => {
    const { projectId } = await requireDraft(tx, configId);
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [`weighting:${projectId}`]);
    const d = await detail(tx, configId);
    if (!d.validation.valid) {
      throw new WeightingError(`The configuration cannot be approved: ${d.validation.findings.filter((f) => f.severity === "ERROR").length} error(s) in the weights.`);
    }
    if (!d.project.canApprove) throw new WeightingError("Only a Project Admin or Planning Manager can approve a weighting configuration.");
    await tx.query("update public.progress_weighting_configs set status = 'SUPERSEDED' where project_id = $1 and status = 'APPROVED'", [projectId]);
    await tx.query(
      "update public.progress_weighting_configs set status = 'APPROVED', approved_by = auth.uid(), approved_by_name = $2, approved_at = now() where id = $1",
      [configId, user.name],
    );
    return detail(tx, configId);
  });
}
