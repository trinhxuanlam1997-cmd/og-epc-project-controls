import { describe, expect, it } from "vitest";
import { compareDates } from "@/lib/domain/dates";
import { buildSampleDataset } from "./build-dataset";
import { SAMPLE_PROJECT_SPECS } from "./projects";
import { createRandom } from "./random";

describe("createRandom", () => {
  it("is deterministic for a given seed and within range", () => {
    const a = createRandom(42);
    const b = createRandom(42);
    for (let i = 0; i < 20; i++) {
      const x = a.next();
      expect(x).toBe(b.next());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    const r = createRandom(7);
    for (let i = 0; i < 50; i++) {
      const n = r.int(3, 5);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
    }
  });
});

describe("buildSampleDataset", () => {
  for (const spec of SAMPLE_PROJECT_SPECS) {
    const dataset = buildSampleDataset(spec);

    it(`${spec.project.code}: produces consistent, valid sample data`, () => {
      expect(dataset.activities.length).toBeGreaterThan(0);
      const ids = new Set(dataset.activities.map((a) => a.id));
      expect(ids.size).toBe(dataset.activities.length);
      for (const a of dataset.activities) {
        expect(compareDates(a.plannedFinish, a.plannedStart)).toBeGreaterThan(0);
        expect(compareDates(a.currentFinish, a.currentStart)).toBeGreaterThan(0);
        expect(a.budgetManhours).toBeGreaterThan(0);
        expect(spec.project.areas.some((ar) => ar.code === a.areaCode)).toBe(true);
      }
      for (const c of dataset.constraints) {
        if (c.closedDate) expect(compareDates(c.closedDate, c.raisedDate)).toBeGreaterThanOrEqual(0);
      }
    });

    it(`${spec.project.code}: covers all required disciplines`, () => {
      const disciplines = new Set(dataset.activities.map((a) => a.discipline));
      for (const d of ["Engineering", "Procurement", "Piping", "Mechanical", "Civil", "Structural", "Electrical", "Instrument", "Pre-commissioning"]) {
        expect(disciplines.has(d as never)).toBe(true);
      }
    });

    it(`${spec.project.code}: is deterministic`, () => {
      expect(buildSampleDataset(spec)).toEqual(dataset);
    });
  }
});
