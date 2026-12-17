import { describe, expect, it } from "vitest";
import {
  activityMaterialReadiness,
  firstInconsistentBalance,
  lookAheadShortages,
  materialBalance,
  materialMetrics,
  movementError,
  readinessCurve,
  type MaterialItemInput,
  type MaterialMovement,
} from "./material-readiness";

let seq = 0;
const mv = (kind: MaterialMovement["kind"], date: string, quantity: number, reversesId: string | null = null, id = `m${++seq}`): MaterialMovement => ({ id, kind, date, quantity, reversesId });
const DD = "2026-12-10";

describe("material balance", () => {
  it("received, issued (net of returns) and in store; reversals subtract at their own date; later movements ignored", () => {
    const r1 = mv("RECEIPT", "2026-11-01", 100, null, "r1");
    const moves = [r1, mv("RECEIPT", "2026-11-20", 50), mv("ISSUE", "2026-11-25", 80), mv("RETURN", "2026-11-28", 10), mv("RECEIPT", "2026-12-01", 100, "r1"), mv("RECEIPT", "2026-12-20", 30)];
    expect(materialBalance(moves, DD)).toEqual({ received: 50, issued: 70, inStore: -20 });
    expect(materialBalance(moves, "2026-11-30")).toEqual({ received: 150, issued: 70, inStore: 80 });
    expect(materialBalance(moves, null).received).toBe(80);
    // The reversal above leaves more issued than received: inconsistent from 1 Dec.
    expect(firstInconsistentBalance(moves)?.date).toBe("2026-12-01");
  });

  it("same-day movements are applied together; a return cannot exceed issues", () => {
    expect(firstInconsistentBalance([mv("ISSUE", "2026-11-01", 5), mv("RECEIPT", "2026-11-01", 5)])).toBeNull();
    expect(firstInconsistentBalance([mv("RECEIPT", "2026-11-01", 5), mv("RETURN", "2026-11-02", 1)])?.date).toBe("2026-11-02");
  });
});

describe("movement validation", () => {
  const item = { requiredQuantity: 100, movements: [mv("RECEIPT", "2026-11-01", 60, null, "a"), mv("ISSUE", "2026-11-05", 40, null, "b")] };

  it("accepts a consistent movement", () => {
    expect(movementError(item, mv("ISSUE", "2026-11-06", 20), DD)).toBeNull();
    expect(movementError(item, mv("RECEIPT", "2026-11-06", 90), DD)).toBeNull(); // 150 % exactly
  });

  it("refuses dates after the data date, issues above the stock, over-receipt and zero quantities", () => {
    expect(movementError(item, mv("RECEIPT", "2026-12-11", 1), DD)).toMatch(/after the project data date/);
    expect(movementError(item, mv("ISSUE", "2026-11-06", 21), DD)).toMatch(/inconsistent/);
    expect(movementError(item, mv("ISSUE", "2026-10-30", 1), DD)).toMatch(/inconsistent/); // before any receipt
    expect(movementError(item, mv("RECEIPT", "2026-11-06", 91), DD)).toMatch(/150 %/);
    expect(movementError(item, mv("RECEIPT", "2026-11-06", 0), DD)).toMatch(/greater than zero/);
  });

  it("reversals: original entries only, once, not dated before the original, balance kept", () => {
    expect(movementError(item, mv("ISSUE", "2026-11-06", 40, "b"), DD)).toBeNull();
    expect(movementError(item, mv("RECEIPT", "2026-11-06", 60, "a"), DD)).toMatch(/inconsistent/); // issued 40 would exceed 0 received
    expect(movementError(item, mv("ISSUE", "2026-11-04", 40, "b"), DD)).toMatch(/before the entry/);
    expect(movementError(item, mv("ISSUE", "2026-11-06", 40, "zz"), DD)).toMatch(/original entry/);
    const reversed = { ...item, movements: [...item.movements, mv("ISSUE", "2026-11-06", 40, "b", "c")] };
    expect(movementError(reversed, mv("ISSUE", "2026-11-07", 40, "b"), DD)).toMatch(/already been reversed/);
    expect(movementError(reversed, mv("ISSUE", "2026-11-07", 40, "c"), DD)).toMatch(/original entry/);
  });
});

