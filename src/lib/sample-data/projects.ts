/**
 * SAMPLE DATA — fictitious projects for Phase 1 demonstration only.
 * Names, clients, locations and figures do not represent any real project or organisation.
 */
import type { SampleProjectSpec } from "./build-dataset";

export const SAMPLE_PROJECT_SPECS: readonly SampleProjectSpec[] = [
  {
    seed: 20250103,
    durationScale: 1,
    areaStaggerWeeks: 3,
    maxStartDelayDays: 18,
    durationFactor: { min: 1.0, max: 1.14 },
    criticalAreaCode: "A100",
    project: {
      id: "sample-gpp",
      code: "SMP-GPP",
      name: "SAMPLE – Onshore Gas Processing Plant Expansion",
      client: "Sample Client (fictitious)",
      location: "Sample Onshore Site",
      contractType: "EPC – Lump Sum Turnkey",
      description:
        "Fictitious onshore gas processing train with utilities, tank farm, pipe rack and substation. Used only to demonstrate the dashboard.",
      startDate: "2025-01-03",
      dataDate: "2026-11-27",
      areas: [
        { code: "A100", name: "Area 100 – Process Unit" },
        { code: "A200", name: "Area 200 – Utilities" },
        { code: "A300", name: "Area 300 – Tank Farm" },
        { code: "A400", name: "Area 400 – Main Pipe Rack" },
        { code: "A500", name: "Area 500 – Electrical Substation" },
      ],
    },
  },
  {
    seed: 20250704,
    durationScale: 0.85,
    areaStaggerWeeks: 2,
    maxStartDelayDays: 8,
    durationFactor: { min: 0.95, max: 1.05 },
    criticalAreaCode: "B200",
    project: {
      id: "sample-whp",
      code: "SMP-WHP",
      name: "SAMPLE – Offshore Wellhead Platform & Onshore Receiving Facility",
      client: "Sample Client (fictitious)",
      location: "Sample Offshore Block / Sample Fabrication Yard",
      contractType: "EPCI – Lump Sum",
      description:
        "Fictitious wellhead platform (jacket and topsides), export pipeline and onshore receiving facility. Used only to demonstrate the dashboard.",
      startDate: "2025-07-04",
      dataDate: "2026-11-27",
      areas: [
        { code: "B100", name: "Area B100 – Jacket" },
        { code: "B200", name: "Area B200 – Topsides" },
        { code: "B300", name: "Area B300 – Export Pipeline" },
        { code: "B400", name: "Area B400 – Onshore Receiving Facility" },
      ],
    },
  },
];
