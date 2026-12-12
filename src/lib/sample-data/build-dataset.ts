/**
 * Generates a deterministic SAMPLE DATA dataset for one fictitious EPC project.
 * Everything produced here is illustrative and must always be labelled "SAMPLE DATA" in the UI.
 */
import { addDays, compareDates, diffDays } from "@/lib/domain/dates";
import type { Activity, Area, Constraint, Milestone, Project, ProjectDataset } from "@/lib/types/project";
import { createRandom } from "./random";
import { ACTIVITY_TEMPLATES, CONSTRAINT_TEMPLATES, MILESTONE_TEMPLATES } from "./templates";

export interface SampleProjectSpec {
  project: Omit<Project, "plannedFinishDate">;
  seed: number;
  /** Multiplies template weeks (e.g. 0.8 = shorter project). */
  durationScale: number;
  /** Weeks of stagger between consecutive areas. */
  areaStaggerWeeks: number;
  /** Max start delay in days for the current schedule. */
  maxStartDelayDays: number;
  /** Duration factor range for the current schedule (1 = as planned). */
  durationFactor: { min: number; max: number };
  /** Area code that is under pressure (zero/low float, more delay). */
  criticalAreaCode: string;
}

const round = (value: number) => Math.round(value);

function buildActivities(spec: SampleProjectSpec, areas: readonly Area[]): Activity[] {
  const rnd = createRandom(spec.seed);
  const { startDate } = spec.project;
  const activities: Activity[] = [];

  areas.forEach((area, areaIndex) => {
    const isCriticalArea = area.code === spec.criticalAreaCode;
    for (const t of ACTIVITY_TEMPLATES) {
      const startOffset = round((t.startWeek + areaIndex * spec.areaStaggerWeeks) * 7 * spec.durationScale);
      const duration = Math.max(7, round(t.durationWeeks * 7 * spec.durationScale));
      const plannedStart = addDays(startDate, startOffset);
      const plannedFinish = addDays(plannedStart, duration);

      const delayBias = isCriticalArea ? 1.4 : 1;
      const startDelay = round(rnd.range(0, spec.maxStartDelayDays) * delayBias);
      const factor = rnd.range(spec.durationFactor.min, spec.durationFactor.max) * (isCriticalArea ? 1.05 : 1);
      const currentStart = addDays(plannedStart, startDelay);
      const currentFinish = addDays(currentStart, round(duration * factor));
      const sizeFactor = rnd.range(0.8, 1.2);

      activities.push({
        id: `${area.code}-${t.code}`,
        name: `${t.name} – ${area.name}`,
        discipline: t.discipline,
        phase: t.phase,
        areaCode: area.code,
        budgetManhours: round(t.manhoursPerArea * sizeFactor),
        plannedStart,
        plannedFinish,
        currentStart,
        currentFinish,
        baselineTotalFloat: isCriticalArea ? rnd.int(0, 8) : rnd.int(10, 45),
        plannedHeadcount: round(t.headcountPerArea * sizeFactor),
        currentHeadcount: round((t.headcountPerArea * sizeFactor) / factor),
      });
    }
  });
  return activities;
}

function buildMilestones(spec: SampleProjectSpec): Milestone[] {
  const rnd = createRandom(spec.seed + 101);
  return MILESTONE_TEMPLATES.map((t, index) => {
    const baselineDate = addDays(spec.project.startDate, round(t.week * 7 * spec.durationScale));
    // NTP is fixed; later milestones drift according to the project's performance band.
    const slip = index === 0 ? 0 : round(rnd.range(-7, spec.maxStartDelayDays * 1.5));
    return {
      id: `${spec.project.code}-${t.code}`,
      name: t.name,
      phase: t.phase,
      baselineDate,
      currentDate: addDays(baselineDate, slip),
    };
  });
}

function buildConstraints(spec: SampleProjectSpec, areas: readonly Area[]): Constraint[] {
  const rnd = createRandom(spec.seed + 202);
  const { startDate, dataDate } = spec.project;
  const windowStart = addDays(startDate, round(20 * 7 * spec.durationScale));
  const windowDays = Math.max(1, diffDays(windowStart, dataDate));

  return CONSTRAINT_TEMPLATES.map((t, index) => {
    const raisedDate = addDays(windowStart, round((index / CONSTRAINT_TEMPLATES.length) * windowDays));
    const requiredDate = addDays(raisedDate, rnd.int(21, 120));
    const candidateClose = addDays(raisedDate, rnd.int(7, 70));
    const closes = rnd.next() < 0.6 && compareDates(candidateClose, dataDate) <= 0;
    const area = areas[index % areas.length]!;
    return {
      id: `${spec.project.code}-CR-${String(index + 1).padStart(3, "0")}`,
      title: t.title,
      category: t.category,
      discipline: t.discipline,
      areaCode: area.code,
      owner: t.owner,
      raisedDate,
      requiredDate,
      closedDate: closes ? candidateClose : null,
    };
  });
}

export function buildSampleDataset(spec: SampleProjectSpec): ProjectDataset {
  const { areas } = spec.project;
  const activities = buildActivities(spec, areas);
  const milestones = buildMilestones(spec);
  const lastPlannedFinish = [...activities.map((a) => a.plannedFinish), ...milestones.map((m) => m.baselineDate)].reduce(
    (max, d) => (compareDates(d, max) > 0 ? d : max),
  );
  return {
    project: { ...spec.project, plannedFinishDate: lastPlannedFinish },
    activities,
    milestones,
    constraints: buildConstraints(spec, areas),
  };
}