describe("material status", () => {
  const item = (o: Partial<MaterialItemInput>): MaterialItemInput => ({ requiredQuantity: 100, needDate: "2027-01-15", eta: "2027-01-05", movements: [], ...o });

  it("READY when received ≥ required, with the date it was reached; excess reported", () => {
    const m = materialMetrics(item({ movements: [mv("RECEIPT", "2026-11-01", 70), mv("RECEIPT", "2026-11-20", 40)] }), DD);
    expect(m).toMatchObject({ status: "READY", readinessPercent: 100, shortage: 0, excess: 10, fullyReceivedDate: "2026-11-20" });
  });

  it("LATE when short and needed on or before the data date", () => {
    expect(materialMetrics(item({ needDate: DD, movements: [mv("RECEIPT", "2026-11-01", 70)] }), DD)).toMatchObject({ status: "LATE", shortage: 30, readinessPercent: 70 });
  });

  it("AT_RISK without ETA, with ETA after the need date, or with ETA passed", () => {
    expect(materialMetrics(item({ eta: null }), DD)).toMatchObject({ status: "AT_RISK", atRiskReason: "NO_ETA" });
    expect(materialMetrics(item({ eta: "2027-01-20" }), DD)).toMatchObject({ status: "AT_RISK", atRiskReason: "ETA_AFTER_NEED_DATE", etaMarginDays: -5 });
    expect(materialMetrics(item({ eta: "2026-12-01" }), DD)).toMatchObject({ status: "AT_RISK", atRiskReason: "ETA_PASSED" });
  });

  it("PARTIAL / ON_ORDER when the ETA meets the need date; NO_NEED_DATE without one", () => {
    expect(materialMetrics(item({ movements: [mv("RECEIPT", "2026-11-01", 10)] }), DD)).toMatchObject({ status: "PARTIAL", etaMarginDays: 10 });
    expect(materialMetrics(item({}), DD)).toMatchObject({ status: "ON_ORDER", readinessPercent: 0 });
    expect(materialMetrics(item({ needDate: null }), DD).status).toBe("NO_NEED_DATE");
  });

  it("a receipt reversed after reaching the quantity is no longer ready", () => {
    const m = materialMetrics(item({ needDate: "2026-12-01", movements: [mv("RECEIPT", "2026-11-01", 100, null, "x"), mv("RECEIPT", "2026-11-10", 100, "x")] }), DD);
    expect(m).toMatchObject({ status: "LATE", received: 0, fullyReceivedDate: null });
  });
});

describe("activity roll-up and curve", () => {
  it("activity status = worst item; percent = ready items ÷ items; suggestion only READY when all items are", () => {
    expect(activityMaterialReadiness([])).toBeNull();
    expect(activityMaterialReadiness(["READY", "READY"])).toEqual({ items: 2, readyItems: 2, percentReady: 100, status: "READY", suggestion: "READY" });
    expect(activityMaterialReadiness(["READY", "PARTIAL", "AT_RISK"])).toMatchObject({ readyItems: 1, status: "AT_RISK", suggestion: "NOT_READY" });
    expect(activityMaterialReadiness(["ON_ORDER", "LATE"])?.status).toBe("LATE");
  });

  it("readiness curve counts items: required by need date, received until the data date, forecast by ETA after it", () => {
    const raw: MaterialItemInput[] = [
      { requiredQuantity: 10, needDate: "2026-12-01", eta: null, movements: [mv("RECEIPT", "2026-11-25", 10)] },
      { requiredQuantity: 10, needDate: "2026-12-20", eta: "2026-12-15", movements: [mv("RECEIPT", "2026-12-01", 4)] },
      { requiredQuantity: 10, needDate: "2027-01-05", eta: "2027-01-10", movements: [] },
      { requiredQuantity: 10, needDate: "2026-12-05", eta: "2026-12-01", movements: [] }, // ETA passed: not forecast
    ];
    const items = raw.map((i) => ({ ...i, metrics: materialMetrics(i, DD) }));
    const curve = readinessCurve(items, DD, "2026-11-26", "2027-01-14");
    const at = (d: string) => curve.find((p) => p.date === d)!;
    expect(curve.map((p) => p.date)).toContain(DD);
    expect(at("2026-11-26")).toEqual({ date: "2026-11-26", required: 0, received: 1, forecast: null });
    expect(at(DD)).toEqual({ date: DD, required: 2, received: 1, forecast: 1 });
    expect(at("2026-12-17")).toEqual({ date: "2026-12-17", required: 2, received: null, forecast: 2 });
    expect(at("2027-01-14")).toEqual({ date: "2027-01-14", required: 4, received: null, forecast: 3 });
    expect(readinessCurve(items, DD, "2027-01-01", "2026-12-01")).toEqual([]);
  });

  it("look-ahead lists short items needed within the window, worst first", () => {
    const list = [
      { code: "A", needDate: "2026-12-30", metrics: materialMetrics({ requiredQuantity: 1, needDate: "2026-12-30", eta: "2026-12-20", movements: [] }, DD) },
      { code: "B", needDate: "2026-12-05", metrics: materialMetrics({ requiredQuantity: 1, needDate: "2026-12-05", eta: null, movements: [] }, DD) },
      { code: "C", needDate: "2027-03-01", metrics: materialMetrics({ requiredQuantity: 1, needDate: "2027-03-01", eta: null, movements: [] }, DD) },
      { code: "D", needDate: "2026-12-12", metrics: materialMetrics({ requiredQuantity: 1, needDate: "2026-12-12", eta: null, movements: [mv("RECEIPT", "2026-12-01", 1)] }, DD) },
    ];
    expect(lookAheadShortages(list, DD, 4).map((i) => i.code)).toEqual(["B", "A"]);
  });
});
