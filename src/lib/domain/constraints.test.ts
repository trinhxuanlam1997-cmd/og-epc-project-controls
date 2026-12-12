import { describe, expect, it } from "vitest";
import type { Constraint } from "@/lib/types/project";
import { constraintStatusAt, countOpenConstraints, isConstraintOpen } from "./constraints";

const c = (raisedDate: string, requiredDate: string, closedDate: string | null): Constraint => ({
  id: "C1",
  title: "Test constraint",
  category: "Material",
  discipline: "Piping",
  areaCode: "A100",
  owner: "Procurement",
  raisedDate,
  requiredDate,
  closedDate,
});

describe("constraints", () => {
  it("derives status at the reporting date", () => {
    expect(constraintStatusAt(c("2026-02-01", "2026-03-01", null), "2026-01-15")).toBe("Not Raised");
    expect(constraintStatusAt(c("2026-01-01", "2026-02-01", null), "2026-01-15")).toBe("Open");
    expect(constraintStatusAt(c("2026-01-01", "2026-01-10", null), "2026-01-15")).toBe("Overdue");
    expect(constraintStatusAt(c("2026-01-01", "2026-01-10", "2026-01-12"), "2026-01-15")).toBe("Closed");
    expect(constraintStatusAt(c("2026-01-01", "2026-02-10", "2026-01-20"), "2026-01-15")).toBe("Open");
  });

  it("counts open and overdue constraints as open", () => {
    const list = [
      c("2026-01-01", "2026-02-01", null),
      c("2026-01-01", "2026-01-10", null),
      c("2026-01-01", "2026-01-10", "2026-01-12"),
      c("2026-02-01", "2026-03-01", null),
    ];
    expect(isConstraintOpen(list[1]!, "2026-01-15")).toBe(true);
    expect(countOpenConstraints(list, "2026-01-15")).toBe(2);
  });
});
